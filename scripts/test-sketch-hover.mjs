#!/usr/bin/env node
/**
 * Pure-Node: hover highlight đối tượng phác thảo (MapLibre + Leaflet chrome).
 *   node scripts/test-sketch-hover.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const sources = read('public/js/maplibre/tools/sources.js');
const tools = read('public/js/maplibre/tools/index.js');
const text = read('public/js/maplibre/tools/textOverlay.js');
const leaflet = read('public/js/sketchLayer.js');
const css = read('public/css/style.css');

// MapLibre: thuộc tính hovered + sync chỉ khi đổi id
assert.match(sources, /\['get', 'hovered'\]/, 'sources.js đọc thuộc tính hovered');
assert.match(sources, /hovered.*0\.45|0\.45.*hovered|rgba\(255,255,255,0\.45\)/, 'halo hover motif hệ thống (opacity ~0.45)');
assert.match(tools, /hoveredId:\s*null/, 'state.hoveredId');
assert.match(tools, /function setHovered\(id\)/, 'setHovered');
assert.match(tools, /if \(state\.hoveredId === next\) return/, 'không sync khi hoveredId không đổi');
assert.match(tools, /function hoverBlocked\(\)/, 'hoverBlocked khi đang vẽ/kéo');
assert.match(tools, /updateHoverFromEvent/, 'mousemove → hover');
assert.match(tools, /clearHover\(\)/, 'clearHover');
assert.match(tools, /mouseleave.*onMapMouseLeave|onMapMouseLeave/, 'xóa hover khi rời map');
assert.match(tools, /hovered: it\.id === state\.hoveredId/, 'syncFeatures gắn hovered');
assert.match(tools, /texts\.sync\(state\.items, state\.selectedId, state\.hoveredId\)/, 'text sync nhận hoveredId');

// Chữ MapLibre
assert.match(text, /getHoveredId/, 'textOverlay hook getHoveredId');
assert.match(text, /onHover/, 'textOverlay hook onHover');
assert.match(text, /sketch-hover/, 'class sketch-hover trên chữ');
assert.match(text, /addEventListener\('mouseenter'/, 'chữ: mouseenter → hover');
assert.match(text, /addEventListener\('mouseleave'/, 'chữ: mouseleave → clear');
assert.match(text, /function sync\(items, selectedId, hoveredId\)/, 'sync(items, selectedId, hoveredId)');
assert.match(text, /function paintMarker\(row, selectedId, hoveredId\)/, 'paintMarker nhận hoveredId');

// Leaflet đã có hover; giữ clear khi bắt đầu di chuyển
assert.match(leaflet, /let hoverFg = null/, 'Leaflet hoverFg');
assert.match(leaflet, /function setHover\(fg\)/, 'Leaflet setHover');
assert.match(leaflet, /fg\.on\('mouseover'/, 'Leaflet mouseover → hover');
assert.match(leaflet, /setHover\(null\);\s*\n\s*if \(!itemPicked\(fg\)\) selectShape\(fg\)/, 'clear hover khi startMove');

// CSS: hover mềm hơn chọn
assert.match(css, /sketch-text-body\.sketch-hover/, 'CSS sketch-hover');
assert.match(css, /sketch-edge:not\(\.sketch-picked\)/, 'CSS hover ≠ selected');

// Hit test vẫn bắt được polygon/line (đầu vào hover)
const { hitSketchItemAt } = await import('../public/js/maplibre/tools/sketchHit.js');
const fakeMap = { project: ([lng, lat]) => ({ x: (lng - 107) * 100000, y: (17 - lat) * 100000 }) };
const poly = {
  id: 'p', tool: 'polygon', kind: 'sketch',
  pts: [
    { lng: 107.001, lat: 16.001 },
    { lng: 107.003, lat: 16.001 },
    { lng: 107.003, lat: 16.003 },
    { lng: 107.001, lat: 16.003 }
  ]
};
assert.equal(hitSketchItemAt(fakeMap, [poly], { lng: 107.002, lat: 16.002 })?.id, 'p');
const line = {
  id: 'l', tool: 'polyline', kind: 'sketch',
  pts: [{ lng: 107.01, lat: 16.01 }, { lng: 107.012, lat: 16.01 }]
};
assert.equal(hitSketchItemAt(fakeMap, [line], { lng: 107.011, lat: 16.01005 })?.id, 'l');
const circle = {
  id: 'c', tool: 'circle', kind: 'sketch',
  pts: [{ lng: 107.02, lat: 16.02 }, { lng: 107.021, lat: 16.02 }],
  ring: [
    [107.019, 16.019], [107.021, 16.019], [107.021, 16.021], [107.019, 16.021], [107.019, 16.019]
  ]
};
assert.equal(hitSketchItemAt(fakeMap, [circle], { lng: 107.02, lat: 16.02 })?.id, 'c');
const txt = { id: 't', tool: 'text', kind: 'sketch', pts: [{ lng: 107.03, lat: 16.03 }] };
assert.equal(hitSketchItemAt(fakeMap, [txt], { lng: 107.03005, lat: 16.03005 })?.id, 't');

console.log('test-sketch-hover: OK');
