// Tách cache vỏ / dữ liệu: bump SHELL_V không xóa DATA_CACHE; đổi ?v= thì miss.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const sw = read('public/sw.js');
const version = read('public/js/gbaVersion.js');
const layer = read('public/js/qhpkTileLayer.js');
const shellV = /export const SHELL_V = '([^']+)'/.exec(version)[1];
const gbaV = /export const GBA_V = '([^']+)'/.exec(version)[1];
const swShell = /const SHELL_V = '([^']+)'/.exec(sw)[1];
const schema = /const DATA_SCHEMA = '([^']+)'/.exec(sw)[1];

assert.equal(swShell, shellV);
assert.equal(schema, 'v1');
assert.match(sw, /const SHELL_CACHE = 'qh-hue-' \+ SHELL_V/);
assert.match(sw, /const DATA_CACHE = 'qh-hue-data-' \+ DATA_SCHEMA/);
assert.match(sw, /function keepCacheName/);
assert.match(sw, /key === SHELL_CACHE \|\| key === DATA_CACHE/);
assert.match(sw, /function cacheNameFor/);
assert.match(sw, /isShellAsset\(url\) \? SHELL_CACHE : DATA_CACHE/);
assert.doesNotMatch(sw, /keys\.filter\(\(key\) => key !== CACHE\)/);
assert.match(sw, /WHOLE_MAX = 6 \* 1024 \* 1024/);
assert.match(sw, /CAP = 150 \* 1024 \* 1024/);
assert.match(sw, /async function remember/);
assert.match(layer, /searchParams\.set\('v', GBA_V\)/);
assert.doesNotMatch(layer, /searchParams\.set\('v', SHELL_V\)/);
assert.match(read('public/js/qhctPhanLoLayer.js'), /searchParams\.set\('v', GBA_V\)/);
assert.match(read('public/js/qhpkOverlapIndex.js'), /searchParams\.set\('v', GBA_V\)/);

function keepNames(shell, dataSchema) {
  return new Set([`qh-hue-${shell}`, `qh-hue-data-${dataSchema}`]);
}

function activateDeletes(existing, shell, dataSchema) {
  const keep = keepNames(shell, dataSchema);
  return existing.filter((key) => !keep.has(key));
}

const before = [
  'qh-hue-20261207h',
  'qh-hue-20261207i',
  'qh-hue-data-v1',
  'qh-hue-data-v0',
  'qh-hue-old'
];
const deletedOnBump = activateDeletes(before, shellV, schema);
assert.deepEqual(deletedOnBump.sort(), [
  'qh-hue-20261207h',
  'qh-hue-20261207i',
  'qh-hue-data-v0',
  'qh-hue-old'
].sort());
assert.ok(!deletedOnBump.includes('qh-hue-data-v1'), 'bump SHELL_V không xóa cache dữ liệu schema hiện tại');

const deletedOnSchema = activateDeletes(
  ['qh-hue-' + shellV, 'qh-hue-data-v1', 'qh-hue-data-v0'],
  shellV,
  'v2'
);
assert.ok(deletedOnSchema.includes('qh-hue-data-v1'), 'đổi DATA_SCHEMA thì xóa cache dữ liệu cũ');
assert.ok(!deletedOnSchema.includes('qh-hue-' + shellV), 'vỏ trang cùng SHELL_V được giữ');

// Cache theo URL đầy đủ (gồm ?v=): đổi phiên bản dữ liệu → khóa khác → miss.
const urlOld = `https://local.test/data/qhpk-pilot/a.pmtiles?v=${gbaV}`;
const urlNew = `https://local.test/data/qhpk-pilot/a.pmtiles?v=${gbaV}-next`;
assert.notEqual(urlOld, urlNew);
assert.match(sw, /cache\.match\(request\.url\)/);
assert.match(sw, /cache\.put\(request\.url/);

const shellUrl = `https://local.test/js/app.js?v=${shellV}`;
assert.match(sw, /function shell\(/);
assert.match(sw, /function isShellAsset/);
assert.ok(shellUrl.includes(shellV));
assert.ok(!urlOld.includes(shellV), 'URL PMTiles không gắn SHELL_V');
assert.ok(urlOld.includes(gbaV), 'URL PMTiles gắn GBA_V');

console.log('test-sw-data-cache ok');
