/**
 * Diện tích / chỉ tiêu từ thuộc tính tile (precompute).
 * Fallback geometry: fullLot.js ghép mảnh tile rồi gọi geometryAreaM2.
 */

function num(...vals) {
  for (const v of vals) {
    if (v == null || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

/** m² từ props tile: schema STEP 2 hoặc prototype STEP 1 (`area`). */
export function areaM2FromProps(props = {}) {
  return num(
    props.dien_tich_m2,
    props.area_m2,
    props.area,
    props.dien_tich,
    props.a
  );
}

/** Xấp xỉ equirectangular quanh vĩ độ Huế — khớp scripts/maplibre-data/lib/normalize-feature.mjs. */
function ringAreaM2(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return 0;
  const lat0 = 16.46 * Math.PI / 180;
  const mPerDegLat = 111320;
  const mPerDegLon = 111320 * Math.cos(lat0);
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    sum += (x1 * mPerDegLon) * (y2 * mPerDegLat) - (x2 * mPerDegLon) * (y1 * mPerDegLat);
  }
  return Math.abs(sum) / 2;
}

/** Diện tích polygon/multipolygon (trừ lỗ). Không dùng khi đã có dien_tich_m2. */
export function geometryAreaM2(geom) {
  if (!geom) return null;
  const polyArea = (rings) => {
    let a = ringAreaM2(rings[0] || []);
    for (let i = 1; i < rings.length; i += 1) a -= ringAreaM2(rings[i] || []);
    return Math.max(a, 0);
  };
  if (geom.type === 'Polygon') return polyArea(geom.coordinates || []);
  if (geom.type === 'MultiPolygon') {
    let a = 0;
    for (const poly of geom.coordinates || []) a += polyArea(poly || []);
    return a;
  }
  return null;
}

/** Chỉ tiêu mật độ / tầng / hệ số nếu có trong tile. */
export function planMetricsFromProps(props = {}) {
  const coverage = firstDefined(
    props.mat_do_xd,
    props.matDoXd,
    props.coverage,
    props.md
  );
  const floors = firstDefined(
    props.tang_cao,
    props.tangCao,
    props.floors,
    props.tc
  );
  const far = firstDefined(
    props.he_so_sd,
    props.heSoSd,
    props.far,
    props.hs
  );
  const plan = {};
  if (coverage != null) plan.coverage = coverage;
  if (floors != null) plan.floors = floors;
  if (far != null) plan.far = far;
  return Object.keys(plan).length ? plan : null;
}

function firstDefined(...vals) {
  for (const v of vals) {
    if (v == null || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
    const s = String(v).trim();
    if (s) return s;
  }
  return null;
}
