// node bench.js <url> [w h]  -> runs the page's ?bench mode uncapped (no vsync) and prints its numbers
const { chromium } = require('playwright-core');
(async () => {
  const [url, w = '1280', h = '720'] = process.argv.slice(2);
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: process.env.VSYNC ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit']
  });
  const page = await browser.newPage({ viewport: { width: +w, height: +h } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errs.push(m.text()); });
  const thr = +(process.env.CPU_THROTTLE || 1);
  if (thr > 1) { const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: thr }); }
  await page.goto(url);
  await page.waitForFunction(() => document.title === 'BENCH DONE', null, { timeout: 240000 }).catch(e => errs.push('timeout: ' + e.message));
  const r = await page.evaluate(() => window.__bench);
  console.log(JSON.stringify(r));
  if (errs.length) console.log('ERRORS', errs.slice(0, 5).join(' | '));
  await browser.close();
})();
