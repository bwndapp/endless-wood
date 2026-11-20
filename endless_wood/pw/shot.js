// node shot.js <url> <out.png> [waitReady=1] [w h] [keys]
const { chromium } = require('playwright-core');
(async () => {
  const [url, out, waitReady = '1', w = '1280', h = '720', keys = ''] = process.argv.slice(2);
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader']
  });
  const page = await browser.newPage({ viewport: { width: +w, height: +h } });
  const logs = [];
  page.on('console', m => logs.push(m.type() + ': ' + m.text()));
  page.on('pageerror', e => logs.push('pageerror: ' + e.message));
  await page.goto(url);
  const t0 = Date.now();
  if (waitReady === '1') await page.waitForFunction(() => document.title.startsWith('READY'), null, { timeout: 180000 }).catch(e => logs.push('wait: ' + e.message));
  else await page.waitForTimeout(+waitReady);
  for (const k of keys.split(',').filter(Boolean)) { const [codes, ms] = k.split(':'); const cs = codes.split('+'); for (const c of cs) await page.keyboard.down(c); await page.waitForTimeout(+ms); for (const c of cs) await page.keyboard.up(c); }
  await page.waitForTimeout(1500);
  const info = await page.evaluate(() => ({ title: document.title, hud: document.getElementById('hud').textContent, state: window.__state, gl: (() => { const c = document.createElement('canvas').getContext('webgl2'); const d = c && c.getExtension('WEBGL_debug_renderer_info'); return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'n/a'; })() }));
  await page.screenshot({ path: out });
  console.log(JSON.stringify(info), 'waited', ((Date.now() - t0) / 1000).toFixed(1) + 's');
  console.log(logs.slice(0, 30).join('\n'));
  await browser.close();
})();
