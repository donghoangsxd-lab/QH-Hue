// Cặp so sánh khi chia đôi màn hình. Mặc định khi bật: trái = hiện trạng hệ thống đô thị (QĐ 614),
// phải = quy hoạch hệ thống đô thị (QĐ 756). Droplist lớp mỗi bên gắn vào nhãn tiêu đề nửa màn hình
// (.swipe-label). Có thể đổi sang cấp QH (QHC 1/25.000, QHC 1/10.000, QHPK 1/2.000, QHCT 1/500);
// cấp đang chọn ở một bên bị loại khỏi danh sách bên kia. Đổi cấp không đụng ô lớp ở panel.
// Hai droplist luôn mở ngay khi bật chia đôi (kể cả mặc định trục A) — không khóa is-fixed.
import { isSplitOn, onViewChange, planMap, setSplit } from './planMap.js';
import { LEVELS } from './mapLevel.js';

export const SPLIT_PAIR_EVENT = 'qh:split-pair';

const URBAN_HT_LABEL = 'HIỆN TRẠNG HỆ THỐNG ĐÔ THỊ';
const URBAN_QH_LABEL = 'QUY HOẠCH HỆ THỐNG ĐÔ THỊ';

/** Nhãn droplist nửa màn hình (ngắn hơn droplist panel B cho vừa max-width). */
const SPLIT_LEVEL_LABELS = {
  qh756: 'QH thành phố Huế (756)',
  qhc25: 'QHC đô thị TT-Huế (108)',
  qhc10: 'QHC 1/10.000',
  qhpk: 'Quy hoạch phân khu',
  qhct: 'Quy hoạch chi tiết'
};

export const PAIR_OPTIONS = [
  { id: 'ht', label: URBAN_HT_LABEL, swipe: URBAN_HT_LABEL },
  { id: 'qh', label: URBAN_QH_LABEL, swipe: URBAN_QH_LABEL },
  // `urban` trùng nghĩa cặp ht|qh mặc định — không đưa vào droplist.
  ...LEVELS.filter(l => l.id !== 'urban').map(l => {
    const label = SPLIT_LEVEL_LABELS[l.id] || l.label;
    return { id: l.id, label, swipe: label };
  })
];

const KEY = 'qh_split_pair';
const byId = new Map(PAIR_OPTIONS.map(o => [o.id, o]));
let leftMap = null;

// MapLibre: bản đồ phải là planMapGl (window.__maplibreProto.planMap), không có planMap Leaflet.
function rightMap() {
  if (planMap) return planMap;
  try {
    const p = typeof window !== 'undefined' ? window.__maplibreProto : null;
    return p?.getPlanMapGl?.() || p?.planMap || null;
  } catch { return null; }
}
let sides = { left: 'ht', right: 'qh' };
let wasSplit = false;
const listeners = [];

export const getSplitSides = () => ({ left: sides.left, right: sides.right });
export const pairOption = (id) => byId.get(id) || null;
export const pairLabel = (id) => byId.get(id)?.label || '';

/** true khi đang chia đôi với cặp đô thị HT|QH (mặc định). Không còn khóa droplist theo trục A. */
export function isAdminUrbanSplit() {
  return isSplitOn() && sides.left === 'ht' && sides.right === 'qh';
}

/** true khi chia đôi và ít nhất một bên không còn là cặp hiện trạng | quy hoạch đô thị */
export function isLevelPair() {
  return isSplitOn() && (sides.left !== 'ht' || sides.right !== 'qh');
}

/** Cấp đang giao cho bản đồ m khi đang chia đôi; null nếu không phải hai bản đồ của khung so sánh */
export function sideOf(m) {
  if (!isSplitOn() || !m) return null;
  if (m === rightMap()) return sides.right;
  if (m === leftMap) return sides.left;
  return null;
}

/**
 * Bản đồ phải vẽ cấp id.
 * null = không ép (giữ logic ô lớp). Mảng (có thể rỗng) = chỉ những bản đồ này.
 */
export function mapsForLevel(id) {
  if (!isLevelPair()) return null;
  const out = [];
  const right = rightMap();
  if (sides.left === id && leftMap) out.push(leftMap);
  if (sides.right === id && right) out.push(right);
  return out;
}

export function onSplitPair(fn) { listeners.push(fn); }

function emit() {
  const detail = { left: sides.left, right: sides.right, levelPair: isLevelPair() };
  listeners.forEach(fn => { try { fn(detail); } catch (err) { console.warn('split-pair:', err); } });
  document.dispatchEvent(new CustomEvent(SPLIT_PAIR_EVENT, { detail }));
}

function loadSides() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '');
    if (saved && byId.has(saved.left) && byId.has(saved.right)) sides = { left: saved.left, right: saved.right };
  } catch (e) { /* chưa lưu hoặc trình duyệt chặn */ }
  if (sides.left === sides.right) {
    const next = PAIR_OPTIONS.find(o => o.id !== sides.left);
    if (next) sides = { ...sides, right: next.id };
  }
}

function saveSides() {
  try { localStorage.setItem(KEY, JSON.stringify(sides)); } catch (e) { /* chế độ riêng tư */ }
}

export function setSplitSide(which, id) {
  const other = which === 'left' ? sides.right : sides.left;
  if ((which !== 'left' && which !== 'right') || !byId.has(id) || id === other || sides[which] === id) return;
  sides = { ...sides, [which]: id };
  saveSides();
  paint();
  emit();
}

/** Ép cặp hệ thống đô thị HT | QH (mặc định khi bật chia đôi). */
export function setClassicSplitSides() {
  if (sides.left === 'ht' && sides.right === 'qh') {
    paint();
    return;
  }
  sides = { left: 'ht', right: 'qh' };
  saveSides();
  paint();
  emit();
}

export function refreshSplitPair() {
  paint();
}

function paint() {
  const on = isSplitOn();
  const classic = isAdminUrbanSplit();
  const label = document.getElementById('levelHostQhLabel');
  if (label) label.textContent = 'Cấp quy hoạch';
  document.body.classList.toggle('level-pair', isLevelPair());
  // Giữ class cho CSS đô thị HT|QH; không còn khóa droplist (is-fixed).
  document.body.classList.toggle('admin-urban-split', classic);
  ['left', 'right'].forEach(which => {
    const sel = document.getElementById(which === 'left' ? 'splitSideLeft' : 'splitSideRight');
    if (sel) fillSelect(sel, which);
  });
  const leftPick = document.getElementById('swipePickLeft');
  const rightPick = document.getElementById('swipePickRight');
  // Luôn hiện droplist khi chia đôi — bỏ is-fixed / nhãn cố định khóa tương tác.
  if (leftPick) leftPick.classList.remove('is-fixed');
  if (rightPick) rightPick.classList.remove('is-fixed');
  // Không ghi đè tiêu đề dài — CSS ẩn banner khi compare-on; chỉ giữ pill Đồng tâm/Lệch tâm/Giải thửa/×.
  paintSplitCadastreBtn();
  void on;
}

// Bên kia đang giữ cấp nào thì droplist này không còn mục đó (không so sánh một lớp với chính nó)
function fillSelect(el, which) {
  const other = which === 'left' ? sides.right : sides.left;
  const cur = sides[which];
  el.innerHTML = PAIR_OPTIONS.filter(o => o.id !== other).map(o => `<option value="${o.id}">${o.label}</option>`).join('');
  el.value = cur;
  el.disabled = false;
}

function bindSelect(id, which, label) {
  const el = document.getElementById(id);
  if (!el || el.dataset.bound) return;
  el.dataset.bound = '1';
  el.setAttribute('aria-label', label);
  el.title = label;
  el.addEventListener('change', () => setSplitSide(which, el.value));
  // Không kéo thanh chia đôi khi bấm / mở droplist trên nhãn.
  ['pointerdown', 'mousedown', 'click', 'touchstart'].forEach(type => {
    el.addEventListener(type, (e) => e.stopPropagation());
  });
}

function wireSplitClose() {
  const btn = document.getElementById('btnTitleDismiss');
  if (!btn || btn.dataset.splitCloseBound) return;
  btn.dataset.splitCloseBound = '1';
  btn.addEventListener('click', (e) => {
    if (!isSplitOn()) return;
    e.preventDefault();
    e.stopPropagation();
    setSplit(false);
  }, true);
}

/** Trạng thái nút Giải thửa trên pill — khớp #chk_cadastre (Lớp nền). */
function paintSplitCadastreBtn() {
  const btn = document.getElementById('btnSplitCadastre');
  if (!btn) return;
  const on = !!document.getElementById('chk_cadastre')?.checked;
  btn.classList.toggle('active', on);
  btn.setAttribute('aria-pressed', String(on));
}

/** Bật/tắt giải thửa khi panel Lớp nền bị ẩn (compare-on). */
function wireSplitCadastre() {
  const btn = document.getElementById('btnSplitCadastre');
  if (!btn || btn.dataset.splitCadastreBound) return;
  btn.dataset.splitCadastreBound = '1';
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const chk = document.getElementById('chk_cadastre');
    if (!chk) return;
    chk.checked = !chk.checked;
    chk.dispatchEvent(new Event('change', { bubbles: true }));
    paintSplitCadastreBtn();
  });
  document.getElementById('chk_cadastre')?.addEventListener('change', paintSplitCadastreBtn);
  paintSplitCadastreBtn();
}

/** Esc: nếu đang chọn lô ở một/hai nửa thì bỏ chọn cả hai; không tắt chia đôi. */
function clearSplitLotSelections() {
  let cleared = false;
  try {
    const left = window.__maplibreLots?.api;
    if (left?.getSelection?.()?.length) {
      left.clear?.();
      cleared = true;
    }
  } catch { /* */ }
  try {
    const right = window.__maplibreLotsRight?.api;
    if (right?.getSelection?.()?.length) {
      right.clear?.();
      cleared = true;
    }
  } catch { /* */ }
  return cleared;
}

function wireSplitEsc() {
  if (typeof document === 'undefined' || document.documentElement.dataset.splitEscBound) return;
  document.documentElement.dataset.splitEscBound = '1';
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !isSplitOn()) return;
    if (clearSplitLotSelections()) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
}

export function initSplitPair(map) {
  leftMap = map;
  loadSides();
  bindSelect('splitSideLeft', 'left', 'Lớp bên trái');
  bindSelect('splitSideRight', 'right', 'Lớp bên phải');
  wireSplitClose();
  wireSplitCadastre();
  wireSplitEsc();
  onViewChange(({ split }) => {
    const prev = wasSplit;
    wasSplit = !!split;
    paint();
    if (prev !== wasSplit) emit();
  });
  paint();
  if (isSplitOn()) emit();
}
