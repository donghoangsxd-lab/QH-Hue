/**
 * MapLibre — ký hiệu cầu «] [» (hai nét đối xứng qua tim + loe ra ngoài).
 * Module riêng: không sửa symbology/icon/nhãn chung.
 * Hình học nét biên/loe tính sẵn (mét) trong build-bridges — không dùng line-offset
 * (tránh lệch cùng một phía). Màu trắng #ffffff, nét dày trên vệ tinh.
 * Chỉ hiện khi trục HTKT + lớp cn_giao_thong bật (xem axisLayers / axesUi).
 */

import { isSketchSessionActive } from './sketchSession.js';

export const BRIDGE_SRC = 'bridges-body';
export const BRIDGE_SIDES_SRC = 'bridges-sides';
export const BRIDGE_FLARE_SRC = 'bridges-flare';
export const BRIDGE_LAYER_SIDES = 'bridges-sides-line';
export const BRIDGE_LAYER_SIDES_CASING = 'bridges-sides-casing';
export const BRIDGE_LAYER_FLARE = 'bridges-flare-line';
export const BRIDGE_LAYER_FLARE_CASING = 'bridges-flare-casing';
export const BRIDGE_LAYER_HIT = 'bridges-hit';

/** Alias cũ (axisLayers) — cùng lớp nét biên. */
export const BRIDGE_LAYER_LEFT = BRIDGE_LAYER_SIDES;
export const BRIDGE_LAYER_RIGHT = BRIDGE_LAYER_SIDES;

const BRIDGE_COLOR = '#ffffff';
/** Viền tối dưới nét trắng — đọc được trên mặt cầu sáng. */
const CASING_COLOR = '#0b1220';
const MINZOOM = 14;

const WIDTH_EXPR = [
  'interpolate',
  ['linear'],
  ['zoom'],
  14, 3,
  17, 5,
  19, 7
];

const CASING_WIDTH_EXPR = [
  'interpolate',
  ['linear'],
  ['zoom'],
  14, 5,
  17, 8,
  19, 11
];

const DRAW_LAYER_IDS = [
  BRIDGE_LAYER_SIDES_CASING,
  BRIDGE_LAYER_FLARE_CASING,
  BRIDGE_LAYER_SIDES,
  BRIDGE_LAYER_FLARE,
  BRIDGE_LAYER_HIT
];

function emptyFc() {
  return { type: 'FeatureCollection', features: [] };
}

async function bridgeUrls() {
  try {
    const { withDataVersion } = await import('../dataManifest.js');
    return {
      body: withDataVersion('data/bridges/bridges.geojson'),
      sides: withDataVersion('data/bridges/bridges-sides.geojson'),
      flare: withDataVersion('data/bridges/bridges-flare.geojson')
    };
  } catch {
    return {
      body: 'data/bridges/bridges.geojson',
      sides: 'data/bridges/bridges-sides.geojson',
      flare: 'data/bridges/bridges-flare.geojson'
    };
  }
}

async function fetchFc(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}

function ensureSource(map, id, data) {
  const src = map.getSource(id);
  if (src && typeof src.setData === 'function') {
    src.setData(data || emptyFc());
    return;
  }
  map.addSource(id, { type: 'geojson', data: data || emptyFc(), lineMetrics: false });
}

function addLine(map, spec, beforeId) {
  if (map.getLayer(spec.id)) return;
  if (beforeId && map.getLayer(beforeId)) map.addLayer(spec, beforeId);
  else map.addLayer(spec);
}

function popupHtml(p) {
  const rows = [
    ['Tên', p.ten || 'Cầu'],
    ['Chiều dài', p.dai_m != null ? `${p.dai_m} m` : null],
    ['Bề rộng (nét)', p.be_rong_m != null ? `${p.be_rong_m} m` : null],
    ['Xã/phường', p.xa_phuong],
    ['Nguồn', p.nguon],
    ['Cách dựng', p.cach_dung],
    ['ID', p.bridge_id]
  ].filter(([, v]) => v != null && String(v).trim() !== '');
  const body = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${String(v)}</dd></div>`).join('');
  return `<div class="maplibre-bridge-card land-popup"><h4>${p.ten || 'Cầu'}</h4><dl>${body}</dl></div>`;
}

/**
 * @param {import('maplibre-gl').Map} map
 * @param {{ beforeId?: string, maplibregl?: any, visible?: boolean }} [opts]
 */
export function initBridgeLayer(map, opts = {}) {
  if (!map) return { ok: false, reason: 'no-map' };
  const beforeId = opts.beforeId || 'slot-tools';
  // Mặc định ẩn — chỉ bật khi trục HTKT + lớp giao thông.
  const visible = opts.visible === true;
  let destroyed = false;
  let popup = null;

  const setVisible = (on) => {
    for (const id of DRAW_LAYER_IDS) {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
      }
    }
  };

  const mountLayers = () => {
    const vis = visible ? 'visible' : 'none';
    const lineLayout = {
      visibility: vis,
      'line-cap': 'butt',
      'line-join': 'miter'
    };
    // Casing trước (dưới), nét trắng sau — tương phản trên mặt cầu sáng.
    addLine(map, {
      id: BRIDGE_LAYER_SIDES_CASING,
      type: 'line',
      source: BRIDGE_SIDES_SRC,
      minzoom: MINZOOM,
      layout: lineLayout,
      paint: {
        'line-color': CASING_COLOR,
        'line-width': CASING_WIDTH_EXPR,
        'line-opacity': 0.9
      }
    }, beforeId);
    addLine(map, {
      id: BRIDGE_LAYER_FLARE_CASING,
      type: 'line',
      source: BRIDGE_FLARE_SRC,
      minzoom: MINZOOM,
      layout: lineLayout,
      paint: {
        'line-color': CASING_COLOR,
        'line-width': CASING_WIDTH_EXPR,
        'line-opacity': 0.9
      }
    }, beforeId);
    addLine(map, {
      id: BRIDGE_LAYER_SIDES,
      type: 'line',
      source: BRIDGE_SIDES_SRC,
      minzoom: MINZOOM,
      layout: lineLayout,
      paint: {
        'line-color': BRIDGE_COLOR,
        'line-width': WIDTH_EXPR,
        'line-opacity': 0.98
      }
    }, beforeId);
    addLine(map, {
      id: BRIDGE_LAYER_FLARE,
      type: 'line',
      source: BRIDGE_FLARE_SRC,
      minzoom: MINZOOM,
      layout: lineLayout,
      paint: {
        'line-color': BRIDGE_COLOR,
        'line-width': WIDTH_EXPR,
        'line-opacity': 0.98
      }
    }, beforeId);
    addLine(map, {
      id: BRIDGE_LAYER_HIT,
      type: 'line',
      source: BRIDGE_SRC,
      minzoom: MINZOOM,
      layout: {
        visibility: vis,
        'line-cap': 'round',
        'line-join': 'round'
      },
      paint: {
        'line-color': BRIDGE_COLOR,
        'line-width': 16,
        'line-opacity': 0
      }
    }, beforeId);
  };

  const onClick = (e) => {
    if (isSketchSessionActive()) return;
    const f = e.features?.[0];
    if (!f?.properties) return;
    const maplibregl = opts.maplibregl || window.maplibregl;
    if (!maplibregl?.Popup) return;
    if (popup) {
      try { popup.remove(); } catch { /* */ }
      popup = null;
    }
    popup = new maplibregl.Popup({
      closeButton: true,
      closeOnClick: true,
      maxWidth: '320px',
      className: 'maplibre-bridge-popup'
    })
      .setLngLat(e.lngLat)
      .setHTML(popupHtml(f.properties))
      .addTo(map);
  };

  const ready = (async () => {
    const urls = await bridgeUrls();
    const [body, sides, flare] = await Promise.all([
      fetchFc(urls.body).catch(() => emptyFc()),
      fetchFc(urls.sides).catch(() => emptyFc()),
      fetchFc(urls.flare).catch(() => emptyFc())
    ]);
    if (destroyed) return { ok: false, reason: 'destroyed' };
    ensureSource(map, BRIDGE_SRC, body);
    ensureSource(map, BRIDGE_SIDES_SRC, sides);
    ensureSource(map, BRIDGE_FLARE_SRC, flare);
    mountLayers();
    map.on('click', BRIDGE_LAYER_HIT, onClick);
    map.on('mouseenter', BRIDGE_LAYER_HIT, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', BRIDGE_LAYER_HIT, () => { map.getCanvas().style.cursor = ''; });
    return {
      ok: true,
      n: (body.features || []).length,
      color: BRIDGE_COLOR,
      minzoom: MINZOOM
    };
  })();

  const destroy = () => {
    destroyed = true;
    try { map.off('click', BRIDGE_LAYER_HIT, onClick); } catch { /* */ }
    if (popup) {
      try { popup.remove(); } catch { /* */ }
      popup = null;
    }
    for (const id of [...DRAW_LAYER_IDS].reverse()) {
      if (map.getLayer(id)) {
        try { map.removeLayer(id); } catch { /* */ }
      }
    }
    for (const id of [BRIDGE_FLARE_SRC, BRIDGE_SIDES_SRC, BRIDGE_SRC]) {
      if (map.getSource(id)) {
        try { map.removeSource(id); } catch { /* */ }
      }
    }
  };

  const api = { ready, setVisible, destroy, color: BRIDGE_COLOR, minzoom: MINZOOM };
  if (opts.exposeGlobal !== false) {
    window.__maplibreBridges = api;
  }
  return api;
}

export default initBridgeLayer;
