// node profile.js <url> : CPU-profiles the page's main thread during its ?bench run and prints the heaviest functions (self time)
const { chromium } = require('playwright-core');
(async () => {
  const [url] = process.argv.slice(2);
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const cdp = await page.context().newCDPSession(page);
  if (+(process.env.CPU_THROTTLE || 1) > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: +process.env.CPU_THROTTLE });
  await page.goto(url);
  await page.waitForFunction(() => document.title.startsWith('READY'), null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await cdp.send('Profiler.start');
  await page.waitForFunction(() => document.title === 'BENCH DONE', null, { timeout: 240000 });
  const { profile } = await cdp.send('Profiler.stop');
  const byId = {}; profile.nodes.forEach(n => (byId[n.id] = n));
  const self = {}; let total = 0;
  profile.samples.forEach((id, i) => {
    const dt = profile.timeDeltas[i] || 0, n = byId[id], cf = n.callFrame;
    const k = (cf.functionName || '(anon)') + ' ' + cf.url.split('/').pop() + ':' + cf.lineNumber;
    self[k] = (self[k] || 0) + dt; total += dt;
  });
  console.log('total sampled ms', (total / 1000).toFixed(0));
  Object.entries(self).sort((a, b) => b[1] - a[1]).slice(0, 30).forEach(([k, t]) => console.log(((t / total) * 100).toFixed(1).padStart(5) + '%  ' + (t / 1000).toFixed(0).padStart(6) + 'ms  ' + k));
  console.log(JSON.stringify(await page.evaluate(() => window.__bench)));
  await browser.close();
})();
