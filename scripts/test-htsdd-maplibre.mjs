// Hồi quy: lớp «Hiện trạng sử dụng đất» trống trên MapLibre.
// 1) MapLibre phải có lớp vẽ lô HT GeoJSON (trước đây chỉ Leaflet vẽ).
// 2) loadHtParcels phải dò lớp HT SDĐ trong catalog chuyên ngành khi GCS HT rỗng và đường dẫn cố định 404.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const pf = read('public/js/projectFiles.js');
const ht = read('public/js/maplibre/htLotsGl.js');
const wb = read('public/js/maplibre/wireBoot.js');

assert.match(pf, /return loadHtFromChuyenNganhIndex\(entry\);/, 'loadHtParcels thiếu fallback catalog chuyên ngành');
assert.match(pf, /data\/chuyen-nganh\/index\.json/, 'fallback phải đọc catalog chuyên ngành');
assert.match(pf, /l\.status !== 'hien-trang' \|\| l\.sector !== 'sdd'/, 'fallback chỉ lấy lớp HT SDĐ');
assert.match(pf, /export async function ensureHtLots/, 'thiếu ensureHtLots cho MapLibre');
assert.match(wb, /initHtLotsGl\(map\)/, 'wireBoot phải gắn lớp HT SDĐ MapLibre');
assert.match(ht, /map\.addLayer\(/, 'htLotsGl phải thêm lớp vẽ');
assert.match(ht, /ensureHtLots\(/, 'htLotsGl phải nạp lô HT');

// Mô phỏng chọn lớp từ catalog: chỉ polygon HT SDĐ, ưu tiên nhiều đối tượng nhất.
const idx = [
  { scheme: 'a', status: 'hien-trang', sector: 'sdd', geomType: 'LineString', name: 'Hiện trạng sử dụng đất', file: 'x1', featureCount: 9 },
  { scheme: 'a', status: 'hien-trang', sector: 'sdd', geomType: 'MultiPolygon', name: 'Hiện trạng sử dụng đất (a)', file: 'x2', featureCount: 3 },
  { scheme: 'a', status: 'hien-trang', sector: 'sdd', geomType: 'Polygon', name: 'Bản đồ hiện trạng sử dụng đất', file: 'x3', featureCount: 50 },
  { scheme: 'a', status: 'quy-hoach', sector: 'sdd', geomType: 'Polygon', name: 'Quy hoạch sử dụng đất', file: 'x4', featureCount: 99 },
  { scheme: 'a', status: 'hien-trang', sector: 'giao-thong', geomType: 'Polygon', name: 'Hiện trạng sử dụng đất giao thông', file: 'x5', featureCount: 80 }
];
const by = new Map();
idx.forEach(l => {
  if (!l || !l.file || l.status !== 'hien-trang' || l.sector !== 'sdd') return;
  if (!/Polygon/.test(l.geomType || '')) return;
  const label = String(l.name || '').normalize('NFC').toLowerCase();
  if (!/sử dụng đất|sử dụng đât/.test(label)) return;
  if (!by.has(l.scheme)) by.set(l.scheme, []);
  by.get(l.scheme).push(l);
});
by.forEach(rows => rows.sort((a, b) => (Number(b.featureCount) || 0) - (Number(a.featureCount) || 0)));
assert.deepEqual(by.get('a').map(l => l.file), ['x3', 'x2']);

console.log('test-htsdd-maplibre: ok');

