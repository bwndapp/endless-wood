const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  await p.goto(process.argv[2]); await p.waitForFunction(() => document.title.startsWith('READY'), null, { timeout: 120000 }); await p.waitForTimeout(6000);
  console.log(JSON.stringify(await p.evaluate(() => window.__animStat && window.__animStat())));
  await b.close();
})();
