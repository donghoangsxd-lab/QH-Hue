#!/usr/bin/env node
/**
 * Crop review: Phú Vang nét dày + Thanh Thủy QHPK seam/GT — cùng khung LF+ML.
 *   AFTER:  --base=http://127.0.0.1:8794 --tag=after
 *   BEFORE: --base=http://127.0.0.1:8795 --tag=before
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7) || 'http://127.0.0.1:8794').replace(/\/$/, '');
const TAG = (process.argv.find((a) => a.startsWith('--tag='))?.slice(5) || 'after').replace(/[^a-z0-9_-]/gi, '');
const ONLY = process.argv.find((a) => a.startsWith('--only='))?.slice(7) || 'both';
const OUT = path.join(root, 'docs/screenshots/qhc25-outline');

/** Phú Vang — khung nét đỏ/hồng/cam (L=r); ẩn fill ML để so bề dày nét. z nguyên để khớp Leaflet. */
const PHUVANG = { lng: 107.65, lat: 16.50, z: 12 };
/** Thanh Thủy QHPK — vùng phố có đường + seam. */
const THANHTHUY = { lng: 107.598, lat: 16.432, z: 17 };

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { try { return require('playwright-core'); } catch { return require('playwright'); } }
}

async function disableCache(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function lockMaplibreFit(page) {
  await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    if (!map || map.__qhShotLock) return;
    map.__qhShotLock = true;
    map.fitBounds = () => map;
    if (window.__maplibreAxes) window.__maplibreAxes.fitCityFrameGl = () => null;
  });
}

async function forceQhpk(page) {
  await page.evaluate((c) => {
    try { window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
    const info = window.__maplibreProto?.paintInfo;
    info?.clearSchemeVisibility?.();
    info?.setPlanVisible?.('qhpk_2000', true);
    info?.setPlanVisible?.('qhct_500', false);
    info?.setPlanVisible?.('qhc_10000', false);
    info?.setPlanVisible?.('ranh_do_an', false);
    info?.resync?.();
    try { window.__maplibreLots?.clear?.(); } catch { /* */ }
    const map = window.__maplibreProto?.map;
    if (!map) return;
    for (const l of map.getStyle()?.layers || []) {
      const id = String(l.id);
      if (
        id.startsWith('axis-qhc25-vision')
        || id.startsWith('axis-qhc10')
        || id.includes('qhc_10000')
        || id.startsWith('qhc-raster')
      ) {
        try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
      }
      if (id.startsWith('plan-qhpk_2000') && id !== 'plan-qhpk_2000-highlight') {
        try { map.setLayoutProperty(id, 'visibility', 'visible'); } catch { /* */ }
      }
    }
    // Ẩn overlay raster QHC25 nếu còn DOM.
    try { document.querySelectorAll('.qhc-raster-overlay, #qhcRasterOverlay').forEach((el) => { el.style.display = 'none'; }); } catch { /* */ }
    map.jumpTo({ center: [c.lng, c.lat], zoom: c.z });
  }, THANHTHUY);
}

async function forceQhc25(page, center) {
  await page.evaluate(async (c) => {
    try { window.__maplibreAxes?.applyLevelToGl?.('qhc25'); } catch { /* */ }
    try { await window.__maplibreAxes?.ensureQhc25Vision?.(true); } catch { /* */ }
    const info = window.__maplibreProto?.paintInfo;
    info?.setPlanVisible?.('qhpk_2000', false);
    info?.setPlanVisible?.('qhc_10000', false);
    info?.setPlanVisible?.('qhct_500', false);
    const map = window.__maplibreProto?.map;
    if (!map) return;
    for (const l of map.getStyle()?.layers || []) {
      const id = String(l.id);
      // Chỉ hiện nét L=r (so bề dày); ẩn fill vision để khỏi che.
      if (id === 'axis-qhc25-vision-line' || id === 'axis-qhc25-vision-line-dash') {
        try { map.setLayoutProperty(id, 'visibility', 'visible'); } catch { /* */ }
      } else if (id.startsWith('axis-qhc25-vision')) {
        try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
      }
      if (id.startsWith('plan-qhpk') || id.includes('qhpk_2000')) {
        try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
      }
    }
    map.jumpTo({ center: [c.lng, c.lat], zoom: c.z });
  }, center);
}

async function bootMaplibre(page, mode) {
  await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
  await page.waitForFunction(
    () => typeof window.__maplibreAxes?.applyLevelToGl === 'function'
      && typeof window.__maplibreProto?.paintInfo?.setPlanVisible === 'function',
    { timeout: 90000 }
  );
  await closeIntro(page);
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(2000);
  // Chờ bootAxesUi xong (tránh sync qhc25 đè sau khi đã force QHPK).
  await page.waitForFunction(() => window.__maplibreAxes?.bootSyncPending === false, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(500);
  await lockMaplibreFit(page);
  if (mode === 'qhpk') {
    for (let i = 0; i < 5; i++) {
      await forceQhpk(page);
      await page.waitForTimeout(600);
    }
  } else {
    await forceQhc25(page, PHUVANG);
    await page.waitForTimeout(800);
    await lockMaplibreFit(page);
    await page.evaluate((c) => {
      window.__maplibreProto.map.jumpTo({ center: [c.lng, c.lat], zoom: c.z });
    }, PHUVANG);
  }
  await page.evaluate(async () => {
    const map = window.__maplibreProto.map;
    await new Promise((r) => {
      const t = setTimeout(r, 8000);
      map.once('idle', () => { clearTimeout(t); r(); });
    });
  });
  await page.waitForTimeout(1200);
}

async function bootLeaflet(page, mode) {
  await page.goto(`${BASE}/?engine=leaflet&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await page.waitForFunction(
    () => !!window.L || !!document.querySelector('#map.leaflet-container, #map .leaflet-pane'),
    { timeout: 120000 }
  );
  await closeIntro(page);
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(1500);
  const level = mode === 'qhpk' ? 'qhpk' : 'qhc25';
  await page.evaluate((lv) => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = lv;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (lv === 'qhpk') {
      // Tắt QHC, bật QHPK (chk_projects).
      for (const id of ['chk_qhc25', 'chk_qhc10', 'chk_qh756']) {
        const el = document.getElementById(id);
        if (el?.checked) {
          el.checked = false;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
      const chk = document.getElementById('chk_projects');
      if (chk && !chk.checked) {
        chk.checked = true;
        chk.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } else {
      const chk = document.getElementById('chk_qhc25');
      if (chk && !chk.checked) {
        chk.checked = true;
        chk.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  }, level);
  await page.waitForTimeout(2500);
  await page.evaluate(async () => {
    const { map } = await import('./js/mapEngine.js');
    window.__qhMap = map;
  });
  const c = mode === 'qhpk' ? THANHTHUY : PHUVANG;
  await page.evaluate(() => {
    const m = window.__qhMap;
    if (!m) throw new Error('leaflet map null');
    m.__qhShotLock = true;
    const noop = function () { return m; };
    m.fitBounds = noop;
    m.flyTo = noop;
    m.flyToBounds = noop;
    m.panTo = noop;
  });
  for (let i = 0; i < 8; i++) {
    await page.evaluate((center) => {
      window.__qhMap.setView([center.lat, center.lng], Math.round(center.z), { animate: false });
    }, c);
    await page.waitForTimeout(450);
  }
  await page.waitForTimeout(2500);
  // Chốt lại sau mọi sync muộn.
  await page.evaluate((center) => {
    window.__qhMap.setView([center.lat, center.lng], Math.round(center.z), { animate: false });
  }, c);
  await page.waitForTimeout(800);
}

async function probeMl(page, mode) {
  return page.evaluate((modeIn) => {
    const map = window.__maplibreProto?.map;
    if (!map) return { ok: false };
    const layers = (map.getStyle()?.layers || []).map((l) => l.id);
    const qhpk = layers.filter((id) => id.includes('qhpk_2000'));
    const vision = layers.filter((id) => id.includes('qhc25-vision'));
    let qhpkN = 0;
    let visionN = 0;
    try {
      qhpkN = (map.queryRenderedFeatures({ layers: qhpk.filter((id) => {
        try { return map.getLayoutProperty(id, 'visibility') !== 'none'; } catch { return true; }
      }) }) || []).length;
    } catch { /* */ }
    try {
      visionN = (map.queryRenderedFeatures({ layers: vision }) || []).length;
    } catch { /* */ }
    return {
      ok: true,
      zoom: map.getZoom(),
      center: map.getCenter(),
      qhpkN,
      visionN,
      mode: modeIn
    };
  }, mode);
}

async function probeLf(page, mode) {
  return page.evaluate((modeIn) => {
    const m = window.__qhMap;
    if (!m) return { ok: false, mode: modeIn };
    return {
      ok: true,
      zoom: m.getZoom?.(),
      center: m.getCenter?.(),
      mode: modeIn,
      qhc25: !!document.getElementById('chk_qhc25')?.checked,
      qhpk: !!document.getElementById('chk_projects')?.checked,
      qhc10: !!document.getElementById('chk_qhc10')?.checked
    };
  }, mode);
}

async function shotCrop(page, file, clip) {
  await page.screenshot({
    path: file,
    type: 'jpeg',
    quality: 72,
    clip
  });
}

const browser = await (await loadPw()).chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined
});
await mkdir(OUT, { recursive: true });
const report = { tag: TAG, base: BASE };

async function runPair(mode, stem, clip) {
  for (const engine of ['maplibre', 'leaflet']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    await disableCache(page);
    try {
      if (engine === 'maplibre') await bootMaplibre(page, mode);
      else await bootLeaflet(page, mode);
      report[`${stem}-${engine}`] = engine === 'maplibre'
        ? await probeMl(page, mode)
        : await probeLf(page, mode);
      const file = path.join(OUT, `${stem}-${TAG}-${engine}-crop.jpg`);
      await shotCrop(page, file, clip);
      console.log('wrote', path.basename(file), report[`${stem}-${engine}`]);
    } catch (err) {
      report[`${stem}-${engine}`] = { error: String(err) };
      console.error(stem, engine, err);
    }
    await page.close();
  }
}

if (ONLY === 'both' || ONLY === 'phuvang') {
  // Crop giữa khung — nét đỏ/cam L=r
  await runPair('qhc25', 'phuvang', { x: 300, y: 160, width: 680, height: 460 });
}
if (ONLY === 'both' || ONLY === 'thanhthuy') {
  // Crop ngang dải seam + đường
  await runPair('qhpk', 'thanhthuy-qhpk', { x: 280, y: 260, width: 720, height: 280 });
}

await writeFile(path.join(OUT, `review-${TAG}.json`), JSON.stringify(report, null, 2));
const files = await readdir(OUT);
let sum = 0;
for (const f of files) {
  sum += (await stat(path.join(OUT, f))).size;
}
console.log('folder_bytes', sum, 'MB', (sum / 1048576).toFixed(2));
await browser.close();
