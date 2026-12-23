// Cắt polygon cho turf 6.5 (polygon-clipping). Phép giao/hiệu ghi ra đỉnh mới với đầy đủ số lẻ;
// vòng cắt sau dính cạnh gần trùng thì thư viện không khép được vòng kết quả
// ("Unable to complete output ring") hoặc đệ quy xếp vòng lồng nhau đến tràn ngăn xếp.
// Làm tròn lưới, bỏ đỉnh trùng / gai / thẳng hàng, tách phần đã tích lại từng mảnh (không một lần cắt cả khối),
// và nuốt lỗi từng lô. Diện tích đo bằng geodesicAreaM2 (WGS84), không dùng turf.area cầu.

import { geodesicAreaM2 } from './workers/lib/measure.js';

const SNAP_DECIMALS = 6;
const HUGE_VERTS = 900;
const HUGE_RINGS = 40;
const SIMPLIFY_TOL = 0.00002;

function turfLib() {
  const turf = globalThis.turf;
  if (!turf || typeof turf.polygon !== 'function') throw new Error('Chưa có thư viện hình học');
  return turf;
}

function multiCoords(geom) {
  const g = geom && geom.type === 'Feature' ? geom.geometry : geom;
  if (!g) return [];
  if (g.type === 'Polygon') return [g.coordinates];
  if (g.type === 'MultiPolygon') return g.coordinates;
  if (g.type === 'GeometryCollection') return (g.geometries || []).flatMap(multiCoords);
  return [];
}

function cleanRing(ring, factor) {
  const pts = [];
  for (const c of ring || []) {
    if (!c || c.length < 2) continue;
    const x = Number(c[0]);
    const y = Number(c[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const p = [Math.round(x * factor) / factor, Math.round(y * factor) / factor];
    const prev = pts[pts.length - 1];
    if (prev && prev[0] === p[0] && prev[1] === p[1]) continue;
    pts.push(p);
  }
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  let cur = pts;
  for (let pass = 0; pass < 4 && cur.length >= 3; pass++) {
    const n = cur.length;
    const next = [];
    for (let i = 0; i < n; i++) {
      const a = cur[(i + n - 1) % n];
      const b = cur[i];
      const c = cur[(i + 1) % n];
      if (a[0] === c[0] && a[1] === c[1]) continue;
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (cross === 0) continue;
      next.push(b);
    }
    if (next.length === cur.length) break;
    cur = next;
  }
  if (cur.length < 3) return null;
  return cur.concat([cur[0]]);
}

function cleanMulti(multi, decimals) {
  const factor = 10 ** decimals;
  const out = [];
  for (const poly of multi || []) {
    const rings = [];
    for (const ring of poly || []) {
      const cleaned = cleanRing(ring, factor);
      if (cleaned) rings.push(cleaned);
    }
    if (rings.length && rings[0].length >= 4) out.push(rings);
  }
  return out;
}

function countStats(multi) {
  let verts = 0;
  let rings = 0;
  for (const poly of multi) {
    for (const ring of poly) {
      rings += 1;
      verts += ring.length;
    }
  }
  return { verts, rings, parts: multi.length };
}

function geomOfMulti(multi) {
  if (!multi || !multi.length) return null;
  if (multi.length === 1) return { type: 'Polygon', coordinates: multi[0] };
  return { type: 'MultiPolygon', coordinates: multi };
}

function cloneMulti(multi) {
  if (!multi) return [];
  return multi.map((poly) => poly.map((ring) => ring.map((pt) => [pt[0], pt[1]])));
}

// Turf có thể giữ mảng đỉnh dùng chung giữa các lần cắt. Nhân bản lúc lưu để highlight không bị ghi đè thành lô sau.
function storedGeom(feature) {
  return geomOfMulti(cloneMulti(multiCoords(feature)));
}

function asFeature(multi) {
  const turf = turfLib();
  if (!multi || !multi.length) return null;
  if (multi.length === 1) return turf.polygon(multi[0]);
  return turf.multiPolygon(multi);
}

function simplifyMulti(multi) {
  const turf = turfLib();
  const feature = asFeature(multi);
  if (!feature || typeof turf.simplify !== 'function') return multi;
  try {
    const simplified = turf.simplify(feature, { tolerance: SIMPLIFY_TOL, highQuality: false, mutate: false });
    const next = multiCoords(simplified);
    return next.length ? next : multi;
  } catch {
    return multi;
  }
}

function prepare(multi) {
  let next = cleanMulti(multi, SNAP_DECIMALS);
  const stats = countStats(next);
  if (stats.verts > HUGE_VERTS || stats.rings > HUGE_RINGS) next = cleanMulti(simplifyMulti(next), SNAP_DECIMALS);
  return next;
}

function unkinkMulti(multi) {
  const turf = turfLib();
  const feature = asFeature(multi);
  if (!feature || typeof turf.unkinkPolygon !== 'function') return null;
  try {
    const fc = turf.unkinkPolygon(feature);
    const coords = [];
    for (const piece of fc.features || []) coords.push(...multiCoords(piece));
    return coords.length ? coords : null;
  } catch {
    return null;
  }
}

function clipFailure(err) {
  const msg = String(err && err.message || err);
  return /output ring|call stack|SweepLine|Unable to find segment/i.test(msg);
}

function areaOf(multi) {
  if (!multi || !multi.length) return 0;
  try { return geodesicAreaM2(asFeature(multi)) || 0; }
  catch { return 0; }
}

function vertCount(feature) {
  return countStats(multiCoords(feature)).verts;
}

function polishFeature(feature) {
  if (!feature) return null;
  const turf = turfLib();
  let out = feature;
  if (typeof turf.truncate === 'function') {
    try { out = turf.truncate(out, { precision: 6, mutate: false }) || out; } catch { /* giữ nguyên */ }
  }
  if (vertCount(out) > HUGE_VERTS && typeof turf.simplify === 'function') {
    try { out = turf.simplify(out, { tolerance: SIMPLIFY_TOL, highQuality: false, mutate: false }) || out; } catch { /* giữ nguyên */ }
    if (typeof turf.truncate === 'function') {
      try { out = turf.truncate(out, { precision: 6, mutate: false }) || out; } catch { /* giữ nguyên */ }
    }
  }
  return out;
}

function boolFeatures(name, a, b) {
  const turf = turfLib();
  const op = turf[name];
  if (!a || !b || typeof op !== 'function') return { ok: true, value: null };
  const call = (fn) => {
    try { return { ok: true, value: fn() || null }; }
    catch (error) { return { ok: false, error }; }
  };
  let res = call(() => op(a, b));
  if (!res.ok && !clipFailure(res.error) && typeof turf.featureCollection === 'function') {
    res = call(() => op(turf.featureCollection([a, b])));
  }
  return res;
}

const yieldNow = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Cắt subject lần lượt với từng shape (shape đứng trước giữ phần chồng).
 * Một shape lỗi thì bỏ qua, các shape sau vẫn cắt. Nhường luồng mỗi vài lô để bảng không đơ.
 * → { parts: [{ index, geom, area }], rest, skipped, area }
 */
export async function clipPriority(subject, shapes, opts = {}) {
  const minArea = Number(opts.minArea) || 0;
  let rest = polishFeature(asFeature(prepare(multiCoords(subject))));
  if (!rest) return { parts: [], rest: null, skipped: (shapes || []).length, area: 0 };
  const area = areaOf(multiCoords(rest));
  const parts = [];
  let skipped = 0;
  for (let i = 0; i < (shapes || []).length; i++) {
    if (i > 0 && i % 8 === 0) await yieldNow();
    const clip = polishFeature(asFeature(prepare(multiCoords(shapes[i]))));
    if (!clip) { skipped += 1; continue; }
    rest = polishFeature(rest);
    let inter = boolFeatures('intersect', rest, clip);
    if (!inter.ok) {
      const repaired = unkinkMulti(multiCoords(clip));
      let again = repaired ? boolFeatures('intersect', rest, polishFeature(asFeature(repaired))) : inter;
      if (!again.ok) {
        let buffered = null;
        try { buffered = turfLib().buffer(clip, 0, { units: 'meters' }); } catch { buffered = null; }
        again = buffered ? boolFeatures('intersect', rest, polishFeature(buffered)) : again;
      }
      if (!again.ok) { skipped += 1; continue; }
      inter = again;
    }
    if (!inter.value) continue;
    const hitArea = areaOf(multiCoords(inter.value));
    if (!(hitArea >= minArea)) continue;
    const hitGeom = storedGeom(inter.value);
    let diff = boolFeatures('difference', rest, clip);
    if (!diff.ok) { skipped += 1; continue; }
    // difference trả null khi clip phủ hết phần còn lại. Giữ rest cũ sẽ tính trùng mảnh vừa giao.
    rest = diff.value || null;
    parts.push({ index: i, geom: hitGeom, area: hitArea });
    if (!rest) break;
  }
  return { parts, rest: storedGeom(polishFeature(rest)), skipped, area };
}

/** Trừ lần lượt từng mask khỏi subject. removed là các mảnh đã bị trừ (đã nhân bản). */
export async function subtractMasks(subject, masks) {
  let rest = subject;
  const removed = [];
  for (const mask of masks || []) {
    if (!rest) break;
    const clipped = await clipPriority(rest, [mask], { minArea: 0 });
    for (const part of clipped.parts) {
      if (part.geom) removed.push(part.geom);
    }
    rest = clipped.rest;
  }
  return { geom: rest, removed };
}

/** Hình đã làm tròn và bỏ đỉnh trùng / thẳng hàng. Dùng cho kiểm tra. */
export function sanitizeGeom(geom) {
  return geomOfMulti(prepare(multiCoords(geom)));
}
