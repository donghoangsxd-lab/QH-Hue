/**
 * LineString sẵn sàng cho GeoJSON source MapLibre với lineMetrics: true.
 * Thuộc tính cumulative-distance (mét) + lineProgress 0..1 — paint line-gradient
 * dùng ['line-progress'] của engine; properties phục vụ UI / debug / parity.
 */
import { haversineM, asFeature, featureCollection } from './geom.js';

/**
 * Chuẩn hoá path → [[lng,lat],...]
 * Chấp nhận [[lat,lng]...] (Leaflet) khi opts.latLngOrder = true (mặc định auto:
 * nếu |p[0]|≤90 và |p[1]|>90 thì coi là lat,lng).
 */
export function toLngLatPath(path, opts = {}) {
  if (!path || !path.length) return [];
  const forceLatLng = opts.latLngOrder === true;
  const forceLngLat = opts.latLngOrder === false;
  return path.map((p) => {
    const a = Array.isArray(p) ? p[0] : p.lng ?? p[0];
    const b = Array.isArray(p) ? p[1] : p.lat ?? p[1];
    if (forceLngLat) return [+a, +b];
    if (forceLatLng) return [+b, +a];
    // auto: lat thường 8–24 (Huế), lng ~107
    if (Math.abs(a) <= 90 && Math.abs(b) > 90) return [+b, +a];
    return [+a, +b];
  });
}

/**
 * @param {Array} path — [[lat,lng]] Leaflet hoặc [[lng,lat]] GeoJSON
 * @param {object} [opts]
 * @returns {GeoJSON.Feature<LineString>}
 */
export function lineGradientFeature(path, opts = {}) {
  const coords = toLngLatPath(path, opts);
  if (coords.length < 2) {
    return asFeature(
      { type: 'LineString', coordinates: coords },
      { distance: 0, distances: coords.map(() => 0), lineProgress: coords.map(() => 0), ...(opts.properties || {}) }
    );
  }
  const distances = [0];
  for (let i = 1; i < coords.length; i++) {
    const [lng0, lat0] = coords[i - 1];
    const [lng1, lat1] = coords[i];
    distances.push(distances[i - 1] + haversineM(lat0, lng0, lat1, lng1));
  }
  const total = distances[distances.length - 1] || 0;
  const lineProgress = distances.map(d => (total > 0 ? d / total : 0));
  return asFeature(
    { type: 'LineString', coordinates: coords },
    {
      distance: total,
      distances,
      lineProgress,
      ...(opts.properties || {})
    }
  );
}

/** Nhiều đường → FeatureCollection (flowPaths vùng phục vụ). */
export function lineGradientCollection(paths, opts = {}) {
  const features = (paths || [])
    .filter(p => p && p.length >= 2)
    .map((p, i) => lineGradientFeature(p, {
      ...opts,
      properties: { index: i, ...(opts.properties || {}) }
    }));
  return featureCollection(features);
}

/**
 * Path định tuyến router.js: path là [[lat,lng],...] → LineString + metrics.
 */
export function routeToLineMetrics(routeResult, opts = {}) {
  if (!routeResult?.ok || !routeResult.path?.length) return null;
  return lineGradientFeature(routeResult.path, {
    latLngOrder: true,
    properties: {
      distM: routeResult.distM,
      networkM: routeResult.networkM,
      ...(opts.properties || {})
    }
  });
}
