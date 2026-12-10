/**
 * ID nguồn/lớp + màu lấy từ Leaflet hiện tại / TT16 (không đoán hex).
 * BUFFER_COLORS ← state.js (TT16_STYLES + 13-BUS / 14-NOXH).
 * SECTOR_COLORS ← htktMarkers.js SECTOR_LOOK.fill.
 * ISO / RADIUS ← mapEngine highlightSingleIsochrone / addNegativeRing.
 * APARTMENT ← apartmentLayer.js PIN; INVEST ← investLayer.js; FLOOD ← floodSim.js.
 */

export const INFRA_BEFORE_DEFAULT = 'slot-tools';

export const SRC = {
  htPoints: 'infra-ht-points',
  apartment: 'infra-apartment',
  invest: 'infra-invest',
  radius: 'infra-radius',
  isochrone: 'infra-isochrone',
  flow: 'infra-flow',
  coverage: 'infra-coverage',
  flood: 'infra-flood',
  parcel: 'infra-parcel'
};

export const LAYER = {
  htCircle: 'infra-ht-circle',
  htPending: 'infra-ht-pending',
  /** Bản đồ nhiệt HTXH — type heatmap client (không GEE). */
  heatmap: 'infra-ht-heatmap',
  apartment: 'infra-apartment-circle',
  investFill: 'infra-invest-fill',
  investLine: 'infra-invest-line',
  radiusFill: 'infra-radius-fill',
  radiusLine: 'infra-radius-line',
  isoFill: 'infra-iso-fill',
  isoLine: 'infra-iso-line',
  flowLine: 'infra-flow-line',
  coverageFill: 'infra-coverage-fill',
  floodDot: 'infra-flood-dot',
  parcelFill: 'infra-parcel-fill',
  parcelLine: 'infra-parcel-line'
};

/** Cùng INFRA_CODES Leaflet heatmapGroups (mapEngine). */
export const HEAT_TYPE_CODES = ['1-CV', '2-BDX', '3-MN', '4-TH', '5-THCS', '7-YT', '8-VH', '9-TM'];

/** state.js BUFFER_COLORS — mã nhóm HTXH / TT16. */
export const BUFFER_COLORS = {
  '1-CV': '#66cc00',
  '2-BDX': '#4d4d99',
  '3-MN': '#ff8f70',
  '4-TH': '#e25b48',
  '5-THCS': '#994c4c',
  '6-THPT': '#992600',
  '7-YT': '#ff00bf',
  '8-VH': '#cc667f',
  '9-TM': '#cc0000',
  '10-PCCC': '#39264c',
  '11-NT': '#5b5b5b',
  '12-CSD': '#f08c00',
  '13-BUS': '#00e5ff',
  '14-NOXH': '#fab005'
};

/** htktMarkers.js SECTOR_LOOK.fill (ngành HTKT). */
export const SECTOR_COLORS = {
  'giao-thong': '#0284c7',
  'cap-nuoc': '#0369a1',
  'cap-dien': '#dc2626',
  'san-nen-thoat-mua': '#a16207',
  'thoat-nuoc-thai': '#7c2d12',
  'chat-thai-ran-nghia-trang': '#57534e',
  'thong-tin-lien-lac': '#7c3aed',
  'tong-hop-duong-ong': '#0f766e',
  'khong-gian': '#f59e0b'
};

/** Điểm FALSE / đề xuất — .cursorrules + getBufferStyle. */
export const PENDING_COLOR = '#f87171';
export const FALLBACK_POINT = '#38bdf8';

/** apartmentLayer.js PIN. */
export const APARTMENT_PIN = {
  noxh: '#144677',
  thuongmai: '#0369a1'
};

/** investLayer.js — vùng kêu gọi / chọn. */
/** Khớp investLayer.js BASE magenta (điểm / ranh kêu gọi đầu tư). */
export const INVEST_FILL = '#ff00ff';
export const INVEST_LINE = '#ff00ff';
export const INVEST_FILL_OPACITY = 0.18;

/** mapEngine SEL_ACCENT / highlightSingleIsochrone. */
export const ISO_FILL = '#22d3ee';
export const ISO_FILL_OPACITY = 0.07;
export const ISO_LINE = '#22d3ee';
/** Fallback vòng chim bay khi không có mạng (mapEngine). */
export const ISO_FALLBACK_FILL = '#38bdf8';
export const ISO_FALLBACK_LINE = '#7dd3fc';
export const ISO_FALLBACK_OPACITY = 0.12;

/**
 * addNegativeRing (mapEngine) — vòng bán kính mét.
 * Ngoài vòng: SEL_NAVY @ SEL_OUTER_OPACITY; trong vòng: SEL_NAVY @ SEL_INNER_OPACITY;
 * viền nét đứt #7dd3fc weight 1.2 opacity 0.85 dashArray 4,5.
 */
export const RADIUS_LINE = '#7dd3fc';
export const RADIUS_FILL = '#04112b'; // SEL_NAVY
export const RADIUS_OUTER_OPACITY = 0.5;
export const RADIUS_INNER_OPACITY = 0.84;
/** @deprecated dùng RADIUS_INNER_OPACITY — giữ alias để không gãy import cũ. */
export const RADIUS_FILL_OPACITY = RADIUS_INNER_OPACITY;
export const RADIUS_LINE_OPACITY = 0.85;
export const RADIUS_LINE_WIDTH = 1.2;
export const RADIUS_LINE_DASH = [4, 5];
/** Vành GeoJSON lng-lat cho lớp âm bản ngoài vòng (tương đương WORLD_RING Leaflet). */
export const RADIUS_WORLD_RING = [
  [-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]
];

/** floodSim.js flooded dots. */
export const FLOOD_FILL = '#ef4444';
export const FLOOD_STROKE = '#7f1d1d';

/** Tô thửa / parcel outline mềm (mapEngine addParcelOutline soft). */
export const PARCEL_FILL_OPACITY = 0.08;
export const PARCEL_LINE = '#ffffff';

/** Lưới phủ — dùng màu accent nhẹ (không heatmap GEE). */
export const COVERAGE_FILL = '#38bdf8';
export const COVERAGE_OPACITY = 0.22;

/** Heatmap MapLibre — opacity mặc định khớp #heatOpacity=30. */
export const HEATMAP_OPACITY = 0.3;

/** line-gradient flow (flowAnimation / SEL_ACCENT họ xanh). */
export const FLOW_GRADIENT = [
  'interpolate',
  ['linear'],
  ['line-progress'],
  0, '#0ea5e9',
  0.5, '#22d3ee',
  1, '#a5f3fc'
];

/** Khóa layer chuyên ngành trong manifest (build-chuyen-nganh). */
export const CN_LAYER_KEYS = [
  'cn_giao_thong',
  'cn_cap_nuoc',
  'cn_cap_dien',
  'cn_san_nen_thoat_mua',
  'cn_thoat_nuoc_thai',
  'cn_chat_thai_ran_nghia_trang',
  'cn_thong_tin_lien_lac',
  'cn_sdd'
];

/** Màu line/poly CN theo SECTOR (htktMarkers). */
export const CN_PAINT = {
  cn_giao_thong: { line: '#0284c7', fill: '#0284c7', point: '#0284c7' },
  cn_cap_nuoc: { line: '#0369a1', fill: '#0369a1', point: '#0369a1' },
  cn_cap_dien: { line: '#dc2626', fill: '#dc2626', point: '#dc2626' },
  cn_san_nen_thoat_mua: { line: '#a16207', fill: '#a16207', point: '#a16207' },
  cn_thoat_nuoc_thai: { line: '#7c2d12', fill: '#7c2d12', point: '#7c2d12' },
  cn_chat_thai_ran_nghia_trang: { line: '#57534e', fill: '#57534e', point: '#57534e' },
  cn_thong_tin_lien_lac: { line: '#7c3aed', fill: '#7c3aed', point: '#7c3aed' },
  cn_sdd: { line: '#64748b', fill: '#94a3b8', point: '#64748b' }
};

export const EMPTY_FC = { type: 'FeatureCollection', features: [] };

export function colorForHtType(type, approved = true) {
  if (!approved) return PENDING_COLOR;
  return BUFFER_COLORS[type] || FALLBACK_POINT;
}

export function colorForSector(sector) {
  return SECTOR_COLORS[sector] || FALLBACK_POINT;
}
