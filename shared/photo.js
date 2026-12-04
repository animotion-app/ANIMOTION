'use strict';
/**
 * Photo Dash's photo: stored as raw RGBA in the app's data dir, and a small web page on the head unit a phone opens
 * (same network: the car on the phone's hotspot, or the phone on the car's Wi-Fi) to send a picture and pick the dial
 * colours. The phone's browser crops and scales the picture to SIZE x SIZE and posts the raw pixels, so the head unit
 * needs no image decoder. A 4-digit PIN (shown on the cluster while there is no photo, and in the app's log) guards
 * the page; uploads are refused while the car is moving.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const SIZE = 380;                 // the photo is SIZE x SIZE pixels
const CORNER = 30;                // rounded corner radius, px
const PORT = 8099;
const MAX_KMH = 5;                // uploads refused above this speed

// the colour choices (settings pdSpeedColor, pdRevColor, pdAccent): id -> [label, rgb 0..255]
const COLORS = {
    red: ['Red', [255, 40, 30]], orange: ['Orange', [255, 120, 10]], amber: ['Amber', [255, 176, 0]], yellow: ['Yellow', [255, 214, 0]],
    green: ['Green', [40, 220, 90]], cyan: ['Cyan', [0, 200, 255]], blue: ['Blue', [40, 110, 255]], purple: ['Purple', [170, 70, 255]],
    pink: ['Pink', [255, 70, 160]], white: ['White', [235, 235, 235]],
};
const COLOR_KEYS = ['pdSpeedColor', 'pdRevColor', 'pdAccent'];
const rgb = (id, dflt) => { const c = (COLORS[id] || COLORS[dflt])[1]; return [c[0] / 255, c[1] / 255, c[2] / 255, 0]; };

class PhotoStore {
    constructor(dataDir, log) {
        this.dir = dataDir || '.';
        this.log = log;
        this.file = path.join(this.dir, 'photo.rgba');
        this.pinFile = path.join(this.dir, 'photo_pin.txt');
        this.version = 0;               // changes with every new or cleared photo
        this.rgba = null;
        this.pin = '';
        this._load();
        this._pin();
    }
    _pin() {
        try { this.pin = fs.readFileSync(this.pinFile, 'utf8').trim(); } catch (e) { /* new */ }
        if (!/^\d{4}$/.test(this.pin)) {
            this.pin = String(1000 + Math.floor(Math.random() * 9000));
            try { fs.writeFileSync(this.pinFile, this.pin); } catch (e) { this.log.warn('photo: cannot save the PIN: ' + e); }
        }
    }
    _load() {
        try {
            const b = fs.readFileSync(this.file);
            this.rgba = b.length === SIZE * SIZE * 4 ? b : null;
        } catch (e) { this.rgba = null; }
        this.version++;
    }
    has() { return !!this.rgba; }
    /** Raw pixels from the page (SIZE x SIZE x 4); rounds the corners; false when the size is wrong. */
    save(buf) {
        if (!Buffer.isBuffer(buf) || buf.length !== SIZE * SIZE * 4) return false;
        const out = Buffer.from(buf);
        for (let y = 0; y < SIZE; y++) {
            for (let x = 0; x < SIZE; x++) {
                const dx = Math.max(CORNER - x - 0.5, x + 0.5 - (SIZE - CORNER), 0), dy = Math.max(CORNER - y - 0.5, y + 0.5 - (SIZE - CORNER), 0);
                const a = Math.min(1, Math.max(0, CORNER + 0.5 - Math.hypot(dx, dy)));
                const i = (y * SIZE + x) * 4;
                out[i + 3] = Math.round(255 * a);
            }
        }
        try { fs.writeFileSync(this.file, out); } catch (e) { this.log.warn('photo: cannot save: ' + e); return false; }
        this.rgba = out;
        this.version++;
        return true;
    }
    clear() {
        try { fs.unlinkSync(this.file); } catch (e) { /* none */ }
        this.rgba = null;
        this.version++;
    }
}

/** Every non-loopback IPv4 address of this machine, the phone-hotspot ones first (iPhone 172.20.10.x, Android 192.168.x / 10.x). */
function localIps() {
    const out = [], n = os.networkInterfaces();
    for (const k of Object.keys(n)) for (const a of n[k] || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
    const rank = (ip) => (/^172\.20\.10\./.test(ip) ? 0 : /^192\.168\./.test(ip) ? 1 : /^10\./.test(ip) ? 2 : 3);
    return out.sort((x, y) => rank(x) - rank(y));
}
/** The best guess at the address the phone types, '' when there is none. */
function localIp() { return localIps()[0] || ''; }

const CATALOG = '/etc/oap/someip/someip-interfaces.json';
const CATALOG_PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Signal list</title><style>body{font:16px system-ui,sans-serif;background:#0b0c10;color:#eee;margin:0;padding:16px;max-width:480px;margin:auto}
input,button{font:inherit;width:100%;box-sizing:border-box;padding:10px;border-radius:8px;border:1px solid #345;background:#151821;color:#eee;margin-top:8px}
button{background:#3aa0ff;color:#071019;border:0;font-weight:600}#msg{margin-top:12px;color:#f88}small{color:#889}</style></head><body>
<h1>The car's signal list</h1><small>Every signal apps can read on this head unit, as one file to send to the developer (to find the BC button's signal, for one). Nothing about you or the car's VIN is in it.</small>
<input id="pin" inputmode="numeric" maxlength="4" placeholder="PIN (on the cluster, or Photo Dash's)"><button id="go">Download the list</button><div id="msg"></div>
<script>var $=function(i){return document.getElementById(i)};try{$('pin').value=localStorage.getItem('pdpin')||''}catch(e){}
$('go').onclick=function(){var p=$('pin').value;try{localStorage.setItem('pdpin',p)}catch(e){}$('msg').textContent='';
fetch('/catalog/file?pin='+encodeURIComponent(p)).then(function(r){if(!r.ok)return r.text().then(function(t){throw new Error(t)});return r.blob()}).then(function(b){
var a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='someip-interfaces.json';document.body.appendChild(a);a.click();$('msg').style.color='#8d8';$('msg').textContent='Downloaded ('+Math.round(b.size/1024)+' KB): send this file over.'}).catch(function(e){$('msg').style.color='#f88';$('msg').textContent=e.message})};</script></body></html>`;

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Photo Dash</title><style>
body{font:16px system-ui,sans-serif;background:#0b0c10;color:#eee;margin:0;padding:16px;max-width:480px;margin:auto}
h1{font-size:20px}label{display:block;margin:12px 0 4px;color:#9aa}input,select,button{font:inherit;width:100%;box-sizing:border-box;padding:10px;border-radius:8px;border:1px solid #345;background:#151821;color:#eee}
button{background:#e0a020;color:#111;border:0;font-weight:600;margin-top:12px}canvas{width:100%;border-radius:16px;background:#000;margin-top:8px;touch-action:none}
#msg{margin-top:12px;color:#8d8}.row{display:flex;gap:8px}.row>*{flex:1}</style></head><body>
<h1>Photo Dash</h1>
<p><a href="/show" style="color:#3aa0ff">Showcase theme: your picture or a video clip &rarr;</a><br><a href="/catalog" style="color:#3aa0ff">The car&#39;s signal list (for the developer) &rarr;</a></p>
<label>PIN (shown on the cluster)</label><input id="pin" inputmode="numeric" maxlength="4">
<label>Photo</label><input id="file" type="file" accept="image/*">
<canvas id="cv" width="380" height="380"></canvas>
<label>Zoom</label><input id="zoom" type="range" min="1" max="4" step="0.01" value="1">
<div class="row"><div><label>Left / right</label><input id="ox" type="range" min="-1" max="1" step="0.01" value="0"></div>
<div><label>Up / down</label><input id="oy" type="range" min="-1" max="1" step="0.01" value="0"></div></div>
<button id="send">Show on the cluster</button><button id="clear" style="background:#333;color:#eee">Remove the photo</button>
<h1 style="margin-top:28px">Colours</h1>
<label>Speedometer</label><select id="c1"></select><label>Rev counter</label><select id="c2"></select><label>Frame and accents</label><select id="c3"></select>
<button id="setc">Apply colours</button><div id="msg"></div>
<script>
var COLORS=__COLORS__,S=380,img=null,cv=document.getElementById('cv'),cx=cv.getContext('2d'),$=function(i){return document.getElementById(i)};
['c1','c2','c3'].forEach(function(id,k){var s=$(id);Object.keys(COLORS).forEach(function(c){var o=document.createElement('option');o.value=c;o.textContent=COLORS[c];s.appendChild(o)})});
try{$('pin').value=localStorage.getItem('pdpin')||''}catch(e){}
function say(t,bad){var m=$('msg');m.style.color=bad?'#f88':'#8d8';m.textContent=t}
function draw(){cx.fillStyle='#000';cx.fillRect(0,0,S,S);if(!img)return;var z=+$('zoom').value,m=Math.min(img.width,img.height)/z;
var sx=(img.width-m)/2+ +$('ox').value*(img.width-m)/2,sy=(img.height-m)/2+ +$('oy').value*(img.height-m)/2;cx.drawImage(img,sx,sy,m,m,0,0,S,S)}
$('file').onchange=function(e){var f=e.target.files[0];if(!f)return;var i=new Image();i.onload=function(){img=i;draw()};i.src=URL.createObjectURL(f)};
['zoom','ox','oy'].forEach(function(i){$(i).oninput=draw});
function post(url,body,ct){try{localStorage.setItem('pdpin',$('pin').value)}catch(e){}return fetch(url+'?pin='+encodeURIComponent($('pin').value),{method:'POST',body:body,headers:{'Content-Type':ct}}).then(function(r){return r.text().then(function(t){if(!r.ok)throw new Error(t);return t})})}
$('send').onclick=function(){if(!img)return say('Pick a photo first',1);draw();say('Sending...');post('/photo',cx.getImageData(0,0,S,S).data.buffer,'application/octet-stream').then(function(){say('Done: it is on the cluster')}).catch(function(e){say(e.message,1)})};
$('clear').onclick=function(){post('/clear','','text/plain').then(function(){say('Removed')}).catch(function(e){say(e.message,1)})};
$('setc').onclick=function(){post('/colors',JSON.stringify({speed:$('c1').value,rev:$('c2').value,accent:$('c3').value}),'application/json').then(function(){say('Colours applied')}).catch(function(e){say(e.message,1)})};
fetch('/state').then(function(r){return r.json()}).then(function(s){$('c1').value=s.speed;$('c2').value=s.rev;$('c3').value=s.accent}).catch(function(){});
</script></body></html>`;

/**
 * The upload page. store: PhotoStore; settings: the kit's (get/set); isParked(): true while the car is (nearly) still.
 * Never throws: a port that cannot be opened is logged and the theme just has no phone link.
 */
class PhotoServer {
    constructor(store, settings, isParked, log) {
        this.store = store; this.settings = settings; this.isParked = isParked; this.log = log;
        this.server = null; this.port = 0;
    }
    start() {
        const names = {}; Object.keys(COLORS).forEach((k) => { names[k] = COLORS[k][0]; });
        this.page = PAGE.replace('__COLORS__', JSON.stringify(names));
        let port = PORT;
        const tryListen = () => {
            const s = http.createServer((req, res) => { try { this._handle(req, res); } catch (e) { this.log.warn('photo page: ' + e); try { res.writeHead(500); res.end('error'); } catch (e2) { /* gone */ } } });
            s.on('error', (e) => {
                if (e.code === 'EADDRINUSE' && port < PORT + 5) { port++; tryListen(); return; }
                this.log.warn('photo page: cannot listen (' + e.code + '): the phone link is off');
            });
            s.listen(port, '0.0.0.0', () => { this.server = s; this.port = port; this.log.info('photo page on port ' + port + ', addresses: ' + (localIps().join(', ') || 'none') + '  PIN ' + this.store.pin); });
        };
        tryListen();
    }
    stop() { try { if (this.server) this.server.close(); } catch (e) { /* closing */ } this.server = null; }
    /** every address the page can be reached at (host:port), hotspot ones first */
    urls() { return this.port ? localIps().map((ip) => ip + ':' + this.port) : []; }
    url() { return this.urls()[0] || ''; }
    _handle(req, res) {
        const u = new URL(req.url, 'http://x');
        const send = (code, body, type) => { res.writeHead(code, { 'Content-Type': type || 'text/plain', 'Cache-Control': 'no-store' }); res.end(body); };
        // the head unit's list of every signal an app can read (to find a signal, such as the BC button's): /catalog asks for
        // the PIN, /catalog/file?pin= downloads it, or says why it can't be read
        if (req.method === 'GET' && u.pathname === '/catalog') return send(200, CATALOG_PAGE, 'text/html; charset=utf-8');
        if (req.method === 'GET' && u.pathname === '/catalog/file') {
            if (u.searchParams.get('pin') !== this.store.pin) return send(403, 'Wrong PIN');
            const file = process.env.MGU_SOMEIP_CATALOG || CATALOG;
            let st;
            try { st = fs.statSync(file); fs.accessSync(file, fs.constants.R_OK); } catch (e) {
                this.log.warn('catalog: ' + file + ': ' + e.code);
                return send(500, 'The car would not let the app read its signal list (' + file + ': ' + (e.code || e.message) + ').');
            }
            this.log.info('catalog: sending ' + file + ' (' + st.size + ' bytes)');
            res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': st.size, 'Content-Disposition': 'attachment; filename="someip-interfaces.json"', 'Cache-Control': 'no-store' });
            const rs = fs.createReadStream(file);
            rs.on('error', (e) => { this.log.warn('catalog: ' + e); try { res.destroy(); } catch (e2) { /* gone */ } });
            rs.pipe(res);
            return;
        }
        // the Showcase theme's picture and clip (showcase.js): /show, its own page and uploads
        if (this.extra && this.extra(req, res, u, u.searchParams.get('pin') === this.store.pin, send)) return;
        if (req.method === 'GET' && u.pathname === '/') return send(200, this.page, 'text/html; charset=utf-8');
        if (req.method === 'GET' && u.pathname === '/state') {
            return send(200, JSON.stringify({ speed: this.settings.get('pdSpeedColor') || 'red', rev: this.settings.get('pdRevColor') || 'red', accent: this.settings.get('pdAccent') || 'white' }), 'application/json');
        }
        if (req.method !== 'POST') return send(404, 'not found');
        if (u.searchParams.get('pin') !== this.store.pin) return send(403, 'Wrong PIN');
        if (!this.isParked()) return send(409, 'Only while parked');
        const chunks = []; let n = 0;
        req.on('data', (c) => { n += c.length; if (n > 2 * 1024 * 1024) { req.destroy(); return; } chunks.push(c); });
        req.on('end', () => {
            try {
                const body = Buffer.concat(chunks);
                if (u.pathname === '/photo') return this.store.save(body) ? send(200, 'ok') : send(400, 'Bad picture');
                if (u.pathname === '/clear') { this.store.clear(); return send(200, 'ok'); }
                if (u.pathname === '/colors') {
                    const j = JSON.parse(body.toString('utf8'));
                    const set = (key, v) => { if (COLORS[v]) this.settings.set(key, v); };
                    set('pdSpeedColor', j.speed); set('pdRevColor', j.rev); set('pdAccent', j.accent);
                    return send(200, 'ok');
                }
                send(404, 'not found');
            } catch (e) { send(400, 'Bad request'); }
        });
    }
}

module.exports = { MAX_KMH, SIZE, PORT, COLORS, COLOR_KEYS, rgb, PhotoStore, PhotoServer, localIp, localIps };
