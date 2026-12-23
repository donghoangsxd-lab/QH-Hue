// Phác thảo: một lớp phủ phiên duy nhất (như trục 7 tạm) trên mọi trục A–F.
// Hình chỉ nằm trong bộ nhớ trang: không gửi máy chủ, không ghi Sheet / bucket / localStorage → người khác không thấy,
// đóng hoặc tải lại trang là mất; nút Lưu tải về máy file KML / KMZ / DXF (sketchExport.js).
// Admin: «Dự án» ghi vùng (đa giác / vòng tròn) thành dự án F → Đang nghiên cứu rồi xóa toàn bộ hình phiên.
// Mỗi hình có một sketch dùng chung và view trên cả bản đồ HT lẫn QH (đổi trục / HT–QH / chia đôi vẫn thấy).
import { state } from './state.js';
import { canAdminAxis } from './authRole.js';
import { map, deleteSelectedMeasure, drawToolRenderer, DRAW_TOOL_PANE, ensureDrawMarkPane, getSketchCloneSources, isShiftClick } from './mapEngine.js';
import { planMap, shownMaps, isSplitOn, getSplitKind, onViewChange } from './planMap.js';
import { isMapDragClick } from './mapGesture.js';
import { escapeHtml, fmtNum, announceTool, announceFloat, showToast, FLOAT_OPEN_EVENT, TOOL_START_EVENT, DRAW_SELECT_EVENT } from './utils.js';
import { kmlTextFromFile, sketchShapesFromKml, KML_MAX_BYTES } from './kmlLoad.js';
import { setDrawAssist } from './drawAssist.js';
import { attachTelex } from './telex.js';
import { exportKml, exportKmz, exportDxf, sketchShapesFromDxf, densifySpline } from './sketchExport.js';
import { createSketchEditSession, isVertexShape } from './sketchEdit.js';
import { createVertexHandles, vertexMenuButton as menuButton } from './vertexHandles.js';
import { createInvestFromSketch } from './investLayer.js';
import { ctptnoSketchArmed, takeCtptnoSketch, saveCtptnoEdit } from './chuongTrinhEdit.js';
import { openMeasurePlan, openParcelSketchSource } from './cadastreLayer.js';
import { focusedProjectSketchSource } from './projectLayer.js';
import { wardDrawGeometry } from './wardSeam.js';
import { wireSketchCoordImport } from './sketchCoordImportUi.js';
import { geodesicAreaM2, geodesicLength, haversineMeters } from './workers/lib/measure.js';


const TOOLS = {
  spline: { label: 'Đường cong', hint: 'Click các điểm điều khiển · nháy đúp hoặc Enter để kết thúc', min: 2 },
  polyline: { label: 'Đường gấp khúc', hint: 'Click các đỉnh · nháy đúp hoặc Enter để kết thúc', min: 2 },
  polygon: { label: 'Đa giác', hint: 'Click các đỉnh · nháy đúp, Enter hoặc click đỉnh đầu để khép vùng', min: 3 },
  arrow: { label: 'Mũi tên', hint: 'Click điểm gốc, rồi click điểm mũi tên', points: 2 },
  circle: { label: 'Vòng tròn', hint: 'Click tâm, rồi click 1 điểm trên đường tròn', points: 2 },
  text: { label: 'Chữ', hint: 'Click chỗ đặt chữ rồi gõ · Enter: ghi · Shift+Enter: xuống dòng · Esc: hủy' }
};
const COLORS = [
  '#f43f5e', '#fb923c', '#facc15', '#a3e635', '#22c55e', '#14b8a6', '#22d3ee',
  '#3b82f6', '#a78bfa', '#ec4899', '#ffffff', '#94a3b8', '#64748b', '#0f172a'
];
const CLOSE_PX = 10;        // click gần đỉnh đầu (px) → khép đa giác
const DUP_PX = 4;           // click trùng đỉnh cuối (nháy đúp) → bỏ qua
const VERTEX_HIT_PX = 16;   // đỉnh gần con trỏ trong bán kính này (px, theo mức phóng) sáng lên; chuột phải xóa đỉnh đó
const HISTORY_MAX = 20;     // tối đa 20 snapshot trong ngăn xếp undo/redo

const $ = (id) => document.getElementById(id);
const hosts = new Map();    // bản đồ Leaflet → { group, draft, snap, edit }
let drawMap = null;         // bản đồ của nét đang vẽ (draft)
let shapes = [];            // [{ sketch, views: Map<L.Map, FeatureGroup> }] một phiên; mỗi view.sketch trỏ cùng object
let pts = [];               // đỉnh của hình đang vẽ
let cursor = null;
let snapAt = -1;
let snapHost = null;
let snapMark = null;
let color = COLORS[0];
let textBold = false;
let textItalic = false;
let textUnderline = false;
let history = [[]];         // snapshot mảng sketch đã serialize
let historyIndex = 0;
let suppressHistory = false;
let dashed = false;
const STROKE_DASH = '10,6';
const STROKE_WEIGHTS = [
  { v: 2, label: 'Mỏng' },
  { v: 3, label: 'Vừa' },
  { v: 5, label: 'Đậm' },
  { v: 8, label: 'Rất đậm' }
];
const DEFAULT_WEIGHT = 3;
let strokeWeight = DEFAULT_WEIGHT;
const strokeWeightOf = (w) => {
  const n = Number(w);
  return STROKE_WEIGHTS.some(o => o.v === n) ? n : DEFAULT_WEIGHT;
};
const CITY_NAME = 'Thành phố Huế';
const CLONE_MAX_VERTS = 180;
const CLONE_KIND_LABEL = {
  lot: 'lô quy hoạch',
  qhc: 'lô quy hoạch',
  qhct: 'lô quy hoạch',
  area: 'vùng đang chọn',
  parcel: 'thửa đất',
  project: 'đồ án quy hoạch',
  ward: 'phường/xã'
};
let open = false;
let collapsed = false;      // đã chọn công cụ: thanh thu thành 1 nút cạnh nút Phác thảo
let telexOn = true;
let sketchBtnTitle = '';
let editor = null;          // { el, latlng, restoreSketch, map } ô gõ chữ đang mở
let hoverFg = null;         // view (FeatureGroup) đang nằm dưới con trỏ
let pickFg = null;          // view vừa click — neo tập chọn (màu / núm đỉnh)
let pickedItems = new Set(); // item phiên đang chọn (Shift cộng dồn)
let pickAt = 0;
let live = null;            // { fg, session } fg = view đang thao tác; fg.sketch dùng chung mọi view
let vertexUiInst = null;

/** Cả hai bản đồ HT/QH (nếu có) — lớp phác thảo mount lên tất cả. */
function sketchMaps() {
  return [map, planMap].filter(Boolean);
}

function itemOf(fgOrItem) {
  if (!fgOrItem) return null;
  return fgOrItem.views ? fgOrItem : (fgOrItem.item || null);
}

function sameItem(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const ia = itemOf(a);
  const ib = itemOf(b);
  return !!(ia && ia === ib);
}

function shapeViews(fgOrItem) {
  const item = itemOf(fgOrItem);
  if (item) return [...item.views.values()];
  return fgOrItem ? [fgOrItem] : [];
}

function viewOn(fgOrItem, m) {
  const item = itemOf(fgOrItem);
  if (!item || !m) return null;
  return item.views.get(m) || null;
}

function interactHost(fg) {
  return fg?.sketchHost || drawMap || shownMaps()[0] || map;
}

function cloneSketchData(s) {
  if (!s) return null;
  return {
    ...s,
    pts: (s.pts || []).map(p => L.latLng(p.lat, p.lng)),
    head: s.head ? s.head.map(p => L.latLng(p.lat, p.lng)) : s.head
  };
}

const proj = (ll) => L.CRS.EPSG3857.project(L.latLng(ll));
const unproj = (p) => L.CRS.EPSG3857.unproject(p);
const distM = (a, b) => haversineMeters(a, b);
const fmtLen = (m) => (m >= 1000 ? `${fmtNum(Math.round(m / 10) / 100)} km` : `${fmtNum(Math.round(m))} m`);
const fmtArea = (m2) => (m2 >= 10000 ? `${fmtNum(Math.round(m2 / 100) / 100)} ha` : `${fmtNum(Math.round(m2))} m²`);
const pathLen = (lls) => geodesicLength(lls);
const polyArea = (lls) => geodesicAreaM2(lls.map(p => [p.lng, p.lat]));
const pxDist = (a, b) => {
  const m = drawMap || map;
  return m.latLngToContainerPoint(a).distanceTo(m.latLngToContainerPoint(b));
};
const metersPerPixel = (lat, m) => 40075016.686 * Math.cos(lat * Math.PI / 180) / Math.pow(2, (m || map).getZoom() + 8);
const TEXT_SIZES = [
  { v: 12, label: 'Nhỏ' },
  { v: 16, label: 'Vừa' },
  { v: 22, label: 'Lớn' },
  { v: 30, label: 'Rất lớn' }
];
const textSize = () => Number($('sketchTextSize')?.value) || 16;
const sizeLabel = () => TEXT_SIZES.find(o => o.v === textSize())?.label || 'Vừa';
const textMapLock = () => !!$('sketchTextMapLock')?.checked;
/** Cỡ đầu mũi tên tỉ lệ với cỡ chữ (mốc Vừa = 16px) */
const arrowSizeScale = () => textSize() / 16;
const offsetSplit = () => isSplitOn() && getSplitKind() === 'offset';

function syncTextMapLockUi(on) {
  const el = $('sketchTextMapLock');
  if (el) el.checked = !!on;
}

/** Cỡ px trên màn hình: khóa theo bản đồ thì suy từ heightM và mức phóng hiện tại. */
function textDisplayPx(s, m) {
  if (!s) return textSize();
  if (!s.mapLock || !(s.heightM > 0) || s.pts?.[0]?.lat == null) return s.sizePx || textSize();
  return Math.max(5, Math.round(s.heightM / metersPerPixel(s.pts[0].lat, m || map)));
}

function setTextMarkerIcon(fg, displayPx) {
  const s = fg?.sketch;
  if (s?.tool !== 'text') return;
  const px = displayPx ?? textDisplayPx(s, fg.sketchHost || map);
  fg.eachLayer(l => {
    if (!l.setIcon) return;
    l.setIcon(L.divIcon({
      className: 'sketch-text',
      html: textHtml(s.text, s.color, px, s),
      iconSize: null,
      iconAnchor: [0, 0]
    }));
  });
}

function refreshMapLockedTexts(m) {
  if (!m) return;
  shapes.forEach(item => {
    const s = item.sketch;
    if (s?.tool !== 'text' || !s.mapLock) return;
    const fg = item.views.get(m);
    if (!fg) return;
    setTextMarkerIcon(fg);
    if (itemPicked(fg) || sameItem(fg, hoverFg)) applyChrome(fg);
  });
  if (editor?.map === m && editor.mapLock && editor.heightM > 0) {
    editor.sizePx = Math.max(5, Math.round(editor.heightM / metersPerPixel(editor.latlng.lat, m)));
    styleEditor();
  }
}

function hostOf(m) {
  if (!m) return null;
  let h = hosts.get(m);
  if (h) return h;
  ensureDrawMarkPane(m);
  drawToolRenderer(m);
  h = {
    group: L.featureGroup().addTo(m),
    draft: L.layerGroup().addTo(m),
    snap: L.layerGroup().addTo(m),
    edit: L.layerGroup().addTo(m)
  };
  hosts.set(m, h);
  m.on('mousemove', onMouseMove);
  m.on('dblclick', onDblClick);
  m.on('contextmenu', onSketchContextMenu);
  m.on('zoomend', () => {
    refreshMapLockedTexts(m);
    if (m !== drawMap || !cursor || !state.sketchTool || state.sketchTool === 'text') return;
    setSnap(nearestSketchIndex(m, cursor), m);
  });
  m.on('click', (e) => {
    if (isMapDragClick()) return;
    if (performance.now() - pickAt < 40) return;
    if (live?.session.isEditing()) return;
    if (isShiftClick(e)) return;
    setPick(null);
  });
  m.getContainer().addEventListener('pointerdown', (ev) => onShapePointerDown(ev, m), true);
  return h;
}

function clearDraft() {
  hosts.forEach(h => h.draft.clearLayers());
}

function nearestSketchIndex(m, latlng) {
  if (!m || !latlng || !pts.length) return -1;
  const p = m.latLngToContainerPoint(latlng);
  let best = -1;
  let bestD = VERTEX_HIT_PX;
  pts.forEach((pt, i) => {
    const d = p.distanceTo(m.latLngToContainerPoint(pt));
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

function setSnapChrome(on) {
  sketchMaps().forEach((map) => {
    map?.getContainer()?.classList.toggle('sketch-snapped', !!on);
  });
}

function clearSnap() {
  if (snapMark) {
    snapMark.unbindTooltip();
    snapMark.remove();
  }
  snapMark = null;
  snapAt = -1;
  snapHost = null;
  setSnapChrome(false);
}

function setSnap(index, m) {
  const ll = index >= 0 ? pts[index] : null;
  const same = index === snapAt && (index < 0 || (m === snapHost && snapMark && ll && snapMark.getLatLng().equals(L.latLng(ll))));
  if (same) return;
  clearSnap();
  snapAt = index;
  snapHost = m || null;
  if (!ll || !m) return;
  const layer = hosts.get(m)?.snap;
  if (!layer) return;
  snapMark = L.marker(ll, {
    interactive: false,
    keyboard: false,
    zIndexOffset: 1000,
    icon: L.divIcon({ className: 'vtx-snap', html: '<span></span>', iconSize: [22, 22], iconAnchor: [11, 11] })
  }).addTo(layer);
  snapMark.bindTooltip('Chuột phải để xóa điểm', {
    permanent: true, direction: 'top', offset: [0, -12], className: 'vtx-snap-tip', opacity: 1
  });
  setSnapChrome(true);
}

/** Đầu mũi tên (tam giác) tại b; cỡ theo thân, vĩ độ và nút cỡ chữ */
function arrowHead(a, b) {
  const pa = proj(a), pb = proj(b);
  const len = pa.distanceTo(pb);
  if (!len) return null;
  const scale = arrowSizeScale();
  const size = Math.min(len * 0.28, Math.max(len * 0.12, 12 / Math.cos(b.lat * Math.PI / 180))) * scale;
  const ux = (pb.x - pa.x) / len, uy = (pb.y - pa.y) / len;
  const bx = pb.x - ux * size, by = pb.y - uy * size, w = size * 0.55;
  return [b, unproj(L.point(bx - uy * w, by + ux * w)), unproj(L.point(bx + uy * w, by - ux * w))];
}

function syncSizeBtn() {
  const btn = $('btnSketchSize');
  if (!btn) return;
  const tip = `Cỡ chữ / đầu mũi tên: ${sizeLabel()}`;
  btn.title = tip;
  btn.setAttribute('aria-label', tip);
}

function applySketchSize() {
  if (editor) {
    editor.sizePx = textSize();
    if (editor.mapLock) {
      editor.heightM = editor.sizePx * metersPerPixel(editor.latlng.lat, editor.map);
    }
    refocusEditor();
  }
  if (pts.length) renderDraft();
  let changed = false;
  eachPicked((item, s) => {
    if (s.tool === 'text') {
      s.sizePx = textSize();
      if (s.mapLock && s.pts?.[0]) {
        s.heightM = s.sizePx * metersPerPixel(s.pts[0].lat, interactHost(viewOf(item)));
      }
      paintShape(item);
      changed = true;
    } else if (s.tool === 'arrow' && s.pts?.length >= 2) {
      s.head = arrowHead(s.pts[0], s.pts[1]);
      paintShape(item);
      changed = true;
    }
  });
  if (changed) recordHistory();
  syncSizeBtn();
}

function applyTextMapLock() {
  const on = textMapLock();
  if (editor) {
    editor.mapLock = on;
    if (on) editor.heightM = editor.sizePx * metersPerPixel(editor.latlng.lat, editor.map);
    styleEditor();
  }
  eachPicked((item, s) => {
    if (s.tool !== 'text') return;
    s.mapLock = on;
    if (on && s.pts?.[0]) {
      s.heightM = s.sizePx * metersPerPixel(s.pts[0].lat, interactHost(viewOf(item)));
    }
    paintShape(item);
  });
}

function cycleSketchSize() {
  const sel = $('sketchTextSize');
  if (!sel) return;
  const i = TEXT_SIZES.findIndex(o => o.v === textSize());
  const next = TEXT_SIZES[(i + 1) % TEXT_SIZES.length];
  sel.value = String(next.v);
  applySketchSize();
}

function shapeMeasure(tool, lls) {
  if (tool === 'circle' && lls.length >= 2) {
    const r = distM(lls[0], lls[1]);
    return `Bán kính ${fmtLen(r)} · diện tích ${fmtArea(Math.PI * r * r)}`;
  }
  if (tool === 'polygon' && lls.length >= 3) {
    return `Diện tích ${fmtArea(polyArea(lls))} · chu vi ${fmtLen(pathLen([...lls, lls[0]]))}`;
  }
  const path = tool === 'spline' ? densifySpline(lls) : lls;
  return `Dài ${fmtLen(pathLen(path))}`;
}

function shapeTip(tool, text) {
  return text || TOOLS[tool]?.label || (tool === 'line' ? 'Đường thẳng' : 'Hình');
}

function shapeLayers(tool, lls, c, preview, hostMap, dash, weight) {
  const draw = { renderer: drawToolRenderer(hostMap), pane: DRAW_TOOL_PANE };
  const w = strokeWeightOf(weight);
  const hitCommon = {
    interactive: true, bubblingMouseEvents: false,
    className: 'sketch-hit sketch-shape', ...draw
  };
  const line = {
    color: c, weight: w, opacity: 0.95, dashArray: dash ? STROKE_DASH : null,
    interactive: false, className: preview ? undefined : 'sketch-shape', ...draw
  };
  const halo = { color: '#020617', weight: w + 3, opacity: 0.45, interactive: false, ...draw };
  const out = [];
  if (tool === 'circle') {
    const r = distM(lls[0], lls[1]);
    if (!preview) {
      out.push(L.circle(lls[0], { color: '#ffffff', radius: r, weight: w + 5, opacity: 0, fill: false, interactive: false, ...draw }));
      // hit cả phần tô + viền để chọn trên lớp quy hoạch / đô thị / dự án
      out.push(L.circle(lls[0], {
        ...hitCommon, className: 'sketch-hit sketch-hit-area sketch-shape',
        radius: r, color: c, weight: Math.max(18, w + 12), opacity: 0,
        fillColor: c, fillOpacity: 0.01
      }));
    }
    out.push(L.circle(lls[0], { ...line, radius: r, fillColor: c, fillOpacity: 0.12 }));
    if (preview) out.push(L.polyline(lls, { color: c, weight: 1.5, dashArray: '4,5', interactive: false, ...draw }));
    return { layers: out, text: shapeMeasure(tool, lls) };
  }
  if (tool === 'polygon' && lls.length >= 3) {
    if (!preview) {
      out.push(L.polygon(lls, { color: '#ffffff', weight: w + 5, opacity: 0, fill: false, interactive: false, ...draw }));
      out.push(L.polygon(lls, {
        ...hitCommon, className: 'sketch-hit sketch-hit-area sketch-shape',
        color: c, weight: Math.max(18, w + 12), opacity: 0,
        fillColor: c, fillOpacity: 0.01
      }));
    }
    out.push(L.polygon(lls, { ...line, fillColor: c, fillOpacity: 0.15 }));
    return { layers: out, text: shapeMeasure(tool, lls) };
  }
  // Spline: nét cong nội suy; khi preview vẽ thêm đa giác điều khiển nét đứt
  const path = tool === 'spline' ? densifySpline(lls).map(p => L.latLng(p)) : lls;
  if (tool === 'spline' && preview && lls.length >= 2) {
    out.push(L.polyline(lls, { color: c, weight: 1.2, opacity: 0.4, dashArray: '3,4', interactive: false, ...draw }));
  }
  out.push(L.polyline(path, halo), L.polyline(path, line));
  // Nét trong suốt, rộng hơn nét thấy được, để rê chuột và chuột phải trúng đường mảnh
  if (!preview) {
    out.push(L.polyline(path, {
      ...hitCommon, color: c, weight: Math.max(18, w + 12), opacity: 0
    }));
  }
  if (tool === 'arrow' && lls.length === 2) {
    const head = arrowHead(lls[0], lls[1]);
    if (head) {
      if (!preview) {
        out.push(L.polygon(head, { color: '#ffffff', weight: 6, opacity: 0, fill: false, interactive: false, ...draw }));
        out.push(L.polygon(head, {
          ...hitCommon, className: 'sketch-hit sketch-hit-area sketch-shape',
          color: c, weight: 10, opacity: 0, fillColor: c, fillOpacity: 0.01
        }));
      }
      out.push(L.polygon(head, { ...line, weight: Math.max(1, Math.round(w * 0.35)), fillColor: c, fillOpacity: 1 }));
    }
  }
  return { layers: out, text: shapeMeasure(tool, lls) };
}

function stopShapeEvent(e) {
  L.DomEvent.stop(e);
  const raw = e.originalEvent;
  if (!raw) return;
  raw._stopped = true;
  L.DomEvent.preventDefault(raw);
  L.DomEvent.stopPropagation(raw);
}

function pointerInside(fg, e) {
  const to = e?.originalEvent?.relatedTarget;
  if (!to) return false;
  let inside = false;
  fg.eachLayer(l => {
    const el = l.getElement?.();
    if (el && (el === to || el.contains?.(to))) inside = true;
  });
  return inside;
}

function applyChromeOne(fg, hot, picked) {
  if (!fg) return;
  fg.eachLayer(l => {
    const cls = String(l.options?.className || '');
    if (cls.includes('sketch-hit')) return;
    const el = l.getElement?.();
    if (l.setStyle) {
      if (!l._skBase) {
        l._skBase = {
          color: l.options.color, weight: l.options.weight, opacity: l.options.opacity,
          fillColor: l.options.fillColor, fillOpacity: l.options.fillOpacity
        };
      }
      // Nét thấy được mang class sketch-shape; quầng tối / viền ẩn không có class đó.
      // Layer visual interactive:false → không có .leaflet-interactive; phải setStyle + class path.
      const visual = cls.includes('sketch-shape');
      if (hot) {
        l.setStyle(visual
          ? { weight: (l._skBase.weight || 3) + (picked ? 1 : 0), opacity: 1 }
          : { color: '#ffffff', weight: (l._skBase.weight || 6) + (picked ? 2 : 1), opacity: picked ? 0.75 : 0.4 });
      } else l.setStyle(l._skBase);
      el?.classList.toggle('sketch-edge', hot && visual);
      el?.classList.toggle('sketch-picked', picked && visual);
    } else {
      const body = el?.querySelector?.('.sketch-text-body');
      body?.classList.toggle('sketch-edge', hot);
      body?.classList.toggle('sketch-picked', picked);
    }
  });
  if (hot) fg.bringToFront();
}

function itemPicked(fgOrItem) {
  const item = itemOf(fgOrItem);
  return !!(item && pickedItems.has(item));
}

function viewOf(item, preferMap) {
  if (!item?.views) return null;
  if (preferMap && item.views.has(preferMap)) return item.views.get(preferMap);
  return [...item.views.values()][0] || null;
}

function chromeItem(item) {
  const any = viewOf(item);
  if (any) applyChrome(any);
}

function eachPicked(fn) {
  pickedItems.forEach((item) => fn(item, item.sketch));
}

/** Viền sáng trên mọi view (HT + QH) của cùng một hình phiên. */
function applyChrome(fg) {
  if (!fg) return;
  const views = shapeViews(fg);
  const picked = itemPicked(fg);
  const hot = picked || views.some(v => v === hoverFg);
  views.forEach(v => applyChromeOne(v, hot, picked));
}

function setHover(fg) {
  if (hoverFg === fg) return;
  if (sameItem(hoverFg, fg)) {
    hoverFg = fg;
    return;
  }
  const prev = hoverFg;
  hoverFg = fg;
  if (prev) applyChrome(prev);
  if (fg) applyChrome(fg);
}

function setPick(fg, opts = {}) {
  if (fg) pickAt = performance.now();
  const add = !!opts.add;
  const nextItem = itemOf(fg);
  const prevItems = new Set(pickedItems);
  if (!fg) {
    pickedItems.clear();
    pickFg = null;
  } else if (add) {
    if (pickedItems.has(nextItem)) {
      pickedItems.delete(nextItem);
      if (!pickedItems.size) pickFg = null;
      else if (sameItem(pickFg, nextItem)) pickFg = viewOf([...pickedItems][pickedItems.size - 1], fg.sketchHost);
    } else {
      pickedItems.add(nextItem);
      pickFg = fg;
    }
  } else if (pickedItems.size === 1 && sameItem(pickFg, fg)) {
    pickFg = fg;
    return;
  } else {
    pickedItems.clear();
    pickedItems.add(nextItem);
    pickFg = fg;
  }
  const seen = new Set([...prevItems, ...pickedItems]);
  seen.forEach(it => chromeItem(it));
}

function armHit(fg) {
  fg.eachLayer(l => {
    const cls = String(l.options?.className || '');
    if (!cls.includes('sketch-hit')) return;
    const el = l.getElement?.();
    if (!el) return;
    // Vùng (đa giác / vòng tròn / đầu mũi tên): hit cả phần tô; đường chỉ hit theo nét
    el.style.pointerEvents = cls.includes('sketch-hit-area') ? 'all' : 'stroke';
  });
}

function renderDraft() {
  const draft = drawMap && hosts.get(drawMap)?.draft;
  if (!draft) return;
  draft.clearLayers();
  const tool = TOOLS[state.sketchTool];
  if (!tool || !pts.length) return;
  const lls = cursor ? [...pts, cursor] : pts.slice();
  if (lls.length >= 2) {
    const { layers } = shapeLayers(state.sketchTool, lls, color, true, drawMap, dashed, strokeWeight);
    layers.forEach(l => l.addTo(draft));
  }
  const draw = { renderer: drawToolRenderer(drawMap), pane: DRAW_TOOL_PANE };
  pts.forEach((p, i) => L.circleMarker(p, {
    radius: i === 0 && state.sketchTool === 'polygon' && pts.length >= 3 ? 6 : 4,
    color, weight: 2, fillColor: '#0f172a', fillOpacity: 1, interactive: false, ...draw
  }).addTo(draft));
}

/** Vòng khép [[lng, lat], …] của đa giác đã vẽ. null với đường, mũi tên, vòng tròn, chữ. */
function polygonRing(sketch) {
  if (!sketch || sketch.tool !== 'polygon' || !sketch.pts || sketch.pts.length < 3) return null;
  const ring = sketch.pts.map(p => [p.lng, p.lat]);
  const a = ring[0];
  const b = ring[ring.length - 1];
  if (a[0] !== b[0] || a[1] !== b[1]) ring.push([a[0], a[1]]);
  return ring.length >= 4 ? ring : null;
}

function openShapeMenu(fg, e) {
  if (!itemPicked(fg)) selectShape(fg);
  else pickFg = fg;
  const n = pickedItems.size;
  const m = interactHost(fg);
  const box = L.DomUtil.create('div', 'sketch-menu');
  // Cùng thẻ vùng đo (cadastreLayer.openMeasurePlan → planLandStats → planClip). Không cắt lại ở đây.
  const ring = polygonRing(fg.sketch);
  if (ring) {
    menuButton(box, 'Xem phân tích quy hoạch', 'sketch-act', 'layers', () => {
      m.closePopup();
      openMeasurePlan(ring, m, { title: 'Xem quy hoạch vùng phác thảo' });
    });
  }
  if (fg.sketch.tool === 'text' && n <= 1) {
    menuButton(box, 'Sửa chữ', 'sketch-act', 'pen', () => {
      m.closePopup();
      const s = cloneSketchData(fg.sketch);
      removeShape(fg);
      openTextEditor(s.pts[0], {
        text: s.text, color: s.color, sizePx: s.sizePx,
        mapLock: s.mapLock, heightM: s.heightM, restoreSketch: s
      }, m);
    });
  } else if (n <= 1 && sameItem(live?.fg, fg)) {
    const items = live.session.openMenu();
    if (items.includes('Điều chỉnh')) {
      menuButton(box, 'Điều chỉnh', 'sketch-act', 'pen', () => { m.closePopup(); startAdjust(fg); });
    }
    if (items.includes('Xong')) {
      menuButton(box, 'Xong', 'sketch-act', 'check', () => { m.closePopup(); finishAdjust(); });
    }
  }
  if (fg.sketch.tool !== 'text' || [...pickedItems].some(it => it.sketch?.tool !== 'text')) {
    const anyDash = [...pickedItems].some(it => it.sketch?.tool !== 'text' && it.sketch?.dash);
    menuButton(box, anyDash ? 'Đổi nét liền' : 'Đổi nét đứt', 'sketch-act', 'pen', () => {
      m.closePopup();
      dashed = !anyDash;
      eachPicked((item, s) => {
        if (s.tool === 'text') return;
        s.dash = dashed;
        paintShape(item);
      });
      recordHistory();
      syncButtons();
    });
  }
  menuButton(box, n > 1 ? `Di chuyển ${n} hình` : 'Di chuyển', 'sketch-act', 'move', () => { m.closePopup(); startMove(fg); });
  menuButton(box, n > 1 ? `Xóa ${n} hình` : 'Xóa hình này', 'sketch-del', 'trash', () => { m.closePopup(); removePicked(); });
  L.popup({ className: 'sketch-popup', closeButton: false }).setLatLng(e.latlng).setContent(box).openOn(m);
}

/** Đang đo: không chặn click/chuột phải để chấm đỉnh hoặc mở menu đo trên nét phác thảo. */
const measureBlocksSketch = () => !!(state.activeMeasureType);

/** Đang chấm đỉnh dở (đã có ≥ 1 điểm, còn công cụ). */
const draftingSketch = () => !!(state.sketchTool && pts.length);

/** Hit layer tắt bubbling → map không nhận click; khi đang chọn công cụ phải chuyển tay sang chấm đỉnh. */
function forwardSketchDraw(e, fg) {
  const host = interactHost(fg);
  stopShapeEvent(e);
  e.originalEvent?.target?.blur?.();
  handleSketchClick(e.latlng, host);
}

/** Hình đã vẽ: rê sáng viền; không công cụ → click chọn; có công cụ → chấm đỉnh trên hình cũ; chuột phải mở menu. */
function bindShapeMenu(fg) {
  fg.on('mouseover', () => {
    if (measureBlocksSketch()) return;
    setHover(fg);
  });
  fg.on('mouseout', (e) => {
    if (pointerInside(fg, e) || hoverFg !== fg) return;
    setHover(null);
  });
  fg.on('click', (e) => {
    if (isMapDragClick()) return;
    if (measureBlocksSketch()) return;
    // Công cụ đang bật: click trên hình cũ vẫn chấm (kể cả điểm đầu) — hit không bubble lên map
    if (state.sketchTool) {
      forwardSketchDraw(e, fg);
      return;
    }
    stopShapeEvent(e);
    // Tránh ô focus đen quanh path SVG sau khi click chọn
    e.originalEvent?.target?.blur?.();
    interactHost(fg).closePopup();
    selectShape(fg, { add: isShiftClick(e) });
  });
  fg.on('dblclick', (e) => {
    if (measureBlocksSketch()) return;
    if (!state.sketchTool || state.sketchTool === 'text' || !pts.length) return;
    stopShapeEvent(e);
    onDblClick({ target: drawMap || interactHost(fg), latlng: e.latlng });
  });
  fg.on('contextmenu', (e) => {
    if (measureBlocksSketch()) return;
    // Đang chấm nét: chuột phải xóa đỉnh gần con trỏ — hit không bubble nên gọi tay
    if (draftingSketch()) {
      stopShapeEvent(e);
      onSketchContextMenu({
        target: drawMap || interactHost(fg),
        latlng: e.latlng,
        originalEvent: e.originalEvent
      });
      return;
    }
    stopShapeEvent(e);
    openShapeMenu(fg, e);
  });
}

function buildStrokeView(sketch, host, tip) {
  const lls = sketch.pts.map(p => L.latLng(p.lat, p.lng));
  const { layers, text } = shapeLayers(
    sketch.tool, lls, sketch.color, false, host, sketch.dash, sketch.weight
  );
  const fg = L.featureGroup(layers);
  fg.bindTooltip(tip || shapeTip(sketch.tool, text), { sticky: true, className: 'sketch-tip' });
  fg.sketch = sketch;
  fg.sketchHost = host;
  return fg;
}

function buildTextView(sketch, host) {
  const px = textDisplayPx(sketch, host);
  const marker = L.marker(sketch.pts[0], {
    icon: L.divIcon({
      className: 'sketch-text',
      html: textHtml(sketch.text, sketch.color, px, sketch),
      iconSize: null,
      iconAnchor: [0, 0]
    }),
    keyboard: false,
    pane: ensureDrawMarkPane(host),
    bubblingMouseEvents: false
  });
  const fg = L.featureGroup([marker]);
  fg.bindTooltip('Chữ', { sticky: true, className: 'sketch-tip' });
  fg.sketch = sketch;
  fg.sketchHost = host;
  return fg;
}

function serializeSketch(s) {
  if (!s) return null;
  const out = {
    tool: s.tool,
    pts: plainPts(s.pts),
    color: s.color,
    dash: !!s.dash,
    weight: strokeWeightOf(s.weight)
  };
  if (s.tool === 'text') {
    out.text = s.text || '';
    out.sizePx = s.sizePx || textSize();
    out.heightM = s.heightM || 0;
    out.mapLock = !!s.mapLock;
    out.bold = !!s.bold;
    out.italic = !!s.italic;
    out.underline = !!s.underline;
  }
  if (s.tool === 'arrow' && s.head) out.head = plainPts(s.head);
  return out;
}

function deserializeSketch(raw, host) {
  const pts = asLatLngs(raw.pts || []);
  if (raw.tool === 'text') {
    return {
      tool: 'text',
      pts,
      color: raw.color || color,
      text: raw.text || '',
      sizePx: raw.sizePx || textSize(),
      heightM: raw.heightM || ((raw.sizePx || textSize()) * metersPerPixel(pts[0]?.lat || 16.46, host || map)),
      mapLock: !!raw.mapLock,
      bold: !!raw.bold,
      italic: !!raw.italic,
      underline: !!raw.underline
    };
  }
  const sketch = {
    tool: raw.tool,
    pts,
    color: raw.color || color,
    dash: !!raw.dash,
    weight: strokeWeightOf(raw.weight)
  };
  if (raw.tool === 'arrow' && raw.head?.length) sketch.head = asLatLngs(raw.head);
  else if (raw.tool === 'arrow' && pts.length >= 2) sketch.head = arrowHead(pts[0], pts[1]);
  return sketch;
}

function snapshotShapes() {
  return shapes.map(item => serializeSketch(item.sketch)).filter(Boolean);
}

function recordHistory() {
  if (suppressHistory) return;
  const snap = snapshotShapes();
  const cur = history[historyIndex];
  if (cur && JSON.stringify(cur) === JSON.stringify(snap)) return;
  history = history.slice(0, historyIndex + 1);
  history.push(snap);
  while (history.length > HISTORY_MAX) {
    history.shift();
  }
  historyIndex = history.length - 1;
}

function restoreShapes(snap) {
  suppressHistory = true;
  try {
    if (moveSession) endMove(false);
    dropAdjust();
    if (editor) {
      const ed = editor;
      editor = null;
      ed.map.off('move zoom', placeEditor);
      ed.el.remove();
    }
    hosts.forEach(h => h.group.clearLayers());
    shapes = [];
    pts = [];
    clearSnap();
    cursor = null;
    hoverFg = null;
    pickFg = null;
    pickedItems.clear();
    live = null;
    const host = shownMaps()[0] || map;
    (snap || []).forEach((raw) => {
      const sketch = deserializeSketch(raw, host);
      if (sketch) mountShape(sketch, host);
    });
  } finally {
    suppressHistory = false;
  }
  syncButtons();
}

function canHistoryUndo() {
  return historyIndex > 0;
}

function canHistoryRedo() {
  return historyIndex < history.length - 1;
}

function sketchUndo() {
  if (pts.length) {
    pts.pop();
    setSnap(cursor && drawMap && pts.length ? nearestSketchIndex(drawMap, cursor) : -1, drawMap);
    renderDraft();
    syncButtons();
    return;
  }
  if (!canHistoryUndo()) return;
  historyIndex -= 1;
  restoreShapes(history[historyIndex]);
}

function sketchRedo() {
  if (pts.length) {
    showToast('Hãy kết thúc hoặc hủy nét đang vẽ trước khi làm lại.', 'info');
    return;
  }
  if (!canHistoryRedo()) return;
  historyIndex += 1;
  restoreShapes(history[historyIndex]);
}

/** Gắn một hình phiên lên mọi bản đồ HT/QH; trả item + view trên preferMap (nếu có). */
function mountShape(sketch, preferMap, tip) {
  const item = { sketch, views: new Map(), tip: tip || null };
  sketchMaps().forEach(m => {
    hostOf(m);
    const fg = sketch.tool === 'text' ? buildTextView(sketch, m) : buildStrokeView(sketch, m, tip);
    fg.item = item;
    bindShapeMenu(fg);
    fg.addTo(hostOf(m).group);
    armHit(fg);
    item.views.set(m, fg);
  });
  shapes.push(item);
  syncButtons();
  const prefer = preferMap && item.views.get(preferMap);
  return prefer || [...item.views.values()][0] || null;
}

const plainPts = (pts) => (pts || []).map(p => ({ lat: p.lat, lng: p.lng }));
const asLatLngs = (pts) => pts.map(p => L.latLng(p.lat, p.lng));

function syncToolbarFrom(fg) {
  if (!fg?.sketch) return;
  if (fg.sketch.tool !== 'text') {
    if (fg.sketch.color) color = fg.sketch.color;
    dashed = !!fg.sketch.dash;
    strokeWeight = strokeWeightOf(fg.sketch.weight);
  } else {
    if (fg.sketch.color) color = fg.sketch.color;
    textBold = !!fg.sketch.bold;
    textItalic = !!fg.sketch.italic;
    textUnderline = !!fg.sketch.underline;
    syncTextMapLockUi(!!fg.sketch.mapLock);
    const sizeSel = $('sketchTextSize');
    if (sizeSel && fg.sketch.sizePx) {
      const hit = TEXT_SIZES.some(o => o.v === fg.sketch.sizePx);
      if (hit) sizeSel.value = String(fg.sketch.sizePx);
    }
  }
}

function attachLive(fg) {
  if (!fg?.sketch) {
    dropAdjust();
    return;
  }
  if (sameItem(live?.fg, fg)) {
    if (live.session.isEditing() && live.fg !== fg) {
      clearHandles();
      setEditChrome(false, live.fg.sketchHost);
      live.fg = fg;
      setEditChrome(true, fg.sketchHost);
      drawHandles();
    } else {
      live.fg = fg;
    }
    live.session.select();
    return;
  }
  if (live?.session.isEditing()) finishAdjust();
  live = null;
  if (isVertexShape(fg.sketch.tool)) {
    live = { fg, session: createSketchEditSession(plainPts(fg.sketch.pts), fg.sketch.tool) };
    live.session.select();
  }
}

function selectShape(fg, opts = {}) {
  if (!fg?.sketch) return;
  document.dispatchEvent(new CustomEvent(DRAW_SELECT_EVENT, { detail: 'sketch' }));
  const add = !!opts.add;
  const wasPicked = itemPicked(fg);
  if (!(add && wasPicked)) {
    syncToolbarFrom(fg);
    if (open && collapsed) collapsed = false;
  }
  if (add) {
    if (live?.session.isEditing()) finishAdjust();
    setPick(fg, { add: true });
    if (pickedItems.size === 1) attachLive(pickFg);
    else dropAdjust();
    syncButtons();
    return;
  }
  attachLive(fg);
  setPick(fg);
  syncButtons();
}

function shapeAt(m, latlng) {
  if (!m || !latlng) return null;
  let p;
  try { p = m.latLngToLayerPoint(latlng); } catch (e) { return null; }
  for (let i = shapes.length - 1; i >= 0; i--) {
    const fg = shapes[i].views.get(m);
    if (!fg) continue;
    let hit = false;
    fg.eachLayer(l => {
      if (hit || l.options?.interactive === false) return;
      try {
        if (typeof l._containsPoint === 'function' && l._containsPoint(p)) hit = true;
      } catch (e) { /* lớp chưa chiếu */ }
    });
    if (hit) return fg;
  }
  return null;
}

function onShapePointerDown(ev, m) {
  if (ev.pointerType === 'mouse') return;
  if (measureBlocksSketch()) return;
  // Đang chọn công cụ vẽ: không chặn pointer — chạm trên hình cũ vẫn chấm đỉnh
  if (state.sketchTool) return;
  if (ev.target?.closest?.('.sketch-handle, .leaflet-popup, .map-ctx-menu, .sketch-menu')) return;
  const ll = m.mouseEventToLatLng(ev);
  const fg = shapeAt(m, ll);
  if (!fg) return;
  ev.stopPropagation();
  const x = ev.clientX;
  const y = ev.clientY;
  let timer = setTimeout(() => {
    timer = 0;
    openShapeMenu(fg, { latlng: m.mouseEventToLatLng({ clientX: x, clientY: y }) });
  }, 560);
  const clear = (e) => {
    if (e.pointerId != null && e.pointerId !== ev.pointerId) return;
    clearTimeout(timer);
    document.removeEventListener('pointerup', clear, true);
    document.removeEventListener('pointercancel', clear, true);
    document.removeEventListener('pointermove', move, true);
  };
  const move = (e) => {
    if (e.pointerId !== ev.pointerId) return;
    if (Math.hypot(e.clientX - x, e.clientY - y) > 10) clear(e);
  };
  document.addEventListener('pointerup', clear, true);
  document.addEventListener('pointercancel', clear, true);
  document.addEventListener('pointermove', move, true);
}

function setEditChrome(on, m) {
  m?.getContainer()?.classList.toggle('sketch-editing', !!on);
}

function showEditHint() {}

function paintOneView(fg, host) {
  const s = fg.sketch;
  if (s.tool === 'text') {
    setTextMarkerIcon(fg, textDisplayPx(s, host));
    return;
  }
  const lls = s.pts.map(p => L.latLng(p.lat, p.lng));
  const tipLabel = itemOf(fg)?.tip;
  const { layers, text } = shapeLayers(s.tool, lls, s.color, false, host, s.dash, s.weight);
  fg.clearLayers();
  layers.forEach(l => fg.addLayer(l));
  armHit(fg);
  const tip = tipLabel || shapeTip(s.tool, text);
  const editing = sameItem(live?.fg, fg) && live.session.isEditing();
  if (fg._skTipEdit !== editing || !fg.getTooltip()) {
    fg.unbindTooltip();
    fg.bindTooltip(tip, {
      sticky: !editing,
      permanent: !!editing,
      direction: 'center',
      className: 'sketch-tip',
      opacity: 1
    });
    fg._skTipEdit = editing;
  } else fg.setTooltipContent(tip);
}

/** Dựng lại mọi view HT/QH từ sketch dùng chung. */
function paintShape(fgOrItem) {
  const item = itemOf(fgOrItem);
  if (!item) return;
  const s = item.sketch;
  if (s.tool === 'arrow' && s.pts?.length >= 2) s.head = arrowHead(s.pts[0], s.pts[1]);
  else if (s.tool === 'arrow') s.head = null;
  item.views.forEach((fg, host) => paintOneView(fg, host));
  const any = [...item.views.values()][0];
  if (any) applyChrome(any);
}

function vertexUi() {
  if (vertexUiInst) return vertexUiInst;
  vertexUiInst = createVertexHandles({
    sessionOf: () => live?.session || null,
    mapOf: () => live?.fg?.sketchHost || map,
    layerOf: () => hostOf(live?.fg?.sketchHost || map).edit,
    paneOf: (m) => ensureDrawMarkPane(m || live?.fg?.sketchHost || map),
    paint(pts) {
      if (!live?.fg) return;
      live.fg.sketch.pts = asLatLngs(pts);
      paintShape(live.fg);
      showEditHint();
    },
    finish: () => finishAdjust(),
    minLabel: () => (live?.fg?.sketch?.tool === 'polygon'
      ? 'Đa giác cần ít nhất 3 đỉnh.'
      : 'Đường cần ít nhất 2 đỉnh.')
  });
  return vertexUiInst;
}

function clearHandles() { vertexUi().clear(); }
function drawHandles() { vertexUi().draw(); }


function startAdjust(fg) {
  if (!isVertexShape(fg?.sketch?.tool)) return;
  if (fg.sketch.tool !== 'text') closeEditor(true);
  selectShape(fg);
  if (!live || !sameItem(live.fg, fg)) return;
  live.fg = fg;
  live.session.startAdjust();
  const m = interactHost(fg);
  m.closePopup();
  setPick(fg);
  setEditChrome(true, m);
  fg.sketch.pts = asLatLngs(live.session.workingPts());
  drawHandles();
  showEditHint();
}

function finishAdjust() {
  if (!live?.session.isEditing()) {
    clearHandles();
    return;
  }
  const fg = live.fg;
  const m = interactHost(fg);
  fg.sketch.pts = asLatLngs(live.session.finish());
  paintShape(fg);
  clearHandles();
  setEditChrome(false, m);
  m.closePopup();
  recordHistory();
}

function cancelAdjust() {
  if (!live?.session.isEditing()) return;
  const fg = live.fg;
  const m = interactHost(fg);
  fg.sketch.pts = asLatLngs(live.session.cancel());
  paintShape(fg);
  clearHandles();
  setEditChrome(false, m);
  m.closePopup();
}

function dropAdjust() {
  const m = live?.fg?.sketchHost;
  if (live?.session.isEditing()) live.session.cancel();
  clearHandles();
  setEditChrome(false, m);
  live = null;
}

/** Đổi nửa bản đồ khi đang chỉnh: chuyển núm sang twin còn hiện. */
function relocateLiveEdit() {
  if (!live?.session.isEditing() || !live.fg) return false;
  const shown = shownMaps();
  if (shown.includes(live.fg.sketchHost)) return false;
  const alt = shown[0];
  const twin = alt ? viewOn(live.fg, alt) : null;
  if (!twin) {
    finishAdjust();
    return true;
  }
  clearHandles();
  setEditChrome(false, live.fg.sketchHost);
  live.fg = twin;
  setEditChrome(true, twin.sketchHost);
  drawHandles();
  setPick(twin);
  return true;
}

let moveSession = null;
let movedAt = 0;

function placeMoved(fg) {
  if (fg.sketch.tool === 'text') {
    const p = fg.sketch.pts[0];
    shapeViews(fg).forEach(view => {
      view.eachLayer(l => { if (l.setLatLng) l.setLatLng(p); });
      if (fg.sketch.mapLock) setTextMarkerIcon(view);
      else setTextMarkerIcon(view, fg.sketch.sizePx);
    });
    applyChrome(fg);
    return;
  }
  paintShape(fg);
}

function endMove(keep) {
  const session = moveSession;
  if (!session) return;
  moveSession = null;
  movedAt = performance.now();
  session.el.removeEventListener('mousedown', session.down, true);
  document.removeEventListener('pointermove', session.move, true);
  document.removeEventListener('pointerup', session.up, true);
  document.removeEventListener('mouseup', session.up, true);
  session.el.classList.remove('sketch-moving', 'sketch-dragging');
  if (!keep) {
    session.pack.forEach((entry) => {
      entry.item.sketch.pts = entry.base.map(p => L.latLng(p.lat, p.lng));
      placeMoved(viewOf(entry.item, session.host) || viewOf(entry.item));
    });
    return;
  }
  recordHistory();
}

function startMove(fg) {
  if (!fg?.sketch) return;
  if (pts.length) {
    showToast('Hãy kết thúc nét đang vẽ trước khi di chuyển hình.', 'warn');
    return;
  }
  if (moveSession) endMove(true);
  if (live?.session.isEditing()) finishAdjust();
  setHover(null);
  if (!itemPicked(fg)) selectShape(fg);
  else pickFg = fg;
  const host = interactHost(fg);
  host.closePopup();
  const el = host.getContainer();
  const pack = [...pickedItems].map((item) => ({
    item,
    base: item.sketch.pts.map(p => L.latLng(p.lat, p.lng)),
    origin: null
  }));
  const session = {
    fg, host, el, pack,
    dragging: false, start: null
  };
  session.down = (ev) => {
    if (ev.button !== 0 || moveSession !== session) return;
    ev.preventDefault();
    ev.stopPropagation();
    session.dragging = true;
    el.classList.add('sketch-dragging');
    session.start = host.mouseEventToLatLng(ev);
    session.pack.forEach((entry) => {
      entry.origin = entry.item.sketch.pts.map(p => ({ lat: p.lat, lng: p.lng }));
    });
  };
  session.move = (ev) => {
    if (!session.dragging || !session.start) return;
    const now = host.mouseEventToLatLng(ev);
    const dLat = now.lat - session.start.lat;
    const dLng = now.lng - session.start.lng;
    session.pack.forEach((entry) => {
      if (!entry.origin) return;
      entry.item.sketch.pts = entry.origin.map(p => L.latLng(p.lat + dLat, p.lng + dLng));
      placeMoved(viewOf(entry.item, host) || viewOf(entry.item));
    });
  };
  session.up = () => {
    if (!session.dragging) return;
    endMove(true);
  };
  el.addEventListener('mousedown', session.down, true);
  document.addEventListener('pointermove', session.move, true);
  document.addEventListener('pointerup', session.up, true);
  document.addEventListener('mouseup', session.up, true);
  el.classList.add('sketch-moving');
  moveSession = session;
}

/** Click vùng trống khi đang Điều chỉnh: ghi hình và không chuyển tiếp cho công cụ khác. */
export function consumeSketchMapClick(e) {
  if (moveSession) return true;
  if (performance.now() - movedAt < 350) return true;
  if (!live?.session.isEditing()) return false;
  if (performance.now() - pickAt < 40) return true;
  if (performance.now() - vertexUi().dragAt() < 450) return true;
  const t = e.originalEvent?.target;
  if (t?.closest?.('.sketch-handle, .sketch-menu, .sketch-popup, .leaflet-popup')) return true;
  if (document.querySelector('.map-ctx-menu, .sketch-popup')) return true;
  finishAdjust();
  return true;
}

function finish() {
  const t = state.sketchTool;
  const tool = TOOLS[t];
  if (!tool || t === 'text') return;
  const need = tool.points || tool.min;
  if (pts.length < need) { pts = []; clearSnap(); renderDraft(); return; }
  const m = drawMap || shownMaps()[0] || map;
  const sketch = {
    tool: t,
    pts: pts.map(p => L.latLng(p)),
    color,
    dash: dashed,
    weight: strokeWeightOf(strokeWeight)
  };
  if (t === 'arrow') sketch.head = arrowHead(pts[0], pts[1]);
  const fg = mountShape(sketch, m);
  pts = [];
  clearSnap();
  renderDraft();
  if (fg) selectShape(fg);
  recordHistory();
}

function selectedWardSketchSource() {
  const name = state.selectedWard;
  if (!name || name === CITY_NAME) return null;
  const ward = (state.wardLabelsList || []).find(w => w.name === name);
  const geometry = wardDrawGeometry(name) || ward?.geometry || null;
  if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) return null;
  return { geometry, label: name, kind: 'ward', map: shownMaps()[0] || map };
}

/** Ưu tiên: lô/vùng đang viền chọn → thửa đang mở → đồ án đang focus → phường/xã đang chọn. */
function resolveSketchCloneSources() {
  const outlined = getSketchCloneSources();
  if (outlined.length) return outlined;
  const parcel = openParcelSketchSource();
  if (parcel) return [parcel];
  const project = focusedProjectSketchSource();
  if (project) return [project];
  const ward = selectedWardSketchSource();
  if (ward) return [ward];
  return [];
}

function cleanOuterRing(ring) {
  const out = [];
  for (const p of ring || []) {
    if (!p || p.length < 2) continue;
    const lng = Number(p[0]);
    const lat = Number(p[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    const prev = out[out.length - 1];
    if (prev && prev[0] === lng && prev[1] === lat) continue;
    out.push([lng, lat]);
  }
  if (out.length > 1) {
    const a = out[0];
    const b = out[out.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) out.pop();
  }
  return out.length >= 3 ? out : null;
}

function simplifyRing(ring) {
  if (!ring || ring.length <= CLONE_MAX_VERTS) return ring;
  if (typeof turf === 'undefined') return ring.slice(0, CLONE_MAX_VERTS);
  let tol = 0.00001;
  let pts = ring;
  for (let i = 0; i < 8 && pts.length > CLONE_MAX_VERTS; i++) {
    try {
      const closed = [...pts, pts[0]];
      const simple = turf.simplify(turf.polygon([closed]), { tolerance: tol, highQuality: false });
      const next = cleanOuterRing(simple?.geometry?.coordinates?.[0]);
      if (next && next.length >= 3) pts = next;
    } catch { /* giữ ring hiện tại */ }
    tol *= 2;
  }
  if (pts.length > CLONE_MAX_VERTS) {
    const step = Math.ceil(pts.length / CLONE_MAX_VERTS);
    const sparse = pts.filter((_, i) => i % step === 0);
    pts = sparse.length >= 3 ? sparse : pts.slice(0, CLONE_MAX_VERTS);
  }
  return pts;
}

function outerRingsOf(geometry) {
  if (!geometry) return [];
  const polys = geometry.type === 'Polygon'
    ? [geometry.coordinates]
    : geometry.type === 'MultiPolygon'
      ? geometry.coordinates
      : [];
  return polys.map(poly => simplifyRing(cleanOuterRing(poly?.[0]))).filter(Boolean);
}

function addPolygonFromRing(ring, host, tip) {
  const lls = ring.map(([lng, lat]) => L.latLng(lat, lng));
  const sketch = {
    tool: 'polygon',
    pts: lls,
    color,
    dash: dashed,
    weight: strokeWeightOf(strokeWeight)
  };
  return mountShape(sketch, host, tip);
}

/**
 * Nhân bản ranh đối tượng đang chọn thành đa giác phác thảo (thửa, lô QH, đồ án, phường/xã).
 * @returns {{ count: number, label: string }|null}
 */
export function cloneSelectionToSketch() {
  const sources = resolveSketchCloneSources();
  if (!sources.length) {
    showToast('Hãy chọn thửa đất, lô quy hoạch, đồ án hoặc phường/xã trước khi nhân bản.', 'info');
    return null;
  }
  if (pts.length) {
    showToast('Hãy kết thúc nét đang vẽ trước khi nhân bản ranh.', 'warn');
    return null;
  }
  if (live?.session.isEditing()) finishAdjust();
  if (!open) setOpen(true);
  else if (collapsed) { collapsed = false; syncButtons(); }

  const hostPref = sources[0].map;
  const shown = shownMaps();
  const host = (hostPref && shown.includes(hostPref)) ? hostPref : (shown[0] || map);
  if (!host) {
    showToast('Không có bản đồ để ghi phác thảo.', 'error');
    return null;
  }

  const created = [];
  let label = sources[0].label || CLONE_KIND_LABEL[sources[0].kind] || 'đối tượng';
  sources.forEach((src, i) => {
    const rings = outerRingsOf(src.geometry);
    const tipBase = src.label || CLONE_KIND_LABEL[src.kind] || 'Phác thảo';
    rings.forEach((ring, j) => {
      const tip = rings.length > 1 || sources.length > 1
        ? `${tipBase} · ${i + 1}.${j + 1}`
        : tipBase;
      created.push(addPolygonFromRing(ring, host, tip));
    });
    if (src.label) label = src.label;
    else if (CLONE_KIND_LABEL[src.kind]) label = CLONE_KIND_LABEL[src.kind];
  });
  if (!created.length) {
    showToast('Ranh đang chọn không chuyển được thành đa giác phác thảo.', 'warn');
    return null;
  }
  selectShape(created[created.length - 1]);
  recordHistory();
  const bounds = L.featureGroup(created).getBounds?.();
  if (bounds?.isValid?.()) host.fitBounds(bounds, { padding: [36, 36], maxZoom: 18 });
  showToast(
    created.length === 1
      ? `✓ Đã nhân bản ranh ${label} thành phác thảo`
      : `✓ Đã nhân bản ${created.length} đa giác từ ${label}`,
    'success'
  );
  return { count: created.length, label };
}

function releaseSketchSelection() {
  if (!live && !pickFg && !pickedItems.size) return;
  const host = live?.fg?.sketchHost || pickFg?.sketchHost || map;
  if (live?.session.isEditing()) finishAdjust();
  setPick(null);
  live = null;
  host?.closePopup();
}

function onSketchDeleteKey(e) {
  if (e.key !== 'Delete' || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
  const tag = e.target && e.target.tagName;
  if ((tag && /^(INPUT|SELECT|TEXTAREA)$/.test(tag)) || e.target?.isContentEditable) return;
  if (editor || pts.length) return;
  if (pickedItems.size) {
    e.preventDefault();
    (pickFg ? interactHost(pickFg) : map)?.closePopup();
    removePicked();
    return;
  }
  if (deleteSelectedMeasure()) e.preventDefault();
}

function removeShape(fgOrItem, opts = {}) {
  const item = itemOf(fgOrItem);
  if (!item) return;
  if (moveSession && (sameItem(moveSession.fg, item) || moveSession.pack?.some(p => p.item === item))) endMove(true);
  if (live && sameItem(live.fg, item)) dropAdjust();
  if (sameItem(hoverFg, item)) hoverFg = null;
  pickedItems.delete(item);
  if (sameItem(pickFg, item)) pickFg = pickedItems.size ? viewOf([...pickedItems][pickedItems.size - 1]) : null;
  item.views.forEach((fg, host) => {
    hosts.get(host)?.group.removeLayer(fg);
  });
  shapes = shapes.filter(s => s !== item);
  if (!opts.silent) recordHistory();
  syncButtons();
}

function removePicked() {
  const list = [...pickedItems];
  if (!list.length) return;
  suppressHistory = true;
  list.forEach(item => removeShape(item, { silent: true }));
  suppressHistory = false;
  recordHistory();
}

function clearAllShapes() {
  suppressHistory = true;
  dropAdjust();
  closeEditor(false);
  hosts.forEach(h => h.group.clearLayers());
  shapes = [];
  pts = [];
  hoverFg = null;
  pickFg = null;
  pickedItems.clear();
  const investRow = $('sketchInvestRow');
  if (investRow) investRow.hidden = true;
  suppressHistory = false;
  recordHistory();
  syncButtons();
}

const isAdmin = () => state.currentUserRole === 'ADMIN' && !!state.authToken;

/** Chỉ đa giác / vòng tròn → Polygon hoặc MultiPolygon; bỏ đường, mũi tên, chữ. */
function areaGeometryFromShapes() {
  const polys = [];
  shapes.forEach(item => {
    const s = item.sketch;
    if (!s?.pts?.length) return;
    if (s.tool === 'polygon') {
      const ring = polygonRing(s);
      if (ring) polys.push([ring]);
      return;
    }
    if (s.tool === 'circle' && s.pts.length >= 2) {
      const r = distM(s.pts[0], s.pts[1]);
      if (r < 1) return;
      try {
        const circle = turf.circle([s.pts[0].lng, s.pts[0].lat], r / 1000, { steps: 64, units: 'kilometers' });
        if (circle?.geometry?.coordinates) polys.push(circle.geometry.coordinates);
      } catch { /* bỏ vòng tròn hỏng */ }
    }
  });
  if (!polys.length) return null;
  if (polys.length === 1) return { type: 'Polygon', coordinates: polys[0] };
  return { type: 'MultiPolygon', coordinates: polys };
}

function syncInvestUi() {
  const admin = canAdminAxis('dautu');
  const btn = $('btnSketchToInvest');
  if (btn) btn.hidden = !admin;
  const row = $('sketchInvestRow');
  if (row && (!admin || !shapes.length)) row.hidden = true;
}

async function saveSketchAsInvest() {
  if (!canAdminAxis('dautu')) {
    showToast('Cần quyền quản trị trục Dự án đầu tư để ghi dự án', 'error');
    return;
  }
  const name = String($('sketchInvestName')?.value || '').replace(/\s+/g, ' ').trim();
  const forCtptno = ctptnoSketchArmed();
  if (!name && !forCtptno) {
    showToast('Bắt buộc nhập tên dự án', 'error');
    $('sketchInvestName')?.focus();
    return;
  }
  const geometry = areaGeometryFromShapes();
  if (!geometry) {
    showToast('Cần ít nhất một đa giác hoặc vòng tròn để làm ranh dự án', 'error');
    return;
  }
  const btn = $('btnSketchInvestSave');
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  try {
    const ctptnoKey = forCtptno ? takeCtptnoSketch() : '';
    if (ctptnoKey) {
      await saveCtptnoEdit({ key: ctptnoKey, geometry });
      clearAllShapes();
      showToast('Đã ghi ranh vào chương trình nhà ở');
      document.dispatchEvent(new CustomEvent('qh:ctptno-edits'));
      return;
    }
    await createInvestFromSketch({ name, geometry });
    clearAllShapes();
    const nameEl = $('sketchInvestName');
    if (nameEl) nameEl.value = '';
    showToast('Đã ghi dự án vào Đang nghiên cứu');
  } catch (err) {
    showToast(err.message || 'Không ghi được dự án', 'error');
  } finally {
    if (btn?.isConnected) { btn.disabled = false; btn.textContent = 'Ghi'; }
    syncInvestUi();
  }
}

// ================== CHỮ (MTEXT) ==================
function textStyleCss(style = {}) {
  const parts = [];
  if (style.bold) parts.push('font-weight:700');
  else parts.push('font-weight:400');
  if (style.italic) parts.push('font-style:italic');
  if (style.underline) parts.push('text-decoration:underline');
  return parts.length ? `;${parts.join(';')}` : '';
}

function textHtml(text, c, sizePx, style = {}) {
  return `<div class="sketch-text-body" style="color:${c};font-size:${sizePx}px${textStyleCss(style)}">${escapeHtml(text).replace(/\n/g, '<br>')}</div>`;
}

function makeTextSketch(latlng, text, c, sizePx, m, mapLock, style = {}) {
  const lock = !!mapLock;
  // heightM: cỡ thực địa lúc ghi (DXF + khi khóa theo bản đồ thì scale theo zoom)
  return {
    tool: 'text',
    pts: [L.latLng(latlng)],
    color: c,
    text,
    sizePx,
    heightM: sizePx * metersPerPixel(latlng.lat, m),
    mapLock: lock,
    bold: !!(style.bold ?? textBold),
    italic: !!(style.italic ?? textItalic),
    underline: !!(style.underline ?? textUnderline)
  };
}

function placeEditor() {
  if (!editor) return;
  const p = editor.map.latLngToContainerPoint(editor.latlng);
  editor.el.style.left = `${Math.round(p.x)}px`;
  editor.el.style.top = `${Math.round(p.y)}px`;
  if (editor.mapLock && editor.heightM > 0) {
    const px = Math.max(5, Math.round(editor.heightM / metersPerPixel(editor.latlng.lat, editor.map)));
    if (px !== editor.sizePx) {
      editor.sizePx = px;
      styleEditor();
    }
  }
}

function fitEditor() {
  if (!editor) return;
  const el = editor.el;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

function styleEditor() {
  if (!editor) return;
  editor.el.style.color = editor.color;
  editor.el.style.fontSize = `${editor.sizePx}px`;
  editor.el.style.fontWeight = editor.bold ? '700' : '400';
  editor.el.style.fontStyle = editor.italic ? 'italic' : 'normal';
  editor.el.style.textDecoration = editor.underline ? 'underline' : 'none';
  fitEditor();
}

function closeEditor(commit) {
  if (!editor) return;
  const ed = editor;
  editor = null;
  ed.map.off('move zoom', placeEditor);
  ed.el.remove();
  const text = ed.el.value.replace(/\s+$/, '');
  if (commit && text.trim()) {
    const fg = mountShape(makeTextSketch(ed.latlng, text, ed.color, ed.sizePx, ed.map, ed.mapLock, {
      bold: ed.bold, italic: ed.italic, underline: ed.underline
    }), ed.map);
    if (fg) selectShape(fg);
    recordHistory();
  } else if (!commit && ed.restoreSketch) {
    const fg = mountShape(ed.restoreSketch, ed.map);
    if (fg) selectShape(fg);
  }
  syncButtons();
}

function openTextEditor(latlng, opts = {}, m) {
  closeEditor(true);
  const host = m || drawMap || map;
  const el = L.DomUtil.create('textarea', 'sketch-text-editor', host.getContainer());
  el.rows = 1;
  el.spellcheck = false;
  el.placeholder = 'Gõ chữ…';
  el.setAttribute('aria-label', 'Nội dung chữ phác thảo');
  el.value = opts.text || '';
  L.DomEvent.disableClickPropagation(el);
  L.DomEvent.disableScrollPropagation(el);
  const sizePx = opts.sizePx || textSize();
  const mapLock = opts.mapLock != null ? !!opts.mapLock : textMapLock();
  const heightM = opts.heightM > 0 ? opts.heightM : sizePx * metersPerPixel(latlng.lat, host);
  editor = {
    el, latlng: L.latLng(latlng), color: opts.color || color, sizePx,
    mapLock, heightM, restoreSketch: opts.restoreSketch || null, map: host,
    bold: opts.bold != null ? !!opts.bold : textBold,
    italic: opts.italic != null ? !!opts.italic : textItalic,
    underline: opts.underline != null ? !!opts.underline : textUnderline
  };
  syncTextMapLockUi(mapLock);
  attachTelex(el, () => telexOn);
  el.addEventListener('input', fitEditor);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); closeEditor(true); }
    else if (e.key === 'Escape') { e.preventDefault(); closeEditor(false); }
  });
  // Bấm sang bảng công cụ (đổi màu, cỡ chữ, Telex, khóa bản đồ) không đóng ô gõ
  el.addEventListener('blur', (e) => {
    if (e.relatedTarget && $('sketchPalette')?.contains(e.relatedTarget)) return;
    setTimeout(() => { if (editor && editor.el === el && document.activeElement !== el) closeEditor(true); }, 0);
  });
  host.on('move zoom', placeEditor);
  if (mapLock) {
    editor.sizePx = Math.max(5, Math.round(heightM / metersPerPixel(latlng.lat, host)));
  }
  placeEditor();
  styleEditor();
  setTimeout(() => { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 0);
}

function refocusEditor() {
  if (!editor) return;
  styleEditor();
  setTimeout(() => editor?.el.focus(), 0);
}

/** Click bản đồ đang xem khi đang chọn 1 công cụ phác thảo. targetMap: bản đồ nhận click (quy hoạch hoặc hiện trạng). */
export function handleSketchClick(latlng, targetMap) {
  const tool = TOOLS[state.sketchTool];
  if (!tool || !latlng) return;
  let m = targetMap || drawMap || map;
  const shown = shownMaps();
  if (shown.length === 1 && !shown.includes(m)) m = shown[0];
  if (!m) return;
  if (state.sketchTool === 'text') { openTextEditor(latlng, {}, m); return; }
  // Nét dở thuộc một bản đồ. Chia đôi lệch tâm thì click bên kia là tọa độ khác, bỏ qua.
  if (pts.length && drawMap && m !== drawMap && offsetSplit()) return;
  if (!pts.length) drawMap = m;
  hostOf(drawMap);
  const last = pts[pts.length - 1];
  if (last && pxDist(last, latlng) < DUP_PX) return;
  if (state.sketchTool === 'polygon' && pts.length >= 3 && pxDist(pts[0], latlng) < CLOSE_PX) { finish(); return; }
  pts.push(latlng);
  if (tool.points && pts.length >= tool.points) { finish(); return; }
  cursor = latlng;
  setSnap(pts.length - 1, drawMap);
  renderDraft();
}

function onMouseMove(e) {
  if (!state.sketchTool || state.sketchTool === 'text' || !pts.length || !drawMap) return;
  if (e.target !== drawMap && offsetSplit()) return;
  cursor = e.latlng;
  if (e.target === drawMap) setSnap(nearestSketchIndex(drawMap, e.latlng), drawMap);
  else setSnap(-1, null);
  renderDraft();
}

function onSketchContextMenu(e) {
  if (!state.sketchTool || state.sketchTool === 'text' || !pts.length || e.target !== drawMap || !e.latlng) return;
  const hit = nearestSketchIndex(drawMap, e.latlng);
  if (hit < 0) return;
  if (e.originalEvent) e.originalEvent._sketchHandled = true;
  stopShapeEvent(e);
  pts.splice(hit, 1);
  if (!pts.length) cursor = null;
  setSnap(pts.length ? nearestSketchIndex(drawMap, e.latlng) : -1, drawMap);
  renderDraft();
  syncButtons();
}

function onDblClick(e) {
  const tool = TOOLS[state.sketchTool];
  if (!tool || tool.points || state.sketchTool === 'text' || !pts.length) return;
  if (drawMap && e.target !== drawMap && offsetSplit()) return;
  finish();
}

function closeSketchPops(exceptId) {
  ['sketchColorPop', 'sketchWeightPop', 'sketchTextStylePop'].forEach((id) => {
    const pop = $(id);
    if (!pop || (exceptId && id === exceptId)) return;
    pop.hidden = true;
  });
  const colorBtn = $('btnSketchColor');
  if (colorBtn && exceptId !== 'sketchColorPop') colorBtn.setAttribute('aria-expanded', 'false');
  const weightBtn = $('btnSketchWeight');
  if (weightBtn && exceptId !== 'sketchWeightPop') weightBtn.setAttribute('aria-expanded', 'false');
  const styleBtn = $('btnSketchTextStyle');
  if (styleBtn && exceptId !== 'sketchTextStylePop') styleBtn.setAttribute('aria-expanded', 'false');
}

function toggleSketchPop(id) {
  const pop = $(id);
  if (!pop) return;
  const openPop = pop.hidden;
  closeSketchPops(openPop ? id : null);
  pop.hidden = !openPop;
  const btn = id === 'sketchColorPop'
    ? $('btnSketchColor')
    : id === 'sketchWeightPop'
      ? $('btnSketchWeight')
      : $('btnSketchTextStyle');
  if (btn) btn.setAttribute('aria-expanded', String(openPop));
}

function applySketchColor(next) {
  if (!next) return;
  color = next;
  if (editor) { editor.color = color; refocusEditor(); }
  let changed = false;
  eachPicked((item, s) => {
    s.color = color;
    paintShape(item);
    changed = true;
  });
  if (changed) recordHistory();
  renderDraft();
  syncButtons();
}

function applyStrokeWeight(next) {
  strokeWeight = strokeWeightOf(next);
  const weightSel = $('sketchStrokeWeight');
  if (weightSel && String(weightSel.value) !== String(strokeWeight)) weightSel.value = String(strokeWeight);
  let changed = false;
  eachPicked((item, s) => {
    if (s.tool === 'text') return;
    s.weight = strokeWeight;
    paintShape(item);
    changed = true;
  });
  if (changed) recordHistory();
  if (pts.length) renderDraft();
  syncButtons();
}

function applyTextStyleFlag(flag) {
  if (flag === 'bold') textBold = !textBold;
  else if (flag === 'italic') textItalic = !textItalic;
  else if (flag === 'underline') textUnderline = !textUnderline;
  else return;
  if (editor) {
    editor.bold = textBold;
    editor.italic = textItalic;
    editor.underline = textUnderline;
    refocusEditor();
  }
  let changed = false;
  eachPicked((item, s) => {
    if (s.tool !== 'text') return;
    s.bold = textBold;
    s.italic = textItalic;
    s.underline = textUnderline;
    paintShape(item);
    changed = true;
  });
  if (changed) recordHistory();
  syncButtons();
}

function syncButtons() {
  document.querySelectorAll('#sketchPalette [data-tool]').forEach(b => {
    const on = b.dataset.tool === state.sketchTool;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  document.querySelectorAll('#sketchPalette [data-color]').forEach(b => {
    const on = b.dataset.color === color;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', String(on));
  });
  const dashBtn = $('btnSketchDash');
  if (dashBtn) {
    dashBtn.classList.toggle('active', dashed);
    dashBtn.setAttribute('aria-pressed', String(dashed));
    dashBtn.title = dashed ? 'Nét đứt (bật)' : 'Nét đứt (tắt = nét liền)';
    const use = $('sketchDashUse');
    if (use) use.setAttribute('href', dashed ? '#i-sk-dash' : '#i-sk-solid');
  }
  const swatch = $('sketchColorSwatch');
  if (swatch) swatch.style.setProperty('--c', color);
  const w = strokeWeightOf(strokeWeight);
  const weightSel = $('sketchStrokeWeight');
  if (weightSel && String(weightSel.value) !== String(w)) weightSel.value = String(w);
  const weightMeta = STROKE_WEIGHTS.find(o => o.v === w) || STROKE_WEIGHTS[1];
  const weightBtn = $('btnSketchWeight');
  if (weightBtn) {
    const tip = `Độ dày nét: ${weightMeta.label}`;
    weightBtn.title = tip;
    weightBtn.setAttribute('aria-label', tip);
  }
  const weightUse = document.querySelector('#sketchWeightIcon use');
  if (weightUse) weightUse.setAttribute('href', `#i-sk-weight-${w}`);
  document.querySelectorAll('#sketchWeightPop [data-weight]').forEach(b => {
    const on = Number(b.dataset.weight) === w;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', String(on));
  });
  const styleMap = { bold: textBold, italic: textItalic, underline: textUnderline };
  document.querySelectorAll('#sketchTextStylePop [data-text-style]').forEach((b) => {
    const on = !!styleMap[b.dataset.textStyle];
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const styleBtn = $('btnSketchTextStyle');
  if (styleBtn) styleBtn.classList.toggle('active', textBold || textItalic || textUnderline);
  const undo = $('btnSketchUndo'), redo = $('btnSketchRedo');
  const clear = $('btnSketchClear'), save = $('btnSketchSave');
  if (undo) undo.disabled = !pts.length && !canHistoryUndo();
  if (redo) redo.disabled = !!pts.length || !canHistoryRedo();
  if (clear) clear.disabled = !shapes.length;
  if (save) save.disabled = !shapes.length;
  const saveRow = $('sketchSaveRow');
  if (saveRow && !shapes.length) saveRow.hidden = true;
  if (save) save.setAttribute('aria-expanded', String(!!saveRow && !saveRow.hidden));
  const textRow = $('sketchTextRow');
  if (textRow) textRow.hidden = state.sketchTool !== 'text';
  const telexBtn = $('btnSketchTelex');
  if (telexBtn) {
    telexBtn.classList.toggle('active', telexOn);
    telexBtn.setAttribute('aria-pressed', String(telexOn));
  }
  syncInvestUi();
  syncSizeBtn();
  const btn = $('btnSketch');
  if (btn) {
    btn.classList.toggle('active', open);
    btn.setAttribute('aria-pressed', String(open));
    if (sketchBtnTitle) btn.title = open ? 'Tắt phác thảo (hình đã vẽ vẫn giữ)' : sketchBtnTitle;
  }
  syncBar();
}

function placeFloat(el, btn) {
  if (!el || !btn || el.hidden) return;
  const phone = window.matchMedia('(max-width: 840px), ((pointer: coarse) and (max-height: 560px) and (max-width: 1400px))').matches;
  if (phone) {
    el.style.top = '';
    el.style.bottom = '';
    el.style.maxHeight = '';
    return;
  }
  /* Desktop #sketchPalette (absolute trong .map-toolbar): neo đáy = đáy #btnSketch; max-height tới #btnOverview. */
  if (el.id === 'sketchPalette') {
    const bar = btn.closest('.map-toolbar') || el.closest('.map-toolbar');
    const topBtn = bar?.querySelector('#btnOverview');
    if (!bar || !topBtn) {
      el.style.top = '';
      el.style.bottom = '';
      el.style.maxHeight = '';
      return;
    }
    const barRect = bar.getBoundingClientRect();
    const topRect = topBtn.getBoundingClientRect();
    const sketchRect = btn.getBoundingClientRect();
    /* bottom theo hệ tọa độ absolute của .map-toolbar (không phải viewport). */
    const bottom = Math.max(0, Math.round(barRect.bottom - sketchRect.bottom));
    const maxH = Math.max(160, Math.round(sketchRect.bottom - topRect.top));
    el.style.top = 'auto';
    el.style.bottom = `${bottom}px`;
    el.style.maxHeight = `${maxH}px`;
    return;
  }
  const bar = el.closest('.map-toolbar');
  const barTop = bar ? bar.getBoundingClientRect().top : 0;
  const titleBottom = document.getElementById('mapTitle')?.getBoundingClientRect().bottom ?? barTop;
  const top = Math.max(btn.offsetTop, titleBottom + 8 - barTop);
  el.style.top = `${top}px`;
  const bottom = document.body.classList.contains('bottom-collapsed')
    ? 12
    : (document.getElementById('bottomPanel')?.getBoundingClientRect().height || 0) + 12;
  el.style.maxHeight = `${Math.max(72, window.innerHeight - bottom - barTop - top - 8)}px`;
}

let sketchFloated = false;

function tuckSketchBar() {
  if (!open) return;
  if (state.sketchTool) {
    collapsed = true;
    syncButtons();
  } else setOpen(false);
}

/** Thanh đầy đủ khi chưa chọn công cụ hoặc khi mở lại; đang vẽ thì chỉ còn nút biểu tượng công cụ */
function syncBar() {
  const pal = $('sketchPalette');
  const pin = $('btnSketchPin');
  const btn = $('btnSketch');
  const showPin = !!(open && collapsed && state.sketchTool);
  const showPalette = open && !showPin;
  if (pal) pal.hidden = !showPalette;
  if (showPalette && !sketchFloated) {
    sketchFloated = true;
    announceFloat('sketch');
  }
  if (!showPalette) sketchFloated = false;
  if (pin) {
    pin.hidden = !showPin;
    pin.classList.toggle('active', showPin);
    pin.setAttribute('aria-pressed', String(showPin));
    if (showPin) {
      const href = document.querySelector(`#sketchPalette [data-tool="${state.sketchTool}"] use`)?.getAttribute('href');
      const use = pin.querySelector('use');
      if (href && use) use.setAttribute('href', href);
      const label = TOOLS[state.sketchTool]?.label || 'Phác thảo';
      pin.title = label;
      pin.setAttribute('aria-label', `${label}, mở lại bảng công cụ phác thảo`);
    }
  }
  placeFloat(pal, btn);
  placeFloat(pin, btn);
}

function setTool(tool) {
  if (moveSession) endMove(true);
  if (tool && !TOOLS[tool]) tool = null;
  if (live?.session.isEditing()) finishAdjust();
  if (tool !== 'text') closeEditor(true);
  clearDraft();
  pts = [];
  cursor = null;
  clearSnap();
  drawMap = null;
  if (tool && !state.sketchTool) announceTool('sketch');
  state.sketchTool = tool;
  collapsed = !!tool;
  syncMapChrome();
  setDrawAssist('sketch', !!tool && tool !== 'text');
  renderDraft();
  syncButtons();
}

function syncMapChrome() {
  const tool = state.sketchTool;
  const shown = new Set(shownMaps());
  sketchMaps().forEach(m => {
    const on = !!tool && shown.has(m);
    const el = m.getContainer();
    el.classList.toggle('sketch-mode', on);
    el.classList.toggle('sketch-text-mode', on && tool === 'text');
    if (tool) m.doubleClickZoom.disable();
    else m.doubleClickZoom.enable();
  });
}

/** Tắt phác thảo (công cụ và thanh); các hình đã vẽ vẫn giữ */
export function stopSketchTool() {
  if (open) setOpen(false);
}

function setOpen(on) {
  open = on;
  if (!on) {
    collapsed = false;
    closeSketchPops();
    setTool(null);
  }
  syncButtons();
}

function importSketchShapes(pack, toastMsg) {
  const host = shownMaps()[0] || map;
  let last = null;
  for (const s of pack.shapes) {
    const c = s.color || color;
    if (s.tool === 'text') {
      last = mountShape(makeTextSketch(s.pts[0], s.text, c, s.sizePx || textSize(), host, s.mapLock), host);
      continue;
    }
    const lls = s.pts.map(p => L.latLng(p.lat, p.lng));
    const w = strokeWeightOf(s.weight);
    const sketch = { tool: s.tool, pts: lls, color: c, dash: !!s.dash, weight: w };
    if (s.tool === 'arrow' && lls.length === 2) sketch.head = arrowHead(lls[0], lls[1]);
    last = mountShape(sketch, host);
  }
  const bounds = L.latLngBounds(pack.shapes.flatMap(s => s.pts.map(p => [p.lat, p.lng])));
  if (bounds.isValid()) host.fitBounds(bounds, { padding: [28, 28], maxZoom: 16 });
  if (!open) setOpen(true);
  if (last) selectShape(last);
  recordHistory();
  showToast(toastMsg, 'success');
}

async function importSketchFile(file) {
  const name = String(file.name || '');
  let pack;
  let kind = 'KML/KMZ';
  try {
    if (/\.dxf$/i.test(name)) {
      kind = 'DXF';
      if (file.size > KML_MAX_BYTES) throw new Error('File lớn hơn 8 MB. Rút gọn hình rồi nhập lại.');
      pack = sketchShapesFromDxf(await file.text());
    } else {
      pack = sketchShapesFromKml(await kmlTextFromFile(file));
    }
  } catch (err) {
    const msg = err.message || `Không nhập được file ${kind}.`;
    showToast(`❌ ${msg}`, 'error');
    return;
  }
  const extra = pack.dropped ? ` · bỏ qua ${pack.dropped}` : '';
  importSketchShapes(pack, `✓ Đã nhập ${pack.shapes.length} hình ${kind}${extra}`);
}

function saveAs(kind) {
  closeEditor(true);
  const items = shapes.map(item => item.sketch).filter(Boolean);
  if (!items.length) return;
  if (kind === 'dxf') exportDxf(items);
  else if (kind === 'kmz') exportKmz(items);
  else exportKml(items);
  const label = kind === 'dxf' ? 'DXF' : kind === 'kmz' ? 'KMZ' : 'KML';
  showToast(`✓ Đã tải ${label} (${items.length} hình)`, 'success');
  const row = $('sketchSaveRow');
  if (row) row.hidden = true;
  syncButtons();
}

export function initSketchLayer() {
  // MapLibre: phác thảo chạy qua maplibre/tools — không tạo L.featureGroup / map Leaflet ẩn.
  if (typeof window !== 'undefined'
    && (window.__qhMapEngine === 'maplibre' || document.documentElement?.dataset?.engine === 'maplibre')) {
    return;
  }
  if (!map) return;
  hostOf(map);
  if (planMap) hostOf(planMap);
  onViewChange(() => {
    syncMapChrome();
    if (editor?.map && !shownMaps().includes(editor.map)) closeEditor(true);
    if (live?.session.isEditing()) relocateLiveEdit();
    if (drawMap && pts.length && !shownMaps().includes(drawMap)) {
      clearDraft();
      pts = [];
      cursor = null;
      clearSnap();
      drawMap = null;
      syncButtons();
    }
  });

  document.addEventListener(FLOAT_OPEN_EVENT, (e) => { if (e.detail !== 'sketch') tuckSketchBar(); });
  document.addEventListener('auth:change', () => syncInvestUi());
  const pal = $('sketchPalette');
  const sketchBtn = $('btnSketch');
  sketchBtnTitle = sketchBtn?.title || '';
  window.addEventListener('resize', () => {
    if (!open) return;
    placeFloat(pal, sketchBtn);
    placeFloat($('btnSketchPin'), sketchBtn);
  });
  pal?.querySelectorAll('[data-color]').forEach(b => { b.style.setProperty('--c', b.dataset.color); });
  document.addEventListener('pointerdown', (e) => {
    // #sketchColorPop nằm ngoài .sketch-pop-wrap. Đóng ngay pointerdown thì click màu không tới
    // và hình đang chọn không đổi màu.
    if (e.target.closest?.('#sketchPalette .sketch-pop-wrap, #sketchColorPop, #btnSketchColor')) return;
    closeSketchPops();
  });
  sketchBtn?.addEventListener('click', () => setOpen(!open));
  wireSketchCoordImport(async (pack) => {
    try {
      const kind = pack.shape === 'polyline' ? 'đường gấp khúc' : 'đa giác';
      importSketchShapes(pack, `✓ Đã tạo ${kind} từ ${pack.points.length} điểm`);
    } catch (err) {
      showToast(`❌ ${err.message || 'Không tạo được ranh giới từ tọa độ.'}`, 'error');
      throw err;
    }
  });
  $('btnSketchPin')?.addEventListener('click', () => {
    collapsed = false;
    syncButtons();
  });
  $('sketchInvestName')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void saveSketchAsInvest();
    }
  });
  // Bật đo đạc, tra cứu, ghim, vẽ tuyến…: bỏ chọn công cụ phác thảo (hình đã vẽ vẫn giữ)
  document.addEventListener(TOOL_START_EVENT, (e) => { if (e.detail !== 'sketch') stopSketchTool(); });
  document.addEventListener(DRAW_SELECT_EVENT, (e) => {
    if (e.detail === 'measure') releaseSketchSelection();
  });
  document.addEventListener('keydown', onSketchDeleteKey);
  $('sketchTextSize')?.addEventListener('change', applySketchSize);
  $('sketchTextMapLock')?.addEventListener('change', applyTextMapLock);
  $('sketchStrokeWeight')?.addEventListener('change', (e) => {
    applyStrokeWeight(e.target.value);
  });
  pal?.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tool]');
    if (t) {
      closeSketchPops();
      setTool(state.sketchTool === t.dataset.tool ? null : t.dataset.tool);
      return;
    }
    if (e.target.closest('#btnSketchColor')) {
      toggleSketchPop('sketchColorPop');
      return;
    }
    if (e.target.closest('#btnSketchWeight')) {
      toggleSketchPop('sketchWeightPop');
      return;
    }
    if (e.target.closest('#btnSketchTextStyle')) {
      toggleSketchPop('sketchTextStylePop');
      return;
    }
    const styleFlag = e.target.closest('[data-text-style]');
    if (styleFlag) {
      applyTextStyleFlag(styleFlag.dataset.textStyle);
      return;
    }
    const c = e.target.closest('[data-color]');
    if (c) {
      applySketchColor(c.dataset.color);
      closeSketchPops();
      return;
    }
    const weightBtn = e.target.closest('[data-weight]');
    if (weightBtn) {
      applyStrokeWeight(weightBtn.dataset.weight);
      closeSketchPops();
      return;
    }
    if (e.target.closest('#btnSketchDash')) {
      dashed = !dashed;
      let changed = false;
      eachPicked((item, s) => {
        if (s.tool === 'text') return;
        s.dash = dashed;
        paintShape(item);
        changed = true;
      });
      if (changed) recordHistory();
      if (pts.length) renderDraft();
      syncButtons();
      return;
    }
    if (e.target.closest('#btnSketchTelex')) { telexOn = !telexOn; syncButtons(); refocusEditor(); return; }
    const exp = e.target.closest('[data-export]');
    if (exp) { saveAs(exp.dataset.export); return; }
    if (e.target.closest('#btnSketchSave')) {
      closeEditor(true);
      const row = $('sketchSaveRow');
      if (row && shapes.length) row.hidden = !row.hidden;
      if (row?.hidden) {
        const investRow = $('sketchInvestRow');
        if (investRow) investRow.hidden = true;
      }
      syncButtons();
      return;
    }
    if (e.target.closest('#btnSketchToInvest')) {
      closeEditor(true);
      if (!canAdminAxis('dautu')) {
        showToast('Cần quyền quản trị trục Dự án đầu tư để ghi dự án', 'error');
        return;
      }
      if (!shapes.length) return;
      const saveRow = $('sketchSaveRow');
      if (saveRow) saveRow.hidden = false;
      const row = $('sketchInvestRow');
      if (row) {
        row.hidden = !row.hidden;
        if (!row.hidden) $('sketchInvestName')?.focus();
      }
      syncButtons();
      return;
    }
    if (e.target.closest('#btnSketchInvestSave')) {
      void saveSketchAsInvest();
      return;
    }
    if (e.target.closest('#btnSketchUndo')) {
      sketchUndo();
      return;
    }
    if (e.target.closest('#btnSketchRedo')) {
      sketchRedo();
      return;
    }
    if (e.target.closest('#btnSketchClear')) {
      if (shapes.length && confirm(`Xóa toàn bộ ${shapes.length} hình phác thảo?`)) clearAllShapes();
      return;
    }
    if (e.target.closest('#btnSketchSize')) { cycleSketchSize(); return; }
    if (e.target.closest('#btnSketchImport')) {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.kml,.kmz,.dxf,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz,application/dxf,image/vnd.dxf';
      input.addEventListener('change', () => {
        const file = input.files && input.files[0];
        if (file) importSketchFile(file);
      });
      input.click();
      return;
    }
    if (e.target.closest('#btnSketchClone')) {
      cloneSelectionToSketch();
      return;
    }
    if (e.target.closest('#btnSketchClose')) setOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !moveSession || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    e.preventDefault();
    e.stopPropagation();
    endMove(false);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (!live?.session.isEditing() || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === 'Escape') {
      const pop = document.querySelector('.sketch-popup');
      if (pop) {
        (live.fg.sketchHost || map).closePopup();
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (document.querySelector('.map-ctx-menu')) return;
      e.preventDefault();
      e.stopPropagation();
      cancelAdjust();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      finishAdjust();
    }
  }, true);
  document.addEventListener('keydown', (e) => {
    if (!state.sketchTool || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === 'Escape') { if (pts.length) { pts = []; cursor = null; clearSnap(); renderDraft(); syncButtons(); } else setTool(null); }
    else if (e.key === 'Enter') finish();
    else if (e.key === 'Backspace' && pts.length) {
      e.preventDefault();
      pts.pop();
      setSnap(cursor && drawMap && pts.length ? nearestSketchIndex(drawMap, cursor) : -1, drawMap);
      renderDraft();
      syncButtons();
    }
  });
  syncButtons();
}
