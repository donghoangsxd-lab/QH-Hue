// Danh mục đồ án cho Panel B (MapLibre merged): QHC / QHPK / QHCT từ index tĩnh.

import { QHC_TILE_INDEX } from '../qhcTileIndex.js';
import { QHPK_TILE_INDEX } from '../qhpkTileIndex.js';
import { QHCT_TILE_INDEX } from '../qhctTileIndex.js';
import { DATA_MANIFEST } from '../dataManifest.js';
import { dropSupersededSchemes } from '../supersededSchemes.js';

const LEVEL_META = {
  qhc: { label: 'QHC 1/10.000', sourceSlug: 'qhc_10000' },
  qhpk: { label: 'QH phân khu 1/2.000', sourceSlug: 'qhpk_2000' },
  qhct: { label: 'QH chi tiết 1/500', sourceSlug: 'qhct_500' }
};

/** QHCT 1/2000 nằm trong QHPK_TILE_INDEX (Leaflet vẽ từ qhpk-pilot z10–16). */
export function qhctPilotsInQhpkIndex() {
  return (QHPK_TILE_INDEX || []).filter((row) => String(row?.slug || '').startsWith('qhct-'));
}

function hasQhpkPilotTile(slug) {
  const key = `qhpk-pilot/${slug}.pmtiles`;
  return !!(DATA_MANIFEST && Object.prototype.hasOwnProperty.call(DATA_MANIFEST, key));
}

/**
 * Nguồn PMTiles lẻ cho QHCT pilot trên cấp QHPK — chỉ z13 (bổ sung handoff trước qhct_500).
 * z10–12: qhpk_2000 gộp (promoteId id). z≥14: qhct_500 (CB-136 header z11–20; bridge cắt ở 14).
 * Tile bridge z10–12 hay có i rỗng → feature-state một màu; không dùng tầng đó.
 */
export function qhpkPilotBridgePlans() {
  return qhctPilotsInQhpkIndex()
    .filter((row) => hasQhpkPilotTile(row.slug))
    .map((row) => ({
      slug: row.slug,
      name: row.name || row.slug,
      root: 'qhpk-pilot',
      level: 'qhpk',
      scaleBase: 200,
      bbox: row.bbox || null,
      merged: false,
      pilotBridge: true,
      sourceLayer: 'lots',
      promoteId: 'i',
      minzoom: 13,
      // maxzoom exclusive → còn hiện tới z13; z14+ do qhct_500.
      maxzoom: 14,
      sourceMaxZoom: 16
    }));
}

/**
 * QHPK_TILE_INDEX Leaflet gồm cả vài QHCT pilot (Nam Giao, Hương Long…).
 * Cấp QHPK: slug tự nguồn (qhpk-pilot bridge). Cấp QHCT: vẫn qhct_500.
 */
export function sourceSlugForScheme(slug, level) {
  const s = String(slug || '');
  if (s.startsWith('qhct-') && level === 'qhpk' && hasQhpkPilotTile(s)) return s;
  if (s.startsWith('qhct-')) return 'qhct_500';
  if (s.startsWith('qhc-')) return 'qhc_10000';
  if (s.startsWith('qhpk-') || s.startsWith('qhp-')) return 'qhpk_2000';
  return LEVEL_META[level]?.sourceSlug || 'qhpk_2000';
}

function rowsFrom(index, level) {
  return dropSupersededSchemes(index).map((row) => ({
    slug: row.slug,
    name: row.name || row.slug,
    level,
    bbox: row.bbox || null,
    center: !!row.center,
    sourceSlug: sourceSlugForScheme(row.slug, level)
  }));
}

/** Nguồn PMTiles gộp cần bật cho cấp UI (QHPK → qhpk_2000 + bridge + qhct_500 nếu có pilot). */
export function sourcesForLevel(level) {
  const schemes = schemesForLevel(level);
  const needed = new Set();
  for (const row of schemes) {
    if (row.sourceSlug) needed.add(row.sourceSlug);
  }
  const primary = LEVEL_META[level]?.sourceSlug;
  if (primary) needed.add(primary);
  // QHPK: kèm qhct_500 khi index có QHCT pilot — handoff z≥14 (bridge chỉ z10–13).
  if (level === 'qhpk' && qhctPilotsInQhpkIndex().some((row) => hasQhpkPilotTile(row.slug))) {
    needed.add('qhct_500');
  }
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
