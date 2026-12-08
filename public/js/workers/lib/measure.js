/**
 * Đo hình học engine-agnostic — khớp turf@6.5 (CDN app) / @turf/turf:
 * - chiều dài: haversine R = 6371008.8 (turf.helpers.earthRadius)
 * - diện tích: công thức cầu ringArea của @turf/area
 * - vòng bán kính: destination + steps như turf.circle
 *
 * Thay mapEngine.measureText (turf.length / turf.area) và sketchLayer pathLen/polyArea
 * (polyArea = turf.area; pathLen Leaflet ≈ haversine R=6378137 — xem pathLengthLeaflet).
 */

export const EARTH_RADIUS_TURF = 6371008.8;
/** Leaflet CRS.Earth / LatLng.distanceTo */
export const EARTH_RADIUS_LEAFLET = 6378137;

const DEG = Math.PI / 180;
const RAD = Math.PI / 180;

function asLngLat(p) {
  if (Array.isArray(p)) {
    // [lng, lat] nếu |p[0]| > 90 hoặc rõ ràng GeoJSON; [lat,lng] nếu object-like không có
    if (p.length >= 2 && Math.abs(p[0]) <= 90 && Math.abs(p[1]) > 90) return [+p[1], +p[0]];
    return [+p[0], +p[1]];
  }
  return [+p.lng, +p.lat];
}

function asLngLats(pts) {
  return (pts || []).map(asLngLat);
}

function haversineM(lng1, lat1, lng2, lat2, R = EARTH_RADIUS_TURF) {
  const dLat = (lat2 - lat1) * RAD;
  const dLng = (lng2 - lng1) * RAD;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Chiều dài geodesic polyline ([lng,lat] hoặc {lat,lng}), mét — tương đương turf.length(..., {units:'meters'}). */
export function geodesicLength(points, { radius = EARTH_RADIUS_TURF } = {}) {
  const coords = asLngLats(points);
  if (coords.length < 2) return 0;
  let sum = 0;
  for (let i = 1; i < coords.length; i++) {
    const [lng0, lat0] = coords[i - 1];
    const [lng1, lat1] = coords[i];
    sum += haversineM(lng0, lat0, lng1, lat1, radius);
  }
  return sum;
}

/** Chiều dài kiểu Leaflet LatLng.distanceTo (R=6378137) — khớp sketchLayer.pathLen. */
export function pathLengthLeaflet(points) {
  return geodesicLength(points, { radius: EARTH_RADIUS_LEAFLET });
}

/** Diện tích đa giác (ring [lng,lat] hoặc {lat,lng}), m² — @turf/area. */
export function geodesicAreaM2(ring) {
  const coords = asLngLats(ring);
  if (coords.length < 3) return 0;
  const closed = coords[0][0] === coords[coords.length - 1][0]
    && coords[0][1] === coords[coords.length - 1][1]
    ? coords
    : [...coords, coords[0]];
  return Math.abs(ringAreaSpherical(closed));
}

export function geodesicArea(ring) {
  const m2 = geodesicAreaM2(ring);
  return { m2, ha: m2 / 10000 };
}

/** Chu vi vòng khép (mét, turf R) — geodesicLength của ring đóng. */
export function perimeter(ring) {
  const coords = asLngLats(ring);
  if (coords.length < 2) return 0;
  const closed = coords[0][0] === coords[coords.length - 1][0]
    && coords[0][1] === coords[coords.length - 1][1]
    ? coords
    : [...coords, coords[0]];
  return geodesicLength(closed);
}

// @turf/area ringArea (spherical)
const AREA_FACTOR = EARTH_RADIUS_TURF * EARTH_RADIUS_TURF / 2;

function ringAreaSpherical(coords) {
  const n = coords.length - 1;
  if (n <= 2) return 0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const lower = coords[i];
    const middle = coords[i + 1 === n ? 0 : i + 1];
    const upper = coords[i + 2 >= n ? (i + 2) % n : i + 2];
    total += (upper[0] * DEG - lower[0] * DEG) * Math.sin(middle[1] * DEG);
  }
  return total * AREA_FACTOR;
}

/** Điểm đích cách center radiusM theo bearing deg (turf.destination, units meters). */
export function destination(lng, lat, distanceM, bearingDeg, R = EARTH_RADIUS_TURF) {
  const d = distanceM / R;
  const br = bearingDeg * DEG;
  const lat1 = lat * DEG;
  const lng1 = lng * DEG;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(br)
  );
  const lng2 = lng1 + Math.atan2(
    Math.sin(br) * Math.sin(d) * Math.cos(lat1),
    Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
  );
  return [((lng2 / DEG + 540) % 360) - 180, lat2 / DEG];
}

/**
 * Vòng tròn bán kính mét quanh tâm — khớp turf.circle (steps mặc định 64, bearing âm).
 * center: [lng,lat] | {lat,lng}
 * Trả về ring [lng,lat] khép kín.
 */
export function bufferCircle(center, radiusM, { steps = 64 } = {}) {
  const [lng, lat] = asLngLat(center);
  const r = Number(radiusM);
  if (!(r > 0) || !Number.isFinite(lng) || !Number.isFinite(lat)) {
    throw new Error('bufferCircle: tâm/bán kính không hợp lệ');
  }
  const n = Math.max(3, Math.floor(steps) || 64);
  const coords = [];
  for (let i = 0; i < n; i++) {
    coords.push(destination(lng, lat, r, i * -360 / n));
  }
  coords.push(coords[0]);
  return coords;
}

/** Diện tích vòng tròn πr² (m²) — khớp sketchLayer shapeMeasure cho circle. */
export function circleAreaM2(radiusM) {
  return Math.PI * radiusM * radiusM;
}

function distPointSegM(lng, lat, a, b) {
  // Gần đúng equirectangular cục bộ rồi chiếu lên đoạn; dist cuối bằng haversine tới điểm chiếu.
  const lat0 = ((a[1] + b[1]) / 2) * DEG;
  const x = lng * DEG * Math.cos(lat0);
  const y = lat * DEG;
  const ax = a[0] * DEG * Math.cos(lat0);
  const ay = a[1] * DEG;
  const bx = b[0] * DEG * Math.cos(lat0);
  const by = b[1] * DEG;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = 0;
  if (len2 > 0) t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
  const px = ax + dx * t;
  const py = ay + dy * t;
  const plng = px / (DEG * Math.cos(lat0));
  const plat = py / DEG;
  return {
    lng: plng,
    lat: plat,
    t,
    distM: haversineM(lng, lat, plng, plat)
  };
}

/**
 * Bắt dính đỉnh/cạnh gần nhất trong toleranceM (mét).
 * vertices: [{lat,lng}|[lng,lat], ...]
 * Trả về { kind:'vertex'|'edge'|null, index, edgeIndex?, lat, lng, distM } hoặc null.
 */
export function snapNearest(cursor, vertices, { toleranceM = 2, edges = true } = {}) {
  const [clng, clat] = asLngLat(cursor);
  const pts = asLngLats(vertices);
  if (!pts.length || !(toleranceM >= 0)) return null;

  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const [lng, lat] = pts[i];
    const distM = haversineM(clng, clat, lng, lat);
    if (distM <= toleranceM && (!best || distM < best.distM)) {
      best = { kind: 'vertex', index: i, lat, lng, distM };
    }
  }
  if (best) return best;
  if (!edges || pts.length < 2) return null;

  for (let i = 0; i < pts.length - 1; i++) {
    const hit = distPointSegM(clng, clat, pts[i], pts[i + 1]);
    if (hit.distM <= toleranceM && (!best || hit.distM < best.distM)) {
      best = {
        kind: 'edge',
        index: i,
        edgeIndex: i,
        lat: hit.lat,
        lng: hit.lng,
        distM: hit.distM,
        t: hit.t
      };
    }
  }
  return best;
}

export function haversineMeters(a, b, radius = EARTH_RADIUS_TURF) {
  const [lng1, lat1] = asLngLat(a);
  const [lng2, lat2] = asLngLat(b);
  return haversineM(lng1, lat1, lng2, lat2, radius);
}
