const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const logs = [];
  p.on('pageerror', e => logs.push('pageerror ' + e.message));
  await p.goto('http://localhost:8091/forest/?seed=12345&still&tod=0.645&x=150&z=-470&yaw=0.1&pitch=0.1&noisles&nohud');
  await p.waitForFunction(() => document.title.startsWith('READY'), null, { timeout: 120000 }); await p.waitForTimeout(6000);
  await p.keyboard.down('KeyW'); await p.waitForTimeout(9000); await p.keyboard.up('KeyW'); await p.waitForTimeout(1500);
  await p.screenshot({ path: 'C:/Users/User/Documents/_ink/tile_wall.png' });
  console.log(JSON.stringify(await p.evaluate(() => window.__state)), logs.join(' ') || 'no errors'); await b.close();
})();
