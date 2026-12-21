/**
 * Ghép các ô MapLibre vào một canvas 2D (chỉ A1/A0 hoặc khi vượt GL limit).
 * Blit phần core (bỏ overlap) để tránh seam và nhãn đôi.
 */

import { renderOffscreenMap, renderPrintTile } from './render.js';
import { planTiles, tileBbox } from './tiling.js';

/**
 * @param {object} deps — { maplibregl, style, onMapReady }
 * @param {object} layoutJob — từ computeLayoutJob
 * @param {object} tilePlan — từ planTiles
 * @param {object} [opts]
 * @returns {Promise<{ canvas: HTMLCanvasElement, mode: string, tilesRendered: number, glLimits: object }>}
 */
export async function renderMapImage(deps, layoutJob, tilePlan, opts = {}) {
  const { pixels, bbox } = layoutJob;
  const doc = opts.document || (typeof document !== 'undefined' ? document : null);
  if (!doc) throw new Error('renderMapImage cần DOM');

  if (tilePlan.mode === 'single' || tilePlan.grid.single) {
    const result = await renderOffscreenMap(deps, {
      cssW: pixels.cssW,
      cssH: pixels.cssH,
      pixelRatio: layoutJob.pixelRatio,
      bbox,
      center: layoutJob.exactCamera && layoutJob.center ? layoutJob.center : undefined,
      zoom: layoutJob.exactCamera ? layoutJob.zoom : undefined,
      bearing: layoutJob.bearing || 0,
      exactCamera: !!layoutJob.exactCamera,
      labelMode: 'full',
      document: doc,
      documentBody: opts.documentBody
    });
    return {
      canvas: result.canvas,
      mode: 'single',
      tilesRendered: 1,
      glLimits: result.glLimits,
      removed: result.removed
    };
  }

  const out = doc.createElement('canvas');
  out.width = pixels.deviceW;
  out.height = pixels.deviceH;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);

  const pr = layoutJob.pixelRatio;
  const frameCss = { cssW: pixels.cssW, cssH: pixels.cssH };
  let glLimits = null;
  let n = 0;

  // Tuần tự — 1 GL context (acquire trong renderOffscreenMap)
  for (const tile of tilePlan.grid.tiles) {
    const rendered = await renderPrintTile(deps, layoutJob, tile, frameCss);
    glLimits = rendered.glLimits;
    const b = tile.blit;
    // device-px
    ctx.drawImage(
      rendered.canvas,
      Math.round(b.srcX * pr),
      Math.round(b.srcY * pr),
      Math.round(b.w * pr),
      Math.round(b.h * pr),
      Math.round(b.dstX * pr),
      Math.round(b.dstY * pr),
      Math.round(b.w * pr),
      Math.round(b.h * pr)
    );
    n += 1;
    if (typeof opts.onTile === 'function') {
      opts.onTile({ index: n, total: tilePlan.grid.tileCount, tile });
    }
  }

  return {
    canvas: out,
    mode: 'stitch',
    tilesRendered: n,
    glLimits,
    removed: true,
    grid: tilePlan.grid
  };
}

/**
 * Lập kế hoạch + render (tiện cho caller).
 */
export async function renderWithPlan(deps, layoutJob, glLimits, opts = {}) {
  const tilePlan = planTiles({
    paperId: layoutJob.sheet.paper.id,
    pixels: layoutJob.pixels,
    glLimits
  });
  const image = await renderMapImage(deps, layoutJob, tilePlan, opts);
  return { tilePlan, image };
}

export { planTiles, tileBbox };
