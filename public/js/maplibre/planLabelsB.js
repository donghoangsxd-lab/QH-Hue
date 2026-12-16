/**
 * Nhãn trục B (QHPK / QHCT / ranh đồ án) trên MapLibre.
 * Căn Leaflet: projectLayer.layoutLabels (.project-label) + qhctPhanLoLayer drawTile (mã lô).
 * Symbol trên PMTiles gộp + GeoJSON điểm nhãn đồ án; không rebuild tile.
 *
 * Lưu ý MapLibre: feature-state không dùng được trong layout text-field → short name
 * ghi vào GeoJSON nguồn plan-b-scheme-src.
 */

import { ANCHOR } from './style.js';
import { getPlanTenTomTat } from '../planKey.js';

export const SCHEME_SOURCE_ID = 'plan-b-scheme-src';
export const SCHEME_LABEL_ID = 'plan-b-scheme-label';
export const LOT_LABEL_IDS = {
  qhpk: 'plan-b-lot-label-qhpk',
  qhct: 'plan-b-lot-label-qhct'
};

/** Leaflet .project-label: 600 11px #f1f5f9 — MapLibre halo rộng thay pill DOM. */
const SCHEME_TEXT_SIZE = 11;
const SCHEME_TEXT_COLOR = '#f1f5f9';
const SCHEME_HALO = 'rgba(15, 23, 42, 0.85)';
const SCHEME_HALO_W = 2.2;
const SCHEME_PAD = 4;

/** Leaflet phân lô LABEL_ZOOM=17 → MapLibre z16 (tile 512). */
const LOT_MIN_ZOOM = 16;
const LOT_TEXT_SIZE = 10;
const LOT_TEXT_COLOR = '#0f172a';
const LOT_HALO = 'rgba(255,255,255,0.85)';
const LOT_HALO_W = 1.6;

const RANH_SOURCE = 'plan-ranh_do_an';
const RANH_LAYER = 'ranh';

let boundMap = null;
let paintInfoRef = null;
let ranhCap = null;
let idleHooked = false;
let rebuildTimer = 0;
let lastSchemeKey = '';

function beforeLabels(map) {
  if (map.getLayer(ANCHOR.labels)) return ANCHOR.labels;
  if (map.getLayer(ANCHOR.tools)) return ANCHOR.tools;
  return undefined;
}

/** Chỉ field ten_lo — không coalesce n/name (dễ kéo tên lớp GIS). */
function lotTextField() {
  return ['to-string', ['coalesce', ['get', 'ten_lo'], '']];
}

/**
 * Mã lô thật (5-OCT1, VH.C-02…): không khoảng trắng / dấu phẩy / cụm «Đất…» / «Đường…».
 * Tên loại đất chung («Đất giao thông», «Đất mặt nước», «Hồ, ao, đầm») → không ghi; màu đã đủ.
 */
function lotFilter() {
  const field = lotTextField();
  return [
    'all',
    ['!=', ['to-boolean', ['coalesce', ['get', 'bi_thay_the'], false]], true],
    ['>', ['length', field], 0],
    ['<=', ['length', field], 18],
    ['!', ['in', ' ', field]],
    ['!', ['in', ',', field]],
    ['!', ['in', 'Đất', field]],
    ['!', ['in', 'đất', field]],
    ['!', ['in', 'Đường', field]],
    ['!', ['in', 'đường', field]]
  ];
}

function ensureSchemeSource(map) {
  if (map.getSource(SCHEME_SOURCE_ID)) return true;
  map.addSource(SCHEME_SOURCE_ID, {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
    promoteId: 'id'
  });
  return true;
}

function ensureSchemeLabel(map) {
  ensureSchemeSource(map);
  if (map.getLayer(SCHEME_LABEL_ID)) return true;
  const before = beforeLabels(map);
  try {
    map.addLayer({
      id: SCHEME_LABEL_ID,
      type: 'symbol',
      source: SCHEME_SOURCE_ID,
      layout: {
        'text-field': ['coalesce', ['get', 'short'], ['get', 'name'], ''],
        'text-size': SCHEME_TEXT_SIZE,
        'text-font': ['Roboto Regular'],
        'text-anchor': 'center',
        'text-optional': true,
        'text-allow-overlap': false,
        'text-ignore-placement': false,
        'text-padding': SCHEME_PAD,
        'text-max-width': 14,
        'symbol-sort-key': ['-', ['to-number', ['coalesce', ['get', 'sort'], 0]]],
        visibility: 'none'
      },
      paint: {
        'text-color': SCHEME_TEXT_COLOR,
        'text-halo-color': SCHEME_HALO,
        'text-halo-width': SCHEME_HALO_W,
        'text-halo-blur': 0.2
      }
    }, before);
  } catch (err) {
    console.warn('[maplibre-labels-b] scheme layer', err);
    return false;
  }
  return true;
}

function ensureLotLabel(map, which) {
  const sid = which === 'qhct' ? 'plan-qhct_500' : 'plan-qhpk_2000';
  const lid = LOT_LABEL_IDS[which];
  if (!map.getSource(sid)) return false;
  if (map.getLayer(lid)) return true;
  const before = beforeLabels(map);
  try {
    map.addLayer({
      id: lid,
      type: 'symbol',
      source: sid,
      'source-layer': 'lots',
      minzoom: LOT_MIN_ZOOM,
      filter: lotFilter(),
      layout: {
        'text-field': lotTextField(),
        'text-size': LOT_TEXT_SIZE,
        'text-font': ['Roboto Regular'],
        'text-anchor': 'center',
        'text-optional': true,
        'text-allow-overlap': false,
        'text-padding': 2,
        'text-max-width': 8,
        'symbol-sort-key': [
          'to-number',
          ['coalesce', ['get', 'thu_tu_uu_tien'], 0]
        ],
        visibility: 'none'
      },
      paint: {
        'text-color': LOT_TEXT_COLOR,
        'text-halo-color': LOT_HALO,
        'text-halo-width': LOT_HALO_W
      }
    }, before);
  } catch (err) {
    console.warn('[maplibre-labels-b] lot layer', which, err);
    return false;
  }
  return true;
}

function isPlanOn(slug) {
  if (paintInfoRef?.isPlanVisible) {
    try { return !!paintInfoRef.isPlanVisible(slug); } catch { /* */ }
  }
  const map = boundMap;
  if (!map) return false;
  const probe = slug === 'ranh_do_an'
    ? 'plan-ranh_do_an-ranh'
    : `plan-${slug}-solid`;
  if (!map.getLayer(probe)) return !!map.getSource(`plan-${slug === 'ranh_do_an' ? 'ranh_do_an' : slug}`);
  try {
    return map.getLayoutProperty(probe, 'visibility') !== 'none';
  } catch {
    return true;
  }
}

function setVis(map, id, on) {
  if (!map.getLayer(id)) return;
  try {
    map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  } catch { /* */ }
}

function ringCentroid(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return null;
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x0, y0] = ring[j];
    const [x1, y1] = ring[i];
    const f = x0 * y1 - x1 * y0;
    a += f;
    cx += (x0 + x1) * f;
    cy += (y0 + y1) * f;
  }
  a *= 0.5;
  if (!Number.isFinite(a) || Math.abs(a) < 1e-12) {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const p of ring) {
      if (!p) continue;
      sx += p[0];
      sy += p[1];
      n += 1;
    }
    return n ? [sx / n, sy / n] : null;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

function geomPoint(geom) {
  if (!geom) return null;
  if (geom.type === 'Point') return geom.coordinates;
  if (geom.type === 'MultiPoint') return geom.coordinates?.[0] || null;
  if (geom.type === 'Polygon') return ringCentroid(geom.coordinates?.[0]);
  if (geom.type === 'MultiPolygon') {
    let best = null;
    let bestA = -1;
    for (const poly of geom.coordinates || []) {
      const ring = poly?.[0];
      if (!ring) continue;
      // Ưu tiên mảnh lớn hơn (xấp xỉ bbox).
      let minx = Infinity;
      let miny = Infinity;
      let maxx = -Infinity;
      let maxy = -Infinity;
      for (const [x, y] of ring) {
        if (x < minx) minx = x;
        if (y < miny) miny = y;
        if (x > maxx) maxx = x;
        if (y > maxy) maxy = y;
      }
      const a = (maxx - minx) * (maxy - miny);
      if (a > bestA) {
        bestA = a;
        best = ringCentroid(ring);
      }
    }
    return best;
  }
  return null;
}

function rebuildSchemePoints(map) {
  if (!map.getSource(RANH_SOURCE) || !map.getSource(SCHEME_SOURCE_ID)) return 0;
  let feats = [];
  try {
    feats = map.querySourceFeatures(RANH_SOURCE, { sourceLayer: RANH_LAYER }) || [];
  } catch {
    return 0;
  }
  const byId = new Map();
  for (const f of feats) {
    const props = f.properties || {};
    if (props.loai_dat === 'RANH_BBOX' || props.approximate) continue;
    const cap = String(props.cap || '');
    if (ranhCap && cap && cap !== ranhCap) continue;
    const id = props.id || props.ma_do_an || f.id;
    if (id == null || byId.has(String(id))) continue;
    const name = String(props.name || '').trim();
    if (!name) continue;
    const at = geomPoint(f.geometry);
    if (!at || !Number.isFinite(at[0]) || !Number.isFinite(at[1])) continue;
    const slug = String(props.ma_do_an || '').trim();
    const short = (slug ? getPlanTenTomTat(slug) : '') || name;
    byId.set(String(id), {
      type: 'Feature',
      properties: {
        id: String(id),
        name,
        short,
        cap,
        ma_do_an: props.ma_do_an || '',
        sort: Number(props.thu_tu_uu_tien) || 0
      },
      geometry: { type: 'Point', coordinates: at }
    });
  }
  const features = [...byId.values()];
  const key = `${ranhCap || '*'}|${features.length}|${features.slice(0, 3).map((x) => x.properties.short).join(',')}`;
  if (key === lastSchemeKey) return features.length;
  lastSchemeKey = key;
  try {
    map.getSource(SCHEME_SOURCE_ID).setData({ type: 'FeatureCollection', features });
  } catch (err) {
    console.warn('[maplibre-labels-b] setData', err);
  }
  return features.length;
}

function scheduleRebuild(map) {
  if (rebuildTimer) clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => {
    rebuildTimer = 0;
    try { rebuildSchemePoints(map); } catch { /* */ }
  }, 200);
}

export function syncPlanLabelsB(map = boundMap, opts = {}) {
  if (!map) return { ok: false };
  if (opts.cap !== undefined) ranhCap = opts.cap || null;
  if (opts.paintInfo) paintInfoRef = opts.paintInfo;

  ensureSchemeLabel(map);
  ensureLotLabel(map, 'qhpk');
  ensureLotLabel(map, 'qhct');

  const showScheme = isPlanOn('ranh_do_an') && !!map.getSource(RANH_SOURCE);
  setVis(map, SCHEME_LABEL_ID, showScheme);
  if (showScheme) scheduleRebuild(map);

  setVis(map, LOT_LABEL_IDS.qhpk, isPlanOn('qhpk_2000'));
  setVis(map, LOT_LABEL_IDS.qhct, isPlanOn('qhct_500'));

  return {
    ok: true,
    scheme: showScheme,
    lotQhpk: isPlanOn('qhpk_2000'),
    lotQhct: isPlanOn('qhct_500'),
    cap: ranhCap
  };
}

/**
 * @param {import('maplibre-gl').Map} map
 * @param {{ paintInfo?: object }} [ctx]
 */
export function initPlanLabelsB(map, ctx = {}) {
  if (!map) return { ok: false, reason: 'no-map' };
  boundMap = map;
  paintInfoRef = ctx.paintInfo || null;

  const run = () => {
    try { syncPlanLabelsB(map); } catch (err) {
      console.warn('[maplibre-labels-b]', err);
    }
  };

  if (!idleHooked) {
    idleHooked = true;
    map.on('idle', run);
    map.on('sourcedata', (e) => {
      if (!e.isSourceLoaded) return;
      const sid = String(e.sourceId || '');
      if (sid === RANH_SOURCE || sid === 'plan-qhpk_2000' || sid === 'plan-qhct_500') run();
    });
    map.on('moveend', () => {
      if (isPlanOn('ranh_do_an')) scheduleRebuild(map);
    });
  }

  try {
    const vis = paintInfoRef?.isPlanVisible?.bind(paintInfoRef);
    if (vis?.('qhct_500')) ranhCap = 'qhct';
    else if (vis?.('qhpk_2000')) ranhCap = 'qhpk';
    else if (vis?.('qhc_10000')) ranhCap = 'qhc';
  } catch { /* */ }

  run();
  window.__maplibrePlanLabelsB = {
    sync: (o) => syncPlanLabelsB(map, o),
    setCap: (cap) => syncPlanLabelsB(map, { cap }),
    rebuild: () => rebuildSchemePoints(map),
    ids: {
      scheme: SCHEME_LABEL_ID,
      schemeSource: SCHEME_SOURCE_ID,
      lots: { ...LOT_LABEL_IDS }
    }
  };
  return { ok: true };
}
