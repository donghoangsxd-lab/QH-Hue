/** Hình học nhẹ cho truy vấn phân tích (không phụ thuộc turf CDN). */

const EARTH_R = 6371008.8;
const RAD = Math.PI / 180;

export function haversineM(lat1, lng1, lat2, lng2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLng = (lng2 - lng1) * RAD;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(a)));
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

/** Diện tích polygon xấp xỉ (m²) — công thức spherical excess đơn giản / equirect. */
export function polygonAreaM2(geometry) {
  const polys = [];
  if (!geometry) return 0;
  if (geometry.type === 'Polygon') polys.push(geometry.coordinates);
  else if (geometry.type === 'MultiPolygon') polys.push(...geometry.coordinates);
  else if (geometry.type === 'Feature') return polygonAreaM2(geometry.geometry);
  else return 0;

  let total = 0;
  for (const rings of polys) {
    if (!rings?.[0]?.length) continue;
    total += Math.abs(ringAreaM2(rings[0]));
    for (let h = 1; h < rings.length; h++) total -= Math.abs(ringAreaM2(rings[h]));
  }
  return total;
}

function ringAreaM2(ring) {
  if (!ring || ring.length < 3) return 0;
  let lat0 = 0;
  for (const p of ring) lat0 += p[1];
  lat0 /= ring.length;
  const kLat = 111320;
  const kLng = 111320 * Math.cos(lat0 * RAD);
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0] * kLng, yi = ring[i][1] * kLat;
    const xj = ring[j][0] * kLng, yj = ring[j][1] * kLat;
    area += (xj * yi - xi * yj);
  }
  return area / 2;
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
