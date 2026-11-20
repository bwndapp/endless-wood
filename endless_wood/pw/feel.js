// node feel.js <url> : drives walk / sprint / stop / jump / fall and samples the controller every 50 ms
const { chromium } = require('playwright-core');
(async () => {
  const url = process.argv[2];
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const logs = [];
  page.on('console', m => { if (m.type() !== 'log') logs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => logs.push('pageerror: ' + e.message));
  await page.goto(url);
  await page.waitForFunction(() => document.title.startsWith('READY'), null, { timeout: 180000 });
  await page.waitForTimeout(1500);
  const S = () => page.evaluate(() => { const p = window.__PL, s = window.__state; return { sp: +Math.hypot(p.vx, p.vz).toFixed(2), vy: +p.fallV.toFixed(2), fov: +p.fov.toFixed(1), land: +p.land.toFixed(3), tr: +p.trauma.toFixed(2), roll: +p.roll.toFixed(3), bobA: +p.bobA.toFixed(2), mode: s && s.mode }; });
  const run = async (name, fn, ms) => { const out = []; const t0 = Date.now(); const pr = fn(); while (Date.now() - t0 < ms) { out.push(await S()); await page.waitForTimeout(100); } await pr; console.log(name, JSON.stringify(out)); };
  await run('walk', async () => { await page.keyboard.down('KeyW'); await page.waitForTimeout(800); await page.keyboard.up('KeyW'); }, 1300);
  await run('sprint', async () => { await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW'); await page.waitForTimeout(1500); await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft'); }, 2200);
  await run('strafe', async () => { await page.keyboard.down('KeyD'); await page.waitForTimeout(800); await page.keyboard.up('KeyD'); }, 1000);
  await run('jump', async () => { await page.keyboard.down('Space'); await page.waitForTimeout(400); await page.keyboard.up('Space'); }, 1500);
  await run('tap', async () => { await page.keyboard.down('Space'); await page.waitForTimeout(60); await page.keyboard.up('Space'); }, 1200);
  // drop from height to test landing shake
  await page.evaluate(() => { window.__dropTest = 1; });
  await page.keyboard.press('KeyF'); await page.keyboard.down('Space'); await page.waitForTimeout(1200); await page.keyboard.up('Space'); await page.keyboard.press('KeyF');
  await run('fall', async () => {}, 2500);
  await page.screenshot({ path: process.argv[3] || 'feel.png' });
  console.log(logs.slice(0, 20).join('\n') || 'no errors');
  await browser.close();
})();
