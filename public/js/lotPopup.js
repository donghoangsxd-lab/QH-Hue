// Chuỗi và khung HTML của bảng thông tin lô. Không đụng bản đồ, không gọi mạng.
import { escapeHtml, fmtNum, formatPlanArea, ico, planItems } from './utils.js';
import { planLevelOf } from './generalPlan.js';
import { namesOfProject } from './projectNames.js';
import { landAliasName, landPatternKey, TT16_STYLES } from './tt16Symbols.js';
import { cadLayerName } from './cadLayerNames.js';

function fold(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
}

/** Tên lớp / thuộc tính đọc được như loại đất (tiếng Việt), không phải mã CAD / TT16 / tên file đồ án. */
export function isHumanLandName(text) {
  const own = String(text || '').replace(/\s+/g, ' ').trim();
  if (!own) return false;
  if (/^QH\s*-/i.test(own)) return false;
  if (/^\d+(\.\d+)?$/.test(own)) return false;
  // Mã CAD kiểu DAT_HTXH_CayxanhCC / HT_DAT_O_Nhomnhao
  if (/^[A-Za-z0-9_\- .]+$/.test(own) && (own.includes('_') || /^DAT\b/i.test(own))) return false;
  // Mã TT16 ngắn (O-NO, 1-CV, CC-DV…) — lấy nhãn style ở bước sau, không trả mã thô.
  if (TT16_STYLES[own] || TT16_STYLES[own.toUpperCase()]) return false;
  if (/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+$/.test(own) && !/\s/.test(own) && own.length <= 16) return false;
  return true;
}

const LAND_ATTR_KEYS = [
  'mixLabel', 'chucNang', 'chucnang', 'chucNangSuDungDat',
  'loaiDat', 'loaidat', 'tenLoaiDat', 'tenLoai', 'tenloaidat'
];

/**
 * Tên loại đất hiển thị (popup lô / % thửa / đo diện tích / chép cite) — cùng một nguồn.
 * Thứ tự: (1) thuộc tính loại đất/chức năng trên lô, (2) tên lớp tiếng Việt,
 * (3) bảng mã CAD → tên, (4) alias / nhãn TT16 của ký hiệu lô. Không hiện mã CAD thô.
 */
export function lotTypeLabel(lot) {
  if (!lot) return 'Đất khác';
  for (const key of LAND_ATTR_KEYS) {
    const v = String(lot[key] || '').replace(/\s+/g, ' ').trim();
    if (v && isHumanLandName(v)) return v;
  }
  const layerRaw = String(lot.layer || '');
  const own = layerRaw.split('→')[0].replace(/\s+/g, ' ').trim();
  const name = lot.name || lot.lotCode || '';
  if (isHumanLandName(own)) return own;
  const fromCad = cadLayerName(own) || cadLayerName(layerRaw);
  if (fromCad) return fromCad;
  const alias = landAliasName(layerRaw, name);
  if (alias && isHumanLandName(alias)) return alias;
  const pattern = landPatternKey(layerRaw, name);
  const style = pattern ? TT16_STYLES[pattern] : null;
  if (style && style.label) return style.label;
  const nhom = String(lot.nhom || '').replace(/\s+/g, ' ').trim();
  if (nhom && isHumanLandName(nhom)) return nhom;
  return 'Đất khác';
}

/** Nhóm thống kê riêng — không trộn «Đất khác» khi đồ án ghi đúng đất khác. */
export const PENDING_LAND_STAT_LABEL = 'Chưa xác định loại đất (cần xử lý)';

function foldLandStat(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

/** Đồ án ghi đúng «Đất khác» / «ĐẤT KHÁC» — giữ nhóm Đất khác trong thống kê. */
export function isTrueDatKhacLabel(text) {
  const key = foldLandStat(text);
  return key === 'datkhac';
}

/**
 * Nhãn loại đất cho mọi bảng / pie thống kê (% thửa, đo vùng, thống kê đồ án…).
 * Lô đã có khóa TT16 → lotTypeLabel; «Đất khác» nguồn → Đất khác;
 * còn lại (trống, Chưa xác định, QH-*, [loaidat=…], chờ xác nhận) → PENDING_LAND_STAT_LABEL.
 */
export function landStatLabel(lot) {
  if (!lot) return PENDING_LAND_STAT_LABEL;
  const layerRaw = String(lot.layer || '');
  const own = layerRaw.split('→')[0].replace(/\s+/g, ' ').trim();
  const name = lot.name || lot.lotCode || '';
  for (const key of LAND_ATTR_KEYS) {
    const v = String(lot[key] || '').replace(/\s+/g, ' ').trim();
    if (v && isTrueDatKhacLabel(v)) return 'Đất khác';
  }
  if (isTrueDatKhacLabel(own)) return 'Đất khác';
  const pattern = landPatternKey(layerRaw, name);
  if (pattern && TT16_STYLES[pattern]) return lotTypeLabel(lot);
  return PENDING_LAND_STAT_LABEL;
}

/** Nhãn Chức năng SDĐ trên banner (không kèm ký hiệu lô) — cùng nguồn với thẻ và câu chép. */
export function lotBannerLandUse(lot) {
  return shortLandUse(expandPlanWords(lotTypeLabel(lot)));
}

// QHPK, ĐTM, XD… trong câu chữ. Mã lô (CX14) không khớp các mẫu này.
const ABBREV = [
  ['QHCT', 'quy hoạch chi tiết'],
  ['QHPK', 'quy hoạch phân khu'],
  ['QHC', 'quy hoạch chung'],
  ['ĐTM', 'đô thị mới'],
  ['DTM', 'đô thị mới'],
  ['KĐT', 'khu đô thị'],
  ['KDT', 'khu đô thị'],
  ['KCN', 'khu công nghiệp'],
  ['KDL', 'khu du lịch'],
  ['NOXH', 'nhà ở xã hội'],
  ['PCCC', 'phòng cháy và chữa cháy'],
  ['TTTM', 'trung tâm thương mại'],
  ['TDTT', 'thể dục thể thao'],
  ['THPT', 'trung học phổ thông'],
  ['THCS', 'trung học cơ sở'],
  ['SDĐ', 'sử dụng đất'],
  ['SDD', 'sử dụng đất'],
  ['XD', 'xây dựng'],
  ['QH', 'quy hoạch'],
  ['HT', 'hiện trạng']
];

export function expandPlanWords(value) {
  let s = String(value || '');
  ABBREV.forEach(([from, to]) => {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${from})(?=$|[^\\p{L}\\p{N}])`, 'giu');
    s = s.replace(re, `$1${to}`);
  });
  // TH / MN chỉ khi đứng một mình (không nuốt mã lô TH.1, TH7). PTTH trước TH.
  [['PTTH', 'trung học phổ thông'], ['TH', 'tiểu học'], ['MN', 'mầm non']].forEach(([from, to]) => {
    s = s.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${from}(?=\\s|$)`, 'giu'), `$1${to}`);
  });
  return s.replace(/\s+/g, ' ').trim();
}

function capAfterDash(s) {
  return s.replace(/(^|\s[–—-]\s+)(\p{L})/gu, (m, pre, ch) => pre + ch.toLocaleUpperCase('vi'));
}

/** Tên đồ án viết đủ: QHPK Khu A - ĐTM… → Quy hoạch phân khu Khu A – Đô thị mới… */
export function projectFullName(raw) {
  const source = String(raw || '').trim();
  if (!source) return '';
  const full = namesOfProject({ tenQH: source }).tenDayDu || source;
  // Tiền tố file "QH-QHPK …" thành "Quy hoạch – Quy hoạch phân khu …": bỏ lần lặp.
  const once = expandPlanWords(full).replace(/^quy hoạch\s*[–—-]\s*(?=quy hoạch\b)/i, '');
  return capAfterDash(once);
}

/** Phường Vỹ Dạ → { label: 'Phường', name: 'Vỹ Dạ' } */
export function placeField(ward) {
  const s = String(ward || '').trim();
  const m = s.match(/^(Phường|Xã|Thị trấn)\s+(.+)$/iu);
  if (!m) return { label: 'Địa bàn', name: s };
  const key = fold(m[1]);
  const label = key === 'phuong' ? 'Phường' : key === 'xa' ? 'Xã' : 'Thị trấn';
  return { label, name: m[2].trim() };
}

// Bỏ đuôi " – đồ án #stt" và đoạn sau dấu _ (phụ đề CAD). Nếu đuôi tên trùng đầu loại đất thì cắt đuôi đó.
function dropKindSuffix(head, kind) {
  const words = String(head || '').split(/\s+/).filter(Boolean);
  const kindWords = fold(kind).split(/[^a-z0-9]+/).filter(Boolean);
  if (words.length < 3 || !kindWords.length) return words.join(' ');
  let cut = 0;
  const max = words.length - 2;
  for (let n = 1; n <= max && n <= kindWords.length; n++) {
    const suffix = words.slice(-n).map(fold);
    if (suffix.every((w, i) => w === kindWords[i])) cut = n;
  }
  return words.slice(0, words.length - cut).join(' ');
}

/** Bỏ ngoặc giải thích dài trong nhãn TT16: «Hỗn hợp (đơn vị ở và …)» → «Hỗn hợp». */
export function shortLandUse(label) {
  return String(label || '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Ký hiệu lô Huế ở cuối tên: CX14, CX.CL.1, CXHC-B1, 1-CQ-10, 1-AN, 6-CN-3…
const LOT_CODE_TAIL = /(?:^|[\s_])(\d+-[A-Za-z]{1,8}(?:-\d+)?|\d+-[A-Za-z]+-\d+|[A-Za-z]{1,8}(?:\.[A-Za-z0-9-]+)+|[A-Za-z]{1,8}-[A-Za-z0-9]{1,8}|[A-Za-z]{1,8}(?:\.\d+|\.[A-Za-z]-\d+|-\d+|\d[\w.-]*))$/;

function serialLotIndex(name) {
  const m = String(name || '').match(/#(\d+)\s*$/);
  return m ? m[1] : '';
}

function looksCadGarbage(text) {
  const x = String(text || '').trim();
  if (!x) return true;
  if (x.includes('_')) return true;
  if (/^(HT|QHDD|QHDH|DAT)[\s_-]/i.test(x)) return true;
  return false;
}

/** ten_lo trùng name: chỉ dùng lotCode nếu thật sự là mã, không phải cả câu đồ án. */
function isDistinctLotCode(candidate, name) {
  const c = String(candidate || '').trim();
  const n = String(name || '').trim();
  if (!c || c === n) return false;
  if (c.length > 28) return false;
  if (/[–—]/.test(c) && /#\d+/.test(c)) return false;
  if (/^đất\s+/iu.test(c) && (/\s–\s/.test(c) || /\bQHPK\b|\bQHCT\b|\bQHC\b/i.test(c))) return false;
  if (/\bQHPK\b|\bQHCT\b/i.test(c) && /#\d+/.test(c)) return false;
  return true;
}

function trailingLotCode(text) {
  const raw = String(text || '').trim();
  const t = raw.replace(/\s+–\s+.*#\d+$/, '').trim();
  const m = t.match(LOT_CODE_TAIL);
  if (m) return { code: m[1], index: m.index, text: t };
  if (/^\d{1,4}$/.test(t)) return { code: t, index: 0, text: '' };
  const serial = serialLotIndex(raw);
  const hadSchemeTail = /#\d+\s*$/.test(raw) && t !== raw;
  if (serial && hadSchemeTail && !looksCadGarbage(t)) {
    return { code: serial, index: -1, text: t };
  }
  return { code: '', index: -1, text: t };
}

/** Chỉ ký hiệu lô (CC.B-02, CX14, NC.A-05); không lấy tên mô tả. */
export function lotSymbol(name, lotCode) {
  const nm = String(name || '').trim();
  const lc = String(lotCode || '').trim();
  if (isDistinctLotCode(lc, nm)) return lc;
  return trailingLotCode(nm).code;
}

/** Eyebrow thẻ lô: «Lô đất ký hiệu NC.A-05» (CSS uppercase); thiếu mã thì dùng cấp QH. */
export function lotEyebrowLabel(code, levelFallback = '') {
  const c = String(code || '').trim();
  if (c) return `Lô đất ký hiệu ${c}`;
  return String(levelFallback || '').trim();
}

function landUseCoreKey(s) {
  return fold(String(s || '').trim()).replace(/^dat\s+/, '');
}

function preferDatLandLabel(a, b) {
  const pick = (s) => {
    const x = String(s || '').trim();
    if (/^đất\s+/iu.test(x)) return x;
    const tail = x.replace(/^đất\s+/iu, '').trim() || x;
    return `Đất ${tail.charAt(0).toLocaleLowerCase('vi')}${tail.slice(1)}`;
  };
  if (/^đất\s+/iu.test(b)) return pick(b);
  if (/^đất\s+/iu.test(a)) return pick(a);
  return pick(b || a);
}

/** Nhãn Chức năng SDĐ: loại đất ngắn + ký hiệu (nếu có). */
export function landUseWithSymbol(type, symbol) {
  const t = shortLandUse(type);
  const c = String(symbol || '').trim();
  if (c && (/[–—]/.test(c) || /#\d+/.test(c) || /\bQHPK\b|\bQHCT\b|\bQHC\b/i.test(c)
    || (/^đất\s+/iu.test(c) && c.length > 32))) return t || c;
  if (/^\d{1,6}$/.test(c)) return t || c;
  if (t && c) {
    const tk = landUseCoreKey(t);
    const ck = landUseCoreKey(c);
    if (tk && ck && (tk === ck || tk.includes(ck) || ck.includes(tk))) {
      return preferDatLandLabel(t, c);
    }
    if (!fold(t).includes(fold(c))) return `${t} · ${c}`;
  }
  return t || c;
}

/** Lô QHC: lớp 1/25.000, 1/10.000, hoặc đồ án QHC xã. */
export function isQhcLot(p) {
  if (!p) return false;
  if (p.pickLevel === 'qhc10' || p.pickLevel === 'qhc25') return true;
  if (p.level === 'QHC') return true;
  return planLevelOf(p.file || p.tenQH || '') === 'QHC';
}

/** Tooltip lô quy hoạch đang chọn: 2 dòng nowrap. QHC ghi ha; QHPK, QHCT và thửa giữ m². */
export function planningLotTipHtml(p) {
  const raw = p?.mixLabel || p?.name || p?.layer || '';
  const label = shortLandUse(raw) || raw || 'Lô đất';
  const lotCode = String(p?.lotCode || '').trim();
  const typeCode = String(p?.mixId || '').trim();
  const code = lotCode || (typeCode && typeCode !== label && typeCode !== raw ? typeCode : '');
  const line1 = landUseWithSymbol(label, code) || label;
  const shown = formatPlanArea(p?.area, isQhcLot(p));
  const line2 = shown ? `Diện tích ${shown}` : '';
  if (!line1 && !line2) return '';
  return `<div class="cad-tip-lines"><span class="cad-tip-l1">${escapeHtml(line1)}</span>${line2 ? `<span class="cad-tip-l2">${escapeHtml(line2)}</span>` : ''}</div>`;
}

/**
 * Tiêu đề lô hạ tầng / chọn nhiều: loại đất ngắn + mã. kind là dòng cam (cấp công trình) để bỏ cụm trùng.
 * Thẻ lô QHPK/QHCT: ký hiệu lên lp-eyebrow và gộp vào Chức năng SDĐ; không dùng hàm này làm tiêu đề.
 */
export function lotHeading(name, lotCode, kind) {
  let code = String(lotCode || '').trim();
  let t = String(name || '').replace(/\s+–\s+.*#\d+$/, '').trim();
  if (code && t.toLowerCase().endsWith(code.toLowerCase())) t = t.slice(0, -code.length).trim();
  else if (!code) {
    const hit = trailingLotCode(t);
    if (hit.code) {
      code = hit.code;
      t = hit.text.slice(0, hit.index).trim();
    }
  }
  const kindShort = shortLandUse(String(kind || '').split(/[—(]/)[0]);
  // Layer CAD QHDD_DAT_… / DAT_HTXH_…: không lấy chuỗi mã làm tiêu đề — dùng loại đất.
  t = t.replace(/^(HT|QHDD|QHDH|QH)[\s_.-]+/i, '').trim();
  if (/^DAT[\s_.-]/i.test(t) || /^[A-Z0-9]+(_[A-Z0-9]+)+$/i.test(t)) {
    t = kindShort || '';
  } else {
    const under = t.indexOf('_');
    if (under > 0) t = t.slice(0, under).trim();
    t = expandPlanWords(t.replace(/_/g, ' '));
    t = dropKindSuffix(t, kind);
    t = shortLandUse(t).replace(/[\s,;:–—-]+$/g, '').trim();
    // Còn dài (>42 ký tự): ưu tiên loại đất ngắn + mã.
    if (t.length > 42) t = (kindShort && kindShort.length <= 28) ? kindShort : '';
  }
  if (code && t && !fold(t).includes(fold(code))) t = `${t} ${code}`;
  else if (code && !t) t = code;
  return t;
}

export function limitItems(plan) {
  return planItems(plan).map(s => ({
    label: s.label,
    text: String(s.text || '').replace(/^≤(?=\S)/, '≤ ')
  }));
}

export function limitsHtml(plan) {
  const items = limitItems(plan);
  if (!items.length) return '';
  return `<div class="lp-limits">${items.map(s => `<span class="lp-limit"><span class="lp-limit-k">${escapeHtml(s.label)}</span> <b>${escapeHtml(s.text)}</b></span>`).join('')}</div>`;
}

/** Giá trị chỉ tiêu theo icon planItems (floors/coverage/layers); trống → «—». */
function planMetricText(plan, icon) {
  const raw = planItems(plan).find(s => s.icon === icon);
  if (!raw) return '—';
  return String(raw.text || '').replace(/^≤(?=\S)/, '≤ ');
}

/** Lưới ô chỉ tiêu tùy chỉnh: [{ tone, icon, label, value }]. */
export function metricCellsHtml(cells) {
  const list = Array.isArray(cells) ? cells : [];
  if (!list.length) return '';
  return `<div class="lp-metrics" role="list">${list.map(c => `
    <div class="lp-metric lp-metric-${escapeHtml(c.tone || 'area')}" role="listitem">
      <span class="lp-metric-ico" aria-hidden="true">${ico(c.icon || 'ruler')}</span>
      <span class="lp-metric-body"><small>${escapeHtml(c.label || '')}</small><b>${escapeHtml(c.value || '—')}</b></span>
    </div>`).join('')}</div>`;
}

/**
 * Lưới chỉ tiêu lô.
 * Mặc định 2×2: diện tích + mật độ + tầng cao + hệ số (thiếu số → «—»).
 * opts.areaOnly: chỉ diện tích (QH756 — không có mật độ / tầng / hệ số).
 */
export function metricGridHtml(areaText, plan, opts = {}) {
  if (opts.areaOnly) {
    return metricCellsHtml([
      { tone: 'area', icon: 'ruler', label: 'Diện tích', value: areaText || '—' }
    ]);
  }
  return metricCellsHtml([
    { tone: 'area', icon: 'ruler', label: 'Diện tích', value: areaText || '—' },
    { tone: 'cover', icon: 'coverage', label: 'Mật độ XD', value: planMetricText(plan, 'coverage') },
    { tone: 'floors', icon: 'floors', label: 'Chiều cao tối đa', value: planMetricText(plan, 'floors') },
    { tone: 'far', icon: 'layers', label: 'Hệ số sử dụng', value: planMetricText(plan, 'layers') }
  ]);
}

/**
 * Dải chức năng sử dụng đất dưới lưới chỉ tiêu.
 * swatchHtml (ô hatch TT16 / màu vùng) đặt cuối hàng khi có.
 * opts.label: nhãn nhỏ (QH756 dùng «Loại đất»).
 */
export function landUseBannerHtml(type, swatchHtml = '', opts = {}) {
  const label = shortLandUse(type);
  if (!label) return '';
  const caption = String(opts.label || 'Chức năng SDĐ').trim() || 'Chức năng SDĐ';
  const sw = String(swatchHtml || '').trim()
    ? `<span class="lp-landuse-swatch" aria-hidden="true">${swatchHtml}</span>`
    : '';
  return `<div class="lp-landuse">
    <span class="lp-landuse-ico" aria-hidden="true">${ico('home')}</span>
    <span class="lp-landuse-text"><small>${escapeHtml(caption)}</small><b title="${escapeHtml(String(type || '').trim())}">${escapeHtml(label)}</b></span>
    ${sw}
  </div>`;
}

/** Tab Chỉ tiêu / Quy định: gắn quy chế, quyết định sau. */
export function landCardTabsHtml(active = 'chi-tieu') {
  const on = (id) => (active === id ? ' is-on' : '');
  return `<div class="lp-tabs" role="tablist">
    <button type="button" class="lp-tab${on('chi-tieu')}" role="tab" data-lp-tab="chi-tieu" aria-selected="${active === 'chi-tieu' ? 'true' : 'false'}">Chỉ tiêu</button>
    <button type="button" class="lp-tab${on('quy-dinh')}" role="tab" data-lp-tab="quy-dinh" aria-selected="${active === 'quy-dinh' ? 'true' : 'false'}">Quy định</button>
  </div>`;
}

/** Nội dung tab Quy định: nút hồ sơ đã gắn; chưa có thì một dòng trống ngắn. */
export function regulationsPaneHtml(entry) {
  const btns = dossierButtons(entry);
  const rows = btns.map(b => {
    const icon = DOSSIER_ICON[b.key] || 'file';
    // Không gắn class lp-dossier (ô icon 22px) — chỉ data-dossier để bind click.
    return `<button type="button" class="lp-reg-btn" data-dossier="${b.key}">
      <span class="lp-reg-ico">${ico(icon)}</span>
      <span class="lp-reg-label">${escapeHtml(b.label)}</span>
      <span class="lp-reg-go" aria-hidden="true">→</span>
    </button>`;
  }).join('');
  if (rows) return `<div class="lp-regs">${rows}</div>`;
  return `<div class="lp-regs"><p class="lp-reg-empty">Chưa gắn quy định quản lý / quy chế kiến trúc.</p></div>`;
}

/**
 * Gom diện tích theo loại đất khi chọn nhiều lô.
 * rows: [{ id, label, areaM2, color? }]
 * → { count, totalM2, types: [{ id, label, areaM2, color, count, pct }] } (pct 0–100, xếp diện tích giảm).
 */
export function summarizeLotAreas(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const by = new Map();
  let totalM2 = 0;
  list.forEach(r => {
    const area = Math.max(0, Number(r?.areaM2) || 0);
    totalM2 += area;
    const id = String(r?.id || r?.label || 'other');
    const label = String(r?.label || id).trim() || 'Đất khác';
    let g = by.get(id);
    if (!g) {
      g = { id, label, areaM2: 0, color: r?.color || '#94a3b8', count: 0 };
      by.set(id, g);
    }
    g.areaM2 += area;
    g.count += 1;
    if (r?.color) g.color = r.color;
    if (label && label !== id) g.label = label;
  });
  const types = [...by.values()]
    .sort((a, b) => b.areaM2 - a.areaM2 || a.label.localeCompare(b.label, 'vi'))
    .map(g => ({
      ...g,
      pct: totalM2 > 0 ? (g.areaM2 / totalM2) * 100 : 0
    }));
  return { count: list.length, totalM2, types };
}

function fmtAreaM2(m2) {
  const n = Math.max(0, Number(m2) || 0);
  if (n >= 10000) return `${fmtNum(n / 10000)} ha`;
  if (n >= 1) return `${fmtNum(Math.round(n))} m²`;
  return '—';
}

function fmtPct(pct) {
  const n = Number(pct) || 0;
  if (n >= 10) return `${fmtNum(Math.round(n))}%`;
  if (n >= 1) return `${fmtNum(Math.round(n * 10) / 10)}%`;
  if (n > 0) return '< 1%';
  return '0%';
}

/** Thẻ panel khi chọn nhiều lô cùng cấp (Shift): tổng diện tích + tỷ lệ từng loại đất. */
export function multiLandCardHtml(summary, { hint, eyebrow, areaQhc = false } = {}) {
  const s = summary || { count: 0, totalM2: 0, types: [] };
  const n = s.count || 0;
  const types = Array.isArray(s.types) ? s.types : [];
  const top = types[0]?.label || '—';
  const topShort = top.length > 28 ? `${top.slice(0, 26)}…` : top;
  const areaOf = (m2) => (areaQhc ? (formatPlanArea(m2, true) || '—') : fmtAreaM2(m2));
  const mix = types.map(t => {
    const w = Math.max(0, Math.min(100, t.pct || 0));
    return `<div class="lp-mix-row" title="${escapeHtml(t.label)}: ${escapeHtml(areaOf(t.areaM2))} (${escapeHtml(fmtPct(t.pct))}) · ${t.count} lô">
      <i class="lp-swatch lp-mix-swatch" style="background:${escapeHtml(t.color || '#94a3b8')}"></i>
      <span class="lp-mix-name">${escapeHtml(t.label)}</span>
      <span class="lp-mix-bar" aria-hidden="true"><i style="width:${w.toFixed(1)}%;background:${escapeHtml(t.color || '#94a3b8')}"></i></span>
      <b class="lp-mix-pct">${escapeHtml(fmtPct(t.pct))}</b>
      <span class="lp-mix-area">${escapeHtml(areaOf(t.areaM2))}</span>
    </div>`;
  }).join('');
  const tip = hint || 'Giữ Shift và bấm lô cùng cấp để thêm hoặc bỏ chọn.';
  const eye = eyebrow || `Đã chọn ${n} lô`;
  return `<div class="pp land-popup land-popup-card land-popup-multi">
    <div class="pp-title lp-head">
      <div class="lp-head-main">
        <div class="lp-eyebrow">
          <span class="lp-eyebrow-label">${escapeHtml(eye)}</span>
        </div>
        <div class="lp-title-row"><span class="lp-title">Tổng hợp sử dụng đất</span></div>
      </div>
    </div>
    <div class="lp-pane is-on" data-lp-pane="chi-tieu" role="tabpanel">
      ${metricCellsHtml([
        { tone: 'area', icon: 'ruler', label: 'Tổng diện tích', value: areaOf(s.totalM2) },
        { tone: 'cover', icon: 'layers', label: 'Số lô', value: String(n) },
        { tone: 'floors', icon: 'home', label: 'Loại đất', value: String(types.length) },
        { tone: 'far', icon: 'coverage', label: 'Loại lớn nhất', value: topShort }
      ])}
      <div class="lp-mix" role="list">${mix || '<p class="lp-reg-empty">Chưa có loại đất.</p>'}</div>
      <p class="lp-mix-hint">${escapeHtml(tip)}</p>
    </div>
  </div>`;
}

/** Gắn chuyển tab Chỉ tiêu / Quy định trên thẻ lô. */
export function bindLandCardTabs(root) {
  const el = root?.querySelector?.('.land-popup') || root;
  if (!el?.querySelector) return;
  const tabs = el.querySelectorAll('[data-lp-tab]');
  const panes = el.querySelectorAll('[data-lp-pane]');
  if (!tabs.length || !panes.length) return;
  tabs.forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = btn.getAttribute('data-lp-tab');
      tabs.forEach(t => {
        const on = t === btn;
        t.classList.toggle('is-on', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      panes.forEach(p => {
        const show = p.getAttribute('data-lp-pane') === id;
        p.hidden = !show;
        p.classList.toggle('is-on', show);
      });
    });
  });
}

/** Hồ sơ đã gắn: quy chế (role quy-dinh), rồi quyết định phê duyệt. Chưa có file thì mảng rỗng. */
export function dossierButtons(entry) {
  if (!entry) return [];
  const out = [];
  const docs = Array.isArray(entry.docs) ? entry.docs : [];
  const reg = docs.find(d => d && d.role === 'quy-dinh' && d.id && (d.slug || d.url || entry.slug));
  if (reg) out.push({ key: 'quy-dinh', label: 'Quy chế' });
  const dec = entry.decision;
  if (dec && (dec.slug || dec.url)) out.push({ key: 'phe-duyet', label: 'Quyết định' });
  return out;
}

const DOSSIER_ICON = { 'quy-dinh': 'book', 'phe-duyet': 'file' };

export function projectValueHtml(rawName, entry) {
  const name = projectFullName(rawName);
  if (!name) return '';
  const btns = dossierButtons(entry).map(b => {
    const icon = DOSSIER_ICON[b.key] || 'file';
    const label = escapeHtml(b.label);
    return `<button type="button" class="lp-dossier" data-dossier="${b.key}" title="${label}" aria-label="${label}">${ico(icon)}</button>`;
  }).join('');
  return `<span class="lp-project-name" title="${escapeHtml(name)}">${escapeHtml(name)}</span>${btns}`;
}

export function pointToken(scenario, id) {
  return `p:${scenario === 'QH' ? 'QH' : 'HT'}:${encodeURIComponent(String(id || ''))}`;
}

export function landToken(phase, file, id) {
  return `d:${phase === 'HT' ? 'HT' : 'QH'}:${encodeURIComponent(String(file || ''))}:${encodeURIComponent(String(id || ''))}`;
}

export function parseLotToken(token) {
  const s = String(token || '');
  if (s.startsWith('p:')) {
    const rest = s.slice(2);
    const i = rest.indexOf(':');
    if (i < 1) return null;
    const id = decodeURIComponent(rest.slice(i + 1));
    if (!id) return null;
    return { type: 'point', scenario: rest.slice(0, i) === 'QH' ? 'QH' : 'HT', id };
  }
  if (s.startsWith('d:')) {
    const parts = s.slice(2).split(':');
    if (parts.length < 3) return null;
    const id = decodeURIComponent(parts.slice(2).join(':'));
    if (!id) return null;
    return { type: 'land', phase: parts[0] === 'HT' ? 'HT' : 'QH', file: decodeURIComponent(parts[1]), id };
  }
  return null;
}
