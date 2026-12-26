/**
 * Preview CAD Batch (Đề xuất) trên MapLibre — parity cadImportUi.drawPreview / markReview.
 */
import {
  isMapLibreEngine,
  mapGl,
  ensureFillLineCircle,
  setSourceData,
  fitBoundsGl,
  bboxFromFeatures,
  pointAround,
  showTip,
  hideTip,
  EMPTY_FC
} from './cadDxfShared.js';
import { ANCHOR } from './style.js';
import { bindMapLibreGesture } from './gesture.js';
import { isMapClickLocked } from './sketchSession.js';

const SRC = 'cad-preview';
const SRC_MARK = 'cad-review-mark';
const FILL = 'cad-preview-fill';
const LINE = 'cad-preview-line';
const CIRCLE = 'cad-preview-circle';
const MARK_LINE = 'cad-review-mark-line';
const MARK_CIRCLE = 'cad-review-mark-circle';

let wired = false;
let handlers = null;
let gesture = null;

function ensure(map) {
  ensureFillLineCircle(map, {
    sourceId: SRC,
    fillId: FILL,
    lineId: LINE,
    circleId: CIRCLE,
    beforeId: ANCHOR.tools
  });
  ensureFillLineCircle(map, {
    sourceId: SRC_MARK,
    fillId: null,
    lineId: MARK_LINE,
    circleId: MARK_CIRCLE,
    beforeId: ANCHOR.tools,
    linePaint: {
      'line-color': '#ef4444',
      'line-width': 4,
      'line-opacity': 1
    },
    circlePaint: {
      'circle-radius': 14,
      'circle-color': 'transparent',
      'circle-stroke-width': 3,
      'circle-stroke-color': '#ef4444'
    }
  });
  const markLine = map.getLayer(MARK_LINE);
  if (markLine) {
    try {
      map.setPaintProperty(MARK_LINE, 'line-dasharray', ['literal', [2, 1.2]]);
    } catch { /* */ }
  }
}

function wire(map) {
  if (wired || !map) return;
  wired = true;
  gesture = bindMapLibreGesture(map);
  map.on('click', onClick);
  map.on('mousemove', onMove);
  map.on('mouseleave', hideTip);
}

function onClick(e) {
  if (isMapClickLocked()) return;
  if (!handlers || gesture?.isDragClick?.()) return;
  const map = e.target;
  const layers = [FILL, CIRCLE].filter((id) => map.getLayer(id));
  if (!layers.length) return;
  const hits = map.queryRenderedFeatures(e.point, { layers });
  const ft = hits?.[0];
  if (!ft) return;
  const props = ft.properties || {};
  if (props.kind === 'stamp' && handlers.onStampClick) {
    handlers.onStampClick(String(props.stampId || ''));
    return;
  }
  if (props.kind === 'parcel' || props.kind === 'point') {
    if (handlers.stampPick && handlers.onAssignStamp) {
      handlers.onAssignStamp(String(props.src || ''));
      return;
    }
    handlers.onParcelClick?.(Number(props.idx), props);
  }
}

let previewTipOn = false;

function onMove(e) {
  if (!handlers) return;
  const map = e.target;
  const layers = [FILL, CIRCLE].filter((id) => map.getLayer(id));
  if (!layers.length) return;
  const hits = map.queryRenderedFeatures(e.point, { layers });
  const tip = hits?.[0]?.properties?.tip;
  // Không có đối tượng preview: giữ tip ranh ĐCCB nếu lớp khác đang hiện.
  if (tip) {
    previewTipOn = true;
    showTip(tip, e.point);
    map.getCanvas().style.cursor = 'pointer';
  } else if (previewTipOn) {
    previewTipOn = false;
    hideTip();
    map.getCanvas().style.cursor = '';
  }
}

function parcelStyleProps(p) {
  if (!p.ward) {
    return { fill: '#94a3b8', fillOpacity: 0.2, stroke: '#94a3b8', strokeWidth: 2, dash: 'out' };
  }
  if (p.rejected) {
    return { fill: '#64748b', fillOpacity: 0.12, stroke: '#64748b', strokeWidth: 1.5, dash: 'reject' };
  }
  if (p.pending) {
    return { fill: p.color, fillOpacity: 0.3, stroke: p.color, strokeWidth: 2.5, dash: 'pending' };
  }
  if (p.crossWard) {
    return { fill: p.color, fillOpacity: 0.3, stroke: '#ef4444', strokeWidth: 2.5, dash: 'cross' };
  }
  if (p.merged) {
    return { fill: p.color, fillOpacity: 0.08, stroke: p.color, strokeWidth: 2, dash: 'merged' };
  }
  return { fill: p.color, fillOpacity: 0.35, stroke: p.color, strokeWidth: 2, dash: '' };
}

/**
 * @param {object} opts
 * @param {Array} opts.parcels
 * @param {object|null} opts.boundary
 * @param {Array} [opts.stamps]
 * @param {string|null} [opts.stampPick]
 * @param {Set|Array} [opts.pendingStampIds]
 * @param {(p)=>string} opts.tipOf
 * @param {(p)=>string} opts.colorOf
 * @param {(p)=>boolean} opts.isPoint
 * @param {boolean} [opts.fit]
 * @param {object|null} [opts.focus]
 * @param {object} [opts.handlers]
 */
export function drawCadPreviewGl(opts) {
  if (!isMapLibreEngine()) return false;
  const map = mapGl();
  if (!map) return false;
  ensure(map);
  wire(map);
  handlers = opts.handlers || null;
  if (handlers) handlers.stampPick = opts.stampPick || null;

  const features = [];
  const boundary = opts.boundary;
  if (boundary) {
    features.push({
      type: 'Feature',
      id: 'boundary',
      properties: {
        kind: 'boundary',
        fill: '#e879f9',
        fillOpacity: 0.06,
        stroke: '#e879f9',
        strokeWidth: 3,
        dash: ''
      },
      geometry: boundary
    });
  }

  (opts.parcels || []).forEach((p, idx) => {
    const color = opts.colorOf(p);
    const tip = opts.tipOf(p);
    const styled = { ...p, color };
    if (opts.isPoint(p)) {
      features.push({
        type: 'Feature',
        id: `pt-${idx}`,
        properties: {
          kind: 'point',
          idx,
          src: String(p.src || ''),
          tip,
          fill: p.ward ? color : '#94a3b8',
          fillOpacity: p.existingId ? 0.35 : 0.95,
          stroke: '#fff',
          strokeWidth: 2,
          radius: 7,
          dash: p.ward ? '' : 'out'
        },
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] }
      });
      return;
    }
    const st = parcelStyleProps(styled);
    features.push({
      type: 'Feature',
      id: `lot-${idx}`,
      properties: {
        kind: 'parcel',
        idx,
        src: String(p.src || ''),
        tip,
        ...st
      },
      geometry: { type: 'MultiPolygon', coordinates: p.polygons }
    });
    (p.wardParts || []).slice(1).forEach((part, pi) => {
      features.push({
        type: 'Feature',
        id: `part-${idx}-${pi}`,
        properties: {
          kind: 'wardPart',
          fill: 'transparent',
          fillOpacity: 0,
          stroke: '#fff',
          strokeWidth: 1.5,
          dash: 'out'
        },
        geometry: { type: 'MultiPolygon', coordinates: part.polygons }
      });
    });
    if (Number.isFinite(p.lat) && Number.isFinite(p.lng)) {
      features.push({
        type: 'Feature',
        id: `cen-${idx}`,
        properties: {
          kind: 'centroid',
          fill: color,
          fillOpacity: 1,
          stroke: '#fff',
          strokeWidth: 1.5,
          radius: 4
        },
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] }
      });
    }
  });

  const pending = new Set(
    (opts.pendingStampIds || []).map((x) => (typeof x === 'string' ? x : x.id))
  );
  (opts.stamps || []).forEach((s) => {
    if (!pending.has(s.id)) return;
    const cur = s.id === opts.stampPick;
    features.push({
      type: 'Feature',
      id: `stamp-${s.id}`,
      properties: {
        kind: 'stamp',
        stampId: s.id,
        tip: opts.stampTipOf?.(s) || String(s.id),
        fill: cur ? '#f472b6' : '#fb923c',
        fillOpacity: 0.95,
        stroke: '#fff',
        strokeWidth: 1.5,
        radius: cur ? 9 : 6
      },
      geometry: { type: 'Point', coordinates: [s.lng, s.lat] }
    });
  });

  setSourceData(map, SRC, { type: 'FeatureCollection', features });

  if (opts.focus) {
    const p = opts.focus;
    if (opts.isPoint(p)) {
      fitBoundsGl(map, pointAround(p.lat, p.lng, 60), { maxZoom: 18, pad: 60 });
    } else {
      const b = bboxFromFeatures([{ geometry: { type: 'MultiPolygon', coordinates: p.polygons } }]);
      if (b) fitBoundsGl(map, b, { maxZoom: 18, pad: 60 });
    }
  } else if (opts.fit !== false) {
    const b = bboxFromFeatures(features);
    if (b) fitBoundsGl(map, b, { maxZoom: 17, pad: 40 });
  }
  return true;
}

export function clearCadPreviewGl() {
  const map = mapGl();
  if (!map) return;
  setSourceData(map, SRC, EMPTY_FC);
  hideTip();
}

export function markCadReviewGl(parcel, isPoint) {
  if (!isMapLibreEngine()) return false;
  const map = mapGl();
  if (!map || !parcel) {
    clearCadReviewMarkGl();
    return false;
  }
  ensure(map);
  if (isPoint(parcel)) {
    setSourceData(map, SRC_MARK, {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        id: 'review-pt',
        properties: { fill: 'transparent', stroke: '#ef4444', strokeWidth: 3, radius: 14 },
        geometry: { type: 'Point', coordinates: [parcel.lng, parcel.lat] }
      }]
    });
  } else {
    setSourceData(map, SRC_MARK, {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        id: 'review-poly',
        properties: { fill: 'transparent', fillOpacity: 0, stroke: '#ef4444', strokeWidth: 4, dash: 'flash' },
        geometry: { type: 'MultiPolygon', coordinates: parcel.polygons }
      }]
    });
  }
  return true;
}

export function clearCadReviewMarkGl() {
  const map = mapGl();
  if (!map) return;
  setSourceData(map, SRC_MARK, EMPTY_FC);
}

export { isMapLibreEngine };
