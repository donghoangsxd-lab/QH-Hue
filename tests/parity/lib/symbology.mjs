/**
 * So màu pixel đã vẽ với màu TT16 từ resolver của app (resolveLotPaint / landParcelStyle).
 */
import fs from 'node:fs';
import path from 'node:path';
import { samplePixelColor, setView, TT16_FALLBACK_HEX } from './page.mjs';

function parseHex(hex) {
  if (!hex || typeof hex !== 'string') return null;
  let h = hex.trim().toLowerCase();
  if (!h.startsWith('#')) h = `#${h}`;
  if (/^#([0-9a-f]{3})$/.test(h)) {
    h = `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}`;
  }
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(h);
  if (!m) return null;
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

export function colorDistance(a, b) {
  const A = typeof a === 'string' ? parseHex(a) : a;
  const B = typeof b === 'string' ? parseHex(b) : b;
  if (!A || !B) return Infinity;
  const dr = A[0] - B[0];
  const dg = A[1] - B[1];
  const db = A[2] - B[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

export function isNearColor(sample, target, maxDist = 48) {
  return colorDistance(sample, target) <= maxDist;
}

export function loadTt16LotFixture(root) {
  const p = path.join(root, 'tests', 'parity', 'fixtures', 'tt16-lots.json');
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

/** Gọi resolver TT16 trên trang (MapLibre symbology hoặc tt16Symbols). */
export async function resolveExpectedOnPage(page, props) {
  return page.evaluate(async (props) => {
    const FALLBACK = '#94a3b8';
    try {
      const mod = await import('./js/maplibre/symbology.js');
      if (typeof mod.resolveLotPaint === 'function') {
        const paint = mod.resolveLotPaint(props || {}, {});
        return {
          key: paint.key || '',
          solidColor: paint.solidColor || FALLBACK,
          fallback: !!paint.fallback,
          via: 'maplibre/symbology.resolveLotPaint'
        };
      }
    } catch { /* */ }
    try {
      const { landParcelStyle, landPatternKey, TT16_STYLES } = await import('./js/tt16Symbols.js');
      const layer = props?.l || '';
      const name = props?.n || '';
      const key = (layer && TT16_STYLES?.[layer] && layer)
        || (typeof landPatternKey === 'function' ? landPatternKey(layer, name) : '')
        || '';
      const style = landParcelStyle(layer || key, { detailed: false, phase: props?.ph || 'QH', name });
      const solid = style?.fillColor || style?.color || FALLBACK;
      const mapped = !!(key && TT16_STYLES?.[key]);
      return {
        key: key || '',
        solidColor: solid,
        fallback: !mapped,
        via: 'tt16Symbols.landParcelStyle'
      };
    } catch (err) {
      return { key: '', solidColor: FALLBACK, fallback: true, via: 'none', error: String(err && err.message || err) };
    }
  }, props);
}

/**
 * Chạy đo symbology tại fixture lots (z14 tô đặc).
 * @returns {object} báo cáo chi tiết
 */
async function readFeatureStateFill(page, { lat, lng }) {
  return page.evaluate(({ lat, lng }) => {
    const map = window.__maplibreProto?.map;
    if (!map) return null;
    const pt = map.project([lng, lat]);
    const layers = (map.getStyle()?.layers || [])
      .filter((l) => /plan-.*-(solid|white)$/.test(l.id))
      .map((l) => l.id);
    const feats = map.queryRenderedFeatures([pt.x, pt.y], { layers });
    const f = feats.find((x) => x.id != null || x.properties?.i != null);
    if (!f) return { fill: null, reason: 'no-feature' };
    try {
      const st = map.getFeatureState({
        source: f.source,
        sourceLayer: f.sourceLayer,
        id: f.id
      });
      return {
        fill: st?.fill || null,
        id: f.id,
        source: f.source,
        props: { l: f.properties?.l, n: f.properties?.n, s: f.properties?.s }
      };
    } catch (err) {
      return { fill: null, error: String(err && err.message || err) };
    }
  }, { lat, lng });
}

export async function runSymbologyProbe(page, root, {
  zoom = 14,
  // fill-opacity ~0.72 trên nền vệ tinh → lệch RGB; 72 cho phép hồng/vàng còn nhận.
  matchDist = 72
} = {}) {
  const fixture = loadTt16LotFixture(root);
  const fallbackHex = (fixture.fallbackColor || TT16_FALLBACK_HEX).toLowerCase();
  const rows = [];

  const bySpot = new Map();
  for (const lot of fixture.lots) {
    if (!bySpot.has(lot.spot)) bySpot.set(lot.spot, []);
    bySpot.get(lot.spot).push(lot);
  }

  for (const [spotId, lots] of bySpot) {
    const spotMeta = fixture.spots?.find((s) => s.id === spotId);
    const center = spotMeta || lots[0];
    await setView(page, { lat: center.lat, lng: center.lng, z: zoom });
    await page.waitForTimeout(900);

    for (const lot of lots) {
      await setView(page, { lat: lot.lat, lng: lot.lng, z: zoom });
      await page.waitForTimeout(400);
      const expected = await resolveExpectedOnPage(page, lot.props);
      const sample = await samplePixelColor(page, { lat: lot.lat, lng: lot.lng });
      const featureState = await readFeatureStateFill(page, { lat: lot.lat, lng: lot.lng });
      const alpha = sample?.rgba?.[3];
      const usable = !!(sample?.hex && (alpha == null || alpha >= 200));
      const sampledHex = usable ? String(sample.hex).toLowerCase() : '';
      const expectedHex = (expected?.solidColor || '').toLowerCase();
      const fsFill = (featureState?.fill || '').toLowerCase() || null;
      const matchExpected = !!(sampledHex && expectedHex && isNearColor(sampledHex, expectedHex, matchDist));
      const matchFeatureState = !!(fsFill && expectedHex && isNearColor(fsFill, expectedHex, 8));
      const isFallbackPaint = !!(sampledHex && isNearColor(sampledHex, fallbackHex, matchDist));
      const isFallbackFeatureState = !!(fsFill && isNearColor(fsFill, fallbackHex, 8));
      const unexpectedFallback = (
        (isFallbackFeatureState || isFallbackPaint)
        && !expected.fallback
        && expectedHex
        && !isNearColor(expectedHex, fallbackHex, 8)
      );

      rows.push({
        id: lot.id,
        spot: lot.spot,
        lat: lot.lat,
        lng: lot.lng,
        props: lot.props,
        expected,
        sampled: sample,
        featureState,
        usable,
        matchExpected,
        matchFeatureState,
        isFallbackPaint,
        isFallbackFeatureState,
        unexpectedFallback
      });
    }
  }

  const sampled = rows.filter((r) => r.usable && r.sampled?.hex);
  const n = sampled.length;
  const unexpectedFallbackN = sampled.filter((r) => r.unexpectedFallback).length;
  const matchN = sampled.filter((r) => r.matchExpected || r.matchFeatureState).length;
  const fallbackPaintN = sampled.filter((r) => r.isFallbackPaint || r.isFallbackFeatureState).length;
  const fsFallbackN = sampled.filter((r) => r.isFallbackFeatureState).length;

  return {
    zoom,
    fallbackColor: fallbackHex,
    matchDist,
    lotCount: fixture.lots.length,
    sampledCount: n,
    matchExpectedCount: matchN,
    matchExpectedPct: n ? Math.round((1000 * matchN) / n) / 10 : 0,
    fallbackPaintCount: fallbackPaintN,
    fallbackPaintPct: n ? Math.round((1000 * fallbackPaintN) / n) / 10 : 0,
    featureStateFallbackCount: fsFallbackN,
    featureStateFallbackPct: n ? Math.round((1000 * fsFallbackN) / n) / 10 : 0,
    unexpectedFallbackCount: unexpectedFallbackN,
    unexpectedFallbackPct: n ? Math.round((1000 * unexpectedFallbackN) / n) / 10 : 0,
    rows
  };
}
