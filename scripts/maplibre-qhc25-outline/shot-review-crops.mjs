#!/usr/bin/env node
/**
 * Crop review cùng khung ML+LF:
 *   AFTER:  --base=http://127.0.0.1:8794 --tag=after
 *   BEFORE: --base=http://127.0.0.1:8795 --tag=before
 *
 * Zoom: đặt cùng center; LF thử zML rồi zML+1, chọn bản có spans lng gần ML hơn
 * (tileSize 256 vs 512 / coveringZoom). Ghi center/zoom/bounds thật vào review-*.json.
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

/** Phú Vang — nét L=r + fill vision (so với Leaflet chk_qhc25). */
const PHUVANG = { lng: 107.65, lat: 16.50, z: 12 };
/** Thanh Thủy QHPK — phố + đường + seam. */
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

function spanOf(bounds) {
  if (!bounds) return null;
  const west = bounds._sw?.lng ?? bounds.getWest?.() ?? bounds.west;
  const east = bounds._ne?.lng ?? bounds.getEast?.() ?? bounds.east;
  const south = bounds._sw?.lat ?? bounds.getSouth?.() ?? bounds.south;
  const north = bounds._ne?.lat ?? bounds.getNorth?.() ?? bounds.north;
  if (![west, east, south, north].every(Number.isFinite)) return null;
  return { dLng: east - west, dLat: north - south, west, east, south, north };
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
        || id.includes('qhct_500')
        || id.startsWith('plan-qhct')
      ) {
        try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
      }
      if (id.startsWith('plan-qhpk_2000') && id !== 'plan-qhpk_2000-highlight') {
        try { map.setLayoutProperty(id, 'visibility', 'visible'); } catch { /* */ }
      }
    }
    try {
      document.querySelectorAll('.qhc-raster-overlay, #qhcRasterOverlay').forEach((el) => {
        el.style.display = 'none';
      });
    } catch { /* */ }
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
      // Hiện đủ vision (fill + line) — so được với Leaflet chk_qhc25.
      if (id.startsWith('axis-qhc25-vision')) {
        try { map.setLayoutProperty(id, 'visibility', 'visible'); } catch { /* */ }
      }
      if (id.startsWith('plan-qhpk') || id.includes('qhpk_2000') || id.includes('qhct_500')) {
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

async function bootLeaflet(page, mode, targetZoom) {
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
    // Tắt mọi cấp khác; chỉ bật đúng 1 lớp mục tiêu.
    for (const id of ['chk_qhc25', 'chk_qhc10', 'chk_qh756', 'chk_qhct', 'chk_projects']) {
      const el = document.getElementById(id);
      if (!el) continue;
      const want = (lv === 'qhpk' && id === 'chk_projects')
        || (lv === 'qhc25' && id === 'chk_qhc25');
      if (el.checked !== want) {
        el.checked = want;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  }, level);
  await page.waitForTimeout(2500);
  await page.evaluate(async () => {
    const { map } = await import('./js/mapEngine.js');
    window.__qhMap = map;
  });
  const c = mode === 'qhpk' ? THANHTHUY : PHUVANG;
  const z = Number.isFinite(targetZoom) ? targetZoom : Math.round(c.z);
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
    await page.evaluate(({ lat, lng, z }) => {
      window.__qhMap.setView([lat, lng], z, { animate: false });
    }, { lat: c.lat, lng: c.lng, z });
    await page.waitForTimeout(450);
  }
  await page.waitForTimeout(2500);
  await page.evaluate(({ lat, lng, z }) => {
    window.__qhMap.setView([lat, lng], z, { animate: false });
  }, { lat: c.lat, lng: c.lng, z });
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
    let transportN = 0;
    let patternN = 0;
    try {
      const qVisible = qhpk.filter((id) => {
        try { return map.getLayoutProperty(id, 'visibility') !== 'none'; } catch { return true; }
      });
      const feats = map.queryRenderedFeatures({ layers: qVisible }) || [];
      qhpkN = feats.length;
      transportN = feats.filter((f) => {
        const p = f.properties || {};
        const k = String(p.loai_dat || p.l || '');
        return /GT|DuongGT|GIAOTHONG/i.test(k);
      }).length;
      patternN = (map.getStyle()?.layers || []).filter((l) => {
        const id = String(l.id);
        if (!id.startsWith('plan-qhpk_2000-pat-')) return false;
        try { return map.getLayoutProperty(id, 'visibility') !== 'none'; } catch { return true; }
      }).length;
    } catch { /* */ }
    try {
      visionN = (map.queryRenderedFeatures({ layers: vision }) || []).length;
    } catch { /* */ }
    const b = map.getBounds();
    return {
      ok: true,
      engine: 'maplibre',
      zoom: map.getZoom(),
      center: { lng: map.getCenter().lng, lat: map.getCenter().lat },
      bounds: {
        west: b.getWest(),
        south: b.getSouth(),
        east: b.getEast(),
        north: b.getNorth()
      },
      qhpkN,
      visionN,
      transportN,
      patternN,
      mode: modeIn
    };
  }, mode);
}

async function probeLf(page, mode) {
  return page.evaluate((modeIn) => {
    const m = window.__qhMap;
    if (!m) return { ok: false, mode: modeIn };
    const b = m.getBounds?.();
    return {
      ok: true,
      engine: 'leaflet',
      zoom: m.getZoom?.(),
      center: { lat: m.getCenter?.()?.lat, lng: m.getCenter?.()?.lng },
      bounds: b ? {
        west: b.getWest(),
        south: b.getSouth(),
        east: b.getEast(),
        north: b.getNorth()
      } : null,
      mode: modeIn,
      qhc25: !!document.getElementById('chk_qhc25')?.checked,
      qhpk: !!document.getElementById('chk_projects')?.checked,
      qhc10: !!document.getElementById('chk_qhc10')?.checked,
      qhct: !!document.getElementById('chk_qhct')?.checked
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

function pickLeafletZoom(mlProbe, candidates) {
  const mlSpan = spanOf(mlProbe?.bounds);
  if (!mlSpan) return { zoom: candidates[0], reason: 'no-ml-bounds' };
  // Gọi từ ngoài với probes đã đo — hàm này chỉ so spans.
  return { zoom: candidates[0], mlSpan };
}

const browser = await (await loadPw()).chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined
});
await mkdir(OUT, { recursive: true });
const report = { tag: TAG, base: BASE };

async function runPair(mode, stem, clip) {
  const target = mode === 'qhpk' ? THANHTHUY : PHUVANG;

  // 1) MapLibre trước — lấy bounds chuẩn.
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    await disableCache(page);
    try {
      await bootMaplibre(page, mode);
      const probe = await probeMl(page, mode);
      report[`${stem}-maplibre`] = probe;
      const file = path.join(OUT, `${stem}-${TAG}-maplibre-crop.jpg`);
      await shotCrop(page, file, clip);
      console.log('wrote', path.basename(file), probe);
    } catch (err) {
      report[`${stem}-maplibre`] = { error: String(err) };
      console.error(stem, 'maplibre', err);
    }
    await page.close();
  }

  const ml = report[`${stem}-maplibre`];
  const mlZ = Number(ml?.zoom);
  const zSame = Number.isFinite(mlZ) ? Math.round(mlZ) : Math.round(target.z);
  const zPlus = zSame + 1;
  const mlSpan = spanOf(ml?.bounds);

  // 2) Leaflet: thử zSame và zPlus — chọn span gần ML.
  const lfTrials = [];
  for (const zTry of [zSame, zPlus]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    await disableCache(page);
    try {
      await bootLeaflet(page, mode, zTry);
      const probe = await probeLf(page, mode);
      const span = spanOf(probe?.bounds);
      let score = Infinity;
      if (mlSpan && span) {
        score = Math.abs(span.dLng - mlSpan.dLng) + Math.abs(span.dLat - mlSpan.dLat);
      }
      lfTrials.push({ zTry, probe, span, score, page });
    } catch (err) {
      lfTrials.push({ zTry, error: String(err), page });
    }
  }

  lfTrials.sort((a, b) => (a.score ?? 1e9) - (b.score ?? 1e9));
  const best = lfTrials[0];
  for (const t of lfTrials.slice(1)) {
    await t.page.close().catch(() => {});
  }

  if (best?.page && best.probe) {
    report[`${stem}-leaflet`] = {
      ...best.probe,
      zoomTried: lfTrials.map((t) => ({ z: t.zTry, score: t.score, span: t.span })),
      zoomPicked: best.zTry,
      matchScore: best.score,
      mlSpan
    };
    const file = path.join(OUT, `${stem}-${TAG}-leaflet-crop.jpg`);
    await shotCrop(best.page, file, clip);
    console.log('wrote', path.basename(file), report[`${stem}-leaflet`]);
    await best.page.close();
  } else {
    report[`${stem}-leaflet`] = { error: best?.error || 'no-leaflet', zoomTried: lfTrials.map((t) => t.zTry) };
    for (const t of lfTrials) await t.page?.close?.().catch(() => {});
  }

  void pickLeafletZoom;
}

if (ONLY === 'both' || ONLY === 'phuvang') {
  await runPair('qhc25', 'phuvang', { x: 300, y: 160, width: 680, height: 460 });
}
if (ONLY === 'both' || ONLY === 'thanhthuy') {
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
