// Sửa lỗi đơn vị diện tích (ha bị lưu thành m², sai hệ số hoặc bằng 0) cho projects/*/su-dung-dat.json.
// Đọc thẳng bản hiện hành trên GCS để giữ nguyên lotCode/layer/plan mới nhất, sửa các lô lệch > 25% so với turf.area (m²).
//   node scripts/fix-qhpk-areas.mjs [--upload] [--mapid 22898 ...] [--slug qhpk-kinh-thanh-hue-ed57054e ...]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as turf from '@turf/turf';

const require = createRequire(import.meta.url);
const { loadGeeKey } = require('./build-chuyen-nganh.js');

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_ROOT = path.join(repo, '.cache', 'gishue', 'out');
const INDEX = path.join(repo, 'public', 'data', 'su-dung-dat-index.json');
const GCS_BASE = 'https://storage.googleapis.com/hue-infra-data-us/';

/** 14 đồ án QHPK phát hiện lỗi đơn vị diện tích (ha / sai hệ số / 0) trong đợt nhập từ gisHue. */
const DEFAULT_MAPIDS = [
  22898, // QHPK Kinh thành Huế
  23927, // QHPK Hương Sơ và An Hòa
  23929, // QHPK Đô thị Bắc Hương Long (2025)
  22870, // QHPK Hương An
  22871, // QHPK Hương Hồ
  22864, // QHPK Hương Thọ
  20772, // QHPK Khu đô thị sinh thái Thanh Toàn
  20607, // QHPK Kim Long
  20680, // QHPK Phú Hậu – Phú Hiệp – Phú Cát
  23932, // QHPK Phú Sơn
  20766, // QHPK Thuỷ Lương
  23931, // QHPK Thủy Phù
  23938, // QHPK Thủy Tân
  23922  // QHPK TT phía Tây
];

function argList(argv, flag) {
  const out = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === flag && argv[i + 1]) out.push(argv[++i]);
  }
  return out;
}

function targetsFromIndex({ mapids, slugs }) {
  const useMap = mapids.length ? new Set(mapids) : (slugs.length ? null : new Set(DEFAULT_MAPIDS));
  const useSlug = slugs.length ? new Set(slugs) : null;
  const idx = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
  const hits = [];
  for (const layer of idx.layers || []) {
    const p = String(layer.path || '');
    if (!p.startsWith('projects/') || !p.endsWith('su-dung-dat.json')) continue;
    if (useMap && !useMap.has(Number(layer.mapid))) continue;
    if (useSlug && !useSlug.has(layer.scheme)) continue;
    hits.push(layer);
  }
  return hits;
}

function geomAreaM2(geometry) {
  if (!geometry) return null;
  try {
    const a = turf.area(turf.feature(geometry));
    return Number.isFinite(a) && a > 0 ? Math.round(a * 10) / 10 : null;
  } catch {
    return null;
  }
}

async function fixOne(target) {
  const res = await fetch(`${GCS_BASE}${target.path}?t=${Date.now()}`);
  if (!res.ok) throw new Error(`GET ${target.path} -> ${res.status}`);
  const doc = await res.json();
  const parcels = Array.isArray(doc.parcels) ? doc.parcels : [];
  let changed = 0;
  let fixedZero = 0;
  let fixedUnit = 0;
  let beforeSum = 0;
  let afterSum = 0;

  for (const p of parcels) {
    if (!p || !p.geometry) continue;
    const ga = geomAreaM2(p.geometry);
    const pa = Number(p.area);
    const hasPa = Number.isFinite(pa) && pa > 0;
    if (hasPa) beforeSum += pa;
    if (ga == null) {
      if (hasPa) afterSum += pa;
      continue;
    }
    const needFix = !hasPa || (ga > 20 && (ga / pa > 1.25 || ga / pa < 0.75));
    if (needFix) {
      p.area = ga;
      changed += 1;
      if (!hasPa) fixedZero += 1;
      else fixedUnit += 1;
      afterSum += ga;
    } else {
      afterSum += pa;
    }
  }

  const json = JSON.stringify(doc);
  if (target.mapid) {
    const dir = path.join(OUT_ROOT, String(target.mapid));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'su-dung-dat.area.json'), json);
  }

  console.log(
    `${target.mapid ?? '-'} ${target.scheme}: sửa ${changed}/${parcels.length} lô ` +
    `(đơn vị/lệch=${fixedUnit}, bằng 0=${fixedZero}), ` +
    `tổng ${(beforeSum / 10000).toFixed(2)} ha -> ${(afterSum / 10000).toFixed(2)} ha`
  );
  return { target, gcsKey: target.path, parcels: parcels.length, changed, json };
}

async function uploadAll(results) {
  loadGeeKey(repo);
  const gcs = require('../services/gcsWrite');
  const touched = results.filter((r) => r.changed > 0);
  for (const r of touched) {
    await gcs.putObject(r.gcsKey, Buffer.from(r.json), 'application/json', undefined, 180000);
    console.log(`GCS ${r.gcsKey} (changed=${r.changed})`);
  }
  if (!touched.length) {
    console.log('Không có file đổi — bỏ qua projects/index.json');
    return;
  }
  const got = await gcs.readJson('projects/index.json');
  const projects = (got && got.data && got.data.projects) || [];
  const bySlug = new Map(projects.map((p) => [p.slug, p]));
  const now = Date.now();
  let bumped = 0;
  for (const r of touched) {
    const entry = bySlug.get(r.target.scheme);
    if (!entry) {
      console.log(`! thiếu projects/index: ${r.target.scheme}`);
      continue;
    }
    entry.saved = now;
    entry.lands = r.parcels;
    bumped += 1;
  }
  await gcs.putObject(
    'projects/index.json',
    Buffer.from(JSON.stringify(got.data)),
    'application/json',
    got.generation,
    180000
  );
  console.log(`GCS projects/index.json bumped=${bumped}`);
}

async function main() {
  const upload = process.argv.includes('--upload');
  const mapids = argList(process.argv, '--mapid').map(Number).filter(Number.isFinite);
  const slugs = argList(process.argv, '--slug');
  const targets = targetsFromIndex({ mapids, slugs });
  if (!targets.length) throw new Error('Không có đồ án nào khớp');
  console.log(`targets ${targets.length} (upload=${upload})`);
  const results = [];
  for (const t of targets) {
    results.push(await fixOne(t));
  }
  const totalChanged = results.reduce((s, r) => s + r.changed, 0);
  const touched = results.filter((r) => r.changed > 0).length;
  console.log(`xong: ${touched}/${results.length} đồ án đổi, tổng ${totalChanged} lô sửa diện tích`);
  if (!upload) {
    console.log('Chạy lại với --upload để ghi GCS');
    return;
  }
  await uploadAll(results);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
