#!/usr/bin/env node
/**
 * Sinh data-manifest MapLibre (mở rộng format hiện có) — chỉ local.
 *
 *   node scripts/maplibre-data/generate-manifest.mjs --dry-run
 *   node scripts/maplibre-data/generate-manifest.mjs --dir .cache/maplibre-data/out --out .cache/maplibre-data/data-manifest.maplibre.json
 *
 * Không ghi đè public/data/data-manifest.json hay public/js/dataManifest.js
 * (agent app sóng này sở hữu; script này chỉ artifact pipeline).
 *
 * Cache-Control đề xuất (ghi trong doc + trường manifest):
 *   - data-manifest.json: no-cache, max-age=60
 *   - *.pmtiles versioned: public, max-age=31536000, immutable
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CACHE_CONTROL } from './lib/schema.mjs';
import {
  DATA,
  OUT_DEFAULT,
  ROOT,
  ensureDir,
  parseArgs,
  relPosix,
  fileSize
} from './lib/paths.mjs';
import { formatBytes, warnIfOverLimit } from './lib/size-estimate.mjs';

const HASH_LEN = 12;
const CHUNK = 1024 * 1024;

function normalizeNewlines(buf) {
  const src = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const out = Buffer.allocUnsafe(src.length);
  let j = 0;
  for (let i = 0; i < src.length; i += 1) {
    const b = src[i];
    if (b === 0x0d) {
      if (i + 1 < src.length && src[i + 1] === 0x0a) i += 1;
      out[j++] = 0x0a;
    } else out[j++] = b;
  }
  return out.subarray(0, j);
}

function hashFile(abs) {
  if (/\.(json|geojson|csv|txt)$/i.test(abs)) {
    return crypto.createHash('sha1').update(normalizeNewlines(fs.readFileSync(abs))).digest('hex').slice(0, HASH_LEN);
  }
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    const stream = fs.createReadStream(abs, { highWaterMark: CHUNK });
    stream.on('data', (c) => h.update(c));
    stream.on('error', reject);
    stream.on('end', () => resolve(h.digest('hex').slice(0, HASH_LEN)));
  });
}

function walk(dir, pred, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const abs = path.join(dir, name);
    const st = fs.statSync(abs);
    if (st.isDirectory()) walk(abs, pred, out);
    else if (pred(name, abs)) out.push(abs);
  }
  return out;
}

async function main() {
  const args = parseArgs();
  const dry = Boolean(args['dry-run'] || args.dry);
  const scanDir = path.resolve(String(args.dir || path.join(OUT_DEFAULT, 'out')));
  const outFile = path.resolve(String(args.out || path.join(OUT_DEFAULT, 'data-manifest.maplibre.json')));

  // Đọc manifest hiện có để extend
  const existingPath = path.join(DATA, 'data-manifest.json');
  const existing = fs.existsSync(existingPath)
    ? JSON.parse(fs.readFileSync(existingPath, 'utf8'))
    : { files: {} };

  // Không liệt kê chính manifest (bản chạy trước) trong files{}
  const files = walk(scanDir, (name) => /\.pmtiles$/i.test(name));
  // Dry-run: nếu chưa có out, liệt kê mục tiêu gộp
  const planned = [
    'maplibre/qhc_10000.<hash>.pmtiles',
    'maplibre/qhpk_2000.<hash>.pmtiles',
    'maplibre/qhct_500.<hash>.pmtiles',
    'maplibre/ranh_do_an.<hash>.pmtiles',
    'maplibre/qh756_sdd.<hash>.pmtiles',
    'maplibre/qhc2045_sdd.<hash>.pmtiles',
    'maplibre/qhc2045_dinhhuong.<hash>.pmtiles',
    'glyphs/Roboto Regular/0-255.pbf',
    'glyphs/Roboto Regular/256-511.pbf',
    'glyphs/Roboto Regular/7680-7935.pbf'
  ];

  const filesMap = {};
  const sizes = {};
  const warnings = [];
  for (const abs of files) {
    const key = relPosix(abs, scanDir).replace(/^\\/, '');
    filesMap[key] = await hashFile(abs);
    const bytes = fileSize(abs);
    sizes[key] = bytes;
    const w = warnIfOverLimit(bytes);
    if (w.warn) warnings.push({ key, bytes, pretty: formatBytes(bytes), message: w.message });
  }

  const doc = {
    algo: 'sha1',
    hexLen: HASH_LEN,
    note: 'MapLibre pipeline local manifest. Extend files{} của public/data/data-manifest.json; không thay Leaflet assets.',
    generatedAt: new Date().toISOString(),
    cacheControl: CACHE_CONTROL,
    baseManifestCount: existing.count || Object.keys(existing.files || {}).length,
    count: Object.keys(filesMap).length,
    files: filesMap,
    sizes,
    warnings,
    plannedKeys: planned,
    versionedUrlExample: '/data/maplibre/qhc_10000.abc123def456.pmtiles?v=abc123def456'
  };

  if (!dry) {
    ensureDir(path.dirname(outFile));
    fs.writeFileSync(outFile, `${JSON.stringify(doc, null, 2)}\n`);
  } else {
    ensureDir(OUT_DEFAULT);
    fs.writeFileSync(path.join(OUT_DEFAULT, 'data-manifest.maplibre.dry.json'), `${JSON.stringify(doc, null, 2)}\n`);
  }

  process.stdout.write(`${JSON.stringify({
    ok: true,
    dryRun: dry,
    out: dry ? relPosix(path.join(OUT_DEFAULT, 'data-manifest.maplibre.dry.json')) : relPosix(outFile),
    scanned: files.length,
    planned: planned.length,
    cacheControl: CACHE_CONTROL,
    warnings: warnings.length,
    baseManifest: relPosix(existingPath)
  }, null, 2)}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
