#!/usr/bin/env node
/**
 * Chuẩn hóa lô quy hoạch → schema MapLibre §5.
 *
 *   node scripts/maplibre-data/normalize.mjs --dry-run
 *   node scripts/maplibre-data/normalize.mjs --out .cache/maplibre-data/normalized
 *   node scripts/maplibre-data/normalize.mjs --schemes slug-a,slug-b --write-geojson
 *
 * Nguồn: GeoJSON/su-dung-dat.json nếu có; không thì decode PMTiles (attrs; geometry tùy --geom).
 * Không ghi GCS. Không sửa script gisHue gốc.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, OUT_DEFAULT, parseArgs, relPosix } from './lib/paths.mjs';
import { discoverPlans, loadOverlaps, loadSupersedeReport } from './lib/sources.mjs';
import { readPlanSource } from './lib/read-geojson.mjs';
import { readPmtilesAttrs } from './lib/read-pmtiles.mjs';
import { normalizeFeature } from './lib/normalize-feature.mjs';
import { validateFeatures, mergeValidation } from './lib/validate.mjs';
import { estimatePmtilesBytes, formatBytes, warnIfOverLimit } from './lib/size-estimate.mjs';
import { TIPPECANOE } from './lib/schema.mjs';
import { masksByLoser, clipParcelAgainstMasks, MIN_KEEP_M2 } from '../../public/js/qhpkSupersedeClip.js';
import { difference } from '@turf/difference';
import { featureCollection } from '@turf/helpers';
import { geometryAreaM2 } from './lib/normalize-feature.mjs';
import { filterPendingSlivers } from '../lib/pending-sliver-filter.mjs';

const MASKS_BY_LOSER = masksByLoser(loadOverlaps().pairs || []);

function supersededSlugSet() {
  const overlaps = loadOverlaps();
  const older = new Set();
  for (const pair of overlaps.pairs || []) {
    const loser = pair.loser || pair.older || pair.superseded;
    if (loser && typeof loser === 'object' && loser.slug) older.add(String(loser.slug));
    else if (typeof loser === 'string') older.add(loser);
  }
  const clip = loadSupersedeReport();
  for (const row of clip?.rows || []) {
    if (row?.scheme) older.add(String(row.scheme));
  }
  return older;
}

async function loadRawFeatures(plan, { withGeometry }) {
  if (plan.geojson) {
    const src = readPlanSource(plan.geojson.path);
    return { kind: 'geojson', raw: src.features, sourceBytes: plan.geojson.bytes };
  }
  if (plan.pmtiles) {
    const decoded = await readPmtilesAttrs(plan.pmtiles.path, {
      layerName: 'lots',
      withGeometry
    });
    return {
      kind: 'pmtiles',
      raw: decoded.features,
      sourceBytes: plan.pmtiles.bytes,
      decode: {
        tiles: decoded.tiles,
        featureHits: decoded.featureHits,
        unique: decoded.unique,
        propKeys: decoded.propKeys,
        header: decoded.header
      }
    };
  }
  return { kind: 'missing', raw: [], sourceBytes: 0 };
}

async function normalizePlan(plan, opts) {
  const older = opts.olderSlugs;
  const loaded = await loadRawFeatures(plan, { withGeometry: opts.withGeometry });
  const features = [];
  const masks = loaded.kind === 'geojson' ? (MASKS_BY_LOSER.get(plan.slug) || []) : [];
  for (const raw of loaded.raw) {
    if (!masks.length || !raw.geometry) {
      features.push(normalizeFeature(raw, plan, { biThayThe: false }));
      continue;
    }
    // LOCAL PATCH: bi_thay_the theo hình học (cùng logic clip-qhpk-superseded-lots.mjs),
    // GIỮ geometry gốc: phần còn hiệu lực = id gốc (false), phần bị thay thế = id + '~bt' (true).
    const hit = clipParcelAgainstMasks(raw.geometry, masks, { minKeepM2: MIN_KEEP_M2 });
    if (hit.status === 'keep') {
      features.push(normalizeFeature(raw, plan, { biThayThe: false }));
    } else if (hit.status === 'drop') {
      features.push(normalizeFeature(raw, plan, { biThayThe: true }));
    } else {
      // clip: tách đôi
      const keepRaw = { ...raw, geometry: hit.geometry, area_m2: null };
      features.push(normalizeFeature(keepRaw, plan, { biThayThe: false }));
      let rest = null;
      try {
        const d = difference(featureCollection([
          { type: 'Feature', properties: {}, geometry: raw.geometry },
          { type: 'Feature', properties: {}, geometry: hit.geometry }
        ]));
        rest = d && d.geometry;
      } catch { rest = null; }
      if (rest && (geometryAreaM2(rest) || 0) >= 1) {
        const restRaw = { ...raw, rawId: `${raw.rawId}~bt`, geometry: rest, area_m2: null };
        features.push(normalizeFeature(restRaw, plan, { biThayThe: true }));
      }
    }
  }
  // Lọc lô pending vụn (<10 m² / không diện tích) trước khi ghi ndjson / tippecanoe.
  const parcels = features.map((f) => ({
    ...f.properties,
    layer: f.properties?.layer_goc || f.properties?.loai_dat || '',
    name: f.properties?.ten_lo || '',
    area: f.properties?.dien_tich_m2,
    geometry: f.geometry,
    _feat: f
  }));
  const filtered = filterPendingSlivers(parcels);
  const keptFeatures = filtered.parcels.map((p) => p._feat);
  const validation = validateFeatures(keptFeatures);
  return {
    plan: {
      slug: plan.slug,
      name: plan.name,
      cap: plan.cap,
      sourceKind: plan.sourceKind,
      sourceRel: plan.geojson?.rel || plan.pmtiles?.rel || null,
      sourceBytes: loaded.sourceBytes,
      decision: plan.decision,
      decisionDate: plan.decisionDate
    },
    decode: loaded.decode || null,
    features: keptFeatures,
    pendingSliverFilter: filtered.stats,
    validation,
    estimatedMergedShare: estimatePmtilesBytes({
      sourceBytes: loaded.sourceBytes,
      featureCount: features.length,
      withGeometry: opts.withGeometry,
      zoomSpan: (TIPPECANOE[`${plan.cap === 'qhct' ? 'qhct_500' : plan.cap === 'qhpk' ? 'qhpk_2000' : 'qhc_10000'}`]?.maxzoom || 16)
        - (TIPPECANOE[`${plan.cap === 'qhct' ? 'qhct_500' : plan.cap === 'qhpk' ? 'qhpk_2000' : 'qhc_10000'}`]?.minzoom || 10)
    })
  };
}

function writeNdjson(outDir, cap, features, { dropGeom }) {
  ensureDir(outDir);
  const file = path.join(outDir, `${cap}.ndjson`);
  const fd = fs.openSync(file, 'w');
  try {
    for (const f of features) {
      const row = dropGeom ? { type: 'Feature', properties: f.properties, geometry: null } : f;
      fs.writeSync(fd, `${JSON.stringify(row)}\n`);
    }
  } finally {
    fs.closeSync(fd);
  }
  return file;
}

async function main() {
  const args = parseArgs();
  const dry = Boolean(args['dry-run'] || args.dry);
  const withGeometry = Boolean(args.geom || args.geometry) && !dry;
  // dry-run: không ghi geometry nặng; vẫn decode attrs từ PMTiles
  const writeOut = Boolean(args.out) || Boolean(args['write-geojson']);
  const outDir = path.resolve(String(args.out || path.join(OUT_DEFAULT, 'normalized')));
  const only = args.schemes
    ? new Set(String(args.schemes).split(',').map((s) => s.trim()).filter(Boolean))
    : null;
  const limit = args.limit ? Number(args.limit) : null;

  const discovered = discoverPlans();
  let plans = discovered.plans;
  if (only) plans = plans.filter((p) => only.has(p.slug));
  if (limit) plans = plans.slice(0, limit);

  const olderSlugs = supersededSlugSet();
  const perPlan = [];
  const featureCountByCap = { qhc: 0, qhpk: 0, qhct: 0, other: 0 };
  const mergedForWrite = args['write-merged-ndjson'] && writeOut && !dry
    ? { qhc: [], qhpk: [], qhct: [] }
    : null;
  let validation = {
    featureCount: 0,
    uniqueIds: 0,
    emptyIdCount: 0,
    duplicateIdCount: 0,
    duplicates: [],
    missingRequiredCount: 0,
    missingRequiredSample: [],
    missingSoftCount: 0,
    missingSoftSample: [],
    unknownCodeCount: 0,
    unknownCodes: [],
    biThayTheCount: 0,
    qhcMuc04LeakCount: 0,
    qhcMuc04Leak: []
  };

  const t0 = Date.now();
  for (let i = 0; i < plans.length; i += 1) {
    const plan = plans[i];
    process.stderr.write(`[${i + 1}/${plans.length}] ${plan.slug} (${plan.sourceKind})\n`);
    const row = await normalizePlan(plan, { withGeometry: withGeometry || (!dry && writeOut), olderSlugs });
    perPlan.push({
      ...row.plan,
      featureCount: row.features.length,
      validation: row.validation,
      decode: row.decode,
      estimatedBytes: row.estimatedMergedShare
    });
    validation = mergeValidation(validation, row.validation);
    const bucket = featureCountByCap[plan.cap] != null ? plan.cap : 'other';
    featureCountByCap[bucket] += row.features.length;

    if (mergedForWrite && mergedForWrite[plan.cap]) {
      mergedForWrite[plan.cap].push(...row.features);
    }

    if (writeOut && !dry) {
      const dir = path.join(outDir, plan.cap, plan.slug);
      ensureDir(dir);
      const fc = {
        type: 'FeatureCollection',
        name: plan.slug,
        features: row.features.map((f) => (
          args['attrs-only'] ? { ...f, geometry: null } : f
        ))
      };
      fs.writeFileSync(path.join(dir, 'lots.geojson'), JSON.stringify(fc));
    }
  }

  // Ước lượng dựa trên tổng byte nguồn (proxy tốt khi thiếu GeoJSON đầy đủ)
  const srcSum = (cap) => perPlan.filter((p) => p.cap === cap).reduce((s, p) => s + (p.sourceBytes || 0), 0);
  const estimates = {
    qhc_10000: Math.round(srcSum('qhc') * 0.95),
    qhpk_2000: Math.round(srcSum('qhpk') * 0.95),
    qhct_500: Math.round(srcSum('qhct') * 0.95),
    ranh_do_an: Math.round((srcSum('qhc') + srcSum('qhpk') + srcSum('qhct')) * 0.02)
  };

  const warnings = Object.entries(estimates).map(([k, bytes]) => ({
    file: k,
    bytes,
    pretty: formatBytes(bytes),
    ...warnIfOverLimit(bytes)
  }));

  if (mergedForWrite) {
    writeNdjson(outDir, 'qhc_10000', mergedForWrite.qhc, { dropGeom: Boolean(args['attrs-only']) });
    writeNdjson(outDir, 'qhpk_2000', mergedForWrite.qhpk, { dropGeom: Boolean(args['attrs-only']) });
    writeNdjson(outDir, 'qhct_500', mergedForWrite.qhct, { dropGeom: Boolean(args['attrs-only']) });
  }

  const report = {
    generatedAt: new Date().toISOString(),
    dryRun: dry,
    elapsedMs: Date.now() - t0,
    discovery: discovered.stats,
    processedPlans: perPlan.length,
    featureCountByCap,
    openProblems: [
      discovered.stats.pmtilesOnly
        ? `${discovered.stats.pmtilesOnly}/${discovered.stats.total} đồ án chỉ có PMTiles local (GeoJSON nguồn gitignore/GCS) — decode attrs từ tile; geometry gốc/bi_thay_the đầy đủ cần bản GeoJSON trước clip.`
        : null,
      olderSlugs.size
        ? `bi_thay_the: ${olderSlugs.size} slug trong overlaps/supersede report; khi nguồn là PMTiles đã clip, cờ thường = false (geometry bị thay thế đã bị cắt).`
        : 'Chưa gắn được bi_thay_the chi tiết theo giao polygon (cần GeoJSON + mask điều chỉnh cục bộ trên Linux).',
      validation.unknownCodeCount
        ? `${validation.unknownCodeCount} mã loai_dat chưa map TT16/CAD — xem unknownCodes.`
        : null,
      validation.qhcMuc04LeakCount
        ? `FAIL: ${validation.qhcMuc04LeakCount} lô QHC 1/10.000 còn mã Mục 04 (O-NO/NN…) — phải Mục 02 C-*.`
        : null
    ].filter(Boolean),
    validation,
    estimates: warnings,
    perPlan: perPlan.map((p) => ({
      slug: p.slug,
      cap: p.cap,
      sourceKind: p.sourceKind,
      sourceBytes: p.sourceBytes,
      featureCount: p.featureCount,
      emptyId: p.validation.emptyIdCount,
      duplicates: p.validation.duplicateIdCount,
      unknownCodes: p.validation.unknownCodeCount,
      qhcMuc04Leak: p.validation.qhcMuc04LeakCount || 0,
      biThayThe: p.validation.biThayTheCount
    }))
  };

  ensureDir(OUT_DEFAULT);
  const reportPath = path.join(OUT_DEFAULT, 'normalize-report.json');
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  const ok = validation.qhcMuc04LeakCount === 0;
  process.stdout.write(`${JSON.stringify({
    ok,
    report: relPosix(reportPath),
    plans: report.processedPlans,
    features: validation.featureCount,
    duplicates: validation.duplicateIdCount,
    unknownCodes: validation.unknownCodeCount,
    qhcMuc04Leak: validation.qhcMuc04LeakCount,
    estimates: warnings.map((w) => ({ file: w.file, pretty: w.pretty, warn: w.warn })),
    openProblems: report.openProblems
  }, null, 2)}\n`);
  if (!ok) {
    console.error('normalize: qhc_10000 còn mã Mục 04 — sửa resolveLoaiDat / alias rồi chạy lại.');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
