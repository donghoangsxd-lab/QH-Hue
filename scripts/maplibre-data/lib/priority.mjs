import { SCALE_RANK } from './schema.mjs';

/** YYYYMMDD hoặc null. Nhận ISO và dd/mm/yyyy (cùng quy tắc qhpkOverlap). */
export function parseDecisionYmd(raw) {
  const s = String(raw || '').trim();
  const iso = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    let y = Number(iso[1]);
    let m = Number(iso[2]);
    let d = Number(iso[3]);
    if (m > 12 && d >= 1 && d <= 12) {
      const swap = m;
      m = d;
      d = swap;
    }
    if (y >= 1990 && y <= 2035 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return y * 10000 + m * 100 + d;
    }
  }
  const dmy = s.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (!dmy) return null;
  const d = Number(dmy[1]);
  const m = Number(dmy[2]);
  const y = Number(dmy[3]);
  if (y >= 1990 && y <= 2035 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
    return y * 10000 + m * 100 + d;
  }
  return null;
}

export function decisionNumber(raw) {
  const m = String(raw || '').match(/(\d{1,6})\s*\//);
  return m ? Number(m[1]) : 0;
}

/**
 * thu_tu_uu_tien: số nguyên tăng theo ưu tiên vẽ/click.
 * scale_rank * 1e10 + yyyymmdd * 1e4 + số QĐ (tối đa 4 chữ số hữu ích).
 */
export function thuTuUuTien({ cap, decisionDate, decision, catalogOrder = 0 } = {}) {
  const rank = SCALE_RANK[cap] || 0;
  const ymd = parseDecisionYmd(decisionDate) || 0;
  const qd = Math.min(decisionNumber(decision) || 0, 9999);
  const order = Math.min(Number(catalogOrder) || 0, 9999);
  return rank * 1e10 + ymd * 1e4 + qd * 10 + (order % 10);
}

export function capFromLevel(level, scaleText = '') {
  const lv = String(level || '').toUpperCase();
  const sc = String(scaleText || '');
  if (lv === 'QHCT' || /1\s*[/:]?\s*500\b/.test(sc)) return 'qhct';
  if (lv === 'QHPK' || /1\s*[/:]?\s*2\.?000\b/.test(sc)) return 'qhpk';
  if (/1\s*[/:]?\s*25\.?000\b/.test(sc) || lv === 'QHC25') return 'qhc25';
  if (lv === 'QHC' || /1\s*[/:]?\s*10\.?000\b/.test(sc)) return 'qhc';
  if (/756|QH756|QHTP/i.test(sc) || lv === 'QH756') return 'qh756';
  if (lv.startsWith('QHC')) return 'qhc';
  return 'qhc';
}

export function capFromSlug(slug) {
  const s = String(slug || '').toLowerCase();
  if (s.startsWith('qhct-') || s.includes('1-500') || s.includes('1_500')) return 'qhct';
  if (s.startsWith('qhpk-')) return 'qhpk';
  if (s.startsWith('qhc-') || s === 'qhc-trung-tam') return 'qhc';
  return 'qhc';
}
