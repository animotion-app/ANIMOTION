'use strict';
/**
 * BMW's M touches shared by the M Sport (ID8) and ID8 Track themes' shaders (shared/msdash.js, shared/trkdash.js), as GLSL
 * lines to drop into their main(), after `col` (the picture) and `rv` (the revs, 0..1 on BMW's 0..8 scale) are set; the
 * redline comes from u_cm.z (thousands / 8) (the owner's photos of BMW's ID8 clusters and a video of one driving, Dec 27 2026).
 *
 *   stripes(o)  BMW's M stripes behind a menu page: a blue and a red band slanting across the plate, brightest near its
 *               top and fading down, painted only on the plate's blue (o.gate: a GLSL factor, 0 none .. 1 full; the
 *               theme sends u_cm.x, the menu page shown and eased). BMW's M colours side by side: light blue, dark blue,
 *               red, each 60 px wide on BMW's picture, slanting 0.507 px across for each px down.
 *   shift(o)    BMW's shift lights: a bar of 8 segments above each top line. Hidden until the revs come within 1.6 of
 *               the redline (thousands), then lit from the outer end inward, six yellow and two red, all eight lit 0.2
 *               before the redline; from there they flash. Unlit segments grey while the bar shows.
 */
const f = (v) => { const s = String(v); return s.indexOf('.') >= 0 || s.indexOf('e') >= 0 ? s : s + '.0'; };

function stripes(o) {
    const k = f(o.slope), yr = f(o.yRef);
    return [
        '    {',
        '        float bx = ' + f(o.blueX) + ' - ' + k + ' * (p.y - ' + yr + '), dx = bx + ' + f(o.w) + ', rx = bx + ' + f(2 * o.w) + ';',
        '        float sb = smoothstep(bx - 1.0, bx + 1.0, p.x) * smoothstep(bx + ' + f(o.w + 1) + ', bx + ' + f(o.w - 1) + ', p.x);',
        '        float sd = smoothstep(dx - 1.0, dx + 1.0, p.x) * smoothstep(dx + ' + f(o.w + 1) + ', dx + ' + f(o.w - 1) + ', p.x);',
        '        float sr = smoothstep(rx - 1.0, rx + 1.0, p.x) * smoothstep(rx + ' + f(o.w + 1) + ', rx + ' + f(o.w - 1) + ', p.x);',
        '        float y0 = ' + f(o.top) + ', y1 = ' + f(o.bottom) + ', yn = (p.y - y0) / (y1 - y0);',
        '        float aB = smoothstep(-0.02, 0.2, yn) * (1.0 - 0.85 * smoothstep(0.35, 0.95, yn)) * step(yn, 1.0);',
        '        float aR = smoothstep(0.0, 0.3, yn) * (1.0 - 0.9 * smoothstep(0.33, 0.97, yn)) * step(yn, 1.0);',
        '        float plate = smoothstep(0.08, 0.16, col.b - col.r) * smoothstep(0.18, 0.3, col.b);',
        '        float g = clamp(' + o.gate + ', 0.0, 1.0) * plate;',
        '        col = mix(col, vec3(0.06, 0.53, 1.0), sb * aB * g);',
        '        col = mix(col, vec3(0.09, 0.13, 0.38), sd * mix(aB, aR, 0.5) * g);',   // M dark blue: darker than the plate, toward violet
        '        col = mix(col, vec3(0.80, 0.16, 0.29), sr * aR * g);',
        '    }',
    ];
}

function shift(o) {
    const bar = (x0, x1, outerLeft) => {
        const L = x1 - x0, gap = 5, sw = (L - 7 * gap) / 8;
        return [
            '        if (p.x > ' + f(x0 - 6) + ' && p.x < ' + f(x1 + 6) + ') {',
            '            float sx = ' + (outerLeft ? '(p.x - ' + f(x0) + ')' : '(' + f(x1) + ' - p.x)') + ' + (p.y - ' + f((o.y0 + o.y1) / 2) + ') * ' + (outerLeft ? '0.25' : '-0.25') + ';',
            '            float i = floor(sx / ' + f(sw + gap) + '), fx = sx - i * ' + f(sw + gap) + ';',
            '            float inSeg = smoothstep(-0.5, 0.5, fx) * smoothstep(' + f(sw + 0.5) + ', ' + f(sw - 0.5) + ', fx) * step(0.0, i) * step(i, 7.0) * yin;',
            '            vec3 sc = mix(vec3(1.0, 0.80, 0.08), vec3(1.0, 0.13, 0.17), step(5.5, i));',
            '            sc = mix(vec3(0.30, 0.31, 0.33), sc, step(i + 0.25, n));',
            '            sc = mix(sc, vec3(1.0, 0.13, 0.17) * flash, past);',
            '            col = mix(col, sc, inSeg * show);',
            '        }',
        ];
    };
    return [
        '    if (p.y > ' + f(o.y0 - 2) + ' && p.y < ' + f(o.y1 + 2) + ') {',
        '        float yin = smoothstep(' + f(o.y0 - 0.5) + ', ' + f(o.y0 + 0.5) + ', p.y) * smoothstep(' + f(o.y1 + 0.5) + ', ' + f(o.y1 - 0.5) + ', p.y);',
        '        float R8l = u_cm.z * 8.0, rk = rv * 8.0, st0 = R8l - 1.6, n = clamp((rk - st0) / 1.4, 0.0, 1.0) * 8.0;',
        '        float show = step(st0, rk) * step(0.5, R8l), past = step(R8l - 0.2, rk), flash = step(0.5, fract(u_clock * 6.0));',
    ].concat(bar(o.left[0], o.left[1], true), bar(o.right[0], o.right[1], false), ['    }']);
}

/**
 * The OEM clusters' colours (BMW colour, OEM clusters: settings oemClA, oemClB; the owner, Dec 27 2026, from photos of
 * an ID8 cluster in purple and orange): every pixel of BMW's blue family takes the first colour's hue, of its red family
 * the second's, keeping its own brightness and depth of colour (so BMW's shading, glows and stripes stay); whites, greys,
 * yellows and Waze untouched. u_tc = [hue A 0..1, A on, hue B 0..1, B on].
 */
function tint() {
    const rot = (hv) => 'clamp(abs(mod(' + hv + ' * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0)';
    return [
        '    if (u_tc.y > 0.5 || u_tc.w > 0.5) {',
        '        float mx = max(col.r, max(col.g, col.b)), mn = min(col.r, min(col.g, col.b)), d = mx - mn;',
        '        if (d > 0.035) {',
        '            float hh = mx == col.r ? mod((col.g - col.b) / d, 6.0) : mx == col.g ? (col.b - col.r) / d + 2.0 : (col.r - col.g) / d + 4.0;',
        '            hh /= 6.0;',
        '            float s = d / mx, wb = smoothstep(0.11, 0.06, abs(hh - 0.6)) * u_tc.y;',
        '            float dr = min(abs(hh - 0.97), 1.0 - abs(hh - 0.97)), wr = smoothstep(0.10, 0.06, dr) * u_tc.w;',
        '            vec3 ta = mx * mix(vec3(1.0), ' + rot('u_tc.x') + ', s), tb = mx * mix(vec3(1.0), ' + rot('u_tc.z') + ', s);',
        '            col = mix(col, ta, wb); col = mix(col, tb, wr);',
        '        }',
        '    }',
    ];
}

module.exports = { stripes, shift, tint };
