/**
 * Ngập theo bảng FABDEM precompute (bước 0,1 m) — thay getFloodBins&dem=fabdem runtime.
 * Không gọi GEE; thiếu artifact → not-available.
 */
import { pointInPolygon } from './geom.js';
import { STATUS, notAvailable } from './keys.js';

function decodeBits(bitsHex, step, maxM) {
  if (!bitsHex) return null;
  const bins = Math.round(maxM / step);
  const bytes = new Uint8Array(Math.ceil(bins / 8));
  const hex = String(bitsHex);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2) || '00', 16);
  }
  const flooded = [];
  for (let i = 0; i < bins; i++) {
    if (bytes[i >> 3] & (1 << (i & 7))) {
      flooded.push(Math.round((i + 1) * step * 10) / 10);
    }
  }
  return flooded;
}

/** Histogram count theo bậc mực nước 0.1 m (điểm có elev < level). */
function buildDepthBins(rows, step, maxM) {
  const n = Math.round(maxM / step);
  const counts = new Array(n).fill(0);
  for (const r of rows) {
    const elev = r.elevM;
    if (!(elev > 0)) continue;
    for (let i = 0; i < n; i++) {
      const level = Math.round((i + 1) * step * 10) / 10;
      if (elev < level) counts[i]++;
    }
  }
  return counts.map((c, i) => [Math.round((i + 1) * step * 10) / 10, c]);
}

function selectRows(table, query) {
  const rows = table.rows || [];
  if (query.facilityId) {
    const id = String(query.facilityId);
    return rows.filter(r => String(r.id) === id);
  }
  if (Number.isFinite(query.lat) && Number.isFinite(query.lng)) {
    // Điểm gần nhất trong bán kính snap (mặc định 80 m) hoặc đúng tọa độ fixture
    const snapM = query.snapM ?? 80;
    let best = null;
    for (const r of rows) {
      const dlat = (r.lat - query.lat) * 111320;
      const dlng = (r.lng - query.lng) * 111320 * Math.cos(query.lat * Math.PI / 180);
      const d = Math.hypot(dlat, dlng);
      if (d <= snapM && (!best || d < best.d)) best = { r, d };
    }
    return best ? [best.r] : [];
  }
  if (query.polygon) {
    const poly = query.polygon.type === 'Feature' ? query.polygon.geometry : query.polygon;
    return rows.filter(r => pointInPolygon(r.lng, r.lat, poly));
  }
  return rows;
}

/**
 * @param {object} store
 * @param {object} query
 * @param {string} [query.facilityId]
 * @param {number} [query.lat]
 * @param {number} [query.lng]
 * @param {object} [query.polygon]
 * @param {number} [query.levelM] — mực nước; nếu có, lọc điểm ngập + depth
 * @param {AbortSignal} [query.signal]
 */
export async function queryFloodBins(store, query = {}) {
  const loaded = await store.loadFloodTable(query.signal);
  if (!loaded.ok) {
    return loaded.status === STATUS.NOT_AVAILABLE
      ? notAvailable(loaded.reason || 'flood_table_missing')
      : loaded;
  }
  const table = loaded.data;
  const step = table.step || 0.1;
  const maxM = table.maxM || 15;
  const selected = selectRows(table, query);

  if ((query.facilityId || (Number.isFinite(query.lat) && Number.isFinite(query.lng))) && !selected.length) {
    return notAvailable('flood_point_not_in_table');
  }

  const levelM = query.levelM != null ? Number(query.levelM) : null;
  const points = selected.map(r => {
    const depth = levelM != null && r.elevM != null ? levelM - r.elevM : null;
    const flooded = levelM != null ? (r.elevM > 0 && r.elevM < levelM) : null;
    return {
      id: r.id,
      kind: r.kind,
      name: r.name,
      type: r.type,
      lat: r.lat,
      lng: r.lng,
      elevM: r.elevM,
      firstFloodM: r.firstFloodM,
      depth: flooded ? depth : (flooded === false ? null : depth),
      flooded,
      levelsFlooded: decodeBits(r.bitsHex, step, maxM)
    };
  });

  const bins = buildDepthBins(selected, step, maxM);

  // Shape gần GEE getFloodBins cho UI: wards không có trong flood-table điểm —
  // trả bins toàn cục + points; ward stats dân số nằm artifact ward-stats / GEE kỳ cố định.
  return {
    ok: true,
    status: STATUS.OK,
    source: 'artifact',
    dem: table.dem?.source || table.dem?.note || 'fabdem',
    demMeta: table.dem || null,
    step,
    maxM,
    levelM,
    count: points.length,
    floodedCount: levelM != null ? points.filter(p => p.flooded).length : null,
    bins,
    points,
    // Tương thích floodSim: mỗi điểm như «ward» giả khi truy vấn một điểm
    wards: levelM != null
      ? [{
        name: '_selection',
        bins: bins.map(([b, c]) => [b, c, 0]),
        pop: null,
        area: null
      }]
      : undefined,
    note: 'Bảng cao độ FABDEM precompute (0,1 m). Không gọi getFloodBins runtime.'
  };
}
