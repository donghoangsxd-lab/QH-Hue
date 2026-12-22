/**
 * Tooltip / số QĐ cho ranh ĐCCB (MapLibre + test Node thuần).
 * Chuẩn hóa để không lặp «số số» khi metadata đã có chữ «số».
 */

/** Bỏ tiền tố «Số» / «Quyết định số» / «số:» thừa; giữ phần số QĐ thật. */
export function normalizeQdNumber(raw) {
  let s = String(raw || '')
    .replace(/\.pdf$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  // Lặp tới khi hết tiền tố «(Quyết định) số»
  for (let i = 0; i < 4; i += 1) {
    const next = s
      .replace(/^quyết\s*định\s+/i, '')
      .replace(/^số[:\s]+/i, '')
      .trim();
    if (next === s) break;
    s = next;
  }
  return s;
}

/**
 * Lấy số QĐ từ properties/hồ sơ ĐCCB (không bịa).
 * Ưu tiên quyetDinh / decision / qd; sau đó trích từ tên PDF / title nếu có dạng «nnn/QĐ-…».
 */
export function extractAdjustQdNumber(props = {}) {
  const direct = normalizeQdNumber(
    props.quyetDinh || props.decision || props.qd || props.soQd || props.soQD || ''
  );
  if (direct) return direct;

  const blob = [props.pdfName, props.pdf?.name, props.title, props.summary]
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .join(' · ');
  if (!blob) return '';
  const hit = blob.match(/(\d{1,6})\s*\/\s*([A-Za-zĐđ][A-Za-z0-9Đđ-]*)/);
  if (!hit) return '';
  let agency = hit[2];
  if (/^qd/i.test(agency)) agency = `QĐ${agency.slice(2)}`;
  if (!agency || /^QĐ$/i.test(agency)) agency = 'QĐ-UBND';
  else if (!agency.startsWith('QĐ')) agency = `QĐ-${agency}`;
  return normalizeQdNumber(`${hit[1]}/${agency}`);
}

/** Mẫu tooltip: «Phạm vi điều chỉnh cục bộ theo Quyết định số <số QĐ>». */
export function adjustBoundaryTipText(props = {}) {
  const qd = extractAdjustQdNumber(props);
  if (!qd) return 'Phạm vi điều chỉnh cục bộ';
  return `Phạm vi điều chỉnh cục bộ theo Quyết định số ${qd}`;
}
