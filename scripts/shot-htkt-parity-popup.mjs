#!/usr/bin/env node
/**
 * Cặp LF/ML trục C: satellite, cùng bbox + padding, cùng checkbox (giao-thong), cùng popup HTML.
 * node scripts/shot-htkt-parity-popup.mjs --base=https://...workers.dev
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

/** Bbox trung tâm Huế — cùng giá trị cho cả hai engine */
const BBOX = { west: 107.545, south: 16.448, east: 107.645, north: 16.510 };
const PAD_ML = { top: 60, bottom: 60, left: 320, right: 80 };
const PAD_LF_TL = [320, 60];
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

/** Ẩn UI toast/progress, đóng intro. */
async function prep(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.querySelectorAll('.toast, #dataLoadNotice, #loadProgress, #debugBar, #qhShellOffer').forEach((el) => {
      el.hidden = true; el.style.display = 'none';
    });
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
}

/** Chờ idle MapLibre hoặc timeout */
async function waitIdle(page, ms = 15000) {
  await page.evaluate((timeout) => new Promise((resolve) => {
    const map = window.__maplibreProto?.map;
    if (!map) return resolve();
    const t = setTimeout(resolve, timeout);
    map.once('idle', () => { clearTimeout(t); resolve(); });
  }), ms).catch(() => {});
}

/** Chờ CN PMTiles bắt đầu render */
async function waitCnReady(page, ms = 25000) {
  await page.evaluate((timeout) => new Promise((resolve) => {
    if (window.__maplibreInfra?.getCnLayers?.()?.length) { resolve(); return; }
    const t = setTimeout(resolve, timeout);
    document.addEventListener('maplibre-infra:cn-ready', () => { clearTimeout(t); resolve(); }, { once: true });
  }), ms).catch(() => {});
}

/**
 * Mở trục C (hatang), tick checkbox giao-thong rồi để syncCnFromCheckboxes xử lý.
 * Không tự gọi setLayoutProperty — tuân thủ đúng checkbox binding.
 */
async function axisC(page, engine) {
  // Mở trục hatang
  for (let attempt = 0; attempt < 5; attempt++) {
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
    await page.evaluate(async () => {
      await window.__maplibreAxes?.syncAxisLayers?.('hatang');
      window.__maplibreAxes?.applyHtktPointFilter?.();
    });
    await waitCnReady(page, 25000);
    await waitIdle(page, 10000);

    // Bật CN giao-thong qua infra API chính thức (setLayerVisible) —
    // dùng đúng channel, không gọi setLayoutProperty trực tiếp.
    const cnOn = await page.evaluate(async () => {
      const api = window.__maplibreInfra;
      if (!api) return { ok: false, reason: 'no __maplibreInfra' };
      const ready = api.getCnLayers?.() || [];
      if (!ready.includes('cn_giao_thong')) {
        // Thử import và bật trực tiếp
        const { syncCnFromCheckboxes } = await import('/js/maplibre/axisLayers.js').catch(() => ({}));
        if (typeof syncCnFromCheckboxes === 'function') {
          // Giả lập checkbox: tạm thêm checkbox ảo vào DOM rồi sync
          let tempCb = document.getElementById('__shot-cb-giao-thong');
          if (!tempCb) {
            tempCb = document.createElement('input');
            tempCb.type = 'checkbox'; tempCb.checked = true;
            tempCb.setAttribute('data-htkt-sector', 'giao-thong');
            tempCb.id = '__shot-cb-giao-thong';
            document.getElementById('layerMain')?.appendChild(tempCb);
          } else { tempCb.checked = true; }
          syncCnFromCheckboxes();
          return { ok: true, via: 'syncCnFromCheckboxes with temp checkbox' };
        }
        return { ok: false, reason: `cn_giao_thong not in ready: ${ready.join(',')}` };
      }
      api.setLayerVisible('cn_giao_thong', true);
      return { ok: true, via: 'setLayerVisible cn_giao_thong', ready };
    });
    console.log(`  [maplibre] CN giao-thong enabled:`, JSON.stringify(cnOn));
    await waitIdle(page, 8000);
    await page.waitForTimeout(500);
  } else {
    await page.evaluate(async () => {
      const me = await import('/js/mapEngine.js');
      window.__leafletMap = me.map;
    });
    await page.waitForTimeout(1500);
  }
}

/** Fit về bbox cùng padding — phải gọi SAU khi axis đã bật để ghi đè view axis C. */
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

/** Tìm CN PMTiles feature gần tâm viewport nhất (ML engine). */
async function pickMlCenterPoint(page) {
  return page.evaluate(async ({ SIDEBAR, W, H }) => {
    const map = window.__maplibreProto?.map;
    if (!map) return null;
    const vcx = (SIDEBAR + W - 80) / 2;
    const vcy = H / 2;
    const layerIds = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => (id === 'infra-ht-circle' || id === 'infra-ht-pending' || /^infra-cn-.+-circle$/.test(id))
        && map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
    console.log('[shot-ml] circle layers visible:', layerIds.join(', ') || 'none');
    if (!layerIds.length) return { err: 'no visible layers' };

    let feats = map.queryRenderedFeatures(
      [[SIDEBAR, 50], [W - 60, H - 50]], { layers: layerIds }
    ) || [];
    if (!feats.length) return { err: 'no features', layerCount: layerIds.length };

    let best = feats[0], bestD = Infinity;
    feats.forEach((f) => {
      if (!f.geometry?.coordinates) return;
      const p = map.project(f.geometry.coordinates);
      const d = (p.x - vcx) ** 2 + (p.y - vcy) ** 2;
      if (d < bestD) { bestD = d; best = f; }
    });
    const c = best.geometry?.coordinates;
    if (!c) return { err: 'no geometry' };
    const sc = map.project(c);
    return { lng: c[0], lat: c[1], sx: sc.x, sy: sc.y, layerId: best.layer?.id || '', props: best.properties || {} };
  }, { SIDEBAR, W, H });
}

/**
 * Mở ML popup: click tại tọa độ màn hình của feature.
 * Sau khi fix index.js, onInfraClick sẽ gọi onPointClick → popup nền tối chuẩn.
 */
async function openMlPopup(page, hit) {
  const { lng, lat, sx, sy } = hit;

  // Thử click thực — kích hoạt onInfraClick → onPointClick (sau khi sửa code)
  await page.evaluate(async ({ lng, lat, sx, sy }) => {
    // Tạm đóng popup cũ nếu có
    const { closeInfraPointPopup } = await import('/js/maplibre/infraPointPopup.js').catch(() => ({ closeInfraPointPopup: () => {} }));
    closeInfraPointPopup?.();

    // Dùng dispatchEvent trên canvas MapLibre thay vì gọi internal API
    const canvas = document.querySelector('.maplibregl-canvas');
    if (canvas && Number.isFinite(sx) && Number.isFinite(sy)) {
      ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((type) => {
        canvas.dispatchEvent(new MouseEvent(type, {
          bubbles: true, cancelable: true, clientX: sx, clientY: sy
        }));
      });
    }
  }, { lng, lat, sx: sx ?? 0, sy: sy ?? 0 });

  // Đợi popup xuất hiện
  const appeared = await page.waitForSelector(
    '.maplibregl-popup.maplibre-infra-popup, .maplibregl-popup.infra-popup',
    { timeout: 6000 }
  ).then(() => true).catch(() => false);

  if (!appeared) {
    // Fallback: gọi onPointClick trực tiếp với adapted point từ feature
    console.warn('  [ML] popup không xuất hiện qua click, dùng fallback onPointClick');
    await page.evaluate(async ({ lng, lat, props, layerId }) => {
      const cnKey = layerId.replace(/^infra-cn-/, '').replace(/-circle$/, '');
      const CN_KEY_TO_TYPE = {
        cn_giao_thong: '15-GT', cn_cap_nuoc: '16-CN', cn_cap_dien: '17-CD',
        cn_san_nen_thoat_mua: '18-SM', cn_thoat_nuoc_thai: '19-XL',
        cn_chat_thai_ran_nghia_trang: '20-CTR', cn_thong_tin_lien_lac: '21-TT',
      };
      const type = CN_KEY_TO_TYPE[cnKey] || '15-GT';
      const pName = props?.tencongtrinh || props?.tendoituong || props?.tenduong || props?.ten || props?.name || 'Công trình hạ tầng';
      const pt = {
        id: `cn_${cnKey}_${[lng.toFixed(5), lat.toFixed(5)].join('_')}`,
        name: pName, Ten_CongTrinh: pName, type,
        lat, lng, status: 'TRUE', TrangThai: 'TRUE',
        Ten_XaPhuong: props?.xa || props?.phuong || '',
        QuyMo_HT: props?.loai || '', QuyMo_QH: '', BanKinh: 0,
        Nhom_HaTang: 'C', scenario: 'HT',
      };
      const { onPointClick } = await import('/js/mapEngine.js');
      if (typeof onPointClick === 'function') onPointClick(pt);
    }, { lng, lat, props: hit.props || {}, layerId: hit.layerId || '' });
    await page.waitForSelector('.maplibregl-popup.maplibre-infra-popup', { timeout: 8000 }).catch(() => {});
  }
  await page.waitForTimeout(800);
}

/** Mở LF popup: tìm rawDataList point gần tâm viewport, gọi onPointClick. */
async function openLfPopup(page, lng, lat) {
  await page.evaluate(async ({ lng, lat, SIDEBAR, W, H }) => {
    let m = window.__leafletMap;
    if (!m) { const me = await import('/js/mapEngine.js'); m = me.map; window.__leafletMap = m; }
    if (!m) return;
    const [{ state }, me2] = await Promise.all([import('/js/state.js'), import('/js/mapEngine.js')]);
    const bnds = m.getBounds();
    const vcx = (SIDEBAR + W - 80) / 2, vcy = H / 2;

    // Tìm điểm nằm trong viewport gần tâm nhất
    let bst = null, bstD = Infinity;
    (state.rawDataList || []).forEach((p) => {
      const pLat = +p.Latitude || +p.lat;
      const pLng = +p.Longitude || +p.lng;
      if (!pLat || !pLng) return;
      if (!bnds.contains([pLat, pLng])) return;
      const pt = m.latLngToContainerPoint([pLat, pLng]);
      if (pt.x < SIDEBAR + 20 || pt.x > W - 80 || pt.y < 50 || pt.y > H - 50) return;
      const d = (pt.x - vcx) ** 2 + (pt.y - vcy) ** 2;
      if (d < bstD) { bstD = d; bst = p; }
    });

    if (!bst && state.rawDataList?.length) {
      // Fallback: điểm gần tọa độ nhất
      let nearD = Infinity;
      state.rawDataList.forEach((p) => {
        const d = (+p.Longitude - lng) ** 2 + (+p.Latitude - lat) ** 2;
        if (d < nearD) { nearD = d; bst = p; }
      });
    }
    if (bst && typeof me2.onPointClick === 'function') me2.onPointClick(bst);
  }, { lng, lat, SIDEBAR, W, H });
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

// ---- MAIN ----
let shared = { bbox: BBOX, click: null };

console.log('1/2  ML: fit bbox, pick popup point, chụp...');
{
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'commit', timeout: 180000 });
  await waitReady(page, 'maplibre');
  await prep(page);
  await axisC(page, 'maplibre');
  await fitBbox(page, 'maplibre');

  const hit = await pickMlCenterPoint(page);
  console.log('  ML center hit:', hit?.lng ? `(${hit.lng.toFixed(4)},${hit.lat.toFixed(4)}) ${hit.layerId}` : JSON.stringify(hit));

  if (hit?.lng) {
    shared.click = { lng: hit.lng, lat: hit.lat };
    await openMlPopup(page, hit);
  }
  await page.screenshot({ path: path.join(OUT, 'maplibre-c-gt.png') });
  const cropP = path.join(OUT, 'maplibre-c-popup-crop.png');
  await cropPopup(page, cropP);
  await page.close();
}

console.log('2/2  LF: same bbox + popup...');
{
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto(`${BASE}/?engine=leaflet&intro=0`, { waitUntil: 'commit', timeout: 180000 });
  await waitReady(page, 'leaflet');
  await prep(page);
  await axisC(page, 'leaflet');
  await fitBbox(page, 'leaflet');

  const click = shared.click;
  if (click) {
    await openLfPopup(page, click.lng, click.lat);
  }
  await page.screenshot({ path: path.join(OUT, 'leaflet-c-gt.png') });
  await cropPopup(page, path.join(OUT, 'leaflet-c-popup-crop.png'));
  await page.close();
}

fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({
  base: BASE, bbox: BBOX, click: shared.click, at: new Date().toISOString()
}, null, 2));
console.log('done ->', OUT);
await browser.close();
