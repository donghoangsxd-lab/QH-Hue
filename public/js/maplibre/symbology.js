// Resolve màu / pattern đúng như Leaflet qhpkTileLayer.styleOf — không đoán từ khóa.

import {
  TT16_STYLES,
  landPatternKey,
  landPatternKeyForScheme,
  landParcelStyle,
  tt16SymbolStyle,
  tt16HatchColor,
  tt16FillColor
} from '../tt16Symbols.js';
import { imageIdForKey } from './tt16Images.js';

const FALLBACK = '#94a3b8';
const paintCache = new Map();

/**
 * Cùng logic khóa với qhpkTileLayer.styleOf (known).
 * @returns {string} khóa TT16 hoặc ''
 */
export function resolveLotKey(props = {}) {
  const layerName = String(props.l || '');
  const lotName = String(props.n || '');
  const slug = String(props.s || '');
  if (layerName && TT16_STYLES[layerName]) return layerName;
  return landPatternKeyForScheme(slug, layerName, lotName)
    || landPatternKey(layerName, lotName)
    || '';
}

/**
 * Paint lô: solidColor (z thấp), hasPattern + patternId (z≥16 nền trắng + hatch).
 * Gọi đúng landParcelStyle / tt16SymbolStyle như Canvas Leaflet.
 */
export function resolveLotPaint(props = {}, { images } = {}) {
  const layerName = String(props.l || '');
  const lotName = String(props.n || '');
  const slug = String(props.s || '');
  const tone = props.c != null && String(props.c).trim() ? String(props.c).trim() : '';
  const hexTone = tone && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(tone) ? tone : '';
  const phase = props.ph === 'HT' ? 'HT' : 'QH';
  const cacheKey = `${slug}\0${layerName}\0${lotName}\0${hexTone}\0${phase}`;
  if (paintCache.has(cacheKey)) {
    const cached = paintCache.get(cacheKey);
    // hasPattern phụ thuộc images đã đăng ký
    const imageOk = !!(cached.key && images && images.has(cached.key) && TT16_STYLES[cached.key]?.pattern);
    return { ...cached, hasPattern: imageOk, patternId: imageOk ? imageIdForKey(cached.key) : '' };
  }

  let known = (layerName && TT16_STYLES[layerName] ? layerName : '')
    || landPatternKeyForScheme(slug, layerName, lotName);

  if (known === '1-CV' && landPatternKey(layerName, lotName) === 'CX-HC') {
    known = '1-CV';
  }

  let style;
  if (known && TT16_STYLES[known]) {
    style = landParcelStyle(layerName || known, { detailed: false, phase, name: lotName });
  } else if (hexTone) {
    style = tt16SymbolStyle(null, hexTone, layerName, { scenario: phase, detailed: false, name: lotName });
  } else {
    style = landParcelStyle(layerName, { detailed: false, phase, name: lotName });
  }

  const key = known && TT16_STYLES[known] ? known : (landPatternKey(layerName, lotName) || '');
  const mapped = !!(key && TT16_STYLES[key]) || !!hexTone;
  const solidColor = style?.fillColor || style?.color || hexTone || FALLBACK;

  const base = {
    key: key || '',
    solidColor,
    whiteFill: (key && TT16_STYLES[key]?.pattern) ? (tt16FillColor(key) || '#ffffff') : solidColor,
    hatchColor: key ? (tt16HatchColor(key) || TT16_STYLES[key]?.color || solidColor) : solidColor,
    fallback: !mapped,
    unmappedCode: !mapped ? (layerName || lotName || '(empty)') : null
  };
  paintCache.set(cacheKey, base);

  const imageOk = !!(base.key && images && images.has(base.key) && TT16_STYLES[base.key]?.pattern);
  return {
    ...base,
    hasPattern: imageOk,
    patternId: imageOk ? imageIdForKey(base.key) : ''
  };
}

/**
 * Gán feature-state fill/pat/hp cho mọi feature nguồn plan-* đang nạp.
 * Luôn setFeatureState (tile unload/reload); thống kê unique theo id.
 */
export function syncFeatureSymbology(map, { plans, images, counted }) {
  const stats = { total: 0, fallback: 0, patterned: 0, keys: new Map(), unmapped: new Map() };
  const seen = counted || new Set();

  for (const plan of plans) {
    const sid = `plan-${plan.slug}`;
    if (!map.getSource(sid)) continue;
    let feats = [];
    try {
      feats = map.querySourceFeatures(sid, { sourceLayer: 'lots' });
    } catch {
      continue;
    }
    for (const f of feats) {
      const id = f.id ?? f.properties?.i;
      if (id == null) continue;
      const paint = resolveLotPaint(f.properties || {}, { images });
      // promoteId 'i' có thể number|string — giữ nguyên kiểu từ feature.id
      const fid = f.id != null ? f.id : id;
      try {
        map.setFeatureState(
          { source: sid, sourceLayer: 'lots', id: fid },
          {
            fill: paint.solidColor,
            sk: paint.key || '',
            pat: paint.patternId || '',
            hp: paint.hasPattern ? 1 : 0
          }
        );
      } catch {
        continue;
      }

      const stamp = `${sid}:${id}`;
      if (seen.has(stamp)) continue;
      seen.add(stamp);
      stats.total += 1;
      if (paint.fallback) {
        stats.fallback += 1;
        const label = paint.unmappedCode || '?';
        stats.unmapped.set(label, (stats.unmapped.get(label) || 0) + 1);
      }
      if (paint.hasPattern) stats.patterned += 1;
      if (paint.key) stats.keys.set(paint.key, (stats.keys.get(paint.key) || 0) + 1);
    }
  }

  return { counted: seen, stats };
}

/**
 * GeoJSON hoa văn: MapLibre không cho feature-state trên fill-pattern,
 * nên đẩy `sk` (landPatternKey) thành thuộc tính rồi match ['get','sk'].
 */
export function collectPatternFeatures(map, { plans, images }) {
  const byStamp = new Map();
  for (const plan of plans) {
    const sid = `plan-${plan.slug}`;
    if (!map.getSource(sid)) continue;
    let feats = [];
    try {
      feats = map.querySourceFeatures(sid, { sourceLayer: 'lots' });
    } catch {
      continue;
    }
    for (const f of feats) {
      const id = f.id ?? f.properties?.i;
      if (id == null || !f.geometry) continue;
      const paint = resolveLotPaint(f.properties || {}, { images });
      if (!paint.hasPattern || !paint.key) continue;
      const k = f.properties?.k;
      const rank = k === 'I' ? 2 : k === 'D' ? 1 : 0;
      const stamp = `${plan.slug}:${id}`;
      const prev = byStamp.get(stamp);
      const sort = (plan.scaleBase || 0) + rank;
      if (prev && (prev.properties?.sort || 0) >= sort) continue;
      byStamp.set(stamp, {
        type: 'Feature',
        geometry: f.geometry,
        properties: {
          sk: paint.key,
          hp: 1,
          i: String(id),
          l: String(f.properties?.l || ''),
          n: String(f.properties?.n || ''),
          s: plan.slug,
          k: k || '',
          sort
        }
      });
    }
  }
  return [...byStamp.values()];
}

/** Thống kê viewport đang render (queryRenderedFeatures). */
export function viewportSymbologyStats(map, layerIds, images) {
  const feats = map.queryRenderedFeatures({ layers: layerIds.filter((id) => map.getLayer(id)) });
  const seen = new Set();
  const unmapped = new Map();
  let total = 0;
  let fallback = 0;
  let patterned = 0;
  for (const f of feats) {
    const sid = f.source;
    const id = f.id ?? f.properties?.i;
    const stamp = `${sid}:${id}`;
    if (seen.has(stamp)) continue;
    seen.add(stamp);
    const paint = resolveLotPaint(f.properties || {}, { images });
    total += 1;
    if (paint.fallback) {
      fallback += 1;
      const label = paint.unmappedCode || '?';
      unmapped.set(label, (unmapped.get(label) || 0) + 1);
    }
    if (paint.hasPattern) patterned += 1;
  }
  return symbologyStatsReport({ total, fallback, patterned, unmapped, keys: new Map() });
}

export function symbologyStatsReport(stats) {
  const pct = stats.total ? Math.round((1000 * stats.fallback) / stats.total) / 10 : 0;
  const unmapped = [...(stats.unmapped || new Map()).entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 50)
    .map(([code, n]) => ({ code, n }));
  return {
    total: stats.total,
    fallback: stats.fallback,
    fallbackPct: pct,
    patterned: stats.patterned || 0,
    unmapped
  };
}
