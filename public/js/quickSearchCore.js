/**
 * Tìm nhanh trên trình duyệt: chuẩn hoá không dấu, xếp hạng khớp, dựng chỉ mục nhẹ từ
 * danh sách phường/xã và catalog đồ án (sổ tay / schemes). Không gọi API theo từng phím.
 */

import { soTayLevelOf } from './soTayMatch.js';

export function foldText(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function tokensOf(folded) {
  return String(folded || '').split(/[^a-z0-9]+/).filter(Boolean);
}

/** Điểm khớp: đúng cả chuỗi > đầu chuỗi > đầu từ > chứa; số khớp từ tăng điểm. */
export function matchScore(haystack, query) {
  const h = foldText(haystack);
  const q = foldText(query);
  if (!q || !h) return 0;
  if (h === q) return 1000;
  if (h.startsWith(q)) return 800 - Math.min(80, h.length - q.length);
  const hTok = tokensOf(h);
  const qTok = tokensOf(q);
  if (qTok.length && qTok.every((t, i) => hTok[i] === t)) return 720;
  if (qTok.length && qTok.every((t) => hTok.some((ht) => ht.startsWith(t)))) return 640;
  if (hTok.some((ht) => ht.startsWith(q))) return 560;
  if (h.includes(q)) return 400 - Math.min(120, h.indexOf(q));
  if (qTok.length > 1) {
    const hit = qTok.filter((t) => h.includes(t)).length;
    if (hit === qTok.length) return 360;
    if (hit > 0) return 200 + hit * 20;
  }
  return 0;
}

function levelKind(cap, scale) {
  const c = String(cap || '').toUpperCase();
  if (c.includes('QHCT')) return 'qhct';
  if (c.includes('QHPK')) return 'qhpk';
  if (c.includes('QHC')) {
    const n = Number(scale);
    if (n === 10000) return 'qhc10';
    if (n === 25000 || n === 108) return 'qhc25';
    return 'qhc';
  }
  if (c.includes('756') || c.includes('QHTP')) return 'qh756';
  return c ? c.toLowerCase() : 'plan';
}

function typeLabelOf(kind) {
  if (kind === 'ward') return 'Phường/Xã';
  if (kind === 'qhct') return 'QHCT';
  if (kind === 'qhpk') return 'QHPK';
  if (kind === 'qhc10' || kind === 'qhc25' || kind === 'qhc') return 'QHC';
  if (kind === 'qh756') return 'QH756';
  return 'Đồ án';
}

function scaleLabelOf(kind, scale, cap) {
  if (kind === 'ward') return '';
  if (kind === 'qhct') return '1/500';
  if (kind === 'qhpk') return '1/2.000';
  if (kind === 'qhc10') return '1/10.000';
  if (kind === 'qhc25') return 'QĐ 108';
  const n = Number(scale);
  if (n > 0) return `1/${n.toLocaleString('vi-VN')}`;
  const c = String(cap || '').trim();
  return c && !/^QH/i.test(c) ? c : '';
}

function mapLevelOfKind(kind) {
  if (kind === 'qhct') return 'qhct';
  if (kind === 'qhpk') return 'qhpk';
  if (kind === 'qhc10') return 'qhc10';
  if (kind === 'qhc25') return 'qhc25';
  if (kind === 'qh756') return 'qh756';
  if (kind === 'qhc') return 'qhc10';
  return 'qhct';
}

function pushEntry(list, seen, entry) {
  const key = `${entry.kind}|${foldText(entry.openKey || entry.label)}`;
  if (seen.has(key)) return;
  seen.add(key);
  list.push(entry);
}

/** mapid gisHue trong linkGis/ghi chú sổ tay («mapid=22898»). */
function mapIdInText(value) {
  const m = String(value || '').match(/mapid\s*=\s*(\d+)/i);
  return m ? m[1] : '';
}
/** Dòng sổ tay ghi hết hiệu lực ở ô diện tích. */
function soTayExpired(row) {
  return /het hieu luc/.test(foldText(row?.dienTichText));
}

export function buildQuickIndex(src = {}) {
  const out = [];
  const seen = new Set();
  const schemeMapIds = new Set();
  const schemeKeys = new Set();
  for (const row of Array.isArray(src.schemes) ? src.schemes : []) {
    if (row?.mapid != null && String(row.mapid).trim()) schemeMapIds.add(String(row.mapid).trim());
    if (row?.slug) schemeKeys.add(String(row.slug).trim());
    if (row?.name) schemeKeys.add(foldText(row.name));
  }
  for (const name of Array.isArray(src.wards) ? src.wards : []) {
    const label = String(name || '').trim();
    if (!label) continue;
    pushEntry(out, seen, {
      id: `ward:${label}`,
      kind: 'ward',
      typeLabel: typeLabelOf('ward'),
      scaleLabel: '',
      label,
      openKey: label,
      mapLevel: '',
      ma: '',
      decision: '',
      haystack: label
    });
  }
  for (const row of Array.isArray(src.schemes) ? src.schemes : []) {
    const label = String(row?.name || '').trim();
    if (!label) continue;
    const kind = levelKind(row.level, row.scale);
    const ma = String(row.mapid || row.slug || '').trim();
    const decision = String(row.decision || '').trim();
    pushEntry(out, seen, {
      id: `scheme:${row.slug || label}`,
      kind,
      typeLabel: typeLabelOf(kind),
      scaleLabel: scaleLabelOf(kind, row.scale, row.level),
      label,
      openKey: label,
      mapLevel: mapLevelOfKind(kind),
      ma,
      decision,
      haystack: [label, ma, decision, row.slug].filter(Boolean).join(' ')
    });
  }
  for (const row of Array.isArray(src.soTay) ? src.soTay : []) {
    const label = String(row?.ten || '').trim();
    if (!label) continue;
    if (soTayExpired(row)) continue;
    const mid = mapIdInText(row.linkGis) || mapIdInText(row.ghiChu);
    if (mid && schemeMapIds.has(mid)) continue;
    const forced = [row.mapTenQH, ...(Array.isArray(row.mapTenQHs) ? row.mapTenQHs : [])]
      .map((v) => String(v || '').trim()).filter(Boolean);
    if (forced.some((v) => schemeKeys.has(v) || schemeKeys.has(foldText(v)))) continue;
    const kind = levelKind(soTayLevelOf(row.cap, row.ten), row.scale);
    const ma = String(row.ma || '').trim();
    const decision = String(row.quyetDinh || '').trim();
    pushEntry(out, seen, {
      id: `sotay:${ma || label}`,
      kind,
      typeLabel: typeLabelOf(kind),
      scaleLabel: scaleLabelOf(kind, row.scale, row.cap),
      label,
      openKey: label,
      mapLevel: mapLevelOfKind(kind),
      ma,
      decision,
      haystack: [label, ma, decision, row.diaDiem, row.dvhc].filter(Boolean).join(' ')
    });
  }
  return out;
}

export function searchQuick(index, query, opts = {}) {
  const q = foldText(query);
  const limit = Math.max(1, Number(opts.limit) || 12);
  if (!q) return [];
  const scored = [];
  for (const row of Array.isArray(index) ? index : []) {
    const score = matchScore(row.haystack || row.label, q);
    if (score <= 0) continue;
    scored.push({ ...row, score });
  }
  scored.sort((a, b) => b.score - a.score
    || (a.kind === 'ward' ? -1 : 1) - (b.kind === 'ward' ? -1 : 1)
    || String(a.label).localeCompare(String(b.label), 'vi'));
  return scored.slice(0, limit);
}
