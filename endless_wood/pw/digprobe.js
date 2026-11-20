const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const logs = [];
  p.on('pageerror', e => logs.push('pageerror ' + e.message));
  await p.goto('http://localhost:8091/forest/?seed=4242&yaw=0&still'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.waitForFunction(() => document.title.startsWith('READY') && window.__dig && window.__state, null, { timeout: 120000 }); await p.waitForTimeout(2000);
  const st = await p.evaluate(() => window.__state);
  await p.evaluate(([x0, z0]) => { for (let i = 0; i < 6; i++) { const z = z0 - 3 - i * 0.7; window.__dig.add(x0, window.__gh(x0, z) - 0.5 - i * 0.33, z); } }, [st.x, st.z]);
  await p.waitForTimeout(3000);
  const r = await p.evaluate(([x0, z0]) => [0, 1, 2, 3, 4].map(i => { const z = z0 - 3 - i; const g = window.__gh(x0, z); return window.__dig.probe(x0, z, g); }), [st.x, st.z]);
  console.log(JSON.stringify(st)); console.log(JSON.stringify(r, null, 0)); console.log(JSON.stringify(await p.evaluate(() => window.__dig.state())));
  console.log(logs.join('\n') || 'no errors'); await b.close();
})();
