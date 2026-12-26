#!/usr/bin/env node
/**
 * Tải lớp gộp MapLibre từ GCS → lọc lô pending vụn → dựng lại PMTiles cục bộ
 * (geojson-vt, không tippecanoe) → ghi artifacts/maplibre-merged-out/<key>.<sha1-12>.pmtiles
 * → cập nhật KNOWN_GCS_MERGED trong public/js/maplibre/manifestPlans.js.
 * KHÔNG upload GCS.
 *
 * Usage:
 *   node scripts/filter-maplibre-merged-pmtiles.mjs
 *   node scripts/filter-maplibre-merged-pmtiles.mjs --only=qhpk_2000
 *   node scripts/filter-maplibre-merged-pmtiles.mjs --skip-download
 *   node scripts/filter-maplibre-merged-pmtiles.mjs --no-manifest
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readMergedLotFeatures } from './lib/read-merged-lots.mjs';
import { filterPendingSlivers } from './lib/pending-sliver-filter.mjs';
import { remapMergedLotFeatures } from './lib/remap-merged-loai-dat.mjs';
import { buildMergedPmtiles } from './lib/build-merged-pmtiles-core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CACHE = path.join(ROOT, '.cache', 'maplibre-merged');
const OUT = path.join(ROOT, 'artifacts', 'maplibre-merged-out');
const MANIFEST = path.join(ROOT, 'public', 'js', 'maplibre', 'manifestPlans.js');
const GCS_BASE = 'https://storage.googleapis.com/hue-infra-data-us/maplibre';
const LAYER = 'lots';

const LAYERS = {
  qhc_10000: { minZoom: 10, maxZoom: 16, detailZoom: 13 },
  // Header GCS: z11–18.
  qhpk_2000: { minZoom: 11, maxZoom: 18, detailZoom: 14 },
  // CB-136: z11–20 — overview toàn TP thấy màu lô; trước z14 chỉ còn ranh.
  qhct_500: { minZoom: 11, maxZoom: 20, detailZoom: 16 }
};

function parseArgs(argv) {
  const a = { only: null, skipDownload: false, noManifest: false, keepCache: true, hashIn: {} };
  for (const t of argv) {
    if (t.startsWith('--only=')) a.only = t.slice(7).trim();
    else if (t === '--skip-download') a.skipDownload = true;
    else if (t === '--no-manifest') a.noManifest = true;
    else if (t === '--purge-cache') a.keepCache = false;
    else if (t.startsWith('--hash-in=')) {
      // --hash-in=qhc_10000:2c1f5f71f242
      const body = t.slice('--hash-in='.length);
      const i = body.indexOf(':');
      if (i > 0) a.hashIn[body.slice(0, i)] = body.slice(i + 1);
    }
  }
  return a;
}

function sha1File(p) {
  const h = crypto.createHash('sha1');
  h.update(fs.readFileSync(p));
  return h.digest('hex');
}

function toParcel(f) {
  const p = f.properties || {};
  return {
    id: p.id || '',
    layer: p.layer_goc || p.loai_dat || '',
    name: p.ten_lo || p.loai_dat_label || '',
    area: p.dien_tich_m2,
    dien_tich_m2: p.dien_tich_m2,
    loai_dat_known: p.loai_dat_known,
    geometry: f.geometry,
    _src: f
  };
}

async function download(url, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.part`;
  process.stdout.write(`  GET ${url}\n`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, dest);
  return buf.length;
}

function updateManifest(key, hash) {
  let src = fs.readFileSync(MANIFEST, 'utf8');
  const re = new RegExp(`(${key}:\\s*'maplibre\\/${key}\\.)[a-f0-9]{12}(\\.pmtiles')`);
  if (!re.test(src)) throw new Error(`Không tìm thấy ${key} trong manifestPlans.js`);
  src = src.replace(re, `$1${hash}$2`);
  fs.writeFileSync(MANIFEST, src);
}

function readCurrentHashes() {
  const src = fs.readFileSync(MANIFEST, 'utf8');
  const out = {};
  for (const key of Object.keys(LAYERS)) {
    const m = src.match(new RegExp(`${key}:\\s*'maplibre\\/${key}\\.([a-f0-9]{12})\\.pmtiles'`));
    if (!m) throw new Error(`Thiếu hash ${key} trong manifestPlans.js`);
    out[key] = m[1];
  }
  return out;
}

async function processLayer(key, opts, args) {
  const t0 = Date.now();
  const cachePath = path.join(CACHE, `${key}.${opts.hashIn}.pmtiles`);
  const gcsUrl = `${GCS_BASE}/${key}.${opts.hashIn}.pmtiles`;

  if (!args.skipDownload || !fs.existsSync(cachePath)) {
    const bytes = await download(gcsUrl, cachePath);
    console.log(`  cached ${(bytes / 1e6).toFixed(1)} MB → ${cachePath}`);
  } else {
    console.log(`  reuse cache ${cachePath} (${(fs.statSync(cachePath).size / 1e6).toFixed(1)} MB)`);
  }

  console.log('  decode features…');
  const pack = await readMergedLotFeatures(cachePath, { layerName: LAYER });
  console.log(`  unique=${pack.unique} hits=${pack.featureHits} tiles=${pack.tiles} z=${pack.header.minZoom}-${pack.header.maxZoom}`);

  const remapped = remapMergedLotFeatures(pack.features);
  console.log(`  remap loai_dat changed=${remapped.changed}`);
  const parcels = remapped.features.map(toParcel);
  const { parcels: kept, stats } = filterPendingSlivers(parcels);
  console.log(`  filter keep=${kept.length} drop=${stats.dropped}`, JSON.stringify(stats));

  const keptFeatures = kept.map((p) => p._src);
  const outTmp = path.join(OUT, `${key}.tmp.pmtiles`);
  console.log('  rebuild pmtiles…');
  const built = buildMergedPmtiles(keptFeatures, {
    layerName: LAYER,
    minZoom: opts.minZoom,
    maxZoom: opts.maxZoom,
    detailZoom: opts.detailZoom,
    name: key,
    description: `MapLibre ${key} — pending sliver filtered ${new Date().toISOString().slice(0, 10)}`,
    outPath: outTmp
  });
  const hash = sha1File(outTmp).slice(0, 12);
  const outFinal = path.join(OUT, `${key}.${hash}.pmtiles`);
  if (fs.existsSync(outFinal)) fs.rmSync(outFinal, { force: true });
  fs.renameSync(outTmp, outFinal);

  if (!args.keepCache) fs.rmSync(cachePath, { force: true });

  return {
    key,
    hashIn: opts.hashIn,
    hashOut: hash,
    inBytes: fs.existsSync(cachePath) ? fs.statSync(cachePath).size : null,
    outBytes: built.bytes,
    outPath: outFinal,
    featuresIn: pack.unique,
    featuresOut: built.features,
    dropped: stats.dropped,
    filterStats: stats,
    tiles: built.tiles,
    ms: Date.now() - t0,
    gcsObject: `maplibre/${key}.${hash}.pmtiles`,
    uploadCmd: `gsutil -h "Cache-Control:public,max-age=31536000,immutable" cp "${outFinal}" "gs://hue-infra-data-us/maplibre/${key}.${hash}.pmtiles"`
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(CACHE, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });
  const hashes = { ...readCurrentHashes(), ...args.hashIn };
  const keys = args.only ? [args.only] : Object.keys(LAYERS);
  for (const k of keys) {
    if (!LAYERS[k]) throw new Error(`Unknown layer ${k}`);
  }

  const results = [];
  for (const key of keys) {
    console.log(`\n=== ${key} (GCS hash ${hashes[key]}) ===`);
    const r = await processLayer(key, { ...LAYERS[key], hashIn: hashes[key] }, args);
    results.push(r);
    if (!args.noManifest) {
      updateManifest(key, r.hashOut);
      console.log(`  manifestPlans.js ${key} → ${r.hashOut}`);
    }
    console.log(`  OUT ${r.outPath} (${(r.outBytes / 1e6).toFixed(1)} MB) drop=${r.dropped} ${r.ms}ms`);
  }

  const reportPath = path.join(OUT, 'UPLOAD-REPORT.json');
  const report = {
    generatedAt: new Date().toISOString(),
    note: 'PR cập nhật manifestPlans.js. File PMTiles gộp >25MiB — KHÔNG commit vào Worker; upload GCS thủ công.',
    results,
    uploadAll: results.map((r) => r.uploadCmd)
  };
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nReport → ${reportPath}`);
  console.log('Upload đề xuất:');
  results.forEach((r) => console.log(`  ${r.uploadCmd}`));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
