// Xuất bản đồ PDF khổ A3–4A0 trên MapLibre — parity đầy đủ với Leaflet printLayout.js:
// - Khung xem trước (#printPreview, #printFrame, #printFrameRight, #printMaxGuide), kéo 4 góc giữ tỷ lệ
// - Chọn khổ A3, A2, A1, A0, 2A0, 4A0 (ngang), chọn dạng khung (Khung trống / Ghi chú bên phải) và chia đôi hai ô (HT | QH)
// - Chụp MapLibre offscreen độ phân giải cao (single-frame cho A3/A2, tile-and-stitch cho A1–4A0) giữ đủ mọi lớp đang bật
// - Lưới tọa độ VN-2000, hướng Bắc, tỷ lệ, thước tỷ lệ, chú giải động theo lớp/cấp đang bật, khung tên & ghi chú bằng font BeVietnamPro (printVector.js)

import { announceFloat, FLOAT_OPEN_EVENT, escapeHtml, distanceMeters, loadJsPdf, showToast } from '../utils.js';
import { state } from '../state.js';
import { wgs84ToVn2000 } from '../cadImport.js';
import { popMethod } from '../popMethod.js';
import { getLevel, levelChk, LEVELS } from '../mapLevel.js';
import { LEGEND_SETS, TT16_STYLES, tt16SwatchCss, TT16_PATTERN_ZOOM } from '../tt16Symbols.js';
import {
  PX_MM, loadPrintFonts, createPdf, cleanText, setFont, setAlpha, withClip, parseColor, drawDom
} from '../printVector.js';
import { isSplitGlOn, getPlanMapGl } from './planMapGl.js';
import { registerTt16Images } from './tt16Images.js';
import { registerInfraIcons } from './infra/icons.js';
import { lotFillOpacity, syncFeatureSymbology } from './symbology.js';
import {
  PRINT_DPI, BASE_MAX_PIXELS, planTiles, renderMapImage, readGlLimits
} from './print/index.js';
import {
  injectToolsIntoPrintStyle,
  raiseToolLayersOnMap,
  paintSketchItemsToPdf,
  readLiveSketchItems,
  sketchExportCoverage
} from './print/sketchPdf.js';

const CITY_NAME = 'Thành phố Huế';
const DPI = 96;
const A3 = { pageW: 1587, pageH: 1122, m: 24, side: 372, gutX: 44, gutY: 36 };
export const PAPERS = [
  { id: 'a3', label: 'A3', wMm: 420, hMm: 297 },
  { id: 'a2', label: 'A2', wMm: 594, hMm: 420 },
  { id: 'a1', label: 'A1', wMm: 841, hMm: 594 },
  { id: 'a0', label: 'A0', wMm: 1189, hMm: 841 },
  { id: '2a0', label: '2A0', wMm: 1682, hMm: 1189 },
  { id: '4a0', label: '4A0', wMm: 2378, hMm: 1682 }
];
export const FRAME_LABEL = { plain: 'Khung trống', side: 'Ghi chú bên phải' };
const DEFAULT_NOTE = 'Bản đồ phục vụ tham khảo, không thay thế hồ sơ quy hoạch được phê duyệt.';
const NICE_STEPS = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000];
const INK = [15, 23, 42];
const LEVEL_SET = { qhc25: 'QHC25', qhc10: 'QHC', qhpk: 'QHPK', qhct: 'QHCT' };
const INFRA_LEGEND = [
  ['chk_c1', 'Park.png'], ['chk_c2', 'Parking.png'], ['chk_c3', 'Mamnon.png'], ['chk_c4', 'Tieuhoc.png'],
  ['chk_c5', 'THCS.png'], ['chk_c10', 'THPT.png'], ['chk_c6', 'Yte.png'], ['chk_c7', 'Vanhoa.png'],
  ['chk_c8', 'Cho.png'], ['chk_c9', 'Unused.png'], ['chk_c11', 'Bus.svg'], ['chk_c12', 'Pccc.svg'],
  ['chk_c13', 'Nghiatrang.svg'], ['chk_c14', 'Noxh.svg']
];

const A3_DUAL = (() => {
  const { pageW, pageH, m: M } = A3;
  const gap = A3.gutX;
  const sec = 20;
  const titleH = Math.round((pageH - 2 * M) * 0.08);
  const notesH = Math.round((pageH - 2 * M) * 0.14);
  const mapsY = M + titleH + sec;
  const notesY = pageH - M - notesH;
  const mapsH = notesY - mapsY - sec;
  const mapW = (pageW - 2 * M - gap) / 2;
  return {
    titleH, notesH, mapsH, mapW, gap, sec,
    aspect: mapW / mapsH,
    title: { x: M, y: M, w: pageW - 2 * M, h: titleH },
    left: { x: M, y: mapsY, w: mapW, h: mapsH },
    right: { x: M + mapW + gap, y: mapsY, w: mapW, h: mapsH },
    notes: { x: M, y: notesY, w: pageW - 2 * M, h: notesH }
  };
})();
const FRAME_ASPECT_DUAL = A3_DUAL.aspect;

const $ = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);
const checked = (id) => !!$(id)?.checked;
const spaced = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const dotted = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const toMm = (r) => ({ x: r.x * PX_MM, y: r.y * PX_MM, w: r.w * PX_MM, h: r.h * PX_MM });

export function chromeScale(s) {
  return Math.pow(Math.max(s, 1e-6), 0.4);
}

export function sheetOf(id, kind = 'side') {
  const paper = PAPERS.find(p => p.id === id) || PAPERS[0];
  const pageW = Math.floor(paper.wMm / 25.4 * DPI);
  const pageH = Math.floor(paper.hMm / 25.4 * DPI);
  const s = pageW / A3.pageW;
  const cs = chromeScale(s);
  const M = A3.m * s;
  const GUT_X = A3.gutX * s;
  const GUT_Y = A3.gutY * s;
  if (kind === 'plain') {
    const gut = 36 * s;
    const maxW = pageW - 2 * M - 2 * gut;
    const maxH = pageH - 2 * M - 2 * gut;
    const aspect = pageW / pageH;
    let w = maxW, h = w / aspect;
    if (h > maxH) { h = maxH; w = h * aspect; }
    const x = M + gut + (maxW - w) / 2;
    const y = M + gut + (maxH - h) / 2;
    return { paper, pageW, pageH, s, cs, M, SIDE_W: 0, GUT_X: gut, GUT_Y: gut, frame: { x, y, w, h }, kind: 'plain' };
  }
  const SIDE_W = Math.min(A3.side * cs, pageW * 0.22);
  const x = M + GUT_X;
  const y = M + GUT_Y;
  const w = pageW - M - SIDE_W - GUT_X - x;
  const h = pageH - M - GUT_Y - y;
  return { paper, pageW, pageH, s, cs, M, SIDE_W, GUT_X, GUT_Y, frame: { x, y, w, h }, kind: 'side' };
}

export function sheetOfDual(id) {
  const paper = PAPERS.find(p => p.id === id) || PAPERS[0];
  const pageW = Math.floor(paper.wMm / 25.4 * DPI);
  const pageH = Math.floor(paper.hMm / 25.4 * DPI);
  const s = pageW / A3.pageW;
  const cs = chromeScale(s);
  const M = A3.m * s;
  const gap = A3_DUAL.gap * s;
  const sec = A3_DUAL.sec * s;
  const titleH = Math.min(A3_DUAL.titleH * cs, (pageH - 2 * M) * 0.08);
  const notesH = Math.min(A3_DUAL.notesH * cs, (pageH - 2 * M) * 0.16);
  const mapsY = M + titleH + sec;
  const notesY = pageH - M - notesH;
  const mapsH = notesY - mapsY - sec;
  const mapW = (pageW - 2 * M - gap) / 2;
  const leftFrame = { x: M, y: mapsY, w: mapW, h: mapsH };
  const rightFrame = { x: M + mapW + gap, y: mapsY, w: mapW, h: mapsH };
  return {
    paper, pageW, pageH, s, cs, M, SIDE_W: 0, GUT_X: gap, GUT_Y: sec,
    dual: true,
    frame: leftFrame,
    leftFrame,
    rightFrame,
    titleBand: { x: M, y: M, w: pageW - 2 * M, h: titleH },
    notesBand: { x: M, y: notesY, w: pageW - 2 * M, h: notesH }
  };
}

export function computePrintPixels(frameW, frameH, { targetDpi = PRINT_DPI, maxPixels = BASE_MAX_PIXELS } = {}) {
  const cssW = Math.max(120, Math.round(frameW));
  const cssH = Math.max(120, Math.round(frameH));
  const idealPr = targetDpi / DPI;
  const maxPrByBudget = Math.sqrt(maxPixels / Math.max(1, cssW * cssH));
  const pixelRatio = Math.max(0.5, Math.min(idealPr, maxPrByBudget));
  const deviceW = Math.max(1, Math.round(cssW * pixelRatio));
  const deviceH = Math.max(1, Math.round(cssH * pixelRatio));
  return { cssW, cssH, pixelRatio, deviceW, deviceH, pixels: deviceW * deviceH };
}

export function cloneLiveStyle(liveMap, { showHatch = false, solidOpacity = null, sketchItems = null } = {}) {
  const raw = liveMap?.getStyle?.();
  if (!raw || typeof raw !== 'object') return null;
  const style = JSON.parse(JSON.stringify(raw));
  if (style.sources && typeof liveMap.getSource === 'function') {
    for (const [sid, srcSpec] of Object.entries(style.sources)) {
      if (srcSpec?.type === 'geojson') {
        try {
          const ser = liveMap.getSource(sid)?.serialize?.();
          if (ser && ser.data !== undefined) srcSpec.data = ser.data;
        } catch { /* */ }
      }
    }
  }
  // Ép GeoJSON phác thảo từ API tools (chữ vẫn HTML overlay — vẽ vector sau trên PDF)
  const items = sketchItems != null ? sketchItems : readLiveSketchItems();
  injectToolsIntoPrintStyle(style, items);
  if (!showHatch && Array.isArray(style.layers)) {
    const fillOp = Number.isFinite(solidOpacity) ? solidOpacity : lotFillOpacity();
    for (const layer of style.layers) {
      const id = String(layer?.id || '');
      if (/^plan-.*-pat-/.test(id)) {
        layer.layout = { ...(layer.layout || {}), visibility: 'none' };
      } else if (/^plan-.*-white$/.test(id)) {
        layer.paint = { ...(layer.paint || {}), 'fill-opacity': fillOp };
      }
    }
  }
  return style;
}

// ================== TRẠNG THÁI UI XEM TRƯỚC ==================
let busy = false;
let previewOn = false;
let paperId = 'a3';
let frameKind = 'side';
let frameUser = null;
let dockBound = false;
let frameObserver = null;
let classObserver = null;
let heldRightCollapsed = null;
let showGrid = true;
let showMapBanner = false;
let showHatch = false;
let hooks = {};

const proto = () => (typeof window !== 'undefined' ? window.__maplibreProto : null);
const mainMap = () => proto()?.map || null;
const maplibreglRef = () => proto()?.maplibregl || (typeof window !== 'undefined' ? window.maplibregl : null);

function dualLayout() { return !!(isSplitGlOn() && getPlanMapGl()); }
function previewAspect() {
  if (dualLayout()) return FRAME_ASPECT_DUAL;
  const s = sheetOf(paperId, frameKind);
  return s.frame.w / s.frame.h;
}
function activeSheet() { return dualLayout() ? sheetOfDual(paperId) : sheetOf(paperId, frameKind); }
function latLngAt(m, x, y) { const ll = m.unproject([x, y]); return { lat: ll.lat, lng: ll.lng }; }
function currentBasemapLabel() {
  const sel = $('basemapSelect');
  return sel?.selectedOptions?.[0]?.textContent?.trim() || 'Bản đồ nền';
}
function defaultTitle() {
  if (dualLayout()) return 'SO SÁNH HIỆN TRẠNG – QUY HOẠCH';
  const mapTitle = $('mapTitle')?.textContent?.trim();
  if (mapTitle && mapTitle.length >= 6) return mapTitle.toUpperCase();
  const city = !state.selectedWard || state.selectedWard === CITY_NAME;
  return city ? 'BẢN ĐỒ QUY HOẠCH & HẠ TẦNG ĐÔ THỊ' : 'BẢN ĐỒ HIỆN TRẠNG – QUY HOẠCH';
}
function splitSideLabel(selectId, fallback) {
  const txt = $(selectId)?.selectedOptions?.[0]?.textContent?.trim();
  return (txt || fallback).toUpperCase();
}

// ================== LƯỚI TỌA ĐỘ VN-2000 & KHUNG TỜ ==================
function edgeCrossings(pointAt, len, axis, step, m) {
  const out = [];
  let prev = null;
  for (let t = 0; t <= len; t += 2) {
    const p = pointAt(t);
    const ll = latLngAt(m, p[0], p[1]);
    const v = wgs84ToVn2000(ll.lat, ll.lng)[axis];
    if (prev) {
      const a = Math.floor(prev.v / step), b = Math.floor(v / step);
      if (a !== b) {
        const value = Math.max(a, b) * step;
        out.push({ value, t: prev.t + (t - prev.t) * (value - prev.v) / (v - prev.v) });
      }
    }
    prev = { t, v };
  }
  return out;
}
function niceStep(span, target, steps) {
  return steps.find(s => span / s <= target) || steps[steps.length - 1];
}
function computeGrid(rect, m) {
  const vn = (x, y) => { const ll = latLngAt(m, x, y); return wgs84ToVn2000(ll.lat, ll.lng); };
  const spanE = Math.abs(vn(rect.x + rect.w, rect.y + rect.h / 2)[0] - vn(rect.x, rect.y + rect.h / 2)[0]);
  const spanN = Math.abs(vn(rect.x + rect.w / 2, rect.y)[1] - vn(rect.x + rect.w / 2, rect.y + rect.h)[1]);
  const step = niceStep(Math.max(spanE, spanN), 7, NICE_STEPS);
  return {
    step,
    size: { w: rect.w, h: rect.h },
    top: edgeCrossings(t => [rect.x + t, rect.y], rect.w, 0, step, m),
    bottom: edgeCrossings(t => [rect.x + t, rect.y + rect.h], rect.w, 0, step, m),
    left: edgeCrossings(t => [rect.x, rect.y + t], rect.h, 1, step, m),
    right: edgeCrossings(t => [rect.x + rect.w, rect.y + t], rect.h, 1, step, m)
  };
}

function drawFrameGrid(pdf, grid, framePx, sheet, { ticks = true, gridLines = true } = {}) {
  const F = toMm(framePx);
  const cs = sheet.cs || 1;
  const u = cs * PX_MM;
  const fx = F.w / grid.size.w;
  const fy = F.h / grid.size.h;
  const pair = (a, b) => {
    const mp = new Map(b.map(p => [p.value, p.t]));
    return a.filter(p => mp.has(p.value)).map(p => [p, mp.get(p.value)]);
  };
  if (gridLines) {
    withClip(pdf, F, () => {
      pdf.setDrawColor(255, 255, 255);
      pdf.setLineWidth(0.7 * u);
      pdf.setLineCap('butt');
      pdf.setLineDashPattern([6 * u, 4 * u], 0);
      setAlpha(pdf, 1, 0.55);
      pair(grid.top, grid.bottom).forEach(([p, tb]) => pdf.line(F.x + p.t * fx, F.y, F.x + tb * fx, F.y + F.h));
      pair(grid.left, grid.right).forEach(([p, tr]) => pdf.line(F.x, F.y + p.t * fy, F.x + F.w, F.y + tr * fy));
    });
    pdf.setLineDashPattern([], 0);
    setAlpha(pdf, 1, 1);
    pdf.setDrawColor(...INK);
    pdf.setTextColor(...INK);
    pdf.setLineWidth(1 * u);
    setFont(pdf, false, 9.5 * cs);
    if (ticks) {
      const tick = 5.5 * u, gap = 7 * u, sideGap = 12 * u, fontMm = 9.5 * u;
      grid.top.forEach(p => { const x = F.x + p.t * fx; pdf.line(x, F.y - tick, x, F.y); pdf.text(spaced(p.value), x, F.y - gap, { align: 'center', baseline: 'bottom' }); });
      grid.bottom.forEach(p => { const x = F.x + p.t * fx; pdf.line(x, F.y + F.h, x, F.y + F.h + tick); pdf.text(spaced(p.value), x, F.y + F.h + gap, { align: 'center', baseline: 'top' }); });
      const sideLabel = (xc, y, value) => { const str = spaced(value); pdf.text(str, xc + fontMm * 0.36, y + pdf.getTextWidth(str) / 2, { angle: 90 }); };
      grid.left.forEach(p => { const y = F.y + p.t * fy; pdf.line(F.x - tick, y, F.x, y); sideLabel(F.x - sideGap, y, p.value); });
      grid.right.forEach(p => { const y = F.y + p.t * fy; pdf.line(F.x + F.w, y, F.x + F.w + tick, y); sideLabel(F.x + F.w + sideGap, y, p.value); });
    }
  }
  pdf.setDrawColor(...INK);
  setAlpha(pdf, 1, 1);
  pdf.setLineJoin('miter');
  pdf.setLineWidth(1.4 * u);
  pdf.rect(F.x, F.y, F.w, F.h, 'S');
}

function drawPageChrome(pdf, sheet, { sideSep = true } = {}) {
  const u = (sheet.cs || 1) * PX_MM;
  const M = sheet.M * PX_MM, W = sheet.pageW * PX_MM, H = sheet.pageH * PX_MM, inset = 4 * u;
  pdf.setDrawColor(...INK);
  setAlpha(pdf, 1, 1);
  pdf.setLineJoin('miter');
  pdf.setLineWidth(2.4 * u);
  pdf.rect(M, M, W - 2 * M, H - 2 * M, 'S');
  pdf.setLineWidth(0.8 * u);
  pdf.rect(M + inset, M + inset, W - 2 * M - 2 * inset, H - 2 * M - 2 * inset, 'S');
  if (sideSep && sheet.SIDE_W > 0) {
    const sepX = W - M - sheet.SIDE_W * PX_MM;
    pdf.line(sepX, M + inset, sepX, H - M - inset);
  }
  if (sheet.notesBand) {
    const y = sheet.notesBand.y * PX_MM;
    pdf.line(M + inset, y, W - M - inset, y);
  }
}

function drawGridPdf(pdf, grid, sheet) {
  drawFrameGrid(pdf, grid, sheet.frame, sheet, { ticks: showGrid, gridLines: showGrid });
  drawPageChrome(pdf, sheet, { sideSep: sheet.SIDE_W > 0 });
}

function drawMapCornerLabel(pdf, framePx, text, sheet) {
  const F = toMm(framePx);
  const cs = sheet.cs || 1, u = cs * PX_MM;
  setFont(pdf, true, 11 * cs);
  const padX = 4 * u, padY = 2.2 * u;
  const tw = pdf.getTextWidth(cleanText(text));
  const boxW = tw + padX * 2, boxH = 11 * u + padY;
  const x = F.x + 4 * u, y = F.y + 4 * u;
  pdf.setFillColor(15, 23, 42);
  setAlpha(pdf, 0.82, 1);
  pdf.roundedRect(x, y, boxW, boxH, 1.2 * u, 1.2 * u, 'F');
  pdf.setTextColor(255, 255, 255);
  setAlpha(pdf, 1, 1);
  pdf.text(cleanText(text), x + padX, y + boxH / 2, { baseline: 'middle' });
  pdf.setTextColor(...INK);
}

// ================== CHÚ GIẢI & HTML KHUNG TÊN ==================
function mapBannerHtml(frame, title, cs) {
  if (!showMapBanner || !title) return '';
  const pad = 14 * (cs || 1);
  return '<div class="pa3-map-banner" style="left:' + frame.x + 'px; top:' + (frame.y + pad) + 'px; width:' + frame.w + 'px"><b>' + escapeHtml(title) + '</b></div>';
}

function levelLegendRows(s) {
  const lv = getLevel();
  const chk = $(levelChk(lv));
  if (chk && !chk.checked) return [];
  const label = LEVELS.find(l => l.id === lv)?.label || '';
  if (lv === 'urban') {
    const items = [...document.querySelectorAll('#urbanLegend .ua-legend-item')];
    if (!items.length) return [];
    return ['<div class="pa3-lg-head">Phân loại đô thị</div>', ...items.map(it => '<div class="pa3-lg-row pa3-lg-ua">' + it.innerHTML + '</div>')];
  }
  const set = LEGEND_SETS[LEVEL_SET[lv]];
  if (!set || !set.groups.length) return [];
  const row = (style, text) => '<div class="pa3-lg-row"><i class="pa3-lg-sym pa3-lg-land" style="' + style + '"></i>' + escapeHtml(text) + '</div>';
  const out = ['<div class="pa3-lg-head">Sử dụng đất – ' + escapeHtml(label) + '</div>'];
  set.groups.forEach(([name, keys]) => {
    out.push('<div class="pa3-lg-group">' + escapeHtml(name) + '</div>');
    keys.forEach(key => {
      if (typeof key === 'object') {
        out.push(row('background:' + key.color + ';border-color:' + key.color, key.label));
        return;
      }
      const st = TT16_STYLES[key];
      const c = st && parseColor(st.color);
      if (!c) return;
      out.push(row('background-color:rgba(' + c.r + ',' + c.g + ',' + c.b + ',0.35);' + tt16SwatchCss(key, 0.6 * s) + 'border-color:' + st.color, st.label));
    });
  });
  return out;
}

function satPrintLegendGl() {
  const out = [];
  for (const [chkId, legId] of [['chk_sarflood', 'sarFloodLegend'], ['chk_lst', 'lstLegend'], ['chk_ndvi', 'ndviLegend'], ['chk_newdev', 'newDevLegend'], ['chk_forest', 'forestLegend']]) {
    if (!checked(chkId)) continue;
    const html = $(legId)?.innerHTML?.trim();
    if (html) out.push('<div class="pa3-lg-ramp">' + html + '</div>');
  }
  return out.join('');
}

function legendRows(s) {
  const rows = [];
  const infra = INFRA_LEGEND.filter(([id]) => checked(id));
  infra.forEach(([id, file]) => {
    const text = ($(id)?.labels?.[0]?.textContent || '').trim().replace(/^\d+\.\s*/, '');
    rows.push('<div class="pa3-lg-row"><img class="pa3-lg-icon" src="./icons/' + file + '" alt="">' + escapeHtml(text) + '</div>');
  });
  if (infra.length) {
    rows.push('<div class="pa3-lg-row"><img class="pa3-lg-icon" src="./icons/Park2.png" alt="">Công trình chờ duyệt (đề xuất)</div>');
  }
  if (document.querySelector('.btn-dot-buffer[aria-pressed="true"]')) {
    rows.push('<div class="pa3-lg-row"><i class="pa3-lg-sym pa3-lg-buffer"></i>Vùng phủ / bán kính phục vụ</div>');
  }
  if (state.selectedWard && state.selectedWard !== CITY_NAME) {
    rows.push('<div class="pa3-lg-row"><i class="pa3-lg-sym pa3-lg-ward"></i>Phạm vi ' + escapeHtml(state.selectedWard) + '</div>');
  }
  if (checked('chk_bound')) rows.push('<div class="pa3-lg-row"><i class="pa3-lg-sym pa3-lg-bound"></i>Ranh giới phường, xã</div>');
  if (checked('chk_roads')) {
    [['#fb923c', 3, 'Đường trục chính'], ['#60a5fa', 2, 'Đường khu vực'], ['#cbd5e1', 2, 'Đường nội bộ, kiệt']].forEach(([c, w, t]) => {
      rows.push('<div class="pa3-lg-row"><i class="pa3-lg-sym pa3-lg-line" style="--c:' + c + '; --w:' + (w * s).toFixed(2) + 'px"></i>' + t + '</div>');
    });
    rows.push('<div class="pa3-lg-row"><i class="pa3-lg-sym pa3-lg-line pa3-lg-dash" style="--c:#4ade80; --w:' + (2 * s).toFixed(2) + 'px"></i>Đường xe đạp</div>');
  }
  if (checked('chk_osmRail')) {
    rows.push('<div class="pa3-lg-row"><i class="pa3-lg-sym pa3-lg-line" style="--c:#1e293b; --w:' + (3 * s).toFixed(2) + 'px"></i>Đường sắt hiện trạng</div>');
  }
  const ramps = [];
  if (checked('chk_heat')) {
    ramps.push('<div class="pa3-lg-ramp"><div class="pa3-lg-ramp-title">Độ phủ hạ tầng (số nhóm tiếp cận được)</div><div class="pa3-lg-bar pa3-lg-heat"></div><div class="pa3-lg-ticks">' + [1, 2, 3, 4, 5, 6, 7, 8].map(n => '<span>' + n + '</span>').join('') + '</div></div>');
  }
  if (checked('chk_pop')) {
    const nha = popMethod() !== 'old';
    const title = nha ? 'Phân bổ dân cư theo nhà ở (người / ô 30 m)' : 'Phân bổ dân cư pixel cũ (so sánh)';
    const ticks = nha ? [0, 5, 10, 15, 20, '≥30'] : [0, 1, 2, 3, 4, '≥5'];
    ramps.push('<div class="pa3-lg-ramp"><div class="pa3-lg-ramp-title">' + title + '</div><div class="pa3-lg-bar pa3-lg-pop"></div><div class="pa3-lg-ticks">' + ticks.map(n => '<span>' + n + '</span>').join('') + '</div></div>');
  }
  const level = levelLegendRows(s);
  const rest = rows.join('') + ramps.join('') + satPrintLegendGl();
  if (!level.length) return rest;
  return level.join('') + (rest ? '<div class="pa3-lg-head">Hạ tầng và lớp chuyên đề</div>' + rest : '');
}

function fitLegend(page, dual = false) {
  const box = page.querySelector('.pa3-legend');
  const lg = page.querySelector('.pa3-lg');
  if (!box || !lg) return;
  const fits = () => box.scrollHeight <= box.clientHeight + 1;
  if (fits()) return;
  const plans = dual ? [[5, 0.55], [6, 0.5], [4, 0.55], [3, 0.5]] : [[3, 0.7], [2, 0.75], [4, 0.55]];
  for (const [cols, min] of plans) {
    lg.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0, 1fr))';
    for (let f = dual ? 0.95 : 1.05; f >= min - 1e-6; f -= 0.05) {
      lg.style.fontSize = f.toFixed(2) + 'em';
      if (fits()) return;
    }
  }
}

const NORTH_SVG = '<svg class="pa3-north-svg" viewBox="0 0 40 60" aria-hidden="true">'
  + '<polygon points="20,4 32,48 20,40" fill="#111"/><polygon points="20,4 8,48 20,40" fill="#fff" stroke="#111" stroke-width="1.5"/>'
  + '<text x="20" y="59" text-anchor="middle" font-size="12" font-weight="700" fill="#111">B</text></svg>';

function scaleInfo(rect, frameW, m) {
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  const a = latLngAt(m, cx - 50, cy), b = latLngAt(m, cx + 50, cy);
  const mPerMapPx = distanceMeters(a.lat, a.lng, b.lat, b.lng) / 100;
  const mPerFramePx = mPerMapPx * rect.w / frameW;
  const ratio = mPerFramePx / (25.4 / DPI / 1000);
  if (!Number.isFinite(ratio) || ratio <= 0) return { ratio: 1, mPerFramePx: mPerFramePx || 1 };
  const mag = Math.pow(10, Math.floor(Math.log10(ratio)) - 1);
  return { ratio: Math.round(ratio / mag) * mag, mPerFramePx };
}

function scaleBarHtml(lenM, px) {
  const fmt = (m) => (lenM >= 1000 ? (m / 1000).toLocaleString('vi-VN') : String(Math.round(m)));
  const unit = lenM >= 1000 ? 'km' : 'm';
  const seg = [0, 1, 2, 3].map(i => '<i class="' + (i % 2 ? 'w' : 'b') + '"></i>').join('');
  return '<div class="pa3-scalebar" style="width:' + px.toFixed(1) + 'px">' + seg + '</div>'
    + '<div class="pa3-scalebar-lbl" style="width:' + px.toFixed(1) + 'px"><span>0</span><span>' + fmt(lenM / 2) + '</span><span>' + fmt(lenM) + ' ' + unit + '</span></div>';
}

function printMetaHtml(sheet, gridStep, date) {
  return '<div class="pa3-info">'
    + '<div><b>Khổ:</b> ' + sheet.paper.label + ' ngang</div>'
    + '<div><b>TN:</b> VN-2000, KTT 107°00\', múi 3° – lưới ' + dotted(gridStep) + ' m</div>'
    + '<div><b>Nền:</b> ' + escapeHtml(currentBasemapLabel()) + '</div>'
    + '<div><b>Nguồn:</b> Hạ tầng đô thị TP. Huế (Sở XD), OSM</div>'
    + '<div><b>Ngày:</b> ' + date + '</div>'
    + '</div>';
}

function notesBoxHtml(note) {
  const text = (note || '').trim() || DEFAULT_NOTE;
  return '<div class="pa3-notes-box"><div class="pa3-sec">GHI CHÚ</div><div class="pa3-notes-body">' + escapeHtml(text) + '</div></div>';
}

function printStamp() {
  const now = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  return p2(now.getDate()) + '/' + p2(now.getMonth() + 1) + '/' + now.getFullYear() + ' ' + p2(now.getHours()) + ':' + p2(now.getMinutes());
}

function sideHtml({ title, place, note, gridStep, scale, sheet }) {
  const F = sheet.frame, cs = sheet.cs || 1;
  const lenM = NICE_STEPS.filter(step => step / scale.mPerFramePx <= 260 * cs).pop() || NICE_STEPS[0];
  const date = printStamp();
  const sideX = sheet.pageW - sheet.M - sheet.SIDE_W, pad = 12 * cs;
  return '<div class="pa3-page pa3-vector" style="width:' + sheet.pageW + 'px; height:' + sheet.pageH + 'px; font-size:' + (10 * cs).toFixed(2) + 'px">'
    + mapBannerHtml(F, title, cs)
    + '<div class="pa3-side" style="left:' + (sideX + pad) + 'px; top:' + (sheet.M + pad) + 'px; width:' + (sheet.SIDE_W - 2 * pad) + 'px; height:' + (sheet.pageH - 2 * sheet.M - 2 * pad) + 'px">'
    + '<div class="pa3-org"><div>UBND THÀNH PHỐ HUẾ</div><b>SỞ XÂY DỰNG</b><i class="pa3-org-rule"></i></div>'
    + '<div class="pa3-title">' + escapeHtml(title) + '</div>'
    + '<div class="pa3-place">' + escapeHtml(place) + '</div>'
    + '<div class="pa3-scale-block"><div class="pa3-north">' + NORTH_SVG + '</div><div class="pa3-scale">'
    + '<div class="pa3-ratio">Tỷ lệ 1:' + dotted(scale.ratio) + '</div>'
    + scaleBarHtml(lenM, lenM / scale.mPerFramePx)
    + '<div class="pa3-ratio-note">(khi in đúng khổ ' + sheet.paper.label + ')</div></div></div>'
    + '<div class="pa3-legend"><div class="pa3-sec">CHÚ GIẢI</div><div class="pa3-lg">' + (legendRows(cs) || '<div class="pa3-lg-row">Không bật lớp chuyên đề nào</div>') + '</div></div>'
    + notesBoxHtml(note) + printMetaHtml(sheet, gridStep, date)
    + '</div></div>';
}

function dualPageHtml({ title, place, note, gridStep, scale, sheet }) {
  const T = sheet.titleBand, N = sheet.notesBand, cs = sheet.cs || 1, pad = 8 * cs;
  const lenM = NICE_STEPS.filter(step => step / scale.mPerFramePx <= 180 * cs).pop() || NICE_STEPS[0];
  const date = printStamp();
  const bannerFrame = { x: sheet.leftFrame.x, y: sheet.leftFrame.y, w: sheet.leftFrame.w + sheet.GUT_X + sheet.rightFrame.w, h: sheet.leftFrame.h };
  return '<div class="pa3-page pa3-vector pa3-dual" style="width:' + sheet.pageW + 'px; height:' + sheet.pageH + 'px; font-size:' + (10 * cs).toFixed(2) + 'px">'
    + '<div class="pa3-dual-title" style="left:' + (T.x + pad) + 'px; top:' + T.y + 'px; width:' + (T.w - 2 * pad) + 'px; height:' + T.h + 'px">'
    + '<div class="pa3-org pa3-dual-org"><div>UBND THÀNH PHỐ HUẾ</div><b>SỞ XÂY DỰNG</b></div>'
    + '<div class="pa3-title">' + escapeHtml(title) + '</div>'
    + '<div class="pa3-place">' + escapeHtml(place) + '</div></div>'
    + mapBannerHtml(bannerFrame, title, cs)
    + '<div class="pa3-dual-notes" style="left:' + (N.x + pad) + 'px; top:' + (N.y + pad * 0.4) + 'px; width:' + (N.w - 2 * pad) + 'px; height:' + (N.h - pad * 0.8) + 'px">'
    + '<div class="pa3-legend"><div class="pa3-sec">CHÚ GIẢI</div><div class="pa3-lg">' + (legendRows(cs) || '<div class="pa3-lg-row">Không bật lớp chuyên đề nào</div>') + '</div></div>'
    + '<div class="pa3-dual-meta"><div class="pa3-scale-block pa3-dual-scale"><div class="pa3-north">' + NORTH_SVG + '</div><div class="pa3-scale">'
    + '<div class="pa3-ratio">Tỷ lệ 1:' + dotted(scale.ratio) + '</div>'
    + scaleBarHtml(lenM, lenM / scale.mPerFramePx)
    + '<div class="pa3-ratio-note">(khi in đúng khổ ' + sheet.paper.label + ')</div></div></div>'
    + notesBoxHtml(note) + printMetaHtml(sheet, gridStep, date)
    + '</div></div></div>';
}

function plainPageHtml({ title, sheet }) {
  const F = sheet.frame, cs = sheet.cs || 1;
  return '<div class="pa3-page pa3-vector" style="width:' + sheet.pageW + 'px; height:' + sheet.pageH + 'px; font-size:' + (12 * cs).toFixed(2) + 'px">'
    + mapBannerHtml(F, title, cs) + '</div>';
}

function pageHtml(kind, pack) { return kind === 'plain' ? plainPageHtml(pack) : sideHtml(pack); }

// ================== CHỤP MAPLIBRE OFFSCREEN (SINGLE + STITCH) ==================
function copyExtraImages(liveMap, printMap) {
  if (typeof liveMap?.listImages !== 'function' || typeof printMap?.hasImage !== 'function') return;
  for (const id of liveMap.listImages()) {
    if (printMap.hasImage(id)) continue;
    try {
      const entry = liveMap.style?.getImage?.(id);
      if (entry?.data) {
        printMap.addImage(id, entry.data, { pixelRatio: entry.pixelRatio || 1, sdf: !!entry.sdf });
      }
    } catch { /* */ }
  }
}

async function captureLiveCanvasFallback(liveMap, rect) {
  await new Promise((resolve) => {
    liveMap.once('render', resolve);
    liveMap.triggerRepaint();
    setTimeout(resolve, 400);
  });
  const src = liveMap.getCanvas();
  const host = liveMap.getContainer();
  const sx = src.width / Math.max(1, host.clientWidth);
  const sy = src.height / Math.max(1, host.clientHeight);
  const x = Math.max(0, Math.round(rect.x * sx));
  const y = Math.max(0, Math.round(rect.y * sy));
  const w = Math.max(1, Math.min(Math.round(rect.w * sx), src.width - x));
  const h = Math.max(1, Math.min(Math.round(rect.h * sy), src.height - y));
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d').drawImage(src, x, y, w, h, 0, 0, w, h);
  return { canvas: out, mode: 'fallback-live-canvas', tilesRendered: 1 };
}

async function captureLiveMapFrame(liveMap, rect, framePx, sheet, { hatch = false, onTile = null, sketchItems = null } = {}) {
  const maplibregl = maplibreglRef();
  const items = sketchItems != null ? sketchItems : readLiveSketchItems();
  const style = cloneLiveStyle(liveMap, { showHatch: hatch, sketchItems: items });
  if (!maplibregl || !style) return captureLiveCanvasFallback(liveMap, rect);

  const nw = latLngAt(liveMap, rect.x, rect.y);
  const se = latLngAt(liveMap, rect.x + rect.w, rect.y + rect.h);
  const center = latLngAt(liveMap, rect.x + rect.w / 2, rect.y + rect.h / 2);
  const pixels = computePrintPixels(framePx.w, framePx.h, { targetDpi: PRINT_DPI, maxPixels: BASE_MAX_PIXELS });
  const zoomPrint = liveMap.getZoom() + Math.log2(pixels.cssW / Math.max(1, rect.w));
  const bearing = liveMap.getBearing?.() || 0;
  const glLimits = readGlLimits(document);
  const tilePlan = planTiles({ paperId: sheet.paper.id, pixels, glLimits });

  const renderJob = {
    sheet,
    pixels,
    pixelRatio: pixels.pixelRatio,
    bbox: { west: nw.lng, south: se.lat, east: se.lng, north: nw.lat, center: { lng: center.lng, lat: center.lat } },
    center: [center.lng, center.lat],
    zoom: zoomPrint,
    bearing,
    exactCamera: true
  };

  const plans = proto()?.plans || [];
  const onMapReady = async (printMap) => {
    const tt16Set = registerTt16Images(printMap);
    try { await registerInfraIcons(printMap); } catch { /* */ }
    copyExtraImages(liveMap, printMap);
    // Giữ lớp phác thảo trên cùng (GeoJSON đã inject trong cloneLiveStyle)
    raiseToolLayersOnMap(printMap);
    if (plans.length) {
      await new Promise((resolve) => {
        const done = () => resolve();
        printMap.once('idle', done);
        setTimeout(done, 4000);
      });
      try { syncFeatureSymbology(printMap, { plans, images: tt16Set }); } catch { /* */ }
      raiseToolLayersOnMap(printMap);
    }
  };

  try {
    return await renderMapImage({ maplibregl, style, onMapReady }, renderJob, tilePlan, { onTile, document });
  } catch (err) {
    console.warn('[printLayoutGl] offscreen render lỗi, dùng live canvas fallback:', err);
    return captureLiveCanvasFallback(liveMap, rect);
  }
}

/** Vẽ lại phác thảo + chữ (HTML overlay) lên PDF sau ảnh nền — chữ không có trên WebGL. */
function paintSketchOverlayPdf(pdf, liveMap, rect, framePx, sketchItems) {
  const items = sketchItems != null ? sketchItems : readLiveSketchItems();
  if (!items.length) return sketchExportCoverage(items);
  const frameMm = toMm(framePx);
  const painted = paintSketchItemsToPdf(pdf, liveMap, rect, frameMm, items);
  return { ...sketchExportCoverage(items), painted };
}

function placeRaster(pdf, canvas, F) {
  const data = canvas.toDataURL('image/jpeg', 0.92);
  pdf.addImage(data, 'JPEG', F.x, F.y, F.w, F.h, undefined, 'FAST');
}

// ================== KHUNG XEM TRƯỚC & RESIZE ==================
function frameBox(frameEl, hostEl) {
  if (!frameEl || !hostEl || frameEl.hidden) return null;
  const fr = frameEl.getBoundingClientRect();
  const hr = hostEl.getBoundingClientRect();
  if (fr.width < 20 || fr.height < 20) return null;
  return { x: fr.left - hr.left, y: fr.top - hr.top, w: fr.width, h: fr.height };
}
function frameRectAgainst(el) { return frameBox($('printFrame'), el); }

function syncLayoutFromView() {
  const dual = dualLayout();
  const right = $('printFrameRight');
  const tag = $('printFrameTag');
  if (right) {
    right.hidden = !dual;
    const rightTag = right.querySelector('.print-frame-tag');
    if (rightTag && dual) rightTag.textContent = splitSideLabel('splitSideRight', 'Quy hoạch');
  }
  if (tag) tag.textContent = dual ? splitSideLabel('splitSideLeft', 'Hiện trạng') : 'Vùng in';
  const live = $('printLayoutLive');
  if (live) {
    if (dual) live.textContent = 'Bố cục: Hai ô so sánh';
    else live.textContent = 'Bố cục: ' + (FRAME_LABEL[frameKind] || FRAME_LABEL.side) + ' · khung ' + previewAspect().toFixed(2) + ':1';
  }
}

function paperFrameScale() {
  const paper = PAPERS.find(p => p.id === paperId) || PAPERS[0];
  return Math.min(1, PAPERS[0].wMm / paper.wMm);
}

function framePads(area) {
  const areaRect = area.getBoundingClientRect();
  const dock = document.querySelector('.print-dock');
  const panel = $('rightPanel');
  const wide = document.body.classList.contains('print-preview-on');
  let padR = 16;
  if (dock) {
    const dr = dock.getBoundingClientRect();
    if (dr.width > 40 && dr.left < areaRect.right) padR = Math.max(padR, areaRect.right - dr.left + 12);
  }
  if (panel && !document.body.classList.contains('right-collapsed')) {
    const pr = panel.getBoundingClientRect();
    if (pr.width > 20 && pr.left < areaRect.right) padR = Math.max(padR, areaRect.right - pr.left + 10);
  }
  if (document.body.classList.contains('bottom-collapsed')) padR = Math.max(padR, 72);
  return { padT: wide ? 56 : 72, padL: wide ? 12 : 64, padR, padB: 20, areaRect };
}

function applyPrintChrome(on) {
  const body = document.body.classList;
  if (on) {
    if (heldRightCollapsed == null) heldRightCollapsed = body.contains('right-collapsed');
    body.add('right-collapsed');
    body.add('print-preview-on');
    return;
  }
  body.remove('print-preview-on');
  if (heldRightCollapsed != null) {
    body.toggle('right-collapsed', heldRightCollapsed);
    heldRightCollapsed = null;
  }
}

function resizeMaps() {
  try { mainMap()?.resize?.(); } catch { /* */ }
  try { getPlanMapGl()?.resize?.(); } catch { /* */ }
}

function placeFrame() {
  if (!previewOn || busy) return;
  const area = $('mapArea');
  const frame = $('printFrame');
  const right = $('printFrameRight');
  const guide = $('printMaxGuide');
  const dock = document.querySelector('.print-dock');
  if (!area || !frame) return;
  syncLayoutFromView();
  if (dock) { dock.style.left = ''; dock.style.width = ''; dock.style.right = ''; dock.style.transform = ''; }
  const { padT, padL, padR, padB, areaRect } = framePads(area);
  const paperScale = paperFrameScale();
  const availH = Math.max(120, area.clientHeight - padT - padB);
  const availW = Math.max(120, area.clientWidth - padL - padR);
  const setBox = (el, x, y, w, h) => {
    if (!el) return;
    el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.width = w + 'px'; el.style.height = h + 'px';
  };
  setBox(guide, padL, padT, availW, availH);
  if (dualLayout() && right) {
    const divider = $('swipeDivider');
    const splitX = divider ? divider.getBoundingClientRect().left - areaRect.left : area.clientWidth / 2;
    const gap = 14;
    const leftW = Math.max(80, splitX - padL - gap);
    const rightX = splitX + gap;
    const rightW = Math.max(80, area.clientWidth - padR - rightX);
    const aspect = previewAspect();
    const maxW = Math.min(leftW, rightW);
    const defW = Math.max(160, maxW * paperScale);
    let w = frameUser ? frameUser.w : defW, h = w / aspect;
    if (h > availH) { h = availH; w = h * aspect; }
    if (w > maxW) { w = maxW; h = w / aspect; }
    const top = frameUser ? Math.min(Math.max(padT, frameUser.y), padT + Math.max(0, availH - h)) : padT + Math.max(0, (availH - h) / 2);
    setBox(frame, padL + (leftW - w) / 2, top, w, h);
    setBox(right, rightX + (rightW - w) / 2, top, w, h);
  } else {
    const aspect = previewAspect();
    const defW = Math.max(160, Math.min(availW, availW * paperScale));
    let w = frameUser ? frameUser.w : defW, h = w / aspect;
    if (h > availH) { h = availH; w = h * aspect; }
    if (w > availW) { w = availW; h = w / aspect; }
    const minW = Math.min(160, availW);
    if (w < minW) { w = minW; h = w / aspect; }
    const x = frameUser ? Math.min(Math.max(padL, frameUser.x), padL + Math.max(0, availW - w)) : padL + (availW - w) / 2;
    const y = frameUser ? Math.min(Math.max(padT, frameUser.y), padT + Math.max(0, availH - h)) : padT + Math.max(0, (availH - h) / 2);
    if (frameUser) frameUser = { x, y, w, h };
    setBox(frame, x, y, w, h);
  }
  updateLiveScale();
}

function updateLiveScale() {
  const el = $('printScaleLive');
  const m = mainMap();
  const host = m?.getContainer?.();
  if (!el || !previewOn || !host) return;
  const rect = frameRectAgainst(host);
  if (!rect || rect.w < 20) return;
  const sheet = activeSheet();
  const scale = scaleInfo(rect, sheet.frame.w, m);
  const z = m.getZoom?.() ?? 0;
  if (!showHatch) el.textContent = 'In ' + sheet.paper.label + ' ≈ 1:' + dotted(scale.ratio) + ' · màu đặc';
  else if (z < TT16_PATTERN_ZOOM) el.textContent = 'In ' + sheet.paper.label + ' ≈ 1:' + dotted(scale.ratio) + ' · phóng gần hơn để hatch đủ chi tiết';
  else el.textContent = 'In ' + sheet.paper.label + ' ≈ 1:' + dotted(scale.ratio) + ' · có hoa văn TT16';
}

function setPaper(id) {
  if (!PAPERS.some(p => p.id === id)) return;
  paperId = id;
  frameUser = null;
  document.querySelectorAll('.print-sizes button[data-paper]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.paper === id));
  });
  if (previewOn) placeFrame();
  else updateLiveScale();
}

function setFrameKind(id) {
  const kind = FRAME_LABEL[id] ? id : 'side';
  frameKind = kind;
  frameUser = null;
  document.querySelectorAll('.print-frames button').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.frame === kind));
  });
  if (previewOn) placeFrame();
}

function bindFrameResize() {
  document.querySelectorAll('#printPreview .print-corner').forEach(corner => {
    if (corner.dataset.bound) return;
    corner.dataset.bound = '1';
    corner.addEventListener('pointerdown', (ev) => {
      if (!previewOn || busy || ev.button !== 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      const area = $('mapArea'), frame = corner.closest('.print-frame'), left = $('printFrame');
      if (!area || !frame || !left) return;
      const areaRect = area.getBoundingClientRect();
      const start = frame.getBoundingClientRect();
      const id = corner.dataset.corner || 'br';
      const anchorX = id.includes('l') ? start.right - areaRect.left : start.left - areaRect.left;
      const anchorY = id.includes('t') ? start.bottom - areaRect.top : start.top - areaRect.top;
      const aspect = previewAspect();
      const move = (e) => {
        const { padT, padL, padR, padB } = framePads(area);
        const maxW = Math.max(140, area.clientWidth - padL - padR);
        const maxH = Math.max(100, area.clientHeight - padT - padB);
        const px = e.clientX - areaRect.left, py = e.clientY - areaRect.top;
        let w = Math.max(1, Math.abs(px - anchorX));
        const hPtr = Math.max(1, Math.abs(py - anchorY));
        if (hPtr * aspect > w) w = hPtr * aspect;
        let h = w / aspect;
        if (w > maxW) { w = maxW; h = w / aspect; }
        if (h > maxH) { h = maxH; w = h * aspect; }
        if (w < 140) return;
        const leftBox = left.getBoundingClientRect();
        let x = frame === left ? (id.includes('l') ? anchorX - w : anchorX) : leftBox.left - areaRect.left;
        let y = id.includes('t') ? anchorY - h : anchorY;
        x = Math.min(Math.max(padL, x), padL + Math.max(0, maxW - w));
        y = Math.min(Math.max(padT, y), padT + Math.max(0, maxH - h));
        frameUser = { x, y, w, h };
        placeFrame();
      };
      const up = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
  });
}

function onPreviewKey(e) {
  if (e.key !== 'Escape' || !previewOn || busy) return;
  e.preventDefault(); e.stopPropagation();
  closePrintPreviewGl();
}
function onMapView() { if (previewOn && !busy) updateLiveScale(); }
function syncPrintOptsFromDock() {
  const grid = $('printShowGrid'), banner = $('printMapBanner'), hatch = $('printShowHatch');
  if (grid) showGrid = !!grid.checked;
  if (banner) showMapBanner = !!banner.checked;
  if (hatch) showHatch = !!hatch.checked;
}

function bindDock() {
  if (dockBound) return;
  dockBound = true;
  document.querySelector('.print-sizes')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-paper]');
    if (btn) setPaper(btn.dataset.paper);
  });
  document.querySelector('.print-frames')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-frame]');
    if (btn) setFrameKind(btn.dataset.frame);
  });
  $('printShowGrid')?.addEventListener('change', syncPrintOptsFromDock);
  $('printMapBanner')?.addEventListener('change', syncPrintOptsFromDock);
  $('printShowHatch')?.addEventListener('change', () => { syncPrintOptsFromDock(); updateLiveScale(); });
  bindFrameResize();
  $('btnPrintClose')?.addEventListener('click', closePrintPreviewGl);
  $('printCancel')?.addEventListener('click', closePrintPreviewGl);
  $('printGo')?.addEventListener('click', exportMapPdfGl);
  $('printTitle')?.addEventListener('input', (e) => { e.target.dataset.touched = '1'; });
}

export function openPrintPreviewGl() {
  const m = mainMap();
  if (!m || previewOn || busy) return;
  const root = $('printPreview');
  if (!root) return;
  previewOn = true;
  hooks.onOpen?.();
  applyPrintChrome(true);
  root.hidden = false;
  root.style.display = '';
  announceFloat('print');
  const btn = $('btnPrintA3');
  btn?.classList.add('active');
  btn?.setAttribute('aria-pressed', 'true');
  const input = $('printTitle');
  if (input && input.dataset.touched !== '1') input.value = defaultTitle();
  bindDock();
  if ($('printShowGrid')) $('printShowGrid').checked = showGrid;
  if ($('printMapBanner')) $('printMapBanner').checked = showMapBanner;
  if ($('printShowHatch')) $('printShowHatch').checked = showHatch;
  syncPrintOptsFromDock();
  frameUser = null;
  setPaper(paperId);
  setFrameKind(frameKind);
  m.on('move', onMapView);
  m.on('zoom', onMapView);
  m.on('resize', onMapView);
  document.addEventListener('keydown', onPreviewKey, true);
  frameObserver = new ResizeObserver(() => placeFrame());
  if ($('mapArea')) frameObserver.observe($('mapArea'));
  if ($('rightPanel')) frameObserver.observe($('rightPanel'));
  classObserver = new MutationObserver(() => placeFrame());
  classObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  requestAnimationFrame(() => { resizeMaps(); placeFrame(); });
}

export function closePrintPreviewGl() {
  if (!previewOn) return;
  previewOn = false;
  const root = $('printPreview');
  if (root) { root.hidden = true; root.classList.remove('print-capturing'); }
  const btn = $('btnPrintA3');
  btn?.classList.remove('active');
  btn?.setAttribute('aria-pressed', 'false');
  const m = mainMap();
  if (m) { m.off('move', onMapView); m.off('zoom', onMapView); m.off('resize', onMapView); }
  document.removeEventListener('keydown', onPreviewKey, true);
  frameObserver?.disconnect(); frameObserver = null;
  classObserver?.disconnect(); classObserver = null;
  applyPrintChrome(false);
  requestAnimationFrame(() => resizeMaps());
}

// ================== XUẤT PDF A3–4A0 ==================
export async function exportMapPdfGl() {
  const m = mainMap();
  if (busy || !m) return null;
  syncPrintOptsFromDock();
  const dual = dualLayout();
  const sheet = dual ? sheetOfDual(paperId) : sheetOf(paperId, frameKind);
  const host = m.getContainer();
  const rect = frameRectAgainst(host) || { x: 0, y: 0, w: host.clientWidth, h: host.clientHeight };
  if (!rect || rect.w < 20 || rect.h < 20) return null;

  const title = $('printTitle')?.value.trim() || defaultTitle();
  const note = $('printNote')?.value.trim() || '';
  const city = !state.selectedWard || state.selectedWard === CITY_NAME;
  const place = city ? 'THÀNH PHỐ HUẾ' : state.selectedWard.toUpperCase();

  busy = true;
  const go = $('printGo');
  if (go) go.disabled = true;
  $('printPreview')?.classList.add('print-capturing');
  showToast('⏳ Đang dựng bản đồ ' + sheet.paper.label + (dual ? ' (hai ô so sánh)' : '') + (showHatch ? ' (có hatch)' : '') + '...', 'info');

  let holder = null;
  try {
    const [, fonts] = await Promise.all([loadJsPdf(), loadPrintFonts()]);
    const seen = scaleInfo(rect, sheet.frame.w, m);
    const sketchItems = readLiveSketchItems();
    const pdf = createPdf(sheet.paper, fonts);
    let grid;
    let renderMeta = {};
    let sketchMeta = sketchExportCoverage(sketchItems);

    if (dual) {
      const rightMap = getPlanMapGl();
      const rightHost = rightMap?.getContainer?.();
      const rectR = frameBox($('printFrameRight'), rightHost) || rect;
      grid = computeGrid(rect, m);
      const gridR = computeGrid(rectR, rightMap);

      const leftOut = await captureLiveMapFrame(m, rect, sheet.leftFrame, sheet, { hatch: showHatch, sketchItems });
      placeRaster(pdf, leftOut.canvas, toMm(sheet.leftFrame));
      sketchMeta = paintSketchOverlayPdf(pdf, m, rect, sheet.leftFrame, sketchItems);
      drawFrameGrid(pdf, grid, sheet.leftFrame, sheet, { ticks: false, gridLines: showGrid });
      drawMapCornerLabel(pdf, sheet.leftFrame, splitSideLabel('splitSideLeft', 'HIỆN TRẠNG'), sheet);

      const rightOut = await captureLiveMapFrame(rightMap, rectR, sheet.rightFrame, sheet, { hatch: showHatch, sketchItems });
      placeRaster(pdf, rightOut.canvas, toMm(sheet.rightFrame));
      paintSketchOverlayPdf(pdf, rightMap || m, rectR, sheet.rightFrame, sketchItems);
      drawFrameGrid(pdf, gridR, sheet.rightFrame, sheet, { ticks: false, gridLines: showGrid });
      drawMapCornerLabel(pdf, sheet.rightFrame, splitSideLabel('splitSideRight', 'QUY HOẠCH'), sheet);

      drawPageChrome(pdf, sheet, { sideSep: false });
      renderMeta = { mode: leftOut.mode + '+' + rightOut.mode, tilesRendered: (leftOut.tilesRendered || 1) + (rightOut.tilesRendered || 1), dual: true };
    } else {
      grid = computeGrid(rect, m);
      const out = await captureLiveMapFrame(m, rect, sheet.frame, sheet, {
        hatch: showHatch,
        sketchItems,
        onTile: ({ index, total }) => { if (total > 1) showToast('⏳ Đang ghép khung ' + sheet.paper.label + ' (' + index + '/' + total + ')...', 'info'); }
      });
      placeRaster(pdf, out.canvas, toMm(sheet.frame));
      sketchMeta = paintSketchOverlayPdf(pdf, m, rect, sheet.frame, sketchItems);
      drawGridPdf(pdf, grid, sheet);
      renderMeta = { mode: out.mode, tilesRendered: out.tilesRendered || 1, canvasSize: { w: out.canvas.width, h: out.canvas.height }, dual: false };
    }

    holder = document.createElement('div');
    holder.className = 'pa3-holder';
    const pack = { title, place, note, gridStep: grid.step, scale: seen, sheet };
    holder.innerHTML = dual ? dualPageHtml(pack) : pageHtml(frameKind, pack);
    document.body.appendChild(holder);
    const page = holder.firstElementChild;
    await document.fonts.ready;
    fitLegend(page, dual);
    await drawDom(pdf, page, page);

    const stamp = new Date().toISOString().slice(0, 10);
    const kind = dual ? 'So-sanh' : (city ? 'TP-Hue' : state.selectedWard);
    const filename = 'Ban-do-' + sheet.paper.label + '-' + String(kind).replace(/\s+/g, '-') + '-' + stamp + '.pdf';
    pdf.setProperties({ title: cleanText(title), subject: cleanText(place), creator: 'Bản đồ hạ tầng TP. Huế' });
    pdf.save(filename);

    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const summary = {
      ok: true, paper: sheet.paper.id, label: sheet.paper.label, frameKind: dual ? 'dual' : frameKind,
      scaleRatio: seen.ratio, gridStep: grid.step, showGrid, showMapBanner, showHatch, filename,
      pageSizeMm: { w: pageW, h: pageH },
      paperMm: { w: sheet.paper.wMm, h: sheet.paper.hMm },
      sketch: sketchMeta,
      ...renderMeta
    };
    if (typeof window !== 'undefined') window.__maplibrePrint = summary;
    showToast('✓ Đã xuất bản đồ khổ ' + sheet.paper.label + ' (PDF)', 'success');
    closePrintPreviewGl();
    return summary;
  } catch (err) {
    console.error('[printLayoutGl] In bản đồ lỗi:', err);
    showToast('❌ Không xuất được bản đồ ' + sheet.paper.label + ': ' + (err?.message || err), 'error');
    return null;
  } finally {
    holder?.remove();
    busy = false;
    if (go) go.disabled = false;
    $('printPreview')?.classList.remove('print-capturing');
    if (previewOn) placeFrame();
  }
}

export function wirePrintLayoutGl(opts = {}) {
  hooks = opts || {};
  const btn = $('btnPrintA3');
  if (!btn || btn.dataset.mlWired === '1') return;
  btn.dataset.mlWired = '1';
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (previewOn) closePrintPreviewGl();
    else openPrintPreviewGl();
  });
  document.addEventListener(FLOAT_OPEN_EVENT, (e) => {
    if (e.detail === 'print') return;
    if (previewOn) closePrintPreviewGl();
  });
  if (typeof window !== 'undefined') {
    window.exportMapA3Gl = () => (previewOn ? closePrintPreviewGl() : openPrintPreviewGl());
    window.__maplibrePrintLayout = {
      open: openPrintPreviewGl,
      close: closePrintPreviewGl,
      exportPdf: exportMapPdfGl,
      setPaper,
      setFrameKind,
      getState: () => ({ previewOn, busy, paperId, frameKind, showGrid, showMapBanner, showHatch, dual: dualLayout() })
    };
  }
}
