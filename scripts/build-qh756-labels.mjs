// Điểm đặt nhãn mã loại đất QH756: polylabel (pole of inaccessibility) từng lô.
// Tâm hình học của lô lõm có thể rơi ngoài ranh, nên không dùng centroid.
//   node scripts/build-qh756-labels.mjs
// Đọc public/data/qh756/sdd.json, ghi public/data/qh756/labels.json. Không gọi mạng.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { QH756_LABEL_MIN_ZOOM } from '../public/js/qh756Labels.js';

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
function poleOfPart(rings, precisionM) {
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
    const d = signedDist(x, y, rings);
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
 * Trả { lng, lat, depthM } hoặc null.
 */
export function poleOfInaccessibilityLngLat(geometry, precisionFloorM = 2) {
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
    const hit = poleOfPart(proj, precision);
    if (!hit) continue;
    const lng = hit.x / (kx * M_PER_DEG);
    const lat = hit.y / M_PER_DEG;
    if (!best || hit.depthM > best.depthM) {
      best = { lng, lat, depthM: hit.depthM, capped: hit.capped };
    }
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
  const codeIndex = new Map();
  const codes = [];
  const pts = [];
  let skipped = 0;
  let outside = 0;
  let capped = 0;
  const t0 = Date.now();
  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    const ma = String(f?.properties?.ma || '').trim().toUpperCase();
    if (!ma || !f?.geometry) { skipped += 1; continue; }
    const hit = poleOfInaccessibilityLngLat(f.geometry);
    if (!hit) { skipped += 1; continue; }
    if (hit.capped) capped += 1;
    const lat = Math.round(hit.lat * 1e6) / 1e6;
    const lng = Math.round(hit.lng * 1e6) / 1e6;
    if (!pointInGeometry(lng, lat, f.geometry)) { outside += 1; skipped += 1; continue; }
    let ci = codeIndex.get(ma);
    if (ci == null) {
      ci = codes.length;
      codeIndex.set(ma, ci);
      codes.push(ma);
    }
    pts.push([ci, Math.round(lat * 1e6), Math.round(lng * 1e6), Math.max(1, Math.round(hit.depthM * 10))]);
  }
  pts.sort((a, b) => a[1] - b[1] || a[2] - b[2]);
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
    codes: codes.length,
    bytes: json.length,
    ms: Date.now() - t0,
    minZoom: QH756_LABEL_MIN_ZOOM,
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
