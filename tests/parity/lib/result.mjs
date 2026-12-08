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

export function summarize(results, { engine, requested }) {
  const counts = { pass: 0, fail: 0, 'not-yet-implemented': 0 };
  for (const r of results) counts[r.status] = (counts[r.status] || 0) + 1;
  return {
    engine: requested,
    activeEngine: engine?.active || null,
    maplibreReady: !!engine?.maplibreReady,
    total: results.length,
    counts,
    results
  };
}

/**
 * Exit policy (STEP harness):
 * - Leaflet: mọi fail → exit 1
 * - MapLibre: not-yet-implemented và fail đều không fail CI (chưa GATE bước 12)
 */
export function exitCodeForReports(reports) {
  for (const rep of reports) {
    if (rep.engine === 'leaflet' || (!rep.engine && rep.activeEngine === 'leaflet')) {
      if ((rep.counts.fail || 0) > 0) return 1;
    }
  }
  return 0;
}
