// Thu thập / lọc / CSV cho bảng danh mục đồ án (B) và dự án đầu tư (F).
import { namesOfProject } from './projectNames.js';
import { isSupersededScheme } from './supersededSchemes.js';
import { planLevelOf } from './generalPlan.js';
import { INVEST_GROUPS, investGroupLabel, pickInvestScale, formatInvestScale } from './investClassify.js';
import {
  matchSoTayToCatalog, classifyPlanStatus, missingLabel, STATUS
} from './soTayMatch.js';
import { WARD_NAMES } from './facetStore.js';
import { bareName } from './urbanStatus.js';

/** Đếm lớp bản đồ đang có trên entry catalog (ranh + lô + nets) — không tải file, an toàn cho test Node. */
export function layerCountOfCatalogProject(p) {
  const { ht, qh } = phaseLayerCountsOfCatalogProject(p);
  return ht + qh;
}

/** Số lớp HT / QH đang có trên entry (nets theo tiền tố + ranh/lô QH). */
export function phaseLayerCountsOfCatalogProject(p) {
  let ht = 0;
  let qh = 0;
  if (!p) return { ht, qh };
  if (p.boundary) qh += 1;
  // Catalog không tách phase lô → lands/infra tính vào QH (lớp sử dụng đất quy hoạch).
  if (Number(p.lands) > 0 || Number(p.infra) > 0) qh += 1;
  // Đồ án linked (gisHue tĩnh: QHC xã, QHPK Khu E 2026…) có lớp lô hiện trạng riêng.
  if (p.linkedLots && p.linkedLots['hien-trang']) ht += 1;
  const nets = p.nets && typeof p.nets === 'object' ? p.nets : {};
  for (const [key, v] of Object.entries(nets)) {
    if (!(Number(v) > 0)) continue;
    if (String(key).startsWith('ht-')) ht += 1;
    else if (String(key).startsWith('qh-')) qh += 1;
  }
  return { ht, qh };
}

export function formatPhaseLayerLabel(ht, qh) {
  const part = (n) => (Number(n) > 0 ? String(Number(n)).padStart(2, '0') : '--');
  return `${part(ht)}/${part(qh)}`;
}

/** Trạng thái hồ sơ PDF: QĐ / TM / QL (thiếu → --). */
export function docsStatusOfCatalogProject(p) {
  const docs = Array.isArray(p?.docs) ? p.docs : [];
  const hasQd = !!(p?.decision && (p.decision.slug || p.decision.url || p.decision.name));
  const hasTm = docs.some((d) => d && d.role === 'thuyet-minh' && d.id);
  const hasQl = docs.some((d) => d && d.role === 'quy-dinh' && d.id);
  const parts = [hasQd ? 'QĐ' : '--', hasTm ? 'TM' : '--', hasQl ? 'QL' : '--'];
  return {
    qd: hasQd,
    tm: hasTm,
    ql: hasQl,
    label: parts.join('/'),
    score: (hasQd ? 1 : 0) + (hasTm ? 1 : 0) + (hasQl ? 1 : 0)
  };
}

/**
 * Đếm hồ sơ trên các dòng bảng danh mục quy hoạch (cùng cờ docsQd/docsQl/docsTm của cột Văn bản).
 * Mặc định chỉ đồ án còn hiệu lực — đúng chế độ xem mặc định của bảng.
 */
export function countPlanDocs(rows, { activeOnly = true } = {}) {
  const list = (Array.isArray(rows) ? rows : []).filter((r) => r && (!activeOnly || r.hieuLuc !== false));
  let qd = 0; let ql = 0; let tm = 0;
  for (const r of list) {
    if (r.docsQd) qd += 1;
    if (r.docsQl) ql += 1;
    if (r.docsTm) tm += 1;
  }
  return { total: list.length, qd, ql, tm };
}

/**
 * Đếm file PDF hồ sơ (Quyết định / Quy định quản lý / Thuyết minh) đang chờ admin duyệt,
 * trên danh mục đồ án đã nạp (getProjectIndex gắn proposal cho hồ sơ chờ duyệt).
 * Mỗi đồ án có proposal: 1 file Quyết định + mỗi loại trong proposal.docs.
 * catalog không phải mảng → null (không đếm được).
 */
export function countPendingDecisionFiles(catalog) {
  if (!Array.isArray(catalog)) return null;
  let n = 0;
  for (const p of catalog) {
    const pr = p && p.proposal;
    if (!pr || typeof pr !== 'object' || !pr.at) continue;
    n += 1;
    const docs = pr.docs && typeof pr.docs === 'object' ? pr.docs : {};
    for (const role of ['quy-dinh', 'thuyet-minh']) if (docs[role]) n += 1;
  }
  return n;
}

const DOSSIER_FILE_KEY = { 'phe-duyet': 'qd', 'quy-dinh': 'ql', 'thuyet-minh': 'tm' };

function addDossierDoc(out, doc) {
  const key = doc && DOSSIER_FILE_KEY[doc.role];
  if (!key || !doc.id || !doc.at) return;
  out[key] += 1;
}

/** Số file hồ sơ trên danh mục đồ án: quyết định phê duyệt (kể cả link) + từng văn bản kèm. */
export function countDossierFiles(projects) {
  const out = { qd: 0, ql: 0, tm: 0 };
  for (const p of projects || []) {
    const dec = p && p.decision;
    if (dec && dec.at && (dec.slug || dec.url || dec.name)) out.qd += 1;
    const docs = Array.isArray(p && p.docs) ? p.docs : [];
    for (const doc of docs) addDossierDoc(out, doc);
  }
  return out;
}

/**
 * Đếm file trong projects/decisions.json.
 * Mỗi id trong bundledLayerIds là một file QĐ lớp (bản gắn sẵn, hoặc PDF store thay bản đó — vẫn một file).
 * QĐ lop: khác các id đó chỉ tính khi kind pdf.
 */
export function countDecisionStore(data, bundledLayerIds = []) {
  const items = data && data.items && typeof data.items === 'object' ? data.items : null;
  if (!items) return null;
  const out = { qd: 0, ql: 0, tm: 0 };
  const bundled = new Set(bundledLayerIds);
  for (const [key, item] of Object.entries(items)) {
    if (!item || typeof item !== 'object') continue;
    const layerId = key.startsWith('lop:') ? key.slice(4) : '';
    if (!layerId && item.at && (item.slug || item.url || item.name)) out.qd += 1;
    else if (layerId && item.at && item.kind === 'pdf' && !bundled.has(layerId)) out.qd += 1;
    const docs = Array.isArray(item.docs) ? item.docs : [];
    for (const doc of docs) addDossierDoc(out, doc);
  }
  out.qd += bundled.size;
  return out;
}

export const CATALOG_HEADERS_PLAN = [
  'STT', 'Mã', 'Tên quy hoạch', 'Cấp độ', 'Phường / xã', 'Quyết định', 'Ngày ban hành', 'Cấp phê duyệt',
  'Diện tích (ha)', 'Dân số', 'Văn bản', 'Dữ liệu'
];
export const CATALOG_HEADERS_INVEST = ['STT', 'Tên dự án', 'Phường / xã', 'Diện tích', 'Chỉ tiêu', 'Ranh giới', 'Ghi chú'];
export const INVEST_TABLE_COLS = CATALOG_HEADERS_INVEST.length;
export const CATALOG_HEADERS = CATALOG_HEADERS_PLAN;
/** Cột bảng plan gồm thêm cột hành động «+» cuối hàng (không xuất CSV). */
export const PLAN_TABLE_COLS = CATALOG_HEADERS_PLAN.length + 1;

/** Khóa sắp xếp cột bảng plan (không gồm STT / cột +). area·danSo·vanBan·duLieu: lớn → nhỏ. */
export const PLAN_SORT_COLUMNS = [
  { key: 'ma', label: 'Mã' },
  { key: 'name', label: 'Tên quy hoạch' },
  { key: 'level', label: 'Cấp độ' },
  { key: 'ward', label: 'Phường / xã' },
  { key: 'quyetDinh', label: 'Quyết định' },
  { key: 'ngay', label: 'Ngày ban hành' },
  { key: 'coQuan', label: 'Cấp phê duyệt' },
  { key: 'area', label: 'Diện tích', desc: true },
  { key: 'danSo', label: 'Dân số', desc: true },
  { key: 'vanBan', label: 'Văn bản', desc: true },
  { key: 'duLieu', label: 'Dữ liệu', desc: true }
];
const PLAN_SORT_DESC = new Set(PLAN_SORT_COLUMNS.filter((c) => c.desc).map((c) => c.key));

export { STATUS };

export const LEVEL_SCALE = {
  QHC: 'QHC 1/10.000',
  QHPK: 'QHPK 1/2.000',
  QHCT: 'QHCT 1/500'
};

const LEVEL_KEYS = ['QHC', 'QHPK', 'QHCT'];
const LEVEL_RANK = { QHC: 0, QHPK: 1, QHCT: 2 };
const LEVEL_GROUP_LABEL = {
  QHC: 'A. QHC',
  QHPK: 'B. QHPK',
  QHCT: 'C. QHCT'
};

export function levelLabelOf(level) {
  const id = String(level || '').toUpperCase();
  return LEVEL_SCALE[id] || String(level || '').trim() || '—';
}

/** Năm phê duyệt từ cột ngày sổ tay (dd/mm/yyyy). */
export function planYearOf(ngay) {
  const raw = String(ngay || '').trim();
  const m = raw.match(/(\d{1,2})\/(\d{1,2})\/(19\d{2}|20\d{2})/);
  if (!m) return null;
  const y = Number(m[3]);
  return (y >= 1990 && y <= 2035) ? y : null;
}

function levelRank(level) {
  return Object.prototype.hasOwnProperty.call(LEVEL_RANK, level) ? LEVEL_RANK[level] : 9;
}

export function parsePlanDateMs(ngay) {
  const m = String(ngay || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
}

/** Ô lọc: YYYY-MM-DD, dd/mm/yyyy, hoặc năm (đầu năm / cuối năm tùy phía). */
export function parseCatalogDateBound(raw, edge = 'from') {
  const s = String(raw || '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  m = s.match(/^(19\d{2}|20\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  return edge === 'to' ? Date.UTC(y, 11, 31) : Date.UTC(y, 0, 1);
}

/** Khoảng ngày phê duyệt; rỗng = không giới hạn. Năm đơn được hiểu là cả năm đó. */
export function dateRangeOf(dateFrom, dateTo) {
  return {
    from: parseCatalogDateBound(dateFrom, 'from'),
    to: parseCatalogDateBound(dateTo, 'to')
  };
}

export function catalogDateInputValue(raw, edge = 'from') {
  const ms = parseCatalogDateBound(raw, edge);
  if (ms == null) return '';
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${day}`;
}

export function formatCatalogDateVi(raw, edge = 'from') {
  const iso = catalogDateInputValue(raw, edge);
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function yearOfCatalogDateBound(raw) {
  const s = String(raw || '').trim();
  const iso = s.match(/^(\d{4})-/);
  if (iso) return iso[1];
  const y = s.match(/^(19\d{2}|20\d{2})$/);
  if (y) return y[1];
  const vn = s.match(/\/(\d{4})$/);
  return vn ? vn[1] : '';
}

function rowApprovalMs(row) {
  const ms = parsePlanDateMs(row?.ngay);
  if (ms != null) return ms;
  if (Number.isFinite(row?.year)) return Date.UTC(row.year, 0, 1);
  const y = planYearOf(row?.ngay);
  return y ? Date.UTC(y, 0, 1) : null;
}

function dateInRange(ms, range) {
  if (range.from == null && range.to == null) return true;
  if (ms == null || !Number.isFinite(ms)) return false;
  if (range.from != null && ms < range.from) return false;
  if (range.to != null && ms > range.to) return false;
  return true;
}

function parseVnNumber(raw) {
  const s = String(raw || '').replace(/\s/g, '').replace(/\./g, '').replace(/,/g, '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function cmpText(a, b) {
  return String(a || '').localeCompare(String(b || ''), 'vi', { sensitivity: 'base', numeric: true });
}

function cmpNumNullLast(a, b, desc = false) {
  const aOk = a != null && Number.isFinite(a);
  const bOk = b != null && Number.isFinite(b);
  if (!aOk && !bOk) return 0;
  if (!aOk) return 1;
  if (!bOk) return -1;
  return desc ? (b - a) : (a - b);
}

/** Giá trị so sánh một cột — chỉ dùng trên đồ án cha. */
export function planSortValue(row, key) {
  switch (key) {
    case 'ma': return String(row.maDoAn || '');
    case 'name': return String(row.name || row.fullName || '');
    case 'level': return levelRank(row.level);
    case 'ward': return String(row.ward || '');
    case 'quyetDinh': return String(row.quyetDinh || '');
    case 'ngay': return parsePlanDateMs(row.ngay);
    case 'coQuan': return String(row.coQuan || '');
    case 'area': return Number.isFinite(row.areaHa) ? row.areaHa : parseVnNumber(row.areaText);
    case 'danSo': return parseVnNumber(row.danSo);
    case 'vanBan': return Number(row.docsScore) || 0;
    case 'duLieu': return (Number(row.htLayers) || 0) * 1000 + (Number(row.qhLayers) || 0);
    default: return '';
  }
}

function comparePlanField(a, b, key) {
  const desc = PLAN_SORT_DESC.has(key);
  if (key === 'level' || key === 'ngay' || key === 'area' || key === 'danSo' || key === 'vanBan' || key === 'duLieu') {
    return cmpNumNullLast(planSortValue(a, key), planSortValue(b, key), desc);
  }
  const d = cmpText(planSortValue(a, key), planSortValue(b, key));
  return desc ? -d : d;
}

/**
 * Sắp xếp đồ án chính theo nhiều cột (thứ tự ưu tiên = thứ tự mảng sorts).
 * ĐCCB/đính chính luôn đi theo cha — không tách/xáo hàng con.
 */
export function sortPlanRowsByKeys(rows, sorts) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  const keys = (Array.isArray(sorts) ? sorts : [])
    .map((s) => (typeof s === 'string' ? { key: s } : s))
    .filter((s) => s && PLAN_SORT_COLUMNS.some((c) => c.key === s.key));
  if (!keys.length) return sortPlanRows(list);
  return list.sort((a, b) => {
    for (const { key } of keys) {
      const d = comparePlanField(a, b, key);
      if (d) return d;
    }
    return cmpText(a.maDoAn || a.name, b.maDoAn || b.name);
  });
}

function sortPlanRows(rows) {
  return rows.sort((a, b) => {
    const d = levelRank(a.level) - levelRank(b.level);
    if (d) return d;
    return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
  });
}

function haystack(value) {
  return String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/[-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/** Khớp một chuỗi địa bàn với đúng một trong 40 phường/xã. */
export function matchCatalogWard(raw, wardNames = WARD_NAMES) {
  const b = bareName(raw);
  if (!b || b.length < 2) return '';
  const names = Array.isArray(wardNames) ? wardNames : WARD_NAMES;
  const exact = names.find((n) => bareName(n) === b);
  if (exact) return exact;
  // Ưu tiên tên dài nhất nằm trong chuỗi (tránh «Phú» khớp nhầm).
  let best = '';
  let bestLen = 0;
  for (const n of names) {
    const bn = bareName(n);
    if (bn.length < 3) continue;
    if (b === bn || b.includes(bn) || bn.includes(b)) {
      if (bn.length > bestLen) {
        best = n;
        bestLen = bn.length;
      }
    }
  }
  return best;
}

/** Liệt kê mọi phường/xã xuất hiện trong văn bản (tên / địa điểm / dvhc). */
export function findCatalogWardsInText(text, wardNames = WARD_NAMES) {
  const hay = haystack(text);
  if (!hay) return [];
  const names = Array.isArray(wardNames) ? wardNames : WARD_NAMES;
  const ranked = names
    .map((n) => ({ n, b: bareName(n) }))
    .filter(({ b }) => b.length >= 3 && hay.includes(b))
    .sort((a, b) => b.b.length - a.b.length);
  const out = [];
  const used = new Set();
  for (const { n, b } of ranked) {
    // Bỏ tên ngắn hơn đã nằm trong tên dài hơn đã chọn (vd Hương trong Hương Thủy).
    if ([...used].some((u) => u.includes(b) || b.includes(u))) continue;
    used.add(b);
    out.push(n);
  }
  return out;
}

function isOldDistrictLabel(raw) {
  return /^(Quận|Huyện|Thị\s*xã)\b/i.test(String(raw || '').trim());
}

/**
 * Gán đồ án vào các phường/xã 40 đơn vị: ưu tiên `project.wards`, rồi quét địa điểm/tên.
 * Không map cả «Huyện/Quận/Thị xã …» cũ sang một phường trùng tên.
 * Một đồ án có thể thuộc nhiều phường (đếm ở mỗi cột).
 */
export function resolvePlanWards(item, project, wardNames = WARD_NAMES) {
  const names = Array.isArray(wardNames) ? wardNames : WARD_NAMES;
  const out = [];
  const seen = new Set();
  const add = (name) => {
    if (!name || seen.has(name)) return;
    seen.add(name);
    out.push(name);
  };
  if (Array.isArray(project?.wards)) {
    for (const w of project.wards) add(matchCatalogWard(w, names));
  }
  if (out.length) return out;
  for (const raw of [item?.diaDiem, item?.ten, project?.tenQH]) {
    findCatalogWardsInText(raw, names).forEach(add);
  }
  if (out.length) return out;
  if (item?.dvhc && !isOldDistrictLabel(item.dvhc)) {
    add(matchCatalogWard(item.dvhc, names));
  }
  return out;
}

function shortWardLabel(name) {
  return String(name || '').replace(/^Phường\s+/i, '').replace(/^Xã\s+/i, '').trim();
}

/** mapLevel id → khóa lọc cấp đồ án (QHC/QHPK/QHCT) hoặc '' = tất cả. */
export function filterKeyFromMapLevel(levelId) {
  const id = String(levelId || '');
  if (id === 'qhpk') return 'QHPK';
  if (id === 'qhct') return 'QHCT';
  if (id === 'qhc25' || id === 'qhc10') return 'QHC';
  return '';
}

function webAreaHa(p, areaHaOf) {
  if (typeof areaHaOf === 'function') {
    const n = areaHaOf(p);
    if (Number.isFinite(n) && n > 0 && n < 1e9) return n;
  }
  return null;
}

function formatHa(n) {
  if (n == null || !Number.isFinite(Number(n))) return '';
  return Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
}

function foldViText(v) {
  return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Địa danh cũ (trước sáp nhập 2025): Quận / Huyện / Thị xã / Thành phố cấp huyện cũ.
 * «Thành phố Huế» là cấp tỉnh/thành nên cũng là địa danh cũ so với 40 phường/xã hiện nay.
 */
export function isLegacyWardText(text) {
  const parts = String(text || '').split(/[,;\/]/).map((p) => p.trim()).filter(Boolean);
  return parts.some((p) => /^(quan|huyen|thi xa|thanh pho|tx\.?)\s+\S/.test(foldViText(p)));
}

/** Ô diện tích sổ tay ghi chú thích (có chữ) thay vì số ha — ví dụ «Hết hiệu lực theo QĐ …». */
export function areaNoteOf(item) {
  const text = String(item?.dienTichText || item?.areaText || '').trim();
  const plain = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return /[a-zA-Z]/.test(plain) ? text : '';
}

/** Chú thích «Hết hiệu lực …» / «Hết HL …» = hết hiệu lực; «hết hiệu lực 1 phần» thì không. */
export function areaNoteExpired(note) {
  const f = foldViText(note);
  if (!/\bhet (hieu luc|hl)\b/.test(f)) return false;
  return !/\bhet (hieu luc|hl) (1|mot) phan\b/.test(f);
}

/**
 * Hiệu lực dùng chung (tab danh mục, bản đồ, dashboard):
 * - Admin đặt hieuLuc true/false (patch) thì theo đó;
 * - chưa đặt: ô diện tích ghi «Hết hiệu lực …» nghĩa là đồ án đã hết hiệu lực.
 */
export function planItemActive(item) {
  if (!item) return true;
  if (item.hieuLuc === false) return false;
  if (item.hieuLuc === true) return true;
  return !areaNoteExpired(areaNoteOf(item));
}

/** Ô diện tích: chỉ số ha (hoặc chuỗi số); chú thích trạng thái không hiện ở cột này. */
export function areaTextOf(item) {
  const text = String(item?.dienTichText || item?.areaText || '').trim();
  const ha = item?.dienTichHa ?? item?.areaHa;
  if (Number.isFinite(ha) && ha >= 0 && ha < 1e6) return formatHa(ha);
  if (text && !areaNoteOf(item)) return text;
  return '';
}

function mapChildren(list) {
  if (!Array.isArray(list)) return [];
  return list.map((c, i) => {
    const row = {
      id: c.id || `child-${i}`,
      loaiDong: c.loaiDong || 'dccb',
      ten: c.ten || '',
      quyetDinh: c.quyetDinh || '',
      ngay: c.ngay || '',
      coQuan: c.coQuan || '',
      dienTichText: c.dienTichText || '',
      danSo: c.danSo || '',
      ghiChu: c.ghiChu || ''
    };
    const adjustId = String(c.adjustId || '').trim().toLowerCase();
    if (/^[a-f0-9]{16}$/.test(adjustId)) row.adjustId = adjustId;
    return row;
  });
}

/** Mã hồ sơ điều chỉnh (khớp adjustments.json). */
export function newAdjustId() {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Tìm mã sổ tay theo tenQH (mapTenQH hoặc tên). */
export function soTayMaForTenQH(tenQH, items) {
  const name = String(tenQH || '').trim();
  if (!name) return '';
  const list = Array.isArray(items) ? items : [];
  const hit = list.find((it) => String(it?.mapTenQH || '').trim() === name)
    || list.find((it) => String(it?.ten || '').trim() === name);
  return hit ? String(hit.ma || '').trim() : '';
}

/** tenQH dùng mở Đề xuất › Điều chỉnh từ dòng sổ tay. */
export function tenQHOfSoTayItem(item) {
  if (!item) return '';
  return String(item.mapTenQH || item.ten || '').trim();
}

/** Ghép sổ tay + catalog webapp thành hàng bảng danh mục trục B. */
export function planRowsFromSoTay(sheetItems, catalog, opts = {}) {
  const list = Array.isArray(catalog) ? catalog : [];
  // Mục mapOnly (đồ án chỉ có trên bản đồ, không có trong sổ tay) chỉ phục vụ tên theo slug,
  // không phải hàng sổ tay → không đưa vào danh mục / thống kê.
  const items = (Array.isArray(sheetItems) ? sheetItems : []).filter((it) => !it?.mapOnly);
  const areaHaOf = opts.areaHaOf;
  const { matches, orphans } = matchSoTayToCatalog(items, list, {
    levelOf: (p) => planLevelOf(p.tenQH || namesOfProject(p).tenQH),
    areaHaOf: (p) => webAreaHa(p, areaHaOf)
  });

  const rows = [];
  for (const item of items) {
    const hit = matches.get(item.ma);
    const p = hit?.project || null;
    const names = p ? namesOfProject(p) : { tenQH: item.ten, tenRutGon: item.ten };
    const level = item.cap || (p ? planLevelOf(p.tenQH || names.tenQH) : '');
    const hasBoundary = !!(p && p.boundary);
    const { status, missing } = classifyPlanStatus(item, hit, hasBoundary);
    const notes = [];
    if (missing.length) notes.push(missingLabel(missing));
    if (p?.legacy) notes.push('Đồ án cũ trên bản đồ');
    if (item.ghiChu) notes.push(item.ghiChu);
    const resolvedWards = resolvePlanWards(item, p);
    const wards = Object.prototype.hasOwnProperty.call(item, 'phuongSheet')
      ? String(item.phuongSheet || '').split(/[,;]/).map((s) => s.trim()).filter(Boolean)
      : resolvedWards;
    const children = mapChildren(item.children);
    const zoomKey = hasBoundary ? (names.tenQH || '') : '';
    const phases = phaseLayerCountsOfCatalogProject(p);
    const docs = docsStatusOfCatalogProject(p);
    const areaNote = areaNoteOf(item);
    const hieuLuc = planItemActive(item);
    if (!hieuLuc) notes.push(areaNote && areaNoteExpired(areaNote) ? areaNote : 'Hết hiệu lực');
    else if (areaNote) notes.push(areaNote);
    rows.push({
      id: item.ma,
      source: 'plan',
      name: item.ten || names.tenDayDu || names.tenQH || '',
      tenTomTat: item.tenTomTat || names.tenTomTat || names.tenRutGon || '',
      fullName: names.tenQH || item.ten || '',
      ward: wards.length ? wards.join(', ') : (item.dvhc || item.diaDiem || ''),
      wards,
      scale: LEVEL_SCALE[level] || level || '',
      level,
      loai: item.loai || '',
      year: planYearOf(item.ngay),
      areaHa: item.dienTichHa,
      areaText: areaTextOf(item),
      danSo: item.danSo || '',
      ngay: item.ngay || '',
      coQuan: item.coQuan || '',
      status,
      statusLabel: STATUS[status]?.label || status,
      hasBoundary,
      layerCount: layerCountOfCatalogProject(p),
      htLayers: phases.ht,
      qhLayers: phases.qh,
      dataLabel: formatPhaseLayerLabel(phases.ht, phases.qh),
      docsQd: docs.qd,
      docsTm: docs.tm,
      docsQl: docs.ql,
      docsLabel: docs.label,
      docsScore: docs.score,
      note: notes.join(' · '),
      zoomKey,
      short: item.tenTomTat || names.tenTomTat || names.tenRutGon || '',
      slug: p?.slug || (isSupersededScheme(item.slug) ? '' : (item.slug || '')),
      maDoAn: item.ma,
      quyetDinh: item.quyetDinh || '',
      linkGis: item.linkGis || '',
      soDccb: children.filter((c) => c.loaiDong === 'dccb').length,
      children,
      matched: !!hit,
      hieuLuc,
      areaNote,
      archived: !hieuLuc,
      hetHieuLucAt: item.hetHieuLucAt || '',
      hetHieuLucBy: item.hetHieuLucBy || ''
    });
  }

  for (const p of orphans) {
    const names = namesOfProject(p);
    const level = planLevelOf(p.tenQH || names.tenQH);
    const hasBoundary = !!(p && p.boundary);
    const ha = webAreaHa(p, areaHaOf);
    const { status, missing } = classifyPlanStatus(null, { project: p }, hasBoundary);
    const notes = [];
    if (missing.length) notes.push(missingLabel(missing));
    notes.push('Có trên bản đồ, chưa thấy trong sổ tay');
    if (p.legacy) notes.push('Đồ án cũ');
    const wards = resolvePlanWards(null, p);
    const zoomKey = hasBoundary ? (names.tenQH || '') : '';
    const phases = phaseLayerCountsOfCatalogProject(p);
    const docs = docsStatusOfCatalogProject(p);
    rows.push({
      id: `web:${p.slug || names.tenQH}`,
      source: 'plan',
      name: names.tenDayDu || names.tenQH || '',
      tenTomTat: names.tenTomTat || names.tenRutGon || '',
      fullName: names.tenQH || '',
      ward: wards.length ? wards.join(', ') : (Array.isArray(p.wards) ? p.wards.filter(Boolean).join(', ') : ''),
      wards,
      scale: LEVEL_SCALE[level] || level || '',
      level,
      loai: '',
      year: null,
      areaHa: ha,
      areaText: formatHa(ha),
      danSo: '',
      ngay: '',
      coQuan: '',
      status,
      statusLabel: STATUS[status]?.label || status,
      hasBoundary,
      layerCount: layerCountOfCatalogProject(p),
      htLayers: phases.ht,
      qhLayers: phases.qh,
      dataLabel: formatPhaseLayerLabel(phases.ht, phases.qh),
      docsQd: docs.qd,
      docsTm: docs.tm,
      docsQl: docs.ql,
      docsLabel: docs.label,
      docsScore: docs.score,
      note: notes.join(' · '),
      zoomKey,
      short: names.tenTomTat || names.tenRutGon || '',
      slug: p.slug || '',
      maDoAn: '',
      quyetDinh: p.decision?.name || '',
      linkGis: '',
      soDccb: 0,
      children: [],
      matched: false,
      hieuLuc: true,
      archived: false,
      hetHieuLucAt: '',
      hetHieuLucBy: ''
    });
  }

  return sortPlanRows(rows);
}

/** Giữ API cũ: chỉ catalog webapp (không sổ tay). */
export function planRowsFromCatalog(catalog) {
  return planRowsFromSoTay([], catalog);
}

/**
 * Droplist Bổ sung / điều chỉnh / ghép CAD: hợp sổ tay ∪ GIS.
 * value = tenQH khi đã khớp catalog (để publish/bucket đúng khóa); nhãn ưu tiên tên sổ tay.
 */
export function schemePickOptions(sheetItems, catalog, opts = {}) {
  const list = Array.isArray(catalog) ? catalog : [];
  const items = (Array.isArray(sheetItems) ? sheetItems : []).filter((it) => !it?.mapOnly);
  const areaHaOf = opts.areaHaOf;
  const { matches, orphans } = matchSoTayToCatalog(items, list, {
    levelOf: (p) => planLevelOf(p.tenQH || namesOfProject(p).tenQH),
    areaHaOf: (p) => webAreaHa(p, areaHaOf)
  });
  const options = [];
  const seen = new Set();

  for (const item of items) {
    const hit = matches.get(item.ma);
    const p = hit?.project || null;
    const tenQH = p ? String(p.tenQH || '').trim() : '';
    const label = String(item.ten || tenQH || '').trim();
    const value = tenQH || label;
    if (!value || seen.has(value)) continue;
    seen.add(value);
    const hasBoundary = !!(p && p.boundary);
    let note = '';
    if (!hit) note = 'chưa có trên bản đồ';
    else if (!hasBoundary) note = 'chưa có ranh';
    options.push({ value, label, note, hasBoundary, matched: !!hit });
  }

  for (const p of orphans) {
    const value = String(p.tenQH || '').trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    const hasBoundary = !!p.boundary;
    options.push({
      value,
      label: value,
      note: hasBoundary ? 'ngoài sổ tay' : 'ngoài sổ tay · chưa có ranh',
      hasBoundary,
      matched: false
    });
  }

  // sheetOnly không vào orphans (matchSoTay lọc !sheetOnly) — vẫn hiện để bổ sung hồ sơ.
  for (const p of list) {
    if (!p?.sheetOnly) continue;
    const value = String(p.tenQH || '').trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    options.push({
      value,
      label: value,
      note: 'chưa có ranh',
      hasBoundary: false,
      matched: false
    });
  }

  options.sort((a, b) => a.label.localeCompare(b.label, 'vi'));
  return options;
}

function sheetEntry(row, re) {
  if (!row) return '';
  const key = Object.keys(row).find(k => re.test(k));
  return key ? String(row[key] || '').replace(/\s+/g, ' ').trim() : '';
}

/** items: mảng từ investLayer.listInvestCatalogItems() */
export function investRowsFromItems(items) {
  const list = Array.isArray(items) ? items : [];
  return list.map((p, i) => {
    const sheet = p.sheet || null;
    const place = sheetEntry(sheet, /địa điểm/i);
    const field = sheetEntry(sheet, /lĩnh vực/i) || p.sector?.label || '';
    const priority = sheetEntry(sheet, /ưu tiên/i);
    const wards = findCatalogWardsInText([place, p.title || ''].join(' '));
    const scale = pickInvestScale({
      groupId: p.dtGroup,
      sheet,
      title: p.title,
      kml: p.feature?.properties?.kml || p.kml
    });
    const notes = [];
    if (field) notes.push(field);
    if (priority) notes.push(`Ưu tiên: ${priority}`);
    if (!p.hasBoundary) notes.push(p.sheetOnly ? 'Chỉ danh sách, chưa có ranh' : 'Chưa ghép ranh');
    if (p.matched === false) notes.push('Chưa khớp sheet');
    return {
      id: String(p.id || i),
      source: 'invest',
      name: p.title || '',
      fullName: p.title || '',
      ward: place || '',
      wards,
      scale: formatInvestScale(scale),
      scaleLabel: scale?.label || '',
      level: p.dtGroup || 'khac',
      areaText: p.areaText || '',
      groupLabel: investGroupLabel(p.dtGroup) || '',
      field,
      priority: String(priority || ''),
      status: p.hasBoundary ? 'co_ranh' : 'chua_ranh',
      statusLabel: p.hasBoundary ? 'Có ranh' : 'Chưa ranh',
      hasBoundary: !!p.hasBoundary,
      note: notes.join(' · '),
      zoomKey: String(p.id || '')
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}

/** Số dự án theo 40 phường/xã (một chuỗi cột). */
export function catalogInvestWardStats(rows, wardNames = WARD_NAMES) {
  const names = (Array.isArray(wardNames) && wardNames.length ? wardNames : WARD_NAMES).slice();
  const idx = new Map(names.map((n, i) => [n, i]));
  const counts = names.map(() => 0);
  let unmatched = 0;
  for (const r of rows || []) {
    const list = Array.isArray(r.wards) && r.wards.length
      ? r.wards
      : findCatalogWardsInText([r.ward, r.name, r.fullName].join(' '), names);
    if (!list.length) {
      unmatched += 1;
      continue;
    }
    for (const w of list) {
      const i = idx.get(w);
      if (i != null) counts[i] += 1;
    }
  }
  return {
    labels: names.map(shortWardLabel),
    fullNames: names,
    counts,
    unmatched,
    total: (rows || []).length
  };
}

export function catalogInvestGroupStats(rows) {
  const map = new Map();
  for (const r of rows || []) {
    const lab = r.groupLabel || investGroupLabel(r.level) || 'Khác';
    map.set(lab, (map.get(lab) || 0) + 1);
  }
  const labels = [...map.keys()].sort((a, b) => (map.get(b) || 0) - (map.get(a) || 0));
  return { labels, data: labels.map((k) => map.get(k) || 0) };
}

export function catalogInvestBoundStats(rows) {
  let co = 0;
  let chua = 0;
  for (const r of rows || []) {
    if (r.hasBoundary) co += 1;
    else chua += 1;
  }
  return {
    labels: ['Có ranh', 'Chưa ranh'],
    data: [co, chua],
    colors: ['#34d399', '#f87171']
  };
}

export function catalogInvestPriorityStats(rows) {
  let pri = 0;
  let rest = 0;
  for (const r of rows || []) {
    if (String(r.priority || '').includes('*')) pri += 1;
    else rest += 1;
  }
  return {
    labels: ['Ưu tiên (*)', 'Còn lại'],
    data: [pri, rest],
    colors: ['#fbbf24', '#94a3b8']
  };
}

function investAreaHaFromText(txt) {
  const s = String(txt || '').trim();
  if (!s || s === '-') return null;
  const m = s.match(/\d[\d.,]*/);
  if (!m) return null;
  let raw = m[0];
  if (raw.includes(',') && raw.includes('.')) raw = raw.replace(/\./g, '').replace(',', '.');
  else raw = raw.replace(',', '.');
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return /m²|m2/i.test(s) ? n / 10000 : n;
}

const INVEST_AREA_BINS = [
  { label: '<5 ha', test: (a) => a < 5 },
  { label: '5–20 ha', test: (a) => a >= 5 && a < 20 },
  { label: '20–50 ha', test: (a) => a >= 20 && a < 50 },
  { label: '50–200 ha', test: (a) => a >= 50 && a < 200 },
  { label: '≥200 ha', test: (a) => a >= 200 }
];

export function catalogInvestAreaStats(rows) {
  const known = (rows || []).map((r) => investAreaHaFromText(r.areaText)).filter((a) => a != null);
  const data = INVEST_AREA_BINS.map((b) => known.filter((a) => b.test(a)).length);
  return {
    labels: INVEST_AREA_BINS.map((b) => b.label),
    data,
    colors: ['#22d3ee', '#38bdf8', '#34d399', '#fbbf24', '#fb923c'],
    known: known.length,
    total: (rows || []).length
  };
}

/** Giá trị droplist «Chưa gán phường»: đồ án không gán được vào 40 phường/xã. */
export const NO_WARD_FILTER = '__none__';

/** «Từ năm» / «Đến năm» → khoảng năm; rỗng hoặc không hợp lệ = không giới hạn. */
export function yearRangeOf(yearFrom, yearTo) {
  const a = Number(yearFrom);
  const b = Number(yearTo);
  return {
    from: Number.isFinite(a) && a > 0 ? a : null,
    to: Number.isFinite(b) && b > 0 ? b : null
  };
}

/** Năm có trong sổ tay (đồ án cha và ĐCCB con), dùng cho biểu đồ theo năm. */
export function catalogYearOptions(rows) {
  const years = new Set();
  for (const r of rows || []) {
    if (Number.isFinite(r.year)) years.add(r.year);
    for (const c of Array.isArray(r.children) ? r.children : []) {
      const y = planYearOf(c.ngay);
      if (y) years.add(y);
    }
  }
  return [...years].sort((a, b) => a - b);
}

export function filterCatalogRows(rows, {
  query = '', level = '', status = '', ward = '', yearFrom = '', yearTo = ''
} = {}) {
  const q = String(query || '').trim().toLowerCase();
  const lv = String(level || '').trim();
  const st = String(status || '').trim();
  const wd = String(ward || '').trim();
  const range = dateRangeOf(yearFrom, yearTo);
  const ranged = range.from != null || range.to != null;
  const out = [];
  for (const r0 of rows || []) {
    if (lv && r0.level !== lv) continue;
    if (st && r0.status !== st) continue;
    if (wd === NO_WARD_FILTER) {
      if ((Array.isArray(r0.wards) && r0.wards.length) || matchCatalogWard(r0.ward)) continue;
    } else if (wd) {
      const list = Array.isArray(r0.wards) ? r0.wards : [];
      if (!list.includes(wd) && matchCatalogWard(r0.ward) !== wd) continue;
    }
    // Khoảng ngày: đồ án cha theo ngày phê duyệt, ĐCCB con theo ngày ĐCCB.
    // Cha ngoài kỳ vẫn hiện nếu có ĐCCB trong kỳ (rangeHit = false).
    let r = r0;
    if (ranged) {
      const parentHit = dateInRange(rowApprovalMs(r0), range);
      const kids = (Array.isArray(r0.children) ? r0.children : [])
        .filter((c) => dateInRange(parsePlanDateMs(c.ngay) ?? rowApprovalMs(c), range));
      if (!parentHit && !kids.length) continue;
      r = {
        ...r0,
        rangeHit: parentHit,
        children: kids,
        soDccb: kids.filter((c) => c.loaiDong === 'dccb').length
      };
    }
    if (q) {
      const kids = Array.isArray(r.children)
        ? r.children.map((c) => `${c.ten} ${c.quyetDinh} ${c.ngay} ${c.coQuan}`).join(' ')
        : '';
      const blob = `${r.maDoAn} ${r.name} ${r.fullName} ${r.ward} ${r.scale} ${r.statusLabel} ${r.note} ${r.quyetDinh || ''} ${r.ngay || ''} ${r.coQuan || ''} ${r.danSo || ''} ${kids}`.toLowerCase();
      if (!blob.includes(q)) continue;
    }
    out.push(r);
  }
  if (out.some((r) => r.source === 'plan' || LEVEL_KEYS.includes(r.level))) {
    return sortPlanRows(out);
  }
  return out;
}

/**
 * Dải thống kê dưới thanh lọc (bảng B), chỉ đếm dòng đã qua bộ lọc:
 * đồ án trong kỳ, số ĐCCB, năm có nhiều đồ án nhất, đồ án chưa gán phường.
 */
export function catalogQueryStats(rows) {
  const inScope = (rows || []).filter((r) => r && r.rangeHit !== false);
  const byYear = new Map();
  let unassigned = 0;
  for (const r of inScope) {
    if (!(Array.isArray(r.wards) && r.wards.length) && !matchCatalogWard(r.ward)) unassigned += 1;
    if (Number.isFinite(r.year)) byYear.set(r.year, (byYear.get(r.year) || 0) + 1);
  }
  let dccb = 0;
  for (const r of rows || []) {
    for (const c of Array.isArray(r.children) ? r.children : []) {
      if (c.loaiDong === 'dccb') dccb += 1;
    }
  }
  const peakCount = byYear.size ? Math.max(...byYear.values()) : 0;
  const peakYears = peakCount
    ? [...byYear.entries()].filter(([, n]) => n === peakCount).map(([y]) => y).sort((a, b) => a - b)
    : [];
  return { approvals: inScope.length, dccb, unassigned, peakYears, peakCount };
}

export function catalogFilterOptions(source) {
  if (source === 'invest') {
    return [{ value: '', label: 'Tất cả nhóm' }].concat(
      INVEST_GROUPS.map(g => ({ value: g.id, label: g.label || g.title }))
    );
  }
  return [
    { value: '', label: 'Tất cả cấp' },
    { value: 'QHC', label: 'A. QHC' },
    { value: 'QHPK', label: 'B. QHPK 1/2.000' },
    { value: 'QHCT', label: 'C. QHCT 1/500' }
  ];
}

export function catalogWardFilterOptions(wardNames = WARD_NAMES) {
  const names = Array.isArray(wardNames) ? wardNames : WARD_NAMES;
  return [
    { value: '', label: 'Tất cả phường / xã' },
    ...names.map((n) => ({ value: n, label: shortWardLabel(n) }))
  ];
}

/** Dòng «điều chỉnh cục bộ» đứng riêng (không nằm trong children của đồ án gốc). */
export function isCucBoPlanRow(r) {
  if (!r) return false;
  if (r.loaiDong === 'dccb') return true;
  const t = String(r.name || r.ten || '').trim();
  return /^(điều chỉnh cục bộ|đccb)(?![a-zà-ỹ])/i.test(t) || /^\d+[.)]?\s*(điều chỉnh cục bộ|đccb)(?![a-zà-ỹ])/i.test(t);
}

function cucBoParentOf(row, parents) {
  const ref = String(row.parentId || row.parentMa || row.maCha || '').trim();
  if (ref) {
    const hit = parents.find((p) => String(p.id) === ref || String(p.maDoAn || '') === ref);
    if (hit) return hit;
  }
  const ma = String(row.maDoAn || row.id || '').trim();
  const m = ma.match(/^(.+)\.\d{1,3}$/);
  if (m) {
    const hit = parents.find((p) => String(p.maDoAn || '') === m[1] || String(p.id) === m[1]);
    if (hit) return hit;
  }
  return null;
}

function cucBoAsChild(row) {
  return {
    id: String(row.id || row.maDoAn || ''),
    loaiDong: 'dccb',
    ten: String(row.name || row.ten || 'Điều chỉnh cục bộ'),
    quyetDinh: String(row.quyetDinh || ''),
    ngay: String(row.ngay || ''),
    coQuan: String(row.coQuan || ''),
    dienTichText: String(row.areaText || ''),
    danSo: String(row.danSo || ''),
    ghiChu: '',
    fromRow: true
  };
}

/**
 * Thứ tự mặc định bảng danh mục quy hoạch: QHC → QHPK → QHCT (→ Khác), trong mỗi cấp giữ nguyên thứ tự hiện có.
 * Dòng điều chỉnh cục bộ đứng riêng đi theo đồ án gốc (thành dòng con, thu gọn); không rõ đồ án gốc thì gom
 * vào nhóm «Điều chỉnh cục bộ chưa gắn đồ án» ở cuối cấp đó (cũng thu gọn).
 */
export function arrangePlanRowsDefault(rows) {
  const list = Array.isArray(rows) ? rows.filter(Boolean) : [];
  const parents = list.filter((r) => !isCucBoPlanRow(r));
  const loose = list.filter((r) => isCucBoPlanRow(r));
  const kidsByParent = new Map();
  const orphansByLevel = new Map();
  for (const c of loose) {
    const p = cucBoParentOf(c, parents);
    if (p) {
      if (!kidsByParent.has(p)) kidsByParent.set(p, []);
      kidsByParent.get(p).push(cucBoAsChild(c));
    } else {
      const lv = LEVEL_KEYS.includes(c.level) ? c.level : 'khac';
      if (!orphansByLevel.has(lv)) orphansByLevel.set(lv, []);
      orphansByLevel.get(lv).push(cucBoAsChild(c));
    }
  }
  const out = parents.map((p) => (kidsByParent.has(p)
    ? { ...p, children: [...(Array.isArray(p.children) ? p.children : []), ...kidsByParent.get(p)] }
    : p));
  const buckets = { QHC: [], QHPK: [], QHCT: [], khac: [] };
  for (const r of out) (LEVEL_KEYS.includes(r.level) ? buckets[r.level] : buckets.khac).push(r);
  const res = [];
  for (const lv of [...LEVEL_KEYS, 'khac']) {
    res.push(...buckets[lv]);
    const orph = orphansByLevel.get(lv);
    if (orph && orph.length) {
      res.push({
        id: 'dccb-orphan:' + lv, source: 'plan', orphanDccbGroup: true,
        name: 'Điều chỉnh cục bộ chưa gắn đồ án', fullName: '', maDoAn: '',
        level: lv === 'khac' ? '' : lv, ward: '', wards: [], areaText: '', danSo: '',
        quyetDinh: '', ngay: '', coQuan: '', status: '', hieuLuc: true, hasBoundary: false,
        children: orph, soDccb: orph.length
      });
    }
  }
  return res;
}

/** Nhóm bảng mặc định A. QHC → B. QHPK → C. QHCT (và «Khác» nếu còn). */
export function isQhc25000Row(r) {
  if (!r || r.level !== 'QHC') return false;
  const slug = String(r.slug || '');
  return /(^|-)1-25-000(-|$)/.test(slug) || String(r.maDoAn || '').trim() === 'TH.A.012';
}

export function groupPlanRowsByLevel(rows) {
  const buckets = { QHC: [], QHPK: [], QHCT: [], khac: [] };
  for (const r of rows || []) {
    if (LEVEL_KEYS.includes(r.level)) buckets[r.level].push(r);
    else buckets.khac.push(r);
  }
  const out = [];
  for (const id of LEVEL_KEYS) {
    if (!buckets[id].length) continue;
    // Nhom QHC: do an QHC 1/25.000 (slug chua 1-25-000) dung dau.
    if (id === 'QHC') buckets[id] = [...buckets[id].filter(isQhc25000Row), ...buckets[id].filter((r) => !isQhc25000Row(r))];
    out.push({ type: 'group', id, label: LEVEL_GROUP_LABEL[id], count: buckets[id].length });
    for (const r of buckets[id]) out.push({ type: 'row', row: r });
  }
  if (buckets.khac.length) {
    out.push({ type: 'group', id: 'khac', label: 'Khác', count: buckets.khac.length });
    for (const r of buckets.khac) out.push({ type: 'row', row: r });
  }
  return out;
}

export function catalogStatusOptions() {
  return [
    { value: '', label: 'Mọi trạng thái' },
    ...Object.values(STATUS).map((s) => ({ value: s.id, label: s.label }))
  ];
}

export function catalogStatusStats(rows) {
  const by = { du: 0, thieu: 0, chi_so_tay: 0, chi_ban_do: 0 };
  const byLevel = { QHC: 0, QHPK: 0, QHCT: 0, khac: 0 };
  for (const r of rows || []) {
    if (by[r.status] != null) by[r.status] += 1;
    const lv = r.level || 'khac';
    if (byLevel[lv] != null) byLevel[lv] += 1;
    else byLevel.khac += 1;
  }
  return { byStatus: by, byLevel, total: (rows || []).length };
}

/** Pair sổ tay ↔ bản đồ: đã có ranh, dòng sổ tay chưa ranh, đồ án map ngoài sổ tay. */
export function pairStatsFromPlanRows(rows) {
  let paired = 0;
  let sheetUnpaired = 0;
  let mapUnpaired = 0;
  for (const r of rows || []) {
    if (r.status === 'chi_ban_do') mapUnpaired += 1;
    else if (r.matched && r.hasBoundary) paired += 1;
    else sheetUnpaired += 1;
  }
  return { paired, sheetUnpaired, mapUnpaired };
}

/**
 * Số đồ án theo 40 phường/xã, tách QHC / QHPK / QHCT (cột chồng).
 * Đồ án nhiều phường được đếm ở mỗi phường; đồ án không gán được → unmatched.
 */
export function catalogWardLevelStats(rows, wardNames = WARD_NAMES) {
  const names = (Array.isArray(wardNames) && wardNames.length ? wardNames : WARD_NAMES).slice();
  const idx = new Map(names.map((n, i) => [n, i]));
  const qhc = names.map(() => 0);
  const qhpk = names.map(() => 0);
  const qhct = names.map(() => 0);
  let unmatched = 0;
  for (const r of rows || []) {
    const level = String(r.level || '').toUpperCase();
    if (!LEVEL_KEYS.includes(level)) continue;
    const list = Array.isArray(r.wards) && r.wards.length
      ? r.wards
      : resolvePlanWards(
        { dvhc: r.ward, diaDiem: r.ward, ten: r.name },
        { wards: r.wards, tenQH: r.fullName },
        names
      );
    if (!list.length) {
      unmatched += 1;
      continue;
    }
    const bucket = level === 'QHC' ? qhc : level === 'QHPK' ? qhpk : qhct;
    for (const w of list) {
      const i = idx.get(w);
      if (i == null) continue;
      bucket[i] += 1;
    }
  }
  return {
    labels: names.map(shortWardLabel),
    fullNames: names,
    qhc,
    qhpk,
    qhct,
    unmatched,
    total: (rows || []).length
  };
}

/** Cột chồng số đồ án theo năm phê duyệt × QHC/QHPK/QHCT. */
export function catalogYearLevelStats(rows) {
  const byYear = new Map();
  let unknown = 0;
  for (const r of rows || []) {
    const level = String(r.level || '').toUpperCase();
    if (!LEVEL_KEYS.includes(level)) continue;
    const y = Number.isFinite(r.year) ? r.year : planYearOf(r.ngay);
    if (!y) {
      unknown += 1;
      continue;
    }
    if (!byYear.has(y)) byYear.set(y, { QHC: 0, QHPK: 0, QHCT: 0 });
    byYear.get(y)[level] += 1;
  }
  const years = [...byYear.keys()].sort((a, b) => a - b);
  return {
    labels: years.map(String),
    years,
    qhc: years.map((y) => byYear.get(y).QHC),
    qhpk: years.map((y) => byYear.get(y).QHPK),
    qhct: years.map((y) => byYear.get(y).QHCT),
    unknown,
    total: (rows || []).length
  };
}

export function rowsToCsv(rows, source = 'plan') {
  const escape = (v) => {
    const s = String(v ?? '');
    return /["\n\r,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  if (source === 'invest') {
    const lines = [CATALOG_HEADERS_INVEST.join(',')];
    (rows || []).forEach((r, i) => {
      lines.push([
        i + 1, r.name, r.ward, r.areaText || '', r.scale || '—',
        r.hasBoundary ? 'Có' : 'Chưa', r.note
      ].map(escape).join(','));
    });
    return `\uFEFF${lines.join('\r\n')}`;
  }
  const lines = [CATALOG_HEADERS_PLAN.join(',')];
  let stt = 0;
  for (const r of rows || []) {
    stt += 1;
    lines.push([
      stt,
      r.maDoAn || '',
      r.name,
      levelLabelOf(r.level),
      r.ward || '',
      r.quyetDinh || '',
      r.ngay || '',
      r.coQuan || '',
      r.areaText || '',
      r.danSo || '',
      r.docsLabel || '--/--/--',
      r.dataLabel || formatPhaseLayerLabel(r.htLayers, r.qhLayers)
    ].map(escape).join(','));
    for (const c of r.children || []) {
      lines.push([
        '',
        '',
        c.ten || '',
        levelLabelOf(r.level),
        r.ward || '',
        c.quyetDinh || '',
        c.ngay || '',
        c.coQuan || '',
        c.dienTichText || '',
        c.danSo || '',
        c.loaiDong === 'dinh_chinh' ? 'Đính chính' : 'ĐCCB',
        ''
      ].map(escape).join(','));
    }
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export function downloadCsv(filename, csvText) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename || 'danh-muc.csv';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 0);
}

export function emptySoTayEdits() {
  return { v: 1, saved: 0, projects: [], dccb: [], links: [], patches: [] };
}

/** Gộp bản ghi admin thêm vào danh sách sổ tay gốc (không đụng file tĩnh). */
export function mergeSoTayEdits(items, edits) {
  const list = (Array.isArray(items) ? items : []).map((it) => ({
    ...it,
    children: Array.isArray(it.children) ? it.children.map((c) => ({ ...c })) : []
  }));
  const byMa = new Map(list.map((it) => [String(it.ma || ''), it]));
  const pack = edits && typeof edits === 'object' ? edits : emptySoTayEdits();
  for (const raw of pack.projects || []) {
    const ma = String(raw?.ma || '').trim();
    if (!ma) continue;
    const next = {
      ma,
      ten: String(raw.ten || '').trim(),
      cap: String(raw.cap || 'QHPK').trim(),
      loai: String(raw.loai || '').trim(),
      dvhc: String(raw.dvhc || '').trim(),
      maDvhc: String(raw.maDvhc || '').trim(),
      diaDiem: String(raw.diaDiem || raw.dvhc || '').trim(),
      dienTichHa: Number.isFinite(raw.dienTichHa) ? raw.dienTichHa : null,
      dienTichText: String(raw.dienTichText || '').trim(),
      danSo: String(raw.danSo || '').trim(),
      quyetDinh: String(raw.quyetDinh || '').trim(),
      ngay: String(raw.ngay || '').trim(),
      coQuan: String(raw.coQuan || '').trim(),
      linkGis: String(raw.linkGis || '').trim(),
      soDccb: Number(raw.soDccb) || 0,
      soDinhChinh: Number(raw.soDinhChinh) || 0,
      children: mapChildren(raw.children),
      sttNguon: String(raw.sttNguon || '').trim(),
      sheetNguon: String(raw.sheetNguon || 'admin').trim(),
      ghiChu: String(raw.ghiChu || 'Thêm bởi admin').trim()
    };
    const mapTenQH = String(raw.mapTenQH || '').trim();
    if (mapTenQH) next.mapTenQH = mapTenQH;
    const extras = Array.isArray(raw.mapTenQHs)
      ? raw.mapTenQHs.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    if (extras.length) next.mapTenQHs = extras;
    if (byMa.has(ma)) {
      const cur = byMa.get(ma);
      Object.assign(cur, next, { children: cur.children?.length ? cur.children : next.children });
    } else {
      list.push(next);
      byMa.set(ma, next);
    }
  }
  for (const entry of pack.dccb || []) {
    const ma = String(entry?.ma || '').trim();
    const child = entry?.child;
    if (!ma || !child) continue;
    const parent = byMa.get(ma);
    if (!parent) continue;
    if (!Array.isArray(parent.children)) parent.children = [];
    const id = String(child.id || '').trim();
    const adjustId = String(child.adjustId || '').trim().toLowerCase();
    const next = {
      id: id || `${ma}.${String(parent.children.length + 1).padStart(2, '0')}`,
      loaiDong: child.loaiDong === 'dinh_chinh' ? 'dinh_chinh' : 'dccb',
      ten: String(child.ten || '').trim(),
      quyetDinh: String(child.quyetDinh || '').trim(),
      ngay: String(child.ngay || '').trim(),
      coQuan: String(child.coQuan || '').trim(),
      dienTichText: String(child.dienTichText || '').trim(),
      danSo: String(child.danSo || '').trim(),
      ghiChu: String(child.ghiChu || 'Thêm bởi admin').trim()
    };
    if (/^[a-f0-9]{16}$/.test(adjustId)) next.adjustId = adjustId;
    const byAdj = adjustId ? parent.children.findIndex((c) => String(c.adjustId || '') === adjustId) : -1;
    const byId = id ? parent.children.findIndex((c) => c.id === id) : -1;
    if (byAdj >= 0) parent.children[byAdj] = { ...parent.children[byAdj], ...next };
    else if (byId >= 0) parent.children[byId] = { ...parent.children[byId], ...next };
    else parent.children.push(next);
    parent.soDccb = parent.children.filter((c) => c.loaiDong === 'dccb').length;
    parent.soDinhChinh = parent.children.filter((c) => c.loaiDong === 'dinh_chinh').length;
  }
  // Admin gán ranh sổ tay ↔ tenQH trên bản đồ (nút «Chưa») — ghi mapTenQH sau khi gom projects.
  for (const row of pack.links || []) {
    const ma = String(row?.ma || '').trim();
    const tenQH = String(row?.tenQH || '').trim();
    const parent = byMa.get(ma);
    if (parent && tenQH) parent.mapTenQH = tenQH;
    const extras = Array.isArray(row?.tenQHs)
      ? row.tenQHs.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    if (parent && extras.length) parent.mapTenQHs = extras;
  }
  // Admin sửa tên / PX / QĐ / DT / dân số trên dòng sổ tay hiện có (không đụng file tĩnh).
  for (const row of pack.patches || []) {
    const ma = String(row?.ma || '').trim();
    const parent = byMa.get(ma);
    if (!parent) continue;
    if (row.ten != null) parent.ten = String(row.ten || '').trim();
    if (row.dvhc != null) {
      parent.dvhc = String(row.dvhc || '').trim();
      parent.diaDiem = parent.dvhc;
    }
    if (row.quyetDinh != null) parent.quyetDinh = String(row.quyetDinh || '').trim();
    if (row.dienTichText != null || row.dienTichHa != null) {
      if (row.dienTichText != null) parent.dienTichText = String(row.dienTichText || '').trim();
      parent.dienTichHa = Number.isFinite(row.dienTichHa) ? row.dienTichHa : null;
    }
    if (row.danSo != null) parent.danSo = String(row.danSo || '').trim();
    if (row.hieuLuc != null) parent.hieuLuc = row.hieuLuc !== false;
    if (row.hetHieuLucAt != null) parent.hetHieuLucAt = String(row.hetHieuLucAt || '').trim();
    if (row.hetHieuLucBy != null) parent.hetHieuLucBy = String(row.hetHieuLucBy || '').trim();
    const note = String(parent.ghiChu || '');
    if (!/Sửa bởi admin/i.test(note)) {
      parent.ghiChu = note ? `${note} · Sửa bởi admin` : 'Sửa bởi admin';
    }
  }
  return list;
}

const SOTAY_SHEET_MA_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

export function soTaySheetMaOk(ma) {
  return SOTAY_SHEET_MA_RE.test(String(ma || '').trim());
}

/** «QHCT …» phải xét trước «QHC» vì QHCT cũng bắt đầu bằng QHC. */
export function normalizeSheetCap(raw) {
  const s = String(raw || '').trim();
  const u = s.toUpperCase();
  if (u.startsWith('QHCT')) return 'QHCT';
  if (u.startsWith('QHPK')) return 'QHPK';
  if (u.startsWith('QHC')) return 'QHC';
  return s.slice(0, 40);
}

function sheetDayDu(row) {
  return row?.dayDu === true || String(row?.dayDu || '').toUpperCase() === 'TRUE';
}

function sheetField(row, key, dayDu) {
  if (!row || !Object.prototype.hasOwnProperty.call(row, key)) return undefined;
  const s = String(row[key] ?? '').trim();
  if (!s && !dayDu) return undefined;
  return s;
}

function parseSheetAreaHa(raw) {
  const text = String(raw || '').trim();
  if (!text) return { ha: null, text: '' };
  if (/[a-zA-ZÀ-ỹ]/.test(text)) return { ha: null, text };
  const s = text.replace(/\s/g, '').replace(/[^\d,.\-]/g, '');
  if (!s) return { ha: null, text: '' };
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(normalized);
  if (!Number.isFinite(n) || n < 0 || n >= 1e6) return { ha: null, text };
  return { ha: n, text };
}

function applySheetArea(cur, text) {
  if (!text) {
    cur.dienTichHa = null;
    cur.dienTichText = '';
    return;
  }
  const parsed = parseSheetAreaHa(text);
  cur.dienTichHa = parsed.ha;
  cur.dienTichText = parsed.text || text;
}

const SOTAY_SHEET_CHILD_RE = /^([A-Za-z0-9][A-Za-z0-9._-]{0,79})\/(\d{1,4})$/;

function foldSheetCap_(raw) {
  return String(raw || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toUpperCase().replace(/\s+/g, ' ').trim();
}

/** «ĐCCB» / «Điều chỉnh cục bộ» → dccb; «Đính chính» → dinh_chinh; khác → ''. */
function sheetChildKindOfCap_(raw) {
  const f = foldSheetCap_(raw);
  if (!f) return '';
  if (f.startsWith('DINH CHINH')) return 'dinh_chinh';
  if (f === 'DCCB' || f.startsWith('DCCB ') || f.startsWith('DIEU CHINH CUC BO')) return 'dccb';
  return '';
}

/**
 * Dòng ĐCCB / đính chính trên tab SoTayQH:
 * - RowId «<đồ án gốc>/<nn>» (vd PD.A.001/05), hoặc
 * - Cap là ĐCCB / Đính chính và Ma là mã đồ án gốc.
 * Trả null nếu là dòng đồ án thường.
 */
function sheetChildSpecOf_(raw, byMa) {
  const rowId = String(raw?.rowId || '').trim();
  const ma = String(raw?.ma || '').trim();
  const kind = sheetChildKindOfCap_(raw?.cap);
  const m = SOTAY_SHEET_CHILD_RE.exec(rowId);
  if (m) return { parentKeys: [m[1], ma], nn: m[2], kind };
  if (!kind) return null;
  // RowId chính là một đồ án có sẵn → vẫn là dòng đồ án.
  // Cap là ĐCCB / Đính chính: là dòng con kể cả khi RowId ghi trùng mã đồ án gốc.
  let nn = '';
  const dot = /\.(\d{1,4})$/.exec(rowId);
  if (dot && ma && rowId.slice(0, -dot[0].length) === ma) nn = dot[1];
  return { parentKeys: [ma, rowId], nn, kind, rowId };
}

function childNnOf_(id) {
  const m = /\.(\d+)$/.exec(String(id || ''));
  return m ? Number(m[1]) : null;
}

function applySheetChildRow_(spec, raw, byMa) {
  let parent = null;
  for (const k of spec.parentKeys) {
    const key = String(k || '').trim();
    if (key && byMa.has(key)) { parent = byMa.get(key); break; }
  }
  if (!parent) {
    console.warn('SoTayQH: bỏ qua dòng ĐCCB/đính chính vì không tìm thấy đồ án gốc:', String(raw?.rowId || raw?.ma || ''));
    return;
  }
  if (!Array.isArray(parent.children)) parent.children = [];
  const dayDu = sheetDayDu(raw);
  const parentMa = String(parent.ma || '').trim();
  let idx = -1;
  let nn = spec.nn ? Number(spec.nn) : null;
  if (nn != null) {
    idx = parent.children.findIndex((c) => childNnOf_(c.id) === nn && String(c.id || '').startsWith(parentMa + '.'));
    if (idx < 0) idx = parent.children.findIndex((c) => childNnOf_(c.id) === nn);
  } else if (spec.rowId) {
    idx = parent.children.findIndex((c) => String(c.sheetRowId || '') === spec.rowId);
  }
  const patch = {
    ten: sheetField(raw, 'ten', dayDu),
    quyetDinh: sheetField(raw, 'quyetDinh', dayDu),
    ngay: sheetField(raw, 'ngay', dayDu),
    coQuan: sheetField(raw, 'capPheDuyet', dayDu),
    dienTichText: sheetField(raw, 'dienTich', dayDu),
    danSo: sheetField(raw, 'danSo', dayDu)
  };
  if (idx >= 0) {
    const cur = { ...parent.children[idx] };
    for (const k of Object.keys(patch)) if (patch[k] !== undefined) cur[k] = patch[k];
    if (spec.kind) cur.loaiDong = spec.kind;
    parent.children[idx] = cur;
  } else {
    if (nn == null) {
      nn = parent.children.reduce((mx, c) => Math.max(mx, childNnOf_(c.id) || 0), 0) + 1;
    }
    let id = parentMa + '.' + String(nn).padStart(2, '0');
    while (parent.children.some((c) => String(c.id) === id)) { nn += 1; id = parentMa + '.' + String(nn).padStart(2, '0'); }
    const child = {
      id,
      loaiDong: spec.kind || 'dccb',
      ten: patch.ten || '',
      quyetDinh: patch.quyetDinh || '',
      ngay: patch.ngay || '',
      coQuan: patch.coQuan || '',
      dienTichText: patch.dienTichText || '',
      danSo: patch.danSo || '',
      ghiChu: ''
    };
    if (!spec.nn && spec.rowId) child.sheetRowId = spec.rowId;
    parent.children.push(child);
    // Giữ thứ tự hiện có của bảng (theo nn); chỉ xếp lại khi dòng mới đứng sai chỗ.
    const nns = parent.children.map((c) => childNnOf_(c.id));
    if (nns.every((n) => n != null) && nns.some((n, i) => i > 0 && n < nns[i - 1])) {
      parent.children = parent.children
        .map((c, i) => [c, i])
        .sort((a, b) => (childNnOf_(a[0].id) - childNnOf_(b[0].id)) || (a[1] - b[1]))
        .map(([c]) => c);
    }
  }
  parent.soDccb = parent.children.filter((c) => c.loaiDong === 'dccb').length;
  parent.soDinhChinh = parent.children.filter((c) => c.loaiDong === 'dinh_chinh').length;
}
/**
 * Đè dòng tab SoTayQH lên sổ tay. Khóa là rowId / ma, không phải vị trí dòng.
 * dayDu: ô trống cũng ghi đè. Không dayDu: chỉ ô có chữ ghi đè. Giữ children.
 */
export function applySoTaySheetRows(items, rows) {
  const list = (Array.isArray(items) ? items : []).map((it) => ({
    ...it,
    children: Array.isArray(it.children) ? it.children.map((c) => ({ ...c })) : []
  }));
  const byMa = new Map(list.map((it) => [String(it.ma || ''), it]));
  const childRows = [];
  for (const raw of rows || []) {
    const childSpec = sheetChildSpecOf_(raw, byMa);
    if (childSpec) { childRows.push([childSpec, raw]); continue; }
    const ma = String(raw?.rowId || raw?.ma || '').trim();
    if (!soTaySheetMaOk(ma)) continue;
    const dayDu = sheetDayDu(raw);
    const patch = {
      ten: sheetField(raw, 'ten', dayDu),
      tenTomTat: sheetField(raw, 'tenTomTat', dayDu),
      cap: sheetField(raw, 'cap', dayDu),
      phuong: sheetField(raw, 'phuong', dayDu),
      quyetDinh: sheetField(raw, 'quyetDinh', dayDu),
      ngay: sheetField(raw, 'ngay', dayDu),
      capPheDuyet: sheetField(raw, 'capPheDuyet', dayDu),
      dienTich: sheetField(raw, 'dienTich', dayDu),
      danSo: sheetField(raw, 'danSo', dayDu)
    };
    let cur = byMa.get(ma);
    if (!cur) {
      cur = {
        ma,
        ten: '',
        tenTomTat: '',
        cap: '',
        dvhc: '',
        diaDiem: '',
        dienTichHa: null,
        dienTichText: '',
        danSo: '',
        quyetDinh: '',
        ngay: '',
        coQuan: '',
        children: [],
        soDccb: 0,
        soDinhChinh: 0,
        sheetNguon: 'SoTayQH',
        ghiChu: ''
      };
      list.push(cur);
      byMa.set(ma, cur);
    }
    if (patch.ten !== undefined) cur.ten = patch.ten;
    if (patch.tenTomTat !== undefined) cur.tenTomTat = patch.tenTomTat;
    if (patch.cap !== undefined) cur.cap = patch.cap ? normalizeSheetCap(patch.cap) : '';
    if (patch.phuong !== undefined) {
      cur.phuongSheet = patch.phuong;
      cur.dvhc = patch.phuong;
      cur.diaDiem = patch.phuong;
    }
    if (patch.quyetDinh !== undefined) cur.quyetDinh = patch.quyetDinh;
    if (patch.ngay !== undefined) cur.ngay = patch.ngay;
    if (patch.capPheDuyet !== undefined) cur.coQuan = patch.capPheDuyet;
    if (patch.dienTich !== undefined) applySheetArea(cur, patch.dienTich);
    if (patch.danSo !== undefined) cur.danSo = patch.danSo;
  }
  // Dòng con xử lý sau dòng đồ án, để đồ án gốc thêm từ Sheet cũng nhận được con.
  for (const [spec, raw] of childRows) applySheetChildRow_(spec, raw, byMa);
  return list;
}

/** Dòng đầy đủ để ghi Sheet (dayDu). extra ghi đè từng ô người dùng vừa sửa. */
export function sheetRowFromSoTayItem(item, extra = {}) {
  const src = item || {};
  const ma = String(extra.ma != null ? extra.ma : src.ma || '').trim();
  const area = extra.dienTich != null
    ? String(extra.dienTich)
    : (src.dienTichText || (Number.isFinite(src.dienTichHa) ? String(src.dienTichHa).replace('.', ',') : ''));
  const phuong = extra.phuong != null
    ? String(extra.phuong)
    : String(src.phuongSheet != null ? src.phuongSheet : (src.dvhc || ''));
  return {
    rowId: ma,
    ma,
    ten: String(extra.ten != null ? extra.ten : (src.ten || '')).trim(),
    cap: normalizeSheetCap(extra.cap != null ? extra.cap : src.cap),
    phuong: phuong.trim(),
    quyetDinh: String(extra.quyetDinh != null ? extra.quyetDinh : (src.quyetDinh || '')).trim(),
    ngay: String(extra.ngay != null ? extra.ngay : (src.ngay || '')).trim(),
    capPheDuyet: String(extra.capPheDuyet != null ? extra.capPheDuyet : (src.coQuan || '')).trim(),
    dienTich: area.trim(),
    danSo: String(extra.danSo != null ? extra.danSo : (src.danSo || '')).trim(),
    dayDu: true
  };
}

export function nextDccbId(parentMa, children) {
  const ma = String(parentMa || '').trim();
  const n = (Array.isArray(children) ? children.length : 0) + 1;
  return `${ma}.${String(n).padStart(2, '0')}`;
}
