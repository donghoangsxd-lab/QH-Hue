/**
 * Polygon từ cạnh tới được: tô lưới mét + đệm padM, lần biên ô (không convex hull).
 * padM mặc định 40 (25–50). Gần serviceArea SIDE_M; khác OSRM 16-ray driving.
 */
import { haversineM } from '../../../public/js/workers/router.js';

const RAD = Math.PI / 180;

export async function bufferedEdgesPolygon(graph, edgeIndices, padM = 40) {
  if (!edgeIndices || !edgeIndices.length) {
    return { geometry: null, method: 'empty', padM };
  }

  const { from, to } = graph.edges;
  const nodes = graph.nodes;
  const segs = [];
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  for (const ei of edgeIndices) {
    const a = from[ei], b = to[ei];
    const la = nodes[a * 2], loa = nodes[a * 2 + 1];
    const lb = nodes[b * 2], lob = nodes[b * 2 + 1];
    if (!(haversineM(la, loa, lb, lob) > 0.5)) continue;
    segs.push([la, loa, lb, lob]);
    minLat = Math.min(minLat, la, lb); maxLat = Math.max(maxLat, la, lb);
    minLng = Math.min(minLng, loa, lob); maxLng = Math.max(maxLng, loa, lob);
  }
  if (!segs.length) return { geometry: null, method: 'empty', padM };

  const midLat = (minLat + maxLat) / 2;
  const kLat = 111320;
  const kLng = 111320 * Math.cos(midLat * RAD);
  const padLat = padM / kLat;
  const padLng = padM / kLng;
  minLat -= padLat; maxLat += padLat;
  minLng -= padLng; maxLng += padLng;

  const cellM = Math.max(15, padM / 2);
  const cellLat = cellM / kLat;
  const cellLng = cellM / kLng;
  const cols = Math.max(1, Math.ceil((maxLng - minLng) / cellLng));
  const rows = Math.max(1, Math.ceil((maxLat - minLat) / cellLat));
  if (rows * cols > 2_000_000) {
    return bboxFallback(minLat, maxLat, minLng, maxLng, padM);
  }

  const grid = new Uint8Array(rows * cols);
  const rCells = Math.max(1, Math.ceil(padM / cellM));

  for (const [la, loa, lb, lob] of segs) {
    const steps = Math.max(1, Math.ceil(haversineM(la, loa, lb, lob) / (cellM * 0.7)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const lat = la + (lb - la) * t;
      const lng = loa + (lob - loa) * t;
      const c0 = Math.floor((lng - minLng) / cellLng);
      const r0 = Math.floor((lat - minLat) / cellLat);
      for (let dr = -rCells; dr <= rCells; dr++) {
        for (let dc = -rCells; dc <= rCells; dc++) {
          if (dr * dr + dc * dc > rCells * rCells + rCells) continue;
          const rr = r0 + dr, cc = c0 + dc;
          if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
          grid[rr * cols + cc] = 1;
        }
      }
    }
  }

  const rings = traceRings(grid, rows, cols, minLat, minLng, cellLat, cellLng);
  if (!rings.length) return bboxFallback(minLat, maxLat, minLng, maxLng, padM);

  // Ring dài nhất = ngoài; còn lại = lỗ (hiếm với buffer đường)
  rings.sort((a, b) => b.length - a.length);
  const outer = rings[0];
  const holes = rings.slice(1).filter(r => r.length >= 4);

  return {
    geometry: {
      type: 'Polygon',
      coordinates: [outer, ...holes]
    },
    method: 'grid_buffer_edge_trace',
    padM,
    cellM,
    note: 'Buffer lưới quanh cạnh reachable + lần biên ô (không convex hull). Parity: gần serviceArea tô đoạn+SIDE_M; khác OSRM 16-ray.'
  };
}

function bboxFallback(minLat, maxLat, minLng, maxLng, padM) {
  const ring = [
    [minLng, minLat], [maxLng, minLat], [maxLng, maxLat], [minLng, maxLat], [minLng, minLat]
  ];
  return {
    geometry: { type: 'Polygon', coordinates: [ring] },
    method: 'bbox_pad_fallback',
    padM,
    note: 'Lưới quá lớn — fallback bbox đã gồm pad.'
  };
}

function occupied(grid, rows, cols, r, c) {
  return r >= 0 && c >= 0 && r < rows && c < cols && grid[r * cols + c] === 1;
}

/**
 * Thu thập cạnh biên ô rồi nối thành ring khép.
 * Mỗi cạnh: key điểm "x,y" theo góc lưới nguyên.
 */
function traceRings(grid, rows, cols, minLat, minLng, cellLat, cellLng) {
  // Map: fromKey -> list of toKey (hướng theo biên, chiều sao cho occupied bên trái khi đi)
  const adj = new Map();
  const add = (x1, y1, x2, y2) => {
    const a = `${x1},${y1}`, b = `${x2},${y2}`;
    if (!adj.has(a)) adj.set(a, []);
    adj.get(a).push(b);
  };

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!grid[r * cols + c]) continue;
      // cạnh dưới (y=r): đi trái→phải nếu dưới trống
      if (!occupied(grid, rows, cols, r - 1, c)) add(c, r, c + 1, r);
      // cạnh trên (y=r+1): đi phải→trái
      if (!occupied(grid, rows, cols, r + 1, c)) add(c + 1, r + 1, c, r + 1);
      // cạnh trái (x=c): đi trên→dưới
      if (!occupied(grid, rows, cols, r, c - 1)) add(c, r + 1, c, r);
      // cạnh phải (x=c+1): đi dưới→trên
      if (!occupied(grid, rows, cols, r, c + 1)) add(c + 1, r, c + 1, r + 1);
    }
  }

  const used = new Set(); // "a>b"
  const rings = [];
  for (const start of adj.keys()) {
    const outs = adj.get(start) || [];
    for (const firstTo of outs) {
      const e0 = `${start}>${firstTo}`;
      if (used.has(e0)) continue;
      const ringIdx = [];
      let cur = start;
      let next = firstTo;
      let guard = 0;
      const maxGuard = rows * cols * 8 + 10;
      while (guard++ < maxGuard) {
        const ek = `${cur}>${next}`;
        if (used.has(ek)) break;
        used.add(ek);
        ringIdx.push(cur);
        const [nx, ny] = next.split(',').map(Number);
        cur = next;
        const cand = adj.get(cur) || [];
        // chọn cạnh chưa dùng; ưu tiên rẽ trái tương đối
        let chosen = null;
        for (const to of cand) {
          if (!used.has(`${cur}>${to}`)) { chosen = to; break; }
        }
        if (!chosen) break;
        next = chosen;
        if (cur === start && next === firstTo) break;
      }
      if (ringIdx.length >= 3) {
        ringIdx.push(ringIdx[0]);
        const ring = ringIdx.map(k => {
          const [x, y] = k.split(',').map(Number);
          return [
            Math.round((minLng + x * cellLng) * 1e6) / 1e6,
            Math.round((minLat + y * cellLat) * 1e6) / 1e6
          ];
        });
        rings.push(ring);
      }
    }
  }
  return rings;
}
