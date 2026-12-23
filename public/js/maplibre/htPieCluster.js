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
import { wardNameAt, outerWardLines } from '../mapEngine.js';
import { isMapClickLocked } from './sketchSession.js';
import { browseState } from '../facetStore.js';
import { htPointsForView } from './htScenario.js';
import { geodesicAreaM2 } from '../workers/lib/measure.js';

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
export const CITY_OUTLINE_SRC = 'infra-ht-city-outline';
export const CITY_OUTLINE_GLOW = 'infra-ht-city-outline-glow';
export const CITY_OUTLINE_LINE = 'infra-ht-city-outline-line';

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

export function activeTypesFromChecks() {
  const types = new Set();
  for (const [chk, codes] of Object.entries(CHK_TO_TYPES)) {
    if (!document.getElementById(chk)?.checked) continue;
    codes.forEach((c) => types.add(c));
  }
  return types;
}

/** mapEngine ntPointVisible. */
export function ntPointVisible(p) {
  if (layerType(p) !== '11-NT' && p.type !== '11-NT') return true;
  const kind = p.ntKind || ntKindOf(p);
  const funeral = kind === 'funeral' || kind === 'crematorium';
  const box = document.getElementById(funeral ? 'chk_nt_funeral' : 'chk_nt_grave');
  return !box || box.checked;
}

/**
 * Đếm pie giống Leaflet createRenderer: chỉ wardNameAt (không Ten_XaPhuong),
 * chỉ nhóm checkbox đang bật + ntPointVisible.
 * @returns {{ total: number, byType: Record<string, number>, byWard: Record<string, { total: number, byType: Record<string, number> }} }
 */
export function computePieCensus(list, active = activeTypesFromChecks()) {
  const byWard = new Map();
  const byType = {};
  let total = 0;
  for (const p of list || []) {
    const type = layerType(p) || p.type || '';
    if (!active.has(type) || !ntPointVisible(p)) continue;
    const lat = +p.lat || +p.Latitude;
    const lng = +p.lng || +p.Longitude;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    // Khớp Leaflet: chỉ hình học ranh — không dùng p.ward / Ten_XaPhuong (lệch tên → mất điểm ở pie phường).
    const name = wardNameAt(lat, lng);
    if (!name) continue;
    const counts = byWard.get(name) || {};
    counts[type] = (counts[type] || 0) + 1;
    byWard.set(name, counts);
    byType[type] = (byType[type] || 0) + 1;
    total += 1;
  }
  const byWardOut = {};
  for (const [name, counts] of byWard) {
    byWardOut[name] = {
      total: Object.values(counts).reduce((s, n) => s + n, 0),
      byType: { ...counts }
    };
  }
  return { total, byType, byWard: byWardOut };
}

/** Tâm pie TP = cityShapeOf Leaflet (trọng tâm diện tích phường; lệch CITY_CENTER cố định). */
function cityPieAnchor() {
  const wards = state.wardLabelsList || [];
  const turf = typeof window !== 'undefined' ? window.turf : null;
  let sx = 0;
  let sy = 0;
  let sa = 0;
  if (turf?.area && turf?.centroid) {
    for (const w of wards) {
      if (!w.geometry) continue;
      try {
        const area = geodesicAreaM2(w.geometry);
        const [x, y] = turf.centroid(w.geometry).geometry.coordinates;
        sx += x * area;
        sy += y * area;
        sa += area;
      } catch { /* */ }
    }
  }
  let center = sa ? { lat: sy / sa, lng: sx / sa } : { ...CITY_CENTER };
  if (!wardNameAt(center.lat, center.lng)) {
    const near = wards.filter((w) => w.lat != null && w.lng != null)
      .sort((a, b) => ((a.lat - center.lat) ** 2 + (a.lng - center.lng) ** 2)
        - ((b.lat - center.lat) ** 2 + (b.lng - center.lng) ** 2))[0];
    if (near) center = { lat: +near.lat, lng: +near.lng };
  }
  return center;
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

function ensureCityOutline(map) {
  if (!map.getSource(CITY_OUTLINE_SRC)) {
    map.addSource(CITY_OUTLINE_SRC, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });
  }
  if (!map.getLayer(CITY_OUTLINE_GLOW)) {
    map.addLayer({
      id: CITY_OUTLINE_GLOW,
      type: 'line',
      source: CITY_OUTLINE_SRC,
      layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#facc15',
        'line-width': 11,
        'line-opacity': 0.45,
        'line-blur': 3
      }
    }, beforeOf(map));
  }
  if (!map.getLayer(CITY_OUTLINE_LINE)) {
    map.addLayer({
      id: CITY_OUTLINE_LINE,
      type: 'line',
      source: CITY_OUTLINE_SRC,
      layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#ffffff',
        'line-width': 2.4,
        'line-opacity': 1
      }
    }, beforeOf(map));
  }
}

function setCityOutline(map, on) {
  ensureCityOutline(map);
  const host = map.getContainer?.() || document.getElementById('map');
  host?.classList?.toggle('city-pie-mode', !!on);
  if (!on) {
    for (const id of [CITY_OUTLINE_GLOW, CITY_OUTLINE_LINE]) {
      if (map.getLayer(id)) {
        try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
      }
    }
    return;
  }
  const lines = outerWardLines(state.wardLabelsList || []) || [];
  const features = lines.map((ring) => ({
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'LineString',
      // outerWardLines: [[lat,lng],...] → GeoJSON [lng,lat]
      coordinates: (ring || []).map((p) => [p[1], p[0]])
    }
  })).filter((f) => f.geometry.coordinates.length >= 2);
  try {
    map.getSource(CITY_OUTLINE_SRC)?.setData({ type: 'FeatureCollection', features });
  } catch { /* */ }
  for (const id of [CITY_OUTLINE_GLOW, CITY_OUTLINE_LINE]) {
    if (!map.getLayer(id)) continue;
    try { map.setLayoutProperty(id, 'visibility', features.length ? 'visible' : 'none'); } catch { /* */ }
  }
}

function ensurePieLayers(map) {
  ensurePieSource(map);
  ensureCityOutline(map);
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
        // Leaflet .city-pie-icon .ward-pie-name: bottom calc(100% + 6px) → nhãn TRÊN pie, không đè.
        'text-size': ['case', ['==', ['get', 'city'], true], 16, 11],
        'text-font': ['Roboto Regular'],
        'text-anchor': 'bottom',
        'text-offset': ['case', ['==', ['get', 'city'], true], ['literal', [0, -2.9]], ['literal', [0, -1.55]]],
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
/** Nạp ward-boundary.json vào state.wardLabelsList (wardNameAt / pie / thẻ QHC25). */
export function ensureWardsLoaded() {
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

function axisIsHaTang() {
  const dom = document.getElementById('layerMain')?.dataset?.active;
  if (dom === 'hatang') return true;
  try {
    return browseState()?.axis === 'hatang';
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
  let lastCensus = null;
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
    setCityOutline(map, false);
    pieKey = null;
    lastCensus = null;
    document.getElementById('map')?.classList.remove('ward-pie-mode');
    document.body.classList.remove('ward-pie-mode');
  }

  function pointPool() {
    if (points.length) return points;
    return normalizePoints(htPointsForView());
  }

  function buildPies(list, active, cityPie) {
    const census = computePieCensus(list, active);
    lastCensus = census;
    const features = [];
    if (cityPie) {
      const ordered = orderedCounts(census.byType);
      const total = census.total;
      if (!total) return [];
      const anchor = cityPieAnchor();
      const icon = ensureImage(renderPieImage(ordered, total, CITY_PIE_PX, true));
      if (!icon) return [];
      features.push({
        type: 'Feature',
        properties: {
          icon,
          label: CITY_NAME.toUpperCase(),
          total,
          city: true,
          lat: anchor.lat,
          lng: anchor.lng
        },
        geometry: { type: 'Point', coordinates: [anchor.lng, anchor.lat] }
      });
      return features;
    }
    const wardEntries = Object.entries(census.byWard);
    const maxTotal = Math.max(1, ...wardEntries.map(([, w]) => w.total));
    for (const ward of state.wardLabelsList || []) {
      const row = census.byWard[ward.name];
      if (!row || ward.lat == null || ward.lng == null) continue;
      const total = row.total;
      const size = Math.round(PIE_MIN_PX + (PIE_MAX_PX - PIE_MIN_PX) * Math.sqrt(total / maxTotal));
      const ordered = orderedCounts(row.byType);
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
    if (!points.length && (htPointsForView() || []).length) {
      points = normalizePoints(htPointsForView());
    }
    const active = activeTypesFromChecks();
    const list = pointPool();
    const wantPie = shouldPie(map, list, active);

    if (!wantPie) {
      if (mode === 'pie') clearPies();
      mode = 'icon';
      // Ngoài trục D: bắt buộc ẩn icon/pie (không để marker trường học lẫn sang A/C/E).
      // Trục C (HTKT): điểm sheet theo checkbox (vd. chk_c11 Trạm xe buýt) vẫn hiện sau zoom/pan;
      // các trục khác ngoài D vẫn ẩn để không lẫn marker.
      const showIcons = (axisIsXaHoi() || axisIsHaTang()) && active.size > 0;
      setHtIconVisible(map, showIcons);
      setPieVisible(map, false);
      setCityOutline(map, false);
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
      setCityOutline(map, cityPie);
      return;
    }

    const features = buildPies(list, active, cityPie);
    pieKey = key;
    ensurePieSource(map).setData({ type: 'FeatureCollection', features });
    if (!features.length) {
      clearPies();
      mode = 'icon';
      setHtIconVisible(map, axisIsXaHoi() && active.size > 0);
      return;
    }
    mode = 'pie';
    setHtIconVisible(map, false);
    setPieVisible(map, true);
    setCityOutline(map, cityPie);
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
    if (isMapClickLocked()) return;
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
    getCensus: () => lastCensus,
    computeCensus: () => computePieCensus(pointPool(), activeTypesFromChecks()),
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
        if (map.getLayer(CITY_OUTLINE_LINE)) map.removeLayer(CITY_OUTLINE_LINE);
        if (map.getLayer(CITY_OUTLINE_GLOW)) map.removeLayer(CITY_OUTLINE_GLOW);
        if (map.getSource(PIE_SRC)) map.removeSource(PIE_SRC);
        if (map.getSource(CITY_OUTLINE_SRC)) map.removeSource(CITY_OUTLINE_SRC);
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
