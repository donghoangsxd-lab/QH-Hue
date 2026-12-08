import { withDataVersion } from '../dataManifest.js';
import { QHPK_TILE_LAYER, QHPK_TILE_MIN_Z } from '../qhpkTiles.js';
import { TT16_PATTERN_ZOOM } from '../tt16Symbols.js';
import { ANCHOR } from './style.js';
import { PROTO_PLANS } from './plans.js';
import { registerTt16Images, imageIdForKey } from './tt16Images.js';
import {
  syncFeatureSymbology,
  symbologyStatsReport,
  viewportSymbologyStats,
  lotFillOpacity
} from './symbology.js';

export const PLANNING_LAYER_IDS = [];

// Không còn GeoJSON pattern (cắt mép tile). Pattern = lớp vector, fill-pattern hằng + FS opacity.
export const PATTERN_SOURCE_ID = null;
export const PATTERN_LAYER_ID = null;

function sourceId(slug) {
  return `plan-${slug}`;
}

function layerIds(slug) {
  return {
    solid: `plan-${slug}-solid`,
    white: `plan-${slug}-white`,
    line: `plan-${slug}-line`,
    highlight: `plan-${slug}-highlight`
  };
}

function patternLayerId(slug, key) {
  return `plan-${slug}-pat-${key}`;
}

function sortKeyExpr(scaleBase) {
  return [
    '+',
    scaleBase,
    ['match', ['coalesce', ['get', 'k'], ''], 'I', 2, 'D', 1, 0]
  ];
}

function pmtilesUrl(plan) {
  const rel = `data/${plan.root}/${plan.slug}.pmtiles`;
  const abs = new URL(rel, document.baseURI).href;
  const versioned = withDataVersion(abs);
  return `pmtiles://${versioned}`;
}

const FS_FILL = ['coalesce', ['feature-state', 'fill'], '#94a3b8'];
const FS_HAS_PATTERN = ['==', ['feature-state', 'hp'], 1];
const FS_INK = ['coalesce', ['feature-state', 'ink'], '#0f172a'];
const FS_STROKE_ON = ['==', ['feature-state', 'st'], 1];

/**
 * Thêm nguồn + lớp quy hoạch.
 * z&lt;16: tô đặc. z≥16: nền trắng + pattern (lớp hằng / khóa) trên geometry vector đầy đủ.
 * Giao thông: không pattern, không viền (roadLotStyle).
 */
export function addPlanningLayers(map, plans = PROTO_PLANS) {
  const { registered, missing } = registerTt16Images(map);
  PLANNING_LAYER_IDS.length = 0;

  const ordered = [...plans].sort((a, b) => a.scaleBase - b.scaleBase);
  const counted = new Set();
  let lastReport = null;
  const imageSet = registered;
  const ensuredPat = new Set();
  const fillOp = lotFillOpacity();

  // Không bao giờ gắn fill-pattern cho khóa giao thông (kể cả nếu sync lệch).
  const ROAD_PATTERN_KEYS = new Set(['GT', 'T-GT', 'C-GTDT', 'C-GTDN']);

  const ensurePatternLayers = (slug, sid, keys, sortKey, beforeLineId) => {
    for (const key of keys) {
      if (ROAD_PATTERN_KEYS.has(key)) continue;
      const stamp = `${sid}:${key}`;
      if (ensuredPat.has(stamp)) continue;
      if (!imageSet.has(key) || !map.hasImage(imageIdForKey(key))) continue;
      const lid = patternLayerId(slug, key);
      if (map.getLayer(lid)) {
        ensuredPat.add(stamp);
        continue;
      }
      // fill-pattern HẰNG — MapLibre cấm feature-state trên fill-pattern.
      // Opacity theo FS sk; geometry vector (không clip GeoJSON). Chèn dưới line.
      const before = map.getLayer(beforeLineId) ? beforeLineId : ANCHOR.admin;
      map.addLayer({
        id: lid,
        type: 'fill',
        source: sid,
        'source-layer': QHPK_TILE_LAYER,
        minzoom: TT16_PATTERN_ZOOM,
        layout: { 'fill-sort-key': sortKey },
        paint: {
          'fill-pattern': imageIdForKey(key),
          'fill-opacity': [
            'case',
            ['==', ['coalesce', ['feature-state', 'sk'], ''], key],
            1,
            0
          ]
        }
      }, before);
      PLANNING_LAYER_IDS.push(lid);
      ensuredPat.add(stamp);
    }
  };

  const runSync = () => {
    const { stats, patternKeys } = syncFeatureSymbology(map, {
      plans: ordered,
      images: imageSet,
      counted
    });
    if (stats.total > 0) {
      lastReport = symbologyStatsReport(stats);
      window.__maplibreSymbology = lastReport;
    }
    if (patternKeys?.size && map.getZoom() >= TT16_PATTERN_ZOOM - 0.05) {
      for (const plan of ordered) {
        const sid = sourceId(plan.slug);
        if (!map.getSource(sid)) continue;
        ensurePatternLayers(
          plan.slug,
          sid,
          patternKeys,
          sortKeyExpr(plan.scaleBase),
          layerIds(plan.slug).line
        );
      }
    }
    try {
      const layers = PLANNING_LAYER_IDS.filter((id) => /-(solid|white)$/.test(id));
      window.__maplibreViewportSymbology = viewportSymbologyStats(map, layers, imageSet);
    } catch { /* */ }
  };

  for (const plan of ordered) {
    const sid = sourceId(plan.slug);
    const ids = layerIds(plan.slug);
    if (map.getSource(sid)) continue;

    map.addSource(sid, {
      type: 'vector',
      url: pmtilesUrl(plan),
      promoteId: 'i',
      minzoom: QHPK_TILE_MIN_Z,
      maxzoom: 16
    });

    const before = ANCHOR.admin;
    const sortKey = sortKeyExpr(plan.scaleBase);

    map.addLayer({
      id: ids.solid,
      type: 'fill',
      source: sid,
      'source-layer': QHPK_TILE_LAYER,
      maxzoom: TT16_PATTERN_ZOOM,
      layout: { 'fill-sort-key': sortKey },
      paint: {
        'fill-color': FS_FILL,
        'fill-opacity': fillOp
      }
    }, before);

    map.addLayer({
      id: ids.white,
      type: 'fill',
      source: sid,
      'source-layer': QHPK_TILE_LAYER,
      minzoom: TT16_PATTERN_ZOOM,
      layout: { 'fill-sort-key': sortKey },
      paint: {
        'fill-color': [
          'case',
          FS_HAS_PATTERN,
          '#ffffff',
          FS_FILL
        ],
        'fill-opacity': fillOp
      }
    }, before);

    // Pattern layers inserted later (before admin) above white — same before anchor stacks correctly
    // if added after white: last-added sits on top among same-before siblings? In MapLibre,
    // addLayer(id, beforeId) inserts immediately below beforeId. So later adds sit above earlier.
    // Order: solid, white, then pats (on top of white), then line, highlight.

    map.addLayer({
      id: ids.line,
      type: 'line',
      source: sid,
      'source-layer': QHPK_TILE_LAYER,
      minzoom: 13,
      layout: { 'line-sort-key': sortKey },
      paint: {
        'line-color': FS_INK,
        'line-opacity': [
          'case',
          FS_STROKE_ON,
          0.95,
          0
        ],
        'line-width': [
          'interpolate', ['linear'], ['zoom'],
          13, 0.5,
          TT16_PATTERN_ZOOM - 0.01, 0.5,
          TT16_PATTERN_ZOOM, 2,
          18, 2
        ]
      }
    }, before);

    map.addLayer({
      id: ids.highlight,
      type: 'line',
      source: sid,
      'source-layer': QHPK_TILE_LAYER,
      paint: {
        'line-color': '#38bdf8',
        'line-width': 3,
        'line-opacity': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          1,
          0
        ]
      }
    }, before);

    PLANNING_LAYER_IDS.push(ids.solid, ids.white, ids.line, ids.highlight);
  }

  // Pre-warm pattern layers for all registered keys on first plan set — avoids flash.
  // Limit: only when zoom will need them; still lazy via runSync is enough.

  map.on('sourcedata', (e) => {
    if (!e.isSourceLoaded) return;
    const sid = String(e.sourceId || '');
    if (!sid.startsWith('plan-')) return;
    runSync();
  });
  map.on('idle', runSync);
  queueMicrotask(runSync);

  return {
    registered: [...registered],
    missingPatterns: missing,
    imageIds: [...registered].map(imageIdForKey),
    layerIds: [...PLANNING_LAYER_IDS],
    getSymbologyReport: () => lastReport,
    resync: runSync
  };
}

export function planningQueryLayers() {
  return PLANNING_LAYER_IDS.filter((id) =>
    /-(solid|white)$/.test(id) || /-pat-/.test(id)
  );
}

export function featurePriority(feat, plans = PROTO_PLANS) {
  const src = String(feat?.source || '');
  const slug = src.replace(/^plan-/, '');
  const plan = plans.find((p) => p.slug === slug);
  const scale = plan?.scaleBase || 0;
  const k = feat?.properties?.k;
  const rank = k === 'I' ? 2 : k === 'D' ? 1 : 0;
  const patBonus = /-pat-/.test(String(feat?.layer?.id || feat?.layer || '')) ? 1 : 0;
  return scale * 10 + rank + patBonus;
}
