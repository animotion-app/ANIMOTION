// node --import ./bench/arcade_loader.mjs ...: lets server/arcade/worker.js import its .html page as text, as wrangler's
// "Text" rule does on Cloudflare. Bench only.
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`
import { readFile } from 'node:fs/promises';
export async function load(url, context, next) {
    if (url.endsWith('.html')) {
        const text = await readFile(new URL(url), 'utf8');
        return { format: 'module', shortCircuit: true, source: 'export default ' + JSON.stringify(text) + ';' };
    }
    return next(url, context);
}
`));
