#!/usr/bin/env node
/**
 * Unit: tạo chữ phác thảo, chọn + xóa một đối tượng (logic thuần + mock map tối thiểu).
 *   node scripts/maplibre-tools/test-sketch-edit.mjs
 */
import assert from 'node:assert/strict';
import {
  makeTextItem,
  deleteItemById,
  createHistory,
  applyItemStyle,
  translatePts,
  cloneItems,
  textHtml
} from '../../public/js/maplibre/tools/sketchModel.js';
import { TOOL_ALIASES } from '../../public/js/maplibre/tools/constants.js';
import { toSketchItems, buildKml } from '../../public/js/maplibre/tools/exportCad.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// --- model: tạo text ---
const txt = makeTextItem({
  id: 't1',
  lng: 107.59,
  lat: 16.463,
  text: 'Phường Thuận Hóa',
  color: '#f43f5e',
  sizePx: 16,
  bold: true
});
assert.equal(txt.tool, 'text');
assert.equal(txt.text, 'Phường Thuận Hóa');
assert.equal(txt.pts.length, 1);
assert.equal(txt.bold, true);
assert.match(textHtml(txt.text, txt.color, txt.sizePx, txt), /Phường Thuận Hóa/);
assert.match(textHtml(txt.text, txt.color, txt.sizePx, txt), /font-weight:700/);

// --- chọn + xóa ---
const poly = {
  id: 'p1',
  tool: 'polygon',
  kind: 'sketch',
  pts: [
    { lng: 107.58, lat: 16.46 },
    { lng: 107.581, lat: 16.46 },
    { lng: 107.581, lat: 16.461 }
  ],
  color: '#22d3ee'
};
let items = [txt, poly];
assert.equal(items.length, 2);
items = deleteItemById(items, 't1');
assert.equal(items.length, 1);
assert.equal(items[0].id, 'p1');
items = deleteItemById(items, 'p1');
assert.equal(items.length, 0);

// --- undo 1 bước (record trước khi đổi) ---
const hist = createHistory(20);
items = [poly];
hist.record(items); // snapshot trước khi thêm chữ
items = [...items, txt];
assert.equal(hist.canUndo(), true);
const prev = hist.undo(items);
assert.equal(prev.length, 1);
assert.equal(prev[0].id, 'p1');
const again = hist.redo(prev);
assert.equal(again.length, 2);
assert.equal(again[1].tool, 'text');

// --- style + di chuyển ---
const styled = applyItemStyle(cloneItems([poly])[0], { color: '#a3e635', weight: 5, opacity: 0.5, dash: true });
assert.equal(styled.color, '#a3e635');
assert.equal(styled.weight, 5);
assert.equal(styled.opacity, 0.5);
assert.equal(styled.dash, true);
const moved = translatePts(poly.pts, 0.001, -0.002);
assert.ok(Math.abs(moved[0].lng - 107.581) < 1e-9);
assert.ok(Math.abs(moved[0].lat - 16.458) < 1e-9);

// --- alias text ---
assert.equal(TOOL_ALIASES.text, 'sketch-text');
assert.equal(TOOL_ALIASES['sketch-text'], 'sketch-text');

// --- xuất KML gồm chữ ---
const kml = buildKml(toSketchItems([txt, poly]));
assert.match(kml, /<kml /);
assert.match(kml, /sketch-text/);
assert.match(kml, /Phường Thuận Hóa/);

// --- wiring / API surface trong source ---
const indexSrc = fs.readFileSync(path.join(root, 'public/js/maplibre/tools/index.js'), 'utf8');
assert.match(indexSrc, /sketch-text/);
assert.match(indexSrc, /createTextOverlay/);
assert.match(indexSrc, /deleteSelected/);
assert.match(indexSrc, /setSessionActive/);
assert.match(indexSrc, /function undo|undo\(\)/);

const wireSrc = fs.readFileSync(path.join(root, 'public/js/maplibre/toolbarWire.js'), 'utf8');
assert.match(wireSrc, /text:\s*'sketch-text'/);
assert.doesNotMatch(wireSrc, /Chữ trên MapLibre đang bổ sung/);

console.log('ok test-sketch-edit (text + select/delete + undo + kml)');
