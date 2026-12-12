/**
 * Phân loại ĐVHC trên MapLibre — parity dvhcClassLayer.js (Leaflet).
 * Badge II/III tại tâm phường dùng cùng sprite urban-badge-* đã đăng ký (infra/icons.js).
 * Nền tô phường/xã II/III/xanh nằm trong overlay-admin-fill (axisLayers.js).
 */
import { state } from '../state.js';
import { wardMarks } from '../doThiQd756.js';
import { registerInfraIcons, urbanBadgeImageExpr } from './infra/icons.js';
import { ANCHOR } from './style.js';
import { ensureWardsLoaded } from './htPieCluster.js';

export const SRC_DVHC_BADGE = 'dvhc-badge-pts';
export const LYR_DVHC_BADGE = 'dvhc-badge-circle';

/** LF BADGE_MAX_ZOOM=15; ML dùng cùng 15 (parity urbanBadge axisLayers.js). */
const BADGE_MAX_ZOOM_ML = 15;
/** LF BADGE_SMALL_ZOOM=10 → ML ≈ 9 (parity BADGE_SMALL_ZOOM_ML axisLayers.js). */
const BADGE_SMALL_ZOOM_ML = 9;

const EMPTY = { type: 'FeatureCollection', features: [] };

let mapRef = null;
let currentMode = 'HT';
let dvhcBadgeVisible = false;

function mapGl() {
  return mapRef || window.__maplibreProto?.map || null;
}

function classOf(name, mode) {
  const marks = wardMarks(name);
  const raw = mode === 'QH' ? marks.plan : marks.ht;
  if (raw === 'II') return 'II';
  if (raw === 'III' || raw === 'PĐ III') return 'III';
  return null;
}

function isPhuong(name) {
  return String(name || '').startsWith('Phường ');
}

/**
 * Tâm xấp xỉ từ ring ngoài polygon/multipolygon (khi wardLabelsList thiếu lat/lng).
 * ensureWardsLoaded bỏ qua nếu geometry đã có (từ ensureWardLabelsForBottomPanel) →
 * dùng centroid fallback thay vì phụ thuộc lat/lng được set sẵn.
 */
function approxCenter(geom) {
  const ring = geom?.type === 'Polygon' ? geom.coordinates[0]
    : geom?.type === 'MultiPolygon'
      ? geom.coordinates.reduce((best, poly) =>
          (poly[0]?.length || 0) > (best?.length || 0) ? poly[0] : best, null)
      : null;
  if (!ring?.length) return null;
  let sumLat = 0, sumLng = 0;
  for (const [lng, lat] of ring) { sumLng += lng; sumLat += lat; }
  return { lat: sumLat / ring.length, lng: sumLng / ring.length };
}

/** Xây GeoJSON điểm badge từ state.wardLabelsList + phân loại theo mode HT/QH. */
function buildBadgeData(mode) {
  const features = [];
  for (const w of (state.wardLabelsList || [])) {
    if (!w?.name) continue;
    // Chỉ phường nhận badge II/III; xã giữ nền xanh không số (parity dvhcClassLayer.js).
    if (!isPhuong(w.name)) continue;
    const cls = classOf(w.name, mode);
    if (!cls) continue;
    // Dùng lat/lng có sẵn hoặc tính centroid khi ensureWardsLoaded bỏ qua bởi vì geometry đã có.
    let lat = w.lat, lng = w.lng;
    if ((lat == null || lng == null) && w.geometry) {
      const c = approxCenter(w.geometry);
      if (c) { lat = c.lat; lng = c.lng; }
    }
    if (lat == null || lng == null) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [+lng, +lat] },
      properties: { name: w.name, cls }
    });
  }
  return { type: 'FeatureCollection', features };
}

async function ensureLayers(map) {
  if (!map) return false;
  mapRef = map;
  if (!map.getSource(SRC_DVHC_BADGE)) {
    map.addSource(SRC_DVHC_BADGE, { type: 'geojson', data: EMPTY });
  }
  await registerInfraIcons(map).catch(() => {});
  if (!map.getLayer(LYR_DVHC_BADGE)) {
    const before = map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
    map.addLayer({
      id: LYR_DVHC_BADGE,
      type: 'symbol',
      source: SRC_DVHC_BADGE,
      layout: {
        'icon-image': urbanBadgeImageExpr(),
        'icon-size': 1,
        'icon-anchor': 'bottom',
        'icon-offset': [0, -2],
        'icon-allow-overlap': true,
        'icon-ignore-placement': false,
        'symbol-sort-key': ['match', ['get', 'cls'], 'II', 0, 1],
        visibility: 'none'
      }
    }, before);
  }
  return true;
}

function computeIconSize(z) {
  if (z > BADGE_MAX_ZOOM_ML) return 1;
  if (z <= BADGE_SMALL_ZOOM_ML) {
    // Thu badge nhỏ khi zoom thấp — parity ua-zoom-low (II 34px→22px, III 28px→22px).
    return ['match', ['get', 'cls'], 'II', 22 / 34, 22 / 28];
  }
  return 1;
}

function syncBadgeVisibility(map) {
  if (!map?.getLayer?.(LYR_DVHC_BADGE)) return;
  const z = typeof map.getZoom === 'function' ? map.getZoom() : 10;
  const show = dvhcBadgeVisible && z <= BADGE_MAX_ZOOM_ML;
  try {
    map.setLayoutProperty(LYR_DVHC_BADGE, 'visibility', show ? 'visible' : 'none');
    if (show) {
      map.setLayoutProperty(LYR_DVHC_BADGE, 'icon-size', computeIconSize(z));
    }
  } catch { /* */ }
}

export async function setDvhcBadgeVisible(on, map) {
  const gl = map || mapGl();
  if (!gl) return { ok: false };
  dvhcBadgeVisible = !!on;
  if (!on) {
    if (gl.getLayer?.(LYR_DVHC_BADGE)) {
      try { gl.setLayoutProperty(LYR_DVHC_BADGE, 'visibility', 'none'); } catch { /* */ }
    }
    return { ok: true };
  }
  // Đảm bảo wardLabelsList có lat/lng (MapLibre bỏ loadBoundaryLayer Leaflet).
  await ensureWardsLoaded().catch(() => {});
  await ensureLayers(gl);
  gl.getSource(SRC_DVHC_BADGE)?.setData(buildBadgeData(currentMode));
  syncBadgeVisibility(gl);
  return { ok: true, n: gl.getSource(SRC_DVHC_BADGE) ? 1 : 0 };
}

export function setDvhcBadgeMode(mode, map) {
  const m = mode === 'QH' ? 'QH' : 'HT';
  if (m === currentMode) return;
  currentMode = m;
  if (!dvhcBadgeVisible) return;
  const gl = map || mapGl();
  if (!gl) return;
  gl.getSource(SRC_DVHC_BADGE)?.setData(buildBadgeData(currentMode));
}

/** Làm mới badge khi state.wardLabelsList đổi (WARD_BOUNDS_EVENT). */
export function refreshDvhcBadgeGl(map) {
  if (!dvhcBadgeVisible) return;
  const gl = map || mapGl();
  if (!gl) return;
  gl.getSource(SRC_DVHC_BADGE)?.setData(buildBadgeData(currentMode));
  syncBadgeVisibility(gl);
}

/** Gọi khi bản đồ zoom (ẩn/hiện + thu nhỏ theo BADGE_MAX/SMALL). */
export function onDvhcBadgeZoom(map) {
  syncBadgeVisibility(map || mapGl());
}
