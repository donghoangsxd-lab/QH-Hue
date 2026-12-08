/**
 * Hằng số in MapLibre (STEP 10) — khớp bố cục Leaflet `printLayout.js` nơi có thể,
 * bổ sung A4 + portrait/landscape và tỷ lệ cố định cho pipeline engine.
 */

/** DPI bố cục CSS (khớp Leaflet printLayout) */
export const LAYOUT_DPI = 96;

/** DPI render mục tiêu (migration §9: ~300) */
export const PRINT_DPI = 300;

/** pixelRatio MapLibre = PRINT_DPI / LAYOUT_DPI ≈ 3.125 */
export const PIXEL_RATIO = PRINT_DPI / LAYOUT_DPI;

/** Tham chiếu A3 ngang ở 96 dpi (420×297 mm) — cùng số với Leaflet */
export const A3_REF = { pageW: 1587, pageH: 1122, m: 24, side: 372, gutX: 44, gutY: 36 };

/**
 * Khổ ISO (mm đứng: ngắn × dài). Khi landscape: w = dài, h = ngắn.
 * Leaflet UI chỉ A3–4A0 ngang; pipeline GL hỗ trợ thêm A4 và portrait.
 */
export const PAPER_DEFS = [
  { id: 'a4', label: 'A4', shortMm: 210, longMm: 297 },
  { id: 'a3', label: 'A3', shortMm: 297, longMm: 420 },
  { id: 'a2', label: 'A2', shortMm: 420, longMm: 594 },
  { id: 'a1', label: 'A1', shortMm: 594, longMm: 841 },
  { id: 'a0', label: 'A0', shortMm: 841, longMm: 1189 },
  { id: '2a0', label: '2A0', shortMm: 1189, longMm: 1682 },
  { id: '4a0', label: '4A0', shortMm: 1682, longMm: 2378 }
];

/** Tỷ lệ bản đồ cố định (denominator của 1:N) */
export const MAP_SCALES = [500, 1000, 2000, 5000, 10000, 25000, 50000];

/** Bước thước tỷ lệ đẹp (m) — khớp Leaflet NICE_STEPS */
export const NICE_STEPS = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000];

/** Khổ luôn single-frame nếu GPU cho phép (migration §9) */
export const SINGLE_FRAME_PAPERS = new Set(['a4', 'a3']);

/** Khổ bắt buộc tile-and-stitch (A1/A0 và lớn hơn) */
export const FORCE_STITCH_PAPERS = new Set(['a1', 'a0', '2a0', '4a0']);

/** A2: single nếu vừa limit, stitch nếu vượt */
export const CONDITIONAL_STITCH_PAPERS = new Set(['a2']);

/** Overlap mép ô (CSS px @ LAYOUT_DPI) để che seam + chống nhãn đôi */
export const TILE_OVERLAP_CSS_PX = 64;

/** Trần điểm ảnh RGBA khớp Leaflet BASE_MAX_PIXELS */
export const BASE_MAX_PIXELS = 40e6;

/** Ngân sách bộ nhớ ước lượng (byte) trước khi render — ~160 MB canvas + overhead */
export const MEMORY_BUDGET_BYTES = Math.floor(BASE_MAX_PIXELS * 4 * 1.25);

/** Hệ số an toàn so với MAX_TEXTURE_SIZE / MAX_RENDERBUFFER_SIZE */
export const GL_SIZE_SAFETY = 0.95;

/** Trần canvas MapLibre mặc định khi không đọc được GL */
export const DEFAULT_MAX_CANVAS = 8192;

/** Tối đa 1 context WebGL in đồng thời */
export const MAX_PRINT_GL_CONTEXTS = 1;

/** Timeout chờ map idle + tiles (ms) */
export const IDLE_TIMEOUT_MS = 20000;

export const DEFAULT_NOTE = 'Bản đồ phục vụ tham khảo, không thay thế hồ sơ quy hoạch được phê duyệt.';

export const CITY_ORG = { line1: 'UBND THÀNH PHỐ HUẾ', line2: 'SỞ XÂY DỰNG' };
