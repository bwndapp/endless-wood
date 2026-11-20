const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await p.goto(process.argv[2]); await p.waitForFunction(() => document.title.startsWith('READY'), null, { timeout: 120000 });
  await p.waitForFunction(() => window.__looked, null, { timeout: 90000 }); await p.waitForTimeout(1500);
  await p.keyboard.down('KeyW'); await p.waitForTimeout(7500); await p.keyboard.up('KeyW');
  await p.keyboard.down('KeyS'); await p.waitForTimeout(+(process.env.BACK || 1400)); await p.keyboard.up('KeyS');
  await p.waitForTimeout(1500); await p.screenshot({ path: process.argv[3] });
  console.log(JSON.stringify(await p.evaluate(() => window.__state))); await b.close();
})();
