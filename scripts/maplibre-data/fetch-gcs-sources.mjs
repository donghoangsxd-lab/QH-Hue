#!/usr/bin/env node
/**
 * Tải NGUỒN GỐC (trước clip) từ bucket công khai hue-infra-data-us — CHỈ ĐỌC (HTTP GET), không ghi GCS.
 *
 *   node scripts/maplibre-data/fetch-gcs-sources.mjs            # su-dung-dat.json + ranh-gioi.json cho mọi slug
 *   node scripts/maplibre-data/fetch-gcs-sources.mjs --dry-run  # chỉ liệt kê
 *   node scripts/maplibre-data/fetch-gcs-sources.mjs --chuyen-nganh   # thêm chuc-nang-su-dung-dat.geojson (chuyen-nganh/v1) cho slug thiếu su-dung-dat
 *
 * Đích: .cache/gishue/<slug>/ (đã nằm trong GEOJSON_CANDIDATES). Bỏ qua file đã có.
 * Liệt kê: storage.googleapis.com/storage/v1/b/hue-infra-data-us/o?prefix=projects/
 */
import fs from 'node:fs';
import path from 'node:path';
import { GCS_BUCKET_URL, GCS_CACHE_DIR, ROOT, TILE_ROOTS, ensureDir, parseArgs } from './lib/paths.mjs';

async function listAll(prefix) {
  const items = [];
  let token = '';
  do {
    const url = `${GCS_BUCKET_URL.replace('https://storage.googleapis.com/', 'https://storage.googleapis.com/storage/v1/b/')}/o`
      + `?prefix=${encodeURIComponent(prefix)}&fields=items(name,size),nextPageToken&maxResults=1000`
      + (token ? `&pageToken=${encodeURIComponent(token)}` : '');
    const res = await fetch(url);
    if (!res.ok) throw new Error(`list ${prefix} HTTP ${res.status}`);
    const doc = await res.json();
    items.push(...(doc.items || []));
    token = doc.nextPageToken || '';
  } while (token);
  return items;
}

async function get(name, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) return 'skip';
  const res = await fetch(`${GCS_BUCKET_URL}/${name.split('/').map(encodeURIComponent).join('/')}`);
  if (!res.ok) throw new Error(`GET ${name} HTTP ${res.status}`);
  ensureDir(path.dirname(dest));
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  return 'ok';
}

async function main() {
  const args = parseArgs();
  const dry = Boolean(args['dry-run'] || args.dry);
  const items = await listAll('projects/');
  const want = items.filter((i) => /\/(su-dung-dat|ranh-gioi)\.json$/.test(i.name));
  const bySlug = new Map();
  for (const it of want) {
    const [, slug, file] = it.name.split('/');
    (bySlug.get(slug) || bySlug.set(slug, []).get(slug)).push({ file, name: it.name, size: Number(it.size) });
  }
  const stats = { slugs: bySlug.size, files: want.length, bytes: want.reduce((s, i) => s + Number(i.size), 0), downloaded: 0, skipped: 0, failed: [] };
  if (!dry) {
    const jobs = [...bySlug].flatMap(([slug, arr]) => arr.map((a) => ({ ...a, dest: path.join(GCS_CACHE_DIR, slug, a.file) })));
    const queue = jobs.slice();
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (queue.length) {
        const j = queue.shift();
        try {
          const r = await get(j.name, j.dest);
          if (r === 'ok') stats.downloaded += 1; else stats.skipped += 1;
        } catch (e) {
          stats.failed.push(`${j.name}: ${e.message}`);
        }
      }
    }));
  }

  if (args['chuyen-nganh']) {
    const cn = await listAll('chuyen-nganh/v1/');
    stats.chuyenNganh = [];
    // Chỉ slug có PMTiles trên đĩa mà không có su-dung-dat.json trên GCS (không tải thừa)
    const haveTiles = new Set(Object.values(TILE_ROOTS).flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d) : []))
      .filter((n) => n.endsWith('.pmtiles')).map((n) => n.replace(/\.pmtiles$/, '')));
    for (const it of cn) {
      const m = it.name.match(/^chuyen-nganh\/v1\/([^/]+)\/sdd\/quy-hoach\/chuc-nang-su-dung-dat\.geojson$/);
      if (!m || bySlug.has(m[1]) || !haveTiles.has(m[1])) continue;
      const dest = path.join(ROOT, 'data', 'chuyen-nganh', m[1], 'sdd', 'quy-hoach', 'chuc-nang-su-dung-dat.geojson');
      if (dry) { stats.chuyenNganh.push(m[1]); continue; }
      try { await get(it.name, dest); stats.chuyenNganh.push(m[1]); } catch (e) { stats.failed.push(`${it.name}: ${e.message}`); }
    }
  }
  process.stdout.write(`${JSON.stringify(stats, null, 2)}\n`);
  if (stats.failed.length) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
