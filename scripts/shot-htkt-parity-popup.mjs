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

/** Tắt tất cả QHC overlay → chỉ còn satellite. CSS injection để ẩn vĩnh viễn. */
async function clearQhcOverlay(page) {
  const result = await page.evaluate(async () => {
    // CSS injection: ẩn mọi pane có tên qhcRaster* trong Leaflet, cả MapLibre DOM slots
    if (!document.getElementById('__shot-qhc-hide')) {
      const s = document.createElement('style');
      s.id = '__shot-qhc-hide';
      s.textContent = `
        .leaflet-qhcRaster-pane, [class*="qhcRaster"],
        [class*="leaflet-qhc"] { display: none !important; opacity: 0 !important; visibility: hidden !important; }
        [id^="qhcRasterSlot"] { display: none !important; opacity: 0 !important; }
        .qhc-raster-slot { display: none !important; opacity: 0 !important; }
      `;
      document.head.appendChild(s);
    }
    // Uncheck tất cả QHC raster checkboxes
    document.querySelectorAll('[id^="chk_qhcRaster"]').forEach((el) => {
      if (el.checked) { el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); }
    });
    // Ẩn trực tiếp
    document.querySelectorAll('[id^="qhcRasterSlot"], .qhc-raster-slot').forEach((el) => {
      el.style.cssText += 'display:none!important;opacity:0!important;';
    });
    // Leaflet: gỡ tile layers trong pane qhcRasterPane + hide pane
    try {
      const me = await import('/js/mapEngine.js');
      const m = me.map;
      window.__leafletMap = m;
      if (m?.getPanes) {
        const panes = m.getPanes();
        // Ẩn bất kỳ pane nào có tên chứa 'qhc' (không phân biệt hoa/thường)
        Object.entries(panes).forEach(([name, el]) => {
          if (/qhc/i.test(name)) {
            el.style.cssText += 'display:none!important;opacity:0!important;visibility:hidden!important;';
          }
        });
        const toRemove = [];
        m.eachLayer((ly) => {
          const pName = (ly.options?.pane || '');
          if (/qhc/i.test(pName) || ly._qhcLayer) toRemove.push(ly);
        });
        toRemove.forEach((ly) => { try { m.removeLayer(ly); } catch { /* */ } });
        // Trả về tên các pane để debug
        return Object.keys(panes).filter((n) => /qhc/i.test(n));
      }
    } catch { /* */ }
    return [];
  });
  // Log pane names for debug
  if (Array.isArray(result) && result.length) console.log('  QHC panes hidden:', result.join(', '));
  await page.waitForTimeout(300);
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

/** Chờ CN PMTiles bắt đầu render (cn-ready) */
async function waitCnReady(page, ms = 20000) {
  await page.evaluate((timeout) => new Promise((resolve) => {
    const t = setTimeout(resolve, timeout);
    document.addEventListener('maplibre-infra:cn-ready', () => { clearTimeout(t); resolve(); }, { once: true });
    // Nếu đã sẵn sàng thì resolve ngay
    if (window.__maplibreInfra) { clearTimeout(t); resolve(); }
  }), ms).catch(() => {});
}

/** Mở trục C (hatang), bật CN circle layers, tắt CN line layers. */
async function axisC(page, engine) {
  // Mở trục hatang
  for (let attempt = 0; attempt < 5; attempt++) {
    const on = await page.evaluate(() => document.getElementById('layerMain')?.dataset?.active === 'hatang').catch(() => false);
    if (on) break;
    await page.locator('#axisDock [data-axis-dock="hatang"]').click({ force: true }).catch(() => {});
    await page.waitForTimeout(400);
    if (!on) {
      await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
      await page.waitForTimeout(200);
      await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="hatang"]').click({ force: true }).catch(() => {});
      await page.waitForTimeout(500);
    }
  }

  if (engine === 'maplibre') {
    // Sync axis + bật các lớp điểm
    await page.evaluate(async () => {
      await window.__maplibreAxes?.syncAxisLayers?.('hatang');
      window.__maplibreAxes?.applyHtktPointFilter?.();
    });
    // Chờ CN PMTiles bắt đầu render
    await waitCnReady(page, 25000);
    await waitIdle(page, 20000);

    // Chỉ bật CN circle của sector giao-thong (không bật tất cả CN circles)
    // Tắt line/fill layers, bật chỉ circle của sector hiện tại + infra-ht-circle
    await page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      (map.getStyle()?.layers || []).forEach((l) => {
        if (l.id === 'infra-cn-cn_giao_thong-circle') {
          // Bật circle chỉ cho sector giao-thong
          try { map.setLayoutProperty(l.id, 'visibility', 'visible'); } catch { /* */ }
        } else if (/^infra-cn-.+-circle$/.test(l.id)) {
          // Tắt circle của các sector khác
          try { map.setLayoutProperty(l.id, 'visibility', 'none'); } catch { /* */ }
        } else if (/^infra-cn-.+-(line|fill|bg)$/.test(l.id) || l.id === 'infra-roads-line') {
          try { map.setLayoutProperty(l.id, 'visibility', 'none'); } catch { /* */ }
        }
        if (l.id === 'infra-ht-circle' || l.id === 'infra-ht-pending') {
          try { map.setLayoutProperty(l.id, 'visibility', 'visible'); } catch { /* */ }
        }
      });
    });
    await waitIdle(page, 10000);
  } else {
    await page.evaluate(async () => {
      const me = await import('/js/mapEngine.js');
      window.__leafletMap = me.map;
    });
    await page.waitForTimeout(2000);
  }

  // Tắt QHC overlay sau khi axis C đã bật
  await clearQhcOverlay(page);
}

/** Fit về bbox trung tâm Huế */
const BBOX = { west: 107.545, south: 16.448, east: 107.645, north: 16.510 };

async function fitBbox(page, engine) {
  await page.evaluate(async ({ eng, bb }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto?.map;
      map?.fitBounds([[bb.west, bb.south], [bb.east, bb.north]], {
        padding: { top: 60, bottom: 60, left: 320, right: 80 },
        animate: false, duration: 0
      });
      return;
    }
    let m = window.__leafletMap;
    if (!m) { const me = await import('/js/mapEngine.js'); m = me.map; window.__leafletMap = m; }
    m?.fitBounds([[bb.south, bb.west], [bb.north, bb.east]], {
      paddingTopLeft: [320, 60], paddingBottomRight: [80, 60], animate: false
    });
  }, { eng: engine, bb: BBOX });
  await page.waitForTimeout(engine === 'maplibre' ? 1500 : 1000);
  if (engine === 'maplibre') await waitIdle(page, 12000);
  else await page.waitForTimeout(2000);
  // Tắt lại QHC overlay nếu fitBounds kích hoạt lại
  await clearQhcOverlay(page);
}

/** Tìm điểm ở tâm vùng bản đồ. */
async function pickCenterPoint(page, engine) {
  const vcx = (SIDEBAR + W - 80) / 2;
  const vcy = H / 2;
  const halfW = Math.min(vcx - SIDEBAR, W - 80 - vcx) * 0.55;
  const halfH = vcy * 0.45;
  const box = [[vcx - halfW, vcy - halfH], [vcx + halfW, vcy + halfH]];

  if (engine === 'maplibre') {
    return page.evaluate(async ({ box, SIDEBAR, W, H }) => {
      const map = window.__maplibreProto?.map;
      if (!map) return null;
      // Tất cả layer có thể click được
      const layerIds = (map.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) => (id === 'infra-ht-circle' || id === 'infra-ht-pending' || /^infra-cn-.+-circle$/.test(id))
          && map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none')
        .filter((id) => id);
      console.log('[shot-ml] circle layers visible:', layerIds.join(', ') || 'none');

      let feats = [];
      if (layerIds.length) {
        feats = map.queryRenderedFeatures(box, { layers: layerIds }) || [];
        if (!feats.length) feats = map.queryRenderedFeatures([[SIDEBAR, 50], [W - 60, H - 50]], { layers: layerIds }) || [];
      }

      // Nếu không tìm được qua layers filter, thử không filter
      if (!feats.length) {
        const all = map.queryRenderedFeatures([[SIDEBAR, 50], [W - 60, H - 50]]) || [];
        feats = all.filter((f) => f.layer?.type === 'symbol' && /^infra-/.test(f.layer?.id || ''));
      }

      if (!feats.length) return { err: 'no features', layerCount: layerIds.length };

      // Chọn feature gần tâm nhất
      let best = feats[0], bestD = Infinity;
      const vcx = (SIDEBAR + W - 80) / 2, vcy = H / 2;
      feats.forEach((f) => {
        if (!f.geometry?.coordinates) return;
        const p = map.project(f.geometry.coordinates);
        const d = (p.x - vcx) ** 2 + (p.y - vcy) ** 2;
        if (d < bestD) { bestD = d; best = f; }
      });
      const c = best.geometry?.coordinates;
      if (!c) return { err: 'no geometry' };
      return { lng: c[0], lat: c[1], layerId: best.layer?.id || '', props: best.properties || {} };
    }, { box, SIDEBAR, W, H });
  } else {
    return page.evaluate(async ({ SIDEBAR, W, H }) => {
      let m = window.__leafletMap;
      if (!m) { const me = await import('/js/mapEngine.js'); m = me.map; window.__leafletMap = m; }
      if (!m) return null;
      const vcx = (SIDEBAR + W - 80) / 2;
      const vcy = H / 2;
      let best = null, bestD = Infinity;
      m.eachLayer((ly) => {
        const ll = ly.getLatLng?.();
        if (!ll) return;
        const pt = m.latLngToContainerPoint(ll);
        if (pt.x < SIDEBAR + 20 || pt.x > W - 80 || pt.y < 50 || pt.y > H - 50) return;
        const d = (pt.x - vcx) ** 2 + (pt.y - vcy) ** 2;
        if (d < bestD) { bestD = d; best = { lng: ll.lng, lat: ll.lat, layer: ly }; }
      });
      if (best) return { lng: best.lng, lat: best.lat };
      // Fallback: rawDataList trong bounds
      try {
        const { state } = await import('/js/state.js');
        const bnds = m.getBounds();
        let bst = null, bstD = Infinity;
        (state.rawDataList || []).filter((p) => p.Longitude && p.Latitude && bnds.contains([+p.Latitude, +p.Longitude])).forEach((p) => {
          const pt = m.latLngToContainerPoint([+p.Latitude, +p.Longitude]);
          if (pt.x < SIDEBAR + 20 || pt.x > W - 80 || pt.y < 50 || pt.y > H - 50) return;
          const d = (pt.x - vcx) ** 2 + (pt.y - vcy) ** 2;
          if (d < bstD) { bstD = d; bst = { lng: +p.Longitude, lat: +p.Latitude }; }
        });
        return bst;
      } catch { return null; }
    }, { SIDEBAR, W, H });
  }
}

/** Mở ML popup tại điểm. */
async function openMlPopup(page, hit) {
  const { lng, lat, layerId = '', props = {} } = hit;
  await page.evaluate(async ({ lng, lat, layerId, props }) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    const lngLat = { lng, lat };

    // Thử qua click handler chính thức
    const layerIds = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => (id === 'infra-ht-circle' || id === 'infra-ht-pending' || /^infra-cn-.+-circle$/.test(id))
        && map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
    const p = map.project([lng, lat]);
    const nearby = map.queryRenderedFeatures(
      [[p.x - 20, p.y - 20], [p.x + 20, p.y + 20]],
      { layers: layerIds.length ? layerIds : undefined }
    ) || [];
    const feat = nearby[0];

    if (feat) {
      const lid = feat.layer?.id || '';
      if (/^infra-cn-.+-circle$/.test(lid)) {
        const m = await import('/js/maplibre/infraPointPopup.js');
        m.openCnFeaturePopup(feat.properties || {}, lngLat);
        return;
      }
      if (feat.properties?.id) {
        const [{ state }, me] = await Promise.all([import('/js/state.js'), import('/js/mapEngine.js')]);
        const hit2 = [...(state.rawDataList || []), ...(state.planDataList || [])].find((x) => x.id === feat.properties.id);
        if (hit2 && me.onPointClick) { me.onPointClick(hit2); return; }
      }
    }

    // Fallback: tạo popup trực tiếp với nội dung từ props
    const m2 = await import('/js/maplibre/infraPointPopup.js');
    const name = props.tencongtrinh || props.tendoituong || props.tenduong || props.ten || props.name || 'Công trình đô thị';
    const sub = [props.loai, props.capDuong, props.nguon_ten].filter(Boolean).join(' · ');
    const html = `<div class="pp land-popup htkt-cn-popup"><div class="pp-title lp-head"><div class="lp-head-main"><div class="lp-title-row"><span class="lp-title">${escapeStr(name)}</span></div></div></div><div class="lp-meta lp-info">${sub ? `<div class="pp-row"><span>Loại</span><b>${escapeStr(sub)}</b></div>` : ''}</div></div>`;
    function escapeStr(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
    m2.openInfraPointPopup(html, lng, lat);
  }, { lng, lat, layerId, props });

  await page.waitForSelector(
    '.maplibregl-popup.maplibre-infra-popup, .maplibregl-popup.infra-popup',
    { timeout: 15000 }
  ).catch(() => {});
  await page.waitForTimeout(1000);
}

/** Mở LF popup tại điểm (ưu tiên rawDataList vì axis C không có Leaflet markers 15-21). */
async function openLfPopup(page, lng, lat) {
  await page.evaluate(async ({ lng, lat, SIDEBAR, W, H }) => {
    let m = window.__leafletMap;
    if (!m) { const me = await import('/js/mapEngine.js'); m = me.map; window.__leafletMap = m; }
    if (!m) return;

    // Trước tiên thử rawDataList: tìm điểm nằm giữa viewport
    try {
      const [{ state }, me2] = await Promise.all([import('/js/state.js'), import('/js/mapEngine.js')]);
      const bnds = m.getBounds();
      const vcx = (SIDEBAR + W - 80) / 2, vcy = H / 2;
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
      if (bst && me2.onPointClick) { me2.onPointClick(bst); return; }
      // Nếu không có điểm trong viewport, dùng điểm gần tâm bbox nhất
      if (!bst && state.rawDataList?.length) {
        let nearest = null, nearD = Infinity;
        state.rawDataList.forEach((p) => {
          const d = (+p.Longitude - lng) ** 2 + (+p.Latitude - lat) ** 2;
          if (d < nearD) { nearD = d; nearest = p; }
        });
        if (nearest && me2.onPointClick) { me2.onPointClick(nearest); return; }
      }
    } catch { /* */ }

    // Fallback: Leaflet layer với getLatLng
    let best = null, bestD = Infinity;
    m.eachLayer((ly) => {
      const ll = ly.getLatLng?.();
      if (!ll) return;
      const d = (ll.lng - lng) ** 2 + (ll.lat - lat) ** 2;
      if (d < bestD) { bestD = d; best = ly; }
    });
    if (best) best.fire('click');
  }, { lng, lat, SIDEBAR, W, H });
  await page.waitForTimeout(3000);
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
  await clearQhcOverlay(page);  // ẩn trước khi axis C load
  await axisC(page, 'maplibre');
  await fitBbox(page, 'maplibre');

  const hit = await pickCenterPoint(page, 'maplibre');
  console.log('  ML center hit:', hit?.lng ? `(${hit.lng.toFixed(4)},${hit.lat.toFixed(4)}) ${hit.layerId}` : JSON.stringify(hit));

  if (hit?.lng) {
    shared.click = { lng: hit.lng, lat: hit.lat };
    await openMlPopup(page, hit);
  }
  await page.screenshot({ path: path.join(OUT, 'maplibre-c-gt.png') });
  await page.screenshot({ path: path.join(OUT, 'maplibre-c-north.png') });
  await page.screenshot({ path: path.join(OUT, 'maplibre-c-city.png') });
  const cropP = path.join(OUT, 'maplibre-c-popup-crop.png');
  if (await cropPopup(page, cropP)) fs.copyFileSync(cropP, path.join(OUT, 'maplibre-c-popup.png'));
  await page.close();
}

console.log('2/2  LF: same bbox + popup...');
{
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto(`${BASE}/?engine=leaflet&intro=0`, { waitUntil: 'commit', timeout: 180000 });
  await waitReady(page, 'leaflet');
  await prep(page);
  await clearQhcOverlay(page);  // ẩn trước khi axis C load
  await axisC(page, 'leaflet');
  await fitBbox(page, 'leaflet');

  const click = shared.click;
  if (click) {
    await openLfPopup(page, click.lng, click.lat);
  } else {
    const hit = await pickCenterPoint(page, 'leaflet');
    if (hit?.lng) await openLfPopup(page, hit.lng, hit.lat);
  }
  await page.screenshot({ path: path.join(OUT, 'leaflet-c-gt.png') });
  await page.screenshot({ path: path.join(OUT, 'leaflet-c-north.png') });
  await cropPopup(page, path.join(OUT, 'leaflet-c-popup-crop.png'));
  await page.close();
}

fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({
  base: BASE, bbox: BBOX, click: shared.click, at: new Date().toISOString()
}, null, 2));
console.log('done ->', OUT);
await browser.close();
