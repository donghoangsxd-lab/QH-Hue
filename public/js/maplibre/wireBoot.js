/**
 * Gắn module MapLibre đã merge (lots / infra / tools / print / buildings3d) vào boot.
 * Lazy/defer: không chặn measurePaint màu đầu; buildings3d deferUntilIdle + minzoom 15;
 * infra/lots chỉ import khi bật lớp / sau idle.
 */

import { ANCHOR } from './style.js';
import { downloadA3Png } from './printA3.js';
import { DATA_MANIFEST } from '../dataManifest.js';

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

function resolveMaplibreManifest() {
  if (window.__maplibreManifest) return window.__maplibreManifest;
  if (window.__dataManifest) return window.__dataManifest;
  const files = { ...(DATA_MANIFEST || {}) };
  if (!Object.keys(files).some((k) => /buildings3d\./.test(k))) {
    files[BUILDINGS3D_FALLBACK_KEY] = BUILDINGS3D_FALLBACK_HASH;
  }
  const layers = {
    buildings3d: {
      key: BUILDINGS3D_FALLBACK_KEY,
      hash: BUILDINGS3D_FALLBACK_HASH,
      minzoom: 15,
      maxzoom: 16,
      sourceLayers: ['bldg', 'parts', 'thieu'],
      promoteId: 'id'
    }
  };
  // GCS path (Worker /gcs/maplibre/…) — app không gọi thẳng storage.googleapis.com
  const manifest = {
    files,
    layers,
    urls: {
      [BUILDINGS3D_FALLBACK_KEY]: `/gcs/maplibre/buildings3d.${BUILDINGS3D_FALLBACK_HASH}.pmtiles`
    }
  };
  window.__maplibreManifest = manifest;
  return manifest;
}

function setPrintPreview(open) {
  const root = document.getElementById('printPreview');
  if (!root) return false;
  root.hidden = !open;
  if (open) root.style.display = '';
  const btn = document.getElementById('btnPrintA3');
  btn?.classList.toggle('active', open);
  btn?.setAttribute('aria-pressed', open ? 'true' : 'false');
  return true;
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

  const manifest = resolveMaplibreManifest();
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

  const onPrintClick = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    const root = document.getElementById('printPreview');
    const willOpen = !root || root.hidden || getComputedStyle(root).display === 'none';
    setPrintPreview(willOpen);
  };
  document.getElementById('btnPrintA3')?.addEventListener('click', onPrintClick);
  document.getElementById('btnPrintClose')?.addEventListener('click', () => setPrintPreview(false));

  const { initTools } = await import('./tools/index.js');
  const toolsApi = initTools(map, {});
  window.__maplibreTools = toolsApi;
  wired.tools = true;

  const activateTool = (name) => toolsApi.activate(name);
  document.getElementById('btnMeasureDist')?.addEventListener('click', () => activateTool('measure-distance'));
  document.getElementById('btnMeasureArea')?.addEventListener('click', () => activateTool('measure-area'));
  document.getElementById('btnSketch')?.addEventListener('click', () => {
    const pal = document.getElementById('sketchPalette');
    const open = !pal || pal.hidden || getComputedStyle(pal).display === 'none';
    setSketchPalette(open);
    if (open) activateTool('sketch-polygon');
    else toolsApi.deactivate?.();
  });
  document.getElementById('btnSketchClose')?.addEventListener('click', () => {
    setSketchPalette(false);
    toolsApi.deactivate?.();
  });

  const { initLotInteraction } = await import('./lots/index.js');
  try { ctx.clickApi?.clear?.(); } catch { /* */ }
  const oldHost = document.getElementById('maplibreLotPopup');
  if (oldHost) {
    oldHost.style.display = 'none';
    oldHost.innerHTML = '';
    oldHost.setAttribute('hidden', '');
  }
  const lotsApi = initLotInteraction(map, {
    layerIds: paintInfo?.layerIds || null,
    plans,
    exposeGlobal: true
  });
  window.__maplibreLots = window.__maplibreLots || { api: lotsApi, version: 6 };
  wired.lots = true;

  // Infra: GeoJSON analysis layers (nhẹ); PMTiles chuyên ngành không probe lúc boot.
  const { initInfra } = await import('./infra/index.js');
  const infraApi = initInfra(map, {
    manifest,
    beforeId,
    probePmtiles: false,
    exposeGlobal: true
  });
  window.__maplibreInfra = infraApi;
  wired.infra = true;

  const ensureLots = async () => lotsApi;
  const ensureInfra = async () => infraApi;
  const ensureTools = async () => toolsApi;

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

    const maybeShow = () => {
      if (map.getZoom() < 15) {
        b3d.hide?.();
        return;
      }
      b3d.show?.();
    };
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
      ensureLots,
      ensureInfra,
      ensureTools
    });
  }

  closeIntro();
  return { ok: true, wired, printA3, ensureLots, ensureInfra, ensureTools };
}
