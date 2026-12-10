import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline-click');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const require = createRequire(path.join(root, 'package.json'));

async function loadPw() {
  try { return await import('playwright-core'); } catch { /* */ }
  return require('playwright-core');
}

function chromePath() {
  const local = process.env.LOCALAPPDATA || '';
  return [
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe')
  ].find((p) => require('fs').existsSync(p));
}

const pw = await loadPw();
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: chromePath(),
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => {
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  navigator.serviceWorker?.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister()));
});
await page.goto(`${BASE}/?engine=leaflet&nocache=${Date.now()}`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.evaluate(() => {
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  document.getElementById('introOverlay')?.remove();
});
await page.waitForFunction(() => !!(window.map && window.L && window.map.setView), null, { timeout: 90000 });
await page.waitForTimeout(4000);

await page.evaluate(() => {
  document.querySelector('#layerMagTrack [data-main-tab="quyhoach"]')?.click();
});
await page.waitForTimeout(1000);
await page.evaluate(() => {
  const sel = document.getElementById('qhLevelSelect');
  if (sel) {
    sel.value = 'qhpk';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
});
await page.waitForTimeout(6000);

const mapOk = await page.evaluate(() => {
  const m = window.map;
  if (!m || typeof m.fitBounds !== 'function') {
    return { ok: false, keys: Object.keys(m || {}), type: typeof m };
  }
  m.fitBounds(window.L.latLngBounds([16.45, 107.56], [16.48, 107.60]), {
    padding: [40, 40],
    animate: false
  });
  return { ok: true, zoom: m.getZoom() };
});
console.log('wide', mapOk);
await page.waitForTimeout(3500);
await page.screenshot({ path: path.join(OUT, '03-qhpk-ranh-wide-leaflet.png') });

await page.evaluate(() => {
  window.map.fitBounds(window.L.latLngBounds([16.462, 107.575], [16.470, 107.585]), {
    padding: [40, 40],
    animate: false
  });
});
await page.waitForTimeout(3000);
console.log('tight zoom', await page.evaluate(() => window.map.getZoom()));
await page.screenshot({ path: path.join(OUT, '04-qhpk-ranh-tight-leaflet.png') });

// Vision dash crop Leaflet
await page.evaluate(() => {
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
});
await page.waitForTimeout(5000);
await page.evaluate(() => {
  window.map.fitBounds(window.L.latLngBounds([16.43, 107.54], [16.50, 107.62]), {
    padding: [40, 40],
    animate: false
  });
});
await page.waitForTimeout(3500);
await page.screenshot({ path: path.join(OUT, '02b-vision-lines-leaflet.png') });
await page.screenshot({
  path: path.join(OUT, '02b-vision-dash-crop-leaflet.png'),
  clip: { x: 500, y: 220, width: 480, height: 400 }
});

// MapLibre dash-only crop (chỉ lớp line-dash)
const ml = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await ml.addInitScript(() => {
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  navigator.serviceWorker?.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister()));
});
await ml.goto(`${BASE}/?engine=maplibre&nocache=${Date.now()}`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await ml.evaluate(() => {
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  document.getElementById('introOverlay')?.remove();
});
await ml.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
for (let i = 0; i < 50; i += 1) {
  if (await ml.evaluate(() => !!window.__maplibreAxes?.syncAxisLayers)) break;
  await ml.waitForTimeout(1000);
}
await ml.evaluate(async () => {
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
await ml.evaluate(() => {
  window.__maplibreProto.map.fitBounds([[107.54, 16.43], [107.62, 16.50]], {
    padding: 40,
    animate: false,
    duration: 0
  });
});
await ml.waitForTimeout(3000);
const dashHit = await ml.evaluate(() => {
  const map = window.__maplibreProto.map;
  const layers = ['axis-qhc25-vision-line-dash'].filter((id) => map.getLayer(id));
  const w = map.getContainer().clientWidth;
  const h = map.getContainer().clientHeight;
  let dashN = 0;
  let solidN = 0;
  let hit = null;
  for (let y = h * 0.15; y < h * 0.85; y += 16) {
    for (let x = w * 0.15; x < w * 0.85; x += 16) {
      const d = map.queryRenderedFeatures([x, y], { layers });
      dashN += d.length;
      if (d.length && !hit) {
        hit = {
          x, y,
          color: d[0].properties?._line,
          w: d[0].properties?._lineW,
          solid: d[0].properties?._lineSolid
        };
      }
      solidN += map.queryRenderedFeatures([x, y], {
        layers: ['axis-qhc25-vision-line'].filter((id) => map.getLayer(id))
      }).length;
    }
  }
  let paint = null;
  try {
    paint = {
      dash: map.getPaintProperty('axis-qhc25-vision-line-dash', 'line-dasharray'),
      vis: map.getLayoutProperty('axis-qhc25-vision-line-dash', 'visibility')
    };
  } catch { /* */ }
  return { hit, dashN, solidN, paint };
});
console.log('dashOnly', dashHit);
if (dashHit.hit) {
  const cx = Math.max(0, Math.min(1020, Math.round(dashHit.hit.x - 210)));
  const cy = Math.max(0, Math.min(540, Math.round(dashHit.hit.y - 180)));
  await ml.screenshot({
    path: path.join(OUT, '02b-vision-dash-crop-maplibre.png'),
    clip: { x: cx, y: cy, width: 420, height: 360 }
  });
  await ml.screenshot({
    path: path.join(OUT, '02-aluoi4-dash-crop-maplibre.png'),
    clip: { x: cx, y: cy, width: 420, height: 360 }
  });
}
await ml.screenshot({ path: path.join(OUT, '02b-vision-lines-maplibre.png') });

await browser.close();
console.log('done');
