#!/usr/bin/env node
/**
 * ĐỀ XUẤT thay đổi gisHue import — KHÔNG sửa scripts/gishue-import.mjs.
 *
 * Khi owner duyệt, gắn vào gishue-import.mjs:
 *   --maplibre-normalize   Sau khi xuất su-dung-dat.json, gọi normalize schema §5
 *                          (id = ma_do_an+'_'+id, loai_dat TT16, thu_tu_uu_tien, bi_thay_the=false mặc định)
 *   --maplibre-keep-superseded-geom
 *                          Không clip geometry khi điều chỉnh cục bộ; ghi bi_thay_the=true
 *                          (thay cho scripts/clip-qhpk-superseded-lots.mjs trên đường MapLibre)
 *
 * Chạy demo (dry):
 *   node scripts/maplibre-data/proposed-gishue-normalize-flag.mjs --help
 *   node scripts/maplibre-data/proposed-gishue-normalize-flag.mjs --demo-file path/to/su-dung-dat.json --slug my-slug
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from './lib/paths.mjs';
import { readPlanSource } from './lib/read-geojson.mjs';
import { normalizeFeature } from './lib/normalize-feature.mjs';
import { validateFeatures } from './lib/validate.mjs';
import { capFromSlug, thuTuUuTien } from './lib/priority.mjs';

export const PROPOSED_FLAGS = [
  {
    flag: '--maplibre-normalize',
    effect: 'Sau export parcels, chuẩn hóa properties theo docs/maplibre-migration.md §5 và ghi cạnh file nguồn (*.maplibre.geojson) — Leaflet vẫn đọc file cũ.',
    hookPoint: 'scripts/gishue-import.mjs sau khi ghi su-dung-dat.json / putHeavy'
  },
  {
    flag: '--maplibre-keep-superseded-geom',
    effect: 'Bỏ qua clip supersede trên nhánh MapLibre; gắn bi_thay_the. Giữ scripts/clip-qhpk-superseded-lots.mjs cho Leaflet.',
    hookPoint: 'Không gọi clip-qhpk-superseded-lots khi flag bật; normalize đọc overlaps để set cờ'
  }
];

export const PROPOSED_PATCH_SKETCH = `
// --- sketch (không apply) trong parseArgs của gishue-import.mjs ---
// else if (a === '--maplibre-normalize') maplibreNormalize = true;
// else if (a === '--maplibre-keep-superseded-geom') maplibreKeepSuperseded = true;
//
// sau khi ghi su-dung-dat.json:
// if (maplibreNormalize) {
//   await import('./maplibre-data/normalize.mjs') // hoặc spawn:
//   // node scripts/maplibre-data/normalize.mjs --schemes <slug> --out .cache/maplibre-data/normalized --write-geojson --geom
// }
`;

function help() {
  const lines = [
    'Proposed gisHue flags (not wired into gishue-import.mjs yet):',
    ...PROPOSED_FLAGS.map((f) => `  ${f.flag}\n    ${f.effect}\n    hook: ${f.hookPoint}`),
    '',
    'Demo normalize one local file:',
    '  node scripts/maplibre-data/proposed-gishue-normalize-flag.mjs --demo-file <su-dung-dat.json> --slug <slug>'
  ];
  process.stdout.write(`${lines.join('\n')}\n`);
}

function main() {
  const args = parseArgs();
  if (args.help || args.h) {
    help();
    process.stdout.write(`${JSON.stringify({ proposedFlags: PROPOSED_FLAGS, patchSketch: true }, null, 2)}\n`);
    return;
  }

  if (args['demo-file']) {
    const file = path.resolve(String(args['demo-file']));
    const slug = String(args.slug || path.basename(path.dirname(file)));
    const src = readPlanSource(file);
    const plan = {
      slug,
      cap: capFromSlug(slug),
      decision: '',
      decisionDate: '',
      catalogOrder: 0
    };
    const features = src.features.map((raw) => normalizeFeature(raw, plan, { biThayThe: false }));
    const validation = validateFeatures(features);
    process.stdout.write(`${JSON.stringify({
      ok: true,
      demo: true,
      slug,
      featureCount: features.length,
      sampleProps: features[0]?.properties || null,
      thu_tu_uu_tien_example: thuTuUuTien(plan),
      validation
    }, null, 2)}\n`);
    return;
  }

  help();
  process.stdout.write(`${JSON.stringify({
    ok: true,
    appliedToGishueImport: false,
    proposedFlags: PROPOSED_FLAGS
  }, null, 2)}\n`);
}

main();
