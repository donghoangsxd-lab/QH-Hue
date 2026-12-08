#!/usr/bin/env node
/**
 * Sinh data-manifest MapLibre (mở rộng format hiện có) — chỉ local.
 *
 *   node scripts/maplibre-data/generate-manifest.mjs --dry-run
 *   node scripts/maplibre-data/generate-manifest.mjs --dir .cache/maplibre-data/out --out .cache/maplibre-data/data-manifest.maplibre.json
 *   --dir nhận nhiều thư mục, ngăn dấu phẩy: --dir /x/merged,/x/step3,/x/layers (khóa files{} = maplibre/<tên file>)
 * Thêm khối layers{}: tên logic → { key, hash, bytes, minzoom, maxzoom, sourceLayers, promoteId } đọc từ header/metadata PMTiles,
 * và external{}: PMTiles đã có trên GCS (thửa 2016, GBA cũ).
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
import zlib from 'node:zlib';
import { CACHE_CONTROL, MERGED_NAMES, BIG_GEOJSON, LAYER_NAMES, EXTERNAL_PMTILES } from './lib/schema.mjs';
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

/** Header 127 byte + metadata JSON của PMTiles v3 → zoom, bbox, source-layer. Không đọc dữ liệu tile. */
function readPmtilesInfo(abs) {
  const fd = fs.openSync(abs, 'r');
  try {
    const h = Buffer.alloc(127);
    fs.readSync(fd, h, 0, 127, 0);
    if (h.toString('latin1', 0, 7) !== 'PMTiles') return {};
    const mOff = Number(h.readBigUInt64LE(24)); const mLen = Number(h.readBigUInt64LE(32));
    const comp = h[97];
    let meta = {};
    if (mLen) {
      let buf = Buffer.alloc(mLen);
      fs.readSync(fd, buf, 0, mLen, mOff);
      if (comp === 2) buf = zlib.gunzipSync(buf);
      meta = JSON.parse(buf.toString('utf8'));
    }
    const e7 = (o) => h.readInt32LE(o) / 1e7;
    return {
      minzoom: h[100], maxzoom: h[101],
      bbox: [e7(102), e7(106), e7(110), e7(114)].map((v) => +v.toFixed(5)),
      sourceLayers: (meta.vector_layers || []).map((l) => l.id)
    };
  } finally { fs.closeSync(fd); }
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
  const scanDirs = String(args.dir || path.join(OUT_DEFAULT, 'out')).split(',').map((d) => path.resolve(d));
  const outFile = path.resolve(String(args.out || path.join(OUT_DEFAULT, 'data-manifest.maplibre.json')));

  // Đọc manifest hiện có để extend
  const existingPath = path.join(DATA, 'data-manifest.json');
  const existing = fs.existsSync(existingPath)
    ? JSON.parse(fs.readFileSync(existingPath, 'utf8'))
    : { files: {} };

  // Không liệt kê chính manifest (bản chạy trước) trong files{}
  const files = scanDirs.flatMap((d) => walk(d, (name) => /\.pmtiles$/i.test(name)));
  // Dry-run: nếu chưa có out, liệt kê mục tiêu gộp
  const planned = [
    ...[...MERGED_NAMES, ...BIG_GEOJSON.filter((b) => !/index|agg/.test(b.key)).map((b) => b.out), ...LAYER_NAMES].map((n) => `maplibre/${n}.<hash>.pmtiles`),
    'glyphs/Roboto Regular/0-255.pbf',
    'glyphs/Roboto Regular/256-511.pbf',
    'glyphs/Roboto Regular/7680-7935.pbf'
  ];

  const filesMap = {};
  const layers = {};
  const sizes = {};
  const warnings = [];
  for (const abs of files) {
    const key = `maplibre/${path.basename(abs)}`;
    filesMap[key] = await hashFile(abs);
    const info = readPmtilesInfo(abs);
    const logical = path.basename(abs).replace(/\.[0-9a-f]{12}\.pmtiles$/, '');
    layers[logical] = { key, hash: filesMap[key], bytes: fileSize(abs), ...info, promoteId: 'id' };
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
    layers,
    external: Object.fromEntries(EXTERNAL_PMTILES.map(({ name, ...rest }) => [name, rest])),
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
    layers: Object.keys(layers).length,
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
