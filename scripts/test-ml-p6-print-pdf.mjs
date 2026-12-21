/**
 * Regression test: Batch P6 MapLibre — In PDF khổ A3–4A0 (parity Leaflet printLayout).
 * Chạy: node scripts/test-ml-p6-print-pdf.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Stub tối thiểu cho printVector.js top-level colorCtx khi chạy trong Node
if (typeof globalThis.document === 'undefined') {
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({ fillStyle: '#000', fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) })
    }),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');

const {
  PAPERS, FRAME_LABEL, chromeScale, sheetOf, sheetOfDual, computePrintPixels, cloneLiveStyle
} = await import('../public/js/maplibre/printLayoutGl.js');
const { planTiles, tileBbox } = await import('../public/js/maplibre/print/tiling.js');
const { applyLabelGuard } = await import('../public/js/maplibre/print/render.js');
const { BASE_MAX_PIXELS } = await import('../public/js/maplibre/print/constants.js');

// 1. Đủ 6 khổ giấy ngang A3 → 4A0
assert.deepEqual(PAPERS.map(p => p.id), ['a3', 'a2', 'a1', 'a0', '2a0', '4a0'], 'đủ 6 khổ A3–4A0');
assert.equal(FRAME_LABEL.plain, 'Khung trống');
assert.equal(FRAME_LABEL.side, 'Ghi chú bên phải');
assert.ok(Math.abs(chromeScale(1) - 1) < 1e-9);

// 2. Hình học tờ in: side, plain, dual cho mọi khổ A3–4A0
for (const p of PAPERS) {
  const side = sheetOf(p.id, 'side');
  assert.ok(side.pageW > side.pageH, `${p.id} phải là khổ ngang`);
  assert.ok(side.SIDE_W > 0 && side.SIDE_W <= side.pageW * 0.22 + 0.01, `${p.id} SIDE_W <= 22%`);
  assert.ok(side.frame.x >= side.M && side.frame.y >= side.M);
  assert.ok(side.frame.x + side.frame.w <= side.pageW - side.M - side.SIDE_W + 0.01);
  assert.ok(side.frame.y + side.frame.h <= side.pageH - side.M + 0.01);

  const plain = sheetOf(p.id, 'plain');
  assert.equal(plain.SIDE_W, 0, `${p.id} plain không cột ghi chú`);
  assert.ok(plain.frame.w > side.frame.w, `${p.id} plain khung map rộng hơn side`);

  const dual = sheetOfDual(p.id);
  assert.equal(dual.dual, true);
  assert.ok(Math.abs(dual.leftFrame.w - dual.rightFrame.w) < 0.01, `${p.id} dual hai ô bằng nhau`);
  assert.ok(dual.leftFrame.x + dual.leftFrame.w < dual.rightFrame.x, `${p.id} dual không chồng lấn`);
  assert.ok(dual.leftFrame.y > dual.titleBand.y + dual.titleBand.h, `${p.id} dual dưới dải tiêu đề`);
  assert.ok(dual.leftFrame.y + dual.leftFrame.h < dual.notesBand.y, `${p.id} dual trên dải ghi chú`);

  // Ngân sách pixel luôn <= BASE_MAX_PIXELS để A0/2A0/4A0 không OOM
  const px = computePrintPixels(side.frame.w, side.frame.h);
  assert.ok(px.pixels <= BASE_MAX_PIXELS * 1.01, `${p.id} pixels=${px.pixels} vượt trần`);
  assert.ok(px.pixelRatio >= 0.5, `${p.id} pixelRatio dương`);
}

// 3. Tiling & Mercator tileBbox không lệch mép
{
  const a3 = sheetOf('a3', 'side');
  const a3Px = computePrintPixels(a3.frame.w, a3.frame.h);
  const planA3 = planTiles({ paperId: 'a3', pixels: a3Px, glLimits: { maxTextureSize: 8192, maxRenderbufferSize: 8192 } });
  assert.equal(planA3.mode, 'single', 'A3 single-frame trên GPU 8K');

  const a0 = sheetOf('a0', 'side');
  const a0Px = computePrintPixels(a0.frame.w, a0.frame.h);
  const planA0 = planTiles({ paperId: 'a0', pixels: a0Px, glLimits: { maxTextureSize: 4096, maxRenderbufferSize: 4096 } });
  assert.equal(planA0.mode, 'stitch', 'A0 phải stitch khi vượt trần GPU');
  assert.ok(planA0.grid.tileCount >= 2, 'A0 có nhiều ô');

  const bbox = { west: 107.45, south: 16.35, east: 107.75, north: 16.55 };
  const frameCss = { cssW: 1000, cssH: 800 };
  const topHalf = tileBbox(bbox, frameCss, { x: 0, y: 0, w: 1000, h: 400 });
  const botHalf = tileBbox(bbox, frameCss, { x: 0, y: 400, w: 1000, h: 400 });
  assert.ok(Math.abs(topHalf.south - botHalf.north) < 1e-9, 'mép giữa 2 ô khớp tuyệt đối');
  assert.ok(topHalf.north > topHalf.center.lat && topHalf.center.lat > topHalf.south);
  assert.ok(botHalf.north > botHalf.center.lat && botHalf.center.lat > botHalf.south);
}

// 4. cloneLiveStyle: giữ GeoJSON live + xử lý đúng cờ Hoa văn TT16 (showHatch)
{
  const liveFc = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [107.59, 16.46] }, properties: { k: 1 } }] };
  const fakeLiveMap = {
    getStyle: () => ({
      version: 8,
      sources: {
        'basemap-sat': { type: 'raster', tiles: ['https://example.com/{z}/{x}/{y}.png'] },
        'infra-pts': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
      },
      layers: [
        { id: 'basemap-sat', type: 'raster', source: 'basemap-sat' },
        { id: 'plan-qhpk-white', type: 'fill', source: 's', paint: { 'fill-opacity': ['case', true, 0, 0.7] } },
        { id: 'plan-qhpk-pat-ODT', type: 'fill', source: 's', layout: { visibility: 'visible' }, paint: { 'fill-pattern': 'tt16-ODT' } },
        { id: 'infra-sym', type: 'symbol', source: 'infra-pts', layout: { visibility: 'visible' } }
      ]
    }),
    getSource: (id) => (id === 'infra-pts' ? { serialize: () => ({ type: 'geojson', data: liveFc }) } : null)
  };

  const solid = cloneLiveStyle(fakeLiveMap, { showHatch: false, solidOpacity: 0.72 });
  assert.equal(solid.sources['infra-pts'].data.features.length, 1, 'giữ nguyên dữ liệu GeoJSON live');
  const patSolid = solid.layers.find(l => l.id === 'plan-qhpk-pat-ODT');
  const whiteSolid = solid.layers.find(l => l.id === 'plan-qhpk-white');
  assert.equal(patSolid.layout.visibility, 'none', 'showHatch=false ẩn lớp hoa văn');
  assert.equal(whiteSolid.paint['fill-opacity'], 0.72, 'showHatch=false ép tô đặc');

  const hatched = cloneLiveStyle(fakeLiveMap, { showHatch: true, solidOpacity: 0.72 });
  const patOn = hatched.layers.find(l => l.id === 'plan-qhpk-pat-ODT');
  assert.equal(patOn.layout.visibility, 'visible', 'showHatch=true giữ lớp hoa văn TT16');
}

// 5. applyLabelGuard không ẩn lớp symbol/icon hạ tầng trên ô seamGuard
{
  const calls = [];
  const mockMap = {
    getStyle: () => ({ layers: [{ id: 'ht-icons', type: 'symbol' }] }),
    setLayoutProperty: (...args) => calls.push(args)
  };
  applyLabelGuard(mockMap, 'seamGuard');
  assert.ok(!calls.some(([, prop, val]) => prop === 'visibility' && val === 'none'), 'không ẩn symbol trên ô stitch');
}

// 6. Kiểm tra nối dây & không phụ thuộc Leaflet
{
  const gl = fs.readFileSync(path.join(pub, 'js/maplibre/printLayoutGl.js'), 'utf8');
  const wire = fs.readFileSync(path.join(pub, 'js/maplibre/toolbarWire.js'), 'utf8');
  const render = fs.readFileSync(path.join(pub, 'js/maplibre/print/render.js'), 'utf8');

  assert.match(wire, /import\s*\{\s*wirePrintLayoutGl\s*\}\s*from\s*'\.\/printLayoutGl\.js'/);
  assert.match(wire, /wirePrintLayoutGl\(/);
  assert.match(wire, /announceFloat\('print'\)/);

  for (const token of ['wgs84ToVn2000', 'computeGrid', 'drawFrameGrid', 'drawPageChrome', 'loadPrintFonts', 'createPdf', 'drawDom', 'NORTH_SVG', 'scaleBarHtml', 'legendRows', 'fitLegend', 'dualPageHtml', 'bindFrameResize', 'registerTt16Images', 'registerInfraIcons', 'syncFeatureSymbology', 'isSplitGlOn', 'getPlanMapGl']) {
    assert.ok(gl.includes(token), `printLayoutGl.js phải có ${token}`);
  }
  assert.doesNotMatch(gl, /from\s+['"]\.\.\/(mapEngine|planMap|satLayers)\.js['"]/, 'không import module Leaflet');
  assert.match(render, /exactCamera/, 'render.js hỗ trợ exactCamera cho stitch khớp pixel');
}

// 7. SHELL_V đồng bộ đủ 5 chỗ (gbaVersion.js, 3 chỗ index.html, sw.js)
{
  const gba = fs.readFileSync(path.join(pub, 'js/gbaVersion.js'), 'utf8');
  const m = gba.match(/SHELL_V\s*=\s*'([^']+)'/);
  assert.ok(m, 'gbaVersion.js có SHELL_V');
  const v = m[1];
  const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(pub, 'sw.js'), 'utf8');
  const htmlHits = html.split(v).length - 1;
  assert.ok(htmlHits >= 3, `index.html phải có >=3 chỗ SHELL_V=${v}, thấy ${htmlHits}`);
  assert.ok(sw.includes(v), `sw.js phải có SHELL_V=${v}`);
}

console.log('test-ml-p6-print-pdf: ok');
