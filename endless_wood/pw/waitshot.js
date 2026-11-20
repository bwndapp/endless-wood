// node waitshot.js <url> <out.png> <regex on hud> [w h]
const { chromium } = require('playwright-core');
(async () => {
  const [url, out, re, w = '1920', h = '1080'] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +w, height: +h } }); const errs = [];
  p.on('pageerror', e => errs.push(e.stack));
  await p.goto(url);
  await p.waitForFunction(r => new RegExp(r).test(document.getElementById('hud').textContent) && document.title.startsWith('READY'), re, { timeout: 40000 }).catch(e => errs.push('wait timeout'));
  if (errs.length) { console.log(errs.slice(0,2).join(' || ')); }
  await p.waitForTimeout(3000);
  console.log(await p.evaluate(() => document.getElementById('hud').textContent));
  await p.evaluate(() => { const h = document.getElementById('hud'); if (h) h.style.display = 'none'; });
  await p.screenshot({ path: out }); console.log(errs.join('\n') || 'ok'); await b.close();
})();
