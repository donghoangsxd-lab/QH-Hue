/** Hình học nhẹ cho truy vấn phân tích — đo trên ellipsoid WGS84 (measure.js). */

import { ellipsoidDistanceM, geodesicAreaM2 } from '../measure.js';

export function haversineM(lat1, lng1, lat2, lng2) {
  return ellipsoidDistanceM(lng1, lat1, lng2, lat2);
}

/** Ring GeoJSON [lng,lat]… — điểm trong đa giác (ray cast). */
export function pointInRing(lng, lat, ring) {
  if (!ring || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect = ((yi > lat) !== (yj > lat))
      && (lng < (xj - xi) * (lat - yi) / ((yj - yi) || 1e-15) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInPolygon(lng, lat, geometry) {
  if (!geometry) return false;
  if (geometry.type === 'Polygon') {
    const rings = geometry.coordinates;
    if (!pointInRing(lng, lat, rings[0])) return false;
    for (let h = 1; h < rings.length; h++) {
      if (pointInRing(lng, lat, rings[h])) return false;
    }
    return true;
  }
  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates.some(poly => pointInPolygon(lng, lat, { type: 'Polygon', coordinates: poly }));
  }
  if (geometry.type === 'Feature') return pointInPolygon(lng, lat, geometry.geometry);
  return false;
}

/** Diện tích polygon (m²) trên ellipsoid WGS84. */
export function polygonAreaM2(geometry) {
  return geodesicAreaM2(geometry);
}

export function asFeature(geometry, properties = {}) {
  if (!geometry) return null;
  if (geometry.type === 'Feature') {
    return {
      type: 'Feature',
      properties: { ...(geometry.properties || {}), ...properties },
      geometry: geometry.geometry
    };
  }
  return { type: 'Feature', properties, geometry };
}

export function featureCollection(features) {
  return { type: 'FeatureCollection', features: features || [] };
}
