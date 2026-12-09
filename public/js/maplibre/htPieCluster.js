/**
 * Gom cụm điểm HTXH (trục D) trên MapLibre — khớp Leaflet mapEngine createRenderer pie.
 * Không dùng MarkerCluster khoảng cách: mỗi phường 1 pie theo nhóm; zoom thấp = 1 pie TP.
 * Zoom cao bung icon sprite `infra/icons.js` (lớp infra-ht-* sẵn có).
 *
 * Ngưỡng / cỡ / màu đúng mapEngine.js:
 *   PIE_MAX_ZOOM=12, PIE_CLICK_ZOOM=15, PIE_ICON_LIMIT=200,
 *   PIE_MIN_PX=22…PIE_MAX_PX=46, CITY_PIE_MAX_ZOOM=10, CITY_PIE_PX=64,
 *   BUFFER_COLORS, PIE_SLICE_GAP_DEG, PIE_GAP_COLOR.
 *
 * Trục E / F: Leaflet không pie-cluster điểm kiến trúc / đầu tư — không áp ở đây.
 */

import { state, ICON_GROUP_KEYS, layerType, ntKindOf } from '../state.js';
import { wardNameAt } from '../mapEngine.js';
import { browseState } from '../facetStore.js';
import {
  BUFFER_COLORS,
  FALLBACK_POINT,
  INFRA_BEFORE_DEFAULT,
  LAYER as INFRA_LAYER
} from './infra/constants.js';

/** Khớp mapEngine.js — không đổi. */
export const PIE_MAX_ZOOM = 12;
export const PIE_CLICK_ZOOM = 15;
export const PIE_ICON_LIMIT = 200;
export const PIE_MIN_PX = 22;
export const PIE_MAX_PX = 46;
export const PIE_SLICE_GAP_DEG = 1.6;
export const PIE_GAP_COLOR = 'rgba(15, 23, 42, 0.85)';
/** mapEngine CITY_PIE_MAX_ZOOM / CITY_PIE_PX / CITY_CENTER / CITY_NAME. */
export const CITY_PIE_MAX_ZOOM = 10;
export const CITY_PIE_PX = 64;
const CITY_CENTER = { lat: 16.4637, lng: 107.5905 };
const CITY_NAME = 'Thành phố Huế';

export const PIE_SRC = 'infra-ht-pie';
export const PIE_LAYER = 'infra-ht-pie';
export const PIE_LAYER_LABEL = 'infra-ht-pie-label';

const TYPE_ORDER = Object.keys(ICON_GROUP_KEYS);
const PIXEL_RATIO = 2;
const IMAGE_PREFIX = 'ht-pie-';

const CHK_TO_TYPES = {
  chk_c1: ['1-CV'],
  chk_c2: ['2-BDX'],
  chk_c3: ['3-MN'],
  chk_c4: ['4-TH'],
  chk_c5: ['5-THCS'],
  chk_c10: ['6-THPT'],
  chk_c6: ['7-YT'],
  chk_c7: ['8-VH'],
  chk_c8: ['9-TM'],
  chk_c9: ['12-CSD'],
  chk_c11: ['13-BUS'],
  chk_c12: ['10-PCCC'],
  chk_c13: ['11-NT'],
  chk_nt_grave: ['11-NT'],
  chk_nt_funeral: ['11-NT'],
  chk_c14: ['14-NOXH']
};

function activeTypes() {
  const types = new Set();
  for (const [chk, codes] of Object.entries(CHK_TO_TYPES)) {
    if (!document.getElementById(chk)?.checked) continue;
    codes.forEach((c) => types.add(c));
  }
  return types;
}

/** mapEngine ntPointVisible. */
function ntPointVisible(p) {
  if (layerType(p) !== '11-NT' && p.type !== '11-NT') return true;
  const kind = p.ntKind || ntKindOf(p);
  const funeral = kind === 'funeral' || kind === 'crematorium';
  const box = document.getElementById(funeral ? 'chk_nt_funeral' : 'chk_nt_grave');
  return !box || box.checked;
}

function orderedCounts(counts) {
  return Object.fromEntries(TYPE_ORDER.filter((t) => counts[t]).map((t) => [t, counts[t]]));
}

function colorOf(type) {
  return BUFFER_COLORS[type] || FALLBACK_POINT;
}

function renderPieImage(counts, total, size, city) {
  const entries = Object.entries(counts);
  const key = `${city ? 'c' : 'w'}:${size}:${entries.map(([t, n]) => `${t}=${n}`).join('|')}`;
  const id = IMAGE_PREFIX + key;
  const px = Math.max(16, Math.round(size)) * PIXEL_RATIO;
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  const r = px / 2;
  const gap = entries.length > 1 ? (PIE_SLICE_GAP_DEG * Math.PI) / 180 : 0;
  let acc = -Math.PI / 2;
  for (const [type, n] of entries) {
    const sweep = (n / total) * Math.PI * 2;
    const end = acc + sweep - gap;
    ctx.beginPath();
    ctx.moveTo(r, r);
    ctx.arc(r, r, r - PIXEL_RATIO, acc, Math.max(acc, end));
    ctx.closePath();
    ctx.fillStyle = colorOf(type);
    ctx.fill();
    if (gap > 0) {
      ctx.beginPath();
      ctx.moveTo(r, r);
      ctx.arc(r, r, r - PIXEL_RATIO, end, acc + sweep);
      ctx.closePath();
      ctx.fillStyle = PIE_GAP_COLOR;
      ctx.fill();
    }
    acc += sweep;
  }
  ctx.beginPath();
  ctx.arc(r, r, r - PIXEL_RATIO * 0.5, 0, Math.PI * 2);
  ctx.strokeStyle = city ? 'rgba(250, 204, 21, 0.85)' : 'rgba(255,255,255,0.7)';
  ctx.lineWidth = (city ? 2 : 1) * PIXEL_RATIO;
  ctx.stroke();

  const inner = r * 0.44;
  ctx.beginPath();
  ctx.arc(r, r, inner, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = PIXEL_RATIO;
  ctx.stroke();

  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontPx = Math.max(10, Math.round(size * (city ? 0.28 : 0.32))) * PIXEL_RATIO;
  ctx.font = `700 ${fontPx}px Arial, "Segoe UI", sans-serif`;
  ctx.fillText(String(total), r, r + PIXEL_RATIO * 0.2);

  return {
    id,
    width: px,
    height: px,
    data: ctx.getImageData(0, 0, px, px),
    pixelRatio: PIXEL_RATIO
  };
}

function ensurePieSource(map) {
  if (map.getSource(PIE_SRC)) return map.getSource(PIE_SRC);
  map.addSource(PIE_SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  return map.getSource(PIE_SRC);
}

function beforeOf(map) {
  return map.getLayer(INFRA_BEFORE_DEFAULT) ? INFRA_BEFORE_DEFAULT : undefined;
}

function ensurePieLayers(map) {
  ensurePieSource(map);
  if (!map.getLayer(PIE_LAYER)) {
    map.addLayer({
      id: PIE_LAYER,
      type: 'symbol',
      source: PIE_SRC,
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-size': 1,
        'icon-anchor': 'center',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        visibility: 'none'
      },
      paint: { 'icon-opacity': 1 }
    }, beforeOf(map));
  }
  if (!map.getLayer(PIE_LAYER_LABEL)) {
    map.addLayer({
      id: PIE_LAYER_LABEL,
      type: 'symbol',
      source: PIE_SRC,
      layout: {
        'text-field': ['get', 'label'],
        'text-size': ['case', ['==', ['get', 'city'], true], 16, 11],
        'text-font': ['Roboto Regular'],
        'text-anchor': 'bottom',
        'text-offset': [0, -1.55],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-optional': true,
        visibility: 'none'
      },
      paint: {
        'text-color': ['case', ['==', ['get', 'city'], true], '#fef08a', '#f1f5f9'],
        'text-halo-color': 'rgba(15, 23, 42, 0.9)',
        'text-halo-width': 1.4
      }
    }, beforeOf(map));
  }
}

function setPieVisible(map, on) {
  for (const id of [PIE_LAYER, PIE_LAYER_LABEL]) {
    if (!map.getLayer(id)) continue;
    try { map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); } catch { /* */ }
  }
}

function setHtIconVisible(map, on) {
  for (const id of [INFRA_LAYER.htCircle, INFRA_LAYER.htPending]) {
    if (!map.getLayer(id)) continue;
    try { map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); } catch { /* */ }
  }
}

function normalizePoints(list) {
  return (list || []).map((p) => {
    const lat = +p.lat || +p.Latitude;
    const lng = +p.lng || +p.Longitude;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return {
      ...p,
      lat,
      lng,
      type: layerType(p) || p.type || p.Nhom_HaTang || '',
      ntKind: p.ntKind || ntKindOf(p),
      ward: p.ward || p.Ten_XaPhuong || null
    };
  }).filter(Boolean);
}

/** Tâm nhãn thô từ ring ngoài (MapLibre không gọi loadBoundaryLayer Leaflet). */
function geomLabelPoint(geometry) {
  if (!geometry) return null;
  let ring = null;
  if (geometry.type === 'Polygon') ring = geometry.coordinates?.[0];
  else if (geometry.type === 'MultiPolygon') ring = geometry.coordinates?.[0]?.[0];
  if (!ring?.length) return null;
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const c of ring) {
    if (!c || c.length < 2) continue;
    sx += +c[0];
    sy += +c[1];
    n += 1;
  }
  if (!n) return null;
  return { lng: sx / n, lat: sy / n };
}

let wardsPromise = null;

/**
 * MapLibre thường bỏ loadBoundaryLayer → wardLabelsList rỗng → pie không bật.
 * Nạp cùng file tĩnh Leaflet dùng; ghi vào state để wardNameAt hoạt động.
 */
function ensureWardsLoaded() {
  if ((state.wardLabelsList || []).some((w) => w.geometry)) return Promise.resolve(true);
  if (wardsPromise) return wardsPromise;
  wardsPromise = (async () => {
    try {
      const res = await fetch('data/ward-boundary.json');
      if (!res.ok) return false;
      const data = await res.json();
      const labels = (data.features || []).filter((f) => f?.geometry).map((f) => {
        const props = f.properties || {};
        const pt = geomLabelPoint(f.geometry) || { lat: 16.46, lng: 107.59 };
        return {
          name: props.tenXa || props.NAME_2 || props.name || 'Phường',
          lat: pt.lat,
          lng: pt.lng,
          geometry: f.geometry
        };
      });
      if (labels.length) state.wardLabelsList = labels;
      return labels.length > 0;
    } catch (err) {
      console.warn('[htPieCluster] ward-boundary', err);
      return false;
    } finally {
      wardsPromise = null;
    }
  })();
  return wardsPromise;
}

function tooManyInView(map, list, active) {
  const b = map.getBounds?.();
  if (!b) return false;
  const west = b.getWest();
  const east = b.getEast();
  const south = b.getSouth();
  const north = b.getNorth();
  let n = 0;
  for (const p of list) {
    if (!active.has(p.type) || !ntPointVisible(p)) continue;
    if (p.lng < west || p.lng > east || p.lat < south || p.lat > north) continue;
    if (++n > PIE_ICON_LIMIT) return true;
  }
  return false;
}

/** Chỉ pie khi đang trục D (Leaflet: nhóm HT phải còn trên map). */
function axisIsXaHoi() {
  const dom = document.getElementById('layerMain')?.dataset?.active;
  if (dom === 'xahoi') return true;
  try {
    return browseState()?.axis === 'xahoi';
  } catch {
    return false;
  }
}

function shouldPie(map, list, active) {
  if (!axisIsXaHoi()) return false;
  const wardSelected = state.selectedWard && state.selectedWard !== CITY_NAME;
  if (wardSelected) return false;
  if (!(state.wardLabelsList || []).some((w) => w.geometry)) return false;
  if (!active.size) return false;
  const zoom = map.getZoom();
  if (zoom <= PIE_MAX_ZOOM) return true;
  if (zoom < PIE_CLICK_ZOOM && tooManyInView(map, list, active)) return true;
  return false;
}

/**
 * @param {import('maplibre-gl').Map} map
 */
export function initHtPieCluster(map) {
  if (!map) throw new Error('initHtPieCluster: cần map');
  ensurePieLayers(map);

  const imageCache = new Map();
  let points = [];
  let pieKey = null;
  let mode = null;
  let destroyed = false;
  let refreshTimer = 0;

  function ensureImage(img) {
    if (map.hasImage(img.id)) return img.id;
    try {
      // ImageData trực tiếp (cùng infra/icons.js addImageSafe) — không bọc {width,height,data}.
      map.addImage(img.id, img.data, { pixelRatio: img.pixelRatio });
      imageCache.set(img.id, true);
      return img.id;
    } catch (err) {
      console.warn('[htPieCluster] addImage', img.id, err);
      return null;
    }
  }

  function clearPies() {
    try {
      map.getSource(PIE_SRC)?.setData({ type: 'FeatureCollection', features: [] });
    } catch { /* */ }
    setPieVisible(map, false);
    pieKey = null;
    document.getElementById('map')?.classList.remove('ward-pie-mode');
    document.body.classList.remove('ward-pie-mode');
  }

  function pointPool() {
    if (points.length) return points;
    return normalizePoints(state.rawDataList || []);
  }

  function buildPies(list, active, cityPie) {
    const byWard = new Map();
    for (const p of list) {
      if (!active.has(p.type) || !ntPointVisible(p)) continue;
      const name = p.ward || wardNameAt(p.lat, p.lng);
      if (!name) continue;
      const counts = byWard.get(name) || {};
      counts[p.type] = (counts[p.type] || 0) + 1;
      byWard.set(name, counts);
    }
    const features = [];
    if (cityPie) {
      const cityCounts = {};
      byWard.forEach((counts) => {
        Object.entries(counts).forEach(([t, n]) => { cityCounts[t] = (cityCounts[t] || 0) + n; });
      });
      const ordered = orderedCounts(cityCounts);
      const total = Object.values(ordered).reduce((s, n) => s + n, 0);
      if (!total) return [];
      const icon = ensureImage(renderPieImage(ordered, total, CITY_PIE_PX, true));
      if (!icon) return [];
      features.push({
        type: 'Feature',
        properties: {
          icon,
          label: CITY_NAME.toUpperCase(),
          total,
          city: true,
          lat: CITY_CENTER.lat,
          lng: CITY_CENTER.lng
        },
        geometry: { type: 'Point', coordinates: [CITY_CENTER.lng, CITY_CENTER.lat] }
      });
      return features;
    }
    const totals = new Map([...byWard].map(([name, counts]) => [
      name,
      Object.values(counts).reduce((s, n) => s + n, 0)
    ]));
    const maxTotal = Math.max(1, ...totals.values());
    for (const ward of state.wardLabelsList || []) {
      const counts = byWard.get(ward.name);
      if (!counts || ward.lat == null || ward.lng == null) continue;
      const total = totals.get(ward.name);
      const size = Math.round(PIE_MIN_PX + (PIE_MAX_PX - PIE_MIN_PX) * Math.sqrt(total / maxTotal));
      const ordered = orderedCounts(counts);
      const icon = ensureImage(renderPieImage(ordered, total, size, false));
      if (!icon) continue;
      features.push({
        type: 'Feature',
        properties: {
          icon,
          label: ward.name,
          total,
          city: false,
          lat: +ward.lat,
          lng: +ward.lng
        },
        geometry: { type: 'Point', coordinates: [+ward.lng, +ward.lat] }
      });
    }
    return features;
  }

  function refresh() {
    if (destroyed) return;
    ensurePieLayers(map);
    // Wards chưa có (boot MapLibre) → nạp rồi refresh lại.
    if (!(state.wardLabelsList || []).some((w) => w.geometry)) {
      ensureWardsLoaded().then((ok) => { if (ok && !destroyed) scheduleRefresh(); });
    }
    if (!points.length && (state.rawDataList || []).length) {
      points = normalizePoints(state.rawDataList);
    }
    const active = activeTypes();
    const list = pointPool();
    const wantPie = shouldPie(map, list, active);

    if (!wantPie) {
      if (mode === 'pie') clearPies();
      mode = 'icon';
      setHtIconVisible(map, active.size > 0);
      setPieVisible(map, false);
      return;
    }

    const cityPie = map.getZoom() <= CITY_PIE_MAX_ZOOM;
    const key = [
      list.length,
      [...active].sort().join(','),
      (state.wardLabelsList || []).length,
      cityPie ? 'city' : 'ward',
      state.selectedWard || ''
    ].join('|');

    if (key === pieKey && mode === 'pie') {
      setHtIconVisible(map, false);
      setPieVisible(map, true);
      return;
    }

    const features = buildPies(list, active, cityPie);
    pieKey = key;
    ensurePieSource(map).setData({ type: 'FeatureCollection', features });
    if (!features.length) {
      clearPies();
      mode = 'icon';
      setHtIconVisible(map, active.size > 0);
      return;
    }
    mode = 'pie';
    setHtIconVisible(map, false);
    setPieVisible(map, true);
    document.getElementById('map')?.classList.add('ward-pie-mode');
    document.body.classList.add('ward-pie-mode');
    try {
      if (map.getLayer('axis-ward-label')) {
        map.setLayoutProperty('axis-ward-label', 'visibility', 'none');
      }
    } catch { /* */ }
  }

  function scheduleRefresh() {
    if (destroyed) return;
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = 0;
      refresh();
    }, 80);
  }

  function onClick(e) {
    if (destroyed || mode !== 'pie') return;
    let feats = [];
    try {
      feats = map.queryRenderedFeatures(e.point, { layers: [PIE_LAYER] }) || [];
    } catch { return; }
    if (!feats.length) return;
    const props = feats[0].properties || {};
    const lat = +props.lat;
    const lng = +props.lng;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    if (props.city === true || props.city === 'true') {
      map.easeTo({ center: [CITY_CENTER.lng, CITY_CENTER.lat], zoom: CITY_PIE_MAX_ZOOM + 1, duration: 600 });
    } else {
      map.easeTo({ center: [lng, lat], zoom: PIE_CLICK_ZOOM, duration: 700 });
    }
  }

  map.on('moveend', scheduleRefresh);
  map.on('zoomend', scheduleRefresh);
  map.on('click', onClick);
  map.on('mouseenter', PIE_LAYER, () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', PIE_LAYER, () => { map.getCanvas().style.cursor = ''; });

  if (map.loaded()) scheduleRefresh();
  else map.once('load', scheduleRefresh);

  const api = {
    refresh,
    scheduleRefresh,
    setPoints(list) {
      points = normalizePoints(Array.isArray(list) ? list : []);
      scheduleRefresh();
    },
    getMode: () => mode,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (refreshTimer) clearTimeout(refreshTimer);
      try { map.off('moveend', scheduleRefresh); } catch { /* */ }
      try { map.off('zoomend', scheduleRefresh); } catch { /* */ }
      try { map.off('click', onClick); } catch { /* */ }
      clearPies();
      try {
        if (map.getLayer(PIE_LAYER_LABEL)) map.removeLayer(PIE_LAYER_LABEL);
        if (map.getLayer(PIE_LAYER)) map.removeLayer(PIE_LAYER);
        if (map.getSource(PIE_SRC)) map.removeSource(PIE_SRC);
      } catch { /* */ }
      for (const id of imageCache.keys()) {
        try { if (map.hasImage(id)) map.removeImage(id); } catch { /* */ }
      }
      imageCache.clear();
      if (typeof window !== 'undefined' && window.__maplibreHtPie === api) {
        delete window.__maplibreHtPie;
      }
    },
    PIE_LAYER,
    PIE_SRC,
    PIE_MAX_ZOOM,
    PIE_CLICK_ZOOM,
    CITY_PIE_MAX_ZOOM
  };

  if (typeof window !== 'undefined') window.__maplibreHtPie = api;
  return api;
}
