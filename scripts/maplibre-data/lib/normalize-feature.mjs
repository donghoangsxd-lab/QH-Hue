import { resolveLoaiDat } from './loai-dat.mjs';
import { thuTuUuTien } from './priority.mjs';

function ringAreaM2(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return 0;
  // Xấp xỉ equirectangular quanh vĩ độ Huế (~16.46°)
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

export function geometryAreaM2(geom) {
  if (!geom) return null;
  if (geom.type === 'Polygon') {
    return ringAreaM2(geom.coordinates[0] || []);
  }
  if (geom.type === 'MultiPolygon') {
    let a = 0;
    for (const poly of geom.coordinates) a += ringAreaM2(poly[0] || []);
    return a;
  }
  return null;
}

function trangThaiFromPhase(phase) {
  const p = String(phase || '').toUpperCase();
  if (p === 'HT' || p === 'HIEN_TRANG' || p === 'HIỆN TRẠNG') return 'hien_trang';
  if (/S0|S1|S2/.test(p)) return 'quy_hoach';
  return 'quy_hoach';
}

/**
 * Chuẩn hóa 1 feature theo schema §5.
 * id = ma_do_an + '_' + id gốc (promoteId).
 */
export function normalizeFeature(raw, plan, { biThayThe = false } = {}) {
  const ma = plan.slug;
  const rawId = String(raw.rawId || '').trim();
  const id = rawId ? `${ma}_${rawId}` : '';
  const loai = resolveLoaiDat({
    layer: raw.layer,
    name: raw.name,
    ma: raw.loaiDatRaw || '',
    loaiDat: raw.loaiDatRaw || ''
  });
  const area = raw.area_m2 != null && Number.isFinite(raw.area_m2)
    ? Number(raw.area_m2)
    : geometryAreaM2(raw.geometry);

  const props = {
    id,
    ma_do_an: ma,
    cap: plan.cap,
    thu_tu_uu_tien: thuTuUuTien({
      cap: plan.cap,
      decisionDate: plan.decisionDate,
      decision: plan.decision,
      catalogOrder: plan.catalogOrder
    }),
    trang_thai: trangThaiFromPhase(raw.phase),
    loai_dat: loai.code,
    loai_dat_known: loai.known,
    loai_dat_source: loai.source,
    dien_tich_m2: area != null ? Math.round(area * 100) / 100 : null,
    dien_tich_ha: area != null ? Math.round((area / 10000) * 1e4) / 1e4 : null,
    mat_do_xd: raw.coverage != null && String(raw.coverage).trim() !== '' ? String(raw.coverage) : null,
    tang_cao: raw.floors != null && String(raw.floors).trim() !== '' ? String(raw.floors) : null,
    he_so_sd: raw.far != null && String(raw.far).trim() !== '' ? String(raw.far) : null,
    bi_thay_the: Boolean(biThayThe),
    layer_goc: raw.layer || '',
    ten_lo: raw.name || '',
    decision: plan.decision || '',
    decision_date: plan.decisionDate || ''
  };

  return {
    type: 'Feature',
    id, // promoteId
    properties: props,
    geometry: raw.geometry || null
  };
}
