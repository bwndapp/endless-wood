const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11'] });
  const p = await b.newPage({ viewport: { width: 800, height: 450 } });
  await p.goto('http://localhost:8091/forest/?seed=12345&still' + (process.argv[2] || '')); await p.waitForTimeout(10000);
  console.log(await p.evaluate(() => {
    const [rt, st] = window.__tt(), r = window.__rend, out = [];
    for (const [dX, dZ] of [[0, 0], [10, 0], [0, 37], [-100, 55], [200, -300]]) { const X = st.o[0] + 512 + dX, Z = st.o[1] + 512 + dZ;
      const t = [((X % 1024) + 1024) % 1024, ((Z % 1024) + 1024) % 1024], buf = new Float32Array(4);
      r.readRenderTargetPixels(rt, t[0], t[1], 1, 1, buf);
      const x = X * st.sz, z = Z * st.sz;   // (texel X is world X*0.5, absolute)
      out.push({ x, z, gpu: Array.from(buf).map(v => +v.toFixed(3)), js: [+groundH(12345, x, z).toFixed(3), +forestDensity(12345, x, z).toFixed(3)] });
    }
    return JSON.stringify({ o: st.o, out });
  }));
  await b.close();
})();
