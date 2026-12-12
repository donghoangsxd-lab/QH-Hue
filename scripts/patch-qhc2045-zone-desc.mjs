/**
 * Gắn mô tả vùng QHC 1/25.000 từ mục 4 PDF Quy định quản lý vào dinhhuong.json.
 * Chạy sau extract-qhc25-glossary.py trên bản PDF đã tải (không đưa PDF vào git).
 *
 *   python scripts/extract-qhc25-glossary.py %TEMP%\qhc-qdql.pdf > /tmp/glos.json
 *   node scripts/patch-qhc2045-zone-desc.mjs /tmp/glos.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dinhPath = path.join(root, 'public/data/qhc2045/dinhhuong.json');

const glosFile = process.argv[2];
if (!glosFile) {
  console.error('Cần file JSON từ extract-qhc25-glossary.py');
  process.exit(1);
}
const glos = JSON.parse(fs.readFileSync(glosFile, 'utf8'));
const { descs, missing, mapped } = glos;
if (!Array.isArray(descs) || descs.length !== 19) {
  throw new Error(`Cần đúng 19 mô tả, có ${descs?.length}`);
}

const raw = fs.readFileSync(dinhPath, 'utf8');
const data = JSON.parse(raw);
const zones = data.cats?.zones;
if (!zones || zones.length !== 19) throw new Error('cats.zones phải có 19 phần tử');

data.cats.funcs = descs;
let fixed = 0;
for (const f of data.features) {
  const p = f.properties;
  if (p?.L !== 'v') continue;
  if (p.f !== p.k) {
    p.f = p.k;
    fixed += 1;
  }
}
fs.writeFileSync(dinhPath, JSON.stringify(data));
console.log('patch-qhc2045-zone-desc:', { mapped: mapped.length, missing, visionFfSync: fixed });
if (missing.length) {
  console.warn('Không khớp mục 4:', missing.join('; '));
}