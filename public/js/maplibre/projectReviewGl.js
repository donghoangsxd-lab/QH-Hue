/**
 * Thẩm định DXF HT/QH trên MapLibre — parity projectReview.drawPhase / applyFocus / flashLot.
 * Focus/flash qua feature-state + source props — không clone geometry từ queryRenderedFeatures.
 */
import {
  isMapLibreEngine,
  mapGl,
  planMapGl,
  ensureFillLineCircle,
  ensureGeoJsonSource,
  setSourceData,
  fitBoundsGl,
  bboxFromFeatures,
  showTip,
  hideTip,
  EMPTY_FC
} from './cadDxfShared.js';
import { ANCHOR } from './style.js';
import { TT16_PATTERN_ZOOM, landPatternKey } from '../tt16Symbols.js';
import { bindMapLibreGesture } from './gesture.js';
import { isMapClickLocked } from './sketchSession.js';

const SRC = {
  HT: 'review-dxf-ht',
  QH: 'review-dxf-qh'
};
const LAYERS = {
  HT: { fill: 'review-dxf-ht-fill', line: 'review-dxf-ht-line', circle: 'review-dxf-ht-circle', pat: 'review-dxf-ht-pat', buf: 'review-dxf-ht-buf' },
  QH: { fill: 'review-dxf-qh-fill', line: 'review-dxf-qh-line', circle: 'review-dxf-qh-circle', pat: 'review-dxf-qh-pat', buf: 'review-dxf-qh-buf' }
};
const HEAT = { HT: 'review-heat-ht', QH: 'review-heat-qh' };

let handlers = null;
let gesture = null;
let wiredMaps = new WeakSet();
let focusKey = '';
let flashTimer = null;

function targetMap(phase, compareOn) {
  if (phase === 'QH' && compareOn) {
    return planMapGl() || mapGl();
  }
  return mapGl();
}

function ensurePhase(map, phase) {
  const sid = SRC[phase];
  const L = LAYERS[phase];
  ensureFillLineCircle(map, {
    sourceId: sid,
    fillId: L.fill,
    lineId: L.line,
    circleId: L.circle,
    beforeId: ANCHOR.tools,
    fillPaint: {
      'fill-color': [
        'case',
        ['boolean', ['feature-state', 'flash'], false], '#ff1f1f',
        ['boolean', ['feature-state', 'focus'], false], '#facc15',
        ['coalesce', ['get', 'fill'], '#94a3b8']
      ],
      'fill-opacity': [
        'case',
        ['boolean', ['feature-state', 'flash'], false], 0.15,
        ['boolean', ['feature-state', 'focus'], false], 0.5,
        ['coalesce', ['get', 'fillOpacity'], 0.35]
      ]
    },
    linePaint: {
      'line-color': [
        'case',
        ['boolean', ['feature-state', 'flash'], false], '#ff1f1f',
        ['boolean', ['feature-state', 'focus'], false], '#facc15',
        ['coalesce', ['get', 'stroke'], '#1f2937']
      ],
      'line-width': [
        'case',
        ['boolean', ['feature-state', 'flash'], false], 3.5,
        ['boolean', ['feature-state', 'focus'], false], 3.5,
        ['coalesce', ['get', 'strokeWidth'], 1.5]
      ]
    }
  });
  if (!map.getLayer(L.pat)) {
    map.addLayer({
      id: L.pat,
      type: 'fill',
      source: sid,
      minzoom: TT16_PATTERN_ZOOM,
      filter: [
        'all',
        ['has', 'pattern'],
        ['!=', ['get', 'pattern'], ''],
        ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]]
      ],
      paint: {
        'fill-pattern': ['concat', 'tt16-', ['get', 'pattern']],
        'fill-opacity': ['coalesce', ['get', 'patternOpacity'], 1]
      }
    }, ANCHOR.tools);
  }
  if (!map.getLayer(L.buf)) {
    map.addLayer({
      id: L.buf,
      type: 'fill',
      source: sid,
      filter: ['==', ['get', 'kind'], 'buffer'],
      paint: {
        'fill-color': ['coalesce', ['get', 'fill'], '#38bdf8'],
        'fill-opacity': 0.05
      }
    }, ANCHOR.tools);
  }
}

function wire(map) {
  if (!map || wiredMaps.has(map)) return;
  wiredMaps.add(map);
  gesture = gesture || bindMapLibreGesture(map);
  map.on('click', (e) => onClick(map, e));
  map.on('mousemove', (e) => onMove(map, e));
  map.on('mouseleave', hideTip);
}

function queryLayers(map) {
  return Object.values(LAYERS)
    .flatMap((L) => [L.fill, L.circle])
    .filter((id) => map.getLayer(id));
}

function onClick(map, e) {
  if (isMapClickLocked()) return;
  if (!handlers || gesture?.isDragClick?.()) return;
  const layers = queryLayers(map);
  if (!layers.length) return;
  const hits = map.queryRenderedFeatures(e.point, { layers });
  const ft = hits?.find((f) => f.properties?.kind === 'lot' || f.properties?.kind === 'pin');
  if (!ft) return;
  const props = ft.properties || {};
  // Chỉ truyền id/meta — không dùng geometry query để vẽ highlight.
  handlers.onLotClick?.(props, e);
}

let reviewTipOn = false;

function onMove(map, e) {
  const layers = queryLayers(map);
  if (!layers.length) return;
  const hits = map.queryRenderedFeatures(e.point, { layers });
  const tip = hits?.find((f) => f.properties?.tip)?.properties?.tip;
  // Không có lô thẩm định: không xoá tip ranh ĐCCB / lớp khác đang hiện.
  if (tip) {
    reviewTipOn = true;
    showTip(tip, e.point);
    map.getCanvas().style.cursor = 'pointer';
  } else if (reviewTipOn) {
    reviewTipOn = false;
    hideTip();
    map.getCanvas().style.cursor = '';
  }
}

function clearFeatureStates(map, phase) {
  const src = map.getSource(SRC[phase]);
  if (!src || typeof src._data === 'undefined') return;
  const data = src._data;
  const feats = data?.features || [];
  for (const f of feats) {
    if (f.id == null) continue;
    try {
      map.setFeatureState({ source: SRC[phase], id: f.id }, { focus: false, flash: false });
    } catch { /* */ }
  }
}

function applyStates(map, phase, focusIds, flashId) {
  clearFeatureStates(map, phase);
  for (const id of focusIds || []) {
    try { map.setFeatureState({ source: SRC[phase], id }, { focus: true }); } catch { /* */ }
  }
  if (flashId != null) {
    try { map.setFeatureState({ source: SRC[phase], id: flashId }, { flash: true, focus: true }); } catch { /* */ }
  }
}

/**
 * @param {'HT'|'QH'} phase
 * @param {object} opts
 */
export function drawReviewPhaseGl(phase, opts) {
  if (!isMapLibreEngine()) return false;
  const compareOn = !!opts.compareOn;
  const map = targetMap(phase, compareOn);
  if (!map || !opts.show) {
    clearReviewPhaseGl(phase);
    return false;
  }
  ensurePhase(map, phase);
  wire(map);
  handlers = opts.handlers || handlers;

  const features = [];
  const detailed = map.getZoom() >= TT16_PATTERN_ZOOM;
  (opts.lots || []).forEach((lot, i) => {
    if (lot.phase !== phase || lot.landKey === 'skip') return;
    if (opts.tileFilter && !opts.tileFilter(lot)) return;
    const geom = opts.geometryOf(lot);
    if (!geom) return;
    const style = opts.styleOf(lot, detailed) || {};
    const fid = lot.id || `lot-${phase}-${i}`;
    const patternKey = style.patternKey
      || landPatternKey(lot.layer, lot.name)
      || '';
    features.push({
      type: 'Feature',
      id: fid,
      properties: {
        kind: 'lot',
        lotId: String(lot.id || ''),
        landKey: String(lot.landKey || ''),
        layer: String(lot.layer || ''),
        ask: !!lot.ask,
        role: String(lot.role || ''),
        phase,
        tip: opts.tipOf?.(lot) || '',
        fill: style.fillColor || style.color || '#94a3b8',
        fillOpacity: style.fillOpacity != null ? style.fillOpacity : 0.45,
        stroke: style.color || '#1f2937',
        strokeWidth: style.weight != null ? style.weight : 1.5,
        dash: style.dashArray ? 'pending' : '',
        pattern: detailed && patternKey ? patternKey : '',
        patternOpacity: style.hatchOpacity != null ? style.hatchOpacity : 1,
        focusMatch: opts.focusMatch?.(lot) ? 1 : 0
      },
      geometry: geom
    });
    if (lot.role === 'score' && !lot.touchMember && opts.groupShown?.(lot.type)) {
      const pin = opts.pinOf(lot);
      const color = opts.bufferColor?.(lot.type) || '#38bdf8';
      if (Number.isFinite(pin?.lat) && Number.isFinite(pin?.lng)) {
        features.push({
          type: 'Feature',
          id: `pin-${fid}`,
          properties: {
            kind: 'pin',
            lotId: String(lot.id || ''),
            phase,
            fill: color,
            fillOpacity: 1,
            stroke: '#fff',
            strokeWidth: 1.5,
            radius: 4.5,
            tip: opts.tipOf?.(lot) || ''
          },
          geometry: { type: 'Point', coordinates: [pin.lng, pin.lat] }
        });
        if (lot.radius > 0 && opts.ringOn?.(lot) && typeof turf !== 'undefined') {
          try {
            const buf = turf.buffer(turf.point([pin.lng, pin.lat]), lot.radius, { units: 'meters' });
            if (buf?.geometry) {
              features.push({
                type: 'Feature',
                id: `buf-${fid}`,
                properties: {
                  kind: 'buffer',
                  fill: color,
                  fillOpacity: 0.05,
                  stroke: color,
                  strokeWidth: 1.2,
                  dash: 'pending'
                },
                geometry: buf.geometry
              });
            }
          } catch { /* */ }
        }
      }
    }
  });

  setSourceData(map, SRC[phase], { type: 'FeatureCollection', features });
  const focusIds = features.filter((f) => f.properties.focusMatch).map((f) => f.id);
  applyStates(map, phase, focusIds, null);
  opts.onDrawn?.(phase, features.length > 0, map);
  return true;
}

export function clearReviewPhaseGl(phase) {
  const maps = [mapGl(), planMapGl()].filter(Boolean);
  for (const map of maps) {
    setSourceData(map, SRC[phase], EMPTY_FC);
  }
  hideTip();
}

export function clearReviewAllGl() {
  clearReviewPhaseGl('HT');
  clearReviewPhaseGl('QH');
  clearReviewHeatGl('HT');
  clearReviewHeatGl('QH');
  if (flashTimer) { clearTimeout(flashTimer); flashTimer = null; }
}

export function setReviewFocusGl(matchFn, opts = {}) {
  focusKey = opts.key || focusKey;
  const maps = [mapGl(), planMapGl()].filter(Boolean);
  const boundsFeats = [];
  for (const phase of ['HT', 'QH']) {
    for (const map of maps) {
      const src = map.getSource?.(SRC[phase]);
      if (!src) continue;
      const data = src._data;
      const ids = [];
      for (const f of data?.features || []) {
        if (f.properties?.kind !== 'lot') continue;
        const lot = opts.lotById?.(f.properties.lotId);
        if (lot && matchFn(lot)) {
          ids.push(f.id);
          boundsFeats.push(f);
        }
      }
      applyStates(map, phase, ids, null);
    }
  }
  if (opts.fit) {
    const b = bboxFromFeatures(boundsFeats);
    const map = mapGl();
    if (b && map) fitBoundsGl(map, b, { maxZoom: 17, pad: 24 });
  }
}

export function flashReviewLotGl(lotId, phase) {
  if (flashTimer) clearTimeout(flashTimer);
  const map = targetMap(phase || 'QH', false);
  if (!map || lotId == null) return;
  try {
    map.setFeatureState({ source: SRC[phase || 'QH'], id: lotId }, { flash: true, focus: true });
  } catch { /* */ }
  flashTimer = setTimeout(() => {
    try {
      map.setFeatureState({ source: SRC[phase || 'QH'], id: lotId }, { flash: false });
    } catch { /* */ }
    flashTimer = null;
  }, 4500);
}

export function fitReviewBoundsGl(bbox, maxZoom = 18) {
  const map = mapGl();
  if (!map || !bbox) return;
  fitBoundsGl(map, bbox, { maxZoom, pad: 24 });
}

export function setReviewHeatGl(phase, url, opacity = 0.3, compareOn = false) {
  if (!isMapLibreEngine()) return false;
  const map = targetMap(phase, compareOn);
  if (!map) return false;
  const sid = HEAT[phase];
  const lid = `${sid}-raster`;
  if (!url) {
    clearReviewHeatGl(phase);
    return true;
  }
  if (map.getSource(sid)) {
    try { map.removeLayer(lid); } catch { /* */ }
    try { map.removeSource(sid); } catch { /* */ }
  }
  map.addSource(sid, {
    type: 'raster',
    tiles: [url],
    tileSize: 256
  });
  if (!map.getLayer(lid)) {
    map.addLayer({
      id: lid,
      type: 'raster',
      source: sid,
      paint: { 'raster-opacity': opacity }
    }, ANCHOR.tools);
  }
  return true;
}

export function clearReviewHeatGl(phase) {
  const maps = [mapGl(), planMapGl()].filter(Boolean);
  const sid = HEAT[phase];
  const lid = `${sid}-raster`;
  for (const map of maps) {
    try { if (map.getLayer(lid)) map.removeLayer(lid); } catch { /* */ }
    try { if (map.getSource(sid)) map.removeSource(sid); } catch { /* */ }
  }
}

export { isMapLibreEngine, SRC as REVIEW_SRC, LAYERS as REVIEW_LAYERS };
