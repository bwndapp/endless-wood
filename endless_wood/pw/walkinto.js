// node walkinto.js <url> <out.png> : walk forward 3 s into whatever the page put in front, sampling height and distance
const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const logs = [];
  p.on('pageerror', e => logs.push('pageerror ' + e.message)); p.on('console', m => { if (m.type() === 'error') logs.push(m.text()); });
  await p.goto(process.argv[2]); await p.waitForFunction(() => document.title.startsWith('READY'), null, { timeout: 120000 });
  await p.waitForFunction(() => window.__looked, null, { timeout: 60000 }).catch(() => logs.push('never looked'));
  await p.waitForTimeout(1500);
  const S = () => p.evaluate(() => { const s = window.__state, t = window.__target || [0, 0, 0]; return s ? [+(s.y - s.ground).toFixed(2), +Math.hypot(s.x - t[0], s.z - t[2]).toFixed(2), s.mode] : null; });
  const out = [await S()];
  await p.keyboard.down('KeyW');
  for (let i = 0; i < +(process.env.STEPS || 12); i++) { await p.waitForTimeout(250); out.push(await S()); }
  await p.keyboard.up('KeyW');
  await p.screenshot({ path: process.argv[3] });
  console.log('[eye above ground, distance to its foot, mode] every 250 ms:'); console.log(JSON.stringify(out));
  console.log(logs.join('\n') || 'no errors'); await b.close();
})();

