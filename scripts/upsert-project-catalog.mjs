// Upsert dòng đồ án vào GCS projects/index.json — không xóa dòng khác.
// Dùng chung bởi import-qhct-from-cache.mjs và gishue-import.mjs.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

/** Ghép/ghi đè entry theo slug hoặc mapid; bỏ bản mapid trùng slug khác. */
export function mergeProjectEntries(projects, entries) {
  const list = Array.isArray(projects) ? projects.slice() : [];
  for (const entry of entries || []) {
    if (!entry || !entry.slug) continue;
    const i = list.findIndex((p) => p && (
      p.slug === entry.slug
      || (entry.mapid != null && Number(p.mapid) === Number(entry.mapid))
      || (entry.tenQH && strip(p.tenQH) === strip(entry.tenQH))
    ));
    if (i >= 0) list[i] = { ...list[i], ...entry, slug: list[i].slug || entry.slug };
    else list.push(entry);
    const keepSlug = (i >= 0 ? list[i].slug : entry.slug);
    for (let j = list.length - 1; j >= 0; j -= 1) {
      if (!list[j] || entry.mapid == null) continue;
      if (Number(list[j].mapid) === Number(entry.mapid) && list[j].slug !== keepSlug) {
        list.splice(j, 1);
      }
    }
  }
  return list;
}

export function buildProjectEntry({
  tenQH,
  slug,
  tenDayDu,
  tenRutGon,
  mapid,
  wards = [],
  lands = 0,
  time = '',
  boundary = null,
  bbox = null,
  saved = Date.now(),
  dir = true,
  file = null,
  legacy = false,
  sheetOnly = false,
  deleted = false,
  landArea = {},
  boundarySource = 'gis'
} = {}) {
  if (!slug || !tenQH) throw new Error('buildProjectEntry cần slug và tenQH');
  return {
    tenQH,
    slug,
    tenDayDu: tenDayDu || tenQH,
    tenRutGon: tenRutGon || tenQH,
    dir,
    file: file == null ? tenQH : file,
    mapid: mapid != null ? Number(mapid) : undefined,
    wards,
    infra: 0,
    lands,
    time,
    boundary,
    boundarySource,
    bbox,
    landArea,
    legacy,
    sheetOnly,
    saved,
    deleted
  };
}

/**
 * Đọc projects/index.json, upsert nhiều entry, ghi đúng một lần.
 * @returns {{ wrote: boolean, count: number, generation: string|null, saved: number }}
 */
export async function upsertProjectsCatalog(entries, {
  dry = false,
  loadKey = true,
  patchCache = true,
  repoRoot = repo
} = {}) {
  const rows = (entries || []).filter((e) => e && e.slug && e.tenQH);
  if (!rows.length) return { wrote: false, count: 0, generation: null, saved: 0 };
  if (dry) return { wrote: false, count: rows.length, generation: null, saved: 0, dry: true };

  if (loadKey) {
    const { loadGeeKey } = require('./build-chuyen-nganh.js');
    loadGeeKey(repoRoot);
  }
  const gcs = require('../services/gcsWrite');
  const cur = await gcs.readJson('projects/index.json');
  if (!cur || !cur.data || !Array.isArray(cur.data.projects)) {
    throw new Error('projects/index.json lỗi');
  }
  const savedAt = Date.now();
  const withSaved = rows.map((e) => ({ ...e, saved: e.saved || savedAt }));
  const projects = mergeProjectEntries(cur.data.projects, withSaved);
  await gcs.putJson(
    'projects/index.json',
    JSON.stringify({ ...cur.data, v: 1, saved: savedAt, projects }),
    cur.generation
  );
  if (patchCache) {
    try {
      await gcs.patchCacheControl('projects/index.json', 'public, max-age=3600');
    } catch { /* optional */ }
  }
  return { wrote: true, count: rows.length, generation: cur.generation || null, saved: savedAt };
}
