// Lớp 15 — dự án kêu gọi đầu tư (sheet 15-DA): ranh từ KML, thuộc tính từ danh sách.
// Cùng nhóm «sử dụng hạ tầng» với nhà ở xã hội: không bán kính phục vụ, không tính độ phủ.
// Bấm ranh: bảng góc trên trái. Nút kiểm tra quy hoạch cắt polygon với 4 cấp như bảng thửa / vùng đo.
import { map, wardNameAt } from './mapEngine.js';
import { signOutAdmin } from './uiComponents.js';
import { planMap, onCompareChange, isCompareOn, isSplitOn } from './planMap.js';
import { geeApi, gcsUrl } from './api.js';
import { state } from './state.js';
import { canAdminAxis } from './authRole.js';
import { isMapDragClick } from './mapGesture.js';
import { escapeHtml, fmtNum, ico, showToast, TOOL_START_EVENT } from './utils.js';
import { getLevel, LEVEL_EVENT } from './mapLevel.js';
import { applyInspectLevel, geometryPoint, inspectLevelSyncing } from './viewFlow.js';
import { matchInvestDetail, sheetProjectName, sheetMapPoint } from './investMatch.js';
import {
  editInvestGroups, settleInvestSync, stampNameInvestGroups, isAutoNameInvestGroup
} from './investGroups.js';
import {
  classifyInvestGroup, INVEST_GROUPS,
  INVEST_TAB_ALL, isInvestGroupId, investGroupLabel,
  investScaleOf, pickInvestScale, formatInvestScale
} from './investClassify.js';
import {
  sheetSig, parseInvestEditsStore, applyInvestEditsClient, editsWorthApplying
} from './investEdits.js';
import { readDrawingFile } from './drawingReaders.js';
import { countApartmentsByKind } from './apartmentLayer.js';
import { analyzeParcelPlan, parcelPlanHtml, planPlace, mountParcelPies, clearParcelPies, landGeomsOf } from './planLandStats.js';
import { parcelQhcHtml } from './qhc2045Layer.js';
import { parcelQhctHtml } from './qhctLayer.js';
import { setQuietProjectOutline, restoreInspectFocus } from './projectLayer.js';
import { metricCellsHtml } from './lotPopup.js';
import { GROUP_LOOK, lookOf, sectorOf, groupPinIcon } from './investPinLook.js';
import { geodesicAreaM2 } from './workers/lib/measure.js';


const DROP_PATH = 'M35 2C16.8 2 2 16.8 2 35c0 21 24 41 31 57a2.2 2.2 0 004 0c7-16 31-36 31-57C68 16.8 53.2 2 35 2z';
// Glyph viewBox 24×24; vẽ trong vòng trắng rồi scale 1.5 tại tâm giọt.
const DROP_GLYPH = {
  // Dấu + đỏ đặc như Yte.png (trục D).
  cross: '<path fill="#ef4444" stroke="#7f1d1d" stroke-width="0.9" stroke-linejoin="round" d="M9.6 4.2h4.8v5.4h5.4v4.8h-5.4v5.4H9.6v-5.4H4.2V9.6h5.4z"/>',
  book: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><path d="M5 5h11v13H6.2A1.2 1.2 0 0 0 5 19.2z"/><path d="M5 19.2A1.2 1.2 0 0 0 6.2 20.5H16M8.5 8h6"/></g>',
  leaf: '<g fill="none" stroke="C" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="M12 20.5V10"/><path d="M12 11c-5-1.2-7.5-5-6.5-9.2 5.2.6 8 4.2 6.5 9.2z" fill="C" fill-opacity=".35"/><path d="M12 13c5-1.2 7.5-5 6.5-9.2C13.3 4.4 10.5 8 12 13z" fill="C" fill-opacity=".35"/></g>',
  bolt: '<path fill="C" stroke="E" stroke-width="1" stroke-linejoin="round" d="M13 2.5 5 13.5h6.2L10.2 21.5 19 10.2h-6.2z"/>',
  factory: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><path d="M4 19.5V10l4.5 2.8V10L14 13.5V8h2l1.4 2.4H20v9.1z"/><path d="M16 8V5"/></g>',
  cpu: '<g fill="none" stroke="C" stroke-width="1.8" stroke-linejoin="round"><rect x="7.5" y="7.5" width="9" height="9" rx="1.2"/><path d="M9.5 4.5v3M12 4.5v3M14.5 4.5v3M9.5 16.5v3M12 16.5v3M14.5 16.5v3M4.5 9.5h3M4.5 12h3M4.5 14.5h3M16.5 9.5h3M16.5 12h3M16.5 14.5h3"/></g>',
  tour: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><rect x="4" y="9" width="16" height="10" rx="1.2"/><path d="M9 9V7.2A1.2 1.2 0 0 1 10.2 6h3.6A1.2 1.2 0 0 1 15 7.2V9M4 13.5h16"/></g>',
  cart: '<g fill="none" stroke="C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="19.2" r="1.7"/><circle cx="17" cy="19.2" r="1.7"/><path d="M3.5 4.5h2.2l1.1 2.2h12.2l-1.6 7.2H7.6z"/><path d="M7.6 9.2h10.2"/></g>',
  shop: '<g fill="none" stroke="C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="19.2" r="1.7"/><circle cx="17" cy="19.2" r="1.7"/><path d="M3.5 4.5h2.2l1.1 2.2h12.2l-1.6 7.2H7.6z"/><path d="M7.6 9.2h10.2"/></g>',
  culture: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 19.5h16"/><path d="M5.5 19.5V11L12 5.5l6.5 5.5v8"/><path d="M9.2 19.5v-5h5.6v5"/><path d="M12 5.8V8"/></g>',
  flag: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 19.5h16"/><path d="M5.5 19.5V11L12 5.5l6.5 5.5v8"/><path d="M9.2 19.5v-5h5.6v5"/><path d="M12 5.8V8"/></g>',
  // Chữ P như HTXH Parking / HTKT parking.
  parking: '<text x="12" y="17.4" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="15" font-weight="700" fill="C">P</text>',
  // Cờ trên green + lỗ + bóng (tham chiếu ký hiệu sân gôn).
  golf: '<g stroke-linejoin="round"><ellipse cx="12" cy="16.2" rx="9.2" ry="4.6" fill="C" fill-opacity=".9" stroke="E" stroke-width="1"/><rect x="7" y="3.8" width="1.7" height="12.2" rx="0.4" fill="#1a1a1a"/><path d="M8.7 3.8 15.4 6.2 8.7 8.6z" fill="C" stroke="E" stroke-width="0.7"/><ellipse cx="13.8" cy="15.4" rx="1.5" ry="1" fill="#1a1a1a"/><circle cx="17.6" cy="15.6" r="1.55" fill="#fff" stroke="#1a1a1a" stroke-width="0.85"/></g>',
  road: '<g fill="none" stroke="C" stroke-width="2" stroke-linecap="round"><path d="M9 3.5 5.5 20.5M15 3.5l3.5 17"/><path d="M12 5v2.5M12 11v2.5M12 17v2"/></g>',
  home: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><path d="M5 12 12 5.5 19 12"/><path d="M7 10.8V19h10v-8.2"/><path d="M10.2 19v-4.2h3.6V19"/></g>',
  terrain: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><path d="m3.5 19 6.2-10.5 3.6 5.6 2.2-3L20.5 19z"/></g>',
  map: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><path d="M9.5 4.5 4 6.2v13.3l5.5-1.8 5.5 1.8 5.5-1.8V4.5l-5.5 1.8z"/><path d="M9.5 4.5v13.2M15 6.3v13.2"/></g>',
  layers: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><path d="m12 4-8.5 4.5L12 13l8.5-4.5z"/><path d="m3.5 13 8.5 4.5 8.5-4.5"/><path d="m3.5 16.8 8.5 4.2 8.5-4.2"/></g>',
  pin: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><path d="M12 20.5s-6-5.2-6-9.5a6 6 0 0 1 12 0c0 4.3-6 9.5-6 9.5z"/><circle cx="12" cy="11" r="2.2"/></g>'
};

/** Giọt nước SVG: thân màu ngành, vòng trắng + glyph ×1.5 (cùng mô típ Noxh / HTXH). */
function sectorDropSvg(sector, className = 'invest-drop') {
  const fill = sector?.color || '#64748b';
  const edge = sector?.edge || '#334155';
  const raw = DROP_GLYPH[sector?.icon] || DROP_GLYPH.layers;
  const glyph = raw.replaceAll('C', fill).replaceAll('E', edge);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 70 96" class="${className}" aria-hidden="true">
    <path d="${DROP_PATH}" fill="${fill}" stroke="${edge}" stroke-width="1.5"/>
    <circle cx="35" cy="35" r="26" fill="#fff"/>
    <g transform="translate(35 35) scale(1.5) translate(-12 -12)">${glyph}</g>
  </svg>`;
}


const INVEST_SHEET_URL = './data/invest-sheet.json';
const INVEST_BOUND_URL = './data/invest-boundary.geojson';
const INVEST_GCS_SHEET = 'invest_calls.json';
const INVEST_GCS_EDITS = 'invest_edits.json';
const INVEST_GCS_PENDING = 'invest_bound_pending.json';
const PENDING_BOUND_STYLE = {
  color: '#fbbf24', weight: 2.5, opacity: 0.95, dashArray: '7 5',
  fillColor: '#fbbf24', fillOpacity: 0.14, interactive: true
};

const PANE = 'investPane';
// Trên lớp đô thị đang chọn (urbanFocus 444–446, hover 449) để bấm được ranh dự án.
const PANE_Z = 460;
const HL_PANE = 'investHighlightPane';
const HL_PANE_Z = 628;
const MARK_PANE = 'investMarkPane';
const MARK_PANE_Z = 640;
/** Highlight MapLibre: GeoJSON đầy đủ (không clone từ queryRenderedFeatures → hết mép tile). */
const HL_SRC_GL = 'invest-hl-src';
const HL_HALO_GL = 'invest-hl-halo';
const HL_LINE_GL = 'invest-hl-line';

function isMapLibreEngine() {
  return typeof window !== 'undefined'
    && (window.__qhMapEngine === 'maplibre'
      || document.documentElement?.dataset?.engine === 'maplibre'
      || !!window.__maplibreProto?.map);
}

function mapGl() {
  return (typeof window !== 'undefined' && window.__maplibreProto?.map) || null;
}

function useInvestGl() {
  return isMapLibreEngine() && !map;
}
const PICK = {
  color: '#22d3ee', weight: 3, opacity: 1, dashArray: null,
  fillColor: '#22d3ee', fillOpacity: 0.22, fillRule: 'nonzero', lineJoin: 'round'
};
const GROUP_STORE = 'qh_invest_groups';
const MAGENTA = '#ff00ff';
const BASE = {
  color: MAGENTA, weight: 2.4, opacity: 1, dashArray: '8 5',
  fillColor: MAGENTA, fillOpacity: 0.14, fillRule: 'nonzero', lineJoin: 'round'
};
const HOVER = { ...BASE, weight: 2.8, fillOpacity: 0.24 };
// Viền chọn rõ như thửa đất: quầng tối + nét vàng đặc (không trùng nét đứt magenta của lớp nền).
const HALO = { color: '#111827', weight: 8, opacity: 0.75, fill: false, lineJoin: 'round' };
const LINE = { color: '#fde047', weight: 3.5, opacity: 1, fill: false, dashArray: null, lineJoin: 'round' };
// Thành phần đất khi bấm dòng bảng QH: cùng hiệu ứng ranh TP (quầng vàng + nét trắng).
const LAND_GLOW = { color: '#facc15', weight: 11, opacity: 0.45, fill: false, lineJoin: 'round' };
const landEdgeStyle = (color) => ({
  color: '#ffffff', weight: 2.4, opacity: 1, dashArray: null,
  fillColor: color || '#94a3b8', fillOpacity: 0.38, fillRule: 'nonzero', lineJoin: 'round'
});
const SELECTED = {
  color: '#fde047', weight: 3, opacity: 1, dashArray: null,
  fillColor: '#fde047', fillOpacity: 0.22, fillRule: 'nonzero', lineJoin: 'round'
};
const PLAN_TABS = [
  { id: 'qhc25', name: 'QHC', scale: '1/25.000' },
  { id: 'qhc10', name: 'QHC', scale: '1/10.000' },
  { id: 'qhpk', name: 'QHPK', scale: '1/2.000' },
  { id: 'qhct', name: 'QHCT', scale: '1/500' }
];

const $ = (id) => document.getElementById(id);
const isPlanLevel = (id) => PLAN_TABS.some(t => t.id === id);

let visible = false;
let ready = null;
let pack = null;
let sheetRows = [];
let sheetOnly = [];
const investOpen = new Set();
let investPicked = '';
let investDrawRaf = 0;
let leftGroup = null;
let rightGroup = null;
let projectCache = null;
const centerMemo = new WeakMap();
const featureBoxMemo = new WeakMap();
const investRenderers = new WeakMap();
const drawSigByMap = new WeakMap();
const INVEST_VIEW_PAD = 0.15;
let investViewTimer = 0;
/** Cache matchInvestDetail theo sheetSig + revision ranh — tránh O(n·m) mỗi soft-refresh không đổi. */
let matchCache = { sheet: '', bound: '', detail: null };
/** Tăng mỗi lần bindPack — bust signature khi soft-refresh tạo feature mới cùng _key. */
let packGen = 0;
let hovered = null;
let selected = null;
let card = null;
let highlight = null;
let boundPreview = null;
let pendingBoundItems = [];
let pendingBoundGroupLeft = null;
let pendingBoundGroupRight = null;
let pendingBoundLoadToken = 0;
let landFill = null;
let openSeq = 0;
let drawToken = 0;
let groups = [];
/** Ranh KML gốc (chưa ghép sheet) — dùng lại khi soft-refresh. */
let boundBase = null;
let softRefreshStarted = false;

function activeDtTab() {
  return document.getElementById('dtGroupPick')?.value || INVEST_TAB_ALL;
}

function isAllTab(tab) {
  return (tab || activeDtTab()) === INVEST_TAB_ALL;
}

function projectPlace(p) {
  return entry(p?.sheet, /địa điểm/i);
}

function rowAlias(row) {
  if (!row) return '';
  return String(row._alias || sheetProjectName(row) || '').replace(/\s+/g, ' ').trim();
}

/** Khóa ghép sheet ↔ ranh admin: không dựa identity object (applySaved hay tạo bản sheet mới). */
function sheetAliasKey(sheet) {
  return rowAlias(sheet) || sheetProjectName(sheet) || '';
}

function markSheetUsed(set, sheet) {
  if (!sheet || !set) return;
  set.add(sheet);
  const k = sheetAliasKey(sheet);
  if (k) set.add(`alias:${k}`);
}

function sheetIsUsed(set, sheet) {
  if (!sheet || !set) return false;
  if (set.has(sheet)) return true;
  const k = sheetAliasKey(sheet);
  return !!(k && set.has(`alias:${k}`));
}

function markProjectIds(seen, id) {
  if (!id || !seen) return;
  seen.add(id);
  const m = String(id).match(/^(?:admin|sheet):(.+)$/);
  if (!m) return;
  seen.add(`admin:${m[1]}`);
  seen.add(`sheet:${m[1]}`);
}

function rowGroupId(row, title) {
  return classifyInvestGroup(row, title, row?._groupId);
}

/** Nút #btnAxisAll trên F: bật/tắt cả lớp (chk_invest), không tick từng dự án. */
export function investAxisAllOn() {
  return !!$('chk_invest')?.checked;
}

export function investAxisAllTip() {
  const scope = isAllTab() ? 'toàn bộ dự án' : 'nhóm đang xem';
  return investAxisAllOn()
    ? `Tắt ${scope} trên bản đồ`
    : `Bật ${scope} trên bản đồ`;
}

export function toggleInvestAxisAll() {
  const box = $('chk_invest');
  if (!box) return;
  box.checked = !box.checked;
  box.dispatchEvent(new Event('change', { bubbles: true }));
}

function toolBusy() {
  return !!(state.sketchTool || state.adminDrawMode || state.isPickMode || state.activeMeasureType || state.isInspectMode);
}

function isAdmin() {
  return canAdminAxis('dautu');
}

function featureKey(feature) {
  const name = String(feature?.properties?.name || '').replace(/\s+/g, ' ').trim();
  const geom = feature?.geometry;
  const ring = geom?.type === 'Polygon' ? geom.coordinates?.[0] : geom?.type === 'MultiPolygon' ? geom.coordinates?.[0]?.[0] : null;
  const pt = ring && ring[0] ? ring[0] : [0, 0];
  return `${name}|${Number(pt[0]).toFixed(5)},${Number(pt[1]).toFixed(5)}`;
}

/** Nhóm đang hiện ghim. Rỗng khi mở trục F — không dựng marker rồi giấu. */
const pinGroupsOn = new Set();

function pinBox(id, label, on) {
  return `<input type="checkbox" data-invest-pin="${escapeHtml(id)}"${on ? ' checked' : ''} aria-label="${escapeHtml(label)}">`;
}

/** Nhóm đang tick trong Chú giải — ghim và ranh cùng theo. */
export function investPinGroupsOn() {
  return [...pinGroupsOn];
}

function allPinsOn() {
  return INVEST_GROUPS.length > 0 && INVEST_GROUPS.every(g => pinGroupsOn.has(g.id));
}

/** Chú giải trục F: swatch ranh là ký hiệu; checkbox nhóm bật/tắt cả ghim + ranh (tắt sẵn). */
export function investLegendHtml() {
  const row = (look, label, id) =>
    `<label class="htkt-legend-row invest-legend-row is-pin">${sectorDropSvg(look, 'invest-drop invest-legend-drop')}<span>${escapeHtml(label)}</span>${pinBox(id, `Hiện ghim và ranh ${label}`, pinGroupsOn.has(id))}</label>`;
  const bound = `<div class="htkt-legend-row invest-legend-row"><i class="invest-bound-swatch" aria-hidden="true"></i><span>Ranh dự án</span></div>`;
  const pending = `<div class="htkt-legend-row invest-legend-row"><i class="invest-bound-swatch is-pending" aria-hidden="true"></i><span>Ranh đề xuất (chờ duyệt)</span></div>`;
  let html = `<div class="invest-legend-block"><b class="invest-legend-h">Ký hiệu chung</b>${bound}${pending}</div>`;
  html += `<div class="invest-legend-block"><label class="invest-legend-h invest-pin-all"><span>Nhóm dự án</span>${pinBox('all', 'Tất cả ghim và ranh', allPinsOn())}<span class="invest-pin-all-lab">Tất cả nhóm</span></label>`;
  for (const g of INVEST_GROUPS) {
    const look = GROUP_LOOK[g.id] || lookOf('layers', '#64748b', '#334155', g.label);
    html += row(look, g.label || g.title || g.id, g.id);
  }
  html += '</div>';
  return html;
}

/** Đồng bộ tick / trạng thái lẫn sau khi dựng lại HTML chú giải. */
export function syncInvestPinLegend(root) {
  const host = root || document.getElementById('legendDauTu');
  if (!host) return;
  const total = INVEST_GROUPS.length;
  let n = 0;
  INVEST_GROUPS.forEach(g => { if (pinGroupsOn.has(g.id)) n += 1; });
  host.querySelectorAll('[data-invest-pin]').forEach(inp => {
    const id = inp.dataset.investPin;
    if (id === 'all') {
      inp.checked = total > 0 && n === total;
      inp.indeterminate = n > 0 && n < total;
      return;
    }
    const on = pinGroupsOn.has(id);
    if (inp.checked !== on) inp.checked = on;
  });
}

function applyInvestPinChange(input) {
  const id = input?.dataset?.investPin;
  if (!id) return;
  if (id === 'all') {
    pinGroupsOn.clear();
    if (input.checked) INVEST_GROUPS.forEach(g => pinGroupsOn.add(g.id));
  } else if (input.checked) pinGroupsOn.add(id);
  else pinGroupsOn.delete(id);
  syncInvestPinLegend();
  if (visible && pack) redrawMaps();
  document.dispatchEvent(new CustomEvent('qh:invest-pins', {
    detail: { groups: investPinGroupsOn() }
  }));
}

/** Mỗi lần vào F từ trục khác: ghim + ranh theo nhóm tắt hết. */
export function resetInvestPins() {
  if (!pinGroupsOn.size) {
    syncInvestPinLegend();
    document.dispatchEvent(new CustomEvent('qh:invest-pins', { detail: { groups: [] } }));
    return;
  }
  pinGroupsOn.clear();
  syncInvestPinLegend();
  if (visible && pack) redrawMaps();
  document.dispatchEvent(new CustomEvent('qh:invest-pins', { detail: { groups: [] } }));
}

function entry(row, re) {
  if (!row) return '';
  const key = Object.keys(row).find(k => re.test(k) && !String(k).startsWith('_'));
  return key ? String(row[key] || '').replace(/\s+/g, ' ').trim() : '';
}

function fieldKind(key) {
  const k = String(key || '');
  if (/tên dự án|lĩnh vực|địa điểm|diện tích|ưu tiên|mục tiêu/i.test(k)) return 'overview';
  return 'detail';
}

function shortLabel(key) {
  const k = String(key || '');
  if (/ưu tiên/i.test(k)) return 'Mức độ ưu tiên';
  if (/địa điểm/i.test(k)) return 'Địa điểm';
  if (/diện tích/i.test(k)) return 'Diện tích';
  if (/lĩnh vực/i.test(k)) return 'Lĩnh vực';
  if (/hiện trạng/i.test(k)) return 'Hiện trạng sử dụng đất';
  if (/mục tiêu/i.test(k)) return 'Mục tiêu và nhu cầu đầu tư';
  if (/phù hợp/i.test(k)) return 'Sự phù hợp quy hoạch';
  if (/kết nối/i.test(k)) return 'Kết nối hạ tầng';
  if (/cần triển khai/i.test(k)) return 'Thủ tục cần triển khai';
  if (/thủ tục đã/i.test(k)) return 'Thủ tục đã thực hiện';
  if (/hình thức/i.test(k)) return 'Hình thức lựa chọn nhà đầu tư';
  if (/google|vị trí/i.test(k)) return 'Vị trí bản đồ';
  if (/^stt$/i.test(k)) return 'Số thứ tự';
  return k;
}

function sheetOf(members, anchor) {
  if (anchor?.properties?.sheet) return anchor.properties.sheet;
  for (const m of members || []) if (m.properties?.sheet) return m.properties.sheet;
  return null;
}

function membersOf(feature) {
  const id = feature?.properties?.groupId;
  if (!id || !pack) return [feature];
  const list = pack.filter(f => f.properties?.groupId === id);
  return list.length ? list : [feature];
}

function unionGeom(members) {
  if (!members?.length) return null;
  if (members.length === 1) return members[0].geometry;
  const polys = [];
  members.forEach(f => {
    const g = f.geometry;
    if (!g) return;
    if (g.type === 'Polygon') polys.push(g.coordinates);
    else if (g.type === 'MultiPolygon') polys.push(...g.coordinates);
  });
  return polys.length ? { type: 'MultiPolygon', coordinates: polys } : members[0].geometry;
}

function centerOf(geom) {
  if (!geom) return null;
  if (centerMemo.has(geom)) return centerMemo.get(geom);
  let at = null;
  try {
    const p = turf.pointOnFeature(geom);
    const c = p.geometry.coordinates;
    if (c && c.length >= 2) at = L.latLng(c[1], c[0]);
  } catch { at = null; }
  centerMemo.set(geom, at);
  return at;
}

function invalidateProjects() {
  projectCache = null;
}

function projectList(features) {
  const src = features || pack || [];
  const useCache = !features || features === pack;
  if (useCache && projectCache) return projectCache;
  const seen = new Set();
  const matchedSheets = new Set();
  const out = [];
  const byGroup = new Map();
  src.forEach(f => {
    const gid = f.properties?.groupId;
    if (!gid) return;
    let list = byGroup.get(gid);
    if (!list) byGroup.set(gid, list = []);
    list.push(f);
  });
  src.forEach(feature => {
    const id = feature.properties?.groupId || feature.properties?._key;
    if (!id || seen.has(id)) return;
    markProjectIds(seen, id);
    const members = feature.properties?.groupId
      ? (byGroup.get(feature.properties.groupId) || [feature])
      : [feature];
    const sheet = sheetOf(members, feature);
    markSheetUsed(matchedSheets, sheet);
    const admin = String(feature.properties?._adminKey || '').trim();
    if (admin) matchedSheets.add(`alias:${admin}`);
    const title = sheetProjectName(sheet) || feature.properties?.name || 'Ranh dự án';
    if (title) matchedSheets.add(`alias:${String(title).replace(/\s+/g, ' ').trim()}`);
    const sectorText = entry(sheet, /lĩnh vực/i) || members.map(m => m.properties?.folder).find(Boolean) || '';
    const geom = unionGeom(members);
    const pin = !geom && sheet ? sheetMapPoint(sheet) : null;
    out.push({
      feature: members[0],
      members,
      geom,
      pin,
      sheet,
      matched: !!sheet,
      hasBoundary: !!geom,
      sheetOnly: !!feature.properties?._sheetOnly,
      title,
      areaText: areaTextOf(sheet, geom),
      dtGroup: rowGroupId(sheet, title)
    });
    const last = out[out.length - 1];
    last.sector = sectorOf(sectorText, last.dtGroup, title);
  });
  sheetOnly.forEach(p => {
    if (sheetIsUsed(matchedSheets, p.sheet)) return;
    const id = projectKey(p);
    if (!id || seen.has(id)) return;
    markProjectIds(seen, id);
    if (!p.areaText) p.areaText = areaTextOf(p.sheet, p.geom || null);
    if (!p.sector) p.sector = sectorOf(entry(p.sheet, /lĩnh vực/i), p.dtGroup, p.title);
    out.push(p);
  });
  if (useCache) projectCache = out;
  return out;
}

function projectsForTab(tab) {
  const id = tab || activeDtTab();
  const all = projectList();
  if (isAllTab(id)) return all;
  return all.filter(p => p.dtGroup === id);
}

function planMapLive() {
  return !!(planMap && (isCompareOn() || isSplitOn()));
}

function readStore() {
  try {
    const data = JSON.parse(localStorage.getItem(GROUP_STORE) || '{}');
    const list = Array.isArray(data.groups) ? data.groups.filter(g => g && Array.isArray(g.keys) && g.keys.length >= 2) : [];
    const ops = Array.isArray(data.ops) ? data.ops.filter(op => op && Array.isArray(op.keys) && op.keys.length) : [];
    return { groups: list, ops };
  } catch { return { groups: [], ops: [] }; }
}

function writeStore(list, ops) {
  try { localStorage.setItem(GROUP_STORE, JSON.stringify({ groups: list, ops: ops || [] })); } catch { /* bộ nhớ trình duyệt đầy */ }
}

function adoptGroups(server) {
  const store = readStore();
  const settled = settleInvestSync(server, store.groups, store.ops);
  groups = settled.groups;
  writeStore(groups, settled.ops);
}

function stampGroups() {
  const mapKey = new Map();
  groups.forEach(g => {
    if (!g || !Array.isArray(g.keys) || g.keys.length < 2) return;
    g.keys.forEach(k => mapKey.set(k, g.id || g.keys[0]));
  });
  (pack || []).forEach(f => {
    f.properties.groupId = mapKey.get(f.properties._key) || '';
  });
  // Ranh KML trùng tên (nhiều mảnh không liền) → một dự án; không ghi đè nhóm Admin.
  stampNameInvestGroups(pack);
  invalidateProjects();
}

function commitGroups(keys, clear) {
  const store = readStore();
  groups = editInvestGroups(groups, keys, clear, 'g' + Date.now().toString(36));
  const opKeys = [];
  const seen = new Set();
  keys.forEach(k => {
    const key = String(k || '').trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    opKeys.push(key);
  });
  const ops = opKeys.length ? store.ops.concat([{ keys: opKeys, clear: !!clear }]) : store.ops;
  writeStore(groups, ops);
  stampGroups();
}

function planInspecting() {
  const box = $('investCard')?.querySelector('.invest-plan');
  return !!(card && box && !box.hidden);
}

function isSelectedFeature(feature) {
  if (!feature) return false;
  if (selected?.feature === feature) return true;
  if (!card?.members?.length) return false;
  return card.members.includes(feature)
    || card.members.some(m => m?.properties?._key && m.properties._key === feature.properties?._key);
}

function styleFor(feature) {
  if (card?.grouping && card.picks?.has(feature?.properties?._key)) return PICK;
  if (planInspecting() && isSelectedFeature(feature)) return LINE;
  if (isSelectedFeature(feature)) return SELECTED;
  return BASE;
}

function eachPoly(fn) {
  [leftGroup, rightGroup].forEach(g => g?.eachLayer(layer => {
    if (layer.feature?.geometry) fn(layer);
  }));
}

function findLayer(feature, host) {
  const group = host === planMap ? rightGroup : leftGroup;
  let found = null;
  const key = feature?.properties?._key;
  const gid = feature?.properties?.groupId;
  group?.eachLayer(layer => {
    if (!layer.feature?.geometry) return;
    if (layer.feature === feature) { found = layer; return; }
    const p = layer.feature.properties || {};
    if (key && p._key === key) found = layer;
    else if (!found && gid && p.groupId === gid) found = layer;
  });
  return found;
}

function paintPicks() {
  eachPoly(layer => layer.setStyle(styleFor(layer.feature)));
}

function titleOf(props) {
  return sheetProjectName(props.sheet) || props.name || 'Ranh dự án';
}

function viewOf(st) {
  const props = { ...(st.feature?.properties || {}) };
  props.sheet = st.sheet || null;
  if (!props.folder) props.folder = (st.members || []).map(m => m.properties?.folder).find(Boolean) || '';
  return props;
}

function recordedM2(row) {
  if (!row) return 0;
  const key = Object.keys(row).find(k => /diện tích/i.test(k));
  if (!key) return 0;
  let s = String(row[key]).replace(/ha|m²|m2/ig, '').trim();
  let n;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) n = Number(s.replace(/\./g, '').replace(',', '.'));
  else n = Number(s.replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return /ha/i.test(key) || /ha/i.test(row[key]) ? n * 10000 : n;
}

function fieldValue(value) {
  const text = String(value ?? '');
  const url = text.match(/https?:\/\/\S+/);
  if (!url) return escapeHtml(text);
  const href = url[0].replace(/[),.;]+$/, '');
  return escapeHtml(text.replace(href, '')).trim()
    ? `${escapeHtml(text.replace(href, '').trim())} <a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(href)}</a>`
    : `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">Mở liên kết</a>`;
}

function rowEntries(props) {
  const row = props.sheet;
  if (row) return Object.entries(row).filter(([k, v]) => k && !String(k).startsWith('_') && String(v ?? '').trim());
  const list = [];
  if (props.folder) list.push(['Lĩnh vực', props.folder]);
  Object.entries(props.kml || {}).forEach(([k, v]) => { if (String(v ?? '').trim()) list.push([k, v]); });
  return list;
}

function listedArea(row) {
  const key = row && Object.keys(row).find(k => /diện tích/i.test(k));
  if (!key) return '';
  const raw = String(row[key] || '').trim();
  if (!raw) return '';
  const n = Number(raw.replace(/ha|m²|m2/ig, '').replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(n)) return raw;
  const unit = /m²|m2/i.test(key + raw) && !/ha/i.test(key) ? 'm²' : 'ha';
  return `${fmtNum(n)} ${unit}`;
}

/** Diện tích hiện trên danh sách: ưu tiên cột sheet, không có thì đo ranh; thiếu thì `-`. */
function areaTextOf(sheet, geom) {
  const listed = listedArea(sheet);
  if (listed) return listed;
  if (geom) {
    try {
      const a = geodesicAreaM2(geom);
      if (a > 0) return a >= 10000 ? `${fmtNum(a / 10000)} ha` : `${fmtNum(Math.round(a))} m²`;
    } catch { /* ranh hỏng thì bỏ */ }
  }
  return '-';
}

function isSignedIn() {
  return !!(state.authToken && state.authUser);
}

function normPendingKey(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function pendingForKeys(keys) {
  const names = new Set((keys || []).map(normPendingKey).filter(Boolean));
  if (!names.size) return [];
  return pendingBoundItems.filter(it =>
    names.has(normPendingKey(it.key)) || names.has(normPendingKey(it.tenQH))
  );
}

function pendingForProject(stOrProject) {
  if (!stOrProject) return [];
  if (stOrProject.feature || stOrProject.sheet != null || stOrProject.pendingBound != null) {
    return pendingForKeys(projectNameKeys(stOrProject));
  }
  return pendingForKeys([
    stOrProject.title,
    sheetProjectName(stOrProject.sheet),
    stOrProject.feature?.properties?._adminKey,
    stOrProject.feature?.properties?.name
  ]);
}

function pendingBoundHtml(st) {
  const rows = Array.isArray(st.pendingBound) && st.pendingBound.length
    ? st.pendingBound
    : pendingForProject(st);
  if (!rows.length) return '';
  const adminActs = isAdmin();
  return `<div class="invest-pending" data-invest-pending>
    <b>${rows[0]?.replace ? 'Đề xuất thay ranh chờ duyệt' : 'Đề xuất ranh chờ duyệt'} (${rows.length})</b>
    ${rows.map(r => {
      const id = escapeHtml(r.id || '');
      const who = escapeHtml(r.name || r.email || 'Người dùng');
      const when = escapeHtml(String(r.time || '').slice(0, 16));
      const kind = r.replace ? 'Thay ranh' : 'Gắn ranh mới';
      return `<div class="invest-pending-row" data-pending-id="${id}">
        <span>${who}${when ? ` · ${when}` : ''} · ${kind}</span>
        <div class="invest-pending-acts">
          <button type="button" class="proof-btn invest-bound-preview" data-pending-id="${id}">Xem</button>
          ${adminActs ? `<button type="button" class="proof-btn invest-bound-approve" data-pending-id="${id}">Đồng ý</button>
          <button type="button" class="proof-btn btn-secondary invest-bound-reject" data-pending-id="${id}">Từ chối</button>` : ''}
        </div>
        ${adminActs ? `<input class="invest-bound-reason" data-reason-id="${id}" maxlength="300" placeholder="Lý do từ chối">` : ''}
      </div>`;
    }).join('')}
  </div>`;
}

function boundToolsHtml(st) {
  const pending = pendingForProject(st);
  st.pendingBound = pending;
  const pendingBlock = pendingBoundHtml(st);
  const hasPending = pending.length > 0;
  const props = viewOf(st);
  const chip = investChipHtml(st, props);
  const matchNote = investMatchNoteHtml(st, props);
  const statusLabel = hasPending
    ? (pending[0].replace ? 'Chờ thay ranh' : 'Chờ duyệt ranh')
    : (st.geom ? 'Đã gắn' : 'Chưa có');
  const boxClass = hasPending ? 'is-pending' : (st.geom ? '' : 'is-missing');
  const headExtra = chip || matchNote
    ? `<div class="invest-bound-status">${chip}${matchNote}</div>`
    : '';

  if (hasPending) {
    return `<div class="invest-bound ${boxClass}">
      <div class="invest-bound-head"><b>Ranh giới</b><span>${escapeHtml(statusLabel)}</span></div>${headExtra}
      <p class="invest-bound-note">Đã có đề xuất đang chờ duyệt (hiện nét đứt vàng trên bản đồ). Không gửi thêm ranh khác cho đến khi admin xử lý.</p>
      <div data-invest-pending-slot>${pendingBlock}</div>
      ${isAdmin() ? `<label class="invest-bound-upload proof-btn">${ico('layers')}${st.geom ? 'Tự tải ranh thay thế' : 'Tự tải ranh KML/DXF'}
        <input type="file" class="invest-bound-file" accept=".kml,.kmz,.dxf,application/vnd.google-earth.kml+xml" hidden>
      </label>` : ''}
    </div>`;
  }

  if (isAdmin()) {
    return `<div class="invest-bound ${boxClass}">
      <div class="invest-bound-head"><b>Ranh giới</b><span>${escapeHtml(statusLabel)}</span></div>${headExtra}
      <p class="invest-bound-note">${st.geom
    ? 'Có thể tự tải ranh mới (ghi thẳng). Người dùng cũng có thể đề xuất thay ranh.'
    : 'Người dùng đề xuất ranh; bạn bấm Đồng ý hoặc tự tải KML/DXF.'}</p>
      <div data-invest-pending-slot><span class="invest-bound-empty">Chưa có đề xuất chờ duyệt.</span></div>
      <label class="invest-bound-upload proof-btn">${ico('layers')}${st.geom ? 'Thay ranh KML/DXF' : 'Tải ranh KML/DXF'}
        <input type="file" class="invest-bound-file" accept=".kml,.kmz,.dxf,application/vnd.google-earth.kml+xml" hidden>
      </label>
    </div>`;
  }

  if (isSignedIn()) {
    return `<div class="invest-bound ${boxClass}">
      <div class="invest-bound-head"><b>Ranh giới</b><span>${escapeHtml(statusLabel)}</span></div>${headExtra}
      <p class="invest-bound-note">${st.geom
    ? 'Tải KML/DXF để đề xuất thay ranh. Admin đồng ý rồi mới thay trên bản đồ.'
    : 'Tải KML/DXF để đề xuất ranh. Admin đồng ý rồi mới hiện trên bản đồ.'}</p>
      <label class="invest-propose-upload proof-btn">${ico('layers')}${st.geom ? 'Đề xuất thay ranh KML/DXF' : 'Đề xuất ranh KML/DXF'}
        <input type="file" class="invest-propose-file" accept=".kml,.kmz,.dxf,application/vnd.google-earth.kml+xml" hidden>
      </label>
    </div>`;
  }

  return `<div class="invest-bound ${boxClass}">
    <div class="invest-bound-head"><b>Ranh giới</b><span>${escapeHtml(statusLabel)}</span></div>${headExtra}
    <p class="invest-bound-note">Đăng nhập Google để đề xuất ${st.geom ? 'thay ranh' : 'ranh'} (KML/DXF). Admin sẽ đồng ý hoặc tự tải ranh.</p>
    <button type="button" class="proof-btn invest-bound-login">Đăng nhập</button>
  </div>`;
}

function investChipHtml(st, props) {
  const row = props.sheet;
  const ambiguous = !row && !!props._ambiguous;
  const noBound = !st.geom;
  const pending = pendingForProject(st);
  if (pending.length) {
    return `<span class="invest-chip is-pending">${pending[0].replace ? 'Chờ thay ranh' : 'Chờ duyệt ranh'}</span>`;
  }
  if (noBound) return '<span class="invest-chip">Chưa có ranh</span>';
  if (!row) return `<span class="invest-chip">${ambiguous ? 'Chưa chắc' : 'Chưa ghép'}</span>`;
  return '';
}

/** Tâm dự án để chia sẻ / chỉ đường (ranh hoặc tọa độ sheet). */
function investCardPoint(st) {
  const fromGeom = geometryPoint(st?.geom, st?.bounds);
  if (fromGeom && Number.isFinite(fromGeom.lat) && Number.isFinite(fromGeom.lng)) return fromGeom;
  const pin = sheetMapPoint(st?.sheet);
  if (Array.isArray(pin) && Number.isFinite(pin[0]) && Number.isFinite(pin[1])) {
    return L.latLng(pin[1], pin[0]);
  }
  return null;
}

/** Đầu thẻ: eyebrow nhóm + tên đủ (chip «Chưa ghép» nằm tab Ranh giới). */
function investHeadHtml(st, props) {
  const row = props.sheet;
  const sectorText = entry(row, /lĩnh vực/i) || props.folder || '';
  const groupId = st.dtGroup || rowGroupId(row, titleOf(props));
  const sector = sectorOf(sectorText, groupId, titleOf(props));
  const groupName = investGroupLabel(groupId);
  const pieces = st.pieces > 1 ? `<span class="invest-pieces">${st.pieces} mảnh</span>` : '';
  return `<div class="pp-title lp-head invest-head">
      <div class="lp-head-main invest-head-main">
        <div class="lp-eyebrow invest-kicker">
          <span class="lp-eyebrow-label" style="color:${sector.color}">${escapeHtml(groupName)}</span>
          ${pieces}
        </div>
        <div class="lp-title-row"><span class="lp-title">${escapeHtml(titleOf(props))}</span></div>
      </div>
    </div>`;
}

/** Tính chất: không in hoa toàn bộ; bỏ tiền tố «Lĩnh vực». */
function prettyNature(text) {
  let t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  t = t.replace(/^lĩnh vực\s+/i, '');
  const low = t.toLocaleLowerCase('vi');
  return low.charAt(0).toLocaleUpperCase('vi') + low.slice(1);
}

/** Địa điểm: nhận diện phường/xã theo ranh (hoặc tọa độ); nhiều mảnh → ghép tên. */
function investPlaceText(st, row) {
  const names = [];
  const seen = new Set();
  const push = (name) => {
    const n = String(name || '').trim();
    if (!n || seen.has(n)) return;
    seen.add(n);
    names.push(n);
  };
  (st?.members || []).forEach(m => {
    if (!m?.geometry) return;
    const pt = geometryPoint(m.geometry, null);
    if (pt) push(wardNameAt(pt.lat, pt.lng));
  });
  if (!names.length && st?.geom) {
    const pt = geometryPoint(st.geom, st.bounds);
    if (pt) push(wardNameAt(pt.lat, pt.lng));
  }
  if (!names.length) {
    const pt = investCardPoint(st);
    if (pt) push(wardNameAt(pt.lat, pt.lng));
  }
  if (names.length) return names.join(', ');
  return entry(row, /địa điểm/i) || '—';
}

function investMatchNoteHtml(st, props) {
  const row = props.sheet;
  const noBound = !st.geom;
  const ambiguous = !row && !!props._ambiguous;
  if (noBound || row) return '';
  if (ambiguous) {
    return '<p class="invest-bound-note">Lưu ý: Tên gần với nhiều dòng trong Bảng tổng hợp, chưa ghép tự động (cần khớp lại danh sách).</p>';
  }
  return '<p class="invest-bound-note">Lưu ý: Dự án chưa khớp tên với danh sách trong Bảng tổng hợp (cần khớp lại danh sách).</p>';
}

/** Diện tích thẻ F: có ranh → đo polygon (ha); không ranh → cột sheet hoặc —. */
function investCardAreaText(st, row) {
  if (st?.geom) {
    let m2 = 0;
    (st.members || []).forEach(m => {
      if (!m?.geometry) return;
      try { m2 += geodesicAreaM2(m); } catch { /* bỏ mảnh hỏng */ }
    });
    if (m2 <= 0) {
      try { m2 = geodesicAreaM2(st.geom); } catch { m2 = 0; }
    }
    if (m2 > 0) return `${fmtNum(m2 / 10000)} ha`;
  }
  return listedArea(row) || '—';
}

/** Tab Thông tin: lưới 2×2 kiểu lô B + địa điểm full hàng. */
function overviewHtml(st, props) {
  const row = props.sheet;
  const sectorText = prettyNature(entry(row, /lĩnh vực/i) || props.folder || '');
  const goal = entry(row, /mục tiêu/i);
  const place = investPlaceText(st, row);
  const priority = entry(row, /ưu tiên/i);
  const groupId = st.dtGroup || rowGroupId(row, titleOf(props));
  const scale = pickInvestScale({
    groupId,
    sheet: row,
    title: titleOf(props),
    kml: props.kml
  });
  const scaleValue = formatInvestScale(scale);
  const areaValue = investCardAreaText(st, row);
  // Mục tiêu hiện đủ, không gập details / cắt max-height.
  const goalHtml = goal
    ? `<section class="invest-goal"><h4>Mục tiêu và nhu cầu đầu tư</h4><p>${escapeHtml(goal)}</p></section>`
    : '';
  // Diện tích | Quy mô công suất / Tính chất | Ưu tiên — cùng lưới lp-metrics với thẻ lô B.
  const metrics = metricCellsHtml([
    { tone: 'area', icon: 'ruler', label: 'Diện tích', value: areaValue },
    { tone: 'cover', icon: 'layers', label: 'Quy mô công suất', value: scaleValue },
    { tone: 'floors', icon: 'home', label: 'Tính chất', value: sectorText || '—' },
    { tone: 'far', icon: 'flag', label: 'Ưu tiên', value: priority || '—' }
  ]);
  const placeBanner = `<div class="lp-landuse invest-place">
    <span class="lp-landuse-ico" aria-hidden="true">${ico('pin')}</span>
    <span class="lp-landuse-text"><small>Địa điểm</small><b title="${escapeHtml(place || '')}">${escapeHtml(place || '—')}</b></span>
  </div>`;
  return `${metrics}${placeBanner}${goalHtml}${adminToolsHtml(st)}${groupHtml(st)}`;
}

function detailHtml(props) {
  const blocks = rowEntries(props).filter(([k]) => props.sheet ? fieldKind(k) === 'detail' : !/lĩnh vực/i.test(k));
  if (!blocks.length) return '<div class="invest-empty">Không có mô tả hiện trạng hay thủ tục thêm.</div>';
  return blocks.map(([k, v]) => `<section class="invest-block"><h4>${escapeHtml(shortLabel(k))}</h4><div class="invest-copy">${fieldValue(v)}</div></section>`).join('');
}

function adminToolsHtml(st) {
  if (!isAdmin()) return '';
  const cur = st.dtGroup || rowGroupId(st.sheet, titleOf(viewOf(st)));
  const opts = INVEST_GROUPS.map(g =>
    `<option value="${g.id}"${g.id === cur ? ' selected' : ''}>${escapeHtml(g.label)}</option>`
  ).join('');
  return `<div class="invest-admin-tools">
    <label class="invest-group-move">Nhóm tab
      <select class="invest-group-select" aria-label="Chuyển nhóm dự án">${opts}</select>
    </label>
  </div>`;
}

function groupHtml(st) {
  if (!isAdmin() || !st.geom) return '';
  if (st.grouping) {
    return `<div class="invest-group-bar"><b>Gộp ranh thành một dự án</b><span>Bấm ranh trên bản đồ để thêm hoặc bỏ. Đang chọn ${st.picks.size} mảnh.</span>
      <div class="invest-edit-actions"><button type="button" class="proof-btn invest-group-save">Lưu thành một dự án</button><button type="button" class="invest-group-cancel">Hủy</button></div></div>`;
  }
  const members = st.members || [];
  const grouped = members.length > 1;
  const autoName = isAutoNameInvestGroup(st.feature?.properties?.groupId);
  // Nhóm trùng tên tự động: không «Tách» (stamp lại sẽ gộp); vẫn cho gộp thêm ranh tên khác.
  return `<div class="invest-group-actions">
    <button type="button" class="invest-group">${ico('layers')}Gộp thêm ranh vào dự án này</button>
    ${grouped && !autoName ? '<button type="button" class="invest-ungroup">Tách ranh khỏi dự án</button><button type="button" class="invest-ungroup-all">Bỏ gộp cả nhóm</button>' : ''}
    ${grouped && autoName ? `<span class="invest-bound-note">${members.length} mảnh trùng tên — đã gộp một dự án.</span>` : ''}
  </div>`;
}

function editPairs(props) {
  const row = props.sheet;
  const pairs = row
    ? Object.entries(row).filter(([k]) => k && !String(k).startsWith('_'))
    : [['Lĩnh vực', props.folder || ''], ...Object.entries(props.kml || {})];
  if (!pairs.some(([k]) => /tên dự án/i.test(k))) pairs.unshift(['Tên dự án', titleOf(props)]);
  return pairs;
}

function editRowHtml(key, value, fresh, label) {
  const shown = label || key;
  const keyHtml = fresh
    ? '<input class="invest-edit-key" maxlength="80" placeholder="Tên trường">'
    : `<span class="invest-edit-key" data-key="${escapeHtml(key)}">${escapeHtml(shown)}</span>`;
  return `<label class="invest-edit-row">${keyHtml}<textarea class="invest-edit-val" maxlength="2000" rows="2">${escapeHtml(value || '')}</textarea></label>`;
}

function editButtonHtml() {
  return isAdmin()
    ? `<button type="button" class="invest-tool invest-edit" title="Sửa thông tin dự án" aria-label="Sửa thông tin dự án">${ico('pen')}</button>`
    : '';
}

/** Hàng icon góc phải (kiểu thẻ lô): KTQH · chia sẻ · chỉ đường · sửa · đóng. */
function cardToolsHtml(st, planOpen) {
  const pt = investCardPoint(st);
  const hasPt = !!(pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lng));
  const plan = st.geom
    ? `<button type="button" class="invest-tool invest-plan-btn${planOpen ? ' is-on' : ''}" title="${planOpen ? 'Ẩn kiểm tra quy hoạch' : 'Kiểm tra quy hoạch theo ranh giới dự án'}" aria-label="${planOpen ? 'Ẩn kiểm tra quy hoạch' : 'Kiểm tra quy hoạch theo ranh giới dự án'}" aria-pressed="${planOpen ? 'true' : 'false'}">${ico('area')}</button>`
    : '';
  const share = hasPt
    ? `<button type="button" class="invest-tool invest-share-btn" title="Chia sẻ vị trí" aria-label="Chia sẻ vị trí">${ico('send')}</button>`
    : '';
  const route = hasPt
    ? `<button type="button" class="invest-tool invest-route-btn" title="Chỉ đường" aria-label="Chỉ đường">${ico('road')}</button>`
    : '';
  return `<div class="invest-tools" role="toolbar" aria-label="Công cụ dự án">${plan}${share}${route}${editButtonHtml()}<button type="button" class="cad-card-x" title="Đóng" aria-label="Đóng bảng dự án">${ico('close')}</button></div>`;
}

async function copyInvestLink(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

async function shareInvestCard() {
  const st = card;
  if (!st) return;
  const pt = investCardPoint(st);
  if (!pt) return;
  const title = titleOf(viewOf(st));
  const url = new URL(location.href);
  url.searchParams.set('ll', `${Number(pt.lat).toFixed(6)},${Number(pt.lng).toFixed(6)}`);
  url.searchParams.set('iv', '1');
  const link = url.toString();
  const data = { title: 'Quy hoạch Huế', text: title || 'Vị trí dự án đầu tư', url: link };
  if (navigator.share) {
    try { await navigator.share(data); return; }
    catch (err) { if (err && err.name === 'AbortError') return; }
  }
  const ok = await copyInvestLink(link);
  showToast(ok ? 'Đã chép liên kết tới dự án' : 'Không chép được liên kết', ok ? 'success' : 'error');
}

function routeInvestCard() {
  const pt = investCardPoint(card);
  if (!pt) return;
  const dest = `${Number(pt.lat).toFixed(6)},${Number(pt.lng).toFixed(6)}`;
  window.open(`https://www.google.com/maps/dir/?api=1&destination=${dest}`, '_blank', 'noopener');
}

function groupCounts() {
  const all = projectList(pack || []);
  const counts = Object.fromEntries(INVEST_GROUPS.map(g => [g.id, 0]));
  all.forEach(p => { if (counts[p.dtGroup] != null) counts[p.dtGroup] += 1; });
  // Chung cư điểm: NOXH → nhóm noxh; thương mại → chungcu_tm (chỉ khi đã có pack đầu tư).
  if (pack) {
    counts.noxh += countApartmentsByKind('noxh');
    counts.chungcu_tm += countApartmentsByKind('thuongmai');
  }
  return counts;
}

function paintDtCounts() {
  const mag = $('dtMagLabel');
  const magBtn = document.querySelector('#layerMagTrack [data-main-tab="dautu"]');
  const menuBtn = document.querySelector('#layerMagMenu [data-mag-go="dautu"]');
  // Chưa tải pack: không gắn số giả (trước đây chỉ đếm chung cư → ~40 rồi nhảy lên đủ sheet).
  if (!pack) {
    const bare = 'F. Dự án đầu tư';
    if (mag) mag.textContent = bare;
    if (magBtn) magBtn.title = bare;
    if (menuBtn) menuBtn.textContent = bare;
    INVEST_GROUPS.forEach(g => {
      const opt = document.querySelector(`#dtGroupPick option[value="${g.id}"]`);
      if (opt) opt.textContent = g.label;
    });
    const allOpt = document.querySelector(`#dtGroupPick option[value="${INVEST_TAB_ALL}"]`);
    if (allOpt) allOpt.textContent = 'Toàn bộ dự án';
    return;
  }
  const counts = groupCounts();
  let total = 0;
  INVEST_GROUPS.forEach(g => {
    const n = counts[g.id] || 0;
    total += n;
    const opt = document.querySelector(`#dtGroupPick option[value="${g.id}"]`);
    if (opt) opt.textContent = `${g.label} (${n})`;
  });
  const allOpt = document.querySelector(`#dtGroupPick option[value="${INVEST_TAB_ALL}"]`);
  if (allOpt) allOpt.textContent = total ? `Toàn bộ dự án (${total})` : 'Toàn bộ dự án';
  const title = total ? `F. Dự án đầu tư (${total} dự án)` : 'F. Dự án đầu tư';
  if (mag) mag.textContent = title;
  if (magBtn) magBtn.title = title;
  if (menuBtn) menuBtn.textContent = title;
}

function refreshHint() {
  paintDtCounts();
}

function ensureInvestOn() {
  const box = $('chk_invest');
  if (!box) return;
  if (!box.checked) {
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
  } else if (!visible) void setVisible(true);
}

function attachAdminBoundaries(features, rows, boundaries) {
  (boundaries || []).forEach(b => {
    if (!b?.geometry) return;
    const key = String(b.key || '').trim();
    const match = String(b.match || '').trim();
    let row = rows.find(r => r && r._alias === key);
    if (!row && match) row = rows.find(r => sheetProjectName(r) === match);
    if (!row && key) row = rows.find(r => sheetProjectName(r) === key);
    const name = sheetProjectName(row) || match || key || 'Ranh tải lên';
    const alias = rowAlias(row) || key || name;
    const existing = features.find(f => f.properties?._adminKey === alias || (row && f.properties?.sheet === row));
    if (existing) {
      existing.geometry = b.geometry;
      existing.properties = existing.properties || {};
      existing.properties._adminKey = alias;
      existing.properties.sheet = row || existing.properties.sheet;
      existing.properties._key = `admin:${alias}`;
      existing.properties._sheetOnly = false;
      return;
    }
    features.push({
      type: 'Feature',
      geometry: b.geometry,
      properties: {
        name,
        folder: entry(row, /lĩnh vực/i) || '',
        kml: {},
        sheet: row || null,
        _key: `admin:${alias}`,
        _adminKey: alias,
        _sheetOnly: false
      }
    });
  });
}

function rebuildSheetOnly(features, rows) {
  invalidateProjects();
  const used = new Set();
  (features || []).forEach(f => {
    markSheetUsed(used, f.properties?.sheet);
    const admin = String(f.properties?._adminKey || '').trim();
    if (admin) used.add(`alias:${admin}`);
    // Có geometry = đã gắn ranh — không còn dòng sheetOnly cùng tên/alias.
    if (f.geometry) {
      const n = sheetProjectName(f.properties?.sheet) || f.properties?.name;
      if (n) used.add(`alias:${String(n).replace(/\s+/g, ' ').trim()}`);
    }
  });
  sheetOnly = [];
  (rows || []).forEach(row => {
    if (!row || sheetIsUsed(used, row)) return;
    const title = sheetProjectName(row);
    if (!title) return;
    const alias = rowAlias(row) || title;
    const pin = sheetMapPoint(row);
    const feature = {
      type: 'Feature',
      geometry: null,
      properties: {
        name: title,
        folder: entry(row, /lĩnh vực/i) || '',
        kml: {},
        sheet: row,
        _key: `sheet:${alias}`,
        _sheetOnly: true
      }
    };
    sheetOnly.push({
      feature,
      members: [feature],
      geom: null,
      pin,
      sheet: row,
      matched: true,
      hasBoundary: false,
      sheetOnly: true,
      title,
      areaText: areaTextOf(row, null),
      dtGroup: rowGroupId(row, title)
    });
    const last = sheetOnly[sheetOnly.length - 1];
    last.sector = sectorOf(entry(row, /lĩnh vực/i), last.dtGroup, title);
  });
}

function snapshotBoundBase(features) {
  boundBase = (features || []).map(f => ({
    type: 'Feature',
    geometry: f.geometry,
    properties: {
      name: f.properties?.name || '',
      folder: f.properties?.folder || '',
      kml: f.properties?.kml || {}
    }
  }));
}

function cloneBoundBase() {
  return (boundBase || []).map(f => ({
    type: 'Feature',
    geometry: f.geometry,
    properties: {
      name: f.properties?.name || '',
      folder: f.properties?.folder || '',
      kml: f.properties?.kml || {}
    }
  }));
}

function boundRevOf(features) {
  const n = features?.length || 0;
  if (!n) return '0';
  const a = features[0]?.properties?.name || '';
  const b = features[n - 1]?.properties?.name || '';
  return `${n}:${a}:${b}`;
}

function bindPack(features, rows, loaded = {}) {
  const list = rows || [];
  sheetRows = list;
  const sheet = sheetSig(list);
  const bound = boundRevOf(features);
  let detail = matchCache.detail;
  if (matchCache.sheet !== sheet || matchCache.bound !== bound || !detail || detail.length !== features.length) {
    detail = matchInvestDetail(features, list);
    matchCache = { sheet, bound, detail };
  }
  features.forEach((f, i) => {
    f.properties = f.properties || {};
    f.properties._key = featureKey(f);
    f.properties.sheet = detail[i].index >= 0 ? list[detail[i].index] : null;
    f.properties._ambiguous = !!detail[i].ambiguous;
    f.properties._sheetOnly = false;
  });
  attachAdminBoundaries(features, list, loaded.boundaries);
  pack = features;
  packGen += 1;
  adoptGroups(loaded.groups);
  stampGroups();
  rebuildSheetOnly(pack, list);
  refreshHint();
  return features;
}

async function fetchJsonOk(url) {
  const res = await fetch(url);
  if (!res.ok) return null;
  return res.json();
}

/** Đường nóng: chỉ asset tĩnh — không gọi Cloud Run. */
async function loadRows() {
  const data = await fetchJsonOk(INVEST_SHEET_URL);
  if (!data || !Array.isArray(data.rows)) return { rows: [], groups: null, boundaries: [] };
  return { rows: data.rows, groups: null, boundaries: [] };
}

async function softRefreshInvest() {
  if (softRefreshStarted || !boundBase) return;
  softRefreshStarted = true;
  try {
    const [gcsSheet, editsRaw] = await Promise.all([
      fetchJsonOk(gcsUrl(INVEST_GCS_SHEET)).catch(() => null),
      fetchJsonOk(gcsUrl(INVEST_GCS_EDITS)).catch(() => null)
    ]);
    let rows = sheetRows;
    let changed = false;
    if (gcsSheet && Array.isArray(gcsSheet.rows) && gcsSheet.rows.length) {
      if (sheetSig(gcsSheet.rows) !== sheetSig(sheetRows)) {
        rows = gcsSheet.rows;
        changed = true;
      }
    }
    const store = parseInvestEditsStore(editsRaw);
    let groups = null;
    let boundaries = [];
    if (editsWorthApplying(store)) {
      const merged = applyInvestEditsClient({ rows }, store.items);
      rows = merged.rows;
      boundaries = merged.boundaries || [];
      groups = store.groups;
      changed = true;
    }
    if (!changed) return;
    const features = bindPack(cloneBoundBase(), rows, { groups, boundaries });
    paintInvestList();
    if (visible) redrawMaps();
    document.dispatchEvent(new CustomEvent('qh:invest-data'));
    if (isAdmin()) {
      try { await flushPending(); } catch { /* gửi lại nhóm chưa lưu */ }
    }
    return features;
  } catch {
    softRefreshStarted = false;
  }
}

async function loadPack() {
  if (!ready) {
    ready = (async () => {
      const boundP = fetch(INVEST_BOUND_URL)
        .then(r => (r.ok ? r.json() : Promise.reject(new Error('không tải được ranh'))));
      const [fc, loaded] = await Promise.all([boundP, loadRows()]);
      const features = (fc && fc.features) || [];
      snapshotBoundBase(features);
      bindPack(features, loaded.rows || [], loaded);
      if (isAdmin()) {
        try { await flushPending(); } catch { /* gửi lại nhóm chưa lưu lỗi thì vẫn hiện ranh */ }
      }
      // Dock dưới F (buildF) nghe qh:invest-data — phát sau lần nạp đầu, không chỉ soft-refresh.
      document.dispatchEvent(new CustomEvent('qh:invest-data'));
      queueMicrotask(() => { void softRefreshInvest(); });
      return features;
    })();
    ready.catch(err => {
      ready = null;
      showToast(`Chưa tải được dự án kêu gọi đầu tư: ${err.message}`, 'error');
    });
  }
  return ready;
}

function ensurePane(m, name, z) {
  if (m.getPane(name)) return;
  const pane = m.createPane(name);
  pane.style.zIndex = String(z);
  if (name === HL_PANE) pane.style.pointerEvents = 'none';
}

function investRenderer(m) {
  let r = investRenderers.get(m);
  if (!r) {
    ensurePane(m, PANE, PANE_Z);
    r = L.canvas({ pane: PANE, padding: 0.5 });
    investRenderers.set(m, r);
  }
  return r;
}

function featureBbox(f) {
  if (!f?.geometry) return null;
  let box = featureBoxMemo.get(f);
  if (box) return box;
  try {
    box = turf.bbox(f);
    if (Array.isArray(box) && box.length === 4) featureBoxMemo.set(f, box);
    else box = null;
  } catch { box = null; }
  return box;
}

function keepInvestFeature(f) {
  if (!f) return false;
  if (card?.feature === f) return true;
  if (card?.members?.includes(f)) return true;
  const key = f.properties?._key;
  if (key && card?.picks?.has(key)) return true;
  if (key && investPicked && (investPicked === key || investPicked === f.properties?.groupId)) return true;
  return false;
}

/** Giữ card/picked; còn lại chỉ ranh giao khung nhìn (pad). */
function cullInvestForView(features, m) {
  if (!m || !features.length) return features;
  let bounds;
  try { bounds = m.getBounds().pad(INVEST_VIEW_PAD); } catch { return features; }
  if (!bounds || !bounds.isValid?.()) return features;
  const w = bounds.getWest();
  const e = bounds.getEast();
  const s = bounds.getSouth();
  const n = bounds.getNorth();
  return features.filter(f => {
    if (keepInvestFeature(f)) return true;
    const box = featureBbox(f);
    if (!box) return true;
    return box[0] <= e && box[2] >= w && box[1] <= n && box[3] >= s;
  });
}

function pinInView(at, m) {
  if (!at || !m) return true;
  try {
    return m.getBounds().pad(INVEST_VIEW_PAD).contains(at);
  } catch { return true; }
}

function investDrawSig(drawFeatures) {
  const keys = drawFeatures.map(f => f.properties?._key || '').join('\0');
  return [
    packGen,
    keys,
    activeDtTab(),
    card?.feature?.properties?._key || '',
    investPicked || '',
    pinGroupsOn.size ? [...pinGroupsOn].sort().join(',') : '-'
  ].join('|');
}

function openFromMark(feature, layer, host, e) {
  if (isMapDragClick() || toolBusy()) return;
  L.DomEvent.stopPropagation(e);
  if (card?.grouping && feature?.geometry) { toggleGroupPick(feature); return; }
  openCard(feature, layer, host);
}

function sectorMarker(sector) {
  return L.divIcon({
    className: 'invest-pin',
    html: sectorDropSvg(sector),
    iconSize: [32, 44],
    iconAnchor: [16, 44]
  });
}

function projectKey(p) {
  return String(p.feature?.properties?.groupId || p.feature?.properties?._key || '');
}

function shownPack(features) {
  const tab = activeDtTab();
  const drop = new Set();
  projectList(features).forEach(p => {
    const hideTab = !isAllTab(tab) && p.dtGroup !== tab;
    const hidePin = !p.dtGroup || !pinGroupsOn.has(p.dtGroup);
    if (!hideTab && !hidePin) return;
    p.members.forEach((f) => {
      if (!keepInvestFeature(f)) drop.add(f);
    });
  });
  return features.filter(f => f.geometry && !drop.has(f));
}

function drawOn(m, features) {
  const drawFeatures = cullInvestForView(shownPack(features), m);
  ensurePane(m, PANE, PANE_Z);
  ensurePane(m, MARK_PANE, MARK_PANE_Z);
  const renderer = investRenderer(m);
  const byFeature = new Map();
  const drawn = new Set(drawFeatures);
  const tabProjects = projectsForTab();
  const titleByFeature = new Map();
  tabProjects.forEach(p => p.members.forEach(f => titleByFeature.set(f, p.title)));
  const group = L.geoJSON({ type: 'FeatureCollection', features: drawFeatures }, {
    pane: PANE,
    renderer,
    keyboard: false,
    style: f => styleFor(f),
    onEachFeature: (f, layer) => {
      byFeature.set(f, layer);
      layer.bindTooltip(titleByFeature.get(f) || titleOf(f.properties || {}), { sticky: true, className: 'invest-tip', opacity: 0.95 });
      layer.on('mouseover', () => {
        hovered = layer;
        if (planInspecting() && card?.members?.includes(f)) return;
        if (layer !== selected && !card?.picks?.has(f.properties?._key)) layer.setStyle(HOVER);
        layer.bringToFront();
      });
      layer.on('mouseout', () => {
        if (hovered === layer) hovered = null;
        layer.setStyle(styleFor(f));
      });
      layer.on('click', (e) => openFromMark(f, layer, m, e));
    }
  });
  group.addTo(m);
  tabProjects.forEach(p => {
    const keep = p.members.some(f => drawn.has(f)) || projectKey(p) === investPicked
      || (card && (card.feature === p.feature || card.members?.includes(p.feature)));
    if (!keep) return;
    let at = p.geom ? centerOf(p.geom) : null;
    if (!at && p.pin) at = L.latLng(p.pin[1], p.pin[0]);
    const layer = byFeature.get(p.feature);
    if (!at) return;
    if (!keepInvestFeature(p.feature) && !pinInView(at, m)) return;
    // Chỉ nhóm đang tick, và glyph trùng đúng hàng chú giải của nhóm đó.
    if (!p.dtGroup || !pinGroupsOn.has(p.dtGroup)) return;
    if (!p.sector || p.sector.icon !== groupPinIcon(p.dtGroup)) return;
    if (!p.hasBoundary && p.pin) {
      const mark = L.marker(at, {
        pane: MARK_PANE,
        keyboard: false,
        zIndexOffset: 140,
        icon: sectorMarker(p.sector)
      });
      mark.bindTooltip(`${p.sector.label} · ${p.title} · chưa có ranh`, { className: 'invest-tip', direction: 'top', offset: [0, -44] });
      mark.on('click', (e) => openFromMark(p.feature, layer || mark, m, e));
      mark.addTo(group);
      return;
    }
    if (!layer) return;
    if (!p.matched) {
      const dot = L.marker(at, {
        pane: MARK_PANE,
        keyboard: false,
        zIndexOffset: 80,
        icon: L.divIcon({ className: 'invest-pin', html: '<div class="invest-dot" title="Chưa ghép với danh sách"></div>', iconSize: [12, 12], iconAnchor: [6, 6] })
      });
      dot.bindTooltip(p.title, { className: 'invest-tip', direction: 'top', offset: [0, -8] });
      dot.on('click', (e) => openFromMark(p.feature, layer, m, e));
      dot.addTo(group);
    }
    const mark = L.marker(at, {
      pane: MARK_PANE,
      keyboard: false,
      zIndexOffset: p.matched ? 120 : 160,
      icon: sectorMarker(p.sector)
    });
    mark.bindTooltip(`${p.sector.label} · ${p.title}`, { className: 'invest-tip', direction: 'top', offset: [0, -44] });
    mark.on('click', (e) => openFromMark(p.feature, layer, m, e));
    mark.addTo(group);
  });
  drawSigByMap.set(m, investDrawSig(drawFeatures));
  return group;
}

function ensureHighlightGl() {
  const gl = mapGl();
  if (!gl?.addSource) return null;
  if (!gl.getSource(HL_SRC_GL)) {
    gl.addSource(HL_SRC_GL, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  }
  if (!gl.getLayer(HL_HALO_GL)) {
    gl.addLayer({
      id: HL_HALO_GL,
      type: 'line',
      source: HL_SRC_GL,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#111827',
        'line-width': 8,
        'line-opacity': 0.75
      }
    });
  }
  if (!gl.getLayer(HL_LINE_GL)) {
    gl.addLayer({
      id: HL_LINE_GL,
      type: 'line',
      source: HL_SRC_GL,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#fde047',
        'line-width': 3.5,
        'line-opacity': 1
      }
    });
  }
  return gl;
}

function paintHighlightGl(geom) {
  const gl = ensureHighlightGl();
  const src = gl?.getSource?.(HL_SRC_GL);
  if (!src) return;
  if (!geom) {
    src.setData({ type: 'FeatureCollection', features: [] });
    return;
  }
  src.setData({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: geom }]
  });
}

function clearHighlightGl() {
  const gl = mapGl();
  const src = gl?.getSource?.(HL_SRC_GL);
  if (src) src.setData({ type: 'FeatureCollection', features: [] });
}

function frameGeomGl(geom) {
  const gl = mapGl();
  if (!gl?.fitBounds || !geom) return;
  let bbox;
  try { bbox = turf.bbox(geom); } catch { return; }
  if (!Array.isArray(bbox) || bbox.length < 4) return;
  const [w, s, e, n] = bbox;
  if (![w, s, e, n].every(Number.isFinite) || w > e || s > n) return;
  const docked = investCardDocked();
  const el = $('investCard');
  const cardW = !docked && el && !el.hidden ? el.getBoundingClientRect().width + 28 : 48;
  try {
    gl.fitBounds([[w, s], [e, n]], {
      padding: { top: 80, bottom: 40, left: cardW, right: 40 },
      maxZoom: 17,
      duration: 550,
      essential: true
    });
  } catch { /* */ }
}

function framePinGl(lng, lat) {
  const gl = mapGl();
  if (!gl?.flyTo || !Number.isFinite(lng) || !Number.isFinite(lat)) return;
  try {
    gl.flyTo({
      center: [lng, lat],
      zoom: Math.max(gl.getZoom?.() || 0, 15),
      duration: 550,
      essential: true
    });
  } catch { /* */ }
}

function clearHighlight() {
  highlight?.remove();
  highlight = null;
  landFill?.remove();
  landFill = null;
  clearHighlightGl();
}

function paintLand(geoms, color) {
  const host = card?.map;
  if (!geoms?.length) return;
  // MapLibre: tô loại đất bằng cùng source highlight (đủ hình, không mép tile).
  if (useInvestGl() || !host?.addLayer) {
    const gl = ensureHighlightGl();
    const src = gl?.getSource?.(HL_SRC_GL);
    if (!src) return;
    src.setData({
      type: 'FeatureCollection',
      features: geoms.map((geometry) => ({ type: 'Feature', properties: {}, geometry }))
    });
    return;
  }
  ensurePane(host, HL_PANE, HL_PANE_Z);
  const fc = {
    type: 'FeatureCollection',
    features: geoms.map(geometry => ({ type: 'Feature', properties: {}, geometry }))
  };
  landFill = L.layerGroup([
    L.geoJSON(fc, { pane: HL_PANE, interactive: false, keyboard: false, style: LAND_GLOW }),
    L.geoJSON(fc, { pane: HL_PANE, interactive: false, keyboard: false, style: landEdgeStyle(color) })
  ]).addTo(host);
}

function markLand(key) {
  const el = $('investCard');
  el?.querySelectorAll('[data-land]').forEach(n => n.classList.toggle('is-on', n.dataset.land === key));
  const canvas = el?.querySelector('canvas');
  const chart = canvas && typeof Chart !== 'undefined' ? Chart.getChart(canvas) : null;
  if (!chart?.$keys) return;
  const idx = chart.$keys.indexOf(key);
  chart.data.datasets[0].offset = chart.$keys.map((_, i) => i === idx ? 6 : 0);
  chart.setActiveElements(idx >= 0 ? [{ datasetIndex: 0, index: idx }] : []);
  chart.update();
}

function toggleLand(key, color) {
  if (!card || !key) return;
  if (card.landKey === key) {
    landFill?.remove();
    landFill = null;
    card.landKey = null;
    $('investCard')?.querySelectorAll('[data-land].is-on').forEach(n => n.classList.remove('is-on'));
    return;
  }
  landFill?.remove();
  landFill = null;
  const pack = card.cache.get(card.tab)?.shapes;
  const geoms = landGeomsOf(pack, key);
  if (!geoms?.length) return;
  paintLand(geoms, color);
  card.landKey = key;
  markLand(key);
}

function investCardDocked() {
  return document.body.classList.contains('invest-info-open');
}

function nudge(targetMap, bounds) {
  // Bảng đã gắn panel trái — không cần đẩy khung nhìn khỏi thẻ nổi trên bản đồ.
  if (investCardDocked()) return;
  const el = $('investCard');
  if (!el || el.hidden || !targetMap || !bounds?.isValid?.()) return;
  const sw = targetMap.latLngToContainerPoint(bounds.getSouthWest());
  const ne = targetMap.latLngToContainerPoint(bounds.getNorthEast());
  const left = Math.min(sw.x, ne.x);
  const top = Math.min(sw.y, ne.y);
  const bottom = Math.max(sw.y, ne.y);
  const mr = targetMap.getContainer().getBoundingClientRect();
  const cr = el.getBoundingClientRect();
  const limit = cr.right - mr.left + 16;
  const overlapsY = bottom > cr.top - mr.top && top < cr.bottom - mr.top;
  if (overlapsY && left < limit - 8) targetMap.panBy([left - limit, 0], { animate: true, duration: 0.35 });
}

function frameProject(targetMap, bounds) {
  if (useInvestGl() || (targetMap && !targetMap.flyToBounds)) {
    if (card?.geom) frameGeomGl(card.geom);
    return;
  }
  if (!targetMap || !bounds?.isValid?.()) return;
  const el = $('investCard');
  const docked = investCardDocked();
  const cardW = !docked && el && !el.hidden ? el.getBoundingClientRect().width + 28 : 48;
  const padTL = L.point(cardW, 80);
  const padBR = L.point(40, 40);
  const fitZ = targetMap.getBoundsZoom(bounds, false, padTL.add(padBR));
  const zoom = Math.min(17, targetMap.getMaxZoom(), fitZ);
  // Đã zoom đủ nhưng dự án ngoài khung (bảng catalog «Có») → vẫn phải fly, không chỉ nudge.
  let centerInView = false;
  try { centerInView = targetMap.getBounds().pad(-0.08).contains(bounds.getCenter()); } catch { /* */ }
  if (!centerInView || targetMap.getZoom() < zoom - 0.2) {
    targetMap.once('moveend', () => nudge(targetMap, bounds));
    targetMap.flyToBounds(bounds, { paddingTopLeft: padTL, paddingBottomRight: padBR, maxZoom: zoom, duration: 0.55 });
    return;
  }
  nudge(targetMap, bounds);
}

function selectLayer(layer, targetMap, geom) {
  if (useInvestGl() || (targetMap && !targetMap.addLayer)) {
    selected = layer || null;
    clearHighlight();
    if (geom) paintHighlightGl(geom);
    return;
  }
  if (selected && selected !== layer) {
    const prev = selected.feature;
    selected = null;
    if (prev) {
      const old = findLayer(prev, targetMap);
      if (old) old.setStyle(styleFor(prev));
    }
  }
  selected = layer || null;
  if (layer) {
    layer.setStyle(SELECTED);
    layer.bringToFront();
  }
  // Thành viên cùng nhóm (nhiều mảnh): tô SELECTED, không chỉ mảnh được click.
  if (card?.members?.length) {
    eachPoly(ly => {
      if (isSelectedFeature(ly.feature) && ly !== layer) ly.setStyle(SELECTED);
    });
  }
  clearHighlight();
  if (!geom || !targetMap) return;
  ensurePane(targetMap, HL_PANE, HL_PANE_Z);
  highlight = L.layerGroup([
    L.geoJSON(geom, { pane: HL_PANE, interactive: false, keyboard: false, style: HALO }),
    L.geoJSON(geom, { pane: HL_PANE, interactive: false, keyboard: false, style: LINE })
  ]).addTo(targetMap);
}

function syncSelectionStyle() {
  paintPicks();
  if (selected && card) selectLayer(selected, card.map, card.geom);
}

function clearBoundPreview() {
  if (!boundPreview) return;
  try { boundPreview.remove(); } catch { /* đã gỡ */ }
  boundPreview = null;
}

function closeCard() {
  openSeq++;
  restoreInspectFocus();
  setQuietProjectOutline(false);
  clearBoundPreview();
  card = null;
  selected = null;
  hovered = null;
  investPicked = '';
  eachPoly(layer => layer.setStyle(BASE));
  clearHighlight();
  clearParcelPies();
  const el = $('investCard');
  if (el) { el.hidden = true; el.innerHTML = ''; }
  document.dispatchEvent(new CustomEvent('qh-invest-info'));
  paintInvestList({ counts: false });
}

function ensureDauTuPane() {
  const pane = document.getElementById('layerPaneDauTu');
  if (pane && !pane.hidden) return;
  const mag = document.getElementById('layerMagMenu');
  if (mag) mag.hidden = true;
  document.dispatchEvent(new CustomEvent('qh:axis-tab', {
    detail: { id: 'dautu', openPanel: true, keepCamera: true }
  }));
}

function ensureCard() {
  let el = $('investCard');
  if (el) return el;
  el = document.createElement('aside');
  el.id = 'investCard';
  el.className = 'cad-card invest-card';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Dự án kêu gọi đầu tư');
  (document.getElementById('mapArea') || document.body).appendChild(el);
  el.addEventListener('click', (e) => {
    if (e.target.closest('.pls-comp-fold')) return;
    const land = e.target.closest('[data-land]');
    if (land) {
      // Nút tô loại đất nằm trong <summary>: không đóng/mở droplist khi bấm tô.
      if (land.closest('summary')) e.preventDefault();
      toggleLand(land.dataset.land, land.dataset.color);
      return;
    }
    const info = e.target.closest('[data-info-tab]');
    if (info && card) { showInfo(info.dataset.infoTab); return; }
    const tab = e.target.closest('[data-invest-tab]');
    if (tab) { showTab(tab.dataset.investTab); return; }
    if (e.target.closest('.invest-plan-btn')) { togglePlan(); return; }
    if (e.target.closest('.invest-share-btn')) { shareInvestCard(); return; }
    if (e.target.closest('.invest-route-btn')) { routeInvestCard(); return; }
    if (e.target.closest('.invest-group-save')) { saveGroup(); return; }
    if (e.target.closest('.invest-group-cancel')) { cancelGroup(); return; }
    if (e.target.closest('.invest-ungroup-all')) { ungroup(true); return; }
    if (e.target.closest('.invest-ungroup')) { ungroup(false); return; }
    if (e.target.closest('.invest-group')) { beginGroup(); return; }
    if (e.target.closest('.invest-edit')) { beginEdit(); return; }
    if (e.target.closest('.invest-add')) { addEditRow(); return; }
    if (e.target.closest('.invest-cancel')) { paintCard(); return; }
    if (e.target.closest('.invest-save')) { saveEdit(); return; }
    if (e.target.closest('.invest-bound-login')) {
      document.getElementById('btnAuth')?.click();
      return;
    }
    if (e.target.closest('.invest-bound-approve')) {
      approvePendingBound(e.target.closest('.invest-bound-approve').dataset.pendingId);
      return;
    }
    if (e.target.closest('.invest-bound-reject')) {
      rejectPendingBound(e.target.closest('.invest-bound-reject').dataset.pendingId);
      return;
    }
    if (e.target.closest('.invest-bound-preview')) {
      previewPendingBound(e.target.closest('.invest-bound-preview').dataset.pendingId);
      return;
    }
    if (e.target.closest('.invest-bound-upload') && !e.target.closest('.invest-bound-file')) {
      el.querySelector('.invest-bound-file')?.click();
      return;
    }
    if (e.target.closest('.invest-propose-upload') && !e.target.closest('.invest-propose-file')) {
      el.querySelector('.invest-propose-file')?.click();
      return;
    }
    if (e.target.closest('.cad-card-x')) closeCard();
  });
  el.addEventListener('change', (e) => {
    const sel = e.target.closest('.invest-group-select');
    if (sel) { saveGroupMove(sel.value); return; }
    const file = e.target.closest('.invest-bound-file');
    if (file?.files?.[0]) {
      uploadBoundary(file.files[0]);
      file.value = '';
      return;
    }
    const propose = e.target.closest('.invest-propose-file');
    if (propose?.files?.[0]) {
      proposeBoundary(propose.files[0]);
      propose.value = '';
    }
  });
  el.addEventListener('pls-pick', (e) => toggleLand(e.detail?.key, e.detail?.color));
  return el;
}

function tabsBar(current) {
  const tabs = PLAN_TABS.map(t => {
    const on = t.id === current;
    return `<button type="button" class="cad-tab${on ? ' is-on' : ''}" role="tab" data-invest-tab="${t.id}" aria-selected="${on}" title="${t.name} ${t.scale}"><b>${t.name}</b><small>${t.scale}</small></button>`;
  }).join('');
  return `<div class="cad-tabs" role="tablist" aria-label="Quy hoạch trong ranh dự án">${tabs}</div>`;
}

function planPage(id, geometry, recorded) {
  const w = planPlace('invest');
  if (id === 'qhc25' || id === 'qhc10') return parcelQhcHtml(geometry, id, recorded, 'invest');
  if (id === 'qhct') return parcelQhctHtml(geometry, recorded, 'invest');
  return analyzeParcelPlan(geometry, { level: 'QHPK', includeHidden: true }).then(res => ({
    html: parcelPlanHtml(res, recorded, {
      title: 'Thông tin quy hoạch:',
      noneLabel: 'Đất khác',
      empty: `${w.it} chưa nằm trong lô QHPK 1/2.000 đã nạp.`,
      place: 'invest',
      compact: true
    }),
    shapes: res.shapes
  }));
}

function planPageHasLots(pageData) {
  const s = pageData?.shapes;
  if (!s) return false;
  if (s.byLot && Object.keys(s.byLot).length) return true;
  return Object.keys(s.byLabel || {}).length > 0;
}

/** Cấp có lô cắt ranh dự án, ưu tiên chi tiết nhất: QHCT → QHPK → QHC 1/10.000 → QHC 1/25.000. */
async function pickFinestInvestTab(st) {
  const order = ['qhct', 'qhpk', 'qhc10', 'qhc25'];
  for (const id of order) {
    let pageData = st.cache.get(id);
    if (!pageData) {
      try { pageData = await planPage(id, st.geom, st.recorded); }
      catch { continue; }
      if (card !== st) return st.tab || 'qhpk';
      st.cache.set(id, pageData);
    }
    if (planPageHasLots(pageData)) return id;
  }
  return 'qhct';
}

async function showTab(id, { syncMap = true } = {}) {
  const st = card;
  if (!st || !isPlanLevel(id)) return;
  const seq = st.seq;
  st.tab = id;
  // Giống thửa/vùng đo: hiện lô cắt ranh, không mở brief chỉ tên đồ án.
  if (syncMap) {
    applyInspectLevel(id, geometryPoint(st.geom, st.bounds), st.geom, { skipProjects: true });
  }
  const el = $('investCard');
  const page = el?.querySelector('.cad-page');
  if (!page) return;
  el.querySelectorAll('[data-invest-tab]').forEach(b => {
    const on = b.dataset.investTab === id;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-selected', String(on));
  });
  landFill?.remove();
  landFill = null;
  st.landKey = null;
  if (st.cache.has(id)) {
    clearParcelPies();
    page.innerHTML = st.cache.get(id).html;
    mountParcelPies(page);
    return;
  }
  const tab = PLAN_TABS.find(t => t.id === id);
  clearParcelPies();
  page.innerHTML = `<div class="cad-busy">Đang đối chiếu ${escapeHtml(tab ? `${tab.name} ${tab.scale}` : id)}…</div>`;
  try {
    const pageData = await planPage(id, st.geom, st.recorded);
    if (card !== st || seq !== openSeq) return;
    st.cache.set(id, pageData);
    if (st.tab !== id) return;
    page.innerHTML = pageData.html;
    mountParcelPies(page);
  } catch (err) {
    console.warn('Tra quy hoạch ranh dự án lỗi:', err);
    if (card !== st || st.tab !== id) return;
    page.innerHTML = `<div class="sug-card ineligible">Không phân tích được: ${escapeHtml(err.message || String(err))}</div>`;
  }
}

async function togglePlan() {
  const st = card;
  const el = $('investCard');
  const box = el?.querySelector('.invest-plan');
  const btn = el?.querySelector('.invest-plan-btn');
  if (!st || !box || !btn) return;
  const open = box.hidden;
  box.hidden = !open;
  btn.classList.toggle('is-on', open);
  btn.setAttribute('aria-pressed', open ? 'true' : 'false');
  const tip = open ? 'Ẩn kiểm tra quy hoạch' : 'Kiểm tra quy hoạch theo ranh giới dự án';
  btn.title = tip;
  btn.setAttribute('aria-label', tip);
  syncSelectionStyle();
  if (!open) {
    landFill?.remove();
    landFill = null;
    st.landKey = null;
    return;
  }
  const page = el.querySelector('.cad-page');
  if (page) page.innerHTML = '<div class="cad-busy">Đang tìm cấp quy hoạch chi tiết nhất tại dự án…</div>';
  const best = await pickFinestInvestTab(st);
  if (card !== st) return;
  await showTab(best);
}

function showInfo(id) {
  const st = card;
  const el = $('investCard');
  const ok = id === 'overview' || id === 'bound' || id === 'detail';
  if (!st || !el || !ok) return;
  st.infoTab = id;
  el.querySelectorAll('[data-info-page]').forEach(p => { p.hidden = p.dataset.infoPage !== id; });
  el.querySelectorAll('[data-info-tab]').forEach(b => {
    const on = b.dataset.infoTab === id;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-selected', String(on));
  });
}

function paintCard() {
  const st = card;
  const feature = st?.feature;
  const el = $('investCard');
  if (!st || !feature || !el) return;
  const props = viewOf(st);
  const info = st.infoTab === 'bound' || st.infoTab === 'detail' ? st.infoTab : 'overview';
  st.infoTab = info;
  const planOpen = !!el.querySelector('.invest-plan') && !el.querySelector('.invest-plan').hidden;
  st.editing = false;
  st.saving = false;
  el.innerHTML = `${cardToolsHtml(st, planOpen)}
    <div class="invest-body">
      ${investHeadHtml(st, props)}
      <div class="invest-switch lp-tabs" role="tablist" aria-label="Thông tin dự án">
        <button type="button" class="lp-tab${info === 'overview' ? ' is-on' : ''}" data-info-tab="overview" role="tab" aria-selected="${info === 'overview'}">Thông tin</button>
        <button type="button" class="lp-tab${info === 'bound' ? ' is-on' : ''}" data-info-tab="bound" role="tab" aria-selected="${info === 'bound'}">Ranh giới</button>
        <button type="button" class="lp-tab${info === 'detail' ? ' is-on' : ''}" data-info-tab="detail" role="tab" aria-selected="${info === 'detail'}">Chi tiết</button>
      </div>
      <div class="invest-pages">
        <div data-info-page="overview" role="tabpanel"${info === 'overview' ? '' : ' hidden'}>
          ${overviewHtml(st, props)}
          ${st.geom ? `<div class="invest-plan"${planOpen ? '' : ' hidden'}>
            ${tabsBar(st.tab)}
            <div class="cad-page" role="tabpanel"></div>
          </div>` : ''}
        </div>
        <div data-info-page="bound" role="tabpanel"${info === 'bound' ? '' : ' hidden'}>${boundToolsHtml(st)}</div>
        <div data-info-page="detail" role="tabpanel"${info === 'detail' ? '' : ' hidden'}>${detailHtml(props)}</div>
      </div>
    </div>`;
  el.hidden = false;
  document.dispatchEvent(new CustomEvent('qh-invest-info'));
  if (planOpen && info === 'overview') showTab(st.tab, { syncMap: false });
  void refreshCardPending(st);
}

function beginEdit() {
  const props = card ? viewOf(card) : null;
  const pages = $('investCard')?.querySelector('.invest-pages');
  const sw = $('investCard')?.querySelector('.invest-switch');
  if (!props || !pages || !isAdmin() || card.editing) return;
  if (card.grouping) { card.grouping = false; paintPicks(); }
  card.editing = true;
  if (sw) sw.hidden = true;
  const groupId = card.dtGroup || rowGroupId(props.sheet, titleOf(props));
  const scaleSpec = investScaleOf(groupId);
  const quyMo = props.sheet && props.sheet._quyMo != null ? String(props.sheet._quyMo) : '';
  const scaleRow = scaleSpec
    ? editRowHtml('_quyMo', quyMo, false, `${scaleSpec.label} (${scaleSpec.unit})`)
    : '';
  pages.innerHTML = `<div class="invest-edit-form">${editPairs(props).map(([k, v]) => editRowHtml(k, v, false)).join('')}${scaleRow}
    <button type="button" class="invest-add">Thêm trường</button>
    <div class="invest-edit-actions"><button type="button" class="proof-btn invest-save">Lưu</button><button type="button" class="invest-cancel">Hủy</button></div>
    </div>`;
}

function addEditRow() {
  const anchor = $('investCard')?.querySelector('.invest-add');
  if (!anchor) return;
  anchor.insertAdjacentHTML('beforebegin', editRowHtml('', '', true));
  anchor.previousElementSibling?.querySelector('input')?.focus();
}

function syncInvestDraw(m, prev) {
  if (!m || !pack) return null;
  const nextFeatures = cullInvestForView(shownPack(pack), m);
  const sig = investDrawSig(nextFeatures);
  if (prev && drawSigByMap.get(m) === sig && m.hasLayer(prev)) return prev;
  prev?.remove();
  return drawOn(m, pack);
}

function redrawMaps() {
  if (useInvestGl()) {
    if (card?.geom) paintHighlightGl(card.geom);
    else clearHighlightGl();
    return;
  }
  const host = card?.map;
  const feature = card?.feature;
  const geom = card?.geom;
  if (visible && pack && map) leftGroup = syncInvestDraw(map, leftGroup);
  else {
    leftGroup?.remove();
    leftGroup = null;
    if (map) drawSigByMap.delete(map);
  }
  // Chỉ vẽ bản đồ phải khi đang so sánh / chia đôi — tránh dựng đôi lớp mỗi lần đổi tab.
  if (visible && pack && planMapLive()) rightGroup = syncInvestDraw(planMap, rightGroup);
  else {
    rightGroup?.remove();
    rightGroup = null;
    if (planMap) drawSigByMap.delete(planMap);
  }
  redrawPendingBounds();
  if (feature && host && card) selectLayer(findLayer(feature, host), host, geom);
}

function saveKeyOf(st) {
  const sheet = st?.sheet;
  const props = st?.feature?.properties || {};
  return String(props._adminKey || rowAlias(sheet) || props.name || titleOf(props) || '').trim();
}

function applySaved(feature, fields, extra = {}) {
  const props = feature.properties || {};
  const key = props._adminKey || props.name || '';
  const match = sheetProjectName(props.sheet) || '';
  const targets = (pack || [feature]).filter(f => {
    const p = f.properties || {};
    return f === feature || (key && (p.name === key || p._adminKey === key)) || (match && sheetProjectName(p.sheet) === match);
  });
  membersOf(feature).forEach(f => { if (!targets.includes(f)) targets.push(f); });
  if (!targets.includes(feature)) targets.push(feature);
  targets.forEach(f => {
    const prev = f.properties?.sheet;
    const sheet = { ...(prev || {}), ...fields, _alias: rowAlias(prev) || key || f.properties?.name || '' };
    if (prev && prev._map) sheet._map = prev._map;
    if (extra.groupId) sheet._groupId = extra.groupId;
    f.properties.sheet = sheet;
    if (extra.geometry) {
      f.geometry = extra.geometry;
      f.properties._sheetOnly = false;
      f.properties._adminKey = sheet._alias || key;
      f.properties._key = f.properties._key?.startsWith('sheet:') ? `admin:${sheet._alias || key}` : (f.properties._key || `admin:${sheet._alias || key}`);
      if (pack && !pack.includes(f)) pack.push(f);
    }
  });
  rebuildSheetOnly(pack, sheetRows);
  if (card) {
    card.sheet = sheetOf(membersOf(feature), feature);
    if (extra.groupId) card.dtGroup = extra.groupId;
    if (extra.geometry) {
      card.geom = extra.geometry;
      card.members = membersOf(feature);
    }
  }
  // Bust sig vẽ — tránh giữ layer cũ khi vừa gắn/thay geometry.
  if (map) drawSigByMap.delete(map);
  if (planMap) drawSigByMap.delete(planMap);
  redrawMaps();
  paintInvestList();
  document.dispatchEvent(new CustomEvent('qh:invest-data'));
}

async function postInvestSave({ key, match, fields, groupId, geometry }) {
  const body = { key, match, fields };
  if (groupId !== undefined) body.groupId = groupId;
  if (geometry !== undefined) body.geometry = geometry;
  const res = await fetch(geeApi('action=saveInvestProject'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.authToken}` },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 || res.status === 403) signOutAdmin();
  if (!res.ok || !data.success) throw new Error(data.message || 'Không lưu được thông tin dự án');
  return data;
}

function linhVucOf(row) {
  return entry(row, /lĩnh vực/i);
}

async function saveEdit() {
  const st = card;
  const feature = st?.feature;
  const el = $('investCard');
  if (!st || !feature || !el || st.saving) return;
  const fields = {};
  el.querySelectorAll('.invest-edit-row').forEach(row => {
    const keyEl = row.querySelector('.invest-edit-key');
    const key = String(keyEl?.dataset?.key || keyEl?.value || '').trim();
    const val = String(row.querySelector('.invest-edit-val')?.value || '').trim();
    if (!key || key === '_quyMo' || key === '_quyMoUnit') return;
    if (val) fields[key] = val;
  });
  if (!sheetProjectName(fields)) {
    showToast('Cần giữ tên dự án', 'error');
    return;
  }
  const key = saveKeyOf(st);
  if (!key) {
    showToast('Dự án chưa có tên để lưu', 'error');
    return;
  }
  const prevLv = linhVucOf(st.sheet);
  const nextLv = linhVucOf(fields);
  // Đổi lĩnh vực → phân lại nhóm theo droplist (không giữ override cũ / Đang nghiên cứu).
  let groupId = st.dtGroup || undefined;
  let moved = false;
  if (nextLv !== prevLv) {
    const next = classifyInvestGroup(fields, sheetProjectName(fields));
    if (isInvestGroupId(next) && next !== groupId) {
      groupId = next;
      moved = true;
    } else if (isInvestGroupId(next)) {
      groupId = next;
    }
  }
  const scaleSpec = investScaleOf(groupId);
  const quyEl = el.querySelector('.invest-edit-key[data-key="_quyMo"]');
  if (scaleSpec && quyEl) {
    const raw = String(quyEl.closest('.invest-edit-row')?.querySelector('.invest-edit-val')?.value || '').trim();
    if (raw) {
      const picked = pickInvestScale({ groupId, sheet: { _quyMo: raw }, title: '' });
      fields._quyMo = picked?.value != null ? String(picked.value) : raw;
      fields._quyMoUnit = scaleSpec.unit;
    } else {
      fields._quyMo = '';
      fields._quyMoUnit = '';
    }
  }
  st.saving = true;
  const btn = el.querySelector('.invest-save');
  if (btn) { btn.disabled = true; btn.textContent = 'Đang lưu…'; }
  try {
    await postInvestSave({
      key,
      match: sheetProjectName(st.sheet) || '',
      fields,
      groupId
    });
    applySaved(feature, fields, { groupId });
    st.dtGroup = groupId;
    st.recorded = recordedM2(st.sheet || feature.properties.sheet);
    st.cache.clear();
    paintCard();
    showToast(moved ? `Đã lưu và chuyển sang nhóm ${investGroupLabel(groupId)}` : 'Đã lưu thông tin dự án');
  } catch (err) {
    st.saving = false;
    if (btn?.isConnected) { btn.disabled = false; btn.textContent = 'Lưu'; }
    showToast(err.message || 'Không lưu được thông tin dự án', 'error');
  }
}

async function saveGroupMove(groupId) {
  const st = card;
  if (!st || !isAdmin() || !isInvestGroupId(groupId) || st.saving) return;
  const fields = {};
  rowEntries(viewOf(st)).forEach(([k, v]) => { fields[k] = String(v); });
  if (!sheetProjectName(fields)) fields['Tên dự án'] = titleOf(viewOf(st));
  const key = saveKeyOf(st);
  if (!key) {
    showToast('Dự án chưa có tên để chuyển nhóm', 'error');
    return;
  }
  st.saving = true;
  try {
    await postInvestSave({ key, match: sheetProjectName(st.sheet) || '', fields, groupId });
    applySaved(st.feature, fields, { groupId });
    st.dtGroup = groupId;
    paintCard();
    paintInvestList();
    if (visible) redrawMaps();
    showToast(`Đã chuyển sang nhóm ${investGroupLabel(groupId)}`);
  } catch (err) {
    showToast(err.message || 'Không chuyển được nhóm', 'error');
    paintCard();
  } finally {
    st.saving = false;
  }
}

function unionBoundary(features) {
  const polys = [];
  (features || []).forEach(f => {
    const g = f?.geometry;
    if (!g) return;
    if (g.type === 'Polygon') polys.push(g.coordinates);
    else if (g.type === 'MultiPolygon') polys.push(...g.coordinates);
  });
  if (!polys.length) return null;
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
}

async function postInvestApi(action, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.authToken) headers.Authorization = `Bearer ${state.authToken}`;
  const res = await fetch(geeApi(`action=${action}`), {
    method: 'POST',
    headers,
    body: JSON.stringify(body || {})
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 || res.status === 403) signOutAdmin();
  if (!res.ok || data.error) throw new Error(data.message || `Lỗi ${res.status}`);
  return data;
}

function projectNameKeys(st) {
  const props = viewOf(st);
  return [saveKeyOf(st), titleOf(props), sheetProjectName(st.sheet)]
    .map(s => String(s || '').trim().toLowerCase())
    .filter(Boolean);
}

function fillPendingBoundSlot(st) {
  const slot = $('investCard')?.querySelector('[data-invest-pending-slot]');
  if (!slot) return;
  st.pendingBound = pendingForProject(st);
  const html = pendingBoundHtml(st);
  slot.innerHTML = html || '<span class="invest-bound-empty">Chưa có đề xuất chờ duyệt.</span>';
}

async function refreshCardPending(st) {
  if (!st || st.pendingBoundLoading) return;
  st.pendingBoundLoading = true;
  try {
    await loadPendingBoundIndex({ quietList: true });
    if (card !== st) return;
    const next = pendingForProject(st);
    const sig = next.map(r => r.id).join(',');
    if (sig !== st._pendingSig) {
      st._pendingSig = sig;
      st.pendingBound = next;
      paintCard();
      return;
    }
    st.pendingBound = next;
    fillPendingBoundSlot(st);
  } finally {
    if (card === st) st.pendingBoundLoading = false;
  }
}

function clearPendingBoundLayers() {
  try { pendingBoundGroupLeft?.remove(); } catch { /* */ }
  try { pendingBoundGroupRight?.remove(); } catch { /* */ }
  pendingBoundGroupLeft = null;
  pendingBoundGroupRight = null;
}

function drawPendingBoundsOn(host) {
  if (!host || typeof L === 'undefined' || !pendingBoundItems.length) return null;
  const group = L.layerGroup();
  pendingBoundItems.forEach(it => {
    if (!it?.geometry) return;
    const layer = L.geoJSON(it.geometry, {
      pane: PANE,
      style: PENDING_BOUND_STYLE,
      onEachFeature: (_f, ly) => {
        ly.bindTooltip(
          `${it.replace ? 'Đề xuất thay ranh' : 'Đề xuất ranh'} · ${it.tenQH || it.key || ''} (chờ duyệt)`,
          { sticky: true, className: 'invest-tip', opacity: 0.95 }
        );
        ly.on('click', () => {
          if (isMapDragClick()) return;
          const hit = projectList().find(p => pendingForProject(p).some(row => row.id === it.id));
          if (hit) openCard(hit.feature, findLayer(hit.feature, host), host);
        });
      }
    });
    group.addLayer(layer);
  });
  group.addTo(host);
  return group;
}

function redrawPendingBounds() {
  clearPendingBoundLayers();
  if (!visible) return;
  if (map) pendingBoundGroupLeft = drawPendingBoundsOn(map);
  if (planMapLive() && planMap) pendingBoundGroupRight = drawPendingBoundsOn(planMap);
}

async function loadPendingBoundIndex(opts = {}) {
  const token = ++pendingBoundLoadToken;
  try {
    const url = `${gcsUrl(INVEST_GCS_PENDING)}?v=${Date.now()}`;
    const data = await fetchJsonOk(url);
    if (token !== pendingBoundLoadToken) return pendingBoundItems;
    pendingBoundItems = Array.isArray(data?.items) ? data.items.filter(it => it?.id && it?.geometry) : [];
  } catch {
    if (token === pendingBoundLoadToken) pendingBoundItems = [];
  }
  redrawPendingBounds();
  if (!opts.quietList) paintInvestList({ counts: false });
  return pendingBoundItems;
}

function attachGeomToCard(st, geometry) {
  const fields = {};
  rowEntries(viewOf(st)).forEach(([k, v]) => { fields[k] = String(v); });
  if (!sheetProjectName(fields)) fields['Tên dự án'] = titleOf(viewOf(st));
  applySaved(st.feature, fields, { groupId: st.dtGroup, geometry });
  st.geom = geometry;
  st.cache.clear();
  st.pendingBound = [];
  let area = 0;
  try { area = geodesicAreaM2(turf.feature(geometry)); } catch { area = 0; }
  st.areaText = area >= 10000 ? `${fmtNum(area / 10000)} ha` : `${fmtNum(Math.round(area))} m²`;
  clearBoundPreview();
  paintCard();
  openCard(st.feature, findLayer(st.feature, st.map), st.map);
}

async function uploadBoundary(file) {
  const st = card;
  if (!st || !isAdmin() || !file || st.saving) return;
  st.saving = true;
  showToast('Đang đọc bản vẽ ranh…');
  try {
    const drawn = await readDrawingFile(file, 'boundary');
    if (drawn.error) throw new Error(drawn.error);
    const geometry = unionBoundary(drawn.features);
    if (!geometry) throw new Error('File không có polygon ranh');
    const fields = {};
    rowEntries(viewOf(st)).forEach(([k, v]) => { fields[k] = String(v); });
    if (!sheetProjectName(fields)) fields['Tên dự án'] = titleOf(viewOf(st));
    const key = saveKeyOf(st);
    if (!key) throw new Error('Dự án chưa có tên để gắn ranh');
    await postInvestSave({
      key,
      match: sheetProjectName(st.sheet) || '',
      fields,
      groupId: st.dtGroup || undefined,
      geometry
    });
    await loadPendingBoundIndex();
    attachGeomToCard(st, geometry);
    showToast('Đã gắn ranh dự án');
  } catch (err) {
    showToast(err.message || 'Không tải được ranh', 'error');
  } finally {
    st.saving = false;
  }
}

async function proposeBoundary(file) {
  const st = card;
  if (!st || isAdmin() || !isSignedIn() || !file || st.saving) return;
  if (pendingForProject(st).length) {
    showToast('Dự án đang có đề xuất ranh chờ duyệt. Không gửi thêm.', 'error');
    return;
  }
  const replace = !!st.geom;
  st.saving = true;
  showToast(replace ? 'Đang gửi đề xuất thay ranh…' : 'Đang gửi đề xuất ranh…');
  try {
    const drawn = await readDrawingFile(file, 'boundary');
    if (drawn.error) throw new Error(drawn.error);
    const geometry = unionBoundary(drawn.features);
    if (!geometry) throw new Error('File không có polygon ranh');
    const key = saveKeyOf(st) || titleOf(viewOf(st));
    if (!key) throw new Error('Dự án chưa có tên để đề xuất ranh');
    const fields = {};
    rowEntries(viewOf(st)).forEach(([k, v]) => { fields[k] = String(v); });
    if (!sheetProjectName(fields)) fields['Tên dự án'] = key;
    const data = await postInvestApi('submitInvestProposal', {
      key,
      name: key,
      groupId: st.dtGroup || '',
      fields,
      geometry,
      replace
    });
    await loadPendingBoundIndex();
    if (card === st) {
      st.pendingBound = pendingForProject(st);
      paintCard();
    }
    showToast(data.id
      ? `Đã gửi ${replace ? 'đề xuất thay ranh' : 'đề xuất ranh'} (mã ${String(data.id).slice(0, 8)}…). Chờ admin đồng ý.`
      : `Đã gửi ${replace ? 'đề xuất thay ranh' : 'đề xuất ranh'}. Chờ admin đồng ý.`);
  } catch (err) {
    showToast(err.message || 'Không gửi được đề xuất ranh', 'error');
  } finally {
    st.saving = false;
  }
}

async function previewPendingBound(id) {
  const st = card;
  if (!st || !id) return;
  try {
    let geom = pendingBoundItems.find(it => it.id === id)?.geometry || null;
    if (!geom && isAdmin()) {
      const data = await postInvestApi('previewChoDuyet', { id });
      geom = (data.features || []).find(f => f?.geometry)?.geometry || null;
    }
    if (!geom) {
      showToast('Đề xuất này không có ranh polygon', 'error');
      return;
    }
    clearBoundPreview();
    const host = st.map || map;
    if (!host) return;
    boundPreview = L.geoJSON(geom, {
      style: { color: '#f59e0b', weight: 3, dashArray: '6 4', fillColor: '#f59e0b', fillOpacity: 0.22 }
    }).addTo(host);
    try {
      const bounds = boundPreview.getBounds();
      if (bounds.isValid()) host.fitBounds(bounds.pad(0.2));
    } catch { /* ranh rỗng */ }
    showToast('Đang xem đề xuất ranh (chưa công bố)');
  } catch (err) {
    showToast(err.message || 'Không xem được đề xuất', 'error');
  }
}

async function approvePendingBound(id) {
  const st = card;
  if (!st || !isAdmin() || !id || st.saving) return;
  st.saving = true;
  showToast('Đang duyệt đề xuất ranh…');
  try {
    const preview = await postInvestApi('previewChoDuyet', { id });
    const geometry = (preview.features || []).find(f => f?.geometry)?.geometry || null;
    await postInvestApi('approveChoDuyet', { id, keepIds: [] });
    await loadPendingBoundIndex();
    if (geometry) {
      attachGeomToCard(st, geometry);
      showToast('Đã đồng ý và gắn ranh dự án');
    } else {
      st.pendingBound = pendingForProject(st);
      paintCard();
      showToast('Đã duyệt đề xuất (không có polygon để gắn)');
    }
  } catch (err) {
    showToast(err.message || 'Không duyệt được đề xuất', 'error');
  } finally {
    st.saving = false;
  }
}

async function rejectPendingBound(id) {
  const st = card;
  if (!st || !isAdmin() || !id || st.saving) return;
  const reason = $('investCard')?.querySelector(`[data-reason-id="${CSS.escape(id)}"]`)?.value.trim() || '';
  if (!reason) {
    showToast('Nhập lý do từ chối', 'error');
    return;
  }
  st.saving = true;
  try {
    await postInvestApi('rejectChoDuyet', { id, reason });
    clearBoundPreview();
    await loadPendingBoundIndex();
    if (card === st) paintCard();
    showToast('Đã từ chối đề xuất ranh');
  } catch (err) {
    showToast(err.message || 'Không từ chối được', 'error');
  } finally {
    st.saving = false;
  }
}

function toggleGroupPick(feature) {
  if (!card?.grouping) return;
  const key = feature?.properties?._key;
  if (!key) return;
  if (card.picks.has(key)) card.picks.delete(key);
  else card.picks.add(key);
  const note = $('investCard')?.querySelector('.invest-group-bar span');
  if (note) note.textContent = `Bấm ranh trên bản đồ để thêm hoặc bỏ. Đang chọn ${card.picks.size} mảnh.`;
  paintPicks();
}

function beginGroup() {
  if (!card || !isAdmin()) return;
  card.grouping = true;
  card.infoTab = 'overview';
  card.picks = new Set((card.members || [card.feature]).map(f => f.properties?._key).filter(Boolean));
  paintCard();
  paintPicks();
}

function cancelGroup() {
  if (!card) return;
  card.grouping = false;
  paintPicks();
  paintCard();
}

async function postGroup(keys, clear) {
  try {
    const res = await fetch(geeApi('action=saveInvestGroup'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.authToken}` },
      body: JSON.stringify({ keys, clear })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) signOutAdmin();
    if (!res.ok || !data.success) return false;
    const store = readStore();
    if (Array.isArray(data.groups)) {
      const settled = settleInvestSync(data.groups, groups, store.ops);
      groups = settled.groups;
      writeStore(groups, settled.ops);
      stampGroups();
    } else {
      writeStore(groups, store.ops.slice(1));
    }
    return true;
  } catch { return false; }
}

let flushing = false;
async function flushPending() {
  if (!isAdmin() || flushing) return;
  flushing = true;
  try {
    for (let i = 0; i < 20 && isAdmin(); i++) {
      const before = readStore().ops;
      if (!before.length) return;
      const op = before[0];
      const ok = await postGroup(op.keys, !!op.clear);
      if (!ok) return;
      const after = readStore().ops;
      const same = after.length === before.length && after[0] && op.keys.join('\0') === after[0].keys.join('\0') && !!after[0].clear === !!op.clear;
      if (same) writeStore(groups, after.slice(1));
    }
  } finally { flushing = false; }
}

async function finishGroup(keys, clear, feature, host, okText, failText) {
  commitGroups(keys, clear);
  if (card) card.grouping = false;
  redrawMaps();
  const ok = await postGroup(keys, clear);
  if (ok) redrawMaps();
  const next = (pack || []).find(f => f.properties?._key === feature?.properties?._key) || feature;
  if (next) openCard(next, findLayer(next, host), host);
  showToast(ok ? okText : failText, ok ? 'info' : 'error');
}

async function saveGroup() {
  const st = card;
  if (!st || st.saving) return;
  const keys = [...st.picks];
  if (keys.length < 2) {
    showToast('Chọn ít nhất hai ranh để gộp thành một dự án', 'error');
    return;
  }
  st.saving = true;
  await finishGroup(keys, false, st.feature, st.map, 'Đã gộp thành một dự án', 'Đã gộp trên máy này. Chưa ghi được lên máy chủ.');
}

async function ungroup(all) {
  const st = card;
  if (!st || st.saving) return;
  const keys = all
    ? (st.members || []).map(f => f.properties?._key).filter(Boolean)
    : [st.feature?.properties?._key].filter(Boolean);
  if (!keys.length) return;
  st.saving = true;
  await finishGroup(keys, true, st.feature, st.map, all ? 'Đã bỏ gộp nhóm' : 'Đã tách ranh khỏi dự án', 'Đã tách trên máy này. Chưa ghi được lên máy chủ.');
}

function openCard(feature, layer, targetMap) {
  if (!feature) return;
  ensureDauTuPane();
  document.dispatchEvent(new CustomEvent('qh-dock-card', { detail: 'invest' }));
  clearParcelPies();
  const seq = ++openSeq;
  const members = membersOf(feature);
  const geom = unionGeom(members.filter(m => m.geometry));
  const sheet = sheetOf(members, feature);
  const title = sheetProjectName(sheet) || feature.properties?.name || 'Dự án';
  ensureCard();
  setQuietProjectOutline(!!geom);
  const tab = isPlanLevel(getLevel()) ? getLevel() : 'qhpk';
  let area = 0;
  members.forEach(m => { if (!m.geometry) return; try { area += geodesicAreaM2(m); } catch { /* mảnh hỏng thì bỏ qua */ } });
  // Thẻ thông tin: diện tích luôn theo ranh, đơn vị ha.
  const areaText = area > 0 ? `${fmtNum(area / 10000)} ha` : '';
  investPicked = feature.properties?.groupId || feature.properties?._key || investPicked;
  card = {
    seq, tab, infoTab: 'overview', cache: new Map(), map: targetMap || map, feature, members, geom, sheet,
    areaText, pieces: members.filter(m => m.geometry).length || 1, recorded: recordedM2(sheet), bounds: null,
    landKey: null, editing: false, saving: false, grouping: false, picks: new Set(),
    dtGroup: rowGroupId(sheet, title),
    pendingBound: pendingForKeys([title, sheetProjectName(sheet), feature.properties?._adminKey, feature.properties?.name]),
    pendingBoundLoading: false,
    _pendingSig: ''
  };
  paintCard();
  document.dispatchEvent(new CustomEvent('qh-invest-info'));
  const host = targetMap || map;
  const live = (!useInvestGl() && host) ? (layer || findLayer(feature, host)) : null;
  if (geom) selectLayer(live, host, geom);
  else {
    selected = null;
    clearHighlight();
  }
  let bounds = null;
  const pin = !geom ? sheetMapPoint(sheet) : null;
  if (useInvestGl() || !host?.flyToBounds) {
    card.bounds = null;
    if (seq !== openSeq) return;
    paintInvestList({ counts: false });
    requestAnimationFrame(() => {
      if (!card || card.seq !== seq) return;
      document.dispatchEvent(new CustomEvent('qh-invest-info'));
      if (geom) frameGeomGl(geom);
      else if (pin) framePinGl(pin[0], pin[1]);
    });
    return;
  }
  try { bounds = geom ? L.geoJSON(geom).getBounds() : null; } catch { bounds = null; }
  if (!bounds && pin) bounds = L.latLngBounds([L.latLng(pin[1], pin[0])]);
  card.bounds = bounds;
  if (seq !== openSeq) return;
  paintInvestList({ counts: false });
  if (bounds) {
    requestAnimationFrame(() => {
      if (!card || card.seq !== seq) return;
      // Đợi panel gắn xong rồi mới fit (padding không trừ bề rộng thẻ nổi).
      document.dispatchEvent(new CustomEvent('qh-invest-info'));
      frameProject(host, bounds);
    });
  }
}

function investDossierRows(p) {
  const props = viewOf(p);
  const rows = [];
  rows.push(['Nhóm', investGroupLabel(p.dtGroup)]);
  if (!p.hasBoundary) rows.push(['Ranh giới', 'Chưa có ranh']);
  if ((p.members || []).filter(m => m.geometry).length > 1) rows.push(['Quy mô', `${p.members.filter(m => m.geometry).length} mảnh`]);
  rowEntries(props).forEach(([k, v]) => {
    if (/tên dự án|^stt$/i.test(k)) return;
    let value = String(v).replace(/\s+/g, ' ').trim();
    if (/diện tích/i.test(k)) value = listedArea(props.sheet) || value;
    if (value) rows.push([shortLabel(k), value]);
  });
  if (!p.matched) rows.push(['Ghi chú', 'Chưa khớp tên với danh sách sheet 15-DA.']);
  return rows;
}

function scaleOfProject(p) {
  return pickInvestScale({
    groupId: p.dtGroup,
    sheet: p.sheet,
    title: p.title,
    kml: p.feature?.properties?.kml
  });
}

/** Diện tích ha để cộng tổng nhóm; m² / thiếu → null. */
function areaHaOfText(text) {
  const s = String(text || '').trim();
  if (!s || s === '-' || s === '—') return null;
  const m = s.match(/([\d.,]+)\s*ha\b/i);
  if (!m) return null;
  let raw = m[1].replace(/\s/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(raw)) raw = raw.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw)) raw = raw.replace(/,/g, '');
  else raw = raw.replace(',', '.');
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function investBoundIcon(p) {
  const pending = pendingForProject(p);
  if (pending.length) {
    const tip = pending[0].replace ? 'Chờ thay ranh' : 'Chờ duyệt ranh';
    return `<span class="dt-bound-ico is-pending" title="${escapeHtml(tip)}" aria-label="${escapeHtml(tip)}">${ico('clock')}</span>`;
  }
  if (p.hasBoundary) {
    return `<span class="dt-bound-ico is-yes" title="Có ranh giới" aria-label="Có ranh giới">${ico('layers')}</span>`;
  }
  return `<span class="dt-bound-ico is-no" title="Chưa có ranh" aria-label="Chưa có ranh">${ico('pin')}</span>`;
}

function investTableHead(groupId) {
  const spec = investScaleOf(groupId);
  const scaleTh = spec
    ? `<th class="dt-th-scale">${escapeHtml(spec.label)}</th>`
    : '';
  // STT không ghi chữ tiêu đề — chỉ số hàng; ranh = icon trong cột thao tác.
  return `<thead><tr>
    <th class="dt-th-stt" aria-label="STT"></th>
    <th class="dt-th-name">Tên dự án</th>
    <th class="dt-th-area">DT</th>
    ${scaleTh}
    <th class="dt-th-act" aria-label="Ranh và thông tin"></th>
  </tr></thead>`;
}

function investRow(p, n, groupId) {
  const id = projectKey(p);
  const safe = escapeHtml(id);
  const open = investOpen.has(id);
  const area = p.areaText || areaTextOf(p.sheet, p.geom) || '-';
  const scale = scaleOfProject(p);
  const spec = investScaleOf(groupId || p.dtGroup);
  const scaleCell = spec
    ? `<td class="dt-td-scale${scale?.value == null ? ' is-miss' : ''}">${escapeHtml(formatInvestScale(scale))}</td>`
    : '';
  const blob = [p.title, area, formatInvestScale(scale)].filter(Boolean).join(' ');
  return `<tr class="dt-tr${id === investPicked ? ' is-picked' : ''}" data-dt-text="${escapeHtml(blob)}">
      <td class="dt-td-stt">${n}</td>
      <td class="dt-td-name"><button type="button" class="dt-name-btn" data-invest-focus="${safe}" title="${escapeHtml(p.title || '')}">${escapeHtml(p.title || id)}</button></td>
      <td class="dt-td-area${area === '-' ? ' is-miss' : ''}">${escapeHtml(area)}</td>
      ${scaleCell}
      <td class="dt-td-act"><span class="dt-act-row">${investBoundIcon(p)}
        <button type="button" class="project-btn project-expand${open || id === investPicked ? ' open' : ''}" data-invest-expand="${safe}" title="Xem thông tin dự án" aria-label="Thông tin dự án" aria-expanded="${open || id === investPicked}">${ico('info')}</button></span>
      </td>
    </tr>`;
}

function investSumRow(items, groupId) {
  const spec = investScaleOf(groupId);
  let areaSum = 0;
  let areaN = 0;
  let scaleSum = 0;
  let scaleN = 0;
  items.forEach(p => {
    const ha = areaHaOfText(p.areaText || areaTextOf(p.sheet, p.geom));
    if (ha != null) { areaSum += ha; areaN += 1; }
    if (!spec) return;
    const scale = scaleOfProject(p);
    if (scale?.value != null && Number.isFinite(scale.value)) {
      scaleSum += scale.value;
      scaleN += 1;
    }
  });
  const areaText = areaN
    ? `${fmtNum(Math.round(areaSum * 100) / 100)} ha`
    : '—';
  const scaleText = spec
    ? (scaleN
      ? `${Number.isInteger(scaleSum) ? scaleSum : Math.round(scaleSum * 100) / 100} ${spec.unit}`
      : '—')
    : '';
  const note = spec
    ? ` (${scaleN}/${items.length} có số)`
    : ` (${areaN}/${items.length} có DT)`;
  const scaleTd = spec
    ? `<td class="dt-td-scale">${escapeHtml(scaleText)}<small class="dt-sum-note">${escapeHtml(note)}</small></td>`
    : '';
  return `<tr class="dt-tr is-sum">
      <td class="dt-td-stt"></td>
      <td class="dt-td-name"><b>Tổng</b>${spec ? '' : `<small class="dt-sum-note">${escapeHtml(note)}</small>`}</td>
      <td class="dt-td-area">${escapeHtml(areaText)}</td>
      ${scaleTd}
      <td class="dt-td-act"></td>
    </tr>`;
}

function investTableHtml(items, groupId, startN = 1) {
  if (!items.length) return '';
  let n = startN - 1;
  const rows = items.map(p => investRow(p, ++n, groupId)).join('') + investSumRow(items, groupId);
  return `<table class="dt-table">${investTableHead(groupId)}<tbody>${rows}</tbody></table>`;
}

function paintAllList(host) {
  const empty = pack || sheetRows.length
    ? '<div class="project-empty">Chưa có đồ án.</div>'
    : '';
  const all = projectList();
  if (!all.length) {
    host.innerHTML = empty;
    return;
  }
  let n = 0;
  const parts = INVEST_GROUPS.map(g => {
    const items = all
      .filter(p => p.dtGroup === g.id)
      .sort((a, b) => String(a.title).localeCompare(String(b.title), 'vi'));
    if (!items.length) return '';
    const start = n + 1;
    n += items.length;
    return `<div class="pl-group open" data-dt-all-group="${escapeHtml(g.id)}">
      <div class="pl-hrow"><span class="pl-head"><span>${escapeHtml(g.label)}</span><small>${items.length}</small></span></div>
      <div class="pl-body">${investTableHtml(items, g.id, start)}</div>
    </div>`;
  }).filter(Boolean).join('');
  host.innerHTML = parts || empty;
}

function paintInvestList(opts = {}) {
  const onlyTab = opts.tab || '';
  const scroller = $('dtList');
  const y = scroller?.scrollTop || 0;
  const all = projectList();
  if (!onlyTab || onlyTab === INVEST_TAB_ALL) {
    const hostAll = $('investList-all');
    if (hostAll && (!onlyTab || onlyTab === INVEST_TAB_ALL)) paintAllList(hostAll);
  }
  const groups = onlyTab && onlyTab !== INVEST_TAB_ALL
    ? INVEST_GROUPS.filter(g => g.id === onlyTab)
    : INVEST_GROUPS;
  groups.forEach(g => {
    const host = $(`investList-${g.id}`);
    if (!host) return;
    if (onlyTab === INVEST_TAB_ALL) return;
    const items = all
      .filter(p => p.dtGroup === g.id)
      .sort((a, b) => String(a.title).localeCompare(String(b.title), 'vi'));
    host.innerHTML = items.length
      ? investTableHtml(items, g.id, 1)
      : (pack || sheetRows.length
        ? '<div class="project-empty">Chưa có đồ án.</div>'
        : '');
  });
  if (scroller) scroller.scrollTop = y;
  if (opts.counts !== false) refreshHint();
}

/** Gộp nhiều lần đổi tab / tick ẩn hiện thành một lần vẽ lớp trong khung hình kế tiếp. */
function queueInvestDraw() {
  if (investDrawRaf) return;
  investDrawRaf = requestAnimationFrame(() => {
    investDrawRaf = 0;
    if (visible && pack) redrawMaps();
  });
}

/** Pan/zoom: chỉ vẽ lại khi tập ranh trong khung đổi (cull viewport). */
function scheduleInvestForView() {
  if (!visible || !pack) return;
  clearTimeout(investViewTimer);
  investViewTimer = setTimeout(() => {
    investViewTimer = 0;
    if (visible && pack) redrawMaps();
  }, 120);
}

async function ensureInvestList() {
  const hosts = [$(`investList-${INVEST_TAB_ALL}`), ...INVEST_GROUPS.map(g => $(`investList-${g.id}`))];
  hosts.forEach(host => {
    if (host && !pack) host.innerHTML = '<div class="project-empty">Đang tải danh sách.</div>';
  });
  try { await loadPack(); } catch { /* loadPack đã báo */ }
  if (!pack) {
    hosts.forEach(host => {
      if (host) host.innerHTML = '<div class="project-empty">Chưa có đồ án.</div>';
    });
    return;
  }
  // MapLibre: chờ NOXH/thương mại (initApartmentLayer glOnly) để tiêu đề F khớp Leaflet ~346.
  if (useInvestGl() && countApartmentsByKind() < 1) {
    for (let i = 0; i < 40 && countApartmentsByKind() < 1; i += 1) {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  paintInvestList();
  document.dispatchEvent(new CustomEvent('qh:invest-data'));
}

export function listInvestCatalogItems() {
  return projectList().map(p => ({
    id: projectKey(p),
    title: p.title || '',
    sheet: p.sheet || null,
    hasBoundary: !!p.hasBoundary,
    sheetOnly: !!p.sheetOnly,
    matched: !!p.matched,
    areaText: p.areaText || '',
    dtGroup: p.dtGroup || 'khac',
    sector: p.sector || null
  }));
}

/** Bảng danh mục F: nạp pack tĩnh nếu chưa có (không bật lớp bản đồ). */
export async function ensureInvestCatalogLoaded() {
  try { await loadPack(); } catch { /* loadPack đã toast */ }
  return listInvestCatalogItems();
}

/** Mở trục F: bật lớp + nạp sheet/ranh. Gọi từ showAxis/goMag (không chỉ qh:axis-tab). */
export function ensureDauTuAxis() {
  ensureInvestOn();
  void ensureInvestList();
  // Dock dưới overview biểu đồ F (donut + trạng thái ranh) — list không tràn hết chiều cao khi panel dưới thu.
  import('./uiComponents.js').then((m) => {
    try { m.setBottomPanelCollapsed?.(false); } catch { /* */ }
  }).catch(() => {});
}

/**
 * Admin ghi dự án mới (thường từ phác thảo) vào nhóm Đang nghiên cứu.
 * Ghi GCS rồi gắn ranh vào pack cục bộ (không chờ soft-refresh CDN).
 */
export async function createInvestFromSketch({ name, geometry, fields = {} } = {}) {
  if (!isAdmin()) throw new Error('Chỉ quản trị mới ghi được dự án từ phác thảo');
  const key = String(name || '').replace(/\s+/g, ' ').trim();
  if (!key) throw new Error('Cần nhập tên dự án');
  if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) {
    throw new Error('Cần ít nhất một vùng (đa giác hoặc vòng tròn) để làm ranh');
  }
  const packet = { ...fields, 'Tên dự án': key };
  if (!packet['Nguồn']) packet['Nguồn'] = 'Phác thảo';
  const groupId = 'dangnghien';
  await postInvestSave({ key, match: '', fields: packet, groupId, geometry });
  try { await loadPack(); } catch { /* loadPack đã toast; vẫn gắn cục bộ nếu pack có */ }
  // Cho soft-refresh chạy lại sau khi vừa ghi GCS (tránh bản pack cũ che ranh mới).
  softRefreshStarted = false;
  try { await softRefreshInvest(); } catch { /* giữ inject cục bộ */ }
  if (!Array.isArray(sheetRows)) sheetRows = [];
  if (!Array.isArray(pack)) pack = [];
  let row = sheetRows.find(r => r && (r._alias === key || sheetProjectName(r) === key));
  if (!row) {
    row = { ...packet, _alias: key, _groupId: groupId };
    sheetRows.push(row);
  } else {
    Object.keys(row).forEach(k => { if (!String(k).startsWith('_')) delete row[k]; });
    Object.assign(row, packet);
    row._alias = key;
    row._groupId = groupId;
  }
  attachAdminBoundaries(pack, sheetRows, [{ key, match: '', geometry }]);
  rebuildSheetOnly(pack, sheetRows);
  paintInvestList();
  if (visible) redrawMaps();
  document.dispatchEvent(new CustomEvent('qh:invest-data'));
  const feature = pack.find(f => f.properties?._adminKey === key || f.properties?._key === `admin:${key}`);
  const id = feature?.properties?._key || `admin:${key}`;
  await focusInvest(id);
  return { key, groupId, id };
}

export async function focusInvest(id) {
  investOpen.add(id);
  investPicked = id;
  let features;
  try { features = await loadPack(); } catch { return; }
  const p = projectList(features).find(item => projectKey(item) === id);
  paintInvestList();
  if (!p) return;
  // Đang xem «Toàn bộ»: giữ tab; chỉ nhảy nhóm khi đang lọc một nhóm cụ thể.
  if (p.dtGroup && !isAllTab() && p.dtGroup !== activeDtTab()) {
    const sel = $('dtGroupPick');
    if (sel) {
      sel.value = p.dtGroup;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
  const box = $('chk_invest');
  if (box && !box.checked) {
    box.checked = true;
    await setVisible(true);
  } else if (visible) {
    if (!useInvestGl()) redrawMaps();
  } else await setVisible(true);
  const live = (!useInvestGl() && map) ? findLayer(p.feature, map) : null;
  openCard(p.feature, live, map);
}

/**
 * Click ranh / ghim MapLibre → mở thẻ (khớp Leaflet openFromMark).
 * props từ queryRenderedFeatures: ưu tiên _key / groupId / name.
 */
export async function openInvestFromMapHit(props) {
  if (!props || toolBusy()) return false;
  try { await loadPack(); } catch { return false; }
  // axis-invest-circle gắn groupId = dtGroup ngành — không phải khóa dự án.
  const key = String(props._key || '').trim();
  const name = String(props.name || '').replace(/\s+/g, ' ').trim();
  const list = projectList();
  let p = null;
  if (key) {
    p = list.find((item) => projectKey(item) === key
      || item.feature?.properties?._key === key
      || item.feature?.properties?.groupId === key);
  }
  if (!p && name) {
    p = list.find((item) => {
      const t = String(item.title || item.feature?.properties?.name || '').replace(/\s+/g, ' ').trim();
      return t === name;
    });
  }
  if (!p) {
    const f = (pack || []).find((x) => {
      if (key && (x.properties?._key === key || x.properties?.groupId === key)) return true;
      return name && String(x.properties?.name || '').replace(/\s+/g, ' ').trim() === name;
    });
    if (!f) return false;
    if (card?.grouping && f.geometry) { toggleGroupPick(f); return true; }
    openCard(f, null, null);
    return true;
  }
  if (card?.grouping && p.feature?.geometry) {
    toggleGroupPick(p.feature);
    return true;
  }
  await focusInvest(projectKey(p));
  return true;
}

async function setVisible(on) {
  const token = ++drawToken;
  visible = !!on;
  if (useInvestGl()) {
    if (!visible) {
      closeCard();
      clearTimeout(investViewTimer);
      investViewTimer = 0;
      clearHighlightGl();
      return;
    }
    let features;
    try { features = await loadPack(); } catch { return; }
    if (!visible || token !== drawToken || !features) return;
    try { await loadPendingBoundIndex(); } catch { /* pending nét vàng: Leaflet group */ }
    if (!visible || token !== drawToken) return;
    paintInvestList();
    return;
  }
  if (!map) return;
  if (!visible) {
    closeCard();
    clearTimeout(investViewTimer);
    investViewTimer = 0;
    leftGroup?.remove();
    leftGroup = null;
    rightGroup?.remove();
    rightGroup = null;
    if (map) drawSigByMap.delete(map);
    if (planMap) drawSigByMap.delete(planMap);
    clearPendingBoundLayers();
    return;
  }
  const needDraw = !leftGroup;
  let features;
  try { features = await loadPack(); } catch { return; }
  if (!visible || token !== drawToken || !features) return;
  await loadPendingBoundIndex();
  if (!visible || token !== drawToken) return;
  paintInvestList();
  if (!visible || token !== drawToken) return;
  if (needDraw) {
    if (!leftGroup) leftGroup = drawOn(map, features);
    if (planMapLive() && !rightGroup) rightGroup = drawOn(planMap, features);
  } else if (planMapLive() && !rightGroup) {
    rightGroup = drawOn(planMap, features);
  }
  redrawPendingBounds();
}

export function initInvestLayer() {
  if (window.__qhInvestLayerInit) return;
  window.__qhInvestLayerInit = true;
  // MapLibre: app early-return → map=null; vẫn gắn list/card/Escape + soft-refresh.
  if (map) {
    [map, planMap].filter(Boolean).forEach((m) => {
      m.on('moveend zoomend', scheduleInvestForView);
    });
  }
  document.addEventListener('qh-dock-card', (e) => { if (e.detail !== 'invest') closeCard(); });
  document.addEventListener('auth:change', () => {
    if (ready) void flushPending();
    const el = $('investCard');
    if (!el || el.hidden || !card) return;
    if (!isAdmin()) card.grouping = false;
    if (!card.editing || !isAdmin()) paintCard();
    paintPicks();
  });
  document.addEventListener(TOOL_START_EVENT, () => closeCard());
  document.addEventListener(LEVEL_EVENT, (e) => {
    if (inspectLevelSyncing()) return;
    const box = $('investCard')?.querySelector('.invest-plan');
    if (card && box && !box.hidden && isPlanLevel(e.detail?.level)) showTab(e.detail.level, { syncMap: false });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !card) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (card.grouping) { cancelGroup(); return; }
    closeCard();
  });
  onCompareChange(() => {
    if (useInvestGl() || !visible || !ready) return;
    if (!planMapLive()) {
      rightGroup?.remove();
      rightGroup = null;
      return;
    }
    if (planMap && !rightGroup) {
      loadPack().then((features) => {
        if (visible && planMapLive() && !rightGroup) rightGroup = drawOn(planMap, features);
      });
    }
  });
  $('chk_invest')?.addEventListener('change', (e) => setVisible(e.target.checked));
  document.addEventListener('change', (e) => {
    if (!e.target?.dataset?.investPin) return;
    applyInvestPinChange(e.target);
  });
  const listHost = $('dtList');
  listHost?.addEventListener('click', (e) => {
    if (!e.target.closest('.invest-tab-list')) return;
    const expand = e.target.closest('[data-invest-expand]');
    if (expand) {
      e.preventDefault();
      focusInvest(expand.dataset.investExpand);
      return;
    }
    const focus = e.target.closest('[data-invest-focus]');
    if (focus) {
      e.preventDefault();
      focusInvest(focus.dataset.investFocus);
    }
  });
  document.addEventListener('qh:dt-tab', () => {
    ensureInvestOn();
    // Danh sách HTML theo từng pane đã dựng sẵn — đổi nhóm chỉ cần vẽ lại ranh nhóm đang chọn.
    if (!pack) void ensureInvestList();
    else {
      paintInvestList({ counts: false });
      queueInvestDraw();
    }
  });
  document.addEventListener('qh:axis-tab', (e) => {
    if (e.detail?.id === 'dautu') {
      ensureDauTuAxis();
      return;
    }
    // Đang kiểm tra QH (QHCT/QHPK/QHC): giữ thẻ dự án, kéo lại trục F nếu bị kéo sang B.
    const planBox = $('investCard')?.querySelector('.invest-plan');
    if (card && planBox && !planBox.hidden) {
      ensureDauTuPane();
      return;
    }
    // Bảng thông tin chỉ gắn panel F — đổi trục thì đóng (dock dưới F giữ overview biểu đồ).
    if (card) closeCard();
  });
  document.addEventListener('qh:dt-counts', () => paintDtCounts());
  if (document.querySelector('#layerPaneDauTu:not([hidden])')) {
    ensureDauTuAxis();
  } else if ($('chk_invest')?.checked) setVisible(true);
}
