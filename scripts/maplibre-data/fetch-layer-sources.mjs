#!/usr/bin/env node
/**
 * Tải nguồn cho vòng 3 (tòa nhà / chuyên ngành / đường) từ bucket công khai — CHỈ ĐỌC (HTTP GET), không ghi GCS.
 *
 *   node scripts/maplibre-data/fetch-layer-sources.mjs --dry-run            # liệt kê + ước lượng dung lượng/phí egress
 *   node scripts/maplibre-data/fetch-layer-sources.mjs                      # tải tất cả (chuyen-nganh + roads + gba)
 *   node scripts/maplibre-data/fetch-layer-sources.mjs --only roads,gba     # chọn nhóm
 *
 * Chuyên ngành: chỉ tải file mà registry public/data/chuyen-nganh/index.json trỏ tới URL GCS
 * và KHÔNG có bản trùng kích thước trong repo (tránh tải thừa). Đích .cache/layer-src/<nhóm>/…
 * Bỏ qua file đã có (chạy lại được, tiếp tục từ chỗ dừng). 6 kết nối song song.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DATA, GCS_BUCKET_URL, ROOT, ensureDir, parseArgs } from './lib/paths.mjs';

export const SRC_DIR = path.join(ROOT, '.cache', 'layer-src');
const API = 'https://storage.googleapis.com/storage/v1/b/hue-infra-data-us/o';
const CN_PREFIX = `${GCS_BUCKET_URL}/chuyen-nganh/v1/`;

async function listAll(prefix) {
  const items = [];
  let token = '';
  do {
    const url = `${API}?prefix=${encodeURIComponent(prefix)}&fields=items(name,size),nextPageToken&maxResults=1000${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`list ${prefix} HTTP ${res.status}`);
    const doc = await res.json();
    items.push(...(doc.items || []));
    token = doc.nextPageToken || '';
  } while (token);
  return items;
}

async function get(name, dest, size) {
  if (fs.existsSync(dest) && fs.statSync(dest).size === size) return 'skip';
  const res = await fetch(`${GCS_BUCKET_URL}/${name.split('/').map(encodeURIComponent).join('/')}`);
  if (!res.ok) throw new Error(`GET ${name} HTTP ${res.status}`);
  ensureDir(path.dirname(dest));
  const tmp = `${dest}.part`;
  fs.writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
  fs.renameSync(tmp, dest);
  return 'ok';
}

export async function planChuyenNganh() {
  const reg = JSON.parse(fs.readFileSync(path.join(DATA, 'chuyen-nganh', 'index.json'), 'utf8'));
  const gcs = new Map((await listAll('chuyen-nganh/v1/')).map((i) => [i.name, Number(i.size)]));
  const need = new Map();
  let inRepo = 0;
  for (const l of reg.layers) {
    if (!String(l.file).startsWith(CN_PREFIX)) continue;
    const name = l.file.slice(GCS_BUCKET_URL.length + 1);
    if (!gcs.has(name)) continue;
    const rel = name.slice('chuyen-nganh/v1/'.length);
    const repoCopy = path.join(DATA, 'chuyen-nganh', rel);
    if (fs.existsSync(repoCopy) && fs.statSync(repoCopy).size === gcs.get(name)) { inRepo += 1; continue; }
    need.set(name, { name, size: gcs.get(name), dest: path.join(SRC_DIR, 'chuyen-nganh', rel) });
  }
  return { jobs: [...need.values()], inRepo };
}

async function planPrefix(prefix, sub, filter) {
  return (await listAll(prefix)).filter((i) => filter(i.name))
    .map((i) => ({ name: i.name, size: Number(i.size), dest: path.join(SRC_DIR, sub, i.name.slice(prefix.length)) }));
}

async function main() {
  const args = parseArgs();
  const dry = Boolean(args['dry-run'] || args.dry);
  const only = new Set(String(args.only || 'chuyen-nganh,roads,gba').split(','));
  const groups = {};
  if (only.has('chuyen-nganh')) { const p = await planChuyenNganh(); groups['chuyen-nganh'] = p.jobs; groups.chuyenNganhInRepo = p.inRepo; }
  if (only.has('roads')) groups.roads = await planPrefix('roads/v2/', 'roads-v2', (n) => n.endsWith('.json'));
  if (only.has('gba')) groups.gba = await planPrefix('gba/', 'gba', (n) => n === 'gba/buildings.pmtiles');
  const jobs = Object.entries(groups).filter(([, v]) => Array.isArray(v)).flatMap(([, v]) => v);
  const bytes = jobs.reduce((s, j) => s + j.size, 0);
  const stats = {
    files: jobs.length, bytes, mb: +(bytes / 1048576).toFixed(1),
    egressUsdApprox: +((bytes / 1073741824) * 0.12).toFixed(3), // ~0.12 USD/GB (Internet egress, bậc đầu); CDN/free tier có thể rẻ hơn
    chuyenNganhAlreadyInRepo: groups.chuyenNganhInRepo ?? null,
    downloaded: 0, skipped: 0, failed: []
  };
  if (!dry) {
    const queue = jobs.slice();
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (queue.length) {
        const j = queue.shift();
        try { (await get(j.name, j.dest, j.size)) === 'ok' ? stats.downloaded++ : stats.skipped++; } catch (e) { stats.failed.push(`${j.name}: ${e.message}`); }
      }
    }));
  }
  process.stdout.write(`${JSON.stringify(stats, null, 2)}\n`);
  if (stats.failed.length) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
