// node gprof.js <url> [w h] : runs the page's ?bench with ?gpuprof and prints graphics-card ms per frame by pass
const { chromium } = require('playwright-core');
(async () => {
  const [url, w = '1440', h = '900'] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  const p = await b.newPage({ viewport: { width: +w, height: +h } });
  await p.goto(url); await p.waitForFunction(() => document.title === 'BENCH DONE', null, { timeout: 180000 });
  const g = await p.evaluate(() => window.__gprof);
  let tot = 0; const rows = Object.entries(g).map(([k, [s, n]]) => [k, s / n]).sort((a, b) => b[1] - a[1]);
  for (const [k, v] of rows) { tot += v; console.log(k.padEnd(16), v.toFixed(3), 'ms'); }
  console.log('total'.padEnd(16), tot.toFixed(3), 'ms'); await b.close();
})();
