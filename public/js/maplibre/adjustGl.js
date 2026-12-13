/**
 * ĐCCB preview + lớp điều chỉnh đã lưu trên MapLibre (adjustImport / adjustLayer).
 */
import {
  isMapLibreEngine,
  mapGl,
  ensureFillLineCircle,
  setSourceData,
  fitBoundsGl,
  bboxFromGeometry,
  showTip,
  hideTip,
  EMPTY_FC
} from './cadDxfShared.js';
import { ANCHOR } from './style.js';
import { setGeorefImage, clearGeorefImage } from './tools/georef.js';
import { TT16_PATTERN_ZOOM, landPatternKey } from '../tt16Symbols.js';
import { bindMapLibreGesture } from './gesture.js';
import { isSketchSessionActive } from './sketchSession.js';

const PREVIEW = {
  src: 'adj-preview',
  fill: 'adj-preview-fill',
  line: 'adj-preview-line',
  circle: 'adj-preview-circle',
  pat: 'adj-preview-pat'
};
const ITEMS = {
  src: 'adj-items',
  fill: 'adj-items-fill',
  line: 'adj-items-line',
  circle: 'adj-items-circle',
  pat: 'adj-items-pat'
};

const RANH = '#22d3ee';
let previewHandlers = null;
let itemHandlers = null;
let gesture = null;
let wired = false;

function ensurePreview(map) {
  ensureFillLineCircle(map, {
    sourceId: PREVIEW.src,
    fillId: PREVIEW.fill,
    lineId: PREVIEW.line,
    circleId: PREVIEW.circle,
    beforeId: ANCHOR.tools
  });
  if (!map.getLayer(PREVIEW.pat)) {
    map.addLayer({
      id: PREVIEW.pat,
      type: 'fill',
      source: PREVIEW.src,
      minzoom: TT16_PATTERN_ZOOM,
      filter: ['all', ['has', 'pattern'], ['!=', ['get', 'pattern'], '']],
      paint: {
        'fill-pattern': ['concat', 'tt16-', ['get', 'pattern']],
        'fill-opacity': 1
      }
    }, ANCHOR.tools);
  }
}

function ensureItems(map) {
  ensureFillLineCircle(map, {
    sourceId: ITEMS.src,
    fillId: ITEMS.fill,
    lineId: ITEMS.line,
    circleId: ITEMS.circle,
    beforeId: ANCHOR.tools,
    linePaint: {
      'line-color': [
        'case',
        ['boolean', ['feature-state', 'hover'], false], '#a5f3fc',
        ['coalesce', ['get', 'stroke'], RANH]
      ],
      'line-width': [
        'case',
        ['boolean', ['feature-state', 'hover'], false], 6,
        ['coalesce', ['get', 'strokeWidth'], 5]
      ]
    }
  });
  if (!map.getLayer(ITEMS.pat)) {
    map.addLayer({
      id: ITEMS.pat,
      type: 'fill',
      source: ITEMS.src,
      minzoom: TT16_PATTERN_ZOOM,
      filter: ['all', ['has', 'pattern'], ['!=', ['get', 'pattern'], '']],
      paint: {
        'fill-pattern': ['concat', 'tt16-', ['get', 'pattern']],
        'fill-opacity': 1
      }
    }, ANCHOR.tools);
  }
}

function wire(map) {
  if (wired || !map) return;
  wired = true;
  gesture = bindMapLibreGesture(map);
  map.on('click', onClick);
  map.on('mousemove', onMove);
  map.on('mouseleave', () => {
    hideTip();
    clearHover(map);
  });
}

function clearHover(map) {
  const src = map.getSource?.(ITEMS.src);
  const feats = src?._data?.features || [];
  for (const f of feats) {
    if (f.id == null) continue;
    try { map.setFeatureState({ source: ITEMS.src, id: f.id }, { hover: false }); } catch { /* */ }
  }
}

function onClick(e) {
  if (isSketchSessionActive()) return;
  if (gesture?.isDragClick?.()) return;
  const map = e.target;
  const layers = [PREVIEW.fill, PREVIEW.circle, ITEMS.fill, ITEMS.line, ITEMS.circle]
    .filter((id) => map.getLayer(id));
  if (!layers.length) return;
  const hits = map.queryRenderedFeatures(e.point, { layers });
  const ft = hits?.[0];
  if (!ft) return;
  const p = ft.properties || {};
  if (p.kind === 'stamp' && previewHandlers?.onStampClick) {
    previewHandlers.onStampClick(String(p.stampId || ''));
    return;
  }
  if (p.kind === 'lot' && p.preview && previewHandlers?.onLotClick) {
    previewHandlers.onLotClick(Number(p.idx));
    return;
  }
  if (p.kind === 'boundary' && itemHandlers?.onBoundaryClick) {
    itemHandlers.onBoundaryClick(String(p.adjId || ''), e);
    return;
  }
  if (p.kind === 'lot' && !p.preview && itemHandlers?.onLotClick) {
    itemHandlers.onLotClick(String(p.adjId || ''), Number(p.idx), e);
  }
}

function onMove(e) {
  const map = e.target;
  const layers = [PREVIEW.fill, PREVIEW.circle, ITEMS.fill, ITEMS.line, ITEMS.circle]
    .filter((id) => map.getLayer(id));
  if (!layers.length) { hideTip(); return; }
  const hits = map.queryRenderedFeatures(e.point, { layers });
  const tip = hits?.[0]?.properties?.tip;
  if (tip) showTip(tip, e.point);
  else hideTip();

  clearHover(map);
  const bound = hits?.find((f) => f.properties?.kind === 'boundary');
  if (bound?.id != null) {
    try { map.setFeatureState({ source: ITEMS.src, id: bound.id }, { hover: true }); } catch { /* */ }
  }
  map.getCanvas().style.cursor = tip || bound ? 'pointer' : '';
}

/** Preview hồ sơ ĐCCB đang nhập (adjustImport). */
export function drawAdjustPreviewGl(opts) {
  if (!isMapLibreEngine()) return false;
  const map = mapGl();
  if (!map || !opts?.payload) {
    clearAdjustPreviewGl();
    return false;
  }
  ensurePreview(map);
  wire(map);
  previewHandlers = opts.handlers || null;

  const detailed = map.getZoom() >= TT16_PATTERN_ZOOM;
  const features = [];
  const p = opts.payload;
  const draftKeys = new Set(opts.draftKeys || []);

  (p.lots || []).forEach((lot, idx) => {
    const style = opts.styleOf?.(lot, detailed) || {};
    const pattern = detailed
      ? (style.patternKey || landPatternKey(lot.layer, lot.name) || '')
      : '';
    features.push({
      type: 'Feature',
      id: `prev-lot-${idx}`,
      properties: {
        kind: 'lot',
        preview: 1,
        idx,
        tip: opts.lotTip?.(lot) || '',
        fill: style.fillColor || style.color || '#94a3b8',
        fillOpacity: style.fillOpacity != null ? style.fillOpacity : 0.5,
        stroke: style.color || '#1f2937',
        strokeWidth: style.weight != null ? style.weight : 1.2,
        pattern
      },
      geometry: lot.geometry
    });
    try {
      if (typeof turf !== 'undefined' && turf.centroid && lot.geometry) {
        const c = turf.centroid({ type: 'Feature', properties: {}, geometry: lot.geometry }).geometry.coordinates;
        const missing = opts.lotMissing?.(lot);
        const inDraft = draftKeys.has(String(idx));
        features.push({
          type: 'Feature',
          id: `prev-dot-${idx}`,
          properties: {
            kind: 'dot',
            fill: missing ? (inDraft ? '#fbbf24' : '#ef4444') : '#22c55e',
            fillOpacity: 0.95,
            stroke: '#fff',
            strokeWidth: 1.5,
            radius: inDraft ? 7 : 5
          },
          geometry: { type: 'Point', coordinates: c }
        });
      }
    } catch { /* */ }
  });

  const pending = new Set((opts.pendingStamps || []).map((s) => s.id));
  (opts.stamps || []).forEach((s) => {
    if (!pending.has(s.id)) return;
    const cur = s.id === opts.stampPick;
    features.push({
      type: 'Feature',
      id: `prev-stamp-${s.id}`,
      properties: {
        kind: 'stamp',
        stampId: s.id,
        tip: opts.stampTip?.(s) || String(s.id),
        fill: cur ? '#f472b6' : '#fb923c',
        fillOpacity: 0.95,
        stroke: '#fff',
        strokeWidth: 1.5,
        radius: cur ? 9 : 6
      },
      geometry: { type: 'Point', coordinates: [s.lng, s.lat] }
    });
  });

  if (p.boundary) {
    features.push({
      type: 'Feature',
      id: 'prev-ranh',
      properties: {
        kind: 'ranh',
        fill: 'transparent',
        fillOpacity: 0,
        stroke: RANH,
        strokeWidth: 5,
        dash: 'ranh'
      },
      geometry: p.boundary
    });
  }

  setSourceData(map, PREVIEW.src, { type: 'FeatureCollection', features });

  if (opts.scan?.url && opts.scan?.georef) {
    try {
      setGeorefImage(map, {
        url: opts.scan.url,
        corners: opts.scan.georef,
        opacity: 1 - (opts.transparency || 0) / 100
      });
    } catch { /* */ }
  }

  if (opts.fit && p.boundary) {
    const b = bboxFromGeometry(p.boundary);
    if (b) fitBoundsGl(map, b, { maxZoom: 18, padding: 40 });
  }
  return true;
}

export function clearAdjustPreviewGl() {
  const map = mapGl();
  if (!map) return;
  setSourceData(map, PREVIEW.src, EMPTY_FC);
  try { clearGeorefImage(map); } catch { /* */ }
  hideTip();
}

/** Lớp ĐCCB đã lưu (adjustLayer.drawOn). */
export function drawAdjustItemsGl(items, opts = {}) {
  if (!isMapLibreEngine()) return false;
  const map = mapGl();
  if (!map) return false;
  ensureItems(map);
  wire(map);
  itemHandlers = opts.handlers || null;

  const detailed = map.getZoom() >= TT16_PATTERN_ZOOM;
  const features = [];
  (items || []).forEach((it) => {
    if (!it.boundary) return;
    features.push({
      type: 'Feature',
      id: `adj-b-${it.id}`,
      properties: {
        kind: 'boundary',
        adjId: String(it.id),
        tip: `Điều chỉnh cục bộ · ${it.tenQH || ''}`,
        fill: 'transparent',
        fillOpacity: 0,
        stroke: RANH,
        strokeWidth: 5,
        dash: 'ranh'
      },
      geometry: it.boundary
    });
    (it.lots || []).forEach((lot, index) => {
      const style = opts.styleOf?.(lot, detailed) || {};
      const pattern = detailed
        ? (style.patternKey || landPatternKey(lot.layer, lot.name) || '')
        : '';
      const name = lot.name || lot.label || lot.layer || 'Lô điều chỉnh';
      features.push({
        type: 'Feature',
        id: `adj-lot-${it.id}-${index}`,
        properties: {
          kind: 'lot',
          adjId: String(it.id),
          idx: index,
          tip: `${name} · ${lot.area || 0} m²`,
          fill: style.fillColor || style.color || '#94a3b8',
          fillOpacity: style.fillOpacity != null ? style.fillOpacity : 0.5,
          stroke: style.color || '#1f2937',
          strokeWidth: style.weight != null ? style.weight : 1.2,
          pattern
        },
        geometry: lot.geometry
      });
    });
  });

  setSourceData(map, ITEMS.src, { type: 'FeatureCollection', features });
  return true;
}

export function clearAdjustItemsGl() {
  const map = mapGl();
  if (!map) return;
  setSourceData(map, ITEMS.src, EMPTY_FC);
  hideTip();
}

export function fitAdjustItemGl(boundary) {
  const map = mapGl();
  const b = bboxFromGeometry(boundary);
  if (map && b) fitBoundsGl(map, b, { maxZoom: 18, padding: 40 });
}

export { isMapLibreEngine };
