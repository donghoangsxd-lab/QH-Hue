/**
 * Ghép đủ mảnh lô cắt theo tile (querySourceFeatures + promoteId)
 * → geometry đầy đủ cho viền chọn và diện tích fallback.
 */

import { featureStableId } from './pick.js';
import { areaM2FromProps, geometryAreaM2 } from './area.js';

function lotId(feat) {
  if (feat?.id != null && feat.id !== '') return feat.id;
  const p = feat?.properties || {};
  if (p.id != null && p.id !== '') return p.id;
  if (p.i != null && p.i !== '') return p.i;
  return null;
}

function sameLotId(feat, id) {
  if (id == null) return false;
  const a = String(id);
  const b = String(feat?.id ?? feat?.properties?.id ?? feat?.properties?.i ?? '');
  return b !== '' && b === a;
}

function geomCoordCount(geom) {
  if (!geom?.coordinates) return 0;
  let n = 0;
  const walk = (node) => {
    if (!Array.isArray(node)) return;
    if (node.length >= 2 && typeof node[0] === 'number') {
      n += 1;
      return;
    }
    for (const child of node) walk(child);
  };
  walk(geom.coordinates);
  return n;
}

/**
 * querySourceFeatures trả về cả tile zoom thấp (đủ lô, simplify) và zoom cao (cắt mép).
 * Ưu tiên 1 mảnh diện tích lớn nhất nếu nó đã gần đủ lô; không thì giữ các mảnh cùng độ chi tiết để union.
 */
export function pickBestLotPieces(pieces) {
  const list = (pieces || []).filter((f) => f?.geometry);
  if (list.length <= 1) return list;
  const scored = list.map((f) => ({
    f,
    a: geometryAreaM2(f.geometry) || 0,
    n: geomCoordCount(f.geometry)
  }));
  scored.sort((a, b) => b.a - a.a || b.n - a.n);
  // Zoom thấp (đủ lô) thường lớn hơn rõ mảnh cắt zoom cao — không nuốt các nửa tile bằng nhau.
  if (scored.length >= 2 && scored[0].a > 0 && scored[0].a > scored[1].a * 1.5) {
    return [scored[0].f];
  }
  const topN = Math.max(scored[0].n, 1);
  const peers = scored.filter((x) => x.n >= topN * 0.35).map((x) => x.f);
  return peers.length ? peers : [scored[0].f];
}

/** Thu thập mọi mảnh cùng promoteId đang có trong các tile đã load. */
export function queryLotPieces(map, feat, { sourceLayer = 'lots' } = {}) {
  const source = feat?.source;
  const id = lotId(feat);
  if (!map || !source || id == null) {
    return feat?.geometry ? [feat] : [];
  }

  const sid = String(id);
  let feats = [];
  // Lọc phía client: filter expression ['get','id'] đôi khi lệch kiểu / promoteId.
  try {
    const all = map.querySourceFeatures(source, { sourceLayer }) || [];
    feats = all.filter((f) => sameLotId(f, sid));
  } catch { /* source chưa sẵn */ }

  if (!feats.length) {
    try {
      feats = map.querySourceFeatures(source, {
        sourceLayer,
        filter: [
          'any',
          ['==', ['to-string', ['id']], sid],
          ['==', ['to-string', ['get', 'id']], sid],
          ['==', ['to-string', ['get', 'i']], sid]
        ]
      }) || [];
    } catch { /* */ }
  }

  if (!feats.length && feat?.geometry) return [feat];
  // Dedup geometry trùng (cùng tile buffer / solid+pattern).
  const seen = new Set();
  const unique = [];
  for (const f of feats) {
    const key = JSON.stringify(f?.geometry?.coordinates?.[0]?.[0] || f?.geometry?.coordinates?.[0]);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(f);
  }
  return pickBestLotPieces(unique.length ? unique : feats);
}

/** Gộp tọa độ Polygon/MultiPolygon từ các mảnh tile (chưa union). */
export function assembleLotGeometry(pieces) {
  const polys = [];
  for (const f of pieces || []) {
    const g = f?.geometry;
    if (!g) continue;
    if (g.type === 'Polygon') polys.push(g.coordinates);
    else if (g.type === 'MultiPolygon') {
      for (const poly of g.coordinates || []) polys.push(poly);
    }
  }
  if (!polys.length) return null;
  if (polys.length === 1) return { type: 'Polygon', coordinates: polys[0] };
  return { type: 'MultiPolygon', coordinates: polys };
}

/**
 * Union các mảnh chồng buffer tile → một geometry không có mép cắt nội bộ.
 * Dùng turf CDN nếu có; lỗi thì trả MultiPolygon thô.
 */
export function unionLotGeometry(geom) {
  if (!geom) return null;
  if (geom.type === 'Polygon') return geom;
  if (geom.type !== 'MultiPolygon') return geom;
  const coords = geom.coordinates || [];
  if (coords.length <= 1) {
    return coords.length === 1
      ? { type: 'Polygon', coordinates: coords[0] }
      : null;
  }
  const t = typeof turf !== 'undefined' ? turf : null;
  if (!t?.polygon || !t?.union) return geom;
  try {
    const clean = (coordsRing) => {
      let f = t.polygon(coordsRing);
      try {
        if (t.buffer) f = t.buffer(f, 0) || f;
      } catch { /* giữ polygon gốc */ }
      return f;
    };
    let acc = clean(coords[0]);
    for (let i = 1; i < coords.length; i += 1) {
      const next = clean(coords[i]);
      let u = null;
      try { u = t.union(acc, next); } catch { u = null; }
      if (!u?.geometry && t.truncate) {
        try {
          u = t.union(
            t.truncate(acc, { precision: 6, mutate: false }),
            t.truncate(next, { precision: 6, mutate: false })
          );
        } catch { u = null; }
      }
      if (u?.geometry) acc = u;
    }
    return acc.geometry || geom;
  } catch {
    return geom;
  }
}

export function fullLotGeometry(map, feat, opts = {}) {
  const pieces = queryLotPieces(map, feat, opts);
  const assembled = assembleLotGeometry(pieces);
  return unionLotGeometry(assembled) || assembled || feat?.geometry || null;
}

/**
 * Diện tích: ưu tiên thuộc tính tile; thiếu thì tính từ geometry đã ghép.
 * @returns {{ areaM2: number, geometry: object|null, pieces: number, fromProps: boolean }}
 */
export function resolveLotArea(map, feat, opts = {}) {
  const props = feat?.properties || {};
  const fromProps = areaM2FromProps(props);
  const pieces = queryLotPieces(map, feat, opts);
  const assembled = assembleLotGeometry(pieces);
  const geometry = unionLotGeometry(assembled) || assembled || feat?.geometry || null;
  if (fromProps > 0) {
    return { areaM2: fromProps, geometry, pieces: pieces.length, fromProps: true };
  }
  const areaM2 = geometryAreaM2(geometry) || 0;
  return {
    areaM2,
    geometry,
    pieces: pieces.length,
    fromProps: false
  };
}

/**
 * Feature đủ geometry + dien_tich_m2 (ghi tạm vào props nếu tính được).
 * Giữ source/id để feature-state tiếp tục khớp promoteId.
 */
export function enrichLotFeature(map, feat, opts = {}) {
  if (!feat) return null;
  const src = String(feat.source || '');
  if (src === 'axis-qhc25-vision' || (src.startsWith('axis-') && !src.startsWith('plan-'))) {
    return feat;
  }
  const { areaM2, geometry } = resolveLotArea(map, feat, opts);
  const props = { ...(feat.properties || {}) };
  if (!(areaM2FromProps(props) > 0) && areaM2 > 0) {
    props.dien_tich_m2 = Math.round(areaM2 * 100) / 100;
  }
  return {
    ...feat,
    id: feat.id ?? lotId(feat),
    properties: props,
    geometry: geometry || feat.geometry,
    _stableId: featureStableId(feat)
  };
}
