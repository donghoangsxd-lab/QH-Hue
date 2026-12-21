/**
 * Văn bản chép thông tin quy hoạch lô: hàm thuần, không đụng DOM/mạng.
 * Cơ quan: trường sổ tay/catalog; thiếu thì theo ngày QĐ (≥01/01/2025 → TP Huế).
 */
import { namesOfProject } from './projectNames.js';
import { planLevelOf } from './generalPlan.js';
import { QHC2045, isQhcStaticName } from './qhc2045.js';
import { foldPlanName, nameScore, mapIdOf } from './soTayMatch.js';
import { LOT_SCHEME_ALIAS } from './lotSchemeAliasMap.js';

function fold(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const MISSING = '...';
const UNKNOWN_AGENCY = 'UBND ...';
const UBND_TP_HUE = 'UBND thành phố Huế';
const UBND_TINH_TTH = 'UBND tỉnh Thừa Thiên Huế';
const CITE_APPROVER_CUTOFF = '2025-01-01';

/** QHC 1/25.000 — đồ án Sơ đồ định hướng (QĐ 108/QĐ-TTg, không dùng fallback 2020). */
export const QHC25_CITE = {
  planName: QHC2045.name,
  decision: '108/QĐ-TTg',
  decisionDate: '2024-01-26',
  agency: 'Thủ tướng Chính phủ',
  diagramPhrase:
    'tại bản vẽ Sơ đồ định hướng phát triển không gian toàn đô thị (tỷ lệ 1/25.000)'
};

/** Tên đầy đủ đồ án (tenDayDu) từ catalog. */
export function projectOfficialCiteName(tenQH) {
  const key = expandLeadingPlanAbbrev(String(tenQH || '').trim());
  if (!key) return '';
  return namesOfProject({ tenQH: key }).tenDayDu || key;
}

/** Đã có tiền tố loại quy hoạch trong tên chép. */
export function citeNameHasPlanTypePrefix(name) {
  const f = fold(name);
  return /^(quy hoach|dieu chinh|qhpk|qhct|qhc)\b/.test(f);
}

export function citeLevelPrefix(pickLevel) {
  const lv = String(pickLevel || '').toLowerCase();
  if (lv === 'qhpk') return 'Quy hoạch phân khu ';
  if (lv === 'qhct') return 'Quy hoạch chi tiết ';
  if (lv === 'qhc10' || lv === 'qhc25') return 'Quy hoạch chung ';
  return '';
}

/** Thêm tiền tố theo cấp khi tenDayDu thiếu «Quy hoạch»/«Điều chỉnh»/QHPK… */
export function formatProjectCiteName(fullName, pickLevel) {
  const name = String(fullName || '').trim();
  if (!name) return '';
  if (citeNameHasPlanTypePrefix(name)) return name;
  const prefix = citeLevelPrefix(pickLevel);
  return prefix ? `${prefix}${name}` : name;
}

function inferCitePickLevel(tenQH, pickLevel) {
  if (pickLevel && lotCiteLevelOk(pickLevel)) return String(pickLevel).toLowerCase();
  const pl = planLevelOf(tenQH);
  if (pl === 'QHPK') return 'qhpk';
  if (pl === 'QHCT') return 'qhct';
  if (pl === 'QHC') return 'qhc10';
  return '';
}

/** Tên đồ án trong dòng «Theo …» (tenDayDu + tiền tố cấp nếu cần). */
export function projectCiteDisplayName(tenQH, pickLevel) {
  const key = expandLeadingPlanAbbrev(String(tenQH || '').trim());
  if (!key) return '';
  const base = projectOfficialCiteName(key) || key;
  return formatProjectCiteName(base, inferCitePickLevel(key, pickLevel));
}

export function lotCiteLevelOk(pickLevel) {
  const lv = String(pickLevel || '').toLowerCase();
  return lv === 'qhpk' || lv === 'qhct' || lv === 'qhc10' || lv === 'qhc25';
}

/** Số kiểu Việt: bỏ 0 thừa, dấu phẩy thập phân (2,5). */
export function formatVnPlanNumber(raw) {
  if (raw == null || raw === '') return '';
  const s = String(raw).trim();
  if (!s) return '';
  const n = Number(String(s).replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(n)) return s;
  const fixed = Number(n.toFixed(4));
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 }).format(fixed);
}

/**
 * Tầng cao khoảng «3-5» / «3–5» → lấy tối đa; số đơn giữ nguyên.
 * Trả { display, note } — note ghi cách xử lý khi là khoảng.
 */
export function maxFloorsValue(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return { display: '', note: '' };
  const range = s.match(/(\d+(?:[.,]\d+)?)\s*[-–—]\s*(\d+(?:[.,]\d+)?)/);
  if (range) {
    const a = Number(range[1].replace(',', '.'));
    const b = Number(range[2].replace(',', '.'));
    if (Number.isFinite(a) && Number.isFinite(b)) {
      const max = Math.max(a, b);
      return {
        display: formatVnPlanNumber(max),
        note: `khoảng ${s}: lấy tầng cao tối đa ${formatVnPlanNumber(max)}`
      };
    }
  }
  const n = Number(s.replace(',', '.'));
  if (Number.isFinite(n)) return { display: formatVnPlanNumber(n), note: '' };
  return { display: s, note: '' };
}

function titleCaseWard(name) {
  const s = String(name || '').trim();
  if (!s) return '';
  return s.replace(/(^|\s)(\S)/g, (_, a, ch) => a + ch.toLocaleUpperCase('vi'));
}

/**
 * Chuẩn hoá nhãn cơ quan để đưa vào câu chép (đủ chữ, không đoán khi thiếu).
 * @returns {{ text: string, source: string, certain: boolean }}
 */
export function resolveApprovingAgency({
  coQuan = '',
  authority = '',
  decision = '',
  dvhc = ''
} = {}) {
  const raw = String(coQuan || authority || '').replace(/\s+/g, ' ').trim();
  if (raw) {
    const expanded = expandAgencyLabel(raw, dvhc);
    return { text: expanded, source: coQuan ? 'coQuan' : 'authority', certain: true };
  }
  const inferred = inferAgencyFromDecision(decision);
  if (inferred) return { ...inferred, source: 'decision' };
  return { text: UNKNOWN_AGENCY, source: 'unknown', certain: false };
}

/** ISO yyyy-mm-dd từ decisionDate; rỗng nếu không đọc được. */
export function decisionDateSortKey(raw) {
  const d = formatCiteDate(raw);
  if (d === MISSING) return '';
  const [dd, mm, yyyy] = d.split('/');
  return `${yyyy}-${mm}-${dd}`;
}

/** Cơ quan cho câu chép: trường rõ ràng trước; không có thì theo ngày QĐ. */
export function resolveCiteApprover(fields = {}) {
  const hit = resolveApprovingAgency(fields);
  if (hit.certain && hit.text !== UNKNOWN_AGENCY) return hit.text;
  const key = decisionDateSortKey(fields.decisionDate || '');
  if (key) return key >= CITE_APPROVER_CUTOFF ? UBND_TP_HUE : UBND_TINH_TTH;
  return '';
}

/** Suy cơ quan từ hậu tố số QĐ chỉ khi chắc (TTg, KKTCN…). QĐ-UBND chung → không chắc. */
export function inferAgencyFromDecision(decision) {
  const s = String(decision || '').replace(/\.pdf$/i, '').trim();
  if (!s) return null;
  const foldS = fold(s);
  if (/\/qd-ttg\b|\/qđ-ttg\b/.test(foldS) || /qd-ttg|qđ-ttg/.test(foldS)) {
    return { text: 'Thủ tướng Chính phủ', certain: true };
  }
  if (/\/qd-kktcn\b|kktcn/.test(foldS)) {
    return { text: 'Ban Quản lý Khu kinh tế, công nghiệp', certain: true };
  }
  return null;
}

function expandAgencyLabel(raw, dvhc) {
  const f = fold(raw);
  const place = String(dvhc || '').trim();

  if (/thu tuong|chinh phu/.test(f) && !/ubnd/.test(f)) return 'Thủ tướng Chính phủ';
  if (/bql|ban quan ly/.test(f) && /kkt|kinh te|cong nghiep/.test(f)) {
    return 'Ban Quản lý Khu kinh tế, công nghiệp';
  }

  const namedWard = raw.match(/UBND\s+(phường|xã|Phường|Xã)\s+(.+)$/i);
  if (namedWard) {
    const kind = fold(namedWard[1]) === 'xa' ? 'xã' : 'phường';
    return `UBND ${kind} ${titleCaseWard(namedWard[2])}`;
  }

  if (/^ubnd\s*(p\.?\s*|phuong\b)/.test(f) && !/ubnd\s*phuong\s+\S+/.test(f)) {
    const m = place.match(/^(Phường|Xã)\s+(.+)$/i);
    if (m) {
      const kind = fold(m[1]) === 'xa' ? 'xã' : 'phường';
      return `UBND ${kind} ${titleCaseWard(m[2])}`;
    }
    return UNKNOWN_AGENCY;
  }
  if (/^ubnd\s*(xa\b|x\b)/.test(f) && !/ubnd\s*xa\s+\S+/.test(f)) {
    const m = place.match(/^(Xã|Phường)\s+(.+)$/i);
    if (m && fold(m[1]) === 'xa') return `UBND xã ${titleCaseWard(m[2])}`;
    return UNKNOWN_AGENCY;
  }

  if (/ubnd\s*tptw|thanh pho truc thuoc|ubnd\s*tp\b|ubnd\s*thanh pho|uy ban nhan dan thanh pho/.test(f)) {
    return 'UBND thành phố Huế';
  }
  if (/ubnd\s*tinh|uy ban nhan dan tinh/.test(f)) {
    return 'UBND tỉnh Thừa Thiên Huế';
  }
  if (/ubnd\s*(thi xa|tx\b)/.test(f)) {
    const named = raw.match(/UBND\s+(?:Thị xã|thị xã|TX)\s+(.+)$/i);
    if (named) return `UBND thị xã ${titleCaseWard(named[1])}`;
    const m = place.match(/^(Thị xã)\s+(.+)$/i);
    if (m) return `UBND thị xã ${titleCaseWard(m[2])}`;
    return raw;
  }
  if (/ubnd\s*huyen/.test(f)) {
    const named = raw.match(/UBND\s+(?:Huyện|huyện)\s+(.+)$/i);
    if (named) return `UBND huyện ${titleCaseWard(named[1].replace(/,.+$/, '').trim())}`;
    const m = place.match(/^(Huyện)\s+(.+)$/i);
    if (m) return `UBND huyện ${titleCaseWard(m[2])}`;
    return raw;
  }
  if (/ubnd\s*quan/.test(f)) {
    const named = raw.match(/UBND\s+(?:Quận|quận)\s+(.+)$/i);
    if (named) return `UBND quận ${titleCaseWard(named[1])}`;
    return raw;
  }

  // Chuỗi viết hoa toàn bộ từ sổ tay/schemes: chuẩn hoá trước khi trả.
  if (/uy ban nhan dan|ubnd\b/.test(f)) {
    if (/thi xa|huong thuy/.test(f) && /huong thuy/.test(f)) return 'UBND thị xã Hương Thủy';
    if (/thi xa|huong tra/.test(f) && /huong tra/.test(f)) return 'UBND thị xã Hương Trà';
    if (/thanh pho|tptw|tp\b/.test(f)) return 'UBND thành phố Huế';
    if (/tinh\b/.test(f)) return 'UBND tỉnh Thừa Thiên Huế';
  }
  if (/^ubnd\b/i.test(raw) || /^ủy ban|^uy ban/i.test(raw)) return raw.replace(/\s+/g, ' ').trim();
  return raw;
}

/** Chuẩn hoá ngày về dd/mm/yyyy. «Tháng» > 12 và «ngày» ≤ 12 → đảo (vd 2024-27-06 → 27/06/2024). */
export function formatCiteDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return MISSING;
  let y = 0;
  let a = 0;
  let b = 0;
  const iso = s.match(/(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
  if (iso) {
    y = Number(iso[1]);
    a = Number(iso[2]);
    b = Number(iso[3]);
  } else {
    const dmy = s.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
    if (!dmy) return MISSING;
    a = Number(dmy[2]);
    b = Number(dmy[1]);
    y = Number(dmy[3]);
  }
  let month = a;
  let day = b;
  // Nguồn ghi nhầm YYYY-DD-MM: phần «tháng» > 12, phần «ngày» ≤ 12 → đảo.
  if (month > 12 && day >= 1 && day <= 12) {
    const swap = month;
    month = day;
    day = swap;
  }
  if (!Number.isFinite(y) || y < 1900 || y > 2100) return MISSING;
  if (!Number.isFinite(month) || month < 1 || month > 12) return MISSING;
  if (!Number.isFinite(day) || day < 1 || day > 31) return MISSING;
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${y}`;
}

/** decisionDate nguồn lệch định dạng (tháng thô > 12 hoặc không chuẩn hoá được). */
export function isMalformedDecisionDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  const iso = s.match(/(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
  if (iso) {
    const a = Number(iso[2]);
    if (a > 12) return true;
    return formatCiteDate(s) === MISSING;
  }
  const dmy = s.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (dmy) {
    const month = Number(dmy[2]);
    if (month > 12) return true;
    return formatCiteDate(s) === MISSING;
  }
  return /\d/.test(s);
}

function decisionParts(decision, dateText) {
  const text = String(decision || '').replace(/\.pdf$/i, '').trim();
  let number = '';
  const hit = text.match(/(\d{1,6})\s*\/\s*([A-Za-zĐđ][A-Za-z0-9Đđ-]*)/);
  if (hit) number = `${hit[1]}/${hit[2].replace(/^qd/i, 'QĐ')}`;
  else if (text) number = text;
  const dateSrc = String(dateText || '').trim();
  const date = dateSrc
    ? formatCiteDate(dateSrc)
    : (/\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{4}/.test(text)
      ? formatCiteDate(text)
      : MISSING);
  return { number: number || MISSING, date };
}

/** Giữ nguyên nhãn banner (vd «Nhóm nhà ở», «Đất cây xanh…»); chỉ bỏ ngoặc giải thích. */
function landUseForCite(raw) {
  let s = String(raw || '').trim();
  if (!s) return MISSING;
  s = s.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return s || MISSING;
}

/** «Nhóm nhà ở» → «Đất nhóm nhà ở»; không lặp tiền tố «Đất». */
export function formatLandUseCite(raw) {
  const base = landUseForCite(raw);
  if (base === MISSING) return '';
  if (/^đất\s+/iu.test(base)) {
    const tail = base.replace(/^đất\s+/iu, '').trim();
    if (!tail) return 'Đất';
    return `Đất ${tail.charAt(0).toLocaleLowerCase('vi')}${tail.slice(1)}`;
  }
  return `Đất ${base.charAt(0).toLocaleLowerCase('vi')}${base.slice(1)}`;
}

/** Chức năng SDĐ trong câu QHC 1/10.000 («là đất …»). */
export function formatLandUseCiteLower(raw) {
  const s = formatLandUseCite(raw);
  if (!s) return MISSING;
  return s.charAt(0).toLocaleLowerCase('vi') + s.slice(1);
}

/** «QHCXD xã …» → «Quy hoạch chung xây dựng xã …». */
export function expandSoTayPlanName(ten) {
  return String(ten || '')
    .trim()
    .replace(/^QHCXD\b/i, 'Quy hoạch chung xây dựng')
    .replace(/^QHCTXD\b/i, 'Quy hoạch chung xây dựng');
}

/** Tiền tố viết tắt ở đầu tên (catalog / schemes) trước khi `namesOfProject`. */
export function expandLeadingPlanAbbrev(raw) {
  let s = String(raw || '').trim();
  if (!s) return s;
  s = s
    .replace(/^QHCTXD\b/i, 'Quy hoạch chi tiết xây dựng ')
    .replace(/^QHCXD\b/i, 'Quy hoạch chung xây dựng ')
    .replace(/^QHPKXD\b/i, 'Quy hoạch phân khu xây dựng ')
    .replace(/^QHPK\b/i, 'Quy hoạch phân khu ')
    .replace(/^QHCT\b/i, 'Quy hoạch chi tiết ')
    .replace(/^QHC(?![A-Za-zĐđ])/i, 'Quy hoạch chung ');
  return s.replace(/\s+/g, ' ').trim();
}

/** QHC 1/10.000 xã trong catalog (không lớp trung tâm / định hướng). */
export function isQhc10CommuneCite({ pickLevel = '', tenQH = '', slug = '' } = {}) {
  const lv = String(pickLevel || '').toLowerCase();
  if (lv !== 'qhc10') return false;
  const name = String(tenQH || '').trim();
  if (name === 'QHC 1/10.000' || isQhcStaticName(name)) return false;
  const sl = String(slug || '').trim();
  if (sl.startsWith('qhc-xa-')) return true;
  return /^qhc\s+xã/i.test(name);
}

/**
 * Cơ quan «UBND huyện …» theo phạm vi catalog (`wards`), không dvhc sổ tay sau sáp nhập.
 */
export function issuerDvhcFromCatalogWards(wards = [], tenRutGon = '') {
  const list = (Array.isArray(wards) ? wards : []).map((w) => String(w || '').trim()).filter(Boolean);
  if (!list.length) return '';
  const rutF = fold(tenRutGon);
  const pick = list.find((w) => fold(w) !== rutF) || list[0];
  const m = pick.match(/^(Xã|Phường|Thị trấn)\s+(.+)$/i);
  if (!m) return '';
  const bare = m[2].trim();
  if (/^xã|^thị trấn/i.test(m[1])) return `Huyện ${titleCaseWard(bare)}`;
  return '';
}

/** Ghép sổ tay chỉ khi trùng slug / mã / mapid / tên (QHPK/QHCT).
 *  Slug là khóa ổn định — ưu tiên cao nhất sau mã. */
function findSoTayRowExact(soTay, { tenQH = '', tenDayDu = '', mapid = null, ma = '', slug = '' } = {}) {
  const list = Array.isArray(soTay) ? soTay : [];
  const keyMa = fold(ma);
  if (keyMa) {
    const hit = list.find((r) => r && fold(r.ma) === keyMa);
    if (hit) return hit;
  }
  // So theo slug — khóa ổn định ưu tiên hơn tên
  const slugKey = String(slug || '').trim();
  if (slugKey) {
    const hit = list.find((r) => {
      if (!r) return false;
      const slugs = [r.slug, ...(r.slugAll || '').split(/\s*;\s*/)].filter(Boolean);
      return slugs.some((s) => s === slugKey);
    });
    if (hit) return hit;
  }
  const mid = Number(mapid);
  if (Number.isFinite(mid) && mid > 0) {
    const hit = list.find((r) => r && (mapIdOf(r.linkGis) === mid || mapIdOf(r.ghiChu) === mid));
    if (hit) return hit;
  }
  for (const n of [tenQH, tenDayDu].filter(Boolean)) {
    const fk = fold(n);
    const hit = list.find((r) => r && (fold(r.ten) === fk || fold(r.mapTenQH) === fk));
    if (hit) return hit;
  }
  return null;
}

function communeFoldToken(tenQH, tenRutGon) {
  const src = String(tenRutGon || tenQH || '').trim();
  const m = src.match(/(?:phường|xã|Phường|Xã)\s+(.+)$/i);
  if (m) return foldPlanName(m[1]);
  return foldPlanName(src.replace(/^qhc\s+(xã|xa)\s+/i, ''));
}

/** Ghép dòng sổ tay QHC (tên catalog «QHC xã …» ≠ «QHCXD xã …»). */
export function findSoTayRowForCite(soTay, {
  tenQH = '',
  tenDayDu = '',
  tenRutGon = '',
  mapid = null,
  ma = ''
} = {}) {
  const list = Array.isArray(soTay) ? soTay : [];
  const keyMa = fold(ma);
  if (keyMa) {
    const hit = list.find((r) => r && fold(r.ma) === keyMa);
    if (hit) return hit;
  }
  const mid = Number(mapid);
  if (Number.isFinite(mid) && mid > 0) {
    const hit = list.find((r) => r && (mapIdOf(r.linkGis) === mid || mapIdOf(r.ghiChu) === mid));
    if (hit) return hit;
  }
  const names = [tenQH, tenDayDu, tenRutGon].filter(Boolean);
  for (const n of names) {
    const fk = fold(n);
    const hit = list.find((r) => r && (fold(r.ten) === fk || fold(r.mapTenQH) === fk));
    if (hit) return hit;
  }
  const commune = communeFoldToken(tenQH, tenRutGon);
  let best = null;
  let bestScore = 0;
  for (const r of list) {
    if (!r?.ten) continue;
    const cap = String(r.cap || '').toUpperCase();
    if (cap && cap !== 'QHC' && !/^qhc/i.test(r.ten)) continue;
    for (const n of names) {
      const sc = nameScore(n, r.ten);
      if (sc > bestScore) {
        bestScore = sc;
        best = r;
      }
    }
    if (commune) {
      const fr = foldPlanName(r.ten);
      if (fr.includes(commune) || commune.split(' ').filter((t) => t.length > 2).every((t) => fr.includes(t))) {
        const sc = Math.max(bestScore, nameScore(tenQH || tenRutGon, r.ten));
        if (sc > bestScore) {
          bestScore = sc;
          best = r;
        }
      }
    }
  }
  return bestScore >= 0.48 ? best : null;
}

function schemeForCite(schemes, { slug = '', catalogScheme = '', pickLevel = '', tenQH = '' } = {}) {
  const list = Array.isArray(schemes) ? schemes : [];
  const sl = String(slug || '').trim();
  if (sl) {
    const hit = list.find((r) => r && (r.slug === sl || r.catalogScheme === sl));
    if (hit) return hit;
    // Khớp alias tileSlug → schemeSlug khi tile index dùng slug khác schemes.json
    const aliasSlug = LOT_SCHEME_ALIAS[sl] || '';
    if (aliasSlug) {
      const aliasHit = list.find((r) => r && (r.slug === aliasSlug || r.catalogScheme === aliasSlug));
      if (aliasHit) return aliasHit;
    }
  }
  const key = fold(expandLeadingPlanAbbrev(tenQH));
  if (key) {
    const byName = list.find((r) => r?.name && fold(expandLeadingPlanAbbrev(r.name)) === key);
    if (byName) return byName;
  }
  const cs = String(catalogScheme || '').trim();
  if (cs) {
    const hit = list.find((r) => r && r.catalogScheme === cs);
    if (hit) return hit;
  }
  const lv = String(pickLevel || '').toLowerCase();
  if (lv === 'qhc25') return list.find((r) => r?.catalogScheme === 'qhc-hue-2045') || null;
  if (lv === 'qhc10' && (/1\s*\/\s*10|trung\s*tâm/i.test(tenQH) || tenQH === 'QHC 1/10.000')) {
    return list.find((r) => r?.catalogScheme === 'qhc-trung-tam') || null;
  }
  return null;
}


/** Số QĐ để so khớp: «2882/QĐ-UBND», «Số: 456 /QĐ-UBND», «12083» → «2882»/«456»/«12083». Ngày «17/03/2022» không phải số QĐ. */
function citeDecisionNumber(raw) {
  const s = String(raw || '').normalize('NFC').replace(/\s+/g, '').replace(/^Số:/i, '').replace(/^Quyếtđịnhsố/i, '');
  if (!s || /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) return '';
  const m = s.match(/^(\d+)(?=\/(?:QĐ|QD)|$)/i);
  return m ? m[1] : '';
}

const CITE_BODY_ABBR = [
  ['TĐC', 'tái định cư'],
  ['KCN', 'khu công nghiệp'],
  ['KDL', 'khu du lịch'],
  ['KĐT', 'khu đô thị'],
  ['KDT', 'khu đô thị'],
  ['ĐTM', 'đô thị mới'],
  ['DTM', 'đô thị mới'],
  ['CCN', 'cụm công nghiệp'],
  ['KDC', 'khu dân cư'],
  ['TMDV', 'thương mại dịch vụ'],
  ['TTTM', 'trung tâm thương mại'],
  ['DCNT', 'dân cư nông thôn'],
  ['TP', 'thành phố'],
  ['KKT', 'khu kinh tế'],
  ['AVD', 'An Vân Dương'],
  ['XNK', 'xuất nhập khẩu']
];

function expandCiteBodyWords(s) {
  let out = String(s || '');
  for (const [from, to] of CITE_BODY_ABBR) {
    out = out.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${from}(?=$|[^\\p{L}\\p{N}])`, 'gu'), `$1${to}`);
  }
  // «TT» = trung tâm, trừ «TT <tên>» kiểu thị trấn (TT Phú Lộc) — giữ nguyên khi không rõ.
  out = out.replace(/(^|[^\p{L}\p{N}])TT(?=\s+(?:phía|văn hóa|Văn hóa))/gu, '$1trung tâm');
  out = out.replace(/\bGĐ\s*(\d+)/gu, 'giai đoạn $1');
  out = out.replace(/(^|[^\p{L}\p{N}])XD(?=\s)/gu, '$1xây dựng');
  return out;
}

/** Tên sổ tay QHPK/QHCT → tên chính thức viết đủ cho câu «Theo …». */
export function expandSoTayPkCtCiteName(ten) {
  let s = String(ten || '').normalize('NFC').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  let lead = '';
  const adj = s.match(/^(điều chỉnh(?:\s+cục bộ)?)\s+/i);
  if (adj) {
    lead = `${adj[1].charAt(0).toLocaleUpperCase('vi')}${adj[1].slice(1).toLocaleLowerCase('vi')} `;
    s = s.slice(adj[0].length);
  }
  s = s
    .replace(/^QHPKXD\b/i, 'Quy hoạch phân khu xây dựng')
    .replace(/^QHCTXD\b/i, 'Quy hoạch chi tiết xây dựng')
    .replace(/^QHCTCXD\b/i, 'Quy hoạch chi tiết xây dựng')
    .replace(/^QHPK\b/i, 'Quy hoạch phân khu')
    .replace(/^QHCT\b/i, 'Quy hoạch chi tiết');
  s = expandCiteBodyWords(s);
  s = s.replace(/\s+-\s+/g, ' – ').replace(/\s*&\s*/g, ' và ').replace(/\.+$/, '');
  // Viết hoa chữ đầu phần tên: «… phân khu khu trung tâm» → «… phân khu Khu trung tâm».
  s = s.replace(
    /^(Quy hoạch (?:phân khu|chi tiết)(?: xây dựng)?(?:\s*\(tỷ lệ [^)]+\))?)\s+(?!xây dựng\b)(\p{Ll})/u,
    (m, a, b) => `${a} ${b.toLocaleUpperCase('vi')}`
  );
  s = s.replace(/\bAn vân Dương\b/g, 'An Vân Dương');
  s = `${lead}${s}`.replace(/\s+/g, ' ').trim();
  return s.charAt(0).toLocaleUpperCase('vi') + s.slice(1);
}

function citeNameAbbreviated(name) {
  const s = String(name || '');
  if (/(^|[^\p{L}\p{N}])(TT|KĐT|KDT|ĐTM|DTM|TĐC|TDC\d*|KCN|KDL|CCN|KDC|TMDV|DCNT|AVD|XD|GĐ\s*\d)(?=$|[^\p{L}\p{N}])/u.test(s)) return true;
  if (/\bCM\s*[-–]\s*LC\b/u.test(s)) return true;
  if (/^Quy hoạch (?:phân khu|chi tiết)\s+Quy hoạch/i.test(s)) return true;
  if (/\(\s*20\d{2}\s*\)/.test(s)) return true;
  return false;
}

function citePlanKind(name) {
  const f = fold(name);
  if (/quy hoach phan khu|\bqhpk/.test(f)) return 'qhpk';
  if (/quy hoach chi tiet|\bqhct/.test(f)) return 'qhct';
  return '';
}

const CITE_STOP = new Set(('quy hoach phan khu chi tiet xay dung xd dieu chinh cuc bo va cua tai thuoc ty le '
  + 'qhpk qhct qhctxd qhpkxd qh khu vuc do thi moi dtm kdt trung tam tt thanh pho tp phuong xa cac du an').split(' '));

function citeNameTokens(s) {
  return new Set(fold(expandCiteBodyWords(expandLeadingPlanAbbrev(s))).replace(/[^a-z0-9]+/g, ' ').split(' ')
    .filter((t) => t && !CITE_STOP.has(t) && !/^\d+$/.test(t)));
}

function citeNamesRelated(a, b) {
  const A = citeNameTokens(a);
  const B = citeNameTokens(b);
  if (!A.size || !B.size) return false;
  const inter = [...A].filter((t) => B.has(t)).length;
  return inter / Math.min(A.size, B.size) >= 0.34;
}

/** Giai đoạn / khu A–E trong tên hiện tại mà tên sổ tay không có → không thay (tránh mất thông tin phân biệt). */
function citeDropsQualifier(current, candidate) {
  const pick = (s) => {
    const f = fold(s);
    return [...f.matchAll(/giai doan\s*\d+|\bkhu\s+[a-e]\b|\(\s*khu\s+[a-z]\s*\)/g)].map((m) => m[0].replace(/[()\s]+/g, ' ').trim());
  };
  const have = new Set(pick(candidate));
  return pick(current).some((q) => !have.has(q));
}

function findSoTayRowByDecision(soTay, decision, lv) {
  const key = citeDecisionNumber(decision);
  if (!key) return null;
  const want = lv === 'qhpk' ? 'QHPK' : 'QHCT';
  const hits = (Array.isArray(soTay) ? soTay : []).filter((r) => r?.ten
    && citeDecisionNumber(r.quyetDinh) === key
    && (!r.cap || String(r.cap).toUpperCase() === want || citePlanKind(r.ten) === lv));
  return hits.length === 1 ? hits[0] : null;
}

/**
 * QHPK/QHCT: câu «Theo …» dùng tên chính thức trong sổ tay (SoTayQH) khi tên catalog là tên rút gọn
 * («QHPK TT phía Nam» → «Điều chỉnh Quy hoạch phân khu Khu trung tâm phía Nam thành phố Huế»).
 * Chỉ nhận dòng sổ tay cùng đồ án (mapid, hoặc số QĐ khi không có mapid), cùng số QĐ, tên liên quan.
 */
export function officialPkCtCiteName(current, { so = null, soTay = [], decision = '', schemeName = '', pickLevel = '' } = {}) {
  const cur = String(current || '').trim();
  const lv = String(pickLevel || '').toLowerCase();
  if (lv !== 'qhpk' && lv !== 'qhct') return cur;
  const fallback = () => {
    let s = expandCiteBodyWords(cur);
    s = s.replace(/^(Quy hoạch (?:phân khu|chi tiết))\s+\1\s+/i, '$1 ');
    s = s.replace(/^(Quy hoạch chi tiết)\s+Quy hoạch,?\s*chi tiết\s+xây dựng\s*[–—-]\s*/i, '$1 xây dựng ');
    s = s.replace(/^(Quy hoạch (?:phân khu|chi tiết))\s+(Điều chỉnh cục bộ)\s+/i, '$2 $1 ');
    return s.replace(/\s+/g, ' ').trim();
  };
  if (/điều chỉnh cục bộ/i.test(`${schemeName} ${cur}`)) return fallback();
  const schemeQd = citeDecisionNumber(decision);
  let row = so && so.ten ? so : null;
  if (row && schemeQd) {
    const rowQd = citeDecisionNumber(row.quyetDinh);
    if (rowQd && rowQd !== schemeQd) row = null;
  }
  if (!row) row = findSoTayRowByDecision(soTay, decision, lv);
  if (!row?.ten) return fallback();
  if (/^QH\s*T[MB]{2}\b/i.test(String(row.ten).trim())) return fallback();
  const official = expandSoTayPkCtCiteName(row.ten);
  if (!official || !citeNameHasPlanTypePrefix(official)) return fallback();
  const kindOfficial = citePlanKind(official);
  if (kindOfficial && kindOfficial !== lv) return fallback();
  if (!citeNamesRelated(cur, official)) return fallback();
  const addsAdjustment = /^điều chỉnh\b/i.test(official) && !/^điều chỉnh\b/i.test(cur);
  if (!citeNameAbbreviated(cur) && !addsAdjustment) return fallback();
  if (citeDropsQualifier(cur, official)) {
    let s = fallback();
    if (addsAdjustment && !/^điều chỉnh\b/i.test(s)) s = `Điều chỉnh ${s.charAt(0).toLocaleLowerCase('vi')}${s.slice(1)}`;
    return s;
  }
  return official;
}

/** Tên in hoa toàn bộ → chữ thường kiểu câu; giữ hoa tên riêng (sau phường/xã/thị trấn/huyện/tỉnh/thành phố/cảng/khu dân cư…). */
const CITE_PROPER_LEAD = new Set(['phường', 'xã', 'thị trấn', 'thị xã', 'huyện', 'tỉnh', 'thành phố', 'cảng', 'đảo', 'núi', 'sông', 'hồ', 'cầu', 'đèo', 'vịnh', 'mũi']);
const CITE_PROPER_STOP = new Set(['và', 'tại', 'thuộc', 'kết', 'với', 'theo', 'của', 'đến', 'giai', 'phía']);
export function sentenceCaseShoutingCiteName(name) {
  let s = String(name || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!s) return s;
  const prefixM = s.match(/^((?:Điều chỉnh(?: cục bộ)?\s+)?Quy hoạch (?:phân khu|chi tiết)(?: xây dựng)?)\s+/i);
  const prefix = prefixM ? prefixM[1] : '';
  let body = prefixM ? s.slice(prefixM[0].length) : s;
  const letters = body.replace(/[^\p{L}]/gu, '');
  const upper = letters.replace(/[^\p{Lu}]/gu, '').length;
  if (letters.length < 12 || upper / letters.length <= 0.6) return s;
  // «(TỈ LỆ 1:500) …» ở đầu phần tên → đưa xuống cuối dạng «(tỷ lệ 1/500)».
  let scaleTail = '';
  const sc = body.match(/^\(\s*(?:tỷ|tỉ)\s*lệ\s*(1\s*[:/]\s*\d[\d.]*)\s*\)\s*/i);
  if (sc) {
    scaleTail = ' (tỷ lệ ' + sc[1].replace(/\s+/g, '').replace(':', '/') + ')';
    body = body.slice(sc[0].length);
  }
  const words = body.toLocaleLowerCase('vi').split(' ');
  let run = 0;
  const out = words.map((w, i) => {
    const bare = w.replace(/^[(«"']+|[),.;:»"']+$/g, '');
    const prevBare = i ? words[i - 1].replace(/[,.;:]+$/, '') : '';
    const prev2 = i > 1 ? words[i - 2].replace(/[,.;:]+$/, '') : '';
    const lead = CITE_PROPER_LEAD.has(bare === '' ? '' : prevBare)
      || ((prevBare === 'cư' && prev2 === 'dân') || (prevBare === 'trấn' && prev2 === 'thị'));
    let cap = i === 0 || lead;
    if (!cap && run > 0 && !CITE_PROPER_STOP.has(bare) && !/^\d/.test(bare)) cap = true;
    if (cap && i !== 0 && CITE_PROPER_STOP.has(bare)) cap = false;
    run = cap && (lead || run > 0 || false) ? run + 1 : (lead ? 1 : 0);
    if (lead) run = 1;
    if (!cap) run = 0;
    const endsPhrase = /[,;.]$/.test(w) || /[–—-]$/.test(w);
    if (endsPhrase) run = 0;
    if (!cap) return w;
    const at = w.search(/\p{L}/u);
    return at < 0 ? w : w.slice(0, at) + w.charAt(at).toLocaleUpperCase('vi') + w.slice(at + 1);
  });
  const joined = (prefix ? prefix + ' ' : '') + out.join(' ') + scaleTail;
  return joined.replace(/\s+/g, ' ').trim();
}

/**
 * QĐ / cơ quan / tên đồ án cho chép lô (sổ tay + schemes).
 * @returns {{ planFullName, agency, coQuan, authority, decision, decisionDate, dvhc, source }}
 */
export function resolveLotCiteMeta({
  tenQH = '',
  slug = '',
  catalogScheme = '',
  mapid = null,
  tenRutGon = '',
  pickLevel = '',
  catalogWards = []
} = {}, { schemes = [], soTay = [] } = {}) {
  const lv = String(pickLevel || '').toLowerCase();
  const citeKey = expandLeadingPlanAbbrev(tenQH);
  const names = namesOfProject({ tenQH: citeKey });
  const tenDayDu = names.tenDayDu || '';
  const rutGon = tenRutGon || names.tenRutGon || '';
  const scheme = schemeForCite(schemes, { slug, catalogScheme, pickLevel: lv, tenQH: citeKey });
  const mid = scheme?.mapid ?? mapid;
  const commune = isQhc10CommuneCite({ pickLevel: lv, tenQH: citeKey, slug });

  const so = commune
    ? findSoTayRowForCite(soTay, {
      tenQH: citeKey,
      tenDayDu,
      tenRutGon: rutGon,
      mapid: mid,
      ma: ''
    })
    : findSoTayRowExact(soTay, { tenQH: citeKey, tenDayDu, mapid: mid, ma: '' });

  let planFullName = '';
  if (lv === 'qhc25') {
    planFullName = QHC25_CITE.planName;
  } else if (commune && so?.ten) {
    planFullName = expandSoTayPlanName(so.ten);
  } else if (lv === 'qhc10' && isQhc10CenterPlan({
    citeKey,
    slug,
    catalogScheme,
    scheme
  })) {
    planFullName = QHC25_CITE.planName;
  } else if (lv === 'qhc10' && scheme?.name) {
    planFullName = formatProjectCiteName(expandLeadingPlanAbbrev(scheme.name), 'qhc10');
  } else {
    planFullName = projectCiteDisplayName(citeKey, lv);
    if (lv === 'qhpk' || lv === 'qhct') {
      planFullName = officialPkCtCiteName(planFullName, {
        so,
        soTay,
        decision: scheme?.decision || so?.quyetDinh || '',
        schemeName: scheme?.name || tenQH,
        pickLevel: lv
      });
      planFullName = sentenceCaseShoutingCiteName(planFullName);
      // Gạch nối giữa hai từ viết thành gạch ngang « – » (giữ nguyên như trước khi chuẩn hóa tên).
      planFullName = planFullName.replace(/\s+-\s+/g, ' – ');
    }
  }

  const schemeFirst = lv === 'qhpk' || lv === 'qhct';
  const centerQhc10 = lv === 'qhc10' && isQhc10CenterPlan({
    citeKey,
    slug,
    catalogScheme,
    scheme
  });
  const decision = schemeFirst
    ? (scheme?.decision || so?.quyetDinh || '')
    : (so?.quyetDinh || scheme?.decision || (lv === 'qhc25' ? QHC25_CITE.decision : '')
      || (centerQhc10 ? QHC25_CITE.decision : ''));
  const decisionDate = schemeFirst
    ? (scheme?.decisionDate || so?.ngay || '')
    : (so?.ngay || scheme?.decisionDate || (lv === 'qhc25' ? QHC25_CITE.decisionDate : '')
      || (centerQhc10 ? QHC25_CITE.decisionDate : ''));

  const issuerDvhc = commune
    ? (issuerDvhcFromCatalogWards(catalogWards, rutGon) || '')
    : '';
  const agencyHit = resolveApprovingAgency({
    coQuan: so?.coQuan || '',
    authority: scheme?.authority || '',
    decision,
    dvhc: issuerDvhc || (commune ? '' : (so?.dvhc || ''))
  });
  return {
    planFullName,
    agency: agencyHit.text,
    coQuan: so?.coQuan || '',
    authority: scheme?.authority || '',
    decision,
    decisionDate,
    dvhc: issuerDvhc || so?.dvhc || '',
    source: agencyHit.source
  };
}

function citeIntroSentence({ project, agency, agencyKnown, number, date, decisionKnown, dateKnown }) {
  if (agencyKnown && decisionKnown && dateKnown) {
    return `đã được ${agency} phê duyệt tại Quyết định số ${number} ngày ${date}`;
  }
  if (agencyKnown && decisionKnown) {
    return `đã được ${agency} phê duyệt tại Quyết định số ${number}`;
  }
  if (agencyKnown) return `đã được ${agency} phê duyệt`;
  return '';
}

export function buildQhc10CiteSentence(input = {}) {
  const project = String(input.projectFullName || '').trim() || MISSING;
  const agencyRaw = String(input.agency || '').trim();
  let agency = agencyRaw && agencyRaw !== UNKNOWN_AGENCY ? agencyRaw : '';
  if (!agency) {
    agency = resolveCiteApprover({
      coQuan: input.coQuan || '',
      authority: input.authority || '',
      decision: input.decisionNo || input.decision || '',
      decisionDate: input.decisionDate || '',
      dvhc: input.dvhc || ''
    });
  }
  const agencyKnown = !!agency;
  const { number, date } = decisionParts(input.decisionNo || input.decision, input.decisionDate);
  const decisionKnown = number !== MISSING;
  const dateKnown = date !== MISSING;
  const land = formatLandUseCiteLower(input.landUse);
  const intro = citeIntroSentence({
    project, agency, agencyKnown, number, date, decisionKnown, dateKnown
  });
  if (intro) {
    return `Theo ${project} ${intro}, khu đất thuộc khu vực có chức năng sử dụng đất là ${land}.`;
  }
  return `Theo ${project}, khu đất thuộc khu vực có chức năng sử dụng đất là ${land}.`;
}

function zonePhraseLower(raw) {
  const s = String(raw || '').trim();
  if (!s) return MISSING;
  return s.charAt(0).toLocaleLowerCase('vi') + s.slice(1);
}

function isQhc10CenterPlan({ citeKey = '', slug = '', catalogScheme = '', scheme = null } = {}) {
  if (citeKey === 'QHC 1/10.000' || isQhcStaticName(citeKey)) return true;
  const sl = String(slug || '').trim();
  if (sl === 'qhc_10000' || sl === 'qhc-trung-tam') return true;
  const cs = String(catalogScheme || '').trim();
  if (cs === 'qhc-trung-tam') return true;
  if (scheme?.catalogScheme === 'qhc-trung-tam') return true;
  const fk = fold(citeKey);
  if (/trung\s*tam/.test(fk) && /1\s*\/\s*10/.test(fk)) return true;
  return false;
}

/** Bỏ dấu thừa cuối mô tả vùng (copy + panel). */
export function sanitizeZoneDescText(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  s = s.replace(/\s*;\s*\)\s*$/u, ')');
  s = s.replace(/[;,.\s…]+$/u, '').trim();
  return s;
}

/** Mô tả vùng trong ngoặc câu chép QHC 1/25.000: chữ thường đầu câu, không dấu thừa. */
export function formatZoneDescForCite(raw) {
  const s = sanitizeZoneDescText(raw);
  if (!s) return '';
  return s.charAt(0).toLocaleLowerCase('vi') + s.slice(1);
}

export function buildQhc25CiteSentence(input = {}) {
  const agency = String(input.agency || '').trim() || QHC25_CITE.agency;
  const { number, date } = decisionParts(
    input.decisionNo || input.decision || QHC25_CITE.decision,
    input.decisionDate || QHC25_CITE.decisionDate
  );
  const zoneRaw = String(input.zoneName || input.landUse || '').trim();
  const zoneLower = zonePhraseLower(zoneRaw);
  const desc = formatZoneDescForCite(input.zoneDesc || '');
  const zonePart = desc ? `${zoneLower} (${desc})` : zoneLower;
  return `Theo ${QHC25_CITE.planName} đã được ${agency} phê duyệt tại Quyết định số ${number} ngày ${date}, ${QHC25_CITE.diagramPhrase}, khu đất thuộc ${zonePart}.`;
}

/** Hệ số SDĐ: một chữ số thập phân, dấu phẩy. */
export function formatCiteFar(raw) {
  if (raw == null || raw === '') return '';
  const n = Number(String(raw).replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(n)) return '';
  return n.toFixed(1).replace('.', ',');
}

function metricOrDots(raw, { asPercent = false, asFloors = false } = {}) {
  if (raw == null || raw === '') return MISSING;
  if (asFloors) {
    const { display } = maxFloorsValue(raw);
    return display || MISSING;
  }
  const n = Number(String(raw).replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(n)) {
    const s = String(raw).trim();
    return s || MISSING;
  }
  let v = n;
  if (asPercent && v <= 1) v = v * 100;
  return formatVnPlanNumber(v) || MISSING;
}

export function buildLotCiteText(input = {}) {
  const base = buildLotCiteBaseText(input);
  const roads = String(input.roadAccessText || '').trim();
  return roads ? base + '\n' + roads : base;
}

function buildLotCiteBaseText(input = {}) {
  const lv = String(input.pickLevel || '').toLowerCase();
  if (lv === 'qhc10') return buildQhc10CiteSentence(input);
  if (lv === 'qhc25') return buildQhc25CiteSentence(input);

  const project = String(input.projectFullName || '').trim() || MISSING;
  const agencyRaw = String(input.agency || '').trim();
  let agency = agencyRaw && agencyRaw !== UNKNOWN_AGENCY ? agencyRaw : '';
  if (!agency) {
    agency = resolveCiteApprover({
      coQuan: input.coQuan || '',
      authority: input.authority || '',
      decision: input.decisionNo || input.decision || '',
      decisionDate: input.decisionDate || '',
      dvhc: input.dvhc || ''
    });
  }
  const agencyKnown = !!agency;
  const { number, date } = decisionParts(input.decisionNo || input.decision, input.decisionDate);
  const decisionKnown = number !== MISSING;
  const dateKnown = date !== MISSING;
  const lot = String(input.lotCode || '').trim() || MISSING;
  const land = formatLandUseCite(input.landUse);
  const coverage = metricOrDots(input.coverage, { asPercent: true });
  const floors = metricOrDots(input.floors, { asFloors: true });
  const far = formatCiteFar(input.far);

  let intro = '';
  if (agencyKnown && decisionKnown && dateKnown) {
    intro = `đã được ${agency} phê duyệt tại Quyết định số ${number} ngày ${date}`;
  } else if (agencyKnown && decisionKnown) {
    intro = `đã được ${agency} phê duyệt tại Quyết định số ${number}`;
  } else if (agencyKnown) {
    intro = `đã được ${agency} phê duyệt`;
  }
  const header = intro
    ? `Theo ${project} ${intro}, khu đất ký hiệu ${lot} có thông tin quy hoạch như sau:`
    : `Theo ${project}, khu đất ký hiệu ${lot} có thông tin quy hoạch như sau:`;

  const bullets = [];
  if (land) bullets.push(`- Chức năng sử dụng đất: ${land}`);
  if (coverage !== MISSING) bullets.push(`- Mật độ xây dựng: ≤ ${coverage} %`);
  if (floors !== MISSING) bullets.push(`- Tầng cao xây dựng: ≤ ${floors} tầng`);
  if (far) bullets.push(`- Hệ số sử dụng đất: ≤ ${far} lần`);
  if (!bullets.length) return header;
  const punctuated = bullets.map((line, i) => (
    i === bullets.length - 1 ? `${line}.` : `${line};`
  ));
  return `${header}\n${punctuated.join('\n')}`;
}

export function summarizeAgencySources(rows) {
  const counts = {
    byText: Object.create(null),
    unknown: 0,
    fromField: 0,
    fromDecision: 0,
    total: 0
  };
  for (const r of Array.isArray(rows) ? rows : []) {
    const hit = resolveApprovingAgency(r);
    counts.total += 1;
    counts.byText[hit.text] = (counts.byText[hit.text] || 0) + 1;
    if (!hit.certain || hit.text === UNKNOWN_AGENCY) counts.unknown += 1;
    if (hit.source === 'coQuan' || hit.source === 'authority') counts.fromField += 1;
    else if (hit.source === 'decision') counts.fromDecision += 1;
  }
  return counts;
}
