#!/usr/bin/env node
/**
 * Unit: lọc cạnh clip tile cho viền MapLibre (parity Leaflet qhpkTileOutline).
 * node scripts/test-tile-edge-line.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TILE_EXTENT,
  tileBuffer,
  isClipEdge,
  realRuns
} from '../public/js/qhpkTileOutline.js';
import {
  lngLatToTilePx,
  tilePxToLngLat,
  fitTileOrigin,
  realLineStringsFromRing,
  realLineStringsFromGeom,
  outlineFeaturesFromPolygon,
  ringLineFeaturesFromGeom,
  ranhOutlineFeatures,
  segmentOnTileGrid,
  tileFragmentDedupKey
} from '../public/js/maplibre/tileEdgeLine.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const z = 16;
const buffer = tileBuffer(z);
assert.equal(buffer, 64);

// Roundtrip lng/lat ↔ tile px (Huế trung tâm).
const lng0 = 107.584, lat0 = 16.468;
const [x0, y0] = lngLatToTilePx(lng0, lat0, z);
const [lng1, lat1] = tilePxToLngLat(x0, y0, z);
assert.ok(Math.abs(lng1 - lng0) < 1e-7, 'roundtrip lng');
assert.ok(Math.abs(lat1 - lat0) < 1e-7, 'roundtrip lat');

// Vòng local có cạnh clip trái (giống test-qhpk-tiles).
const cutLocal = [[-buffer, 100], [2000, 100], [2000, 3000], [-buffer, 3000]];
assert.equal(isClipEdge(cutLocal[3], cutLocal[0], TILE_EXTENT, buffer), true);
const runs = realRuns(cutLocal, TILE_EXTENT, buffer);
assert.equal(runs.length, 1);
assert.equal(runs[0].closed, false);

// Đưa vòng đó ra lng/lat thuộc một ô Huế rồi lọc lại.
const tx = Math.floor(x0 / TILE_EXTENT);
const ty = Math.floor(y0 / TILE_EXTENT);
const ox = tx * TILE_EXTENT;
const oy = ty * TILE_EXTENT;
const cutLngLat = cutLocal.map(([x, y]) => tilePxToLngLat(x + ox, y + oy, z));
// Đóng vòng
cutLngLat.push(cutLngLat[0]);
const lines = realLineStringsFromRing(cutLngLat, z);
assert.ok(lines.length >= 1, 'phải còn cạnh thật sau lọc');
for (const line of lines) {
  assert.equal(line.type, 'LineString');
  assert.ok(line.coordinates.length >= 2);
}

// Polygon đầy đủ trong ô (không chạm mép) → 1 vòng đóng.
const wholeLocal = [[10, 10], [20, 10], [20, 30], [10, 30], [10, 10]];
const wholeLngLat = wholeLocal.map(([x, y]) => tilePxToLngLat(x + ox, y + oy, z));
const wholeLines = realLineStringsFromRing(wholeLngLat, z);
assert.equal(wholeLines.length, 1);
assert.ok(wholeLines[0].coordinates.length >= 4);

// fitTileOrigin chọn đúng ô chứa mảnh clip.
const world = cutLocal.map(([x, y]) => [x + ox, y + oy]);
const origin = fitTileOrigin(world, z);
assert.equal(origin.ox, ox);
assert.equal(origin.oy, oy);

const geomLines = realLineStringsFromGeom({ type: 'Polygon', coordinates: [cutLngLat] }, z);
assert.ok(geomLines.length >= 1);

const feats = outlineFeaturesFromPolygon(
  { type: 'Feature', properties: { ink: '#abc' }, geometry: { type: 'Polygon', coordinates: [cutLngLat] } },
  z
);
assert.ok(feats.length >= 1);
assert.equal(feats[0].properties.ink, '#abc');
assert.equal(feats[0].geometry.type, 'LineString');

// planning.js không còn line trực tiếp trên source-layer polygon lô.
const planning = read('public/js/maplibre/planning.js');
assert.match(planning, /tileEdgeLine/, 'planning import tileEdgeLine');
assert.match(planning, /outlineSourceId|plan-\$\{slug\}-outline/, 'có nguồn outline GeoJSON');
assert.match(planning, /syncPlanOutlines/, 'đồng bộ viền đã lọc mép');
assert.doesNotMatch(
  planning,
  /id: ids\.line[\s\S]{0,120}'source-layer': sourceLayer/,
  'ids.line không gắn source-layer polygon PMTiles'
);
assert.doesNotMatch(
  planning,
  /id: ids\.ranh[\s\S]{0,120}'source-layer': sourceLayer/,
  'ids.ranh không gắn source-layer polygon PMTiles'
);
// Highlight chọn/hover: feature-state trên CÙNG vector source (đủ mọi tile; không GeoJSON clip).
assert.match(
  planning,
  /id: ids\.highlight[\s\S]{0,220}'source-layer': sourceLayer/,
  'ids.highlight gắn source-layer + feature-state (CB-135)'
);
assert.match(planning, /feature-state',\s*'selected'/, 'highlight đọc feature-state selected');
assert.match(planning, /tileFragmentDedupKey/, 'viền lô không dedup mỗi đỉnh đầu mảnh tile');
assert.match(planning, /'line-width': 0/, 'highlight vector không stroke mép cắt ô');

// Hai mảnh cùng đỉnh đầu nhưng khác bbox/số đỉnh → khóa khác; bản sao cùng hình → cùng khóa.
const fragA = {
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: [[[107.59, 16.46], [107.591, 16.46], [107.591, 16.461], [107.59, 16.46]]] }
};
const fragB = {
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: [[[107.59, 16.46], [107.5904, 16.4597], [107.5904, 16.46], [107.59, 16.46]]] }
};
assert.notEqual(tileFragmentDedupKey(fragA), tileFragmentDedupKey(fragB), 'hai mảnh chung đỉnh đầu không bị gộp');
assert.equal(tileFragmentDedupKey(fragA), tileFragmentDedupKey({ ...fragA }), 'cùng hình → cùng khóa');

const axes = read('public/js/maplibre/axisLayers.js');
assert.match(axes, /ranhOutlineFeatures|tileEdgeLine/, 'axisLayers dùng outline ranh');
assert.match(
  axes,
  /noOutlinePaint|fill-outline-color': 'rgba\(0,0,0,0\)'/,
  'vision fill tắt outline mặc định (tránh mép tile)'
);
assert.match(
  planning,
  /fill-outline-color': 'rgba\(0,0,0,0\)'/,
  'planning fill tắt outline mặc định'
);
assert.match(axes, /qhctRanhOutline|qhc10RanhOutline/, 'ranh catalog có nguồn LineString riêng');
assert.match(axes, /loadQhc10CoreBoundary|urls\.frame/, 'QHC10 trung tâm lấy ranh từ khung.json (parity Leaflet unionTv)');
assert.match(axes, /ranhOutlineFeatures\(f,\s*14,\s*'full'\)/, 'QHC10/QHCT outline luôn mode full (không clipped)');
assert.match(axes, /schemeRanhBeforeId|ANCHOR\.labels/, 'ranh QH neo trên admin, dưới labels');

// Polygon đầy đủ → LineString vòng (không lọc clip).
const fullPoly = {
  type: 'Polygon',
  coordinates: [[
    [107.58, 16.46], [107.581, 16.46], [107.581, 16.461], [107.58, 16.461], [107.58, 16.46]
  ]]
};
const ringFeats = ringLineFeaturesFromGeom(fullPoly, { ink: '#111' });
assert.equal(ringFeats.length, 1);
assert.equal(ringFeats[0].geometry.type, 'LineString');
assert.equal(ranhOutlineFeatures({ type: 'Feature', properties: { a: 1 }, geometry: fullPoly }, z, 'full').length, 1);

// Đoạn nằm đúng mép ô (x = k×4096) → segmentOnTileGrid true.
const [eLng0, eLat0] = tilePxToLngLat(ox, oy + 100, z);
const [eLng1, eLat1] = tilePxToLngLat(ox, oy + 2000, z);
assert.equal(segmentOnTileGrid(eLng0, eLat0, eLng1, eLat1, z), true);
assert.equal(segmentOnTileGrid(lng0, lat0, lng0 + 0.001, lat0 + 0.001, z), false);

// CB-135: ranh PMTiles ghép mảnh qua fullLot; highlight chọn dùng feature-state (vector).
assert.doesNotMatch(planning, /syncRanhOutlines/, 'planning không dựng nét ranh từ mảnh tile');
assert.doesNotMatch(planning, /from '\.\/lots\/fullLot/, 'planning không ghép mảnh tile cho ranh');
assert.ok(fs.existsSync(path.join(root, 'public/js/maplibre/tileEdgeLine.js')));

console.log('test-tile-edge-line: ok');
