/**
 * Khóa artifact phân tích trong data-manifest (STEP 4 → STEP 7).
 * Manifest: no-cache; artifact gắn ?v=hash → immutable.
 *
 * Precompute gói slim (pack-browser): khóa có thể mang hash trong tên file
 * (`…/service-areas-index.<hash12>.json`). Client tìm theo prefix; thiếu khóa mới
 * → giữ monolith analysis/* (production chưa upload).
 */

export const ARTIFACT_KEYS = Object.freeze({
  /** Alias ổn định; manifest pack có thể dùng tên có hash — xem resolveServiceAreasIndexKey. */
  serviceAreasIndex: 'maplibre/precompute/service-areas-index.json',
  /** Monolith cũ (fallback khi chưa có index/shard). */
  serviceAreas: 'maplibre/analysis/service-areas.json',
  coverageGrid: 'maplibre/analysis/coverage-grid.json',
  floodTable: 'maplibre/analysis/flood-table.json',
  wardStats: 'maplibre/analysis/ward-stats.json',
  /** Alias ổn định; pack dùng road-graph.<hash12>.bin */
  roadGraphBinPrecompute: 'maplibre/precompute/road-graph.bin',
  /**
   * Object .gz thường trên GCS (Content-Type application/gzip, KHÔNG Content-Encoding).
   * Client tự DecompressionStream; thiếu API → fallback .bin.
   */
  roadGraphBinGzPrecompute: 'maplibre/precompute/road-graph.bin.gz',
  roadGraphBin: 'maplibre/analysis/road-graph.bin',
  /** Chỉ fallback khi chưa có bất kỳ .bin nào (gói cũ). */
  roadGraphJson: 'maplibre/analysis/road-graph.json'
});

/** Khóa precompute road-graph.*.bin.gz (hash trong tên). */
export const ROAD_GRAPH_GZ_RE = /^maplibre\/precompute\/road-graph(\.[0-9a-f]{12})?\.bin\.gz$/i;
/** Khóa precompute road-graph.*.bin (không .gz). */
export const ROAD_GRAPH_BIN_RE = /^maplibre\/precompute\/road-graph(\.[0-9a-f]{12})?\.bin$/i;

/** Prefix manifest pack-browser (hash nằm trong tên file). */
export const PRECOMPUTE_PREFIX = 'maplibre/precompute/';

/** Ngân sách bộ nhớ mặc định cho artifact đã nạp (bytes). */
export const DEFAULT_BYTE_BUDGET = 48 * 1024 * 1024;

export const STATUS = Object.freeze({
  OK: 'ok',
  NOT_AVAILABLE: 'not-available',
  ABORTED: 'aborted',
  BUDGET: 'budget-exceeded',
  ERROR: 'error'
});

export function notAvailable(reason, extra = {}) {
  return { ok: false, status: STATUS.NOT_AVAILABLE, reason, ...extra };
}

export function aborted(reason = 'aborted') {
  return { ok: false, status: STATUS.ABORTED, reason };
}

/** Tên file shard từ index.byId → khóa manifest đầy đủ. */
export function serviceAreaShardKey(fileName) {
  const name = String(fileName || '').replace(/^.*\//, '');
  if (!name) return null;
  if (name.startsWith(PRECOMPUTE_PREFIX)) return name;
  return `${PRECOMPUTE_PREFIX}${name}`;
}
