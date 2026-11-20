const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const logs = [];
  p.on('pageerror', e => logs.push('pageerror ' + e.message));
  await p.goto('http://localhost:8091/forest/?seed=4242&yaw=0&still'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.waitForFunction(() => document.title.startsWith('READY') && window.__dig && window.__state, null, { timeout: 120000 }); await p.waitForTimeout(3000);
  const st = await p.evaluate(() => window.__state);
  // dig like a person holding the button while walking: one bite every 70 ms, 0.3 m apart
  for (let i = 0; i < 40; i++) { await p.evaluate(([x0, z0, i]) => { const z = z0 - 0.6 - i * 0.3; window.__dig.add(x0 + 0.3 * Math.sin(i * 0.4), window.__gh(x0, z) - 0.6 - i * 0.12, z); }, [st.x, st.z, i]); await p.waitForTimeout(70); }
  await p.waitForTimeout(3000);
  const ms = await p.evaluate(() => window.__digMs);
  const t = ms.map(m => m[1]).sort((a, b) => a - b);
  console.log('column rebuilds', ms.length, 'median', t[t.length >> 1], 'ms, worst', t[t.length - 1], 'ms; [bites, ms] last few:', JSON.stringify(ms.slice(-6)));
  console.log(logs.join('\n') || 'no errors'); await b.close();
})();
