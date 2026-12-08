/**
 * MapLibre STEP 6 — tương tác lô (chọn, thẻ, multi-pick, thống kê %, chép, mật độ, định vị, tìm).
 *
 * Gắn sau khi style/planning sẵn sàng:
 *   import { initLotInteraction } from './lots/index.js';
 *   const lots = initLotInteraction(map, { layerIds, sourceIds, plans });
 *   // … lots.destroy()
 *
 * Không sửa boot.js trong PR này — wire 3–5 dòng sau khi bước 5 merge (xem docs/maplibre-lots.md).
 */

import { PROTO_PLANS } from '../plans.js';
import { featurePriority, planningQueryLayers } from '../planning.js';
import { pickTopFeature } from './pick.js';
import { createSelectionStore } from './selection.js';
import { singleLotCardHtml, multiLotCardHtml, bindCardUi } from './card.js';
import { attachLotTools, searchRenderedLots, lotCenterLngLat } from './tools.js';

const HOST_ID = 'maplibreLotPopup';
const OUTLINE_SOURCE = 'maplibre-lots-outline';
const OUTLINE_FILL = 'maplibre-lots-outline-fill';
const OUTLINE_LINE = 'maplibre-lots-outline-line';
const OUTLINE_HOVER = 'maplibre-lots-outline-hover';

function ensureHost() {
  let host = document.getElementById(HOST_ID);
  if (host) return host;
  host = document.createElement('div');
  host.id = HOST_ID;
  host.className = 'land-lot-popup dock-card maplibre-lots-host';
  host.style.cssText = [
    'position:absolute',
    'z-index:5000',
    'max-width:min(360px,92vw)',
    'pointer-events:auto',
    'display:none',
    'background:var(--bg-dark,#0f172a)',
    'color:var(--text-main,#e2e8f0)',
    'border:1px solid var(--border-color,#334155)',
    'border-radius:10px',
    'box-shadow:0 8px 28px rgba(0,0,0,.35)',
    'font:13px/1.45 var(--font-ui,system-ui,sans-serif)',
    'overflow:hidden'
  ].join(';');
  const mapEl = document.getElementById('map') || document.body;
  if (getComputedStyle(mapEl).position === 'static') {
    mapEl.style.position = 'relative';
  }
  mapEl.appendChild(host);
  return host;
}

function placeHost(host, point) {
  const pad = 12;
  const w = host.offsetWidth || 280;
  const h = host.offsetHeight || 200;
  const mapEl = document.getElementById('map');
  const mw = mapEl?.clientWidth || window.innerWidth;
  const mh = mapEl?.clientHeight || window.innerHeight;
  let left = point.x + pad;
  let top = point.y + pad;
  if (left + w > mw - 8) left = Math.max(8, point.x - w - pad);
  if (top + h > mh - 8) top = Math.max(8, point.y - h - pad);
  host.style.left = `${Math.round(left)}px`;
  host.style.top = `${Math.round(top)}px`;
  host.style.display = 'block';
}

function hideHost(host) {
  if (!host) return;
  host.style.display = 'none';
  host.innerHTML = '';
}

function ensureOutlineLayers(map) {
  if (!map.getSource(OUTLINE_SOURCE)) {
    map.addSource(OUTLINE_SOURCE, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });
  }
  if (!map.getLayer(OUTLINE_FILL)) {
    map.addLayer({
      id: OUTLINE_FILL,
      type: 'fill',
      source: OUTLINE_SOURCE,
      filter: ['==', ['get', 'role'], 'sel'],
      paint: {
        'fill-color': '#38bdf8',
        'fill-opacity': 0.12
      }
    });
  }
  if (!map.getLayer(OUTLINE_LINE)) {
    map.addLayer({
      id: OUTLINE_LINE,
      type: 'line',
      source: OUTLINE_SOURCE,
      filter: ['==', ['get', 'role'], 'sel'],
      paint: {
        'line-color': '#38bdf8',
        'line-width': 2.5,
        'line-opacity': 0.95
      }
    });
  }
  if (!map.getLayer(OUTLINE_HOVER)) {
    map.addLayer({
      id: OUTLINE_HOVER,
      type: 'line',
      source: OUTLINE_SOURCE,
      filter: ['==', ['get', 'role'], 'hover'],
      paint: {
        'line-color': '#f8fafc',
        'line-width': 1.5,
        'line-opacity': 0.7
      }
    });
  }
}

function setOutlineData(map, { selectedFeats = [], hoverFeat = null } = {}) {
  if (!map?.getSource(OUTLINE_SOURCE)) return;
  const features = [];
  for (const f of selectedFeats) {
    if (!f?.geometry) continue;
    features.push({
      type: 'Feature',
      properties: { role: 'sel' },
      geometry: f.geometry
    });
  }
  if (hoverFeat?.geometry) {
    features.push({
      type: 'Feature',
      properties: { role: 'hover' },
      geometry: hoverFeat.geometry
    });
  }
  map.getSource(OUTLINE_SOURCE).setData({ type: 'FeatureCollection', features });
}

function removeOutlineLayers(map) {
  for (const id of [OUTLINE_HOVER, OUTLINE_LINE, OUTLINE_FILL]) {
    if (map.getLayer(id)) {
      try { map.removeLayer(id); } catch { /* */ }
    }
  }
  if (map.getSource(OUTLINE_SOURCE)) {
    try { map.removeSource(OUTLINE_SOURCE); } catch { /* */ }
  }
}

/**
 * @param {import('maplibre-gl').Map} map
 * @param {object} opts
 * @param {string[]} [opts.layerIds] — lớp fill để query (mặc định planningQueryLayers)
 * @param {string[]} [opts.sourceIds]
 * @param {object[]} [opts.plans]
 * @param {string} [opts.sourceLayer='lots']
 * @param {boolean} [opts.includeSuperseded=false]
 * @param {(feat, plans)=>number} [opts.getPriority]
 * @param {(ctx)=>void} [opts.onBuildup]
 * @param {(ctx)=>void} [opts.onLocate]
 * @param {boolean} [opts.exposeGlobal=true] — gắn window.__maplibreLots
 * @returns {{ destroy(): void, clear(): void, search(q: string): object, getSelection(): object[] }}
 */
export function initLotInteraction(map, opts = {}) {
  if (!map) throw new Error('initLotInteraction: cần map MapLibre');

  const plans = opts.plans || PROTO_PLANS;
  const sourceLayer = opts.sourceLayer || 'lots';
  const includeSuperseded = !!opts.includeSuperseded;
  const getPriority = opts.getPriority || ((feat, pl) => featurePriority(feat, pl));
  const resolveLayers = () => {
    const fromOpt = Array.isArray(opts.layerIds) ? opts.layerIds : null;
    const ids = fromOpt || (typeof planningQueryLayers === 'function' ? planningQueryLayers() : []);
    return ids.filter((id) => map.getLayer(id));
  };

  const host = ensureHost();
  let toolsCleanup = () => {};
  let destroyed = false;
  let lastHoverFeat = null;

  try { ensureOutlineLayers(map); } catch { /* style chưa load — thử lại khi click */ }

  const store = createSelectionStore({ map, sourceLayer, plans });

  const pickOpts = {
    plans,
    getPriority,
    includeSuperseded
  };

  function queryAt(point) {
    const layers = resolveLayers();
    if (!layers.length) return [];
    try {
      return map.queryRenderedFeatures(point, { layers });
    } catch {
      return [];
    }
  }

  function renderPopup(mode, point) {
    toolsCleanup();
    toolsCleanup = () => {};
    const lots = store.selectedLots();
    if (!lots.length || mode === 'empty') {
      hideHost(host);
      setOutlineData(map, { selectedFeats: [], hoverFeat: lastHoverFeat });
      return;
    }

    if (mode === 'multi' || lots.length >= 2) {
      const { html } = multiLotCardHtml(lots, { pickLevel: store.pickLevel });
      host.innerHTML = html;
      host.classList.add('land-lot-popup', 'dock-card');
      host.classList.remove('pp-located', 'pp-has-cite', 'pp-has-buildup');
      bindCardUi(host);
      placeHost(host, point || { x: 24, y: 24 });
      setOutlineData(map, {
        selectedFeats: lots.map((l) => l.feat).filter(Boolean),
        hoverFeat: lastHoverFeat
      });
      return;
    }

    const feat = lots[0].feat;
    const { html } = singleLotCardHtml(feat, plans);
    host.innerHTML = html;
    bindCardUi(host);
    toolsCleanup = attachLotTools(host, {
      feat,
      plans,
      map,
      onBuildup: opts.onBuildup,
      onLocate: opts.onLocate
    }) || (() => {});
    placeHost(host, point || { x: 24, y: 24 });
    setOutlineData(map, {
      selectedFeats: [feat].filter(Boolean),
      hoverFeat: lastHoverFeat
    });
  }

  const onClick = (e) => {
    if (destroyed) return;
    // Kéo bản đồ: MapLibre không fire click khi drag đủ xa — vẫn chặn nếu đang đo/công cụ.
    if (e?.originalEvent?.defaultPrevented) return;
    try { ensureOutlineLayers(map); } catch { /* */ }
    const feats = queryAt(e.point);
    const top = pickTopFeature(feats, pickOpts);
    const mode = store.applyClick(top, e);
    // Chặn listener prototype (bindLotClick) cùng map khi cả hai còn gắn tạm.
    try {
      e.originalEvent?.stopImmediatePropagation?.();
      e.originalEvent?.stopPropagation?.();
      e.preventDefault?.();
    } catch { /* */ }
    renderPopup(mode, e.point);
  };

  const onMove = (e) => {
    if (destroyed) return;
    const feats = queryAt(e.point);
    const top = pickTopFeature(feats, pickOpts);
    if (!top) {
      store.clearHover();
      lastHoverFeat = null;
      map.getCanvas().style.cursor = '';
      setOutlineData(map, {
        selectedFeats: store.selectedLots().map((l) => l.feat).filter(Boolean),
        hoverFeat: null
      });
      return;
    }
    store.setHover(top);
    lastHoverFeat = top;
    map.getCanvas().style.cursor = 'pointer';
    setOutlineData(map, {
      selectedFeats: store.selectedLots().map((l) => l.feat).filter(Boolean),
      hoverFeat: top
    });
  };

  const onLeave = () => {
    store.clearHover();
    lastHoverFeat = null;
    map.getCanvas().style.cursor = '';
    setOutlineData(map, {
      selectedFeats: store.selectedLots().map((l) => l.feat).filter(Boolean),
      hoverFeat: null
    });
  };

  map.on('click', onClick);
  map.on('mousemove', onMove);
  map.getCanvas().addEventListener('mouseleave', onLeave);

  const api = {
    /** Gỡ listener + outline + thẻ. */
    destroy() {
      if (destroyed) return;
      destroyed = true;
      map.off('click', onClick);
      map.off('mousemove', onMove);
      map.getCanvas().removeEventListener('mouseleave', onLeave);
      toolsCleanup();
      store.clearAll();
      hideHost(host);
      removeOutlineLayers(map);
      if (window.__maplibreLots?.api === api) {
        try { delete window.__maplibreLots; } catch { window.__maplibreLots = null; }
      }
    },
    clear() {
      store.clearAll();
      toolsCleanup();
      hideHost(host);
      setOutlineData(map, {});
    },
    search(query) {
      return searchRenderedLots(map, {
        query,
        layerIds: resolveLayers(),
        plans
      });
    },
    getSelection() {
      return store.selectedLots();
    },
    layerIds: resolveLayers,
    /** Chọn programatically (smoke / deep-link). */
    selectFeature(feat, { multi = false, point } = {}) {
      const event = multi ? { originalEvent: { shiftKey: true } } : {};
      const mode = store.applyClick(feat, event);
      const pt = point || (() => {
        const c = lotCenterLngLat(feat);
        if (!c) return { x: 40, y: 40 };
        const p = map.project([c.lng, c.lat]);
        return { x: p.x, y: p.y };
      })();
      renderPopup(mode, pt);
      return mode;
    },
    host,
    store
  };

  if (opts.exposeGlobal !== false) {
    window.__maplibreLots = {
      api,
      version: 6,
      layerIds: () => resolveLayers(),
      sourceIds: opts.sourceIds || null
    };
  }

  return api;
}

export { pickTopFeature, isSupersededHidden, featurePickScore, lotPickLevel } from './pick.js';
export { areaM2FromProps, planMetricsFromProps } from './area.js';
export { singleLotCardHtml, multiLotCardHtml } from './card.js';
export { searchRenderedLots } from './tools.js';
