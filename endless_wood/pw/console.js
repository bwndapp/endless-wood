const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
  const p = await b.newPage({ viewport: { width: 800, height: 450 } }); const out = [];
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') out.push(m.type() + ': ' + m.text().slice(0, 600)); });
  p.on('pageerror', e => out.push('pageerror: ' + e.message));
  await p.goto(process.argv[2]); await p.waitForTimeout(12000);
  console.log(out.slice(0, 8).join('\n---\n') || 'clean'); await b.close();
})();
