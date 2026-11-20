const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const logs = [];
  p.on('pageerror', e => logs.push('pageerror ' + e.message));
  for (const k of ['log', 'rock']) {
    await p.goto('http://localhost:8091/forest/?seed=196496037&still&look=' + k); await p.waitForFunction(() => document.title.startsWith('READY'), null, { timeout: 120000 });
    await p.waitForFunction(() => window.__looked, null, { timeout: 60000 }); await p.waitForTimeout(800);
    const r = await p.evaluate(() => { const t = window.__target, out = []; for (let dx = -3; dx <= 3.01; dx += 0.5) { const x = t[0] + dx, z = t[2]; const g = window.__probe(x, z, t[1] - 0.05); out.push(dx.toFixed(1) + ':' + g[0].toFixed(2)); } return out.join('  '); });
    console.log(k, 'floor above ground along x through it:\n  ' + r);
  }
  console.log(logs.join('\n') || 'no errors'); await b.close();
})();
