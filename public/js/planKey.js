/**
 * Registry khóa ổn định đồ án.
 *
 * Hai loại tra cứu:
 *   1. Khóa đồng nhất: planKeyOf(alias) → slug chính; canonicalTenQH(alias) → tenQH bucket.
 *      alias = slug cũ/mới, tenQH, tên sổ tay, tên schemes, mã sổ tay, tên legacy.
 *      Dùng ở resolveProjectTenQH, bấm dòng bảng B, ĐCCB, projectReview.
 *
 *   2. Tên hiển thị: getPlanNames(slug) → { tenDayDu, tenTomTat }.
 *      tenDayDu = cột Ten (sổ tay). Dùng ở danh mục, text copy lô, tiêu đề panel info.
 *      tenTomTat = cột TenTomTat (sổ tay). Dùng ở danh sách panel trái, nhãn tâm đồ án.
 *
 * Nguồn nạp:
 *   rebuildPlanKeysFromCatalog(catalog, twins, schemes, dropped, schemeAlias) — từ projectFiles.js sau khi tải catalog.
 *   registerSoTayPlanRows(planRows, schemes) — từ catalogTable.js sau khi ghép sổ tay.
 *   loadPlanNames(soTayItems) — từ catalogTable.js sau khi tải qh-so-tay.json.
 */

import { SUPERSEDED_SCHEMES } from './supersededSchemes.js';

/** @type {Map<string, { slug: string, tenQH: string }>} alias → {slug, tenQH} */
const _keyMap = new Map();

/** @type {Map<string, { tenDayDu: string, tenTomTat: string }>} slug → tên hiển thị */
const _bySlug = new Map();

function set(alias, slug, tenQH) {
  const a = String(alias || '').trim();
  if (!a) return;
  if (!_keyMap.has(a)) _keyMap.set(a, { slug: String(slug || '').trim(), tenQH: String(tenQH || '').trim() });
}

function parseSlugs(raw) {
  return String(raw || '').split(/\s*;\s*/).map((s) => s.trim()).filter(Boolean);
}

/**
 * Xây dựng registry từ catalog đồ án đã tải.
 * @param {Array<{ tenQH: string, slug?: string, mapid?: number, [k: string]: any }>} catalog
 * @param {Map<string, string>|null} twins alias tenQH cũ → tenQH mới
 * @param {Array<{ slug: string, name?: string, mapid?: number }>} schemes tile schemes (QHPK/QHC/QHCT)
 * @param {Array<{ keep: string, keepSlug: string, drop: string, dropSlug: string, dropMapid?: number|null }>} dropped bản ghi bị gộp
 * @param {{ [oldSlug: string]: string }|null} schemeAlias alias slug → slug chính
 */
export function rebuildPlanKeysFromCatalog(catalog, twins, schemes, dropped, schemeAlias) {
  _keyMap.clear();

  const list = Array.isArray(catalog) ? catalog : [];
  // Chỉ số tra nhanh theo mapid
  const byMapid = new Map();
  for (const p of list) {
    const slug = String(p.slug || '').trim();
    const tenQH = String(p.tenQH || '').trim();
    if (!tenQH) continue;
    // slug → tenQH, tenQH → tenQH
    if (slug) set(slug, slug, tenQH);
    set(tenQH, slug, tenQH);
    // mapid → catalog entry
    const mid = Number(p.mapid);
    if (Number.isFinite(mid) && mid > 0) byMapid.set(mid, { slug, tenQH });
  }

  // Gộp twin (tên legacy → tên chính)
  if (twins instanceof Map) {
    for (const [old, can] of twins) {
      const hit = list.find((p) => p.tenQH === can);
      if (hit) set(old, String(hit.slug || '').trim(), can);
    }
  }

  // Bản bị gộp: drop slug/tên → keep slug/tenQH
  for (const d of Array.isArray(dropped) ? dropped : []) {
    const keepEntry = list.find((p) => p.tenQH === d.keep) || { tenQH: d.keep, slug: d.keepSlug };
    const keepSlug = String(d.keepSlug || keepEntry.slug || '').trim();
    const keepTenQH = String(d.keep || keepEntry.tenQH || '').trim();
    if (!keepSlug || !keepTenQH) continue;
    if (d.dropSlug) set(d.dropSlug, keepSlug, keepTenQH);
    if (d.drop) set(d.drop, keepSlug, keepTenQH);
    if (d.dropMapid != null) {
      const mid = Number(d.dropMapid);
      if (Number.isFinite(mid) && mid > 0) byMapid.set(mid, { slug: keepSlug, tenQH: keepTenQH });
    }
  }

  // Scheme records: slug khác catalog nhưng cùng mapid → map về canonical
  for (const s of Array.isArray(schemes) ? schemes : []) {
    const sSlug = String(s.slug || '').trim();
    if (!sSlug) continue;
    const mid = Number(s.mapid);
    if (Number.isFinite(mid) && mid > 0) {
      const hit = byMapid.get(mid);
      if (hit && hit.slug && hit.slug !== sSlug) {
        set(sSlug, hit.slug, hit.tenQH);
      }
    }
    // Nếu slug chưa được đăng ký, thử ghép qua name
    if (!_keyMap.has(sSlug) && s.name) {
      const name = String(s.name).trim();
      const hitByName = list.find((p) => p.tenQH === name);
      if (hitByName) {
        set(sSlug, String(hitByName.slug || '').trim(), hitByName.tenQH);
        set(name, String(hitByName.slug || '').trim(), hitByName.tenQH);
      }
    }
  }

  // schemeAlias: { [oldSlug]: newSlug }
  if (schemeAlias && typeof schemeAlias === 'object') {
    for (const [old, can] of Object.entries(schemeAlias)) {
      if (!old || !can) continue;
      const hit = _keyMap.get(can);
      if (hit) set(old, hit.slug, hit.tenQH);
      else {
        // can là slug trong catalog
        const catEntry = list.find((p) => p.slug === can);
        if (catEntry) set(old, can, catEntry.tenQH);
      }
    }
  }

  // SUPERSEDED_SCHEMES: slug cũ bị thay thế → slug mới
  for (const [oldSlug, info] of Object.entries(SUPERSEDED_SCHEMES || {})) {
    if (!oldSlug || !info?.by) continue;
    const hit = _keyMap.get(info.by);
    if (hit) set(oldSlug, hit.slug, hit.tenQH);
    else {
      const catEntry = list.find((p) => p.slug === info.by);
      if (catEntry) set(oldSlug, info.by, catEntry.tenQH);
    }
  }
}

/**
 * Bổ sung registry từ hàng bảng plan đã ghép sổ tay.
 * Thêm: alias tên sổ tay và mã sổ tay → canonical {slug, tenQH}.
 * Đồng thời cập nhật _bySlug với tenDayDu/tenTomTat.
 * @param {Array<{ slug?: string, name?: string, tenTomTat?: string, short?: string, zoomKey?: string, maDoAn?: string }>} planRows
 * @param {Array<{ slug?: string, name?: string, mapid?: number }>} schemeRecs
 */
export function registerSoTayPlanRows(planRows, schemeRecs = []) {
  for (const row of Array.isArray(planRows) ? planRows : []) {
    const rowSlug = String(row.slug || '').trim();
    const zoomKey = String(row.zoomKey || '').trim();
    // Tìm canonical {slug, tenQH} từ registry (zoomKey = tenQH catalog)
    const canonical = zoomKey ? (_keyMap.get(zoomKey) || (rowSlug ? _keyMap.get(rowSlug) : null)) : (rowSlug ? _keyMap.get(rowSlug) : null);
    const slug = canonical?.slug || rowSlug;
    const tenQH = canonical?.tenQH || zoomKey;
    if (!slug && !tenQH) continue;
    // Đăng ký tên sổ tay và mã sổ tay
    if (row.name) set(row.name, slug, tenQH);
    if (row.maDoAn) set(row.maDoAn, slug, tenQH);
    // Cập nhật _bySlug nếu có slug
    if (slug) {
      const ten = String(row.name || '').trim();
      const tomTat = String(row.tenTomTat || row.short || ten || '').trim();
      if (ten && !_bySlug.has(slug)) {
        _bySlug.set(slug, { tenDayDu: ten, tenTomTat: tomTat });
      }
    }
  }

  // Scheme records: thêm tên scheme nếu chưa có
  for (const rec of Array.isArray(schemeRecs) ? schemeRecs : []) {
    const s = String(rec.slug || '').trim();
    const n = String(rec.name || rec.ten || '').trim();
    if (!s || _keyMap.has(s)) continue;
    // Nếu name có trong registry, map s → entry của name
    const hit = n ? _keyMap.get(n) : null;
    if (hit) set(s, hit.slug, hit.tenQH);
    else if (n) {
      // Tạm thời đăng ký chỉ nếu không có entry khác cùng tên
      _keyMap.set(s, { slug: s, tenQH: n });
      _keyMap.set(n, { slug: s, tenQH: n });
    }
  }
}

/**
 * Nạp registry tên hiển thị từ sổ tay JSON (qh-so-tay.json).
 * Gọi sau khi tải soTayItems, trước khi cần getPlanTenTomTat.
 * @param {Array<{ slug?: string, slugAll?: string, ten?: string, tenTomTat?: string }>} soTayItems
 */
export function loadPlanNames(soTayItems) {
  _bySlug.clear();
  for (const item of Array.isArray(soTayItems) ? soTayItems : []) {
    const ten = String(item.ten || '').trim();
    const tenTomTat = String(item.tenTomTat || ten || '').trim();
    if (!ten && !tenTomTat) continue;
    const allSlugs = new Set([
      ...parseSlugs(item.slug),
      ...parseSlugs(item.slugAll)
    ]);
    for (const slug of allSlugs) {
      if (!_bySlug.has(slug)) {
        _bySlug.set(slug, { tenDayDu: ten, tenTomTat });
      }
    }
  }
}

/**
 * Slug chính (canonical) của alias. '' nếu không tìm thấy.
 * @param {string} alias slug/tenQH/tên sổ tay/mã sổ tay/alias cũ
 */
export function planKeyOf(alias) {
  const a = String(alias || '').trim();
  if (!a) return '';
  const hit = _keyMap.get(a);
  if (hit) return hit.slug;
  // Thử trong SUPERSEDED_SCHEMES trực tiếp (trước rebuildPlanKeysFromCatalog)
  const sup = SUPERSEDED_SCHEMES?.[a];
  if (sup?.by) {
    const hit2 = _keyMap.get(sup.by);
    if (hit2) return hit2.slug;
    return sup.by;
  }
  return '';
}

/**
 * tenQH chính (canonical trong catalog bucket) của alias. '' nếu không tìm thấy.
 * @param {string} alias
 */
export function canonicalTenQH(alias) {
  const a = String(alias || '').trim();
  if (!a) return '';
  const hit = _keyMap.get(a);
  if (hit) return hit.tenQH;
  const sup = SUPERSEDED_SCHEMES?.[a];
  if (sup?.by) {
    const hit2 = _keyMap.get(sup.by);
    if (hit2) return hit2.tenQH;
  }
  return '';
}

/**
 * Tra tên hiển thị theo slug chính.
 * @param {string} slug
 * @returns {{ tenDayDu: string, tenTomTat: string } | null}
 */
export function getPlanNames(slug) {
  const s = String(slug || '').trim();
  if (!s) return null;
  return _bySlug.get(s) ?? null;
}

/** Tên đầy đủ (Ten) theo slug; '' nếu chưa nạp hoặc không tìm thấy. */
export function getPlanTenDayDu(slug) {
  return getPlanNames(slug)?.tenDayDu ?? '';
}

/** Tên tóm tắt (TenTomTat) theo slug; '' nếu chưa nạp hoặc không tìm thấy. */
export function getPlanTenTomTat(slug) {
  return getPlanNames(slug)?.tenTomTat ?? '';
}

/** Số lượng alias đã đăng ký (dùng để kiểm tra). */
export function planNamesSize() {
  return _bySlug.size;
}
