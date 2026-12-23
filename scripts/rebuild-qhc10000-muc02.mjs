#!/usr/bin/env node
/**
 * Rebuild PMTiles gộp qhc_10000 từ đồ án qhc10-tiles local,
 * chuẩn hóa loai_dat → TT16 Mục 02 (C-*) theo cấp — không theo slug từng đồ án.
 * Windows: geojson-vt (không cần tippecanoe).
 *
 *   node scripts/rebuild-qhc10000-muc02.mjs
 *   node scripts/rebuild-qhc10000-muc02.mjs --no-manifest
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { discoverPlans } from './maplibre-data/lib/sources.mjs';
import { readPmtilesAttrs } from './maplibre-data/lib/read-pmtiles.mjs';
import { normalizeFeature } from './maplibre-data/lib/normalize-feature.mjs';
import { validateFeatures } from './maplibre-data/lib/validate.mjs';
import { filterPendingSlivers } from './lib/pending-sliver-filter.mjs';
import { buildMergedPmtiles } from './lib/build-merged-pmtiles-core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'artifacts', 'maplibre-merged-out');
const MANIFEST = path.join(ROOT, 'public', 'js', 'maplibre', 'manifestPlans.js');
const DATA_MANIFEST_JS = path.join(ROOT, 'public', 'js', 'dataManifest.js');

const QHC = { minZoom: 10, maxZoom: 16, detailZoom: 13 };

function parseArgs(argv) {
  const a = { noManifest: false };
  for (const t of argv) {
    if (t === '--no-manifest') a.noManifest = true;
  }
  return a;
}

function sha1File(p) {
  return crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex').slice(0, 12);
}

function updateManifestPlans(hash) {
  let src = fs.readFileSync(MANIFEST, 'utf8');
  const re = /(qhc_10000:\s*'maplibre\/qhc_10000\.)[a-f0-9]{12}(\.pmtiles')/;
  if (!re.test(src)) throw new Error('Không thấy qhc_10000 trong manifestPlans.js');
  src = src.replace(re, `$1${hash}$2`);
  fs.writeFileSync(MANIFEST, src);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { plans } = discoverPlans();
  const qhcPlans = plans.filter((p) => p.cap === 'qhc' && p.pmtiles?.path);
  if (qhcPlans.length < 19) {
    console.warn(`Cảnh báo: chỉ ${qhcPlans.length} đồ án QHC có PMTiles (kỳ vọng ≥19)`);
  }

  const features = [];
  const perSlug = [];
  for (let i = 0; i < qhcPlans.length; i += 1) {
    const plan = qhcPlans[i];
    process.stderr.write(`[${i + 1}/${qhcPlans.length}] ${plan.slug}\n`);
    const decoded = await readPmtilesAttrs(plan.pmtiles.path, {
      layerName: 'lots',
      withGeometry: true
    });
    const rawFeatures = [];
    for (const raw of decoded.features) {
      rawFeatures.push(normalizeFeature(raw, plan, { biThayThe: false }));
    }
    const parcels = rawFeatures.map((f) => ({
      ...f.properties,
      layer: f.properties?.layer_goc || f.properties?.loai_dat || '',
      name: f.properties?.ten_lo || '',
      area: f.properties?.dien_tich_m2,
      geometry: f.geometry,
      _feat: f
    }));
    const filtered = filterPendingSlivers(parcels);
    const kept = filtered.parcels.map((p) => p._feat);
    const validation = validateFeatures(kept);
    perSlug.push({
      slug: plan.slug,
      in: decoded.features.length,
      keep: kept.length,
      drop: filtered.stats.dropped,
      muc04: validation.qhcMuc04LeakCount || 0,
      unknown: validation.unknownCodeCount
    });
    features.push(...kept);
  }

  const validation = validateFeatures(features);
  if (validation.qhcMuc04LeakCount > 0) {
    console.error('FAIL muc04 leak', validation.qhcMuc04Leak);
    process.exit(1);
  }

  fs.mkdirSync(OUT, { recursive: true });
  const tmp = path.join(OUT, 'qhc_10000.tmp.pmtiles');
  console.log(`build ${features.length} features → PMTiles…`);
  const built = buildMergedPmtiles(features, {
    layerName: 'lots',
    ...QHC,
    name: 'qhc_10000',
    description: `MapLibre qhc_10000 — TT16 Mục 02 C-* ${new Date().toISOString().slice(0, 10)}`,
    outPath: tmp
  });
  const hash = sha1File(tmp);
  const outFinal = path.join(OUT, `qhc_10000.${hash}.pmtiles`);
  if (fs.existsSync(outFinal)) fs.rmSync(outFinal, { force: true });
  fs.renameSync(tmp, outFinal);

  if (!args.noManifest) {
    updateManifestPlans(hash);
    let dm = fs.readFileSync(DATA_MANIFEST_JS, 'utf8');
    dm = dm.replace(
      /("maplibre\/qhc_10000\.)[a-f0-9]{12}(\.pmtiles":\s*")[a-f0-9]{12}(")/,
      `$1${hash}$2${hash}$3`
    );
    fs.writeFileSync(DATA_MANIFEST_JS, dm);
  }

  const report = {
    generatedAt: new Date().toISOString(),
    schemes: qhcPlans.length,
    features: built.features,
    tiles: built.tiles,
    bytes: built.bytes,
    hash,
    outPath: outFinal,
    gcsObject: `maplibre/qhc_10000.${hash}.pmtiles`,
    uploadCmd: `gsutil -h "Cache-Control:public,max-age=31536000,immutable" cp "${outFinal}" "gs://hue-infra-data-us/maplibre/qhc_10000.${hash}.pmtiles"`,
    validation: {
      qhcMuc04LeakCount: validation.qhcMuc04LeakCount,
      unknownCodeCount: validation.unknownCodeCount,
      unknownCodes: validation.unknownCodes?.slice(0, 15)
    },
    perSlug
  };
  fs.writeFileSync(path.join(OUT, 'QHC10000-MUC02-REPORT.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({
    ok: true,
    hash,
    features: built.features,
    schemes: qhcPlans.length,
    outPath: outFinal,
    uploadCmd: report.uploadCmd
  }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
