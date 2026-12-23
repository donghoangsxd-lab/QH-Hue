/**
 * Đo hình học trên ellipsoid WGS84 (khớp sát mặt phẳng VN-2000 tại Huế).
 * - Diện tích: authalic latitude β + bán kính authalic R_q (thay công thức cầu turf R=6378137 / 6371008.8).
 * - Chiều dài: Vincenty inverse trên WGS84 a,f (fallback Andoyer-Lambert / haversine).
 * Hỗ trợ ring [lng,lat]|{lat,lng}, Polygon/MultiPolygon, Feature/FeatureCollection.
 */

/** Bán kính trung bình turf (chỉ còn dùng cho bufferCircle / destination tương thích turf.circle). */
export const EARTH_RADIUS_TURF = 6371008.8;
/** Leaflet CRS.Earth — giữ export; đo thực tế dùng Vincenty. */
export const EARTH_RADIUS_LEAFLET = 6378137;

/** WGS84 */
export const WGS84_A = 6378137;
export const WGS84_F = 1 / 298.257223563;
const WGS84_B = WGS84_A * (1 - WGS84_F);
const WGS84_E2 = WGS84_F * (2 - WGS84_F);
const WGS84_E = Math.sqrt(WGS84_E2);

const DEG = Math.PI / 180;
const RAD = Math.PI / 180;

/** q(π/2) và R_q² cho diện tích authalic (Snyder / GeographicLib). */
const AUTHALIC_QP = (() => {
  const e = WGS84_E;
  const e2 = WGS84_E2;
  return (1 - e2) * (1 / (1 - e2) - (1 / (2 * e)) * Math.log((1 - e) / (1 + e)));
})();
const AUTHALIC_RQ2 = (WGS84_A * WGS84_A * AUTHALIC_QP) / 2;
const AREA_FACTOR = AUTHALIC_RQ2 / 2;

function asLngLat(p) {
  if (Array.isArray(p)) {
    if (p.length >= 2 && Math.abs(p[0]) <= 90 && Math.abs(p[1]) > 90) return [+p[1], +p[0]];
    return [+p[0], +p[1]];
  }
  return [+p.lng, +p.lat];
}

function asLngLats(pts) {
  return (pts || []).map(asLngLat);
}

function ensureClosed(coords) {
  if (coords.length < 2) return coords;
  const a = coords[0];
  const b = coords[coords.length - 1];
  if (a[0] === b[0] && a[1] === b[1]) return coords;
  return [...coords, a];
}

/** Authalic latitude β (rad) từ geographic φ (rad). */
function authalicLat(phi) {
  const s = Math.sin(phi);
  const e = WGS84_E;
  const e2 = WGS84_E2;
  const q = (1 - e2) * (
    s / (1 - e2 * s * s) - (1 / (2 * e)) * Math.log((1 - e * s) / (1 + e * s))
  );
  const sinB = Math.max(-1, Math.min(1, q / AUTHALIC_QP));
  return Math.asin(sinB);
}

/** Diện tích có dấu một ring đóng trên ellipsoid (m²). */
function ringAreaEllipsoid(coords) {
  const n = coords.length - 1;
  if (n <= 2) return 0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const lower = coords[i];
    const middle = coords[i + 1 === n ? 0 : i + 1];
    const upper = coords[i + 2 >= n ? (i + 2) % n : i + 2];
    const beta = authalicLat(middle[1] * DEG);
    total += (upper[0] * DEG - lower[0] * DEG) * Math.sin(beta);
  }
  return total * AREA_FACTOR;
}

function polygonCoordsAreaM2(coords) {
  if (!coords || !coords.length) return 0;
  let total = Math.abs(ringAreaEllipsoid(ensureClosed(asLngLats(coords[0]))));
  for (let i = 1; i < coords.length; i++) {
    total -= Math.abs(ringAreaEllipsoid(ensureClosed(asLngLats(coords[i]))));
  }
  return Math.max(0, total);
}

function isLngLatPair(p) {
  return Array.isArray(p) && p.length >= 2 && Number.isFinite(+p[0]) && Number.isFinite(+p[1]);
}

function isPointLike(p) {
  return isLngLatPair(p) || (p && (Number.isFinite(+p.lat) || Number.isFinite(+p.lng)));
}

/** Ring điểm: [[lng,lat], ...] hoặc [{lat,lng}, ...] */
function isRing(arr) {
  return Array.isArray(arr) && arr.length >= 1 && isPointLike(arr[0]);
}

/** Polygon coords GeoJSON: [outerRing, ...holes] */
function isPolygonCoords(arr) {
  return Array.isArray(arr) && arr.length >= 1
    && Array.isArray(arr[0]) && isPointLike(arr[0][0]);
}

/**
 * Diện tích m² — nhận ring, polygon coords [outer,...holes], Geometry/Feature/FeatureCollection.
 * Tương đương turf.area nhưng trên ellipsoid WGS84.
 */
export function geodesicAreaM2(input) {
  if (!input) return 0;

  if (Array.isArray(input)) {
    if (isRing(input) && !isPolygonCoords(input)) {
      const coords = ensureClosed(asLngLats(input));
      if (coords.length < 4) return 0;
      return Math.abs(ringAreaEllipsoid(coords));
    }
    if (isPolygonCoords(input)) return polygonCoordsAreaM2(input);
    // MultiPolygon coords: [[[ring]], [[ring]]]
    if (Array.isArray(input[0]) && isPolygonCoords(input[0])) {
      return input.reduce((s, poly) => s + polygonCoordsAreaM2(poly), 0);
    }
    return 0;
  }

  const type = input.type;
  if (type === 'FeatureCollection') {
    return (input.features || []).reduce((s, f) => s + geodesicAreaM2(f), 0);
  }
  if (type === 'Feature') return geodesicAreaM2(input.geometry);
  if (type === 'Polygon') return polygonCoordsAreaM2(input.coordinates);
  if (type === 'MultiPolygon') {
    return (input.coordinates || []).reduce((s, poly) => s + polygonCoordsAreaM2(poly), 0);
  }
  if (type === 'GeometryCollection') {
    return (input.geometries || []).reduce((s, g) => s + geodesicAreaM2(g), 0);
  }
  return 0;
}

/** Alias tương đương turf.area (m², WGS84). */
export const area = geodesicAreaM2;

export function geodesicArea(input) {
  const m2 = geodesicAreaM2(input);
  return { m2, ha: m2 / 10000 };
}

function haversineM(lng1, lat1, lng2, lat2, R = EARTH_RADIUS_TURF) {
  const dLat = (lat2 - lat1) * RAD;
  const dLng = (lng2 - lng1) * RAD;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Andoyer-Lambert trên ellipsoid (đủ chính xác khoảng ngắn; fallback Vincenty).
 * Trả về mét; 0 nếu trùng điểm.
 */
function andoyerLambertM(lng1, lat1, lng2, lat2) {
  const f = WGS84_F;
  const a = WGS84_A;
  const φ1 = lat1 * RAD;
  const φ2 = lat2 * RAD;
  const L = (lng2 - lng1) * RAD;
  const F = (φ1 + φ2) / 2;
  const G = (φ1 - φ2) / 2;
  const l = L / 2;
  if (Math.abs(φ1 - φ2) < 1e-15 && Math.abs(L) < 1e-15) return 0;

  const sinG = Math.sin(G);
  const cosG = Math.cos(G);
  const sinF = Math.sin(F);
  const cosF = Math.cos(F);
  const sinl = Math.sin(l);
  const cosl = Math.cos(l);

  const S = sinG * sinG * cosl * cosl + cosF * cosF * sinl * sinl;
  const C = cosG * cosG * cosl * cosl + sinF * sinF * sinl * sinl;
  if (S <= 0 || C <= 0) return NaN;
  const omega = Math.atan(Math.sqrt(S / C));
  const R = Math.sqrt(S * C) / omega;
  const D = 2 * omega * a;
  const H1 = (3 * R - 1) / (2 * C);
  const H2 = (3 * R + 1) / (2 * S);
  return D * (1 + f * (H1 * sinF * sinF * cosG * cosG - H2 * cosF * cosF * sinG * sinG));
}

/**
 * Vincenty inverse (WGS84). Trả về mét; NaN nếu không hội tụ (đối cực gần).
 * Điểm trùng → 0.
 */
function vincentyM(lng1, lat1, lng2, lat2) {
  const a = WGS84_A;
  const b = WGS84_B;
  const f = WGS84_F;
  const L = (lng2 - lng1) * RAD;
  const φ1 = lat1 * RAD;
  const φ2 = lat2 * RAD;
  if (Math.abs(φ1 - φ2) < 1e-15 && Math.abs(L) < 1e-15) return 0;

  const U1 = Math.atan((1 - f) * Math.tan(φ1));
  const U2 = Math.atan((1 - f) * Math.tan(φ2));
  const sinU1 = Math.sin(U1);
  const cosU1 = Math.cos(U1);
  const sinU2 = Math.sin(U2);
  const cosU2 = Math.cos(U2);

  let λ = L;
  let λPrev;
  let sinλ;
  let cosλ;
  let sinσ;
  let cosσ;
  let σ;
  let sinα;
  let cos2α;
  let cos2σm;
  let C;

  let iter = 0;
  do {
    sinλ = Math.sin(λ);
    cosλ = Math.cos(λ);
    const sinSqσ = (cosU2 * sinλ) ** 2
      + (cosU1 * sinU2 - sinU1 * cosU2 * cosλ) ** 2;
    if (sinSqσ === 0) return 0; // trùng / đối cực suy biến → 0
    sinσ = Math.sqrt(sinSqσ);
    cosσ = sinU1 * sinU2 + cosU1 * cosU2 * cosλ;
    σ = Math.atan2(sinσ, cosσ);
    sinα = (cosU1 * cosU2 * sinλ) / sinσ;
    cos2α = 1 - sinα * sinα;
    cos2σm = cos2α !== 0 ? cosσ - (2 * sinU1 * sinU2) / cos2α : 0;
    C = (f / 16) * cos2α * (4 + f * (4 - 3 * cos2α));
    λPrev = λ;
    λ = L + (1 - C) * f * sinα * (
      σ + C * sinσ * (cos2σm + C * cosσ * (-1 + 2 * cos2σm * cos2σm))
    );
  } while (Math.abs(λ - λPrev) > 1e-12 && ++iter < 100);

  if (iter >= 100) return NaN;

  const u2 = (cos2α * (a * a - b * b)) / (b * b);
  const A = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
  const B = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
  const Δσ = B * sinσ * (
    cos2σm + (B / 4) * (
      cosσ * (-1 + 2 * cos2σm * cos2σm)
      - (B / 6) * cos2σm * (-3 + 4 * sinσ * sinσ) * (-3 + 4 * cos2σm * cos2σm)
    )
  );
  return b * A * (σ - Δσ);
}

/** Khoảng cách ellipsoid WGS84 giữa hai điểm (lng,lat độ), mét. */
export function ellipsoidDistanceM(lng1, lat1, lng2, lat2) {
  if (!Number.isFinite(lng1) || !Number.isFinite(lat1)
    || !Number.isFinite(lng2) || !Number.isFinite(lat2)) return 0;
  if (lng1 === lng2 && lat1 === lat2) return 0;

  let d = vincentyM(lng1, lat1, lng2, lat2);
  if (Number.isFinite(d)) return d;

  d = andoyerLambertM(lng1, lat1, lng2, lat2);
  if (Number.isFinite(d) && d >= 0) return d;

  // Đới cực / không hội tụ: haversine trên bán kính trung bình WGS84
  const Rm = (2 * WGS84_A + WGS84_B) / 3;
  return haversineM(lng1, lat1, lng2, lat2, Rm);
}

function lineCoordsLengthM(coords) {
  const pts = asLngLats(coords);
  if (pts.length < 2) return 0;
  let sum = 0;
  for (let i = 1; i < pts.length; i++) {
    const [lng0, lat0] = pts[i - 1];
    const [lng1, lat1] = pts[i];
    sum += ellipsoidDistanceM(lng0, lat0, lng1, lat1);
  }
  return sum;
}

function multiLineLengthM(coords) {
  return (coords || []).reduce((s, line) => s + lineCoordsLengthM(line), 0);
}

function polygonLengthM(coords) {
  // Chu vi mọi ring (khớp turf.length trên Polygon)
  return (coords || []).reduce((s, ring) => s + lineCoordsLengthM(ensureClosed(asLngLats(ring))), 0);
}

/**
 * Chiều dài geodesic (mét) trên WGS84.
 * Nhận: mảng điểm, LineString/MultiLineString/Polygon/MultiPolygon, Feature(/Collection).
 * opts.radius bị bỏ qua (giữ chữ ký cũ); luôn ellipsoid.
 */
export function geodesicLength(input, _opts = {}) {
  if (!input) return 0;

  if (Array.isArray(input)) {
    if (isRing(input) && !isPolygonCoords(input)) return lineCoordsLengthM(input);
    // MultiLine: [[pt,...],[pt,...]]
    if (Array.isArray(input[0]) && isRing(input[0]) && isPointLike(input[0][0])) {
      return multiLineLengthM(input);
    }
    return 0;
  }

  const type = input.type;
  if (type === 'FeatureCollection') {
    return (input.features || []).reduce((s, f) => s + geodesicLength(f), 0);
  }
  if (type === 'Feature') return geodesicLength(input.geometry);
  if (type === 'LineString') return lineCoordsLengthM(input.coordinates);
  if (type === 'MultiLineString') return multiLineLengthM(input.coordinates);
  if (type === 'Polygon') return polygonLengthM(input.coordinates);
  if (type === 'MultiPolygon') {
    return (input.coordinates || []).reduce((s, poly) => s + polygonLengthM(poly), 0);
  }
  if (type === 'GeometryCollection') {
    return (input.geometries || []).reduce((s, g) => s + geodesicLength(g), 0);
  }
  return 0;
}

/** Alias tương đương turf.length(..., {units:'meters'}). */
export const length = geodesicLength;

/**
 * Chiều dài đo thực tế (Vincenty). Trước đây haversine R=6378137 (Leaflet);
 * giờ dùng chung ellipsoid để nhãn phác thảo / MapLibre khớp thực tế.
 */
export function pathLengthLeaflet(points) {
  return geodesicLength(points);
}

/** Chu vi vòng khép (mét, WGS84). */
export function perimeter(ring) {
  const coords = asLngLats(ring);
  if (coords.length < 2) return 0;
  return geodesicLength(ensureClosed(coords));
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
  const lat0 = ((a[1] + b[1]) / 2) * DEG;
  const x = lng * DEG * Math.cos(lat0);
  const y = lat * DEG;
  const ax = a[0] * DEG * Math.cos(lat0);
  const ay = a[1] * DEG;
  const bx = b[0] * DEG * Math.cos(lat0);
  const by = b[1] * DEG;
  const dx = bx - ax;
  const dy = by - ay;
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
    distM: ellipsoidDistanceM(lng, lat, plng, plat)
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
    const distM = ellipsoidDistanceM(clng, clat, lng, lat);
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

/**
 * Khoảng cách điểm–điểm (mét).
 * Có `radius` → haversine cầu (CAD circle round-trip với EARTH_RADIUS_LEAFLET).
 * Không có → ellipsoid WGS84 (Vincenty).
 */
export function haversineMeters(a, b, radius) {
  const [lng1, lat1] = asLngLat(a);
  const [lng2, lat2] = asLngLat(b);
  if (radius != null && Number.isFinite(radius) && radius > 0) {
    return haversineM(lng1, lat1, lng2, lat2, radius);
  }
  return ellipsoidDistanceM(lng1, lat1, lng2, lat2);
}
