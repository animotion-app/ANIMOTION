'use strict';
/**
 * ANIMOTION's licence (server/activation/): one code, one car. The first time, the app reads the car's VIN, sends it with
 * the code the driver types to the activation server (through the internet the Store gives the app, as lyrics.js), and
 * keeps the signed licence it gets back in <data>/licence.json. From then on the licence is checked here with the public
 * key built into the app (licence_config.js): no internet needed. A licence for another car (a copied file) is refused
 * once the car's VIN is known. Never throws.
 *
 *   const L = new Licence({ dataDir, log, signals });
 *   L.state            'off' (no server set up: licence check off) | 'ok' | 'need' (show the activation screen)
 *   L.vin, L.code, L.why, L.busy
 *   L.activate(code, done)   done(err | null)
 *   L.onChange(fn)
 *   L.off              true: the server said the code is switched off (state 'need')
 *   L.applyOff()       main.js, as the car switches off: a switch-off heard during the drive counts from here
 *
 * Is the code still on? (Dec 24 2026: a refunded customer kept the app.) About once a day while the car is online the app
 * asks the server (POST /v1/check). Only a signed "off" for this code, this car and this question counts; no internet, a
 * server error, an older server or a wrong clock change nothing. An "off" is kept in <data>/licence_off.json and acted on
 * at the next app start or as the car switches off, never in the middle of a drive. While off it asks every hour, so a code
 * turned back on brings the app back by itself.
 *
 *   verifyLicence({ licence, sig }, pem, { app, vin }) -> { ok, why, data }   (exported for the tests)
 *
 * Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const dns = require('dns');
const CFG = require('./licence_config');

const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;
const VIN_ECUS = [0x40, 0x12, 0x60, 0x63];       // body (BDC), engine (DME), instrument cluster, head unit: any one will do
const CHECK_FIRST_MS = 3 * 60000;                // after the start: the car's internet needs a while
const CHECK_EVERY_MS = 3600000;                  // looks this often whether a check is due (and asks again when it failed)
const CHECK_DUE_MS = 20 * 3600000;               // one good answer lasts this long
const OFF_TEXT = 'This code has been switched off. Contact the shop.';
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** What the server signed, or null when the signature is wrong. */
function signedData(lic, pem) {
    const bytes = Buffer.from(lic.licence, 'base64'), sig = Buffer.from(lic.sig, 'base64');
    const v = crypto.createVerify('SHA256');
    v.update(bytes);
    return v.verify(pem, sig) ? JSON.parse(bytes.toString('utf8')) : null;
}
function verifyLicence(lic, pem, want) {
    try {
        if (!lic || typeof lic.licence !== 'string' || typeof lic.sig !== 'string') return { ok: false, why: 'no licence' };
        const data = signedData(lic, pem);
        if (!data) return { ok: false, why: 'licence signature is wrong' };
        if (data.v !== 1 || data.app !== want.app) return { ok: false, why: 'licence is for another app' };
        if (want.vin && data.vin !== want.vin) return { ok: false, why: 'licence is for another car', data };
        return { ok: true, data };
    } catch (e) {
        return { ok: false, why: 'licence unreadable: ' + (e && e.message || e) };
    }
}
/** The server's answer to a check (v: 2, so it can't pass for a licence): its state for this code and car, or null.
 *  want.nonce: the question's own; left out for an answer kept from before. */
function verifyCheck(ans, pem, want) {
    try {
        if (!ans || typeof ans.licence !== 'string' || typeof ans.sig !== 'string') return null;
        const d = signedData(ans, pem);
        if (!d || d.v !== 2 || d.kind !== 'check' || d.app !== want.app || d.code !== want.code || d.vin !== want.vin) return null;
        if (want.nonce !== undefined && d.nonce !== want.nonce) return null;
        return d.state;
    } catch (e) { return null; }
}
/** What the driver typed -> ANIM-XXXX-XXXX, or null. */
function cleanCode(s) {
    let t = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (t.length === 12 && t.indexOf('ANIM') === 0) t = t.slice(4);
    if (t.length !== 8 || t.split('').some((c) => ALPHABET.indexOf(c) < 0)) return null;
    return 'ANIM-' + t.slice(0, 4) + '-' + t.slice(4);
}

class Licence {
    constructor(opts) {
        this.o = opts || {}; this.log = this.o.log || { info() {}, error() {} };
        this.file = path.join(this.o.dataDir || '.', 'licence.json');
        this.vinFile = path.join(this.o.dataDir || '.', 'licence_vin.json');
        this.offFile = path.join(this.o.dataDir || '.', 'licence_off.json');
        this.checkFile = path.join(this.o.dataDir || '.', 'licence_check.json');
        this.off = false;                // the kept "switched off" answer counts (this start, or since the car switched off)
        this.offPending = false;         // heard during this drive: applyOff() makes it count
        this.checking = false;
        this.cfg = Object.assign({}, CFG, this.o.cfg || {});
        this.listeners = [];
        this.vin = null; this.code = null; this.why = ''; this.busy = false;
        this.state = this.cfg.HOST && this.cfg.PUBLIC_KEY ? 'need' : 'off';
        if (this.state === 'off') return;
        try { const j = JSON.parse(fs.readFileSync(this.vinFile, 'utf8')); if (VIN_RE.test(j.vin)) this.vin = j.vin; } catch (e) { /* not yet */ }
        this._check(true);
        this._readVin();
        this.checkT = setTimeout(() => { this.checkNow(); this.checkI = setInterval(() => this.checkNow(), this.o.checkEveryMs || CHECK_EVERY_MS); }, this.o.checkFirstMs || CHECK_FIRST_MS);
    }
    stop() { clearTimeout(this.checkT); clearInterval(this.checkI); }
    onChange(fn) { this.listeners.push(fn); }
    _changed() { this.listeners.forEach((fn) => { try { fn(this.state); } catch (e) { /* a listener's own */ } }); }

    /** The kept licence, checked against the car (once its VIN is known). start: the app's start, where a kept "off" counts. */
    _check(start) {
        const lic = this._kept(this.file);
        const was = this.state;
        if (!lic) { this.state = 'need'; } else {
            const r = verifyLicence(lic, this.cfg.PUBLIC_KEY, { app: this.cfg.APP, vin: this.vin });
            this.state = r.ok ? 'ok' : 'need';
            if (r.ok) {
                this.code = r.data.code;
                if (start && verifyCheck(this._kept(this.offFile), this.cfg.PUBLIC_KEY, { app: this.cfg.APP, code: r.data.code, vin: r.data.vin }) === 'off') {
                    this.off = true;
                    this.log.info('licence: the code was switched off (kept from an earlier check)');
                }
                if (this.off) { this.state = 'need'; this.why = OFF_TEXT; }
            } else { this.why = r.why; this.log.info('licence: ' + r.why); }
        }
        if (this.state !== was) this._changed();
    }

    _kept(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } }

    /** Asks the server whether the code is still on, when a check is due (about once a day; every time while it is off). */
    checkNow(done) {
        done = done || function () {};
        const lic = this._kept(this.file);
        if (this.state === 'off' || this.checking || this.busy || !lic || !this.vin || !this.code) return done(null);
        const last = this._kept(this.checkFile), ago = last && last.code === this.code ? Math.abs(Date.now() - last.at) : NaN;
        if (!this.off && !this.offPending && ago < (this.o.checkDueMs === undefined ? CHECK_DUE_MS : this.o.checkDueMs)) return done(null);
        const code = this.code, nonce = crypto.randomBytes(12).toString('hex');
        this.checking = true;
        this._post('/v1/check', { licence: lic.licence, sig: lic.sig, nonce }, (err, st, text) => {
            this.checking = false;
            let state = null, j = null;
            try { if (!err && st === 200) { j = JSON.parse(text); state = verifyCheck(j, this.cfg.PUBLIC_KEY, { app: this.cfg.APP, code, vin: this.vin, nonce }); } } catch (e) { /* not an answer */ }
            if (code !== this.code) return done(null);                    // another code was typed meanwhile
            // no clear answer changes nothing; said once per start, or a car without internet fills its log
            if (!state) {
                if (!this.checkSaid) { this.checkSaid = true; this.log.info('licence: could not check the code (' + (err ? err.message || err : st) + '): nothing changes'); }
                return done(null);
            }
            try { fs.writeFileSync(this.checkFile, JSON.stringify({ at: Date.now(), code, state })); } catch (e) { /* read-only */ }
            if (state === 'off') {
                if (!this.off && !this.offPending) {
                    this.offPending = true;
                    try { fs.writeFileSync(this.offFile, JSON.stringify({ licence: j.licence, sig: j.sig })); } catch (e) { /* this run knows it */ }
                    this.log.info('licence: the code has been switched off; the app stops when the car switches off, or at its next start');
                }
            } else {
                if (state === 'ok' && (this.off || this.offPending)) this._backOn('the code is on again');
                else this.log.info('licence: checked, ' + (state === 'ok' ? 'the code is on' : state === 'moved' ? 'the code is on another car now (nothing changes here)' : 'the server does not know the code (nothing changes)'));
            }
            done(state);
        });
    }
    /** The car is switching off: a switch-off heard since the start counts now. */
    applyOff() {
        if (!this.offPending) return;
        this.offPending = false; this.off = true;
        this.log.info('licence: the car switched off, so the switched-off code counts now');
        this._check();
    }
    _backOn(why) {
        const was = this.off;
        this.off = false; this.offPending = false; this.why = '';
        try { fs.unlinkSync(this.offFile); } catch (e) { /* none */ }
        this.log.info('licence: ' + why);
        if (was) this._check();
    }

    /** The VIN (UDS 22 F190) from the first unit that answers, over the kit's read-only link; kept in <data>. */
    _readVin(tries) {
        tries = tries || 0;
        let link;
        try {
            const { ReadOnlyDiag } = require('./kit/readonly-diag');
            link = new ReadOnlyDiag(this.o.signals, this.log, { silentAfter: Infinity });
        } catch (e) { this.log.info('licence: no diagnostic link (' + (e && e.message || e) + ')'); return; }
        (async () => {
            await link.init();
            for (const ecu of VIN_ECUS) {
                let u = null;
                try { u = await link.read(ecu, 0xF190); } catch (e) { /* next unit */ }
                if (u && u[0] === 0x62 && u.length >= 20) {
                    const vin = Buffer.from(u.slice(3, 20)).toString('latin1').toUpperCase();
                    if (VIN_RE.test(vin)) return vin;
                }
            }
            // OBD-II vehicle information (service 09 PID 02) from the engine unit: 49 02 01 <17 bytes>
            let o = null;
            try { o = await link.physical(0x12, 0x09, [0x02], 4000, (x) => (x[0] === 0x49 && x[1] === 0x02) || (x[0] === 0x7F && x[1] === 0x09)); } catch (e) { /* none */ }
            if (o && o[0] === 0x49 && o.length >= 20) {
                const vin = Buffer.from(o.slice(o.length - 17)).toString('latin1').toUpperCase();
                if (VIN_RE.test(vin)) return vin;
            }
            return null;
        })().then((vin) => {
            // the link has done its job: drop it, so the head unit stops handing this app every TASU reply on the bus for
            // the rest of the drive (Dec 8 2026: the speedo lagged from the version that switched activation on)
            link.close();
            if (vin) {
                const changed = vin !== this.vin;
                this.vin = vin;
                if (changed) { try { fs.writeFileSync(this.vinFile, JSON.stringify({ vin })); } catch (e) { /* read-only */ } }
                this.log.info('licence: car ' + vin.slice(0, 3) + '...' + vin.slice(-6) + ', model code ' + vin.slice(3, 7) + ' (VIN letters 4 to 7: which BMW model)');
                this._check();
                this._changed();
            } else if (tries < 5) {
                setTimeout(() => this._readVin(tries + 1), 10000 * (tries + 1));      // units asleep at start: ask again
            } else { this.why = 'the car\'s VIN could not be read'; this._changed(); }
        }).catch((e) => { link.close(); this.log.info('licence: VIN read failed: ' + (e && e.message || e)); if (tries < 5) setTimeout(() => this._readVin(tries + 1), 15000); });
    }

    /** Names resolved through the Store's uplink lease (the head unit's own DNS doesn't reach the internet). */
    _lookup() {
        const servers = (() => {
            for (const f of [path.join(this.o.dataDir || '.', 'uplink.json'), '/run/mgu-uplink/lease.json']) {
                try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (j && Array.isArray(j.dns) && j.dns.length) return j.dns; } catch (e) { /* next */ }
            }
            return null;
        })();
        if (!servers || !dns.Resolver) return undefined;
        const r = new dns.Resolver();
        try { r.setServers(servers); } catch (e) { return undefined; }
        return (host, o, cb) => {
            if (typeof o === 'function') { cb = o; o = {}; }
            r.resolve4(host, (err, a) => { if (err || !a || !a.length) cb(err || new Error('no address')); else if (o && o.all) cb(null, a.map((x) => ({ address: x, family: 4 }))); else cb(null, a[0], 4); });
        };
    }
    _post(p, body, cb, lenient) {
        const data = Buffer.from(JSON.stringify(body));
        const [h, port] = this.cfg.HOST.split(':');
        const o = { method: 'POST', host: h, port: port ? +port : undefined, path: p, timeout: 20000, lookup: this.o.insecure ? undefined : this._lookup(),
            headers: { 'Content-Type': 'application/json', 'Content-Length': data.length, 'User-Agent': 'animotion/1' } };
        // the car's clock can be wrong (a certificate "not yet valid"): the answer is signed, so it is still checked below
        if (lenient) o.rejectUnauthorized = false;
        let done = false;
        const fin = (e, st, b) => { if (!done) { done = true; cb(e, st, b); } };
        const req = (this.o.insecure ? require('http') : https).request(o, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => fin(null, res.statusCode, Buffer.concat(chunks).toString('utf8')));
        });
        req.on('timeout', () => req.abort());
        req.on('error', (e) => {
            if (!lenient && /CERT_NOT_YET_VALID|CERT_HAS_EXPIRED/.test(e.code || '')) { done = true; this._post(p, body, cb, true); return; }
            fin(e);
        });
        req.end(data);
    }

    /** Send the code and the VIN; keep the licence that comes back. done(null) on success, done(message) otherwise. */
    activate(typed, done) {
        done = done || function () {};
        const code = cleanCode(typed);
        if (!code) { this.why = 'That is not a full code (ANIM-XXXX-XXXX)'; this._changed(); return done(this.why); }
        if (!this.vin) { this.why = 'Reading the car\'s VIN... try again in a moment'; this._changed(); this._readVin(); return done(this.why); }
        if (this.busy) return done('busy');
        this.busy = true; this.why = 'Activating...'; this._changed();
        this._post('/v1/activate', { code, vin: this.vin, app: this.cfg.APP }, (err, st, text) => {
            this.busy = false;
            let j = null;
            try { j = JSON.parse(text); } catch (e) { /* not JSON */ }
            if (err) this.why = 'Offline: connect the car to Wi-Fi in the Store, then try again';
            else if (st !== 200 || !j || !j.licence) this.why = (j && j.error) || ('The server answered ' + st);
            else {
                const r = verifyLicence(j, this.cfg.PUBLIC_KEY, { app: this.cfg.APP, vin: this.vin });
                if (!r.ok) this.why = 'The answer could not be checked (' + r.why + ')';
                else {
                    try { fs.writeFileSync(this.file, JSON.stringify({ licence: j.licence, sig: j.sig })); } catch (e) { this.log.error('licence: not kept: ' + e.message); }
                    this.off = false; this.offPending = false;
                    try { fs.unlinkSync(this.offFile); } catch (e) { /* none */ }
                    this.why = ''; this.code = code; this.state = 'ok';
                    this.log.info('licence: activated with ' + code);
                    this._changed();
                    return done(null);
                }
            }
            this.log.info('licence: activation failed: ' + this.why);
            this._changed();
            done(this.why);
        });
    }
    /** Where to get a code: the shop, else the server's own page. */
    shopUrl() { return this.cfg.SHOP_URL || (this.cfg.HOST ? 'https://' + this.cfg.HOST + '/' : ''); }
}

module.exports = { Licence, verifyLicence, verifyCheck, cleanCode, ALPHABET };
