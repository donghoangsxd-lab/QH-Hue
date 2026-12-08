/** Kết quả một check: pass | fail | not-yet-implemented */

export function pass(id, detail = '') {
  return { id, status: 'pass', detail };
}

export function fail(id, detail = '') {
  return { id, status: 'fail', detail };
}

export function nyi(id, detail = 'not-yet-implemented') {
  return { id, status: 'not-yet-implemented', detail };
}

export function summarize(results, { engineMeta, requested, engineSkipped = false, skipReason = '' }) {
  const counts = { pass: 0, fail: 0, 'not-yet-implemented': 0 };
  for (const r of results) counts[r.status] = (counts[r.status] || 0) + 1;
  return {
    engine: requested,
    activeEngine: engineMeta?.active || null,
    engineActive: !!engineMeta?.engineActive,
    maplibreReady: !!engineMeta?.maplibreReady,
    engineSkipped,
    skipReason: skipReason || null,
    engineMeta: engineMeta || null,
    total: results.length,
    counts,
    results
  };
}

/**
 * Exit policy:
 * - Leaflet requested + active: mọi fail → exit 1
 * - Leaflet requested nhưng không active (+ requireEngine): fail → exit 1
 * - MapLibre: NYI/fail chưa GATE bước 12 (trừ khi --require-engine và engine-not-active)
 */
export function exitCodeForReports(reports, { requireEngine = false } = {}) {
  for (const rep of reports) {
    if (requireEngine && rep.engineSkipped && (rep.counts.fail || 0) > 0) return 1;
    if (rep.engine === 'leaflet' && rep.engineActive !== false) {
      // Chỉ tính fail Leaflet khi engine thật sự là leaflet (hoặc không bị skip)
      if (!rep.engineSkipped && (rep.counts.fail || 0) > 0) return 1;
    }
  }
  return 0;
}

/** Khi requested ≠ active: mọi ID → NYI (mặc định) hoặc FAIL engine-not-active. */
export function skippedEngineResults(ids, { requested, active, requireEngine }) {
  const detail = `engine-not-active: requested=${requested} active=${active || 'unknown'}`;
  return ids.map((id) => (requireEngine ? fail(id, detail) : nyi(id, detail)));
}
