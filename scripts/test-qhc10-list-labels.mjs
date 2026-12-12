import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const { qhc10SchemeListLabel } = await import(pathToFileURL(path.join(root, 'public/js/qhc10ListLabels.js')).href);
const { QHC_TILE_INDEX } = await import(pathToFileURL(path.join(root, 'public/js/qhcTileIndex.js')).href);

assert.equal(
  qhc10SchemeListLabel('QHC Chân Mây - Lăng Cô', 'qhc-chan-may-lang-co-a44cfad0'),
  'QHC Khu kinh tế Chân Mây - Lăng Cô'
);

assert.equal(
  qhc10SchemeListLabel('QHC Đồ án Quy hoạch chung xây dựng xã Hương Xuân', 'qhc-do-an-quy-hoach-chung-xay-dung-xa-huong-xuan-ce7747f1'),
  'QHC xã Hương Xuân'
);

assert.equal(
  qhc10SchemeListLabel('QHC xã THƯỢNG QUẢNG', 'qhc-xa-thuong-quang-6d7401ee'),
  'QHC xã Thượng Quảng'
);

for (const row of QHC_TILE_INDEX) {
  const label = qhc10SchemeListLabel(row.name, row.slug);
  assert.ok(label, `empty label for ${row.slug}`);
  assert.doesNotMatch(label, /quy hoạch chung/iu);
  assert.doesNotMatch(label, /đồ án quy hoạch/iu);
}

const axesUi = read('public/js/maplibre/axesUi.js');
assert.match(axesUi, /qhc10SchemeListLabel/);
const projectLayer = read('public/js/projectLayer.js');
assert.match(projectLayer, /qhc10SchemeListLabel/);

console.log('test-qhc10-list-labels: ok');