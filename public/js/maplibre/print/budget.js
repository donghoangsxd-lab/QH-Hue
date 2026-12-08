/**
 * Ước lượng bộ nhớ trước khi render; từ chối hoặc đề xuất downscale nếu vượt ngân sách.
 */

import { MEMORY_BUDGET_BYTES, BASE_MAX_PIXELS, PIXEL_RATIO } from './constants.js';

/**
 * Ước lượng byte cho một job in.
 * - finalRGBA: canvas cuối
 * - tileRGBA: canvas ô tạm (max một ô — tuần tự, 1 GL context)
 * - pageRGBA: bitmap tờ đầy đủ (nếu compose PNG cả trang)
 * - pdfFactor: hệ số thô cho jsPDF buffer
 */
export function estimatePrintBytes({
  deviceW,
  deviceH,
  pageW = 0,
  pageH = 0,
  tileDeviceW = deviceW,
  tileDeviceH = deviceH,
  stitch = false,
  includePageBitmap = true,
  pdfFactor = 0.35
} = {}) {
  const finalRGBA = deviceW * deviceH * 4;
  const tileRGBA = stitch ? tileDeviceW * tileDeviceH * 4 : 0;
  const pageRGBA = includePageBitmap && pageW && pageH ? pageW * pageH * 4 : 0;
  const peak = finalRGBA + tileRGBA + pageRGBA;
  const withPdf = peak + Math.floor(finalRGBA * pdfFactor);
  return {
    finalRGBA,
    tileRGBA,
    pageRGBA,
    peak,
    withPdf,
    pixels: deviceW * deviceH,
    tilePixels: stitch ? tileDeviceW * tileDeviceH : 0
  };
}

/**
 * Kiểm tra ngân sách.
 * @returns {{ ok: boolean, action: 'proceed'|'refuse'|'downscale', message: string, estimate, suggestedPixelRatio?: number }}
 */
export function checkMemoryBudget(estimate, budgetBytes = MEMORY_BUDGET_BYTES, maxPixels = BASE_MAX_PIXELS) {
  if (estimate.pixels > maxPixels) {
    const scale = Math.sqrt(maxPixels / estimate.pixels);
    const suggestedPixelRatio = Math.max(1, Math.floor(PIXEL_RATIO * scale * 100) / 100);
    return {
      ok: false,
      action: 'downscale',
      message:
        `Vượt trần điểm ảnh (${fmt(estimate.pixels)} > ${fmt(maxPixels)}). ` +
        `Giảm pixelRatio xuống ~${suggestedPixelRatio} hoặc chọn khổ nhỏ hơn.`,
      estimate,
      suggestedPixelRatio,
      budgetBytes
    };
  }
  if (estimate.withPdf > budgetBytes) {
    const scale = Math.sqrt(budgetBytes / estimate.withPdf);
    const suggestedPixelRatio = Math.max(1, Math.floor(PIXEL_RATIO * scale * 100) / 100);
    return {
      ok: false,
      action: estimate.withPdf > budgetBytes * 2 ? 'refuse' : 'downscale',
      message:
        estimate.withPdf > budgetBytes * 2
          ? `Ước lượng bộ nhớ ${fmtBytes(estimate.withPdf)} vượt quá gấp đôi ngân sách ${fmtBytes(budgetBytes)} — từ chối render. Chọn khổ nhỏ hơn hoặc giảm DPI.`
          : `Ước lượng bộ nhớ ${fmtBytes(estimate.withPdf)} vượt ngân sách ${fmtBytes(budgetBytes)}. Đề xuất pixelRatio ~${suggestedPixelRatio}.`,
      estimate,
      suggestedPixelRatio,
      budgetBytes
    };
  }
  return {
    ok: true,
    action: 'proceed',
    message: `Trong ngân sách (~${fmtBytes(estimate.withPdf)} / ${fmtBytes(budgetBytes)}).`,
    estimate,
    budgetBytes
  };
}

/**
 * Gắn ước lượng + kiểm tra vào job layout + tile plan.
 */
export function attachBudget(layoutJob, tilePlan, opts = {}) {
  const { pixels, sheet } = layoutJob;
  const stitch = tilePlan.mode === 'stitch';
  const tile = stitch && tilePlan.grid.tiles[0]
    ? tilePlan.grid.tiles[0].device
    : { w: pixels.deviceW, h: pixels.deviceH };
  const pagePr = opts.pagePixelRatio ?? 1;
  const estimate = estimatePrintBytes({
    deviceW: pixels.deviceW,
    deviceH: pixels.deviceH,
    pageW: Math.round(sheet.pageW * pagePr),
    pageH: Math.round(sheet.pageH * pagePr),
    tileDeviceW: tile.w,
    tileDeviceH: tile.h,
    stitch,
    includePageBitmap: opts.includePageBitmap !== false
  });
  const check = checkMemoryBudget(estimate, opts.budgetBytes, opts.maxPixels);
  return { estimate, check };
}

function fmt(n) {
  return Math.round(n).toLocaleString('en-US');
}

function fmtBytes(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} GB`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} MB`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)} KB`;
  return `${n} B`;
}

export { MEMORY_BUDGET_BYTES, BASE_MAX_PIXELS };
