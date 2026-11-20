const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
  const p = await b.newPage({ viewport: { width: 800, height: 450 } });
  await p.goto('http://localhost:8091/forest/?seed=12345&still'); await p.waitForTimeout(10000);
  console.log(await p.evaluate(() => {
    const r = window.__rend, gl = r.getContext(), m = window.__ttmat, pr = r.properties.get(m), prog = pr.currentProgram && pr.currentProgram.program;
    if (!prog) return 'no program; keys ' + Object.keys(pr).join(',');
    const g = n => { const l = gl.getUniformLocation(prog, n); return l ? Array.from([].concat(gl.getUniform(prog, l))) : 'noloc'; };
    return JSON.stringify({ om: g('om'), rbK: g('rbK'), nS19: g('nS[19]'), nS23: g('nS[23]'), nF19: g('nF[19]'), nI19: g('nI[19]'), ttON: g('ttON'), rbF: g('rbF'), org: g('org'), nS1: g('nS[1]'), nS0: g('nS[0]'), nI0: g('nI[0]'), nF0: g('nF[0]'), rgK: g('rgK'), gSeed: g('gSeed'), tsz: g('tsz'), matNS: Array.from(m.uniforms.nS.value.slice(0, 3)) });
  }));
  await b.close();
})();
