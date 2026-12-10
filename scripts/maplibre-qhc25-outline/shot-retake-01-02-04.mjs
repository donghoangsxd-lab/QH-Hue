/**
 * Chụp lại 01/02 (QHC25) + crop dash + 03/04 ranh QHPK.
 * Chờ: __maplibreAxes, sync visionN>0, queryRenderedFeatures, areTilesLoaded, idle.
 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline-click');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
fs.mkdirSync(OUT, { recursive: true });
const require = createRequire(path.join(root, 'package.json'));

const CITY_BBOX = [107.18, 16.18, 107.72, 16.62];
const ALUOI_BBOX = [107.30, 16.18, 107.42, 16.30];
const CENTER_QHPK = [107.56, 16.45, 107.60, 16.48];
const TIGHT_QHPK = [107.575, 16.462, 107.585, 16.470];
/** Vùng A Lưới có nét đỏ đứt / cyan — crop gần hơn. */
const ALUOI_DASH_BBOX = [107.33, 16.22, 107.38, 16.27];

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

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function waitIdle(page, ms = 1500) {
  await page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    if (!map) {
      await new Promise((r) => setTimeout(r, 800));
      return;
    }
    await new Promise((r) => {
      if (!map.isMoving?.() && !map.isZooming?.() && map.areTilesLoaded?.()) return r();
      const done = () => r();
      map.once('idle', done);
      setTimeout(done, 8000);
    });
  });
  await page.waitForTimeout(ms);
}

async function fitMl(page, bbox) {
  await page.evaluate((b) => {
    const map = window.__maplibreProto?.map;
    map?.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 40, animate: false, duration: 0 });
  }, bbox);
  await waitIdle(page, 800);
}

async function fitLeaf(page, bbox) {
  await page.evaluate((b) => {
    const m = window.map;
    if (m?.fitBounds && window.L) {
      m.fitBounds(window.L.latLngBounds([b[1], b[0]], [b[3], b[2]]), {
        padding: [40, 40],
        animate: false
      });
    }
  }, bbox);
  await page.waitForTimeout(2000);
}

async function openQuyHoach(page) {
  await page.evaluate(() => {
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
    try { document.querySelector('#layerMagTrack [data-main-tab="quyhoach"]')?.click(); } catch { /* */ }
  });
  await page.waitForTimeout(400);
}

async function waitAxes(page, maxSec = 90) {
  for (let i = 0; i < maxSec; i += 1) {
    const st = await page.evaluate(() => ({
      axes: !!window.__maplibreAxes?.syncAxisLayers,
      vision: !!window.__maplibreProto?.map?.getLayer?.('axis-qhc25-vision-fill'),
      pending: !!window.__maplibreAxes?.bootSyncPending,
      level: document.getElementById('qhLevelSelect')?.value,
      chk: !!document.getElementById('chk_qhc25')?.checked
    }));
    if (i % 5 === 0) console.log('waitAxes', i, st);
    if (st.axes && !st.pending) return st;
    if (st.axes && i > 15) return st; // API sớm đã có — có thể sync còn chạy
    await page.waitForTimeout(1000);
  }
  return { axes: false };
}

async function ensureVision(page) {
  const rep = await page.evaluate(async () => {
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
    const sel = document.getElementById('qhLevelSelect');
    if (sel && sel.value !== 'qhc25') {
      sel.value = 'qhc25';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const chk = document.getElementById('chk_qhc25');
    if (chk && !chk.checked) {
      chk.checked = true;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const t0 = Date.now();
    let sync = null;
    try {
      sync = await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc25' });
    } catch (e) {
      return { err: String(e), ms: Date.now() - t0 };
    }
    // Đảm bảo vision nếu sync race
    try {
      await window.__maplibreAxes?.ensureQhc25Vision?.(true);
    } catch { /* */ }
    return { sync, ms: Date.now() - t0, visionN: sync?.visionN };
  });
  console.log('ensureVision', rep);

  for (let i = 0; i < 40; i += 1) {
    const st = await page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      if (!map) return { n: 0 };
      const layers = [
        'axis-qhc25-vision-fill', 'axis-qhc25-vision-water', 'axis-qhc25-vision-green',
        'axis-qhc25-vision-line', 'axis-qhc25-vision-line-dash'
      ].filter((id) => map.getLayer(id));
      const w = map.getContainer().clientWidth;
      const h = map.getContainer().clientHeight;
      let n = 0;
      for (let y = h * 0.25; y < h * 0.75; y += 48) {
        for (let x = w * 0.25; x < w * 0.75; x += 48) {
          n += map.queryRenderedFeatures([x, y], { layers }).length;
        }
      }
      return {
        n,
        tiles: map.areTilesLoaded?.(),
        zoom: map.getZoom(),
        vis: layers.map((id) => map.getLayoutProperty(id, 'visibility'))
      };
    });
    if (i % 4 === 0) console.log('vision-loop', i, st);
    if (st.n > 30 && st.tiles) return st;
    await waitIdle(page, 400);
  }
  return { n: 0 };
}

async function ensureQhpkRanh(page) {
  const rep = await page.evaluate(async () => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    try { await window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
    try { await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhpk' }); } catch { /* */ }
    const map = window.__maplibreProto?.map;
    const id = 'plan-ranh_do_an-ranh';
    if (!map?.getLayer(id)) {
      return { ok: false, layers: (map?.getStyle()?.layers || []).map((l) => l.id).filter((x) => /ranh/.test(x)) };
    }
    try { map.setLayoutProperty(id, 'visibility', 'visible'); } catch { /* */ }
    const fill = `${id}-fill`;
    if (map.getLayer(fill)) {
      try { map.setLayoutProperty(fill, 'visibility', 'visible'); } catch { /* */ }
    }
    return {
      ok: true,
      vis: map.getLayoutProperty(id, 'visibility'),
      color: map.getPaintProperty(id, 'line-color'),
      width: map.getPaintProperty(id, 'line-width'),
      dash: map.getPaintProperty(id, 'line-dasharray')
    };
  });
  console.log('ranh', rep);
  fs.writeFileSync(path.join(OUT, 'probe-ranh-style.json'), JSON.stringify(rep, null, 2));
  await waitIdle(page, 1200);
  return rep;
}

async function leafSetLevel(page, level) {
  await page.evaluate((lv) => {
    try { document.querySelector('#layerMagTrack [data-main-tab="quyhoach"]')?.click(); } catch { /* */ }
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = lv;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const chk = document.getElementById('chk_qhc25');
    if (lv === 'qhc25' && chk && !chk.checked) {
      chk.checked = true;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, level);
  await page.waitForTimeout(3500);
}

async function shot(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  console.log('shot', name);
}

async function measureRanhPx(page) {
  return page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    const id = 'plan-ranh_do_an-ranh';
    if (!map?.getLayer(id)) return { ok: false };
    const z = map.getZoom();
    const wExpr = map.getPaintProperty(id, 'line-width');
    // Ước lượng width tại zoom hiện tại
    let w = 4;
    if (Array.isArray(wExpr) && wExpr[0] === 'interpolate') {
      const stops = [];
      for (let i = 3; i < wExpr.length; i += 2) stops.push([wExpr[i], wExpr[i + 1]]);
      if (stops.length >= 2) {
        const a = stops[0];
        const b = stops[stops.length - 1];
        for (let i = 0; i < stops.length - 1; i += 1) {
          if (z >= stops[i][0] && z <= stops[i + 1][0]) {
            const t = (z - stops[i][0]) / (stops[i + 1][0] - stops[i][0]);
            w = stops[i][1] + t * (stops[i + 1][1] - stops[i][1]);
            break;
          }
        }
        if (z <= a[0]) w = a[1];
        if (z >= b[0]) w = b[1];
      }
    } else if (typeof wExpr === 'number') w = wExpr;
    return {
      ok: true,
      zoom: z,
      widthExpr: wExpr,
      widthAtZoom: w,
      dash: map.getPaintProperty(id, 'line-dasharray'),
      color: map.getPaintProperty(id, 'line-color')
    };
  });
}

const pw = await loadPw();
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: chromePath(),
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']
});

try {
  // ——— MapLibre ———
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${BASE}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
  await waitAxes(page, 90);
  await openQuyHoach(page);

  await ensureVision(page);
  await fitMl(page, CITY_BBOX);
  await waitIdle(page, 1500);
  const cityProbe = await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    const layers = (map?.getStyle()?.layers || [])
      .filter((l) => /qhc25-vision/.test(l.id))
      .map((l) => ({
        id: l.id,
        vis: map.getLayoutProperty(l.id, 'visibility'),
        dash: (() => { try { return map.getPaintProperty(l.id, 'line-dasharray'); } catch { return null; } })()
      }));
    return { ok: true, zoom: map.getZoom(), tiles: map.areTilesLoaded?.(), layers };
  });
  fs.writeFileSync(path.join(OUT, 'probe-city-maplibre.json'), JSON.stringify(cityProbe, null, 2));
  await shot(page, '01-city-qhc25-maplibre.png');

  await fitMl(page, ALUOI_BBOX);
  await waitIdle(page, 1500);
  await shot(page, '02-aluoi4-qhc25-maplibre.png');

  // Crop nét đứt/liền
  await fitMl(page, ALUOI_DASH_BBOX);
  await waitIdle(page, 1200);
  await page.screenshot({
    path: path.join(OUT, '02-aluoi4-crop-maplibre.png'),
    clip: { x: 420, y: 180, width: 560, height: 480 }
  });
  console.log('crop 02-aluoi4-crop-maplibre.png');

  // Tìm đoạn line-dash đỏ để crop tight
  const dashHit = await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    const layers = ['axis-qhc25-vision-line-dash', 'axis-qhc25-vision-line']
      .filter((id) => map?.getLayer(id));
    const w = map.getContainer().clientWidth;
    const h = map.getContainer().clientHeight;
    for (let y = h * 0.2; y < h * 0.8; y += 24) {
      for (let x = w * 0.2; x < w * 0.8; x += 24) {
        const feats = map.queryRenderedFeatures([x, y], { layers });
        const f = feats.find((ft) => ft.properties?.L === 'r');
        if (!f) continue;
        return {
          x, y,
          layer: f.layer?.id,
          solid: f.properties?._lineSolid,
          color: f.properties?._line,
          w: f.properties?._lineW,
          d0: f.properties?._d0,
          d1: f.properties?._d1
        };
      }
    }
    return null;
  });
  fs.writeFileSync(path.join(OUT, 'probe-aluoi-maplibre.json'), JSON.stringify({ dashHit }, null, 2));
  if (dashHit) {
    const cx = Math.max(0, Math.min(1440 - 420, Math.round(dashHit.x - 210)));
    const cy = Math.max(0, Math.min(900 - 360, Math.round(dashHit.y - 180)));
    await page.screenshot({
      path: path.join(OUT, '02-aluoi4-dash-crop-maplibre.png'),
      clip: { x: cx, y: cy, width: 420, height: 360 }
    });
    console.log('dash-crop', dashHit, cx, cy);
  }

  // Ranh QHPK
  await ensureQhpkRanh(page);
  await fitMl(page, CENTER_QHPK);
  await waitIdle(page, 1500);
  await shot(page, '03-qhpk-ranh-wide-maplibre.png');
  await fitMl(page, TIGHT_QHPK);
  await waitIdle(page, 1500);
  const ranhMeas = await measureRanhPx(page);
  fs.writeFileSync(path.join(OUT, 'probe-ranh-width.json'), JSON.stringify(ranhMeas, null, 2));
  console.log('ranhMeas', ranhMeas);
  await shot(page, '04-qhpk-ranh-tight-maplibre.png');
  await page.close();

  // ——— Leaflet ———
  const leaf = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await leaf.goto(`${BASE}/?engine=leaflet`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(leaf);
  await leaf.waitForFunction(() => !!window.map, null, { timeout: 90000 }).catch(() => {});
  await leaf.waitForTimeout(2500);
  await leafSetLevel(leaf, 'qhc25');
  await fitLeaf(leaf, CITY_BBOX);
  await leaf.waitForTimeout(2500);
  await shot(leaf, '01-city-qhc25-leaflet.png');
  await fitLeaf(leaf, ALUOI_BBOX);
  await leaf.waitForTimeout(2500);
  await shot(leaf, '02-aluoi4-qhc25-leaflet.png');
  await fitLeaf(leaf, ALUOI_DASH_BBOX);
  await leaf.waitForTimeout(1500);
  await leaf.screenshot({
    path: path.join(OUT, '02-aluoi4-dash-crop-leaflet.png'),
    clip: { x: 420, y: 180, width: 560, height: 480 }
  });

  await leafSetLevel(leaf, 'qhpk');
  await fitLeaf(leaf, CENTER_QHPK);
  await leaf.waitForTimeout(2500);
  await shot(leaf, '03-qhpk-ranh-wide-leaflet.png');
  await fitLeaf(leaf, TIGHT_QHPK);
  await leaf.waitForTimeout(2000);
  await shot(leaf, '04-qhpk-ranh-tight-leaflet.png');
  await leaf.close();
} finally {
  await browser.close();
}
console.log('done →', OUT);
