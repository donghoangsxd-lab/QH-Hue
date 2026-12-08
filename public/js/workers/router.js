/**
 * Router JS dùng chung (Node precompute + Web Worker).
 * Dijkstra có cắt khoảng cách; không dùng API chỉ có ở Node.
 *
 * Graph compact (JSON hoặc object đã parse):
 * {
 *   v: 1,
 *   mode: 'walk'|'vehicle',
 *   nodes: Float64Array|number[]  // [lat0,lng0,lat1,lng1,...]
 *   edges: {
 *     from: Uint32Array|number[],
 *     to: Uint32Array|number[],
 *     len: Float32Array|number[],   // mét
 *     width: Float32Array|number[], // mét (bề rộng lòng đường ước lượng)
 *     cls: Uint8Array|number[],     // mã lớp đường
 *     flags: Uint8Array|number[]    // bit0 walk, bit1 vehicle, bit2 oneway reverse-only skipped at build
 *   },
 *   classNames?: string[]
 * }
 */

export const FLAG_WALK = 1;
export const FLAG_VEHICLE = 2;

export const DEFAULT_CLASS_NAMES = [
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary',
  'residential', 'living_street', 'unclassified', 'service',
  'pedestrian', 'footway', 'path', 'cycleway', 'track',
  'custom_kiet', 'plan_centreline', 'unknown'
];

const EARTH_R = 6371008.8;
const RAD = Math.PI / 180;

export function haversineM(lat1, lng1, lat2, lng2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLng = (lng2 - lng1) * RAD;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function asArray(x, Typed) {
  if (!x) return Typed ? new Typed(0) : [];
  if (Typed && ArrayBuffer.isView(x)) return x;
  if (Typed) return Typed.from(x);
  return Array.isArray(x) ? x : Array.from(x);
}

/** Chuẩn hoá graph về dạng typed arrays + adj list (lazy). */
export function normalizeGraph(raw) {
  if (!raw || !raw.nodes || !raw.edges) throw new Error('graph thiếu nodes/edges');
  const nodes = asArray(raw.nodes, Float64Array);
  const n = nodes.length >> 1;
  const from = asArray(raw.edges.from, Uint32Array);
  const to = asArray(raw.edges.to, Uint32Array);
  const len = asArray(raw.edges.len, Float32Array);
  const width = asArray(raw.edges.width, Float32Array);
  const cls = asArray(raw.edges.cls, Uint8Array);
  const flags = asArray(raw.edges.flags, Uint8Array);
  const m = from.length;
  if (to.length !== m || len.length !== m) throw new Error('edges lệch độ dài');
  return {
    v: raw.v || 1,
    mode: raw.mode || 'walk',
    n,
    nodes,
    edges: { from, to, len, width, cls, flags, m },
    classNames: raw.classNames || DEFAULT_CLASS_NAMES,
    meta: raw.meta || null,
    _adj: null
  };
}

function buildAdj(graph, modeFlag) {
  const { from, to, len, flags, m } = graph.edges;
  const adj = Array.from({ length: graph.n }, () => []);
  for (let i = 0; i < m; i++) {
    if ((flags[i] & modeFlag) === 0) continue;
    adj[from[i]].push(i);
  }
  // Lưu thêm chiều dài cạnh qua index
  graph._adj = { adj, modeFlag, len };
  return graph._adj;
}

function adjFor(graph, mode) {
  const flag = mode === 'vehicle' ? FLAG_VEHICLE : FLAG_WALK;
  if (graph._adj && graph._adj.modeFlag === flag) return graph._adj;
  return buildAdj(graph, flag);
}

/** Binary heap min theo dist[node]. */
class MinHeap {
  constructor() {
    this.a = [];
  }
  push(node, dist) {
    const a = this.a;
    a.push({ node, dist });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].dist <= a[i].dist) break;
      const t = a[p]; a[p] = a[i]; a[i] = t;
      i = p;
    }
  }
  pop() {
    const a = this.a;
    if (!a.length) return null;
    const top = a[0];
    const last = a.pop();
    if (!a.length) return top;
    a[0] = last;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1, r = l + 1;
      let s = i;
      if (l < a.length && a[l].dist < a[s].dist) s = l;
      if (r < a.length && a[r].dist < a[s].dist) s = r;
      if (s === i) break;
      const t = a[s]; a[s] = a[i]; a[i] = t;
      i = s;
    }
    return top;
  }
  get size() { return this.a.length; }
}

/**
 * Nút gần nhất (lưới thô ~ cellM). Trả { node, distM } hoặc null.
 */
export function nearestNode(graph, lat, lng, opts = {}) {
  const maxM = opts.maxM ?? 300;
  const cellM = opts.cellM ?? 80;
  const nodes = graph.nodes;
  const n = graph.n;
  const kLat = 111320;
  const kLng = 111320 * Math.cos(lat * RAD);
  const cellLat = cellM / kLat;
  const cellLng = cellM / kLng;

  // Chỉ mục lưới một lần (cache trên graph)
  if (!graph._grid || graph._grid.cellM !== cellM) {
    const buckets = new Map();
    for (let i = 0; i < n; i++) {
      const la = nodes[i * 2], lo = nodes[i * 2 + 1];
      const gx = Math.floor(lo / cellLng);
      const gy = Math.floor(la / cellLat);
      const key = `${gx},${gy}`;
      let b = buckets.get(key);
      if (!b) { b = []; buckets.set(key, b); }
      b.push(i);
    }
    graph._grid = { cellM, cellLat, cellLng, buckets };
  }
  const { cellLat: cLa, cellLng: cLo, buckets } = graph._grid;
  const gx0 = Math.floor(lng / cLo);
  const gy0 = Math.floor(lat / cLa);
  const ring = Math.max(1, Math.ceil(maxM / cellM));
  let best = -1, bestD = maxM;
  for (let dy = -ring; dy <= ring; dy++) {
    for (let dx = -ring; dx <= ring; dx++) {
      const b = buckets.get(`${gx0 + dx},${gy0 + dy}`);
      if (!b) continue;
      for (let k = 0; k < b.length; k++) {
        const i = b[k];
        const d = haversineM(lat, lng, nodes[i * 2], nodes[i * 2 + 1]);
        if (d < bestD) { bestD = d; best = i; }
      }
    }
  }
  return best < 0 ? null : { node: best, distM: bestD };
}

/**
 * Dijkstra từ originNode, cắt khi dist > cutoffM.
 * Trả { dist: Float64Array (Inf = không tới), prev: Int32Array (-1), reached: number }
 */
export function dijkstra(graph, originNode, opts = {}) {
  const cutoffM = opts.cutoffM ?? Infinity;
  const mode = opts.mode || graph.mode || 'walk';
  const { adj, len } = adjFor(graph, mode);
  const { from, to } = graph.edges;
  const n = graph.n;
  const dist = new Float64Array(n);
  const prev = new Int32Array(n);
  dist.fill(Infinity);
  prev.fill(-1);
  if (originNode < 0 || originNode >= n) return { dist, prev, reached: 0 };

  dist[originNode] = 0;
  const heap = new MinHeap();
  heap.push(originNode, 0);
  let reached = 0;

  while (heap.size) {
    const cur = heap.pop();
    if (!cur) break;
    if (cur.dist !== dist[cur.node]) continue;
    if (cur.dist > cutoffM) continue;
    reached++;
    const edges = adj[cur.node];
    for (let i = 0; i < edges.length; i++) {
      const ei = edges[i];
      const v = to[ei];
      // bảo vệ: cạnh phải xuất phát từ cur
      if (from[ei] !== cur.node) continue;
      const nd = cur.dist + len[ei];
      if (nd > cutoffM) continue;
      if (nd < dist[v]) {
        dist[v] = nd;
        prev[v] = cur.node;
        heap.push(v, nd);
      }
    }
  }
  return { dist, prev, reached };
}

/**
 * Đường đi ngắn nhất giữa 2 toạ độ (snap → Dijkstra).
 * Trả { ok, distM, path: [[lat,lng],...], nodes: number[] } hoặc { ok:false, reason }
 */
export function route(graph, fromLL, toLL, opts = {}) {
  const snapMax = opts.snapMaxM ?? 300;
  const mode = opts.mode || graph.mode || 'walk';
  const cutoffM = opts.cutoffM ?? 50000;
  const a = nearestNode(graph, fromLL.lat, fromLL.lng, { maxM: snapMax });
  const b = nearestNode(graph, toLL.lat, toLL.lng, { maxM: snapMax });
  if (!a) return { ok: false, reason: 'no_snap_from' };
  if (!b) return { ok: false, reason: 'no_snap_to' };
  const { dist, prev } = dijkstra(graph, a.node, { cutoffM, mode });
  if (!Number.isFinite(dist[b.node])) return { ok: false, reason: 'unreachable', snapFrom: a, snapTo: b };
  const nodes = [];
  for (let u = b.node; u >= 0; u = prev[u]) nodes.push(u);
  nodes.reverse();
  const path = nodes.map(i => [graph.nodes[i * 2], graph.nodes[i * 2 + 1]]);
  return {
    ok: true,
    distM: dist[b.node] + a.distM + b.distM,
    networkM: dist[b.node],
    path,
    nodes,
    snapFrom: a,
    snapTo: b
  };
}

/**
 * Tập nút/cạnh tới được trong bán kính (vùng phục vụ trên mạng).
 * Trả { nodes: number[], edges: number[], dist }
 */
export function serviceReach(graph, lat, lng, radiusM, opts = {}) {
  const snap = nearestNode(graph, lat, lng, { maxM: opts.snapMaxM ?? 300 });
  if (!snap) return { nodes: [], edges: [], dist: null, snap: null };
  const mode = opts.mode || 'walk';
  const { dist, prev } = dijkstra(graph, snap.node, { cutoffM: radiusM, mode });
  const nodes = [];
  for (let i = 0; i < dist.length; i++) if (Number.isFinite(dist[i]) && dist[i] <= radiusM) nodes.push(i);
  // cạnh: từ prev
  const edgeSet = new Set();
  const { from, to, m } = graph.edges;
  // map nhanh from-to → edge index (chỉ khi cần polygon thô)
  const pair = new Map();
  for (let i = 0; i < m; i++) pair.set(`${from[i]}>${to[i]}`, i);
  for (let i = 0; i < nodes.length; i++) {
    const v = nodes[i];
    const u = prev[v];
    if (u < 0) continue;
    const ei = pair.get(`${u}>${v}`);
    if (ei != null) edgeSet.add(ei);
  }
  return { nodes, edges: [...edgeSet], dist, snap };
}

/**
 * Bao lồi thô các nút tới được → Polygon GeoJSON (đủ cho precompute; parity OSRM 16-ray khác).
 */
export function reachPolygon(graph, reach, padM = 40) {
  if (!reach || !reach.nodes || reach.nodes.length < 3) return null;
  const pts = reach.nodes.map(i => [graph.nodes[i * 2 + 1], graph.nodes[i * 2]]); // [lng,lat]
  const hull = convexHull(pts);
  if (hull.length < 3) return null;
  // pad đơn giản theo mét → độ
  const lat0 = hull.reduce((s, p) => s + p[1], 0) / hull.length;
  const dLat = padM / 111320;
  const dLng = padM / (111320 * Math.cos(lat0 * RAD));
  const cx = hull.reduce((s, p) => s + p[0], 0) / hull.length;
  const cy = hull.reduce((s, p) => s + p[1], 0) / hull.length;
  const ring = hull.map(([x, y]) => {
    const dx = x - cx, dy = y - cy;
    const L = Math.hypot(dx, dy) || 1;
    return [x + (dx / L) * dLng, y + (dy / L) * dLat];
  });
  ring.push(ring[0]);
  return { type: 'Polygon', coordinates: [ring] };
}

function cross(o, a, b) {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function convexHull(points) {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length <= 1) return pts;
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/** Parse JSON text / object → normalizeGraph */
export function loadGraph(data) {
  const raw = typeof data === 'string' ? JSON.parse(data) : data;
  return normalizeGraph(raw);
}
