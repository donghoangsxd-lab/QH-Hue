// Đọc số, ngày, cơ quan và nội dung điều chỉnh từ chữ trang đầu quyết định.
// PDF scan không có lớp chữ thì trả scanned, người dùng tự nhập.

function pad2(n) {
  return String(n).padStart(2, '0');
}

function cleanLine(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

function fold(s) {
  return cleanLine(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
}

function normalizeQd(num, tail) {
  let token = String(tail || '').replace(/\./g, '').toUpperCase();
  token = token.replace(/Đ/g, 'D');
  if (token.startsWith('QD')) token = `QĐ${token.slice(2)}`;
  if (!token.startsWith('QĐ')) token = `QĐ-${token.replace(/^-+/, '')}`;
  if (token === 'QĐ') token = 'QĐ-UBND';
  token = token.replace(/TTG$/i, 'TTg');
  return `${num}/${token}`;
}

function agencyFromHeader(text) {
  const head = String(text || '').slice(0, 900);
  const flat = fold(head);
  if (/thu tuong chinh phu/.test(flat)) return 'Thủ tướng Chính phủ';
  const hit = head.match(/(?:ỦY\s*BAN\s*NHÂN\s*DÂN|UY\s*BAN\s*NHAN\s*DAN)(?:\s+[^\n]{0,80}|\s*\n\s*[^\n]{0,80})?/i);
  if (!hit) return '';
  const line = cleanLine(hit[0]).replace(/\s+(CỘNG HÒA|CONG HOA|Độc lập|Doc lap).*$/i, '');
  const key = fold(line);
  if (/thanh pho hue|tp hue/.test(key)) return 'UBND thành phố Huế';
  if (/tinh\s+(.+)$/.test(key)) {
    const name = cleanLine(line.replace(/^.*?(tỉnh|tinh)\s+/i, ''));
    return name ? `UBND tỉnh ${name}` : 'UBND tỉnh';
  }
  if (/huyen|thi xa|thanh pho/.test(key)) {
    return cleanLine(line.replace(/ủy ban nhân dân|uy ban nhan dan/i, 'UBND'));
  }
  return cleanLine(line.replace(/ỦY BAN NHÂN DÂN|UY BAN NHAN DAN/i, 'UBND'));
}

function summaryOf(text) {
  const flat = cleanLine(text);
  const viec = flat.match(/V[ềe]\s*vi[ệe]c\s+(.{12,280}?)(?=\s+(?:ỦY BAN|UY BAN|THỦ TƯỚNG|THU TUONG|Căn cứ|Can cu|QUYẾT ĐỊNH|QUYET DINH)\b|$)/i);
  if (viec) return cleanLine(viec[1]).replace(/[.;]$/, '').slice(0, 300);
  const dieu = flat.match(/Điều\s*1[\.:]\s*(.{12,280}?)(?=\s*Điều\s*2\b|$)/i);
  if (dieu) return cleanLine(dieu[1]).slice(0, 300);
  return '';
}

/** text: chữ lấy từ PDF. scanned khi gần như không có chữ. */
export function parseDecisionText(raw) {
  const text = String(raw || '').replace(/\u00a0/g, ' ');
  const flat = cleanLine(text);
  const scanned = flat.replace(/\s+/g, '').length < 40;
  const num = flat.match(/S[ốo]\s*:?\s*(\d{1,6})\s*\/\s*([A-Za-zĐđ][A-Za-z0-9Đđ.\-]{1,28})/i);
  const quyetDinh = num ? normalizeQd(num[1], num[2]) : '';
  const dmy = flat.match(/ng[àa]y\s+(\d{1,2})\s+th[áa]ng\s+(\d{1,2})\s+n[ăa]m\s+(\d{4})/i)
    || flat.match(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})\b/);
  let ngay = '';
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) ngay = `${pad2(day)}/${pad2(month)}/${dmy[3]}`;
  }
  let coQuan = agencyFromHeader(text);
  if (!coQuan && /\/QĐ-TTG$/i.test(quyetDinh)) coQuan = 'Thủ tướng Chính phủ';
  return {
    quyetDinh,
    ngay,
    coQuan,
    tomTat: summaryOf(text),
    scanned
  };
}
