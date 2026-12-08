// Bootstrap MapLibre STEP 1 sau ?engine=maplibre. Leaflet giữ nguyên khi không có param.

import { hasWebGL, showEngineNotice } from './webgl.js';
import { loadMapLibreLibs, MAPLIBRE_VERSION, PMTILES_VERSION } from './loadLibs.js';
import { buildPrototypeStyle } from './style.js';
import { addPlanningLayers } from './planning.js';
import { bindLotClick } from './lotClick.js';
import { downloadA3Png } from './printA3.js';
import { measurePaint, runSoak, soakGrowth } from './metrics.js';
import {
  PROTO_CENTER,
  PROTO_ZOOM_SOLID,
  PROTO_ZOOM_PATTERN,
  PROTO_PLANS,
  PROTO_GAPS
} from './plans.js';

let protoState = null;

function closeIntroIfOpen() {
  const ov = document.getElementById('overviewPanel');
  if (ov) {
    ov.hidden = true;
    ov.classList.remove('is-open');
  }
  document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
  // Một số build dùng class open trên overlay
  document.querySelectorAll('.overview-open, .ov-open').forEach((el) => {
    el.classList.remove('overview-open', 'ov-open');
  });
}

function mountToolbar(map, maplibregl, Protocol) {
  let bar = document.getElementById('maplibreProtoBar');
  if (bar) bar.remove();
  bar = document.createElement('div');
  bar.id = 'maplibreProtoBar';
  bar.style.cssText = [
    'position:fixed', 'bottom:16px', 'left:50%', 'transform:translateX(-50%)',
    'z-index:9000', 'display:flex', 'gap:8px', 'flex-wrap:wrap', 'justify-content:center',
    'padding:8px 10px', 'background:rgba(15,23,42,.92)', 'color:#f8fafc',
    'border-radius:10px', 'font:13px/1.3 system-ui,sans-serif',
    'box-shadow:0 8px 28px rgba(0,0,0,.35)'
  ].join(';');
  bar.innerHTML = `
    <span>MapLibre STEP 1 · GL ${MAPLIBRE_VERSION} · pmtiles ${PMTILES_VERSION}</span>
    <button type="button" data-act="z14" style="cursor:pointer">z14 đặc</button>
    <button type="button" data-act="z17" style="cursor:pointer">z17 hoa văn</button>
    <button type="button" data-act="print" style="cursor:pointer">In A3 PNG</button>
    <button type="button" data-act="soak" style="cursor:pointer">Soak 5 phút</button>
  `;
  document.body.appendChild(bar);
  bar.addEventListener('click', async (e) => {
    const act = e.target?.getAttribute?.('data-act');
    if (!act) return;
    if (act === 'z14') {
      map.easeTo({ center: [PROTO_CENTER.lng, PROTO_CENTER.lat], zoom: PROTO_ZOOM_SOLID, duration: 600 });
      const m = await measurePaint(map, 'after-zoom-z14');
      window.__maplibreMetrics = { ...(window.__maplibreMetrics || {}), afterZoomSolid: m };
    }
    if (act === 'z17') {
      map.easeTo({ center: [PROTO_CENTER.lng, PROTO_CENTER.lat], zoom: PROTO_ZOOM_PATTERN, duration: 600 });
      const m = await measurePaint(map, 'after-zoom-z17');
      window.__maplibreMetrics = { ...(window.__maplibreMetrics || {}), afterZoomPattern: m };
    }
    if (act === 'print') {
      showEngineNotice('Đang xuất A3…');
      try {
        const result = await downloadA3Png(maplibregl, Protocol, {
          center: [map.getCenter().lng, map.getCenter().lat],
          zoom: map.getZoom()
        });
        window.__maplibrePrint = result;
        showEngineNotice(`A3 PNG xong · MAX_TEXTURE_SIZE=${result.maxTextureSize} · pixelRatio=${result.pixelRatio}`);
      } catch (err) {
        console.error(err);
        showEngineNotice('Xuất A3 thất bại — xem console.');
      }
    }
    if (act === 'soak') {
      showEngineNotice('Soak 5 phút đang chạy…');
      const samples = await runSoak(map, { center: map.getCenter() });
      const growth = soakGrowth(samples);
      window.__maplibreSoak = { samples, growth };
      showEngineNotice(`Soak xong · heap phút 2→5: ${growth?.growthPct ?? 'n/a'}%`);
    }
  });
  return bar;
}

/**
 * @returns {Promise<{ ok: true, map: object, gaps: string[] } | { ok: false, reason: string }>}
 */
export async function tryBootMapLibre() {
  if (!hasWebGL()) {
    showEngineNotice('Máy không hỗ trợ WebGL — dùng Leaflet (bỏ qua ?engine=maplibre).');
    return { ok: false, reason: 'no-webgl' };
  }

  let maplibregl;
  let Protocol;
  try {
    ({ maplibregl, Protocol } = await loadMapLibreLibs());
  } catch (err) {
    console.error(err);
    showEngineNotice('Không tải được MapLibre — fallback Leaflet.');
    return { ok: false, reason: 'load-failed' };
  }

  const container = document.getElementById('map');
  if (!container) {
    showEngineNotice('Thiếu #map — fallback Leaflet.');
    return { ok: false, reason: 'no-container' };
  }

  // Gỡ nội dung Leaflet nếu đã có (không xảy ra khi boot trước initMap).
  container.innerHTML = '';
  container.classList.add('maplibre-proto');
  // Early-return bỏ layout Leaflet — ép #map / #mapArea cao đủ để WebGL không ra 0×height.
  const mapArea = document.getElementById('mapArea') || container.parentElement;
  if (mapArea) {
    mapArea.style.position = mapArea.style.position || 'relative';
    mapArea.style.minHeight = mapArea.style.minHeight || '100vh';
  }
  Object.assign(container.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    minHeight: '100%'
  });

  const protocol = new Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);

  // Cùng query `ll=lat,lng,z` như Leaflet viewLink — so sánh 1:1.
  let bootCenter = [PROTO_CENTER.lng, PROTO_CENTER.lat];
  let bootZoom = PROTO_ZOOM_SOLID;
  try {
    const parts = (new URLSearchParams(location.search).get('ll') || '').split(',');
    if (parts.length === 3) {
      const lat = Number(parts[0]);
      const lng = Number(parts[1]);
      const z = Number(parts[2]);
      if (Number.isFinite(lat) && Number.isFinite(lng) && Number.isFinite(z)) {
        bootCenter = [lng, lat];
        bootZoom = z;
      }
    }
  } catch { /* */ }

  const map = new maplibregl.Map({
    container,
    style: buildPrototypeStyle(),
    center: bootCenter,
    zoom: bootZoom,
    maxPitch: 60,
    attributionControl: true,
    fadeDuration: 0
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'top-right');

  await new Promise((resolve, reject) => {
    map.once('load', resolve);
    map.once('error', (e) => reject(e?.error || e));
  });

  map.resize();
  if (mapArea && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      try { map.resize(); } catch { /* map đã remove */ }
    }).observe(mapArea);
  }

  const paintInfo = addPlanningLayers(map, PROTO_PLANS);
  map.resize();
  const loadPaint = await measurePaint(map, 'after-load');
  const clickApi = bindLotClick(map, PROTO_PLANS);
  closeIntroIfOpen();
  mountToolbar(map, maplibregl, Protocol);
  showEngineNotice(`MapLibre prototype · ${PROTO_PLANS.length} đồ án · màu sau load ${loadPaint.ms} ms`);

  protoState = {
    map,
    maplibregl,
    Protocol,
    paintInfo,
    clickApi,
    plans: PROTO_PLANS,
    gaps: PROTO_GAPS
  };
  window.__maplibreProto = protoState;
  window.__maplibreMetrics = { afterLoad: loadPaint };

  console.info('[maplibre-step1] gaps', PROTO_GAPS);
  console.info('[maplibre-step1] patterns registered', paintInfo.registered.length, 'missing', paintInfo.missingPatterns);

  return { ok: true, map, gaps: PROTO_GAPS, paintInfo, metrics: { afterLoad: loadPaint } };
}

export function getMapLibreProto() {
  return protoState;
}
