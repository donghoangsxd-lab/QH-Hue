#!/usr/bin/env node
/**
 * Bước 3: chuyển 5 GeoJSON lớn + thửa / phân lô / footprints → lệnh tippecanoe / báo cáo dry-run.
 *
 *   node scripts/maplibre-data/convert-big.mjs --dry-run
 *   node scripts/maplibre-data/convert-big.mjs --out .cache/maplibre-data/step3
 *
 * Trên Windows: chỉ inventory + ước lượng + ghi lệnh bash tương ứng.
 * Trên Linux (có tippecanoe): có thể --exec để chạy thật (không GCS).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { BIG_GEOJSON } from './lib/schema.mjs';
import {
  ROOT,
  OUT_DEFAULT,
  WARN_BYTES,
  ensureDir,
  parseArgs,
  fileSize,
  relPosix
} from './lib/paths.mjs';
import { estimatePmtilesBytes, formatBytes, warnIfOverLimit } from './lib/size-estimate.mjs';

function contentHash(file) {
  const h = crypto.createHash('sha1');
  h.update(fs.readFileSync(file));
  return h.digest('hex').slice(0, 12);
}

function tippecanoeCmd({ input, output, layer, minzoom, maxzoom, include = null }) {
  const args = [
    'tippecanoe',
    '-o', output,
    '--force',
    `--layer=${layer}`,
    `--minimum-zoom=${minzoom}`,
    `--maximum-zoom=${maxzoom}`,
    '--simplify-only-low-zooms',
    '--no-tiny-polygon-reduction-at-maximum-zoom',
    '--drop-densest-as-needed',
    '--extend-zooms-if-still-dropping',
    '--read-parallel'
  ];
  if (include?.length) {
    for (const a of include) args.push(`--include=${a}`);
  }
  args.push(input);
  return args;
}

function inventoryExtras() {
  const rows = [
    {
      key: 'cadastre',
      note: 'Thửa 2016 — pipeline hiện có scripts/cadastre-to-pmtiles.mjs (geojson-vt, z15–16, layer thuadat). MapLibre gộp giữ nguyên; tippecanoe optional.',
      existingScript: 'scripts/cadastre-to-pmtiles.mjs',
      tippecanoe: { layer: 'thuadat', minzoom: 15, maxzoom: 16 }
    },
    {
      key: 'qhct_phanlo',
      note: 'Phân lô QHCT — scripts/build-qhct-phanlo-pmtiles.mjs (z16–18).',
      existingScript: 'scripts/build-qhct-phanlo-pmtiles.mjs',
      tippecanoe: { layer: 'lots', minzoom: 16, maxzoom: 18 }
    },
    {
      key: 'gba_footprints',
      note: 'Dấu chân + chiều cao/tầng — scripts/build-gba.py (tippecanoe z13–16, layer gba, attr c). Cần bổ sung floors/height khi nguồn có.',
      existingScript: 'scripts/build-gba.py',
      tippecanoe: { layer: 'gba', minzoom: 13, maxzoom: 16, include: ['c', 'height', 'floors'] }
    }
  ];
  return rows;
}

function prepareChuyenNganhIndex(abs, outDir) {
  // index.json lớn — nếu không phải FeatureCollection, ghi meta và bỏ tile.
  const doc = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const meta = {
    topKeys: Object.keys(doc).slice(0, 30),
    isFeatureCollection: doc.type === 'FeatureCollection',
    featureCount: Array.isArray(doc.features) ? doc.features.length : null,
    schemes: Array.isArray(doc.schemes) ? doc.schemes.length : null
  };
  ensureDir(outDir);
  fs.writeFileSync(path.join(outDir, 'chuyen-nganh-index-meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
  return meta;
}

function prepareGbaAgg(abs, outDir) {
  const doc = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const meta = {
    topKeys: Object.keys(doc).slice(0, 30),
    buildings: Array.isArray(doc.buildings) ? doc.buildings.length : null,
    lots: Array.isArray(doc.lots) ? doc.lots.length : null,
    note: 'agg.json là lưới/aggregate — không tippecanoe trực tiếp; footprints dùng build-gba.py'
  };
  ensureDir(outDir);
  fs.writeFileSync(path.join(outDir, 'gba-agg-meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
  return meta;
}

async function main() {
  const args = parseArgs();
  const dry = Boolean(args['dry-run'] || args.dry);
  const doExec = Boolean(args.exec) && !dry && process.platform !== 'win32';
  const outDir = path.resolve(String(args.out || path.join(OUT_DEFAULT, 'step3')));
  ensureDir(outDir);

  const jobs = [];
  for (const row of BIG_GEOJSON) {
    const abs = path.join(ROOT, row.rel);
    const exists = fs.existsSync(abs);
    const bytes = exists ? fileSize(abs) : 0;
    const hash = exists && bytes < 80 * 1024 * 1024 ? contentHash(abs) : (exists ? 'skip-hash-large' : null);
    const estimated = estimatePmtilesBytes({
      sourceBytes: bytes,
      featureCount: 0,
      withGeometry: true,
      zoomSpan: row.maxzoom - row.minzoom
    });
    const outName = `${row.out}.${hash && hash !== 'skip-hash-large' ? hash : 'pending'}.pmtiles`;
    const outPath = path.join(outDir, outName);
    const job = {
      key: row.key,
      rel: row.rel,
      exists,
      bytes,
      pretty: formatBytes(bytes),
      hash,
      estimatedBytes: estimated,
      estimatedPretty: formatBytes(estimated),
      warn: warnIfOverLimit(estimated),
      over450: estimated > WARN_BYTES || bytes > WARN_BYTES,
      output: relPosix(outPath),
      tippecanoe: tippecanoeCmd({
        input: row.rel,
        output: relPosix(outPath),
        layer: row.layer,
        minzoom: row.minzoom,
        maxzoom: row.maxzoom
      }).join(' '),
      special: null
    };

    if (exists && row.key === 'chuyen_nganh_index') {
      job.special = prepareChuyenNganhIndex(abs, outDir);
      job.tippecanoe = null;
      job.note = 'Không tippecanoe trực tiếp index.json trừ khi có FeatureCollection geometry';
    }
    if (exists && row.key === 'gba_agg') {
      job.special = prepareGbaAgg(abs, outDir);
      job.tippecanoe = null;
      job.note = 'Dùng scripts/build-gba.py cho footprints PMTiles';
    }

    if (doExec && job.tippecanoe && exists) {
      const cmd = tippecanoeCmd({
        input: abs,
        output: outPath,
        layer: row.layer,
        minzoom: row.minzoom,
        maxzoom: row.maxzoom
      });
      const r = spawnSync(cmd[0], cmd.slice(1), { stdio: 'inherit' });
      job.execStatus = r.status;
      if (fs.existsSync(outPath)) {
        job.outputBytes = fileSize(outPath);
        if (job.outputBytes > WARN_BYTES) {
          job.splitHint = 'WARN >450MB — tách Bắc/Nam sông Hương (build-merged.sh --split-region)';
        }
      }
    }
    jobs.push(job);
  }

  const extras = inventoryExtras();
  const report = {
    generatedAt: new Date().toISOString(),
    dryRun: dry,
    exec: doExec,
    jobs,
    extras,
    linuxCommands: jobs.filter((j) => j.tippecanoe).map((j) => j.tippecanoe)
  };
  const reportPath = path.join(outDir, 'convert-big-report.json');
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({
    ok: true,
    report: relPosix(reportPath),
    jobs: jobs.map((j) => ({
      key: j.key,
      exists: j.exists,
      pretty: j.pretty,
      estimated: j.estimatedPretty,
      warn: j.warn.warn,
      tippecanoe: Boolean(j.tippecanoe)
    })),
    extras: extras.map((e) => e.key)
  }, null, 2)}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
