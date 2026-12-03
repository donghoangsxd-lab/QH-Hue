// Bộ công cụ duyệt đồ án theo từng bước: khung bước + logic kiểm tra nhóm đất hạ tầng xã hội
// (giáo dục, y tế, văn hóa - thể thao, chợ - TMDV, cây xanh, bãi đỗ xe) trên chỉ tiêu đã có ở REVIEW_ROWS.
// Hàm thuần, không đụng bản đồ; độ phủ do giao diện tính (computeProjectCover) rồi truyền vào `covers`.
import { reviewRowsFor, unitsFromPop, coverPatternOf, COVER_TYPE_PATTERNS } from './projectReviewCore.js';

export const CHECK_LABELS = { pass: 'Đạt', warn: 'Cảnh báo', fail: 'Chưa đạt', na: 'Chưa đánh giá' };

// Ngưỡng tạm của công cụ cho độ phủ đất ở trong bán kính phục vụ (QCVN chỉ quy định bán kính, không quy định % phủ);
// chờ Trưởng phòng QHKT xác nhận.
export const COVER_PASS_PCT = 90;
export const COVER_WARN_PCT = 70;

// Mục 2.2.3.2: mỗi đơn vị ở đô thị phát triển mới có ≥ 1 công viên, vườn hoa ≥ 5.000 m² hoặc 2 công viên, vườn hoa ≥ 2.500 m²
// (khớp UNIT_PARK_RULE trong config/constants.js)
export const UNIT_PARK_RULE = { large: 5000, medium: 2500 };

export const CHECK_GROUPS = [
  { key: 'xahoi', label: 'Hạ tầng xã hội' },
  { key: 'kythuat', label: 'Hạ tầng kỹ thuật' },
  { key: 'chitieu', label: 'Chỉ tiêu sử dụng đất' }
];

// rows: khóa dòng REVIEW_ROWS theo loại hồ sơ. Bước `frame` chỉ có khung, chưa có logic kiểm tra.
export const CHECK_STEPS = [
  { id: 'giao-duc', group: 'xahoi', label: 'Giáo dục', rows: { QHPK: ['3-MN', '4-TH', '5-THCS', 'THPT'], QHC: ['THPT'] } },
  { id: 'y-te', group: 'xahoi', label: 'Y tế', rows: { QHPK: ['YT_DV'], QHC: ['YT_DT'] } },
  { id: 'van-hoa', group: 'xahoi', label: 'Văn hóa - Thể thao', rows: { QHPK: ['VH_DV'], QHC: ['VH_DT'] } },
  { id: 'cho-tmdv', group: 'xahoi', label: 'Chợ - Thương mại dịch vụ', rows: { QHPK: ['TM_DV', 'DVCC_TOTAL', 'DVCC_ALL'], QHC: ['TM_DT'] } },
  { id: 'cay-xanh', group: 'xahoi', label: 'Cây xanh', rows: { QHPK: ['CV_DV'], QHC: ['CV_DT'] }, unitPark: true },
  { id: 'bai-do-xe', group: 'xahoi', label: 'Bãi đỗ xe', rows: { QHPK: ['BDX_DV'], QHC: ['BDX_DT'] } },
  { id: 'giao-thong', group: 'kythuat', label: 'Giao thông', frame: true, planned: ['Tỷ lệ đất giao thông', 'Mạng lưới đường theo cấp'] },
  { id: 'cap-nuoc', group: 'kythuat', label: 'Cấp nước', frame: true, planned: ['Nhu cầu và nguồn cấp nước'] },
  { id: 'thoat-nuoc-mua', group: 'kythuat', label: 'San nền, thoát nước mưa', frame: true, planned: ['Cao độ nền', 'Hướng thoát nước mưa'] },
  { id: 'thoat-nuoc-thai', group: 'kythuat', label: 'Thoát nước thải', frame: true, planned: ['Lưu lượng và trạm xử lý nước thải'] },
  { id: 'cap-dien', group: 'kythuat', label: 'Cấp điện', frame: true, planned: ['Nhu cầu và nguồn cấp điện'] },
  { id: 'thong-tin', group: 'kythuat', label: 'Thông tin liên lạc', frame: true, planned: ['Mạng lưới thông tin liên lạc'] },
  { id: 'ctr-nghia-trang', group: 'kythuat', label: 'Chất thải rắn, nghĩa trang', frame: true, planned: ['Điểm tập kết chất thải rắn', 'Khoảng cách nghĩa trang'] },
  { id: 'mat-do-tang-cao', group: 'chitieu', label: 'Mật độ xây dựng, tầng cao, hệ số sử dụng đất', frame: true, planned: ['Mật độ xây dựng', 'Tầng cao', 'Hệ số sử dụng đất'] }
];

export function checkStepById(id) {
  return CHECK_STEPS.find(s => s.id === id) || null;
}

export function checkStepOfRow(rowKey, kind) {
  return CHECK_STEPS.find(s => !s.frame && (s.rows[kind] || []).includes(rowKey)) || null;
}

/** Dòng thẩm định có vùng phủ bán kính (cây xanh đô thị lấy bán kính theo hạng diện tích nên radius = 0 vẫn tính). */
export function isCoverRow(def) {
  return !!def && !def.sumOf && (Number(def.radius) > 0 || def.key === 'CV_DT');
}

const NF = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const NF1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const nf = (n) => NF.format(Math.round(Number(n) || 0));
const nf1 = (n) => NF1.format(Number(n) || 0);

/** Chỉ giữ lô quy hoạch khi đồ án có cả lô hiện trạng lẫn quy hoạch, tránh cộng đôi diện tích. */
export function planLotsOf(lots) {
  const list = Array.isArray(lots) ? lots : [];
  return list.some(l => l && l.phase === 'QH') ? list.filter(l => l && l.phase !== 'HT') : list;
}

export function checkKindOf(level) {
  return level === 'QHC' ? 'QHC' : 'QHPK';
}

function patternsOfRow(def) {
  if (def.sumOf) return [...new Set(def.sumOf.flatMap(k => COVER_TYPE_PATTERNS[k] || []))];
  return COVER_TYPE_PATTERNS[def.key] || [];
}

function lotsOfRow(def, lots) {
  const want = new Set(patternsOfRow(def));
  if (!want.size) return [];
  return lots.filter(l => l && want.has(coverPatternOf(l.layer, l.name || l.lotCode || '')));
}

function areaOfLots(list) {
  return list.reduce((s, l) => s + (Number(l.area) || 0), 0);
}

function crit(def, name, status, value, target, note = '') {
  return { id: `${def.key}:${name}`, rowKey: def.key, rowLabel: def.label, name, status, value, target, note };
}

function scaleCriterion(def, rowLots, people) {
  const target = `≥ ${nf1(def.quota)} m²/người`;
  if (!(def.quota > 0)) return null;
  const area = areaOfLots(rowLots);
  if (!(people > 0)) return crit(def, 'Quy mô đất', 'na', `${nf(area)} m²`, target, 'Thiếu dân số quy hoạch');
  const demand = def.quota * people;
  const pct = demand > 0 ? area / demand * 100 : 0;
  return crit(
    def, 'Quy mô đất', pct >= 100 ? 'pass' : 'fail',
    `${nf(area)} m² · ${nf1(area / people)} m²/người`,
    target,
    `Nhu cầu ${nf(demand)} m², đạt ${nf1(pct)}%`
  );
}

function minSizeCriterion(def, rowLots) {
  if (!(def.minSize > 0)) return null;
  const target = `mỗi lô ≥ ${nf(def.minSize)} m²`;
  if (!rowLots.length) return crit(def, 'Quy mô tối thiểu mỗi công trình', 'na', 'Chưa có lô', target);
  const small = rowLots.filter(l => (Number(l.area) || 0) < def.minSize);
  return crit(
    def, 'Quy mô tối thiểu mỗi công trình',
    small.length ? 'warn' : 'pass',
    `${nf(small.length)}/${nf(rowLots.length)} lô nhỏ hơn mức tối thiểu`,
    target,
    small.length ? 'Chỉ cảnh báo, diện tích vẫn cộng vào chỉ tiêu' : ''
  );
}

function coverCriterion(def, cover, rowLots) {
  const radius = def.key === 'CV_DV' || def.key === 'CV_DT'
    ? 'bán kính theo hạng diện tích'
    : `bán kính ${nf(def.radius)} m`;
  const target = `đất ở trong ${radius}`;
  if (!cover) return crit(def, 'Độ phủ đất ở', 'na', 'Chưa tính được', target, 'Thiếu ranh hoặc lô đất ở');
  if (!rowLots.length) return crit(def, 'Độ phủ đất ở', 'warn', 'Chưa có lô', target, 'Đồ án chưa có lô loại này (kiểm tra gán loại đất)');
  if (cover.housingCoverPct == null) return crit(def, 'Độ phủ đất ở', 'na', 'Chưa có đất ở', target, 'Đồ án chưa có lô đất ở để tính độ phủ');
  const pct = cover.housingCoverPct;
  const status = pct >= COVER_PASS_PCT ? 'pass' : (pct >= COVER_WARN_PCT ? 'warn' : 'fail');
  return crit(
    def, 'Độ phủ đất ở', status,
    `${nf1(pct)}% đất ở · ${nf(cover.facilityCount)} cơ sở`,
    `${target} (đạt từ ${COVER_PASS_PCT}%, cảnh báo từ ${COVER_WARN_PCT}%)`,
    cover.peopleUnserved != null ? `Ước tính ${nf(cover.peopleUnserved)} người ngoài bán kính` : ''
  );
}

function unitParkCriterion(lots, people) {
  const def = { key: 'CV_DV', label: 'Vườn hoa (cây xanh đơn vị ở)' };
  const target = `mỗi đơn vị ở ≥ 1 khu ≥ ${nf(UNIT_PARK_RULE.large)} m² hoặc 2 khu ≥ ${nf(UNIT_PARK_RULE.medium)} m²`;
  const units = unitsFromPop(people);
  if (!units) return crit(def, 'Công viên, vườn hoa mỗi đơn vị ở', 'na', 'Chưa rõ số đơn vị ở', target, 'Thiếu dân số quy hoạch');
  const parks = lotsOfRow({ key: 'CV_DV' }, lots);
  const large = parks.filter(l => (Number(l.area) || 0) >= UNIT_PARK_RULE.large).length;
  const medium = parks.filter(l => {
    const a = Number(l.area) || 0;
    return a >= UNIT_PARK_RULE.medium && a < UNIT_PARK_RULE.large;
  }).length;
  const served = large + Math.floor(medium / 2);
  return crit(
    def, 'Công viên, vườn hoa mỗi đơn vị ở', served >= units ? 'pass' : 'fail',
    `${nf(Math.min(served, units))}/${nf(units)} đơn vị ở đủ điều kiện`,
    target,
    `${nf(large)} khu ≥ ${nf(UNIT_PARK_RULE.large)} m², ${nf(medium)} khu ${nf(UNIT_PARK_RULE.medium)}–${nf(UNIT_PARK_RULE.large)} m²`
  );
}

export function worstState(states) {
  if (states.includes('fail')) return 'fail';
  if (states.includes('warn')) return 'warn';
  if (states.includes('na')) return 'na';
  return states.length ? 'pass' : 'na';
}

/**
 * Kiểm tra một bước.
 * ctx = { kind: 'QHPK'|'QHC', lots (đã qua planLotsOf, có area), people, covers: { [rowKey]: kết quả computeProjectCover | null } }
 * Bước khung trả state 'frame', không có tiêu chí.
 */
export function evaluateStep(step, ctx) {
  if (!step) return null;
  if (step.frame) return { id: step.id, label: step.label, group: step.group, state: 'frame', criteria: [] };
  const kind = ctx.kind === 'QHC' ? 'QHC' : 'QHPK';
  const people = Number(ctx.people) > 0 ? Number(ctx.people) : 0;
  const lots = Array.isArray(ctx.lots) ? ctx.lots : [];
  const covers = ctx.covers || {};
  const defs = reviewRowsFor(kind, people);
  const criteria = [];
  (step.rows[kind] || []).forEach(key => {
    const def = defs.find(r => r.key === key);
    if (!def) return;
    const rowLots = lotsOfRow(def, lots);
    [scaleCriterion(def, rowLots, people), minSizeCriterion(def, rowLots)].forEach(c => c && criteria.push(c));
    if (isCoverRow(def)) {
      criteria.push(coverCriterion(def, covers[key], rowLots));
    }
  });
  if (step.unitPark && kind === 'QHPK') criteria.push(unitParkCriterion(lots, people));
  return {
    id: step.id,
    label: step.label,
    group: step.group,
    state: worstState(criteria.map(c => c.status)),
    criteria
  };
}

/** Dòng thẩm định có vùng phủ của bước, theo loại hồ sơ và dân số (THPT chỉ khi QHPK trên 20.000 dân). */
export function stepCoverRows(step, kind, people) {
  if (!step || step.frame) return [];
  const defs = reviewRowsFor(kind === 'QHC' ? 'QHC' : 'QHPK', people);
  return (step.rows[kind === 'QHC' ? 'QHC' : 'QHPK'] || [])
    .map(key => defs.find(r => r.key === key))
    .filter(isCoverRow);
}

/** Tổng hợp trạng thái các bước đã chạy; bước chưa chạy tính vào `pending`, bước khung vào `frame`. */
export function summarizeChecks(results) {
  const out = { pass: 0, warn: 0, fail: 0, na: 0, pending: 0, frame: 0 };
  CHECK_STEPS.forEach(step => {
    if (step.frame) { out.frame += 1; return; }
    const r = results && results[step.id];
    if (!r) { out.pending += 1; return; }
    out[r.state] += 1;
  });
  return out;
}
