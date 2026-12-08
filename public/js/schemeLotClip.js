// Lô sử dụng đất so với ranh quy hoạch của đúng đồ án.
// Dung sai SCHEME_EDGE_M: sai số vẽ (nét bản vẽ 1/2.000 và lệch nắn) thường dưới vài mét.
// Phần ngoài ranh nằm trọn trong dải này thì giữ nguyên hình. Vượt dải thì cắt theo ranh, hoặc bỏ nếu không còn phần trong ranh.
// Không đụng ghép lô hạ tầng (QHCT ưu tiên, QHPK chỉ gỡ ghép).
import { boundaryFromLines } from './boundaryLines.js';

export const SCHEME_EDGE_M = 5;
const SLIVER_M2 = 2;

function turfOf() {
  const lib = globalThis.turf;
  if (!lib || typeof lib.area !== 'function') {
    const err = new Error('Thiếu thư viện turf');
    err.status = 500;
    throw err;
  }
  return lib;
}

function asFeature(geometry) {
  if (!geometry) return null;
  if (geometry.type === 'Feature') return geometry;
  return { type: 'Feature', properties: {}, geometry };
}

function geomOf(hit) {
  if (!hit) return null;
  const geometry = hit.type === 'Feature' ? hit.geometry : hit;
  if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) return null;
  return geometry;
}

function pair(name, a, b) {
  const turf = turfOf();
  const op = turf[name];
  if (typeof op !== 'function') return null;
  try {
    const out = op(a, b);
    if (out) return out;
  } catch (e) { /* bản turf 7 nhận FeatureCollection */ }
  try {
    return op(turf.featureCollection([a, b])) || null;
  } catch (e) {
    return null;
  }
}

function areaOf(feature) {
  if (!feature) return 0;
  try {
    const area = turfOf().area(feature);
    return Number.isFinite(area) ? area : 0;
  } catch (e) {
    return 0;
  }
}

function isPoly(feature) {
  const geometry = feature && feature.geometry;
  return !!geometry && (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon');
}

function lotName(props) {
  const p = props || {};
  return String(p.nhan || p.TEN || p.ten || p.name || p.layer || '').slice(0, 120);
}

function lotProps(props) {
  const out = {};
  Object.keys(props || {}).forEach(key => {
    if (key === '_mau' || key === '_status') return;
    out[key] = props[key];
  });
  return out;
}

function pushPoly(coordinates, geometry) {
  if (!geometry) return;
  if (geometry.type === 'Polygon') coordinates.push(geometry.coordinates);
  else (geometry.coordinates || []).forEach(poly => coordinates.push(poly));
}

function unionGeoms(geoms) {
  const turf = turfOf();
  let acc = asFeature(geoms[0]);
  for (let i = 1; i < geoms.length; i++) {
    const next = pair('union', acc, asFeature(geoms[i]));
    if (next) acc = next.type === 'Feature' ? next : asFeature(geomOf(next) || next);
  }
  const geometry = geomOf(acc);
  if (geometry) return geometry;
  const coordinates = [];
  geoms.forEach(geometryItem => pushPoly(coordinates, geometryItem));
  if (!coordinates.length) return null;
  if (coordinates.length === 1) return { type: 'Polygon', coordinates: coordinates[0] };
  return { type: 'MultiPolygon', coordinates };
}

/** Ranh từ polygon, hoặc từ đường khép được. Không có vòng thì null. */
export function schemeBoundaryOf(features) {
  const polys = [];
  const lines = [];
  (features || []).forEach(feature => {
    const geometry = feature && feature.geometry;
    if (!geometry) return;
    if (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') polys.push(geometry);
    else if (geometry.type === 'LineString') lines.push(geometry.coordinates);
    else if (geometry.type === 'MultiLineString') (geometry.coordinates || []).forEach(line => lines.push(line));
  });
  if (lines.length) {
    const closed = boundaryFromLines(lines);
    if (closed && closed.geometry) polys.push(closed.geometry);
  }
  if (!polys.length) return null;
  if (polys.length === 1) return polys[0];
  return unionGeoms(polys);
}

function toleranceMask(boundary) {
  const turf = turfOf();
  try {
    const grown = turf.buffer(asFeature(boundary), SCHEME_EDGE_M, { units: 'meters', steps: 16 });
    return geomOf(grown);
  } catch (e) {
    return null;
  }
}

function judge(feature, boundary, mask) {
  const lot = asFeature(feature.geometry);
  const edge = asFeature(boundary);
  const band = asFeature(mask);
  let beyond = 0;
  if (band) {
    const outside = pair('difference', lot, band);
    beyond = outside ? areaOf(outside) : 0;
  } else {
    const outside = pair('difference', lot, edge);
    beyond = outside ? areaOf(outside) : 0;
  }
  if (beyond < SLIVER_M2) return { status: 'giu' };
  const inside = pair('intersect', lot, edge);
  const insideGeom = geomOf(inside);
  if (!insideGeom || areaOf(inside) < SLIVER_M2) return { status: 'bo' };
  return { status: 'cat', geometry: insideGeom };
}

/**
 * features: GeoJSON Feature[]. boundary: Polygon hoặc MultiPolygon.
 * Trả features đem ghi (đã cắt, đã bỏ lô ngoài), review là lô đỏ (hình gốc), counts.
 */
export function clipSchemeLots(features, boundary) {
  const list = Array.isArray(features) ? features : [];
  if (!boundary || (boundary.type !== 'Polygon' && boundary.type !== 'MultiPolygon')) {
    return { features: list.slice(), review: [], counts: null, edgeM: SCHEME_EDGE_M };
  }
  const mask = toleranceMask(boundary);
  const out = [];
  const review = [];
  const counts = { giu: 0, bo: 0, cat: 0 };
  let n = 0;
  list.forEach(feature => {
    if (!isPoly(feature)) {
      out.push(feature);
      return;
    }
    n += 1;
    const id = `lo-${n}`;
    const props = lotProps(feature.properties);
    let verdict = { status: 'giu' };
    try { verdict = judge(feature, boundary, mask); }
    catch (e) { verdict = { status: 'giu' }; }
    if (verdict.status === 'giu') {
      counts.giu += 1;
      out.push(feature);
      return;
    }
    if (verdict.status === 'bo') {
      counts.bo += 1;
      review.push({
        id, status: 'bo', index: null, name: lotName(props), geometry: feature.geometry, props
      });
      return;
    }
    const index = out.length;
    counts.cat += 1;
    out.push({ type: 'Feature', geometry: verdict.geometry, properties: props });
    review.push({
      id, status: 'cat', index, name: lotName(props), geometry: feature.geometry, props
    });
  });
  return { features: out, review, counts, edgeM: SCHEME_EDGE_M };
}

export function clipSentence(counts) {
  if (!counts) return '';
  const red = counts.bo + counts.cat;
  if (!red) return `Không có lô ngoài ranh (dung sai ${SCHEME_EDGE_M} m).`;
  return `Đỏ ${red} lô: bỏ ${counts.bo}, cắt ${counts.cat} (dung sai ${SCHEME_EDGE_M} m).`;
}

function pointIn(geomFeat, xy) {
  try {
    return turfOf().booleanPointInPolygon(turfOf().point(xy), geomFeat);
  } catch (e) {
    return false;
  }
}

function lineLenM(coords) {
  if (!coords || coords.length < 2) return 0;
  try {
    return turfOf().length(turfOf().lineString(coords), { units: 'kilometers' }) * 1000;
  } catch (e) {
    return 0;
  }
}

function segmentsOutsideMask(coords, maskFeat) {
  if (!coords || coords.length < 2) return false;
  for (let i = 0; i < coords.length; i++) {
    if (!pointIn(maskFeat, coords[i])) return true;
  }
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    // Nhiều điểm giữa cạnh: đoạn dài một đầu trong ranh có trung điểm vẫn trong dải dung sai.
    for (const t of [0.25, 0.5, 0.75]) {
      const xy = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (!pointIn(maskFeat, xy)) return true;
    }
  }
  return false;
}

function keepLineParts(coords, edgeFeat) {
  const turf = turfOf();
  if (!coords || coords.length < 2) return [];
  const line = turf.lineString(coords);
  let split;
  try { split = turf.lineSplit(line, edgeFeat); } catch (e) { split = null; }
  const parts = split && split.features && split.features.length ? split.features : [line];
  const kept = [];
  parts.forEach(part => {
    const c = part.geometry && part.geometry.coordinates;
    if (!c || c.length < 2) return;
    const m = lineLenM(c);
    if (m < 0.05) return;
    const mid = turf.along(part, (m / 1000) / 2, { units: 'kilometers' });
    const xy = mid && mid.geometry && mid.geometry.coordinates;
    if (xy && pointIn(edgeFeat, xy)) kept.push(c);
  });
  return kept;
}

function clipOneLine(coords, edgeFeat, maskFeat) {
  if (!segmentsOutsideMask(coords, maskFeat)) return { status: 'giu', parts: [coords] };
  const parts = keepLineParts(coords, edgeFeat);
  if (!parts.length) return { status: 'bo', parts: [] };
  const same = parts.length === 1
    && parts[0].length === coords.length
    && parts[0].every((p, i) => p[0] === coords[i][0] && p[1] === coords[i][1]);
  if (same) return { status: 'giu', parts: [coords] };
  return { status: 'cat', parts };
}

function clipPointGeom(geometry, maskFeat) {
  if (geometry.type === 'Point') {
    return pointIn(maskFeat, geometry.coordinates) ? { status: 'giu', geometry } : { status: 'bo' };
  }
  if (geometry.type === 'MultiPoint') {
    const kept = (geometry.coordinates || []).filter(xy => pointIn(maskFeat, xy));
    if (!kept.length) return { status: 'bo' };
    if (kept.length === geometry.coordinates.length) return { status: 'giu', geometry };
    if (kept.length === 1) return { status: 'cat', geometry: { type: 'Point', coordinates: kept[0] } };
    return { status: 'cat', geometry: { type: 'MultiPoint', coordinates: kept } };
  }
  return { status: 'giu', geometry };
}

function clipLineGeom(geometry, edgeFeat, maskFeat) {
  if (geometry.type === 'LineString') {
    const hit = clipOneLine(geometry.coordinates, edgeFeat, maskFeat);
    if (hit.status === 'giu') return { status: 'giu', geometry };
    if (hit.status === 'bo') return { status: 'bo' };
    if (hit.parts.length === 1) {
      return { status: 'cat', geometry: { type: 'LineString', coordinates: hit.parts[0] } };
    }
    return { status: 'cat', geometry: { type: 'MultiLineString', coordinates: hit.parts } };
  }
  if (geometry.type === 'MultiLineString') {
    let anyCat = false;
    let anyBo = false;
    const kept = [];
    (geometry.coordinates || []).forEach(coords => {
      const hit = clipOneLine(coords, edgeFeat, maskFeat);
      if (hit.status === 'bo') { anyBo = true; return; }
      if (hit.status === 'cat') anyCat = true;
      hit.parts.forEach(p => kept.push(p));
    });
    if (!kept.length) return { status: 'bo' };
    if (!anyCat && !anyBo) return { status: 'giu', geometry };
    if (kept.length === 1) return { status: 'cat', geometry: { type: 'LineString', coordinates: kept[0] } };
    return { status: 'cat', geometry: { type: 'MultiLineString', coordinates: kept } };
  }
  return { status: 'giu', geometry };
}

/**
 * Cắt lớp giao thông (điểm / đường / vùng) theo ranh đồ án, cùng dung sai SCHEME_EDGE_M với lô SDD.
 * Vùng: dùng clipSchemeLots. Đường/điểm: giữ phần trong ranh (điểm trong dải dung sai vẫn giữ).
 */
export function clipSchemeTraffic(features, boundary) {
  const list = Array.isArray(features) ? features : [];
  if (!boundary || (boundary.type !== 'Polygon' && boundary.type !== 'MultiPolygon')) {
    return { features: list.slice(), review: [], counts: null, edgeM: SCHEME_EDGE_M };
  }
  const polys = [];
  const rest = [];
  list.forEach(feature => {
    if (isPoly(feature)) polys.push(feature);
    else rest.push(feature);
  });
  const polyClip = polys.length ? clipSchemeLots(polys, boundary) : {
    features: [], review: [], counts: { giu: 0, bo: 0, cat: 0 }, edgeM: SCHEME_EDGE_M
  };
  const mask = toleranceMask(boundary) || boundary;
  const edgeFeat = asFeature(boundary);
  const maskFeat = asFeature(mask);
  const out = polyClip.features.slice();
  const review = polyClip.review.slice();
  const counts = {
    giu: polyClip.counts ? polyClip.counts.giu : 0,
    bo: polyClip.counts ? polyClip.counts.bo : 0,
    cat: polyClip.counts ? polyClip.counts.cat : 0
  };
  let n = polys.length;
  rest.forEach(feature => {
    const geometry = feature && feature.geometry;
    if (!geometry) {
      out.push(feature);
      return;
    }
    n += 1;
    const id = `gt-${n}`;
    const props = lotProps(feature.properties);
    let verdict = { status: 'giu', geometry };
    try {
      if (geometry.type === 'Point' || geometry.type === 'MultiPoint') {
        verdict = clipPointGeom(geometry, maskFeat);
      } else if (geometry.type === 'LineString' || geometry.type === 'MultiLineString') {
        verdict = clipLineGeom(geometry, edgeFeat, maskFeat);
      } else {
        verdict = { status: 'giu', geometry };
      }
    } catch (e) {
      verdict = { status: 'giu', geometry };
    }
    if (verdict.status === 'giu') {
      counts.giu += 1;
      out.push(feature);
      return;
    }
    if (verdict.status === 'bo') {
      counts.bo += 1;
      review.push({
        id, status: 'bo', index: null, name: lotName(props), geometry, props
      });
      return;
    }
    const index = out.length;
    counts.cat += 1;
    out.push({ type: 'Feature', geometry: verdict.geometry, properties: props });
    review.push({
      id, status: 'cat', index, name: lotName(props), geometry, props
    });
  });
  return { features: out, review, counts, edgeM: SCHEME_EDGE_M };
}

function areaM2OfGeoms(features) {
  let a = 0;
  for (const f of features || []) {
    const g = f && f.geometry;
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue;
    try { a += turfOf().area(asFeature(g)); } catch { /* skip */ }
  }
  return a;
}

/**
 * Cắt một nhóm lô trong doc.parcels theo predicate (đất GT, mặt nước…).
 * Chỉ đụng lô khớp predicate; lô khác giữ nguyên hình và thứ tự tương đối.
 * Dùng chung cho clip giao thông / mặt nước — không copy-paste.
 */
export function clipSddParcelsBy(doc, boundary, isTargetParcel) {
  const parcels = Array.isArray(doc && doc.parcels) ? doc.parcels : [];
  const pred = typeof isTargetParcel === 'function' ? isTargetParcel : () => false;
  const idx = [];
  const feats = [];
  for (let i = 0; i < parcels.length; i++) {
    if (!pred(parcels[i])) continue;
    if (!parcels[i].geometry) continue;
    idx.push(i);
    const props = { ...parcels[i] };
    delete props.geometry;
    feats.push({ type: 'Feature', properties: props, geometry: parcels[i].geometry });
  }
  if (!feats.length) {
    return {
      doc,
      before: parcels.length,
      after: parcels.length,
      targetBefore: 0,
      targetAfter: 0,
      counts: { giu: 0, bo: 0, cat: 0 },
      changed: false,
      areaBefore: 0,
      areaAfter: 0
    };
  }
  const areaBefore = areaM2OfGeoms(feats);
  const clip = clipSchemeLots(feats, boundary);
  const next = parcels.slice();
  for (let k = idx.length - 1; k >= 0; k--) next.splice(idx[k], 1);
  const insertAt = idx[0] || 0;
  const rebuilt = clip.features.map((f, i) => {
    const prev = f.properties || {};
    const out = {
      kind: prev.kind || 'DXF',
      id: prev.id || `LO-${String(i + 1).padStart(3, '0')}`,
      phase: prev.phase || 'QH',
      layer: prev.layer || '',
      area: prev.area == null ? null : prev.area,
      geometry: f.geometry
    };
    if (prev.name) out.name = prev.name;
    if (prev.lotCode) out.lotCode = prev.lotCode;
    if (prev.plan) out.plan = prev.plan;
    if (prev.tilePhase) out.tilePhase = prev.tilePhase;
    try {
      const a = turfOf().area(asFeature(f.geometry));
      if (Number.isFinite(a) && a > 0) out.area = Math.round(a * 10) / 10;
    } catch { /* giữ */ }
    return out;
  });
  next.splice(insertAt, 0, ...rebuilt);
  const areaAfter = areaM2OfGeoms(rebuilt.map((p) => ({ type: 'Feature', geometry: p.geometry })));
  return {
    doc: { ...doc, parcels: next, saved: new Date().toISOString() },
    before: parcels.length,
    after: next.length,
    targetBefore: feats.length,
    targetAfter: rebuilt.length,
    counts: clip.counts,
    changed: clip.counts.bo > 0 || clip.counts.cat > 0,
    areaBefore,
    areaAfter
  };
}
