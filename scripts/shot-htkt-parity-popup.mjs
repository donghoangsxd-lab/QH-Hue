#!/usr/bin/env node
/**
 * Cặp LF/ML trục C: satellite, cùng bbox, tắt QHC raster + CN line, cùng popup.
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
const SIDEBAR = 320;   // panel trái ~300 + margin
const CHROME_T = 60;   // thanh header phía trên
const CHROME_B = 40;   // thanh dưới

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

/** ---- helpers ---- */
async function prep(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.querySelectorAll('.toast, #dataLoadNotice, #loadProgress, #debugBar, #qhShellOffer').forEach((el) => {
      el.hidden = true; el.style.display = 'none';
    });
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
}

/** Chuyển basemap LF + ML về Google satellite. */
async function setSatellite(page) {
  await page.evaluate(() => {
    const sel = document.getElementById('basemapSelect');
    if (sel && sel.value !== 'google') {
      sel.value = 'google';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    // Tắt QHC raster overlay (nền màu quy hoạch) trên cả hai engine
    document.querySelectorAll('[id^="chk_qhcRaster"]').forEach((el) => {
      if (el.checked) { el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); }
    });
    // MapLibre: ẩn slot QHC nếu có
    try {
      const map = window.__maplibreProto?.map;
      if (map) {
        ['qhcRasterSlot25Ht', 'qhcRasterSlot25Qh', 'qhcRasterSlot10Ht', 'qhcRasterSlot10Qh'].forEach((sid) => {
          const el = document.getElementById(sid);
          if (el) el.style.opacity = '0';
        });
      }
    } catch { /* */ }
  });
  await page.waitForTimeout(400);
}

/** Mở trục C, bật điểm công trình, sector giao-thong; tắt CN line layers trên ML. */
async function axisC(page, engine) {
  // Mở trục hatang
  for (let i = 0; i < 4; i++) {
    const on = await page.evaluate(() => document.getElementById('layerMain')?.dataset?.active === 'hatang');
    if (on) break;
    await page.locator('#axisDock [data-axis-dock="hatang"]').click({ force: true }).catch(() => {});
    await page.waitForTimeout(300);
    if (!on) {
      await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
      await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="hatang"]').click({ force: true }).catch(() => {});
      await page.waitForTimeout(400);
    }
  }
  // Sector giao-thong + chỉ bật loại điểm
  await page.evaluate(async () => {
    try {
      const { setBrowseState } = await import('/js/facetStore.js');
      setBrowseState({ axis: 'hatang', sector: 'giao-thong', level: 'hien-trang' });
    } catch { /* */ }
    document.querySelector('[data-cn-sector-pick="giao-thong"], [data-nganh="giao-thong"]')?.click();
  });
  await page.waitForTimeout(500);

  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      await window.__maplibreAxes?.syncAxisLayers?.('hatang');
      window.__maplibreAxes?.applyHtktPointFilter?.();
    });
    // Tắt CN line layers để so sánh ngang bằng với LF (LF không có CN PMTiles line)
    await page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      (map.getStyle()?.layers || []).forEach((l) => {
        if (/^infra-cn-.+-(line|fill|bg)$/.test(l.id) || l.id === 'infra-cn-cn_giao_thong-line') {
          try { map.setLayoutProperty(l.id, 'visibility', 'none'); } catch { /* */ }
        }
      });
    });
    await page.waitForTimeout(1500);
  } else {
    await page.evaluate(async () => {
      const me = await import('/js/mapEngine.js');
      window.__leafletMap = me.map;
    });
    await page.waitForTimeout(1500);
  }
  // Đảm bảo đang xem satellite
  await setSatellite(page);
}

/** Chờ idle MapLibre hoặc 15s */
async function waitIdle(page, ms = 15000) {
  await page.evaluate((timeout) => new Promise((resolve) => {
    const map = window.__maplibreProto?.map;
    if (!map) return resolve();
    const t = setTimeout(resolve, timeout);
    map.once('idle', () => { clearTimeout(t); resolve(); });
  }), ms).catch(() => {});
}

/** Khung bbox Huế trung tâm. */
const BBOX = { west: 107.555, south: 16.455, east: 107.635, north: 16.495 };

async function fitBbox(page, engine) {
  await page.evaluate(async ({ eng, bb }) => {
    if (eng === 'maplibre') {
      window.__maplibreProto?.map?.fitBounds([[bb.west, bb.south], [bb.east, bb.north]], { padding: { top: 60, bottom: 60, left: 320, right: 80 }, animate: false, duration: 0 });
      return;
    }
    let m = window.__leafletMap;
    if (!m) { const me = await import('/js/mapEngine.js'); m = me.map; window.__leafletMap = m; }
    m.fitBounds([[bb.south, bb.west], [bb.north, bb.east]], { paddingTopLeft: [320, 60], paddingBottomRight: [80, 60], animate: false });
  }, { eng: engine, bb: BBOX });
  await page.waitForTimeout(engine === 'maplibre' ? 3000 : 2000);
  if (engine === 'maplibre') await waitIdle(page, 10000);
}

/** Tìm điểm ở giữa vùng bản đồ (tránh sidebar 300px + chrome) */
async function pickCenterPoint(page, engine) {
  const cx = (SIDEBAR + (W - 80)) / 2;   // tâm vùng bản đồ theo pixel
  const cy = (CHROME_T + (H - CHROME_B)) / 2;
  const halfW = Math.min(cx - SIDEBAR, (W - 80) - cx) * 0.4;
  const halfH = Math.min(cy - CHROME_T, (H - CHROME_B) - cy) * 0.4;
  const box = [[cx - halfW, cy - halfH], [cx + halfW, cy + halfH]];

  if (engine === 'maplibre') {
    return page.evaluate(({ box, SIDEBAR, W, H }) => {
      const map = window.__maplibreProto?.map;
      if (!map) return null;
      const layerIds = (map.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) => (id === 'infra-ht-circle' || id === 'infra-ht-pending' || /^infra-cn-.+-circle$/.test(id)) && map.getLayer(id));
      const feats = map.queryRenderedFeatures(box, { layers: layerIds }) || [];
      if (!feats.length) {
        // Fallback: toàn vùng map (bỏ sidebar)
        const feats2 = map.queryRenderedFeatures([[SIDEBAR, 50], [W - 60, H - 50]], { layers: layerIds }) || [];
        if (!feats2.length) return null;
        // chọn feature gần tâm nhất
        const vcx = (SIDEBAR + W - 60) / 2, vcy = H / 2;
        let best = null, bestD = 1e9;
        feats2.forEach((f) => {
          if (!f.geometry?.coordinates) return;
          const p = map.project(f.geometry.coordinates);
          const d = (p.x - vcx) ** 2 + (p.y - vcy) ** 2;
          if (d < bestD) { bestD = d; best = f; }
        });
        if (!best) return null;
        const c = best.geometry.coordinates;
        return { lng: c[0], lat: c[1], layerId: best.layer.id, props: best.properties || {} };
      }
      const mid = feats[Math.floor(feats.length / 2)];
      const c = mid.geometry.coordinates;
      return { lng: c[0], lat: c[1], layerId: mid.layer.id, props: mid.properties || {} };
    }, { box, SIDEBAR, W, H });
  } else {
    return page.evaluate(async ({ SIDEBAR, W, H, CHROME_T, CHROME_B }) => {
      let m = window.__leafletMap;
      if (!m) { const me = await import('/js/mapEngine.js'); m = me.map; window.__leafletMap = m; }
      if (!m) return null;
      const vcx = (SIDEBAR + W - 80) / 2;
      const vcy = (CHROME_T + H - CHROME_B) / 2;
      let best = null, bestD = 1e9;
      m.eachLayer((ly) => {
        const ll = ly.getLatLng?.();
        if (!ll) return;
        const pt = m.latLngToContainerPoint(ll);
        if (pt.x < SIDEBAR + 20 || pt.x > W - 80 || pt.y < CHROME_T || pt.y > H - CHROME_B) return;
        const d = (pt.x - vcx) ** 2 + (pt.y - vcy) ** 2;
        if (d < bestD) { bestD = d; best = { lng: ll.lng, lat: ll.lat }; }
      });
      if (!best) {
        // Fallback: state.rawDataList lọc theo bounds
        try {
          const { state } = await import('/js/state.js');
          const bnds = m.getBounds();
          const pts = (state.rawDataList || []).filter((p) => p.Longitude && p.Latitude
            && bnds.contains([p.Latitude, p.Longitude]));
          if (!pts.length) return null;
          pts.forEach((p) => {
            const pt = m.latLngToContainerPoint([p.Latitude, p.Longitude]);
            if (pt.x < SIDEBAR + 20 || pt.x > W - 80 || pt.y < CHROME_T || pt.y > H - CHROME_B) return;
            const d = (pt.x - vcx) ** 2 + (pt.y - vcy) ** 2;
            if (d < bestD) { bestD = d; best = { lng: p.Longitude, lat: p.Latitude, id: p.id }; }
          });
        } catch { /* */ }
      }
      return best;
    }, { SIDEBAR, W, H, CHROME_T, CHROME_B });
  }
}

/** Mở ML popup tại điểm. */
async function openMlPopup(page, hit) {
  const { lng, lat, layerId, props } = hit;
  const opened = await page.evaluate(async ({ lng, lat, layerId, props }) => {
    const map = window.__maplibreProto?.map;
    if (!map) return false;
    const lngLat = { lng, lat };
    if (/^infra-cn-.+-circle$/.test(layerId)) {
      const m = await import('/js/maplibre/infraPointPopup.js');
      m.openCnFeaturePopup(props || {}, lngLat);
      return true;
    }
    if (props?.id) {
      const [{ state }, me] = await Promise.all([import('/js/state.js'), import('/js/mapEngine.js')]);
      const list = [...(state.rawDataList || []), ...(state.planDataList || [])];
      const pt = list.find((x) => x.id === props.id || x.ID_DoiTuong === props.id);
      if (pt && me.onPointClick) { me.onPointClick(pt); return true; }
    }
    // Fallback: trực tiếp openInfraPointPopup với nội dung giả
    const m2 = await import('/js/maplibre/infraPointPopup.js');
    const name = props?.tencongtrinh || props?.tendoituong || props?.tenduong || props?.ten || props?.name || 'Công trình đô thị';
    const html = `<div class="pp land-popup htkt-cn-popup"><div class="pp-title lp-head"><div class="lp-head-main"><div class="lp-title-row"><span class="lp-title">${name}</span></div></div></div><div class="lp-meta lp-info"></div></div>`;
    m2.openInfraPointPopup(html, lng, lat);
    return true;
  }, { lng, lat, layerId, props });
  if (!opened) {
    const pt = await page.evaluate(({ lng, lat }) => {
      const map = window.__maplibreProto?.map;
      return map?.project([lng, lat]);
    }, { lng, lat });
    if (pt) await page.mouse.click(pt.x, pt.y);
  }
  await page.waitForSelector(
    '.maplibregl-popup.maplibre-infra-popup, .maplibregl-popup.infra-popup',
    { timeout: 15000 }
  ).catch(() => {});
  await page.waitForTimeout(1000);
}

/** Mở LF popup tại điểm. */
async function openLfPopup(page, lng, lat) {
  await page.evaluate(async ({ lng, lat }) => {
    let m = window.__leafletMap;
    if (!m) { const me = await import('/js/mapEngine.js'); m = me.map; window.__leafletMap = m; }
    if (!m) return;
    // Tìm Leaflet layer gần nhất (marker / circle / divIcon)
    let best = null, bestD = 1e9;
    m.eachLayer((ly) => {
      const ll = ly.getLatLng?.();
      if (!ll) return;
      const d = (ll.lng - lng) ** 2 + (ll.lat - lat) ** 2;
      if (d < bestD) { bestD = d; best = ly; }
    });
    if (best) { best.fire('click'); return; }
    // Fallback: state.rawDataList
    try {
      const [{ state }, me2] = await Promise.all([import('/js/state.js'), import('/js/mapEngine.js')]);
      const list = state.rawDataList || [];
      let bestP = null, bestDP = 1e9;
      list.forEach((p) => {
        const d = (p.Longitude - lng) ** 2 + (p.Latitude - lat) ** 2;
        if (d < bestDP) { bestDP = d; bestP = p; }
      });
      if (bestP && me2.onPointClick) me2.onPointClick(bestP);
    } catch { /* */ }
  }, { lng, lat });
  await page.waitForTimeout(2500);
}

/** Crop vùng popup. */
async function cropPopup(page, outPath) {
  await page.waitForTimeout(500);
  const box = await page.evaluate(() => {
    const pop = document.querySelector('.maplibregl-popup.maplibre-infra-popup')
      || document.querySelector('.maplibregl-popup.infra-popup')
      || document.querySelector('.leaflet-popup.infra-popup')
      || document.querySelector('.leaflet-popup');
    if (!pop) return null;
    const r = pop.getBoundingClientRect();
    if (!(r.width > 10 && r.height > 10)) return null;
    return { x: Math.max(0, r.x - 12), y: Math.max(0, r.y - 12), width: r.width + 24, height: r.height + 24 };
  });
  if (!box) { console.warn('cropPopup: popup not found'); return false; }
  await page.screenshot({ path: outPath, clip: box });
  return true;
}

/** Chờ dữ liệu infra sẵn. */
async function waitInfra(page, engine) {
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreAxes, null, { timeout: 120000 });
    return;
  }
  await page.waitForFunction(() => !!window.L && !!document.querySelector('.leaflet-container'), null, { timeout: 120000 });
}

// ---- MAIN ----
let shared = { bbox: BBOX, click: null };

console.log('1/3  ML: fit bbox, pick popup point...');
{
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'commit', timeout: 180000 });
  await waitInfra(page, 'maplibre');
  await prep(page);
  await axisC(page, 'maplibre');
  await fitBbox(page, 'maplibre');
  const hit = await pickCenterPoint(page, 'maplibre');
  console.log('  ML center hit:', hit ? `(${hit.lng.toFixed(4)}, ${hit.lat.toFixed(4)}) ${hit.layerId}` : 'none');
  if (hit) {
    shared.click = { lng: hit.lng, lat: hit.lat };
    await openMlPopup(page, hit);
  }
  await page.screenshot({ path: path.join(OUT, 'maplibre-c-gt.png') });
  await page.screenshot({ path: path.join(OUT, 'maplibre-c-north.png') });
  const cropP = path.join(OUT, 'maplibre-c-popup-crop.png');
  if (await cropPopup(page, cropP)) fs.copyFileSync(cropP, path.join(OUT, 'maplibre-c-popup.png'));
  await page.close();
}

console.log('2/3  LF: same bbox + popup...');
{
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto(`${BASE}/?engine=leaflet&intro=0`, { waitUntil: 'commit', timeout: 180000 });
  await waitInfra(page, 'leaflet');
  await prep(page);
  await axisC(page, 'leaflet');
  await fitBbox(page, 'leaflet');
  if (shared.click) {
    await openLfPopup(page, shared.click.lng, shared.click.lat);
  } else {
    const hit = await pickCenterPoint(page, 'leaflet');
    if (hit) await openLfPopup(page, hit.lng, hit.lat);
  }
  await page.screenshot({ path: path.join(OUT, 'leaflet-c-gt.png') });
  await page.screenshot({ path: path.join(OUT, 'leaflet-c-north.png') });
  await cropPopup(page, path.join(OUT, 'leaflet-c-popup-crop.png'));
  await page.close();
}

console.log('3/3  ML crop ảnh thành phố (không popup)...');
{
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'commit', timeout: 180000 });
  await waitInfra(page, 'maplibre');
  await prep(page);
  await axisC(page, 'maplibre');
  await fitBbox(page, 'maplibre');
  await page.screenshot({ path: path.join(OUT, 'maplibre-c-city.png') });
  await page.close();
}

fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({
  base: BASE, bbox: BBOX, click: shared.click, at: new Date().toISOString()
}, null, 2));
console.log('done ->', OUT);
await browser.close();
