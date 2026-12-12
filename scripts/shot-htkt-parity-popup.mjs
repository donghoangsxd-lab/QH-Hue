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
 * Tìm điểm rawDataList gần tâm viewport nhất, ưu tiên type 13-BUS.
 * Trả null nếu không tìm thấy.
 */
async function findLfPoint(page) {
  return page.evaluate(async ({ SIDEBAR, W, H, bb }) => {
    const [{ state }] = await Promise.all([import('/js/state.js')]);
    const list = state.rawDataList || [];
    if (!list.length) return null;
    const vcx = (SIDEBAR + W - 80) / 2;
    const vcy = H / 2;
    let m = window.__leafletMap;
    if (!m) { const me = await import('/js/mapEngine.js'); m = me.map; window.__leafletMap = m; }

    // Lọc điểm trong bbox
    const inBbox = list.filter((p) => {
      const lat = +p.Latitude || +p.lat;
      const lng = +p.Longitude || +p.lng;
      return lat >= bb.south && lat <= bb.north && lng >= bb.west && lng <= bb.east;
    });

    const score = (p) => {
      const lat = +p.Latitude || +p.lat;
      const lng = +p.Longitude || +p.lng;
      let pt = { x: 0, y: 0 };
      try { pt = m?.latLngToContainerPoint([lat, lng]) || pt; } catch { /* */ }
      const dist = (pt.x - vcx) ** 2 + (pt.y - vcy) ** 2;
      // Ưu tiên 13-BUS; điểm ngoài viewport vẫn tính nhưng thêm penalty
      return dist + (p.type === '13-BUS' ? 0 : 1e8);
    };

    // 1. Tìm 13-BUS trong bbox
    const busList = inBbox.filter((p) => p.type === '13-BUS');
    if (busList.length) {
      const best = busList.reduce((a, b) => score(a) < score(b) ? a : b);
      return { type: best.type, lat: +best.Latitude || +best.lat, lng: +best.Longitude || +best.lng, name: best.Ten_CongTrinh || best.name };
    }
    // 2. Bất kỳ điểm trong bbox
    if (inBbox.length) {
      const best = inBbox.reduce((a, b) => score(a) < score(b) ? a : b);
      return { type: best.type, lat: +best.Latitude || +best.lat, lng: +best.Longitude || +best.lng, name: best.Ten_CongTrinh || best.name };
    }
    // 3. 13-BUS gần bbox nhất
    const busFallback = list.filter((p) => p.type === '13-BUS');
    if (busFallback.length) {
      const cx = (bb.west + bb.east) / 2, cy = (bb.south + bb.north) / 2;
      const best = busFallback.reduce((a, b) => {
        const da = (+a.Longitude - cx) ** 2 + (+a.Latitude - cy) ** 2;
        const db = (+b.Longitude - cx) ** 2 + (+b.Latitude - cy) ** 2;
        return da < db ? a : b;
      });
      return { type: best.type, lat: +best.Latitude || +best.lat, lng: +best.Longitude || +best.lng, name: best.Ten_CongTrinh || best.name };
    }
    return null;
  }, { SIDEBAR, W, H, bb: BBOX });
}

/**
 * Mở ML popup: project lat/lng → click tại đó.
 * Nếu không có CN feature tại vị trí đó → fallback onPointClick(lfPoint, map).
 */
async function openMlPopup(page, lfPoint) {
  if (!lfPoint) return;
  const { lat, lng } = lfPoint;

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
    console.warn('  [ML] popup chưa xuất hiện sau click, dùng fallback onPointClick(lfPoint, map)');
    // Fallback: dùng đúng point LF (cùng type, name, BanKinh) → HTML giống hệt LF
    await page.evaluate(async ({ lat, lng, type, name }) => {
      const [{ state }, me] = await Promise.all([import('/js/state.js'), import('/js/mapEngine.js')]);
      const map = window.__maplibreProto?.map;

      // Tìm đúng object từ rawDataList theo lat/lng
      const eps = 0.001;
      let pt = (state.rawDataList || []).find(
        (p) => Math.abs((+p.Latitude || +p.lat) - lat) < eps
             && Math.abs((+p.Longitude || +p.lng) - lng) < eps
      );
      if (!pt) {
        // Tạo point tối giản từ thông tin đã biết
        pt = {
          id: `fallback_${[lng.toFixed(5), lat.toFixed(5)].join('_')}`,
          name, Ten_CongTrinh: name, type,
          lat, lng, Latitude: lat, Longitude: lng,
          status: 'TRUE', TrangThai: 'TRUE',
          BanKinh: 500, Nhom_HaTang: 'C', scenario: 'HT',
        };
      }
      if (typeof me.onPointClick === 'function') me.onPointClick(pt, map);
    }, { lat, lng, type: lfPoint.type, name: lfPoint.name });
    await page.waitForSelector('.maplibregl-popup.maplibre-infra-popup', { timeout: 8000 }).catch(() => {});
  }
  await page.waitForTimeout(1000);
}

/** Mở LF popup: gọi onPointClick trực tiếp với rawDataList point. */
async function openLfPopup(page, lfPoint) {
  if (!lfPoint) return;
  const { lat, lng } = lfPoint;
  await page.evaluate(async ({ lat, lng }) => {
    const [{ state }, me] = await Promise.all([import('/js/state.js'), import('/js/mapEngine.js')]);
    const eps = 0.001;
    let pt = (state.rawDataList || []).find(
      (p) => Math.abs((+p.Latitude || +p.lat) - lat) < eps
           && Math.abs((+p.Longitude || +p.lng) - lng) < eps
    );
    if (!pt && state.rawDataList?.length) {
      // Điểm gần nhất
      pt = state.rawDataList.reduce((a, b) => {
        const da = (+a.Longitude - lng) ** 2 + (+a.Latitude - lat) ** 2;
        const db = (+b.Longitude - lng) ** 2 + (+b.Latitude - lat) ** 2;
        return da < db ? a : b;
      });
    }
    if (pt && typeof me.onPointClick === 'function') me.onPointClick(pt);
  }, { lat, lng });
  await page.waitForTimeout(2500);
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
let shared = { bbox: BBOX, lfPoint: null, mlView: null, lfView: null };

console.log('1/2  ML: fit bbox, click checkbox, chụp...');
{
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'commit', timeout: 180000 });
  await waitReady(page, 'maplibre');
  await prep(page);
  await openAxisC(page, 'maplibre');
  await fitBbox(page, 'maplibre');

  // Log view sau idle
  shared.mlView = await getView(page, 'maplibre');
  console.log('  [ML] view:', JSON.stringify(shared.mlView));

  // Tìm LF point từ rawDataList (ML engine cũng có state.rawDataList)
  if (!shared.lfPoint) {
    // Thử lấy từ ML page trước
    shared.lfPoint = await findLfPoint(page);
    if (shared.lfPoint) {
      console.log('  LF point (từ ML page):', JSON.stringify(shared.lfPoint));
    }
  }

  if (shared.lfPoint) {
    await openMlPopup(page, shared.lfPoint);
  } else {
    console.warn('  [ML] Không tìm thấy rawDataList point, bỏ popup step');
  }

  await page.screenshot({ path: path.join(OUT, 'maplibre-c-gt.png') });
  await cropPopup(page, path.join(OUT, 'maplibre-c-popup-crop.png'));
  await page.close();
}

console.log('2/2  LF: same bbox + popup...');
{
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto(`${BASE}/?engine=leaflet&intro=0`, { waitUntil: 'commit', timeout: 180000 });
  await waitReady(page, 'leaflet');
  await prep(page);
  await openAxisC(page, 'leaflet');
  await fitBbox(page, 'leaflet');

  shared.lfView = await getView(page, 'leaflet');
  console.log('  [LF] view:', JSON.stringify(shared.lfView));

  // Tìm LF point từ LF page (rawDataList có thể khác ML page)
  const lfPointFromLf = await findLfPoint(page);
  if (lfPointFromLf) shared.lfPoint = lfPointFromLf;
  console.log('  LF point (từ LF page):', JSON.stringify(shared.lfPoint));

  if (shared.lfPoint) {
    await openLfPopup(page, shared.lfPoint);
  }

  await page.screenshot({ path: path.join(OUT, 'leaflet-c-gt.png') });
  await cropPopup(page, path.join(OUT, 'leaflet-c-popup-crop.png'));
  await page.close();
}

fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({
  base: BASE, bbox: BBOX,
  lfPoint: shared.lfPoint,
  mlView: shared.mlView,
  lfView: shared.lfView,
  at: new Date().toISOString()
}, null, 2));
console.log('done ->', OUT);
await browser.close();
