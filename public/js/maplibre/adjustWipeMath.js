/**
 * Toán thuần cho lớp điều chỉnh cục bộ trên MapLibre (không DOM, test được bằng node).
 * - wipeGrid: lưới ô ảnh nền phủ bbox ranh, chọn zoom lớn nhất mà ảnh ghép không quá maxPx.
 *   4 góc trả về theo thứ tự MapLibre image source (TL, TR, BR, BL), thẳng lưới Mercator nên khớp ô ảnh nền.
 * - scanCorners: 3 góc Leaflet [lat, lng] (tl, tr, bl) của ảnh scan → 4 góc [lng, lat] (cùng hình bình hành ScanOverlay).
 */

const TILE = 256;

export function lngLatToWorld(lng, lat, z) {
  const n = TILE * 2 ** z;
  const s = Math.sin((Math.max(-85.05112878, Math.min(85.05112878, lat)) * Math.PI) / 180);
  return [((lng + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
}

export function tileToLngLat(x, y, z) {
  const n = 2 ** z;
  const lng = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return [lng, lat];
}

/** bbox [w, s, e, n] → { z, x0, y0, x1, y1, width, height, corners } */
export function wipeGrid(bbox, { maxPx = 3072, zMax = 20, zMin = 12 } = {}) {
  if (!Array.isArray(bbox) || bbox.length < 4 || !bbox.every(Number.isFinite)) return null;
  const [w, s, e, n] = bbox;
  for (let z = zMax; z >= zMin; z -= 1) {
    const [ax, ay] = lngLatToWorld(w, n, z);
    const [bx, by] = lngLatToWorld(e, s, z);
    const x0 = Math.floor(ax / TILE);
    const y0 = Math.floor(ay / TILE);
    const x1 = Math.floor(bx / TILE);
    const y1 = Math.floor(by / TILE);
    const width = (x1 - x0 + 1) * TILE;
    const height = (y1 - y0 + 1) * TILE;
    if (width <= maxPx && height <= maxPx) {
      return {
        z, x0, y0, x1, y1, width, height,
        corners: [
          tileToLngLat(x0, y0, z),
          tileToLngLat(x1 + 1, y0, z),
          tileToLngLat(x1 + 1, y1 + 1, z),
          tileToLngLat(x0, y1 + 1, z)
        ]
      };
    }
  }
  return null;
}

/** Ring polygon / multipolygon của ranh, [[ [lng,lat], ... ], ...] theo từng polygon */
export function polygonsOf(geom) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  return [];
}

export function bboxOf(geom) {
  let w = Infinity; let s = Infinity; let e = -Infinity; let n = -Infinity;
  polygonsOf(geom).forEach((rings) => rings.forEach((ring) => ring.forEach(([x, y]) => {
    if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y;
  })));
  return Number.isFinite(w) ? [w, s, e, n] : null;
}

/** Ảnh scan đã định vị: { tl:[lat,lng], tr:[lat,lng], bl:[lat,lng] } → [[lng,lat] x4] TL, TR, BR, BL */
export function scanCorners(scan) {
  const ok = (p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(+p[0]) && Number.isFinite(+p[1]);
  if (!scan || !ok(scan.tl) || !ok(scan.tr) || !ok(scan.bl)) return null;
  const tl = [+scan.tl[1], +scan.tl[0]];
  const tr = [+scan.tr[1], +scan.tr[0]];
  const bl = [+scan.bl[1], +scan.bl[0]];
  const br = [tr[0] + bl[0] - tl[0], tr[1] + bl[1] - tl[1]];
  return [tl, tr, br, bl];
}

/** Điểm [lng,lat] nằm trong ranh (evenodd từng polygon) */
export function pointInGeom(pt, geom) {
  const [x, y] = pt;
  return polygonsOf(geom).some((rings) => {
    let inside = false;
    rings.forEach((ring) => {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    });
    return inside;
  });
}
