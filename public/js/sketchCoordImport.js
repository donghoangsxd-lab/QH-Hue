// Nhập danh sách tọa độ (Word / Excel / PDF text) → đỉnh WGS84 cho phác thảo.
// Tái dùng vn2000ToWgs84 (cadImport.js). Diện tích VN-2000 tính trên mặt phẳng mét (shoelace).

import { vn2000ToWgs84, CRS_PRESETS } from './cadImport.js';
import { geodesicArea, geodesicLength, perimeter } from './workers/lib/measure.js';

/** Phạm vi WGS84 quanh TP. Huế — cảnh báo điểm ngoài vùng. */
export const HUE_WGS84 = {
  latMin: 15.8,
  latMax: 17.0,
  lngMin: 106.9,
  lngMax: 108.4
};

/** Phạm vi mét VN-2000 TT-Huế để tự nhận diện cột. */
const VN_X_BAC = { min: 1_000_000, max: 2_000_000 };
const VN_Y_DONG = { min: 0, max: 1_000_000 };

const CLOSE_EPS_M = 0.05;
const CLOSE_EPS_DEG = 1e-9;

/**
 * Đọc số thập phân kiểu `.` hoặc Việt Nam `,` (kèm dấu nghìn).
 * VD: 1800541.00 | 1800541,00 | 1.800.541,00 | 1,800,541.00
 */
export function parseVnNumber(raw) {
  if (raw == null) return NaN;
  let s = String(raw).trim().replace(/\s+/g, '');
  if (!s) return NaN;
  s = s.replace(/^[+=]/, '');
  if (!/^-?[\d.,]/.test(s)) return NaN;

  const neg = s.startsWith('-');
  if (neg) s = s.slice(1);
  if (!/^[\d.,]+$/.test(s)) return NaN;

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  let normalized;
  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) normalized = s.replace(/\./g, '').replace(',', '.');
    else normalized = s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    const frac = s.length - lastComma - 1;
    if (frac > 0 && frac <= 6) normalized = s.replace(/\./g, '').replace(',', '.');
    else normalized = s.replace(/,/g, '');
  } else {
    const dots = (s.match(/\./g) || []).length;
    if (dots > 1) normalized = s.replace(/\./g, '');
    else normalized = s;
  }

  const n = Number(normalized);
  if (!Number.isFinite(n)) return NaN;
  return neg ? -n : n;
}

function isNumericToken(tok) {
  return /^-?[\d.,]+$/.test(String(tok || '').trim());
}

function looksLikeLabel(tok) {
  const t = String(tok || '').trim();
  if (!t || isNumericToken(t)) return false;
  if (/^(?:M|Đ|G|P|T|A|B|C|D|N|X|Y)\d+$/iu.test(t)) return true;
  if (/^[A-Za-zĐđ]+\d*$/u.test(t)) return true;
  if (/^\d+[A-Za-zĐđ]+$/u.test(t)) return true;
  return false;
}

/** Tách token: tab / ; / | / khoảng trắng (giữ nguyên số có dấu). */
function tokenize(line) {
  return String(line || '')
    .replace(/\u00a0/g, ' ')
    .trim()
    .split(/[\t|;]+|\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** Bắt mọi số hợp lệ trong dòng (PDF text dính chữ). */
function extractNumbers(line) {
  const found = [];
  const re = /-?(?:\d{1,3}(?:\.\d{3})+,\d+|\d{1,3}(?:,\d{3})+\.\d+|\d+,\d+|\d+\.\d+|\d+)/g;
  let m;
  while ((m = re.exec(line))) {
    const n = parseVnNumber(m[0]);
    if (Number.isFinite(n)) found.push({ value: n, index: m.index, raw: m[0] });
  }
  return found;
}

/**
 * Một dòng → { label?, a, b, lineIndex } hoặc null nếu không đủ 2 số.
 * Bỏ qua tiêu đề / chữ thừa.
 */
export function parseCoordLine(line, lineIndex = 0) {
  const raw = String(line || '').replace(/\u00a0/g, ' ').trim();
  if (!raw) return null;

  const toks = tokenize(raw);
  let label = null;
  const nums = [];

  for (const tok of toks) {
    if (isNumericToken(tok)) {
      const n = parseVnNumber(tok);
      if (Number.isFinite(n)) nums.push({ value: n, raw: tok });
      continue;
    }
    if (nums.length === 0 && looksLikeLabel(tok) && !label) label = tok;
  }

  function pairFromNums(list) {
    if (list.length < 2) return null;
    // STT số thuần (1, 2, …) đứng trước hai tọa độ lớn
    if (list.length >= 3 && Math.abs(list[0].value) < 10000
      && Math.abs(list[1].value) >= 1000 && Math.abs(list[2].value) >= 100) {
      return {
        label: label || String(Math.trunc(list[0].value)),
        a: list[1].value,
        b: list[2].value
      };
    }
    return {
      label: label || `M${lineIndex + 1}`,
      a: list[0].value,
      b: list[1].value
    };
  }

  if (nums.length >= 2) {
    const pair = pairFromNums(nums);
    return { ...pair, lineIndex };
  }

  const extracted = extractNumbers(raw).map((e) => ({ value: e.value, raw: e.raw, index: e.index }));
  if (extracted.length < 2) return null;

  if (!label) {
    const head = raw.slice(0, extracted[0].index).trim();
    const lab = head.split(/[\s,;|]+/).filter(Boolean)[0];
    if (lab && looksLikeLabel(lab)) label = lab;
  }

  const pair = pairFromNums(extracted);
  return { ...pair, lineIndex };
}

/** Phân tích toàn bộ text → hàng thô (chưa gán trục). */
export function parseCoordText(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const rows = [];
  const skipped = [];
  lines.forEach((line, i) => {
    const row = parseCoordLine(line, i);
    if (row) rows.push(row);
    else if (line.trim()) skipped.push({ lineIndex: i, text: line.trim() });
  });
  return { rows, skipped, lineCount: lines.length };
}

/**
 * Tự nhận diện thứ tự cột.
 * @returns {'xy'|'yx'} xy = cột1=X Bắc / Vĩ độ; yx = cột1=Y Đông / Kinh độ
 */
export function detectColumnOrder(rows, crs = 'vn2000') {
  if (!rows.length) return 'xy';
  let xy = 0;
  let yx = 0;
  for (const r of rows) {
    const { a, b } = r;
    if (crs === 'wgs84') {
      const aLat = a >= HUE_WGS84.latMin && a <= HUE_WGS84.latMax;
      const bLng = b >= HUE_WGS84.lngMin && b <= HUE_WGS84.lngMax;
      const aLng = a >= HUE_WGS84.lngMin && a <= HUE_WGS84.lngMax;
      const bLat = b >= HUE_WGS84.latMin && b <= HUE_WGS84.latMax;
      if (aLat && bLng) xy++;
      if (aLng && bLat) yx++;
    } else {
      const aX = a > VN_X_BAC.min && a < VN_X_BAC.max;
      const bY = b >= VN_Y_DONG.min && b < VN_Y_DONG.max;
      const aY = a >= VN_Y_DONG.min && a < VN_Y_DONG.max;
      const bX = b > VN_X_BAC.min && b < VN_X_BAC.max;
      if (aX && bY) xy++;
      if (aY && bX) yx++;
    }
  }
  if (yx > xy) return 'yx';
  return 'xy';
}

function sameProjected(a, b) {
  return Math.hypot(a.easting - b.easting, a.northing - b.northing) <= CLOSE_EPS_M;
}

function sameWgs(a, b) {
  return Math.abs(a.lat - b.lat) <= CLOSE_EPS_DEG && Math.abs(a.lng - b.lng) <= CLOSE_EPS_DEG;
}

function planeAreaM2(pts) {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    sum += p.easting * q.northing - q.easting * p.northing;
  }
  return Math.abs(sum) / 2;
}

function planeLengthM(pts, closed) {
  if (pts.length < 2) return 0;
  let sum = 0;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    sum += Math.hypot(q.easting - p.easting, q.northing - p.northing);
  }
  return sum;
}

/**
 * @param {object} opts
 * @param {'vn2000'|'wgs84'} [opts.crs]
 * @param {'auto'|'xy'|'yx'} [opts.order]  xy = X Bắc / Vĩ độ trước
 * @param {'polygon'|'polyline'} [opts.shape]
 */
export function buildCoordImport(text, opts = {}) {
  const crs = opts.crs === 'wgs84' ? 'wgs84' : 'vn2000';
  const shape = opts.shape === 'polyline' ? 'polyline' : 'polygon';
  const parsed = parseCoordText(text);
  const orderOpt = opts.order === 'xy' || opts.order === 'yx' ? opts.order : 'auto';
  const order = orderOpt === 'auto' ? detectColumnOrder(parsed.rows, crs) : orderOpt;

  const points = [];
  const warnings = [];

  for (const row of parsed.rows) {
    let northing = null;
    let easting = null;
    let lat;
    let lng;
    let x = null;
    let y = null;

    if (crs === 'wgs84') {
      if (order === 'xy') {
        lat = row.a;
        lng = row.b;
      } else {
        lng = row.a;
        lat = row.b;
      }
    } else {
      const xBac = order === 'xy' ? row.a : row.b;
      const yDong = order === 'xy' ? row.b : row.a;
      x = xBac;
      y = yDong;
      northing = xBac;
      easting = yDong;
      [lat, lng] = vn2000ToWgs84(easting, northing, CRS_PRESETS.HUE_3);
    }

    const outside = !(
      lat >= HUE_WGS84.latMin && lat <= HUE_WGS84.latMax
      && lng >= HUE_WGS84.lngMin && lng <= HUE_WGS84.lngMax
    );
    if (outside) warnings.push(`Điểm ${row.label} ngoài vùng TP. Huế`);

    points.push({
      label: row.label,
      a: row.a,
      b: row.b,
      x,
      y,
      northing,
      easting,
      lat,
      lng,
      outside,
      lineIndex: row.lineIndex
    });
  }

  let closedDropped = false;
  if (shape === 'polygon' && points.length >= 2) {
    const first = points[0];
    const last = points[points.length - 1];
    const same = crs === 'vn2000'
      ? sameProjected(first, last)
      : sameWgs(first, last);
    if (same) {
      points.pop();
      closedDropped = true;
    }
  }

  const minPts = shape === 'polygon' ? 3 : 2;
  let areaM2 = 0;
  let lengthM = 0;
  if (crs === 'vn2000' && points.every((p) => p.easting != null)) {
    if (shape === 'polygon' && points.length >= 3) {
      areaM2 = planeAreaM2(points);
      lengthM = planeLengthM(points, true);
    } else if (points.length >= 2) {
      lengthM = planeLengthM(points, false);
    }
  } else {
    const ring = points.map((p) => [p.lng, p.lat]);
    if (shape === 'polygon' && points.length >= 3) {
      areaM2 = geodesicArea(ring).m2;
      lengthM = perimeter(ring);
    } else if (points.length >= 2) {
      lengthM = geodesicLength(ring);
    }
  }

  const tool = shape === 'polygon' ? 'polygon' : 'polyline';
  const shapes = points.length >= minPts
    ? [{ tool, pts: points.map((p) => ({ lat: p.lat, lng: p.lng })) }]
    : [];

  return {
    crs,
    shape,
    order,
    orderAuto: orderOpt === 'auto',
    points,
    skipped: parsed.skipped,
    closedDropped,
    minPts,
    ready: shapes.length > 0,
    areaM2,
    areaHa: areaM2 / 10000,
    lengthM,
    outsideCount: points.filter((p) => p.outside).length,
    warnings: [...new Set(warnings)],
    shapes
  };
}

/** Xóa một dòng theo chỉ số trong textarea. */
export function removeTextLine(text, lineIndex) {
  const lines = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  if (lineIndex < 0 || lineIndex >= lines.length) return String(text || '');
  lines.splice(lineIndex, 1);
  return lines.join('\n');
}

export function formatAreaHa(ha) {
  if (!(ha > 0)) return '—';
  return `${ha.toLocaleString('vi-VN', { maximumFractionDigits: 2, minimumFractionDigits: 2 })} ha`;
}

export function formatAreaM2(m2) {
  if (!(m2 > 0)) return '—';
  return `${Math.round(m2).toLocaleString('vi-VN')} m²`;
}

export function formatLengthM(m) {
  if (!(m > 0)) return '—';
  return `${m.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} m`;
}
