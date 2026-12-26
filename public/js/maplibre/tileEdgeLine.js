/**
 * Viền lô/ranh MapLibre từ polygon đã clip theo tile PMTiles.
 * Cùng isClipEdge/realRuns như Leaflet (qhpkTileOutline.js): bỏ cạnh mép buffer,
 * giữ cạnh đất thật → không còn khung vuông theo lưới tile.
 */

import {
  TILE_EXTENT,
  tileBuffer,
  realRuns
} from '../qhpkTileOutline.js';

const CLIP_PAD = 4;

/** lng/lat → toạ độ pixel liên tục trên lưới tile zoom z (extent 4096). */
export function lngLatToTilePx(lng, lat, z) {
  const n = 2 ** z;
  const x = ((Number(lng) + 180) / 360) * n * TILE_EXTENT;
  const latRad = Number(lat) * Math.PI / 180;
  const y = (0.5 - Math.log((1 + Math.sin(latRad)) / (1 - Math.sin(latRad))) / (4 * Math.PI))
    * n * TILE_EXTENT;
  return [x, y];
}

/** Pixel lưới tile → lng/lat (nghịch của lngLatToTilePx). */
export function tilePxToLngLat(x, y, z) {
  const n = 2 ** z;
  const lng = (x / TILE_EXTENT) / n * 360 - 180;
  const yNorm = y / (TILE_EXTENT * n);
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * yNorm))) * 180 / Math.PI;
  return [lng, lat];
}

/**
 * Chọn gốc ô (ox, oy) sao cho mọi điểm nằm trong bbox clip có buffer.
 * Mảnh queryRenderedFeatures / querySourceFeatures luôn thuộc một ô + buffer.
 */
export function fitTileOrigin(worldPts, z) {
  const buffer = tileBuffer(z);
  const pad = buffer + CLIP_PAD;
  if (!worldPts?.length) {
    return { ox: 0, oy: 0, buffer, extent: TILE_EXTENT };
  }
  const [x0, y0] = worldPts[0];
  const tx0 = Math.floor(x0 / TILE_EXTENT);
  const ty0 = Math.floor(y0 / TILE_EXTENT);
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dy = -1; dy <= 1; dy += 1) {
      const ox = (tx0 + dx) * TILE_EXTENT;
      const oy = (ty0 + dy) * TILE_EXTENT;
      const ok = worldPts.every(([x, y]) => (
        x - ox >= -pad && x - ox <= TILE_EXTENT + pad
        && y - oy >= -pad && y - oy <= TILE_EXTENT + pad
      ));
      if (ok) return { ox, oy, buffer, extent: TILE_EXTENT };
    }
  }
  return {
    ox: tx0 * TILE_EXTENT,
    oy: ty0 * TILE_EXTENT,
    buffer,
    extent: TILE_EXTENT
  };
}

function ringLngLatToLocal(ring, z) {
  const world = [];
  for (const p of ring || []) {
    if (!p || p.length < 2) continue;
    if (!Number.isFinite(Number(p[0])) || !Number.isFinite(Number(p[1]))) continue;
    world.push(lngLatToTilePx(p[0], p[1], z));
  }
  if (world.length < 2) return null;
  const { ox, oy, buffer, extent } = fitTileOrigin(world, z);
  const local = world.map(([x, y]) => [x - ox, y - oy]);
  return { local, ox, oy, buffer, extent };
}

function runToLngLatLine(run, ox, oy, z) {
  const coords = [];
  for (const p of run.pts || []) {
    coords.push(tilePxToLngLat(p[0] + ox, p[1] + oy, z));
  }
  if (coords.length < 2) return null;
  return { type: 'LineString', coordinates: coords };
}

/**
 * Đổi một vòng polygon lng/lat (đã clip tile) → các LineString cạnh thật.
 */
export function realLineStringsFromRing(ring, z) {
  const packed = ringLngLatToLocal(ring, z);
  if (!packed) return [];
  const { local, ox, oy, buffer, extent } = packed;
  const runs = realRuns(local, extent, buffer);
  const out = [];
  for (const run of runs) {
    const line = runToLngLatLine(run, ox, oy, z);
    if (line) out.push(line);
  }
  return out;
}

/**
 * Polygon / MultiPolygon → mảng geometry LineString (đã bỏ mép tile).
 */
export function realLineStringsFromGeom(geom, z) {
  if (!geom || z == null || z < 0) return [];
  const zoom = Math.max(0, Math.min(22, Math.floor(Number(z))));
  const lines = [];
  if (geom.type === 'Polygon') {
    for (const ring of geom.coordinates || []) {
      lines.push(...realLineStringsFromRing(ring, zoom));
    }
  } else if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates || []) {
      for (const ring of poly || []) {
        lines.push(...realLineStringsFromRing(ring, zoom));
      }
    }
  }
  return lines;
}

/**
 * Feature polygon → FeatureCollection line (properties giữ nguyên / merge).
 */
export function outlineFeaturesFromPolygon(feat, z, props = null) {
  const lines = realLineStringsFromGeom(feat?.geometry, z);
  const base = props || feat?.properties || {};
  return lines.map((geometry) => ({
    type: 'Feature',
    properties: { ...base },
    geometry
  }));
}

/**
 * Polygon đầy đủ (catalog / vision GeoJSON) → LineString từng vòng.
 * Không lọc mép clip — tránh mất cạnh thật trùng lưới tile; LineString không bị
 * geojson-vt thêm cạnh dọc mép ô như khi stroke Polygon đã cắt.
 */
export function ringLineFeaturesFromGeom(geom, props = {}) {
  const out = [];
  const pushRing = (ring) => {
    if (!ring || ring.length < 2) return;
    const coords = [];
    for (const p of ring) {
      if (!p || p.length < 2) continue;
      const lng = Number(p[0]);
      const lat = Number(p[1]);
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
      coords.push([lng, lat]);
    }
    if (coords.length < 2) return;
    const a = coords[0];
    const b = coords[coords.length - 1];
    if (a[0] !== b[0] || a[1] !== b[1]) coords.push([a[0], a[1]]);
    out.push({
      type: 'Feature',
      properties: { ...props },
      geometry: { type: 'LineString', coordinates: coords }
    });
  };
  if (!geom) return out;
  if (geom.type === 'Polygon') {
    for (const ring of geom.coordinates || []) pushRing(ring);
  } else if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates || []) {
      for (const ring of poly || []) pushRing(ring);
    }
  } else if (geom.type === 'LineString' || geom.type === 'MultiLineString') {
    out.push({ type: 'Feature', properties: { ...props }, geometry: geom });
  }
  return out;
}

/**
 * Một đoạn thuộc mép clip của ô PMTiles: hai đầu cùng nằm trên một đường lưới ô (k×4096)
 * hoặc đường mép buffer (k×4096 ± buffer) — ở bất kỳ zoom ứng viên nào.
 */
export function isTileClipSegment(a, b, zooms, eps = 0.75) {
  for (const z of zooms) {
    const buf = tileBuffer(z);
    const offs = [0, buf, TILE_EXTENT - buf];
    const [ax, ay] = lngLatToTilePx(a[0], a[1], z);
    const [bx, by] = lngLatToTilePx(b[0], b[1], z);
    const mod = (u) => ((u % TILE_EXTENT) + TILE_EXTENT) % TILE_EXTENT;
    const on = (u, v) => Math.abs(u - v) <= eps
      && offs.some((o) => Math.abs(mod(u) - o) <= eps || Math.abs(mod(u) - o - TILE_EXTENT) <= eps);
    if (on(ax, bx) || on(ay, by)) return true;
  }
  return false;
}

/**
 * Khóa mảnh tile để bỏ bản sao white/pattern, không gộp hai mảnh khác nhau
 * dù trùng đỉnh đầu (góc cắt ô). Chỉ lấy đỉnh đầu sẽ mất viền nửa lô.
 */
export function tileFragmentDedupKey(feat) {
  const g = feat?.geometry;
  if (!g) return '';
  const ring = g.type === 'Polygon'
    ? g.coordinates?.[0]
    : g.coordinates?.[0]?.[0];
  if (!ring?.length) return '';
  let minx = Infinity;
  let miny = Infinity;
  let maxx = -Infinity;
  let maxy = -Infinity;
  for (const p of ring) {
    if (!p || p.length < 2) continue;
    const x = Number(p[0]);
    const y = Number(p[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < minx) minx = x;
    if (y < miny) miny = y;
    if (x > maxx) maxx = x;
    if (y > maxy) maxy = y;
  }
  const c0 = ring[0];
  return `${c0?.[0]},${c0?.[1]}|${ring.length}|${minx},${miny},${maxx},${maxy}`;
}

/** Zoom ô ứng viên quanh z (ô cha/con còn giữ khi đang zoom). */
export function tileZoomCandidates(z, extra = []) {
  const base = Math.max(0, Math.min(22, Math.floor(Number(z) || 0)));
  const set = new Set([base - 2, base - 1, base, base + 1, ...extra]);
  return [...set].filter((n) => Number.isFinite(n) && n >= 0 && n <= 22);
}

/** Cắt LineString thành các đoạn không chứa cạnh mép clip ô. */
export function stripTileClipFromLine(coords, zooms) {
  const out = [];
  let run = [];
  for (let i = 0; i < coords.length - 1; i += 1) {
    if (isTileClipSegment(coords[i], coords[i + 1], zooms)) {
      if (run.length >= 2) out.push(run);
      run = [];
    } else {
      if (!run.length) run.push(coords[i]);
      run.push(coords[i + 1]);
    }
  }
  if (run.length >= 2) out.push(run);
  return out;
}

/**
 * Ranh: polygon đầy đủ (catalog) → ring lines. Geometry ghép từ mảnh PMTiles
 * (mode 'merged', hoặc properties.source === 'ranh_do_an') → ring lines nhưng bỏ cạnh mép clip ô
 * còn sót khi thiếu tile lân cận / union (turf CDN) chưa sẵn / tile lỗi tải lúc nhiều tab.
 * @param {'full'|'clipped'|'merged'} mode
 * @param {number[]} [extraZooms] zoom nguồn ứng viên thêm (vd. sourceMaxZoom)
 */
export function ranhOutlineFeatures(feat, z, mode = 'full', extraZooms = []) {
  if (!feat?.geometry) return [];
  const props = feat.properties || {};
  if (mode === 'clipped') return outlineFeaturesFromPolygon(feat, z, props);
  const full = ringLineFeaturesFromGeom(feat.geometry, props);
  if (mode !== 'merged' && props.source !== 'ranh_do_an') return full;
  const zooms = tileZoomCandidates(z, extraZooms);
  const out = [];
  for (const lf of full) {
    const g = lf.geometry;
    if (g.type !== 'LineString') { out.push(lf); continue; }
    for (const part of stripTileClipFromLine(g.coordinates, zooms)) {
      out.push({ type: 'Feature', properties: { ...props }, geometry: { type: 'LineString', coordinates: part } });
    }
  }
  return out;
}

/**
 * Ring đầy đủ của mảnh polygon đã cắt theo ô → LineString nhưng BỎ mọi cạnh nằm trên lưới ô /
 * mép buffer (ở các zoom ô ứng viên). Dùng làm fallback khi realRuns trả rỗng — không bao giờ
 * stroke cạnh clip (đường thẳng theo mép ô, đổi chỗ theo zoom).
 */
export function ringLinesDropClipEdges(geom, props = {}, z = 14, extraZooms = []) {
  const zooms = tileZoomCandidates(z, extraZooms);
  const out = [];
  for (const lf of ringLineFeaturesFromGeom(geom, props)) {
    const g = lf.geometry;
    if (g.type !== 'LineString') { out.push(lf); continue; }
    for (const part of stripTileClipFromLine(g.coordinates, zooms)) {
      out.push({ type: 'Feature', properties: { ...props }, geometry: { type: 'LineString', coordinates: part } });
    }
  }
  return out;
}

/**
 * LineString đã qua realRuns → bỏ nốt cạnh trùng lưới ô ở các zoom ô ứng viên (z-2…z+1).
 * Khi zoom, MapLibre giữ ô cha/con trong lúc nạp ô mới; chỉ dựa một zoom ô thì sót cạnh clip
 * (đường thẳng dọc mép ô, đổi chỗ theo zoom).
 */
export function dropClipEdgeLines(lines, z, extraZooms = []) {
  const zooms = tileZoomCandidates(z, extraZooms);
  const out = [];
  for (const lf of lines || []) {
    const g = lf?.geometry;
    if (!g || g.type !== 'LineString') { if (lf) out.push(lf); continue; }
    for (const part of stripTileClipFromLine(g.coordinates, zooms)) {
      out.push({ type: 'Feature', properties: { ...(lf.properties || {}) }, geometry: { type: 'LineString', coordinates: part } });
    }
  }
  return out;
}

function nearMultiple(v, step, eps) {
  const k = Math.round(v / step);
  return Math.abs(v - k * step) <= eps;
}

/**
 * Đoạn LineString có hai đầu nằm trên cùng một đường x hoặc y = k×4096 (mép ô).
 * Dùng quét queryRenderedFeatures — phải = 0 sau khi viền chỉ còn LineString đã lọc.
 */
export function segmentOnTileGrid(lng0, lat0, lng1, lat1, z, eps = 3) {
  const zoom = Math.max(0, Math.min(22, Math.floor(Number(z) || 0)));
  const [x0, y0] = lngLatToTilePx(lng0, lat0, zoom);
  const [x1, y1] = lngLatToTilePx(lng1, lat1, zoom);
  const len = Math.hypot(x1 - x0, y1 - y0);
  if (len < 12) return false;
  if (
    nearMultiple(x0, TILE_EXTENT, eps)
    && nearMultiple(x1, TILE_EXTENT, eps)
    && Math.round(x0 / TILE_EXTENT) === Math.round(x1 / TILE_EXTENT)
  ) return true;
  if (
    nearMultiple(y0, TILE_EXTENT, eps)
    && nearMultiple(y1, TILE_EXTENT, eps)
    && Math.round(y0 / TILE_EXTENT) === Math.round(y1 / TILE_EXTENT)
  ) return true;
  return false;
}

/** Đếm đoạn line render trùng mép tile (bội 4096) trên các layer id cho trước. */
export function countTileEdgeSegments(map, layerIds, z = null) {
  if (!map?.queryRenderedFeatures) return { n: 0, layers: [], zoom: 0 };
  const ids = (layerIds || []).filter((id) => map.getLayer?.(id));
  const zoom = z != null ? Math.floor(Number(z)) : Math.floor(Number(map.getZoom?.()) || 0);
  if (!ids.length) return { n: 0, layers: [], zoom };
  let feats = [];
  try {
    feats = map.queryRenderedFeatures({ layers: ids }) || [];
  } catch {
    return { n: 0, layers: ids, zoom, err: 'query' };
  }
  let n = 0;
  const walkLine = (coords) => {
    for (let i = 0; i < coords.length - 1; i += 1) {
      const a = coords[i];
      const b = coords[i + 1];
      if (!a || !b || a.length < 2 || b.length < 2) continue;
      if (segmentOnTileGrid(a[0], a[1], b[0], b[1], zoom)) n += 1;
    }
  };
  for (const f of feats) {
    const g = f?.geometry;
    if (!g) continue;
    if (g.type === 'LineString') walkLine(g.coordinates || []);
    else if (g.type === 'MultiLineString') {
      for (const line of g.coordinates || []) walkLine(line || []);
    }
  }
  return { n, layers: ids, zoom, feats: feats.length };
}

export const EMPTY_OUTLINE_FC = { type: 'FeatureCollection', features: [] };
