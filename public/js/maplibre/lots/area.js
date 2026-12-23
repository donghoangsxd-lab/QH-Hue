/**
 * Diện tích / chỉ tiêu từ thuộc tính tile (precompute).
 * Fallback geometry: fullLot.js ghép mảnh tile rồi gọi geometryAreaM2 (ellipsoid WGS84).
 */

import { geodesicAreaM2 } from '../../workers/lib/measure.js';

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

/** Diện tích polygon/multipolygon (trừ lỗ) trên ellipsoid WGS84. Không dùng khi đã có dien_tich_m2. */
export function geometryAreaM2(geom) {
  if (!geom) return null;
  const m2 = geodesicAreaM2(geom);
  return Number.isFinite(m2) ? m2 : null;
}

/** Chỉ tiêu mật độ / tầng / hệ số: tile MapLibre, parcel.plan, hoặc cột Sheet facility. */
export function planMetricsFromProps(props = {}) {
  const nested = props.plan && typeof props.plan === 'object' ? props.plan : null;
  const coverage = firstDefined(
    props.mat_do_xd,
    props.matDoXd,
    props.MatDoXD,
    props.coverage,
    nested?.coverage,
    props.md
  );
  const floors = firstDefined(
    props.tang_cao,
    props.tangCao,
    props.TangCao,
    props.floors,
    nested?.floors,
    props.tc
  );
  const far = firstDefined(
    props.he_so_sd,
    props.heSoSd,
    props.HeSoSDD,
    props.far,
    nested?.far,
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

/** promoteId `ma_do_an_rawId` → rawId (Leaflet props.i / parcel.id). */
export function rawLotIdFromProps(props = {}) {
  const id = String(props.id || props.i || '').trim();
  if (!id) return '';
  const ma = String(props.ma_do_an || props.s || '').trim();
  if (ma && id.startsWith(`${ma}_`)) return id.slice(ma.length + 1);
  return id;
}
