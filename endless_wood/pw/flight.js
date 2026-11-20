// node flight.js <query> : runs ?bench=line with the query, prints the per-second samples as a table plus the summary
const { chromium } = require('playwright-core');
(async () => {
  const q = process.argv[2];
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--enable-precise-memory-info'] });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8091/forest/?seed=12345&bench=line&nohud&' + q);
  await p.waitForFunction(() => document.title === 'BENCH DONE', null, { timeout: 600000 }).catch(e => errs.push('timeout'));
  const r = await p.evaluate(() => window.__bench);
  if (r && r.samples) {
    const keys = Object.keys(r.samples[0]); console.log(keys.join('\t'));
    r.samples.forEach((s, i) => { if (i % (+process.env.EVERY || 5) === 0 || i === r.samples.length - 1) console.log(keys.map(k => s[k]).join('\t')); });
    console.log('fps', r.fps, 'frameMs', JSON.stringify(r.frameMs), 'hitches>25ms', r.hitches25, 'longTasks', JSON.stringify(r.longTasks));
  }
  console.log(errs.slice(0, 3).join('\n') || 'no errors'); await b.close();
})();
