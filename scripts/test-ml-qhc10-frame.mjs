#!/usr/bin/env node
/**
 * MapLibre không vẽ khung chữ nhật RANH_BBOX quanh đồ án QHC 1/10.000.
 * Nguồn: export-ranh.mjs gắn loai_dat=RANH_BBOX khi thiếu ranh polygon;
 * planning.js phải lọc khỏi plan-ranh_do_an-ranh / -fill (nhãn đã lọc từ trước).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const planning = read('public/js/maplibre/planning.js');
assert.match(planning, /ranhNoBboxFilter/, 'planning.js phải có ranhNoBboxFilter');
assert.match(planning, /RANH_BBOX/, 'planning.js phải lọc loai_dat RANH_BBOX');
assert.match(planning, /approximate/, 'planning.js phải lọc approximate=true');
assert.match(
  planning,
  /plan-ranh_do_an-ranh[\s\S]{0,400}ranhNoBboxFilter|ranhNoBboxFilter[\s\S]{0,200}plan-ranh_do_an-ranh/,
  'filter RANH_BBOX phải gắn lớp plan-ranh_do_an-ranh'
);

const labels = read('public/js/maplibre/planLabelsB.js');
assert.match(labels, /RANH_BBOX/, 'planLabelsB vẫn bỏ RANH_BBOX khỏi nhãn');

const exportRanh = read('scripts/maplibre-data/export-ranh.mjs');
assert.match(exportRanh, /loai_dat: 'RANH_BBOX'/, 'export-ranh vẫn đánh dấu bbox tạm');

const shots = path.join(root, 'docs/screenshots/ml-qhc10-frame');
assert.ok(fs.existsSync(shots), 'thiếu docs/screenshots/ml-qhc10-frame/');
const need = [
  'before-maplibre-huong-son.png',
  'before-maplibre-huong-son-crop-edge.png',
  'after-maplibre-huong-son.png',
  'after-maplibre-huong-son-crop-edge.png'
];
for (const name of need) {
  const p = path.join(shots, name);
  assert.ok(fs.existsSync(p), `thiếu ảnh ${name}`);
  assert.ok(fs.statSync(p).size > 2000, `ảnh ${name} quá nhỏ`);
}

console.log('ok test-ml-qhc10-frame');
