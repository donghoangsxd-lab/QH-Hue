/**
 * Định dạng số đo khớp mapEngine.measureText (Leaflet).
 * Chiều dài: ≥1000 m → «X,X km», còn lại mét làm tròn.
 * Diện tích: ≥10000 m² → «X,X ha», còn lại m² làm tròn.
 */

const NUM_FORMAT = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

export function fmtNum(value) {
  return NUM_FORMAT.format(Number(value) || 0);
}

/** Chuỗi chiều dài (không icon) — «Chiều dài: 125 m» / «Chiều dài: 1,2 km» */
export function formatLengthLabel(meters) {
  const m = Number(meters) || 0;
  const len = m >= 1000 ? `${fmtNum(m / 1000)} km` : `${fmtNum(Math.round(m))} m`;
  return `Chiều dài: ${len}`;
}

/** Chuỗi diện tích — «Diện tích: 850 m²» / «Diện tích: 1,2 ha» */
export function formatAreaLabel(m2) {
  const sqm = Number(m2) || 0;
  const area = sqm >= 10000 ? `${fmtNum(sqm / 10000)} ha` : `${fmtNum(Math.round(sqm))} m²`;
  return `Diện tích: ${area}`;
}

/**
 * @param {'distance'|'area'|'profile'} type
 * @param {number} value — mét hoặc m²
 */
export function formatMeasureLabel(type, value) {
  if (type === 'area') return formatAreaLabel(value);
  if (type === 'profile') {
    const m = Number(value) || 0;
    const len = m >= 1000 ? `${fmtNum(m / 1000)} km` : `${fmtNum(Math.round(m))} m`;
    return `Lát cắt: ${len}`;
  }
  return formatLengthLabel(value);
}

/** HTML nhãn đo (lớp phủ) — cùng class Leaflet `.measure-label` */
export function measureLabelHtml(text, { live = false } = {}) {
  const cls = live ? 'measure-label measure-label-live' : 'measure-label';
  return `<div class="${cls}"><span>${escapeHtml(text)}</span></div>`;
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
