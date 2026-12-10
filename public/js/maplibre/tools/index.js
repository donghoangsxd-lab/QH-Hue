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
import {
  SRC,
  LAYER,
  TOOL_ALIASES,
  DRAW_TOOLS,
  MEASURE_DUP_PX,
  MEASURE_CLOSE_PX,
  VERTEX_HIT_PX,
  DEFAULT_SKETCH_COLOR,
  MEASURE_COLOR,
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

function itemToFeatures(it) {
  const color = it.color || (it.kind === 'measure' ? MEASURE_COLOR : DEFAULT_SKETCH_COLOR);
  const isMeasure = it.kind === 'measure' || String(it.tool || '').startsWith('measure');
  const base = {
    id: it.id,
    kind: it.kind || it.tool,
    tool: it.tool,
    color,
    weight: it.weight || (isMeasure ? 5 : 3),
    dash: !!it.dash,
    label: it.label || '',
    selected: !!it.selected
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
    draftPts: [],
    cursor: null,
    items: [],
    selectedId: null,
    editSession: null,
    draggingHandle: null,
    destroyed: false,
    lastLabel: '',
    lastMeasure: null,
    paint: {
      color: opts.color || DEFAULT_SKETCH_COLOR,
      weight: Number(opts.weight) > 0 ? Number(opts.weight) : 3,
      dash: !!opts.dash
    },
    history: [[]],
    historyIndex: 0
  };

  function sketchPaint() {
    return {
      color: state.paint.color || DEFAULT_SKETCH_COLOR,
      weight: Number(state.paint.weight) > 0 ? Number(state.paint.weight) : 3,
      dash: !!state.paint.dash
    };
  }

  function cloneItems(list) {
    return (list || []).map((it) => ({
      ...it,
      pts: (it.pts || []).map((p) => ({ lat: +p.lat, lng: +p.lng })),
      ring: it.ring ? it.ring.map((c) => (Array.isArray(c) ? c.slice() : c)) : it.ring
    }));
  }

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
    state.editSession = null;
    syncFeatures();
    syncHandles();
    notify();
    return true;
  }

  const container = map.getContainer();
  container.classList.add('maplibre-tools');

  let labelEl = null;
  function ensureLabelEl() {
    if (labelEl) return labelEl;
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
      el.style.display = 'none';
      el.innerHTML = '';
      return;
    }
    el.innerHTML = measureLabelHtml(text, { live });
    const p = map.project([lngLat.lng, lngLat.lat]);
    el.style.display = 'block';
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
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
    if (tool === 'measure-distance' || tool === 'sketch-line') {
      if (pts.length < 2) return null;
      const coords = pts.map((p) => [p.lng, p.lat]);
      const res = await geo.length(coords);
      const meters = res.meters;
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
      features: state.items.flatMap(itemToFeatures)
    };
    writeSource(map, SRC.features, fc);
    // Lớp quy hoạch/infra có thể thêm sau slot-tools — đưa nét phác thảo lên trên.
    raiseToolLayers();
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
    const color = state.tool.startsWith('measure')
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
  }

  async function maybeSnap(ll) {
    if (!snapVerts.length) return ll;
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
      item = {
        id: nextId('line'),
        tool: 'polyline',
        kind: 'sketch',
        pts,
        color: paint.color,
        weight: paint.weight,
        dash: paint.dash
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
      // Luôn ghi hình (kể cả khi đo/vòng lỗi) — màu/nét đã gắn từ paint.
      state.items.push(item);
      pushHistory();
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

  function setPaintStyle(partial = {}) {
    if (partial.color != null && String(partial.color).trim()) {
      state.paint.color = String(partial.color).trim();
    }
    if (partial.weight != null && Number(partial.weight) > 0) {
      state.paint.weight = Number(partial.weight);
    }
    if (partial.dash != null) state.paint.dash = !!partial.dash;
    // Đổi màu/nét đang vẽ (draft) ngay.
    syncDraft();
    // Đổi luôn hình đang chọn (khớp Leaflet sketchLayer applyColor).
    if (state.selectedId) {
      const it = state.items.find((x) => x.id === state.selectedId);
      if (it && it.kind !== 'measure') {
        it.color = state.paint.color;
        it.weight = state.paint.weight;
        it.dash = state.paint.dash;
        syncFeatures();
      }
    }
    notify();
    return sketchPaint();
  }

  async function onClick(e) {
    if (state.destroyed || !state.tool) return;
    if (state.tool === 'edit-vertices') {
      pickForEdit(e);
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
    if (state.destroyed || !state.tool) return;
    if (state.draggingHandle) {
      onHandleMove(e);
      return;
    }
    if (!DRAW_TOOLS.has(state.tool) || !state.draftPts.length) return;
    let ll = lngLatOf(e);
    ll = await maybeSnap(ll);
    state.cursor = ll;
    syncDraft();
    await refreshDraftMeasure();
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
        state.items = state.items.filter((it) => it.id !== state.selectedId);
        state.selectedId = null;
        state.editSession = null;
        syncFeatures();
        syncHandles();
        notify();
      }
    }
  }

  function pickForEdit(e) {
    const ll = lngLatOf(e);
    // Chọn item gần nhất theo hit pixel
    let best = null;
    let bestD = MEASURE_CLOSE_PX + 8;
    for (const it of state.items) {
      for (const p of it.pts || []) {
        const d = pxDist(map, ll, p);
        if (d < bestD) {
          bestD = d;
          best = it;
        }
      }
    }
    if (!best) return;
    startEdit(best.id);
  }

  function startEdit(itemId) {
    const it = state.items.find((x) => x.id === itemId);
    if (!it) return false;
    const editTool = it.tool === 'measure-area' || it.tool === 'polygon' || it.tool === 'house'
      ? 'polygon'
      : it.tool === 'circle' ? 'circle' : 'polyline';
    state.selectedId = it.id;
    state.editSession = createSketchEditSession(it.pts, editTool);
    state.editSession.select();
    state.editSession.startAdjust();
    state.tool = 'edit-vertices';
    container.classList.add('tools-editing');
    map.dragPan.disable();
    syncHandles();
    notify();
    return true;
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
          if (pts.length) setLabel(m.label, pts[pts.length - 1], false);
        }
        syncFeatures();
        notify();
      });
    }
    state.editSession = null;
    syncHandles();
    container.classList.remove('tools-editing');
    map.dragPan.enable();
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
    syncHandles();
    syncFeatures();
    container.classList.remove('tools-editing');
    map.dragPan.enable();
    notify();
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
    if (state.tool !== 'edit-vertices') return;
    const hit = hitHandle(e);
    if (!hit) return;
    e.preventDefault?.();
    state.draggingHandle = hit;
    map.dragPan.disable();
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
    if (!state.draggingHandle) return;
    state.draggingHandle = null;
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
    raiseToolLayers();
    container.classList.add('tools-active');
    container.dataset.tool = tool;
    if (tool === 'edit-vertices') {
      container.classList.add('tools-editing');
    } else {
      container.classList.remove('tools-editing');
      map.dragPan.enable();
    }
    // Tắt double-click zoom khi đo/vẽ (khớp Leaflet)
    if (DRAW_TOOLS.has(tool)) {
      map.doubleClickZoom?.disable?.();
    }
    syncDraft();
    notify();
    return true;
  }

  function deactivate() {
    if (state.destroyed) return;
    const wasMeasure = isMeasureTool(state.tool);
    if (state.editSession?.isEditing()) {
      if (wasMeasure || isMeasureItem(state.items.find((it) => it.id === state.selectedId))) {
        cancelEdit();
      } else {
        commitEdit();
      }
    }
    if (wasMeasure) clearMeasureGraphics();
    state.tool = null;
    state.draftPts = [];
    state.cursor = null;
    clearSnapMark();
    syncDraft();
    container.classList.remove('tools-active', 'tools-editing');
    delete container.dataset.tool;
    map.dragPan.enable();
    map.doubleClickZoom?.enable?.();
    notify();
  }

  function destroy() {
    if (state.destroyed) return;
    deactivate();
    map.off('click', onClick);
    map.off('mousemove', onMove);
    map.off('dblclick', onDblClick);
    map.off('mousedown', onHandleDown);
    map.off('mouseup', onHandleUp);
    window.removeEventListener('keydown', onKey);
    removeToolLayers(map);
    clearGeorefImage(map);
    labelEl?.remove();
    labelEl = null;
    state.items = [];
    state.destroyed = true;
    if (ownGeo) geo.dispose?.();
    container.classList.remove('maplibre-tools', 'tools-active', 'tools-editing');
  }

  // Bind
  map.on('click', onClick);
  map.on('mousemove', onMove);
  map.on('dblclick', onDblClick);
  map.on('mousedown', onHandleDown);
  map.on('mouseup', onHandleUp);
  window.addEventListener('keydown', onKey);

  const api = {
    activate,
    deactivate,
    destroy,

    getTool: () => state.tool,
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

    /** Thêm hình có sẵn (test / clone). */
    addItem(raw) {
      const it = {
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
        label: raw.label || '',
        name: raw.name,
        ring: raw.ring
      };
      state.items.push(it);
      pushHistory();
      syncFeatures();
      notify();
      return it;
    },

    clearItems() {
      state.items = [];
      state.selectedId = null;
      state.editSession = null;
      pushHistory();
      syncFeatures();
      syncHandles();
      setLabel('', null);
      notify();
    },

    /** Xóa mọi phép đo (giữ sketch); dùng khi tắt tool đo. */
    clearMeasure() {
      clearMeasureGraphics();
      notify();
    },

    startEdit,
    commitEdit,
    cancelEdit,

    async exportKml() {
      return buildKml(toSketchItems(state.items));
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
