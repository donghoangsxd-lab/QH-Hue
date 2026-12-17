/**
 * Gop cac manh hinh hoc cua cung mot lo bi cat theo tile (maxZoom).
 * Khong bao gio bo manh trong im lang: union truc tiep -> sua hinh (cleanCoords, buffer(0), unkink) roi union
 * -> union tuan tu -> neu van loi thi tra ve MultiPolygon gom TAT CA cac manh + console.warn.
 */
import { union } from '@turf/union';
import { featureCollection } from '@turf/helpers';
import { buffer } from '@turf/buffer';
import { cleanCoords } from '@turf/clean-coords';
import { unkinkPolygon } from '@turf/unkink-polygon';

const F = (g) => ({ type: 'Feature', properties: {}, geometry: g });

function tryUnion(geoms) {
  try {
    const u = union(featureCollection(geoms.map(F)));
    return u && u.geometry ? u.geometry : null;
  } catch {
    return null;
  }
}

function safe(fn, g) {
  try {
    const r = fn(g);
    return r || g;
  } catch {
    return g;
  }
}

function repairBuffer0(g) {
  return safe((x) => { const b = buffer(F(x), 0); return b && b.geometry; }, g);
}
function repairClean(g) {
  return safe((x) => cleanCoords(F(x)).geometry, g);
}
function repairUnkink(g) {
  try {
    const parts = unkinkPolygon(F(g)).features.map((f) => f.geometry);
    if (!parts.length) return g;
    if (parts.length === 1) return parts[0];
    return { type: 'MultiPolygon', coordinates: parts.flatMap((p) => (p.type === 'Polygon' ? [p.coordinates] : p.coordinates)) };
  } catch {
    return g;
  }
}

function polygonsOf(g, out) {
  if (!g) return out;
  if (g.type === 'Polygon') out.push(g.coordinates);
  else if (g.type === 'MultiPolygon') g.coordinates.forEach((c) => out.push(c));
  else if (g.type === 'GeometryCollection') (g.geometries || []).forEach((x) => polygonsOf(x, out));
  return out;
}

export function multiPolygonOfAll(frags) {
  const polys = [];
  frags.forEach((g) => polygonsOf(g, polys));
  if (polys.length === 1) return { type: 'Polygon', coordinates: polys[0] };
  return { type: 'MultiPolygon', coordinates: polys };
}

/**
 * @param {object[]} frags danh sach geometry (Polygon/MultiPolygon)
 * @param {string} label nhan de canh bao
 * @returns {{ geometry: object, method: string }}
 */
export function unionFragmentsSafe(frags, label = '') {
  if (!frags || !frags.length) return { geometry: null, method: 'empty' };
  if (frags.length === 1) return { geometry: frags[0], method: 'single' };
  let g = tryUnion(frags);
  if (g) return { geometry: g, method: 'union' };
  for (const [name, fn] of [['clean', repairClean], ['buffer0', repairBuffer0], ['unkink', repairUnkink]]) {
    g = tryUnion(frags.map(fn));
    if (g) return { geometry: g, method: 'repair-' + name };
  }
  // union tuan tu tren manh da sua buffer(0)
  let acc = repairBuffer0(frags[0]);
  let ok = true;
  for (let i = 1; i < frags.length && ok; i += 1) {
    const next = repairBuffer0(frags[i]);
    let u = tryUnion([acc, next]);
    if (!u) u = tryUnion([acc, frags[i]]);
    if (!u) ok = false; else acc = u;
  }
  if (ok && acc) return { geometry: acc, method: 'sequential' };
  console.warn('[unionFragmentsSafe] union that bai, giu TAT CA ' + frags.length + ' manh dang MultiPolygon' + (label ? ' (' + label + ')' : ''));
  return { geometry: multiPolygonOfAll(frags), method: 'multipolygon-all' };
}
