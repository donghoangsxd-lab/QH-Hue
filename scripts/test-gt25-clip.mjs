#!/usr/bin/env node
/**
 * Chống tái phát CB-135: GT25 GeoJSON đầy đủ + ranh/outline full + highlight feature-state.
 * node scripts/test-gt25-clip.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ranhOutlineFeatures,
  ringLineFeaturesFromGeom,
  outlineFeaturesFromPolygon,
  countTileEdgeSegments
} from '../public/js/maplibre/tileEdgeLine.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// --- Nguồn giaothong đủ feature (không clip) ---
for (const scale of ['25', '10']) {
  const rel = `public/data/qhc2045/giaothong${scale}.json`;
  const j = JSON.parse(read(rel));
  const feats = j.features || [];
  assert.ok(feats.length > 50, `gt${scale} phải có nhiều đoạn tuyến`);
  const roads = feats.filter((f) => f.properties?.L === 'b').length;
  const rails = feats.filter((f) => f.properties?.L === 's').length;
  assert.ok(roads > 0, `gt${scale} có đường bộ`);
  assert.ok(rails > 0, `gt${scale} có đường sắt`);
  for (const f of feats.slice(0, 20)) {
    assert.ok(f.geometry?.type === 'LineString' || f.geometry?.type === 'MultiLineString');
  }
}

// --- Module MapLibre GT tồn tại và export API ---
const roadsGl = read('public/js/maplibre/qhcRoadsGl.js');
assert.match(roadsGl, /export function initQhcRoadsGl/);
assert.match(roadsGl, /export function refreshGt25Roads/);
assert.match(roadsGl, /export function countRenderedQhcRoads/);
assert.match(roadsGl, /tolerance:\s*0\.375/);
assert.doesNotMatch(roadsGl, /bbox|fitBounds.*filter|viewport.*clip/i);

// --- axesUi gắn GT + ranh QHPK catalog ---
const axes = read('public/js/maplibre/axesUi.js');
assert.match(axes, /initQhcRoadsGl/);
assert.match(axes, /ensureQhpkCatalogRanh/);
assert.match(axes, /countQhpkRanhProjects/);
assert.match(axes, /level === 'qhpk'/);

// --- planning: highlight feature-state trên vector source ---
const planning = read('public/js/maplibre/planning.js');
assert.match(planning, /feature-state',\s*'selected'/);
// Ranh PMTiles không còn nét dựng từ mảnh tile (xem test-ranh-layer.mjs).
assert.doesNotMatch(planning, /syncRanhOutlines/);
assert.match(planning, /ringLinesDropClipEdges/);
assert.match(planning, /source:\s*sid/); // highlight dùng vector sid
assert.match(planning, /'source-layer':\s*sourceLayer/);

// --- Ranh full: polygon chữ nhật không mất cạnh (mode full) ---
const rect = {
  type: 'Feature',
  properties: { id: 'demo', cap: 'qhpk' },
  geometry: {
    type: 'Polygon',
    coordinates: [[
      [107.54, 16.47],
      [107.60, 16.47],
      [107.60, 16.52],
      [107.54, 16.52],
      [107.54, 16.47]
    ]]
  }
};
const fullLines = ranhOutlineFeatures(rect, 14, 'full');
assert.ok(fullLines.length >= 1, 'ranh full phải còn ring');
const fullPts = fullLines.reduce((n, f) => n + (f.geometry?.coordinates?.length || 0), 0);
assert.ok(fullPts >= 5, 'ring khép kín ≥5 điểm');

// clipped trên hình chữ nhật trùng lưới có thể ra 0 — đó là lý do regress #328
const clipped = outlineFeaturesFromPolygon(rect, 14, { id: 'demo' });
// Không bắt clipped === 0 (phụ thuộc lưới); chỉ đảm bảo full > clipped khi clipped rỗng
if (!clipped.length) {
  assert.ok(fullLines.length > 0, 'full cứu ranh khi clipped rỗng');
}

const ring = ringLineFeaturesFromGeom(rect.geometry, { role: 'sel' });
assert.equal(ring.length, 1);
assert.equal(ring[0].geometry.type, 'LineString');

// --- lots: hover/chọn vẽ GeoJSON đã ghép, không stroke polygon tile ---
const lotsIdx = read('public/js/maplibre/lots/index.js');
assert.match(lotsIdx, /outlineLineFeats\(map, hoverFeat, 'hover'\)/);
assert.match(lotsIdx, /ringLinesDropClipEdges/);
assert.match(lotsIdx, /feature-state/);

// --- qhpkRanhGl module ---
const qhpk = read('public/js/maplibre/qhpkRanhGl.js');
assert.match(qhpk, /ensureQhpkCatalogRanh/);
assert.match(qhpk, /#ef4444/);
assert.match(qhpk, /ranhOutlineFeatures\(f,\s*14,\s*'full'\)/);

// countTileEdgeSegments API còn (soak/shot dùng)
assert.equal(typeof countTileEdgeSegments, 'function');

console.log('test-gt25-clip: ok');
