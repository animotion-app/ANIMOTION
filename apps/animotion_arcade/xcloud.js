'use strict';
/**
 * xcloud.js - Xbox Cloud Gaming for the Arcade, steps 1 and 2 (0.10.15): signing in, the games, starting a session.
 *
 * Step 3 (0.10.20), the picture: at Provisioned the video helper (native/xstream 0.2.0, a root service with the car's
 * hardware decoder) makes the WebRTC connection. Its offer goes to Xbox (POST .../sdp, then GET .../sdp until the answer
 * is there), then the candidates (POST .../ice, GET .../ice), as Xbox's web player (xbox-xcloud-player, MIT) does; a
 * keepalive every 30 s. The helper decodes the game's video into the renderer's frame file and the car's screen shows
 * it full screen (record.js video(), as the Video test). Controls (0.10.26) from the phones; the sound (0.10.27) to one.
 *
 * Step 1, signing in. Microsoft's device-code sign-in (as the open-source Xbox clients Greenlight and xal-node do, MIT):
 * the car asks login.microsoftonline.com for a code, the phone and the car's screen show it with microsoft.com/link,
 * the owner signs in there on the phone, and the car, asking every few seconds, gets a Microsoft token (and a refresh
 * token, kept in the app's own data: xcloud.json, so it signs in once). Then Xbox Live: the user token
 * (user.auth.xboxlive.com), an XSTS token for Xbox Cloud Gaming (relying party http://gssv.xboxlive.com/), and the
 * streaming token (xgpuweb.gssv-play-prod.xboxlive.com /v2/login/user, offering xgpuweb, else xgpuwebf2p: the free
 * games): its regions (the nearest is the default) and market.
 *
 * Step 2, a game. The cloud games (the region's /v2/titles: the account's own, Game Pass Ultimate's) with their names
 * and pictures from catalog.gamepass.com, the recently played first (/v2/titles/mru); the phone lists and searches them.
 * Playing one: POST /v5/sessions/cloud/play (1080p as a Windows browser, 0.10.38; 720p as Android with the setting off), then its state every second:
 * Provisioning, WaitingForResources (the queue: /v1/waittime/<title>), ReadyToConnect (the session then needs the
 * account's Xbox transfer token: POST .../connect), Provisioned: a console is ready to stream. Step 3 (the picture,
 * sound and controls over WebRTC, in the video helper) starts from there; until it exists the session is ended at once
 * (DELETE), so no console waits for nothing.
 *
 * Phone -> car: { t:'xbox', a:'open'|'signin'|'cancel'|'signout'|'games'|'play'|'stop', id } ; car -> phone:
 * { t:'xbox', st } (the state below) and { t:'xboxgames', part, of, list:[{ id, n, img, mru }] }.
 * ARCADE_XCLOUD_MOCK=http://host:port sends every request there instead (path /<host><path>: the bench's stand-in).
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const qs = require('querystring');
const qr = require('./qr');
const net = require('net');
const R = require('./kit/record');

const XSOCK = process.env.ARCADE_XSTREAM_SOCK || '/run/animotion-xstream/xstream.sock';
const XVID = 0x58535431;                 // the game's picture as a video ('XST1')
const XBACK = 0x58534231;                // 0.10.25: the game again, blurred and dimmed, behind it ('XSB1'), as Retro's
const CLUSTER_FPS = 20;                   // 0.10.32: the cluster's pictures a second, and the sizes tried for it
const CLUSTER_SIZES = [[640, 360], [560, 316], [480, 270], [400, 226], [320, 180]];
const PMODES = ['fill', 'fit', 'stretch'];
const PDESC = { fill: 'Fill (the whole screen, its top and bottom cut off)', fit: 'Fit (all of it, its sides blurred)', stretch: 'Stretch (all of it, widened to fill the screen)' };
/** 0.10.40: the Quality button: the size now, and the next */
function QBTN(r) { const n = RES[(RES.indexOf(r) + 1) % RES.length]; return ['Quality: ' + r + 'p', 'tap: ' + n + 'p']; }
const PBTN = { fill: ['Picture: Fill', 'tap: whole picture'], fit: ['Picture: Fit', 'tap: stretch to screen'], stretch: ['Picture: Stretch', 'tap: fill (cut)'] };
const HMI_LEFT = 84, HMI_HEAD = 80;       // 0.10.27: the HMI's back arrow column and title strip (kit display.js)
const PIC_W = 320;                       // the small copy of the picture (backdrop, cluster): 320x180 from 1280x720
const BACK_H = 40, BACK_MS = 500;
const STUN = ['stun.l.google.com', 19302];
const b64 = (t) => Buffer.from(t).toString('base64');

const CLIENT = '1f907974-e22b-4810-a9de-d9647380c97e';      // the Xbox web sign-in client (xal-node, Greenlight)
const SCOPE = 'xboxlive.signin openid profile offline_access';
const MOCK = process.env.ARCADE_XCLOUD_MOCK || '';
const UA = 'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

// 0.10.17: the car's own name lookup gives apps nothing (the car's log: "getaddrinfo ENOTFOUND login.microsoftonline.com"):
// names are looked up at the DNS servers of the car's internet lease, as the room's link does (link.js _lookup)
let lookupFn = null;
/** One HTTPS request: resolves { status, body (JSON when it is), headers }; never rejects for a status */
function req(method, host, p, headers, body, idleMs) {
    return new Promise((resolve, reject) => {
        const t0 = Date.now();
        let got = 0, answered = false, timedOut = false;
        let mod = https, opts;
        const data = body == null ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
        const h = Object.assign({ 'User-Agent': UA, Accept: 'application/json' }, headers || {});
        if (data) h['Content-Length'] = data.length;
        if (MOCK) {
            const m = /^(https?):\/\/([^/:]+)(?::(\d+))?/.exec(MOCK);
            mod = m[1] === 'http' ? http : https;
            opts = { method, host: m[2], port: Number(m[3]) || (m[1] === 'http' ? 80 : 443), path: '/' + host + p, headers: h };
        } else {
            opts = { method, host, port: 443, path: p, headers: h, servername: host };
            const lk = lookupFn && lookupFn();
            if (lk) opts.lookup = lk;
        }
        const r = mod.request(opts, (res) => {
            const parts = [];
            answered = true;
            res.on('data', (c) => { got += c.length; parts.push(c); });
            res.on('end', () => {
                const t = Buffer.concat(parts).toString('utf8');
                let j = t;
                try { j = t ? JSON.parse(t) : null; } catch (e) { /* not JSON */ }
                resolve({ status: res.statusCode, body: j, headers: res.headers, raw: Buffer.concat(parts) });
            });
        });
        // 0.10.22: the error says what happened (the car's log only had "socket hang up": our own 20 s give-up looks the same)
        r.setTimeout(idleMs || 20000, () => { timedOut = true; r.abort(); });
        r.on('error', (e) => {
            const secs = ((Date.now() - t0) / 1000).toFixed(1);
            reject(new Error(timedOut ? (answered ? 'stalled after ' + Math.round(got / 1024) + ' KB (' + secs + ' s)' : 'no answer in ' + secs + ' s')
                : e.message + ' after ' + secs + ' s' + (got ? ', ' + Math.round(got / 1024) + ' KB in' : '')));
        });
        if (data) r.write(data);
        r.end();
    });
}
/** 0.10.21: a read (GET, or the catalogue's lookup) tried 3 times when the line drops (the car's log: "Could not get the
 *  games: socket hang up", one of the ~32 requests the list takes cut off on the phone's hotspot); the error names the step */
/** 0.10.43: a catalogue entry's genres (its Categories, else its Category), at most 3 */
function genres(p) {
    if (!p) return [];
    const c = Array.isArray(p.Categories) ? p.Categories : p.Category ? [p.Category] : Array.isArray(p.Genres) ? p.Genres : [];
    return c.map((x) => (typeof x === 'string' ? x : x && (x.Name || x.name || x.Id)) || '').filter((x) => x && x.length < 40).slice(0, 3);
}
async function reqRead(what, method, host, p, headers, body, tries, idleMs, log) {
    let last = null;
    const n = tries || 3;
    for (let i = 0; i < n; i++) {
        try { return await req(method, host, p, headers, body, idleMs); } catch (e) {
            last = e;
            if (log) log.warn('xbox: ' + what + ': ' + e.message + ' (try ' + (i + 1) + ' of ' + n + ')');
            if (i < n - 1) await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
        }
    }
    throw new Error(what + ': ' + last.message + ' (' + n + ' tries)');
}
const fail = (what, r) => new Error(what + ': HTTP ' + r.status + (r.body && typeof r.body === 'object' ? ' ' + (r.body.error_description || r.body.error || r.body.message || r.body.XErr || JSON.stringify(r.body).slice(0, 160)) : r.body ? ' ' + String(r.body).slice(0, 160) : ''));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The device info Xbox Cloud Gaming's web client sends; Android asks for 720p (windows: 1080p). 0.10.38: hd, the
 *  owner's "is there anywhere we can get a higher resolution" (his log of Dec 17: "the console streams 1920x1080", the
 *  picture 1280x720): the car asks as a Windows browser, as the Better xCloud extension does for its 1080p */
let wantRes = 1080;                               // 0.10.40: 720, 1080 or 1440 (the setting xboxRes and the Quality button)
const RES = [720, 1080, 1440];
/** 0.10.41: the longest of each part of a picture since the last stats (ms), for a hold-up: where the time went */
function parts(p) {
    if (!p) return '';
    const r = (v) => Math.round(v || 0);
    return ' [decode ' + r(p.dec) + ', waiting for the chip ' + r(p.sync) + (p.vpp ? ', sharpening ' + r(p.vpp) : '') + ', drawing ' + r(p.show) + (p.pic ? ', cluster ' + r(p.pic) : '') + ', sound ' + r(p.snd) + '; up to ' + (p.burst || 0) + ' frames at once' + (p.skip ? ', ' + p.skip + ' late ones not drawn' : '') + '; longest wait for the network ' + r(p.gap) + ']';
}
const RES_KBPS = { 720: [6000, 10000], 1080: [8000, 12000], 1440: [14000, 20000] };   // [smooth, sharpest]
function deviceInfo() {
    if (wantRes >= 1080) {
        return JSON.stringify({
            appInfo: { env: { clientAppId: 'www.xbox.com', clientAppType: 'browser', clientAppVersion: '26.1.97', clientSdkVersion: '10.3.7', httpEnvironment: 'prod', sdkInstallId: '' } },
            dev: {
                hw: { make: 'Microsoft', model: 'unknown', sdktype: 'web' },
                os: { name: 'windows', ver: '22631.2715', platform: 'desktop' },
                displayInfo: { dimensions: wantRes >= 1440 ? { widthInPixels: 2560, heightInPixels: 1440 } : { widthInPixels: 1920, heightInPixels: 1080 }, pixelDensity: { dpiX: 1, dpiY: 1 } },
                browser: { browserName: 'chrome', browserVersion: '131.0' }
            }
        });
    }
    return JSON.stringify({
        appInfo: { env: { clientAppId: 'www.xbox.com', clientAppType: 'browser', clientAppVersion: '26.1.97', clientSdkVersion: '10.3.7', httpEnvironment: 'prod', sdkInstallId: '' } },
        dev: {
            hw: { make: 'Microsoft', model: 'unknown', sdktype: 'web' },
            os: { name: 'android', ver: '12', platform: 'mobile' },
            displayInfo: { dimensions: { widthInPixels: 1280, heightInPixels: 720 }, pixelDensity: { dpiX: 1, dpiY: 1 } },
            browser: { browserName: 'chrome', browserVersion: '131.0' }
        }
    });
}

class XCloud {
    constructor(arcade) {
        this.arcade = arcade; this.log = arcade.log;
        lookupFn = () => (arcade.link && arcade.link._lookup ? arcade.link._lookup() : undefined);
        this.file = path.join(arcade.ctx.dataDir || '.', 'xcloud.json');
        this.gfile = path.join(arcade.ctx.dataDir || '.', 'xcloud_games.json');     // the last games list (names, pictures)
        this.saved = {};
        try { this.saved = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) { /* not signed in */ }
        this.st = { signed: !!(this.saved.refresh), gt: this.saved.gt || '', phase: 'idle', note: '' };
        this.clusterOn = arcade.ctx.settings && arcade.ctx.settings.get('xboxCluster') !== false;
        this.fill = !(arcade.ctx.settings && arcade.ctx.settings.get('xboxFill') === false);       // 0.10.27: the game fills the screens
        // 0.10.30: the picture's size and place, set on the car to its own screen (Adjust screen), kept for every game
        this.afile = path.join(arcade.ctx.dataDir || '.', 'xcloud_screen.json');
        this.adj = { size: 100, x: 0, y: 0 };
        try { Object.assign(this.adj, JSON.parse(fs.readFileSync(this.afile, 'utf8'))); } catch (e) { /* as made */ }
        // 0.10.31: Fill (cut), Fit (all, its sides blurred) or Stretch (all, widened to the screen: helper 0.2.4)
        this.pmode = PMODES.indexOf(this.adj.mode) >= 0 ? this.adj.mode : this.fill ? 'fill' : 'fit';
        this.fill = this.pmode === 'fill';
        this.games = null; this.gamesAt = 0; this.stream = null; this.session = null; this.watchers = new Set(); this.busy = false;
    }
    _save() { try { fs.writeFileSync(this.file, JSON.stringify(this.saved), { mode: 0o600 }); } catch (e) { this.log.warn('xbox: could not keep the sign-in: ' + e.message); } }
    _set(o) { Object.assign(this.st, o); this._push(); }
    _push() { if (this.session) this.st.sid = this.session.titleId; this.st.cluster = !!this.clusterOn; this.st.fill = !!this.fill; this.st.pmode = this.pmode; this.st.res = this.res || this._resSetting(); this.watchers.forEach((p) => this.arcade.api.send(p, { t: 'xbox', st: this.st })); this.arcade.redraw && this.arcade.redraw(); }
    _say(note) { this.log.info('xbox: ' + note); this._set({ note }); }

    /** a phone's message */
    on(p, m) {
        this.watchers.add(p);
        const a = m.a;
        if (a === 'open') { this._push(); if (this.st.signed && !this.games && !this.busy) this._games(); return; }
        if (a === 'close') { this.watchers.delete(p); return; }
        if (a === 'signin') { this.signIn(); return; }
        if (a === 'cancel') { this.cancelSignIn(); return; }
        if (a === 'signout') { this.signOut(); return; }
        if (a === 'games') { this._games(true); return; }
        if (a === 'play') { this.play(String(m.id || '')); return; }
        if (a === 'stop') { this.stop('stopped from the phone'); return; }
        if (a === 'cluster') { this.toggleCluster(m.on); return; }
        if (a === 'fill') { this.toggleFill(m.on); return; }
        if (a === 'picture') { this.setPicture(); return; }
        if (a === 'res') { this.setRes(); return; }      // 0.10.40: the phone's Quality button
    }

    /* ---------------- step 1: signing in ---------------- */
    async signIn() {
        if (this.st.phase === 'code') return;
        this.cancelled = false;
        try {
            this._set({ phase: 'code', note: 'Asking Microsoft for a sign-in code…', code: '', link: '' });
            const r = await req('POST', 'login.microsoftonline.com', '/consumers/oauth2/v2.0/devicecode', { 'Content-Type': 'application/x-www-form-urlencoded' }, qs.stringify({ client_id: CLIENT, scope: SCOPE }));
            if (r.status !== 200 || !r.body || !r.body.device_code) throw fail('the sign-in code', r);
            const c = r.body, until = Date.now() + (c.expires_in || 900) * 1000;
            this._set({ code: c.user_code, link: c.verification_uri || 'https://www.microsoft.com/link', codeUntil: until, note: 'On your phone, open ' + (c.verification_uri || 'microsoft.com/link') + ' and enter ' + c.user_code + ', then sign in with the Microsoft account that has Game Pass Ultimate.' });
            this.log.info('xbox: sign-in code ' + c.user_code + ' at ' + c.verification_uri);
            let wait = Math.max(2, c.interval || 5) * 1000;
            for (;;) {
                await sleep(wait);
                if (this.cancelled) return;
                if (Date.now() > until) { this._set({ phase: 'idle', code: '', note: 'The code ran out (15 minutes). Tap Sign in again.' }); return; }
                const t = await req('POST', 'login.microsoftonline.com', '/consumers/oauth2/v2.0/token', { 'Content-Type': 'application/x-www-form-urlencoded' }, qs.stringify({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: CLIENT, device_code: c.device_code }));
                if (t.status === 200 && t.body && t.body.access_token) { this._keep(t.body); break; }
                const e = t.body && t.body.error;
                if (e === 'authorization_pending') continue;
                if (e === 'slow_down') { wait += 5000; continue; }
                throw fail('signing in', t);
            }
            this._set({ phase: 'xbox', code: '', link: '', note: 'Signed in to Microsoft. Now Xbox…' });
            await this._xbox(true);
            this._set({ phase: 'ready', note: 'Signed in as ' + this.st.gt + '. ' + this._region() });
            this._games();
        } catch (e) {
            this.log.warn('xbox: sign-in: ' + e.message);
            this._set({ phase: this.st.signed ? 'ready' : 'idle', code: '', link: '', note: 'Sign-in did not work: ' + e.message });
        }
    }
    cancelSignIn() { this.cancelled = true; this._set({ phase: this.st.signed ? 'ready' : 'idle', code: '', link: '', note: 'Sign-in cancelled.' }); }
    signOut() {
        this.saved = {}; this._save();
        try { fs.unlinkSync(this.file); } catch (e) { /* gone */ }
        try { fs.unlinkSync(this.gfile); } catch (e) { /* gone */ }
        this.games = null; this.stream = null;
        this.log.info('xbox: signed out');
        this._set({ signed: false, gt: '', phase: 'idle', code: '', link: '', note: 'Signed out: the car keeps nothing of the account.', session: null });
    }
    /** 0.10.28: a picture (a game's cover, for the car's Cloud Gaming section): its bytes */
    async fetchImage(url) {
        const m = /^(https?):\/\/([^/:]+)(?::(\d+))?(\/.*)?$/.exec(String(url || ''));
        if (!m) throw new Error('not a picture address');
        if (m[1] === 'http' && (m[2] === 'localhost' || m[2] === '127.0.0.1')) {          // (the bench's stand-in pictures)
            return new Promise((resolve, reject) => {
                http.get({ host: m[2], port: Number(m[3]) || 80, path: m[4] || '/' }, (res) => { const p = []; res.on('data', (c) => p.push(c)); res.on('end', () => (res.statusCode === 200 ? resolve(Buffer.concat(p)) : reject(new Error('HTTP ' + res.statusCode)))); }).on('error', reject);
            });
        }
        if (m[1] !== 'https') throw new Error('not https');
        const r = await req('GET', m[2], m[4] || '/', { Accept: 'image/jpeg,image/png,image/*' }, null, 15000);
        if (r.status !== 200 || !r.raw || !r.raw.length) throw new Error('HTTP ' + r.status);
        if (r.raw.length > 3000000) throw new Error('too big');
        return r.raw;
    }
    _keep(tok) {
        this.saved.access = tok.access_token; this.saved.refresh = tok.refresh_token || this.saved.refresh;
        this.saved.accessUntil = Date.now() + ((tok.expires_in || 3600) - 120) * 1000;
        this._save();
    }
    /** a Microsoft access token, refreshed when it is near its end */
    async _access() {
        if (this.saved.access && Date.now() < this.saved.accessUntil) return this.saved.access;
        if (!this.saved.refresh) throw new Error('not signed in');
        const r = await req('POST', 'login.microsoftonline.com', '/consumers/oauth2/v2.0/token', { 'Content-Type': 'application/x-www-form-urlencoded' }, qs.stringify({ client_id: CLIENT, grant_type: 'refresh_token', refresh_token: this.saved.refresh, scope: SCOPE }));
        if (r.status !== 200 || !r.body || !r.body.access_token) {
            if (r.status === 400) { this.saved = {}; this._save(); this._set({ signed: false, gt: '' }); throw new Error('the sign-in has ended: sign in again'); }
            throw fail('refreshing the sign-in', r);
        }
        this._keep(r.body);
        return this.saved.access;
    }
    /** Xbox Live: user token, XSTS for Xbox Cloud Gaming, the streaming token (gsToken, regions) */
    async _xbox(force) {
        if (!force && this.stream && Date.now() < this.stream.until) return this.stream;
        const access = await this._access();
        const xh = { 'x-xbl-contract-version': '1', 'Content-Type': 'application/json', Origin: 'https://www.xbox.com', Referer: 'https://www.xbox.com/' };
        const u = await req('POST', 'user.auth.xboxlive.com', '/user/authenticate', xh, { Properties: { AuthMethod: 'RPS', RpsTicket: 'd=' + access, SiteName: 'user.auth.xboxlive.com' }, RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT' });
        if (u.status !== 200 || !u.body || !u.body.Token) throw fail('Xbox Live (user)', u);
        const x = await req('POST', 'xsts.auth.xboxlive.com', '/xsts/authorize', xh, { Properties: { SandboxId: 'RETAIL', UserTokens: [u.body.Token] }, RelyingParty: 'http://gssv.xboxlive.com/', TokenType: 'JWT' });
        if (x.status !== 200 || !x.body || !x.body.Token) {
            const xe = x.body && x.body.XErr;
            throw new Error(xe === 2148916233 ? 'this Microsoft account has no Xbox profile yet: sign in once at xbox.com to make one'
                : xe === 2148916238 ? 'this is a child account: it needs a parent\'s permission for Xbox Live'
                : xe === 2148916235 ? 'Xbox Live is not available in this account\'s country' : fail('Xbox Live (XSTS)', x).message);
        }
        let claims = (x.body.DisplayClaims && x.body.DisplayClaims.xui && x.body.DisplayClaims.xui[0]) || {};
        if (!claims.gtg) {
            // the gamertag comes with Xbox Live's own token (0.10.19: the gssv one has none: "signed in as undefined")
            const w = await req('POST', 'xsts.auth.xboxlive.com', '/xsts/authorize', xh, { Properties: { SandboxId: 'RETAIL', UserTokens: [u.body.Token] }, RelyingParty: 'http://xboxlive.com', TokenType: 'JWT' }).catch(() => null);
            const c2 = w && w.body && w.body.DisplayClaims && w.body.DisplayClaims.xui && w.body.DisplayClaims.xui[0];
            if (c2 && c2.gtg) claims = c2;
        }
        if (claims.gtg && claims.gtg !== this.saved.gt) { this.saved.gt = claims.gtg; this._save(); }
        let s = null, offering = '';
        for (const off of ['xgpuweb', 'xgpuwebf2p']) {
            const r = await req('POST', off + '.gssv-play-prod.xboxlive.com', '/v2/login/user', { 'Content-Type': 'application/json', 'x-gssv-client': 'XboxComBrowser', 'Cache-Control': 'no-store, must-revalidate, no-cache' }, { token: x.body.Token, offeringId: off });
            if (r.status === 200 && r.body && r.body.gsToken) { s = r.body; offering = off; break; }
            this.log.info('xbox: ' + off + ': HTTP ' + r.status);
        }
        if (!s) throw new Error('Xbox Cloud Gaming said no to this account (it needs Game Pass Ultimate, in a country with cloud gaming)');
        const regions = (s.offeringSettings && s.offeringSettings.regions) || [];
        const reg = regions.find((g) => g.isDefault) || regions[0];
        if (!reg) throw new Error('Xbox Cloud Gaming gave no region');
        this.stream = { token: s.gsToken, base: reg.baseUri.replace(/\/$/, ''), region: reg.name, market: s.market || 'US', offering, until: Date.now() + ((s.durationInSeconds || 3600) - 300) * 1000, regions: regions.map((g) => g.name) };
        this._set({ signed: true, gt: this.saved.gt || claims.gtg || 'your account', region: reg.name, offering });
        this.log.info('xbox: signed in as ' + this.saved.gt + ', offering ' + offering + ', region ' + reg.name + ' (' + reg.baseUri + '), market ' + this.stream.market + '; regions: ' + this.stream.regions.join(', '));
        return this.stream;
    }
    _region() { return this.stream ? 'Region: ' + this.stream.region + (this.stream.offering === 'xgpuwebf2p' ? ' (free games only: no Game Pass Ultimate on this account?)' : '') + '.' : ''; }
    /** a request to the region's Xbox Cloud Gaming server */
    async _gs(method, p, body, what) {
        const s = await this._xbox();
        const host = s.base.replace(/^https:\/\//, '');
        return (method === 'GET' ? (h, pp, hd, b) => reqRead(what || p, method, h, pp, hd, b, 3, 30000, this.log) : (h, pp, hd, b) => req(method, h, pp, hd, b))(host, p, { Authorization: 'Bearer ' + s.token, 'Content-Type': 'application/json', 'X-Gssv-Client': 'XboxComBrowser', 'X-MS-Device-Info': deviceInfo() }, body);
    }

    /* ---------------- step 2: the games, a session ---------------- */
    async _games(force) {
        if (this.busy) return;
        if (this.games && !force && Date.now() - this.gamesAt < 30 * 60000) { this._sendGames(); return; }
        this.busy = true;
        try {
            this._set({ note: 'Getting your cloud games…' });
            const t0 = Date.now();
            const all = await this._gs('GET', '/v2/titles', null, 'the list of cloud games');
            if (all.status !== 200 || !all.body || !all.body.results) throw fail('the games', all);
            const mru = await this._gs('GET', '/v2/titles/mru?mr=25', null, 'the recently played').catch(() => null);
            const recent = new Map();
            ((mru && mru.body && mru.body.results) || []).forEach((t, i) => recent.set(t.titleId, i + 1));
            // 0.10.19: every cloud game, the account's own (bought or free) first: the car's first sign-in listed 17 of
            // 2927 with only those, and Game Pass's own games may not be marked as the account's
            const titles = all.body.results.filter((t) => t.details && t.details.productId).slice(0, 3000);
            this.log.info('xbox: ' + all.body.results.length + ' cloud games listed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s); their names next');
            // 0.10.22: the list goes to the phone now, named from the kept list where it has them; the names and pictures
            // come from the catalogue in the background, 2 requests of 50 at a time, the phone updated as they come
            // (the car's log of 0.10.20/21: the list never came, one of its ~30 catalogue requests at a time hanging)
            const kept = this._cached() || {}, prev = new Map((kept.list || []).map((g) => [g.id, g]));
            // 0.10.47: names, covers and genres asked of the catalogue only for games the kept list hasn't had from it
            // (and all of them once a week): the owner's log of Dec 20 showed the app's heap 30 -> 58 MB while the
            // catalogue's ~60 answers came in during a game, the car closing the app at 173-178 MB
            const fresh = kept.at && Date.now() - kept.at < 7 * 86400000 && kept.v === 2;
            const info = {};
            // 0.10.43: which games the account can play and how (Greenlight's rule: hasEntitlement, or free, is playable;
            // the rest Xbox will not start: they need buying). Game Pass's are those in its cloud collection (the
            // catalogue's "sigl" list, as xbox.com/play uses); the playable rest the account's own.
            const passIds = new Set();
            try {
                const sg = await reqRead('Game Pass\'s list', 'GET', 'catalog.gamepass.com', '/sigls/v2?id=29a81209-df6f-41fd-a528-2ae6b91f719c&market=' + encodeURIComponent(this.stream.market) + '&language=en-GB', {}, null, 2, 20000, this.log);
                if (sg.status === 200 && Array.isArray(sg.body)) sg.body.forEach((x) => { if (x && x.id) passIds.add(x.id); });
                else this.log.warn('xbox: Game Pass\'s list: HTTP ' + sg.status);
            } catch (e) { this.log.warn('xbox: Game Pass\'s list: ' + e.message); }
            // 0.10.44: also Xbox's own word per game (the car's log: programs ["GPULTIMATE", ...] and the account's
            // userSubscriptions ["XGPULTIMATE", ...]): in Game Pass when one of its programs is one of the account's
            const viaSub = (d) => { const subs = (d.userSubscriptions || []).map(String); return (d.programs || []).some((p) => subs.indexOf('X' + p) >= 0 || subs.indexOf(String(p)) >= 0); };
            const how = (d, own) => !own ? 'buy' : passIds.has(d.productId) || viaSub(d) ? 'pass' : d.isFreeInStore && !d.hasEntitlement ? 'free' : 'owned';
            if (!this._saidFields && titles[0]) {     // (once: what Xbox says of a game, to check the rule on the car)
                this._saidFields = 1; const d = titles[0].details;
                this.log.info('xbox: a game\'s details: ' + JSON.stringify({ programs: d.programs, userPrograms: d.userPrograms, userSubscriptions: d.userSubscriptions }).slice(0, 300));
            }
            const build = () => titles.map((t) => {
                const c = info[t.details.productId] || {};
                const own = !!(t.details.hasEntitlement || t.details.isFreeInStore), mru = recent.get(t.titleId) || 0;
                const old = prev.get(t.titleId), via = how(t.details, own);
                if (!c.ProductTitle && old && old.n !== t.titleId) return Object.assign({}, old, { mru, own, via });
                // 0.10.24: the portrait cover first (the phone lays games out as rows of covers)
                const img = c.Image_Poster && c.Image_Poster.URL ? c.Image_Poster.URL : c.Image_Tile && c.Image_Tile.URL ? c.Image_Tile.URL : '';
                const gen = genres(c);
                return { id: t.titleId, n: c.ProductTitle || t.titleId, img: img ? (img.indexOf('//') === 0 ? 'https:' + img : img) : '', mru, own, via, gen: gen.length ? gen : (old && old.gen) || [], cat: c.ProductTitle ? 1 : (old && old.cat) || 0 };
            }).filter((g) => g.n !== g.id || g.own)
              .sort((x, y) => (x.mru && y.mru ? x.mru - y.mru : x.mru ? -1 : y.mru ? 1 : x.own !== y.own ? (x.own ? -1 : 1) : x.n.localeCompare(y.n)));
            const publish = (final) => {
                this.games = build();
                const ses = this.session, named = ses && this.games.find((x) => x.id === ses.titleId);
                if (named && named.n !== ses.title && named.n !== ses.titleId) { ses.title = named.n; if (this.st.session) this.st.session.title = named.n; }
                this.gamesAt = Date.now();
                const own = this.games.filter((g) => g.own).length;
                this._set({ phase: 'ready', games: this.games.length, note: 'Signed in as ' + this.st.gt + '. ' + this.games.length + ' cloud games (' + own + ' you can play, the rest to buy)' + (final ? '. ' : ', more as their names come… ') + this._region() });
                this._sendGames();
            };
            publish(false);
            const need = titles.filter((t) => { const o = prev.get(t.titleId); return !fresh || !o || !o.cat; });
            const ids = Array.from(new Set(need.map((t) => t.details.productId)));
            if (fresh) this.log.info('xbox: names kept from before for ' + (titles.length - need.length) + ' games; ' + ids.length + ' to ask the catalogue for');
            const batches = [];
            // 0.10.23: 50 a request, a 5xx answer tried twice more (the car's log of 0.10.22: 30 requests of 100, most
            // answered "HTTP 504" by the catalogue's gateway, 1226 names of 2927 in 179 s)
            for (let i = 0; i < ids.length; i += 50) batches.push(ids.slice(i, i + 50));
            const s = this.stream, c0 = Date.now();
            let next = 0, missed = 0, done = 0, lastPub = Date.now();
            const worker = async () => {
                while (next < batches.length) {
                    const b = batches[next++];
                    let r;
                    for (let k = 0; k < 3; k++) {
                        if (k) await sleep(2000 * k);
                        r = await reqRead('the catalogue', 'POST', 'catalog.gamepass.com', '/v3/products?market=' + encodeURIComponent(s.market) + '&language=en-GB&hydration=RemoteHighSapphire0', { 'Content-Type': 'application/json', 'ms-cv': '0', 'calling-app-name': 'Xbox Cloud Gaming Web', 'calling-app-version': '26.1.97' }, { Products: b }, 2, 30000, this.log).catch((e) => ({ status: 0, err: e }));
                        if (!(r.status >= 500)) break;
                    }
                    if (r.status === 200 && r.body && r.body.Products) {
                        // (only what's used: a whole entry is several KB, ~3000 of them)
                        Object.keys(r.body.Products).forEach((k) => { const p = r.body.Products[k] || {}; info[k] = { ProductTitle: p.ProductTitle, Image_Poster: p.Image_Poster && { URL: p.Image_Poster.URL }, Image_Tile: p.Image_Tile && { URL: p.Image_Tile.URL }, Categories: genres(p) }; });
                        if (!this._saidCat) { const k = Object.keys(r.body.Products)[0]; if (k) { this._saidCat = 1; const p = r.body.Products[k]; this.log.info('xbox: a catalogue entry has ' + Object.keys(p).join(', ').slice(0, 400) + '; genres: ' + JSON.stringify(genres(p))); } }
                    }
                    else { missed += b.length; this.log.warn('xbox: catalogue: ' + (r.err ? r.err.message : 'HTTP ' + r.status)); }
                    done++;
                    if (Date.now() - lastPub > 10000 && done < batches.length && !this.session) { lastPub = Date.now(); publish(false); }   // (0.10.47: not during a game: 2933 games to the phone every 10 s)
                }
            };
            await Promise.all([worker(), worker()]);
            this.log.info('xbox: names for ' + Object.keys(info).length + ' of ' + ids.length + ' games in ' + ((Date.now() - c0) / 1000).toFixed(1) + ' s (' + batches.length + ' catalogue requests' + (missed ? ', ' + missed + ' games not answered' : '') + ')');
            publish(true);
            try { fs.writeFileSync(this.gfile, JSON.stringify({ at: fresh ? kept.at : this.gamesAt, v: 2, list: this.games })); } catch (e) { this.log.warn('xbox: could not keep the games list: ' + e.message); }
            const own = this.games.filter((g) => g.own).length, cnt = (v) => this.games.filter((g) => g.via === v).length;
            this.log.info('xbox: ' + this.games.length + ' cloud games (' + all.body.results.length + ' listed, ' + own + ' playable: ' + cnt('pass') + ' Game Pass, ' + cnt('owned') + ' owned, ' + cnt('free') + ' free' + (cnt('play') ? ', ' + cnt('play') + ' not told apart' : '') + '; ' + cnt('buy') + ' to buy; ' + passIds.size + ' in Game Pass\'s list; ' + this.games.filter((g) => g.gen && g.gen.length).length + ' with a genre; ' + recent.size + ' played lately)');
        } catch (e) {
            this.log.warn('xbox: games: ' + e.message);
            const c = !this.games && this._cached();
            if (c && c.list && c.list.length) {           // the last list the car got, until a fresh one comes
                this.games = c.list; this.gamesAt = 0;
                this._set({ phase: 'ready', games: this.games.length, note: 'Could not refresh the games (' + e.message + '): showing the list from ' + new Date(c.at).toISOString().slice(0, 16).replace('T', ' ') + ' UTC. Try again refreshes it.' });
                this._sendGames();
            } else this._set({ note: 'Could not get the games: ' + e.message + '. Try again, or check the car\'s internet.' });
        } finally { this.busy = false; }
    }
    /** 0.10.24: a game's name where its catalogue entry hasn't come yet (the phone showed "FORZAHORIZON5"): the kept
     *  list's, else the title id made readable ("FORZAHORIZON5" -> "Forzahorizon5") */
    _name(id) {
        const c = ((this._cached() || {}).list || []).find((x) => x.id === id);
        if (c && c.n && c.n !== id) return c.n;
        return String(id).charAt(0) + String(id).slice(1).toLowerCase();
    }
    _cached() { try { return JSON.parse(fs.readFileSync(this.gfile, 'utf8')); } catch (e) { return null; } }
    _sendGames() {
        const g = this.games || [], N = 40, of = Math.max(1, Math.ceil(g.length / N));
        this.watchers.forEach((p) => { for (let i = 0; i < of; i++) this.arcade.api.send(p, { t: 'xboxgames', part: i, of, list: g.slice(i * N, i * N + N) }); });
    }
    /** the Xbox transfer token a session's /connect needs (login.live.com, from the same refresh token) */
    async _transfer() {
        await this._access();
        const r = await req('POST', 'login.live.com', '/oauth20_token.srf', { 'Content-Type': 'application/x-www-form-urlencoded' }, qs.stringify({ client_id: CLIENT, scope: 'service::http://Passport.NET/purpose::PURPOSE_XBOX_CLOUD_CONSOLE_TRANSFER_TOKEN', grant_type: 'refresh_token', refresh_token: this.saved.refresh }));
        if (r.status !== 200 || !r.body || !r.body.access_token) throw fail('the Xbox transfer token', r);
        if (r.body.refresh_token) { this.saved.refresh = r.body.refresh_token; this._save(); }
        return r.body.access_token;
    }
    async play(id) {
        if (!id) return;
        if (this.session) { this._say('A game is already starting: Stop it first.'); return; }
        if (!this.arcade.parked()) { this._say('Park the car first.'); return; }
        const g = Object.assign({}, (this.games || []).find((x) => x.id === id) || { id, n: id });
        if (g.via === 'buy') { this._say(g.n + ' is not in your Game Pass or your library: buy it in the Microsoft Store to play it.'); return; }
        if (g.n === id) g.n = this._name(id);
        const ses = this.session = { id: '', path: '', title: g.n, titleId: id, state: 'Asking', at: Date.now() };
        this.arcade.view = 'xcloud';
        this._set({ session: { title: ses.title, state: 'Asking Xbox for a console…' } });
        wantRes = this._resSetting(); this.res = wantRes;
        this.log.info('xbox: asking for ' + wantRes + 'p');
        try {
            const r = await this._gs('POST', '/v5/sessions/cloud/play', {
                clientSessionId: '', titleId: id, systemUpdateGroup: '', fallbackRegionNames: [], serverId: '',
                settings: { nanoVersion: 'V3;WebrtcTransport.dll', enableOptionalDataCollection: false, enableTextToSpeech: false, highContrast: 0, locale: 'en-GB', useIceConnection: false, timezoneOffsetMinutes: -new Date().getTimezoneOffset(), sdkType: 'web', osName: wantRes >= 1080 ? 'windows' : 'android' }
            });
            if (r.status < 200 || r.status > 299 || !r.body || !r.body.sessionPath) throw fail('starting the game', r);
            ses.id = r.body.sessionId; ses.path = '/' + r.body.sessionPath.replace(/^\//, '');
            this.log.info('xbox: session ' + (ses.id || ses.path) + ' for ' + g.n + ' (' + id + ')');
            let connected = false, waitAsked = 0;
            while (this.session === ses) {
                const s = await this._gs('GET', ses.path + '/state');
                if (s.status === 404) throw new Error('Xbox ended the session');
                const state = s.body && s.body.state;
                if (state !== ses.state) { ses.state = state; this.log.info('xbox: ' + g.n + ': ' + state); }
                if (state === 'Provisioning') this._set({ session: { title: ses.title, state: 'Getting a console ready…', secs: Math.round((Date.now() - ses.at) / 1000) } });
                else if (state === 'WaitingForResources') {
                    if (Date.now() - waitAsked > 30000) {
                        waitAsked = Date.now();
                        const w = await this._gs('GET', '/v1/waittime/' + encodeURIComponent(id)).catch(() => null);
                        ses.wait = w && w.body && w.body.estimatedTotalWaitTimeInSeconds;
                    }
                    this._set({ session: { title: ses.title, state: 'In the queue for a console' + (ses.wait ? ': about ' + Math.ceil(ses.wait / 60) + ' min' : '') + '…', secs: Math.round((Date.now() - ses.at) / 1000) } });
                } else if (state === 'ReadyToConnect' && !connected) {
                    connected = true;
                    this._set({ session: { title: ses.title, state: 'Signing the console in…' } });
                    const tt = await this._transfer();
                    const c = await this._gs('POST', ses.path + '/connect', { userToken: tt });
                    if (c.status < 200 || c.status > 299) throw fail('the console sign-in', c);
                } else if (state === 'Provisioned') {
                    const secs = Math.round((Date.now() - ses.at) / 1000);
                    this.log.info('xbox: ' + g.n + ' ready to stream after ' + secs + ' s');
                    this._set({ session: { title: ses.title, state: 'A console is running ' + g.n + ' (after ' + secs + ' s): connecting the picture…' } });
                    await this._stream(ses, g);
                    const mins = Math.round((Date.now() - ses.at) / 60000);
                    this._set({ session: { title: ses.title, state: 'Ended' + (ses.why ? ' (' + ses.why + ')' : '') + '.' + (mins ? ' Played ' + mins + ' min.' : '') } });
                    await this._end(ses, ses.why || 'the stream ended');
                    return;
                } else if (state === 'Failed') {
                    const d = s.body.errorDetails || {};
                    throw new Error('Xbox could not start it: ' + (d.code || '') + ' ' + (d.message || ''));
                }
                await sleep(1000);
            }
        } catch (e) {
            this.log.warn('xbox: ' + g.n + ': ' + e.message);
            this._set({ session: { title: ses.title, state: 'Did not start: ' + e.message, err: true } });
            await this._end(ses, 'failed');
        }
    }
    async stop(why) {
        const ses = this.session;
        if (!ses) return;
        if (ses.st && ses.finish) {               // streaming: the helper ends it, then play() ends the session
            ses.why = why;
            try { ses.st.sock.write('stop\n'); } catch (e) { /* gone */ }
            const f = ses.finish; setTimeout(() => f(null), 1500);
            return;
        }
        this._set({ session: { title: ses.title, state: 'Stopping…' } });
        await this._end(ses, why);
        this._set({ session: { title: ses.title, state: 'Stopped (' + why + ').' } });
    }
    async _end(ses, why) {
        if (this.session === ses) this.session = null;
        // 0.10.28: back to the Cloud Gaming section, after the screen has said how it ended
        clearTimeout(this.backT);
        this.backT = setTimeout(() => {
            if (!this.session && this.arcade.view === 'xcloud') { this.arcade.view = 'lobby'; this.arcade.section = 'cloud'; this.arcade._lobbyAll && this.arcade._lobbyAll(); }
        }, why === 'failed' ? 9000 : 4000);
        if (ses.path) {
            try { const r = await this._gs('DELETE', ses.path); this.log.info('xbox: session ended (' + why + '): HTTP ' + r.status); } catch (e) { this.log.warn('xbox: ending the session: ' + e.message); }
            setTimeout(() => { const b = process.memoryUsage().rss; gcNow(); this.log.info('xbox: memory after the game: ' + Math.round(b / 1048576) + ' MB, tidied to ' + memText()); }, 2000);
        }
    }

    /* ---------------- step 3: the picture (the video helper) ---------------- */
    _gpu() { const d = this.arcade.ctx.display; return d && d.gpu; }
    /** STUN's address, looked up at the internet lease's DNS (the helper can't look names up either) */
    _stun() {
        return new Promise((resolve) => {
            const lk = lookupFn && lookupFn();
            const t = setTimeout(() => resolve(''), 3000);
            const done = (e, a) => { clearTimeout(t); resolve(e || !a ? '' : a + ':' + STUN[1]); };
            if (lk) lk(STUN[0], {}, done); else require('dns').lookup(STUN[0], 4, done);
        });
    }
    /** resolves when the stream ends (ses.why says why), rejects when it could not start */
    _stream(ses, g) {
        return new Promise((resolve, reject) => {
            if (!fs.existsSync(XSOCK)) { reject(new Error('the video helper is not running on this car (the phone\'s Video test says why)')); return; }
            const gpu = this._gpu(), can = !!(gpu && gpu.canVideo && gpu.canVideo()), nv12 = !!(can && gpu.info && gpu.info.videoNv12);
            if (!can) { reject(new Error('the screen\'s renderer takes no video here')); return; }
            const st = ses.st = { sock: null, cands: [], answered: false, iceSent: false, vid: null, stats: null, at: Date.now(), n: 0 };
            const s = st.sock = net.createConnection(XSOCK);
            let done = false, buf = '';
            const finish = ses.finish = (err) => {
                if (done) return;
                done = true;
                clearInterval(st.keep); clearTimeout(st.guard);
                try { s.destroy(); } catch (e) { /* gone */ }
                R.setVideo(XVID, null);
                if (gpu && gpu.dropVideo) gpu.dropVideo(XVID);
                if (st.fd > 0) { try { fs.closeSync(st.fd); } catch (e) { /* gone */ } }
                st.fd = -1; this.pic = null; this.backOk = false; this.pads = {};
                if (st.pfd > 0) { try { fs.closeSync(st.pfd); } catch (e) { /* gone */ } }
                st.pfd = -1; this.cpic = null; this._sndLog(st, true);
                setImmediate(() => this.arcade._lobbyAll && this.arcade._lobbyAll());
                const had = !!st.vid;
                st.vid = null; ses.st = null; ses.finish = null;
                this._push();
                if (err && !had) reject(err);
                else { if (err && !ses.why) ses.why = err.message; resolve(); }
            };
            const fault = (e) => { this.log.warn('xbox: stream: ' + e.message); finish(e); };
            s.setEncoding('utf8');
            s.on('connect', () => {
                this._stun().then((stun) => {
                    if (done) return;
                    this.log.info('xbox: asking the video helper for the stream' + (stun ? ' (STUN ' + stun + ')' : ' (no STUN address)'));
                    // 0.10.29: the rate asked of the console (REMB): Smooth 6 Mbit/s (fewer packets lost on a phone's
                    // hotspot, where the car's log of Dec 16 lost 300-460 in bursts), else 10
                    const smooth = !(this.arcade.ctx.settings && this.arcade.ctx.settings.get('xboxSmooth') === false);
                    st.kbps = RES_KBPS[wantRes][smooth ? 0 : 1];     // (0.10.38: more for 1080p; 0.10.40: 1440p)
                    st.res = wantRes; st.startRes = wantRes;
                    this.log.info('xbox: asking for ' + st.kbps / 1000 + ' Mbit/s at most (' + (smooth ? 'Smooth' : 'Sharp') + ')');
                    // (Stretch from the first frame: the app's part of the full-screen layout, 1836x640)
                    if (this.pmode === 'stretch') st.wideAsk = Math.round((1920 - HMI_LEFT) / (720 - HMI_HEAD) / (16 / 9) * 100);
                    s.write('stream' + (nv12 ? ' nv12' : '') + (stun ? ' stun=' + stun : '') + ' kbps=' + st.kbps + ' res=' + wantRes + ' sharp=' + this._sharpSetting() + (this._setting('xboxAbr') === false ? ' abr=0' : '') + (st.wideAsk ? ' wide=' + st.wideAsk : '') + '\n');   // (0.10.39: the size asked of the console; 0.10.41: sharpening, the rate following the connection)
                });
            });
            s.on('data', (d) => {
                buf += d;
                let i;
                while ((i = buf.indexOf('\n')) >= 0) {
                    const l = buf.slice(0, i); buf = buf.slice(i + 1);
                    let m = null; try { m = JSON.parse(l); } catch (e) { /* not ours */ }
                    if (m) { try { this._sev(ses, g, m, finish, fault); } catch (e) { fault(e); } }
                }
            });
            s.on('error', (e) => fault(new Error('the video helper: ' + e.message)));
            s.on('close', () => finish(st.vid ? null : new Error('the video helper ended before a picture')));
            st.guard = setTimeout(() => { if (!st.vid) fault(new Error('no picture after 60 s')); }, 60000);
            st.keep = setInterval(() => {
                this._gs('POST', ses.path + '/keepalive', {}).then((r) => { if (r.status >= 300) this.log.warn('xbox: keepalive: HTTP ' + r.status); if (r.status === 404) fault(new Error('Xbox ended the session')); }).catch((e) => this.log.warn('xbox: keepalive: ' + e.message));
            }, 30000);
        });
    }
    /** one event from the helper while streaming */
    _sev(ses, g, m, finish, fault) {
        const st = ses.st;
        if (!st) return;
        switch (m.ev) {
        case 'offer': this._sdp(ses, m.sdp).catch(fault); break;
        case 'cands': st.cands = st.cands.concat(m.list || []); if (st.answered) this._ice(ses).catch(fault); break;
        case 'state':
            this.log.info('xbox: connection ' + m.state);
            if (m.state === 'connected') this._set({ session: { title: ses.title, state: 'Connected: waiting for the picture…' } });
            if ((m.state === 'failed' || m.state === 'closed') && !st.vid && st.answer) this.log.warn('xbox: the console\'s answer was: ' + sdpSummary(st.answer));
            if (m.state === 'failed' || m.state === 'closed' || m.state === 'disconnected') finish(new Error('the connection to the console ' + m.state));
            break;
        case 'chan': this.log.info('xbox: channel ' + m.name + ': ' + (m.open ? 'open' : m.server ? 'the console streams ' + m.server : String(m.text || '').slice(0, 200))); break;
        case 'sharp':   // 0.10.41
            if (m.how === 'chip') this.log.info('xbox: the picture sharpened by the car\'s video chip (detail ' + m.amount + (m.warn === 4 ? '; partly on the CPU, the chip said' : '') + ')');
            else if (m.how === 'off') this.log.warn('xbox: sharpening turned off: it took ' + m.ms + ' ms a frame (' + (m.by === 'chip' ? 'the video chip' : 'the CPU') + '), too long for 60 fps');
            else this.log.info('xbox: the picture sharpened on the CPU (detail ' + m.amount + '): the video chip\'s way not available (' + (m.err || '?') + ')');
            break;
        case 'abr':     // 0.10.41
            if (m.up) { if (m.kbps >= m.cap) this.log.info('xbox: the connection clean again: back to ' + (m.cap / 1000).toFixed(1) + ' Mbit/s'); }
            else this.log.info('xbox: the connection losing packets (' + (m.loss != null ? m.loss + '%' : '?') + (m.qdrop ? ', the car\'s queue full ' + m.qdrop : '') + '): asking for ' + (m.kbps / 1000).toFixed(1) + ' Mbit/s');
            break;
        case 'res': this.log.info('xbox: asked the console for ' + m.h + 'p during the game (' + m.kbps + ' kbit/s at most)'); break;
        case 'decoder': this.log.info('xbox: decoder ' + m.dec + (m.note ? ' (' + m.note + ')' : '')); break;
        case 'video':
            if (st.vid) {                          // 0.10.31: a new size (widened, or the console's): the same file
                st.vid.w = m.w; st.vid.h = m.h; st.vid.sw = m.sw; st.vid.sh = m.sh;
                this.log.info('xbox: the picture now ' + m.w + 'x' + m.h + (m.sw && m.sw !== m.w ? ' (' + m.sw + 'x' + m.sh + ' widened)' : '') + (st.res ? ' (' + st.res + 'p asked)' : ''));
                if (st.resAt && Math.abs((m.sh || m.h) - st.res) <= 8) { this.log.info('xbox: the console followed: ' + st.res + 'p after ' + ((Date.now() - st.resAt) / 1000).toFixed(1) + ' s'); st.resAt = 0; }
                break;
            }
            st.vid = m;
            this.log.info('xbox: the picture: ' + m.w + 'x' + m.h + ', ' + m.dec + ' decoder, ' + m.after + ' s after the offer');
            { const srcH = m.sh || m.h, askH = st.res || wantRes; if (srcH > askH + 8) this._sayOnce('toobig', 'xbox: the console sends ' + (m.sw || m.w) + 'x' + srcH + ' though ' + askH + 'p was asked (0.10.39 asks for it at the start and at the first picture)'); }
            R.setVideo(XVID, m.path);
            this.arcade.view = 'xcloud';
            this._set({ session: { title: ses.title, state: 'Playing on the car\'s screen: your phone is the controller and the speaker.', ok: true, playing: true } });
            this.ovUntil = Date.now() + 6000;
            this.arcade._lobbyAll && this.arcade._lobbyAll();
            break;
        case 'stats':
            st.stats = m;
            this._memCheck(st);
            if (st.n % 5 === 0) this._sndLog(st);
            // 0.10.38: the helper held up (the owner's log of Dec 17 13:20: 740 packets thrown away while he switched the
            // picture's modes, no stats for 20 s): said at once, whichever 2 s it was in
            if (m.stall >= 250 || m.qnow > 0) this.log.warn('xbox: the helper held up: its slowest step ' + Math.round(m.stall || 0) + ' ms (' + (m.stall_in || '?') + ')' + (m.qnow ? ', ' + m.qnow + ' packets thrown away (queue full)' : '') + ', the picture ' + m.w + 'x' + m.h + parts(m.parts));
            if (st.n++ % 5 === 0) this.log.info('xbox: stream ' + m.fps + ' fps, ' + m.kbps + ' kbit/s, ' + m.ms + ' ms a frame, lost ' + m.lost + ' (re-sent ' + (m.resent || 0) + '), dropped ' + m.dropped + (m.qnow != null ? (m.qnow ? ', queue full ' + m.qnow : '') : m.qdrop ? ', queue full ' + m.qdrop : '') + (m.stall >= 60 ? ', slowest step ' + m.stall + ' ms (' + m.stall_in + ')' + parts(m.parts) : '') + (m.rate ? ', asking ' + (m.rate / 1000).toFixed(1) + ' Mbit/s' : '') + (m.reports != null ? ', ' + m.reports + ' frame reports to the console' : '') + (m.apk != null ? ', sound ' + m.apk + ' packets (lost ' + m.alost + ')' : '') + (m.pics ? ', ' + m.pics + ' cluster pictures' : '') + (st.via ? ', controls ' + st.via.direct + ' direct / ' + st.via.room + ' through the room' + (st.stale ? ' (' + st.stale + ' late ones left out)' : '') : '') + ', ' + memText() + (st.gcs ? ', tidied ' + st.gcs + 'x' : ''));
            if (st.n % 5 === 1) { st.via = null; st.stale = 0; }
            if (Date.now() - st.at < 15000 || m.dropped) this.arcade.redraw && this.arcade.redraw();
            break;
        // 0.10.36: the phones' direct links (helper 0.2.7)
        case 'peer_answer': this.arcade.api.send(m.p, { t: 'dl', a: 'answer', sdp: Buffer.from(m.sdp, 'base64').toString('utf8'), use: true }); break;
        case 'peer_guess': break;
        case 'peer_state': if (m.state === 'failed') this.log.info('xbox: P' + m.p + '\'s direct link failed after ' + m.after.toFixed(1) + ' s: the controls stay on the game room'); break;
        case 'peer_open': this.log.info('xbox: P' + m.p + '\'s controls on a direct link (' + String(m.local).split(' ').slice(4, 6).join(':') + ' <-> ' + String(m.remote).split(' ').slice(4, 6).join(':') + ', ' + m.after.toFixed(1) + ' s)'); break;
        case 'peer_end': this.log.info('xbox: P' + m.p + '\'s direct link ended (' + m.why + '; ' + m.fwd + ' controller messages on it)'); break;
        case 'din': {
            // (a controller message never ends the game: an error in it is logged, once a minute)
            let o = null; try { o = JSON.parse(m.m); } catch (e) { /* not ours */ }
            try { if (o && (o.t === 'xpad' || o.t === 'in')) this.inputMsg(m.p, o, 'direct'); } catch (e) { if (!this._dinErrAt || Date.now() - this._dinErrAt > 60000) { this._dinErrAt = Date.now(); this.log.warn('xbox: a controller message from the direct link: ' + (e && e.message)); } }
            break;
        }
        case 'error': this.log.warn('xbox: helper: ' + m.text); break;
        case 'aud': this._aud(st, m); break;
        case 'wide': break;
        case 'audio': this.log.info('xbox: sound ' + (m.mode === 'opus' ? 'to the phone as it comes (Opus, decoded by the phone)' : m.mode === 'pcm' ? 'decoded on the car, to the phone (24 kHz)' : 'off')); break;
        case 'ended': if (!ses.why) ses.why = m.why || 'the console ended it'; finish(null); break;
        default: break;
        }
    }
    /** the offer to Xbox, the answer back (GET .../sdp answers 204 until it is ready) */
    async _sdp(ses, sdp) {
        const r = await this._gs('POST', ses.path + '/sdp', {
            messageType: 'offer', sdp,
            configuration: {
                chatConfiguration: { bytesPerSample: 2, expectedClipDurationMs: 20, format: { codec: 'opus', container: 'webm' }, numChannels: 1, sampleFrequencyHz: 24000 },
                chat: { minVersion: 1, maxVersion: 1 }, control: { minVersion: 1, maxVersion: 3 }, input: { minVersion: 1, maxVersion: 9 }, message: { minVersion: 1, maxVersion: 1 }
            }
        });
        if (r.status < 200 || r.status > 299) throw fail('sending the offer', r);
        for (let i = 0; i < 60 && ses.st; i++) {
            const a = await this._gs('GET', ses.path + '/sdp');
            if (a.status === 200 && a.body && a.body.exchangeResponse) {
                const x = typeof a.body.exchangeResponse === 'string' ? JSON.parse(a.body.exchangeResponse) : a.body.exchangeResponse;
                if (!x || !x.sdp) throw new Error('Xbox did not answer the offer: ' + JSON.stringify(x).slice(0, 200));
                this.log.info('xbox: the console answered the offer');
                if (!ses.st) return;
                ses.st.sock.write('answer ' + b64(x.sdp) + '\n'); ses.st.answer = x.sdp;
                ses.st.answered = true;
                await this._ice(ses);
                return;
            }
            if (a.status !== 204 && a.status !== 200) throw fail('the answer', a);
            await sleep(500);
        }
        if (ses.st) throw new Error('no answer to the offer after 30 s');
    }
    /** our candidates to Xbox, its candidates to the helper */
    async _ice(ses) {
        const st = ses.st;
        if (!st || !st.cands.length || st.iceSent) return;
        st.iceSent = true;
        const r = await this._gs('POST', ses.path + '/ice', { messageType: 'iceCandidate', candidate: st.cands });
        if (r.status < 200 || r.status > 299) throw fail('sending the candidates', r);
        for (let i = 0; i < 60 && ses.st; i++) {
            const a = await this._gs('GET', ses.path + '/ice');
            if (a.status === 200 && a.body && a.body.exchangeResponse) {
                const list = typeof a.body.exchangeResponse === 'string' ? JSON.parse(a.body.exchangeResponse) : a.body.exchangeResponse;
                let n = 0;
                (Array.isArray(list) ? list : []).forEach((c) => {
                    const cand = String((c && c.candidate) || '');
                    if (!cand || /end-of-candidates/.test(cand) || !ses.st) return;
                    ses.st.sock.write('cand ' + b64(cand) + ' ' + ((c.sdpMid != null ? c.sdpMid : '0') || '0') + '\n'); n++;
                });
                this.log.info('xbox: ' + st.cands.length + ' candidates sent, ' + n + ' from the console');
                return;
            }
            if (a.status !== 204 && a.status !== 200) throw fail('the console\'s candidates', a);
            await sleep(500);
        }
        if (ses.st) throw new Error('no candidates from the console after 30 s');
    }

    /* ---------- 0.10.25: the picture's small copy: the blurred backdrop, and the game on the cluster ---------- */
    /** Every frame (arcade.tick): while a game streams, a small copy of its picture from the helper's frame file (a
     *  few times a second; the cluster's rate when it shows the game), the backdrop from that; returns what the
     *  cluster shows (as a Retro game's: the picture beside a panel), or null */
    tick(now) {
        const ses = this.session, st = ses && ses.st;
        if (!st || !st.vid) return null;
        this._sound(st);
        const cl = this.clusterOn && this.arcade.screens && this.arcade.screens.clusterOn();
        // the screen's backdrop (Fit): a small copy, 4 times a second
        if (this.pmode === 'fit' && now - (st.grabAt || 0) >= 250) { st.grabAt = now; try { this._grab(st); } catch (e) { this._sayOnce('grab', 'xbox: the picture\'s copy: ' + e.message); } }
        if (this.pmode === 'fit' && this.pic && now - (st.backAt || 0) >= BACK_MS) { st.backAt = now; this._blurBack(this.pic); }
        // 0.10.27: the cluster's picture, made by the helper (cut and averaged down in C: sharper than the app's copy)
        this._picAsk(st, cl);
        if (!cl) return null;
        const ms = Math.round(1000 / CLUSTER_FPS) - 4;
        if (now - (st.cpAt || 0) >= ms) { st.cpAt = now; try { this._cpic(st); } catch (e) { this._sayOnce('cpic', 'xbox: the cluster\'s picture: ' + e.message); } }
        // (no picture yet, or Fill/Fit just changed: the cluster stays the game's, its new picture a moment later)
        return { board: { title: 'Xbox', note: ses.title, sys: 'Xbox', retro: true, aspect: 16 / 9, foot: 'Xbox Cloud Gaming',
            rows: [{ name: this.st.gt || 'Player 1', color: '#3ccf4e', big: '', small: 'Playing', on: true }] }, video: this.cpic };
    }
    /** the helper's cluster copy: Fill, the band of the frame shaped like the cluster's panel (1920x648), 960 wide;
     *  Fit, all of it, 640x360 */
    _picAsk(st, on) {
        // 0.10.29 (the owner: "on the cluster can we turn off full screen and have the normal small screen"): the cluster
        // shows the game as it did (beside its panel), all of it, whatever the centre screen does
        // 0.10.32: as a 4:2:0 atlas (1.5 bytes a pixel), sized so 20 a second fit the link to the cluster (80% of its
        // budget: 5.5 MB a second as shipped -> 480x270); an older helper (no fmt=yuv) sends RGBA: read as such
        const kb = (this.arcade.screens && this.arcade.screens.budgetKb && this.arcade.screens.budgetKb()) || 5500;
        const yuv = !(this.arcade.screens && this.arcade.screens.yuvOk && !this.arcade.screens.yuvOk()), bpp = yuv ? 1.5 : 4;
        const sz = CLUSTER_SIZES.find((q) => q[0] * q[1] * bpp * CLUSTER_FPS <= kb * 1024 * 0.8) || CLUSTER_SIZES[CLUSTER_SIZES.length - 1];
        const v = st.vid, want = on && v ? 'pic ' + sz[0] + ' ' + sz[1] + ' 0 0 ' + (v.sw || v.w) + ' ' + (v.sh || v.h) + ' ms=' + Math.round(1000 / CLUSTER_FPS) + (yuv ? ' fmt=yuv' : '') : 'pic off';
        if (want === st.picCmd) return;
        st.picCmd = want; this.cpic = null;
        try { st.sock.write(want + '\n'); } catch (e) { /* gone */ }
    }
    /** <frame file>-pic: a 32-byte header (u32 'XPIC', 1, w, h, seq: odd while written), then w x h RGBA */
    _cpic(st) {
        if (!st.pfd) { try { st.pfd = fs.openSync(st.vid.path + '-pic', 'r'); } catch (e) { st.pfd = 0; return; } }
        if (st.pfd < 0) return;
        const hd = st.phd || (st.phd = Buffer.alloc(32));
        if (fs.readSync(st.pfd, hd, 0, 32, 0) < 32 || hd.readUInt32LE(0) !== 0x43495058) return;
        const w = hd.readUInt32LE(8), h = hd.readUInt32LE(12), seq = hd.readUInt32LE(16), yuv = hd.readUInt32LE(20) === 1;
        if ((seq & 1) || seq === st.pseq || w < 16 || h < 16 || w > 1920 || h > 1080) return;
        const n = yuv ? w * h * 3 / 2 : w * h * 4;
        let c = this.cpic;
        if (!c || c.w !== w || c.h !== h || c.yuv !== yuv) c = this.cpic = { w, h, rgba: Buffer.alloc(n), n: 0, aspect: 16 / 9, pic: true, smooth: true, yuv };
        if (fs.readSync(st.pfd, c.rgba, 0, n, 32) < n) return;
        if (fs.readSync(st.pfd, hd, 16, 4, 16) < 4 || hd.readUInt32LE(16) !== seq) return;          // written over meanwhile: the next one
        st.pseq = seq; c.n++;
    }
    /* ---------- 0.10.27: the game's sound, to one phone (the same one as a Retro game's: retro.js soundTo) ---------- */
    _sound(st) {
        const p = this.arcade.retro && this.arcade.retro.soundTo ? this.arcade.retro.soundTo() : 0;
        const pl = p ? this.arcade.players[p] : null;
        const mode = !pl ? 'off' : pl.opus ? 'opus' : 'pcm';
        if (p === st.sndP && mode === st.sndMode) return;
        if (p !== st.sndP) this.log.info('xbox: sound ' + (p ? 'to ' + (pl.name || 'P' + p) + '\'s phone' : 'off (no phone with its speaker on)'));
        const was = st.sndP;
        st.sndP = p; st.sndMode = mode;
        [was, p].forEach((x) => { if (x && this.arcade._phoneMode) this.arcade._phoneMode(x); });      // its "Game sound on this phone"
        try { st.sock.write('audio ' + mode + '\n'); } catch (e) { /* gone */ }
    }
    _aud(st, m) {
        const p = st.sndP;
        if (!p) return;
        if (m.o) { this.arcade.link.send({ to: p, t: 'xau', o: m.o, q: m.q }); st.sndB = (st.sndB || 0) + m.o.reduce((a, x) => a + x.length, 0); }
        else if (m.m) { this.arcade.link.send({ to: p, t: 'aud', d: m.m, n: m.n, r: m.r || 24000 }); st.sndB = (st.sndB || 0) + m.m.length; }
    }
    _sndLog(st, end) {
        if (!st.sndP || !st.sndB) return;
        const s = (Date.now() - (st.sndAt || st.at)) / 1000;
        this.log.info('xbox: sound to P' + st.sndP + ' (' + st.sndMode + '): ' + Math.round(st.sndB / 1024 / Math.max(1, s)) + ' KB/s' + (end ? ' (ended)' : ''));
        st.sndB = 0; st.sndAt = Date.now();
    }
    _sayOnce(k, t) { this.said = this.said || {}; if (!this.said[k]) { this.said[k] = 1; this.log.warn(t); } }
    /** the newest frame of the helper's frame file (mgu-render protocol 4: a 64-byte header, then slots of I420 or
     *  NV12), every PIC step-th pixel to RGBA */
    _grab(st) {
        if (!st.fd) { try { st.fd = fs.openSync(st.vid.path, 'r'); } catch (e) { st.fd = -1; this._sayOnce('fd', 'xbox: can\'t read the frame file (' + e.message + '): no backdrop or cluster picture'); } }
        if (st.fd < 0) return;
        const hd = st.hd || (st.hd = Buffer.alloc(64));
        if (fs.readSync(st.fd, hd, 0, 64, 0) < 64) return;
        const W = (k) => hd.readUInt32LE(k * 4);
        if (W(0) !== 0x4656474d) return;
        const w = W(2), h = W(3), seq = W(4), slot = W(5), ns = W(6), bt709 = W(7) === 1, full = W(8) === 1, nv12 = W(9) === 1;
        if (seq === st.seq || w < 16 || h < 16 || w > 4096 || h > 4096 || slot >= ns) return;
        const fsz = w * h * 3 / 2;
        if (!st.buf || st.buf.length !== fsz) st.buf = Buffer.alloc(fsz);
        if (fs.readSync(st.fd, st.buf, 0, fsz, 64 + slot * fsz) < fsz) return;
        const k = Math.max(1, Math.round(w / PIC_W)), pw = Math.floor(w / k) & ~1, ph = Math.floor(h / k) & ~1;
        let pic = this.pic;
        if (!pic || pic.w !== pw || pic.h !== ph) pic = this.pic = { w: pw, h: ph, rgba: new Uint8Array(pw * ph * 4), n: 0, aspect: w / h };
        const kr = bt709 ? 1.5748 : 1.402, kgu = bt709 ? 0.1873 : 0.344136, kgv = bt709 ? 0.4681 : 0.714136, kb = bt709 ? 1.8556 : 1.772;
        const b = st.buf, o = pic.rgba, cw = w >> 1, ub = w * h, vb = ub + cw * (h >> 1);
        const cl = (x) => (x < 0 ? 0 : x > 255 ? 255 : x | 0);
        for (let y = 0, i = 0; y < ph; y++) {
            const sy = y * k, cy = sy >> 1;
            for (let x = 0; x < pw; x++, i += 4) {
                const sx = x * k, ci = cy * cw + (sx >> 1);
                let Y = b[sy * w + sx], U = (nv12 ? b[ub + ci * 2] : b[ub + ci]) - 128, V = (nv12 ? b[ub + ci * 2 + 1] : b[vb + ci]) - 128;
                if (!full) { Y = (Y - 16) * 1.164; U *= 1.138; V *= 1.138; }
                o[i] = cl(Y + kr * V); o[i + 1] = cl(Y - kgu * U - kgv * V); o[i + 2] = cl(Y + kb * U); o[i + 3] = 255;
            }
        }
        st.seq = seq; pic.n++;
    }
    /** the backdrop: the picture shrunk to BACK_H rows (the screen's shape), blurred (two box blurs each way) and
     *  dimmed, as Retro's (retro.js _blurBack) */
    _blurBack(pic) {
        const sw = pic.w, sh = pic.h, src = pic.rgba, bh = BACK_H, bw = Math.max(8, Math.min(160, Math.round(bh * (this.backAspect || 3))));
        if (!this.back || this.back.length !== bw * bh * 4) { this.back = new Uint8Array(bw * bh * 4); this.backTmp = new Float32Array(bw * bh * 3); this.backLine = new Float32Array(Math.max(bw, bh) * 3); }
        const out = this.back, t = this.backTmp, line = this.backLine;
        let cw = sw, ch = sw * bh / bw;
        if (ch > sh) { ch = sh; cw = sh * bw / bh; }
        const ox = (sw - cw) / 2, oy = (sh - ch) / 2, kx = cw / bw, ky = ch / bh;
        for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
            let r = 0, g = 0, bl = 0;
            for (let s2 = 0; s2 < 4; s2++) {
                const px = Math.min(sw - 1, (ox + (x + 0.25 + (s2 & 1) * 0.5) * kx) | 0), py = Math.min(sh - 1, (oy + (y + 0.25 + (s2 >> 1) * 0.5) * ky) | 0), i = (py * sw + px) * 4;
                r += src[i]; g += src[i + 1]; bl += src[i + 2];
            }
            const o = (y * bw + x) * 3; t[o] = r / 4; t[o + 1] = g / 4; t[o + 2] = bl / 4;
        }
        const blur = (n, stride, start) => {
            for (let i = 0; i < n; i++) { const o = (start + i * stride) * 3; line[i * 3] = t[o]; line[i * 3 + 1] = t[o + 1]; line[i * 3 + 2] = t[o + 2]; }
            for (let i = 0; i < n; i++) {
                let r = 0, g = 0, bl = 0, c = 0;
                for (let q = -2; q <= 2; q++) { const j = i + q; if (j < 0 || j >= n) continue; r += line[j * 3]; g += line[j * 3 + 1]; bl += line[j * 3 + 2]; c++; }
                const o = (start + i * stride) * 3; t[o] = r / c; t[o + 1] = g / c; t[o + 2] = bl / c;
            }
        };
        for (let pass = 0; pass < 2; pass++) { for (let y = 0; y < bh; y++) blur(bw, 1, y * bw); for (let x = 0; x < bw; x++) blur(bh, bw, x); }
        // dimmed to 45%, tinted toward a dark green (Retro's tints toward the Arcade's purple)
        for (let i = 0, o = 0; i < bw * bh; i++, o += 4) { out[o] = t[i * 3] * 0.45 + 6 * 0.55; out[o + 1] = t[i * 3 + 1] * 0.45 + 18 * 0.55; out[o + 2] = t[i * 3 + 2] * 0.45 + 9 * 0.55; out[o + 3] = 255; }
        R.setImage(XBACK, bw, bh, out);
        this.backOk = true;
    }
    /* ---------- 0.10.26: the controllers: the phones' gamepad screens and Bluetooth controllers ---------- */
    playing() { const st = this.session && this.session.st; return !!(st && st.vid); }
    /** a phone's controller: d.b its touch buttons (the Retro pad's bits: up 1 down 2 left 4 right 8 A 16 B 32 Start 64
     *  Select 128 X 256 Y 512 L 1024 R 2048), d.x a controller on it ([buttons as Xbox's, LX, LY, RX, RY, LT, RT]; null
     *  when it went). All phones together make controller 1; to the helper when it changes. */
    input(p, d) {
        const st = this.session && this.session.st;
        if (!st || !st.sock || !st.vid || !d) return;
        const pads = this.pads || (this.pads = {}), c = pads[p] || (pads[p] = { t: 0, x: null });
        if (d.b != null) c.t = d.b | 0;
        if (d.x !== undefined) c.x = Array.isArray(d.x) && d.x.length === 7 ? d.x.map((v) => Number(v) || 0) : null;
        this._padOut(st);
    }
    /** 0.10.36: a controller message from a phone, through the game room ('room') or its direct link ('direct'):
     *  q is the phone's count, so an older one arriving after a newer (the room is slower) is left out */
    inputMsg(p, m, via) {
        const st = this.session && this.session.st;
        if (!st || !m) return;
        // 0.10.37: its own name (st.seq is the cluster picture's count: on the owner's car "Cannot create property '1'
        // on number" ended every game as the phone's link opened)
        const seq = st.inSeq || (st.inSeq = {}), now = Date.now();
        if (typeof m.q === 'number') {
            const l = seq[p];
            if (l && m.q <= l.q && now - l.at < 1500) { st.stale = (st.stale || 0) + 1; return; }
            seq[p] = { q: m.q, at: now };
        }
        const c = st.via || (st.via = { direct: 0, room: 0 });
        c[via] = (c[via] || 0) + 1;
        this.input(p, m.d);
    }
    /** 0.10.36: a phone's direct link for the controls (its offer, or stop), to the helper while a game streams */
    dlOn(p, m) {
        const st = this.session && this.session.st;
        if (m.a === 'stop') { if (st && st.sock) try { st.sock.write('dpeer_stop ' + p + '\n'); } catch (e) { /* gone */ } return; }
        if (m.a !== 'offer') return;
        if (!st || !st.sock || typeof m.sdp !== 'string' || m.sdp.length > 30000) { this.arcade.api.send(p, { t: 'dl', a: 'none', use: true }); return; }
        try { st.sock.write('dpeer ' + p + ' ' + Buffer.from(m.sdp, 'utf8').toString('base64') + '\n'); } catch (e) { /* gone */ }
        this.log.info('xbox: P' + p + '\'s phone asks for a direct link (' + ((m.sdp.match(/ typ (host|srflx|relay)/g) || []).map((x) => x.slice(5)).join(', ') || 'no addresses') + ')');
    }
    padGone(p) { if (this.pads && this.pads[p]) { delete this.pads[p]; const st = this.session && this.session.st; if (st && st.sock) this._padOut(st); } }
    _padOut(st) {
        let m = 0; const ax = [0, 0, 0, 0], tr = [0, 0];
        const big = (a, b) => (Math.abs(b) > Math.abs(a) ? b : a);
        Object.keys(this.pads || {}).forEach((k) => {
            const c = this.pads[k], t = c.t;
            // touch: the D-pad as the D-pad and the left stick (a racing game steers with the stick), the face buttons by
            // where they are (the phone labels them as an Xbox controller: the Retro pad's A right = B, B bottom = A,
            // X top = Y, Y left = X), Start =
            // Menu, Select = View, L and R as the triggers (brake and gas)
            [[1, 256], [2, 512], [4, 1024], [8, 2048], [16, 32], [32, 16], [64, 4], [128, 8], [256, 128], [512, 64]].forEach((q) => { if (t & q[0]) m |= q[1]; });
            if (t & 4) ax[0] = -32767; if (t & 8) ax[0] = 32767; if (t & 1) ax[1] = 32767; if (t & 2) ax[1] = -32767;
            if (t & 1024) tr[0] = 65535; if (t & 2048) tr[1] = 65535;
            if (c.x) { m |= c.x[0] & 0xffff; for (let i = 0; i < 4; i++) ax[i] = big(ax[i], c.x[1 + i]); tr[0] = Math.max(tr[0], c.x[5]); tr[1] = Math.max(tr[1], c.x[6]); }
        });
        const line = 'pad ' + [m].concat(ax.map(Math.round), tr.map(Math.round)).join(' ');
        if (line === st.padLine) return;
        st.padLine = line; st.pads = (st.pads || 0) + 1;
        try { st.sock.write(line + '\n'); } catch (e) { /* gone */ }
    }
    _setting(k) { try { return this.arcade.ctx.settings && this.arcade.ctx.settings.get(k); } catch (e) { return undefined; } }
    /** 0.10.41: the sharpening (0 off, 40 light, 80 strong): the car's video chip's detail enhancement */
    _sharpSetting() { const v = parseInt(this._setting('xboxSharp'), 10); return v >= 0 && v <= 100 ? v : 0; }   // (0.10.42: off unless chosen)
    /** 0.10.40: the picture size from the setting xboxRes ('720', '1080', '1440'; before it, xboxHd false: 720) */
    _resSetting() {
        const g = (k) => { try { return this.arcade.ctx.settings && this.arcade.ctx.settings.get(k); } catch (e) { return undefined; } };
        const r = parseInt(g('xboxRes'), 10);
        if (RES.indexOf(r) >= 0) return r;
        return 720;                                 // 0.10.41: 720p unless chosen (1080p held the car up: the owner's logs of Dec 17)
    }
    /** 0.10.40 (the owner: "can we have a toggable option to switch through resolutions"): the Quality button, 720p ->
     *  1080p -> 1440p -> 720p (or the one named). Kept as the setting; during a game the helper asks the console for it
     *  at once (VideoPreference and userRequestedResolutionUpdate), and the log says whether the console follows. A
     *  game started at 720p asks as an Android browser, which Xbox may keep at 720p until the next game. */
    setRes(res) {
        const cur = this.res || this._resSetting();
        const next = RES.indexOf(res) >= 0 ? res : RES[(RES.indexOf(cur) + 1) % RES.length];
        this.res = next;
        try { if (this.arcade.ctx.settings && this.arcade.ctx.settings.set) this.arcade.ctx.settings.set('xboxRes', String(next)); } catch (e) { /* kept for now */ }
        const st = this.session && this.session.st;
        if (st && st.sock && st.vid) {
            // 0.10.41: sent 1.5 s after the last tap, so stepping through the sizes asks only for the one stopped at (the
            // owner's log of Dec 17 17:10: 1440p asked, then 720p 1.7 s later, before the console could change)
            clearTimeout(this._resTimer);
            this._resTimer = setTimeout(() => {
                if (!this.session || this.session.st !== st || !st.sock) return;
                const smooth = !(this.arcade.ctx.settings && this.arcade.ctx.settings.get('xboxSmooth') === false);
                st.res = next; st.resAt = Date.now(); st.kbps = RES_KBPS[next][smooth ? 0 : 1]; wantRes = next;
                const at = st.resAt, hNow = () => st.vid.sh || st.vid.h;
                if (Math.abs(hNow() - next) <= 8) { st.resAt = 0; this.log.info('xbox: the console already sends ' + next + 'p'); return; }
                try { st.sock.write('res ' + next + ' kbps=' + st.kbps + '\n'); } catch (e) { /* gone */ }
                // the console took 20-25 s to change (the owner's log of Dec 17 18:33 and 18:36), also in a game begun at 720p
                setTimeout(() => { if (this.session && this.session.st === st && st.resAt === at && Math.abs(hNow() - next) > 8) { this.log.info('xbox: the console still sends ' + (st.vid.sw || st.vid.w) + 'x' + (st.vid.sh || st.vid.h) + ' 40 s after ' + next + 'p was asked (this game may not offer it)'); st.resAt = 0; } }, 40000);
            }, 1500);
        } else this.log.info('xbox: quality ' + next + 'p (from the next game)');
        this.ovUntil = Date.now() + 4000;
        this._push();
    }
    /** the game on the cluster: on/off from the car's screen or the phone (starts as the "Xbox game on the cluster" setting) */
    toggleFill(on) { this.setPicture(on == null ? null : on ? 'fill' : 'fit'); }
    /** Fill -> Fit -> Stretch -> Fill (or the one named) */
    setPicture(mode) {
        this.pmode = PMODES.indexOf(mode) >= 0 ? mode : PMODES[(PMODES.indexOf(this.pmode) + 1) % PMODES.length];
        this.fill = this.pmode === 'fill';
        this.adj.mode = this.pmode;
        try { fs.writeFileSync(this.afile, JSON.stringify(this.adj)); } catch (e) { /* kept for now */ }
        this.log.info('xbox: the picture: ' + PDESC[this.pmode]);
        try { if (this.arcade.ctx.settings && this.arcade.ctx.settings.set) this.arcade.ctx.settings.set('xboxFill', this.fill); } catch (e) { /* kept for now */ }
        this.ovUntil = Date.now() + 4000;
        this._push();
    }
    toggleCluster(on) {
        this.clusterOn = on == null ? !this.clusterOn : !!on;
        this.log.info('xbox: the game on the cluster ' + (this.clusterOn ? 'on' : 'off'));
        this._push();
    }

    _qr(cv, x, y, side, url) {
        if (!this.qrM || this.qrM.url !== url) { try { const m = qr.encode(url); this.qrM = { url, m, runs: qr.runs(m) }; } catch (e) { this.qrM = { url, m: null }; } }
        cv.roundRect(x, y, side, side, 14, '#ffffff');
        const m = this.qrM.m;
        if (!m) return;
        const s = (side - 24) / m.size;
        this.qrM.runs.forEach((r) => cv.fillRect(x + 12 + r[0] * s, y + 12 + r[1] * s, r[2] * s + 0.6, s + 0.6, '#000000'));
    }
    /** the car's screen while signing in or starting a game */
    render(cv, box, A) {
        const sv = this.session && this.session.st;
        if (sv && sv.vid && cv.video) { this._renderPlay(cv, box, A, sv); return; }
        cv.fillRect(box.x, box.y, box.w, box.h, '#0b0b10');
        const cx = box.x + box.w / 2, green = '#3ccf4e';
        cv.text('XBOX CLOUD GAMING', box.x + 40, box.y + 70, 34, green, A.T({ font: 'bold' }));
        const st = this.st, ses = st.session;
        let y = box.y + 130;
        const line = (t, size, col) => { cv.text(t, box.x + 40, y, size, col || A.C.txt, A.T({})); y += size + 14; };
        if (st.phase === 'code' && st.code) {
            line('On your phone, open microsoft.com/link and enter:', 24);
            cv.text(st.code, box.x + 40, y + 46, 64, '#ffffff', A.T({ font: 'bold' })); y += 90;
            line('then sign in with the account that has Game Pass Ultimate.', 22, A.C.dim);
            this._qr(cv, box.x + box.w - 300, box.y + 70, 240, st.link || 'https://www.microsoft.com/link');
        } else if (ses) {
            line(ses.title, 34, '#ffffff');
            const words = String(ses.state || '').split(' '); let l = '';
            words.forEach((w) => { if ((l + ' ' + w).length > 70) { line(l, 24, ses.err ? A.C.red : ses.ok ? green : A.C.txt); l = w; } else l = l ? l + ' ' + w : w; });
            if (l) line(l, 24, ses.err ? A.C.red : ses.ok ? green : A.C.txt);
            if (ses.secs) line(ses.secs + ' s', 20, A.C.dim);
        } else {
            line(st.signed ? 'Signed in as ' + st.gt : 'Not signed in', 28, '#ffffff');
            if (st.note) line(st.note.slice(0, 110), 20, A.C.dim);
            line('Use your phone: Retro, then Xbox.', 20, A.C.dim);
        }
        const bx = box.x + box.w - 152, by = box.y + box.h - 64;
        cv.roundRect(bx, by, 132, 44, 22, '#2a2050');
        cv.text(ses && this.session ? 'Stop' : 'Back', bx + 66, by + 29, 18, A.C.txt, A.T({ align: 'center' }));
        cv.target(bx, by, 132, 44, () => { if (this.session) this.stop('Stop pressed on the screen'); else { this.arcade.view = 'lobby'; this.arcade.section = 'cloud'; } }, 'xcloud:back', 20);
    }
    /** 0.10.27 (the owner: "full screen on the centre screen as well"): the game over the whole screen, in screen
     *  pixels: Fill, as wide as the screen and its top and bottom cut off (16:9 on 1920x720: a third of its height);
     *  Fit, all of it, as high as the screen, its own blurred picture either side. A tap anywhere shows the controls
     *  for 6 s (and the first 6 s): the game, its numbers, Fill/Fit, Cluster, Stop. */
    _renderPlay(cv, box, A, sv) {
        const pl = cv.place, now = Date.now();
        // what of the screen is the app's: below the HMI's title strip, right of its back arrow column (kit
        // display.js HMI.left, FULL.headH); the canvas's own place on the standard layout
        const R = !pl ? { x: 0, y: 0, w: 1600, h: box.y + box.h + 6 } : pl.full ? { x: HMI_LEFT, y: HMI_HEAD, w: pl.w - HMI_LEFT, h: pl.h - HMI_HEAD } : { x: pl.x, y: pl.y, w: pl.w, h: pl.h };
        if (pl) cv.xf(1, 0, 0);
        cv.fillRect(R.x, R.y, R.w, R.h, '#000000');
        // the picture's rect: Fill as wide as the screen, Fit as high; then the owner's size and place (Adjust screen)
        // 0.10.31: Stretch: the helper makes the frames wider, to the screen's shape (2.87:1 here); the picture's shape
        // is the frames' (an older helper keeps 16:9: Stretch is then Fit)
        const wantWide = this.pmode === 'stretch' ? Math.max(100, Math.min(200, Math.round(R.w / R.h / (16 / 9) * 100))) : 100;
        if (sv.wideAsk !== wantWide && sv.sock) { sv.wideAsk = wantWide; try { sv.sock.write('wide ' + wantWide + '\n'); } catch (e) { /* gone */ } }
        const asp = sv.vid && sv.vid.w && sv.vid.h ? sv.vid.w / sv.vid.h : 16 / 9;
        const base = this.fill ? { w: R.w, h: Math.round(R.w / asp) } : { w: Math.min(R.w, Math.round(R.h * asp)), h: Math.min(R.h, Math.round(R.w / asp)) };
        const k = Math.max(0.5, Math.min(1.5, (this.adj.size || 100) / 100)), vw = Math.round(base.w * k), vh = Math.round(base.h * k);
        const V = { x: R.x + Math.round((R.w - vw) / 2) + (this.adj.x | 0), y: R.y + Math.round((R.h - vh) / 2) + (this.adj.y | 0), w: vw, h: vh };
        this.vrect = V;
        if (this.fill) {
            cv.clip(R.x, R.y, R.w, R.h);
            cv.video(XVID, V.x, V.y, V.w, V.h, 0);
            cv.noclip();
            this.sides = null;
        } else {
            this.backAspect = R.w / R.h;
            if (this.backOk) { cv.image(XBACK, R.x, R.y, R.w, R.h); cv.fillRect(R.x, R.y, R.w, R.h, '#04080540'); }
            cv.clip(R.x, R.y, R.w, R.h);
            cv.video(XVID, V.x, V.y, V.w, V.h, 0);
            cv.noclip();
            const vx = Math.max(R.x, V.x), w = Math.min(R.x + R.w, V.x + V.w) - vx;
            // 0.10.29: the sides, in the page's pixels: the controls go there, never over the game
            const s = pl ? pl.scale : 1, ox = pl ? pl.ox : 0;
            this.sides = { l: (R.x - ox) / s, r: (vx - ox) / s, r2: (vx + w - ox) / s, end: (R.x + R.w - ox) / s };
        }
        // adjusting: the picture's edges, so they can be lined up with the screen's
        if (this.adjusting) cv.strokeRoundRect(V.x + 2, V.y + 2, V.w - 4, V.h - 4, 4, 4, '#3ccf4e');
        if (pl) cv.xf();
        if (this.adjusting) { this._adjustPanel(cv, A); return; }
        // the controls (logical pixels). 0.10.29: Fit: always, either side of the game (the owner's photo: the bar
        // across the top hid the top of the picture, "the fit cropped a lot off"); Fill: a bar over the top on a tap
        if (!this.fill && this.sides && this.sides.r - this.sides.l > 180) { this._sideControls(cv, A, sv, box); return; }
        const ov = now < (this.ovUntil || 0);
        if (ov) {
            const top = 14, bh = 64;
            cv.roundRect(10, top, 1580, bh + 16, 22, '#000000b0');
            cv.roundRect(28, top + 26, 80, 28, 14, '#107c10');
            cv.text('XBOX', 68, top + 46, 17, '#ffffff', A.T({ font: 'bold', align: 'center' }));
            let t = String(this.session.title || '');
            while (t.length > 4 && cv.textWidth(t, 26, A.T({ font: 'bold' })) > 420) t = t.slice(0, -2);
            if (t !== String(this.session.title || '')) t += '…';
            cv.text(t, 124, top + 36, 26, '#ffffff', A.T({ font: 'bold' }));
            const s = sv.stats;
            cv.text(s ? s.fps.toFixed(0) + ' fps · ' + (s.kbps / 1000).toFixed(1) + ' Mbit/s' + (s.lost ? ' · lost ' + s.lost : '') : 'Starting…', 124, top + 64, 17, A.C.dim, A.T({}));
            const B = (x, w, label, sub, col, run, key) => {
                cv.roundRect(x, top + 10, w, bh - 4, 18, col);
                cv.text(label, x + w / 2, top + (sub ? 36 : 48), 19, '#ffffff', A.T({ font: 'bold', align: 'center' }));
                if (sub) cv.text(sub, x + w / 2, top + 58, 15, '#d7ffd9', A.T({ align: 'center' }));
                cv.target(x, top + 10, w, bh - 4, run, key, 18);
            };
            // 0.10.45: narrower, with Settings and the join QR
            B(568, 150, QBTN(this.res || this._resSetting())[0], QBTN(this.res || this._resSetting())[1], '#1a201b', () => this.setRes(), 'xcloud:res');
            B(726, 150, 'Adjust screen', 'size and place', '#1a201b', () => { this.adjusting = true; }, 'xcloud:adjust');
            B(884, 150, PBTN[this.pmode][0], PBTN[this.pmode][1], '#1a201b', () => this.setPicture(), 'xcloud:fill');
            B(1042, 120, 'Cluster', this.clusterOn ? 'On' : 'Off', this.clusterOn ? '#107c10' : '#1a201b', () => { this.toggleCluster(); this.ovUntil = Date.now() + 4000; }, 'xcloud:cluster');
            B(1170, 120, 'Settings', '', '#1a201b', () => this.arcade.openSettings(), 'xcloud:settings');
            B(1298, 120, 'Join', this.qrShow ? 'close' : 'QR code', this.qrShow ? '#107c10' : '#1a201b', () => { this.qrShow = !this.qrShow; this.ovUntil = Date.now() + 6000; }, 'xcloud:qr');
            B(1426, 146, 'Stop', '', '#c42b1c', () => this.stop('Stop pressed on the screen'), 'xcloud:stop');
        }
        if (this.qrShow) this._qrPanel(cv, { x: 10, y: 100, w: 1580, h: 520 + (cv.extra || 0) - 110 });
        // anywhere else: the controls
        cv.target(0, 0, 1600, 520 + (cv.extra || 0), () => { this.ovUntil = Date.now() + 6000; this.arcade.redraw && this.arcade.redraw(); }, 'xcloud:show', 0);
    }
}
/* (a method, put on the class below: the Fit view's controls, left and right of the game) */
function sideControls(cv, A, sv) {
    const sd = this.sides, top = 24, bottom = 520 + (cv.extra || 0) - 14;
    const lx = sd.l + 12, lw = sd.r - sd.l - 24, rx = sd.r2 + 12, rw = sd.end - sd.r2 - 24;
    // left: the game
    cv.roundRect(lx, top + 6, 80, 28, 14, '#107c10');
    cv.text('XBOX', lx + 40, top + 26, 17, '#ffffff', A.T({ font: 'bold', align: 'center' }));
    const words = String(this.session.title || '').split(' '), lines = [];
    let line = '';
    words.forEach((wd) => { if (cv.textWidth(line ? line + ' ' + wd : wd, 24, A.T({ font: 'bold' })) > lw && line) { lines.push(line); line = wd; } else line = line ? line + ' ' + wd : wd; });
    if (line) lines.push(line);
    let ly = top + 72;
    lines.slice(0, 4).forEach((l) => { cv.text(A.fit(cv, l, lw, 24, 'bold'), lx, ly, 24, '#ffffff', A.T({ font: 'bold' })); ly += 30; });
    const s = sv.stats;
    if (s) { ly += 8; [s.fps.toFixed(0) + ' fps', (s.kbps / 1000).toFixed(1) + ' Mbit/s', s.lost ? 'lost ' + s.lost : 'no loss'].forEach((t) => { cv.text(t, lx, ly, 18, '#c9d6ca', A.T({})); ly += 25; }); }
    // right: the picture, the cluster, Stop
    const bh = 64, gap = 14;
    const B = (y, label, sub, col, run, key) => {
        cv.roundRect(rx, y, rw, bh, 20, col);
        cv.text(label, rx + rw / 2, y + (sub ? 28 : 40), 19, '#ffffff', A.T({ font: 'bold', align: 'center' }));
        if (sub) cv.text(sub, rx + rw / 2, y + 50, 15, '#d7ffd9', A.T({ align: 'center' }));
        cv.target(rx, y, rw, bh, run, key, 20);
    };
    B(top + 6, PBTN[this.pmode][0], PBTN[this.pmode][1], '#000000a0', () => this.setPicture(), 'xcloud:fill');
    B(top + 6 + bh + gap, 'Cluster', this.clusterOn ? 'On' : 'Off', this.clusterOn ? '#107c10' : '#000000a0', () => this.toggleCluster(), 'xcloud:cluster');
    B(top + 6 + 2 * (bh + gap), 'Adjust screen', 'size and place', '#000000a0', () => { this.adjusting = true; }, 'xcloud:adjust');
    B(top + 6 + 3 * (bh + gap), QBTN(this.res || this._resSetting())[0], QBTN(this.res || this._resSetting())[1], '#000000a0', () => this.setRes(), 'xcloud:res');
    // 0.10.45: Settings and the join QR here too (the owner, during a game: "settings and the qr drop down here as well")
    const hy = top + 6 + 4 * (bh + gap), hw = (rw - gap) / 2;
    const H = (x, label, sub, on, run, key) => {
        cv.roundRect(x, hy, hw, bh, 20, on ? '#107c10' : '#000000a0');
        cv.text(label, x + hw / 2, hy + (sub ? 28 : 40), 19, '#ffffff', A.T({ font: 'bold', align: 'center' }));
        if (sub) cv.text(sub, x + hw / 2, hy + 50, 15, '#d7ffd9', A.T({ align: 'center' }));
        cv.target(x, hy, hw, bh, run, key, 20);
    };
    H(rx, 'Settings', '', false, () => this.arcade.openSettings(), 'xcloud:settings');
    H(rx + hw + gap, 'Join', this.qrShow ? 'close' : 'QR code', this.qrShow, () => { this.qrShow = !this.qrShow; }, 'xcloud:qr');
    B(bottom - bh, 'Stop', '', '#c42b1c', () => this.stop('Stop pressed on the screen'), 'xcloud:stop');
    if (this.qrShow) this._qrPanel(cv, { x: 0, y: top, w: rx - 12, h: bottom - top });
}
/** 0.10.45: the Arcade's join panel (QR, room, the four places) over the game; a tap on it closes it */
function qrPanel(cv, box) {
    this.arcade._joinPanel(cv, box);
    const pw = 520;
    cv.target(box.x + box.w - pw, box.y, pw, box.h, () => { this.qrShow = false; }, 'xcloud:qr:close', 18);
}
/* 0.10.46: memory. The car stops the app past its memory threshold (192 MB: build.py's memoryThresholdKB): the owner's
 * log of Dec 17 showed "shutdown requested by MainApp" at 221-224 MB four times, each in or just after an Xbox game,
 * and the app back 3 s later ("the app crashed"). Node 8 frees Buffers only when its collector runs, which a quiet
 * JavaScript heap seldom makes it do, so the stream's buffers (sound, the cluster's pictures, the links) pile up. */
let gcFn = null;
function gcNow() {
    if (!gcFn) {
        if (typeof global.gc === 'function') gcFn = global.gc;
        else { try { require('v8').setFlagsFromString('--expose_gc'); gcFn = require('vm').runInNewContext('gc'); } catch (e) { gcFn = () => {}; } }
    }
    try { gcFn(); } catch (e) { /* ignore */ }
}
function memText() {
    const m = process.memoryUsage(), mb = (v) => Math.round(v / 1048576);
    return 'memory ' + mb(m.rss) + ' MB (heap ' + mb(m.heapUsed) + ', buffers ' + mb(m.external) + ')';
}
/** each stats (2 s): past 110 MB, the collector (at most every 4 s); past 160 MB, said in the log with what holds it */
function memCheck(st) {
    const rss = process.memoryUsage().rss, now = Date.now();
    if (rss > 110 * 1048576 && now - (st.gcAt || 0) > 4000) {
        st.gcAt = now; gcNow(); st.gcs = (st.gcs || 0) + 1;
        const after = process.memoryUsage().rss;
        if (after > 160 * 1048576 && now - (st.memWarn || 0) > 30000) {
            st.memWarn = now;
            this.log.warn('xbox: the app at ' + Math.round(after / 1048576) + ' MB after tidying (the car closes it near 192 MB): ' + memText() + this._backlogs());
        }
    }
}
/** what waits to be sent (bytes queued on the app's sockets): a slow reader makes Node keep what it could not send */
function backlogs() {
    const parts = [];
    try {
        (process._getActiveHandles ? process._getActiveHandles() : []).forEach((h) => {
            const n = h && (h.writableLength != null ? h.writableLength : h._writableState && h._writableState.length);
            if (n > 65536) parts.push((h.remotePort ? 'port ' + h.remotePort : h._pipeName || h.path || 'socket') + ' ' + Math.round(n / 1024) + ' KB');
        });
    } catch (e) { /* ignore */ }
    return parts.length ? '; waiting to be sent: ' + parts.join(', ') : '';
}
function sdpSummary(sdp) {
    return String(sdp || '').split(/\r?\n/).filter((l) => /^m=|^a=rtpmap|^a=setup|^a=fingerprint|^a=ice-options/.test(l)).map((l) => l.slice(0, 60)).join('; ').slice(0, 600);
}
XCloud.prototype._sideControls = sideControls;
XCloud.prototype._qrPanel = qrPanel;
XCloud.prototype._memCheck = memCheck;
XCloud.prototype._backlogs = backlogs;
/** 0.10.30 (the owner: "the fit to screen on the gameplay is still cut out maybe we need to add a setting like screens
 *  where user can adjust the size"): size and place, live, the picture's edges outlined; kept in xcloud_screen.json */
XCloud.prototype._adjustPanel = function (cv, A) {
    const a = this.adj, pw = 620, ph = 280, x = 800 - pw / 2, y = 110;
    cv.roundRect(x, y, pw, ph, 22, '#000000d8');
    cv.strokeRoundRect(x, y, pw, ph, 22, 2, '#3ccf4e');
    cv.text('Adjust screen', x + 24, y + 38, 24, '#ffffff', A.T({ font: 'bold' }));
    cv.text('Line the green edge up with your screen', x + 24, y + 64, 15, '#c9d6ca', A.T({}));
    const save = () => { try { fs.writeFileSync(this.afile, JSON.stringify(this.adj)); } catch (e) { /* kept for now */ } };
    const B = (bx, by, w, label, run, key, col) => {
        cv.roundRect(bx, by, w, 50, 16, col || '#1d2620');
        cv.text(label, bx + w / 2, by + 32, 18, '#ffffff', A.T({ font: 'bold', align: 'center' }));
        cv.target(bx, by, w, 50, () => { run(); save(); }, key, 16);
    };
    const r1 = y + 84, r2 = y + 144, r3 = y + ph - 60;
    cv.text('Size', x + 24, r1 + 32, 18, '#c9d6ca', A.T({}));
    B(x + 90, r1, 70, 'Less', () => { a.size = Math.max(50, (a.size || 100) - 2); }, 'xcloud:adj:size-');
    cv.text((a.size || 100) + '%', x + 205, r1 + 32, 20, '#ffffff', A.T({ font: 'bold', align: 'center' }));
    B(x + 250, r1, 70, 'More', () => { a.size = Math.min(150, (a.size || 100) + 2); }, 'xcloud:adj:size+');
    cv.text('Move', x + 24, r2 + 32, 18, '#c9d6ca', A.T({}));
    B(x + 90, r2, 100, 'Up', () => { a.y = (a.y | 0) - 6; }, 'xcloud:adj:up');
    B(x + 198, r2, 100, 'Down', () => { a.y = (a.y | 0) + 6; }, 'xcloud:adj:down');
    B(x + 306, r2, 100, 'Left', () => { a.x = (a.x | 0) - 6; }, 'xcloud:adj:left');
    B(x + 414, r2, 100, 'Right', () => { a.x = (a.x | 0) + 6; }, 'xcloud:adj:right');
    cv.text('size ' + (a.size || 100) + '%, ' + (a.x | 0) + ', ' + (a.y | 0), x + 340, r1 + 32, 14, '#8a978b', A.T({}));
    B(x + 24, r3, 140, 'Reset', () => { a.size = 100; a.x = 0; a.y = 0; }, 'xcloud:adj:reset');
    B(x + pw - 184, r3, 160, 'Done', () => { this.adjusting = false; this.log.info('xbox: the picture set to ' + (a.size || 100) + '%, moved ' + (a.x | 0) + ', ' + (a.y | 0)); }, 'xcloud:adj:done', '#107c10');
};
module.exports = XCloud;
