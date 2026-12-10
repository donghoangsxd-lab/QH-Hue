// Khớp slug/tên đồ án QHCT với PMTiles phân lô (một file / đồ án; props.s = slug).
import { QHCT_PHANLO_TILE_INDEX } from './qhctPhanLoTileIndex.js';

export const PHANLO_LAYER_KEY = 'ban-do-phan-lo';
export const PHANLO_LABEL = 'Bản đồ phân lô';

const bySlug = new Map(QHCT_PHANLO_TILE_INDEX.map((s) => [s.slug, s]));
const byName = new Map(QHCT_PHANLO_TILE_INDEX.map((s) => [s.name, s]));

export function qhctPhanLoSchemes() {
  return QHCT_PHANLO_TILE_INDEX;
}

export function qhctPhanLoBySlug(slug) {
  const key = String(slug || '').trim();
  return key ? bySlug.get(key) || null : null;
}

export function qhctPhanLoByName(name) {
  const key = String(name || '').trim();
  return key ? byName.get(key) || null : null;
}

/** Đồ án có lớp phân lô khi slug hoặc Ten_QH khớp tile index. */
export function qhctPhanLoForEntry(entry) {
  if (!entry) return null;
  return qhctPhanLoBySlug(entry.slug) || qhctPhanLoByName(entry.tenQH || entry.name) || null;
}

export function filterPhanLoSchemes(enabledSlugs, tileBbox) {
  const allow = enabledSlugs instanceof Set ? enabledSlugs : new Set(enabledSlugs || []);
  if (!allow.size) return [];
  return QHCT_PHANLO_TILE_INDEX.filter((s) => {
    if (!allow.has(s.slug)) return false;
    if (!Array.isArray(s.bbox) || s.bbox.length !== 4 || !tileBbox) return true;
    return s.bbox[0] <= tileBbox[2] && s.bbox[2] >= tileBbox[0]
      && s.bbox[1] <= tileBbox[3] && s.bbox[3] >= tileBbox[1];
  });
}
