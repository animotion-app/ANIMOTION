'use strict';
/**
 * oem_picture.js - "Picture on BMW's own dash" (Custom Clusters, the oemPicture setting).
 *
 * With the cluster theme Off (BMW's own cluster) for the drive mode, the Showcase picture, or its video clip in Park, is
 * shown in the middle of BMW's own dash, the way Waze on Cluster shows its map: on cluster-render's "map" target (1088 x 480,
 * the KOMBI's middle slot, under BMW's gauges and readouts), on a connection of its own (<app id>_map). Nothing of the theme
 * engine is used: BMW draws the whole dash, we draw only the picture, its edges faded into black.
 *
 * The slot is asked for while a layer has content and given back when none has (map linger 0), so turning it off, a
 * theme coming on, or removing the picture gives the middle back to BMW at once. By default it does not take the slot
 * from BMW's own map (contend 0: it waits while BMW's navigation map shows there); with "Picture replaces BMW's map"
 * (oemOverMap) it does (contend 1: cluster-render takes the middle from the stock map, and retries after the stock HMI
 * takes it back). The cluster's pop-ups still come over it either way (yield 1, the default). While Waze on Cluster's map is showing on "map", the picture keeps out of its way.
 * Plain Node 8 (the car's 8.16.2).
 */
const { ClusterRender } = require('./cluster_render_client');

const TW = 1088, TH = 480;                     // the map target
const PH = TH, PWD = Math.round(TH * 16 / 9 / 4) * 4;   // the picture's rect: the target's height, 16:9 (852 x 480)
const PX = Math.round((TW - PWD) / 2 / 2) * 2;
const SYNC_MS = 1000;
// the picture's edges faded into black: rounded, soft (an effect layer over the picture and the clip)
const EDGE_FS = `precision mediump float;
varying vec2 v_uv;
uniform vec4 u_oemsz;
void main() {
    vec2 p = v_uv * u_oemsz.xy;
    vec2 h = u_oemsz.xy * 0.5;
    vec2 q = abs(p - h) - (h - vec2(46.0));
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 40.0;
    float a = smoothstep(-42.0, 6.0, d);
    gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}
`;

class OemPicture {
    /**
     * opts: { id, socketPath, log, shows (showcase.js MediaStore, the cluster's), wanted () => bool (the setting on and the
     * theme off), parked () => bool (a clip only in Park), overMap () => bool (take the middle from BMW's map), fps }
     */
    constructor(opts) {
        this.o = opts;
        this.log = opts.log;
        this.c = null;
        this.layers = [];
        this.key = '';
        this.vid = 0;
        this.fi = 0;
        this.buf = null;
        this.syncT = null;
        this.clipT = null;
        this.state = 'off';          // off | waiting | showing (the status line)
    }
    start() { if (!this.syncT) this.syncT = setInterval(() => this._guard(() => this.sync()), SYNC_MS); this.sync(); }
    stop() {
        clearInterval(this.syncT); this.syncT = null;
        this._drop();
        if (this.c) { try { this.c.close(); } catch (e) { /* gone */ } this.c = null; }
        this.key = ''; this.state = 'off';
    }
    _guard(f) { try { f(); } catch (e) { this.log.warn('oem picture: ' + (e && e.message)); } }
    /** The status line's words, or '' while off. */
    info() {
        if (this.state === 'off') return '';
        if (this.state === 'showing') return 'Picture on BMW\'s dash: showing';
        return 'Picture on BMW\'s dash: waiting for the middle of the cluster' + (this.holder === 'stock' ? ' (BMW\'s map has it)' : this.holder === 'foreign' ? ' (another app has it)' : '');
    }
    /** Shown, changed or taken away: called every second, and at once after a new or removed picture. */
    sync() {
        const s = this.o.shows;
        const has = !!s && (s.hasPicture() || s.hasClip());
        const want = has && this.o.wanted();
        const clip = want && s.hasClip() && this.o.parked();
        const over = want && !!(this.o.overMap && this.o.overMap());
        const key = want ? (clip ? 'clip' : 'pic') + ':' + s.version + (over ? ':over' : '') : '';
        if (key === this.key) return;
        this.key = key;
        this._drop();
        if (!want) {
            if (this.c) { try { this.c.close(); } catch (e) { /* gone */ } this.c = null; this.log.info('oem picture: off, the middle back to BMW'); }
            this.state = 'off';
            return;
        }
        if (!this.c) {
            this.c = new ClusterRender(this.o.id + '_map', this.o.socketPath);
            this.c.on('ready', () => this.log.info('oem picture: cluster-render ready'));
            this.c.on('target', (target, st, holder) => {
                if (target !== 'map') return;
                this.state = st === 'shown' || st === 'lingering' ? 'showing' : 'waiting';
                this.holder = holder || '';
            });
            this.c.on('disconnected', () => { this.state = 'waiting'; });
            this.c.connect();
        }
        this.state = 'waiting';
        const base = { target: 'map', klass: 'content', x: PX, y: 0, w: PWD, h: PH, contend: over ? 1 : 0 };
        if (clip) {
            this.vid = this.c.video(Object.assign({ vw: s.vw, vh: s.vh, fps: this.o.fps || 12, stall_ms: 600000, z: 1 }, base));
            if (this.vid) this.layers.push(this.vid);
            this.buf = this.buf && this.buf.length === s.fb ? this.buf : Buffer.alloc(s.fb);
            this.fi = 0;
            this.clipT = setInterval(() => this._guard(() => {
                if (!this.c || !this.c.ready || !this.vid) return;
                if (s.readFrame(this.fi, this.buf)) this.c.frame(this.vid, this.buf, this.fi + 1);
                this.fi = (this.fi + 1) % Math.max(1, s.frames);
            }), Math.round(1000 / (this.o.fps || 12)));
        }
        if (s.hasPicture()) {
            const img = this.c.image(Object.assign({ iw: s.pw, ih: s.ph, sampling: 'bilinear', z: 0 }, base));
            if (img) { this.layers.push(img); this.c.pixels(img, null, s.pic); }
        }
        const edge = this.c.effect({ target: 'map', klass: 'content', z: 2, x: PX, y: 0, w: PWD, h: PH, fs: EDGE_FS, contend: over ? 1 : 0 });
        if (edge) { this.layers.push(edge); this.c.uniform(edge, 'u_oemsz', [PWD, PH, 0, 0], { type: 'vec4' }); }
        this.log.info('oem picture: ' + (clip ? 'the clip' : 'the picture') + ' in the middle of BMW\'s dash' + (over ? ', in place of BMW\'s map' : '') + ' (map target ' + PX + ',0 ' + PWD + 'x' + PH + ')');
    }
    _drop() {
        clearInterval(this.clipT); this.clipT = null;
        if (this.c) this.layers.forEach((r) => { try { this.c.drop(r); } catch (e) { /* gone */ } });
        this.layers = []; this.vid = 0;
    }
}

module.exports = { OemPicture, RECT: [PX, 0, PWD, PH], TW, TH };
