/**
 * MapLibre — ký hiệu cầu «] [» (hai nét song song + vạch xòe đầu cầu).
 * Module riêng: không sửa symbology/icon/nhãn chung.
 * Màu nét: SECTOR_COLORS['giao-thong'] / CN_PAINT.cn_giao_thong = #0284c7
 * (Leaflet điểm GT cùng màu; chưa có mẫu TT16 line riêng cho cầu — chờ duyệt).
 * Độ dày tham chiếu mapEngine netWeight(Cầu)=3.2.
 */

import { SECTOR_COLORS } from './infra/constants.js';

export const BRIDGE_SRC = 'bridges-body';
export const BRIDGE_FLARE_SRC = 'bridges-flare';
export const BRIDGE_LAYER_LEFT = 'bridges-side-left';
export const BRIDGE_LAYER_RIGHT = 'bridges-side-right';
export const BRIDGE_LAYER_FLARE = 'bridges-flare-line';
export const BRIDGE_LAYER_HIT = 'bridges-hit';

const BRIDGE_COLOR = SECTOR_COLORS['giao-thong'] || '#0284c7';
const MINZOOM = 14;
const BODY_URL = 'data/bridges/bridges.geojson';
const FLARE_URL = 'data/bridges/bridges-flare.geojson';

/**
 * line-offset (px) theo nua_be_rong_m + zoom.
 * Hệ số hơi lớn hơn thuần m/px (lat ~16.5°) để hai nét tách được ở z14–16;
 * chờ duyệt nếu cần khít mét tuyệt đối.
 */
function offsetExpr(sign) {
  const half = ['coalesce', ['get', 'nua_be_rong_m'], 4];
  return [
    'interpolate',
    ['exponential', 2],
    ['zoom'],
    14, ['*', half, 0.55 * sign],
    15, ['*', half, 0.85 * sign],
    16, ['*', half, 1.25 * sign],
    17, ['*', half, 1.9 * sign],
    18, ['*', half, 2.8 * sign]
  ];
}

const WIDTH_EXPR = [
  'interpolate',
  ['linear'],
  ['zoom'],
  14, 1.6,
  16, 2.6,
  18, 3.4
];

function emptyFc() {
  return { type: 'FeatureCollection', features: [] };
}

async function fetchFc(url) {
  const res = await fetch(url, { cache: 'force-cache' });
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
  const visible = opts.visible !== false;
  let destroyed = false;
  let popup = null;

  const setVisible = (on) => {
    for (const id of [BRIDGE_LAYER_LEFT, BRIDGE_LAYER_RIGHT, BRIDGE_LAYER_FLARE, BRIDGE_LAYER_HIT]) {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
      }
    }
  };

  const mountLayers = () => {
    addLine(map, {
      id: BRIDGE_LAYER_LEFT,
      type: 'line',
      source: BRIDGE_SRC,
      minzoom: MINZOOM,
      layout: {
        visibility: visible ? 'visible' : 'none',
        'line-cap': 'butt',
        'line-join': 'miter'
      },
      paint: {
        'line-color': BRIDGE_COLOR,
        'line-width': WIDTH_EXPR,
        'line-opacity': 0.95,
        'line-offset': offsetExpr(1)
      }
    }, beforeId);

    addLine(map, {
      id: BRIDGE_LAYER_RIGHT,
      type: 'line',
      source: BRIDGE_SRC,
      minzoom: MINZOOM,
      layout: {
        visibility: visible ? 'visible' : 'none',
        'line-cap': 'butt',
        'line-join': 'miter'
      },
      paint: {
        'line-color': BRIDGE_COLOR,
        'line-width': WIDTH_EXPR,
        'line-opacity': 0.95,
        'line-offset': offsetExpr(-1)
      }
    }, beforeId);

    addLine(map, {
      id: BRIDGE_LAYER_FLARE,
      type: 'line',
      source: BRIDGE_FLARE_SRC,
      minzoom: MINZOOM,
      layout: {
        visibility: visible ? 'visible' : 'none',
        'line-cap': 'butt',
        'line-join': 'miter'
      },
      paint: {
        'line-color': BRIDGE_COLOR,
        'line-width': WIDTH_EXPR,
        'line-opacity': 0.95
      }
    }, beforeId);

    // Lớp hit rộng hơn để click dễ
    addLine(map, {
      id: BRIDGE_LAYER_HIT,
      type: 'line',
      source: BRIDGE_SRC,
      minzoom: MINZOOM,
      layout: {
        visibility: visible ? 'visible' : 'none',
        'line-cap': 'round',
        'line-join': 'round'
      },
      paint: {
        'line-color': BRIDGE_COLOR,
        'line-width': 14,
        'line-opacity': 0
      }
    }, beforeId);
  };

  const onClick = (e) => {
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
    const [body, flare] = await Promise.all([
      fetchFc(BODY_URL).catch(() => emptyFc()),
      fetchFc(FLARE_URL).catch(() => emptyFc())
    ]);
    if (destroyed) return { ok: false, reason: 'destroyed' };
    ensureSource(map, BRIDGE_SRC, body);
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
    for (const id of [BRIDGE_LAYER_HIT, BRIDGE_LAYER_FLARE, BRIDGE_LAYER_RIGHT, BRIDGE_LAYER_LEFT]) {
      if (map.getLayer(id)) {
        try { map.removeLayer(id); } catch { /* */ }
      }
    }
    for (const id of [BRIDGE_FLARE_SRC, BRIDGE_SRC]) {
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
