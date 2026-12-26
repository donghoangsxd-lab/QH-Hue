// Nhãn và màu cảnh báo hành lang bảo vệ nguồn nước (QĐ 1760/QĐ-UBND ngày 20/6/2025).

export const REASON_CORRIDOR = 1;
export const REASON_BANK = 2;
export const REASON_SHORE = 4;

export const QD_URL = 'data/nguon-nuoc/qd-1760-2025.pdf';
export const QD_TITLE = 'QĐ 1760/QĐ-UBND ngày 20/6/2025 — Danh mục nguồn nước phải lập hành lang bảo vệ';

export function colorOfReason(reason) {
  const r = Number(reason) || 0;
  const corridor = r & REASON_CORRIDOR;
  const bank = r & REASON_BANK;
  const shore = r & REASON_SHORE;
  if (shore && (corridor || bank)) return '#c084fc';
  if (shore) return '#fb923c';
  if (corridor && bank) return '#f472b6';
  if (bank) return '#f87171';
  return '#38bdf8';
}

export function reasonLines(pt) {
  const r = Number(pt.reason) || 0;
  const lines = [];
  const river = pt.river ? ` ${pt.river}` : '';
  const side = pt.side ? `, bờ ${String(pt.side).toLowerCase()}` : '';
  const width = pt.width ? `, phạm vi ${pt.width} m` : '';
  if (r & REASON_CORRIDOR) {
    lines.push(`Giao hành lang bảo vệ nguồn nước${river}${side}${width} theo QĐ 1760/QĐ-UBND.`);
  }
  if (r & REASON_BANK) {
    lines.push(`Nằm sát mép bờ${river}${side} (cắt hoặc cách mép ≤ 5 m).`);
  }
  if (r & REASON_SHORE) {
    lines.push(`Sát tuyến bờ sạt lở, suy thoái hoặc ô nhiễm${river}${side}.`);
  }
  if (pt.area) lines.push(`Diện tích dấu chân ${pt.area} m².`);
  return lines;
}

export function parseWarnRow(row, wards) {
  return {
    lng: Number(row[0]),
    lat: Number(row[1]),
    area: Number(row[2]) || 0,
    reason: Number(row[3]) || 0,
    ward: wards[row[4]] || '',
    river: row[5] || '',
    side: row[6] || '',
    width: row[7] || ''
  };
}
