/**
 * Khóa ổn định của đồ án = slug catalog (projects/index). Mọi liên kết đồ án
 * (dòng danh sách, nhãn sổ tay, tên schemes, slug tile, hồ sơ ĐCCB)
 * đi qua MỘT sổ đăng ký alias → slug dựng từ dữ liệu lúc tải, không so chuỗi tên lúc dùng.
 *
 * Alias đăng ký: slug, tenQH catalog, tên rút gọn / đầy đủ, tên schemes, slug tile,
 * slug schemes khác slug catalog nhưng cùng mapid GIS, slug/tên bản ghi đã bị gộp,
 * mã sổ tay / RowId và tên sổ tay (từ kết quả ghép sổ tay ↔ catalog).
 * Alias trỏ tới hai slug khác nhau → nhập nhằng, không dùng (trừ khi khớp đúng slug / tenQH).
 */
import { LOT_SCHEME_ALIAS } from './lotSchemeAliasMap.js';
import { SUPERSEDED_SCHEMES } from './supersededSchemes.js';

/** @type {Map<string, { slug: string, tenQH: string, legacy: boolean, mapid: number|null }>} */
const bySlug = new Map();
/** @type {Map<string, string>} tenQH catalog → slug */
const slugByTenQH = new Map();
/** @type {Map<string, Set<string>>} alias → tập slug ứng viên */
const aliasSlugs = new Map();
let planRowsCache = [];
let catalogCache = [];
let twinsCache = null;
let schemeRowsCache = [];
/** Bản ghi catalog đã bị gộp: [{ keep, keepSlug, drop, dropSlug, dropMapid }] */
let droppedCache = [];
let slugAliasCache = {};

const norm = (v) => String(v ?? '').trim();
const mapIdNum = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };

function prefer(a, b) {
  if (!a) return b;
  if (a.legacy && !b.legacy) return b;
  return a;
}

function addAlias(alias, slug) {
  const a = norm(alias);
  const s = norm(slug);
  if (!a || !s || !bySlug.has(s)) return;
  for (const k of [a, a.toLowerCase()]) {
    if (!aliasSlugs.has(k)) aliasSlugs.set(k, new Set());
    aliasSlugs.get(k).add(s);
  }
}

function lookup(alias) {
  const a = norm(alias);
  if (!a) return '';
  if (bySlug.has(a)) return a;
  const exactTen = slugByTenQH.get(a);
  if (exactTen) return exactTen;
  for (const k of [a, a.toLowerCase()]) {
    const set = aliasSlugs.get(k);
    if (set && set.size === 1) return [...set][0];
  }
  return '';
}

function rebuild() {
  bySlug.clear();
  slugByTenQH.clear();
  aliasSlugs.clear();
  const list = (catalogCache || []).filter((p) => p && (p.slug || p.tenQH));
  for (const p of list) {
    const slug = norm(p.slug) || norm(p.tenQH);
    bySlug.set(slug, prefer(bySlug.get(slug), { slug, tenQH: norm(p.tenQH), legacy: !!p.legacy, mapid: mapIdNum(p.mapid) }));
  }
  for (const [slug, row] of bySlug) {
    if (row.tenQH && !slugByTenQH.has(row.tenQH)) slugByTenQH.set(row.tenQH, slug);
  }
  const keepOfDropped = (d) => {
    if (norm(d.keepSlug) && bySlug.has(norm(d.keepSlug))) return norm(d.keepSlug);
    return slugByTenQH.get(norm(d.keep)) || '';
  };
  const droppedByMapId = new Map();
  for (const d of droppedCache) {
    if (!d) continue;
    const keep = keepOfDropped(d);
    if (!keep) continue;
    addAlias(d.dropSlug, keep);
    addAlias(d.drop, keep);
    const m = mapIdNum(d.dropMapid);
    if (m != null) droppedByMapId.set(m, keep);
  }
  if (twinsCache && typeof twinsCache.forEach === 'function') {
    twinsCache.forEach((twin, legacy) => {
      const slug = slugByTenQH.get(norm(twin));
      if (slug) addAlias(legacy, slug);
    });
  }
  for (const p of list) {
    const slug = norm(p.slug) || norm(p.tenQH);
    addAlias(slug, slug);
    addAlias(p.tenQH, slug);
    addAlias(p.tenRutGon, slug);
    addAlias(p.tenDayDu, slug);
  }
  for (const [tileSlug, schemeSlug] of Object.entries(LOT_SCHEME_ALIAS || {})) {
    if (bySlug.has(schemeSlug)) addAlias(tileSlug, schemeSlug);
    else if (bySlug.has(tileSlug)) addAlias(schemeSlug, tileSlug);
  }
  // Đồ án bị hồ sơ mới thay thế (supersededSchemes.js): slug cũ → slug bản thay thế.
  for (const [oldSlug, info] of Object.entries(SUPERSEDED_SCHEMES || {})) {
    const to = norm(info && info.by);
    if (bySlug.has(to)) addAlias(oldSlug, to);
  }
  for (const [from, to] of Object.entries(slugAliasCache || {})) {
    if (bySlug.has(to)) addAlias(from, to);
    else if (bySlug.has(from)) addAlias(to, from);
  }
  const slugOfMapId = (m) => {
    if (m == null) return '';
    for (const [slug, row] of bySlug) if (row.mapid === m) return slug;
    return droppedByMapId.get(m) || '';
  };
  for (const s of schemeRowsCache) {
    const slug = norm(s?.slug);
    if (!slug) continue;
    let target = bySlug.has(slug) ? slug : '';
    if (!target && LOT_SCHEME_ALIAS[slug] && bySlug.has(LOT_SCHEME_ALIAS[slug])) target = LOT_SCHEME_ALIAS[slug];
    if (!target && slugAliasCache[slug] && bySlug.has(slugAliasCache[slug])) target = slugAliasCache[slug];
    if (!target) {
      const dropped = droppedCache.find((d) => d && norm(d.dropSlug) === slug);
      if (dropped) target = keepOfDropped(dropped);
    }
    if (!target) target = slugOfMapId(mapIdNum(s?.mapid));
    if (!target) continue;
    addAlias(slug, target);
    addAlias(s.name, target);
    if (s.catalogScheme) addAlias(s.catalogScheme, target);
  }
  for (const r of planRowsCache) {
    if (!r) continue;
    let slug = norm(r.slug);
    if (!bySlug.has(slug)) slug = slugByTenQH.get(norm(r.zoomKey)) || '';
    if (!slug && r.zoomKey && bySlug.has(norm(r.zoomKey))) slug = norm(r.zoomKey);
    if (!slug && norm(r.slug)) slug = lookup(r.slug);
    if (!slug) continue;
    addAlias(r.slug, slug);
    addAlias(r.zoomKey, slug);
    addAlias(r.maDoAn, slug);
    addAlias(r.id, slug);
    addAlias(r.name, slug);
  }
}

/** Gọi sau khi catalog đồ án đã tải / đổi. */
export function rebuildPlanKeysFromCatalog(catalog, twins = null, schemes = null, dropped = null, slugAlias = null) {
  catalogCache = Array.isArray(catalog) ? catalog : [];
  if (twins) twinsCache = twins;
  if (Array.isArray(schemes) && schemes.length) schemeRowsCache = schemes;
  if (Array.isArray(dropped)) droppedCache = dropped;
  if (slugAlias && typeof slugAlias === 'object') slugAliasCache = slugAlias;
  rebuild();
}

/** Gọi khi hàng bảng sổ tay đã ghép (catalogTable). */
export function registerSoTayPlanRows(rows, schemes = null) {
  planRowsCache = Array.isArray(rows) ? rows : [];
  if (Array.isArray(schemes) && schemes.length) schemeRowsCache = schemes;
  rebuild();
}

/** Slug catalog của đồ án từ bất kỳ khóa/tên đã đăng ký; '' nếu không có hoặc nhập nhằng. */
export function planKeyOf(alias) {
  return lookup(alias);
}

export function tenQHOfPlanKey(key) {
  const row = bySlug.get(norm(key));
  return row ? row.tenQH : '';
}

export function canonicalTenQH(alias) {
  const key = lookup(alias);
  return key ? tenQHOfPlanKey(key) : '';
}

export function samePlan(a, b) {
  const ka = lookup(a);
  return !!ka && ka === lookup(b);
}

export function planKeyCount() {
  return bySlug.size;
}
