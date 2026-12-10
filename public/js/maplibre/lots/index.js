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
import { attachLotTools, searchRenderedLots } from './tools.js';
import {
  ensureLotPanelHost,
  setLotPanelHtml,
  hideLotPanel,
  injectPanelCss,
  repairLotPanelShell
} from './panel.js';

const OUTLINE_SOURCE = 'maplibre-lots-outline';
const OUTLINE_FILL = 'maplibre-lots-outline-fill';
const OUTLINE_LINE = 'maplibre-lots-outline-line';
const OUTLINE_LINE_OUTER = 'maplibre-lots-outline-line-outer';
const OUTLINE_HOVER = 'maplibre-lots-outline-hover';

function ensureOutlineLayers(map) {
  if (!map.getSource(OUTLINE_SOURCE)) {
    map.addSource(OUTLINE_SOURCE, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });
  }
  // Parity Leaflet LOT_EDGE / LOT_HOVER: nét trắng mép ngoài, không tô, không quầng cyan.
  // FILL/LINE ẩn hẳn — opacity 0 vẫn che OUTER trên WebGL nếu đứng trên.
  if (!map.getLayer(OUTLINE_FILL)) {
    map.addLayer({
      id: OUTLINE_FILL,
      type: 'fill',
      source: OUTLINE_SOURCE,
      filter: ['==', ['get', 'role'], 'sel'],
      layout: { visibility: 'none' },
      paint: {
        'fill-color': '#ffffff',
        'fill-opacity': 0
      }
    });
  } else {
    try { map.setLayoutProperty(OUTLINE_FILL, 'visibility', 'none'); } catch { /* */ }
  }
  if (!map.getLayer(OUTLINE_LINE_OUTER)) {
    map.addLayer({
      id: OUTLINE_LINE_OUTER,
      type: 'line',
      source: OUTLINE_SOURCE,
      filter: ['==', ['get', 'role'], 'sel'],
      layout: { 'line-join': 'round', 'line-cap': 'butt' },
      paint: {
        'line-color': '#ffffff',
        'line-width': 5,
        'line-opacity': 1
      }
    });
  } else {
    try {
      map.setPaintProperty(OUTLINE_LINE_OUTER, 'line-color', '#ffffff');
      map.setPaintProperty(OUTLINE_LINE_OUTER, 'line-width', 5);
      map.setPaintProperty(OUTLINE_LINE_OUTER, 'line-opacity', 1);
      map.setLayoutProperty(OUTLINE_LINE_OUTER, 'visibility', 'visible');
    } catch { /* */ }
  }
  if (!map.getLayer(OUTLINE_LINE)) {
    map.addLayer({
      id: OUTLINE_LINE,
      type: 'line',
      source: OUTLINE_SOURCE,
      filter: ['==', ['get', 'role'], 'sel'],
      layout: { 'line-join': 'round', 'line-cap': 'butt', visibility: 'none' },
      paint: {
        'line-color': '#ffffff',
        'line-width': 5,
        'line-opacity': 0
      }
    });
  } else {
    try { map.setLayoutProperty(OUTLINE_LINE, 'visibility', 'none'); } catch { /* */ }
  }
  if (!map.getLayer(OUTLINE_HOVER)) {
    map.addLayer({
      id: OUTLINE_HOVER,
      type: 'line',
      source: OUTLINE_SOURCE,
      filter: ['==', ['get', 'role'], 'hover'],
      layout: { 'line-join': 'round', 'line-cap': 'butt' },
      paint: {
        'line-color': '#ffffff',
        'line-width': 3,
        'line-opacity': 1
      }
    });
  } else {
    try {
      map.setPaintProperty(OUTLINE_HOVER, 'line-color', '#ffffff');
      map.setPaintProperty(OUTLINE_HOVER, 'line-width', 3);
      map.setPaintProperty(OUTLINE_HOVER, 'line-opacity', 1);
    } catch { /* */ }
  }
  raiseOutlineLayers(map);
}

function raiseOutlineLayers(map) {
  // Không moveLayer FILL/LINE (ẩn / opacity 0). Trên cùng: HOVER rồi OUTER.
  for (const id of [OUTLINE_HOVER, OUTLINE_LINE_OUTER]) {
    if (!map.getLayer(id)) continue;
    try { map.moveLayer(id); } catch { /* */ }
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
  raiseOutlineLayers(map);
}

function removeOutlineLayers(map) {
  for (const id of [OUTLINE_HOVER, OUTLINE_LINE, OUTLINE_LINE_OUTER, OUTLINE_FILL]) {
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
    // Luôn lấy planningQueryLayers() sống (gồm QHC10 solid/pat mới mount + QHC25 vision).
    // Không khóa snapshot layerIds lúc wireBoot — trước đây QHC10 click chết vì thiếu id.
    const live = typeof planningQueryLayers === 'function' ? planningQueryLayers() : [];
    const fromOpt = Array.isArray(opts.layerIds) ? opts.layerIds : [];
    const ids = [...new Set([...live, ...fromOpt])];
    return ids.filter((id) => map.getLayer(id));
  };

  injectPanelCss();
  let toolsCleanup = () => {};
  let destroyed = false;
  let lastHoverFeat = null;
  const store = createSelectionStore({ map, sourceLayer, plans });

  const onPanelClose = () => {
    toolsCleanup();
    toolsCleanup = () => {};
    store.clearAll();
    hideLotPanel(host);
    setOutlineData(map, { selectedFeats: [], hoverFeat: lastHoverFeat });
  };
  const host = ensureLotPanelHost({ onClose: onPanelClose });

  try { ensureOutlineLayers(map); } catch { /* style chưa load — thử lại khi click */ }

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

  function renderPopup(mode) {
    toolsCleanup();
    toolsCleanup = () => {};
    // Prototype bindLotClick có thể đã phá shell cùng #maplibreLotPopup.
    repairLotPanelShell(host, { onClose: onPanelClose });
    const lots = store.selectedLots();
    if (!lots.length || mode === 'empty') {
      hideLotPanel(host);
      setOutlineData(map, { selectedFeats: [], hoverFeat: lastHoverFeat });
      return;
    }

    if (mode === 'multi' || lots.length >= 2) {
      const { html } = multiLotCardHtml(lots, { pickLevel: store.pickLevel });
      host.classList.remove('pp-located', 'pp-has-cite', 'pp-has-buildup');
      setLotPanelHtml(host, html, { onClose: onPanelClose });
      bindCardUi(host);
      setOutlineData(map, {
        selectedFeats: lots.map((l) => l.feat).filter(Boolean),
        hoverFeat: lastHoverFeat
      });
      return;
    }

    const feat = lots[0].feat;
    const { html } = singleLotCardHtml(feat, plans);
    setLotPanelHtml(host, html, { onClose: onPanelClose });
    bindCardUi(host);
    toolsCleanup = attachLotTools(host, {
      feat,
      plans,
      map,
      onBuildup: opts.onBuildup,
      onLocate: opts.onLocate
    }) || (() => {});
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
    // Không có lô → để handler ranh đồ án (schemeBridge) nhận click.
    if (!top) return;
    const mode = store.applyClick(top, e);
    // Chặn listener prototype (bindLotClick) cùng map khi cả hai còn gắn tạm.
    try {
      e.originalEvent?.stopImmediatePropagation?.();
      e.originalEvent?.stopPropagation?.();
      e.preventDefault?.();
    } catch { /* */ }
    renderPopup(mode);
    // Prototype bindLotClick cùng map có thể vừa mở #maplibreLotPopup — ẩn ngay.
    try {
      const proto = document.getElementById('maplibreLotPopup');
      if (proto) {
        proto.style.display = 'none';
        proto.hidden = true;
        proto.innerHTML = '';
      }
    } catch { /* */ }
  };

  let shotLock = false;
  const onMove = (e) => {
    if (destroyed) return;
    // Shot Playwright: khóa outline để mousemove không xóa viền trắng trước khi chụp.
    if (shotLock) return;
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
    if (shotLock) return;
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
    get _shotLock() { return shotLock; },
    set _shotLock(v) { shotLock = !!v; },
    /** Gỡ listener + outline + thẻ. */
    destroy() {
      if (destroyed) return;
      destroyed = true;
      map.off('click', onClick);
      map.off('mousemove', onMove);
      map.getCanvas().removeEventListener('mouseleave', onLeave);
      toolsCleanup();
      store.clearAll();
      hideLotPanel(host);
      removeOutlineLayers(map);
      if (window.__maplibreLots?.api === api) {
        try { delete window.__maplibreLots; } catch { window.__maplibreLots = null; }
      }
    },
    clear() {
      store.clearAll();
      toolsCleanup();
      hideLotPanel(host);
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
    selectFeature(feat, { multi = false } = {}) {
      const event = multi ? { originalEvent: { shiftKey: true } } : {};
      const mode = store.applyClick(feat, event);
      renderPopup(mode);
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
