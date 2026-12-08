/**
 * Pipeline in/xuất MapLibre (STEP 10) — engine-side, chưa nối UI.
 *
 * UI sau này gọi:
 *   import { preparePrintJob, runPrintPipeline } from './maplibre/print/index.js';
 *   const job = preparePrintJob({ paperId:'a0', scale:2000, center:[lng,lat] });
 *   if (!job.budget.check.ok) { showToast(job.budget.check.message); return; }
 *   const out = await runPrintPipeline({ maplibregl, style, onMapReady }, job, { format:'pdf', jsPdf });
 *
 * Xem docs/maplibre-print.md.
 */

import {
  LAYOUT_DPI,
  PRINT_DPI,
  PIXEL_RATIO,
  PAPER_DEFS,
  MAP_SCALES,
  MEMORY_BUDGET_BYTES,
  BASE_MAX_PIXELS,
  TILE_OVERLAP_CSS_PX,
  FORCE_STITCH_PAPERS,
  SINGLE_FRAME_PAPERS
} from './constants.js';
import { computeLayoutJob, sheetOf, bboxFromCenterScale, chromeScale, paperSizeMm } from './layout.js';
import { planTiles, buildTileGrid, needsStitch, safeMaxEdgePx, tileBbox } from './tiling.js';
import { attachBudget, estimatePrintBytes, checkMemoryBudget } from './budget.js';
import { readGlLimits, acquirePrintGlSlot, raiseMaxCanvasSize } from './glLimits.js';
import { renderOffscreenMap, applyLabelGuard } from './render.js';
import { renderMapImage, renderWithPlan } from './stitch.js';
import { buildComposition } from './compose.js';
import {
  exportMapPng,
  exportPagePng,
  exportPrintPdf,
  createPrintPdf,
  downloadBlob
} from './output.js';

/**
 * Lập job thuần (layout + tiling + budget). An toàn gọi từ Node.
 *
 * @param {object} opts
 * @param {string} [opts.paperId='a3']
 * @param {'landscape'|'portrait'} [opts.orientation='landscape']
 * @param {'side'|'plain'} [opts.kind='side']
 * @param {number} [opts.scale=2000]
 * @param {number[]|{lng,lat}} [opts.center]
 * @param {number} [opts.pixelRatio]
 * @param {object} [opts.glLimits] — nếu thiếu, dùng DEFAULT (8192) cho plan
 * @param {boolean} [opts.allowDownscale=true] — tự hạ pixelRatio một lần nếu budget bảo downscale
 */
export function preparePrintJob(opts = {}) {
  let pixelRatio = opts.pixelRatio ?? PIXEL_RATIO;
  let layoutJob = computeLayoutJob({ ...opts, pixelRatio });

  const glLimits = opts.glLimits || {
    maxTextureSize: 8192,
    maxRenderbufferSize: 8192,
    maxCanvasSize: 8192
  };

  let tilePlan = planTiles({
    paperId: layoutJob.sheet.paper.id,
    pixels: layoutJob.pixels,
    glLimits
  });
  let budget = attachBudget(layoutJob, tilePlan, {
    budgetBytes: opts.budgetBytes,
    maxPixels: opts.maxPixels
  });

  if (!budget.check.ok && budget.check.action === 'downscale' && opts.allowDownscale !== false) {
    pixelRatio = budget.check.suggestedPixelRatio || Math.max(1, pixelRatio * 0.7);
    layoutJob = computeLayoutJob({ ...opts, pixelRatio });
    tilePlan = planTiles({
      paperId: layoutJob.sheet.paper.id,
      pixels: layoutJob.pixels,
      glLimits
    });
    budget = attachBudget(layoutJob, tilePlan, {
      budgetBytes: opts.budgetBytes,
      maxPixels: opts.maxPixels
    });
  }

  return {
    ...layoutJob,
    tilePlan,
    budget,
    glLimits,
    ready: budget.check.ok || budget.check.action === 'downscale'
  };
}

/**
 * Chạy render + xuất (chỉ trình duyệt).
 *
 * @param {object} deps — { maplibregl, style, onMapReady? }
 * @param {object} job — từ preparePrintJob (hoặc tự prepare)
 * @param {object} [opts]
 * @param {'map-png'|'page-png'|'pdf'|'all'} [opts.format='page-png']
 * @param {*} [opts.jsPdf] — bắt buộc nếu format có pdf
 * @param {object[]} [opts.fonts]
 * @param {object} [opts.meta]
 * @param {boolean} [opts.force] — bỏ qua refuse (không khuyến nghị)
 */
export async function runPrintPipeline(deps, job, opts = {}) {
  const prepared = job.tilePlan ? job : preparePrintJob(job);
  const check = prepared.budget?.check;
  if (check && !check.ok && check.action === 'refuse' && !opts.force) {
    return {
      ok: false,
      error: check.message,
      job: prepared
    };
  }
  if (check && !check.ok && check.action === 'downscale' && !opts.force) {
    // prepare đã thử downscale; nếu vẫn không ok thì báo
    if (!prepared.budget.check.ok) {
      return { ok: false, error: prepared.budget.check.message, job: prepared };
    }
  }

  // Đọc GL thật trên máy nếu chưa có
  const liveLimits = readGlLimits();
  const glLimits = {
    maxTextureSize: liveLimits.maxTextureSize || prepared.glLimits.maxTextureSize,
    maxRenderbufferSize: liveLimits.maxRenderbufferSize || prepared.glLimits.maxRenderbufferSize,
    maxCanvasSize: liveLimits.maxCanvasSize || prepared.glLimits.maxCanvasSize,
    webgl: liveLimits.webgl
  };
  const tilePlan = planTiles({
    paperId: prepared.sheet.paper.id,
    pixels: prepared.pixels,
    glLimits
  });

  const { image } = await renderWithPlan(deps, prepared, glLimits, {
    onTile: opts.onTile,
    documentBody: opts.documentBody
  });

  const format = opts.format || 'page-png';
  const out = {
    ok: true,
    job: { ...prepared, tilePlan, glLimits },
    mapCanvas: image.canvas,
    mode: image.mode,
    tilesRendered: image.tilesRendered,
    removed: image.removed
  };

  if (format === 'map-png' || format === 'all') {
    out.mapPng = await exportMapPng(image.canvas);
  }
  if (format === 'page-png' || format === 'all') {
    out.pagePng = await exportPagePng(image.canvas, prepared, opts.meta || {});
  }
  if (format === 'pdf' || format === 'all') {
    out.pdf = exportPrintPdf(image.canvas, prepared, {
      jsPdf: opts.jsPdf,
      fonts: opts.fonts,
      meta: opts.meta
    });
  }

  return out;
}

export {
  // constants
  LAYOUT_DPI,
  PRINT_DPI,
  PIXEL_RATIO,
  PAPER_DEFS,
  MAP_SCALES,
  MEMORY_BUDGET_BYTES,
  BASE_MAX_PIXELS,
  TILE_OVERLAP_CSS_PX,
  FORCE_STITCH_PAPERS,
  SINGLE_FRAME_PAPERS,
  // layout
  computeLayoutJob,
  sheetOf,
  bboxFromCenterScale,
  chromeScale,
  paperSizeMm,
  // tiling
  planTiles,
  buildTileGrid,
  needsStitch,
  safeMaxEdgePx,
  tileBbox,
  // budget
  attachBudget,
  estimatePrintBytes,
  checkMemoryBudget,
  // gl
  readGlLimits,
  acquirePrintGlSlot,
  raiseMaxCanvasSize,
  // render / stitch
  renderOffscreenMap,
  applyLabelGuard,
  renderMapImage,
  renderWithPlan,
  // compose / output
  buildComposition,
  exportMapPng,
  exportPagePng,
  exportPrintPdf,
  createPrintPdf,
  downloadBlob
};
