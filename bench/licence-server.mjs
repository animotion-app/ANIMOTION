// node bench/licence-server.mjs <port> : the real activation Worker (server/activation/worker.js) on this machine, its codes in
// memory, for the bench's BENCH_LICENCE. The admin key is "bench". Nothing here reaches the live server or a real code.
import http from 'node:http';
import worker from '../server/activation/worker.js';

const kv = new Map();
const LICENCES = {
    async get(k, type) { const v = kv.has(k) ? kv.get(k) : null; return v !== null && type === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { kv.set(k, String(v)); }, async delete(k) { kv.delete(k); },
    async list({ prefix }) { return { keys: [...kv.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; },
};
const env = { LICENCES, ADMIN_KEY: 'bench', APP_ID: 'animotion', SHOP_NAME: 'ANIMOTION (bench)' };
http.createServer((req, res) => {
    const ch = [];
    req.on('data', (c) => ch.push(c));
    req.on('end', async () => {
        const r = await worker.fetch(new Request('http://bench' + req.url, { method: req.method, headers: req.headers, body: ch.length ? Buffer.concat(ch) : undefined }), env, { waitUntil() {} });
        res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
    });
}).listen(+process.argv[2] || 8470, '127.0.0.1');
