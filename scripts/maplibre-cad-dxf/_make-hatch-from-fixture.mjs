/**
 * Chuẩn bị DXF tạm cho shot: copy bộ nhiều lô TT16 (qhpk-nhieu-lo) vào _tmp/
 * với tên slot Batch (QH/HT/KH/RG - …) và Thẩm định (HT-/QH-…).
 * Sinh lại fixture nếu thiếu: build-multi-lot-dxf.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FIX = path.join(root, 'scripts/fixtures/entry');
const OUT_DIR = path.join(root, 'docs/screenshots/cad-dxf-maplibre/_tmp');
const BUILD = path.join(root, 'scripts/maplibre-cad-dxf/build-multi-lot-dxf.mjs');

const need = [
  'qhpk-nhieu-lo.dxf',
  'HT-qhpk-nhieu-lo.dxf',
  'QH-qhpk-nhieu-lo.dxf',
  'DCCB-qhpk-nhieu-lo.dxf',
  'qhpk-nhieu-lo.meta.json'
];
if (need.some((n) => !fs.existsSync(path.join(FIX, n)))) {
  const r = spawnSync(process.execPath, [BUILD], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status || 1);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const raw = fs.readFileSync(path.join(FIX, 'qhpk-nhieu-lo.dxf'));
fs.writeFileSync(path.join(OUT_DIR, 'QH - qhpk-nhieu-lo.dxf'), raw);
fs.writeFileSync(path.join(OUT_DIR, 'HT - qhpk-nhieu-lo.dxf'), raw);
fs.writeFileSync(path.join(OUT_DIR, 'KH - qhpk-nhieu-lo.dxf'), raw);
fs.writeFileSync(path.join(OUT_DIR, 'RG - qhpk-nhieu-lo.dxf'), raw);
fs.copyFileSync(path.join(FIX, 'HT-qhpk-nhieu-lo.dxf'), path.join(OUT_DIR, 'HT-qhpk-nhieu-lo.dxf'));
fs.copyFileSync(path.join(FIX, 'QH-qhpk-nhieu-lo.dxf'), path.join(OUT_DIR, 'QH-qhpk-nhieu-lo.dxf'));
fs.copyFileSync(path.join(FIX, 'DCCB-qhpk-nhieu-lo.dxf'), path.join(OUT_DIR, 'DCCB-qhpk-nhieu-lo.dxf'));
fs.copyFileSync(path.join(FIX, 'qhpk-nhieu-lo.meta.json'), path.join(OUT_DIR, 'qhpk-nhieu-lo.meta.json'));
console.log('tmp DXF →', OUT_DIR);
