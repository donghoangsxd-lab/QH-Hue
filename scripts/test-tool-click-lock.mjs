/**
 * Regression: khóa click chọn đối tượng bản đồ khi đang phác thảo / đo diện tích / đo khoảng cách (ranh giới).
 * Source-level asserts (không cần trình duyệt).
 *
 *   node scripts/test-tool-click-lock.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const gate = read('public/js/maplibre/sketchSession.js');
assert.match(gate, /export function isMapClickLocked\(\)/, 'có cổng khóa click chung');
assert.match(gate, /return isSketchPaletteOpen\(\) \|\| isMeasureToolActive\(\)/, 'khóa khi phác thảo hoặc đang đo');
assert.match(gate, /'measure-distance', 'measure-area'/, 'khóa cho đo khoảng cách và đo diện tích');
assert.match(gate, /dataset\?\.tool/, 'đọc tool đang bật từ dataset.tool trên container bản đồ');

// tools ghi/xóa dataset.tool → khóa tự mở khi tắt tool đo.
const tools = read('public/js/maplibre/tools/index.js');
assert.match(tools, /container\.dataset\.tool = tool;/, 'activate ghi dataset.tool');
assert.match(tools, /delete container\.dataset\.tool;/, 'deactivate xóa dataset.tool');
assert.match(tools, /getItems: \(\) => state\.items\.slice\(\)/, 'có getItems để xét phép đo đang chỉnh đỉnh');
// Click của chính tool (vẽ/đo) không bị cổng khóa chặn.
assert.doesNotMatch(tools, /isMapClickLocked\(\)\) return/, 'tool phác thảo/đo vẫn nhận click của chính nó');

const guarded = [
  'public/js/maplibre/lotClick.js',
  'public/js/maplibre/lots/index.js',
  'public/js/maplibre/qhcRoadsGl.js',
  'public/js/maplibre/gt25GisGl.js',
  'public/js/maplibre/axesUi.js',
  'public/js/maplibre/cadastreGl.js',
  'public/js/maplibre/schemeBridgeGl.js',
  'public/js/maplibre/adjustGl.js',
  'public/js/maplibre/bridgeLayer.js',
  'public/js/maplibre/buildings3d/popup.js',
  'public/js/maplibre/cadPreviewGl.js',
  'public/js/maplibre/contextMenuGl.js',
  'public/js/maplibre/htPieCluster.js',
  'public/js/maplibre/infra/index.js',
  'public/js/maplibre/osmOpenGl.js',
  'public/js/maplibre/projectReviewGl.js',
  'public/js/maplibre/qhctPhanLoGl.js',
  'public/js/maplibre/violateGl.js',
  'public/js/maplibre/basinGl.js',
  'public/js/maplibre/chamDiemGl.js',
  'public/js/mapContext.js'
];
for (const f of guarded) {
  const src = read(f);
  assert.match(src, /import \{ isMapClickLocked \} from '[^']*sketchSession\.js'/, f + ': import isMapClickLocked');
  assert.match(src, /if \(isMapClickLocked\(\)\) return;/, f + ': chặn click khi khóa');
  assert.doesNotMatch(src, /isSketchSessionActive\(\)/, f + ': không còn cổng chỉ-phác-thảo');
}

// Ranh đồ án (schemeBridge) từng không bị chặn: click chọn đồ án + zoom ra ranh giới.
const bridge = read('public/js/maplibre/schemeBridgeGl.js');
const ranh = bridge.slice(bridge.indexOf('function onRanhClick(e)'));
assert.ok(ranh.indexOf('isMapClickLocked()') < ranh.indexOf('queryRenderedFeatures'), 'schemeBridge chặn trước khi dò ranh');

// Hành vi cổng khóa với DOM giả.
const store = {};
function makeDoc({ paletteOpen = false, tool = null } = {}) {
  return {
    getElementById: (id) => (id === 'sketchPalette'
      ? { hidden: !paletteOpen }
      : null),
    querySelectorAll: () => (tool ? [{ dataset: { tool } }] : [])
  };
}
globalThis.getComputedStyle = () => ({ display: 'block', visibility: 'visible' });
const mod = await import('../public/js/maplibre/sketchSession.js');
const cases = [
  [{}, false],
  [{ paletteOpen: true }, true],
  [{ tool: 'measure-area' }, true],
  [{ tool: 'measure-distance' }, true],
  [{ tool: 'sketch-polygon' }, false],
  [{ tool: 'select' }, false],
  [{ tool: 'edit-vertices' }, false]
];
for (const [opts, want] of cases) {
  globalThis.document = makeDoc(opts);
  globalThis.window = { __maplibreTools: { getTool: () => opts.tool || null, getSelectedId: () => 'm1', getItems: () => [{ id: 'm1', tool: 'polyline' }] } };
  assert.equal(mod.isMapClickLocked(), want, 'khóa ' + JSON.stringify(opts));
}
globalThis.document = makeDoc({ tool: 'edit-vertices' });
globalThis.window = { __maplibreTools: { getTool: () => 'edit-vertices', getSelectedId: () => 'm1', getItems: () => [{ id: 'm1', tool: 'measure-area' }] } };
assert.equal(mod.isMapClickLocked(), true, 'chỉnh đỉnh phép đo diện tích vẫn khóa');
globalThis.document = makeDoc({});
globalThis.window = {};
assert.equal(mod.isMapClickLocked(), false, 'tắt tool → mở lại click');

console.log('test-tool-click-lock: OK');
