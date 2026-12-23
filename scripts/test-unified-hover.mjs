#!/usr/bin/env node
/**
 * Pure-Node: hover hệ thống — một motif viền sáng mỏng + wiring nhóm lớp.
 *   node scripts/test-unified-hover.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HOVER_MOTIF,
  HOVER_SRC,
  HOVER_LAYER,
  HOVER_GROUPS,
  hoverLineHaloPaint,
  hoverLinePaint,
  hoverPointPaint,
  wireUnifiedHoverGl,
  clearUnifiedHover,
  isGisFeatureHover,
  bindLotsHoverHandler
} from '../public/js/maplibre/hoverHighlightGl.js';
import { resolveMapCursor } from '../public/js/maplibre/tools/mapCursors.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

const mod = read('public/js/maplibre/hoverHighlightGl.js');
const wireBoot = read('public/js/maplibre/wireBoot.js');
const tools = read('public/js/maplibre/tools/index.js');
const sources = read('public/js/maplibre/tools/sources.js');
const cursors = read('public/js/maplibre/tools/mapCursors.js');
const lots = read('public/js/maplibre/lots/index.js');
const planning = read('public/js/maplibre/planning.js');
const invest = read('public/js/maplibre/investHoverGl.js');
const css = read('public/css/style.css');

// —— Motif duy nhất ——
assert.equal(HOVER_MOTIF.HALO_COLOR, 'rgba(255,255,255,0.45)');
assert.equal(HOVER_MOTIF.HALO_WIDTH, 4);
assert.ok(HOVER_MOTIF.LINE_COLOR === '#e0f2fe' || HOVER_MOTIF.LINE_COLOR === '#ffffff');
assert.equal(HOVER_MOTIF.LINE_WIDTH, 1.6);
assert.equal(HOVER_MOTIF.POINT_STROKE, '#ffffff');
assert.equal(HOVER_MOTIF.POINT_STROKE_WIDTH, 1.8);
assert.match(mod, /HOVER_MOTIF/, 'export HOVER_MOTIF');
assert.match(mod, /qh-unified-hover/, 'source GeoJSON thống nhất');
assert.equal(HOVER_SRC, 'qh-unified-hover');
assert.ok(HOVER_LAYER.polyHalo && HOVER_LAYER.polyLine && HOVER_LAYER.point);

const halo = hoverLineHaloPaint();
assert.equal(halo['line-width'], 4);
assert.equal(halo['line-color'], 'rgba(255,255,255,0.45)');
const line = hoverLinePaint();
assert.equal(line['line-width'], 1.6);
const pt = hoverPointPaint();
assert.equal(pt['circle-stroke-width'], 1.8);

// —— Nhóm lớp clickable được đăng ký ——
const requiredGroups = [
  'sketch', 'lots', 'gtHtkt', 'qhcRoads', 'gt25',
  'cadastre', 'adminUrban', 'boundariesProjects', 'invest'
];
for (const g of requiredGroups) {
  assert.ok(HOVER_GROUPS[g], `HOVER_GROUPS.${g}`);
}
assert.match(mod, /HOVER_GROUPS\.lots|lots-sdd-dccb/, 'lô SDĐ/ĐCCB');
assert.match(mod, /gt-htkt|collectHtktPickLayerIds|qhcRoadPriorityHitIds/, 'GT/HTKT + QHC roads');
assert.match(mod, /gt25-bridge-hit|gt25-hub-circle/, 'gt25 gis');
assert.match(mod, /base-cadastre|cadastreGlLayerIds/, 'cadastre');
assert.match(mod, /overlay-admin|axis-urban/, 'admin/urban');
assert.match(mod, /axis-qhct-catalog-ranh|plan-ranh_do_an|boundaries-projects/, 'ranh/đồ án');
assert.match(mod, /infra-invest-fill/, 'invest');
assert.match(mod, /tools-fill|HOVER_GROUPS\.sketch/, 'sketch group');

// —— Wiring boot + lots + sketch ——
assert.match(wireBoot, /wireUnifiedHoverGl/, 'wireBoot gắn unified hover');
assert.match(wireBoot, /hoverHighlightGl\.js/, 'import hoverHighlightGl');
assert.match(lots, /bindLotsHoverHandler/, 'lots gắn callback feature-state');
assert.match(lots, /hoverHighlightGl/, 'lots import hoverHighlightGl');
assert.doesNotMatch(lots, /map\.on\('mousemove',\s*onMove\)/, 'lots không còn mousemove hover riêng');
assert.match(tools, /clearUnifiedHover/, 'sketch clear GIS khi hover sketch');
assert.match(tools, /isGisFeatureHover|featureHover/, 'tools syncCursor nhận featureHover');
assert.match(tools, /syncCursor,/, 'tools export syncCursor');
assert.match(cursors, /featureHover/, 'mapCursors.featureHover → pointer');
assert.match(sources, /rgba\(255,255,255,0\.45\)/, 'sketch halo cùng motif');
assert.match(sources, /1\.8/, 'sketch point stroke ~1.8 khi hover');
assert.match(planning, /highlight-halo|#e0f2fe|1\.6/, 'planning highlight = motif');
assert.match(invest, /hoverHighlightGl|Viền sáng mỏng do hoverHighlightGl/, 'invest nhường outline');
assert.doesNotMatch(invest, /fill-color': '#ff66ff'/, 'invest bỏ tô magenta hover');
assert.match(css, /rgba\(255,\s*255,\s*255,\s*0\.45\)|#e0f2fe/, 'Leaflet CSS cùng motif');

// —— rAF + dedupe + drag skip ——
assert.match(mod, /requestAnimationFrame/, 'throttle rAF');
assert.match(mod, /if \(key === lastKey\)/, 'dedupe setData theo identity');
assert.match(mod, /dragstart|mapDragging/, 'bỏ hit-test khi drag');
assert.match(mod, /isMapClickLocked|DRAW_CURSOR_TOOLS|toolsBlocking/, 'nhường draw/lock');
assert.match(mod, /trafficWashOn/, 'lô tôn trọng traffic wash');
assert.match(mod, /sketchOwnsHover|getHoveredId/, 'không double-highlight với sketch');
assert.equal(typeof wireUnifiedHoverGl, 'function');
assert.equal(typeof clearUnifiedHover, 'function');
assert.equal(typeof isGisFeatureHover, 'function');
assert.equal(typeof bindLotsHoverHandler, 'function');

// —— Cursor precedence ——
assert.equal(resolveMapCursor({ featureHover: true }), 'pointer');
assert.equal(resolveMapCursor({ tool: 'measure-distance', featureHover: true }), 'crosshair');
// draw/pan: khi đang pan, unified clear hover trước — mapPanning đơn = grabbing
assert.equal(resolveMapCursor({ mapPanning: true }), 'grabbing');
assert.equal(resolveMapCursor({ hoveredId: 's1', featureHover: true }), 'pointer');

console.log('test-unified-hover: OK');
