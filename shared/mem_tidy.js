'use strict';
/**
 * mem_tidy.js - keeps ANIMOTION under the car's memory threshold (192 MB: build.py's memoryThresholdKB), past which the
 * car stops the app and starts it again a few seconds later.
 *
 * The owner's log of Dec 23 2026 (1.9.116): every theme picked in turn, one every 3-5 s, for about a minute (Mario, the
 * six Game Boi themes, Beerus, Batman, SpiderMan, Joker, One Piece Luffy, Gear 5), then "exit code 0 rss=224MB" and the
 * app back 4 s later. Each theme built decompresses its pictures and makes their pixels (a Game Boi Batman build alone:
 * 4 MB of sheets, Beerus about 40 MB of art for a moment), and the car's Node 8 hands a Buffer's memory back only when its
 * collector runs, which a quiet JavaScript heap seldom makes it do: the old themes' pictures piled up. The bench showed
 * the same climb (137 -> 222 MB in one round of the 13 themes). As the Arcade does in Xbox games (0.10.46), the collector
 * is now run after each theme is built, and whenever the app is past TIDY_MB (at most every 4 s).
 *
 * Dec 29 2026 (1.9.173, his log of 1.9.172): the collector ran 133 times in ten minutes, twice over (the cluster and the HUD each had
 * a MemTidy), freed nothing, and held the app up each time; the memory still went from 140 to 188 MB. So: one for the app; past
 * TIDY_MB only once the memory has grown by GROW_MB since the last time (or after CALM_MS); and from DEEP_MB on after a theme is built,
 * behind its curtain, the collector also closes the heap's gaps up (--always_compact), at most every DEEP_GAP_MS.
 */
const MB = 1048576;
const TIDY_MB = Number(process.env.ANIMOTION_TIDY_MB) || 120;   // past this, the collector at each check
const WARN_MB = 170;                                              // past this after tidying, said in the log
const EVERY_MS = 5000, GAP_MS = 4000, GROW_MB = 4, CALM_MS = 120000, DEEP_MB = Number(process.env.ANIMOTION_DEEP_MB) || 150, DEEP_GAP_MS = 20000;

let gcFn = null;
function gcNow() {
    if (!gcFn) {
        if (typeof global.gc === 'function') gcFn = global.gc;
        else { try { require('v8').setFlagsFromString('--expose_gc'); gcFn = require('vm').runInNewContext('gc'); } catch (e) { gcFn = () => {}; } }
    }
    try { gcFn(); } catch (e) { /* ignore */ }
}
/** The collector with the heap's pages closed up: gives back what a plain run leaves half empty. */
function gcDeep() {
    const v8 = require('v8');
    try { v8.setFlagsFromString('--always_compact'); gcNow(); } catch (e) { /* ignore */ }
    try { v8.setFlagsFromString('--noalways_compact'); } catch (e) { /* ignore */ }
}
function mem() { const m = process.memoryUsage(); return { rss: m.rss / MB, heap: m.heapUsed / MB, ext: m.external / MB }; }
function memText(m) { m = m || mem(); return Math.round(m.rss) + ' MB (heap ' + Math.round(m.heap) + ', buffers ' + Math.round(m.ext) + ')'; }

/** BMW's stripes are over the cluster (hud.js, till when at most). */
function opening() { return (global.ANIMOTION_OPENING || 0) > Date.now(); }

class MemTidy {
    constructor(log) {
        this.log = log;
        this.at = 0; this.count = 0; this.warned = 0; this.peak = 0; this.left = 0; this.deepAt = 0; this.tookMs = 0; this.mostMs = 0;
        this.timer = setInterval(() => this.check(), EVERY_MS);
        if (this.timer.unref) this.timer.unref();
        this.soonT = [];
    }
    /** The collector now (at most every GAP_MS unless forced); returns the memory after it. */
    tidy(force, deep) {
        const now = Date.now();
        if (!force && now - this.at < GAP_MS) return mem();
        this.count++;
        if (deep && mem().rss >= DEEP_MB && now - this.deepAt > DEEP_GAP_MS) { this.deepAt = now; gcDeep(); } else gcNow();
        this.at = Date.now(); this.tookMs = this.at - now; this.mostMs = Math.max(this.mostMs, this.tookMs);
        const m = mem(); this.left = m.rss;
        return m;
    }
    /** Each check: past TIDY_MB, tidied; still past WARN_MB after it, said (once a minute). */
    check() {
        let m = mem();
        if (m.rss > this.peak) this.peak = m.rss;
        if (opening() && m.rss < WARN_MB) return;
        if (m.rss < TIDY_MB || (this.left && m.rss < this.left + GROW_MB && Date.now() - this.at < CALM_MS)) return;
        const before = m.rss;
        m = this.tidy(false);
        if (m.rss > WARN_MB && Date.now() - this.warned > 60000) {
            this.warned = Date.now();
            this.log.warn('memory: ' + memText(m) + ' after tidying (was ' + Math.round(before) + ' MB); the car stops the app past 192 MB');
        }
    }
    /** After a theme is built: the old theme's pictures freed now, and once more when the new one's have gone out. */
    soon(why) {
        this.soonT.forEach(clearTimeout);
        const from = Date.now();
        this.soonT = [1500, 6000].map((ms, i) => {
            const run = () => {
            // BMW's stripes still over the cluster (hud.js): after them, the collector holds everything up for 0.1 to 0.3 s
            if (opening() && Date.now() - from < ms + 8000) { this.soonT[i] = setTimeout(run, 200); if (this.soonT[i].unref) this.soonT[i].unref(); return; }
            const b = mem(), a = this.tidy(true, ms < 2000);
            if (ms > 2000) this.log.info('memory after ' + why + ': ' + memText(a) + ' (tidied from ' + Math.round(b.rss) + ' MB, ' + this.count + ' times so far, ' + this.mostMs + ' ms at most)');
            };
            return setTimeout(run, ms);
        });
        this.soonT.forEach((t) => t.unref && t.unref());
    }
    text() { return memText(); }
    stop() { clearInterval(this.timer); this.soonT.forEach(clearTimeout); }
}

module.exports = { MemTidy, gcNow, memText, mem };
