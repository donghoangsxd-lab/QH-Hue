import { withDataVersion } from '../dataManifest.js';
import { QHPK_TILE_LAYER, QHPK_TILE_MIN_Z } from '../qhpkTiles.js';
import { TT16_PATTERN_ZOOM } from '../tt16Symbols.js';
import { ANCHOR } from './style.js';
import { PROTO_PLANS } from './plans.js';
import {
  registerTt16Images,
  solidColorExpression,
  patternImageExpression,
  hasPatternKeyFilter,
  imageIdForKey
} from './tt16Images.js';

export const PLANNING_LAYER_IDS = [];

function sourceId(slug) {
  return `plan-${slug}`;
}

function layerIds(slug) {
  return {
    solid: `plan-${slug}-solid`,
    white: `plan-${slug}-white`,
    pattern: `plan-${slug}-pattern`,
    line: `plan-${slug}-line`,
    highlight: `plan-${slug}-highlight`
  };
}

function sortKeyExpr(scaleBase) {
  // Gap: chưa có thu_tu_uu_tien trên tile → scale cấp QH + rank k (I=2,D=1,else 0).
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
  // Protocol handler nhận pmtiles://https://...
  return `pmtiles://${versioned}`;
}

/**
 * Thêm nguồn + lớp quy hoạch cho từng đồ án prototype.
 * Dưới z16: màu đặc. Từ z16: nền trắng (loại có pattern) + fill-pattern; thiếu ảnh → màu.
 */
export function addPlanningLayers(map, plans = PROTO_PLANS) {
  const { registered, missing } = registerTt16Images(map);
  const patternExpr = patternImageExpression(registered);
  const hasPat = hasPatternKeyFilter(registered);
  const colorExpr = solidColorExpression();
  PLANNING_LAYER_IDS.length = 0;

  // Vẽ đồ án lớn (bbox) trước — sort-key vẫn ưu tiên QHCT khi chồng.
  const ordered = [...plans].sort((a, b) => a.scaleBase - b.scaleBase);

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
        'fill-color': colorExpr,
        'fill-opacity': 0.72
      }
    }, before);

    // z16+: nền trắng cho loại có pattern đã đăng ký; loại khác / thiếu ảnh → màu.
    map.addLayer({
      id: ids.white,
      type: 'fill',
      source: sid,
      'source-layer': QHPK_TILE_LAYER,
      minzoom: TT16_PATTERN_ZOOM,
      layout: { 'fill-sort-key': sortKey },
      paint: {
        'fill-color': hasPat
          ? ['case', hasPat, '#ffffff', colorExpr]
          : colorExpr,
        'fill-opacity': 0.85
      }
    }, before);

    if (patternExpr) {
      map.addLayer({
        id: ids.pattern,
        type: 'fill',
        source: sid,
        'source-layer': QHPK_TILE_LAYER,
        minzoom: TT16_PATTERN_ZOOM,
        filter: hasPat,
        layout: { 'fill-sort-key': sortKey },
        paint: {
          'fill-pattern': patternExpr,
          'fill-opacity': 1
        }
      }, before);
      PLANNING_LAYER_IDS.push(ids.pattern);
    }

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

  return {
    registered: [...registered],
    missingPatterns: missing,
    imageIds: [...registered].map(imageIdForKey),
    layerIds: [...PLANNING_LAYER_IDS]
  };
}

export function planningQueryLayers() {
  return PLANNING_LAYER_IDS.filter((id) => /-(solid|white|pattern)$/.test(id));
}

export function featurePriority(feat, plans = PROTO_PLANS) {
  const src = String(feat?.source || '');
  const slug = src.replace(/^plan-/, '');
  const plan = plans.find((p) => p.slug === slug);
  const scale = plan?.scaleBase || 0;
  const k = feat?.properties?.k;
  const rank = k === 'I' ? 2 : k === 'D' ? 1 : 0;
  return scale * 10 + rank;
}
