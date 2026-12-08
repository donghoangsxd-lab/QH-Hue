/**
 * Khóa artifact phân tích trong data-manifest (STEP 4 → STEP 7).
 * Manifest: no-cache; artifact gắn ?v=hash → immutable.
 */

export const ARTIFACT_KEYS = Object.freeze({
  serviceAreas: 'maplibre/analysis/service-areas.json',
  coverageGrid: 'maplibre/analysis/coverage-grid.json',
  floodTable: 'maplibre/analysis/flood-table.json',
  wardStats: 'maplibre/analysis/ward-stats.json',
  roadGraphBin: 'maplibre/analysis/road-graph.bin',
  roadGraphJson: 'maplibre/analysis/road-graph.json'
});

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
