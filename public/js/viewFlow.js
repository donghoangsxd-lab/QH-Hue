// Luồng xem theo lớp quy hoạch (mapLevel.js) và địa bàn:
// 1. Mở trang: bản đồ quy hoạch toàn TP, lớp Hệ thống đô thị (ranh 40 phường xã + phân loại đô thị), panel dưới và phải ẩn.
// 2. Đổi lớp ở hàng «Lớp đang xem» trên panel phải: bật lớp đó, tắt 4 lớp kia, vào luồng riêng của lớp. Bấm bản đồ quy hoạch không chọn
//    phường ở mọi lớp; chọn phường ở droplist bảng tổng hợp (panel dưới).
//    - Hệ thống đô thị: bấm ký hiệu, nét ranh hoặc trong ranh một đô thị → chọn đô thị (urbanFocus.js): nổi ranh, tô phạm vi
//      đã có QHC / QHPK / QHCT, bấm vùng đồ án để mở; vùng QHC đô thị TT Huế 2045 → QHC 1/10.000 và mở lô.
//      Bấm nền ngoài mọi đô thị thì bỏ chọn.
//    - QHC 1/25.000: chỉ xem / bấm vùng; bấm bản đồ không đổi địa bàn. Đang xem một địa điểm thì chỉ vùng chức năng, không nét ranh, không phóng ra toàn thành phố.
//    - QHC 1/10.000: mở lô sử dụng đất trung tâm + ranh/tên đồ án QHC khác. Droplist phóng khung nếu còn đồ án ngoài màn hình,
//      không phóng riêng vào trung tâm. Đang tra cứu một địa điểm thì giữ khung. Bấm ngoài vùng lõi tạm thu lô về đường bao;
//      bấm nền ngoài đồ án đang mở thì về tổng quan; bấm lô tra cứu; panel phải lọc QHPK trong vùng lõi;
//      chọn phường lõi giữ lớp, phường ngoài vùng lõi sang QHPK.
//    - QHPK 1/2.000: PMTiles bật thì lô mọi đồ án có tile hiện ngay, bấm lô mở thẻ.
//      Ranh chỉ nét đứt và nhãn; rê/bấm đúng nét mới mở info. Bỏ tick tắt đúng đồ án.
//      ?lotTiles=0 chỉ ranh, tick mới mở lô. trySwitch / tryOpenFlatLotsAt không ăn vùng khi PMTiles bật.
//      Esc / × / bấm ngoài → bỏ info. Quay lại info: bấm tên trong list hoặc đúng nét ranh.
//      Bỏ chọn đồ án (bỏ tick, tắt cả cấp): giữ tâm và mức phóng, không centerOnCity.
//    - QHCT 1/500: mở tab chỉ ranh + tên; tick / bấm ranh·tên mới hiện lô (không tự mở lô theo zoom).
// 3. Mở đồ án (từ danh sách, ranh trên bản đồ hoặc popup): sang lớp QHPK (đồ án QHC mở từ đô thị: QHC 1/10.000; đồ án QHCT:
//    QHCT 1/500), thông tin đồ án thay panel dưới. Thoát về lớp gốc nếu có, giữ nguyên khung nhìn.
// 4. Chọn lại Thành phố Huế: giữ lớp đang xem, tắt các lớp phụ, panel dưới giữ nguyên để xem chỉ tiêu toàn TP.
// Bản đồ hiện trạng (lật sang hoặc nửa trái khi so sánh): bấm nền khi nhìn rộng → chọn phường.
import { state } from './state.js';
import { map, highlightWardBoundary, wardNameAt } from './mapEngine.js';
import { planMap, setSplit, isSplitOn, getViewMode, setViewMode } from './planMap.js';
import { WARD_SELECT_EVENT, selectWardDetail } from './uiComponents.js';
import { closeProjectView, PROJECT_VIEW_EXIT_EVENT } from './projectReview.js';
import { revealWardProjects, clearProjectFocus, exitProjectToBoundary, projectContains, openInspectProjects, stashInspectView, revealLotsCovering, openLotsAtView, trySwitchProjectAt, tryOpenFlatLotsAt, projectHighlightOn, PROJECT_UNFOCUS_EVENT } from './projectLayer.js';
import { LOTS_PROGRESS_EVENT, PROJECT_INFO_EVENT, PLACE_DETAIL_ZOOM } from './projectFiles.js';
import { RIGHT_TAB_EVENT, TOOL_START_EVENT } from './utils.js';
import {
  URBAN_PICK_EVENT, urbanVisionFeature, urbanVisionAt, urbanStatusFeature, urbanStatusAt
} from './urbanAreaLayer.js';
import { focusUrban, clearUrbanFocus, urbanFocusHolds, urbanFocused, initUrbanFocus, FOCUS_CORE_EVENT } from './urbanFocus.js';
import { fitCenter, isCoreWard, setCoreOpen, isCoreOpen, coreContains, setQhcPlaceMode, setPreferPlace, QHC_CORE_EVENT } from './qhc2045Layer.js';
import { isQhcStaticName } from './qhc2045.js';
import { getLevel, setLevel, withLevelLock, levelOrigin, levelScope, LEVEL_EVENT, LEVELS } from './mapLevel.js';
import { planLevelOf, URBAN_FOCUS_EVENT } from './generalPlan.js';
import { browseState } from './facetStore.js';
import { pickUrbanFromMap, clearUrbanMapPick, urbanMapPicked } from './generalPlanUi.js';

const CITY_NAME = 'Thành phố Huế';
// Về toàn TP chỉ tắt lớp phụ; ô tùy chọn con (ranh lô công trình, lô hạ tầng đồ án, đổ bóng) không tự vẽ gì nên giữ.
// Ô của 5 lớp quy hoạch do mapLevel.js quản lý.
const KEEP = new Set(['chk_bound', 'chk_parcel', 'chk_projectInfra', 'chk_hillshade', ...LEVELS.map(l => l.chk)]);
// Bấm bản đồ chọn phường chỉ khi nhìn rộng; phóng gần là đang xem chi tiết, bấm không đổi địa bàn
const WARD_PICK_MAX_ZOOM = 14;
// Hệ thống đô thị: dưới mức này tem công trình, biểu đồ và ranh đồ án không nhận chuột để còn bấm được ranh đô thị
export const URBAN_DETAIL_ZOOM = 13;
// Từ mức này trở lên (hoặc đang chọn phường / đồ án) là đang xem một địa điểm, không phải toàn thành phố
const PLACE_ZOOM = PLACE_DETAIL_ZOOM;
// Tải lô nhanh hơn ngưỡng này thì không hiện thanh tiến độ (tránh nháy)
const PROGRESS_DELAY_MS = 250;
// Ký hiệu đô thị (QĐ 756) mở QHC 1/10.000 khi bật lớp đô thị để so sánh ở lớp khác
const CENTER_URBAN_IDS = new Set(['trung-tam']);

const isCity = (name) => !name || name === CITY_NAME;

function toolBlocksDetailLock() {
  return !!(state.sketchTool || state.adminDrawMode || state.isPickMode || state.activeMeasureType || state.isInspectMode);
}

/** Lớp Hệ thống đô thị đang xem rộng: click chi tiết (tem, lô, giao thông) nhường cho ranh và ký hiệu đô thị.
 *  QH756 là lớp SDĐ mã tỉnh — bấm lô mở thẻ, không khóa theo zoom đô thị. */
function isUrbanBrowseLevel() {
  return getLevel() === 'urban';
}

export function detailClickLocked(m) {
  if (!m || !isUrbanBrowseLevel() || toolBlocksDetailLock()) return false;
  return m.getZoom() < URBAN_DETAIL_ZOOM;
}

function paintDetailLock() {
  [map, planMap].filter(Boolean).forEach(m => {
    m.getContainer()?.classList.toggle('detail-locked', detailClickLocked(m));
  });
  const hint = document.getElementById('urbanLockHint');
  if (!hint) return;
  const shown = [map, planMap].filter(m => m && m.getContainer()?.offsetParent);
  const locked = isUrbanBrowseLevel() && !toolBlocksDetailLock()
    && shown.some(m => m.getZoom() < URBAN_DETAIL_ZOOM);
  hint.textContent = locked ? '(phóng tới mức 13 để bấm công trình)' : '';
}

function setChecked(id, on) {
  const el = document.getElementById(id);
  if (!el || el.checked === on) return;
  el.checked = on;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function showLayersTab() {
  document.dispatchEvent(new CustomEvent(RIGHT_TAB_EVENT, { detail: { tab: 'tabLayers', open: false } }));
  // Không .click() tiêu đề mag — đang đúng trục B sẽ xổ droplist A–F.
  document.dispatchEvent(new CustomEvent('qh:axis-tab', { detail: { id: 'quyhoach', keepCamera: true } }));
}

// ---------- Lớp quy hoạch ----------
function viewingPlace() {
  if (state.focusedProject) return true;
  if (!isCity(state.selectedWard)) return true;
  let shown = getViewMode() === 'QH' && planMap ? planMap : map;
  // MapLibre: map Leaflet = null — đọc zoom từ map GL để vào QHC 1/10.000 khi đang phóng gần vẫn mở lô tại tâm.
  if (!shown && (window.__qhMapEngine === 'maplibre' || document.documentElement.dataset.engine === 'maplibre')) {
    shown = window.__maplibreProto?.map || null;
  }
  return !!shown && shown.getZoom() >= PLACE_ZOOM;
}

function onLevelChange({ level, prev, keepView }) {
  if (!inspectSync) setPreferPlace(false);
  const keepFocus = !!state.focusedProject && planLevelOf(state.focusedProject) === levelScope();
  if (prev === 'qhpk' && level !== 'qhpk' && !keepFocus) {
    closeProjectView();
    clearProjectFocus();
  }
  const ward = isCity(state.selectedWard) ? null : state.selectedWard;
  if (prev !== level && !keepFocus && (level === 'qhpk' || level === 'qhct' || level === 'qhc10')) {
    state.lotProjects.clear();
  }
  // Tab kiểm tra (thửa / vùng đo / ranh dự án F): applyInspectLevel tự hiện lô; không openLotsAtView
  // (shareOpenProject → revealInList bấm trục B, đóng thẻ dự án đang xem).
  // QHPK lazy vẽ lô tile theo tick mặc định. QHCT và ?lotTiles=0 chỉ ranh.
  // Không openLotsAtView (tránh tự chọn một đồ án giữa khung + treo click).
  if (level === 'qhpk') {
    setQhcPlaceMode(false);
    if (!inspectSync && !state.focusedProject) revealWardProjects(ward);
    syncEscHint();
    return;
  }
  if (!inspectSync) revealWardProjects(ward, { show: false });
  const place = (level === 'qhc10' || level === 'qhc25') && viewingPlace();
  setQhcPlaceMode(place);
  if (level === 'qhc10') {
    // Khớp ô «QH sử dụng đất»: vào cấp 1/10.000 luôn mở lô trung tâm, không chỉ hiện ranh 4 tiểu vùng
    setCoreOpen(true);
    if (place && !inspectSync) openLotsAtView('QHC');
  }
  // level === 'qhct': không openLotsAtView — cùng luật QHPK (tick / bấm ranh·tên).
  // keepView (bấm QHC 1/25.000 hoặc 1/10.000): giữ nguyên khung nhìn, không phóng ra toàn thành phố.
  // Địa điểm cụ thể: giữ khung. Bấm đô thị trung tâm (không keepView) vẫn phóng tới vùng trung tâm.
  if (place || level !== 'qhc10' || state.focusedProject || keepView || inspectSync) {
    syncEscHint();
    return;
  }
  if (ward && !isCoreWard(ward)) selectWardDetail(CITY_NAME);
  else if (ward) highlightWardBoundary(ward, { fitView: true });
  else fitCenter();
  syncEscHint();
}

// Bảng thửa / vùng đo / ranh dự án đang tự đổi lớp: sự kiện qh:level không được gọi lại bảng (tránh vòng lặp)
let inspectSync = 0;
export const inspectLevelSyncing = () => inspectSync > 0;

/** Điểm nằm trong hình (thửa, vùng đo, ranh dự án); không có hình thì tâm khung bao */
export function geometryPoint(geom, bounds) {
  if (geom && typeof turf !== 'undefined') {
    try {
      const c = turf.pointOnFeature(turf.feature(geom)).geometry.coordinates;
      if (Number.isFinite(c[0]) && Number.isFinite(c[1])) return L.latLng(c[1], c[0]);
    } catch { /* hình lỗi */ }
  }
  return bounds?.isValid?.() ? bounds.getCenter() : null;
}

const PROJECT_KIND = { qhpk: 'QHPK', qhct: 'QHCT', qhc10: 'QHC' };

/**
 * Tab cấp quy hoạch trên bảng kiểm tra: bật đúng lớp, tắt các lớp quy hoạch khác, giữ khung nhìn.
 * QHPK / QHCT / QHC 1/10.000: lô của mọi đồ án giao vùng; thẻ liệt kê đồ án đúng cấp đó.
 * QHC 1/25.000 vẽ vùng tại khung nhìn, không giữ thẻ đồ án cấp khác.
 * opts.skipProjects: bảng thửa / vùng đo — không mở brief; vẫn hiện lô đồ án giao hình (không dừng ở ranh toàn đồ án).
 */
export function applyInspectLevel(id, latlng, geom, opts = {}) {
  if (!id) return;
  const kind = PROJECT_KIND[id];
  if (kind || id === 'qhc25') stashInspectView();
  // Mở đồ án giao vùng (kể cả cấp kia) không được đổi lớp vừa chọn — droplist và danh sách Quy hoạch giữ đúng tab.
  withLevelLock(() => {
    inspectSync++;
    try {
      setLevel(id, { keepView: true, fromHold: true });
      if (opts.skipProjects) {
        setPreferPlace(id === 'qhc10' || id === 'qhc25');
        clearProjectFocus();
        if (kind && geom) revealLotsCovering(kind, geom);
      } else if (id === 'qhc25') {
        setPreferPlace(true);
        clearProjectFocus();
      } else if (kind) {
        setPreferPlace(id === 'qhc10');
        openInspectProjects(latlng, kind, geom, opts);
      }
    } finally {
      inspectSync--;
    }
  });
}

/** Vào QHC 1/10.000 (bấm ký hiệu đô thị trung tâm, hoặc vùng TTHuế 2045 của đô thị đang chọn: openLots mở lô luôn) */
function enterCore({ openLots = false } = {}) {
  closeProjectView();
  clearProjectFocus();
  if (!isSplitOn() && getViewMode() !== 'QH') setViewMode('QH');
  setLevel('qhc10');
  if (openLots) setCoreOpen(true);
  syncEscHint();
}

// ---------- Hệ thống đô thị ----------
const focusOf = (u) => u && focusUrban({ key: `u:${u.id}`, name: u.name, geometry: u.geometry, city: u.city });

function urbanBrowse() {
  return document.body.classList.contains('dothi-browse') || isUrbanBrowseLevel();
}

function onUrbanPick({ id, side } = {}) {
  // Tab ĐVHC: chỉ chọn xã/phường — bỏ qua ký hiệu đô thị (đã chuyển sang qh:dvhc-at).
  if (document.body.classList.contains('dvhc-browse')) return;
  // Tab Đô thị / lớp Hệ thống đô thị / QH756: chọn đúng đô thị theo ranh, không nhảy QHC 1/10.000.
  if (document.body.classList.contains('dothi-browse') || isUrbanBrowseLevel()) {
    const load = side === 'QH' || document.body.classList.contains('urban-plan-on-base')
      ? urbanVisionFeature(id)
      : urbanStatusFeature(id);
    load.then(u => {
      if (!urbanBrowse() || !u) return;
      // Tab Đô thị: cùng highlight cyan + dòng list như chọn trong panel (paintGeom trên map đang hiện).
      if (document.body.classList.contains('dothi-browse')) pickUrbanFromMap(u);
      else focusOf(u);
    });
    return;
  }
  if (CENTER_URBAN_IDS.has(id)) enterCore();
}

function useVisionUrban(m) {
  return (!!planMap && m === planMap) || document.body.classList.contains('urban-plan-on-base');
}

// Bấm nền ở lớp / tab đô thị: trong đô thị đang chọn thì giữ, đô thị khác thì chọn, ngoài mọi đô thị thì bỏ chọn
async function pickUrbanAt(latlng, m) {
  if (urbanFocusHolds(latlng)) return;
  const u = useVisionUrban(m) ? await urbanVisionAt(latlng) : await urbanStatusAt(latlng);
  if (!urbanBrowse()) return;
  if (document.body.classList.contains('dothi-browse')) {
    if (u) pickUrbanFromMap(u);
    else clearUrbanMapPick();
    return;
  }
  if (u) focusOf(u);
  else clearUrbanFocus();
}

/** Tab Đô thị (trục A): bấm nền chỉ chọn theo ranh đô thị, không chọn xã. */
export async function consumeDothiMapClick(latlng, m) {
  if (!document.body.classList.contains('dothi-browse') || !latlng) return false;
  await pickUrbanAt(latlng, m);
  return true;
}

// ---------- Địa bàn ----------
function enterCity() {
  if (isSplitOn()) setSplit(false);
  if (getViewMode() !== 'QH') setViewMode('QH');
  document.querySelectorAll('#tabLayers input[type="checkbox"][id^="chk_"]').forEach(el => {
    if (!KEEP.has(el.id)) setChecked(el.id, false);
  });
  setChecked('chk_bound', true);
  // Giữ khung: chỉ làm mới lớp phụ / checkbox, không fitCenter khi về TP.
  setLevel(getLevel(), { keepView: true });
}

function enterWard(name) {
  const level = getLevel();
  if (level === 'urban' || (level === 'qhc10' && !isCoreWard(name))) setLevel('qhpk');
  else if (level === 'qhpk') revealWardProjects(name);
  else revealWardProjects(name, { show: false });
  showLayersTab();
}

function onWardSelected(name) {
  clearUrbanFocus();
  closeProjectView();
  clearProjectFocus();
  // Trục A (Hành chính): chọn phường/xã chỉ tô ranh và phóng — không nhảy sang B hay tải QHPK.
  if (browseState().axis === 'hanhchinh') {
    syncEscHint();
    return;
  }
  if (isCity(name)) enterCity();
  else enterWard(name);
  syncEscHint();
}

// ---------- Đồ án ----------
// Mở đồ án ở lớp khác: sang lớp đúng cấp đồ án (QHC → QHC 1/10.000, QHCT → QHCT 1/500, còn lại QHPK 1/2.000), nhớ lớp gốc
// để thoát quay lại. Đồ án cùng cấp lớp đang xem giữ lớp, thu gọn lô TTHuế 2045.
const RETURN_LEVELS = new Set(['qhc10', 'urban']);
const KIND_LEVEL = { QHC: 'qhc10', QHCT: 'qhct' };
function onProjectOpened(e) {
  // Brief lớp tĩnh QHC đô thị (1/25.000 hoặc 1/10.000): cùng đồ án, không đổi cấp bản đồ.
  if (isQhcStaticName(e?.detail)) { syncEscHint(); return; }
  const level = getLevel();
  const kind = planLevelOf(e?.detail);
  if (level === 'qhpk' && kind === 'QHPK') { /* giữ lớp */ }
  else if (levelScope() && kind === levelScope()) setCoreOpen(false);
  else if (KIND_LEVEL[kind]) {
    setLevel(KIND_LEVEL[kind], { origin: level });
    setCoreOpen(false);
  } else setLevel('qhpk', { origin: RETURN_LEVELS.has(level) ? level : null });
  syncEscHint();
}

// Esc / × / bấm ngoài ranh: bỏ mask+brief và bỏ lô đồ án đang xem → chế độ xem ranh ban đầu.
function leaveProject() {
  closeProjectView();
  // Giữ lớp quy hoạch đang bật; chỉ bỏ highlight, thẻ và lọc danh sách.
  exitProjectToBoundary({ keepLayers: true });
  revealWardProjects(isCity(state.selectedWard) ? null : state.selectedWard, { show: false });
  syncEscHint();
  syncProjectClearBtn();
}

// Bấm nền khi đang info: chuyển đồ án lân cận hoặc thoát về chỉ-ranh.
// Lô phẳng: nền tại đồ án chưa mở → tryOpenFlatLotsAt (cộng lô, kể cả lồng trong A); đã mở → click xuống lô.
function leaveScopeFocus(latlng) {
  if (state.focusedProject) {
    // Thử switch trước (đồ án nhỏ nhất tại điểm) — không chờ «ngoài» focused, tránh kẹt khi ranh chồng.
    if (trySwitchProjectAt(latlng)) {
      syncEscHint();
      return;
    }
    if (!projectContains(state.focusedProject, latlng)) leaveProject();
    syncEscHint();
    return;
  }
  if (tryOpenFlatLotsAt(latlng)) {
    syncEscHint();
    return;
  }
  if (isCoreOpen() && !coreContains(latlng)) setCoreOpen(false);
  syncEscHint();
}

/**
 * Trục B / bản đồ QH: switch·thoát info hoặc mở lô phẳng đồ án ngoài — trước qhcClick.
 * Thửa địa chính không bắt chuột trái (chỉ menu chuột phải).
 */
export function consumeProjectInfoMapClick(latlng, m) {
  if (!latlng || !levelScope()) return false;
  const planSide = !!planMap && m === planMap;
  if (browseState().axis !== 'quyhoach' && !planSide) return false;
  if (state.focusedProject) {
    leaveScopeFocus(latlng);
    return true;
  }
  if (state.lotProjects.size && tryOpenFlatLotsAt(latlng)) return true;
  return false;
}

// Thoát thông tin đồ án: về lớp gốc nếu đồ án mở từ lớp khác, hoặc giữ lớp đang xem.
// Mọi lối bỏ chọn (bỏ tick, đóng hồ sơ, Esc, tắt cả cấp) giữ tâm và mức phóng.
// Chọn đồ án vẫn phóng tới ranh (zoomTo). Mở trang vẫn centerOnCity.
// detail.hidden: thoát do bỏ chọn trong danh sách → đóng thông tin, không hiện lại đồ án của phường
function onProjectExit(e) {
  const unchecked = !!e?.detail?.hidden;
  if (unchecked) closeProjectView();
  clearProjectFocus();
  const from = levelOrigin();
  if (from && from !== getLevel()) {
    setLevel(from, { keepView: true });
    return;
  }
  if (levelScope()) {
    revealWardProjects(isCity(state.selectedWard) ? null : state.selectedWard, { show: false });
    syncEscHint();
    return;
  }
  highlightWardBoundary(state.selectedWard, { fitView: false });
  if (!unchecked) revealWardProjects(isCity(state.selectedWard) ? null : state.selectedWard);
  syncEscHint();
}

// ---------- Click bản đồ ----------
/** Phường dưới điểm bấm (khác phường đang chọn, đang nhìn rộng) → tên phường, không thì null */
function wardToPick(latlng, m) {
  if (!m || m.getZoom() > WARD_PICK_MAX_ZOOM) return null;
  const name = latlng ? wardNameAt(latlng.lat, latlng.lng) : null;
  return name && name !== state.selectedWard ? name : null;
}

/**
 * Bấm nền bản đồ (không trúng đối tượng có popup / công cụ đang bật) → tên phường cần chọn, hoặc null.
 * ĐVHC / Đô thị đã xử lý riêng (consumeDvhcMapClick / consumeDothiMapClick).
 * Trục Quy hoạch: chỉ đồ án / lô (qhcClick và lớp lô); nền không chọn phường — có cấp đồ án thì thu gọn focus.
 * Bản đồ hiện trạng (trục khác): chọn phường khi nhìn rộng.
 */
export function wardFromMapClick(latlng, m) {
  if (document.body.classList.contains('dvhc-browse') || document.body.classList.contains('dothi-browse')) {
    return null;
  }
  const planSide = !!planMap && m === planMap;
  if (browseState().axis === 'quyhoach') {
    // Mọi bản đồ đang xem cấp có scope (QHPK/QHCT/QHC): PE ranh tắt → chuyển/thoát qua map click.
    if (levelScope()) leaveScopeFocus(latlng);
    return null;
  }
  if (!planSide) return wardToPick(latlng, m);
  if (levelScope()) leaveScopeFocus(latlng);
  if (isUrbanBrowseLevel()) pickUrbanAt(latlng, m);
  return null;
}

function initProgress() {
  const el = document.createElement('div');
  el.className = 'lots-progress';
  el.hidden = true;
  el.setAttribute('role', 'status');
  el.innerHTML = '<i class="lots-progress-spin"></i><span></span><b class="lots-progress-bar"><i></i></b>';
  document.body.appendChild(el);
  const text = el.querySelector('span');
  const bar = el.querySelector('.lots-progress-bar > i');
  let timer = null;
  document.addEventListener(LOTS_PROGRESS_EVENT, (e) => {
    const { done, total } = e.detail || {};
    if (!total || done >= total) {
      clearTimeout(timer);
      timer = null;
      el.hidden = true;
      return;
    }
    text.textContent = `Đang tải lô quy hoạch: ${done}/${total} đồ án`;
    bar.style.width = `${Math.round(done / total * 100)}%`;
    if (el.hidden && !timer) timer = setTimeout(() => { timer = null; el.hidden = false; }, PROGRESS_DELAY_MS);
  });
}

function escInputBusy() {
  const t = document.activeElement;
  return !!t?.closest?.('input, textarea, select, [contenteditable="true"]');
}

function typingField(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag !== 'INPUT') return false;
  const type = (el.type || 'text').toLowerCase();
  return type !== 'checkbox' && type !== 'radio' && type !== 'button'
    && type !== 'submit' && type !== 'reset' && type !== 'file'
    && type !== 'range' && type !== 'color' && type !== 'image';
}

function isSearchInput(el) {
  if (!el || el.tagName !== 'INPUT') return false;
  if ((el.type || '').toLowerCase() === 'search') return true;
  return el.id === 'layerSearch' || el.id === 'projectSearch' || el.id === 'catalogSearch';
}

function projectCardOpen() {
  const brief = document.getElementById('projectBrief');
  return projectHighlightOn() || !!(brief && !brief.hidden);
}

function escToolBusy() {
  return !!(state.sketchTool || state.adminDrawMode || state.isPickMode || state.activeMeasureType || state.lotShapeEdit);
}

function escBusy() {
  if (escInputBusy() || escToolBusy()) return true;
  return !!document.querySelector('.ov-root:not([hidden]), .circ-root:not([hidden]), #adjViewer, #decisionView:not([hidden]), .cad-card:not([hidden]), .leaflet-popup.dock-card');
}

function isQhcPopup(pop) {
  return !!(pop?.isOpen?.() && pop._map && pop._container?.classList.contains('qhc-popup'));
}

function qhcPopupOpen() {
  return [map, planMap].some(m => isQhcPopup(m?._popup));
}

// Leaflet 1.9 closePopup chỉ gọi popup.close(); popup đã gỡ khỏi bản đồ thì _popup vẫn còn, ESC sau bị kẹt ở nhánh này.
function closeQhcPopup() {
  let closed = false;
  for (const m of [map, planMap]) {
    if (!m) continue;
    const pop = m._popup;
    if (!pop?._container?.classList.contains('qhc-popup')) continue;
    if (isQhcPopup(pop)) {
      pop._map.removeLayer(pop);
      closed = true;
    }
    if (m._popup === pop) m._popup = null;
  }
  return closed;
}

/** Hiện "Bấm ESC để thoát" khi đang chọn đồ án, lõi QHC, phường xã, đô thị hoặc vùng QHC */
function syncEscHint() {
  const hint = document.getElementById('escHint');
  if (!hint) return;
  const on = !!(state.focusedProject || isCoreOpen() || !isCity(state.selectedWard)
    || urbanFocused() || urbanMapPicked() || qhcPopupOpen());
  hint.hidden = !on;
}

// Lớp trong cùng thoát trước: popup vùng QHC → đồ án → lô lõi QHC → đô thị (tab Đô thị) → ranh phường xã
function onEscape(e) {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  // Info đồ án: Esc luôn về danh sách (không bị dock-card / cad-card chặn).
  // Checkbox sau khi bấm tên không nuốt Esc. Ô tìm có chữ thì xóa từ khóa trước.
  if ((state.focusedProject || projectCardOpen()) && !escToolBusy()) {
    const t = document.activeElement;
    if (isSearchInput(t) && (t.value || '').trim()) return;
    if (typingField(t) && !isSearchInput(t)) return;
    e.preventDefault();
    leaveProject();
    return;
  }
  if (escBusy()) return;
  if (closeQhcPopup()) {
    e.preventDefault();
    syncEscHint();
    return;
  }
  if (isCoreOpen()) {
    e.preventDefault();
    setCoreOpen(false);
    syncEscHint();
    return;
  }
  // Tab Đô thị / đang xem phủ QHC·QHPK·QHCT: Esc chỉ bỏ chọn đô thị, giữ tab Đô thị (không nhảy ĐVHC).
  if (urbanFocused() || urbanMapPicked()) {
    e.preventDefault();
    clearUrbanFocus();
    clearUrbanMapPick();
    syncEscHint();
    return;
  }
  if (!isCity(state.selectedWard)) {
    e.preventDefault();
    // Esc bỏ chọn phường/xã: giữ tâm và mức phóng (cùng luật Esc đô thị / bỏ đồ án).
    selectWardDetail(CITY_NAME, { fitView: false });
  }
}

function placeProjectClearBtn() {
  const btn = document.getElementById('btnClearProject');
  const anchor = document.getElementById('btnCollapseRightPanel');
  const mapBox = document.getElementById('mapArea');
  if (!btn || btn.hidden || !anchor || !mapBox) return;
  const root = mapBox.getBoundingClientRect();
  const a = anchor.getBoundingClientRect();
  const tb = document.querySelector('.map-toolbar')?.getBoundingClientRect();
  const w = btn.offsetWidth || 28;
  const h = btn.offsetHeight || 28;
  let left = a.right + 4;
  let top = a.top + (a.height - h) / 2;
  const limit = tb ? tb.left - 6 : root.right - 6;
  // Hết chỗ bên phải nút thu (điện thoại): đặt trên góc panel, không đè droplist tiêu đề hay cột nút.
  if (left + w > limit) {
    const panel = document.getElementById('rightPanel')?.getBoundingClientRect();
    const above = panel ? panel.top - h - 4 : -1;
    if (panel && panel.width > 0 && above >= 4) {
      left = Math.min(panel.right, limit) - w;
      top = above;
    } else left = Math.max(4, limit - w);
  }
  if (document.body.classList.contains('right-collapsed')) {
    const dock = document.getElementById('axisDock')?.getBoundingClientRect();
    if (dock && dock.width > 0) {
      left = dock.right + 4;
      top = dock.top;
    }
  }
  if (left + w > limit) left = Math.max(4, limit - w);
  if (left < 4) left = 4;
  if (top < 4) top = 4;
  btn.style.left = `${Math.round(left - root.left)}px`;
  btn.style.top = `${Math.round(top - root.top)}px`;
}

function syncProjectClearBtn() {
  const btn = document.getElementById('btnClearProject');
  if (!btn) return;
  const on = projectCardOpen();
  btn.hidden = !on;
  if (on) requestAnimationFrame(placeProjectClearBtn);
}

function initProjectClearBtn() {
  const btn = document.getElementById('btnClearProject');
  if (!btn || btn.dataset.bound) return;
  btn.dataset.bound = '1';
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    leaveProject();
  });
  window.addEventListener('resize', () => { if (!btn.hidden) placeProjectClearBtn(); });
  const panel = document.getElementById('rightPanel');
  if (panel && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => { if (!btn.hidden) placeProjectClearBtn(); }).observe(panel);
  }
  document.getElementById('btnCollapseRightPanel')?.addEventListener('click', () => {
    requestAnimationFrame(() => { if (!btn.hidden) placeProjectClearBtn(); });
  });
  document.addEventListener('qh:project-focus-paint', syncProjectClearBtn);
  document.addEventListener(PROJECT_INFO_EVENT, () => requestAnimationFrame(syncProjectClearBtn));
  document.addEventListener(PROJECT_UNFOCUS_EVENT, () => requestAnimationFrame(syncProjectClearBtn));
}

export function initViewFlow() {
  // Idempotent: MapLibre bootAxesUi gọi khi app.js đã return sớm; Leaflet cũng gọi từ app.js.
  if (typeof document !== 'undefined' && document.documentElement.dataset.viewFlowInit) return;
  if (typeof document !== 'undefined') document.documentElement.dataset.viewFlowInit = '1';
  initProjectClearBtn();
  document.addEventListener('keydown', onEscape);
  document.addEventListener(LEVEL_EVENT, (e) => { onLevelChange(e.detail); paintDetailLock(); });
  document.addEventListener(TOOL_START_EVENT, paintDetailLock);
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('.map-toolbar, .tb-chooser')) paintDetailLock();
  });
  [map, planMap].filter(Boolean).forEach(m => m.on('zoomend', paintDetailLock));
  paintDetailLock();
  document.addEventListener(WARD_SELECT_EVENT, (e) => onWardSelected(e.detail));
  document.addEventListener(PROJECT_INFO_EVENT, onProjectOpened);
  document.addEventListener(PROJECT_VIEW_EXIT_EVENT, onProjectExit);
  document.addEventListener(URBAN_PICK_EVENT, (e) => onUrbanPick(e.detail));
  document.addEventListener(URBAN_FOCUS_EVENT, syncEscHint);
  document.addEventListener(FOCUS_CORE_EVENT, () => enterCore({ openLots: true }));
  initUrbanFocus();
  document.addEventListener(QHC_CORE_EVENT, () => {
    if (state.focusedProject) leaveProject();
    syncEscHint();
  });
  [map, planMap].filter(Boolean).forEach(m => m.on('popupopen popupclose', syncEscHint));
  initProgress();
}
