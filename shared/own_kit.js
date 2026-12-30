'use strict';
/**
 * own_kit.js - what ANIMOTION adds to the files it shares with the Arcade (kit/, cluster_render_client.js), added here at the start
 * in place of in them: the MGU Store counts any change of a shared file as an update of both apps (the owner, Dec 30 2026: "arcade
 * keeps updating"; two ANIMOTION updates of that day had each changed one). tools/check_listing.js says when it happens again.
 * Loaded first by hud.js and road_screen.js; in this app's process only. Plain Node 8.
 */
const { Canvas } = require('./kit/canvas');
const { ClusterRender } = require('./cluster_render_client');

if (!Canvas.prototype.ownKit) {
    Canvas.prototype.ownKit = true;
    /** Draw an RGBA image (sw x sh bytes) scaled into x, y, w, h, nearest pixel, its see-through pixels over what is there
     *  (the kit's own takes every image as opaque): Road View's cars and signs. */
    Canvas.prototype.drawImage = function (src, sw, sh, x, y, w, h) {
        const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y));
        const x1 = Math.min(this.w, Math.round(x + w)), y1 = Math.min(this.h, Math.round(y + h));
        if (x1 <= x0 || y1 <= y0) return this;
        const d = this.d, fx = sw / w, fy = sh / h;
        for (let py = y0; py < y1; py++) {
            const sy = Math.min(sh - 1, ((py - y + 0.5) * fy) | 0) * sw;
            let di = (py * this.w + x0) * 4;
            for (let px = x0; px < x1; px++, di += 4) {
                const si = (sy + Math.min(sw - 1, ((px - x + 0.5) * fx) | 0)) * 4, a = src[si + 3];
                if (a === 255) { d[di] = src[si]; d[di + 1] = src[si + 1]; d[di + 2] = src[si + 2]; d[di + 3] = 255; } else if (a) {
                    const k = a / 255;
                    d[di] += (src[si] - d[di]) * k; d[di + 1] += (src[si + 1] - d[di + 1]) * k; d[di + 2] += (src[si + 2] - d[di + 2]) * k; d[di + 3] = Math.max(d[di + 3], a);
                }
            }
        }
        return this;
    };
}
if (!ClusterRender.prototype.ownKit) {
    ClusterRender.prototype.ownKit = true;
    const event = ClusterRender.prototype._event, hostMsg = ClusterRender.prototype._hostMsg;
    /** The hello says whether a host may name the picture it wants (PROTOCOL.md "The host's layout"). */
    ClusterRender.prototype._event = function (ev) {
        if (ev && ev.ev === 'hello') this.hostLayout = ev.host_layout === 1;
        return event.apply(this, arguments);
    };
    /** opts.layout: that picture, "<owner>/<name>" (an older service ignores it). */
    ClusterRender.prototype._hostMsg = function (m, opts) {
        const out = hostMsg.apply(this, arguments);
        if (opts.layout) out.layout = opts.layout;
        return out;
    };
}
