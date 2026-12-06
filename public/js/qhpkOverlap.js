// Giao các đồ án QHPK cùng cấp.
// Đồ án hiệu lực mới hơn: ngày ban hành QĐ muộn hơn; cùng ngày (hoặc cả hai thiếu ngày) thì số QĐ lớn hơn;
// vẫn hòa thì thứ tự catalog lớn hơn (đứng sau trong schemes.json). Một bên có ngày, bên kia không: bên có ngày thắng.
const SLIVER_M2 = 200;

function bboxOf(geom) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const walk = (c) => {
    if (!c) return;
    if (typeof c[0] === 'number') {
      const x = c[0];
      const y = c[1];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      return;
    }
    for (let i = 0; i < c.length; i += 1) walk(c[i]);
  };
  walk(geom.coordinates);
  return minX === Infinity ? null : [minX, minY, maxX, maxY];
}

function boxesHit(a, b) {
  return a && b && a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

/** Bỏ tiền tố cấp để câu tooltip không lặp «QHPK QHPK». */
export function overlapLabel(name) {
  const raw = String(name || '').trim();
  const cut = raw.replace(/^(QHPK|Quy hoạch phân khu)\b[\s.:–—_-]*/i, '').trim();
  return cut || raw;
}

/** Diện tích chồng (m²) → «50ha» / «1,2ha» cho tooltip. */
export function formatOverlapHa(m2) {
  const ha = Number(m2) / 10000;
  if (!(ha > 0)) return '0ha';
  if (ha >= 10) return `${Math.round(ha)}ha`;
  const one = Math.round(ha * 10) / 10;
  if (Number.isInteger(one)) return `${one}ha`;
  return `${String(one).replace('.', ',')}ha`;
}

/** YYYYMMDD hoặc null. Nhận ISO và dd/mm/yyyy. */
export function parseDecisionYmd(raw) {
  const s = String(raw || '').trim();
  const iso = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    let y = Number(iso[1]);
    let m = Number(iso[2]);
    let d = Number(iso[3]);
    // schemes.json đôi khi ghi YYYY-DD-MM: thành phần giữa > 12 thì là ngày.
    if (m > 12 && d >= 1 && d <= 12) {
      const swap = m;
      m = d;
      d = swap;
    }
    if (y >= 1990 && y <= 2035 && m >= 1 && m <= 12 && d >= 1 && d <= 31) return y * 10000 + m * 100 + d;
  }
  const dmy = s.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (!dmy) return null;
  const d = Number(dmy[1]);
  const m = Number(dmy[2]);
  const y = Number(dmy[3]);
  if (y >= 1990 && y <= 2035 && m >= 1 && m <= 12 && d >= 1 && d <= 31) return y * 10000 + m * 100 + d;
  return null;
}

/** Số đứng trước dấu / trong «1769/QĐ-UBND». */
export function decisionNumber(raw) {
  const m = String(raw || '').match(/(\d{1,6})\s*\//);
  return m ? Number(m[1]) : null;
}

/**
 * Bên nào hiệu lực mới hơn.
 * @returns {'a'|'b'}
 */
export function newerParty(a, b) {
  const da = parseDecisionYmd(a && a.decisionDate);
  const db = parseDecisionYmd(b && b.decisionDate);
  if (da != null && db != null && da !== db) return da > db ? 'a' : 'b';
  if ((da != null) !== (db != null)) return da != null ? 'a' : 'b';
  const na = decisionNumber(a && a.decision);
  const nb = decisionNumber(b && b.decision);
  if (na != null && nb != null && na !== nb) return na > nb ? 'a' : 'b';
  if ((na != null) !== (nb != null)) return na != null ? 'a' : 'b';
  const oa = Number(a && a.order);
  const ob = Number(b && b.order);
  if (Number.isFinite(oa) && Number.isFinite(ob) && oa !== ob) return oa > ob ? 'a' : 'b';
  return 'b';
}

/** Diện tích chồng đủ 2 số thập phân vi-VN: «13,88 ha». */
export function formatOverlapHaExact(m2) {
  const ha = Number(m2) / 10000;
  if (!(ha > 0)) return '0,00 ha';
  return `${(Math.round(ha * 100) / 100).toFixed(2).replace('.', ',')} ha`;
}

function shortCite(cite, year) {
  const c = String(cite || '').trim();
  if (c) {
    const dated = c.match(/^(.+?)\s+ngày\s+(\d{2}\/\d{2}\/\d{4})$/);
    if (dated) return `QĐ ${dated[1]} ${dated[2]}`;
    if (/^QĐ\b/i.test(c)) return c;
    if (/\d+\//.test(c)) return `QĐ ${c}`;
    return c;
  }
  const y = Number(year);
  if (Number.isFinite(y) && y >= 1990 && y <= 2035) return String(y);
  return '';
}

function planLine(label, cite, year) {
  const name = overlapLabel(label);
  const head = /qhpk|quy hoạch phân khu/i.test(name) ? name : `QHPK ${name}`;
  const extra = shortCite(cite, year);
  return extra ? `${head} – ${extra}` : head;
}

/**
 * Ba dòng: diện tích, đồ án cũ, đồ án thay thế.
 * opts.winner = 'a'|'b' khi đã chốt pháp lý (thắng = mới hơn). Không có winner thì xếp theo năm.
 */
export function overlapTip(labelA, labelB, opts = {}) {
  let older = { label: labelA, cite: opts.citeA, year: opts.yearA };
  let newer = { label: labelB, cite: opts.citeB, year: opts.yearB };
  const swap = () => {
    const t = older;
    older = newer;
    newer = t;
  };
  if (opts.winner === 'a') swap();
  else if (opts.winner !== 'b') {
    const ya = Number(opts.yearA);
    const yb = Number(opts.yearB);
    if (Number.isFinite(ya) && Number.isFinite(yb) && ya > yb) swap();
  }
  return [
    `Vùng chồng ${formatOverlapHaExact(opts.areaM2)}`,
    planLine(older.label, older.cite, older.year),
    `Đã được thay thế bởi ${planLine(newer.label, newer.cite, newer.year)}`
  ].join('\n');
}

/** true nếu lô của schemeSlug phải ẩn trong cặp này. revealSlug = đồ án cũ đang được rê/chọn. */
export function overlapHides(loserSlug, winnerSlug, schemeSlug, revealSlug) {
  if (revealSlug && revealSlug === loserSlug) return schemeSlug === winnerSlug;
  return schemeSlug === loserSlug;
}

function ringHas(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi) inside = !inside;
  }
  return inside;
}

/** Điểm [lng, lat] nằm trong Polygon / MultiPolygon (even-odd, kể cả lỗ). */
export function pointInGeom(lng, lat, geom) {
  if (!geom || !Number.isFinite(lng) || !Number.isFinite(lat)) return false;
  const polys = geom.type === 'Polygon' ? [geom.coordinates]
    : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  for (let p = 0; p < polys.length; p += 1) {
    const poly = polys[p];
    if (!poly || !poly.length) continue;
    let n = 0;
    for (let r = 0; r < poly.length; r += 1) {
      if (ringHas(poly[r], lng, lat)) n += 1;
    }
    if (n % 2 === 1) return true;
  }
  return false;
}

function pushOverlap(rows, a, b, intersect, area) {
  if (!boxesHit(a.box, b.box)) return;
  let geom = null;
  try { geom = intersect(a.geom, b.geom); } catch { geom = null; }
  if (!geom || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) return;
  const m2 = Number(area(geom)) || 0;
  if (!(m2 > SLIVER_M2)) return;
  const hasLegal = a.decisionDate || b.decisionDate || a.decision || b.decision;
  const winner = hasLegal ? newerParty(a, b) : undefined;
  rows.push({
    geom,
    m2,
    names: [a.name, b.name],
    winner: winner === 'a' ? a.name : winner === 'b' ? b.name : '',
    tip: overlapTip(a.label || a.name, b.label || b.name, {
      areaM2: m2,
      yearA: a.year,
      yearB: b.year,
      citeA: a.cite,
      citeB: b.cite,
      winner
    })
  });
}

/**
 * schemes: [{ name, label, level, geom, year? }]. Chỉ cặp QHPK (hoặc không ghi level).
 * deps.intersect(geomA, geomB) → Polygon | MultiPolygon | null. deps.area(geom) → m².
 * deps.onlyName: chỉ cặp chạm đồ án đó (O(n) thay vì O(n²)) — đủ cho hatch theo hover/focus.
 * Bỏ mảnh vụn ≤ 200 m². Trả về mảnh nhỏ trước để tooltip rê chuột lấy vùng hẹp hơn.
 */
export function sameLevelOverlaps(schemes, deps) {
  const intersect = deps && deps.intersect;
  const area = deps && deps.area;
  const onlyName = (deps && deps.onlyName) || '';
  if (!intersect || !area) return [];
  const list = [];
  (schemes || []).forEach(s => {
    if (!s || !s.geom) return;
    if (s.level && s.level !== 'QHPK') return;
    list.push({ ...s, box: bboxOf(s.geom) });
  });
  const rows = [];
  if (onlyName) {
    const focus = list.find(s => s.name === onlyName);
    if (!focus) return [];
    for (let i = 0; i < list.length; i += 1) {
      const other = list[i];
      if (other.name === onlyName) continue;
      pushOverlap(rows, focus, other, intersect, area);
    }
  } else {
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        pushOverlap(rows, list[i], list[j], intersect, area);
      }
    }
  }
  rows.sort((x, y) => x.m2 - y.m2);
  return rows;
}

/**
 * Lô đất quy hoạch (ô đất, kind DXF, giai đoạn QH) chứa điểm. Ưu tiên cấp đang xem,
 * rồi ô nhỏ hơn. Bỏ lô hạ tầng và lô hiện trạng.
 * deps.contains(geom, lng, lat), deps.area(lot) → m², deps.levelOf(file) → QHC | QHPK | QHCT.
 */
export function pickPlanningLot(lots, lng, lat, level, deps) {
  const contains = deps && deps.contains;
  const area = deps && deps.area;
  const levelOf = (deps && deps.levelOf) || (() => '');
  if (!contains || !area || !Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  const hits = [];
  (lots || []).forEach(lot => {
    if (!lot || !lot.geometry) return;
    if (lot.phase && lot.phase !== 'QH') return;
    if (lot.kind !== 'DXF') return;
    const box = bboxOf(lot.geometry);
    if (!box || lng < box[0] || lng > box[2] || lat < box[1] || lat > box[3]) return;
    let inside = false;
    try { inside = contains(lot.geometry, lng, lat); } catch { inside = false; }
    if (inside) hits.push(lot);
  });
  if (!hits.length) return null;
  const prefer = level ? hits.filter(lot => levelOf(lot.file || lot.tenQH || '') === level) : [];
  const pool = prefer.length ? prefer : hits;
  pool.sort((a, b) => (Number(area(a)) || 0) - (Number(area(b)) || 0));
  return pool[0];
}
