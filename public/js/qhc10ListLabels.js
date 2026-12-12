/**
 * Nhãn ngắn danh sách QHC 1/10.000 (panel B, list MapLibre merged).
 * Không đổi tên chép lô / brief — chỉ hiển thị list.
 */

const CHAN_MAY_SLUG = 'qhc-chan-may-lang-co-a44cfad0';
const CHAN_MAY_LABEL = 'QHC Khu kinh tế Chân Mây - Lăng Cô';

function titleCaseTail(text) {
  return String(text || '')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      const low = w.toLocaleLowerCase('vi');
      return low.charAt(0).toLocaleUpperCase('vi') + low.slice(1);
    })
    .join(' ');
}

/** Rút «Quy hoạch chung (xây dựng)» → QHC; chuẩn xã/thị trấn viết thường. */
export function qhc10SchemeListLabel(rawName, slug = '') {
  const sl = String(slug || '').trim();
  if (sl === CHAN_MAY_SLUG) return CHAN_MAY_LABEL;

  let s = String(rawName || '').trim();
  if (!s) return '';

  s = s.replace(/\s*[–—]\s*/g, ' - ');
  let hadQhc = false;
  if (/^QHC\b/iu.test(s)) {
    hadQhc = true;
    s = s.replace(/^QHC\s+/iu, '');
  }

  s = s.replace(/^Đồ án\s+/iu, '');
  s = s.replace(/^Quy hoạch chung xây dựng\s+/iu, '');
  s = s.replace(/^Quy hoạch chung\s+/iu, '');

  if (hadQhc) s = `QHC ${s}`;
  else {
    s = s.replace(/Quy hoạch chung xây dựng\s+/giu, 'QHC ');
    s = s.replace(/Quy hoạch chung\s+/giu, 'QHC ');
  }

  s = s.replace(/^QHC\s+QHC\s+/iu, 'QHC ');
  s = s.replace(/\b(Xã|XÃ)\s+/gu, 'xã ');
  s = s.replace(/\bThị trấn\s+/giu, 'thị trấn ');

  const commune = /^(QHC\s+)(xã|thị trấn)\s+(.+)$/iu.exec(s);
  if (commune) {
    s = `${commune[1]}${commune[2].toLocaleLowerCase('vi')} ${titleCaseTail(commune[3])}`;
  }

  return s.replace(/\s+/g, ' ').trim();
}