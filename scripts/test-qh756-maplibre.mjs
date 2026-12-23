#!/usr/bin/env node
/**
 * Unit: QH756 MapLibre — click layer list, opacity paint, chú giải viền giai đoạn, lọc mép tile.
 * node scripts/test-qh756-maplibre.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  outlineFeaturesFromPolygon,
  realLineStringsFromRing,
  lngLatToTilePx,
  tilePxToLngLat
} from '../public/js/maplibre/tileEdgeLine.js';
import { TILE_EXTENT, tileBuffer, isClipEdge } from '../public/js/qhpkTileOutline.js';
import { QH756_PICK_LAYERS } from '../public/js/maplibre/qh756Pick.js';
import {
  washFillOpacity,
  QH756_SLIDER_DEFAULT,
  LOT_FILL_FULL
} from '../public/js/tt16Symbols.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// --- Click: lớp 756 phải nằm trong danh sách query (không sửa planning.js) ---
assert.deepEqual(QH756_PICK_LAYERS, ['axis-qh756-sdd-fill']);
const lotsIdx = read('public/js/maplibre/lots/index.js');
assert.match(lotsIdx, /QH756_PICK_LAYERS/, 'lots/index nối QH756_PICK_LAYERS');
assert.match(lotsIdx, /qh756Pick\.js/);
assert.doesNotMatch(
  read('public/js/maplibre/planning.js'),
  /QH756_PICK_LAYERS/,
  'không sửa planning.js cho QH756 pick'
);
const axisSrc = read('public/js/maplibre/axisLayers.js');
assert.match(axisSrc, /axis-qh756-sdd-outline/, 'viền 756 dùng source outline riêng');
assert.match(axisSrc, /buildQh756OutlineFc|EMPTY_OUTLINE_FC/, 'outline từ GeoJSON gốc / EMPTY');
assert.match(axisSrc, /syncQh756Outlines/);
assert.match(axisSrc, /fill-outline-color': 'rgba\(0,0,0,0\)'/);
assert.match(axisSrc, /source: SRC\.qh756Outline/);
assert.match(axisSrc, /buffer:\s*64/, 'GeoJSON buffer 64');
assert.match(axisSrc, /indexQh756Features/, 'index geometry gốc khi load');
assert.match(axisSrc, /qh756PaintOpacity/);
assert.match(axisSrc, /axis-qh756-sdd-label/, 'có lớp nhãn mã loại đất');
assert.match(axisSrc, /data\/qh756\/labels\.json/);
assert.match(axisSrc, /minzoom:\s*QH756_LABEL_MIN_ZOOM/, 'nhãn minzoom ≥ 15 (QH756_LABEL_MIN_ZOOM)');
assert.match(axisSrc, /'text-allow-overlap':\s*false/, 'nhãn không allow-overlap');
assert.match(
  axisSrc,
  /setLayerZoomRange\(\s*LYR\.qh756Label\s*,\s*QH756_LABEL_MIN_ZOOM\s*,\s*24\s*\)/,
  'không nới nhãn về z0'
);
assert.doesNotMatch(
  axisSrc,
  /setLayerZoomRange\(\s*LYR\.qh756Label\s*,\s*0\s*,/,
  'qh756Label không setLayerZoomRange(..., 0, …)'
);
assert.match(read('public/js/maplibre/qh756Pick.js'), /qh756FullFeature/);
assert.match(read('public/js/maplibre/lots/index.js'), /qh756FullFeature/);

// --- Opacity: 100% = tô đặc (không × 0,80); khớp thanh ---
// axisLayers kéo mapGl / DOM — kiểm công thức từ nguồn + washFillOpacity.
function paintOpFromSrc(slider) {
  const s = Math.min(1, Math.max(0, Number(slider)));
  return {
    fill: washFillOpacity(s),
    line: washFillOpacity(0.7 * s)
  };
}
assert.match(axisSrc, /washFillOpacity\(ratio\)/);
assert.doesNotMatch(axisSrc, /Math\.max\(getLotOpacity\(\), 0\.5\) \* 0\.8/);
const at1 = paintOpFromSrc(1);
assert.equal(at1.fill, 1, 'QH756 100% = fill alpha 1 (không LOT_FILL_FULL)');
assert.ok(at1.fill > LOT_FILL_FULL, 'không kẹt 0,80 như lô TT16');
const at04 = paintOpFromSrc(0.4);
assert.ok(Math.abs(at04.fill - 0.4) < 1e-9, '40% → fill 0,4');
assert.equal(QH756_SLIDER_DEFAULT, 1);
assert.match(read('public/js/tt16Symbols.js'), /QH756_SLIDER_DEFAULT = 1/);
assert.match(read('public/js/maplibre/legendGl.js'), /(?:getLevel\(\)|level) === 'qh756'/);

// --- Chú giải: Viền giai đoạn chỉ khi QHC/QHPK/QHCT ---
const legend = read('public/js/legendPanel.js');
assert.match(legend, /PHASE_BORDER/);
assert.match(legend, /phaseBorderOn/);
assert.match(legend, /chk_projects/);
assert.match(legend, /!phaseBorderOn/);
assert.doesNotMatch(
  legend.slice(legend.indexOf('phaseBorderOn'), legend.indexOf('phaseBorderOn') + 400),
  /chk_qh756/,
  'PHASE_BORDER không gồm chk_qh756'
);
const ui = read('docs/ui-spec.md');
assert.match(ui, /Viền lô theo giai đoạn.*chỉ hiện khi đang bật lớp QHC, QHPK hoặc QHCT/s);

// --- tileEdgeLine vẫn lọc cạnh clip (dùng cho outline 756) ---
const z = 16;
const buffer = tileBuffer(z);
const lng0 = 107.584;
const lat0 = 16.468;
const [x0, y0] = lngLatToTilePx(lng0, lat0, z);
const tx = Math.floor(x0 / TILE_EXTENT);
const ty = Math.floor(y0 / TILE_EXTENT);
const ox = tx * TILE_EXTENT;
const oy = ty * TILE_EXTENT;
const cutLocal = [[-buffer, 100], [2000, 100], [2000, 3000], [-buffer, 3000], [-buffer, 100]];
assert.equal(isClipEdge(cutLocal[3], cutLocal[0], TILE_EXTENT, buffer), true);
const cutLngLat = cutLocal.map(([x, y]) => tilePxToLngLat(x + ox, y + oy, z));
const lines = realLineStringsFromRing(cutLngLat, z);
assert.ok(lines.length >= 1, 'lọc mép còn cạnh thật');
const feats = outlineFeaturesFromPolygon(
  { type: 'Feature', properties: { ma: 'ONT' }, geometry: { type: 'Polygon', coordinates: [cutLngLat] } },
  z
);
assert.ok(feats.length >= 1);
assert.equal(feats[0].properties.ma, 'ONT');

// SHELL_V đồng bộ
const shell = read('public/js/gbaVersion.js').match(/SHELL_V\s*=\s*'([^']+)'/)?.[1];
assert.equal(shell, '20261223z16');
assert.ok(read('public/index.html').includes(shell));
assert.ok(read('public/sw.js').includes(shell));

console.log('test-qh756-maplibre: ok');
