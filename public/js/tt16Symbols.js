// Ký hiệu ranh lô theo TT 16/2025/TT-BXD, Phụ lục I: Mục 04 – QHPK 1/2.000, 1/5.000 (trang 19–22), bộ dùng cho mọi đồ án
// hiện có; Mục 02 – QHC đô thị 1/10.000 (PL1), khóa "C-"; Mục 05 – QHCT 1/500 (PL1), khóa "T-", mặc định ô Mục 04.
// Hỗn hợp / di tích / an ninh / cây xanh hạn chế (cùng ACI Mục 02): QHPK và QHCT dùng ô C_*.
// Màu = mã ACI cột "Màu". Chín nhóm hạ tầng trích nét vector từ Phụ lục; các loại đất còn lại của Mục 04 vẽ theo cùng ô ký hiệu.
// Viền theo khung ô ký hiệu: hiện trạng (HT_) mảnh; quy hoạch đợt đầu (QHDD_) dải liền; dài hạn (QHDH_) dải nét đứt.
import { SAND_COLOR, VISION_LEGEND_GROUPS } from './qhc2045.js';
import { isLightBasemap } from './basemap.js';
import { mixWhite, trafficWashOn, washTone, washFillOpacity, TRAFFIC_LAND_WASH, TRAFFIC_WASH_EVENT } from './trafficWash.js';

export { mixWhite, trafficWashOn, washTone, washFillOpacity, TRAFFIC_LAND_WASH, TRAFFIC_WASH_EVENT };

// TILES (gồm C_HH qua transposeTile) và màu hatch: tt16StyleDef.js — dùng chung worker / MapLibre.
import {
  TT16_STYLES,
  TILES,
  PT_PX,
  LINE_PT,
  LOT_FILL_FULL,
  HATCH_MIN_CSS_PX,
  LEGEND_FILL_ALPHA,
  tt16HatchColor,
  tt16FillColor,
  parseHexRgb,
  hatchScaleOf,
  hatchLineWidth,
  hatchTileOf,
  lotFillPaint,
  symbolHatchOpacity,
  patternAxisLengths,
  patternDominantAxis,
  patternAxisAudit,
  TT16_PATTERN_AXIS
} from './tt16StyleDef.js';

export {
  TT16_STYLES,
  LOT_FILL_FULL,
  HATCH_MIN_CSS_PX,
  LEGEND_FILL_ALPHA,
  tt16HatchColor,
  tt16FillColor,
  symbolHatchOpacity,
  patternAxisLengths,
  patternDominantAxis,
  patternAxisAudit,
  TT16_PATTERN_AXIS,
  hatchTileOf,
  lotFillPaint,
  hatchScaleOf
};

const PATTERN_CODES = [
  ['O-NO', ['DAT_O_NHOMNHAO', 'DAT_DD_DONVIO']],
  ['O-HH', ['DAT_O_HONHOP_NHOMO', 'DAT_O_HONHOP', 'DAT_DD_HONHOP']],
  ['O-LX', ['DAT_O_LANGXOM', 'DAT_NDD_DANCUNT']],
  ['CX-HC', ['DAT_CAYXANHHANCHE', 'DAT_NDD_CAYXANHSDHC']],
  ['CX-CD', ['DAT_CAYXANHCHUYENDUNG', 'DAT_NDD_CAYXANHCD']],
  ['SX-CN', ['DAT_SX_CONGNGHIEP', 'DAT_NDD_CONGNGHIEP']],
  ['SX-VL', ['DAT_SX_VATLIEU']],
  ['CC-DV', ['DAT_DD_DVCCDOTHI', 'DAT_DD_DVCC', 'DAT_DVCC', 'DAT_CCDV', 'DAT_CONGCONG', 'DAT_HTCC']],
  ['DT-NC', ['DAT_DAOTAONC', 'DAT_NDD_DAOTAO']],
  ['CQ', ['DAT_COQUAN', 'DAT_DD_COQUANDOTHI', 'DAT_NDD_COQUAN']],
  ['DL', ['DAT_DULICH', 'DAT_NDD_DULICH']],
  ['DT-TG', ['DAT_DITICH_TONGIAO', 'DAT_DITICHTONGIAO', 'DAT_NDD_DITICH']],
  ['AN', ['DAT_ANNINH', 'DAT_NDD_ANNINH']],
  ['QP', ['DAT_QUOCPHONG', 'DAT_NDD_QUOCPHONG']],
  ['GT', ['DAT_HTKT_DUONGGT', 'DAT_DD_GIAOTHONGDOTHI', 'DAT_NDD_GIAOTHONGDN', 'DAT_NDD_GIAOTHONG', 'DAT_NDD_GIAOTHONGDOINGOAI']],
  ['NTR', ['DAT_HTKT_NGHIATRANG']],
  ['HTK', ['DAT_HTKT_HATANGKHAC', 'DAT_HTKT_HTKTKHAC', 'DAT_HTKT_KHAC', 'DAT_DD_HTKHACDOTHI', 'DAT_NDD_HTKHACDOINGOAI', 'DAT_NDD_HTKTKHAC', 'DAT_NDD_HTKHAC', 'DAT_NDD_HATANGKHAC']],
  ['NN', ['DAT_NN_NONGNGHIEP', 'DAT_NNK_NONGNGHIEP']],
  ['RDD', ['DAT_NN_RUNGDACDUNG', 'DAT_NNK_RUNGDACDUNG']],
  ['RPH', ['DAT_NN_RUNGPHONGHO', 'DAT_NNK_RUNGPHONGHO']],
  ['RSX', ['DAT_NN_RUNGSANXUAT', 'DAT_NNK_RUNGSANXUAT']],
  ['TS', ['DAT_NN_THUYSAN', 'DAT_NNK_THUYSAN']],
  ['HO', ['DAT_KHAC_HONUOC', 'DAT_NNK_HONUOC']],
  ['SS', ['DAT_KHAC_SONGSUOI', 'DAT_NNK_SONGSUOI']],
  ['MNB', ['DAT_KHAC_MATNUOCBIEN', 'DAT_NNK_MATNUOCBIEN']],
  ['1-CV', ['DAT_HTXH_CAYXANHCC', 'DAT_DD_CAYXANHCCDOTHI']],
  ['2-BDX', ['DAT_HTKT_BAIDOXE']],
  ['3-MN', ['DAT_HTXH_TRUONGHOC_MN', 'DAT_DD_TRUONGHOC_MN', 'DAT_HTXH_TRUONGHOC', 'DAT_DD_TRUONGHOC']],
  ['4-TH', ['DAT_HTXH_TRUONGHOC_TH', 'DAT_DD_TRUONGHOC_TH']],
  ['5-THCS', ['DAT_HTXH_TRUONGHOC_THCS', 'DAT_DD_TRUONGHOC_THCS']],
  ['6-THPT', ['DAT_HTXH_TRUONGTHPT', 'DAT_DD_TRUONGTHPT']],
  ['7-YT', ['DAT_HTXH_YTE', 'DAT_NDD_YTE']],
  ['8-VH', ['DAT_HTXH_VANHOA']],
  ['TDTT', ['DAT_HTXH_THEDUCTHETHAO', 'DAT_NDD_VANHOATHETHAO']],
  ['9-TM', ['DAT_DICHVU']],
  ['DCS', ['DAT_KHAC_CHUASUDUNG', 'DAT_NNK_CHUASUDUNG']],
  ['BBC', ['DAT_KHAC_BAIBOI', 'DAT_KHAC_BAICAT', 'DAT_NNK_BAIBOI', 'DAT_NN_BAIBOI', 'DAT_NLK_BAIBOI']],
  ['T-LK', ['DAT_NO_NHAOLIENKE']],
  ['T-BT', ['DAT_NO_NHAOBIETTHU']],
  ['T-CC', ['DAT_NO_NHAOCHUNGCU']],
  ['T-CCHH', ['DAT_NO_NHAOCHUNGCUHH']],
  ['T-NT', ['DAT_NO_NHAONONGTHON']],
  ['T-VH', ['DAT_CTHTXH_VANHOA']],
  ['T-YT', ['DAT_CTHTXH_YTE']],
  ['T-TH', ['DAT_CTHTXH_TRUONGHOC']],
  ['T-THPT', ['DAT_CTHTXH_TRUONGTHPT']],
  ['T-TDTT', ['DAT_CTHTXH_THEDUCTHETHAO']],
  ['T-CXCC', ['DAT_CTHTXH_CAYXANHCC']],
  ['T-TM', ['DAT_CTHTXD_THUONGMAIDV']],
  ['T-CN', ['DAT_CTSX_CONGNGHIEP']],
  ['T-DT', ['DAT_CT_DAOTAONGHIENCUU']],
  ['T-CQ', ['DAT_CT_COQUAN']],
  ['T-DV', ['DAT_CT_DICHVU']],
  ['T-DL', ['DAT_CT_DULICH']],
  ['T-DTTG', ['DAT_CT_DITICHTONGIAO']],
  ['T-CXHC', ['DAT_CT_CAYXANHHANCHE']],
  ['T-CXCD', ['DAT_CT_CAYXANHCHUYENDUNG']],
  ['T-AN', ['DAT_CT_ANNINH']],
  ['T-QP', ['DAT_CT_QUOCPHONG']],
  ['T-GT', ['DAT_CTHTKT_DUONGGT']],
  ['T-BDX', ['DAT_CTHTKT_BAIDOXE']],
  ['T-NTR', ['DAT_CTHTKT_NGHIATRANG']],
  ['T-HTK', ['DAT_CTHTKT_HATANGKHAC']],
  ['T-NN', ['DAT_NLK_NONGNGHIEP']],
  ['T-RDD', ['DAT_NLK_RUNGDACDUNG']],
  ['T-RPH', ['DAT_NLK_RUNGPHONGHO']],
  ['T-RSX', ['DAT_NLK_RUNGSANXUAT']],
  ['T-TS', ['DAT_NLK_THUYSAN']],
  ['T-CSD', ['DAT_NLK_CHUASUDUNG']],
  ['T-HO', ['DAT_NLK_HONUOC']],
  ['T-SS', ['DAT_NLK_SONGSUOI']],
  ['T-MNB', ['DAT_NLK_MATNUOCBIEN']]
];
const patternByCode = new Map();
PATTERN_CODES.forEach(([key, codes]) => codes.forEach(code => patternByCode.set(code, key)));
const LAYER_STAGE = new Set(['HT', 'QHDD', 'QHDH', 'QH']);
const LAYER_LEVEL = new Set(['QG', 'CV', 'CT', 'CH', 'DVO', 'MN', 'TH', 'THCS', 'CHO', 'TM', 'TTTM', 'KHAC', 'PCCC', 'TANGLE']);

// Nhóm và thứ tự chú giải Quy hoạch, theo Mục 04 TT16 (bảng cân đối QHPK). Ba cấp trường tách màu, cùng hoa văn.
const LEGEND_GROUPS = [
  ['Đất ở', ["O-NO", "O-HH", "O-LX"]],
  ['Hạ tầng xã hội', ["7-YT", "8-VH", "TDTT", "3-MN", "4-TH", "5-THCS", "6-THPT"]],
  ['Công cộng, cây xanh', ["CC-DV", "1-CV", "CX-HC", "CX-CD"]],
  ['Sản xuất', ["SX-CN", "SX-VL"]],
  ['Cơ quan, dịch vụ, di tích', ["DT-NC", "CQ", "9-TM", "DL", "DT-TG"]],
  ['An ninh, quốc phòng', ["AN", "QP"]],
  ['Hạ tầng kỹ thuật', ["GT", "2-BDX", "NTR", "HTK"]],
  ['Nông, lâm nghiệp, thủy sản', ["NN", "RSX", "RPH", "RDD", "BBC", "TS"]],
  ['Mặt nước, đất khác', ["DCS", "HO", "SS", "MNB", "12-CSD"]]
];
const LEGEND_KEYS = LEGEND_GROUPS.flatMap(([, keys]) => keys);

// Nhóm và thứ tự chú giải QHC 1/10.000 theo Mục 02 PL1
const QHC_LEGEND_GROUPS = [
  ['Khu đất dân dụng', ["C-DVO", "C-HH", "C-DVCC", "C-CQDT", "C-CXDT", "C-GTDT", "C-HTDT"]],
  ['Khu đất ngoài dân dụng', ["C-CN", "C-DT", "C-CQ", "C-DL", "C-YT", "C-VHTT", "C-CXHC", "C-CXCD", "C-DTTG", "C-DCNT", "C-AN", "C-QP", "C-GTDN", "C-HTNG"]],
  ['Nông nghiệp và chức năng khác', ["C-NN", "C-RDD", "C-RPH", "C-RSX", "BBC", "C-TS", "C-CSD", "C-HO", "C-SS", "C-MNB"]]
];

// Bộ ký hiệu theo cấp đồ án (tab Chú giải); khóa trùng data-legend-set trong index.html.
// Bộ chưa có nhóm hiện dòng pending; bổ sung ký hiệu: thêm [tên nhóm, [khóa TT16_STYLES]] vào groups
const legendSet = (groups, pending) => ({ groups, count: groups.reduce((n, [, keys]) => n + keys.length, 0), pending });
export const LEGEND_SETS = {
  QHC25: legendSet(VISION_LEGEND_GROUPS),
  QHC: legendSet(QHC_LEGEND_GROUPS),
  QHPK: legendSet(LEGEND_GROUPS),
  QHCT: legendSet([
    ['Đất ở', ["T-LK", "T-BT", "T-CC", "T-CCHH", "T-NT"]],
    ['Hạ tầng xã hội', ["T-VH", "T-YT", "T-TH", "T-THPT", "T-TDTT", "T-CXCC", "T-TM"]],
    ['Sản xuất, cơ quan, dịch vụ', ["T-CN", "T-DT", "T-CQ", "T-DV", "T-DL", "T-DTTG", "T-CXHC", "T-CXCD"]],
    ['An ninh, quốc phòng', ["T-AN", "T-QP"]],
    ['Hạ tầng kỹ thuật', ["T-GT", "T-BDX", "T-NTR", "T-HTK"]],
    ['Nông nghiệp và đất khác', ["T-NN", "T-RDD", "T-RPH", "T-RSX", "BBC", "T-TS", "T-CSD", "T-HO", "T-SS", "T-MNB"]]
  ])
};

// Thanh #lotOpacity (0–1). Lô quy hoạch: chỉ lớp màu nền = LOT_FILL_FULL × slider (100% = 0,80).
// Hoa văn (hatch) tách pass riêng: opacity cố định theo hatchOpacity ký hiệu (mặc định 1), không nhân slider.
// Viền không nhân. QH 756 dùng thẳng slider (100% = 1).
// Mở cấp quy hoạch thường = 0,5; mở QH 756 = 1. Không đọc bản lưu cũ (bản đó là 100% = mẫu ký hiệu).
export const LOT_OPACITY_EVENT = 'qh:lot-opacity';
export const LOT_SLIDER_DEFAULT = 0.5;
export const QH756_SLIDER_DEFAULT = 1;
let lotOpacity = LOT_SLIDER_DEFAULT;

export const getLotOpacity = () => lotOpacity;

export function lotFillAlpha() {
  return LOT_FILL_FULL * lotOpacity;
}

export function setLotOpacity(v) {
  const next = Math.min(1, Math.max(0, Number(v)));
  if (!Number.isFinite(next) || next === lotOpacity) return;
  lotOpacity = next;
  window.dispatchEvent(new CustomEvent(LOT_OPACITY_EVENT, { detail: next }));
}

// Từ zoom này tô hoa văn; thu nhỏ hơn tô đặc cùng màu ký hiệu.
// In PDF: setPrintTt16Detail(true) ép hoa văn dù zoom khung xem trước còn thấp (khổ lớn, khung gần full màn hình).
export const TT16_PATTERN_ZOOM = 16;
export const PRINT_TT16_DETAIL_EVENT = 'qh:print-tt16-detail';
let printForceDetail = false;
/** Nhân kích thước ô hatch khi xuất PDF (< 1 = denser, vừa mắt trên A0/4A0). */
let printHatchScale = 1;

export function setPrintTt16Detail(on) {
  const next = !!on;
  if (next === printForceDetail) return;
  printForceDetail = next;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PRINT_TT16_DETAIL_EVENT, { detail: next }));
  }
}

/**
 * Co/giãn ô hatch khi xuất PDF theo khổ giấy (mm/px).
 * Gọi với 1 để trả về mật độ màn hình. Xóa cache ô mẫu và báo lớp vẽ lại.
 */
export function setPrintHatchScale(s) {
  const next = Math.max(0.12, Math.min(2, Number(s) || 1));
  if (Math.abs(next - printHatchScale) < 1e-3) return printHatchScale;
  printHatchScale = next;
  tileCache.clear();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PRINT_TT16_DETAIL_EVENT, { detail: printForceDetail }));
  }
  return printHatchScale;
}

export function getPrintHatchScale() {
  return printHatchScale;
}

/** true khi phải tô hoa văn TT16 (đủ zoom hoặc đang xuất PDF) */
export function tt16Detailed(zoom) {
  return printForceDetail || Number(zoom) >= TT16_PATTERN_ZOOM;
}

// Viền lô PMTiles dùng cùng ngưỡng với hoa văn (TT16_PATTERN_ZOOM / tt16Detailed).
// Dưới ngưỡng chỉ nét mảnh để cả thành phố không thành lưới; từ ngưỡng đó giữ bề dày giai đoạn.
export const LOT_STROKE_THIN_PX = 0.5;
export function lotFrameWeight(zoom, fullWeight) {
  const full = Number(fullWeight) || 0;
  if (!(full > 0)) return 0;
  if (tt16Detailed(zoom)) return full;
  return LOT_STROKE_THIN_PX;
}

// Tỷ lệ ký hiệu: 1pt trong Phụ lục = PT_PX px màn hình; nét hoa văn 0.72pt, chấm r 0.36pt
const DOT_R_PT = 0.36;
// Khung ô ký hiệu Phụ lục: dải QHDD/QHDH dày 2.76pt; QHDH nét 10.68pt, hở 5.4pt.
// Trên bản đồ không lấy 2.76pt (≈ 4.4px) vì nét đó che lô hẹp. Hiện trạng 1px; quy hoạch (QHDD/QHDH) 2px
// cùng màu tô — dày hơn HT để phân biệt (có thể thành lưới khi nhiều lô hẹp).
// Năm nhóm tối (an ninh, quốc phòng, ba loại rừng) trên nền vệ tinh dùng một nét 0.7px sáng hơn cùng hue, không quầng.
const FRAME_PT = 2.76;
const DASH_PT = [10.68, 5.4];
const FRAME_PX = 2;
const HT_FRAME_PX = 1;
const THIN_LIGHT_PX = 0.7;
const THIN_LIGHT_KEYS = new Set([
  'AN', 'C-AN', 'T-AN',
  'QP', 'C-QP', 'T-QP',
  'RSX', 'C-RSX', 'T-RSX',
  'RPH', 'C-RPH', 'T-RPH',
  'RDD', 'C-RDD', 'T-RDD'
]);
const dashFor = (px) => DASH_PT.map(v => +((v / FRAME_PT) * px).toFixed(1)).join(',');

function hexToRgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function hslToHex(h, s, l) {
  const hue = ((h % 1) + 1) % 1;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const ch = t => {
    const x = ((t % 1) + 1) % 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  const byte = t => Math.round(ch(t) * 255).toString(16).padStart(2, '0');
  return `#${byte(hue + 1 / 3)}${byte(hue)}${byte(hue - 1 / 3)}`;
}

export function lightenTone(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return hex || '#e2e8f0';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  const nextL = l >= 0.70 ? Math.min(0.84, l + 0.06) : Math.min(0.74, l + (0.92 - l) * 0.55);
  return hslToHex(h, s, Math.max(l, nextL));
}

/** An ninh, quốc phòng và ba loại rừng trên nền vệ tinh: một nét mỏng sáng hơn cùng hue. */
export function thinLightOutline(key) {
  return !isLightBasemap() && THIN_LIGHT_KEYS.has(key);
}

// Đất giao thông: không viền, không quầng, mọi nền và mọi mức phóng. Tô mờ để còn thấy mặt đường.
const TRANSPORT_KEYS = new Set(['GT', 'T-GT', 'C-GTDT', 'C-GTDN']);
const TRANSPORT_RE = /GIAOTHONG|DUONGGT|DUONGGIAO|DUONGPHO|LONGDUONG|LEDUONG|VIAHE|DUONGSAT|BENTHUYEN|BENXE/;
// Mặt nước: sông, suối, đầm, hồ, kênh, mặt nước chuyên dùng / ven biển (TT16 HO/SS/MNB và biến thể cấp).
const WATER_KEYS = new Set(['HO', 'SS', 'MNB', 'C-HO', 'C-SS', 'C-MNB', 'T-HO', 'T-SS', 'T-MNB']);
const WATER_RE = /MATNUOC|HONUOC|HODIEUHOA|HOAO|NUOCMAT|SONG|SUOI|KENH|RACH|DAMHO|SMN|MNC/;
const STRIP_WIDTH_M = 18;

export function isTransportLand(key, layerName = '', lotName = '') {
  if (key && TRANSPORT_KEYS.has(key)) return true;
  const blob = foldLayer(`${layerName} ${lotName}`).replace(/[^A-Z0-9]/g, '');
  return TRANSPORT_RE.test(blob);
}

export function isWaterLand(key, layerName = '', lotName = '') {
  if (key && WATER_KEYS.has(key)) return true;
  const blob = foldLayer(`${layerName} ${lotName}`).replace(/[^A-Z0-9]/g, '');
  // Không nhận thủy sản / rừng ngập mặn làm mặt nước cắt ranh.
  if (/THUYSAN|NUOITRONG|RUNGNGAPMAN/.test(blob) && !/MATNUOC/.test(blob)) return false;
  if (WATER_RE.test(blob)) return true;
  // Chỉ gọi landPatternKey khi tên gợi ý nước (tránh quét cả đồ án hàng nghìn lô).
  if (!/(NUOC|SONG|SUOI|KENH|RACH|HO|DAM|AO|SMN|MNC)/.test(blob)) return false;
  const fromKey = landPatternKey(layerName, lotName);
  return !!(fromKey && WATER_KEYS.has(fromKey));
}

/** QHCT Rú Chá: vùng trồng thuần cây giá/chá / ngập mặn → ký hiệu cây xanh công viên (1-CV), không đổi mapping chung. */
export const RU_CHA_SLUG = 'qhct-trong-rung-ngap-man-ru-cha-c09cda81';

export function isRuChaMangrovePlanting(layerName, lotName = '') {
  const key = landPatternKey(layerName, lotName);
  if (key !== 'CX-HC') return false;
  const blob = foldLayer(`${layerName} ${lotName}`).replace(/[^A-Z0-9]/g, '');
  return /CAYGIA|CAYCHA|TRONGTHUAN.*NGAPMAN|CAYNGAPMAN|CXNM|CXHC/.test(blob);
}

export function landPatternKeyForScheme(slug, layerName, lotName = '') {
  const key = landPatternKey(layerName, lotName);
  if (slug === RU_CHA_SLUG && isRuChaMangrovePlanting(layerName, lotName)) return '1-CV';
  return key;
}

function roadLotStyle(fill) {
  const color = washTone(fill || '#5b5b5b');
  return {
    stroke: false,
    weight: 0,
    color,
    opacity: 0,
    dashArray: null,
    lineCap: 'butt',
    lineJoin: 'miter',
    casingColor: null,
    casingWeight: null,
    casingOpacity: null,
    fill: true,
    fillColor: color,
    fillOpacity: washFillOpacity(lotFillAlpha())
  };
}

function ringWidthM(ring) {
  if (!ring || ring.length < 4) return Infinity;
  const lat0 = Number(ring[0][1]) * Math.PI / 180;
  if (!Number.isFinite(lat0)) return Infinity;
  const mLng = 111320 * Math.cos(lat0);
  const pts = [];
  for (const p of ring) {
    const x = Number(p[0]) * mLng;
    const y = Number(p[1]) * 111320;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return Infinity;
    pts.push([x, y]);
  }
  let area = 0, peri = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    area += x0 * y1 - x1 * y0;
    peri += Math.hypot(x1 - x0, y1 - y0);
  }
  if (peri < 1) return Infinity;
  return Math.abs(area) / peri;
}

const narrowStripMemo = new WeakMap();

/** true khi lô là dải hẹp (bề rộng trung bình dưới STRIP_WIDTH_M). Quầng trên dải này thành lưới. */
export function isNarrowStrip(geometry) {
  const g = geometry && geometry.type ? geometry : null;
  if (!g) return false;
  if (narrowStripMemo.has(g)) return narrowStripMemo.get(g);
  const rings = g.type === 'Polygon' ? g.coordinates
    : g.type === 'MultiPolygon' ? g.coordinates.map(p => p[0])
    : null;
  if (!rings || !rings.length) {
    narrowStripMemo.set(g, false);
    return false;
  }
  const width = g.type === 'Polygon' ? ringWidthM(rings[0]) : Math.min(...rings.map(ringWidthM));
  const out = width < STRIP_WIDTH_M;
  narrowStripMemo.set(g, out);
  return out;
}

// Vẽ ô lặp 9 lần lệch ±1 ô để nét cắt ở mép ô liền với ô kế bên
function drawTile(c, t, k, pad = 0) {
  for (let ox = -t.w; ox <= t.w; ox += t.w) {
    for (let oy = -t.h; oy <= t.h; oy += t.h) {
      c.beginPath();
      for (let i = 0; i < t.segs.length; i += 4) {
        c.moveTo(ox + t.segs[i], oy + t.segs[i + 1]);
        c.lineTo(ox + t.segs[i + 2], oy + t.segs[i + 3]);
      }
      if (t.segs && t.segs.length) c.stroke();
      const dots = t.dots || [];
      const r = (t.dotR || DOT_R_PT) / k + pad;
      if (r <= 0 || !dots.length) continue;
      c.beginPath();
      for (let i = 0; i < dots.length; i += 2) {
        c.moveTo(ox + dots[i] + r, oy + dots[i + 1]);
        c.arc(ox + dots[i], oy + dots[i + 1], r, 0, Math.PI * 2);
      }
      c.fill();
    }
  }
}

// Ô mẫu vẽ ở độ phân giải màn hình (retina) để nét không nhòe; printHatchScale co ô khi xuất khổ lớn.
// Chú giải: nền 50% để đọc được nét hoa văn trên panel tối; nét / chấm vẫn alpha 1.
// Bản đồ: tách 'fill' (chỉ nền — chịu slider) và 'hatch' (chỉ nét — opacity cố định).
const tileCache = new Map();

/**
 * kind: 'hatch' = nền trong suốt + nét; 'legend' = nền LEGEND_FILL_ALPHA + nét (chú giải);
 * 'combo' = nền LOT_FILL_FULL + nét (swatch/PDF cũ, không dùng tô bản đồ).
 */
function tileFor(key, wash = false, { legend = false, kind = null } = {}) {
  const mode = kind || (legend ? 'legend' : 'combo');
  const base = printHatchScale === 1 ? key : `${key}@${printHatchScale.toFixed(3)}`;
  const r = typeof window !== 'undefined' ? Math.max(1, Math.round(window.devicePixelRatio || 1)) : 1;
  // Cache theo dpr + mode: tránh pattern 1x bị nội suy trên canvas dpr 2–3.
  const cacheKey = `${base}@${mode}@r${r}${wash ? '@wash' : ''}`;
  if (tileCache.has(cacheKey)) return tileCache.get(cacheKey);
  const s = TT16_STYLES[key];
  const t = s && TILES[s.pattern];
  let tile = null;
  if (t && typeof document !== 'undefined') {
    const k = hatchScaleOf(key, t);
    const w = Math.max(4, Math.round(t.w * PT_PX * k * printHatchScale));
    const h = Math.max(4, Math.round(t.h * PT_PX * k * printHatchScale));
    const cv = document.createElement('canvas');
    cv.width = w * r;
    cv.height = h * r;
    const c = cv.getContext('2d');
    const fillHex = wash ? mixWhite(tt16FillColor(key) || s.color) : (tt16FillColor(key) || s.color);
    const inkHex = wash ? mixWhite(tt16HatchColor(key) || s.color) : (tt16HatchColor(key) || s.color);
    if (mode !== 'hatch') {
      const fillA = wash ? 1 : (mode === 'legend' ? LEGEND_FILL_ALPHA : LOT_FILL_FULL);
      c.fillStyle = hexToRgba(fillHex, fillA);
      c.fillRect(0, 0, cv.width, cv.height);
    } else {
      c.clearRect(0, 0, cv.width, cv.height);
    }
    c.scale((w * r) / t.w, (h * r) / t.h);
    // Nét đúng màu TT16, opacity 1. Không halo / không đổi tông.
    c.lineCap = t.round ? 'round' : 'butt';
    c.lineJoin = 'round';
    c.strokeStyle = c.fillStyle = inkHex;
    c.lineWidth = hatchLineWidth(k, w, t, printHatchScale);
    drawTile(c, t, k, 0);
    tile = { canvas: cv, w, h, r, pattern: null, mode, inkHex, fillHex };
  }
  tileCache.set(cacheKey, tile);
  return tile;
}

function patternFromTile(tile) {
  if (!tile) return null;
  if (!tile.pattern) {
    // Context khác context đã vẽ ô: createPattern trên chính canvas nguồn có bản Chrome trả pattern đen
    const host = document.createElement('canvas').getContext('2d');
    tile.pattern = host ? host.createPattern(tile.canvas, 'repeat') : null;
    if (tile.pattern && tile.r > 1 && tile.pattern.setTransform && typeof DOMMatrix !== 'undefined') {
      tile.pattern.setTransform(new DOMMatrix().scale(1 / tile.r));
    }
  }
  return tile.pattern;
}

/** Pattern chỉ nét hoa văn (nền trong suốt) — tô đè lên lớp nền; không nhân slider opacity. */
export function hatchPatternFor(key, wash = false) {
  return patternFromTile(tileFor(key, wash, { kind: 'hatch' }));
}

/**
 * Bảng kiểm tra màu: ký hiệu | chuẩn TT16 | nét đang vẽ | nền.
 * Lệch nét so với chuẩn (kênh RGB > 8) → ok=false.
 */
export function hatchColorAudit(keys = null) {
  const list = keys || Object.keys(TT16_STYLES).filter((k) => {
    const s = TT16_STYLES[k];
    return s && s.pattern && hatchTileOf(k);
  });
  return list.map((key) => {
    const standard = tt16HatchColor(key);
    const fill = tt16FillColor(key);
    const tile = typeof document !== 'undefined' ? tileFor(key, false, { kind: 'hatch' }) : null;
    const drawn = (tile && tile.inkHex) || standard;
    const stdRgb = parseHexRgb(standard);
    const drawnRgb = parseHexRgb(drawn);
    let delta = 0;
    if (stdRgb && drawnRgb) {
      delta = Math.max(
        Math.abs(stdRgb[0] - drawnRgb[0]),
        Math.abs(stdRgb[1] - drawnRgb[1]),
        Math.abs(stdRgb[2] - drawnRgb[2])
      );
    } else {
      delta = 255;
    }
    return {
      key,
      standard,
      drawn,
      fill,
      delta,
      ok: delta <= 8
    };
  });
}

export function splitHatchStyle(style) {
  if (!style) return { base: style, hatchPattern: null, hatchOpacity: 0 };
  const { hatchPattern = null, hatchOpacity = 0, ...base } = style;
  return { base, hatchPattern, hatchOpacity };
}

function patternFor(key, wash = false) {
  return patternFromTile(tileFor(key, wash, { kind: 'combo' }));
}

// "Văn hóa thể thao" (DAT_NDD_VANHOATHETHAO, nhà văn hóa - thể thao) vẫn là văn hóa; thể thao chỉ khi không kèm văn hóa
const SPORT_RE = /THEDUC|TDTT|SANVANDONG|SANGOLF|SANBONG|NHATHIDAU|BEBOI/;
function isSportText(text) {
  const s = foldLayer(text).replace(/[^A-Z0-9]/g, '');
  return SPORT_RE.test(s) || (s.includes('THETHAO') && !s.includes('VANHOA'));
}

/**
 * Loại hạ tầng + tên layer gốc / tên công trình → khóa ký hiệu. Công trình thể dục thể thao dùng ký hiệu TDTT riêng (xanh)
 * dù vẫn thuộc loại 8-VH khi tính chỉ tiêu; loại không có ký hiệu → null (tô màu trung tính), không mượn ký hiệu chưa sử dụng
 */
export function infraStyleKey(type, layer, name) {
  if (type === '8-VH' && (isSportText(layer) || isSportText(name))) return 'TDTT';
  if (type === '11-NT') return 'NTR';
  return TT16_STYLES[type] ? type : null;
}

/**
 * Style Leaflet cho ranh lô. layer: tên layer gốc trong file (tiền tố HT_ / QHDD_ / QHDH_ quyết định kiểu viền);
 * scenario: 'QH' khi vẽ trên bản đồ quy hoạch (layer không có tiền tố thì coi là quy hoạch đợt đầu);
 * detailed: phóng to → hoa văn cùng màu ký hiệu; thu nhỏ → tô đặc đúng màu đó.
 * approved = false → viền đỏ nét đứt (chờ duyệt). name: tên công trình (nhận thể dục thể thao khi layer không ghi).
 */
export function tt16ParcelStyle(type, layer, { scenario, detailed, approved, name, geometry }) {
  const key = infraStyleKey(type, layer, name);
  return tt16SymbolStyle(key, key ? TT16_STYLES[key].color : null, layer, { scenario, detailed, approved, name, geometry });
}

/**
 * Cùng nguyên tắc tt16ParcelStyle nhưng chọn thẳng khóa ký hiệu: key = khóa TT16_STYLES (null = đất không có hoa văn,
 * mọi mức zoom tô màu tone); tone = màu tô khi thu nhỏ, mặc định là màu ký hiệu.
 */
export function tt16SymbolStyle(key, tone, layer, { scenario, detailed, approved = true, name = '', geometry = null } = {}) {
  const s = key ? TT16_STYLES[key] : null;
  const fill = tone || (s && s.color) || '#94a3b8';
  if (isTransportLand(key, layer, name)) {
    const roadKey = TRANSPORT_KEYS.has(key) ? key : 'GT';
    return roadLotStyle(TT16_STYLES[roadKey]?.color || '#5b5b5b');
  }
  const wash = trafficWashOn();
  // Có hoa văn (phóng sát): nền trắng + nét màu + viền màu (Mục 04 PL1).
  // Thu nhỏ: tô đặc màu ký hiệu (không hoa văn).
  const hatch = detailed && s ? hatchPatternFor(key, wash) : null;
  const ink = s ? (tt16HatchColor(key) || s.color) : fill;
  const paint = hatch ? (tt16FillColor(key) || '#ffffff') : ink;
  const light = approved && thinLightOutline(key);
  const stroke = !approved ? '#f87171' : (light ? lightenTone(ink) : ink);
  return {
    color: wash ? mixWhite(stroke) : stroke,
    opacity: 0.95,
    ...frameStyle(layer, scenario, approved, light),
    fillColor: wash ? mixWhite(paint) : paint,
    fillOpacity: wash ? washFillOpacity(lotFillAlpha()) : lotFillAlpha(),
    hatchPattern: hatch || null,
    hatchOpacity: hatch ? 1 : 0
  };
}

// Kiểu viền theo tiền tố layer: HT_ nét mảnh, QHDD_ (hoặc không tiền tố trên kịch bản QH) nét liền, QHDH_ nét đứt.
// thinLight: một nét 0.7px, không quầng, chỉ khi caller đã quyết nhóm đất và nền vệ tinh.
function frameStyle(layer, scenario, approved = true, thinLight = false) {
  const stage = String(layer || '').trim().toUpperCase().split(/[_\s]/)[0];
  const plan = stage === 'QHDD' || stage === 'QHDH' || stage === 'QH' || (stage !== 'HT' && scenario === 'QH');
  const weight = thinLight ? THIN_LIGHT_PX : (plan ? FRAME_PX : HT_FRAME_PX);
  return {
    weight,
    lineCap: 'butt',
    lineJoin: 'miter',
    dashArray: !approved ? '4,4' : stage === 'QHDH' ? dashFor(weight) : null,
    casingColor: null,
    casingWeight: null,
    casingOpacity: null
  };
}

/** Nền CSS ô mẫu hoa văn TT16 (chú giải: nền 50%, nét đủ đậm), '' nếu không có khóa; scale thu nhỏ hoa văn trong ô nhỏ */
export function tt16SwatchCss(key, scale = 1) {
  const tile = key ? tileFor(key, false, { legend: true }) : null;
  if (!tile) return '';
  if (!tile.dataUrl) tile.dataUrl = tile.canvas.toDataURL();
  const w = +(tile.w * scale).toFixed(1), h = +(tile.h * scale).toFixed(1);
  return `background-image:url(${tile.dataUrl});background-size:${w}px ${h}px;`;
}

/** keys: khóa TT16_STYLES hoặc dòng màu đặc { label, color } (bộ QHC25 không theo ký hiệu TT16) */
function legendGroupHtml([name, keys]) {
  const rows = keys.map(key => {
    if (typeof key === 'object') {
      return `<div class="tt16-row" title="${key.label}" data-search="${foldLayer(key.label).toLowerCase()}">
      <i class="tt16-swatch" style="background:${key.color};border-color:${key.color};"></i><span>${key.label}</span></div>`;
    }
    const s = TT16_STYLES[key];
    // Có hoa văn: chỉ background-image (nền UI tối lộ qua alpha ô). Không gắn background-color = màu ký hiệu —
    // nét pattern cùng màu sẽ biến mất, ô chỉ còn màu đặc.
    const bg = tt16SwatchCss(key) || `background:${s.color};`;
    const aci = s.aci != null ? ` · ACI ${s.aci}` : '';
    const search = foldLayer(`${s.label} ${s.layer} ${key}`).toLowerCase();
    return `<div class="tt16-row" title="${s.label}\nLayer: ${s.layer}${aci}" data-search="${search}">
      <i class="tt16-swatch" style="${bg}border-color:${s.color};"></i><span>${s.label}</span></div>`;
  }).join('');
  return `<details class="tt16-group" open><summary><span class="tt16-group-name">${name}</span><span class="tt16-group-count">${keys.length}</span></summary>${rows}</details>`;
}

/** Chú giải ký hiệu lô đất TT16: mỗi bộ (LEGEND_SETS) một khung data-legend-pane, ẩn sẵn (legendPanel.js hiện bộ đang chọn);
 *  data-search: chữ bỏ dấu để lọc (legendPanel.js) */
export function renderTt16Legend(container) {
  if (!container) return;
  container.innerHTML = Object.entries(LEGEND_SETS).map(([set, { groups, pending }]) =>
    `<div class="tt16-set" data-legend-pane="${set}" hidden>${groups.map(legendGroupHtml).join('')}${pending && !groups.length ? `<div class="tt16-pending">${pending}</div>` : ''}</div>`
  ).join('') + '<div class="tt16-empty" hidden>Không có ký hiệu khớp từ khóa.</div>';
}

export const RESIDENTIAL_COLOR = '#d4a20b';

// Layer không có hoa văn TT16: landParcelStyle tô màu nhóm đất ở mọi mức zoom.
// Đất ở gom mọi cách đặt tên (TT16 DAT_O_*, tên trước TT16 "Đất ở đô thị", "dat o lien ke", làng xóm, biệt thự,
// liền kề, nhà vườn, chỉnh trang, tái định cư, nhà ở xã hội) về 1 màu.
const LAND_RULES = [
  { key: 'o', label: 'Đất ở', color: RESIDENTIAL_COLOR, re: /(^|[\s_.-])(DAT[\s_.-]?O|DAT[\s_.-]?ODT|DAT[\s_.-]?ONT|ODT|ONT|NOXH|TDC|NHA[\s_.-]O)($|[\s_.-])|(^|[\s_.-])O[\s_.-](DO[\s_]?THI|NONG[\s_]?THON)|LIEN[\s_]?KE|BIET[\s_]?THU|NHA[\s_]?VUON|CHUNG[\s_]?CU|DONVIO|NHOMNHAO|HON[\s_]?HOP|LANG[\s_]?XOM|DANCUNT|DAT_NO_|CHINH[\s_]?TRANG|TAI[\s_]?DINH[\s_]?CU/ },
  // Công cộng cấp đô thị / đơn vị ở, "đất dịch vụ công cộng", "đất công cộng dịch vụ"; cây xanh, bãi xe công cộng thuộc loại khác
  { key: 'cc', label: 'Đất công cộng - dịch vụ', color: '#ff0000', re: /(?<!(CAY[\s_.-]?XANH|BAI[\s_.-]?(DO[\s_.-]?)?XE)[\s_.-]*)CONG[\s_.-]?CONG|DAT_CC($|_)|HTCC|DVCC|CCDV/ },
  // Tên layer CAD trước TT16 viết rời, không dấu ("N - QH - dat co quan", "dat di tich", "An ninh", "dat DVTM")
  // Đào tạo–NC ≠ giáo dục phổ thông (QHCT «Đất giáo dục» / GD-* tô trường học, không nhãn DT-NC)
  { key: 'dtn', label: 'Đất đào tạo, nghiên cứu', color: TT16_STYLES['DT-NC'].color, re: /DAO[\s_]?TAO|NGHIEN[\s_]?CUU|NCKH/ },
  // Màu nhóm gd = TT16_STYLES['4-TH'] (không đoán hex riêng)
  { key: 'gd', label: 'Đất giáo dục', color: TT16_STYLES['4-TH'].color, re: /GIAO[\s_]?DUC|DAT_GD|TRUONG[\s_]?HOC|MAM[\s_]?NON|TIEU[\s_]?HOC|(^|[\s_.-])(THCS|THPT)($|[\s_.-])/ },
  { key: 'cq', label: 'Đất cơ quan, trụ sở', color: '#a1887f', re: /CO[\s_]?QUAN|TRU[\s_]?SO|CQNN|HANH[\s_]?CHINH/ },
  { key: 'an', label: 'Đất an ninh, quốc phòng', color: '#d9480f', re: /ANQP|QPAN|(^|[^A-Z])AN[\s_]?NINH|QUOC[\s_]?PHONG/ },
  { key: 'tg', label: 'Đất di tích, tôn giáo', color: '#7f1d1d', re: /DI[\s_]?TICH|TON[\s_]?GIAO|TIN[\s_]?NGUONG/ },
  // Lô dịch vụ không phải chợ / siêu thị / TTTM (DAT_Dichvu, "Đất khu dịch vụ"); TMD: mã kiểm kê đất thương mại, dịch vụ
  { key: 'dv', label: 'Đất dịch vụ, thương mại', color: '#e8590c', re: /DICH[\s_]?VU|THUONG[\s_]?MAI|(^|[\s_.-])(DVTM|TMDV|TMD)($|[\s_.-])/ },
  // "HG - Mặt nước", "N - AO"; SMN, MNC: mã kiểm kê sông ngòi, kênh rạch / mặt nước chuyên dùng
  { key: 'nuoc', label: 'Đất mặt nước, sông suối, kênh rạch', color: '#0066cc', re: /MAT[\s_]?NUOC|SONG[\s_]?(SUOI|NGOI)|KENH[\s_]?RACH|HO[\s_]?(NUOC|DIEU[\s_]?HOA)|(^|[\s_.-])(AO|SONG|SUOI|KENH|RACH|SMN|MNC)($|[\s_.-])/ },
  { key: 'htkt', label: 'Đất hạ tầng kỹ thuật', color: '#39264c', re: /HTKT|HA[\s_]?TANG[\s_]?KY[\s_]?THUAT|DAU[\s_]?MOI/ },
  // Đất bằng / đồi núi / núi đá chưa sử dụng (mã kiểm kê BCS, DCS, NCS): lô đất, không phải Cơ sở chưa sử dụng (12-CSD)
  { key: 'csd', label: 'Đất chưa sử dụng', color: '#c0c0c0', re: /CHUA[\s_.-]?SU[\s_.-]?DUNG|(^|[\s_.-])(BCS|DCS|NCS)($|[\s_.-])/ },
  // «Bãi cát», «Đất bãi bồi, bãi cát», «Bãi cát, bãi đá», «Đất cát ven biển» — không phải bãi đỗ xe hay địa danh Phú Cát
  { key: 'bbc', label: 'Bãi bồi, bãi cát', color: SAND_COLOR, re: /BAI[\s_.-]?(BOI|CAT)|CAT[\s_.-]?VEN[\s_.-]?BIEN/ }
];

export const LAND_LABELS = [...LAND_RULES.map(r => r.label), 'Đất khác'];

// Lô đất khớp thủ công (cadTypeMapping): layer "<tên gốc> → <khóa TT16>", khóa quyết định nhóm đất thay cho tên gốc.
// null: loại TT16 không thuộc nhóm nào của LAND_RULES (thống kê vào "Đất khác"). Đất ở / chưa sử dụng có mã khớp riêng.
const KEY_LAND_RULE = {
  'O-HH': 'o', 'O-LX': 'o', 'CC-DV': 'cc', 'CX-HC': null, 'CX-CD': null, 'SX-CN': null, 'SX-VL': null,
  'DT-NC': 'dtn', '3-MN': 'gd', '4-TH': 'gd', '5-THCS': 'gd', '6-THPT': 'gd',
  CQ: 'cq', DL: 'dv', 'DT-TG': 'tg', AN: 'an', QP: 'an', GT: 'htkt', NTR: 'htkt', HTK: 'htkt',
  NN: null, RSX: null, RPH: null, RDD: null, TS: null, BBC: 'bbc', HO: 'nuoc', SS: 'nuoc', MNB: 'nuoc'
};
export const MANUAL_LAND_KEYS = Object.keys(KEY_LAND_RULE);

function foldLayer(layerName) {
  return String(layerName || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'D').toUpperCase();
}

export function landRule(layerName) {
  const s = foldLayer(layerName);
  const key = (s.split('→')[1] || '').trim();
  if (Object.hasOwn(KEY_LAND_RULE, key)) return LAND_RULES.find(r => r.key === KEY_LAND_RULE[key]) || null;
  return LAND_RULES.find(r => r.re.test(s)) || null;
}

export function landColor(layerName) {
  return (landRule(layerName) || {}).color || '';
}

export function landLabel(layerName) {
  return (landRule(layerName) || {}).label || 'Đất khác';
}

export function landPolylineStyle(layerName) {
  const color = washTone(landColor(layerName) || '#94a3b8');
  return { color, weight: FRAME_PX, opacity: 0.95, fillColor: color, fillOpacity: washFillOpacity(lotFillAlpha()) };
}

// Lô hạ tầng nhập khớp thủ công: layer "<tên> → <mã loại>" (cadImportUi), mã cấp đô thị thêm _DT
const TYPE_CODE_PATTERN = { CV: '1-CV', BDX: '2-BDX', MN: '3-MN', TH: '4-TH', THCS: '5-THCS', THPT: '6-THPT', YT: '7-YT', VH: '8-VH', TM: '9-TM', CSD: '12-CSD' };

// Tên loại đất tự do (shapefile gServer, CAD trước TT16) luôn đọc được tiếng Việt nhưng có thể không dấu, viết liền, tách rời
// hoặc viết tắt. Cụm từ dò trên chuỗi bỏ dấu, viết hoa, bỏ hết khoảng trắng / dấu câu nên "datcayxanh", "Đất_cây xanh" như nhau.
// Thứ tự quan trọng: cây xanh / bãi xe trước công cộng ("cây xanh sử dụng công cộng", "bãi đỗ xe công cộng"),
// thể thao trước văn hóa, hỗn hợp trước dịch vụ ("hỗn hợp nhà ở và dịch vụ"), công cộng trước dịch vụ.
const SCHOOL_LEVELS = [['6-THPT', /THPT|TRUNGHOCPHOTHONG/], ['5-THCS', /THCS|TRUNGHOCCOSO/], ['4-TH', /TIEUHOC/], ['3-MN', /MAMNON|MAUGIAO|NHATRE/]];
const PHRASE_RULES = [
  // CXHC / trồng cây giá–chá / trồng thuần ngập mặn (QHCT Rú Chá): cây xanh hạn chế — xanh #009900,
  // không mượn RSX tối (#3f7f4f) kẻo hòa nền vệ tinh rừng và không dùng thinLight (viền trắng nhạt).
  ['CX-HC', /CAYXANH(SUDUNG)?HANCHE|CAYGIA|CAYCHA|TRONGTHUAN.*NGAPMAN|CAYNGAPMAN|CXNM/],
  // Công viên chủ đề / cây xanh cách ly = chuyên dụng (CXCD); phải trước rule CONGVIEN → 1-CV.
  ['CX-CD', /CAYXANH(CHUYENDUNG|CACHLY|PHONGHO)|CONGVIENCHUDE/],
  ['1-CV', /CAYXANH|CONGVIEN|VUONHOA|DIEMXANH/],
  ['2-BDX', /BAI(DO)?XE|DOXE|TRAMSAC/],
  // "quảng trường" không phải trường học: chữ TRUONG phải đứng sau ĐẤT / KHU
  ['SCHOOL', /TRUONGHOC|(DAT|KHU)TRUONG|GIAODUC|MAMNON|MAUGIAO|NHATRE|TIEUHOC|THCS|THPT|TRUNGHOC/],
  ['7-YT', /YTE|BENHVIEN|TRAMY|PHONGKHAM/],
  ['TDTT', /THEDUC|THETHAO|TDTT|SANVANDONG/],
  ['8-VH', /VANHOA|QUANGTRUONG|TUONGDAI|SINHHOATCONGDONG/],
  ['DL', /DULICH|NGHIDUONG|RESORT/],
  ['O-HH', /HONHOP|KETHOP/],
  ['CC-DV', /CONGCONG|DVCC|CCDV|HTCC/],
  ['9-TM', /SIEUTHI|THUONGMAI|TTTM|DVTM|TMDV|DICHVU|(DAT|KHU)CHO/],
  ['O-LX', /LANGXOM|DANCUNONGTHON|DATONONGTHON/],
  ['O-NO', /NHAO|CHUNGCU|BIETTHU|LIENKE|TAIDINHCU|NOXH|DATODOTHI/],
  ['DT-TG', /DITICH|TONGIAO|TINNGUONG|DINHCHUA|LANGTAM|NHATHO/],
  ['CQ', /COQUAN|TRUSO|HANHCHINH|SUNGHIEP|CONGTRINHSUNGHIEP/],
  ['AN', /ANNINH/],
  ['QP', /QUOCPHONG/],
  ['DT-NC', /DAOTAO|NGHIENCUU/],
  ['GT', /GIAOTHONG|BENTHUYEN|BENXE|DUONGPHO|DUONGQUYHOACH|LONGDUONG|LEDUONG|VIAHE|DUONGSAT/],
  ['NTR', /NGHIA(TRANG|DIA)|CATTANG|LUHUONG|HOATANG|TANGLE/],
  ['HTK', /HTKT|HATANG(KYTHUAT|KHAC)|DAUMOI|XULY(NUOC|RAC|CHATTHAI)|TRAMBIENAP|KHUKYTHUAT|XAYDUNGNGAM|CONGTRINHNGAM|BAITAPKETRAC/],
  ['SX-CN', /CONGNGHIEP|KHOBAI|KHOTANG|BENBAI|SANBAI|TIEUTHUCONG|LANGNGHE|HATANGSANXUAT/],
  ['SX-VL', /KHOANGSAN|VATLIEU|BAITAPKETCAT/],
  // Mặt nước / sông trước rừng: «mặt nước trong rừng ngập mặn» → HO, không RPH
  ['HO', /MATNUOC|HONUOC|HODIEUHOA|HOAO/],
  ['SS', /SONG|SUOI|KENH|RACH/],
  ['RDD', /RUNGDACDUNG/],
  ['RPH', /RUNGPHONGHO|RUNGNGAPMAN/],
  ['RSX', /RUNGSANXUAT/],
  ['TS', /THUYSAN|NUOITRONG/],
  ['NN', /NONGNGHIEP|TRONGLUA|DATLUA|CAYHANGNAM|CAYLAUNAM/],
  ['BBC', /BAIBOI|BAICAT|CATVENBIEN/],
  // Đất trống / dự trữ: TT16 không có ký hiệu riêng, tô theo đất chưa sử dụng
  ['DCS', /CHUASUDUNG|BOHOANG|DUTRU|DATTRONG/]
];
// Ký hiệu viết tắt đứng riêng (ký hiệu lô "CXCD.A-01", "DDL2", "OHT.C-11"), so trên từng từ đã bỏ số ở cuối.
// Không nhận AN / TT / SON... vì trùng địa danh (Thuận An, Thanh Sơn) hay từ viết tắt chung.
// Ký hiệu lô QHPK Huế: MN = mặt nước (mầm non chỉ khi tên có chữ trường, xem SCHOOL_WORDS), CSD = đất bằng chưa sử dụng,
// DPT = đất dự trữ phát triển, DDL = đất du lịch, DTS = đất nuôi trồng thủy sản
const CODE_TOKENS = {
  CXCD: 'CX-CD', CXCL: 'CX-CD', CXHC: 'CX-HC', CXNM: 'CX-HC', CXCC: '1-CV', CXDVO: '1-CV', CXDT: '1-CV', CX: '1-CV', CV: '1-CV',
  BDX: '2-BDX', BX: '2-BDX', MN: 'HO', TH: '4-TH', THCS: '5-THCS', THPT: '6-THPT', YT: '7-YT', VH: '8-VH', TDTT: 'TDTT',
  CHO: '9-TM', TM: '9-TM', TMDV: '9-TM', DVTM: '9-TM', TTTM: '9-TM', DV: '9-TM', CC: 'CC-DV', CCDV: 'CC-DV', DVCC: 'CC-DV',
  HH: 'O-HH', OHT: 'O-NO', OCT: 'O-NO', OM: 'O-NO', ODT: 'O-NO', NO: 'O-NO', NOXH: 'O-NO', OXH: 'O-NO', TDC: 'O-NO', LK: 'O-NO', BT: 'O-NO',
  OB: 'O-NO', OBT: 'O-NO', OL: 'O-NO', OLK: 'O-NO', OH: 'O-NO',
  ONT: 'O-LX', LX: 'O-LX', CQ: 'CQ', DL: 'DL', DDL: 'DL', DNG: 'DL', TG: 'DT-TG', DTTG: 'DT-TG', TGTN: 'DT-TG', ANQP: 'AN', QP: 'QP',
  GT: 'GT', DGT: 'GT', HTKT: 'HTK', NTR: 'NTR', NTD: 'NTR', CN: 'SX-CN', KCN: 'SX-CN', NN: 'NN', LUA: 'NN', LUC: 'NN',
  RPH: 'RPH', RDD: 'RDD', RSX: 'RSX', NTS: 'TS', DTS: 'TS', SMN: 'SS', MNC: 'HO', DCS: 'DCS', BCS: 'DCS', NCS: 'DCS', CSD: 'DCS', DPT: 'DCS'
};
// Chỉ nhận khi cả giá trị là ký hiệu lô ("P2", "SN.01", "DT 1.02"): đứng trong câu thì trùng chữ viết tắt khác (DT = đô thị)
// SCHOOL: đất giáo dục chưa rõ cấp (khớp thủ công → chọn cấp từng lô)
const LOT_ONLY_TOKENS = {
  P: '2-BDX', SN: 'CQ', DT: 'DT-TG', TN: 'DT-TG', AN: 'AN', GD: 'SCHOOL', HTK: 'HTK', DNN: 'NN', SX: 'SX-CN',
  CVDT: '1-CV', VHDT: '8-VH', YTDT: '7-YT', TMDT: '9-TM'
};

/** Chữ viết tắt đầu của giá trị chỉ gồm ký hiệu lô viết hoa ("CX4.14" → "CX", "OB 1.22" → "OB", "CV-CX.2" → "CV"); '' nếu không phải */
export function lotCodePrefix(text) {
  const s = String(text ?? '').trim();
  if (!s || s.length > 20 || !/^[A-Z][A-Z0-9\s._\-/]*$/.test(s)) return '';
  const head = s.match(/^[A-Z]+/)[0];
  return head.length <= 6 ? head : '';
}

/** Khóa TT16 theo ký hiệu lô viết tắt (CX/CV cây xanh, OB/OL/OH đất ở, P bãi xe, SN cơ quan, TG/DT/TN tôn giáo – di tích...) */
export function lotCodePatternKey(text) {
  const head = lotCodePrefix(text);
  return head ? CODE_TOKENS[head] || LOT_ONLY_TOKENS[head] || '' : '';
}

// Cấp trường viết tắt trong tên đã có chữ trường / giáo dục ("Đất trường THCS, TH, MN")
const SCHOOL_WORDS = { TH: '4-TH', MN: '3-MN' };
// Nhóm đất landRule (tên tách rời: "dat o", "ODT", "N - AO"...) chưa trúng cụm từ trên → ký hiệu TT16 gần nhất
const RULE_PATTERN = {
  o: () => 'O-NO', cc: () => 'CC-DV', dv: () => '9-TM', dtn: () => 'DT-NC', gd: () => '4-TH',
  cq: () => 'CQ', tg: () => 'DT-TG',
  htkt: () => 'HTK', csd: () => 'DCS', an: () => 'AN', nuoc: () => 'HO', bbc: () => 'BBC'
};

function schoolPatternKey(compact, words) {
  const hits = SCHOOL_LEVELS.filter(([, re]) => re.test(compact)).map(([k]) => k);
  Object.entries(SCHOOL_WORDS).forEach(([w, key]) => { if (words.includes(w)) hits.push(key); });
  return new Set(hits).size === 1 ? hits[0] : '4-TH';
}

function freePatternKey(text) {
  const [name, typeCode] = foldLayer(text).split('→').map(x => x.trim());
  const words = name.split(/[^A-Z0-9]+/).filter(Boolean);
  const compact = words.join('');
  const base = String(typeCode || '').replace(/_DT$/, '');
  if (TYPE_CODE_PATTERN[base]) {
    if (base === 'VH' && /THEDUC|THETHAO|TDTT/.test(compact)) return 'TDTT';
    return TYPE_CODE_PATTERN[base];
  }
  if (Object.hasOwn(KEY_LAND_RULE, base)) return base;
  const hit = PHRASE_RULES.find(([, re]) => re.test(compact));
  if (hit) return hit[0] === 'SCHOOL' ? schoolPatternKey(compact, words) : hit[0];
  const rule = landRule(name);
  if (rule && RULE_PATTERN[rule.key]) return RULE_PATTERN[rule.key]();
  const code = words.map(w => w.replace(/\d+$/, '')).find(w => CODE_TOKENS[w]);
  return code ? CODE_TOKENS[code] : '';
}

// Ký hiệu lô (chữ viết tắt liền số: "CXHC.A-02", "DDL2", "OHT.C-11") chỉ rõ chức năng hơn phần mô tả kèm theo
// ("Điểm di tích CXHC.A-02" là cây xanh hạn chế có di tích bên trong)
const LOT_CODE_RE = /(?:^|[^A-Z0-9])([A-Z]{2,6})(?=[._-]?(?:[A-Z][._-]?)?\d)/g;
function lotCodeKey(text) {
  const code = [...foldLayer(text).matchAll(LOT_CODE_RE)].map(m => m[1]).find(w => CODE_TOKENS[w]);
  return code ? CODE_TOKENS[code] : '';
}

// Tên lô ghi lúc nhập: "<layer> <ký hiệu lô> – <tên file> #<thứ tự>" hoặc tên riêng; bỏ phần layer và tên file
function lotNameText(lotName, layerName) {
  let s = String(lotName || '').split(' – ')[0].trim();
  if (layerName && s.startsWith(layerName)) s = s.slice(String(layerName).length);
  return s.trim();
}

// Nhãn đồ án gisHue (QHC Chân Mây, Phú Lộc, Vĩnh Hưng, các xã) không có trong bảng TT16 nên rơi về xám: mượn màu và hoa văn
// loại đất gần nhất, tên hiển thị giữ nguyên. Khóa so trên chuỗi bỏ dấu, viết hoa, bỏ khoảng trắng / dấu câu.
const LABEL_ALIAS = {
  PHATTRIENDANCUDOTHI: 'O-NO',
  DATDANCUDOTHIHIENTRANG: 'O-NO',
  XAYDUNGCANGCHANMAYVAHAUCANCANG: 'HTK',
  DATCANGCHANMAYVAHAUCANCANG: 'HTK',
  DATCOSOHATANG: 'HTK',
  DATCONGTRINHBUUCHINHVIENTHONG: 'HTK',
  DATSANXUATKINHDOANH: '9-TM',
  DATTRONGTROT: 'NN',
  DATTRONGTROTKHAC: 'NN',
  DATHOAMAU: 'NN',
  DATRUNG: 'RSX',
  DATLAMNGHIEP: 'RSX',
  NUOCMAT: 'HO',
  // QHCT: nhãn gisHue ngoài bảng TT16 — mượn màu/hoa văn, tên hiển thị giữ nguyên (landAliasName)
  RUNGNGAPMAN: 'RPH',
  // Rú Chá: ký hiệu lô CXHC/CXNM = cây xanh hạn chế (xanh sáng), không RSX tối trên nền rừng
  DATTRONGTHUANCAYGIA: 'CX-HC',
  DATTRONGTHUANCAYNGAPMANKHAC: 'CX-HC',
  DATKHOTANGBENBAI: 'SX-CN',
  DATSANBAI: 'SX-CN',
  DATKHUQUANLY: 'CQ',
  NHAHOATANG: 'NTR',
  NHATANGLE: 'NTR',
  // «Đất quy hoạch» không chức năng chi tiết → DCS; «Đất khác»/#252 để trống (không đoán)
  DATQUYHOACH: 'DCS',
  // QHC xã / gisHue: tên rõ nghĩa nhưng không khớp PATTERN_CODES — mượn màu, giữ tên hiển thị.
  DATTRONG: 'DCS',
  DATXULYCHATTHAIRAN: 'HTK',
  HATANGSANXUAT: 'SX-CN',
  DATSINHHOATCONGDONG: '8-VH',
  DATLANGNGHE: 'SX-CN',
  DATBAITAPKETRACTHAIXAYDUNG: 'HTK',
  DATBAITAPKETCATSAN: 'SX-VL',
  // QHC trung tâm (nhãn landOf khi không khóa TT16 / tên layer đầy đủ)
  DATHATANGKYTHUATKHACCAPDOTHI: 'C-HTDT',
  DATHATANGKYTHUATKHACNGOAIDOTHI: 'C-HTNG',
  DATDUTRUPHATTRIEN: 'DCS',
  DATKHUDUTRUPHATTRIEN: 'DCS',
  DUTRUPHATTRIEN: 'DCS'
};
const aliasOf = (text) => {
  const compact = foldLayer(text).replace(/[^A-Z0-9]+/g, '');
  if (!compact) return '';
  if (LABEL_ALIAS[compact]) return LABEL_ALIAS[compact];
  // Tiền tố nhãn dài (vd. DATTRONGTHUANCAYGIACAYCHA vẫn khớp DATTRONGTHUANCAYGIA)
  let best = '';
  let bestKey = '';
  for (const key of Object.keys(LABEL_ALIAS)) {
    if (key.length < 12) continue;
    if (compact.startsWith(key) && key.length > bestKey.length) {
      bestKey = key;
      best = LABEL_ALIAS[key];
    }
  }
  return best;
};

/** Tên gốc của lô mà màu / hoa văn mượn loại đất khác (LABEL_ALIAS), '' nếu lô theo ký hiệu TT16 thường: nơi hiển thị tên loại đất dùng tên này thay nhãn ký hiệu. */
export function landAliasName(layerName, lotName = '') {
  if (aliasOf(layerName)) return String(layerName).trim();
  const own = lotName ? lotNameText(lotName, layerName) : '';
  return own && aliasOf(own) ? own : '';
}

// Lớp GIS đã ánh xạ rõ một loại TT16: thắng mã lô lệch họ (mở rộng khóa GT/mặt nước #257).
// Chỉ tinh chỉnh thật: BDX trên GT; CXCD/CXHC trên cây xanh công cộng; cấp trường trên lớp trường chung.
const SCHOOL_KEYS = new Set(['3-MN', '4-TH', '5-THCS', '6-THPT']);
const ROAD_REFINE = new Set(['2-BDX']);
const GREEN_UPGRADE = new Set(['CX-CD', 'CX-HC', 'T-CXCD', 'T-CXHC']);
const LAYER_LOCK_ALLOW = {
  GT: ROAD_REFINE, 'T-GT': ROAD_REFINE, 'C-GTDT': ROAD_REFINE, 'C-GTDN': ROAD_REFINE,
  // Mặt nước / sông: không đổi họ (SS↛HO). Cây xanh công cộng mới được nâng CXCD/CXHC.
  '1-CV': GREEN_UPGRADE, 'T-CXCC': GREEN_UPGRADE
};

/** Lớp đã nêu đúng một cấp trường (→ MN/TH… hoặc chỉ THPT/THCS/… trong tên): giữ cấp đó. */
function layerHasExplicitSchoolLevel(layerName) {
  const typeCode = String(foldLayer(layerName).split('→')[1] || '').trim().replace(/_DT$/, '');
  if (typeCode && (TYPE_CODE_PATTERN[typeCode] === '3-MN' || TYPE_CODE_PATTERN[typeCode] === '4-TH'
    || TYPE_CODE_PATTERN[typeCode] === '5-THCS' || TYPE_CODE_PATTERN[typeCode] === '6-THPT'
    || typeCode === 'THCS' || typeCode === 'THPT')) return true;
  const compact = foldLayer(layerName).replace(/[^A-Z0-9]+/g, '');
  const hits = SCHOOL_LEVELS.filter(([, re]) => re.test(compact)).map(([k]) => k);
  return new Set(hits).size === 1;
}

function layerLocksOutCode(layerKey, codeKey, layerName = '') {
  if (!layerKey) return false;
  if (!codeKey || codeKey === layerKey) return !codeKey;
  // Trường học chung: mã lô chọn cấp. Lớp đã rõ một cấp thì khóa.
  if (SCHOOL_KEYS.has(layerKey) && SCHOOL_KEYS.has(codeKey)) {
    return layerHasExplicitSchoolLevel(layerName);
  }
  const allow = LAYER_LOCK_ALLOW[layerKey];
  if (allow) return !allow.has(codeKey);
  // Mọi khóa TT16 cụ thể khác (DT-NC, O-NO, SS, HO…): mã lô lệch không được đè.
  return !!(TT16_STYLES[layerKey] || SCHOOL_KEYS.has(layerKey));
}

/** Mã lô viết tắt (CXCD.01, TH17, GD.1): CODE_TOKENS rồi LOT_ONLY (GD → cấp trường). */
function lotNameCodeKey(text) {
  const byToken = lotCodeKey(text);
  if (byToken) return byToken;
  const only = lotCodePatternKey(text);
  if (!only) return '';
  if (only !== 'SCHOOL') return only;
  const words = foldLayer(text).split(/[^A-Z0-9]+/).filter(Boolean);
  return schoolPatternKey(words.join(''), words);
}

/** Khóa hoa văn TT16 của tên layer đất (bỏ tiền tố giai đoạn và hậu tố cấp; tên tự do theo từ khóa), '' nếu không có.
 *  lotName: layer không cho biết loại đất (VD shapefile không có trường chức năng, layer = tên file) thì dò ký hiệu / tên lô.
 *  Ký hiệu lô cùng họ được tinh chỉnh (CXCD trên cây xanh công cộng; MN/TH/THCS trên lớp trường chung).
 *  Lớp đã rõ loại (DAT_DaotaoNC, «Đất đào tạo…», GT, mặt nước…) thắng mã lô lệch họ. */
export function landPatternKey(layerName, lotName = '') {
  // Tile QHC trung tâm ghi sẵn khóa TT16 (C-DVO, C-HH…): nhận đúng khóa, không rơi về xám #94a3b8.
  const raw = String(layerName || '').trim();
  if (raw && TT16_STYLES[raw]) return raw;
  const aliased = aliasOf(layerName) || (lotName ? aliasOf(lotNameText(lotName, layerName)) : '');
  if (aliased) return aliased;
  const t = foldLayer(layerName).split(/[_\s.-]+/).filter(Boolean);
  const core = LAYER_STAGE.has(t[0]) ? t.slice(1) : t.slice();
  while (core.length) {
    const hit = patternByCode.get(core.join('_'));
    if (hit) {
      // PATTERN_CODES đã rõ loại (DAT_DaotaoNC…): vẫn cho mã lô cùng họ tinh chỉnh, chặn lệch họ.
      const own = lotName ? lotNameText(lotName, layerName) : '';
      const fromCode = own ? lotNameCodeKey(own) : '';
      if (fromCode && !layerLocksOutCode(hit, fromCode, layerName)) return fromCode;
      return hit;
    }
    if (core.length <= 2 || !LAYER_LEVEL.has(core[core.length - 1])) break;
    core.pop();
  }
  const own = lotName ? lotNameText(lotName, layerName) : '';
  const fromLayer = freePatternKey(layerName);
  const fromCode = own ? lotNameCodeKey(own) : '';
  if (fromLayer && layerLocksOutCode(fromLayer, fromCode, layerName)) return fromLayer;
  return fromCode || fromLayer || (own ? freePatternKey(own) : '');
}

/** Các loại đất chọn được khi Admin đổi lớp 1 lô (thứ tự chú giải Mục 04) */
export const TT16_LAND_KEYS = LEGEND_KEYS.filter(k => TT16_STYLES[k]);

const ARROW_CODE = Object.fromEntries(Object.entries(TYPE_CODE_PATTERN).map(([code, key]) => [key, code]));

/**
 * Tên layer mới khi chuyển lô sang loại đất key: giữ tiền tố giai đoạn (HT_ / QHDD_ / QHDH_ / QH_) của layer cũ
 * vì viền lô đọc giai đoạn từ đó. Ưu tiên tên phân lớp TT16; loại ngoài TT16 dùng dạng khớp thủ công "<layer cũ> → <mã>".
 */
export function layerForPattern(key, oldLayer = '') {
  if (!TT16_STYLES[key]) return '';
  const old = String(oldLayer || '').trim();
  const stage = (old.match(/^(HT|QHDD|QHDH|QH)[_\s.-]/i) || [''])[0];
  const codes = (PATTERN_CODES.find(([k]) => k === key) || [key, []])[1];
  const base = old.split('→')[0].trim() || 'Lô';
  const candidates = [
    `${stage}${TT16_STYLES[key].layer}`,
    ...codes.map(c => `${stage}${c}`),
    `${base} → ${ARROW_CODE[key] || key}`
  ];
  return candidates.find(c => c.length <= 60 && landPatternKey(c) === key) || candidates[candidates.length - 1].slice(0, 60);
}

/** Ranh đất đồ án: thu nhỏ tô đặc màu ký hiệu; phóng tới ngưỡng hoa văn thì kẻ pattern cùng màu */
export function landParcelStyle(layerName, { detailed = false, phase = 'HT', name = '', geometry = null } = {}) {
  const key = landPatternKey(layerName, name);
  if (isTransportLand(key, layerName, name)) {
    // Lớp/tên giao thông: luôn xám GT — không mượn màu YT/TMDV/CX từ ký hiệu lô lệch.
    const roadKey = TRANSPORT_KEYS.has(key) ? key : 'GT';
    return roadLotStyle(TT16_STYLES[roadKey]?.color || '#5b5b5b');
  }
  if (key && TT16_STYLES[key]) {
    return tt16SymbolStyle(key, TT16_STYLES[key].color, layerName, { scenario: phase, detailed, name, geometry });
  }
  const base = landPolylineStyle(layerName);
  const frame = frameStyle(layerName, phase, true, false);
  return { ...base, ...frame, color: base.color };
}
