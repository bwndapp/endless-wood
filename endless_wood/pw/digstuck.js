const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await p.goto('http://localhost:8091/forest/?seed=4242&yaw=0&pitch=-0.2&still'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.waitForFunction(() => document.title.startsWith('READY') && window.__dig && window.__state, null, { timeout: 120000 }); await p.waitForTimeout(2500);
  const st = await p.evaluate(() => window.__state);
  await p.evaluate(([x0, z0]) => { for (let i = 0; i < 18; i++) { const z = z0 - 0.6 - i * 0.7; window.__dig.add(x0, window.__gh(x0, z) - 0.7 - i * 0.33, z, i < 3 ? 1.25 : undefined); } }, [st.x, st.z]);
  await p.waitForFunction(() => window.__dig.state().ready === window.__dig.state().cols, null, { timeout: 30000 });
  await p.keyboard.down('KeyW'); await p.waitForTimeout(3000); await p.keyboard.up('KeyW'); await p.waitForTimeout(400);
  const s2 = await p.evaluate(() => window.__state);
  console.log('stopped at', JSON.stringify({ x: s2.x, y: s2.y, z: s2.z, feet: +(s2.y - 1.65).toFixed(2) }), 'start z', st.z);
  const rows = await p.evaluate(([x, z, feet]) => [-0.6, -0.3, 0, 0.3, 0.6, 0.9, 1.2].map(d => { const r = window.__dig.probe(x, z - d, feet); return `ahead ${d.toFixed(1)}: floor ${(r.floor - feet).toFixed(2)} clearance at +0.3/+0.75/+1.35/+1.8: ${r.clear.join(' ')}`; }), [s2.x, s2.z, s2.y - 1.65]);
  console.log(rows.join('\n')); await b.close();
})();
