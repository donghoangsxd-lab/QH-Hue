// Kiểm tra merge upsert catalog — không gọi GCS.
import assert from 'node:assert/strict';
import { buildProjectEntry, mergeProjectEntries } from './upsert-project-catalog.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const a = buildProjectEntry({
  tenQH: 'QHCT A',
  slug: 'qhct-a',
  mapid: 111,
  lands: 10,
  boundary: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
  bbox: [0, 0, 1, 1]
});
assert.equal(a.slug, 'qhct-a');
assert.equal(a.mapid, 111);
assert.equal(a.deleted, false);

const base = [
  { tenQH: 'Giữ nguyên', slug: 'keep-me', mapid: 1, lands: 1 },
  { tenQH: 'Cũ A', slug: 'qhct-a', mapid: 111, lands: 2 }
];
const merged = mergeProjectEntries(base, [
  buildProjectEntry({ tenQH: 'QHCT A mới', slug: 'qhct-a', mapid: 111, lands: 99 }),
  buildProjectEntry({ tenQH: 'QHCT B', slug: 'qhct-b', mapid: 222, lands: 5 })
]);
assert.equal(merged.length, 3);
assert.ok(merged.some((p) => p.slug === 'keep-me' && p.lands === 1));
assert.ok(merged.some((p) => p.slug === 'qhct-a' && p.lands === 99 && p.tenQH === 'QHCT A mới'));
assert.ok(merged.some((p) => p.slug === 'qhct-b' && p.mapid === 222));

// Cùng mapid: giữ slug đã có, cập nhật lands/tên; bỏ dòng mapid trùng slug khác
const dup = mergeProjectEntries(
  [
    { tenQH: 'X', slug: 'keep-slug', mapid: 333, lands: 1 },
    { tenQH: 'X2', slug: 'orphan-same-mapid', mapid: 333, lands: 2 }
  ],
  [buildProjectEntry({ tenQH: 'QHCT X', slug: 'other-slug', mapid: 333, lands: 7 })]
);
assert.equal(dup.length, 1);
assert.equal(dup[0].slug, 'keep-slug');
assert.equal(dup[0].lands, 7);
assert.equal(dup[0].tenQH, 'QHCT X');

// gishue-import nhận --no-catalog
const gi = fs.readFileSync(path.join(repo, 'scripts', 'gishue-import.mjs'), 'utf8');
assert.match(gi, /--no-catalog/);
assert.match(gi, /upsertProjectsCatalog/);
assert.match(gi, /upsert-project-catalog\.mjs/);

// import-qhct ghi index một lần cuối
const imp = fs.readFileSync(path.join(repo, 'scripts', 'import-qhct-from-cache.mjs'), 'utf8');
assert.match(imp, /upsertProjectsCatalog/);
assert.match(imp, /ghi 1 lần/);
assert.doesNotMatch(imp, /await gcs\.putJson\('projects\/index\.json'/);

console.log('test-upsert-project-catalog: ok');
