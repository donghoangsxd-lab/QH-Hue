/**
 * Ranh tổng quan lớp B: chỉ vòng ngoài (Polygon / MultiPolygon không chứa ô phố).
 * Gộp bản ghi trùng tên gần nhau + chồng bbox (đăng ký hai lần / nhập lại).
 * Không đụng lô PMTiles / GeoJSON nội đồ án.
 */

const ADJUST_RE = /đi[eề]u\s*ch[ỉi]nh/i;

export function foldSchemeName(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function polysOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates || [];
  return [];
}

function ringAreaM2(ring) {
  if (!Array.isArray(ring) || ring.length < 4) return 0;
  const R = 6378137;
  const rad = Math.PI / 180;
  let total = 0;
  for (let i = 0; i < ring.length; i++) {
    const p1 = ring[i];
    const p2 = ring[(i + 1) % ring.length];
    const p3 = ring[(i + 2) % ring.length];
    total += (p3[0] - p1[0]) * rad * Math.sin(p2[1] * rad);
  }
  return Math.abs((total * R * R) / 2);
}

function ringCentroid(ring) {
  let x = 0;
  let y = 0;
  let n = 0;
  const last = ring.length > 1
    && ring[0][0] === ring[ring.length - 1][0]
    && ring[0][1] === ring[ring.length - 1][1]
    ? ring.length - 1
    : ring.length;
  for (let i = 0; i < last; i++) {
    x += ring[i][0];
    y += ring[i][1];
    n += 1;
  }
  return n ? [x / n, y / n] : null;
}

function pointInRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const hit = ((yi > y) !== (yj > y))
      && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}

function partAreaM2(poly) {
  if (!Array.isArray(poly) || !poly.length) return 0;
  let a = ringAreaM2(poly[0]);
  for (let i = 1; i < poly.length; i++) a -= ringAreaM2(poly[i]);
  return a;
}

/**
 * Giữ vòng ngoài: bỏ mảnh nằm trong mảnh lớn hơn (ô phố / phân ô dính vào lớp ranh).
 * MultiPolygon còn mảnh tách thật thì giữ MultiPolygon.
 */
export function outerOutline(geometry) {
  const polys = polysOf(geometry);
  if (!polys.length) return null;
  if (polys.length === 1) {
    return { type: 'Polygon', coordinates: polys[0] };
  }
  const ranked = polys
    .map((poly, i) => ({ i, poly, area: partAreaM2(poly), c: ringCentroid(poly[0]) }))
    .filter((row) => row.area > 0 && row.c)
    .sort((a, b) => b.area - a.area);
  if (!ranked.length) return null;
  const keep = [];
  ranked.forEach((row) => {
    const nested = keep.some((host) => pointInRing(host.poly[0], row.c[0], row.c[1]));
    if (!nested) keep.push(row);
  });
  if (keep.length === 1) return { type: 'Polygon', coordinates: keep[0].poly };
  return { type: 'MultiPolygon', coordinates: keep.map((row) => row.poly) };
}

export function outlinePartStats(geometry) {
  const polys = polysOf(geometry);
  let holes = 0;
  polys.forEach((poly) => { holes += Math.max(0, (poly || []).length - 1); });
  const areas = polys.map(partAreaM2).sort((a, b) => a - b);
  return {
    type: geometry?.type || '',
    parts: polys.length,
    holes,
    areaM2: areas.reduce((s, a) => s + a, 0),
    minPartM2: areas[0] || 0,
    maxPartM2: areas[areas.length - 1] || 0
  };
}

/** true nếu ranh tổng quan còn vòng con / lỗ (sau khi nên chỉ còn vòng ngoài). */
export function outlineHasInteriorParts(geometry) {
  const before = outlinePartStats(geometry);
  if (!before.parts) return false;
  if (before.holes > 0) return true;
  if (before.parts <= 1) return false;
  const cleaned = outerOutline(geometry);
  const after = outlinePartStats(cleaned);
  return after.parts < before.parts;
}

export function bboxOfGeometry(geometry) {
  let minx = Infinity;
  let miny = Infinity;
  let maxx = -Infinity;
  let maxy = -Infinity;
  const walk = (c) => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number') {
      minx = Math.min(minx, c[0]);
      maxx = Math.max(maxx, c[0]);
      miny = Math.min(miny, c[1]);
      maxy = Math.max(maxy, c[1]);
      return;
    }
    c.forEach(walk);
  };
  walk(geometry && geometry.coordinates);
  if (!Number.isFinite(minx)) return null;
  return [minx, miny, maxx, maxy];
}

export function bboxIou(a, b) {
  if (!a || !b) return 0;
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  const areaA = (a[2] - a[0]) * (a[3] - a[1]);
  const areaB = (b[2] - b[0]) * (b[3] - b[1]);
  return inter / (areaA + areaB - inter);
}

function tokensOf(name) {
  return foldSchemeName(name)
    .replace(/\b(qhct|qhpk|qhc|kdt|kdl|kcn|tdc|quy|hoach|chi|tiet|phan|khu|do|thi|sinh|thai|xay|dung|tai|thuoc|va|voi|phuong|xa|thi\s*tran|pho|co|ven|song|cuc|bo)\b/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);
}

/** Tên gần trùng: cùng bộ token hoặc đảo cặp địa danh (Thanh Thủy / Thủy Thanh). */
export function nearDuplicateNames(a, b) {
  const fa = foldSchemeName(a);
  const fb = foldSchemeName(b);
  if (!fa || !fb) return false;
  if (fa === fb) return true;
  const ta = tokensOf(a).sort();
  const tb = tokensOf(b).sort();
  if (!ta.length || !tb.length) return false;
  if (ta.join(' ') === tb.join(' ')) return true;
  if (ta.length === 2 && tb.length === 2 && ta[0] === tb[1] && ta[1] === tb[0]) return true;
  const setA = new Set(ta);
  const setB = new Set(tb);
  const share = ta.filter((w) => setB.has(w)).length;
  const union = new Set([...ta, ...tb]).size;
  if (share >= 2 && share / union >= 0.75) return true;
  // Một tên là phần lõi của tên kia (nhập lại kèm cụm «tại phường…»).
  const coreA = ta.join(' ');
  const coreB = tb.join(' ');
  if (coreA && coreB && (coreA.includes(coreB) || coreB.includes(coreA)) && Math.min(ta.length, tb.length) >= 2) {
    return true;
  }
  // Cùng ≥3 token nội dung sau khi bỏ từ đệm.
  return share >= 3 && share / Math.min(setA.size, setB.size) >= 0.8;
}

function levelOf(p) {
  const n = String(p?.tenQH || p?.name || '');
  if (/^\s*QHC(?![A-Z])/i.test(n) || /^\s*quy hoạch chung/i.test(n)) return 'QHC';
  if (/^\s*(?:\d+[.)]?\s+)?(?:điều chỉnh\s+)?(?:cục bộ\s+)?(?:QHCT(?![A-Z])|quy hoạch chi tiết)/i.test(n)
    && !/1\s*\/\s*2\.?000\b/.test(n)) return 'QHCT';
  return 'QHPK';
}

function richness(p) {
  return (Number(p.lands) || 0) * 10 + (Number(p.infra) || 0) * 3
    + (Array.isArray(p.wards) ? p.wards.length : 0)
    + (p.decision ? 2 : 0);
}

function preferKeep(a, b) {
  const partsA = outlinePartStats(a.boundary).parts || 99;
  const partsB = outlinePartStats(b.boundary).parts || 99;
  if (partsA !== partsB) return partsA < partsB ? a : b;
  const na = String(a.tenQH || '');
  const nb = String(b.tenQH || '');
  if (ADJUST_RE.test(na) !== ADJUST_RE.test(nb)) return ADJUST_RE.test(na) ? b : a;
  const ia = Number(a.infra) || 0;
  const ib = Number(b.infra) || 0;
  const la = Number(a.lands) || 0;
  const lb = Number(b.lands) || 0;
  // Có lớp HTKT / nhiều hơn hẳn: giữ bản đủ hơn. Lands lệch ít thì ưu tiên bản có infra.
  if ((ia > 0) !== (ib > 0) && Math.max(la, lb) <= Math.min(la, lb) * 1.4 + 30) {
    return ia > ib ? a : b;
  }
  const ra = richness(a);
  const rb = richness(b);
  if (Math.abs(ra - rb) >= 40) return ra > rb ? a : b;
  // Cùng mức dữ liệu: tên ngắn hơn (không chuỗi «Quy hoạch, chi tiết… tại phường…»).
  if (na.length !== nb.length) return na.length < nb.length ? a : b;
  return String(a.slug || na).localeCompare(String(b.slug || nb), 'vi') <= 0 ? a : b;
}

/** Gộp thuộc tính hữu ích từ bản bị ẩn vào bản giữ. */
export function mergeTwinAttrs(keep, drop) {
  if (!keep || !drop) return keep;
  const next = { ...keep };
  const wards = [...new Set([...(keep.wards || []), ...(drop.wards || [])].filter(Boolean))];
  if (wards.length) next.wards = wards;
  if ((Number(drop.lands) || 0) > (Number(keep.lands) || 0)) next.lands = drop.lands;
  if ((Number(drop.infra) || 0) > (Number(keep.infra) || 0)) next.infra = drop.infra;
  if (!keep.decision && drop.decision) next.decision = drop.decision;
  if (!keep.decisionDate && drop.decisionDate) next.decisionDate = drop.decisionDate;
  if (!keep.time && drop.time) next.time = drop.time;
  if ((!keep.landArea || !Object.keys(keep.landArea).length) && drop.landArea) next.landArea = drop.landArea;
  const aliases = [...new Set([
    ...(Array.isArray(keep.mapAliases) ? keep.mapAliases : []),
    drop.tenQH,
    drop.slug
  ].filter(Boolean).filter((x) => x !== keep.tenQH && x !== keep.slug))];
  if (aliases.length) next.mapAliases = aliases;
  return next;
}

export function sanitizeProjectBoundary(p) {
  if (!p || !p.boundary) return p;
  const next = outerOutline(p.boundary);
  if (!next) return p;
  if (next === p.boundary) return p;
  const same = next.type === p.boundary.type
    && JSON.stringify(next.coordinates) === JSON.stringify(p.boundary.coordinates);
  if (same) return p;
  const bbox = bboxOfGeometry(next);
  return {
    ...p,
    boundary: next,
    bbox: bbox || p.bbox,
    outlineSanitized: true
  };
}

/**
 * Gộp bản ghi trùng rõ (cùng cấp, IoU bbox cao, tên gần trùng).
 * Bỏ qua cặp có một bên «Điều chỉnh» — có thể là đồ án thật khác.
 */
export function dropOverlappingSchemeTwins(list, opts = {}) {
  const minIou = opts.minIou ?? 0.85;
  const rows = Array.isArray(list) ? list.slice() : [];
  const live = rows
    .map((p, i) => ({ p, i, level: levelOf(p), box: Array.isArray(p.bbox) && p.bbox.length === 4 ? p.bbox : bboxOfGeometry(p.boundary) }))
    .filter((row) => row.p && !row.p.deleted && !row.p.sheetOnly && row.p.boundary && row.box);
  const drop = new Set();
  const mergeInto = new Map();
  const dropped = [];
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i];
      const b = live[j];
      if (a.level !== b.level) continue;
      if (ADJUST_RE.test(a.p.tenQH || '') || ADJUST_RE.test(b.p.tenQH || '')) continue;
      if (!nearDuplicateNames(a.p.tenQH, b.p.tenQH)) continue;
      const iou = bboxIou(a.box, b.box);
      if (iou < minIou) continue;
      const keep = preferKeep(a.p, b.p);
      const lose = keep === a.p ? b.p : a.p;
      const keepIdx = keep === a.p ? a.i : b.i;
      const loseIdx = lose === a.p ? a.i : b.i;
      drop.add(loseIdx);
      mergeInto.set(keepIdx, mergeTwinAttrs(mergeInto.get(keepIdx) || keep, lose));
      dropped.push({
        keep: keep.tenQH,
        keepSlug: keep.slug || '',
        drop: lose.tenQH,
        dropSlug: lose.slug || '',
        iou: Math.round(iou * 1000) / 1000
      });
    }
  }
  const out = rows.map((p, i) => (mergeInto.has(i) ? mergeInto.get(i) : p)).filter((_, i) => !drop.has(i));
  return { projects: out, dropped };
}

export function sanitizeProjectCatalog(list) {
  // Gộp twin trên ranh gốc trước (để preferKeep thấy MultiPolygon ô phố vs Polygon ngoài),
  // rồi mới cắt vòng ngoài trên bản còn lại.
  const twin = dropOverlappingSchemeTwins(Array.isArray(list) ? list : []);
  return {
    projects: twin.projects.map(sanitizeProjectBoundary),
    dropped: twin.dropped
  };
}

export function findSchemeOutlineIssues(list) {
  const projects = Array.isArray(list) ? list.filter((p) => p && !p.deleted && p.boundary) : [];
  const interior = [];
  projects.forEach((p) => {
    const before = outlinePartStats(p.boundary);
    if (!outlineHasInteriorParts(p.boundary) && before.holes === 0) return;
    const after = outlinePartStats(outerOutline(p.boundary));
    interior.push({
      tenQH: p.tenQH,
      slug: p.slug || '',
      level: levelOf(p),
      before,
      after
    });
  });
  const twin = dropOverlappingSchemeTwins(projects);
  const uncertain = [];
  const live = projects
    .map((p) => ({ p, level: levelOf(p), box: Array.isArray(p.bbox) && p.bbox.length === 4 ? p.bbox : bboxOfGeometry(p.boundary) }))
    .filter((row) => row.box);
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i];
      const b = live[j];
      if (a.level !== b.level) continue;
      const iou = bboxIou(a.box, b.box);
      if (iou < 0.85) continue;
      const near = nearDuplicateNames(a.p.tenQH, b.p.tenQH);
      const adjust = ADJUST_RE.test(a.p.tenQH || '') || ADJUST_RE.test(b.p.tenQH || '');
      if (near && !adjust) continue;
      if (!near && iou < 0.98) continue;
      uncertain.push({
        a: a.p.tenQH,
        b: b.p.tenQH,
        as: a.p.slug || '',
        bs: b.p.slug || '',
        iou: Math.round(iou * 1000) / 1000,
        near,
        adjust,
        reason: adjust ? 'một bên điều chỉnh cục bộ' : 'chồng ranh mạnh, tên khác'
      });
    }
  }
  return { interior, dropped: twin.dropped, uncertain };
}
