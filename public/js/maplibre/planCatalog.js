// Danh mục đồ án cho Panel B (MapLibre merged): QHC / QHPK / QHCT từ index tĩnh.

import { QHC_TILE_INDEX } from '../qhcTileIndex.js';
import { QHPK_TILE_INDEX } from '../qhpkTileIndex.js';
import { QHCT_TILE_INDEX } from '../qhctTileIndex.js';

const LEVEL_META = {
  qhc: { label: 'QHC 1/10.000', sourceSlug: 'qhc_10000' },
  qhpk: { label: 'QH phân khu 1/2.000', sourceSlug: 'qhpk_2000' },
  qhct: { label: 'QH chi tiết 1/500', sourceSlug: 'qhct_500' }
};

/**
 * QHPK_TILE_INDEX Leaflet gồm cả vài QHCT pilot (Nam Giao, Hương Long…).
 * Lô các slug qhct-* nằm ở nguồn gộp qhct_500, không phải qhpk_2000.
 */
export function sourceSlugForScheme(slug, level) {
  const s = String(slug || '');
  if (s.startsWith('qhct-')) return 'qhct_500';
  if (s.startsWith('qhc-')) return 'qhc_10000';
  if (s.startsWith('qhpk-') || s.startsWith('qhp-')) return 'qhpk_2000';
  return LEVEL_META[level]?.sourceSlug || 'qhpk_2000';
}

function rowsFrom(index, level) {
  return (index || []).map((row) => ({
    slug: row.slug,
    name: row.name || row.slug,
    level,
    bbox: row.bbox || null,
    sourceSlug: sourceSlugForScheme(row.slug, level)
  }));
}

/** Nguồn PMTiles gộp cần bật cho cấp UI (QHPK → qhpk_2000 + qhct_500 nếu index có QHCT). */
export function sourcesForLevel(level) {
  const schemes = schemesForLevel(level);
  const needed = new Set();
  for (const row of schemes) {
    if (row.sourceSlug) needed.add(row.sourceSlug);
  }
  const primary = LEVEL_META[level]?.sourceSlug;
  if (primary) needed.add(primary);
  return [...needed];
}

/** Cấp droplist UI (qhc10/qhpk/qhct) → khóa catalog. */
export function catalogLevelFromUi(level) {
  if (level === 'qhc10') return 'qhc';
  if (level === 'qhpk') return 'qhpk';
  if (level === 'qhct') return 'qhct';
  return null;
}

/** Toàn bộ đồ án có trong catalog tile (Leaflet index). */
export function allSchemeCatalog() {
  return [
    ...rowsFrom(QHC_TILE_INDEX, 'qhc'),
    ...rowsFrom(QHPK_TILE_INDEX, 'qhpk'),
    ...rowsFrom(QHCT_TILE_INDEX, 'qhct')
  ].sort((a, b) => String(a.name).localeCompare(String(b.name), 'vi'));
}

export function schemesForLevel(level) {
  if (level === 'qhc') return rowsFrom(QHC_TILE_INDEX, 'qhc');
  if (level === 'qhpk') return rowsFrom(QHPK_TILE_INDEX, 'qhpk');
  if (level === 'qhct') return rowsFrom(QHCT_TILE_INDEX, 'qhct');
  return allSchemeCatalog();
}

export function levelMeta(level) {
  return LEVEL_META[level] || null;
}

export function mergedSourceLevels() {
  return ['qhc', 'qhpk', 'qhct'].map((level) => ({
    level,
    ...LEVEL_META[level]
  }));
}
