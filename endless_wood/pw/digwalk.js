const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await p.goto('http://localhost:8091/forest/?seed=4242&yaw=0&pitch=-0.2&still'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.waitForFunction(() => document.title.startsWith('READY') && window.__dig && window.__state, null, { timeout: 120000 }); await p.waitForTimeout(2500);
  const st = await p.evaluate(() => window.__state);
  await p.evaluate(([x0, z0]) => { for (let i = 0; i < 18; i++) { const z = z0 - 0.6 - i * 0.7; window.__dig.add(x0, window.__gh(x0, z) - 0.7 - i * 0.33, z, i < 3 ? 1.25 : undefined); } }, [st.x, st.z]);
  await p.waitForFunction(() => window.__dig.state().ready === window.__dig.state().cols, null, { timeout: 30000 });
  await p.keyboard.down('KeyW');
  const rows = [];
  for (let i = 0; i < 20; i++) { await p.waitForTimeout(150); rows.push(await p.evaluate(() => { const s = window.__state, P = window.__PL; return `x ${s.x} z ${s.z} feet-below ${(s.ground - s.y + 1.65).toFixed(2)} speed ${Math.hypot(P.vx, P.vz).toFixed(2)} crouch ${P.crouch.toFixed(2)} vy ${P.fallV.toFixed(2)}`; })); }
  await p.keyboard.up('KeyW');
  console.log(rows.join('\n')); await b.close();
})();
