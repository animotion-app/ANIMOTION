// Playwright screenshot for tools/previews.py (PW_SHOT): node tools/shot_pw.js <url> <w> <h> <out.png>
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +process.argv[3], height: +process.argv[4] } });
  await p.goto(process.argv[2]); await p.waitForTimeout(9000);
  await p.screenshot({ path: process.argv[5] }); await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
