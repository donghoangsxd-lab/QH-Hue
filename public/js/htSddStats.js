// Thống kê HT SDĐ dựng sẵn (public/data/ht-sdd-stats.json, sinh bởi scripts/build-ht-sdd-stats.mjs)
// dùng cho cột «Hiện trạng» của bảng tổng hợp sử dụng đất trong panel thông tin đồ án
// khi lô của đồ án không có hiện trạng. Không thay số hiện trạng đã có.
import { LOT_SCHEME_ALIAS } from './lotSchemeAliasMap.js';

export const HT_SDD_STATS_URL = 'data/ht-sdd-stats.json';

let statsJob = null;
export function loadHtSddStats(fetchJson) {
  if (!statsJob) {
    statsJob = Promise.resolve().then(fetchJson).then(doc => (doc && doc.schemes) || null).catch(() => { statsJob = null; return null; });
  }
  return statsJob;
}

/** Đồ án (slug catalog) → mục thống kê: slug trùng, hoặc slug tile → slug chuyên ngành (LOT_SCHEME_ALIAS). */
export function htStatsForSlug(schemes, slug) {
  if (!schemes || !slug) return null;
  const s = String(slug);
  return schemes[s] || schemes[LOT_SCHEME_ALIAS[s]] || null;
}

/** Lô HT tổng hợp: mỗi đầu mục một lô, diện tích m². Đầu mục chưa xác định → landKey null (dòng «Chưa xác định»). */
export function htStatsLots(entry, kind) {
  if (!entry || !entry.m2 || (kind && entry.kind && entry.kind !== kind)) return [];
  return Object.entries(entry.m2)
    .filter(([, v]) => Number(v) > 0)
    .map(([key, v], i) => ({
      id: `HTS${i}`, phase: 'HT', layer: '', name: '', area: Number(v),
      landKey: key === 'undetermined' ? null : key, subKey: '', pattern: '', infra: false,
      htStats: true, existing: false, polygons: []
    }));
}

export function hasHtLots(lots) {
  return (lots || []).some(l => l && l.phase === 'HT');
}
