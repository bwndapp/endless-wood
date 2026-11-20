// node splatfps.js <url> [w h] : uncapped frames per second of a Splat Lab page after it has loaded (counts animation frames for 6 s)
const { chromium } = require('playwright-core');
(async () => {
  const [url, w = '1470', h = '956'] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +(process.env.DSF || 2) });
  await p.goto(url);
  await p.waitForFunction(() => /loaded in/.test(document.getElementById('hud').textContent), null, { timeout: 120000 });
  await p.waitForTimeout(3000);
  const r = await p.evaluate(() => new Promise(res => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 6000) requestAnimationFrame(f); else res({ fps: n / ((performance.now() - t0) / 1000), hud: document.getElementById('hud').textContent }); }; requestAnimationFrame(f); }));
  console.log(r.fps.toFixed(1), 'fps |', r.hud.replace(/\n/g, ' | '));
  await b.close();
})();
