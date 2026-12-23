#!/usr/bin/env node
/**
 * Pure-Node: con trỏ GIS/CAD (CSS + resolveMapCursor).
 *   node scripts/test-map-cursors.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DRAW_CURSOR_TOOLS,
  MAP_CURSOR_CLASSES,
  resolveMapCursor
} from '../public/js/maplibre/tools/mapCursors.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const css = read('public/css/style.css');
const tools = read('public/js/maplibre/tools/index.js');
const cursors = read('public/js/maplibre/tools/mapCursors.js');
const leaflet = read('public/js/sketchLayer.js');

// —— CSS: idle MapLibre không còn grab mặc định ——
assert.match(css, /--cursor-cad-cross:\s*url\("data:image\/svg\+xml/, 'CSS biến crosshair CAD SVG');
assert.match(css, /--cursor-cad-snap:\s*url\("data:image\/svg\+xml/, 'CSS biến snap crosshair');
assert.match(css, /--cursor-cad-plus:\s*url\("data:image\/svg\+xml/, 'CSS biến plus midpoint');
assert.match(
  css,
  /\.maplibregl-map\s*>\s*\.maplibregl-canvas-container\.maplibregl-interactive[\s\S]{0,120}cursor:\s*default/,
  'MapLibre interactive idle = default (không grab)'
);
assert.doesNotMatch(
  css,
  /\.maplibregl-canvas-container\.maplibregl-interactive\s*\{[^}]*cursor:\s*grab\b/,
  'Không gán grab idle cho maplibregl-interactive trong style.css'
);
assert.match(css, /cursor:\s*var\(--cursor-cad-cross\)\s*!important/, 'draw/measure dùng CAD crosshair');
assert.match(css, /cursor:\s*var\(--cursor-cad-snap\)\s*!important/, 'snap dùng CAD snap cursor');
assert.match(css, /\.sketch-text-mode[\s\S]{0,200}cursor:\s*text\s*!important/, 'text tool = text');
assert.match(css, /map-cursor-move[\s\S]{0,120}cursor:\s*move\s*!important/, 'move ready = move');
assert.match(css, /sketch-dragging[\s\S]{0,120}cursor:\s*grabbing\s*!important/, 'đang kéo = grabbing');
assert.match(css, /map-cursor-pointer[\s\S]{0,200}cursor:\s*pointer\s*!important/, 'hover sketch = pointer');
assert.match(css, /sketch-handle-vertex-hover[\s\S]{0,120}cursor:\s*grab\s*!important/, 'hover đỉnh = grab');
assert.match(css, /sketch-handle-mid-hover[\s\S]{0,160}cursor:\s*var\(--cursor-cad-plus\)/, 'hover mid = plus');
assert.match(css, /\.leaflet-container\.leaflet-grab[\s\S]{0,200}cursor:\s*default/, 'Leaflet grab → default');
assert.match(css, /\.leaflet-dragging\s+\.leaflet-grab[\s\S]{0,200}cursor:\s*grabbing/, 'Leaflet pan = grabbing');
assert.match(css, /#map\.sketch-mode/, 'có #map.sketch-mode');
assert.match(css, /cursor:\s*var\(--cursor-cad-cross\)\s*!important/, 'sketch/measure dùng --cursor-cad-cross');
assert.match(css, /\.sketch-handle-vertex\s*\{[^}]*cursor:\s*grab/, 'DOM vertex grab');
assert.match(css, /\.sketch-handle-mid\s*\{[^}]*--cursor-cad-plus/, 'DOM mid plus');

// —— Helper + wiring ——
assert.match(cursors, /function resolveMapCursor/, 'resolveMapCursor');
assert.match(cursors, /function applyMapCursor/, 'applyMapCursor');
assert.match(cursors, /function bindMapPanCursor/, 'bindMapPanCursor');
assert.match(cursors, /clearInlineCanvasCursor|canvas\.style\.cursor\s*=\s*''/, 'xóa inline canvas cursor');
assert.match(tools, /from '\.\/mapCursors\.js'/, 'tools import mapCursors');
assert.match(tools, /function syncCursor\(/, 'tools syncCursor');
assert.match(tools, /bindMapPanCursor\(map,\s*container/, 'tools gắn pan cursor');
assert.match(tools, /setSketchSnapped\(container/, 'tools sketch-snapped khi snap');
assert.match(leaflet, /sketch-snapped/, 'Leaflet sync sketch-snapped');
assert.match(leaflet, /sketch-dragging/, 'Leaflet sketch-dragging khi kéo hình');

assert.ok(DRAW_CURSOR_TOOLS.has('measure-distance'));
assert.ok(DRAW_CURSOR_TOOLS.has('sketch-polygon'));
assert.ok(MAP_CURSOR_CLASSES.includes('map-cursor-pointer'));
assert.ok(MAP_CURSOR_CLASSES.includes('sketch-snapped'));

// —— Precedence ——
assert.equal(resolveMapCursor({ draggingHandle: { role: 'vertex' } }), 'dragging');
assert.equal(resolveMapCursor({ moving: true, sketchDragging: true }), 'dragging');
assert.equal(resolveMapCursor({ moving: true }), 'move');
assert.equal(resolveMapCursor({ moveReady: true }), 'move');
assert.equal(resolveMapCursor({ tool: 'measure-distance' }), 'crosshair');
assert.equal(resolveMapCursor({ tool: 'sketch-line', snapped: true }), 'snap');
assert.equal(resolveMapCursor({ tool: 'sketch-text' }), 'text');
assert.equal(resolveMapCursor({ textMode: true }), 'text');
assert.equal(resolveMapCursor({ handleHover: 'vertex' }), 'grab');
assert.equal(resolveMapCursor({ handleHover: 'mid' }), 'plus');
assert.equal(resolveMapCursor({ hoveredId: 'a', selectedId: 'a' }), 'move');
assert.equal(resolveMapCursor({ hoveredId: 'a', selectedId: 'b' }), 'pointer');
assert.equal(resolveMapCursor({ hoveredId: 'a' }), 'pointer');
assert.equal(resolveMapCursor({ featureHover: true }), 'pointer');
assert.equal(resolveMapCursor({ mapPanning: true }), 'grabbing');
assert.equal(resolveMapCursor({}), 'default');
// draw thắng hover
assert.equal(resolveMapCursor({ tool: 'sketch-polygon', hoveredId: 'x' }), 'crosshair');
assert.equal(resolveMapCursor({ tool: 'sketch-polygon', featureHover: true }), 'crosshair');
// sketch hoveredId thắng GIS featureHover về precedence (cả hai → pointer)
assert.equal(resolveMapCursor({ hoveredId: 'a', featureHover: true }), 'pointer');
// dragging thắng draw
assert.equal(resolveMapCursor({ tool: 'sketch-polygon', draggingHandle: true }), 'dragging');
assert.match(cursors, /featureHover/, 'mapCursors nhận featureHover từ hoverHighlightGl');

console.log('test-map-cursors: OK');
