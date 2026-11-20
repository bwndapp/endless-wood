const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  await p.goto(process.argv[2]); await p.waitForFunction(() => document.title.startsWith('READY'), null, { timeout: 120000 }); await p.waitForTimeout(8000);
  const r = await p.evaluate(() => new Promise(res => { const ri = window.__ri; ri.autoReset = false; ri.reset(); let n = 0; const f = () => { n++; if (n < 60) requestAnimationFrame(f); else res({ callsPerFrame: Math.round(ri.render.calls / 60), pointsPerFrame: Math.round(ri.render.points / 60) }); }; requestAnimationFrame(f); }));
  console.log(JSON.stringify(r)); await b.close();
})();
