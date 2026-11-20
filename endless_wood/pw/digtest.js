// node digtest.js : digs a sloping tunnel ahead of the start, looks into it, walks down it, and reports depth below the surface
const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const logs = [];
  p.on('pageerror', e => logs.push('pageerror ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) logs.push(m.text()); });
  await p.goto('http://localhost:8091/forest/?seed=4242&yaw=0&pitch=-0.2&still&tod=0.55');
  await p.evaluate(() => localStorage.clear());
  await p.reload();
  await p.waitForFunction(() => document.title.startsWith('READY') && window.__dig && window.__state, null, { timeout: 120000 });
  await p.waitForTimeout(2500);
  const st = await p.evaluate(() => window.__state);
  // a tunnel going down ahead (-z): each bite a little lower and further on
  await p.evaluate(([x0, z0]) => { for (let i = 0; i < 18; i++) { const z = z0 - 0.6 - i * 0.7; window.__dig.add(x0, window.__gh(x0, z) - 0.7 - i * 0.33, z, i < 3 ? 1.25 : undefined); } }, [st.x, st.z]);
  await p.waitForFunction(() => window.__dig.state().ready === window.__dig.state().cols, null, { timeout: 30000 }).catch(() => logs.push('columns not all ready'));
  await p.waitForTimeout(800);
  await p.screenshot({ path: 'C:/Users/User/Documents/_ink/dig_mouth.png' });
  const out = [];
  await p.keyboard.down('KeyW');
  for (let i = 0; i < 16; i++) { await p.waitForTimeout(250); out.push(await p.evaluate(() => { const s = window.__state; return [+(s.ground - (s.y - 1.65)).toFixed(2), s.mode]; })); }
  await p.keyboard.up('KeyW');
  await p.waitForTimeout(600);
  await p.screenshot({ path: 'C:/Users/User/Documents/_ink/dig_inside.png' });
  console.log('dig state', JSON.stringify(await p.evaluate(() => window.__dig.state())));
  console.log('[metres of ground above the feet, mode] every 250 ms walking in:', JSON.stringify(out));
  console.log(logs.join('\n') || 'no errors'); await b.close();
})();
