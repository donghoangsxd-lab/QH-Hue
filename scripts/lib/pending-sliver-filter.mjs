/**
 * Lọc lô pending (chưa xác định loại đất) không diện tích hoặc < minM2.
 * Không bỏ lô đã map TT16 hay «Đất khác» nguồn thật.
 */
import area from '@turf/area';
import { landPatternKey, TT16_STYLES } from '../../public/js/tt16Symbols.js';

export const PENDING_SLIVER_MIN_M2 = 10;

export function foldCompact(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '');
}

export function isTrueDatKhac(text) {
  return foldCompact(text) === 'DATKHAC';
}

/** Pending = chưa có khóa TT16 và không phải «Đất khác» nguồn thật. */
export function isPendingLand(layer, name = '') {
  const key = landPatternKey(layer, name);
  if (key && TT16_STYLES[key]) return false;
  if (isTrueDatKhac(layer)) return false;
  return true;
}

/**
 * Diện tích m²: ưu tiên `area` / `dientich` (>0), không thì turf.area hình học gốc.
 * Trả 0 khi không có diện tích (prop rỗng/0 và không polygon hoặc area=0).
 */
export function parcelAreaM2(parcel) {
  if (!parcel || typeof parcel !== 'object') return 0;
  const raw = parcel.area != null ? parcel.area
    : (parcel.dientich != null ? parcel.dientich
      : (parcel.dien_tich_m2 != null ? parcel.dien_tich_m2 : null));
  if (raw != null && raw !== '') {
    const n = Number(String(raw).replace(',', '.'));
    if (Number.isFinite(n) && n > 0) return n;
  }
  const g = parcel.geometry;
  if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) return 0;
  try {
    const sq = area({ type: 'Feature', properties: {}, geometry: g });
    return Number.isFinite(sq) && sq > 0 ? sq : 0;
  } catch {
    return 0;
  }
}

/**
 * @param {object[]} parcels
 * @param {{ minM2?: number }} [opts]
 * @returns {{ parcels: object[], stats: object }}
 */
export function filterPendingSlivers(parcels, opts = {}) {
  const minM2 = Number(opts.minM2) > 0 ? Number(opts.minM2) : PENDING_SLIVER_MIN_M2;
  const kept = [];
  const stats = {
    total: 0,
    pending: 0,
    mappedOrOther: 0,
    droppedNoArea: 0,
    droppedLtMin: 0,
    keptPending: 0,
    minM2
  };
  for (const p of parcels || []) {
    stats.total += 1;
    const known = p && (p.loai_dat_known === true || p.loai_dat_known === 1
      || p.loai_dat_known === '1' || p.loai_dat_known === 'true');
    if (known) {
      stats.mappedOrOther += 1;
      kept.push(p);
      continue;
    }
    const layer = p && (p.layer || p.layer_goc || p.l) != null
      ? String(p.layer || p.layer_goc || p.l)
      : '';
    const name = p && (p.name || p.ten_lo || p.lotCode || p.n) != null
      ? String(p.name || p.ten_lo || p.lotCode || p.n)
      : '';
    if (!isPendingLand(layer, name)) {
      stats.mappedOrOther += 1;
      kept.push(p);
      continue;
    }
    stats.pending += 1;
    const a = parcelAreaM2(p);
    if (!(a > 0)) {
      stats.droppedNoArea += 1;
      continue;
    }
    if (a < minM2) {
      stats.droppedLtMin += 1;
      continue;
    }
    stats.keptPending += 1;
    kept.push(p);
  }
  stats.dropped = stats.droppedNoArea + stats.droppedLtMin;
  return { parcels: kept, stats };
}
