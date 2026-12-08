/**
 * Diện tích / chỉ tiêu từ thuộc tính tile (precompute).
 * Không gọi turf trên main thread mỗi click.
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
