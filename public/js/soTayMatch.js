// Ghép đồ án sổ tay (qh-so-tay.json) với catalog webapp theo tên + quy mô diện tích.

const STOP = new Set([
  'va', 'tai', 'thuoc', 'khu', 'vuc', 'phuong', 'xa', 'thi', 'tran', 'huyen', 'quan',
  'thanh', 'pho', 'tp', 'hue', 'do', 'thi', 'cac', 'tren', 'dia', 'ban', 'nay',
  'mo', 'rong', 'den', 'nam', 'dai', 'han', 'tam', 'nhin', 'ty', 'le'
]);

function deaccent(value) {
  return String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase();
}

export function foldPlanName(value) {
  let s = deaccent(value);
  s = s
    .replace(/\bqhctxd\b/g, 'qhct')
    .replace(/\bqhc xd\b/g, 'qhc')
    .replace(/\bqhpkxd\b/g, 'qhpk')
    .replace(/\bqh\s*tmb\b/g, 'qhtmb')
    .replace(/\bkkt\b/g, 'kinh te')
    .replace(/\bcm\s*[-–]?\s*lc\b/g, 'chan may lang co')
    .replace(/\bcmlc\b/g, 'chan may lang co')
    .replace(/\bdtm\b/g, 'do thi moi')
    .replace(/\bkcn\b/g, 'cong nghiep')
    .replace(/\btt\b/g, 'trung')
    .replace(/\b(1\s*\/\s*2\.?000|1\s*\/\s*500|1\s*\/\s*10\.?000|1\s*\/\s*25\.?000)\b/g, ' ')
    .replace(/\b(19|20)\d{2}\b/g, ' ')
    .replace(/\b(ty le|tyle)\b/g, ' ')
    .replace(/\b(quy hoach phan khu|quy hoach chi tiet|quy hoach chung|dieu chinh)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const toks = s.split(' ').filter((t) => t && !STOP.has(t) && (t.length > 1 || /^[a-z]$/.test(t)));
  return toks.join(' ');
}

/** mapid trong linkGis / ghi chú sổ tay («mapid=22827»). */
export function mapIdOf(value) {
  const m = String(value || '').match(/mapid\s*=\s*(\d+)/i)
    || String(value || '').match(/[?&]mapid=(\d+)/i);
  return m ? Number(m[1]) : null;
}

function projectMapId(p) {
  if (!p) return null;
  const n = Number(p.mapid);
  if (Number.isFinite(n) && n > 0) return n;
  return mapIdOf(p.linkGis) || mapIdOf(p.ghiChu);
}

/**
 * Gắn mapid / QĐ từ schemes.json vào entry catalog live (API thường thiếu mapid).
 * Không đổi tenQH — chỉ bổ sung trường để ghép sổ tay.
 */
export function enrichCatalogWithSchemes(catalog, schemes) {
  const list = Array.isArray(catalog) ? catalog : [];
  const rows = Array.isArray(schemes) ? schemes : [];
  if (!list.length || !rows.length) return list;
  const bySlug = new Map();
  const byName = new Map();
  for (const s of rows) {
    if (!s) continue;
    const slug = String(s.slug || s.catalogScheme || '').trim();
    const name = String(s.name || '').trim();
    if (slug) bySlug.set(slug, s);
    if (name) byName.set(name, s);
  }
  return list.map((p) => {
    if (!p || !p.tenQH) return p;
    const hit = bySlug.get(String(p.slug || '').trim()) || byName.get(String(p.tenQH).trim());
    if (!hit) return p;
    const mapid = Number(hit.mapid);
    const decision = hit.decision || hit.quyetDinh || '';
    const next = { ...p };
    if (Number.isFinite(mapid) && mapid > 0 && !projectMapId(p)) next.mapid = mapid;
    if (decision && !projectQdKey(p)) {
      next.quyetDinh = decision;
      if (!next.decision) next.decision = decision;
    }
    return next;
  });
}

/** Khu A/B/C… trong tên QHPK — không ghép chéo An Vân Dương A với B. */
export function zoneLetter(value) {
  const s = deaccent(value);
  const m = s.match(/\bkhu\s+([a-z])\b/)
    || s.match(/\b(?:qhpk|qhct|qhc)\s+([a-z])\b/)
    || s.match(/\b([a-z])\s*[-–]\s*(?:dtm|do thi)/);
  return m ? m[1] : '';
}

export function tokenSet(folded) {
  return new Set(String(folded || '').split(' ').filter(Boolean));
}

export function nameScore(a, b) {
  const za = zoneLetter(a);
  const zb = zoneLetter(b);
  if (za && zb && za !== zb) return 0;
  const fa = foldPlanName(a);
  const fb = foldPlanName(b);
  if (!fa || !fb) return 0;
  if (fa === fb) return 1;
  if (fa.includes(fb) || fb.includes(fa)) {
    const shorter = fa.length < fb.length ? fa : fb;
    const longer = fa.length < fb.length ? fb : fa;
    return 0.72 + 0.28 * (shorter.length / longer.length);
  }
  const ta = tokenSet(fa);
  const tb = tokenSet(fb);
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter += 1;
  const union = ta.size + tb.size - inter;
  return union ? inter / union : 0;
}

/** So sánh diện tích ha; null nếu thiếu một phía. */
export function areaScore(haA, haB) {
  const a = Number(haA);
  const b = Number(haB);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return null;
  const rel = Math.abs(a - b) / Math.max(a, b);
  if (rel <= 0.08) return 1;
  if (rel <= 0.18) return 0.75;
  if (rel <= 0.35) return 0.4;
  return 0;
}

/** Số quyết định («432/QĐ-UBND» → «432»). Trùng số mới được dùng để ghép. */
export function qdKey(value) {
  const s = String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toUpperCase();
  const m = s.match(/(\d+)\s*\/\s*QD/);
  return m ? m[1] : '';
}

function projectQdKey(p) {
  if (!p) return '';
  const d = p.decision;
  return qdKey(p.quyetDinh)
    || qdKey(typeof d === 'string' ? d : (d && d.name))
    || qdKey(p.decisionCite);
}

const SCALE_2000_RE = /1\s*\/\s*2\.?000\b/;

/** QHCT 1/2000 theo luật cũ tương đương QHPK, kể cả khi sổ tay/nhóm A ghi QHC. */
export function soTayLevelOf(cap, ten) {
  if (SCALE_2000_RE.test(String(ten || ''))) return 'QHPK';
  return String(cap || '').trim();
}

export function levelCompatible(sheetCap, webLevel) {
  const a = String(sheetCap || '').toUpperCase();
  const b = String(webLevel || '').toUpperCase();
  if (!a || !b) return true;
  if (a === b) return true;
  // Sheet hay ghi QHCTXD 1/2000 là QHPK
  if ((a === 'QHPK' && b === 'QHCT') || (a === 'QHCT' && b === 'QHPK')) return true;
  return false;
}

/**
 * Ghép từng dòng sổ tay với catalog webapp.
 * @returns {{ matches: Map<string, object>, orphans: object[] }}
 */
export function matchSoTayToCatalog(sheetItems, catalogProjects, opts = {}) {
  const minName = opts.minName ?? 0.55;
  const projects = (catalogProjects || []).filter((p) => p && p.tenQH && !p.sheetOnly);
  const used = new Set();
  const matches = new Map();

  const forcedKeysOf = (item) => {
    const keys = [];
    const push = (raw) => {
      const s = String(raw || '').trim();
      if (s && !keys.includes(s)) keys.push(s);
    };
    push(item?.mapTenQH);
    for (const extra of Array.isArray(item?.mapTenQHs) ? item.mapTenQHs : []) push(extra);
    return keys;
  };

  // Admin / seed gán ranh (mapTenQH, có thể nhiều lớp GIS cùng một đồ án).
  for (const item of sheetItems || []) {
    const keys = forcedKeysOf(item);
    if (!keys.length) continue;
    for (const forced of keys) {
      const idx = projects.findIndex((p, i) => !used.has(i) && (p.tenQH === forced || p.slug === forced));
      if (idx < 0) continue;
      if (!matches.has(item.ma)) {
        matches.set(item.ma, {
          project: projects[idx],
          score: 1,
          nameScore: 1,
          areaScore: null,
          forced: true
        });
      }
      used.add(idx);
    }
  }

  // linkGis sổ tay có mapid trùng catalog (schemes / entry GIS).
  const byMapId = new Map();
  for (let i = 0; i < projects.length; i++) {
    if (used.has(i)) continue;
    const id = projectMapId(projects[i]);
    if (id == null) continue;
    if (!byMapId.has(id)) byMapId.set(id, []);
    byMapId.get(id).push(i);
  }
  for (const item of sheetItems || []) {
    if (matches.has(item.ma)) continue;
    const id = mapIdOf(item.linkGis) || mapIdOf(item.ghiChu);
    if (id == null) continue;
    const idxs = (byMapId.get(id) || []).filter((i) => !used.has(i));
    if (idxs.length !== 1) continue;
    const idx = idxs[0];
    if (!levelCompatible(soTayLevelOf(item.cap, item.ten), opts.levelOf?.(projects[idx]) || projects[idx].level)) continue;
    matches.set(item.ma, {
      project: projects[idx],
      score: 1,
      nameScore: 1,
      areaScore: null,
      mapid: true
    });
    used.add(idx);
  }

  const sheetByQd = new Map();
  for (const item of sheetItems || []) {
    if (matches.has(item.ma)) continue;
    const k = qdKey(item.quyetDinh);
    if (!k) continue;
    if (!sheetByQd.has(k)) sheetByQd.set(k, []);
    sheetByQd.get(k).push(item);
  }
  const catByQd = new Map();
  for (let i = 0; i < projects.length; i++) {
    if (used.has(i)) continue;
    const k = projectQdKey(projects[i]);
    if (!k) continue;
    if (!catByQd.has(k)) catByQd.set(k, []);
    catByQd.get(k).push(i);
  }
  const takeQd = (item, idx) => {
    if (matches.has(item.ma) || used.has(idx)) return false;
    if (!levelCompatible(soTayLevelOf(item.cap, item.ten), opts.levelOf?.(projects[idx]) || projects[idx].level)) return false;
    matches.set(item.ma, {
      project: projects[idx],
      score: 1,
      nameScore: 1,
      areaScore: null,
      qd: true
    });
    used.add(idx);
    return true;
  };
  for (const [k, group] of sheetByQd) {
    const idxs = (catByQd.get(k) || []).filter((i) => !used.has(i));
    const open = group.filter((it) => !matches.has(it.ma));
    if (open.length === 1 && idxs.length === 1) {
      takeQd(open[0], idxs[0]);
      continue;
    }
    for (const it of open) {
      const z = zoneLetter(it.ten);
      if (!z) continue;
      const hit = idxs.filter((i) => !used.has(i) && zoneLetter(projects[i].tenQH) === z);
      if (hit.length === 1) takeQd(it, hit[0]);
    }
  }

  const scored = [];
  for (const item of sheetItems || []) {
    if (matches.has(item.ma)) continue;
    for (let i = 0; i < projects.length; i++) {
      if (used.has(i)) continue;
      const p = projects[i];
      const ns = nameScore(item.ten, p.tenQH);
      if (ns < minName) continue;
      if (!levelCompatible(soTayLevelOf(item.cap, item.ten), opts.levelOf?.(p) || p.level)) continue;
      const webHa = opts.areaHaOf?.(p);
      const as = areaScore(item.dienTichHa, webHa);
      let score = ns;
      if (as != null) score = ns * 0.7 + as * 0.3;
      else score = ns * 0.92;
      scored.push({ ma: item.ma, idx: i, score, ns, as, item, project: p });
    }
  }
  scored.sort((a, b) => b.score - a.score);

  for (const hit of scored) {
    if (matches.has(hit.ma) || used.has(hit.idx)) continue;
    if (hit.score < minName) continue;
    matches.set(hit.ma, {
      project: hit.project,
      score: hit.score,
      nameScore: hit.ns,
      areaScore: hit.as
    });
    used.add(hit.idx);
  }

  const orphans = projects
    .map((p, i) => ({ p, i }))
    .filter(({ i }) => !used.has(i))
    .map(({ p }) => p);

  return { matches, orphans };
}

export const STATUS = {
  du: { id: 'du', label: 'Đủ trên bản đồ', short: 'Đủ', color: '#22c55e' },
  thieu: { id: 'thieu', label: 'Thiếu một phần', short: 'Thiếu', color: '#f59e0b' },
  chi_so_tay: { id: 'chi_so_tay', label: 'Chưa có trên bản đồ', short: 'Chưa lên bản đồ', color: '#94a3b8' },
  chi_ban_do: { id: 'chi_ban_do', label: 'Chưa có trong sổ tay', short: 'Ngoài sổ tay', color: '#38bdf8' }
};

export function classifyPlanStatus(sheetItem, match, hasBoundary) {
  if (!sheetItem && match) {
    return {
      status: 'chi_ban_do',
      missing: hasBoundary ? [] : ['ranh']
    };
  }
  if (sheetItem && !match) {
    const missing = [];
    if (!sheetItem.dienTichHa) missing.push('dien_tich');
    if (!sheetItem.quyetDinh) missing.push('quyet_dinh');
    if (!sheetItem.linkGis) missing.push('gis');
    return { status: 'chi_so_tay', missing };
  }
  const missing = [];
  if (!hasBoundary) missing.push('ranh');
  if (sheetItem && !sheetItem.quyetDinh) missing.push('quyet_dinh');
  if (sheetItem && !sheetItem.linkGis) missing.push('gis');
  if (sheetItem && sheetItem.dienTichHa == null) missing.push('dien_tich');
  if (missing.includes('ranh') || missing.length >= 2) {
    return { status: 'thieu', missing };
  }
  if (missing.length) return { status: 'thieu', missing };
  return { status: 'du', missing: [] };
}

export function missingLabel(keys) {
  const map = {
    ranh: 'thiếu ranh',
    quyet_dinh: 'thiếu quyết định',
    gis: 'thiếu GIS',
    dien_tich: 'thiếu diện tích'
  };
  return (keys || []).map((k) => map[k] || k).join(', ');
}
