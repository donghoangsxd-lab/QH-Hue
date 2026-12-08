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
  lotFillOpacity,
  clearSymbologyCache
} from './symbology.js';

/** Layer IDs của map chính (click/parity). Clone planMap không ghi đè. */
export const PLANNING_LAYER_IDS = [];

export const PATTERN_SOURCE_ID = null;
export const PATTERN_LAYER_ID = null;

const mapBindings = new WeakMap(); // map → { onSource, onIdle, timer, localIds }

/** Ẩn phần bi_thay_the (so sánh trước/sau: bật hide=false). */
let hideSuperseded = true;
/** slug/key → visible */
const planVisibility = new Map();

function sourceId(slug) {
  return `plan-${slug}`;
}

function layerIds(slug) {
  return {
    solid: `plan-${slug}-solid`,
    white: `plan-${slug}-white`,
    line: `plan-${slug}-line`,
    highlight: `plan-${slug}-highlight`,
    ranh: `plan-${slug}-ranh`
  };
}

function patternLayerId(slug, key) {
  return `plan-${slug}-pat-${key}`;
}

/** fill-sort-key: thu_tu_uu_tien khi có; không thì scaleBase + rank k. */
function sortKeyExpr(scaleBase) {
  return [
    'to-number',
    [
      'coalesce',
      ['get', 'thu_tu_uu_tien'],
      [
        '+',
        scaleBase * 1e6,
        ['match', ['coalesce', ['get', 'k'], ''], 'I', 2, 'D', 1, 0]
      ]
    ]
  ];
}

function baseFilter() {
  if (!hideSuperseded) return null;
  // Tile STEP 1 không có attr → coalesce false; tile STEP 2+ ẩn bi_thay_the=true.
  return ['!=', ['to-boolean', ['coalesce', ['get', 'bi_thay_the'], false]], true];
}

function applyFilter(map, layerId) {
  if (!map.getLayer(layerId)) return;
  const f = baseFilter();
  map.setFilter(layerId, f);
}

function pmtilesUrl(plan) {
  if (plan.url) return plan.url;
  const rel = `data/${plan.root}/${plan.slug}.pmtiles`;
  const abs = new URL(rel, document.baseURI).href;
  return `pmtiles://${withDataVersion(abs)}`;
}

const FS_FILL = ['coalesce', ['feature-state', 'fill'], '#94a3b8'];
const FS_HAS_PATTERN = ['==', ['feature-state', 'hp'], 1];
const FS_INK = ['coalesce', ['feature-state', 'ink'], '#0f172a'];
const FS_STROKE_ON = ['==', ['feature-state', 'st'], 1];

const ROAD_PATTERN_KEYS = new Set(['GT', 'T-GT', 'C-GTDT', 'C-GTDN']);

function isPlanOn(slug) {
  if (!planVisibility.has(slug)) return true;
  return planVisibility.get(slug) !== false;
}

function setLayersVisibility(map, slug, visible) {
  const ids = layerIds(slug);
  const vis = visible ? 'visible' : 'none';
  for (const id of Object.values(ids)) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
  }
  const style = map.getStyle();
  for (const layer of style?.layers || []) {
    if (String(layer.id).startsWith(`plan-${slug}-pat-`) && map.getLayer(layer.id)) {
      map.setLayoutProperty(layer.id, 'visibility', vis);
    }
  }
}

/**
 * Thêm nguồn + lớp quy hoạch (merged hoặc per-plan proto).
 * opts.clone: map phụ (planMap) — không đè PLANNING_LAYER_IDS của map chính.
 */
export function addPlanningLayers(map, plans = PROTO_PLANS, opts = {}) {
  const isClone = !!opts.clone;
  const { registered, missing } = registerTt16Images(map);
  const localIds = [];
  if (!isClone && !opts.append) PLANNING_LAYER_IDS.length = 0;

  const ordered = [...plans].sort((a, b) => (a.scaleBase || 0) - (b.scaleBase || 0));
  const counted = new Set();
  let lastReport = null;
  const imageSet = registered;
  const ensuredPat = new Set();
  const fillOp = lotFillOpacity();
  const trackId = (id) => {
    localIds.push(id);
    if (!isClone) PLANNING_LAYER_IDS.push(id);
  };

  const ensurePatternLayers = (slug, sid, keys, sortKey, beforeLineId, sourceLayer, minz, maxz) => {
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
      const before = map.getLayer(beforeLineId) ? beforeLineId : ANCHOR.admin;
      const layer = {
        id: lid,
        type: 'fill',
        source: sid,
        'source-layer': sourceLayer,
        minzoom: Math.max(TT16_PATTERN_ZOOM, minz || 0),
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
      };
      if (maxz) layer.maxzoom = maxz;
      const f = baseFilter();
      if (f) layer.filter = f;
      map.addLayer(layer, before);
      trackId(lid);
      ensuredPat.add(stamp);
      if (!isPlanOn(slug)) map.setLayoutProperty(lid, 'visibility', 'none');
    }
  };

  let destroyed = false;
  const runSync = () => {
    if (destroyed) return;
    // Đồng bộ visibility theo planVisibility chung (map chính + planMap)
    for (const plan of ordered) {
      if (plan.kind === 'boundary') continue;
      setLayersVisibility(map, plan.slug, isPlanOn(plan.slug));
    }
    const activePlans = ordered.filter((p) => isPlanOn(p.slug));
    const { stats, patternKeys } = syncFeatureSymbology(map, {
      plans: activePlans,
      images: imageSet,
      counted
    });
    if (stats.total > 0) {
      lastReport = symbologyStatsReport(stats);
      if (!isClone) window.__maplibreSymbology = lastReport;
    }
    if (patternKeys?.size && map.getZoom() >= TT16_PATTERN_ZOOM - 0.05) {
      for (const plan of ordered) {
        if (plan.kind === 'boundary') continue;
        const sid = sourceId(plan.slug);
        if (!map.getSource(sid)) continue;
        ensurePatternLayers(
          plan.slug,
          sid,
          patternKeys,
          sortKeyExpr(plan.scaleBase || 0),
          layerIds(plan.slug).line,
          plan.sourceLayer || QHPK_TILE_LAYER,
          plan.minzoom,
          plan.maxzoom
        );
      }
    }
    // Viewport stats chỉ khi parity/probe yêu cầu — tránh queryRenderedFeatures mỗi idle
    if (!isClone && window.__maplibreNeedViewportStats) {
      try {
        const layers = PLANNING_LAYER_IDS.filter((id) => /-(solid|white)$/.test(id));
        window.__maplibreViewportSymbology = viewportSymbologyStats(map, layers, imageSet);
      } catch { /* */ }
    }
  };

  for (const plan of ordered) {
    const sid = sourceId(plan.slug);
    const ids = layerIds(plan.slug);
    if (map.getSource(sid)) continue;

    const promoteId = plan.promoteId || (plan.merged ? 'id' : 'i');
    const sourceLayer = plan.sourceLayer || QHPK_TILE_LAYER;
    const minz = plan.minzoom ?? QHPK_TILE_MIN_Z;
    const maxz = plan.maxzoom ?? 16;

    map.addSource(sid, {
      type: 'vector',
      url: pmtilesUrl(plan),
      promoteId,
      minzoom: minz,
      maxzoom: Math.min(maxz, 16)
    });

    const before = map.getLayer(ANCHOR.admin) ? ANCHOR.admin : undefined;
    const sortKey = sortKeyExpr(plan.scaleBase || 0);
    const filter = baseFilter();

    if (plan.kind === 'boundary' || plan.level === 'ranh') {
      map.addLayer({
        id: ids.ranh,
        type: 'line',
        source: sid,
        'source-layer': sourceLayer,
        minzoom: minz,
        maxzoom: maxz,
        paint: {
          'line-color': '#f59e0b',
          'line-width': [
            'interpolate', ['linear'], ['zoom'],
            9, 1,
            14, 2.5,
            16, 3
          ],
          'line-opacity': 0.9
        }
      }, before);
      trackId(ids.ranh);
      continue;
    }

    const solid = {
      id: ids.solid,
      type: 'fill',
      source: sid,
      'source-layer': sourceLayer,
      minzoom: minz,
      maxzoom: Math.min(TT16_PATTERN_ZOOM, maxz),
      layout: { 'fill-sort-key': sortKey },
      paint: {
        'fill-color': FS_FILL,
        'fill-opacity': fillOp
      }
    };
    if (filter) solid.filter = filter;
    map.addLayer(solid, before);

    const white = {
      id: ids.white,
      type: 'fill',
      source: sid,
      'source-layer': sourceLayer,
      minzoom: Math.max(TT16_PATTERN_ZOOM, minz),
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
    };
    if (maxz > TT16_PATTERN_ZOOM) white.maxzoom = maxz;
    if (filter) white.filter = filter;
    map.addLayer(white, before);

    const line = {
      id: ids.line,
      type: 'line',
      source: sid,
      'source-layer': sourceLayer,
      minzoom: Math.max(13, minz),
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
    };
    if (filter) line.filter = filter;
    map.addLayer(line, before);

    map.addLayer({
      id: ids.highlight,
      type: 'line',
      source: sid,
      'source-layer': sourceLayer,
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

    trackId(ids.solid);
    trackId(ids.white);
    trackId(ids.line);
    trackId(ids.highlight);
    if (!isPlanOn(plan.slug)) setLayersVisibility(map, plan.slug, false);
  }

  let syncTimer = 0;
  const scheduleSync = () => {
    if (destroyed || syncTimer) return;
    syncTimer = setTimeout(() => {
      syncTimer = 0;
      runSync();
    }, 400);
  };

  const onSource = (e) => {
    if (!e.isSourceLoaded) return;
    const sid = String(e.sourceId || '');
    if (!sid.startsWith('plan-')) return;
    scheduleSync();
  };
  const onIdle = () => scheduleSync();
  map.on('sourcedata', onSource);
  map.on('idle', onIdle);
  mapBindings.set(map, { onSource, onIdle, getTimer: () => syncTimer });
  queueMicrotask(runSync);

  const api = {
    registered: [...registered],
    missingPatterns: missing,
    imageIds: [...registered].map(imageIdForKey),
    layerIds: [...localIds],
    plans: ordered,
    getSymbologyReport: () => lastReport,
    resync: runSync,
    setOpacity(op) {
      for (const id of localIds) {
        if (!map.getLayer(id)) continue;
        if (/-(solid|white)$/.test(id)) {
          try { map.setPaintProperty(id, 'fill-opacity', op); } catch { /* */ }
        }
      }
      runSync();
    },
    setPlanVisible(slug, visible) {
      planVisibility.set(slug, !!visible);
      setLayersVisibility(map, slug, !!visible);
      // Đồng bộ visibility trên mọi map đã gắn (chính + planMap)
      runSync();
    },
    setHideSuperseded(hide) {
      hideSuperseded = !!hide;
      for (const id of localIds) applyFilter(map, id);
      runSync();
    },
    getHideSuperseded: () => hideSuperseded,
    isPlanVisible: isPlanOn,
    cloneTo(otherMap) {
      return addPlanningLayers(otherMap, ordered, { clone: true });
    },
    destroy() {
      destroyed = true;
      if (syncTimer) {
        clearTimeout(syncTimer);
        syncTimer = 0;
      }
      try {
        map.off('sourcedata', onSource);
        map.off('idle', onIdle);
      } catch { /* */ }
      clearSymbologyCache(map);
      counted.clear();
      mapBindings.delete(map);
    }
  };
  return api;
}

export function planningQueryLayers() {
  return PLANNING_LAYER_IDS.filter((id) =>
    /-(solid|white)$/.test(id) || /-pat-/.test(id)
  );
}

export function featurePriority(feat, plans = PROTO_PLANS) {
  const props = feat?.properties || {};
  if (props.thu_tu_uu_tien != null && Number.isFinite(Number(props.thu_tu_uu_tien))) {
    return Number(props.thu_tu_uu_tien);
  }
  const src = String(feat?.source || '');
  const slug = src.replace(/^plan-/, '');
  const plan = plans.find((p) => p.slug === slug);
  const scale = plan?.scaleBase || 0;
  const k = props.k;
  const rank = k === 'I' ? 2 : k === 'D' ? 1 : 0;
  const patBonus = /-pat-/.test(String(feat?.layer?.id || feat?.layer || '')) ? 1 : 0;
  return scale * 10 + rank + patBonus;
}

export function setAllPlansVisible(map, paintInfo, visible) {
  const plans = paintInfo?.plans || [];
  for (const p of plans) {
    if (p.kind === 'boundary') continue;
    paintInfo.setPlanVisible?.(p.slug, visible);
  }
}
