'use strict';
/**
 * oem_tint.js - "BMW dash colour" (Custom Clusters, the oemTint setting and the BMW colour tab's wheel).
 *
 * With the cluster theme Off (BMW's own cluster), BMW's own dash in a colour: one effect layer over the whole panel, blended
 * with "min" (cluster-render render state, hello render_state 1): each channel becomes the smaller of ours and BMW's. Ours is
 * the colour exactly over BMW's own white line art (its outlines, ticks, numbers, small fuel and oil scales, bottom lines and
 * their glow), white everywhere else (which changes nothing), so BMW's white turns that colour and nothing else changes.
 * Where the line art is comes from a photo of the car's own cluster flattened to the panel (oem_tint_mask.js, made by
 * tools/gen_tint_mask.py: fitted to the display's edges to 2 px, a second photo agreeing to 1 px), sampled as an R8 asset.
 * Coloured things stay out of it by their colour (needles, red zone, warning lights, the cold zone), and the middle, the
 * bottom strip, the big speed and gear letter and the speed limit sign are cut out; the moving needles are kept clear
 * where they are now (along the numbers' path, from the speed and revs).
 *
 * An owner whose dash differs from ours (other scales, another model) sends their own mask from a photo of it (the phone
 * page's Dash colour tab, oem_tint_custom.js): used in place of the built-in one, with its own needles' path.
 *
 * While this layer is up the panel target is shown, so the cluster takes BMW's media widget (slot 0x200) off screen, as
 * with any theme. Connection <app id>_tint. Plain Node 8 (the car's 8.16.2).
 */
const { ClusterRender } = require('./cluster_render_client');

const W = 1920, H = 720;
// the layer stops above BMW's bottom strip (y 660), as every theme does: a layer over the strip's gear letter makes BMW
// black out its gear box on the right (visible.js); the mask leaves the strip out anyway (Dec 9 2026)
const LH = 660;
const SYNC_MS = 1000;
const MK = require('./oem_tint_mask');
// BMW's own line art from a photo of the car's cluster (tools/gen_tint_mask.py): where the colour goes, an R8 asset sampled
// over the panel; the moving needles kept clear (their place from the speed and revs along the numbers' path)
const TINT_FS = `precision highp float;
varying vec2 v_uv;
uniform sampler2D u_tmask;
uniform vec4 u_tcol;
uniform vec4 u_nd1;
uniform vec4 u_nd2;
// the needle's keep-clear strip: square at its inner end (nothing kept clear behind it), so the number the needle rests
// by keeps its colour (the owner's photos, Dec 18 2026: the 0 mph and the 1 of the revs stayed white at rest)
float seg(vec2 p, vec4 s) {
    vec2 pa = p - s.xy, ba = s.zw - s.xy;
    float t = dot(pa, ba) / max(dot(ba, ba), 1.0);
    if (t < 0.0) return 1e4;
    return length(pa - ba * min(t, 1.0));
}
void main() {
    vec2 p = v_uv * vec2(${W.toFixed(1)}, ${LH.toFixed(1)});
    float m = texture2D(u_tmask, vec2(v_uv.x, v_uv.y * ${(LH / H).toFixed(6)})).r;
    m *= smoothstep(13.0, 24.0, seg(p, u_nd1)) * smoothstep(13.0, 24.0, seg(p, u_nd2));
    gl_FragColor = vec4(mix(vec3(1.0), u_tcol.rgb, m * u_tcol.a), 1.0);
}
`;

/**
 * Where a needle is at `f` (0..1 of its scale) along the numbers' path `pts` ([f, x, y]): BMW's needle is a short bar that
 * points away from a pivot inside the dial, from just outside the number out across the outline (measured on the photo:
 * at 0 mph it runs from the 0 down and left), so the bar from there outwards is kept clear and the number keeps the colour.
 */
function needleAt(pts, f, pivot) {
    f = Math.max(0, Math.min(1, f));
    let i = 1;
    while (i < pts.length - 1 && pts[i][0] < f) i++;
    const a = pts[i - 1], b = pts[i], t = Math.max(0, Math.min(1, (f - a[0]) / ((b[0] - a[0]) || 1)));
    const x = a[1] + (b[1] - a[1]) * t, y = a[2] + (b[2] - a[2]) * t;
    let nx = x - pivot[0], ny = y - pivot[1];
    const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    return [x + nx * 26, y + ny * 26, x + nx * 120, y + ny * 120];      // from just past the number (1.9.108: was 20, round-ended)
}
const SPEED_MID = [600, 470], REV_MID = [1320, 470];

/** The mask's pixels, unpacked once. */
let maskPx = null;
function maskPixels() {
    if (!maskPx) maskPx = require('zlib').inflateSync(Buffer.from(MK.MASK, 'base64'));
    return maskPx;
}

/**
 * A hue (0..359) as rgb 0..1: BMW's white becomes exactly this. 15 % white in it, so BMW's dark navy and greys keep
 * most of their tone (a pure colour's zero channels would take theirs away).
 */
function hueRgb(h) {
    const f = (n) => { const k = (n + h / 60) % 6; return 1 - Math.max(0, Math.min(k, 4 - k, 1)); };
    return [f(5), f(3), f(1)].map((v) => 0.15 + 0.85 * v);
}

class OemTint {
    /**
     * opts: { id, socketPath, log, hue () => -1 (off) or 0..359, wanted () => bool (the theme off), values () => [speed, rpm, red, fuel, oil] 0..1,
     * custom () => the owner's own mask from their photo (oem_tint_custom.js: { mask, speed, rev }) or null, customVersion () => a number that changes with it }
     */
    constructor(opts) {
        this.o = opts;
        this.log = opts.log;
        this.c = null;
        this.ref = 0;
        this.hue = -1;
        this.last = '';
        this.state = 'off';          // off | waiting | showing | old (the service has no render state)
        this.syncT = null;
        this.valT = null;
    }
    start() {
        if (!this.syncT) this.syncT = setInterval(() => this._guard(() => this.sync()), SYNC_MS);
        if (!this.valT) this.valT = setInterval(() => this._guard(() => this._values()), 100);
        this.sync();
    }
    stop() {
        clearInterval(this.syncT); this.syncT = null;
        clearInterval(this.valT); this.valT = null;
        this._off();
    }
    _guard(f) { try { f(); } catch (e) { this.log.warn('bmw colour: ' + (e && e.message)); } }
    info() {
        if (this.state === 'old') return 'BMW dash colour needs a newer cluster-render (render state)';
        if (this.state === 'off') return '';
        return this.state === 'showing' ? 'BMW dash colour on' : 'BMW dash colour: waiting for the cluster';
    }
    sync() {
        const h = this.o.wanted() ? this.o.hue() : -1;
        if (h < 0) { this._off(); return; }
        if (!this.c) {
            this.c = new ClusterRender(this.o.id + '_tint', this.o.socketPath);
            // after a reconnect the client makes the layer, the mask and its bind again itself, with its uniforms: making
            // them again here too left two (1.9.110: the owner's log, Dec 19 13:02, the cluster's renderer restarted; the copy
            // kept the needles' strips where they were)
            this.c.on('ready', () => {
                if (!this.c.renderState) { this.state = 'old'; this.log.warn('bmw colour: this cluster-render has no render state (blend min): update it'); return; }
                this.sync(); this._values(true);
            });
            this.c.on('target', (target, st) => { if (target === 'panel' && this.state !== 'old') this.state = st === 'shown' || st === 'lingering' ? 'showing' : 'waiting'; });
            this.c.connect();
            this.state = 'waiting';
            return;
        }
        if (!this.c.ready || this.state === 'old') return;
        if (!this.ref) {
            const cu = this._custom(), px = cu ? cu.mask : maskPixels();
            this.maskVer = this._customVer();
            this.mask = this.c.asset({ target: 'panel', format: 'r8', w: MK.W, h: MK.H, sampling: 'bilinear' });
            if (!this.mask) { this.log.warn('bmw colour: mask refused'); return; }
            this.c.pixels(this.mask, null, px);
            this.ref = this.c.effect({ target: 'panel', klass: 'overlay', z: 50, x: 0, y: 0, w: W, h: LH, fs: TINT_FS, blend: 'min' });
            if (!this.ref) { this.log.warn('bmw colour: layer refused'); return; }
            this.c.bind(this.ref, 'u_tmask', this.mask);
            this.last = '';
            this.log.info('bmw colour: on, over BMW\'s own dash (blend min)' + (cu ? ', the owner\'s own mask' : ''));
        } else if (this._customVer() !== this.maskVer) {
            // the owner sent a mask from their photo, or went back to the standard one: the same asset, new pixels
            this.maskVer = this._customVer();
            const cu = this._custom();
            this.c.pixels(this.mask, null, cu ? cu.mask : maskPixels());
            this._values(true);
            this.log.info('bmw colour: ' + (cu ? 'the owner\'s own mask now' : 'the standard mask now'));
        }
        if (h !== this.hue) {
            this.hue = h;
            const c = h >= 360 ? [1, 1, 1] : hueRgb(h);
            this.c.uniform(this.ref, 'u_tcol', [c[0], c[1], c[2], 1], { type: 'vec4' });
            this._values(true);
        }
    }
    _values(force) {
        if (!this.ref || !this.c || !this.c.ready) return;
        const v = this.o.values(), cu = this._custom();
        const n1 = needleAt(cu ? cu.speed : MK.SPEED, v[0] || 0, SPEED_MID).map(Math.round), n2 = needleAt(cu ? cu.rev : MK.REV, v[1] || 0, REV_MID).map(Math.round);
        const key = n1.join(',') + '|' + n2.join(',');
        if (!force && key === this.last) return;
        this.last = key;
        this.c.uniform(this.ref, 'u_nd1', n1, { type: 'vec4' });
        this.c.uniform(this.ref, 'u_nd2', n2, { type: 'vec4' });
    }
    _custom() { try { return this.o.custom ? this.o.custom() : null; } catch (e) { return null; } }
    _customVer() { try { return this.o.customVersion ? this.o.customVersion() : 0; } catch (e) { return 0; } }
    _off() {
        if (this.c) { try { this.c.close(); } catch (e) { /* gone */ } this.log.info('bmw colour: off'); }
        this.c = null; this.ref = 0; this.mask = 0; this.hue = -1; this.state = 'off';
    }
}

module.exports = { OemTint, hueRgb, TINT_FS, needleAt, maskPixels };
