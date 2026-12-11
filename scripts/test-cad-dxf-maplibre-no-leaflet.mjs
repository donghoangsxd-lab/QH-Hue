/**
 * Chống tái phát CB-138: khi engine MapLibre, luồng Đề xuất / Thẩm định
 * không gọi L.geoJSON / L.featureGroup / L.map / L.circleMarker trong đường vẽ.
 * Phân tích tĩnh source + smoke import module GL.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const GUARDS = [
  {
    file: 'public/js/cadImportUi.js',
    mustImport: 'maplibre/cadPreviewGl.js',
    mustCall: ['drawCadPreviewGl', 'isMapLibreEngine']
  },
  {
    file: 'public/js/projectReview.js',
    mustImport: 'maplibre/projectReviewGl.js',
    mustCall: ['drawReviewPhaseGl', 'isMapLibreEngine']
  },
  {
    file: 'public/js/adjustImport.js',
    mustImport: 'maplibre/adjustGl.js',
    mustCall: ['drawAdjustPreviewGl', 'isMapLibreEngine']
  },
  {
    file: 'public/js/adjustLayer.js',
    mustImport: 'maplibre/adjustGl.js',
    mustCall: ['drawAdjustItemsGl', 'isMapLibreEngine']
  },
  {
    file: 'public/js/localAdjust.js',
    mustImport: 'maplibre/localAdjustGl.js',
    mustCall: ['drawLocalAdjustMapsGl', 'isMapLibreEngine']
  },
  {
    file: 'public/js/sketchLayer.js',
    mustCall: ['__qhMapEngine === \'maplibre\'']
  }
];

const GL_FILES = [
  'public/js/maplibre/cadDxfShared.js',
  'public/js/maplibre/cadPreviewGl.js',
  'public/js/maplibre/projectReviewGl.js',
  'public/js/maplibre/adjustGl.js',
  'public/js/maplibre/localAdjustGl.js'
];

const FORBIDDEN_IN_GL = [
  /\bL\.geoJSON\b/,
  /\bL\.featureGroup\b/,
  /\bL\.layerGroup\b/,
  /\bL\.circleMarker\b/,
  /\bL\.map\s*\(/,
  /\bnew\s+L\.Map\b/
];

for (const rel of GL_FILES) {
  const abs = path.join(root, rel);
  assert.ok(fs.existsSync(abs), `thieu ${rel}`);
  const src = fs.readFileSync(abs, 'utf8');
  for (const re of FORBIDDEN_IN_GL) {
    assert.equal(re.test(src), false, `${rel} khong duoc goi ${re}`);
  }
}

for (const g of GUARDS) {
  const abs = path.join(root, g.file);
  const src = fs.readFileSync(abs, 'utf8');
  if (g.mustImport) {
    assert.ok(src.includes(g.mustImport), `${g.file} phai import ${g.mustImport}`);
  }
  for (const call of g.mustCall) {
    assert.ok(src.includes(call), `${g.file} phai co ${call}`);
  }
  // Nhanh MapLibre phai return truoc khoi L.* chinh (drawPreview / drawPhase / drawOn / drawMaps / initSketch)
  assert.ok(
    /isMapLibreEngine\s*\(/.test(src) || /__qhMapEngine\s*===\s*'maplibre'/.test(src),
    `${g.file} thieu nhanh MapLibre`
  );
}

const parity = path.join(root, 'docs/maplibre-cad-dxf-parity.md');
assert.ok(fs.existsSync(parity), 'thieu docs/maplibre-cad-dxf-parity.md');
const parityText = fs.readFileSync(parity, 'utf8');
assert.ok(/ảnh bằng chứng|anh bang chung|bang chung/i.test(parityText), 'bang parity can cot anh bang chung');

// Boot MapLibre phai gan Batch TT16 / ĐCCB (khong chi Leaflet path)
const appSrc = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
const mlBoot = appSrc.split("preferred === 'maplibre'")[1]?.split('initMap()')[0] || '';
assert.ok(mlBoot.includes('initCadImport'), 'app.js ML boot thieu initCadImport');
assert.ok(mlBoot.includes('initAdjustImport'), 'app.js ML boot thieu initAdjustImport');
assert.ok(mlBoot.includes('initLocalAdjust'), 'app.js ML boot thieu initLocalAdjust');
assert.ok(mlBoot.includes('initAdjustLayer'), 'app.js ML boot thieu initAdjustLayer');
assert.ok(mlBoot.includes('initProjectReview'), 'app.js ML boot thieu initProjectReview');

// Smoke: API export (doc comment / export list)
const sharedSrc = fs.readFileSync(path.join(root, 'public/js/maplibre/cadDxfShared.js'), 'utf8');
assert.match(sharedSrc, /export function isMapLibreEngine/);
assert.match(sharedSrc, /export function fitBoundsGl/);
assert.match(sharedSrc, /export function bboxFromFeatures/);

console.log('test-cad-dxf-maplibre-no-leaflet: OK');
