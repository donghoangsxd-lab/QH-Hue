/**
 * Thống kê phường/xã từ ward-stats precompute (skeleton + chỗ chờ GEE kỳ cố định).
 */
import { STATUS, notAvailable } from './keys.js';

/**
 * @param {object} store
 * @param {object} [query]
 * @param {string} [query.ward] — tên phường/xã (khớp một phần không phân biệt hoa thường)
 * @param {AbortSignal} [query.signal]
 */
export async function queryWardStats(store, query = {}) {
  const loaded = await store.loadWardStats(query.signal);
  if (!loaded.ok) {
    return loaded.status === STATUS.NOT_AVAILABLE
      ? notAvailable(loaded.reason || 'ward_stats_missing')
      : loaded;
  }
  const data = loaded.data;
  let wards = data.wards || [];
  if (query.ward) {
    const q = String(query.ward).toLowerCase();
    wards = wards.filter(w => String(w.name || '').toLowerCase().includes(q));
    if (!wards.length) return notAvailable(`ward_not_found:${query.ward}`);
  }
  return {
    ok: true,
    status: STATUS.OK,
    source: 'artifact',
    kind: data.kind || 'ward_stats',
    qcvnCodes: data.qcvnCodes || null,
    builtAt: data.builtAt || null,
    wardCount: wards.length,
    wards,
    note: data.note || 'ward_stats precompute — pop/coverage có thể null đến khi điền kỳ GEE cố định.'
  };
}
