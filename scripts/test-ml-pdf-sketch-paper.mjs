/**
 * Pure Node (<1s): khổ giấy PDF A4→4A0 (đặc biệt 4A0 = 1682×2378 mm) + đường xuất sketch/text MapLibre.
 * Chạy: node scripts/test-ml-pdf-sketch-paper.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (typeof globalThis.document === 'undefined') {
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        fillStyle: '#000',
        fillRect() {},
        getImageData: () => ({ data: [0, 0, 0, 255] })
      })
    }),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');

const {
  ISO_PAPER_MM,
  JSPDF_NAMED_FORMATS,
  resolveLandscapePaperMm,
  assertPdfPageSizeMm,
  sketchExportCoverage,
  injectToolsIntoPrintStyle,
  paintSketchItemsToPdf,
  projectLngLatToFrameMm
} = await import('../public/js/maplibre/print/sketchPdf.js');

const { PAPERS, cloneLiveStyle } = await import('../public/js/maplibre/printLayoutGl.js');
const { createPdf } = await import('../public/js/printVector.js');
const { createPrintPdf } = await import('../public/js/maplibre/print/output.js');

// --- 1. ISO 4A0 đúng 1682×2378 (đứng: ngắn×dài); landscape w×h = 2378×1682 ---
{
  const p = ISO_PAPER_MM['4a0'];
  assert.equal(p.shortMm, 1682, '4A0 shortMm ISO 216');
  assert.equal(p.longMm, 2378, '4A0 longMm ISO 216');
  const land = resolveLandscapePaperMm('4a0');
  assert.equal(land.wMm, 2378);
  assert.equal(land.hMm, 1682);
  assert.deepEqual(land.formatPortraitMm, [1682, 2378]);
  assert.ok(!JSPDF_NAMED_FORMATS.has('4a0'), 'jsPDF không có named 4a0');
  assert.ok(!JSPDF_NAMED_FORMATS.has('2a0'), 'jsPDF không có named 2a0');
}

// --- 2. UI PAPERS + resolve mọi khổ A3→4A0 không rơi về A4 ---
{
  assert.deepEqual(PAPERS.map((p) => p.id), ['a3', 'a2', 'a1', 'a0', '2a0', '4a0']);
  for (const p of PAPERS) {
    const r = resolveLandscapePaperMm(p);
    assert.equal(r.wMm, p.wMm, `${p.id} wMm`);
    assert.equal(r.hMm, p.hMm, `${p.id} hMm`);
    assert.ok(r.wMm > 297 || p.id === 'a3', `${p.id} không phải khổ A4 ngang 297`);
    assert.ok(Math.abs(r.wMm - 297) > 1 || p.id === 'a3');
  }
  const a4 = resolveLandscapePaperMm('a4');
  assert.equal(a4.wMm, 297);
  assert.equal(a4.hMm, 210);
  const four = resolveLandscapePaperMm({ id: '4a0', label: '4A0', wMm: 2378, hMm: 1682 });
  assert.equal(four.wMm, 2378);
  assert.equal(four.hMm, 1682);
}

/** Stub jsPDF: ghi nhận format + pageSize getWidth/getHeight như instance thật */
function makeJsPdfStub() {
  return function JsPdfStub(opts = {}) {
    let format = opts.format;
    const orientation = opts.orientation || 'portrait';
    let w;
    let h;
    if (Array.isArray(format) && format.length >= 2) {
      w = Number(format[0]);
      h = Number(format[1]);
      if (String(orientation).toLowerCase().startsWith('l') && h > w) {
        const t = w; w = h; h = t;
      }
      if (String(orientation).toLowerCase().startsWith('p') && w > h) {
        const t = w; w = h; h = t;
      }
    } else if (typeof format === 'string') {
      // Giống jsPDF: named lạ → A4
      const named = {
        a4: [210, 297], a3: [297, 420], a0: [841, 1189]
      };
      const pair = named[format.toLowerCase()];
      if (!pair) {
        w = 297;
        h = 210;
        if (String(orientation).toLowerCase().startsWith('l')) {
          /* landscape A4 */
        } else {
          w = 210; h = 297;
        }
      } else {
        w = pair[1];
        h = pair[0];
        if (!String(orientation).toLowerCase().startsWith('l')) {
          w = pair[0]; h = pair[1];
        }
      }
    } else {
      w = 297;
      h = 210;
    }
    this.internal = {
      pageSize: {
        getWidth: () => w,
        getHeight: () => h,
        width: w,
        height: h
      }
    };
    this.addFileToVFS = () => {};
    this.addFont = () => {};
    this.setFont = () => {};
    this.__opts = { format, orientation, w, h };
  };
}

// --- 3. createPdf / createPrintPdf: 4A0 ra đúng pageSize, không A4 ---
{
  const Ctor = makeJsPdfStub();
  globalThis.window = globalThis.window || {};
  globalThis.window.jspdf = { jsPDF: Ctor };

  const pdf4 = createPdf({ id: '4a0', label: '4A0', wMm: 2378, hMm: 1682 }, []);
  assert.equal(pdf4.internal.pageSize.getWidth(), 2378);
  assert.equal(pdf4.internal.pageSize.getHeight(), 1682);
  const check = assertPdfPageSizeMm(pdf4, '4a0');
  assert.equal(check.ok, true, 'assertPdfPageSizeMm 4A0');

  const pdf2 = createPdf('2a0', []);
  assert.equal(pdf2.internal.pageSize.getWidth(), 1682);
  assert.equal(pdf2.internal.pageSize.getHeight(), 1189);

  // String '4a0' trực tiếp vào stub (không qua createPdf) → A4 — chứng minh cần resolve mm
  const raw = new Ctor({ unit: 'mm', format: '4a0', orientation: 'landscape' });
  assert.equal(raw.internal.pageSize.getWidth(), 297, 'named 4a0 fallback A4 width');
  assert.equal(raw.internal.pageSize.getHeight(), 210, 'named 4a0 fallback A4 height');

  const printPdf = createPrintPdf(Ctor, { id: '4a0', wMm: 2378, hMm: 1682, orientation: 'landscape' }, []);
  assert.equal(printPdf.internal.pageSize.getWidth(), 2378);
  assert.equal(printPdf.internal.pageSize.getHeight(), 1682);

  assert.throws(() => createPdf('notaSize', []), /không hỗ trợ/);
}

// --- 4. Luồng sketch + text có mặt trong xuất PDF MapLibre ---
{
  const items = [
    {
      id: 'poly1',
      tool: 'polygon',
      kind: 'sketch',
      pts: [
        { lng: 107.58, lat: 16.46 },
        { lng: 107.59, lat: 16.46 },
        { lng: 107.59, lat: 16.47 }
      ],
      color: '#f43f5e',
      weight: 3
    },
    {
      id: 'txt1',
      tool: 'text',
      kind: 'sketch',
      pts: [{ lng: 107.585, lat: 16.465 }],
      text: 'Nhãn thử',
      color: '#22d3ee',
      sizePx: 16
    },
    {
      id: 'md1',
      tool: 'measure-distance',
      kind: 'measure',
      pts: [
        { lng: 107.58, lat: 16.46 },
        { lng: 107.59, lat: 16.46 }
      ],
      color: '#38bdf8',
      label: '112 m'
    }
  ];
  const cov = sketchExportCoverage(items);
  assert.equal(cov.shapes, 2);
  assert.equal(cov.texts, 1);
  assert.equal(cov.labels, 1);
  assert.equal(cov.hasSketchOrText, true);
  for (const tok of cov.pathTokens) {
    assert.ok(tok.length > 3);
  }

  const style = {
    version: 8,
    sources: {
      'tools-features': { type: 'geojson' },
      other: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
    },
    layers: [{ id: 'tools-fill', type: 'fill', source: 'tools-features' }]
  };
  const inj = injectToolsIntoPrintStyle(style, items);
  assert.equal(inj.injected, true);
  assert.ok(inj.featureCount >= 2, 'polygon + line có feature');
  assert.equal(style.sources['tools-features'].data.type, 'FeatureCollection');
  assert.ok(style.sources['tools-features'].data.features.length >= 2);
  // Chữ không đưa vào GeoJSON (HTML overlay) — chỉ vẽ vector trên PDF
  assert.ok(!style.sources['tools-features'].data.features.some((f) => f.properties?.tool === 'text'));

  const calls = { texts: [], paths: 0, circles: 0 };
  const fakePdf = {
    saveGraphicsState() {},
    restoreGraphicsState() {},
    rect() {},
    clip() {},
    discardPath() {},
    setDrawColor() {},
    setFillColor() {},
    setTextColor() {},
    setLineWidth() {},
    setLineDashPattern() {},
    setFont() {},
    setFontSize() {},
    setGState() {},
    GState: function GState() {},
    moveTo() { calls.paths += 1; },
    lineTo() {},
    fill() {},
    stroke() {},
    circle() { calls.circles += 1; },
    line() {},
    text(str, x, y) { calls.texts.push({ str, x, y }); },
    getTextWidth: () => 10
  };
  const fakeMap = {
    project: ([lng, lat]) => ({ x: (lng - 107.58) * 10000, y: (16.48 - lat) * 10000 })
  };
  const rect = { x: 0, y: 0, w: 1000, h: 800 };
  const frameMm = { x: 10, y: 10, w: 200, h: 160 };
  const painted = paintSketchItemsToPdf(fakePdf, fakeMap, rect, frameMm, items);
  assert.ok(painted.shapes >= 2, 'vẽ polygon + line');
  assert.equal(painted.texts, 1, 'vẽ chữ text overlay');
  assert.equal(painted.labels, 1, 'vẽ nhãn đo');
  assert.ok(calls.texts.some((t) => String(t.str).includes('Nhãn')), 'pdf.text nhận nội dung chữ');
  assert.ok(calls.texts.some((t) => String(t.str).includes('112')), 'pdf.text nhận nhãn đo');

  const pt = projectLngLatToFrameMm(fakeMap, 107.58, 16.46, rect, frameMm);
  assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y));
}

// --- 5. cloneLiveStyle gọi inject tools; mã nguồn export có paintSketch ---
{
  const liveFc = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[107.58, 16.46], [107.59, 16.47]] },
      properties: { id: 'x', tool: 'polyline', color: '#f00' }
    }]
  };
  const fakeLiveMap = {
    getStyle: () => ({
      version: 8,
      sources: {
        'tools-features': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        'basemap-sat': { type: 'raster', tiles: ['https://example.com/{z}/{x}/{y}.png'] }
      },
      layers: [
        { id: 'basemap-sat', type: 'raster', source: 'basemap-sat' },
        { id: 'tools-line', type: 'line', source: 'tools-features' }
      ]
    }),
    getSource: (id) => (id === 'tools-features'
      ? { serialize: () => ({ type: 'geojson', data: liveFc }) }
      : null)
  };
  const sketchItems = [{
    id: 't1',
    tool: 'text',
    pts: [{ lng: 107.58, lat: 16.46 }],
    text: 'ABC',
    color: '#0ff',
    sizePx: 16
  }, {
    id: 'p1',
    tool: 'polyline',
    pts: [{ lng: 107.58, lat: 16.46 }, { lng: 107.59, lat: 16.47 }],
    color: '#f00',
    weight: 3
  }];
  const style = cloneLiveStyle(fakeLiveMap, { showHatch: false, sketchItems });
  assert.ok(style.sources['tools-features'].data.features.length >= 1, 'inject polyline vào style in');

  const gl = fs.readFileSync(path.join(pub, 'js/maplibre/printLayoutGl.js'), 'utf8');
  const sketchMod = fs.readFileSync(path.join(pub, 'js/maplibre/print/sketchPdf.js'), 'utf8');
  const printVec = fs.readFileSync(path.join(pub, 'js/printVector.js'), 'utf8');
  for (const tok of [
    'paintSketchOverlayPdf',
    'paintSketchItemsToPdf',
    'readLiveSketchItems',
    'injectToolsIntoPrintStyle',
    'raiseToolLayersOnMap',
    'sketchExportCoverage'
  ]) {
    assert.ok(gl.includes(tok), `printLayoutGl.js có ${tok}`);
  }
  assert.match(sketchMod, /1682/);
  assert.match(sketchMod, /2378/);
  assert.match(printVec, /4a0/);
  assert.match(printVec, /fallback A4/);
}

// --- 6. SHELL_V đúng định dạng 2026YYYYMM[a-z]+ và đồng bộ gbaVersion / sw / index ---
{
  const gba = fs.readFileSync(path.join(pub, 'js/gbaVersion.js'), 'utf8');
  const m = gba.match(/export const SHELL_V = '(2026\d{4}[a-z]+)'/);
  assert.ok(m, 'gbaVersion.js SHELL_V đúng định dạng 2026\\d{4}[a-z]+');
  const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(pub, 'sw.js'), 'utf8');
  const swM = sw.match(/const SHELL_V = '(2026\d{4}[a-z]+)'/);
  assert.ok(swM, 'sw.js SHELL_V đúng định dạng 2026\\d{4}[a-z]+');
  assert.equal(m[1], swM[1], 'gbaVersion.js và sw.js SHELL_V phải khớp');
  const v = m[1];
  assert.match(sw, new RegExp(`SHELL_V\\s*=\\s*'${v}'`));
  assert.ok((html.split(v).length - 1) >= 3, `index.html ≥3 chỗ ${v}`);
}

console.log('test-ml-pdf-sketch-paper: ok');
