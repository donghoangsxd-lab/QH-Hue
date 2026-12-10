import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline-click');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
fs.mkdirSync(OUT, { recursive: true });
const require = createRequire(path.join(root, 'package.json'));

async function loadPw() {
  try { return await import('playwright-core'); } catch { /* */ }
  return require('playwright-core');
}

function chromePath() {
  const local = process.env.LOCALAPPDATA || '';
  return [
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe')
  ].find((p) => fs.existsSync(p));
}

async function killSw(page) {
  await page.addInitScript(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    navigator.serviceWorker?.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister()));
  });
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
  });
}

const pw = await loadPw();
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: chromePath(),
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await killSw(page);
  await page.goto(`${BASE}/?engine=maplibre&nocache=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await closeIntro(page);
  await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
  for (let i = 0; i < 70; i += 1) {
    const ok = await page.evaluate(() => !!window.__maplibreAxes?.syncAxisLayers);
    if (ok) break;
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
  await page.waitForTimeout(2500);
  await page.evaluate(async () => {
    const map = window.__maplibreProto.map;
    await new Promise((r) => {
      map.once('idle', r);
      setTimeout(r, 5000);
    });
  });
  const hit = await page.evaluate(() => {
    const map = window.__maplibreProto.map;
    const layers = ['axis-qhc25-vision-line-dash', 'axis-qhc25-vision-line']
      .filter((id) => map.getLayer(id));
    const w = map.getContainer().clientWidth;
    const h = map.getContainer().clientHeight;
    for (let y = h * 0.2; y < h * 0.8; y += 20) {
      for (let x = w * 0.2; x < w * 0.8; x += 20) {
        const feats = map.queryRenderedFeatures([x, y], { layers });
        const f = feats.find((ft) => ft.properties?.L === 'r' && Number(ft.properties?._lineSolid) === 0);
        if (f) {
          return {
            x, y,
            color: f.properties._line,
            w: f.properties._lineW,
            d0: f.properties._d0,
            d1: f.properties._d1,
            layer: f.layer.id
          };
        }
        const s = feats.find((ft) => ft.properties?.L === 'r' && Number(ft.properties?._lineSolid) === 1);
        if (s) {
          return {
            x, y,
            color: s.properties._line,
            w: s.properties._lineW,
            solid: 1,
            layer: s.layer.id
          };
        }
      }
    }
    return null;
  });
  console.log('dashHit', hit);
  fs.writeFileSync(path.join(OUT, 'probe-aluoi-maplibre.json'), JSON.stringify({ dashHit: hit }, null, 2));
  if (hit) {
    const cx = Math.max(0, Math.min(1020, Math.round(hit.x - 210)));
    const cy = Math.max(0, Math.min(540, Math.round(hit.y - 180)));
    await page.screenshot({
      path: path.join(OUT, '02-aluoi4-dash-crop-maplibre.png'),
      clip: { x: cx, y: cy, width: 420, height: 360 }
    });
    await page.screenshot({
      path: path.join(OUT, '02b-vision-dash-crop-maplibre.png'),
      clip: { x: cx, y: cy, width: 420, height: 360 }
    });
  }
  await page.screenshot({ path: path.join(OUT, '02b-vision-lines-maplibre.png') });

  await page.evaluate(async () => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhpk' });
    const map = window.__maplibreProto.map;
    const id = 'plan-ranh_do_an-ranh';
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
    map.fitBounds([[107.575, 16.462], [107.585, 16.470]], {
      padding: 40,
      animate: false,
      duration: 0
    });
  });
  await page.waitForTimeout(3500);
  const ranh = await page.evaluate(() => {
    const map = window.__maplibreProto.map;
    const id = 'plan-ranh_do_an-ranh';
    const w = map.getContainer().clientWidth;
    const h = map.getContainer().clientHeight;
    let n = 0;
    let sample = null;
    if (map.getLayer(id)) {
      for (let y = 0; y < h; y += 30) {
        for (let x = 0; x < w; x += 30) {
          const feats = map.queryRenderedFeatures([x, y], { layers: [id] });
          if (!feats.length) continue;
          n += feats.length;
          if (!sample) sample = { x, y, props: feats[0].properties };
        }
      }
    }
    return {
      n,
      sample,
      zoom: map.getZoom(),
      vis: map.getLayer(id) ? map.getLayoutProperty(id, 'visibility') : null,
      color: map.getLayer(id) ? map.getPaintProperty(id, 'line-color') : null,
      width: map.getLayer(id) ? map.getPaintProperty(id, 'line-width') : null,
      dash: map.getLayer(id) ? map.getPaintProperty(id, 'line-dasharray') : null
    };
  });
  console.log('ranhFeats', ranh);
  fs.writeFileSync(path.join(OUT, 'probe-ranh-feats.json'), JSON.stringify(ranh, null, 2));
  await page.screenshot({ path: path.join(OUT, '04-qhpk-ranh-tight-maplibre.png') });
  if (ranh.sample) {
    const cx = Math.max(0, Math.min(1020, Math.round(ranh.sample.x - 210)));
    const cy = Math.max(0, Math.min(540, Math.round(ranh.sample.y - 180)));
    await page.screenshot({
      path: path.join(OUT, '04-qhpk-ranh-dash-crop-maplibre.png'),
      clip: { x: cx, y: cy, width: 420, height: 360 }
    });
  }
  await page.close();

  const leaf = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await killSw(leaf);
  await leaf.goto(`${BASE}/?engine=leaflet&nocache=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await closeIntro(leaf);
  await leaf.waitForFunction(() => !!window.map, null, { timeout: 90000 });
  await leaf.waitForTimeout(3000);
  await leaf.evaluate(() => {
    document.querySelector('#layerMagTrack [data-main-tab="quyhoach"]')?.click();
  });
  await leaf.waitForTimeout(800);
  await leaf.evaluate(() => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await leaf.waitForTimeout(5500);
  await leaf.evaluate(() => {
    window.map.fitBounds(window.L.latLngBounds([16.45, 107.56], [16.48, 107.60]), {
      padding: [40, 40],
      animate: false
    });
  });
  await leaf.waitForTimeout(3000);
  console.log('leaf zoom wide', await leaf.evaluate(() => window.map.getZoom()));
  await leaf.screenshot({ path: path.join(OUT, '03-qhpk-ranh-wide-leaflet.png') });
  await leaf.evaluate(() => {
    window.map.fitBounds(window.L.latLngBounds([16.462, 107.575], [16.470, 107.585]), {
      padding: [40, 40],
      animate: false
    });
  });
  await leaf.waitForTimeout(2500);
  console.log('leaf zoom tight', await leaf.evaluate(() => window.map.getZoom()));
  await leaf.screenshot({ path: path.join(OUT, '04-qhpk-ranh-tight-leaflet.png') });

  await leaf.evaluate(() => {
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
  await leaf.waitForTimeout(4500);
  await leaf.evaluate(() => {
    window.map.fitBounds(window.L.latLngBounds([16.43, 107.54], [16.50, 107.62]), {
      padding: [40, 40],
      animate: false
    });
  });
  await leaf.waitForTimeout(3000);
  await leaf.screenshot({ path: path.join(OUT, '02b-vision-lines-leaflet.png') });
  await leaf.screenshot({
    path: path.join(OUT, '02b-vision-dash-crop-leaflet.png'),
    clip: { x: 420, y: 180, width: 560, height: 480 }
  });
  await leaf.close();
} finally {
  await browser.close();
}
console.log('done');
