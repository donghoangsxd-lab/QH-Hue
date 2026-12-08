/**
 * Kiểm thử ước lượng bộ nhớ + refuse/downscale.
 * Chạy: node scripts/print-gl/test-budget.mjs
 */

import { computeLayoutJob } from '../../public/js/maplibre/print/layout.js';
import { planTiles } from '../../public/js/maplibre/print/tiling.js';
import {
  estimatePrintBytes,
  checkMemoryBudget,
  attachBudget,
  MEMORY_BUDGET_BYTES,
  BASE_MAX_PIXELS
} from '../../public/js/maplibre/print/budget.js';
import { preparePrintJob } from '../../public/js/maplibre/print/index.js';
import { PIXEL_RATIO } from '../../public/js/maplibre/print/constants.js';

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error('FAIL:', msg);
  } else {
    console.log('ok:', msg);
  }
}

const limits8k = { maxTextureSize: 8192, maxRenderbufferSize: 8192, maxCanvasSize: 8192 };

// A3 trong ngân sách
const a3 = computeLayoutJob({ paperId: 'a3', scale: 2000, center: [107.59, 16.46] });
const planA3 = planTiles({ paperId: 'a3', pixels: a3.pixels, glLimits: limits8k });
const budA3 = attachBudget(a3, planA3);
assert(budA3.check.ok, `A3 proceed: ${budA3.check.message}`);
assert(budA3.check.action === 'proceed', 'A3 action proceed');
assert(budA3.estimate.pixels < BASE_MAX_PIXELS, 'A3 pixels dưới trần');

// Ước lượng công thức
const est = estimatePrintBytes({
  deviceW: 1000,
  deviceH: 800,
  pageW: 1600,
  pageH: 1100,
  stitch: false
});
assert(est.finalRGBA === 1000 * 800 * 4, 'finalRGBA');
assert(est.peak === est.finalRGBA + est.pageRGBA, 'peak không stitch');

const estStitch = estimatePrintBytes({
  deviceW: 8000,
  deviceH: 6000,
  tileDeviceW: 4000,
  tileDeviceH: 3000,
  pageW: 4500,
  pageH: 3200,
  stitch: true
});
assert(estStitch.tileRGBA > 0, 'stitch có tileRGBA');
assert(estStitch.withPdf > estStitch.peak, 'withPdf > peak');

// Vượt pixels → downscale
const huge = checkMemoryBudget({
  pixels: BASE_MAX_PIXELS * 2,
  withPdf: 100,
  peak: 50,
  finalRGBA: 50,
  tileRGBA: 0,
  pageRGBA: 0
});
assert(!huge.ok && huge.action === 'downscale', 'vượt pixels → downscale');
assert(huge.suggestedPixelRatio < PIXEL_RATIO, 'suggested PR thấp hơn');

// Vượt budget gấp đôi → refuse
const refuse = checkMemoryBudget(
  { pixels: 1e6, withPdf: MEMORY_BUDGET_BYTES * 3, peak: MEMORY_BUDGET_BYTES * 2, finalRGBA: 1, tileRGBA: 0, pageRGBA: 0 },
  MEMORY_BUDGET_BYTES
);
assert(!refuse.ok && refuse.action === 'refuse', 'vượt gấp đôi → refuse');

// A0: báo cáo ước lượng
const a0 = computeLayoutJob({ paperId: 'a0', scale: 2000, center: [107.59, 16.46] });
const planA0 = planTiles({ paperId: 'a0', pixels: a0.pixels, glLimits: limits8k });
const budA0 = attachBudget(a0, planA0);
console.log('\n--- A0 memory estimate ---');
console.log(JSON.stringify({
  paper: 'a0',
  device: { w: a0.pixels.deviceW, h: a0.pixels.deviceH },
  pixels: budA0.estimate.pixels,
  tileCount: planA0.grid.tileCount,
  estimate: {
    finalRGBA: budA0.estimate.finalRGBA,
    tileRGBA: budA0.estimate.tileRGBA,
    pageRGBA: budA0.estimate.pageRGBA,
    peak: budA0.estimate.peak,
    withPdf: budA0.estimate.withPdf,
    peakMB: +(budA0.estimate.peak / 1e6).toFixed(1),
    withPdfMB: +(budA0.estimate.withPdf / 1e6).toFixed(1)
  },
  budgetMB: +(MEMORY_BUDGET_BYTES / 1e6).toFixed(1),
  check: budA0.check
}, null, 2));

// preparePrintJob downscale path
const prepared = preparePrintJob({
  paperId: 'a0',
  scale: 2000,
  center: [107.59, 16.46],
  glLimits: limits8k,
  budgetBytes: 80e6, // ngân sách thấp ép downscale
  allowDownscale: true
});
assert(prepared.pixelRatio <= PIXEL_RATIO, `prepare downscale PR ${prepared.pixelRatio}`);
console.log('preparePrintJob A0 low-budget → PR', prepared.pixelRatio, prepared.budget.check.action);

if (failed) {
  console.error(`\n${failed} assertion(s) failed`);
  process.exit(1);
}
console.log('\ntest-budget: all passed');
