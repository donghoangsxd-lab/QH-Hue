/**
 * Gắn module MapLibre đã merge (lots / infra / tools / print / buildings3d) vào boot.
 * Lazy/defer: không chặn measurePaint màu đầu; buildings3d deferUntilIdle + minzoom 15;
 * infra/lots chỉ import khi bật lớp / sau idle.
 */

import { ANCHOR } from './style.js';
import { downloadA3Png } from './printA3.js';
import { DATA_MANIFEST } from '../dataManifest.js';
import { ico } from '../utils.js';

/** Đồng bộ icon nút đo (fallback khi toolbarWire lỗi). */
function syncMeasureButtonsFallback(tool) {
  const pairs = [
    ['measure-distance', 'btnMeasureDist', 'ruler'],
    ['measure-area', 'btnMeasureArea', 'area']
  ];
  for (const [name, id, icon] of pairs) {
    const btn = document.getElementById(id);
    if (!btn) continue;
    const on = tool === name;
    btn.classList.toggle('active', on);
    btn.innerHTML = ico(on ? 'close' : icon);
  }
}

const BUILDINGS3D_FALLBACK_KEY = 'maplibre/buildings3d.b6d15ee6bd39.pmtiles';
const BUILDINGS3D_FALLBACK_HASH = 'b6d15ee6bd39';

function scheduleIdle(fn, timeout = 1800) {
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(() => { fn(); }, { timeout });
    return;
  }
  setTimeout(fn, Math.min(400, timeout));
}

function closeIntro() {
  const ov = document.getElementById('overviewPanel');
  if (ov) {
    ov.hidden = true;
    ov.classList.remove('is-open');
  }
  document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  document.getElementById('introOverlay')?.remove();
  document.body.classList.remove('intro-open', 'overview-open');
}

const GCS_MANIFEST_URL = '/gcs/maplibre/data-manifest.json';
const LOCAL_MANIFEST_URL = 'data/data-manifest.json';

function buildLocalManifestFallback() {
  const files = { ...(DATA_MANIFEST || {}) };
  if (!Object.keys(files).some((k) => /buildings3d\./.test(k))) {
    files[BUILDINGS3D_FALLBACK_KEY] = BUILDINGS3D_FALLBACK_HASH;
  }
  return {
    files,
    layers: {
      buildings3d: {
        key: BUILDINGS3D_FALLBACK_KEY,
        hash: BUILDINGS3D_FALLBACK_HASH,
        minzoom: 15,
        maxzoom: 16,
        sourceLayers: ['bldg', 'parts', 'thieu'],
        promoteId: 'id'
      }
    },
    urls: {
      [BUILDINGS3D_FALLBACK_KEY]: `/gcs/maplibre/buildings3d.${BUILDINGS3D_FALLBACK_HASH}.pmtiles`
    }
  };
}

function resolveMaplibreManifest() {
  if (window.__maplibreManifest) return window.__maplibreManifest;
  if (window.__dataManifest) return window.__dataManifest;
  // Đồng bộ với analysis client: ưu tiên GCS, fallback DATA_MANIFEST tĩnh.
  const manifest = buildLocalManifestFallback();
  window.__maplibreManifest = manifest;
  return manifest;
}

/** Nạp /gcs/maplibre/data-manifest.json (precompute); lỗi → giữ fallback local. */
async function hydrateMaplibreManifest() {
  const current = resolveMaplibreManifest();
  try {
    const res = await fetch(GCS_MANIFEST_URL, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const remote = await res.json();
    const merged = {
      ...current,
      ...remote,
      files: { ...(current.files || {}), ...(remote.files || {}) },
      layers: { ...(current.layers || {}), ...(remote.layers || {}) },
      urls: { ...(current.urls || {}), ...(remote.urls || {}) }
    };
    if (!merged.urls[BUILDINGS3D_FALLBACK_KEY]) {
      merged.urls[BUILDINGS3D_FALLBACK_KEY] =
        `/gcs/maplibre/buildings3d.${BUILDINGS3D_FALLBACK_HASH}.pmtiles`;
    }
    window.__maplibreManifest = merged;
    return merged;
  } catch (err) {
    console.warn('[maplibre-wire] GCS manifest fallback local', err?.message || err);
    try {
      const res = await fetch(LOCAL_MANIFEST_URL, { cache: 'no-store' });
      if (res.ok) {
        const local = await res.json();
        const merged = {
          ...current,
          ...local,
          files: { ...(current.files || {}), ...(local.files || {}) },
          layers: { ...(current.layers || {}), ...(local.layers || {}) },
          urls: { ...(current.urls || {}), ...(local.urls || {}) }
        };
        window.__maplibreManifest = merged;
        return merged;
      }
    } catch { /* giữ current */ }
    return current;
  }
}

function setSketchPalette(open) {
  const pal = document.getElementById('sketchPalette');
  if (!pal) return false;
  pal.hidden = !open;
  if (open) {
    pal.style.display = '';
    pal.removeAttribute('hidden');
  }
  const btn = document.getElementById('btnSketch');
  btn?.setAttribute('aria-pressed', open ? 'true' : 'false');
  return true;
}

/**
 * @param {object} ctx
 * @param {object} ctx.map
 * @param {object} ctx.maplibregl
 * @param {object} ctx.Protocol
 * @param {object} ctx.paintInfo
 * @param {object[]} ctx.plans
 * @param {object|null} [ctx.clickApi] — prototype bindLotClick (gỡ khi lots gắn)
 */
export async function wireMapLibreModules(ctx) {
  const { map, maplibregl, Protocol, paintInfo, plans } = ctx;
  if (!map) return { ok: false, reason: 'no-map' };

  const manifest = await hydrateMaplibreManifest();
  const beforeId = ANCHOR.tools;
  const wired = {
    lots: false,
    infra: false,
    tools: false,
    print: false,
    buildings3d: false
  };

  // measurePaint đã xong — dynamic import module ở đây không làm chậm màu đầu.
  const printA3 = async (view = {}) => {
    const center = view.center || [map.getCenter().lng, map.getCenter().lat];
    const zoom = view.zoom != null ? view.zoom : map.getZoom();
    return downloadA3Png(maplibregl, Protocol, { center, zoom });
  };
  window.printA3 = printA3;

  const printMod = await import('./print/index.js');
  // Harness #289 đọc tilePlan.tiles / stitch — normalize từ grid.tiles + mode.
  const printApi = {
    ...printMod,
    preparePrintJob(opts = {}) {
      const job = printMod.preparePrintJob(opts);
      const tiles = job.tilePlan?.grid?.tiles || job.tilePlan?.tiles || [];
      const forcePaper = /force-paper|a0|a1/i.test(String(job.tilePlan?.reason || opts.paperId || ''));
      const stitch = job.tilePlan?.mode === 'stitch' || tiles.length > 1 || forcePaper;
      return {
        ...job,
        tilePlan: {
          ...job.tilePlan,
          tiles,
          strategy: stitch ? 'stitch' : (job.tilePlan?.mode || 'single'),
          stitch,
          forceStitch: forcePaper || !!job.tilePlan?.forceStitch
        }
      };
    }
  };
  window.__maplibrePrintApi = printApi;
  window.__maplibrePrintPipeline = printApi;
  wired.print = true;

  const { initTools } = await import('./tools/index.js');
  const toolsApi = initTools(map, {
    onChange: ({ tool, draftPts }) => {
      try { window.__maplibreSyncMeasureButtons?.(tool); } catch { /* */ }
      try { window.__maplibreSyncSketchPalette?.(); } catch { /* */ }
      syncMeasureButtonsFallback(tool);
      try {
        const sync = window.__qhSyncTerrainProfile;
        if (typeof sync === 'function') {
          if (tool === 'measure-profile') {
            sync('profile', (draftPts || []).map((p) => [p.lng, p.lat]));
          } else {
            sync(null, []);
          }
        }
      } catch { /* */ }
    }
  });
  window.__maplibreTools = toolsApi;
  wired.tools = true;

  // Thanh công cụ phải + palette phác thảo (màu/nét/đo/in/chia sẻ…) — app.js không chạy trên MapLibre.
  try {
    const { wireMapLibreToolbar } = await import('./toolbarWire.js');
    await wireMapLibreToolbar({ map, toolsApi });
    wired.toolbar = true;
  } catch (err) {
    console.warn('[maplibre-wire] toolbar', err);
    // Fallback tối thiểu nếu toolbarWire lỗi.
    const activateTool = (name) => {
      toolsApi.activate(name);
      syncMeasureButtonsFallback(toolsApi.getTool?.() || null);
    };
    document.getElementById('btnMeasureDist')?.addEventListener('click', () => activateTool('measure-distance'));
    document.getElementById('btnMeasureArea')?.addEventListener('click', () => activateTool('measure-area'));
    document.getElementById('btnSketch')?.addEventListener('click', () => {
      const pal = document.getElementById('sketchPalette');
      const open = !pal || pal.hidden || getComputedStyle(pal).display === 'none';
      setSketchPalette(open);
      if (open) activateTool('sketch-polygon');
      else {
        toolsApi.deactivate?.();
        syncMeasureButtonsFallback(null);
      }
    });
  }

  const { initLotInteraction } = await import('./lots/index.js');
  try { ctx.clickApi?.clear?.(); } catch { /* */ }
  const oldHost = document.getElementById('maplibreLotPopup');
  if (oldHost) {
    oldHost.style.display = 'none';
    oldHost.innerHTML = '';
    oldHost.setAttribute('hidden', '');
  }
  // Không truyền snapshot paintInfo.layerIds — lots/index resolveLayers() đọc planningQueryLayers() sống
  // (QHC10 mount muộn + QHC25 vision). Snapshot boot khiến click QHC chết.
  const lotsApi = initLotInteraction(map, {
    plans,
    exposeGlobal: true
  });
  window.__maplibreLots = window.__maplibreLots || { api: lotsApi, version: 6 };
  wired.lots = true;
  // Hover hệ thống — viền sáng mỏng mọi lớp bấm được (sau tools + lots).
  try {
    const { wireUnifiedHoverGl } = await import('./hoverHighlightGl.js');
    wireUnifiedHoverGl(map);
    wired.hoverHighlight = true;
  } catch (err) {
    console.warn('[wireBoot] hoverHighlightGl', err);
  }
  // Hiện trạng SDĐ (GeoJSON) trên MapLibre: trước đây chỉ Leaflet vẽ lô HT.
  try {
    const { initHtLotsGl } = await import('./htLotsGl.js');
    initHtLotsGl(map);
  } catch (err) {
    console.warn('[wireBoot] htLotsGl', err);
  }
  // Đồ án nhập CAD/KML không có PMTiles: ranh + nhãn + lô GeoJSON (parity Leaflet projectLayer).
  try {
    const { initProjectImportGl } = await import('./projectImportGl.js');
    initProjectImportGl(map);
  } catch (err) {
    console.warn('[wireBoot] projectImportGl', err);
  }

  // Infra: GeoJSON analysis + PMTiles CN trên /gcs/maplibre/* (không probe HEAD — Worker Range OK).
  const { initInfra } = await import('./infra/index.js');
  const infraApi = initInfra(map, {
    manifest,
    beforeId,
    dataBase: '/gcs/',
    probePmtiles: false,
    exposeGlobal: true
  });
  window.__maplibreInfra = infraApi;
  wired.infra = true;
  // Chờ mount CN (trần thời gian — local thiếu /gcs không được treo boot / menu / axes).
  try {
    await Promise.race([
      infraApi.ready,
      new Promise((resolve) => setTimeout(resolve, 8000))
    ]);
  } catch (err) {
    console.warn('[maplibre-wire] infra CN mount', err);
  }

  // Ký hiệu cầu (module riêng) — GeoJSON tĩnh public/data/bridges/.
  let bridgesApi = null;
  try {
    const { initBridgeLayer } = await import('./bridgeLayer.js');
    bridgesApi = initBridgeLayer(map, {
      beforeId,
      maplibregl: window.maplibregl,
      visible: false,
      exposeGlobal: true
    });
    wired.bridges = true;
    try {
      await Promise.race([
        bridgesApi.ready,
        new Promise((resolve) => setTimeout(resolve, 5000))
      ]);
    } catch (err) {
      console.warn('[maplibre-wire] bridges ready', err);
    }
  } catch (err) {
    console.warn('[maplibre-wire] bridges', err);
  }

  const ensureLots = async () => lotsApi;
  const ensureInfra = async () => infraApi;
  const ensureTools = async () => toolsApi;
  const ensureBridges = async () => bridgesApi;

  // buildings3d: deferUntilIdle + chỉ show khi z≥15 (không tranh tile màu đầu).
  const wireBuildings = async () => {
    const { initBuildings3D } = await import('./buildings3d/index.js');
    const url = manifest.urls?.[BUILDINGS3D_FALLBACK_KEY]
      || `/gcs/maplibre/buildings3d.${BUILDINGS3D_FALLBACK_HASH}.pmtiles`;
    const b3d = initBuildings3D(map, {
      manifest,
      url,
      beforeId,
      deferUntilIdle: true,
      exposeGlobal: true,
      atmosphere: true
    });
    if (!window.__maplibreBuildings3d) {
      window.__maplibreBuildings3d = { api: b3d, map };
    }
    wired.buildings3d = true;
    if (window.__maplibreProto) window.__maplibreProto.buildings3d = b3d;

    // «Xem 3D» (pitchMode) → fill-extrusion. Pitch 0 + #chk_gba → gbaFootprintGl 2D
    // (tô bán trong suốt + viền nâu + nhãn tầng) — không bật extrusion đặc kem.
    const pitchMode = () => !!window.__maplibreBuildings3d?.pitchMode;
    const maybeShow = () => {
      if (pitchMode()) {
        if (map.getZoom() < 15) {
          try { map.easeTo({ zoom: 15, pitch: Math.max(map.getPitch() || 0, 45), duration: 0 }); } catch { /* */ }
        }
        b3d.show?.();
        return;
      }
      b3d.hide?.();
    };
    const chkGba = document.getElementById('chk_gba');
    if (chkGba && !chkGba.dataset.mlB3d) {
      chkGba.dataset.mlB3d = '1';
      chkGba.addEventListener('change', maybeShow);
    }
    map.on('zoomend', maybeShow);
    scheduleIdle(maybeShow, 2000);
    return b3d;
  };
  scheduleIdle(() => { wireBuildings().catch((err) => console.warn('[maplibre-wire] 3d', err)); }, 400);

  if (window.__maplibreProto) {
    Object.assign(window.__maplibreProto, {
      wire: wired,
      printA3,
      printApi,
      lotsApi,
      infraApi,
      toolsApi,
      bridgesApi,
      ensureLots,
      ensureInfra,
      ensureTools,
      ensureBridges
    });
  }

  closeIntro();
  return { ok: true, wired, printA3, ensureLots, ensureInfra, ensureTools, ensureBridges };
}
