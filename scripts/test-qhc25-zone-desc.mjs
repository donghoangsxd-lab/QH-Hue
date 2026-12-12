import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyVisionParcel } from '../public/js/qhc2045.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dinh = JSON.parse(fs.readFileSync(path.join(root, 'public/data/qhc2045/dinhhuong.json'), 'utf8'));
const zones = dinh.cats.zones;
const funcs = dinh.cats.funcs;

assert.equal(zones.length, 19);
assert.equal(funcs.length, 19);

const urbanI = zones.indexOf('Khu vực phát triển đô thị');
assert.ok(urbanI >= 0);
const urbanDesc = funcs[urbanI];
assert.ok(urbanDesc.length > 120);
assert.match(urbanDesc, /Bao gồm các chức năng trung tâm hành chính/);
assert.match(urbanDesc, /quy định theo đồ án quy hoạch và các quy định có liên quan về phát triển đô thị/);
assert.doesNotMatch(urbanDesc, /;\s*\d+$/);

const sample = dinh.features.find((f) => f.properties?.L === 'v' && f.properties.k === urbanI);
assert.ok(sample, 'cần lô mẫu phát triển đô thị');
const cls = classifyVisionParcel(sample, dinh.cats);
assert.equal(cls.desc, urbanDesc);

for (const f of dinh.features) {
  const p = f.properties;
  if (p?.L !== 'v') continue;
  assert.equal(p.f, p.k, `f phải khớp k cho k=${p.k}`);
}

const missingPdf = [
  'Khu vực rừng phòng hộ',
  'Khu vực khai thác khoáng sản',
  'Khu vực rừng đặc dụng',
  'Khu vực bãi bồi, bãi cát',
  'Giao thông'
];
for (const z of missingPdf) {
  const i = zones.indexOf(z);
  assert.equal(funcs[i], '', `${z} chưa có trong mục 4 PDF`);
}

console.log('test-qhc25-zone-desc ok');