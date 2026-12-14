// Bootstrap MapLibre (bước 13 mặc định). ?engine=leaflet hoặc mất WebGL → Leaflet qua app.js.

import { hasWebGL, showEngineNotice } from './webgl.js';
import { loadMapLibreLibs, MAPLIBRE_VERSION, PMTILES_VERSION } from './loadLibs.js';
import { buildCoreStyle } from './style.js';
import { addPlanningLayers } from './planning.js';
import { resolvePlanningSources } from './manifestPlans.js';
import { bindLotClick } from './lotClick.js';
import { downloadA3Png } from './printA3.js';
import { measurePaint, runSoak, soakGrowth } from './metrics.js';
import { attachBasemapGl, initBasemapUiGl } from './basemapGl.js';
import { attachTerrainGl, initTerrainUiGl } from './terrainGl.js';
import { installOverlaySources, setOverlayData } from './overlay.js';
import { initPlanMapGl, attachPlanMapGlApi } from './planMapGl.js';
import { initLegendGl, setLegendPaintInfo } from './legendGl.js';
import { initZoomWindowGl } from './zoomWindowGl.js';
import { initMapLibreShell } from './shell.js';
import { wireMapLibreModules } from './wireBoot.js';
import { initPlanLabelsB } from './planLabelsB.js';
import { bootAxesUi, CITY_BOUNDS_GL, cityFramePaddingForMap } from './axesUi.js';
import { hasSharedCamera } from '../viewLink.js';
import { initQhcRasterOverlay } from './qhcRasterOverlay.js';
import { initQhcRasterLayer } from '../qhcRasterLayer.js';
import { maplibreDebugEnabled } from '../mapEngineFlag.js';
import {
  PROTO_CENTER,
  PROTO_ZOOM_SOLID,
  PROTO_ZOOM_PATTERN,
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
  document.querySelectorAll('.overview-open, .ov-open').forEach((el) => {
    el.classList.remove('overview-open', 'ov-open');
  });
  try {
    localStorage.setItem('qhhue_intro_off', '1');
  } catch { /* */ }
  document.getElementById('introOverlay')?.remove();
  document.body.classList.remove('intro-open', 'overview-open');
}

function mountToolbar(map, maplibregl, Protocol, modeLabel) {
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
    <span>MapLibre wiring · ${modeLabel} · GL ${MAPLIBRE_VERSION} · pmtiles ${PMTILES_VERSION}</span>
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
        const run = typeof window.printA3 === 'function'
          ? window.printA3
          : (view) => downloadA3Png(maplibregl, Protocol, view);
        const result = await run({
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
    showEngineNotice('Máy không hỗ trợ WebGL — dùng Leaflet.');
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

  container.innerHTML = '';
  container.classList.add('maplibre-proto', 'maplibre-core');
  document.documentElement.dataset.engine = 'maplibre';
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
    style: buildCoreStyle(),
    center: bootCenter,
    zoom: bootZoom,
    maxPitch: 60,
    attributionControl: true,
    fadeDuration: 0,
    // Shift dành cho chọn nhiều lô (như Leaflet boxZoom:false); boxZoom mặc định nuốt click Shift.
    boxZoom: false
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'top-right');
  window.__maplibreProto = { ...(window.__maplibreProto || {}), map };

  const bootCam = { shared: hasSharedCamera(), userMoved: false, cityFrameAtBoot: false };
  window.__maplibreBootCamera = bootCam;
  const fitBootCityFrame = () => {
    if (bootCam.shared || bootCam.userMoved) return;
    try {
      map.fitBounds(CITY_BOUNDS_GL, {
        padding: cityFramePaddingForMap(map),
        duration: 0,
        essential: true
      });
      bootCam.cityFrameAtBoot = true;
    } catch { /* */ }
  };
  if (!bootCam.shared) {
    map.on('movestart', (e) => {
      if (e?.originalEvent) bootCam.userMoved = true;
    });
    fitBootCityFrame();
  }

  let contextLost = false;
  const onContextLost = (e) => {
    contextLost = true;
    try { e?.preventDefault?.(); } catch { /* */ }
  };
  try {
    map.getCanvas()?.addEventListener('webglcontextlost', onContextLost, { once: true });
  } catch { /* canvas chưa sẵn */ }

  // CI/headless không GPU: 'load' có thể chậm/không tới — trần 20s rồi fallback Leaflet.
  // Panel dưới đã wire ở app.js trước tryBootMapLibre; chỉ map/fitBounds cần sự kiện này.
  const MAP_LOAD_MS = 45000;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('map-load-timeout')), MAP_LOAD_MS);
      map.once('load', () => { clearTimeout(timer); resolve(); });
      // Bỏ qua lỗi tài nguyên (glyph/tile/source 404/403); chỉ reject khi lỗi style thật.
      map.on('error', (e) => {
        const err = e?.error || e;
        const isResource = (
          err?.status === 404 || err?.status === 403
          || e?.sourceId != null
          || /tile|glyph|sprite|AJAXError/i.test(String(err?.message || err?.name || ''))
        );
        if (!isResource) { clearTimeout(timer); reject(err); }
      });
    });
  } catch (err) {
    try { map.remove(); } catch { /* */ }
    container.innerHTML = '';
    container.classList.remove('maplibre-proto', 'maplibre-core');
    delete document.documentElement.dataset.engine;
    showEngineNotice('MapLibre lỗi khởi tạo — fallback Leaflet.');
    return { ok: false, reason: 'boot-error', error: err };
  }

  if (contextLost) {
    try { map.remove(); } catch { /* */ }
    container.innerHTML = '';
    container.classList.remove('maplibre-proto', 'maplibre-core');
    delete document.documentElement.dataset.engine;
    showEngineNotice('Mất WebGL lúc khởi động — dùng Leaflet.');
    return { ok: false, reason: 'webgl-context-lost' };
  }

  map.resize();
  if (!bootCam.shared && !bootCam.userMoved) fitBootCityFrame();
  if (mapArea && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      try { map.resize(); } catch { /* map đã remove */ }
    }).observe(mapArea);
  }

  attachBasemapGl(map);
  attachTerrainGl(map);
  installOverlaySources(map);

  const resolved = resolvePlanningSources();
  const plans = resolved.mode === 'merged'
    ? [...resolved.plans, ...resolved.layers.filter((l) => l.kind === 'boundary').map((l) => ({
      slug: l.key,
      name: 'Ranh đồ án',
      level: 'ranh',
      kind: 'boundary',
      scaleBase: l.scaleBase,
      sourceLayer: l.sourceLayer,
      promoteId: l.promoteId,
      minzoom: l.minzoom,
      maxzoom: l.maxzoom,
      url: l.url,
      merged: true
    }))]
    : resolved.plans;

  // MapLibre: mặc định nền hoa văn trong suốt (slider 0) — set trước khi gắn lớp.
  try {
    const { setLotOpacity } = await import('../tt16Symbols.js');
    setLotOpacity(0);
  } catch { /* */ }

  // deferSync + không mount/bật PMTiles lúc boot — cấp mặc định QHC25 (axesUi.applyLevelToGl).
  // Trước đây chỉ bật qhpk_2000 để đo màu → flash QHPK ~5s rồi mới sync QHC 1/25.000.
  const paintInfo = addPlanningLayers(map, plans, {
    deferSync: true,
    initialVisible: () => false
  });
  map.resize();
  const loadPaint = await measurePaint(map, 'after-load');
  window.__maplibreMetrics = { afterLoad: loadPaint };
  // Pattern/TT16 ảnh sau khi đã có màu đặc — đo màu xong mới gắn module phụ (wiring).
  paintInfo.enableSync?.();
  // Nhãn đồ án / mã lô trục B (module riêng — tránh xung đột polish/cluster).
  try { initPlanLabelsB(map, { paintInfo }); } catch (err) {
    console.warn('[maplibre] planLabelsB', err);
  }
  // Prototype click tạm; wireBoot thay bằng lots/ sau idle.
  const clickApi = bindLotClick(map, plans);

  closeIntroIfOpen();
  initBasemapUiGl();
  initTerrainUiGl();
  // paintInfo trước initLegendGl — applyOpacityFromSlider gọi được setOpacity(0).
  setLegendPaintInfo(paintInfo);
  initLegendGl();
  initZoomWindowGl(map);
  initPlanMapGl(map, { maplibregl, Protocol }, {
    clonePlanningLayers: (other) => paintInfo.cloneTo(other)
  });
  initMapLibreShell({ map, paintInfo, plans });

  const gaps = [...PROTO_GAPS, ...resolved.gaps];
  const schemeN = plans.filter((p) => p.kind !== 'boundary').length;
  // Thanh/dev overlay chỉ khi ?debug=1 — production không hiện «MapLibre wiring…».
  // Gắn trước await contextMenu/wireBoot để không bị treo mất thanh debug.
  if (maplibreDebugEnabled()) {
    mountToolbar(map, maplibregl, Protocol, resolved.mode);
    showEngineNotice(
      `MapLibre wiring · ${resolved.mode} · ${schemeN} nguồn · màu sau load ${loadPaint.ms} ms`
    );
  }

  // Menu chuột phải sớm (trước wireBoot) — wire infra có thể treo khi thiếu GCS local.
  try {
    const { bindMapLibreContextMenu } = await import('./contextMenuGl.js');
    bindMapLibreContextMenu(map);
  } catch (err) {
    console.warn('[maplibre] contextMenu early', err);
  }

  protoState = {
    map,
    maplibregl,
    Protocol,
    paintInfo,
    clickApi,
    plans,
    mode: resolved.mode,
    gaps,
    setOverlayData: (which, data) => setOverlayData(map, which, data)
  };
  window.__maplibreProto = protoState;
  attachPlanMapGlApi(protoState);
  window.__QH_ENGINE__ = 'maplibre';
  window.__maplibreMetrics = { afterLoad: loadPaint };

  // Gắn lots/infra/tools/print/buildings3d — lazy, không làm chậm màu đầu.
  try {
    await wireMapLibreModules({
      map,
      maplibregl,
      Protocol,
      paintInfo,
      plans,
      clickApi
    });
  } catch (err) {
    console.warn('[maplibre-wire] gắn module thất bại', err);
  }

  // Menu chuột phải / long-press — app.js early-return không gọi initMapContext Leaflet.
  try {
    const { bindMapLibreContextMenu } = await import('./contextMenuGl.js');
    bindMapLibreContextMenu(map);
  } catch (err) {
    console.warn('[maplibre] contextMenu', err);
  }

  // Raster pháp lý QHC — DOM overlay (gisHue), gắn trước axes để checkbox panel B sync được.
  try { initQhcRasterOverlay(map); } catch (err) {
    console.warn('[maplibre] qhcRasterOverlay', err);
  }
  try { initQhcRasterLayer(); } catch (err) {
    console.warn('[maplibre] initQhcRasterLayer', err);
  }

  // Cold-open parity Leaflet: await trục A–F (QHC25 vision + ranh + khung CITY_BOUNDS)
  // trước khi app.js return — tránh lần tải đầu chỉ còn vệ tinh / PROTO z14.
  // Trần 40s: syncAxisLayers có thể chờ tile/GCS; local không được treo menu/click vô hạn.
  const axesBoot = bootAxesUi({ map, paintInfo, plans });
  try {
    await Promise.race([
      axesBoot,
      new Promise((_, reject) => {
        setTimeout(() => reject(new Error('bootAxesUi-timeout-40s')), 40000);
      })
    ]);
  } catch (err) {
    console.warn('[maplibre-axes] boot UI thất bại / timeout — tiếp tục nền', err);
    axesBoot.catch((e2) => console.warn('[maplibre-axes] boot UI nền', e2));
  }

  console.info('[maplibre-wiring] mode', resolved.mode, 'gaps', gaps);
  console.info('[maplibre-wiring] patterns registered', paintInfo.registered.length, 'missing', paintInfo.missingPatterns);

  return {
    ok: true,
    map,
    gaps,
    paintInfo,
    mode: resolved.mode,
    metrics: { afterLoad: loadPaint }
  };
}

export function getMapLibreProto() {
  return protoState;
}
