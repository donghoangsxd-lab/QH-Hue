// Quy tắc cấp catalog khi import gisHue: sổ tay QHCT/1/500 hoặc scale 500 → QHCT (thắng nhãn QHPK).

function strip(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function scaleFrom(text) {
  const compact = String(text || '').replace(/\s/g, '');
  const m = compact.match(/1\/(\d{1,3}(?:\.\d{3})+|\d{3,6})/i);
  if (!m) return null;
  const n = Number(m[1].replace(/\./g, ''));
  if (!Number.isFinite(n) || n < 500 || n > 100000) return null;
  return n;
}

export function levelOf(loai, title) {
  const t = strip(`${loai || ''} ${title || ''}`);
  if (/qhct|chi tiet|tong mat bang/.test(t)) return 'QHCT';
  if (/qhpk|phan khu/.test(t)) return 'QHPK';
  if (/qhc|quy hoach chung/.test(t)) return 'QHC';
  return '';
}

export function schemeName(level, place) {
  if (level && place && !place.toUpperCase().startsWith(level)) return `${level} ${place}`;
  return place || level || 'Đồ án';
}

export function mapidFromGisLink(text) {
  const m = String(text || '').match(/mapid=(\d+)/i);
  return m ? Number(m[1]) : null;
}

export function indexSoTayByMapid(items) {
  const map = new Map();
  for (const it of items || []) {
    const id = mapidFromGisLink(it.linkGis) || mapidFromGisLink(it.ghiChu);
    if (id == null) continue;
    map.set(id, { ma: it.ma, cap: it.cap, ten: it.ten });
  }
  return map;
}

/** Sổ tay ghi QHCT hoặc tỷ lệ 1/500 → ép QHCT (thắng nhãn gisHue QHPK). */
export function soTayForcesQhct(entry) {
  if (!entry) return false;
  const cap = String(entry.cap || '').toUpperCase().trim();
  if (cap === 'QHCT' || /\bQHCT\b/.test(cap)) return true;
  if (scaleFrom(entry.ten) === 500) return true;
  return false;
}

/**
 * Cấp catalog: sổ tay QHCT/1/500 hoặc scale 500 → QHCT; không thì theo nhãn gisHue.
 * Tránh mapid bị xếp QHPK khi gisHue gắn nhãn phân khu nhưng tỷ lệ 1/500 (vd. 20638).
 */
export function resolveSchemeLevel({ gisLevel, scale, soTayEntry } = {}) {
  if (soTayForcesQhct(soTayEntry) || Number(scale) === 500) return 'QHCT';
  return gisLevel || '';
}

export function retitleSchemeLevel(name, level) {
  const raw = String(name || '').trim();
  if (!level) return raw;
  const place = raw.replace(/^(?:QHCT|QHPK|QHC)\s+/i, '').trim() || raw;
  return schemeName(level, place);
}

export function soTayCapToLevel(cap) {
  const t = String(cap || '').toUpperCase().trim();
  if (t === 'QHCT' || /\bQHCT\b/.test(t)) return 'QHCT';
  if (t === 'QHPK' || /\bQHPK\b/.test(t)) return 'QHPK';
  if (t === 'QHC' || /\bQHC\b/.test(t)) return 'QHC';
  return '';
}

/** So khớp schemes.json với sổ tay theo mapid; không sửa — chỉ liệt kê lệch cấp. */
export function listLevelMismatches(schemes, soTayItems) {
  const byMap = indexSoTayByMapid(soTayItems);
  const out = [];
  for (const s of schemes || []) {
    const st = byMap.get(Number(s.mapid));
    if (!st) continue;
    const want = soTayCapToLevel(st.cap);
    if (!want || !s.level || want === s.level) continue;
    out.push({
      mapid: s.mapid,
      slug: s.slug,
      schemeLevel: s.level,
      schemeScale: s.scale ?? null,
      soMa: st.ma,
      soCap: st.cap,
      soLevel: want,
      soTen: st.ten
    });
  }
  return out;
}
