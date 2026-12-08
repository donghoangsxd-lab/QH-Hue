import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  DATA,
  GEOJSON_CANDIDATES,
  GCS_CACHE_DIR,
  RANH_CANDIDATES,
  ROOT,
  TILE_ROOTS,
  fileSize,
  relPosix
} from './paths.mjs';
import { capFromLevel, capFromSlug } from './priority.mjs';

const require = createRequire(import.meta.url);

function loadIndexModule(relJs) {
  const abs = path.join(ROOT, relJs);
  if (!fs.existsSync(abs)) return [];
  // Tile index là ESM export const — đọc bằng regex an toàn (không eval).
  const text = fs.readFileSync(abs, 'utf8');
  const arrMatch = text.match(/=\s*(\[[\s\S]*\])\s*;?\s*$/m) || text.match(/=\s*(\[[\s\S]*\]);/);
  if (!arrMatch) {
    // Fallback: từng object {"slug":"..."}
    const rows = [];
    const re = /\{\s*"slug"\s*:\s*"([^"]+)"\s*,\s*"name"\s*:\s*"([^"]*)"[^}]*?(?:"root"\s*:\s*"([^"]*)")?[^}]*\}/g;
    let m;
    while ((m = re.exec(text))) {
      rows.push({ slug: m[1], name: m[2], root: m[3] || null });
    }
    return rows;
  }
  try {
    return JSON.parse(arrMatch[1]);
  } catch {
    return [];
  }
}

function loadSchemes() {
  const p = path.join(DATA, 'chuyen-nganh', 'schemes.json');
  const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
  const map = new Map();
  (doc.schemes || []).forEach((s, i) => {
    if (s && s.slug) map.set(s.slug, { ...s, catalogOrder: i });
  });
  return map;
}

function loadSoTay() {
  const p = path.join(DATA, 'qh-so-tay.json');
  const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
  const bySlugHint = new Map();
  for (const it of doc.items || []) {
    if (!it || !it.ten) continue;
    bySlugHint.set(String(it.ten).toLowerCase(), it);
  }
  return { items: doc.items || [], bySlugHint };
}

function findGeojson(slug) {
  for (const p of GEOJSON_CANDIDATES(slug)) {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      return { path: p, bytes: fileSize(p) };
    }
  }
  return null;
}

/** ranh-gioi.json thật (GCS projects/<slug>/) nếu đã tải: { path, boundary } */
export function findRanhGioi(slug) {
  for (const p of RANH_CANDIDATES(slug)) {
    if (!fs.existsSync(p) || !fs.statSync(p).isFile()) continue;
    try {
      const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
      const g = doc && doc.boundary;
      if (g && (g.type === 'Polygon' || g.type === 'MultiPolygon')) {
        return { path: p, boundary: g, name: doc.tenQH || '', source: doc.boundarySource || '' };
      }
    } catch { /* bỏ qua file hỏng */ }
  }
  return null;
}

function pmtilesPath(cap, slug, rootHint) {
  if (rootHint) {
    const p = path.join(DATA, rootHint, `${slug}.pmtiles`);
    if (fs.existsSync(p)) return p;
  }
  const map = {
    qhc: TILE_ROOTS.qhc,
    qhpk: TILE_ROOTS.qhpk,
    qhct: TILE_ROOTS.qhct
  };
  const dir = map[cap] || TILE_ROOTS.qhpk;
  const p = path.join(dir, `${slug}.pmtiles`);
  if (fs.existsSync(p)) return p;
  // QHCT 1/2000 đôi khi nằm trong qhpk-pilot
  const alt = path.join(TILE_ROOTS.qhpk, `${slug}.pmtiles`);
  if (fs.existsSync(alt)) return alt;
  const alt2 = path.join(TILE_ROOTS.qhct, `${slug}.pmtiles`);
  if (fs.existsSync(alt2)) return alt2;
  return null;
}

/**
 * Catalog 171+ đồ án có PMTiles + metadata schemes/sổ tay.
 */
export function discoverPlans() {
  const schemes = loadSchemes();
  const soTay = loadSoTay();
  const indexes = [
    ...loadIndexModule('public/js/qhcTileIndex.js').map((r) => ({ ...r, indexCap: 'qhc' })),
    ...loadIndexModule('public/js/qhpkTileIndex.js').map((r) => ({ ...r, indexCap: 'qhpk' })),
    ...loadIndexModule('public/js/qhctTileIndex.js').map((r) => ({ ...r, indexCap: 'qhct' }))
  ];

  const bySlug = new Map();
  for (const row of indexes) {
    if (!row?.slug) continue;
    const sch = schemes.get(row.slug);
    const cap = sch
      ? capFromLevel(sch.level, sch.scale)
      : (row.indexCap || capFromSlug(row.slug));
    const pmt = pmtilesPath(cap, row.slug, row.root);
    const geo = findGeojson(row.slug);
    bySlug.set(row.slug, {
      slug: row.slug,
      name: row.name || sch?.name || row.slug,
      cap,
      bbox: row.bbox || null,
      tileRoot: row.root || null,
      pmtiles: pmt ? { path: pmt, rel: relPosix(pmt), bytes: fileSize(pmt) } : null,
      geojson: geo ? { path: geo.path, rel: relPosix(geo.path), bytes: geo.bytes } : null,
      sourceKind: geo ? 'geojson' : (pmt ? 'pmtiles' : 'missing'),
      decision: sch?.decision || '',
      decisionDate: sch?.decisionDate || '',
      authority: sch?.authority || '',
      mapid: sch?.mapid || null,
      catalogOrder: sch?.catalogOrder ?? 0,
      scale: sch?.scale || '',
      level: sch?.level || row.indexCap || ''
    });
  }

  // Bổ sung PMTiles có trên đĩa nhưng thiếu index
  for (const [cap, dir] of Object.entries(TILE_ROOTS)) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (!/\.pmtiles$/i.test(name)) continue;
      const slug = name.replace(/\.pmtiles$/i, '');
      if (bySlug.has(slug)) continue;
      const pmt = path.join(dir, name);
      const sch = schemes.get(slug);
      const geo = findGeojson(slug);
      bySlug.set(slug, {
        slug,
        name: sch?.name || slug,
        cap: sch ? capFromLevel(sch.level, sch.scale) : cap,
        bbox: null,
        tileRoot: path.basename(dir),
        pmtiles: { path: pmt, rel: relPosix(pmt), bytes: fileSize(pmt) },
        geojson: geo ? { path: geo.path, rel: relPosix(geo.path), bytes: geo.bytes } : null,
        sourceKind: geo ? 'geojson' : 'pmtiles',
        decision: sch?.decision || '',
        decisionDate: sch?.decisionDate || '',
        authority: sch?.authority || '',
        mapid: sch?.mapid || null,
        catalogOrder: sch?.catalogOrder ?? 0,
        scale: sch?.scale || '',
        level: sch?.level || cap
      });
    }
  }

  // Đồ án chỉ có nguồn GCS (su-dung-dat.json trong .cache/gishue do fetch-gcs-sources.mjs tải), chưa có PMTiles/index.
  let gcsOnly = 0;
  if (fs.existsSync(GCS_CACHE_DIR)) {
    for (const slug of fs.readdirSync(GCS_CACHE_DIR)) {
      if (bySlug.has(slug)) continue;
      const geo = findGeojson(slug);
      if (!geo) continue;
      let tenQH = '';
      try {
        tenQH = String(JSON.parse(fs.readFileSync(geo.path, 'utf8')).tenQH || '');
      } catch { /* */ }
      const sch = schemes.get(slug);
      const cap = sch ? capFromLevel(sch.level, sch.scale) : capFromSlug(slug);
      bySlug.set(slug, {
        slug,
        name: tenQH || sch?.name || slug,
        cap,
        bbox: null,
        tileRoot: null,
        pmtiles: null,
        geojson: { path: geo.path, rel: relPosix(geo.path), bytes: geo.bytes },
        sourceKind: 'geojson',
        gcsOnly: true,
        decision: sch?.decision || '',
        decisionDate: sch?.decisionDate || '',
        authority: sch?.authority || '',
        mapid: sch?.mapid || null,
        catalogOrder: sch?.catalogOrder ?? 0,
        scale: sch?.scale || '',
        level: sch?.level || cap
      });
      gcsOnly += 1;
    }
  }

  const plans = [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug));

  // Đếm mọi file .pmtiles (kể cả phanlo / trùng slug khác thư mục)
  let rawPmtilesFiles = 0;
  for (const dir of [
    TILE_ROOTS.qhc,
    TILE_ROOTS.qhpk,
    TILE_ROOTS.qhct,
    path.join(DATA, 'qhct-phanlo-tiles')
  ]) {
    if (!fs.existsSync(dir)) continue;
    rawPmtilesFiles += fs.readdirSync(dir).filter((n) => /\.pmtiles$/i.test(n)).length;
  }

  return {
    plans,
    schemesCount: schemes.size,
    soTayCount: soTay.items.length,
    stats: {
      total: plans.length,
      rawPmtilesFiles,
      gcsOnly,
      withGeojson: plans.filter((p) => p.geojson).length,
      withPmtiles: plans.filter((p) => p.pmtiles).length,
      pmtilesOnly: plans.filter((p) => p.sourceKind === 'pmtiles').length,
      missing: plans.filter((p) => p.sourceKind === 'missing').length,
      byCap: plans.reduce((acc, p) => {
        acc[p.cap] = (acc[p.cap] || 0) + 1;
        return acc;
      }, {})
    }
  };
}

export function loadOverlaps() {
  const p = path.join(DATA, 'qhpk-overlaps.json');
  if (!fs.existsSync(p)) return { pairs: [] };
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function loadSupersedeReport() {
  const p = path.join(ROOT, 'docs', 'qhpk-supersede-clip.json');
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

// Tránh cảnh báo unused require trên một số bundler; giữ createRequire nếu sau này cần CJS.
void require;
