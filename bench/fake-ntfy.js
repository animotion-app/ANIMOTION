'use strict';
/**
 * fake-ntfy.js - a stand-in for ntfy.sh on the bench: the phone link (shared/relay.js on the car, docs/phone/index.html on
 * the phone) end to end without the internet. Only what the two use: PUT /<topic>?filename=f (an attachment), POST /<topic>
 * (a message), GET /<topic>/json (streamed, or ?poll=1), GET /<topic>/sse (server-sent events), GET /file/<id>,
 * GET /v1/health; "since" a unix time, a message id, or "12h" / "all"; CORS on everything, as ntfy.sh.
 *
 *     node bench/fake-ntfy.js [port]        (default 8796; the requests it took are counted per path kind on exit)
 */
const http = require('http');
const port = Number(process.argv[2]) || 8796;
const msgs = [], files = new Map(), subs = [], counts = {};
let n = 0;
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS', 'Access-Control-Allow-Headers': '*' };
function after(topic, since) {
    const list = msgs.filter((m) => m.topic === topic);
    if (!since || since === 'all' || /^\d+h$/.test(since)) return list;
    if (/^\d+$/.test(since)) return list.filter((m) => m.time >= Number(since));
    const i = list.findIndex((m) => m.id === since);
    return i >= 0 ? list.slice(i + 1) : list;
}
const line = (m) => JSON.stringify(Object.assign({}, m, { topic: undefined }));
function publish(topic, message, attachment) {
    const m = { id: 'm' + (++n), time: Math.floor(Date.now() / 1000), event: 'message', topic, message: message || '' };
    if (attachment) m.attachment = attachment;
    msgs.push(m);
    subs.filter((s) => s.topic === topic).forEach((s) => s.send(m));
    return m;
}
http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), parts = u.pathname.split('/').filter(Boolean);
    const kind = req.method + ' ' + (parts[1] || (u.searchParams.get('filename') ? 'attach' : 'topic'));
    counts[kind] = (counts[kind] || 0) + 1;
    if (req.method === 'OPTIONS') { res.writeHead(200, cors); return res.end(); }
    if (u.pathname === '/v1/health') { res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, cors)); return res.end('{"healthy":true}'); }
    if (parts[0] === 'file' && req.method === 'GET') {
        const f = files.get(parts[1]);
        if (!f) { res.writeHead(404, cors); return res.end(); }
        res.writeHead(200, Object.assign({ 'Content-Type': 'application/octet-stream' }, cors)); return res.end(f);
    }
    const topic = parts[0];
    if ((req.method === 'PUT' || req.method === 'POST') && parts.length === 1) {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
            const body = Buffer.concat(chunks), name = u.searchParams.get('filename');
            let m;
            if (name) {
                const fid = 'f' + (n + 1);
                files.set(fid, body);
                m = publish(topic, '', { name, size: body.length, url: 'http://' + req.headers.host + '/file/' + fid });
            } else m = publish(topic, body.toString('utf8'));
            res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, cors)); res.end(line(m));
        });
        return;
    }
    if (req.method === 'GET' && (parts[1] === 'json' || parts[1] === 'sse')) {
        const sse = parts[1] === 'sse', since = u.searchParams.get('since');
        res.writeHead(200, Object.assign({ 'Content-Type': sse ? 'text/event-stream' : 'application/x-ndjson', 'Cache-Control': 'no-cache' }, cors));
        const send = (m) => res.write(sse ? 'data: ' + line(m) + '\n\n' : line(m) + '\n');
        after(topic, since).forEach(send);
        if (u.searchParams.get('poll') === '1') return res.end();
        const s = { topic, send };
        subs.push(s);
        const keep = setInterval(() => res.write(sse ? ': keepalive\n\n' : JSON.stringify({ event: 'keepalive' }) + '\n'), 15000);
        req.on('close', () => { clearInterval(keep); subs.splice(subs.indexOf(s), 1); });
        return;
    }
    res.writeHead(404, cors); res.end();
}).listen(port, () => console.log('fake ntfy on ' + port));
process.on('SIGTERM', () => { console.log('requests ' + JSON.stringify(counts)); process.exit(0); });
