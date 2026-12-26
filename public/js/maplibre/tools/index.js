/**
 * MapLibre STEP 9 — công cụ đo / phác thảo / vẽ nhà / sửa đỉnh / bắt dính.
 *
 *   import { initTools } from './maplibre/tools/index.js';
 *   const tools = initTools(map, { geo, snapTargets });
 *   tools.activate('measure-distance');
 *   tools.deactivate();
 *   tools.destroy();
 *
 * Lõi tính: createGeoClient() (public/js/workers/geo.js) — không viết lại.
 * Chưa nối boot.js (song song bước 5) — smoke gắn qua import động.
 */

import { createGeoClient } from '../../workers/geo.js';
import { densifySpline } from '../../sketchExport.js';
import {
  SRC,
  LAYER,
  TOOL_ALIASES,
  DRAW_TOOLS,
  SESSION_TOOLS,
  MEASURE_DUP_PX,
  MEASURE_CLOSE_PX,
  VERTEX_HIT_PX,
  SELECT_HIT_PX,
  DEFAULT_SKETCH_COLOR,
  MEASURE_COLOR,
  PROFILE_COLOR,
  HOUSE_COLOR,
  DEFAULT_SNAP_TOLERANCE_M,
  EMPTY_FC
} from './constants.js';
import { ensureToolLayers, writeSource, clearSource, removeToolLayers } from './sources.js';
import {
  formatMeasureLabel,
  formatLengthLabel,
  formatAreaLabel,
  measureLabelHtml,
  fmtNum
} from './format.js';
import {
  buildKml,
  buildDxfFromVn2000,
  toSketchItems,
  suggestedFilenames
} from './exportCad.js';
import { kmzBytesFromKmlText } from '../../sketchExport.js';
import {
  setGeorefImage,
  clearGeorefImage,
  cornersToMapLibre,
  imagePixelToLngLat,
  GEOREF_IDS
} from './georef.js';
import {
  createSketchEditSession,
  segmentMidpoints
} from '../../sketchEdit.js';
import {
  isMeasureTool,
  isMeasureItem,
  withoutMeasureItems
} from './measureClear.js';
import {
  makeTextItem,
  applyItemStyle,
  applyTextBoxStyle,
  translatePts,
  TEXT_SIZES,
  applyTextMapScale,
  applyTextFrameDrag,
  classifyTextRightClickTarget,
  normalizeBoxStyle,
  serializeTextExtras,
  isTextScaleWithMap
} from './sketchModel.js';
import { createTextOverlay } from './textOverlay.js';
import { isSketchPaletteOpen } from '../sketchSession.js';
import { ico } from '../../utils.js';
import { hitSketchItemAt, nearestDraftIndex } from './sketchHit.js';
import {
  DRAW_CURSOR_TOOLS,
  resolveMapCursor,
  applyMapCursor,
  clearInlineCanvasCursor,
  bindMapPanCursor,
  setSketchSnapped
} from './mapCursors.js';
import {
  clearUnifiedHover,
  isGisFeatureHover
} from '../hoverHighlightGl.js';

export { isSketchPaletteOpen, isSketchSessionActive } from '../sketchSession.js';
export {
  DRAW_CURSOR_TOOLS,
  resolveMapCursor,
  applyMapCursor,
  MAP_CURSOR_CLASSES
} from './mapCursors.js';

let seq = 0;
function nextId(prefix) {
  return `${prefix}-${++seq}-${Date.now().toString(36)}`;
}

function normalizeTool(name) {
  if (!name) return null;
  return TOOL_ALIASES[name] || TOOL_ALIASES[String(name).toLowerCase()] || null;
}

function lngLatOf(e) {
  const ll = e.lngLat || e;
  return { lng: +ll.lng, lat: +ll.lat };
}

function pxDist(map, a, b) {
  const pa = map.project([a.lng, a.lat]);
  const pb = map.project([b.lng, b.lat]);
  const dx = pa.x - pb.x;
  const dy = pa.y - pb.y;
  return Math.hypot(dx, dy);
}

function collectSnapVertices(fc) {
  const out = [];
  const walk = (coords, depth) => {
    if (!coords?.length) return;
    if (typeof coords[0] === 'number') {
      out.push([+coords[0], +coords[1]]);
      return;
    }
    for (const c of coords) walk(c, depth + 1);
  };
  for (const f of fc?.features || []) {
    const g = f.geometry;
    if (!g) continue;
    walk(g.coordinates, 0);
  }
  return out;
}

function arrowHeadPts(a, b, host) {
  if (!a || !b || !host?.project || !host?.unproject) return null;
  const pa = host.project([a.lng, a.lat]);
  const pb = host.project([b.lng, b.lat]);
  const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
  if (!len) return null;
  const scaleEl = typeof document !== 'undefined' ? document.getElementById('sketchArrowSize') : null;
  const scale = (Number(scaleEl?.value) || 16) / 16;
  const size = Math.min(len * 0.28, Math.max(len * 0.12, 12 / Math.cos((b.lat || 0) * Math.PI / 180))) * scale;
  const ux = (pb.x - pa.x) / len;
  const uy = (pb.y - pa.y) / len;
  const bx = pb.x - ux * size;
  const by = pb.y - uy * size;
  const w = size * 0.55;
  const left = host.unproject([bx - uy * w, by + ux * w]);
  const right = host.unproject([bx + uy * w, by - ux * w]);
  return [
    { lng: +b.lng, lat: +b.lat },
    { lng: left.lng, lat: left.lat },
    { lng: right.lng, lat: right.lat }
  ];
}

function itemToFeatures(it) {
  const color = it.color || (it.kind === 'measure' ? MEASURE_COLOR : DEFAULT_SKETCH_COLOR);
  const isMeasure = it.kind === 'measure' || String(it.tool || '').startsWith('measure');
  // Chữ = HTML overlay, không đưa vào GeoJSON point (tránh chấm đè chữ).
  if (it.tool === 'text') return [];
  const base = {
    id: it.id,
    kind: it.kind || it.tool,
    tool: it.tool,
    color,
    weight: it.weight || (isMeasure ? 5 : 3),
    dash: !!it.dash,
    opacity: it.opacity == null ? 1 : +it.opacity,
    label: it.label || '',
    selected: !!it.selected,
    hovered: !!it.hovered && !it.selected
  };
  const pts = it.pts || [];
  const out = [];
  if (it.tool === 'point' || (pts.length === 1 && it.tool !== 'circle' && !isMeasure)) {
    const p = pts[0];
    out.push({
      type: 'Feature',
      id: it.id,
      properties: base,
      geometry: { type: 'Point', coordinates: [p.lng, p.lat] }
    });
    return out;
  }
  if (it.tool === 'circle' && it.ring?.length) {
    out.push({
      type: 'Feature',
      id: it.id,
      properties: { ...base, tool: 'circle' },
      geometry: { type: 'Polygon', coordinates: [it.ring] }
    });
    return out;
  }
  if (it.tool === 'polygon' || it.tool === 'house' || it.tool === 'measure-area') {
    const ring = pts.map((p) => [p.lng, p.lat]);
    if (ring.length && (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])) {
      ring.push(ring[0]);
    }
    out.push({
      type: 'Feature',
      id: it.id,
      properties: { ...base, kind: it.tool === 'house' ? 'house' : base.kind },
      geometry: { type: 'Polygon', coordinates: [ring] }
    });
  } else {
    out.push({
      type: 'Feature',
      id: it.id,
      properties: base,
      geometry: {
        type: 'LineString',
        coordinates: pts.map((p) => [p.lng, p.lat])
      }
    });
    if (it.kind === 'arrow' && it.head?.length >= 3) {
      const ring = it.head.map((p) => [p.lng, p.lat]);
      ring.push(ring[0]);
      out.push({
        type: 'Feature',
        id: `${it.id}-head`,
        properties: { ...base, id: `${it.id}-head` },
        geometry: { type: 'Polygon', coordinates: [ring] }
      });
    }
  }
  // Điểm nút đo — circle layer đọc Point; nổi trên fill/3D.
  if (isMeasure) {
    pts.forEach((p, i) => {
      out.push({
        type: 'Feature',
        id: `${it.id}-v${i}`,
        properties: { ...base, id: `${it.id}-v${i}`, role: 'vertex' },
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] }
      });
    });
  }
  return out;
}

function draftFeatures(tool, pts, cursor, color) {
  const features = [];
  const all = cursor ? [...pts, cursor] : pts.slice();
  for (const p of all) {
    features.push({
      type: 'Feature',
      properties: { color, role: 'vertex' },
      geometry: { type: 'Point', coordinates: [p.lng, p.lat] }
    });
  }
  if (all.length >= 2) {
    const isPoly = tool === 'measure-area' || tool === 'sketch-polygon' || tool === 'draw-house';
    const coords = all.map((p) => [p.lng, p.lat]);
    if (isPoly && coords.length >= 3) {
      const ring = [...coords, coords[0]];
      features.push({
        type: 'Feature',
        properties: { color },
        geometry: { type: 'Polygon', coordinates: [ring] }
      });
    } else {
      features.push({
        type: 'Feature',
        properties: { color },
        geometry: { type: 'LineString', coordinates: coords }
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

/**
 * @param {object} map — MapLibre map
 * @param {object} [opts]
 * @param {object} [opts.geo] — createGeoClient() sẵn
 * @param {object} [opts.snapTargets] — FeatureCollection đỉnh bắt dính (lô/thửa)
 * @param {number} [opts.snapToleranceM]
 * @param {(info: object) => void} [opts.onChange]
 * @param {HTMLElement} [opts.labelHost] — chỗ gắn nhãn đo (mặc định map container)
 */
export function initTools(map, opts = {}) {
  if (!map) throw new Error('initTools: thiếu map');

  const geo = opts.geo || createGeoClient({ forceInline: !!opts.forceInline });
  const ownGeo = !opts.geo;
  let snapToleranceM = opts.snapToleranceM ?? DEFAULT_SNAP_TOLERANCE_M;
  let snapVerts = collectSnapVertices(opts.snapTargets || EMPTY_FC);

  ensureToolLayers(map);

  const state = {
    tool: null,
    sessionActive: false,
    draftPts: [],
    cursor: null,
    items: [],
    selectedId: null,
    hoveredId: null,
    editSession: null,
    draggingHandle: null,
    moving: null,
    moveReady: false,
    handleHover: null,
    snapped: false,
    destroyed: false,
    lastLabel: '',
    lastMeasure: null,
    paint: {
      color: opts.color || DEFAULT_SKETCH_COLOR,
      textColor: opts.textColor || opts.color || DEFAULT_SKETCH_COLOR,
      weight: Number(opts.weight) > 0 ? Number(opts.weight) : 3,
      dash: !!opts.dash,
      opacity: opts.opacity == null ? 1 : +opts.opacity,
      sizePx: Number(opts.sizePx) > 0 ? Number(opts.sizePx) : 16,
      bold: !!opts.bold,
      italic: !!opts.italic,
      underline: !!opts.underline,
      mapLock: !!opts.mapLock,
      scaleWithMap: !!(opts.scaleWithMap || opts.mapLock),
      boxStyle: normalizeBoxStyle(opts.boxStyle)
    },
    history: [[]],
    historyIndex: 0
  };

  function sketchPaint() {
    const scale = !!(state.paint.scaleWithMap || state.paint.mapLock);
    return {
      color: state.paint.color || DEFAULT_SKETCH_COLOR,
      textColor: state.paint.textColor || DEFAULT_SKETCH_COLOR,
      weight: Number(state.paint.weight) > 0 ? Number(state.paint.weight) : 3,
      dash: !!state.paint.dash,
      opacity: state.paint.opacity == null ? 1 : +state.paint.opacity,
      sizePx: Number(state.paint.sizePx) > 0 ? Number(state.paint.sizePx) : 16,
      bold: !!state.paint.bold,
      italic: !!state.paint.italic,
      underline: !!state.paint.underline,
      mapLock: scale,
      scaleWithMap: scale,
      boxStyle: normalizeBoxStyle(state.paint.boxStyle)
    };
  }

  function cloneItems(list) {
    return (list || []).map((it) => {
      const extras = it.tool === 'text' ? serializeTextExtras(it) : {};
      return {
        ...it,
        ...extras,
        pts: (it.pts || []).map((p) => ({ lat: +p.lat, lng: +p.lng })),
        pointerLngLat: extras.pointerLngLat
          ? { lng: +extras.pointerLngLat.lng, lat: +extras.pointerLngLat.lat }
          : it.pointerLngLat
            ? { lng: +it.pointerLngLat.lng, lat: +it.pointerLngLat.lat }
            : undefined,
        ring: it.ring ? it.ring.map((c) => (Array.isArray(c) ? c.slice() : c)) : it.ring,
        text: it.text,
        sizePx: it.sizePx,
        bold: it.bold,
        italic: it.italic,
        underline: it.underline,
        opacity: it.opacity
      };
    });
  }

  const texts = createTextOverlay(map, {
    getSelectedId: () => state.selectedId,
    getHoveredId: () => state.hoveredId,
    showCalloutHandles: () => !!(state.sessionActive || state.tool),
    onHover(id) {
      if (hoverBlocked()) {
        setHovered(null);
        return;
      }
      setHovered(id || null);
    },
    onSelect(id) {
      if (!state.sessionActive && !state.tool) return;
      startEdit(id);
    },
    onPlace(lngLat, text, style) {
      const paint = sketchPaint();
      const scale = !!(style?.scaleWithMap ?? style?.mapLock ?? paint.scaleWithMap);
      const zoom = map.getZoom?.() ?? 0;
      const it = makeTextItem({
        id: nextId('txt'),
        lng: lngLat.lng,
        lat: lngLat.lat,
        text,
        color: style?.color || paint.textColor,
        sizePx: style?.sizePx || paint.sizePx,
        bold: style?.bold ?? paint.bold,
        italic: style?.italic ?? paint.italic,
        underline: style?.underline ?? paint.underline,
        opacity: 1,
        mapLock: scale,
        scaleWithMap: scale,
        baseZoom: scale ? (style?.baseZoom ?? zoom) : undefined,
        heightM: style?.heightM,
        boxStyle: style?.boxStyle ?? paint.boxStyle,
        pointerLngLat: style?.pointerLngLat
      });
      if (scale) applyTextMapScale(it, true, { zoom, lat: lngLat.lat });
      state.items.push(it);
      pushHistory();
      state.selectedId = it.id;
      syncFeatures();
      notify();
    },
    onCommitEdit(id, text, style) {
      const it = state.items.find((x) => x.id === id);
      if (!it || it.tool !== 'text') return;
      it.text = text;
      applyItemStyle(it, {
        color: style?.color, sizePx: style?.sizePx, bold: style?.bold, italic: style?.italic, underline: style?.underline
      });
      if (style) applyTextMapScale(it, !!style.scaleWithMap, { zoom: map.getZoom?.() ?? it.baseZoom, lat: it.pts?.[0]?.lat });
      if (style?.boxStyle != null) {
        applyTextBoxStyle(it, style.boxStyle, {
          pointerLngLat: style.pointerLngLat,
          boxFill: style.boxFill,
          boxOpacity: style.boxOpacity
        });
      }
      pushHistory();
      syncFeatures();
      notify();
    },
    onFrameDragStart(id) {
      const it = state.items.find((x) => x.id === id);
      if (!it || it.tool !== 'text') return;
      state._frameDragSnap = JSON.parse(JSON.stringify({
        pts: it.pts,
        pointerLngLat: it.pointerLngLat,
        boxStyle: it.boxStyle
      }));
    },
    onFrameDragMove(id, mode, ll) {
      const it = state.items.find((x) => x.id === id);
      if (!it || it.tool !== 'text') return;
      applyTextFrameDrag(it, mode, ll);
      syncFeatures();
    },
    onFrameDragEnd(id) {
      const it = state.items.find((x) => x.id === id);
      state._frameDragSnap = null;
      if (!it) return;
      pushHistory();
      syncFeatures();
      notify();
    },
    onFrameDragCancel(id) {
      const it = state.items.find((x) => x.id === id);
      const snap = state._frameDragSnap;
      state._frameDragSnap = null;
      if (it && snap) {
        it.pts = (snap.pts || []).map((p) => ({ lat: +p.lat, lng: +p.lng }));
        it.pointerLngLat = snap.pointerLngLat
          ? { lng: +snap.pointerLngLat.lng, lat: +snap.pointerLngLat.lat }
          : it.pointerLngLat;
        if (snap.boxStyle != null) it.boxStyle = snap.boxStyle;
      }
      syncFeatures();
      notify();
    }
  });


  function pushHistory() {
    const snap = cloneItems(state.items);
    state.history = state.history.slice(0, state.historyIndex + 1);
    state.history.push(snap);
    if (state.history.length > 40) state.history.shift();
    state.historyIndex = state.history.length - 1;
  }

  function restoreHistory(idx) {
    if (idx < 0 || idx >= state.history.length) return false;
    state.historyIndex = idx;
    state.items = cloneItems(state.history[idx]);
    state.selectedId = null;
    state.hoveredId = null;
    state.editSession = null;
    hideLabel();
    syncFeatures();
    syncHandles();
    applyHoverCursor(false);
    notify();
    return true;
  }

  const container = map.getContainer();
  container.classList.add('maplibre-tools');

  let labelEl = null;
  let labelAt = null;
  function ensureLabelEl() {
    if (labelEl && labelEl.isConnected) return labelEl;
    // Không để sót nhãn cũ mồ côi (trùng nhãn «Diện tích»).
    const host0 = opts.labelHost || container;
    host0.querySelectorAll?.(':scope > .maplibre-tools-measure-label').forEach((n) => n.remove());
    const host = opts.labelHost || container;
    labelEl = document.createElement('div');
    labelEl.className = 'maplibre-tools-measure-label';
    labelEl.style.cssText = 'position:absolute;z-index:5;pointer-events:none;display:none;transform:translate(-50%,-120%);';
    host.style.position = host.style.position || 'relative';
    host.appendChild(labelEl);
    return labelEl;
  }

  function setLabel(text, lngLat, live) {
    state.lastLabel = text || '';
    const el = ensureLabelEl();
    if (!text || !lngLat) {
      labelAt = null;
      el.style.display = 'none';
      el.innerHTML = '';
      return;
    }
    labelAt = { lng: lngLat.lng, lat: lngLat.lat };
    el.innerHTML = measureLabelHtml(text, { live });
    const p = map.project([lngLat.lng, lngLat.lat]);
    el.style.display = 'block';
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
  }

  function hideLabel() {
    if (labelEl && labelEl.style.display === 'none' && !labelAt) return;
    setLabel('', null, false);
  }

  /** Nhãn đang hiện bám theo bản đồ khi kéo / zoom (trước đây đứng yên trên màn hình). */
  function onMapMoveLabel() {
    if (!labelAt || !labelEl || labelEl.style.display === 'none') return;
    const p = map.project([labelAt.lng, labelAt.lat]);
    labelEl.style.left = p.x + 'px';
    labelEl.style.top = p.y + 'px';
  }

  function notify() {
    opts.onChange?.({
      tool: state.tool,
      items: state.items.slice(),
      draftPts: state.draftPts.slice(),
      label: state.lastLabel,
      measure: state.lastMeasure
    });
  }

  async function measureOf(tool, pts) {
    if (tool === 'measure-distance' || tool === 'sketch-line' || tool === 'measure-profile') {
      if (pts.length < 2) return null;
      const coords = pts.map((p) => [p.lng, p.lat]);
      const res = await geo.length(coords);
      const meters = res.meters;
      if (tool === 'measure-profile') {
        return { type: 'profile', meters, label: formatMeasureLabel('profile', meters) };
      }
      return { type: 'distance', meters, label: formatLengthLabel(meters) };
    }
    if (tool === 'measure-area' || tool === 'sketch-polygon' || tool === 'draw-house') {
      if (pts.length < 3) return null;
      const ring = pts.map((p) => [p.lng, p.lat]);
      ring.push(ring[0]);
      const res = await geo.area(ring);
      return { type: 'area', m2: res.m2, ha: res.ha, label: formatAreaLabel(res.m2) };
    }
    return null;
  }

  function syncFeatures() {
    const fc = {
      type: 'FeatureCollection',
      features: state.items.flatMap((it) => itemToFeatures({
        ...it,
        selected: it.id === state.selectedId,
        hovered: it.id === state.hoveredId,
        opacity: it.opacity == null ? 1 : it.opacity
      }))
    };
    writeSource(map, SRC.features, fc);
    texts.sync(state.items, state.selectedId, state.hoveredId);
    // Lớp quy hoạch/infra có thể thêm sau slot-tools — đưa nét phác thảo lên trên.
    raiseToolLayers();
  }

  /** Không hover khi đang chấm đỉnh, kéo núm, di chuyển hình, hoặc soạn chữ. */
  function hoverBlocked() {
    return !!(
      state.destroyed
      || state.moving
      || state.draggingHandle
      || state.editSession?.isEditing()
      || texts.isEditing()
      || texts.isFrameDragging?.()
      || (state.tool && DRAW_TOOLS.has(state.tool) && state.draftPts.length)
    );
  }

  /** Đồng bộ class cursor — không ghi canvas.style.cursor (tránh xung đột/kẹt). */
  function syncCursor() {
    if (state.destroyed) return;
    const mode = resolveMapCursor({
      tool: state.tool,
      moving: !!state.moving || container.classList.contains('sketch-moving'),
      draggingHandle: !!state.draggingHandle,
      sketchDragging: !!state.draggingHandle || !!state.moving,
      moveReady: !!state.moveReady,
      textMode: state.tool === 'sketch-text' || container.classList.contains('sketch-text-mode'),
      snapped: !!state.snapped,
      handleHover: state.handleHover,
      hoveredId: state.hoveredId,
      selectedId: state.selectedId,
      featureHover: !state.hoveredId && isGisFeatureHover(),
      mapPanning: container.classList.contains('map-panning')
    });
    applyMapCursor(container, map, mode, { snapped: !!state.snapped });
    // Di chuyển hình: giữ sketch-moving khi đang kéo hoặc đã chọn «Di chuyển».
    if (state.moving || state.moveReady) container.classList.add('sketch-moving');
    else if (!state.moving) container.classList.remove('sketch-moving');
    if (state.draggingHandle || state.moving) container.classList.add('sketch-dragging');
    else container.classList.remove('sketch-dragging');
  }

  function applyHoverCursor() {
    syncCursor();
  }

  /** Chỉ sync khi hoveredId đổi — tránh setData mỗi pixel mousemove. */
  function setHovered(id) {
    const next = id || null;
    if (state.hoveredId === next) return;
    state.hoveredId = next;
    // Sketch thắng GIS — một lúc chỉ một đối tượng highlight.
    if (next) {
      try { clearUnifiedHover(map); } catch { /* */ }
    }
    syncFeatures();
    syncCursor();
  }

  function clearHover() {
    setHovered(null);
  }

  function updateHoverFromEvent(e) {
    if (hoverBlocked()) {
      clearHover();
      return;
    }
    // HTML chữ bắt chuột riêng (onHover); tránh ghi đè khi đang trên marker chữ.
    const t = e?.originalEvent?.target;
    if (t?.closest?.('.maplibre-sketch-text, .sketch-text-tip-handle')) return;
    const ll = lngLatOf(e);
    if (!ll) {
      clearHover();
      return;
    }
    const hit = hitSketchItemAt(map, state.items, ll, 10);
    setHovered(hit?.id || null);
  }

  /** Đưa lớp đo/vẽ lên trên cùng (trên fill planning + extrude 3D). */
  function raiseToolLayers() {
    for (const id of Object.values(LAYER)) {
      if (!map.getLayer(id)) continue;
      try { map.moveLayer(id); } catch { /* */ }
    }
  }

  function syncDraft() {
    if (!state.tool || !DRAW_TOOLS.has(state.tool)) {
      clearSource(map, SRC.draft);
      return;
    }
    const color = state.tool === 'measure-profile'
      ? PROFILE_COLOR
      : state.tool.startsWith('measure')
        ? MEASURE_COLOR
        : state.tool === 'draw-house' ? HOUSE_COLOR : sketchPaint().color;
    writeSource(map, SRC.draft, draftFeatures(state.tool, state.draftPts, state.cursor, color));
  }

  function syncHandles() {
    if (!state.editSession?.isEditing()) {
      clearSource(map, SRC.handles);
      return;
    }
    const tool = state.editSession.tool;
    const pts = state.editSession.workingPts();
    const features = pts.map((p, i) => ({
      type: 'Feature',
      properties: { role: 'vertex', index: i },
      geometry: { type: 'Point', coordinates: [p.lng, p.lat] }
    }));
    for (const mid of segmentMidpoints(pts, tool === 'measure-area' ? 'polygon' : tool)) {
      features.push({
        type: 'Feature',
        properties: { role: 'mid', insertAt: mid.insertAt },
        geometry: { type: 'Point', coordinates: [mid.at.lng, mid.at.lat] }
      });
    }
    writeSource(map, SRC.handles, { type: 'FeatureCollection', features });
  }

  function clearSnapMark() {
    clearSource(map, SRC.snap);
    if (state.snapped) {
      state.snapped = false;
      setSketchSnapped(container, false);
      syncCursor();
    }
  }

  async function maybeSnap(ll) {
    if (!snapVerts.length) {
      if (state.snapped) clearSnapMark();
      return ll;
    }
    const cursor = [ll.lng, ll.lat];
    try {
      const res = await geo.snap(cursor, snapVerts, { toleranceM: snapToleranceM });
      const s = res.snap;
      if (s && s.hit && s.point) {
        const [lng, lat] = s.point;
        writeSource(map, SRC.snap, {
          type: 'FeatureCollection',
          features: [{
            type: 'Feature',
            properties: {},
            geometry: { type: 'Point', coordinates: [lng, lat] }
          }]
        });
        if (!state.snapped) {
          state.snapped = true;
          setSketchSnapped(container, true);
          syncCursor();
        }
        return { lng, lat, snapped: true };
      }
    } catch { /* ignore */ }
    clearSnapMark();
    return ll;
  }

  async function refreshDraftMeasure() {
    const pts = state.cursor ? [...state.draftPts, state.cursor] : state.draftPts;
    const m = await measureOf(state.tool, pts);
    state.lastMeasure = m;
    if (m && pts.length) {
      setLabel(m.label, pts[pts.length - 1], true);
    } else if (state.tool?.startsWith('measure')) {
      setLabel('', null, false);
    }
    notify();
  }

  function finishDraft() {
    const tool = state.tool;
    if (!tool) return null;
    // Lát cắt: giữ draft sống (khớp Leaflet — không ghi thành item khi Enter/dblclick).
    if (tool === 'measure-profile') {
      void refreshDraftMeasure();
      return null;
    }
    const pts = state.draftPts.slice();
    const min = tool === 'sketch-point' ? 1
      : (tool === 'measure-area' || tool === 'sketch-polygon' || tool === 'draw-house') ? 3
        : tool === 'sketch-circle' ? 2
          : 2;
    if (pts.length < min) return null;

    const paint = sketchPaint();
    let item;
    if (tool === 'sketch-point') {
      item = {
        id: nextId('pt'),
        tool: 'point',
        kind: 'sketch',
        pts: [pts[0]],
        color: paint.color,
        weight: paint.weight,
        dash: paint.dash
      };
    } else if (tool === 'sketch-circle') {
      item = {
        id: nextId('cir'),
        tool: 'circle',
        kind: 'sketch',
        pts: [pts[0], pts[1]],
        color: paint.color,
        weight: paint.weight,
        dash: paint.dash,
        ring: null
      };
    } else if (tool === 'draw-house') {
      item = {
        id: nextId('house'),
        tool: 'house',
        kind: 'house',
        pts,
        color: HOUSE_COLOR,
        weight: paint.weight,
        dash: paint.dash,
        name: 'Nhà'
      };
    } else if (tool === 'measure-distance') {
      item = {
        id: nextId('md'),
        tool: 'measure-distance',
        kind: 'measure',
        pts,
        color: MEASURE_COLOR
      };
    } else if (tool === 'measure-area') {
      item = {
        id: nextId('ma'),
        tool: 'measure-area',
        kind: 'measure',
        pts,
        color: MEASURE_COLOR
      };
    } else if (tool === 'sketch-line') {
      const kindKey = container?.dataset?.sketchKind
        || map.getCanvasContainer?.()?.dataset?.sketchKind
        || '';
      const linePts = kindKey === 'spline' ? densifySpline(pts) : pts;
      item = {
        id: nextId('line'),
        tool: 'polyline',
        kind: kindKey === 'arrow' ? 'arrow' : 'sketch',
        pts: linePts,
        color: paint.color,
        weight: paint.weight,
        dash: paint.dash,
        head: kindKey === 'arrow' ? arrowHeadPts(linePts[0], linePts[linePts.length - 1], map) : null
      };
    } else {
      item = {
        id: nextId('poly'),
        tool: 'polygon',
        kind: 'sketch',
        pts,
        color: paint.color,
        weight: paint.weight,
        dash: paint.dash
      };
    }

    state.draftPts = [];
    state.cursor = null;
    clearSnapMark();
    syncDraft();

    const finalize = async () => {
      try {
        if (item.tool === 'circle') {
          const c = item.pts[0];
          const edge = item.pts[1];
          const len = await geo.pathLengthLeaflet([
            [c.lng, c.lat],
            [edge.lng, edge.lat]
          ]);
          const circle = await geo.circle([c.lng, c.lat], len.meters);
          item.ring = circle.ring;
          item.label = formatAreaLabel(circle.m2);
        } else {
          const m = await measureOf(
            item.tool === 'polyline' ? 'sketch-line'
              : item.tool === 'polygon' || item.tool === 'house' ? 'sketch-polygon'
                : item.tool,
            item.pts
          );
          if (m) {
            item.label = m.label;
            state.lastMeasure = m;
            state.lastLabel = m.label;
          }
        }
      } catch (err) {
        console.warn('[maplibre-tools] finalize measure', err?.message || err);
      }
      item.opacity = paint.opacity;
      // Luôn ghi hình (kể cả khi đo/vòng lỗi) — màu/nét đã gắn từ paint.
      state.items.push(item);
      pushHistory();
      if (item.kind !== 'measure') state.selectedId = item.id;
      syncFeatures();
      // Nhãn «Chiều dài/Diện tích» chỉ cho đo; phác thảo giữ màu/nét trên map.
      if (item.kind === 'measure' && item.label && item.pts.length) {
        const anchor = item.pts[item.pts.length - 1];
        setLabel(item.label, anchor, false);
      } else if (item.kind !== 'measure') {
        setLabel('', null, false);
      }
      notify();
      return item;
    };

    return finalize();
  }

  /** Lấy kiểu của hình vừa chọn làm kiểu hiện hành, chỉ trong cụm của nó (hình hoặc chữ). */
  function adoptPaintFrom(it) {
    if (!it || it.kind === 'measure' || it.kind === 'house') return;
    const p = state.paint;
    if (it.tool === 'text') {
      if (it.color) p.textColor = it.color;
      if (Number(it.sizePx) > 0) p.sizePx = Number(it.sizePx);
      p.bold = !!it.bold;
      p.italic = !!it.italic;
      p.underline = !!it.underline;
      p.boxStyle = normalizeBoxStyle(it.boxStyle);
      p.mapLock = isTextScaleWithMap(it);
      p.scaleWithMap = p.mapLock;
      return;
    }
    if (it.color) p.color = it.color;
    if (Number(it.weight) > 0) p.weight = Number(it.weight);
    p.dash = !!it.dash;
    if (it.opacity != null) p.opacity = +it.opacity;
  }

  /**
   * Đổi kiểu vẽ. color, weight, dash, opacity chỉ áp cho hình; textColor, sizePx, bold, italic,
   * underline, mapLock, boxStyle chỉ áp cho chữ.
   */
  function setPaintStyle(partial = {}) {
    if (partial.color != null && String(partial.color).trim()) {
      state.paint.color = String(partial.color).trim();
    }
    if (partial.textColor != null && String(partial.textColor).trim()) {
      state.paint.textColor = String(partial.textColor).trim();
    }
    if (partial.weight != null && Number(partial.weight) > 0) {
      state.paint.weight = Number(partial.weight);
    }
    if (partial.dash != null) state.paint.dash = !!partial.dash;
    if (partial.opacity != null) {
      state.paint.opacity = Math.max(0, Math.min(1, +partial.opacity));
    }
    if (partial.sizePx != null && Number(partial.sizePx) > 0) {
      state.paint.sizePx = Number(partial.sizePx);
    }
    if (partial.bold != null) state.paint.bold = !!partial.bold;
    if (partial.italic != null) state.paint.italic = !!partial.italic;
    if (partial.underline != null) state.paint.underline = !!partial.underline;
    if (partial.mapLock != null || partial.scaleWithMap != null) {
      const on = !!(partial.scaleWithMap ?? partial.mapLock);
      state.paint.mapLock = on;
      state.paint.scaleWithMap = on;
    }
    if (partial.boxStyle != null) {
      state.paint.boxStyle = normalizeBoxStyle(partial.boxStyle);
    }
    syncDraft();
    const pick = (keys) => Object.fromEntries(keys.filter((k) => partial[k] != null).map((k) => [k, partial[k]]));
    const shapePatch = pick(['color', 'weight', 'dash', 'opacity']);
    const textPatch = pick(['sizePx', 'bold', 'italic', 'underline', 'boxStyle']);
    if (partial.textColor != null) textPatch.color = state.paint.textColor;
    const lockChanged = partial.mapLock != null || partial.scaleWithMap != null;
    const textChanged = lockChanged || Object.keys(textPatch).length > 0;
    if (texts.isEditing()) {
      if (textChanged) {
        texts.applyEditorStyle({ ...textPatch, ...(lockChanged ? { scaleWithMap: state.paint.scaleWithMap } : {}) });
      }
    } else if (state.selectedId) {
      const it = state.items.find((x) => x.id === state.selectedId);
      const isText = it?.tool === 'text';
      if (it && it.kind !== 'measure' && (isText ? textChanged : Object.keys(shapePatch).length)) {
        applyItemStyle(it, isText ? textPatch : shapePatch);
        if (isText && (lockChanged || partial.sizePx != null)) {
          applyTextMapScale(it, lockChanged ? state.paint.scaleWithMap : isTextScaleWithMap(it), {
            zoom: map.getZoom?.() ?? it.baseZoom,
            lat: it.pts?.[0]?.lat
          });
        }
        pushHistory();
        syncFeatures();
      }
    }
    notify();
    return sketchPaint();
  }

  /** Đổi khung chữ đã chọn (menu chuột phải / Sửa chữ). */
  function setSelectedTextBoxStyle(boxStyle) {
    const it = state.items.find((x) => x.id === state.selectedId);
    if (!it || it.tool !== 'text') return null;
    applyTextBoxStyle(it, boxStyle);
    state.paint.boxStyle = normalizeBoxStyle(boxStyle);
    pushHistory();
    syncFeatures();
    notify();
    return it;
  }

  /** Bật/tắt khóa tỷ lệ chữ theo bản đồ (menu chuột phải). */
  function setSelectedTextMapLock(on) {
    const it = state.items.find((x) => x.id === state.selectedId);
    if (!it || it.tool !== 'text') return null;
    const locked = !!on;
    applyTextMapScale(it, locked, {
      zoom: map.getZoom?.() ?? it.baseZoom,
      lat: it.pts?.[0]?.lat
    });
    state.paint.mapLock = locked;
    state.paint.scaleWithMap = locked;
    pushHistory();
    syncFeatures();
    notify();
    return it;
  }

  function findHitItem(e, maxPx = SELECT_HIT_PX) {
    const ll = lngLatOf(e);
    let best = null;
    let bestD = maxPx;
    for (const it of state.items) {
      if (it.tool === 'text') {
        const p = it.pts?.[0];
        if (!p) continue;
        const d = pxDist(map, ll, p);
        if (d < bestD + 12) {
          bestD = d;
          best = it;
        }
        continue;
      }
      for (const p of it.pts || []) {
        const d = pxDist(map, ll, p);
        if (d < bestD) {
          bestD = d;
          best = it;
        }
      }
      // Cạnh đường/vùng: nới hit theo từng đoạn
      const pts = it.pts || [];
      for (let i = 1; i < pts.length; i++) {
        const mid = {
          lng: (pts[i - 1].lng + pts[i].lng) / 2,
          lat: (pts[i - 1].lat + pts[i].lat) / 2
        };
        const d = pxDist(map, ll, mid);
        if (d < bestD) {
          bestD = d;
          best = it;
        }
      }
    }
    return best;
  }

  function clearSelection() {
    if (state.editSession?.isEditing()) commitEdit();
    hideLabel();
    state.selectedId = null;
    state.editSession = null;
    state.moving = null;
    container.classList.remove('tools-editing');
    map.dragPan.enable();
    syncHandles();
    syncFeatures();
    notify();
  }

  function deleteSelected() {
    if (!state.selectedId) return false;
    hideLabel();
    const gone = state.selectedId;
    state.items = state.items.filter((it) => it.id !== state.selectedId);
    state.selectedId = null;
    if (state.hoveredId === gone) state.hoveredId = null;
    state.editSession = null;
    state.moving = null;
    container.classList.remove('tools-editing');
    map.dragPan.enable();
    pushHistory();
    syncFeatures();
    syncHandles();
    applyHoverCursor(false);
    notify();
    return true;
  }

  async function onClick(e) {
    if (state.destroyed) return;
    // Không bắt click khi không ở phiên phác thảo / tool — tránh nuốt click lô.
    if (!isSketchPaletteOpen() && !state.tool && !state.sessionActive) return;
    if (texts.isEditing()) return;

    if (state.tool === 'edit-vertices' || state.tool === 'select') {
      const hit = findHitItem(e);
      if (hit) startEdit(hit.id);
      else clearSelection();
      return;
    }

    if (state.tool === 'sketch-text') {
      const ll = lngLatOf(e);
      const paint = sketchPaint();
      texts.openEditor(ll, {
        color: paint.textColor,
        sizePx: paint.sizePx,
        bold: paint.bold,
        italic: paint.italic,
        underline: paint.underline,
        mapLock: paint.mapLock,
        scaleWithMap: paint.scaleWithMap,
        baseZoom: paint.scaleWithMap ? map.getZoom?.() : undefined,
        boxStyle: paint.boxStyle
      });
      return;
    }

    if (!DRAW_TOOLS.has(state.tool)) return;

    let ll = lngLatOf(e);
    ll = await maybeSnap(ll);

    if (state.draftPts.length) {
      const last = state.draftPts[state.draftPts.length - 1];
      if (pxDist(map, ll, last) < MEASURE_DUP_PX) return;
    }

    if (
      (state.tool === 'measure-area' || state.tool === 'sketch-polygon' || state.tool === 'draw-house')
      && state.draftPts.length >= 3
      && pxDist(map, ll, state.draftPts[0]) < MEASURE_CLOSE_PX
    ) {
      await finishDraft();
      return;
    }

    clearHover();

    if (state.tool === 'sketch-point') {
      state.draftPts = [ll];
      await finishDraft();
      return;
    }

    if (state.tool === 'sketch-circle' && state.draftPts.length >= 1) {
      state.draftPts.push(ll);
      await finishDraft();
      return;
    }

    state.draftPts.push(ll);
    syncDraft();
    await refreshDraftMeasure();
  }

  async function onMove(e) {
    if (state.destroyed) return;
    if (state.moving) {
      clearHover();
      state.handleHover = null;
      onMoveShape(e);
      syncCursor();
      return;
    }
    if (state.draggingHandle) {
      clearHover();
      onHandleMove(e);
      syncCursor();
      return;
    }
    if (state.tool && DRAW_TOOLS.has(state.tool) && state.draftPts.length) {
      clearHover();
      state.handleHover = null;
      let ll = lngLatOf(e);
      ll = await maybeSnap(ll);
      state.cursor = ll;
      syncDraft();
      await refreshDraftMeasure();
      return;
    }
    // Hover núm đỉnh / midpoint khi đang sửa
    if (state.editSession?.isEditing() && (state.tool === 'edit-vertices' || state.tool === 'select')) {
      const hit = hitHandle(e);
      const nextHover = hit?.role === 'mid' ? 'mid' : hit?.role === 'vertex' ? 'vertex' : null;
      if (state.handleHover !== nextHover) {
        state.handleHover = nextHover;
        syncCursor();
      }
      if (nextHover) {
        clearHover();
        return;
      }
    } else if (state.handleHover) {
      state.handleHover = null;
      syncCursor();
    }
    updateHoverFromEvent(e);
  }

  function onMapMouseLeave() {
    clearHover();
    if (state.handleHover) {
      state.handleHover = null;
      syncCursor();
    }
  }

  function onDblClick(e) {
    if (!state.tool || !DRAW_TOOLS.has(state.tool)) return;
    e.preventDefault?.();
    finishDraft();
  }

  function onKey(e) {
    if (state.destroyed) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;

    if (e.key === 'Escape') {
      if (texts.isEditing()) {
        texts.closeEditor(false);
        return;
      }
      if (state.moving) {
        cancelMove();
        return;
      }
      if (state.editSession?.isEditing()) {
        cancelEdit();
        return;
      }
      if (state.draftPts.length) {
        state.draftPts = [];
        state.cursor = null;
        syncDraft();
        setLabel('', null);
        notify();
        return;
      }
      if (state.selectedId) {
        clearSelection();
        return;
      }
      if (state.sessionActive) {
        // Giữ palette; chỉ bỏ tool đang vẽ.
        state.tool = 'select';
        container.dataset.tool = 'select';
        notify();
        return;
      }
      deactivate();
      return;
    }
    if (e.key === 'Enter') {
      if (state.editSession?.isEditing()) {
        commitEdit();
        return;
      }
      finishDraft();
      return;
    }
    if (e.key === 'Backspace') {
      if (state.draftPts.length) {
        e.preventDefault();
        state.draftPts.pop();
        syncDraft();
        refreshDraftMeasure();
      }
      return;
    }
    if (e.key === 'Delete') {
      if (state.selectedId) {
        e.preventDefault();
        deleteSelected();
      }
    }
  }

  function pickForEdit(e) {
    const best = findHitItem(e);
    if (!best) return;
    startEdit(best.id);
  }

  function startEdit(itemId) {
    const it = state.items.find((x) => x.id === itemId);
    if (!it) return false;
    if (state.selectedId !== it.id) adoptPaintFrom(it);
    state.selectedId = it.id;
    state.sessionActive = true;
    if (it.tool === 'text' || it.tool === 'point') {
      state.editSession = null;
      state.tool = 'select';
      container.classList.add('tools-active');
      container.classList.remove('tools-editing');
      container.dataset.tool = 'select';
      map.dragPan.enable();
      syncHandles();
      syncFeatures();
      notify();
      return true;
    }
    const editTool = it.tool === 'measure-area' || it.tool === 'polygon' || it.tool === 'house'
      ? 'polygon'
      : it.tool === 'circle' ? 'circle' : 'polyline';
    state.editSession = createSketchEditSession(it.pts, editTool);
    state.editSession.select();
    state.editSession.startAdjust();
    state.tool = 'edit-vertices';
    container.classList.add('tools-active', 'tools-editing');
    container.dataset.tool = 'edit-vertices';
    map.dragPan.disable();
    syncHandles();
    syncFeatures();
    notify();
    return true;
  }

  function onMoveShape(e) {
    if (!state.moving) return;
    const ll = lngLatOf(e);
    const dLng = ll.lng - state.moving.start.lng;
    const dLat = ll.lat - state.moving.start.lat;
    const it = state.items.find((x) => x.id === state.selectedId);
    if (!it) return;
    it.pts = translatePts(state.moving.originPts, dLng, dLat);
    if (state.moving.originRing) {
      it.ring = state.moving.originRing.map(([lng, lat]) => [lng + dLng, lat + dLat]);
    }
    if (state.editSession?.isEditing()) {
      state.editSession = createSketchEditSession(it.pts, state.editSession.tool);
      state.editSession.select();
      state.editSession.startAdjust();
    }
    syncFeatures();
    syncHandles();
    notify();
  }

  function cancelMove() {
    if (!state.moving) return;
    const it = state.items.find((x) => x.id === state.selectedId);
    if (it) {
      it.pts = state.moving.originPts.map((p) => ({ ...p }));
      if (state.moving.originRing) it.ring = state.moving.originRing.map((c) => c.slice());
    }
    state.moving = null;
    state.moveReady = false;
    container.classList.remove('sketch-moving', 'sketch-dragging');
    map.dragPan.enable();
    syncFeatures();
    syncHandles();
    syncCursor();
    notify();
  }

  function finishMove() {
    if (!state.moving) return;
    state.moving = null;
    state.moveReady = false;
    container.classList.remove('sketch-moving', 'sketch-dragging');
    pushHistory();
    if (state.tool === 'edit-vertices') map.dragPan.disable();
    else map.dragPan.enable();
    syncFeatures();
    syncCursor();
    notify();
  }

  function commitEdit() {
    if (!state.editSession?.isEditing()) return;
    const pts = state.editSession.finish();
    const it = state.items.find((x) => x.id === state.selectedId);
    if (it) {
      it.pts = pts;
      measureOf(
        it.tool === 'measure-distance' ? 'measure-distance'
          : it.tool === 'measure-area' || it.tool === 'house' || it.tool === 'polygon' ? 'measure-area'
            : 'measure-distance',
        pts
      ).then((m) => {
        if (m) {
          it.label = m.label;
          state.lastLabel = m.label;
          state.lastMeasure = m;
          // Nhãn «Diện tích/Chiều dài» chỉ cho phép đo; phác thảo không để nhãn dính lại.
          if (it.kind === 'measure' && pts.length && state.selectedId === it.id) {
            setLabel(m.label, pts[pts.length - 1], false);
          }
        }
        syncFeatures();
        notify();
      });
    }
    state.editSession = null;
    hideLabel();
    syncHandles();
    container.classList.remove('tools-editing');
    map.dragPan.enable();
    pushHistory();
    syncFeatures();
  }

  function cancelEdit() {
    if (!state.editSession) return;
    try {
      if (state.editSession.isEditing()) {
        const pts = state.editSession.cancel();
        const it = state.items.find((x) => x.id === state.selectedId);
        if (it) it.pts = pts;
      }
    } catch { /* */ }
    state.editSession = null;
    hideLabel();
    syncHandles();
    syncFeatures();
    container.classList.remove('tools-editing');
    map.dragPan.enable();
    notify();
  }

  // ---- Menu chuột phải trên hình phác thảo (khớp Leaflet openShapeMenu) ----
  let sketchMenuEl = null;

  function closeSketchMenu() {
    if (!sketchMenuEl) return;
    sketchMenuEl.remove();
    sketchMenuEl = null;
    document.removeEventListener('pointerdown', onDocDownMenu, true);
    window.removeEventListener('keydown', onMenuKey, true);
  }

  function onDocDownMenu(ev) {
    if (sketchMenuEl && !sketchMenuEl.contains(ev.target)) closeSketchMenu();
  }

  function onMenuKey(ev) {
    if (ev.key === 'Escape' && sketchMenuEl) {
      closeSketchMenu();
      ev.stopPropagation();
    }
  }

  function menuBtn(box, label, cls, icon, fn) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ui-btn-format ' + cls;
    b.innerHTML = ico(icon) + label;
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      closeSketchMenu();
      try { fn(); } catch (err) { console.warn('[maplibre-tools] sketch menu', err?.message || err); }
    });
    box.appendChild(b);
    return b;
  }

  function itemRing(it) {
    if (!it) return null;
    let ring = null;
    if (it.tool === 'circle' && it.ring?.length >= 3) ring = it.ring.map((c) => [+c[0], +c[1]]);
    else if ((it.tool === 'polygon' || it.tool === 'house' || it.tool === 'measure-area') && it.pts?.length >= 3) {
      ring = it.pts.map((p) => [p.lng, p.lat]);
    }
    if (!ring) return null;
    const a = ring[0];
    const b = ring[ring.length - 1];
    if (a[0] !== b[0] || a[1] !== b[1]) ring.push([a[0], a[1]]);
    return ring.length >= 4 ? ring : null;
  }

  function planHostFacade() {
    return {
      _maplibre: map,
      getContainer: () => map.getContainer(),
      latLngToContainerPoint(ll) {
        const lat = Array.isArray(ll) ? ll[0] : ll.lat;
        const lng = Array.isArray(ll) ? ll[1] : ll.lng;
        const p = map.project([lng, lat]);
        return { x: p.x, y: p.y };
      },
      panBy(off, o) { try { map.panBy(off, o); } catch { /* */ } return this; },
      once(type, fn) { try { map.once(type, fn); } catch { /* */ } return this; }
    };
  }

  function selectForMenu(id) {
    const it = state.items.find((x) => x.id === id);
    if (!it) return null;
    if (state.selectedId !== id) {
      if (state.editSession?.isEditing()) commitEdit();
      hideLabel();
      state.selectedId = id;
      state.sessionActive = true;
      if (!state.tool) state.tool = 'select';
      container.classList.add('tools-active');
      if (!container.dataset.tool) container.dataset.tool = state.tool;
      adoptPaintFrom(it);
      syncHandles();
      syncFeatures();
      notify();
    }
    return it;
  }

  function toggleDashSelected(id) {
    const it = state.items.find((x) => x.id === id);
    if (!it || it.tool === 'text') return;
    it.dash = !it.dash;
    pushHistory();
    syncFeatures();
    notify();
  }

  function openSketchMenu(it, point) {
    closeSketchMenu();
    const box = document.createElement('div');
    box.className = 'sketch-menu maplibre-sketch-menu';
    box.setAttribute('role', 'menu');
    box.style.cssText = 'position:absolute;z-index:30;min-width:150px;padding:6px;border-radius:8px;background:rgba(15,23,42,0.96);border:1px solid rgba(148,163,184,0.35);box-shadow:0 6px 18px rgba(0,0,0,0.35);';
    const ring = itemRing(it);
    if (ring) {
      menuBtn(box, 'Xem phân tích quy hoạch', 'sketch-act', 'layers', () => {
        import('../../cadastreLayer.js').then((m) => {
          m.openMeasurePlan(ring, planHostFacade(), { title: 'Xem quy hoạch vùng phác thảo' });
        }).catch((err) => console.warn('[maplibre-tools] plan analysis', err?.message || err));
      });
    }
    if (it.tool === 'text') {
      menuBtn(box, 'Sửa chữ', 'sketch-act', 'pen', () => {
        const p = it.pts?.[0];
        if (!p) return;
        texts.openEditor(p, {
          itemId: it.id,
          text: it.text,
          color: it.color,
          sizePx: it.sizePx,
          bold: it.bold,
          italic: it.italic,
          underline: it.underline,
          mapLock: it.mapLock,
          scaleWithMap: it.scaleWithMap,
          baseZoom: it.baseZoom,
          heightM: it.heightM,
          boxStyle: it.boxStyle,
          pointerLngLat: it.pointerLngLat
        });
      });
      const mapLocked = isTextScaleWithMap(it);
      menuBtn(
        box,
        mapLocked ? 'Mở khóa tỷ lệ bản đồ' : 'Khóa tỷ lệ theo bản đồ',
        'sketch-act',
        mapLocked ? 'check' : 'pen',
        () => {
          selectForMenu(it.id);
          setSelectedTextMapLock(!mapLocked);
        }
      );
      const bs = normalizeBoxStyle(it.boxStyle);
      if (bs !== 'box') {
        menuBtn(box, bs === 'none' ? 'Thêm khung hộp' : 'Đổi thành khung hộp', 'sketch-act', 'pen', () => {
          selectForMenu(it.id);
          setSelectedTextBoxStyle('box');
        });
      }
      if (bs !== 'callout') {
        menuBtn(box, bs === 'none' ? 'Thêm Callout mũi nhọn' : 'Đổi thành Callout', 'sketch-act', 'pen', () => {
          selectForMenu(it.id);
          setSelectedTextBoxStyle('callout');
        });
      }
      if (bs !== 'none') {
        menuBtn(box, 'Bỏ khung', 'sketch-act', 'pen', () => {
          selectForMenu(it.id);
          setSelectedTextBoxStyle('none');
        });
      }
    } else if (it.tool !== 'point') {
      const editing = state.selectedId === it.id && !!state.editSession?.isEditing();
      if (editing) {
        menuBtn(box, 'Xong', 'sketch-act', 'check', () => {
          commitEdit();
          hideLabel();
        });
      } else {
        menuBtn(box, 'Điều chỉnh', 'sketch-act', 'pen', () => { startEdit(it.id); });
      }
    }
    if (it.tool !== 'text' && it.kind !== 'measure') {
      menuBtn(box, it.dash ? 'Đổi nét liền' : 'Đổi nét đứt', 'sketch-act', 'pen', () => toggleDashSelected(it.id));
    }
    if (it.kind !== 'measure') {
      menuBtn(box, 'Di chuyển', 'sketch-act', 'move', () => {
        selectForMenu(it.id);
        state.moveReady = true;
        container.classList.add('sketch-moving');
        clearInlineCanvasCursor(map);
        syncCursor();
      });
      menuBtn(box, 'Xóa hình này', 'sketch-del', 'trash', () => {
        if (state.selectedId !== it.id) state.selectedId = it.id;
        deleteSelected();
      });
    }
    const rect = container.getBoundingClientRect();
    box.style.left = Math.max(4, point.x) + 'px';
    box.style.top = Math.max(4, point.y) + 'px';
    box.addEventListener('contextmenu', (ev) => ev.preventDefault());
    container.appendChild(box);
    const br = box.getBoundingClientRect();
    if (br.right > rect.right - 4) box.style.left = Math.max(4, point.x - br.width) + 'px';
    if (br.bottom > rect.bottom - 4) box.style.top = Math.max(4, point.y - br.height) + 'px';
    sketchMenuEl = box;
    setTimeout(() => {
      if (sketchMenuEl !== box) return;
      document.addEventListener('pointerdown', onDocDownMenu, true);
      window.addEventListener('keydown', onMenuKey, true);
    }, 0);
  }

  /**
   * Chuột phải mousedown trên tip/box: chuẩn bị kéo (chỉ dịch sau ≥5px).
   * Click phải ngắn → contextmenu mở menu; kéo thật → nuốt menu.
   */
  function onDomPointerDown(ev) {
    if (state.destroyed || ev.button !== 2) return;
    if (ev.target?.closest?.('.maplibre-sketch-menu, .map-ctx-menu')) return;
    const frameHit = classifyTextRightClickTarget(ev.target);
    if (!frameHit) return;
    const textId = ev.target?.closest?.('[data-sketch-id]')?.dataset?.sketchId;
    const it = textId ? state.items.find((x) => x.id === textId) : null;
    if (!it || it.tool !== 'text') return;
    const style = normalizeBoxStyle(it.boxStyle);
    const canDragTip = frameHit === 'tip' && style === 'callout';
    const canDragBox = frameHit === 'box' && (style === 'box' || style === 'callout');
    if (!(canDragTip || canDragBox)) return;
    if (!(state.sessionActive || state.tool || state.selectedId === it.id)) return;
    selectForMenu(it.id);
    texts.beginRightClickDrag?.(it.id, frameHit, ev);
  }

  function onDomContextMenu(ev) {
    if (state.destroyed) return;
    if (ev.target?.closest?.('.maplibre-sketch-menu, .map-ctx-menu')) return;
    // Đã kéo chuột phải ≥ ngưỡng → nuốt contextmenu, không mở menu / không dịch thêm.
    if (texts.wasRightDragActivated?.()) {
      ev.preventDefault();
      ev.stopPropagation();
      ev._sketchHandled = true;
      return;
    }
    const rect = container.getBoundingClientRect();
    const point = { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
    let ll;
    try {
      const u = map.unproject([point.x, point.y]);
      ll = { lng: u.lng, lat: u.lat };
    } catch { return; }
    // Đang chấm nét: chuột phải xóa đỉnh nháp gần con trỏ (như Leaflet).
    if (state.tool && DRAW_TOOLS.has(state.tool) && state.draftPts.length) {
      const idx = nearestDraftIndex(map, state.draftPts, ll);
      if (idx >= 0) {
        ev.preventDefault();
        ev.stopPropagation();
        ev._sketchHandled = true;
        state.draftPts.splice(idx, 1);
        syncDraft();
        if (!state.draftPts.length) hideLabel();
        else refreshDraftMeasure();
        notify();
      }
      return;
    }
    const textId = ev.target?.closest?.('[data-sketch-id]')?.dataset?.sketchId;
    let it = textId ? state.items.find((x) => x.id === textId) : null;
    if (!it) it = hitSketchItemAt(map, state.items, ll, 10);
    if (!it) return;
    ev.preventDefault();
    ev.stopPropagation();
    ev._sketchHandled = true;
    // Hủy pending kéo phải (chưa vượt ngưỡng) để không nuốt / lệch menu.
    if (texts.isFrameDragging?.() !== true) texts.endFrameDrag?.(false);
    closeSketchMenu();
    // Click chuột phải bình thường (kể cả chữ có box/callout): LUÔN mở menu.
    const target = selectForMenu(it.id) || it;
    openSketchMenu(target, point);
  }
  function hitHandle(e) {
    if (!state.editSession?.isEditing()) return null;
    const ll = lngLatOf(e);
    const pts = state.editSession.workingPts();
    let best = null;
    let bestD = VERTEX_HIT_PX;
    pts.forEach((p, i) => {
      const d = pxDist(map, ll, p);
      if (d < bestD) {
        bestD = d;
        best = { role: 'vertex', index: i };
      }
    });
    if (best) return best;
    for (const mid of segmentMidpoints(
      pts,
      state.editSession.tool === 'measure-area' ? 'polygon' : state.editSession.tool
    )) {
      const d = pxDist(map, ll, mid.at);
      if (d < bestD) {
        bestD = d;
        best = { role: 'mid', insertAt: mid.insertAt };
      }
    }
    return best;
  }

  function onHandleDown(e) {
    if (state.tool !== 'edit-vertices' && state.tool !== 'select' && !state.moveReady) return;
    if (!state.selectedId) return;
    const hit = hitHandle(e);
    if (hit) {
      e.preventDefault?.();
      clearHover();
      state.draggingHandle = hit;
      state.handleHover = hit.role === 'mid' ? 'mid' : 'vertex';
      map.dragPan.disable();
      syncCursor();
      return;
    }
    // Kéo cả hình (không trúng núm đỉnh)
    const it = state.items.find((x) => x.id === state.selectedId);
    if (!it) return;
    const near = findHitItem(e, SELECT_HIT_PX + 10);
    if (!near || near.id !== it.id) return;
    e.preventDefault?.();
    clearHover();
    state.moving = {
      start: lngLatOf(e),
      originPts: (it.pts || []).map((p) => ({ lat: p.lat, lng: p.lng })),
      originRing: it.ring ? it.ring.map((c) => (Array.isArray(c) ? c.slice() : c)) : null
    };
    container.classList.add('sketch-moving', 'sketch-dragging');
    map.dragPan.disable();
    syncCursor();
  }

  async function onHandleMove(e) {
    if (!state.draggingHandle || !state.editSession) return;
    let ll = lngLatOf(e);
    ll = await maybeSnap(ll);
    const h = state.draggingHandle;
    if (h.role === 'mid') {
      state.editSession.insertMidpoint(h.insertAt, ll);
      state.draggingHandle = { role: 'vertex', index: h.insertAt };
    } else {
      state.editSession.dragVertex(h.index, ll);
    }
    const it = state.items.find((x) => x.id === state.selectedId);
    if (it) it.pts = state.editSession.workingPts();
    syncFeatures();
    syncHandles();
    const m = await measureOf(
      it?.tool === 'measure-area' || it?.tool === 'house' || it?.tool === 'polygon'
        ? 'measure-area'
        : 'measure-distance',
      it?.pts || []
    );
    if (m && it?.pts?.length) {
      it.label = m.label;
      setLabel(m.label, it.pts[it.pts.length - 1], true);
      state.lastMeasure = m;
    }
    notify();
  }

  function onHandleUp() {
    if (state.moving) {
      finishMove();
      return;
    }
    if (!state.draggingHandle) return;
    state.draggingHandle = null;
    container.classList.remove('sketch-dragging');
    syncCursor();
    if (state.editSession?.isEditing()) pushHistory();
    {
      const sel = state.items.find((x) => x.id === state.selectedId);
      if (!sel || sel.kind !== 'measure') hideLabel();
    }
    if (state.tool === 'edit-vertices') {
      /* giữ dragPan tắt đến khi Esc/Enter */
    } else {
      map.dragPan.enable();
    }
  }

  /** Xóa nét đo + nhãn + đỉnh; giữ sketch/nhà. Khớp Leaflet wipeMeasure / ui-spec. */
  function clearMeasureGraphics() {
    const next = withoutMeasureItems(state.items);
    const dropped = next.length !== state.items.length;
    state.items = next;
    if (state.selectedId && !state.items.some((it) => it.id === state.selectedId)) {
      state.selectedId = null;
      state.editSession = null;
    }
    if (state.hoveredId && !state.items.some((it) => it.id === state.hoveredId)) {
      state.hoveredId = null;
      applyHoverCursor(false);
    }
    state.draftPts = [];
    state.cursor = null;
    state.lastMeasure = null;
    clearSnapMark();
    syncDraft();
    if (dropped) syncFeatures();
    syncHandles();
    setLabel('', null);
  }

  function activate(toolName) {
    if (state.destroyed) return false;
    const tool = normalizeTool(toolName);
    if (!tool) return false;
    // Bấm lại nút đo đang bật → xóa mọi phép đo và tắt (ui-spec).
    if (isMeasureTool(tool) && state.tool === tool) {
      clearMeasureGraphics();
      deactivate();
      return false;
    }
    if (state.tool && state.tool !== tool) {
      state.draftPts = [];
      state.cursor = null;
      if (state.editSession?.isEditing()) commitEdit();
      // Đổi tool khác (area/select/sketch) hoặc đổi loại đo → gỡ nét đo cũ.
      if (isMeasureTool(state.tool) || isMeasureTool(tool)) clearMeasureGraphics();
    } else if (isMeasureTool(tool) && state.items.some(isMeasureItem)) {
      clearMeasureGraphics();
    }
    state.tool = tool;
    if (SESSION_TOOLS.has(tool) || tool === 'select') state.sessionActive = true;
    raiseToolLayers();
    container.classList.add('tools-active');
    container.dataset.tool = tool;
    if (tool === 'edit-vertices') {
      container.classList.add('tools-editing');
    } else {
      container.classList.remove('tools-editing');
      map.dragPan.enable();
    }
    // Tắt double-click zoom khi đo/vẽ/chữ (khớp Leaflet)
    if (DRAW_TOOLS.has(tool) || tool === 'sketch-text') {
      map.doubleClickZoom?.disable?.();
    }
    if (tool === 'sketch-text') container.classList.add('sketch-text-mode');
    else container.classList.remove('sketch-text-mode');
    if (!DRAW_CURSOR_TOOLS.has(tool) && tool !== 'sketch-text') {
      state.snapped = false;
      setSketchSnapped(container, false);
    }
    state.moveReady = false;
    state.handleHover = null;
    clearInlineCanvasCursor(map);
    syncDraft();
    syncCursor();
    notify();
    return true;
  }

  function setSessionActive(on) {
    state.sessionActive = !!on;
    if (on) {
      container.classList.add('tools-active');
      if (!state.tool) {
        state.tool = 'select';
        container.dataset.tool = 'select';
      }
    } else if (!state.tool || state.tool === 'select') {
      state.tool = null;
      delete container.dataset.tool;
      container.classList.remove('tools-active', 'tools-editing', 'sketch-text-mode');
      clearSelection();
    }
    notify();
    return state.sessionActive;
  }

  function deactivate() {
    if (state.destroyed) return;
    const wasMeasure = isMeasureTool(state.tool);
    if (texts.isEditing()) texts.closeEditor(false);
    if (state.editSession?.isEditing()) {
      if (wasMeasure || isMeasureItem(state.items.find((it) => it.id === state.selectedId))) {
        cancelEdit();
      } else {
        commitEdit();
      }
    }
    if (wasMeasure) clearMeasureGraphics();
    state.tool = null;
    state.sessionActive = false;
    state.draftPts = [];
    state.cursor = null;
    state.selectedId = null;
    state.hoveredId = null;
    state.editSession = null;
    state.moving = null;
    clearSnapMark();
    syncDraft();
    syncHandles();
    syncFeatures();
    state.moveReady = false;
    state.handleHover = null;
    state.snapped = false;
    setSketchSnapped(container, false);
    applyHoverCursor();
    container.classList.remove(
      'tools-active', 'tools-editing', 'sketch-text-mode', 'sketch-moving',
      'sketch-dragging', 'map-cursor-pointer', 'map-cursor-move',
      'sketch-handle-vertex-hover', 'sketch-handle-mid-hover', 'sketch-snapped'
    );
    container.style.cursor = '';
    clearInlineCanvasCursor(map);
    delete container.dataset.tool;
    hideLabel();
    map.dragPan.enable();
    map.doubleClickZoom?.enable?.();
    notify();
  }

  function destroy() {
    if (state.destroyed) return;
    deactivate();
    panCursor?.destroy?.();
    map.off('click', onClick);
    map.off('mousemove', onMove);
    map.off('mouseout', onMapMouseLeave);
    map.off('dblclick', onDblClick);
    map.off('mousedown', onHandleDown);
    map.off('mouseup', onHandleUp);
    container.removeEventListener('contextmenu', onDomContextMenu, true);
    container.removeEventListener('pointerdown', onDomPointerDown, true);
    try { map.getCanvas()?.removeEventListener('mouseleave', onMapMouseLeave); } catch { /* */ }
    map.off('move', onMapMoveLabel);
    map.off('movestart', closeSketchMenu);
    closeSketchMenu();
    window.removeEventListener('keydown', onKey);
    texts.destroy();
    removeToolLayers(map);
    clearGeorefImage(map);
    labelEl?.remove();
    labelEl = null;
    state.items = [];
    state.hoveredId = null;
    state.destroyed = true;
    if (ownGeo) geo.dispose?.();
    container.classList.remove(
      'maplibre-tools', 'tools-active', 'tools-editing', 'sketch-text-mode',
      'sketch-moving', 'sketch-dragging', 'map-cursor-pointer', 'map-cursor-move',
      'sketch-handle-vertex-hover', 'sketch-handle-mid-hover', 'sketch-snapped', 'map-panning'
    );
    container.style.cursor = '';
    clearInlineCanvasCursor(map);
  }

  // Bind
  map.on('click', onClick);
  map.on('mousemove', onMove);
  map.on('mouseout', onMapMouseLeave);
  try { map.getCanvas()?.addEventListener('mouseleave', onMapMouseLeave); } catch { /* */ }
  map.on('dblclick', onDblClick);
  map.on('mousedown', onHandleDown);
  map.on('mouseup', onHandleUp);
  container.addEventListener('pointerdown', onDomPointerDown, true);
  container.addEventListener('contextmenu', onDomContextMenu, true);
  map.on('move', onMapMoveLabel);
  map.on('movestart', closeSketchMenu);
  window.addEventListener('keydown', onKey);
  const panCursor = bindMapPanCursor(map, container, () => {
    const t = state.tool;
    return !!(t && (DRAW_CURSOR_TOOLS.has(t) || t === 'sketch-text'));
  });
  clearInlineCanvasCursor(map);
  syncCursor();

  const api = {
    activate,
    deactivate,
    destroy,

    getTool: () => state.tool,
    getHoveredId: () => state.hoveredId,
    syncCursor,
    isHoverBlocked: () => hoverBlocked(),
    getItems: () => state.items.slice(),
    getDraftPts: () => state.draftPts.slice(),
    getLabel: () => state.lastLabel,
    getLastMeasure: () => state.lastMeasure,
    getPaintStyle: () => sketchPaint(),
    setPaintStyle,
    undo() {
      return restoreHistory(state.historyIndex - 1);
    },
    redo() {
      return restoreHistory(state.historyIndex + 1);
    },
    canUndo: () => state.historyIndex > 0,
    canRedo: () => state.historyIndex < state.history.length - 1,

    /** Đặt / thay FeatureCollection đỉnh bắt dính (lô/thửa). */
    setSnapTargets(fc) {
      snapVerts = collectSnapVertices(fc || EMPTY_FC);
    },
    setSnapToleranceM(m) {
      snapToleranceM = Number(m) || DEFAULT_SNAP_TOLERANCE_M;
    },

    /** Nhập loạt từ KML/KMZ/DXF (một bước history). */
    async importItems(shapes) {
      const list = shapes || [];
      if (!list.length) return { count: 0 };
      const paint = sketchPaint();
      const added = [];
      for (const s of list) {
        const c = (s.color != null && String(s.color).trim())
          ? String(s.color).trim()
          : (s.tool === 'text' ? paint.textColor : paint.color);
        const w = s.weight != null ? s.weight : paint.weight;
        if (s.tool === 'text') {
          const p = s.pts?.[0] || { lat: 0, lng: 0 };
          const zoom = map.getZoom?.() ?? 0;
          const itTxt = makeTextItem({
            id: nextId('txt'),
            lng: +p.lng,
            lat: +p.lat,
            text: s.text || '',
            color: c,
            sizePx: s.sizePx || paint.sizePx || 16,
            opacity: 1,
            bold: s.bold,
            italic: s.italic,
            underline: s.underline,
            mapLock: s.mapLock ?? s.scaleWithMap,
            scaleWithMap: s.scaleWithMap ?? s.mapLock,
            baseZoom: s.baseZoom,
            heightM: s.heightM,
            boxStyle: s.boxStyle,
            pointerLngLat: s.pointerLngLat
          });
          if (isTextScaleWithMap(itTxt) && !(itTxt.heightM > 0)) {
            applyTextMapScale(itTxt, true, { zoom: itTxt.baseZoom ?? zoom, lat: +p.lat });
          }
          added.push(itTxt);
          continue;
        }
        const pts = (s.pts || []).map((p) => ({ lat: +p.lat, lng: +p.lng }));
        const it = {
          id: nextId('item'),
          tool: s.tool || 'polyline',
          kind: 'sketch',
          pts,
          color: c,
          weight: w,
          dash: !!s.dash,
          opacity: paint.opacity == null ? 1 : +paint.opacity,
          ring: s.ring
        };
        if (it.tool === 'circle' && pts.length >= 2 && !it.ring?.length) {
          try {
            const len = await geo.pathLengthLeaflet([
              [pts[0].lng, pts[0].lat],
              [pts[1].lng, pts[1].lat]
            ]);
            const circle = await geo.circle([pts[0].lng, pts[0].lat], len.meters);
            it.ring = circle.ring;
          } catch (err) {
            console.warn('[maplibre-tools] import circle', err?.message || err);
          }
        }
        added.push(it);
      }
      state.items.push(...added);
      pushHistory();
      state.selectedId = added[added.length - 1]?.id || null;
      syncFeatures();
      syncHandles();
      setLabel('', null);
      notify();
      return { count: added.length };
    },

    /** Thêm hình có sẵn (test / clone). */
    addItem(raw) {
      let it;
      if (raw.tool === 'text') {
        const p = (raw.pts || [])[0] || { lat: raw.lat, lng: raw.lng };
        it = makeTextItem({
          id: raw.id || nextId('txt'),
          lng: p.lng != null ? +p.lng : +p[0],
          lat: p.lat != null ? +p.lat : +p[1],
          text: raw.text || '',
          color: raw.color || DEFAULT_SKETCH_COLOR,
          sizePx: raw.sizePx,
          bold: raw.bold,
          italic: raw.italic,
          underline: raw.underline,
          opacity: raw.opacity,
          mapLock: raw.mapLock ?? raw.scaleWithMap,
          scaleWithMap: raw.scaleWithMap ?? raw.mapLock,
          baseZoom: raw.baseZoom,
          heightM: raw.heightM,
          boxStyle: raw.boxStyle,
          pointerLngLat: raw.pointerLngLat,
          boxFill: raw.boxFill,
          boxOpacity: raw.boxOpacity
        });
      } else {
        it = {
          id: raw.id || nextId('item'),
          tool: raw.tool || 'polyline',
          kind: raw.kind || 'sketch',
          pts: (raw.pts || []).map((p) => ({
            lat: p.lat != null ? +p.lat : +p[1],
            lng: p.lng != null ? +p.lng : +p[0]
          })),
          color: raw.color || DEFAULT_SKETCH_COLOR,
          weight: raw.weight,
          dash: raw.dash,
          opacity: raw.opacity == null ? 1 : +raw.opacity,
          label: raw.label || '',
          name: raw.name,
          ring: raw.ring
        };
      }
      state.items.push(it);
      pushHistory();
      syncFeatures();
      notify();
      return it;
    },

    clearItems() {
      state.items = [];
      state.selectedId = null;
      state.hoveredId = null;
      state.editSession = null;
      pushHistory();
      syncFeatures();
      syncHandles();
      applyHoverCursor(false);
      setLabel('', null);
      notify();
    },

    /** Xóa mọi phép đo (giữ sketch); dùng khi tắt tool đo. */
    clearMeasure() {
      clearMeasureGraphics();
      notify();
    },

    setSessionActive,
    isSessionActive: () => !!state.sessionActive,
    isSketchSessionActive: isSketchPaletteOpen,
    getSelectedId: () => state.selectedId,
    clearSelection,
    deleteSelected,
    startEdit,
    commitEdit,
    cancelEdit,
    TEXT_SIZES,

    async exportKml() {
      return buildKml(toSketchItems(state.items));
    },

    exportKmz() {
      return kmzBytesFromKmlText(buildKml(toSketchItems(state.items)));
    },

    /**
     * Xuất DXF qua Worker sketchItemsToVn2000 (mặc định HUE_3 = 107°).
     * @param {string} [crs='HUE_3']
     */
    async exportDxf(crs = 'HUE_3') {
      const items = toSketchItems(state.items);
      const packed = await geo.cadExport(items, crs);
      // cadExport trả { entities, layers, crs, ... } trong result
      const body = {
        layers: packed.layers || packed.result?.layers,
        entities: packed.entities || packed.result?.entities || [],
        crs: packed.crs || packed.result?.crs
      };
      // Fallback sync
      if (!body.entities.length && geo.sync?.sketchItemsToVn2000) {
        const syncPacked = geo.sync.sketchItemsToVn2000(items, crs);
        return {
          text: buildDxfFromVn2000(syncPacked),
          packed: syncPacked,
          filenames: suggestedFilenames()
        };
      }
      return {
        text: buildDxfFromVn2000(body),
        packed: body,
        filenames: suggestedFilenames()
      };
    },

    /** API scanGeoref → image 4 góc. */
    setGeorefImage: (cfg) => setGeorefImage(map, cfg),
    clearGeorefImage: () => clearGeorefImage(map),
    cornersToMapLibre,
    imagePixelToLngLat: (corners, pixel, imageSize) =>
      imagePixelToLngLat(map, corners, pixel, imageSize),

    formatMeasureLabel,
    formatLengthLabel,
    formatAreaLabel,
    fmtNum,
    geo,
    sources: SRC,
    layers: LAYER,
    georefIds: GEOREF_IDS,

    /** Hook test: mô phỏng click không qua sự kiện DOM. */
    async __testClick(lng, lat) {
      await onClick({ lngLat: { lng, lat } });
    },
    async __testMove(lng, lat) {
      await onMove({ lngLat: { lng, lat } });
    },
    async __testFinish() {
      return finishDraft();
    },
    __testLabelVisible() {
      return !!(labelEl && labelEl.isConnected && labelEl.style.display !== 'none');
    },
    __testSketchMenuOpen() {
      return !!sketchMenuEl;
    }
  };

  // Expose cho smoke / boot tạm
  if (typeof window !== 'undefined') {
    window.__maplibreTools = api;
  }

  return api;
}

export {
  formatMeasureLabel,
  formatLengthLabel,
  formatAreaLabel,
  fmtNum,
  buildKml,
  buildDxfFromVn2000,
  toSketchItems,
  setGeorefImage,
  clearGeorefImage,
  cornersToMapLibre,
  imagePixelToLngLat,
  TOOL_ALIASES,
  SRC,
  LAYER,
  isMeasureTool,
  isMeasureItem,
  withoutMeasureItems
};
