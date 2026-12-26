#!/usr/bin/env node
/**
 * Đọc PMTiles gộp → sửa loai_dat lệch layer_goc → dựng lại artifacts/maplibre-merged-out.
 * Không lọc lại pending-sliver. Không upload GCS.
 *
 *   node scripts/remap-merged-loai-dat.mjs --in .cache/maplibre-merged/qhpk_2000.<hash>.pmtiles --key qhpk_2000
 *   node scripts/remap-merged-loai-dat.mjs --in <file> --key qhpk_2000 --no-manifest
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readMergedLotFeatures } from './lib/read-merged-lots.mjs';
import { remapMergedLotFeatures } from './lib/remap-merged-loai-dat.mjs';
import { buildMergedPmtiles } from './lib/build-merged-pmtiles-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'artifacts', 'maplibre-merged-out');
const MANIFEST = path.join(ROOT, 'public', 'js', 'maplibre', 'manifestPlans.js');

const LAYERS = {
  qhc_10000: { minZoom: 10, maxZoom: 16, detailZoom: 13 },
  qhpk_2000: { minZoom: 11, maxZoom: 18, detailZoom: 14 },
  qhct_500: { minZoom: 11, maxZoom: 20, detailZoom: 16 }
};

function parseArgs(argv) {
  const a = { inFile: '', key: 'qhpk_2000', noManifest: false };
  for (let i = 0; i < argv.length; i += 1) {
    const t = argv[i];
    if (t === '--in') a.inFile = argv[++i] || '';
    else if (t.startsWith('--in=')) a.inFile = t.slice(5);
    else if (t === '--key') a.key = argv[++i] || a.key;
    else if (t.startsWith('--key=')) a.key = t.slice(6);
    else if (t === '--no-manifest') a.noManifest = true;
  }
  return a;
}

function sha1File(p) {
  return crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex').slice(0, 12);
}

function updateManifest(key, hash) {
  let src = fs.readFileSync(MANIFEST, 'utf8');
  const re = new RegExp(`(${key}:\\s*'maplibre\\/${key}\\.)[a-f0-9]{12}(\\.pmtiles')`);
  if (!re.test(src)) throw new Error(`Không tìm thấy ${key} trong manifestPlans.js`);
  src = src.replace(re, `$1${hash}$2`);
  fs.writeFileSync(MANIFEST, src);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.inFile) throw new Error('Thiếu --in <pmtiles>');
  const opts = LAYERS[args.key];
  if (!opts) throw new Error(`Unknown layer ${args.key}`);
  const inFile = path.resolve(args.inFile);
  if (!fs.existsSync(inFile)) throw new Error(`Không thấy ${inFile}`);

  fs.mkdirSync(OUT, { recursive: true });
  console.log('decode', inFile);
  const pack = await readMergedLotFeatures(inFile, { layerName: 'lots' });
  console.log(`unique=${pack.unique} hits=${pack.featureHits} tiles=${pack.tiles}`);

  const remapped = remapMergedLotFeatures(pack.features);
  console.log(`remap changed=${remapped.changed}`);
  for (const g of remapped.groups.sort((a, b) => b.n - a.n)) {
    console.log(`  ${g.n} ${g.k}`);
  }

  const outTmp = path.join(OUT, `${args.key}.tmp.pmtiles`);
  const built = buildMergedPmtiles(remapped.features, {
    layerName: 'lots',
    minZoom: opts.minZoom,
    maxZoom: opts.maxZoom,
    detailZoom: opts.detailZoom,
    name: args.key,
    description: `MapLibre ${args.key} — remap loai_dat from layer_goc ${new Date().toISOString().slice(0, 10)}`,
    outPath: outTmp
  });
  const hash = sha1File(outTmp);
  const outFinal = path.join(OUT, `${args.key}.${hash}.pmtiles`);
  if (fs.existsSync(outFinal)) fs.rmSync(outFinal, { force: true });
  fs.renameSync(outTmp, outFinal);

  if (!args.noManifest) updateManifest(args.key, hash);

  const report = {
    key: args.key,
    hashIn: path.basename(inFile),
    hashOut: hash,
    features: built.features,
    changed: remapped.changed,
    groups: remapped.groups,
    outPath: outFinal,
    outBytes: built.bytes,
    gcsObject: `maplibre/${args.key}.${hash}.pmtiles`
  };
  fs.writeFileSync(path.join(OUT, 'REMAP-LOAI-DAT.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
