import { withDataVersion } from '../dataManifest.js';
import { QHPK_TILE_LAYER, QHPK_TILE_MIN_Z } from '../qhpkTiles.js';
import { TT16_PATTERN_ZOOM } from '../tt16Symbols.js';
import { ANCHOR } from './style.js';
import { PROTO_PLANS } from './plans.js';
import { registerTt16Images, EMPTY_PATTERN_ID, imageIdForKey } from './tt16Images.js';
import {
  syncFeatureSymbology,
  collectPatternFeatures,
  symbologyStatsReport,
  viewportSymbologyStats
} from './symbology.js';

export const PLANNING_LAYER_IDS = [];
export const PATTERN_SOURCE_ID = 'plan-tt16-patterns';
export const PATTERN_LAYER_ID = 'plan-tt16-patterns-fill';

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

/** Màu từ feature-state (fill-color hỗ trợ FS; fill-pattern thì không). */
const FS_FILL = ['coalesce', ['feature-state', 'fill'], '#94a3b8'];
const FS_HAS_PATTERN = ['==', ['feature-state', 'hp'], 1];

/** match trên thuộc tính GeoJSON `sk` (precomputed landPatternKey). */
function buildPatternMatchGet(registered) {
  const expr = ['match', ['coalesce', ['get', 'sk'], '']];
  for (const key of registered) {
    expr.push(key, imageIdForKey(key));
  }
  expr.push(EMPTY_PATTERN_ID);
  return expr;
}

/**
 * Thêm nguồn + lớp quy hoạch.
 * z&lt;16: tô đặc TT16 (feature-state fill).
 * z≥16: nền trắng (FS) + fill-pattern từ GeoJSON `sk` (MapLibre không cho feature-state trên fill-pattern).
 */
export function addPlanningLayers(map, plans = PROTO_PLANS) {
  const { registered, missing } = registerTt16Images(map);
  PLANNING_LAYER_IDS.length = 0;
  const patternMatchGet = buildPatternMatchGet(registered);

  const ordered = [...plans].sort((a, b) => a.scaleBase - b.scaleBase);
  const counted = new Set();
  let lastReport = null;
  let imageSet = registered;
  let patternSig = '';

  if (!map.getSource(PATTERN_SOURCE_ID)) {
    map.addSource(PATTERN_SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });
  }

  const runSync = () => {
    const { stats } = syncFeatureSymbology(map, {
      plans: ordered,
      images: imageSet,
      counted
    });
    if (stats.total > 0) {
      lastReport = symbologyStatsReport(stats);
      window.__maplibreSymbology = lastReport;
    }

    // Hoa văn: GeoJSON + ['get','sk'] — fill-pattern không đọc được feature-state.
    if (map.getZoom() >= TT16_PATTERN_ZOOM - 0.05) {
      const feats = collectPatternFeatures(map, { plans: ordered, images: imageSet });
      const sig = `${feats.length}:${feats[0]?.properties?.sk || ''}:${feats[feats.length - 1]?.properties?.i || ''}`;
      if (sig !== patternSig) {
        patternSig = sig;
        const src = map.getSource(PATTERN_SOURCE_ID);
        if (src) src.setData({ type: 'FeatureCollection', features: feats });
      }
    } else if (patternSig !== 'empty') {
      patternSig = 'empty';
      map.getSource(PATTERN_SOURCE_ID)?.setData({ type: 'FeatureCollection', features: [] });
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
        'fill-opacity': 0.72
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
        'fill-opacity': 0.85
      }
    }, before);

    map.addLayer({
      id: ids.line,
      type: 'line',
      source: sid,
      'source-layer': QHPK_TILE_LAYER,
      minzoom: 13,
      layout: { 'line-sort-key': sortKey },
      paint: {
        'line-color': '#0f172a',
        'line-opacity': 0.35,
        'line-width': [
          'interpolate', ['linear'], ['zoom'],
          13, 0.2,
          17, 0.8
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

  // Một lớp pattern chung (trên mọi white fill), match theo sk đã resolve.
  if (!map.getLayer(PATTERN_LAYER_ID)) {
    map.addLayer({
      id: PATTERN_LAYER_ID,
      type: 'fill',
      source: PATTERN_SOURCE_ID,
      minzoom: TT16_PATTERN_ZOOM,
      layout: {
        'fill-sort-key': ['coalesce', ['get', 'sort'], 0]
      },
      paint: {
        'fill-pattern': patternMatchGet,
        'fill-opacity': 1
      }
    }, ANCHOR.admin);
  }
  PLANNING_LAYER_IDS.push(PATTERN_LAYER_ID);

  map.on('sourcedata', (e) => {
    if (!e.isSourceLoaded) return;
    const sid = String(e.sourceId || '');
    if (!sid.startsWith('plan-') || sid === PATTERN_SOURCE_ID) return;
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
    /-(solid|white)$/.test(id) || id === PATTERN_LAYER_ID
  );
}

export function featurePriority(feat, plans = PROTO_PLANS) {
  const src = String(feat?.source || '');
  if (src === PATTERN_SOURCE_ID) {
    const slug = String(feat?.properties?.s || '');
    const plan = plans.find((p) => p.slug === slug);
    const scale = plan?.scaleBase || Number(feat?.properties?.sort) || 0;
    const k = feat?.properties?.k;
    const rank = k === 'I' ? 2 : k === 'D' ? 1 : 0;
    return scale * 10 + rank + 1; // ưu tiên lớp pattern (đang xem cận)
  }
  const slug = src.replace(/^plan-/, '');
  const plan = plans.find((p) => p.slug === slug);
  const scale = plan?.scaleBase || 0;
  const k = feat?.properties?.k;
  const rank = k === 'I' ? 2 : k === 'D' ? 1 : 0;
  return scale * 10 + rank;
}
