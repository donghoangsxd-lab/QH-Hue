/**
 * VN-2000 ↔ WGS84 cho TP. Huế — port trung thực từ public/js/cadImport.js
 * (QĐ 05/2007/QĐ-BTNMT, Position Vector / proj4 towgs84).
 * Kinh tuyến trục: 107°00' (mặc định) hoặc 107°45' — không bao giờ 108°.
 */

/** 7 tham số VN-2000 → WGS84 (QĐ 05/2007/QĐ-BTNMT) */
export const VN2000_TOWGS84 = Object.freeze([
  -191.90441429, -39.30318279, -111.45032835,
  -0.00928836, 0.01975479, -0.00427372, 0.252906278
]);

export const CRS_PRESETS = Object.freeze({
  HUE_3: Object.freeze({
    id: 'HUE_3',
    label: "VN-2000 TT-Huế (KTT 107°00', múi 3°)",
    lon0: 107,
    k0: 0.9999
  }),
  HUE_107_45: Object.freeze({
    id: 'HUE_107_45',
    label: "VN-2000 KTT 107°45', múi 3°",
    lon0: 107.75,
    k0: 0.9999
  }),
  UTM48_6: Object.freeze({
    id: 'UTM48_6',
    label: 'VN-2000 UTM múi 48 (KTT 105°, múi 6°)',
    lon0: 105,
    k0: 0.9996
  })
});

const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);
const FALSE_EASTING = 500000;
const DEG = Math.PI / 180;
const SEC = DEG / 3600;

/** Từ chối kinh tuyến 108° (sai phổ biến khi nhập CAD quanh Huế). */
export function assertHueMeridian(crs) {
  const lon0 = Number(crs?.lon0);
  if (!Number.isFinite(lon0)) throw new Error('CRS thiếu lon0');
  if (Math.abs(lon0 - 108) < 1e-9) {
    throw new Error('VN-2000 Huế không dùng kinh tuyến trục 108° — chọn 107°00\' hoặc 107°45\'');
  }
  return crs;
}

export function resolveCrs(crsOrId) {
  if (!crsOrId) return CRS_PRESETS.HUE_3;
  if (typeof crsOrId === 'string') {
    const p = CRS_PRESETS[crsOrId];
    if (!p) throw new Error(`CRS không hỗ trợ: ${crsOrId}`);
    return assertHueMeridian(p);
  }
  return assertHueMeridian(crsOrId);
}

function tmInverse(x, y, lon0, k0) {
  const M = y / k0;
  const mu = M / (A * (1 - E2 / 4 - 3 * E2 * E2 / 64 - 5 * E2 ** 3 / 256));
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const phi1 = mu
    + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu)
    + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu)
    + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const s = Math.sin(phi1), c = Math.cos(phi1), t = Math.tan(phi1);
  const C1 = EP2 * c * c, T1 = t * t;
  const N1 = A / Math.sqrt(1 - E2 * s * s);
  const R1 = A * (1 - E2) / Math.pow(1 - E2 * s * s, 1.5);
  const D = (x - FALSE_EASTING) / (N1 * k0);
  const lat = phi1 - (N1 * t / R1) * (D * D / 2
    - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * EP2) * D ** 4 / 24
    + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * EP2 - 3 * C1 * C1) * D ** 6 / 720);
  const lon = lon0 * DEG + (D - (1 + 2 * T1 + C1) * D ** 3 / 6
    + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * EP2 + 24 * T1 * T1) * D ** 5 / 120) / c;
  return [lat, lon];
}

function tmForward(lat, lon, lon0, k0) {
  const s = Math.sin(lat), c = Math.cos(lat), t = Math.tan(lat);
  const N = A / Math.sqrt(1 - E2 * s * s);
  const T = t * t, C = EP2 * c * c, Aa = (lon - lon0 * DEG) * c;
  const M = A * ((1 - E2 / 4 - 3 * E2 * E2 / 64 - 5 * E2 ** 3 / 256) * lat
    - (3 * E2 / 8 + 3 * E2 * E2 / 32 + 45 * E2 ** 3 / 1024) * Math.sin(2 * lat)
    + (15 * E2 * E2 / 256 + 45 * E2 ** 3 / 1024) * Math.sin(4 * lat)
    - (35 * E2 ** 3 / 3072) * Math.sin(6 * lat));
  const x = FALSE_EASTING + k0 * N * (Aa + (1 - T + C) * Aa ** 3 / 6
    + (5 - 18 * T + T * T + 72 * C - 58 * EP2) * Aa ** 5 / 120);
  const y = k0 * (M + N * t * (Aa * Aa / 2 + (5 - T + 9 * C + 4 * C * C) * Aa ** 4 / 24
    + (61 - 58 * T + T * T + 600 * C - 330 * EP2) * Aa ** 6 / 720));
  return [x, y];
}

function toEcef(lat, lon) {
  const N = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
  return [
    N * Math.cos(lat) * Math.cos(lon),
    N * Math.cos(lat) * Math.sin(lon),
    N * (1 - E2) * Math.sin(lat)
  ];
}

function fromEcef(X, Y, Z) {
  const p = Math.hypot(X, Y);
  let lat = Math.atan2(Z, p * (1 - E2));
  for (let i = 0; i < 6; i++) {
    const N = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
    lat = Math.atan2(Z + E2 * N * Math.sin(lat), p);
  }
  return [lat, Math.atan2(Y, X)];
}

/** Tọa độ phẳng VN-2000 (E, N mét) → [lat, lng] WGS84 */
export function vn2000ToWgs84(easting, northing, crsOrId = CRS_PRESETS.HUE_3) {
  const crs = resolveCrs(crsOrId);
  const [lat, lon] = tmInverse(easting, northing, crs.lon0, crs.k0);
  const [x, y, z] = toEcef(lat, lon);
  const [dx, dy, dz, rx, ry, rz, s] = VN2000_TOWGS84;
  const m = 1 + s * 1e-6, Rx = rx * SEC, Ry = ry * SEC, Rz = rz * SEC;
  const X = m * (x - Rz * y + Ry * z) + dx;
  const Y = m * (Rz * x + y - Rx * z) + dy;
  const Z = m * (-Ry * x + Rx * y + z) + dz;
  const [la, lo] = fromEcef(X, Y, Z);
  return [la / DEG, lo / DEG];
}

/**
 * [lat, lng] WGS84 → [E, N] mét VN-2000.
 * 7 tham số đảo dấu (sai lệch < 1 cm so với phép nghịch đảo chặt) — giữ như cadImport.js.
 */
export function wgs84ToVn2000(lat, lng, crsOrId = CRS_PRESETS.HUE_3) {
  const crs = resolveCrs(crsOrId);
  const [x, y, z] = toEcef(lat * DEG, lng * DEG);
  const [dx, dy, dz, rx, ry, rz, s] = VN2000_TOWGS84.map(v => -v);
  const m = 1 + s * 1e-6, Rx = rx * SEC, Ry = ry * SEC, Rz = rz * SEC;
  const X = m * (x - Rz * y + Ry * z) + dx;
  const Y = m * (Rz * x + y - Rx * z) + dy;
  const Z = m * (-Ry * x + Rx * y + z) + dz;
  const [la, lo] = fromEcef(X, Y, Z);
  return tmForward(la, lo, crs.lon0, crs.k0);
}

/** Nhiều điểm [E,N] → [[lat,lng], ...] */
export function vn2000PointsToWgs84(points, crsOrId = CRS_PRESETS.HUE_3) {
  const crs = resolveCrs(crsOrId);
  return (points || []).map(([e, n]) => vn2000ToWgs84(e, n, crs));
}

/** Nhiều điểm {lat,lng}|[lng,lat] → [[E,N], ...] — mode 'latlng' | 'lnglat' */
export function wgs84PointsToVn2000(points, crsOrId = CRS_PRESETS.HUE_3, mode = 'latlng') {
  const crs = resolveCrs(crsOrId);
  return (points || []).map((p) => {
    if (Array.isArray(p)) {
      if (mode === 'lnglat') return wgs84ToVn2000(p[1], p[0], crs);
      return wgs84ToVn2000(p[0], p[1], crs);
    }
    return wgs84ToVn2000(+p.lat, +p.lng, crs);
  });
}
