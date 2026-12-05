// Điểm đặt nhãn mã loại đất QH756: polylabel (pole of inaccessibility) từng lô.
// Tâm hình học của lô lõm có thể rơi ngoài ranh, nên không dùng centroid.
//   node scripts/build-qh756-labels.mjs
// Đọc public/data/qh756/sdd.json, ghi public/data/qh756/labels.json. Không gọi mạng.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { QH756_LABEL_MIN_ZOOM, QH756_ROAD_CODES, QH756_ROAD_MIN_DEPTH_M } from '../public/js/qh756Labels.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(repo, 'public', 'data', 'qh756', 'sdd.json');
const OUT = path.join(repo, 'public', 'data', 'qh756', 'labels.json');
const M_PER_DEG = 111320;
const CELL_BUDGET = 2500;

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i][1];
    const yj = ring[j][1];
    if ((yi > y) !== (yj > y)) {
      const xi = ring[i][0];
      const xj = ring[j][0];
      if (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** Điểm nằm trong vòng ngoài và ngoài mọi lỗ. */
export function pointInGeometry(lng, lat, geometry) {
  const polys = geometry?.type === 'Polygon' ? [geometry.coordinates]
    : geometry?.type === 'MultiPolygon' ? geometry.coordinates
      : [];
  for (let p = 0; p < polys.length; p++) {
    const poly = polys[p];
    if (!poly?.[0] || !pointInRing(lng, lat, poly[0])) continue;
    let hole = false;
    for (let h = 1; h < poly.length; h++) {
      if (pointInRing(lng, lat, poly[h])) { hole = true; break; }
    }
    if (!hole) return true;
  }
  return false;
}

class MaxHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(v) {
    const a = this.a;
    let i = a.length;
    a.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].max >= v.max) break;
      a[i] = a[p];
      i = p;
    }
    a[i] = v;
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (!a.length) return top;
    a[0] = last;
    let i = 0;
    const n = a.length;
    while (true) {
      const l = i * 2 + 1;
      const r = l + 1;
      let m = i;
      if (l < n && a[l].max > a[m].max) m = l;
      if (r < n && a[r].max > a[m].max) m = r;
      if (m === i) break;
      const tmp = a[i];
      a[i] = a[m];
      a[m] = tmp;
      i = m;
    }
    return top;
  }
}

function signedDist(x, y, rings) {
  let inside = false;
  let minSq = Infinity;
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const ax = ring[i][0];
      const ay = ring[i][1];
      const bx = ring[j][0];
      const by = ring[j][1];
      if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      let dx = bx - ax;
      let dy = by - ay;
      let px = ax;
      let py = ay;
      const len = dx * dx + dy * dy;
      if (len > 0) {
        let t = ((x - ax) * dx + (y - ay) * dy) / len;
        if (t > 1) t = 1;
        else if (t < 0) t = 0;
        px = ax + dx * t;
        py = ay + dy * t;
      }
      dx = x - px;
      dy = y - py;
      const sq = dx * dx + dy * dy;
      if (sq < minSq) minSq = sq;
    }
  }
  return (inside ? 1 : -1) * Math.sqrt(minSq);
}

/** Polylabel một phần (vòng ngoài + lỗ), đơn vị mét cục bộ. null nếu không có điểm trong. */
function poleOfPart(rings, precisionM, limit) {
  const outer = rings[0];
  if (!outer || outer.length < 4) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < outer.length; i++) {
    const x = outer[i][0];
    const y = outer[i][1];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const width = maxX - minX;
  const height = maxY - minY;
  if (!(width > 0) || !(height > 0)) return null;

  const cellOf = (x, y, h) => {
    let d = signedDist(x, y, rings);
    if (d > 0 && limit) {
      const cap = limit(x, y);
      if (cap < d) d = cap;
    }
    return { x, y, h, d, max: d + h * Math.SQRT2 };
  };

  let best = cellOf((minX + maxX) / 2, (minY + maxY) / 2, 0);
  const heap = new MaxHeap();
  let cellSize = Math.min(width, height);
  const rough = Math.ceil(width / cellSize) * Math.ceil(height / cellSize);
  if (rough > 256) cellSize = Math.max(width, height) / 16;
  const h0 = cellSize / 2;
  for (let x = minX; x < maxX; x += cellSize) {
    for (let y = minY; y < maxY; y += cellSize) heap.push(cellOf(x + h0, y + h0, h0));
  }

  let probes = 0;
  while (heap.size && probes < CELL_BUDGET) {
    const cell = heap.pop();
    probes += 1;
    if (cell.d > best.d) best = cell;
    if (cell.max - best.d <= precisionM) continue;
    const h = cell.h / 2;
    if (!(h > 0)) continue;
    heap.push(cellOf(cell.x - h, cell.y - h, h));
    heap.push(cellOf(cell.x + h, cell.y - h, h));
    heap.push(cellOf(cell.x - h, cell.y + h, h));
    heap.push(cellOf(cell.x + h, cell.y + h, h));
  }
  if (!(best.d > 0)) return null;
  return { x: best.x, y: best.y, depthM: best.d, capped: probes >= CELL_BUDGET };
}

/**
 * Điểm trong lô xa ranh nhất. MultiPolygon lấy phần có độ sâu lớn nhất.
 * precision co theo cạnh ngắn (tối thiểu 2 m): điểm vẫn nằm sâu trong lô.
 * limitLngLat(lng, lat) → khoảng hở mét tới lô vẽ đè (âm nếu điểm nằm trong lô đó).
 * Trả { lng, lat, depthM } hoặc null.
 */
export function poleOfInaccessibilityLngLat(geometry, precisionFloorM = 2, limitLngLat) {
  const polys = geometry?.type === 'Polygon' ? [geometry.coordinates]
    : geometry?.type === 'MultiPolygon' ? geometry.coordinates
      : [];
  let best = null;
  for (let p = 0; p < polys.length; p++) {
    const poly = polys[p];
    const outer = poly?.[0];
    if (!outer || outer.length < 4) continue;
    const lat0 = outer[0][1];
    const kx = Math.cos((lat0 * Math.PI) / 180);
    const proj = poly.map((ring) => ring.map(([lng, lat]) => [lng * kx * M_PER_DEG, lat * M_PER_DEG]));
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const shell = proj[0];
    for (let i = 0; i < shell.length; i++) {
      if (shell[i][0] < minX) minX = shell[i][0];
      if (shell[i][1] < minY) minY = shell[i][1];
      if (shell[i][0] > maxX) maxX = shell[i][0];
      if (shell[i][1] > maxY) maxY = shell[i][1];
    }
    const short = Math.min(maxX - minX, maxY - minY);
    const precision = Math.max(precisionFloorM, short * 0.02);
    const limit = limitLngLat
      ? (x, y) => limitLngLat(x / (kx * M_PER_DEG), y / M_PER_DEG)
      : null;
    const hit = poleOfPart(proj, precision, limit);
    if (!hit) continue;
    const lng = hit.x / (kx * M_PER_DEG);
    const lat = hit.y / M_PER_DEG;
    if (!best || hit.depthM > best.depthM) {
      best = { lng, lat, depthM: hit.depthM, capped: hit.capped };
    }
  }
  return best;
}

function bboxOf(geometry) {
  const polys = geometry?.type === 'Polygon' ? [geometry.coordinates]
    : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let p = 0; p < polys.length; p++) {
    const ring = polys[p][0] || [];
    for (let i = 0; i < ring.length; i++) {
      const x = ring[i][0];
      const y = ring[i][1];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return { minX, minY, maxX, maxY };
}

const CELL = 0.02;

function buildUpperIndex(boxes) {
  const grid = new Map();
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!Number.isFinite(b.minX)) continue;
    const x0 = Math.floor(b.minX / CELL);
    const x1 = Math.floor(b.maxX / CELL);
    const y0 = Math.floor(b.minY / CELL);
    const y1 = Math.floor(b.maxY / CELL);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const k = `${x}:${y}`;
        let bucket = grid.get(k);
        if (!bucket) {
          bucket = [];
          grid.set(k, bucket);
        }
        bucket.push(i);
      }
    }
  }
  return grid;
}

/** Lô có chỉ số lớn hơn vẽ đè (SVG gắn sau nằm trên). */
function uppersOf(i, boxes, grid) {
  const b = boxes[i];
  if (!Number.isFinite(b.minX)) return [];
  const set = new Set();
  const x0 = Math.floor(b.minX / CELL);
  const x1 = Math.floor(b.maxX / CELL);
  const y0 = Math.floor(b.minY / CELL);
  const y1 = Math.floor(b.maxY / CELL);
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const bucket = grid.get(`${x}:${y}`);
      if (!bucket) continue;
      for (let k = 0; k < bucket.length; k++) if (bucket[k] > i) set.add(bucket[k]);
    }
  }
  const out = [];
  for (const j of set) {
    const o = boxes[j];
    if (o.maxX < b.minX || o.minX > b.maxX || o.maxY < b.minY || o.minY > b.maxY) continue;
    out.push(j);
  }
  return out;
}

function bboxGapM(lng, lat, box) {
  const kx = Math.cos((lat * Math.PI) / 180);
  const x = lng * kx * M_PER_DEG;
  const y = lat * M_PER_DEG;
  const minX = box.minX * kx * M_PER_DEG;
  const maxX = box.maxX * kx * M_PER_DEG;
  const minY = box.minY * M_PER_DEG;
  const maxY = box.maxY * M_PER_DEG;
  const dx = x < minX ? minX - x : x > maxX ? x - maxX : 0;
  const dy = y < minY ? minY - y : y > maxY ? y - maxY : 0;
  return Math.hypot(dx, dy);
}

function edgeDistM(lng, lat, geometry) {
  const kx = Math.cos((lat * Math.PI) / 180);
  const px = lng * kx * M_PER_DEG;
  const py = lat * M_PER_DEG;
  const polys = geometry?.type === 'Polygon' ? [geometry.coordinates]
    : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
  let min = Infinity;
  for (let p = 0; p < polys.length; p++) {
    const poly = polys[p];
    for (let r = 0; r < poly.length; r++) {
      const ring = poly[r];
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const ax = ring[i][0] * kx * M_PER_DEG;
        const ay = ring[i][1] * M_PER_DEG;
        const bx = ring[j][0] * kx * M_PER_DEG;
        const by = ring[j][1] * M_PER_DEG;
        let dx = bx - ax;
        let dy = by - ay;
        let qx = ax;
        let qy = ay;
        const len = dx * dx + dy * dy;
        if (len > 0) {
          let t = ((px - ax) * dx + (py - ay) * dy) / len;
          if (t > 1) t = 1;
          else if (t < 0) t = 0;
          qx = ax + dx * t;
          qy = ay + dy * t;
        }
        dx = px - qx;
        dy = py - qy;
        const d = Math.hypot(dx, dy);
        if (d < min) min = d;
      }
    }
  }
  return min;
}

/** Số nhãn không trùng mã của lô vẽ trên cùng tại đúng điểm đó. */
export function countLabelMismatches(labels, features) {
  const boxes = features.map((f) => bboxOf(f?.geometry));
  const grid = buildUpperIndex(boxes);
  const items = features.map((f, i) => ({
    i,
    ma: String(f?.properties?.ma || '').trim().toUpperCase(),
    ...boxes[i],
    geometry: f?.geometry
  }));
  let n = 0;
  for (let i = 0; i < labels.length; i++) {
    const lb = labels[i];
    const top = topmostAt(lb.lng, lb.lat, items, grid);
    if (!top || top.ma !== lb.ma) n += 1;
  }
  return n;
}

/** Lô trên cùng tại một điểm. null nếu không có lô nào. */
export function topmostAt(lng, lat, items, grid) {
  const x = Math.floor(lng / CELL);
  const y = Math.floor(lat / CELL);
  const bucket = grid.get(`${x}:${y}`);
  if (!bucket) return null;
  let best = null;
  for (let k = 0; k < bucket.length; k++) {
    const it = items[bucket[k]];
    if (lng < it.minX || lng > it.maxX || lat < it.minY || lat > it.maxY) continue;
    if (!pointInGeometry(lng, lat, it.geometry)) continue;
    if (!best || it.i > best.i) best = it;
  }
  return best;
}

function suggestView(labels) {
  const cell = 0.008;
  const buckets = new Map();
  for (let i = 0; i < labels.length; i++) {
    const lb = labels[i];
    if (lb.depthM < 28) continue;
    const key = `${Math.floor(lb.lat / cell)}:${Math.floor(lb.lng / cell)}`;
    let b = buckets.get(key);
    if (!b) {
      b = { n: 0, codes: new Set(), lat: 0, lng: 0 };
      buckets.set(key, b);
    }
    b.n += 1;
    b.codes.add(lb.ma);
    b.lat += lb.lat;
    b.lng += lb.lng;
  }
  let pick = null;
  buckets.forEach((b) => {
    const codes = b.codes.size;
    if (b.n < 8) return;
    if (!pick || codes > pick.codes || (codes === pick.codes && b.n > pick.n)) {
      pick = { n: b.n, codes, lat: b.lat / b.n, lng: b.lng / b.n };
    }
  });
  return pick;
}

function run() {
  if (!fs.existsSync(SRC)) throw new Error(`Không thấy ${SRC}`);
  const fc = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const features = fc.features || [];
  const boxes = features.map((f) => bboxOf(f?.geometry));
  const grid = buildUpperIndex(boxes);
  const items = features.map((f, i) => ({
    i,
    ma: String(f?.properties?.ma || '').trim().toUpperCase(),
    ...boxes[i],
    geometry: f?.geometry
  }));
  const codeIndex = new Map();
  const codes = [];
  const pts = [];
  let skipped = 0;
  let outside = 0;
  let capped = 0;
  let covered = 0;
  let coveredDiff = 0;
  let moved = 0;
  let emptyVisible = 0;
  let roadSkip = 0;
  const t0 = Date.now();
  for (let i = 0; i < features.length; i++) {
    const ma = items[i].ma;
    const geometry = items[i].geometry;
    if (!ma || !geometry) { skipped += 1; continue; }
    const ups = uppersOf(i, boxes, grid);
    const plain = poleOfInaccessibilityLngLat(geometry);
    if (!plain) { skipped += 1; continue; }
    let top = null;
    for (let u = 0; u < ups.length; u++) {
      const o = items[ups[u]];
      if (plain.lng < o.minX || plain.lng > o.maxX || plain.lat < o.minY || plain.lat > o.maxY) continue;
      if (!pointInGeometry(plain.lng, plain.lat, o.geometry)) continue;
      if (!top || o.i > top) top = o.i;
    }
    if (top != null) {
      covered += 1;
      if (items[top].ma !== ma) coveredDiff += 1;
    }
    let hit = plain;
    if (ups.length) {
      // Khoảng hở tới lô vẽ đè: âm khi điểm nằm dưới lô đó. Polylabel chạy trên phần còn thấy.
      const limit = (lng, lat) => {
        let cap = Infinity;
        for (let u = 0; u < ups.length; u++) {
          const o = items[ups[u]];
          const gap = bboxGapM(lng, lat, o);
          if (gap >= cap) continue;
          if (pointInGeometry(lng, lat, o.geometry)) {
            const d = -edgeDistM(lng, lat, o.geometry);
            if (d < cap) cap = d;
          } else {
            const d = edgeDistM(lng, lat, o.geometry);
            if (d < cap) cap = d;
          }
        }
        return cap;
      };
      const next = poleOfInaccessibilityLngLat(geometry, 2, limit);
      if (!next || !(next.depthM > 0)) { emptyVisible += 1; continue; }
      if (Math.abs(next.lng - plain.lng) > 1e-6 || Math.abs(next.lat - plain.lat) > 1e-6) moved += 1;
      hit = next;
    }
    if (hit.capped) capped += 1;
    if (!(hit.depthM > 0)) { skipped += 1; continue; }
    if (QH756_ROAD_CODES.has(ma) && hit.depthM < QH756_ROAD_MIN_DEPTH_M) { roadSkip += 1; continue; }
    const lat = Math.round(hit.lat * 1e6) / 1e6;
    const lng = Math.round(hit.lng * 1e6) / 1e6;
    if (!pointInGeometry(lng, lat, geometry)) {
      outside += 1;
      skipped += 1;
      continue;
    }
    let ci = codeIndex.get(ma);
    if (ci == null) {
      ci = codes.length;
      codeIndex.set(ma, ci);
      codes.push(ma);
    }
    pts.push([ci, Math.round(lat * 1e6), Math.round(lng * 1e6), Math.max(1, Math.round(hit.depthM * 10)), i]);
  }
  let mismatches = 0;
  const kept = [];
  for (let n = 0; n < pts.length; n++) {
    const row = pts[n];
    const lng = row[2] / 1e6;
    const lat = row[1] / 1e6;
    const top = topmostAt(lng, lat, items, grid);
    if (!top || top.ma !== codes[row[0]]) { mismatches += 1; continue; }
    kept.push([row[0], row[1], row[2], row[3]]);
  }
  kept.sort((a, b) => a[1] - b[1] || a[2] - b[2]);
  pts.length = 0;
  for (let n = 0; n < kept.length; n++) pts.push(kept[n]);
  const doc = { z: QH756_LABEL_MIN_ZOOM, codes, pts };
  const json = JSON.stringify(doc);
  fs.writeFileSync(OUT, json);
  const decoded = pts.map((row) => ({
    ma: codes[row[0]],
    lat: row[1] / 1e6,
    lng: row[2] / 1e6,
    depthM: row[3] / 10
  }));
  const view = suggestView(decoded);
  console.log(JSON.stringify({
    features: features.length,
    labels: pts.length,
    skipped,
    outside,
    capped,
    covered,
    coveredDiff,
    moved,
    emptyVisible,
    roadSkip,
    mismatches,
    codes: codes.length,
    bytes: json.length,
    ms: Date.now() - t0,
    minZoom: QH756_LABEL_MIN_ZOOM,
    roadMinDepthM: QH756_ROAD_MIN_DEPTH_M,
    suggest: view
  }));
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  try { run(); } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
