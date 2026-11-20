const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const logs = [];
  p.on('pageerror', e => logs.push(e.message));
  await p.goto('http://localhost:8091/forest/?nohud'); await p.waitForFunction(() => document.title.startsWith('READY'), null, { timeout: 180000 });
  await p.evaluate(() => { document.getElementById('start').style.display = 'none'; document.getElementById('help') && (document.getElementById('help').style.display = 'none'); [...document.querySelectorAll('div')].find(d => d.style.cssText.includes('top: 50%') && !d.id).style.opacity = 0.9; });
  await p.waitForTimeout(2000);
  await p.screenshot({ path: 'C:/Users/User/Documents/_ink/xh_idle.png', clip: { x: 560, y: 280, width: 160, height: 160 } });
  await p.keyboard.down('ShiftLeft'); await p.keyboard.down('KeyW'); await p.waitForTimeout(900);
  console.log('running spread', await p.evaluate(() => window.__PL.spread.toFixed(1)));
  await p.screenshot({ path: 'C:/Users/User/Documents/_ink/xh_run.png', clip: { x: 560, y: 280, width: 160, height: 160 } });
  await p.keyboard.up('KeyW'); await p.keyboard.up('ShiftLeft'); await p.waitForTimeout(800);
  console.log('idle spread', await p.evaluate(() => window.__PL.spread.toFixed(1)), logs.join('\n') || 'no errors');
  await b.close();
})();

