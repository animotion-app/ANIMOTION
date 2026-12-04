'use strict';
/**
 * Showcase cluster theme (layout sc.json): the driver's own picture, or a short video clip, in a big window in the middle
 * of the cluster, the speed on the left and the gear, drive mode and revs on the right, fuel and oil as bars under them.
 *
 * The picture and the clip come from the phone, on the Photo Dash page's server (photo.js, same PIN): /show. The phone's
 * browser does all the decoding, so the head unit needs none:
 *   - a picture: cropped and scaled to PW x PH and sent as raw RGBA (an image layer);
 *   - a clip: the phone seeks through the video it picked and sends CLIP_FPS frames a second, each scaled to VW x VH and
 *     turned into cluster-render's 4:2:0 atlas (PROTOCOL.md: Y w x h, then U and V side by side, w/2 each, in h/2 rows;
 *     full-range BT.601, as cluster-render's own shader turns it back), CLIP_MAX_S seconds at most. Stored as one file and
 *     played in a loop on a video layer, scaled up to the window. The clip plays only while the car is parked (the gear in
 *     P, or still with no gear known): driving, the picture shows (or the clip's first frame, without one).
 */
const fs = require('fs');
const path = require('path');

// the window, in panel px (the hood line hides the top corners, the camera sits over the top middle, BMW's strip is below 660)
const WIN = [512, 112, 896, 504], RADIUS = 26;
const PW = 896, PH = 504;                       // the picture, at the window's size
const QR = [72, 92, 320];                       // without a picture or clip: the phone link's QR code in the window (x, y, size)
const VW = 640, VH = 360;                       // a clip's frames (scaled up 1.5x to the window): 345,600 bytes each
const FB = VW * VH * 3 / 2;
const CLIP_FPS = 12, CLIP_MAX_S = 10, CLIP_MAX_FRAMES = CLIP_FPS * CLIP_MAX_S;
// the picture's (pw x ph) and a clip's frames' (vw x vh) size on each screen; the phone page has the same table
const TARGETS = {
    cluster: { pw: PW, ph: PH, vw: VW, vh: VH },
    hud: { pw: 320, ph: 180, vw: 320, vh: 180 },
    screen: { pw: 1600, ph: 560, vw: 640, vh: 360 },
};

class MediaStore {
    /** dims: { pw, ph, vw, vh } (TARGETS: the cluster's, the HUD's, the centre screen's); the cluster's by default. */
    constructor(dataDir, log, dims) {
        this.dir = dataDir || '.';
        this.log = log;
        const d = dims || TARGETS.cluster;
        this.pw = d.pw; this.ph = d.ph; this.vw = d.vw; this.vh = d.vh; this.fb = d.vw * d.vh * 3 / 2;
        this.picFile = path.join(this.dir, 'showcase_picture.rgba');
        this.clipFile = path.join(this.dir, 'showcase_clip.yuv');
        this.version = 0;          // changes with every new or removed picture or clip
        this.pic = null;
        this.frames = 0;
        this.fd = null;
        this._load();
    }
    _load() {
        try { const b = fs.readFileSync(this.picFile); this.pic = b.length === this.pw * this.ph * 4 ? b : null; } catch (e) { this.pic = null; }
        this._openClip();
        this.version++;
    }
    _openClip() {
        if (this.fd !== null) { try { fs.closeSync(this.fd); } catch (e) { /* closed */ } }
        this.fd = null; this.frames = 0;
        try {
            const n = Math.floor(fs.statSync(this.clipFile).size / this.fb);
            if (n > 0) { this.fd = fs.openSync(this.clipFile, 'r'); this.frames = Math.min(n, CLIP_MAX_FRAMES); }
        } catch (e) { /* none */ }
    }
    hasPicture() { return !!this.pic; }
    hasClip() { return this.frames > 0; }
    /** Frame i of the clip (0..frames-1) into buf (FB bytes); false when it can't be read. */
    readFrame(i, buf) {
        if (this.fd === null) return false;
        try { return fs.readSync(this.fd, buf, 0, this.fb, (i % this.frames) * this.fb) === this.fb; } catch (e) { return false; }
    }
    savePicture(buf) {
        if (!Buffer.isBuffer(buf) || buf.length !== this.pw * this.ph * 4) return false;
        const out = Buffer.from(buf);
        for (let i = 3; i < out.length; i += 4) out[i] = 255;      // opaque: the frame's edge draws the corners
        try { fs.writeFileSync(this.picFile, out); } catch (e) { this.log.warn('showcase: cannot save the picture: ' + e); return false; }
        this.pic = out; this.version++;
        return true;
    }
    /** A clip arrived in tmp (its frames one after another): kept when whole, else thrown away. */
    takeClip(tmp) {
        let n = 0;
        try { const sz = fs.statSync(tmp).size; n = sz % this.fb === 0 ? sz / this.fb : 0; } catch (e) { n = 0; }
        if (n < 1 || n > CLIP_MAX_FRAMES) { try { fs.unlinkSync(tmp); } catch (e) { /* gone */ } return false; }
        try { fs.renameSync(tmp, this.clipFile); } catch (e) { this.log.warn('showcase: cannot save the clip: ' + e); return false; }
        this._openClip(); this.version++;
        this.log.info('showcase: clip of ' + n + ' frames (' + (n / CLIP_FPS).toFixed(1) + ' s)');
        return true;
    }
    clear(what) {
        if (what !== 'clip') { try { fs.unlinkSync(this.picFile); } catch (e) { /* none */ } this.pic = null; }
        if (what !== 'picture') { if (this.fd !== null) { try { fs.closeSync(this.fd); } catch (e) { /* closed */ } } this.fd = null; this.frames = 0; try { fs.unlinkSync(this.clipFile); } catch (e) { /* none */ } }
        this.version++;
    }
}

// The frame round the window, and the theme's background, readouts' bars and glow: everything but the window itself
const SCFRAME = `precision mediump float;
varying vec2 v_uv;
uniform vec2 u_scsize;
uniform vec4 u_scwin;
uniform vec4 u_sccol;
uniform vec4 u_scbar;
float sdbox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + vec2(r);
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float bar(vec2 p, vec4 r, float f) {
    vec2 c = r.xy + r.zw * 0.5;
    float d = sdbox(p - c, r.zw * 0.5, r.w * 0.5);
    float body = smoothstep(1.0, -1.0, d);
    float lit = step(p.x, r.x + r.z * f);
    return body * (0.18 + 0.82 * lit);
}
void main() {
    vec2 p = v_uv * u_scsize;
    vec2 c = u_scwin.xy + u_scwin.zw * 0.5;
    float d = sdbox(p - c, u_scwin.zw * 0.5, ${RADIUS.toFixed(1)});
    vec3 acc = u_sccol.rgb;
    float y = v_uv.y;
    vec3 col = mix(vec3(0.030, 0.045, 0.085), vec3(0.004, 0.006, 0.014), y);
    vec2 q = (v_uv - vec2(0.5, 0.42)) * vec2(1.0, 0.62);
    col *= 1.0 - 0.55 * clamp(length(q) * 1.4, 0.0, 1.0);
    float lines = 0.5 + 0.5 * sin(p.y * 0.9);
    col += acc * 0.012 * lines;
    float glow = exp(-max(d, 0.0) / 34.0);
    col += acc * glow * 0.35;
    float under = smoothstep(2.0, 0.0, abs(p.y - 452.0)) * smoothstep(0.0, 60.0, min(p.x - 70.0, 420.0 - p.x)) * step(p.x, 420.0) * step(70.0, p.x);
    under += smoothstep(2.0, 0.0, abs(p.y - 452.0)) * smoothstep(0.0, 60.0, min(p.x - 1500.0, 1850.0 - p.x)) * step(p.x, 1850.0) * step(1500.0, p.x);
    col = mix(col, acc, clamp(under, 0.0, 1.0) * 0.8);
    float b1 = bar(p, vec4(90.0, 500.0, 310.0, 10.0), u_scbar.x);
    float b2 = bar(p, vec4(1520.0, 500.0, 310.0, 10.0), u_scbar.y);
    vec3 warm = mix(acc, vec3(1.0, 0.25, 0.2), u_scbar.z);
    col = mix(col, acc, b1);
    col = mix(col, warm, b2);
    float ring = smoothstep(2.4, 0.4, abs(d - 1.2));
    col = mix(col, mix(acc, vec3(1.0), 0.35), ring * 0.95);
    float inside = smoothstep(0.6, -0.6, d);
    float a = max(1.0 - inside, ring * 0.95);
    gl_FragColor = vec4(col, a);
}
`;

const ACCENT = { comfort: [60, 170, 255], eco: [70, 220, 150], sport: [255, 70, 55] };

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Showcase</title><style>
body{font:16px system-ui,sans-serif;background:#0b0c10;color:#eee;margin:0;padding:16px;max-width:520px;margin:auto}
h1{font-size:20px}h2{font-size:17px;margin-top:26px}label{display:block;margin:12px 0 4px;color:#9aa}
input,button{font:inherit;width:100%;box-sizing:border-box;padding:10px;border-radius:8px;border:1px solid #345;background:#151821;color:#eee}
button{background:#3aa0ff;color:#071019;border:0;font-weight:600;margin-top:12px}.sec{background:#333;color:#eee}
canvas{width:100%;border-radius:14px;background:#000;margin-top:8px;touch-action:none}
.msg{margin-top:10px;color:#8d8;min-height:1.2em}.row{display:flex;gap:8px}.row>*{flex:1}progress{width:100%;height:10px;margin-top:8px}
small{color:#889}</style></head><body>
<h1>Showcase</h1><p><a href="/" style="color:#3aa0ff">&larr; Photo Dash</a></p><small>Your picture or a video clip in the middle of the cluster. The clip plays only while the car is in Park.</small>
<label>PIN (on the cluster)</label><input id="pin" inputmode="numeric" maxlength="4">
<h2>Picture</h2>
<input id="pf" type="file" accept="image/*"><canvas id="pc" width="__PW__" height="__PH__"></canvas>
<label>Zoom</label><input id="pz" type="range" min="1" max="4" step="0.01" value="1">
<div class="row"><div><label>Left / right</label><input id="px" type="range" min="-1" max="1" step="0.01" value="0"></div>
<div><label>Up / down</label><input id="py" type="range" min="-1" max="1" step="0.01" value="0"></div></div>
<button id="psend">Show the picture</button><button id="pclear" class="sec">Remove the picture</button><div id="pmsg" class="msg"></div>
<h2>Video clip</h2>
<input id="vf" type="file" accept="video/*"><canvas id="vc" width="__VW__" height="__VH__"></canvas>
<label>Start at <span id="vst">0.0</span> s</label><input id="vs" type="range" min="0" max="0" step="0.1" value="0">
<label>Length <span id="vlt">__MAX__</span> s</label><input id="vl" type="range" min="1" max="__MAX__" step="0.5" value="__MAX__">
<button id="vsend">Make the clip and send it</button><progress id="vp" max="1" value="0"></progress>
<button id="vclear" class="sec">Remove the clip</button><div id="vmsg" class="msg"></div>
<script>
var PW=__PW__,PH=__PH__,VW=__VW__,VH=__VH__,FPS=__FPS__,MAX=__MAX__,$=function(i){return document.getElementById(i)};
try{$('pin').value=localStorage.getItem('pdpin')||''}catch(e){}
function say(id,t,bad){var m=$(id);m.style.color=bad?'#f88':'#8d8';m.textContent=t}
function pin(){try{localStorage.setItem('pdpin',$('pin').value)}catch(e){}return encodeURIComponent($('pin').value)}
function send(url,body,prog){return new Promise(function(ok,no){var x=new XMLHttpRequest();x.open('POST',url+'?pin='+pin());
x.upload.onprogress=function(e){if(prog&&e.lengthComputable)prog(e.loaded/e.total)};x.onload=function(){x.status==200?ok(x.responseText):no(new Error(x.responseText||('HTTP '+x.status)))};
x.onerror=function(){no(new Error('The car did not answer: same Wi-Fi as the car?'))};x.send(body)})}
function cover(cx,src,sw,sh,W,H,z,ox,oy){var s=Math.max(W/sw,H/sh)*z,w=W/s,h=H/s,x=(sw-w)/2*(1+ox),y=(sh-h)/2*(1+oy);cx.fillStyle='#000';cx.fillRect(0,0,W,H);cx.drawImage(src,x,y,w,h,0,0,W,H)}
var img=null,pc=$('pc'),px=pc.getContext('2d');
function pdraw(){if(img)cover(px,img,img.width,img.height,PW,PH,+$('pz').value,+$('px').value,+$('py').value)}
$('pf').onchange=function(e){var f=e.target.files[0];if(!f)return;var i=new Image();i.onload=function(){img=i;pdraw()};i.src=URL.createObjectURL(f)};
['pz','px','py'].forEach(function(i){$(i).oninput=pdraw});
$('psend').onclick=function(){if(!img)return say('pmsg','Pick a picture first',1);pdraw();say('pmsg','Sending...');
send('/show/picture',px.getImageData(0,0,PW,PH).data.buffer).then(function(){say('pmsg','Done: it is on the cluster')}).catch(function(e){say('pmsg',e.message,1)})};
$('pclear').onclick=function(){send('/show/clear?what=picture','').then(function(){say('pmsg','Removed')}).catch(function(e){say('pmsg',e.message,1)})};
var vid=document.createElement('video');vid.muted=true;vid.playsInline=true;vid.setAttribute('playsinline','');vid.preload='auto';
var vc=$('vc'),vx=vc.getContext('2d',{willReadFrequently:true});
function seek(t){return new Promise(function(ok){var done=function(){vid.removeEventListener('seeked',done);ok()};vid.addEventListener('seeked',done);vid.currentTime=t})}
function vlabels(){$('vst').textContent=(+$('vs').value).toFixed(1);$('vlt').textContent=$('vl').value}
$('vf').onchange=function(e){var f=e.target.files[0];if(!f)return;vid.src=URL.createObjectURL(f);vid.onloadedmetadata=function(){
$('vs').max=Math.max(0,vid.duration-1).toFixed(1);$('vs').value=0;vlabels();seek(0).then(function(){cover(vx,vid,vid.videoWidth,vid.videoHeight,VW,VH,1,0,0)})}};
$('vs').oninput=function(){vlabels();if(vid.src)seek(+$('vs').value).then(function(){cover(vx,vid,vid.videoWidth,vid.videoHeight,VW,VH,1,0,0)})};$('vl').oninput=vlabels;
function yuv(d,out,o){var W=VW,H=VH,cw=W/2,Y=o,C=o+W*H,i,x,y;
for(i=0,y=0;y<H;y++)for(x=0;x<W;x++,i+=4)out[Y+y*W+x]=Math.max(0,Math.min(255,Math.round(0.299*d[i]+0.587*d[i+1]+0.114*d[i+2])));
for(y=0;y<H/2;y++)for(x=0;x<cw;x++){var r=0,g=0,b=0,k,j;for(k=0;k<2;k++)for(j=0;j<2;j++){i=((y*2+k)*W+x*2+j)*4;r+=d[i];g+=d[i+1];b+=d[i+2]}r/=4;g/=4;b/=4;
out[C+y*W+x]=Math.max(0,Math.min(255,Math.round(-0.168736*r-0.331264*g+0.5*b+128)));out[C+y*W+cw+x]=Math.max(0,Math.min(255,Math.round(0.5*r-0.418688*g-0.081312*b+128)))}}
$('vsend').onclick=function(){if(!vid.src||!vid.duration)return say('vmsg','Pick a video first',1);var st=+$('vs').value,len=Math.min(+$('vl').value,vid.duration-st);
var n=Math.max(1,Math.min(MAX*FPS,Math.floor(len*FPS))),FB=VW*VH*3/2,out=new Uint8Array(FB*n),i=0;$('vsend').disabled=true;
(function next(){if(i>=n){say('vmsg','Sending to the car...');return send('/show/clip',out,function(f){$('vp').value=0.5+f/2}).then(function(){say('vmsg','Done: the clip plays in Park');$('vp').value=1}).catch(function(e){say('vmsg',e.message,1)}).then(function(){$('vsend').disabled=false})}
seek(st+i/FPS).then(function(){cover(vx,vid,vid.videoWidth,vid.videoHeight,VW,VH,1,0,0);yuv(vx.getImageData(0,0,VW,VH).data,out,i*FB);i++;$('vp').value=i/n/2;say('vmsg','Making the clip: frame '+i+' of '+n);next()})})()};
$('vclear').onclick=function(){send('/show/clear?what=clip','').then(function(){say('vmsg','Removed')}).catch(function(e){say('vmsg',e.message,1)})};
</script></body></html>`;

/** The page, filled in. */
function page() {
    return PAGE.replace(/__PW__/g, PW).replace(/__PH__/g, PH).replace(/__VW__/g, VW).replace(/__VH__/g, VH).replace(/__FPS__/g, CLIP_FPS).replace(/__MAX__/g, CLIP_MAX_S);
}

/**
 * The /show routes on the photo page's server: true when the request was one of them (answered, or being read).
 * media: MediaStore; pin: the page's PIN; isParked(); send(code, body, type).
 */
function handle(req, res, u, media, pinOk, isParked, send, log) {
    if (u.pathname === '/show' && req.method === 'GET') { send(200, page(), 'text/html; charset=utf-8'); return true; }
    if (u.pathname.indexOf('/show/') !== 0) return false;
    if (req.method !== 'POST') { send(404, 'not found'); return true; }
    if (!pinOk) { send(403, 'Wrong PIN'); req.resume(); return true; }
    if (!isParked()) { send(409, 'Only while parked'); req.resume(); return true; }
    if (u.pathname === '/show/clip') {
        const tmp = media.clipFile + '.tmp';
        let n = 0, out;
        try { out = fs.createWriteStream(tmp); } catch (e) { send(500, 'Cannot save'); req.resume(); return true; }
        req.on('data', (c) => { n += c.length; if (n > FB * CLIP_MAX_FRAMES) { req.destroy(); out.destroy(); } });
        req.pipe(out);
        out.on('finish', () => send(media.takeClip(tmp) ? 200 : 400, media.hasClip() ? 'ok' : 'Bad clip'));
        out.on('error', (e) => { log.warn('showcase: clip upload: ' + e); send(500, 'Cannot save'); });
        return true;
    }
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > PW * PH * 4 + 1024) { req.destroy(); return; } chunks.push(c); });
    req.on('end', () => {
        const body = Buffer.concat(chunks);
        if (u.pathname === '/show/picture') return media.savePicture(body) ? send(200, 'ok') : send(400, 'Bad picture');
        if (u.pathname === '/show/clear') { media.clear(u.searchParams.get('what')); return send(200, 'ok'); }
        send(404, 'not found');
    });
    return true;
}

module.exports = { TARGETS, WIN, RADIUS, PW, PH, QR, VW, VH, FB, CLIP_FPS, CLIP_MAX_S, ACCENT, MediaStore, scframe: SCFRAME, handle, page };
