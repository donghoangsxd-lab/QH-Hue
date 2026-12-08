/**
 * API định vị ảnh scan → MapLibre image source 4 góc (scan-image-corners).
 * Không mở UI Leaflet openGeoref — chỉ toán + gắn source.
 *
 * corners: [{lng,lat}|[lng,lat]] theo thứ tự TL, TR, BR, BL
 * (MapLibre image coordinates: top-left, top-right, bottom-right, bottom-left).
 */

const GEOREF_SRC = 'tools-georef-image';
const GEOREF_LAYER = 'tools-georef-raster';

function asLngLat(p) {
  if (!p) return null;
  if (Array.isArray(p)) return [+p[0], +p[1]];
  if (p.lng != null && p.lat != null) return [+p.lng, +p.lat];
  // Leaflet-style [lat, lng] khi có .latLng flag hoặc keys lat/lng đã xử lý
  if (p[0] != null && p[1] != null && Math.abs(p[0]) <= 90 && Math.abs(p[1]) > 90) {
    return [+p[1], +p[0]];
  }
  return null;
}

/**
 * Chuẩn hóa 3 góc Leaflet (tl, tr, bl) → 4 góc MapLibre (tl, tr, br, bl).
 * br suy từ vector tl→tr và tl→bl nếu thiếu.
 */
export function cornersToMapLibre(corners) {
  let list = [];
  if (Array.isArray(corners)) {
    list = corners.map(asLngLat).filter(Boolean);
  } else if (corners && typeof corners === 'object') {
    const tl = asLngLat(corners.tl || corners.topLeft);
    const tr = asLngLat(corners.tr || corners.topRight);
    const br = asLngLat(corners.br || corners.bottomRight);
    const bl = asLngLat(corners.bl || corners.bottomLeft);
    if (tl && tr && bl && !br) {
      list = [tl, tr, [tr[0] + (bl[0] - tl[0]), tr[1] + (bl[1] - tl[1])], bl];
    } else {
      list = [tl, tr, br, bl].filter(Boolean);
    }
  }
  if (list.length === 3) {
    const [tl, tr, bl] = list;
    const br = [tr[0] + (bl[0] - tl[0]), tr[1] + (bl[1] - tl[1])];
    list = [tl, tr, br, bl];
  }
  if (list.length !== 4) {
    throw new Error('georef: cần 4 góc (tl,tr,br,bl) hoặc 3 góc Leaflet (tl,tr,bl)');
  }
  return list;
}

/** Chiếu pixel ảnh → lng/lat bằng map.project / unproject khi biết 4 góc. */
export function imagePixelToLngLat(map, corners4, pixel, imageSize) {
  const c = cornersToMapLibre(corners4);
  const [w, h] = imageSize;
  const [px, py] = pixel;
  const u = px / w;
  const v = py / h;
  // Nội suy bilinear trên tứ giác
  const top = [c[0][0] + (c[1][0] - c[0][0]) * u, c[0][1] + (c[1][1] - c[0][1]) * u];
  const bot = [c[3][0] + (c[2][0] - c[3][0]) * u, c[3][1] + (c[2][1] - c[3][1]) * u];
  const lng = top[0] + (bot[0] - top[0]) * v;
  const lat = top[1] + (bot[1] - top[1]) * v;
  if (map && typeof map.project === 'function') {
    // Làm tròn qua project/unproject cùng zoom hiện tại (ổn định pixel màn hình)
    const p = map.project([lng, lat]);
    const ll = map.unproject(p);
    return [ll.lng, ll.lat];
  }
  return [lng, lat];
}

/**
 * Gắn / cập nhật image source 4 góc trên map.
 * @returns {{ sourceId, layerId, coordinates }}
 */
export function setGeorefImage(map, {
  url,
  corners,
  sourceId = GEOREF_SRC,
  layerId = GEOREF_LAYER,
  beforeId = 'slot-tools',
  opacity = 1
} = {}) {
  if (!map || !url) throw new Error('georef: thiếu map hoặc url');
  const coordinates = cornersToMapLibre(corners);
  if (map.getSource(sourceId)) {
    const src = map.getSource(sourceId);
    if (typeof src.updateImage === 'function') {
      src.updateImage({ url, coordinates });
    } else {
      map.removeLayer(layerId);
      map.removeSource(sourceId);
      map.addSource(sourceId, { type: 'image', url, coordinates });
      map.addLayer({
        id: layerId,
        type: 'raster',
        source: sourceId,
        paint: { 'raster-opacity': opacity }
      }, map.getLayer(beforeId) ? beforeId : undefined);
    }
  } else {
    map.addSource(sourceId, { type: 'image', url, coordinates });
    if (!map.getLayer(layerId)) {
      map.addLayer({
        id: layerId,
        type: 'raster',
        source: sourceId,
        paint: { 'raster-opacity': opacity }
      }, map.getLayer(beforeId) ? beforeId : undefined);
    }
  }
  if (map.getLayer(layerId)) {
    map.setPaintProperty(layerId, 'raster-opacity', opacity);
  }
  return { sourceId, layerId, coordinates };
}

export function clearGeorefImage(map, {
  sourceId = GEOREF_SRC,
  layerId = GEOREF_LAYER
} = {}) {
  if (!map) return;
  if (map.getLayer(layerId)) map.removeLayer(layerId);
  if (map.getSource(sourceId)) map.removeSource(sourceId);
}

export const GEOREF_IDS = Object.freeze({
  sourceId: GEOREF_SRC,
  layerId: GEOREF_LAYER
});
