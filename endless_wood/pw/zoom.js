const { chromium } = require('playwright-core');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const logs = [];
  page.on('pageerror', e => logs.push('pageerror: ' + e.message));
  await page.goto(process.argv[2]);
  await page.waitForFunction(() => document.title.startsWith('READY'), null, { timeout: 180000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: 'C:/Users/User/Documents/_ink/zoom1.png' });
  await page.evaluate(() => { window.__PL.zoomT = Math.log(4); });
  const out = [];
  for (let i = 0; i < 16; i++) { out.push(await page.evaluate(() => [+Math.exp(window.__PL.zoom).toFixed(2), +window.__PL.fov.toFixed(1)])); await page.waitForTimeout(50); }
  console.log('zoom in 4x  [mag, fov] every 50ms:', JSON.stringify(out));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'C:/Users/User/Documents/_ink/zoom4.png' });
  await page.evaluate(() => { window.__PL.zoomT = 0; });
  await page.waitForTimeout(1500);
  console.log('back:', await page.evaluate(() => [Math.exp(window.__PL.zoom).toFixed(3), window.__PL.fov.toFixed(2)]));
  console.log(logs.join('\n') || 'no page errors');
  await browser.close();
})();
