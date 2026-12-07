/**
 * Cắt lô đồ án cũ theo vùng chồng đã thua (qhpk-overlaps.json).
 * Lô nằm trọn trong mask → bỏ; giao một phần → difference, giữ phần ngoài + thuộc tính gốc.
 * Ngưỡng mảnh vụn: MIN_KEEP_M2 (50 m²). Tiền xử lý pipeline / build PMTiles — không cắt lúc chạy client.
 */
import area from '@turf/area';
import { feature, featureCollection, point } from '@turf/helpers';
import { difference } from '@turf/difference';
import bbox from '@turf/bbox';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';

/** Bỏ mảnh còn lại nhỏ hơn ngưỡng này sau difference (m²). */
export const MIN_KEEP_M2 = 50;

function asFeature(geometry, props = {}) {
  if (!geometry) return null;
  if (geometry.type === 'Feature') return geometry;
  return feature(geometry, props);
}

function polyGeom(raw) {
  if (!raw) return null;
  const g = raw.type === 'Feature' ? raw.geometry : raw;
  if (!g) return null;
  if (g.type === 'Polygon' || g.type === 'MultiPolygon') return g;
  return null;
}

function boxesHit(a, b) {
  return a && b && a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

function bboxOf(geom) {
  try { return bbox(asFeature(geom)); } catch { return null; }
}

function safeArea(geom) {
  try {
    const a = area(asFeature(geom));
    return Number.isFinite(a) ? a : 0;
  } catch {
    return 0;
  }
}

function diffGeom(a, b) {
  try {
    return polyGeom(difference(featureCollection([asFeature(a), asFeature(b)])));
  } catch {
    try {
      return polyGeom(difference(asFeature(a), asFeature(b)));
    } catch {
      return null;
    }
  }
}

function dropTinyParts(geom, minM2) {
  const g = polyGeom(geom);
  if (!g) return null;
  if (g.type === 'Polygon') return safeArea(g) >= minM2 ? g : null;
  const kept = [];
  for (const coords of g.coordinates || []) {
    const part = { type: 'Polygon', coordinates: coords };
    if (safeArea(part) >= minM2) kept.push(coords);
  }
  if (!kept.length) return null;
  if (kept.length === 1) return { type: 'Polygon', coordinates: kept[0] };
  return { type: 'MultiPolygon', coordinates: kept };
}

/** Gom mask (geom giao) theo slug đồ án thua. */
export function masksByLoser(pairs) {
  const map = new Map();
  for (const p of pairs || []) {
    const slug = p && p.loser && p.loser.slug;
    const geom = polyGeom(p && p.geom);
    if (!slug || !geom) continue;
    if (!map.has(slug)) map.set(slug, []);
    map.get(slug).push({
      geom,
      bbox: Array.isArray(p.bbox) ? p.bbox : bboxOf(geom),
      winner: p.winner || null,
      areaM2: Number(p.areaM2) || safeArea(geom)
    });
  }
  return map;
}

/**
 * @deprecated Giữ API: hợp mask thành một geom (chậm trên MultiPolygon lớn).
 * Ưu tiên clipParcelsAgainstMasks với từng entry.
 */
export function unionMasks(entries) {
  const geoms = (entries || []).map((e) => e.geom).filter(Boolean);
  if (!geoms.length) return null;
  if (geoms.length === 1) return { geom: geoms[0], bbox: bboxOf(geoms[0]) };
  // Không union topology — gói MultiPolygon (difference chấp nhận).
  const coords = [];
  for (const g of geoms) {
    if (g.type === 'Polygon') coords.push(g.coordinates);
    else coords.push(...(g.coordinates || []));
  }
  const geom = coords.length === 1
    ? { type: 'Polygon', coordinates: coords[0] }
    : { type: 'MultiPolygon', coordinates: coords };
  return { geom, bbox: bboxOf(geom) };
}

/**
 * Cắt một lô theo một mask.
 * @returns {{status, geometry, areaBefore, areaAfter, reason?}}
 */
export function clipParcelGeom(geometry, maskGeom, opts = {}) {
  const minKeep = Number(opts.minKeepM2) >= 0 ? Number(opts.minKeepM2) : MIN_KEEP_M2;
  const subj = polyGeom(geometry);
  const mask = polyGeom(maskGeom);
  if (!subj) return { status: 'drop', geometry: null, areaBefore: 0, areaAfter: 0, reason: 'invalid' };
  const areaBefore = safeArea(subj);
  if (!mask) return { status: 'keep', geometry: subj, areaBefore, areaAfter: areaBefore };
  const sb = bboxOf(subj);
  const mb = bboxOf(mask);
  if (!boxesHit(sb, mb)) {
    return { status: 'keep', geometry: subj, areaBefore, areaAfter: areaBefore };
  }

  const diff = diffGeom(subj, mask);
  if (!diff) {
    // null: mask phủ hết hoặc lỗi — coi như drop khi bbox đã giao.
    return { status: 'drop', geometry: null, areaBefore, areaAfter: 0, reason: 'covered' };
  }
  const cleaned = dropTinyParts(diff, minKeep);
  if (!cleaned) {
    return { status: 'drop', geometry: null, areaBefore, areaAfter: 0, reason: 'sliver' };
  }
  const areaAfter = safeArea(cleaned);
  if (!(areaAfter >= minKeep)) {
    return { status: 'drop', geometry: null, areaBefore, areaAfter: 0, reason: 'sliver' };
  }
  // Gần như không mất diện tích → giữ nguyên (chỉ chạm mép / số học).
  if (areaAfter >= areaBefore * 0.999) {
    return { status: 'keep', geometry: subj, areaBefore, areaAfter: areaBefore };
  }
  return { status: 'clip', geometry: cleaned, areaBefore, areaAfter };
}

/** Trừ lần lượt từng mask (chỉ mask bbox chạm lô). */
export function clipParcelAgainstMasks(geometry, maskEntries, opts = {}) {
  const minKeep = Number(opts.minKeepM2) >= 0 ? Number(opts.minKeepM2) : MIN_KEEP_M2;
  let geom = polyGeom(geometry);
  if (!geom) return { status: 'drop', geometry: null, areaBefore: 0, areaAfter: 0, reason: 'invalid' };
  const areaBefore = safeArea(geom);
  let changed = false;
  for (const entry of maskEntries || []) {
    const mask = polyGeom(entry && entry.geom);
    if (!mask) continue;
    const sb = bboxOf(geom);
    const mb = entry.bbox || bboxOf(mask);
    if (!boxesHit(sb, mb)) continue;
    const hit = clipParcelGeom(geom, mask, { minKeepM2: minKeep });
    if (hit.status === 'drop') {
      return { status: 'drop', geometry: null, areaBefore, areaAfter: 0, reason: hit.reason || 'covered' };
    }
    if (hit.status === 'clip') {
      geom = hit.geometry;
      changed = true;
    }
  }
  const areaAfter = safeArea(geom);
  if (!changed) return { status: 'keep', geometry: geom, areaBefore, areaAfter: areaBefore };
  if (!(areaAfter >= minKeep)) {
    return { status: 'drop', geometry: null, areaBefore, areaAfter: 0, reason: 'sliver' };
  }
  return { status: 'clip', geometry: geom, areaBefore, areaAfter };
}

/**
 * Cắt danh sách parcels. maskGeom = một geom; hoặc truyền opts.masks = entries[].
 */
export function clipParcelsAgainstMask(parcels, maskGeom, opts = {}) {
  const entries = Array.isArray(opts.masks) && opts.masks.length
    ? opts.masks
    : (maskGeom ? [{ geom: maskGeom, bbox: bboxOf(maskGeom) }] : []);
  const out = [];
  const stats = {
    before: 0,
    kept: 0,
    clipped: 0,
    droppedWhole: 0,
    droppedWithin: 0,
    droppedCovered: 0,
    droppedSliver: 0,
    droppedInvalid: 0,
    areaBeforeM2: 0,
    areaAfterM2: 0,
    areaRestoredM2: 0
  };
  const list = Array.isArray(parcels) ? parcels : [];
  stats.before = list.length;
  for (const p of list) {
    const hit = clipParcelAgainstMasks(p && p.geometry, entries, opts);
    stats.areaBeforeM2 += hit.areaBefore;
    if (hit.status === 'keep') {
      stats.kept += 1;
      stats.areaAfterM2 += hit.areaAfter;
      out.push(hit.geometry === p.geometry ? p : { ...p, geometry: hit.geometry });
      continue;
    }
    if (hit.status === 'clip') {
      stats.clipped += 1;
      stats.areaAfterM2 += hit.areaAfter;
      stats.areaRestoredM2 += hit.areaAfter;
      out.push({
        ...p,
        geometry: hit.geometry,
        clipStatus: 'partial',
        clipNote: 'Phần còn hiệu lực (đã cắt vùng đồ án phê duyệt sau)',
        areaM2Display: Math.round(hit.areaAfter)
      });
      continue;
    }
    stats.droppedWhole += 1;
    if (hit.reason === 'within') stats.droppedWithin += 1;
    else if (hit.reason === 'covered') stats.droppedCovered += 1;
    else if (hit.reason === 'sliver') stats.droppedSliver += 1;
    else stats.droppedInvalid += 1;
  }
  return { parcels: out, stats };
}

export function pointInLoserMasks(lng, lat, entries) {
  const pt = point([lng, lat]);
  for (const e of entries || []) {
    const b = e.bbox;
    if (b && (lng < b[0] || lng > b[2] || lat < b[1] || lat > b[3])) continue;
    try {
      if (booleanPointInPolygon(pt, asFeature(e.geom))) return true;
    } catch { /* */ }
  }
  return false;
}

export function areaM2(geom) {
  return safeArea(geom);
}
