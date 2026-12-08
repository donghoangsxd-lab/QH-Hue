// Resolve màu / pattern đúng như Leaflet qhpkTileLayer.styleOf — không đoán từ khóa.

import {
  TT16_STYLES,
  landPatternKey,
  landPatternKeyForScheme,
  landParcelStyle,
  tt16SymbolStyle,
  tt16HatchColor,
  tt16FillColor,
  isTransportLand,
  LOT_FILL_FULL,
  LOT_SLIDER_DEFAULT,
  getLotOpacity,
  patternDominantAxis
} from '../tt16Symbols.js';
import { imageIdForKey } from './tt16Images.js';

const FALLBACK = '#94a3b8';
const paintCache = new Map();

/** Độ mờ nền mặc định = Leaflet LOT_FILL_FULL × slider mặc định (0,8 × 0,5). */
export function lotFillOpacity() {
  const slider = typeof getLotOpacity === 'function' ? getLotOpacity() : LOT_SLIDER_DEFAULT;
  return LOT_FILL_FULL * (Number.isFinite(slider) ? slider : LOT_SLIDER_DEFAULT);
}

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
 * Paint lô: solidColor (z thấp), hasPattern (z≥16 nền trắng + hatch), ink/stroke.
 * Giao thông: roadLotStyle — không hatch, không viền (giống Leaflet).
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
    const imageOk = !!(
      cached.key
      && !cached.transport
      && images
      && images.has(cached.key)
      && TT16_STYLES[cached.key]?.pattern
    );
    return {
      ...cached,
      hasPattern: imageOk,
      patternId: imageOk ? imageIdForKey(cached.key) : ''
    };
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

  const key = known && TT16_STYLES[known]
    ? known
    : (landPatternKey(layerName, lotName) || '');
  const transport = isTransportLand(key, layerName, lotName);
  const mapped = !!(key && TT16_STYLES[key]) || !!hexTone || transport;
  const solidColor = style?.fillColor || style?.color || hexTone || FALLBACK;
  const ink = transport
    ? solidColor
    : (key ? (tt16HatchColor(key) || TT16_STYLES[key]?.color || solidColor) : (style?.color || solidColor));
  const strokeOn = style?.stroke !== false && !transport;
  const patternName = key && TT16_STYLES[key]?.pattern ? TT16_STYLES[key].pattern : '';

  const base = {
    key: key || '',
    solidColor,
    whiteFill: (!transport && key && TT16_STYLES[key]?.pattern)
      ? (tt16FillColor(key) || '#ffffff')
      : solidColor,
    hatchColor: ink,
    ink,
    strokeOn,
    transport,
    patternName,
    axis: patternName ? patternDominantAxis(patternName) : 'none',
    fallback: !mapped,
    unmappedCode: !mapped ? (layerName || lotName || '(empty)') : null
  };
  paintCache.set(cacheKey, base);

  const imageOk = !!(
    base.key
    && !transport
    && images
    && images.has(base.key)
    && TT16_STYLES[base.key]?.pattern
  );
  return {
    ...base,
    hasPattern: imageOk,
    patternId: imageOk ? imageIdForKey(base.key) : ''
  };
}

/**
 * Gán feature-state cho vector lots (fill/sk/hp/ink/st).
 * Trả về Set khóa pattern đã gặp (để đảm bảo lớp fill-pattern hằng).
 */
export function syncFeatureSymbology(map, { plans, images, counted }) {
  const stats = { total: 0, fallback: 0, patterned: 0, keys: new Map(), unmapped: new Map() };
  const seen = counted || new Set();
  const patternKeys = new Set();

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
      const fid = f.id != null ? f.id : id;
      if (paint.hasPattern && paint.key) patternKeys.add(paint.key);
      try {
        map.setFeatureState(
          { source: sid, sourceLayer: 'lots', id: fid },
          {
            fill: paint.solidColor,
            sk: paint.key || '',
            hp: paint.hasPattern ? 1 : 0,
            ink: paint.ink || paint.solidColor,
            st: paint.strokeOn ? 1 : 0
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

  return { counted: seen, stats, patternKeys };
}

/** Thống kê viewport + danh sách key→axis cho báo cáo hướng hoa văn. */
export function viewportSymbologyStats(map, layerIds, images) {
  const feats = map.queryRenderedFeatures({ layers: layerIds.filter((id) => map.getLayer(id)) });
  const seen = new Set();
  const unmapped = new Map();
  const keyAxis = new Map();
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
    if (paint.key) {
      keyAxis.set(paint.key, {
        key: paint.key,
        pattern: paint.patternName || '',
        axis: paint.axis || 'none',
        transport: !!paint.transport
      });
    }
  }
  return {
    ...symbologyStatsReport({ total, fallback, patterned, unmapped, keys: new Map() }),
    keyAxis: [...keyAxis.values()].sort((a, b) => a.key.localeCompare(b.key))
  };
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
