/**
 * Văn bản chép thông tin quy hoạch lô: hàm thuần, không đụng DOM/mạng.
 * Cơ quan phê duyệt lấy từ catalog/sổ tay; chỉ suy từ số QĐ khi chắc chắn.
 */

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

/** Tên đã bắt đầu bằng «Quy hoạch» thì không thêm tiền tố nữa. */
function citeProjectPhrase(project) {
  const name = String(project || '').trim() || MISSING;
  if (fold(name).startsWith('quy hoach')) return name;
  return `Quy hoạch ${name}`;
}

export function buildLotCiteText(input = {}) {
  const project = String(input.projectFullName || '').trim() || MISSING;
  const agencyRaw = String(input.agency || '').trim();
  const agencyKnown = agencyRaw && agencyRaw !== UNKNOWN_AGENCY;
  const { number, date } = decisionParts(input.decisionNo || input.decision, input.decisionDate);
  const decisionKnown = number !== MISSING;
  const dateKnown = date !== MISSING;
  const lot = String(input.lotCode || '').trim() || MISSING;
  const land = landUseForCite(input.landUse);
  const coverage = metricOrDots(input.coverage, { asPercent: true });
  const floors = metricOrDots(input.floors, { asFloors: true });
  const far = metricOrDots(input.far);

  // Dòng quyết định: chỉ in khi biết cơ quan — tránh "UBND ..." hoặc "ngày ..."
  let intro = '';
  if (agencyKnown && decisionKnown && dateKnown) {
    intro = `đã được ${agencyRaw} phê duyệt tại Quyết định số ${number} ngày ${date}`;
  } else if (agencyKnown && decisionKnown) {
    intro = `đã được ${agencyRaw} phê duyệt tại Quyết định số ${number}`;
  } else if (agencyKnown) {
    intro = `đã được ${agencyRaw} phê duyệt`;
  }
  const header = intro
    ? `Theo ${citeProjectPhrase(project)} ${intro}, khu đất ký hiệu ${lot} có thông tin quy hoạch như sau:`
    : `Theo ${citeProjectPhrase(project)}, khu đất ký hiệu ${lot} có thông tin quy hoạch như sau:`;

  const lines = [header, ''];
  if (land !== MISSING) lines.push(`- Chức năng sử dụng đất: ${land}`, '');
  if (coverage !== MISSING) lines.push(`- Mật độ xây dựng tối đa: ${coverage} %`);
  if (floors !== MISSING) lines.push(`- Tầng cao xây dựng tối đa: ${floors} tầng`);
  if (far !== MISSING) lines.push(`- Hệ số sử dụng đất tối đa: ${far} lần`);
  while (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n');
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
