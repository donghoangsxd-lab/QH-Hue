// Phân nhóm dự án kêu gọi đầu tư (sheet 15-DA) theo lĩnh vực / tên.
// groupId admin (override) luôn thắng quy tắc tự động (sau khi map legacy).
// Droplist F: «Toàn bộ dự án» (all) rồi từng nhóm chi tiết.

/** Tab droplist: hiện mọi dự án / mọi ranh (không phải nhóm admin). */
export const INVEST_TAB_ALL = 'all';

export const INVEST_GROUPS = [
  { id: 'sangon', label: 'Sân gôn', title: 'Sân gôn' },
  { id: 'dulich', label: 'Khu du lịch', title: 'Khu du lịch' },
  { id: 'thuongmai', label: 'Dịch vụ thương mại', title: 'Dịch vụ thương mại' },
  { id: 'khu_cn', label: 'Khu công nghiệp', title: 'Khu công nghiệp' },
  { id: 'cum_cn', label: 'Cụm công nghiệp', title: 'Cụm công nghiệp' },
  { id: 'cnc', label: 'Công nghệ cao', title: 'Công nghệ cao' },
  { id: 'nangluong', label: 'Công trình năng lượng', title: 'Công trình năng lượng' },
  { id: 'khu_dt', label: 'Khu đô thị', title: 'Khu đô thị' },
  { id: 'kdc_nt', label: 'Khu dân cư nông thôn', title: 'Khu dân cư nông thôn' },
  { id: 'noxh', label: 'Nhà ở xã hội', title: 'Nhà ở xã hội' },
  { id: 'chungcu_tm', label: 'Chung cư thương mại', title: 'Chung cư thương mại' },
  { id: 'nongnghiep', label: 'Nông nghiệp', title: 'Nông nghiệp' },
  { id: 'yte', label: 'Y tế', title: 'Y tế' },
  { id: 'vanhoa', label: 'Văn hóa', title: 'Văn hóa' },
  { id: 'giaoduc', label: 'Giáo dục', title: 'Giáo dục' },
  { id: 'giaothong', label: 'Công trình giao thông', title: 'Công trình giao thông' },
  { id: 'congvien', label: 'Công viên', title: 'Công viên' },
  { id: 'htkt_khac', label: 'Công trình hạ tầng khác', title: 'Công trình hạ tầng khác' },
  { id: 'khac', label: 'Dự án khác', title: 'Dự án khác' },
  // Bucket vòng đời (phác thảo → dự án); không suy ra từ lĩnh vực / tên.
  { id: 'dangnghien', label: 'Đang nghiên cứu', title: 'Đang nghiên cứu' }
];

/**
 * Id nhóm cũ → nhóm hiện tại khi vẫn một-một.
 * Nhóm đã tách (dulich_tm, cnc_dien, vanhoaxahoi) không map: bỏ override để phân lại theo tên.
 */
export const INVEST_GROUP_LEGACY = {
  dvtm: 'thuongmai',
  'dvtm-khac': 'thuongmai',
  xang: 'thuongmai',
  khachsan: 'dulich',
  congnghiep: 'khu_cn',
  khudothi: 'khu_dt',
  chungcu: 'chungcu_tm',
  benxe: 'giaothong',
  baido: 'giaothong'
};

const GROUP_IDS = new Set(INVEST_GROUPS.map(g => g.id));

export function normalizeInvestGroupId(id) {
  const raw = String(id || '');
  const mapped = INVEST_GROUP_LEGACY[raw] || raw;
  return GROUP_IDS.has(mapped) ? mapped : '';
}

export function isInvestGroupId(id) {
  return !!normalizeInvestGroupId(id);
}

export function investGroupLabel(id) {
  const key = normalizeInvestGroupId(id) || 'khac';
  return INVEST_GROUPS.find(g => g.id === key)?.label || 'Dự án khác';
}

/**
 * Chỉ tiêu quy mô theo nhóm (cột bảng F). Nhóm không liệt kê → chỉ diện tích.
 * valueKey Admin: sheet._quyMo (số); _quyMoUnit đồng bộ đơn vị khi lưu.
 */
export const INVEST_SCALE = {
  nangluong: { label: 'Công suất', unit: 'MW', parse: /(\d+(?:[.,]\d+)?)\s*MW/i },
  chungcu_tm: { label: 'Căn hộ', unit: 'căn', parse: /(\d+(?:[.,]\d+)?)\s*căn/i },
  noxh: { label: 'Căn hộ', unit: 'căn', parse: /(\d+(?:[.,]\d+)?)\s*căn/i },
  khu_dt: { label: 'Dân số', unit: 'người', parse: /(\d+(?:[.,]\d+)?)\s*(?:người|dân(?:\s*số)?)/i },
  kdc_nt: { label: 'Dân số', unit: 'người', parse: /(\d+(?:[.,]\d+)?)\s*(?:người|dân(?:\s*số)?)/i },
  giaothong: { label: 'Số chỗ', unit: 'chỗ', parse: /(\d+(?:[.,]\d+)?)\s*chỗ/i },
  sangon: { label: 'Quy mô', unit: 'lỗ', parse: /(\d+)\s*lỗ/i }
};

const KML_SCALE_KEY = /công\s*suất|\bmw\b|căn|dân\s*số|chỗ|quy\s*mô|công\s*suat/i;

export function investScaleOf(groupId) {
  const id = normalizeInvestGroupId(groupId);
  return id && INVEST_SCALE[id] ? INVEST_SCALE[id] : null;
}

function parseScaleNumber(raw) {
  let s = String(raw || '').replace(/\s/g, '');
  if (!s) return null;
  // 12.000 / 1.234.567,5 (VN) hoặc 12,000.5 (US)
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Lấy số từ chuỗi theo regex nhóm (tên / KML / ô Admin). */
export function parseInvestScaleText(text, groupId) {
  const spec = investScaleOf(groupId);
  if (!spec || !text) return null;
  const m = String(text).match(spec.parse);
  if (!m) return null;
  return parseScaleNumber(m[1]);
}

/**
 * Ưu tiên: Admin `_quyMo` → ExtendedData KML → parse tên.
 * Trả về { value, unit, label, source } hoặc null nếu nhóm không có cột / thiếu số.
 */
export function pickInvestScale({ groupId, sheet, title, kml } = {}) {
  const spec = investScaleOf(groupId);
  if (!spec) return null;
  const adminRaw = sheet && sheet._quyMo != null ? String(sheet._quyMo).trim() : '';
  if (adminRaw) {
    const n = parseScaleNumber(adminRaw) ?? parseInvestScaleText(adminRaw, groupId);
    if (n != null) {
      return {
        value: n,
        unit: String(sheet._quyMoUnit || spec.unit),
        label: spec.label,
        source: 'admin'
      };
    }
  }
  if (kml && typeof kml === 'object') {
    for (const [key, val] of Object.entries(kml)) {
      if (!KML_SCALE_KEY.test(key) && !spec.parse.test(String(val))) continue;
      const n = parseInvestScaleText(`${key} ${val}`, groupId) ?? parseScaleNumber(val);
      if (n != null) return { value: n, unit: spec.unit, label: spec.label, source: 'kml' };
    }
  }
  const fromName = parseInvestScaleText(title || '', groupId);
  if (fromName != null) return { value: fromName, unit: spec.unit, label: spec.label, source: 'name' };
  return { value: null, unit: spec.unit, label: spec.label, source: '' };
}

export function formatInvestScale(scale) {
  if (!scale) return '—';
  if (scale.value == null || !Number.isFinite(scale.value)) return '—';
  const n = scale.value;
  const text = Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
  return scale.unit ? `${text} ${scale.unit}` : text;
}

function field(row, re) {
  if (!row) return '';
  const key = Object.keys(row).find(k => re.test(k) && !String(k).startsWith('_'));
  return key ? String(row[key] || '').replace(/\s+/g, ' ').trim() : '';
}

/**
 * row: dòng sheet (có thể null). name: tên dự án dự phòng.
 * override: groupId admin đã lưu (nếu hợp lệ / legacy thì trả về id chuẩn hóa).
 */
export function classifyInvestGroup(row, name, override) {
  const forced = normalizeInvestGroupId(override);
  if (forced) return forced;
  const lv = field(row, /lĩnh vực/i).toLowerCase();
  const ten = String(name || field(row, /tên dự án/i) || '').toLowerCase();

  // Tên cụ thể trước lĩnh vực (ưu tiên tách từ «Dự án khác» / nhóm thô cũ).
  // Không dùng \\b quanh chữ có dấu (JS coi «ư/ộ» là non-word).
  if (/sân\s*gôn|sân\s*golf|golf/.test(ten)) return 'sangon';
  if (/bến\s*xe|cảng\s*biển|bến\s*số|bãi\s*đỗ|bãi\s*đậu|đỗ\s*xe|đậu\s*xe|bãi\s*xe/.test(ten)) return 'giaothong';
  if (/công\s*viên/.test(ten)) return 'congvien';
  // Trung tâm / dịch vụ tổng hợp (HTKT hoặc tên) → dịch vụ thương mại, không phải hạ tầng khác.
  if (/trung\s*tâm\s*dịch\s*vụ|dịch\s*vụ\s*tổng\s*hợp|dịch\s*vụ\s*ô\s*tô|kho\s*bãi/.test(ten)) {
    return 'thuongmai';
  }

  if (/nhà\s*máy\s*nước|nhà\s*máy\s*xử\s*lý\s*nước/.test(ten)) return 'htkt_khac';
  if (/nhà\s*máy\s*điện|điện\s*mặt\s*trời|điện\s*gió|nhiệt\s*điện|điện\s*khí|thủy\s*điện|điện\s*rác|\blng\b|khí\s*hóa\s*lỏng/.test(ten)
    && !(/khu\s*du\s*lịch|nghỉ\s*dưỡng/.test(ten) && !/nhà\s*máy/.test(ten))) {
    return 'nangluong';
  }
  if (/cụm\s*công\s*nghiệp|ccn\b/.test(ten)) return 'cum_cn';
  if (/khu\s*công\s*nghiệp|kcn\b/.test(ten)) return 'khu_cn';

  if (/nhà\s*ở\s*xã\s*hội|noxh|nhà\s*ở\s*cho\s*thuê|ký\s*túc\s*xá/.test(ten)) return 'noxh';
  if (/chung\s*cư|căn\s*hộ/.test(ten)) return 'chungcu_tm';
  if (/khu\s*dân\s*cư\s*nông\s*thôn|dân\s*cư\s*nông\s*thôn/.test(ten)) return 'kdc_nt';
  if (/khu\s*dân\s*cư/.test(ten) && !/đô\s*thị/.test(ten)) return 'kdc_nt';
  if (/khu\s*đô\s*thị|kdt\b|khu\s*tái\s*định\s*cư/.test(ten)) return 'khu_dt';
  if (/nhà\s*ở|nhà\s*liền\s*kề|nhà\s*thấp\s*tầng/.test(ten)) return 'khu_dt';

  if (/bệnh\s*viện|trạm\s*y\s*tế|phòng\s*khám/.test(ten)) return 'yte';
  if (/trường\s*học|trường\s*mầm|đại\s*học|mầm\s*non/.test(ten)) return 'giaoduc';
  if (/khách\s*sạn|hotel|khu\s*du\s*lịch|nghỉ\s*dưỡng|resort/.test(ten)) return 'dulich';
  if (/bảo\s*tàng|nhà\s*văn\s*h[oó]a|cung\s*văn\s*h[oó]a|thể\s*thao|trung\s*tâm\s*văn\s*h[oó]a/.test(ten)) {
    return 'vanhoa';
  }
  if (/thương\s*mại|siêu\s*thị|trung\s*tâm\s*thương\s*mại|cửa\s*hàng\s*xăng|kho\s*xăng|petrol/.test(ten)) {
    return 'thuongmai';
  }

  // Lĩnh vực trước «công nghệ cao» chung (nông nghiệp / y tế CNC vẫn về đúng ngành).
  if (/nông nghiệp/.test(lv)) return 'nongnghiep';
  if (/y tế/.test(lv)) return 'yte';
  if (/giáo dục|đào tạo/.test(lv)) return 'giaoduc';
  if (/văn h[oó]a|thể thao/.test(lv)) return 'vanhoa';
  if (/năng lượng/.test(lv)) return 'nangluong';
  if (/công nghệ thông tin|cntt/.test(lv)) return 'cnc';
  if (/công\s*nghệ\s*cao|khu\s*công\s*nghệ|công\s*nghệ\s*số|phần\s*mềm|công nghệ thông tin/.test(ten)) {
    return 'cnc';
  }
  if (/công nghiệp/.test(lv)) {
    if (/cụm/.test(ten) || /cụm/.test(lv)) return 'cum_cn';
    return 'khu_cn';
  }
  // Lĩnh vực hỗn hợp (nhiều ngành nối ;) giữ «Dự án khác» trừ khi tên đã khớp nhóm cụ thể ở trên.
  if (/;/.test(lv) && /bđs|bất động sản/.test(lv) && /thương mại|dịch vụ|du lịch/.test(lv)) return 'khac';
  if (/bất động sản|^đô thị$/.test(lv) || /đô thị/.test(lv)) return 'khu_dt';
  if (/thương mại|du lịch|dịch vụ/.test(lv) && !/dịch vụ đô thị/.test(lv)) {
    if (/du lịch/.test(lv) && !/thương mại|dịch vụ/.test(lv)) return 'dulich';
    if (/khu\s*du\s*lịch|nghỉ\s*dưỡng|resort|khách\s*sạn/.test(ten)) return 'dulich';
    return 'thuongmai';
  }

  if (/cảng biển|giao thông/.test(lv)) return 'giaothong';
  if (/hạ tầng kỹ thuật|dịch vụ đô thị/.test(lv)) return 'htkt_khac';

  return 'khac';
}
