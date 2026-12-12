#!/usr/bin/env node
/**
 * Cặp LF/ML trục C: satellite, cùng bbox + padding, cùng checkbox UI (đầu mối giao thông), cùng popup HTML.
 * node scripts/shot-htkt-parity-popup.mjs --base=https://...workers.dev
 *
 * Quy trình:
 *   1) ML: mở trục C, click checkbox UI «Hiện trạng công trình đầu mối giao thông»,
 *      fitBounds, chờ idle, tìm điểm 13-BUS gần tâm trong rawDataList → shared.lfPoint.
 *      Click ML tại toạ độ đó; nếu không có CN feature → fallback onPointClick(lfPoint, mlMap).
 *   2) LF: mở trục C, click cùng checkbox, fitBounds, gọi onPointClick(lfPoint).
 *   Cả hai dùng cùng nền satellite, cùng bbox, cùng feature.
 *   Sau khi popup mở: re-fitBbox để huỷ flyTo, đo pixel-distance 2 toạ độ cố định,
 *   đếm điểm rawDataList trong bbox, so sánh tỷ lệ.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)
  || 'https://cursor-htkt-parity-p5-b2a0-qh-hue.donghoangsxd.workers.dev').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/htkt-points-parity');
const W = 1400, H = 900;
const SIDEBAR = 320;

/** Bbox trung tâm Huế — đủ nhỏ để zoom ~z14-15, hiện cầu Trường Tiền */
const BBOX = { west: 107.572, south: 16.449, east: 107.618, north: 16.472 };
const PAD_ML = { top: 60, bottom: 60, left: SIDEBAR, right: 80 };
const PAD_LF_TL = [SIDEBAR, 60];
const PAD_LF_BR = [80, 60];

/** 2 toạ độ cố định dùng đo pixel-distance để kiểm tra cùng tỷ lệ */
const SCALE_C1 = { lat: 16.4500, lng: 107.5800 };
const SCALE_C2 = { lat: 16.4700, lng: 107.6100 };

fs.mkdirSync(OUT, { recursive: true });
let pw;
for (const c of [
  path.join(root, 'node_modules/playwright-core'),
  path.join(root, '../QH-Hue/node_modules/playwright-core'),
  'C:\\Users\\User\\Desktop\\DA HTKT Hue T9\\CloneGit-Cursor\\QH-Hue\\node_modules\\playwright-core',
  'playwright-core'
]) { try { pw = require(c); break; } catch { /* */ } }
if (!pw) throw new Error('playwright-core missing');

const browser = await pw.chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined
});

/** Ẩn UI toast/progress/overlay, đóng intro. */
async function prep(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.querySelectorAll('.toast, #dataLoadNotice, #loadProgress, #debugBar, #qhShellOffer')
      .forEach((el) => { el.hidden = true; el.style.display = 'none'; });
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
}

/** Chờ idle MapLibre */
async function waitIdle(page, ms = 15000) {
  await page.evaluate((timeout) => new Promise((resolve) => {
    const map = window.__maplibreProto?.map;
    if (!map) return resolve();
    const t = setTimeout(resolve, timeout);
    map.once('idle', () => { clearTimeout(t); resolve(); });
  }), ms).catch(() => {});
}

/** Chờ CN PMTiles mount xong */
async function waitCnReady(page, ms = 25000) {
  await page.evaluate((timeout) => new Promise((resolve) => {
    if (window.__maplibreInfra?.getCnLayers?.()?.length) { resolve(); return; }
    const t = setTimeout(resolve, timeout);
    document.addEventListener('maplibre-infra:cn-ready', () => { clearTimeout(t); resolve(); }, { once: true });
  }), ms).catch(() => {});
}

/** Chờ app ready (ML hoặc LF). */
async function waitReady(page, engine) {
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreAxes && !!window.__maplibreProto?.map, null, { timeout: 120000 });
  } else {
    await page.waitForFunction(
      () => !!window.L && !!document.querySelector('.leaflet-container'),
      null, { timeout: 120000 }
    );
  }
}

/**
 * Click checkbox UI «Công trình đầu mối giao thông» (loại điểm).
 * Mở accordion sector giao-thong nếu cần, rồi click data-cn-layer đầu tiên.
 * Trả {found, id} để log.
 */
async function clickDauMoiCheckbox(page) {
  return page.evaluate(async () => {
    // Thử mở accordion scheme nếu còn đóng
    document.querySelectorAll('.cn-accordion-toggle, [data-scheme-toggle]')
      .forEach((btn) => { if (btn.getAttribute('aria-expanded') === 'false') btn.click(); });
    await new Promise((r) => setTimeout(r, 300));

    // Mở accordion sector giao-thong
    document.querySelectorAll('button[data-htkt-fold="giao-thong"]').forEach((btn) => {
      if (btn.getAttribute('aria-expanded') === 'false' || !btn.getAttribute('aria-expanded')) {
        btn.click();
      }
    });
    await new Promise((r) => setTimeout(r, 300));

    // Tìm bằng text «đầu mối giao» trước
    for (const lbl of document.querySelectorAll('label.cn-layer')) {
      if (/đầu mối giao|cong trinh giao/i.test(lbl.textContent)) {
        const cb = lbl.querySelector('input[data-cn-layer]');
        if (cb) {
          if (!cb.checked) cb.click();
          return { found: true, via: 'text', id: cb.getAttribute('data-cn-layer') };
        }
      }
    }
    // Fallback: data-cn-layer đầu tiên trong sector giao-thong
    for (const row of document.querySelectorAll('[data-htkt-sector-row="giao-thong"]')) {
      const cb = row.querySelector('input[data-cn-layer]');
      if (cb) {
        if (!cb.checked) cb.click();
        return { found: true, via: 'first-in-sector', id: cb.getAttribute('data-cn-layer') };
      }
    }
    return { found: false };
  });
}

/** Mở trục hatang, bật CN checkbox, chờ PMTiles. */
async function openAxisC(page, engine) {
  for (let i = 0; i < 5; i++) {
    const on = await page.evaluate(() => document.getElementById('layerMain')?.dataset?.active === 'hatang').catch(() => false);
    if (on) break;
    await page.locator('#axisDock [data-axis-dock="hatang"]').click({ force: true }).catch(() => {});
    await page.waitForTimeout(400);
    if (!on) {
      await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {}).then(() => page.waitForTimeout(200));
      await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="hatang"]').click({ force: true }).catch(() => {});
      await page.waitForTimeout(500);
    }
  }

  if (engine === 'maplibre') {
    // syncAxisLayers bật trục hatang
    await page.evaluate(async () => {
      await window.__maplibreAxes?.syncAxisLayers?.('hatang');
      window.__maplibreAxes?.applyHtktPointFilter?.();
    });
    await waitCnReady(page, 25000);
    await waitIdle(page, 10000);

    // Click checkbox UI «Công trình đầu mối giao thông» — không dùng API trực tiếp
    const cbResult = await clickDauMoiCheckbox(page);
    console.log('  [ML] checkbox click:', JSON.stringify(cbResult));
    // Chờ syncCnFromCheckboxes xử lý (queueMicrotask)
    await page.waitForTimeout(600);
    await waitIdle(page, 8000);
  } else {
    await page.evaluate(async () => {
      const me = await import('/js/mapEngine.js');
      window.__leafletMap = me.map;
    });
    await page.waitForTimeout(1500);
    // LF: click cùng checkbox
    const cbResult = await clickDauMoiCheckbox(page);
    console.log('  [LF] checkbox click:', JSON.stringify(cbResult));
    await page.waitForTimeout(500);
  }
}

/** fitBounds với cùng bbox + padding; chụp SAU khi idle/moveend xong. */
async function fitBbox(page, engine) {
  await page.evaluate(async ({ eng, bb, padML, padLfTL, padLfBR }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      map.fitBounds([[bb.west, bb.south], [bb.east, bb.north]], {
        padding: padML, animate: false, duration: 0
      });
      return;
    }
    let m = window.__leafletMap;
    if (!m) { const me = await import('/js/mapEngine.js'); m = me.map; window.__leafletMap = m; }
    m?.fitBounds([[bb.south, bb.west], [bb.north, bb.east]], {
      paddingTopLeft: padLfTL, paddingBottomRight: padLfBR, animate: false
    });
  }, { eng: engine, bb: BBOX, padML: PAD_ML, padLfTL: PAD_LF_TL, padLfBR: PAD_LF_BR });

  if (engine === 'maplibre') {
    await waitIdle(page, 12000);
  } else {
    await page.waitForTimeout(2500);
  }
}

/** Lấy center/zoom hiện tại của map. */
async function getView(page, engine) {
  return page.evaluate(({ eng }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) return null;
      const c = map.getCenter();
      return { lng: +c.lng.toFixed(5), lat: +c.lat.toFixed(5), zoom: +map.getZoom().toFixed(2) };
    }
    const m = window.__leafletMap;
    if (!m) return null;
    const c = m.getCenter();
    return { lng: +c.lng.toFixed(5), lat: +c.lat.toFixed(5), zoom: +m.getZoom().toFixed(2) };
  }, { eng: engine });
}

/**
 * Đo khoảng cách pixel giữa 2 toạ độ cố định SCALE_C1 và SCALE_C2.
 * Dùng để xác nhận cùng tỷ lệ: lệch >5% là FAIL.
 */
async function measurePixelDist(page, engine, c1, c2) {
  return page.evaluate(({ eng, c1, c2 }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) return null;
      const p1 = map.project([c1.lng, c1.lat]);
      const p2 = map.project([c2.lng, c2.lat]);
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      return { p1: { x: +p1.x.toFixed(1), y: +p1.y.toFixed(1) }, p2: { x: +p2.x.toFixed(1), y: +p2.y.toFixed(1) }, dist: +dist.toFixed(1) };
    }
    const m = window.__leafletMap;
    if (!m) return null;
    const p1 = m.latLngToContainerPoint([c1.lat, c1.lng]);
    const p2 = m.latLngToContainerPoint([c2.lat, c2.lng]);
    const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    return { p1: { x: +p1.x.toFixed(1), y: +p1.y.toFixed(1) }, p2: { x: +p2.x.toFixed(1), y: +p2.y.toFixed(1) }, dist: +dist.toFixed(1) };
  }, { eng: engine, c1, c2 });
}

/**
 * Đếm điểm rawDataList trong BBOX.
 * Trả số điểm 13-BUS (approved và unapproved), để so sánh 2 engine.
 */
async function countPointsInBbox(page) {
  return page.evaluate(async ({ bb }) => {
    const { state } = await import('/js/state.js');
    const list = state.rawDataList || [];
    const bus = list.filter((p) => {
      const lat = +p.Latitude || +p.lat;
      const lng = +p.Longitude || +p.lng;
      return lat >= bb.south && lat <= bb.north && lng >= bb.west && lng <= bb.east
        && p.type === '13-BUS';
    });
    const all = list.filter((p) => {
      const lat = +p.Latitude || +p.lat;
      const lng = +p.Longitude || +p.lng;
      return lat >= bb.south && lat <= bb.north && lng >= bb.west && lng <= bb.east;
    });
    return { busInBbox: bus.length, allInBbox: all.length };
  }, { bb: BBOX });
}

/**
 * Tìm điểm rawDataList gần tâm viewport nhất, ưu tiên type 13-BUS.
 * Trả full rawDataList object (plain JSON) để caller dùng trực tiếp.
 */
async function findLfPoint(page) {
  return page.evaluate(async ({ SIDEBAR, W, H, bb }) => {
    const [{ state }] = await Promise.all([import('/js/state.js')]);
    const list = state.rawDataList || [];
    if (!list.length) return null;
    const vcx = (SIDEBAR + W - 80) / 2;
    const vcy = H / 2;
    let m = window.__leafletMap;
    if (!m) { try { const me = await import('/js/mapEngine.js'); m = me.map; window.__leafletMap = m; } catch { /* */ } }

    const getLatLng = (p) => ({ lat: +p.Latitude || +p.lat, lng: +p.Longitude || +p.lng });

    const screenDist = (p) => {
      const { lat, lng } = getLatLng(p);
      let pt = { x: 0, y: 0 };
      try { pt = m?.latLngToContainerPoint?.([lat, lng]) || pt; } catch { /* */ }
      return (pt.x - vcx) ** 2 + (pt.y - vcy) ** 2;
    };

    // Lọc điểm trong bbox
    const inBbox = list.filter((p) => {
      const { lat, lng } = getLatLng(p);
      return lat >= bb.south && lat <= bb.north && lng >= bb.west && lng <= bb.east;
    });

    // 1. 13-BUS trong bbox → closest to viewport center
    const busList = inBbox.filter((p) => p.type === '13-BUS');
    if (busList.length) return busList.reduce((a, b) => screenDist(a) < screenDist(b) ? a : b);
    // 2. Bất kỳ điểm trong bbox → closest to center
    if (inBbox.length) return inBbox.reduce((a, b) => screenDist(a) < screenDist(b) ? a : b);
    // 3. 13-BUS toàn tỉnh, closest to bbox center
    const busFallback = list.filter((p) => p.type === '13-BUS');
    if (busFallback.length) {
      const cx = (bb.west + bb.east) / 2, cy = (bb.south + bb.north) / 2;
      return busFallback.reduce((a, b) => {
        const { lat: la, lng: lo } = getLatLng(a); const { lat: lb, lng: lg } = getLatLng(b);
        return (la - cy) ** 2 + (lo - cx) ** 2 < (lb - cy) ** 2 + (lg - cx) ** 2 ? a : b;
      });
    }
    return null;
  }, { SIDEBAR, W, H, bb: BBOX });
}

/**
 * Mở ML popup: project lat/lng → click tại đó.
 * Nếu không có CN feature tại vị trí → fallback onPointClick(lfPoint, null).
 * lfPoint là full rawDataList object — cùng data với LF.
 */
async function openMlPopup(page, lfPoint) {
  if (!lfPoint) return;
  const lat = +lfPoint.Latitude || +lfPoint.lat;
  const lng = +lfPoint.Longitude || +lfPoint.lng;

  // Project toạ độ sang screen
  const sc = await page.evaluate(({ lat, lng }) => {
    const map = window.__maplibreProto?.map;
    if (!map) return null;
    const p = map.project([lng, lat]);
    return { sx: Math.round(p.x), sy: Math.round(p.y) };
  }, { lat, lng });

  if (sc && Number.isFinite(sc.sx) && Number.isFinite(sc.sy)) {
    console.log(`  [ML] click tại screen (${sc.sx}, ${sc.sy}) ← (${lng.toFixed(4)}, ${lat.toFixed(4)})`);
    await page.mouse.click(sc.sx, sc.sy);
    await page.waitForTimeout(500);
  }

  // Chờ popup
  const appeared = await page.waitForSelector(
    '.maplibregl-popup.maplibre-infra-popup, .maplibregl-popup.infra-popup',
    { timeout: 4000 }
  ).then(() => true).catch(() => false);

  if (!appeared) {
    console.warn('  [ML] popup chưa xuất hiện sau click, dùng fallback onPointClick(lfPoint, mlMap)');
    // Fallback: truyền trực tiếp full rawDataList point → HTML giống hệt LF
    // mlMap → useMaplibreAnchoredInfraPopup(mlMap) = true (không có .hasLayer) → ML anchored popup
    await page.evaluate(async (pt) => {
      const me = await import('/js/mapEngine.js');
      const mlMap = window.__maplibreProto?.map;
      if (typeof me.onPointClick === 'function') me.onPointClick(pt, mlMap);
    }, lfPoint);
    await page.waitForSelector('.maplibregl-popup.maplibre-infra-popup', { timeout: 8000 }).catch(() => {});
  }
  await page.waitForTimeout(1000);
}

/**
 * Mở LF popup: gọi onPointClick trực tiếp với full rawDataList point (cùng object với ML).
 * Không tìm kiếm lại — tránh lấy sai điểm do proximity search.
 */
async function openLfPopup(page, lfPoint) {
  if (!lfPoint) return;
  await page.evaluate(async (pt) => {
    const me = await import('/js/mapEngine.js');
    if (typeof me.onPointClick === 'function') me.onPointClick(pt);
  }, lfPoint);
  await page.waitForTimeout(2500);
}

/** Chờ Leaflet moveend sau focusServiceRadius animation. */
async function waitLfMoveend(page, ms = 4000) {
  await page.evaluate((timeout) => new Promise((resolve) => {
    const m = window.__leafletMap;
    if (!m) return resolve();
    const t = setTimeout(resolve, timeout);
    m.once('moveend', () => { clearTimeout(t); resolve(); });
  }), ms).catch(() => {});
}

/** Crop vùng popup. */
async function cropPopup(page, outPath) {
  await page.waitForTimeout(500);
  const box = await page.evaluate(() => {
    const pop = document.querySelector('.maplibregl-popup.maplibre-infra-popup')
      || document.querySelector('.maplibregl-popup.infra-popup')
      || document.querySelector('.leaflet-popup.infra-popup')
      || document.querySelector('.dock-card.is-open')
      || document.querySelector('.leaflet-popup');
    if (!pop) return null;
    const r = pop.getBoundingClientRect();
    if (!(r.width > 10 && r.height > 10)) return null;
    return { x: Math.max(0, r.x - 12), y: Math.max(0, r.y - 12), width: r.width + 24, height: r.height + 24 };
  });
  if (!box) { console.warn('  cropPopup: popup not found'); return false; }
  await page.screenshot({ path: outPath, clip: box });
  return true;
}

// ---- MAIN ----
let shared = {
  bbox: BBOX, scaleCoords: { c1: SCALE_C1, c2: SCALE_C2 },
  lfPoint: null,
  mlView: null, lfView: null,
  mlPixelDist: null, lfPixelDist: null,
  mlPointCount: null, lfPointCount: null
};

console.log('1/2  ML: fit bbox, click checkbox, chụp...');
{
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  // Xóa localStorage trước khi load để tránh state cũ (plan fills, layer state)
  await page.addInitScript(() => { try { localStorage.clear(); } catch { /* */ } });
  await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'commit', timeout: 180000 });
  await waitReady(page, 'maplibre');
  await prep(page);
  await openAxisC(page, 'maplibre');
  // Bắt buộc satellite basemap trên ML (dùng DOM để tránh async import hang)
  await page.evaluate(() => {
    const sel = document.getElementById('basemapSelect');
    if (sel && sel.value !== 'google') {
      sel.value = 'google';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await page.waitForTimeout(500);
  await fitBbox(page, 'maplibre');

  // Tìm LF point từ rawDataList (ML engine cũng có state.rawDataList)
  shared.lfPoint = await findLfPoint(page);
  if (shared.lfPoint) {
    const { id, type, Ten_CongTrinh, name, Latitude, Longitude, lat, lng } = shared.lfPoint;
    console.log('  LF point (từ ML page):', JSON.stringify({ id, type, name: Ten_CongTrinh || name, lat: Latitude || lat, lng: Longitude || lng }));
  }

  if (shared.lfPoint) {
    await openMlPopup(page, shared.lfPoint);
  } else {
    console.warn('  [ML] Không tìm thấy rawDataList point, bỏ popup step');
  }

  // Re-fitBbox sau popup mở: huỷ flyToVisible(z15) của onPointClick
  await fitBbox(page, 'maplibre');

  // Lấy view NGAY TRƯỚC screenshot (sau re-fit)
  shared.mlView = await getView(page, 'maplibre');
  console.log('  [ML] view (after re-fit):', JSON.stringify(shared.mlView));

  // Đo pixel-distance 2 toạ độ cố định
  shared.mlPixelDist = await measurePixelDist(page, 'maplibre', SCALE_C1, SCALE_C2);
  console.log('  [ML] pixelDist:', JSON.stringify(shared.mlPixelDist));

  // Đếm điểm trong bbox
  shared.mlPointCount = await countPointsInBbox(page);
  console.log('  [ML] pointCount:', JSON.stringify(shared.mlPointCount));

  await page.screenshot({ path: path.join(OUT, 'maplibre-c-gt.png') });
  await cropPopup(page, path.join(OUT, 'maplibre-c-popup-crop.png'));
  await page.close();
}

console.log('2/2  LF: same bbox + popup...');
{
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  // Xóa localStorage trước khi load để tránh state cũ (plan fills, layer state)
  await page.addInitScript(() => { try { localStorage.clear(); } catch { /* */ } });
  await page.goto(`${BASE}/?engine=leaflet&intro=0`, { waitUntil: 'commit', timeout: 180000 });
  await waitReady(page, 'leaflet');
  await prep(page);
  await openAxisC(page, 'leaflet');
  await fitBbox(page, 'leaflet');

  // Nếu chưa có lfPoint (ML page không load được rawDataList), thử lấy từ LF page
  if (!shared.lfPoint) {
    shared.lfPoint = await findLfPoint(page);
    console.log('  LF point (từ LF page):', JSON.stringify({ id: shared.lfPoint?.id, type: shared.lfPoint?.type, name: shared.lfPoint?.Ten_CongTrinh || shared.lfPoint?.name }));
  } else {
    console.log('  Dùng LF point từ ML page:', JSON.stringify({ id: shared.lfPoint?.id, type: shared.lfPoint?.type, name: shared.lfPoint?.Ten_CongTrinh || shared.lfPoint?.name }));
  }

  if (shared.lfPoint) {
    await openLfPopup(page, shared.lfPoint);
  }

  // Chờ focusServiceRadius animation kết thúc rồi re-fitBbox: huỷ flyToBounds
  await waitLfMoveend(page, 4000);
  await fitBbox(page, 'leaflet');

  // Lấy view NGAY TRƯỚC screenshot (sau re-fit)
  shared.lfView = await getView(page, 'leaflet');
  console.log('  [LF] view (after re-fit):', JSON.stringify(shared.lfView));

  // Đo pixel-distance 2 toạ độ cố định
  shared.lfPixelDist = await measurePixelDist(page, 'leaflet', SCALE_C1, SCALE_C2);
  console.log('  [LF] pixelDist:', JSON.stringify(shared.lfPixelDist));

  // Đếm điểm trong bbox
  shared.lfPointCount = await countPointsInBbox(page);
  console.log('  [LF] pointCount:', JSON.stringify(shared.lfPointCount));

  await page.screenshot({ path: path.join(OUT, 'leaflet-c-gt.png') });
  await cropPopup(page, path.join(OUT, 'leaflet-c-popup-crop.png'));
  await page.close();
}

// So sánh tỷ lệ
let scaleDiffPct = null;
if (shared.mlPixelDist?.dist && shared.lfPixelDist?.dist) {
  scaleDiffPct = +(Math.abs(shared.mlPixelDist.dist - shared.lfPixelDist.dist) / shared.lfPixelDist.dist * 100).toFixed(1);
  const ok = scaleDiffPct <= 5;
  console.log(`  Pixel-dist ML=${shared.mlPixelDist.dist}px  LF=${shared.lfPixelDist.dist}px  diff=${scaleDiffPct}%  → ${ok ? 'OK' : 'FAIL (>5%)'}`);
}

fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({
  base: BASE, bbox: BBOX, scaleCoords: { c1: SCALE_C1, c2: SCALE_C2 },
  lfPoint: shared.lfPoint,
  mlView: shared.mlView,
  lfView: shared.lfView,
  mlPixelDist: shared.mlPixelDist,
  lfPixelDist: shared.lfPixelDist,
  scaleDiffPct,
  scalePass: scaleDiffPct != null ? scaleDiffPct <= 5 : null,
  mlPointCount: shared.mlPointCount,
  lfPointCount: shared.lfPointCount,
  at: new Date().toISOString()
}, null, 2));
console.log('done ->', OUT);
await browser.close();
