#!/usr/bin/env node
/**
 * Dry-run Windows: inventory + normalize attrs + validate + ước lượng size.
 * Không gọi tippecanoe / tile-join / GCS.
 *
 *   node scripts/maplibre-data/dry-run.mjs
 *   node scripts/maplibre-data/dry-run.mjs --limit 5
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ensureDir, OUT_DEFAULT, ROOT, parseArgs, fileSize, relPosix } from './lib/paths.mjs';
import { BIG_GEOJSON, GLYPH_RANGES, CACHE_CONTROL } from './lib/schema.mjs';
import { formatBytes } from './lib/size-estimate.mjs';
import { discoverPlans } from './lib/sources.mjs';

function runNode(script, args) {
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024
  });
  if (r.status !== 0) {
    process.stderr.write(r.stderr || r.stdout || '');
    throw new Error(`${path.basename(script)} exit ${r.status}`);
  }
  return r.stdout;
}

function inventoryBig() {
  return BIG_GEOJSON.map((row) => {
    const abs = path.join(ROOT, row.rel);
    const exists = fs.existsSync(abs);
    const bytes = exists ? fileSize(abs) : 0;
    return {
      key: row.key,
      rel: row.rel,
      exists,
      bytes,
      pretty: formatBytes(bytes),
      note: row.note || null,
      tippecanoe: { layer: row.layer, minzoom: row.minzoom, maxzoom: row.maxzoom }
    };
  });
}

async function main() {
  const args = parseArgs();
  const t0 = Date.now();
  ensureDir(OUT_DEFAULT);

  const discovered = discoverPlans();
  const normArgs = ['--dry-run'];
  if (args.limit) normArgs.push('--limit', String(args.limit));
  if (args.schemes) normArgs.push('--schemes', String(args.schemes));

  process.stderr.write('== normalize dry-run ==\n');
  const normOut = runNode(path.join(ROOT, 'scripts/maplibre-data/normalize.mjs'), normArgs);
  let normSummary;
  try {
    normSummary = JSON.parse(normOut);
  } catch {
    normSummary = { raw: normOut.slice(0, 500) };
  }

  const reportFile = path.join(OUT_DEFAULT, 'normalize-report.json');
  const normalizeReport = fs.existsSync(reportFile)
    ? JSON.parse(fs.readFileSync(reportFile, 'utf8'))
    : null;

  process.stderr.write('== convert-big dry-run ==\n');
  const convOut = runNode(path.join(ROOT, 'scripts/maplibre-data/convert-big.mjs'), ['--dry-run']);
  let convertSummary;
  try {
    convertSummary = JSON.parse(convOut);
  } catch {
    convertSummary = { raw: convOut.slice(0, 500) };
  }

  process.stderr.write('== glyphs dry-run ==\n');
  const glyphOut = runNode(path.join(ROOT, 'scripts/maplibre-data/build-glyphs.mjs'), ['--dry-run']);
  let glyphSummary;
  try {
    glyphSummary = JSON.parse(glyphOut);
  } catch {
    glyphSummary = { raw: glyphOut.slice(0, 500) };
  }

  process.stderr.write('== manifest dry-run ==\n');
  const manOut = runNode(path.join(ROOT, 'scripts/maplibre-data/generate-manifest.mjs'), ['--dry-run']);
  let manifestSummary;
  try {
    manifestSummary = JSON.parse(manOut);
  } catch {
    manifestSummary = { raw: manOut.slice(0, 500) };
  }

  const report = {
    generatedAt: new Date().toISOString(),
    platform: process.platform,
    node: process.version,
    elapsedMs: Date.now() - t0,
    cacheControl: CACHE_CONTROL,
    glyphRanges: GLYPH_RANGES,
    discovery: discovered.stats,
    normalize: normalizeReport
      ? {
        processedPlans: normalizeReport.processedPlans,
        validation: normalizeReport.validation,
        estimates: normalizeReport.estimates,
        openProblems: normalizeReport.openProblems,
        perPlanSample: (normalizeReport.perPlan || []).slice(0, 15)
      }
      : normSummary,
    bigGeojson: inventoryBig(),
    convert: convertSummary,
    glyphs: glyphSummary,
    manifest: manifestSummary,
    linuxNext: [
      'bash scripts/maplibre-data/build-merged.sh',
      'node scripts/maplibre-data/convert-big.mjs --out .cache/maplibre-data/step3',
      'node scripts/maplibre-data/build-glyphs.mjs --font /path/to/Roboto-Regular.ttf --out .cache/maplibre-data/glyphs',
      'node scripts/maplibre-data/generate-manifest.mjs --dir .cache/maplibre-data/out'
    ]
  };

  const outPath = path.join(OUT_DEFAULT, 'dry-run-report.json');
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({
    ok: true,
    report: relPosix(outPath),
    plans: discovered.stats.total,
    pmtilesOnly: discovered.stats.pmtilesOnly,
    features: normalizeReport?.validation?.featureCount ?? null,
    duplicates: normalizeReport?.validation?.duplicateIdCount ?? null,
    unknownCodes: normalizeReport?.validation?.unknownCodeCount ?? null,
    estimates: normalizeReport?.estimates?.map((e) => ({
      file: e.file,
      pretty: e.pretty,
      warn: e.warn
    })) ?? null
  }, null, 2)}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
