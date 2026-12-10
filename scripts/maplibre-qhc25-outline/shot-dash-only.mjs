import path from 'path';
import { createRequire } from 'module';
import fs from 'fs';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline-click');
const require = createRequire(path.join(root, 'package.json'));
const pw = await import('playwright-core').catch(() => require('playwright-core'));
const chrome = path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1148/chrome-win/chrome.exe');
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: fs.existsSync(chrome) ? chrome : undefined,
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => {
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  navigator.serviceWorker?.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister()));
});
await page.goto(`http://127.0.0.1:8787/?engine=maplibre&nocache=${Date.now()}`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.evaluate(() => {
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  document.getElementById('introOverlay')?.remove();
});
await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
for (let i = 0; i < 50; i += 1) {
  if (await page.evaluate(() => !!window.__maplibreAxes?.syncAxisLayers)) break;
  await page.waitForTimeout(1000);
}
await page.evaluate(async () => {
  const sel = document.getElementById('qhLevelSelect');
  if (sel) {
    sel.value = 'qhc25';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const chk = document.getElementById('chk_qhc25');
  if (chk && !chk.checked) {
    chk.checked = true;
    chk.dispatchEvent(new Event('change', { bubbles: true }));
  }
  await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc25' });
  await window.__maplibreAxes?.ensureQhc25Vision?.(true);
});
await page.evaluate(() => {
  window.__maplibreProto.map.fitBounds([[107.54, 16.43], [107.62, 16.50]], {
    padding: 40,
    animate: false,
    duration: 0
  });
});
await page.waitForTimeout(3000);
const hit = await page.evaluate(() => {
  const map = window.__maplibreProto.map;
  const layers = ['axis-qhc25-vision-line-dash'].filter((id) => map.getLayer(id));
  const w = map.getContainer().clientWidth;
  const h = map.getContainer().clientHeight;
  let dashN = 0;
  let hit = null;
  const colors = {};
  for (let y = h * 0.15; y < h * 0.85; y += 14) {
    for (let x = w * 0.15; x < w * 0.85; x += 14) {
      const feats = map.queryRenderedFeatures([x, y], { layers });
      dashN += feats.length;
      for (const f of feats) {
        const c = f.properties?._line || '?';
        colors[c] = (colors[c] || 0) + 1;
        if (!hit) {
          hit = {
            x, y,
            color: c,
            w: f.properties?._lineW,
            solid: f.properties?._lineSolid
          };
        }
      }
    }
  }
  let paint = null;
  try {
    paint = {
      dash: map.getPaintProperty('axis-qhc25-vision-line-dash', 'line-dasharray'),
      width: map.getPaintProperty('axis-qhc25-vision-line-dash', 'line-width'),
      vis: map.getLayoutProperty('axis-qhc25-vision-line-dash', 'visibility')
    };
  } catch { /* */ }
  return { hit, dashN, colors, paint };
});
console.log(JSON.stringify(hit, null, 2));
fs.writeFileSync(path.join(OUT, 'probe-dash-only.json'), JSON.stringify(hit, null, 2));
if (hit.hit) {
  const cx = Math.max(0, Math.min(1020, Math.round(hit.hit.x - 210)));
  const cy = Math.max(0, Math.min(540, Math.round(hit.hit.y - 180)));
  await page.screenshot({
    path: path.join(OUT, '02b-vision-dash-crop-maplibre.png'),
    clip: { x: cx, y: cy, width: 420, height: 360 }
  });
  await page.screenshot({
    path: path.join(OUT, '02-aluoi4-dash-crop-maplibre.png'),
    clip: { x: cx, y: cy, width: 420, height: 360 }
  });
}
await page.screenshot({ path: path.join(OUT, '02b-vision-lines-maplibre.png') });
await browser.close();
console.log('done');
