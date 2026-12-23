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
  // LOCAL PATCH: trừ lỗ (ring[1..]) — bản gốc chỉ tính ring ngoài
  const polyArea = (rings) => {
    let a = ringAreaM2(rings[0] || []);
    for (let i = 1; i < rings.length; i += 1) a -= ringAreaM2(rings[i] || []);
    return Math.max(a, 0);
  };
  if (geom.type === 'Polygon') {
    return polyArea(geom.coordinates || []);
  }
  if (geom.type === 'MultiPolygon') {
    let a = 0;
    for (const poly of geom.coordinates) a += polyArea(poly || []);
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
    loaiDat: raw.loaiDatRaw || '',
    cap: plan.cap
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
  // Màu hex ghi sẵn trong tile gốc (thuộc tính `c`): Leaflet (qhpkTileLayer.styleOf) dùng khi không có khóa TT16.
  const tone = String(raw.tone || '').trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(tone)) props.mau_goc = tone;

  // Không đặt `id` ở cấp Feature: tippecanoe cảnh báo "Can't represent non-numeric feature ID" cho mỗi lô.
  // promoteId của MapLibre đọc properties.id.
  return {
    type: 'Feature',
    properties: props,
    geometry: raw.geometry || null
  };
}
