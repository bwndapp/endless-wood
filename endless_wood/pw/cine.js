// node cine.js <outdir> <dsf> name=params ... : cinematic stills, overlays hidden, after the world has streamed in
const { chromium } = require('playwright-core');
(async () => {
  const [dir, dsf, ...shots] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const s of shots) {
    const i = s.indexOf('='), name = s.slice(0, i), q = s.slice(i + 1);
    const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: +dsf }); const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.goto('http://localhost:8091/forest/?seed=12345&still&shot&noxhair&' + q);
    await p.waitForFunction(() => document.title.startsWith('READY'), null, { timeout: 120000 }).catch(() => errs.push('not ready'));
    await p.waitForTimeout(9000);
    const hud = await p.evaluate(() => { const t = document.getElementById('hud').textContent; for (const id of ['hud', 'help', 'start']) { const e = document.getElementById(id); if (e) e.style.display = 'none'; } return t.split('\n')[1]; });
    await p.waitForTimeout(400);
    await p.screenshot({ path: `${dir}/${name}.png` });
    console.log(name, '|', hud, errs.length ? '| ' + errs.slice(0, 2).join(' ; ') : '');
    await ctx.close();
  }
  await b.close();
})();
