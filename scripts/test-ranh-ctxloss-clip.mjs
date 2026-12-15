#!/usr/bin/env node
/**
 * Ranh ghép từ mảnh PMTiles (thiếu tile lân cận / turf CDN chưa sẵn / tile lỗi khi nhiều tab):
 * outline 'merged' không còn đoạn trên mép clip ô (lưới k×4096 hoặc mép buffer).
 * node scripts/test-ranh-ctxloss-clip.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TILE_EXTENT, tileBuffer } from '../public/js/qhpkTileOutline.js';
import {
  lngLatToTilePx,
  tilePxToLngLat,
  ranhOutlineFeatures,
  isTileClipSegment,
  tileZoomCandidates
} from '../public/js/maplibre/tileEdgeLine.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const z = 15;
const [x0, y0] = lngLatToTilePx(107.584, 16.468, z);
const ox = Math.floor(x0 / TILE_EXTENT) * TILE_EXTENT;
const oy = Math.floor(y0 / TILE_EXTENT) * TILE_EXTENT;
const buf = tileBuffer(z);
const ll = (x, y) => tilePxToLngLat(x, y, z);

function ringOf(pts) {
  return [...pts, pts[0]].map(([x, y]) => ll(x, y));
}
function segs(feats) {
  const out = [];
  for (const f of feats) {
    const c = f.geometry.coordinates;
    for (let i = 0; i < c.length - 1; i += 1) out.push([c[i], c[i + 1]]);
  }
  return out;
}
const zooms = tileZoomCandidates(z);
const clipCount = (feats) => segs(feats).filter(([a, b]) => isTileClipSegment(a, b, zooms)).length;

// 1) Mảnh bị cắt ở mép lưới ô (x = ox + 4096) và mép buffer phải (x = ox + 4096 + buf), cạnh thật còn lại.
for (const clipX of [ox + TILE_EXTENT, ox + TILE_EXTENT + buf, ox - buf]) {
  const left = clipX > ox + 100 ? ox + 1000 : ox - buf;
  const right = clipX > ox + 100 ? clipX : ox + 1500;
  const piece = {
    type: 'Feature',
    properties: { cap: 'qhpk', source: 'ranh_do_an' },
    geometry: {
      type: 'Polygon',
      coordinates: [ringOf([[left, oy + 500], [right, oy + 500], [right, oy + 2500], [left, oy + 2500]])]
    }
  };
  const full = ranhOutlineFeatures({ ...piece, properties: { cap: 'qhpk' } }, z, 'full');
  assert.ok(clipCount(full) > 0, 'ring full phải có cạnh mép clip (mô phỏng lỗi)');
  const merged = ranhOutlineFeatures(piece, z, 'merged');
  assert.equal(clipCount(merged), 0, 'merged không còn đoạn mép clip');
  assert.ok(segs(merged).length >= 3, 'còn đủ cạnh thật (3 cạnh)');
  // source === 'ranh_do_an' tự áp dụng cả khi gọi mode 'full'.
  assert.equal(clipCount(ranhOutlineFeatures(piece, z, 'full')), 0, 'source ranh_do_an tự lọc');
}

// 2) Ranh catalog (không phải ranh_do_an) vẫn full ring, không mất cạnh nào.
const catalog = {
  type: 'Feature',
  properties: { source: 'catalog' },
  geometry: {
    type: 'Polygon',
    coordinates: [ringOf([[ox + 100, oy + 100], [ox + TILE_EXTENT, oy + 100], [ox + TILE_EXTENT, oy + 900], [ox + 100, oy + 900]])]
  }
};
assert.equal(segs(ranhOutlineFeatures(catalog, z, 'full')).length, 4, 'catalog giữ đủ 4 cạnh');

// 3) Lô trọn trong ô (không chạm mép clip) giữ nguyên vòng khép kín.
const inner = {
  type: 'Feature',
  properties: { source: 'ranh_do_an' },
  geometry: {
    type: 'Polygon',
    coordinates: [ringOf([[ox + 800, oy + 800], [ox + 2000, oy + 800], [ox + 2000, oy + 1700], [ox + 800, oy + 1700]])]
  }
};
assert.equal(segs(ranhOutlineFeatures(inner, z, 'merged')).length, 4, 'lô trong ô giữ 4 cạnh');

// 4) Wiring: planning.js dùng mode merged; các ranh catalog-fallback tự lọc theo source.
assert.doesNotMatch(read('public/js/maplibre/planning.js'), /'merged'/, 'planning không còn dựng ranh từ mảnh tile');

console.log('test-ranh-ctxloss-clip OK');
