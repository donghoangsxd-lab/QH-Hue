// Tách cache vỏ/dữ liệu + ?v= hash manifest; không dùng GBA_V cho PMTiles quy hoạch.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataAssetVersion, DATA_MANIFEST } from '../public/js/dataManifest.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const sw = read('public/sw.js');
const version = read('public/js/gbaVersion.js');
const layer = read('public/js/qhpkTileLayer.js');
const whats = read('public/js/whatsNew.js');
const shellV = /export const SHELL_V = '([^']+)'/.exec(version)[1];
const swShell = /const SHELL_V = '([^']+)'/.exec(sw)[1];
const schema = /const DATA_SCHEMA = '([^']+)'/.exec(sw)[1];

assert.equal(swShell, shellV);
assert.equal(schema, 'v1');
assert.match(sw, /const SHELL_CACHE = 'qh-hue-' \+ SHELL_V/);
assert.match(sw, /const DATA_CACHE = 'qh-hue-data-' \+ DATA_SCHEMA/);
assert.match(sw, /function keepCacheName/);
assert.match(sw, /function purgeOtherVersions/);
assert.match(sw, /function isDataManifest/);
assert.match(sw, /network-first|serveNetworkFirst/);
assert.match(sw, /!cacheFirstData\(request\.url\)/);
assert.match(sw, /WHOLE_MAX = 6 \* 1024 \* 1024/);
assert.doesNotMatch(sw, /keys\.filter\(\(key\) => key !== CACHE\)/);

assert.match(layer, /dataAssetVersion/);
assert.doesNotMatch(layer, /searchParams\.set\('v', GBA_V\)/);
assert.doesNotMatch(layer, /searchParams\.set\('v', SHELL_V\)/);
assert.match(read('public/js/qhctPhanLoLayer.js'), /dataAssetVersion/);
assert.match(read('public/js/qhpkOverlapIndex.js'), /dataAssetVersion/);
assert.match(whats, /dataAssetVersion/);
assert.doesNotMatch(whats, /searchParams\.set\('v', SHELL_V\)/);

function keepNames(shell, dataSchema) {
  return new Set([`qh-hue-${shell}`, `qh-hue-data-${dataSchema}`]);
}
function activateDeletes(existing, shell, dataSchema) {
  const keep = keepNames(shell, dataSchema);
  return existing.filter((key) => !keep.has(key));
}

const deletedOnBump = activateDeletes([
  'qh-hue-20261207h', 'qh-hue-20261207i', 'qh-hue-data-v1', 'qh-hue-data-v0', 'qh-hue-old'
], shellV, schema);
assert.ok(!deletedOnBump.includes('qh-hue-data-v1'));
assert.ok(deletedOnBump.includes('qh-hue-20261207i'));

// Hash từng file: đổi nội dung (khác key) → URL ?v= khác.
const sampleKey = Object.keys(DATA_MANIFEST).find((k) => /\.pmtiles$/i.test(k));
assert.ok(sampleKey, 'manifest phải có ít nhất một .pmtiles');
const v1 = DATA_MANIFEST[sampleKey];
const v2 = `${v1}x`;
assert.notEqual(v1, v2);
const urlOld = `https://local.test/data/${sampleKey}?v=${v1}`;
const urlNew = `https://local.test/data/${sampleKey}?v=${v2}`;
assert.notEqual(urlOld, urlNew);
assert.equal(dataAssetVersion(`data/${sampleKey}`), v1);
assert.equal(dataAssetVersion(`/data/${sampleKey}`), v1);

// whats-new theo hash manifest (cập nhật được khi rebuild manifest).
assert.ok(DATA_MANIFEST['whats-new.json']);
assert.equal(dataAssetVersion('data/whats-new.json'), DATA_MANIFEST['whats-new.json']);

// Logic purge: cùng pathname, khác v → xóa.
function wouldPurge(existingUrls, nextUrl) {
  const next = new URL(nextUrl);
  const path = next.origin + next.pathname;
  const ver = next.searchParams.get('v') || '';
  return existingUrls.filter((u) => {
    const cur = new URL(u);
    if (cur.origin + cur.pathname !== path) return false;
    return (cur.searchParams.get('v') || '') !== ver;
  });
}
const kept = wouldPurge(
  [
    `https://local.test/data/${sampleKey}?v=${v1}`,
    `https://local.test/data/${sampleKey}?v=${v1}&qh-range=bytes%3D0-15`,
    `https://local.test/data/${sampleKey}?v=${v2}`,
    'https://local.test/data/other.pmtiles?v=abc'
  ],
  urlNew
);
assert.deepEqual(kept.sort(), [
  `https://local.test/data/${sampleKey}?v=${v1}`,
  `https://local.test/data/${sampleKey}?v=${v1}&qh-range=bytes%3D0-15`
].sort());

console.log('test-sw-data-cache ok');
