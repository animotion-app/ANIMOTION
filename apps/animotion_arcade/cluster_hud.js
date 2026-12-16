'use strict';
/**
 * cluster_hud.js - the Arcade on the car's other screens while a game is played (0.10.1: the owner, "when arcade app
 * is open and a game is running it takes over the cluster and hud so you can see the gameplay there and we have a
 * section to keep score"; he chose the game in the middle with the scores beside it on the cluster, and the score
 * with the big moments on the HUD).
 *
 * The cluster (target panel), on a cluster-render connection of its own (animotion_arcade_screens), class overlay:
 *   - the Arcade's own background over the whole cluster above BMW's bottom strip (0..648): an effect layer (a neon
 *     floor, a glowing frame round the game; no pixel memory), exclusive, so ANIMOTION's theme under it is not drawn
 *     while it shows (BMW's own warnings and its strip stay on top);
 *   - Retro (0.10.2, like the centre screen): the game's own picture, blurred and darkened, behind everything (an image
 *     of 96x32 scaled up smoothly to 1920x648, made ~8 times a second, exclusive in place of the neon background);
 *     the game itself, live, in the middle as big as fits (600 high): a video layer at the console's own size
 *     (240x160 for the GBA, 256x224 for the SNES ...) scaled up by the cluster, at most 30 pictures a second, only the
 *     tiles that changed sent; beside it on the right the score: the game, who holds which controller, the wins each
 *     has counted from their phone ("WON +1");
 *   - the party games and the results: a big scoreboard in the middle (their live picture is a later step).
 * The HUD (target hud): one image in the part seen through the windscreen, clear of BMW's speed and limit sign: the
 * score, and for 3.5 s (the winner 5 s) the big moments in its place ("ABBAS WINS ROUND 2", "HIT!", "HOLE IN ONE!").
 *
 * Budget: at most 4 layers (cluster-render allows 32 across every app; an ANIMOTION theme with its HUD and Waze uses
 * about 28) and about 2.2 MiB of its 16 MiB (the score panel 1.3 MiB, the video ~0.3, the HUD 0.5). All dropped
 * whenever not shown, the connection closed 10 s later. A layer refused (memory or layers full, too many videos) is
 * left out for a minute and the game goes on.
 *
 * Only while the car is really parked: P and under 3 km/h (either one where only one is known), whatever the
 * "Only while parked" setting says: the moment it moves, all of it goes and the theme is back. Two switches:
 * "Game view on the cluster" (clusterView) and "Scores on the HUD" (hudView), in Settings, and together on the Retro
 * screen (CLUSTER & HUD). Nothing here throws out of its methods. Plain Node 8 (the car's 8.16.2).
 */
const { ClusterRender } = require('./cluster_render_client');
const { Canvas } = require('./kit/canvas');

const SOCKET = process.env.MGU_CLUSTER_SOCKET || process.env.HUD_CLUSTER_SOCKET || '/dev/shm/cluster-render/render.sock';
const PANEL_H = 648;                                       // above BMW's bottom strip (its gear letter, the belt light)
// 0.10.2 (the owner: "wrong size ... make the cluster work like the screen"): the game as big as the cluster allows,
// in the middle, its own picture blurred behind it over the whole cluster, as on the centre screen
const GAME_BOX = { x: 470, y: 40, w: 980, h: 600 };        // centred on x 960; the hood line is above y 20 there
const SIDE = { x: 1474, y: 196, w: 352, h: 410 };          // Retro's score, right of the game (the hood: y 37-150 there)
const BLUR_W = 48, BLUR_H = 16, BLUR_MS = 2000;            // the blurred picture behind (1920x648, scaled up smoothly): a backdrop, every 2 s (0.10.4)
const CENTRE = { x: 580, y: 160, w: 760, h: 360 };         // the party games' and the results' scoreboard
const FILL = { x: 0, y: 0, w: 1920, h: PANEL_H };           // 0.10.27: an Xbox game over the whole panel, cut to its shape
/** an r8 4:2:0 atlas (Y on top, U and V side by side below it) to RGB, BT.601 limited range; each plane's edge kept */
const YUV_FS = [
    'precision mediump float;',
    'uniform sampler2D u_img;',
    'uniform vec2 u_px;',
    'varying vec2 v_uv;',
    'void main() {',
    '  float yv = clamp(v_uv.y * (2.0 / 3.0), u_px.y * 0.5, 2.0 / 3.0 - u_px.y * 0.5);',
    '  float y = texture2D(u_img, vec2(v_uv.x, yv)).r;',
    '  float cy = clamp(2.0 / 3.0 + v_uv.y / 3.0, 2.0 / 3.0 + u_px.y * 0.5, 1.0 - u_px.y * 0.5);',
    '  float cx = clamp(v_uv.x * 0.5, u_px.x * 0.5, 0.5 - u_px.x * 0.5);',
    '  float u = texture2D(u_img, vec2(cx, cy)).r - 0.5;',
    '  float v = texture2D(u_img, vec2(cx + 0.5, cy)).r - 0.5;',
    '  y = (y - 0.0625) * 1.164;',
    '  gl_FragColor = vec4(clamp(vec3(y + 1.596 * v, y - 0.392 * u - 0.813 * v, y + 2.017 * u), 0.0, 1.0), 1.0);',
    '}',
].join('\n');
const FIT = { x: 402, y: 20, w: 1116, h: 628 };             // ... or all of it, 16:9, from under the hood line down
const HUD_STD = { x: 150, y: 108, w: 500, h: 124 };        // 800x480: inside the window seen through the windscreen
const HUD_SMALL = { x: 20, y: 16, w: 440, h: 104 };        // 480x240 (the F Series HUD)
const FLASH_MS = 3500, WIN_MS = 5000, QUEUE = 2;
const DRAW_MS = 400;                                       // a score drawn again at most this often
// the game's picture on the cluster: as many a second as the game can spare (0.10.4: on the car the game ran slower
// with the cluster fed, 0.10.3's log: SNES 34 of 60, Mario 40-56): it starts at 15, steps down while the game
// falls behind its console's speed and back up once it keeps up for 10 s (pace(), from the game's process every 2 s)
const RATES = [20, 15, 10, 6], RATE_START = 1, RATE_UP_MS = 10000;
const CLOSE_MS = 10000, RETRY_MS = 60000;
const C = { bg: '#0d0820ea', edge: '#3a2a6e', title: '#ff3fa4', txt: '#f4efff', dim: '#a99bd6', cell: '#1a1236', on: '#2a1a58' };
const T = (o) => Object.assign({ literal: true }, o || {});

/** The background: a neon floor running towards you under a glowing horizon, the frame round u_r (x, y, w, h). */
const BG_FS = [
    'precision mediump float;',
    'varying vec2 v_uv;',
    'uniform vec4 u_r;',
    'uniform highp float u_time;',
    'float rbox(vec2 p, vec2 c, vec2 h, float r) { vec2 q = abs(p - c) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }',
    'void main() {',
    '  vec2 p = v_uv * vec2(1920.0, ' + PANEL_H + '.0);',
    '  vec3 col = mix(vec3(0.075, 0.035, 0.17), vec3(0.025, 0.012, 0.06), v_uv.y);',
    '  float hz = 400.0;',
    '  if (p.y > hz) {',
    '    float d = p.y - hz;',
    '    float gx = abs(fract((p.x - 960.0) / (d + 30.0) * 3.0 + 0.5) - 0.5) * (d + 30.0) / 3.0;',
    '    float fz = fract(3000.0 / (d + 12.0) + u_time * 1.2);',
    '    float grid = max(1.0 - smoothstep(0.0, 0.06, min(fz, 1.0 - fz)), 1.0 - smoothstep(0.0, 1.6, gx));',
    '    col += vec3(1.0, 0.25, 0.64) * grid * smoothstep(0.0, 220.0, d) * 0.3;',
    '  }',
    '  col += vec3(1.0, 0.25, 0.65) * exp(-abs(p.y - hz) / 18.0) * 0.3;',
    '  float d = rbox(p, u_r.xy + u_r.zw * 0.5, u_r.zw * 0.5 + 10.0, 16.0);',
    '  if (d < 0.0) col = vec3(0.02, 0.01, 0.05);',
    '  vec3 neon = mix(vec3(1.0, 0.25, 0.64), vec3(0.22, 0.82, 1.0), 0.5 + 0.5 * sin(u_time * 0.8 + p.x * 0.004));',
    '  col += neon * (exp(-abs(d) / 9.0) * 0.8 + (1.0 - smoothstep(0.0, 2.5, abs(d))) * 0.7);',
    '  vec2 q = v_uv - 0.5;',
    '  col *= 1.0 - dot(q, q) * 0.9;',
    '  gl_FragColor = vec4(col, 1.0);',
    '}',
].join('\n');

/** "hud:480x240", "hud" or { hud: [w, h] } -> [w, h] of a target, [] when the service has no such target, null when it doesn't say. */
const sizes = {};
function sizeOf(targets, name) {
    if (!targets) return null;
    const k = (typeof targets === 'string' ? targets : JSON.stringify(targets)) + '|' + name;
    if (!(k in sizes)) sizes[k] = sizeOf1(targets, name);       // asked every frame: worked out once
    return sizes[k];
}
function sizeOf1(targets, name) {
    if (typeof targets === 'string') {
        const part = targets.split(',').map((x) => x.trim()).find((x) => x.split(':')[0] === name);
        if (!part) return [];
        const m = /(\d+)x(\d+)/.exec(part);
        return m ? [Number(m[1]), Number(m[2])] : null;
    }
    const v = targets[name];
    if (!v) return [];
    return Array.isArray(v) && v.length >= 2 ? [v[0], v[1]] : null;
}

/** The game's picture fitted into GAME_BOX at its console's shape, on even pixels. */
function fitGame(aspect) {
    const b = GAME_BOX;
    let h = b.h, w = h * (aspect || 4 / 3);
    if (w > b.w) { w = b.w; h = w / (aspect || 4 / 3); }
    w = Math.round(w / 2) * 2; h = Math.round(h / 2) * 2;
    return { x: Math.round((b.x + (b.w - w) / 2) / 2) * 2, y: Math.round((b.y + (b.h - h) / 2) / 2) * 2, w, h };
}

/** RGBA -> the video layer's 4:2:0 atlas (full-range BT.601, as the service draws it): Y (w x h), then U and V side
 *  by side (w/2 each) in h/2 rows. */
function toI420(src, w, h, out) {
    for (let i = 0, j = 0, n = w * h; i < n; i++, j += 4) out[i] = (77 * src[j] + 150 * src[j + 1] + 29 * src[j + 2]) >> 8;
    const base = w * h, hw = w >> 1, row = w * 4;
    for (let y = 0; y < (h >> 1); y++) {
        const o = base + y * w;
        let j = y * 2 * row;
        for (let x = 0; x < hw; x++, j += 8) {
            const k = j + row;
            const r = src[j] + src[j + 4] + src[k] + src[k + 4], g = src[j + 1] + src[j + 5] + src[k + 1] + src[k + 5], b = src[j + 2] + src[j + 6] + src[k + 2] + src[k + 6];
            const u = ((-43 * r - 85 * g + 128 * b) >> 10) + 128, v = ((128 * r - 107 * g - 21 * b) >> 10) + 128;
            out[o + x] = u < 0 ? 0 : u > 255 ? 255 : u;
            out[o + hw + x] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
    }
    return out;
}

/** 0.10.18: the picture made k times bigger (each console pixel k x k) as I420, for a video drawn at its frame's size:
 *  colours from each console pixel (per 2 x 2 block, its top-left's), so k even keeps them exact */
function toI420Scaled(src, w, h, k, out, yN, uN, vN) {
    const n = w * h;
    for (let i = 0, j = 0; i < n; i++, j += 4) {
        const r = src[j], g = src[j + 1], b = src[j + 2];
        yN[i] = (77 * r + 150 * g + 29 * b) >> 8;
        const u = ((-43 * r - 85 * g + 128 * b) >> 8) + 128, v = ((128 * r - 107 * g - 21 * b) >> 8) + 128;
        uN[i] = u < 0 ? 0 : u > 255 ? 255 : u; vN[i] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
    const W = w * k, H = h * k, cw = W >> 1, ub = W * H, vb = ub + cw * (H >> 1);
    for (let y = 0; y < h; y++) {
        const d = y * k * W, s = y * w;
        for (let x = 0; x < w; x++) { const c = yN[s + x]; for (let i = 0, o = d + x * k; i < k; i++) out[o + i] = c; }
        for (let i = 1; i < k; i++) out.copyWithin(d + i * W, d, d + W);
    }
    for (let cy = 0; cy < (H >> 1); cy++) {
        const s = ((cy * 2 / k) | 0) * w, d = cy * cw;
        for (let cx = 0; cx < cw; cx++) { const m = s + ((cx * 2 / k) | 0); out[ub + d + cx] = uN[m]; out[vb + d + cx] = vN[m]; }
    }
    return out;
}
const SHARE_MAX = 260000;            // the shared video's pixels at most (the app makes each frame k times bigger itself)

class ClusterHud {
    /** car: the kit's Car (speed and gear), for the parked check. */
    constructor(ctx, car) {
        this.ctx = ctx; this.log = ctx.log; this.car = car;
        this.c = null; this.closeT = 0;
        this.L = { bg: 0, blur: 0, panel: 0, video: 0, hud: 0 };
        this.blurPx = null; this.blurAt = 0; this.blurAcc = null;
        this.mode = ''; this.panelKey = ''; this.panelAt = 0;
        this.vid = null; this.vidN = -1; this.vidAt = 0; this.atlas = null;
        this.rate = RATE_START; this.rateAt = 0; this.keptUp = 0;
        this.flashes = []; this.flash1 = null; this.flashUntil = 0; this.hudKey = ''; this.hudAt = 0;
        this.hudSize = [800, 480];
        this.failed = {};                // a layer -> when it was refused (not asked again for a minute)
        this.said = {};
    }

    /* ---------- the switches ---------- */
    _on(k) { return this.ctx.settings.get(k) !== false; }
    clusterOn() { return this._on('clusterView'); }
    hudOn() { return this._on('hudView'); }
    anyOn() { return this.clusterOn() || this.hudOn(); }
    /** The Retro screen's switch: both off if either is on, else both on. */
    toggleAll() {
        const v = !this.anyOn();
        try { this.ctx.settings.set('clusterView', v); this.ctx.settings.set('hudView', v); } catch (e) { this.log.warn('cluster & HUD: switch: ' + e.message); }
        this.log.info('cluster & HUD: switched ' + (v ? 'on' : 'off') + ' on the car\'s screen');
    }

    /** P and under 3 km/h; only one of them where only one is known; a bench without a car: parked. */
    _reallyParked() {
        const d = this.car.data();
        if (typeof d.speed === 'number' && !(d.speed < 3)) return false;
        if (d.stage && d.stage !== 'P') return false;
        return true;
    }

    /** How fast the game ran over the last 2 s (frames a second) against its console's speed: the cluster's picture
     *  a step slower while it falls behind (under 95%), a step faster after 10 s keeping up (98% and over). */
    /** ms between the game pictures the cluster wants (its video's rate), 0: it shows none (0.10.11: with the game's
     *  picture going straight to the main screen's renderer, the app takes pictures only as often as needed here) */
    budgetKb() { return this.budget || 5500; }
    yuvOk() { return !this.noYuv; }
    picMs() { return this.vid ? Math.round(1000 / RATES[this.rate]) : 0; }
    pace(ran, target) {
        if (!this.vid || !(target > 0)) return;
        const now = Date.now(), was = this.rate;
        if (ran < target * 0.95) { this.keptUp = 0; if (this.rate < RATES.length - 1) this.rate++; }
        else if (ran >= target * 0.98) { if (!this.keptUp) this.keptUp = now; if (now - this.keptUp >= RATE_UP_MS && this.rate > 0) { this.rate--; this.keptUp = now; } }
        else this.keptUp = 0;
        if (this.rate !== was) { this.rateAt = now; this.log.info('cluster & HUD: the game on the cluster ' + RATES[this.rate] + ' times a second (the game ran ' + ran.toFixed(1) + ' of ' + target + ')'); }
    }

    /** A moment for the HUD: text (short, upper case reads best), its colour, a line under it. win: the game's winner. */
    flash(text, color, sub, win) {
        if (!this.hudOn() || !text) return;
        const f = { text: String(text).toUpperCase(), color: color || '#ffd23f', sub: sub ? String(sub) : '', ms: win ? WIN_MS : FLASH_MS };
        if (win) this.flashes = [];
        this.flashes.push(f);
        while (this.flashes.length > QUEUE) this.flashes.shift();
    }

    /** Every frame. info: null (no game), or { board: what the score shows, video: { rgba, w, h, aspect, n } for a
     *  Retro game (n counts its pictures) }. */
    update(info) {
        try { this._update(info); } catch (e) { this._say('err', 'cluster & HUD: ' + (e && e.stack || e), 'warn'); }
    }

    _update(info) {
        const now = Date.now(), parked = this._reallyParked();
        if (!parked) this.flashes = [];
        const wantCluster = parked && !!info && this.clusterOn();
        const wantHud = parked && this.hudOn() && (!!(info && info.board) || !!this.flash1 || this.flashes.length > 0);
        if (!wantCluster) this._dropCluster();
        if (!wantHud) this._dropHud();
        if (!wantCluster && !wantHud) {
            if (this.c && !this.closeT) this.closeT = now + CLOSE_MS;
            if (this.c && now >= this.closeT) { this.c.close(); this.c = null; this.closeT = 0; this.vidShare = false; this.picMode = false; this.log.info('cluster & HUD: closed'); }
            return;
        }
        this.closeT = 0;
        if (!this._conn()) return;
        if (wantCluster) this._cluster(info, now);
        if (wantHud) this._hud(info && info.board, now);
    }

    _conn() {
        if (this.c) return this.c.ready;
        this.c = new ClusterRender((this.ctx.spec && this.ctx.spec.id || 'animotion_arcade') + '_screens', SOCKET);
        // 0.10.32: the link to the cluster's display takes about 5.5 MB a second (its 'budget'): pictures sized to it
        this.c.on('budget', (cap) => { if (cap > 0 && cap !== this.budget) { this.budget = cap; this.log.info('cluster & HUD: the link to the cluster takes ' + cap + ' KB a second'); } });
        this.c.on('ready', () => {
            const hud = sizeOf(this.c.targets, 'hud');
            if (hud && hud.length && (hud[0] !== this.hudSize[0] || hud[1] !== this.hudSize[1])) { this.hudSize = hud; this._dropHud(); }
            this._say('ready', 'cluster & HUD: connected (' + (this.c.targets || 'targets not given') + ')');
        });
        this.c.on('refused', (op, ref, reason) => {
            const k = Object.keys(this.L).find((n) => this.L[n] && this.L[n] === ref) || op;
            this.failed[k] = Date.now();
            this.log.warn('cluster & HUD: ' + k + ' refused: ' + reason + ' (not asked again for a minute)');
            if (this.L[k]) this.L[k] = 0;
            if (k === 'panel') this.panelKey = '';
            // 0.10.32: the 4:2:0 picture (its asset or its shader) refused: RGBA pictures again (xcloud.js asks for them)
            if ((k === 'vasset' || k === 'video') && this.vid && String(this.vid).indexOf('yuv:') === 0) {
                this.noYuv = reason || 'refused'; this.vid = null; this._drop('video'); this._drop('vasset'); delete this.failed.video;
                this.log.warn('cluster & HUD: the 4:2:0 picture refused (' + reason + '): RGBA pictures instead');
                return;
            }
            if (k === 'video') {
                this.vid = null;
                // 0.10.18: the display holds 2 videos' buffers (ANIMOTION's own cluster takes them: the car's log); past
                // that a video only shares one drawn at its frame's size at an even place, so the game goes again that
                // way, at once (cluster-render PROTOCOL.md, video layers)
                if (/video buffers/.test(reason) && !this.vidShare && !this.picMode) { this.vidShare = true; delete this.failed.video; this.log.info('cluster & HUD: the game again as a video at its own size (it shares the cluster\'s video buffer)'); }
                // 0.10.22: the shared one refused too (the car's log of 0.10.20: a target's videos share a buffer only
                // where that target already has one, and the panel has none of the display's 2: the other cluster's
                // videos hold them), so the game goes as a picture layer instead: no video buffer at all
                else if (/video/.test(reason) && !this.picMode) { this.picMode = true; delete this.failed.video; this.log.info('cluster & HUD: no video buffer for the game: it goes to the cluster as a picture'); }
            }
            if (k === 'hud') { this.hudKey = ''; this.flash1 = null; }
        });
        this.c.connect();
        this.log.info('cluster & HUD: connecting');
        return false;
    }

    _can(target, k) {
        const sz = sizeOf(this.c.targets, target);
        if (sz && !sz.length) { this._say('no' + target, 'cluster & HUD: this car has no ' + target + ' screen to draw on'); return false; }
        return !(this.failed[k] && Date.now() - this.failed[k] < RETRY_MS);
    }
    _drop(k) { if (this.L[k] && this.c) this.c.drop(this.L[k]); this.L[k] = 0; }

    /* ---------- the cluster ---------- */
    _cluster(info, now) {
        if (!this._can('panel', 'bg')) return;
        const v = info.video && info.video.w ? info.video : null;
        const mode = v || (info.board && info.board.retro) ? 'retro' : 'board';
        // 0.10.27: an Xbox game over the whole panel: Fill (cut to the panel's shape) or Fit (16:9, as high as it goes)
        const full = mode === 'retro' && info.board && info.board.full;
        const frame = full === 'fill' ? FILL : full ? FIT : mode === 'retro' ? fitGame(v ? v.aspect : info.board.aspect) : CENTRE;
        if (mode !== this.mode) {
            this._drop('panel'); this.panelKey = '';
            if (mode !== 'retro') { this._drop('video'); this.vid = null; this._drop('blur'); }
            else { this._drop('bg'); this.bgKey = ''; }
            this.mode = mode;
            this.log.info('cluster & HUD: the cluster shows ' + (mode === 'retro' ? 'the game (at ' + frame.w + 'x' + frame.h + ') and its score' : 'the scoreboard'));
        }
        // Retro: the game's picture blurred behind it (the neon background where that is refused or not there yet)
        if (mode === 'retro' && v && v.rgba && !this.failed.blur && full !== 'fill') this._blur(v, now);
        else if (full === 'fill' && this.L.blur) this._drop('blur');
        // the party games: the neon background (once), its frame round the scoreboard
        if ((mode !== 'retro' || !this.L.blur) && !this.L.bg && !this.failed.bg) {
            this.L.bg = this.c.effect({ target: 'panel', klass: 'overlay', z: 880, x: 0, y: 0, w: 1920, h: PANEL_H, exclusive: 1, time: true, fs: BG_FS });
            this.bgKey = '';
        }
        const fk = frame.x + ',' + frame.y + ',' + frame.w + ',' + frame.h;
        if (this.L.bg && this.bgKey !== fk) { this.bgKey = fk; this.c.uniform(this.L.bg, 'u_r', [frame.x, frame.y, frame.w, frame.h], { type: 'vec4' }); }
        // the game, live
        if (v && this._can('panel', 'video')) this._video(v, frame, now);
        // the score: beside the game, or the big board in the middle
        const b = info.board;
        if (full && this.L.panel) { this._drop('panel'); this.panelKey = ''; }
        if (b && !full && this._can('panel', 'panel')) {
            const key = JSON.stringify(b);
            if (key !== this.panelKey && now - this.panelAt >= DRAW_MS) {
                this.panelKey = key; this.panelAt = now;
                const r = mode === 'retro' ? SIDE : CENTRE, cv = new Canvas(r.w, r.h);
                if (mode === 'retro') drawSide(cv, b); else drawBoard(cv, b);
                const px = Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length);
                if (!this.L.panel) {
                    this.L.panel = this.c.image({ target: 'panel', klass: 'overlay', z: 900, x: r.x, y: r.y, w: r.w, h: r.h });
                    if (this.L.panel) this.c.pixels(this.L.panel, null, px);
                    this.panelPx = Buffer.from(px);
                } else this._band(this.L.panel, r.w, r.h, px);
            }
        }
    }
    /** only the rows that changed since the last picture: one band, top to bottom */
    _band(ref, w, h, px) {
        const old = this.panelPx, row = w * 4;
        if (!old || old.length !== px.length) { this.c.pixels(ref, null, px); this.panelPx = Buffer.from(px); return; }
        let y0 = -1, y1 = -1;
        for (let y = 0; y < h; y++) if (px.compare(old, y * row, (y + 1) * row, y * row, (y + 1) * row) !== 0) { if (y0 < 0) y0 = y; y1 = y; }
        if (y0 < 0) return;
        this.c.pixels(ref, [{ x: 0, y: y0, w, h: y1 - y0 + 1 }], px.slice(y0 * row, (y1 + 1) * row));
        px.copy(this.panelPx);
    }
    _video(v, r, now) {
        if (this.picMode || v.pic) { this._pic(v, r, now); return; }      // (an Xbox game's: a picture the video helper makes)
        const key = v.w + 'x' + v.h + '@' + r.x + ',' + r.y + ',' + r.w + ',' + r.h + (this.vidShare ? ':share' : '');
        if (this.vid !== key) {
            this._drop('video');
            let L;
            if (this.vidShare) {
                // its own size: the biggest whole k that fits the rect (and the pixel cap), width a multiple of 4,
                // height even, at an even place in the middle of the rect
                let k = Math.max(1, Math.floor(Math.min(r.w / v.w, r.h / v.h)));
                while (k > 1 && (v.w * k * v.h * k > SHARE_MAX || (v.w * k) % 4 || (v.h * k) % 2)) k--;
                const W = v.w * k, H = v.h * k;
                if (W % 4 || H % 2) { this._say('vsize', 'cluster & HUD: a ' + v.w + 'x' + v.h + ' picture can\'t be a shared video', 'warn'); return; }
                L = { x: Math.round((r.x + (r.w - W) / 2) / 2) * 2, y: Math.round((r.y + (r.h - H) / 2) / 2) * 2, w: W, h: H, vw: W, vh: H, k };
            } else {
                if (v.w % 4 || v.h % 2) { this._say('vsize', 'cluster & HUD: a ' + v.w + 'x' + v.h + ' picture can\'t be a video (width a multiple of 4, height even)', 'warn'); return; }
                L = { x: r.x, y: r.y, w: r.w, h: r.h, vw: v.w, vh: v.h, k: 0 };
            }
            // stall_ms: the service's longest (600 s, it refuses 0: the car's log of 0.10.1), so a game standing still keeps its picture
            this.L.video = this.c.video({ target: 'panel', klass: 'overlay', z: 890, x: L.x, y: L.y, w: L.w, h: L.h, vw: L.vw, vh: L.vh, fps: 20, stall_ms: 600000 });
            if (!this.L.video) return;
            this.vid = key; this.vidK = L.k; this.vidN = -1; this.atlas = new Uint8Array(L.vw * L.vh * 3 / 2); this.rate = RATE_START; this.keptUp = 0;
            if (L.k) { const n = v.w * v.h; this.vidYUV = [new Uint8Array(n), new Uint8Array(n), new Uint8Array(n)]; this.atlasB = Buffer.from(this.atlas.buffer); }
            this.log.info('cluster & HUD: the game on the cluster ' + RATES[this.rate] + ' times a second to start' + (L.k ? ' (' + L.vw + 'x' + L.vh + ', ' + L.k + ' times its size, sharing the video buffer)' : ''));
        }
        if (v.n === this.vidN || now - this.vidAt < 1000 / RATES[this.rate] - 4 || !v.rgba) return;
        this.vidN = v.n; this.vidAt = now;
        if (this.vidK) { const q = this.vidYUV; toI420Scaled(v.rgba, v.w, v.h, this.vidK, this.atlasB, q[0], q[1], q[2]); this.c.frame(this.L.video, this.atlasB, v.n); return; }
        this.c.frame(this.L.video, Buffer.from(toI420(v.rgba, v.w, v.h, this.atlas).buffer), v.n);
    }
    /** 0.10.22: the game as an image layer (the console's own pixels, scaled up by the renderer, sharp), written at the
     *  cluster's rate: where the display has no video buffer to spare */
    /** 0.10.32: an Xbox game as its 4:2:0 atlas (the video helper's: Y, then U and V side by side) in an r8 asset, made
     *  RGB by a shader: 1.5 bytes a pixel where the picture took 4, so 2.7 times as many pictures through the link to
     *  the cluster (the owner: "the cluster view is laggy compared to the main screen": 640x360 RGBA is 900 KB, about
     *  6 a second at the link's 5.5 MB) */
    _picYuv(v, r, now) {
        const key = 'yuv:' + v.w + 'x' + v.h + '@' + r.x + ',' + r.y + ',' + r.w + ',' + r.h;
        if (this.vid !== key) {
            this._drop('video'); this._drop('vasset');
            this.L.vasset = this.c.asset({ target: 'panel', format: 'r8', w: v.w, h: v.h * 3 / 2, sampling: 'bilinear' });
            if (!this.L.vasset) return;
            const o = { target: 'panel', klass: 'overlay', z: 890, x: r.x, y: r.y, w: r.w, h: r.h, fs: YUV_FS };
            if (this.c.othersFps) o.others_fps = 15;           // other apps' cluster videos held to 15 a second meanwhile
            this.L.video = this.c.effect(o);
            if (!this.L.video) return;
            this.c.bind(this.L.video, 'u_img', this.L.vasset);
            this.c.uniform(this.L.video, 'u_px', [1 / v.w, 1 / (v.h * 3 / 2)], { type: 'vec2' });
            this.vid = key; this.vidK = 0; this.vidN = -1;
            this.log.info('cluster & HUD: the game on the cluster as a ' + v.w + 'x' + v.h + ' 4:2:0 picture (' + Math.round(v.w * v.h * 1.5 / 1024) + ' KB each; the link takes ' + this.budgetKb() + ' KB a second)');
        }
        if (v.n === this.vidN || !v.rgba) return;
        if (this.c.backlog() > v.w * v.h) return;              // the last one still on its way: the newest goes next
        this.vidN = v.n;
        this.c.pixels(this.L.vasset, null, v.rgba);
    }
    _pic(v, r, now) {
        if (v.yuv) { if (!this.noYuv) this._picYuv(v, r, now); return; }
        const smp = v.smooth ? 'bilinear' : 'nearest';
        const key = 'pic:' + v.w + 'x' + v.h + '@' + r.x + ',' + r.y + ',' + r.w + ',' + r.h + ':' + smp;
        if (this.vid !== key) {
            this._drop('video');
            if (v.w > 1920 || v.h > 720) return;
            this.L.video = this.c.image({ target: 'panel', klass: 'overlay', z: 890, x: r.x, y: r.y, w: r.w, h: r.h, iw: v.w, ih: v.h, sampling: smp });
            if (!this.L.video) return;
            this.vid = key; this.vidK = 0; this.vidN = -1; this.rate = RATE_START; this.keptUp = 0;
            this.log.info('cluster & HUD: the game on the cluster as a ' + v.w + 'x' + v.h + ' picture, ' + RATES[this.rate] + ' times a second to start');
        }
        if (v.n === this.vidN || now - this.vidAt < 1000 / RATES[this.rate] - 4 || !v.rgba) return;
        this.vidN = v.n; this.vidAt = now;
        const n = v.w * v.h * 4, px = v.rgba;
        this.c.pixels(this.L.video, null, Buffer.isBuffer(px) ? px.slice(0, n) : Buffer.from(px.buffer, px.byteOffset, n));
    }
    /** The game's picture shrunk to BLUR_W x BLUR_H (its middle, shaped like the cluster), softened and darkened:
     *  shown 1920x648, scaled up smoothly, it is the blurred picture behind the game. ~8 times a second. */
    _blur(v, now) {
        if (now - this.blurAt < BLUR_MS && this.L.blur) return;
        this.blurAt = now;
        const W = BLUR_W, H = BLUR_H, sw = v.w, sh = v.h, src = v.rgba;
        // the middle of the picture, shaped like the cluster (1920x648): the whole width, a band of the height
        const ch = Math.max(1, Math.min(sh, Math.round(sw * PANEL_H / 1920))), cy = (sh - ch) >> 1;
        const out = this.blurPx || (this.blurPx = new Uint8Array(W * H * 4)), acc = this.blurAcc || (this.blurAcc = new Float32Array(W * H * 3));
        for (let y = 0; y < H; y++) {
            const y0 = cy + Math.floor(y * ch / H), y1 = Math.max(y0 + 1, cy + Math.floor((y + 1) * ch / H));
            for (let x = 0; x < W; x++) {
                const x0 = Math.floor(x * sw / W), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sw / W));
                let r = 0, g = 0, b = 0, n = 0;
                if (v.yuv) {                                   // (an Xbox game's atlas: a few points made RGB here)
                    for (let yy = y0; yy < y1; yy += 4) for (let xx = x0; xx < x1; xx += 4) {
                        const Y = (src[yy * sw + xx] - 16) * 1.164, ci = sw * sh + (yy >> 1) * sw + (xx >> 1), U = src[ci] - 128, V = src[ci + (sw >> 1)] - 128;
                        r += Y + 1.596 * V; g += Y - 0.392 * U - 0.813 * V; b += Y + 2.017 * U; n++;
                    }
                } else
                for (let yy = y0; yy < y1; yy += 2) for (let xx = x0; xx < x1; xx += 2) { const i = (yy * sw + xx) * 4; r += src[i]; g += src[i + 1]; b += src[i + 2]; n++; }
                const o = (y * W + x) * 3; acc[o] = r / n; acc[o + 1] = g / n; acc[o + 2] = b / n;
            }
        }
        // a 3x3 softening, then darker towards the edges (the game and its score read over it)
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            let r = 0, g = 0, b = 0, n = 0;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                const yy = y + dy, xx = x + dx;
                if (yy < 0 || yy >= H || xx < 0 || xx >= W) continue;
                const o = (yy * W + xx) * 3; r += acc[o]; g += acc[o + 1]; b += acc[o + 2]; n++;
            }
            const ex = (x + 0.5) / W - 0.5, ey = (y + 0.5) / H - 0.5, dim = 0.55 * (1 - Math.min(0.6, (ex * ex + ey * ey) * 1.6));
            const o = (y * W + x) * 4;
            out[o] = r / n * dim; out[o + 1] = g / n * dim; out[o + 2] = b / n * dim; out[o + 3] = 255;
        }
        const px = Buffer.from(out.buffer, out.byteOffset, out.length);
        if (!this.L.blur) {
            this.L.blur = this.c.image({ target: 'panel', klass: 'overlay', z: 881, x: 0, y: 0, w: 1920, h: PANEL_H, iw: W, ih: H, sampling: 'bilinear', exclusive: 1 });
            if (!this.L.blur) return;
            if (this.L.bg) { this._drop('bg'); this.bgKey = ''; }      // the neon stood in until the first picture
        }
        this.c.pixels(this.L.blur, null, px);
    }
    _dropCluster() {
        if (this.L.bg || this.L.blur || this.L.panel || this.L.video) this.log.info('cluster & HUD: the cluster given back');
        this._drop('bg'); this._drop('blur'); this._drop('panel'); this._drop('video'); this._drop('vasset');
        this.mode = ''; this.panelKey = ''; this.vid = null; this.bgKey = '';
    }

    /* ---------- the HUD ---------- */
    _hud(board, now) {
        if (!this._can('hud', 'hud')) return;
        if (this.flash1 && now >= this.flashUntil) { this.flash1 = null; this.hudKey = ''; }
        if (!this.flash1 && this.flashes.length) {
            this.flash1 = this.flashes.shift(); this.flashUntil = now + this.flash1.ms; this.hudKey = '';
            this.log.info('cluster & HUD: HUD shows "' + this.flash1.text + '"' + (this.flash1.sub ? ' (' + this.flash1.sub + ')' : ''));
        }
        const what = this.flash1 ? { f: this.flash1 } : board ? { b: board } : null;
        if (!what) { this._drop('hud'); this.hudKey = ''; return; }
        const key = JSON.stringify(what);
        if (key === this.hudKey || (!this.flash1 && now - this.hudAt < DRAW_MS)) return;
        this.hudKey = key; this.hudAt = now;
        const small = this.hudSize[0] < 600, r = small ? HUD_SMALL : HUD_STD;
        const cv = new Canvas(r.w, r.h);
        if (this.flash1) drawFlash(cv, this.flash1, small); else drawHudScore(cv, board, small);
        const px = Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length);
        if (!this.L.hud) {
            this.L.hud = this.c.image({ target: 'hud', klass: 'overlay', z: 900, x: r.x, y: r.y, w: r.w, h: r.h });
            if (!this.L.hud) return;
            this.log.info('cluster & HUD: the score on the HUD');
        }
        this.c.pixels(this.L.hud, null, px);
    }
    _dropHud() {
        if (this.L.hud) this.log.info('cluster & HUD: the HUD given back');
        this._drop('hud'); this.hudKey = ''; this.flash1 = null;
    }

    stop() { try { if (this.c) this.c.close(); } catch (e) { /* closing */ } this.c = null; }

    _say(key, text, level) { if (this.said[key] === text) return; this.said[key] = text; this.log[level || 'info'](text); }
}

/* ---------- drawing (plain RGBA, straight alpha) ---------- */

function fit(cv, s, w, size, font) {
    s = String(s);
    if (cv.textWidth(s, size, T({ font })) <= w) return s;
    while (s.length > 1 && cv.textWidth(s + '…', size, T({ font })) > w) s = s.slice(0, -1);
    return s + '…';
}
function wrap(cv, s, w, size, font, max) {
    const words = String(s).split(' '), out = [];
    let cur = '';
    words.forEach((wd) => { const t = cur ? cur + ' ' + wd : wd; if (cv.textWidth(t, size, T({ font })) > w && cur) { out.push(cur); cur = wd; } else cur = t; });
    if (cur) out.push(cur);
    if (out.length > max) { out.length = max; out[max - 1] = fit(cv, out[max - 1] + '…', w, size, font); }
    return out.map((l) => fit(cv, l, w, size, font));
}

/** The scoreboard: the game and its note on top, a cell per player (up to four) under it; its sizes follow its
 *  height (168: the old strip, 360: the middle of the cluster). */
function drawBoard(cv, b) {
    const W = cv.w, H = cv.h, k = H / 168, s = (n) => Math.round(n * k);
    cv.roundRect(0, 0, W, H, s(22), C.bg);
    cv.strokeRoundRect(1, 1, W - 2, H - 2, s(21), 2, C.edge);
    cv.text(fit(cv, String(b.title || '').toUpperCase(), W * 0.5, s(20), 'bold'), s(22), s(32), s(20), C.title, T({ font: 'bold' }));
    if (b.note) cv.text(fit(cv, b.note, W * 0.45, s(18)), W - s(22), s(32), s(18), C.dim, T({ align: 'right' }));
    const rows = (b.rows || []).slice(0, 4), n = Math.max(1, rows.length);
    // one row of cells; in the big board (the middle of the cluster) three or four players take two rows of two
    const cols = H >= 300 && n > 2 ? 2 : n, lines = Math.ceil(n / cols);
    const gap = s(10), pad = s(14), top = s(48), cw = (W - pad * 2 - gap * (cols - 1)) / cols, ch = (H - top - pad - gap * (lines - 1)) / lines;
    const u = Math.min(ch / 106, cw / 150);                  // the strip's cell (106 high) scaled to this one
    if (!rows.length) cv.text('Scan the QR code on the screen to play', W / 2, top + (H - top) / 2, s(18), C.dim, T({ align: 'center' }));
    rows.forEach((r, i) => {
        const x = pad + (i % cols) * (cw + gap), cy = top + Math.floor(i / cols) * (ch + gap), m = (v) => Math.round(v * u);
        cv.roundRect(x, cy, cw, ch, m(14), r.on ? C.on : C.cell);
        cv.roundRect(x, cy, m(8), ch, m(4), r.out ? '#4a3f6e' : r.color);
        if (r.on) cv.strokeRoundRect(x, cy, cw, ch, m(14), 2, r.color);
        const ink = r.out ? C.dim : C.txt, big = String(r.big === undefined ? '' : r.big);
        let bs = m(40);
        while (bs > 12 && cv.textWidth(big, bs, T({ font: 'bold' })) > cw - m(30)) bs -= 2;
        const mid = cy + ch / 2;
        cv.text(fit(cv, r.name, cw - m(30), m(19)), x + m(20), mid - m(25), m(19), ink, T());
        cv.text(big, x + m(20), mid + m(21), bs, r.out ? C.dim : r.color, T({ font: 'bold' }));
        if (r.small) cv.text(fit(cv, r.small, cw - m(30), m(15)), x + m(20), mid + m(43), m(15), C.dim, T());
    });
}

/** Retro's score beside the game: the console and the game's name, then a row a player: their colour, name, which
 *  controller, and the wins they have counted. */
function drawSide(cv, b) {
    const W = cv.w, H = cv.h;
    cv.roundRect(0, 0, W, H, 22, C.bg);
    cv.strokeRoundRect(1, 1, W - 2, H - 2, 21, 2, C.edge);
    const tag = String(b.sys || 'RETRO').toUpperCase(), tw = cv.textWidth(tag, 16, T({ font: 'bold' })) + 24;
    cv.roundRect(20, 18, tw, 28, 14, C.title);
    cv.text(tag, 20 + tw / 2, 38, 16, '#0d0820', T({ font: 'bold', align: 'center' }));
    cv.text('ANIMOTION ARCADE', W - 20, 38, 14, C.dim, T({ align: 'right' }));
    const name = wrap(cv, b.note || '', W - 40, 28, 'bold', 2);
    name.forEach((l, i) => cv.text(l, 20, 86 + i * 34, 28, C.txt, T({ font: 'bold' })));
    let y = 86 + name.length * 34 + 6;
    cv.text('SCORE', 20, y + 10, 15, C.title, T({ font: 'bold' }));
    cv.fillRect(84, y + 4, W - 104, 2, C.edge);
    y += 26;
    const rows = (b.rows || []).slice(0, 4), rh = Math.min(66, (H - y - 44) / Math.max(1, rows.length));
    if (!rows.length) cv.text('Scan the QR code to play', 20, y + 30, 18, C.dim, T());
    rows.forEach((r, i) => {
        const ry = y + i * rh;
        cv.roundRect(16, ry, W - 32, rh - 8, 14, r.on ? C.on : C.cell);
        cv.roundRect(16, ry, 8, rh - 8, 4, r.color);
        cv.text(fit(cv, r.name, W - 150, 21), 36, ry + (rh - 8) / 2 - 2, 21, C.txt, T());
        if (r.small) cv.text(r.small, 36, ry + (rh - 8) / 2 + 18, 14, C.dim, T());
        cv.text(String(r.big), W - 32, ry + (rh - 8) / 2 + 15, 42, r.color, T({ font: 'bold', align: 'right' }));
    });
    cv.text(b.foot || 'WON +1 on your phone counts a win', W / 2, H - 18, 14, C.dim, T({ align: 'center' }));
}

/** The HUD's score: the game on top, then each player's colour, name and score in a row. */
function drawHudScore(cv, b, small) {
    const W = cv.w, H = cv.h, big = small ? 24 : 28;
    cv.roundRect(0, 0, W, H, 18, '#000000d0');
    cv.strokeRoundRect(2, 2, W - 4, H - 4, 16, 2, '#3a2a6e');
    cv.text(fit(cv, b.retro ? (b.note || b.title) : String(b.title || '') + (b.note ? '  ·  ' + b.note : ''), W - 32, small ? 15 : 17), W / 2, small ? 26 : 30, small ? 15 : 17, C.dim, T({ align: 'center' }));
    const rows = (b.rows || []).slice(0, 4);
    if (!rows.length) return;
    const cw = (W - 24) / rows.length, cy = small ? 70 : 84;
    rows.forEach((r, i) => {
        const x = 12 + i * cw, label = String(r.big === undefined ? '' : r.big);
        const lw = cv.textWidth(label, big, T({ font: 'bold' }));
        cv.circle(x + 12, cy - big * 0.34, 6, r.color);
        cv.text(fit(cv, r.name, Math.max(20, cw - lw - 36), small ? 16 : 18), x + 24, cy, small ? 16 : 18, '#ffffff', T());
        cv.text(label, x + cw - 8, cy, big, r.color, T({ font: 'bold', align: 'right' }));
    });
}

/** The HUD's moment: a dark box (it hides what is under it) with the words in the player's colour. */
function drawFlash(cv, f, small) {
    const W = cv.w, H = cv.h;
    cv.roundRect(0, 0, W, H, 20, '#000000e6');
    cv.strokeRoundRect(2, 2, W - 4, H - 4, 18, 3, f.color);
    const big = small ? 40 : 48;
    const ty = f.sub ? H / 2 + big * 0.18 : H / 2 + big * 0.36;
    cv.text(fit(cv, f.text, W - 36, big, 'bold'), W / 2, ty, big, f.color, T({ font: 'bold', align: 'center' }));
    if (f.sub) cv.text(fit(cv, f.sub, W - 36, small ? 18 : 22), W / 2, ty + (small ? 30 : 36), small ? 18 : 22, '#ffffff', T({ align: 'center' }));
}

module.exports = { ClusterHud, sizeOf, fitGame, toI420, toI420Scaled, drawBoard, drawSide, drawHudScore, drawFlash, GAME_BOX, SIDE, CENTRE, HUD_STD, HUD_SMALL, PANEL_H };
