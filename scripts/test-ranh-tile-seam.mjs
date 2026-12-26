#!/usr/bin/env node
/**
 * Ghép hai mảnh ranh cắt theo mép tile → outline full không còn đoạn trên lưới tile.
 * node scripts/test-ranh-tile-seam.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { TILE_EXTENT } from '../public/js/qhpkTileOutline.js';
import {
  lngLatToTilePx,
  tilePxToLngLat,
  ranhOutlineFeatures,
  segmentOnTileGrid
} from '../public/js/maplibre/tileEdgeLine.js';
import { assembleLotGeometry, pickBestLotPieces, unionLotGeometry, queryLotPieces } from '../public/js/maplibre/lots/fullLot.js';
import { tileFragmentDedupKey } from '../public/js/maplibre/tileEdgeLine.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// Production dung turf CDN (index.html); trong Node nap tu node_modules.
// node_modules co turf 7 (union nhan FeatureCollection); CDN la 6.5.0 union(a, b) -> shim cho khop.
const turf7 = createRequire(import.meta.url)('@turf/turf');
globalThis.turf = {
  ...turf7,
  union: (a, b) => turf7.union({ type: 'FeatureCollection', features: [a, b] })
};

function mergeRanhPieces(pieces) {
  const best = pickBestLotPieces(pieces);
  const assembled = assembleLotGeometry(best);
  return unionLotGeometry(assembled) || assembled;
}

function outlineHasTileGridSegment(geom, z) {
  const outlines = ranhOutlineFeatures(
    { type: 'Feature', properties: { cap: 'qhpk' }, geometry: geom },
    z,
    'full'
  );
  for (const feat of outlines) {
    const coords = feat.geometry?.coordinates || [];
    for (let i = 0; i < coords.length - 1; i++) {
      const a = coords[i];
      const b = coords[i + 1];
      if (segmentOnTileGrid(a[0], a[1], b[0], b[1], z)) return true;
    }
  }
  return false;
}

const z = 16;
const lng0 = 107.584;
const lat0 = 16.468;
const [x0, y0] = lngLatToTilePx(lng0, lat0, z);
const tx = Math.floor(x0 / TILE_EXTENT);
const ty = Math.floor(y0 / TILE_EXTENT);
const ox = tx * TILE_EXTENT;
const oy = ty * TILE_EXTENT;
const midX = ox + TILE_EXTENT;

const pxToLL = (x, y) => tilePxToLngLat(x, y, z);
const y1 = oy + 400;
const y2 = oy + 2000;
// Hai nua bang nhau (nhu hai tile cung zoom): pickBestLotPieces khong nuot mot nua.
const xL = midX - 1500;
const xR = midX + 1500;

const leftRing = [
  [xL, y1], [midX, y1], [midX, y2], [xL, y2], [xL, y1]
].map(([x, y]) => pxToLL(x, y));

const rightRing = [
  [midX, y1], [xR, y1], [xR, y2], [midX, y2], [midX, y1]
].map(([x, y]) => pxToLL(x, y));

const props = { ma_do_an: 'demo-slug', cap: 'qhpk', loai_dat: 'RANH' };
const leftPiece = {
  type: 'Feature',
  id: 'demo-slug',
  properties: props,
  geometry: { type: 'Polygon', coordinates: [leftRing] }
};
const rightPiece = {
  type: 'Feature',
  id: 'demo-slug',
  properties: props,
  geometry: { type: 'Polygon', coordinates: [rightRing] }
};

assert.ok(
  outlineHasTileGridSegment(leftPiece.geometry, z),
  'một mảnh đơn phải còn cạnh trên lưới tile (mô phỏng lỗi cũ)'
);

const merged = mergeRanhPieces([leftPiece, rightPiece]);
assert.equal(merged?.type, 'Polygon', 'ghép hai mảnh thành một polygon');
assert.ok(
  !outlineHasTileGridSegment(merged, z),
  'outline full sau ghép không được có đoạn trên mép tile chia sẻ'
);

// Hai mảnh chung đỉnh đầu (góc cắt ô) vẫn phải giữ cả hai khi ghép lô.
const shared = leftRing[1];
const fragSW = {
  type: 'Feature',
  id: 'demo-slug',
  source: 'plan-qhpk_2000',
  properties: props,
  geometry: { type: 'Polygon', coordinates: [[shared, [xL, y1], [xL, y2], shared]] }
};
const fragNW = {
  type: 'Feature',
  id: 'demo-slug',
  source: 'plan-qhpk_2000',
  properties: props,
  geometry: { type: 'Polygon', coordinates: [[shared, [xL, y2], [midX, y2], [midX, y1], shared]] }
};
assert.notEqual(tileFragmentDedupKey(fragSW), tileFragmentDedupKey(fragNW));
const fakeMap = {
  querySourceFeatures: () => [fragSW, fragNW, { ...fragSW }]
};
const kept = queryLotPieces(fakeMap, fragSW, { sourceLayer: 'lots' });
assert.equal(kept.length, 2, 'không bỏ mảnh thứ hai chỉ vì trùng đỉnh đầu');

const qhpkSrc = read('public/js/maplibre/qhpkRanhGl.js');
assert.doesNotMatch(qhpkSrc, /querySourceFeatures\('plan-ranh_do_an'|pickBestLotPieces|unionLotGeometry/, 'qhpkRanhGl chỉ dùng polygon catalog đầy đủ (không ghép mảnh tile)');
assert.doesNotMatch(qhpkSrc, /out\.has\(slug\)/, 'qhpkRanhGl không bỏ mảnh tile thứ hai');

console.log('test-ranh-tile-seam: ok');