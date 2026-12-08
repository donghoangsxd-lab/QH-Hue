// Danh mục đồ án cho Panel B (MapLibre merged): QHC / QHPK / QHCT từ index tĩnh.

import { QHC_TILE_INDEX } from '../qhcTileIndex.js';
import { QHPK_TILE_INDEX } from '../qhpkTileIndex.js';
import { QHCT_TILE_INDEX } from '../qhctTileIndex.js';

const LEVEL_META = {
  qhc: { label: 'QHC 1/10.000', sourceSlug: 'qhc_10000' },
  qhpk: { label: 'QH phân khu 1/2.000', sourceSlug: 'qhpk_2000' },
  qhct: { label: 'QH chi tiết 1/500', sourceSlug: 'qhct_500' }
};

function rowsFrom(index, level) {
  return (index || []).map((row) => ({
    slug: row.slug,
    name: row.name || row.slug,
    level,
    bbox: row.bbox || null,
    sourceSlug: LEVEL_META[level].sourceSlug
  }));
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
