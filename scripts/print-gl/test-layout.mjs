/**
 * Kiểm thử thuần layout: khổ giấy, chromeScale, bbox, pixelRatio, khung side.
 * Chạy: node scripts/print-gl/test-layout.mjs
 */

import {
  chromeScale,
  sheetOf,
  paperSizeMm,
  bboxFromCenterScale,
  frameMmFromSheet,
  targetPixelSize,
  computeLayoutJob,
  niceScaleRatio,
  pickScaleBarLength
} from '../../public/js/maplibre/print/layout.js';
import {
  PIXEL_RATIO,
  PRINT_DPI,
  LAYOUT_DPI,
  A3_REF,
  MAP_SCALES,
  PAPER_DEFS
} from '../../public/js/maplibre/print/constants.js';

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error('FAIL:', msg);
  } else {
    console.log('ok:', msg);
  }
}
function approx(a, b, eps, msg) {
  assert(Math.abs(a - b) <= eps, `${msg} (got ${a}, want ~${b}±${eps})`);
}

// --- constants ---
assert(PAPER_DEFS.some((p) => p.id === 'a4'), 'có A4');
assert(PAPER_DEFS.some((p) => p.id === 'a0'), 'có A0');
assert(MAP_SCALES.includes(500) && MAP_SCALES.includes(2000) && MAP_SCALES.includes(10000), 'scales 500/2000/10000');
approx(PIXEL_RATIO, PRINT_DPI / LAYOUT_DPI, 1e-9, 'pixelRatio = 300/96');
approx(PIXEL_RATIO, 3.125, 1e-9, 'pixelRatio ≈ 3.125');

// --- paper orientation ---
const a3L = paperSizeMm('a3', 'landscape');
assert(a3L.wMm === 420 && a3L.hMm === 297, 'A3 landscape 420×297');
const a4P = paperSizeMm('a4', 'portrait');
assert(a4P.wMm === 210 && a4P.hMm === 297, 'A4 portrait 210×297');

// --- chromeScale khớp Leaflet s^0.4 ---
approx(chromeScale(1), 1, 1e-9, 'chromeScale(1)=1');
approx(chromeScale(2), Math.pow(2, 0.4), 1e-9, 'chromeScale(2)=2^0.4');

// --- sheetOf A3 landscape side — khớp A3_REF ---
const a3 = sheetOf({ paperId: 'a3', orientation: 'landscape', kind: 'side' });
assert(a3.pageW === A3_REF.pageW, `A3 pageW ${a3.pageW} === ${A3_REF.pageW}`);
assert(a3.pageH === A3_REF.pageH, `A3 pageH ${a3.pageH} === ${A3_REF.pageH}`);
approx(a3.M, A3_REF.m, 0.01, 'A3 margin');
// Leaflet: SIDE_W = min(372·cs, 22% pageW) → A3 ≈ 349.14 (không phải 372 thô)
approx(a3.SIDE_W, Math.min(A3_REF.side, a3.pageW * 0.22), 0.01, 'A3 SIDE_W = min(372, 22%)');
assert(a3.frame.w > 0 && a3.frame.h > 0, 'frame dương');
assert(a3.chrome?.regions?.northScale, 'có vùng north/scale');
assert(a3.chrome?.regions?.legend, 'có vùng legend');
assert(a3.frame.x + a3.frame.w + a3.SIDE_W <= a3.pageW + 1, 'frame+side trong trang');

// --- A0 lớn hơn A3 ---
const a0 = sheetOf({ paperId: 'a0', orientation: 'landscape', kind: 'side' });
assert(a0.pageW > a3.pageW, 'A0 pageW > A3');
assert(a0.cs > a3.cs, 'A0 chromeScale > A3');
assert(a0.SIDE_W < a0.pageW * 0.23, 'SIDE_W không nới quá 22%');

// --- plain ---
const plain = sheetOf({ paperId: 'a3', kind: 'plain' });
assert(plain.SIDE_W === 0 && plain.chrome === null, 'plain không cột ghi chú');

// --- bbox @ 1:2000 ---
const frameMm = frameMmFromSheet(a3);
const center = [107.59, 16.46];
const bbox = bboxFromCenterScale(center, 2000, frameMm);
assert(bbox.west < center[0] && bbox.east > center[0], 'bbox lng bao tâm');
assert(bbox.south < center[1] && bbox.north > center[1], 'bbox lat bao tâm');
approx(bbox.groundW / frameMm.w, 2, 1e-9, '1 mm giấy = 2 m @ 1:2000');

const bbox500 = bboxFromCenterScale(center, 500, frameMm);
assert(bbox500.groundW < bbox.groundW, '1:500 hẹp hơn 1:2000');
const bbox10k = bboxFromCenterScale(center, 10000, frameMm);
assert(bbox10k.groundW > bbox.groundW, '1:10000 rộng hơn 1:2000');

// --- pixels ---
const px = targetPixelSize(a3, PIXEL_RATIO);
assert(px.deviceW === Math.round(px.cssW * PIXEL_RATIO), 'deviceW = cssW * pr');
assert(px.bytesRGBA === px.deviceW * px.deviceH * 4, 'RGBA bytes');

// --- full job ---
const job = computeLayoutJob({
  paperId: 'a3',
  scale: 2000,
  center,
  orientation: 'landscape'
});
assert(job.scale === 2000, 'job.scale');
assert(job.pixelRatio === PIXEL_RATIO, 'job.pixelRatio');
assert(job.scaleBar.lengthM > 0, 'scale bar length');
assert(niceScaleRatio(2034) >= 2000, 'niceScaleRatio');
assert(pickScaleBarLength(job.scaleBar.mPerFramePx, job.sheet.cs) > 0, 'pickScaleBarLength');

// portrait A4
const a4job = computeLayoutJob({ paperId: 'a4', orientation: 'portrait', scale: 500, center });
assert(a4job.sheet.paper.wMm === 210, 'A4 portrait job');
assert(a4job.pixels.deviceW < job.pixels.deviceW, 'A4 nhỏ hơn A3 pixels');

if (failed) {
  console.error(`\n${failed} assertion(s) failed`);
  process.exit(1);
}
console.log('\ntest-layout: all passed');
