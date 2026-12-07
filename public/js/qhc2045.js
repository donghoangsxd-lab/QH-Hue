// Đồ án Quy hoạch chung đô thị Thừa Thiên Huế đến năm 2045, tầm nhìn đến năm 2065 (gServer mapid 21817): đồ án cũ đang được
// điều chỉnh thành QHC thành phố Huế (generalPlan.js), tạm đưa lên để tra cứu. Dữ liệu tĩnh dựng bằng scripts/build-qhc2045.js.
// Không phụ thuộc DOM / Leaflet: lớp bản đồ và luồng khu vực trung tâm ở qhc2045Layer.js.
import { CORE_AREAS } from './generalPlan.js';
import { formatPlanArea } from './utils.js';

// Nút bảng trên dòng «QHC đô thị TTHuế 2045 (Trung tâm)»: projectReview.js mở cơ cấu đất và chỉ tiêu
export const QHC_CENTER_INFO_EVENT = 'qh:qhc-center-info';

export const QHC2045 = {
  name: 'Quy hoạch chung đô thị Thừa Thiên Huế đến năm 2045, tầm nhìn đến năm 2065',
  short: 'QHC đô thị TT Huế 2045',
  status: 'Đang điều chỉnh',
  statusNote: 'Đồ án cũ đang điều chỉnh để khớp hệ thống đô thị theo Quyết định 756/QĐ-UBND; vùng lõi trung tâm cũ chưa phủ hết Hóa Châu, Mỹ Thượng.',
  source: 'gServer gis21.hue.gov.vn, bản đồ 21817',
  urls: {
    land: 'data/qhc2045/sdd.json',
    frame: 'data/qhc2045/khung.json',
    vision: 'data/qhc2045/dinhhuong.json',
    road10: 'data/qhc2045/giaothong10.json',
    road25: 'data/qhc2045/giaothong25.json'
  }
};

/** Quy mô QHC 1/10.000 khu vực đô thị trung tâm (khác chỉ tiêu QĐ 108 của lớp 1/25.000). */
export const QHC10_CENTER_BRIEF = {
  dienTichHa: '108.650',
  danSo2030: '850 nghìn người',
  danSo2045: '1.010 nghìn người'
};

/** Lớp tĩnh QHC đô thị (1/25.000 + 1/10.000 trung tâm): không phải đồ án nhập trong catalog. */
export function isQhcStaticName(name) {
  const n = String(name || '').trim();
  if (!n) return false;
  if (n === QHC2045.short || n === QHC2045.name) return true;
  return /qhc đô thị TT\s*Huế 2045/i.test(n) || /qhc đô thị Thừa Thiên Huế/i.test(n);
}

// Đô thị trung tâm: bấm vào đây ở màn hình toàn thành phố thì mở QHC 1/10.000 thay vì chọn phường
const CENTER_IDS = ['trung-tam', 'hoa-chau', 'my-thuong'];
export const CENTER_AREAS = CORE_AREAS.filter(a => CENTER_IDS.includes(a.id));
export const CENTER_UNITS = CENTER_AREAS.flatMap(a => a.units);
// Phạm vi 1/10.000 của đồ án cũ (4 tiểu vùng A1–A4) gồm cả Hương Thủy, Hương Trà: danh sách phường, xã gom theo khu vực vùng lõi
export const CORE_GROUPS = CORE_AREAS.map(a => ({ id: a.id, name: a.short, cls: a.cls, units: a.units }));
// Ranh phường ghi tên đầy đủ ("Phường Thuận Hóa"), danh sách vùng lõi ghi tên gọn: so khớp theo tên gọn
export const bareWard = (n) => String(n || '').trim().replace(/^(Phường|Xã|Thị trấn)\s+/i, '');
const coreSet = new Set(CORE_GROUPS.flatMap(g => g.units).map(bareWard));
/** Phường, xã thuộc phạm vi 1/10.000 (vùng lõi, gồm cả Hóa Châu, Mỹ Thượng mở rộng theo QĐ 756) */
export const isCoreWard = (n) => coreSet.has(bareWard(n));

export const ZONE_NAMES = { DD: 'Khu đất dân dụng', NDD: 'Khu đất ngoài dân dụng', NNK: 'Nông nghiệp và chức năng khác' };
const ZONE_TONE = { DD: '#f59e0b', NDD: '#a855f7', NNK: '#65a30d' };
// Lớp TT16 theo giai đoạn: hiện trạng viền mảnh, ngắn hạn viền liền, dài hạn viền nét đứt (frameStyle trong tt16Symbols.js)
export const STAGE_LAYERS = ['HT', 'QHDD', 'QHDH'];

// Ba giai đoạn lô trung tâm luôn bật cùng lúc (một bản đồ QH): S0 giữ nguyên PA, S1 đến 2030, S2 đến 2045.
// Không còn tab lọc giai đoạn trên panel.
const landStages = new Set([0, 1, 2]);
export function qhcLandStageOn(index) {
  const n = Number(index);
  if (!Number.isInteger(n) || n < 0 || n > 2) return true;
  return landStages.has(n);
}
export function setQhcLandStage(index, on) {
  const n = Number(index);
  if (!Number.isInteger(n) || n < 0 || n > 2) return;
  // Khóa đủ 0/1/2: không cho tắt từng giai đoạn (UI đã bỏ tab).
  if (on) landStages.add(n);
  if (landStages.size < 3) {
    landStages.add(0);
    landStages.add(1);
    landStages.add(2);
  }
}
/** Nhãn giai đoạn lô trung tâm (popup): S0 giữ nguyên PA · S1 đến 2030 · S2 đến 2045 */
export const QHC_STAGE_LABELS = ['Giữ nguyên PA', 'QH đến 2030', 'QH đến 2045'];

const foldFramePt = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();

/** Điểm chức năng khung 1/10.000: boat = bến thuyền, parking = bãi đỗ xe; '' = chấm thường. */
export function framePointKind(name) {
  const t = foldFramePt(name);
  if (/ben[- ]?thuyen|(^|[^a-z])thuyen([^a-z]|$)/.test(t)) return 'boat';
  if (/bai[- ]?do[- ]?xe|do[- ]?xe|\bparking\b/.test(t)) return 'parking';
  return '';
}

const FRAME_PT_GLYPH = {
  boat: '<g fill="none" stroke="C" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><path d="M12 5.2v10.2"/><path fill="C" stroke="none" d="M12.5 5.6 17.8 13.2H12.5z"/><path fill="C" stroke="none" d="M11.5 7.2 7.4 13.2h4.1z"/><path fill="C" stroke="none" d="M6.2 16.4h11.6l-1.4 2.2H7.6z"/></g>',
  parking: '<text x="12" y="16.6" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="13" font-weight="700" fill="C">P</text>'
};

/** SVG vòng tròn + thuyền buồm / chữ P (điểm chức năng QHC 1/10.000). */
export function framePointSvg(kind, planned = false) {
  if (!FRAME_PT_GLYPH[kind]) return '';
  const stroke = planned ? '#ea580c' : '#0f172a';
  const ink = planned ? '#c2410c' : (kind === 'boat' ? '#0369a1' : '#0f172a');
  const dash = planned ? ' stroke-dasharray="2.4 1.8"' : '';
  const glyph = FRAME_PT_GLYPH[kind].replaceAll('C', ink);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" class="qhc-pt-svg" aria-hidden="true"><circle cx="12" cy="12" r="10.4" fill="#fff" stroke="${stroke}" stroke-width="1.6"${dash}/>${glyph}</svg>`;
}

// Mã chucnangsudungdat → khóa ký hiệu TT16 (Mục 02 QHC, thiếu thì mượn khóa Mục 04). Nhãn theo chú giải lớp
// "Chức năng sử dụng đất" của bản đồ 21817 trên gServer. zone: khóa riêng khi cùng mã nằm ở khu khác.
// Dự trữ phát triển và khu công nghệ cao không có ký hiệu TT16: chỉ tô màu (tone).
export const LAND_CODES = {
  2: { key: 'C-DVCC', label: 'Đất dịch vụ - công cộng đô thị' },
  3: { key: 'C-HH', label: 'Đất hỗn hợp' },
  4: { key: 'C-CQDT', label: 'Đất cơ quan, trụ sở đô thị', zone: { NDD: 'C-CQ' } },
  5: { key: 'C-CXDT', label: 'Đất cây xanh sử dụng công cộng đô thị' },
  6: { key: 'C-HTDT', label: 'Đất hạ tầng kỹ thuật khác cấp đô thị' },
  7: { key: 'C-CN', label: 'Đất sản xuất công nghiệp, kho tàng' },
  8: { key: 'SX-VL', label: 'Đất khai thác, chế biến khoáng sản, sản xuất vật liệu xây dựng' },
  9: { key: 'C-DT', label: 'Đất trung tâm đào tạo nghiên cứu' },
  10: { key: '9-TM', label: 'Đất thương mại dịch vụ' },
  12: { key: 'C-DL', label: 'Đất dịch vụ, du lịch' },
  13: { key: 'C-YT', label: 'Đất trung tâm y tế' },
  14: { key: 'C-VHTT', label: 'Đất trung tâm văn hóa, thể dục thể thao' },
  15: { key: 'C-CXHC', label: 'Đất cây xanh sử dụng hạn chế' },
  16: { key: 'C-CXCD', label: 'Đất cây xanh chuyên dụng' },
  17: { key: 'C-DTTG', label: 'Đất di tích, tôn giáo' },
  19: { key: 'C-AN', label: 'Đất an ninh' },
  20: { key: 'C-QP', label: 'Đất quốc phòng' },
  21: { key: 'C-HTNG', label: 'Đất hạ tầng kỹ thuật khác ngoài đô thị' },
  22: { key: 'NTR', label: 'Đất nghĩa trang' },
  23: { key: 'C-NN', label: 'Đất sản xuất nông nghiệp' },
  24: { key: 'C-RDD', label: 'Đất lâm nghiệp rừng đặc dụng' },
  25: { key: 'C-RPH', label: 'Đất lâm nghiệp rừng phòng hộ' },
  26: { key: 'C-RSX', label: 'Đất lâm nghiệp rừng sản xuất' },
  29: { key: 'C-HO', label: 'Hồ, ao, đầm' },
  30: { key: 'C-SS', label: 'Sông, suối, kênh, rạch' },
  31: { key: 'C-MNB', label: 'Mặt nước ven biển' },
  32: { key: 'C-GTDN', label: 'Đất giao thông', zone: { DD: 'C-GTDT' } },
  33: { key: 'C-VHTT', label: 'Đất cây xanh thể dục thể thao' },
  34: { key: null, tone: '#c8b48a', label: 'Đất dự trữ phát triển' },
  35: { key: null, tone: '#4f46e5', label: 'Đất khu công nghệ cao' },
  40: { key: 'C-DVO', label: 'Đất đơn vị ở' },
  41: { key: 'C-GTDN', label: 'Đất giao thông đối ngoại' }
};

/** { key, label, tone } của một lô: key = khóa TT16 (null khi mã không có ký hiệu hoặc chưa có trong bảng) */
export function landOf(zone, code) {
  const hit = LAND_CODES[code];
  if (hit) return { key: (hit.zone && hit.zone[zone]) || hit.key, label: hit.label, tone: hit.tone || null };
  return { key: null, label: `Mã ${code} · ${ZONE_NAMES[zone] || zone}`, tone: ZONE_TONE[zone] || '#94a3b8' };
}

// Màu đặc «Bãi bồi, bãi cát» trên sơ đồ 1/25.000. Cấp 1/10.000, 1/2.000, 1/500 dùng lại (khóa BBC trong tt16Symbols.js).
export const SAND_COLOR = '#fde68a';

// Sơ đồ tổ chức không gian 1/25.000: màu theo tên khu vực phát triển (tên lấy từ dữ liệu, so khớp theo cụm từ)
const VISION_COLORS = [
  [/có kiểm soát/i, '#fcd34d'],
  [/phát triển đô thị/i, '#f59e0b'],
  [/hỗn hợp/i, '#ea580c'],
  [/công cộng|dịch vụ cấp vùng/i, '#ef4444'],
  [/hoàng thành|di tích|tôn giáo/i, '#9f1239'],
  [/nghiên cứu|đào tạo/i, '#0284c7'],
  [/du lịch/i, '#e879f9'],
  [/công nghiệp|công nghệ cao/i, '#7c3aed'],
  [/quốc phòng|an ninh/i, '#4d7c0f'],
  [/nghĩa trang|hạ tầng kỹ thuật/i, '#64748b'],
  [/khoáng sản/i, '#6366f1'],
  [/dân cư nông thôn/i, '#a3a35a'],
  [/nông nghiệp/i, '#a3e635'],
  [/rừng phòng hộ/i, '#2f6b5e'],
  [/rừng đặc dụng/i, '#155e75'],
  [/rừng sản xuất/i, '#3f7f4f'],
  [/bãi bồi|bãi cát/i, SAND_COLOR],
  [/dự trữ/i, '#d6d3d1'],
  [/giao thông/i, '#9ca3af']
];
export const visionColor = (name) => (VISION_COLORS.find(([re]) => re.test(name || '')) || [null, '#cbd5e1'])[1];

export const WATER_KINDS = [
  { label: 'Mặt nước (sông, suối, kênh, đầm)', color: '#3b82f6' },
  { label: 'Khu vực nuôi trồng thủy sản', color: '#38bdf8' },
  { label: 'Mặt nước biển', color: '#1e3a8a' }
];
export const GREEN_COLOR = '#22c55e';

// Sơ đồ 1/25.000 vẽ vùng chức năng (L v, gồm rừng), rồi mặt nước nội địa (L n, k khác 2), rồi cây xanh (L x) lên trên.
// Mặt nước biển (k = 2) không vẽ và không có trong chú giải. Ranh (L r) là đường, định hướng (L d) là điểm.
const VISION_PARCEL_RANK = { v: 0, n: 1, x: 2 };

/** Vùng diện đưa vào đối chiếu thửa QHC 1/25.000. Biển, ranh và điểm định hướng không tính. */
export function isVisionParcelZone(feature) {
  const p = feature?.properties;
  const type = feature?.geometry?.type;
  if (!p || (type !== 'Polygon' && type !== 'MultiPolygon')) return false;
  if (p.L === 'v' || p.L === 'x') return true;
  return p.L === 'n' && Number(p.k) !== 2;
}

/** Thứ tự dưới → trên, khớp lớp vẽ. analyzeParcelZones lấy phần tử sau làm lớp trên. */
export function visionParcelFeatures(features) {
  const kept = [];
  (features || []).forEach((f, i) => {
    if (isVisionParcelZone(f)) kept.push({ f, i });
  });
  kept.sort((a, b) => (VISION_PARCEL_RANK[a.f.properties.L] - VISION_PARCEL_RANK[b.f.properties.L]) || (a.i - b.i));
  return kept.map(x => x.f);
}

/** { label, color, key, name, sub, desc, file } cho một vùng 1/25.000. Cây xanh một màu chú giải; mặt nước theo WATER_KINDS. */
export function classifyVisionParcel(feature, cats) {
  const p = feature?.properties || {};
  if (p.L === 'x') {
    return {
      label: 'Không gian cây xanh', color: GREEN_COLOR, key: '',
      name: 'Không gian cây xanh', sub: '', desc: '', file: QHC2045.short
    };
  }
  if (p.L === 'n') {
    const kind = WATER_KINDS[Number(p.k)] || WATER_KINDS[0];
    const name = p.n ? String(p.n).trim() : kind.label;
    return {
      label: kind.label, color: kind.color, key: '',
      name, sub: name !== kind.label ? kind.label : '', desc: '', file: QHC2045.short
    };
  }
  const zone = cats?.zones?.[p.k] || 'Khác';
  const name = p.n || zone;
  return {
    label: zone, color: visionColor(zone), key: '',
    name, sub: name !== zone ? zone : '', desc: cats?.funcs?.[p.f] || '', file: QHC2045.short
  };
}

// Chú giải sơ đồ 1/25.000 (tab Chú giải, bộ QHC25): nhãn bỏ tiền tố "Khu vực" của dữ liệu, màu khớp visionColor
const zoneRows = (labels) => labels.map(label => ({ label, color: visionColor(label) }));
export const VISION_LEGEND_GROUPS = [
  ['Phát triển đô thị, dân cư', zoneRows(['Phát triển đô thị', 'Phát triển đô thị có kiểm soát', 'Đất hỗn hợp', 'Dân cư nông thôn', 'Dự trữ phát triển'])],
  ['Công cộng, dịch vụ, di sản', zoneRows(['Công cộng - dịch vụ cấp vùng, cấp tỉnh', 'Nghiên cứu, đào tạo cấp vùng, cấp tỉnh', 'Phát triển du lịch tập trung', 'Hoàng thành, di tích, tôn giáo'])],
  ['Công nghiệp, hạ tầng, quốc phòng', zoneRows(['Phát triển công nghiệp và công nghệ cao', 'Khai thác khoáng sản', 'Giao thông', 'Nghĩa trang và đầu mối hạ tầng kỹ thuật', 'Quốc phòng - an ninh'])],
  ['Nông nghiệp, lâm nghiệp', zoneRows(['Nông nghiệp và phát triển nông thôn', 'Rừng đặc dụng', 'Rừng phòng hộ', 'Rừng sản xuất', 'Bãi bồi, bãi cát'])],
  ['Mặt nước, cây xanh', [...WATER_KINDS.slice(0, 2), { label: 'Không gian cây xanh', color: GREEN_COLOR }]]
];

// Ranh giới khu vực (đường không gian): nét theo loại ranh. Không vàng — trùng ranh phường xã và ranh đô thị loại I
const LINE_STYLES = [
  [/đô thị trung tâm/i, { color: '#38bdf8', weight: 3.5, dashArray: null }],
  [/trung tâm đô thị/i, { color: '#f97316', weight: 2.5, dashArray: null }],
  [/phát triển đô thị/i, { color: '#ef4444', weight: 2, dashArray: '8 5' }],
  [/kiểm soát đô thị/i, { color: '#f472b6', weight: 2, dashArray: '8 5' }],
  [/đô thị hóa/i, { color: '#fb923c', weight: 2, dashArray: '4 4' }],
  [/nông thôn có kiểm soát/i, { color: '#65a30d', weight: 1.8, dashArray: '10 4 2 4' }],
  [/nông thôn/i, { color: '#84cc16', weight: 1.8, dashArray: '4 4' }],
  [/công nghiệp/i, { color: '#8b5cf6', weight: 2, dashArray: '6 4' }],
  [/khu kinh tế/i, { color: '#06b6d4', weight: 2.5, dashArray: '12 4' }],
  [/khoáng sản/i, { color: '#64748b', weight: 1, dashArray: '3 3' }]
];
export const visionLineStyle = (name) => (LINE_STYLES.find(([re]) => re.test(name || '')) || [null, { color: '#e2e8f0', weight: 1.5, dashArray: '4 4' }])[1];

/** Hecta: thuộc tính a (ha) nếu > 0, không thì diện tích địa đo areaM2 / 10.000. */
export function zoneAreaHa(properties, areaM2) {
  const attr = Number(properties && properties.a);
  if (attr > 0) return attr;
  const m2 = Number(areaM2);
  if (!(m2 > 0)) return null;
  return m2 / 10000;
}

export function zoneAreaHtml(properties, areaM2) {
  const ha = zoneAreaHa(properties, areaM2);
  const text = formatPlanArea(ha, true, 'ha');
  if (!text) return '';
  return `<div class="qhc-pop-area">Diện tích: <b>${text}</b></div>`;
}
