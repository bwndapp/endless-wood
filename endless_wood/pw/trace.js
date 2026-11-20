const { chromium } = require('playwright-core');
(async () => {
  const [url, holdMs] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await p.goto(url); await p.waitForFunction(() => window.__looked, null, { timeout: 60000 }); await p.waitForTimeout(1500);
  await p.evaluate(() => (window.__trace = []));
  await p.keyboard.down('KeyW'); await p.waitForTimeout(+holdMs); await p.keyboard.up('KeyW');
  const t = await p.evaluate(() => window.__trace), st = await p.evaluate(() => window.__state);
  let big = 0, maxd = 0; for (let i = 1; i < t.length; i++) { const d = Math.abs(t[i] - t[i - 1]); maxd = Math.max(maxd, d); if (d > 0.12) big++; }
  console.log('frames', t.length, 'max step', maxd.toFixed(3), 'jumps>0.12m', big, 'y range', Math.min(...t).toFixed(2), Math.max(...t).toFixed(2), 'end', JSON.stringify(st));
  console.log('sample', t.filter((_, i) => i % 12 === 0).join(' '));
  await b.close();
})();
