/**
 * Thống kê độ phủ từ lưới vuông 200 m precompute (thay heatmap GEE runtime).
 */
import { pointInPolygon, polygonAreaM2, asFeature, featureCollection } from './geom.js';
import { STATUS, notAvailable } from './keys.js';

const MAX_CELL_FEATURES = 400;

/**
 * @param {object} store
 * @param {object} query
 * @param {object} query.polygon — GeoJSON Polygon/MultiPolygon/Feature
 * @param {string[]} [query.codes] — lọc loại QCVN
 * @param {boolean} [query.includeCells]
 * @param {AbortSignal} [query.signal]
 */
export async function queryCoverage(store, query = {}) {
  const loaded = await store.loadCoverageGrid(query.signal);
  if (!loaded.ok) {
    return loaded.status === STATUS.NOT_AVAILABLE
      ? notAvailable(loaded.reason || 'coverage_grid_missing')
      : loaded;
  }
  const grid = loaded.data;
  const poly = query.polygon?.type === 'Feature' ? query.polygon.geometry : query.polygon;
  if (!poly || (poly.type !== 'Polygon' && poly.type !== 'MultiPolygon')) {
    return { ok: false, status: STATUS.ERROR, reason: 'need_polygon' };
  }

  const codeFilter = query.codes && query.codes.length
    ? new Set(query.codes.map(String))
    : null;

  const byType = {};
  const cellsHit = [];
  let coveredAny = 0;

  for (const cell of grid.cells || []) {
    if (!pointInPolygon(cell.lng, cell.lat, poly)) continue;
    const types = (cell.types || []).filter(t => !codeFilter || codeFilter.has(t));
    if (!types.length && codeFilter) continue;
    coveredAny++;
    for (const t of types) byType[t] = (byType[t] || 0) + 1;
    if (query.includeCells && cellsHit.length < MAX_CELL_FEATURES) {
      cellsHit.push(cell);
    }
  }

  const cellM = grid.cellM || 200;
  const areaKm2 = polygonAreaM2(poly) / 1e6;
  const cellAreaKm2 = (cellM * cellM) / 1e6;

  const out = {
    ok: true,
    status: STATUS.OK,
    source: 'artifact',
    kind: grid.kind || 'square',
    cellM,
    codes: grid.codes || Object.keys(byType),
    coveredCells: coveredAny,
    byType,
    areaKm2,
    coveredAreaKm2Approx: coveredAny * cellAreaKm2,
    note: 'Lưới vuông chim bay QCVN (STEP 4). Không gọi getNetworkCoverage/GEE.'
  };

  if (query.includeCells) {
    const half = cellM / 111320 / 2;
    out.cells = featureCollection(cellsHit.map(c => {
      const dLng = half / Math.cos(c.lat * Math.PI / 180);
      const dLat = half;
      return asFeature({
        type: 'Polygon',
        coordinates: [[
          [c.lng - dLng, c.lat - dLat],
          [c.lng + dLng, c.lat - dLat],
          [c.lng + dLng, c.lat + dLat],
          [c.lng - dLng, c.lat + dLat],
          [c.lng - dLng, c.lat - dLat]
        ]]
      }, { types: c.types, row: c.row, col: c.col });
    }));
  }
  return out;
}
