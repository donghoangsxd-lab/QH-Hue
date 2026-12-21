/**
 * Lưới ô ghép (tile-and-stitch) cho A1/A0 (+ A2 khi vượt limit).
 * Overlap CSS để che seam; guard nhãn: chỉ ô «chủ» giữ symbol layer đầy đủ.
 */

import {
  TILE_OVERLAP_CSS_PX,
  SINGLE_FRAME_PAPERS,
  FORCE_STITCH_PAPERS,
  CONDITIONAL_STITCH_PAPERS,
  GL_SIZE_SAFETY,
  DEFAULT_MAX_CANVAS,
  PIXEL_RATIO
} from './constants.js';

/**
 * Trần cạnh device-px an toàn từ GL limits.
 * @param {{ maxTextureSize?: number|null, maxRenderbufferSize?: number|null, maxCanvasSize?: number|null }} limits
 */
export function safeMaxEdgePx(limits = {}) {
  const tex = limits.maxTextureSize || DEFAULT_MAX_CANVAS;
  const rb = limits.maxRenderbufferSize || tex;
  const canvas = limits.maxCanvasSize || DEFAULT_MAX_CANVAS;
  return Math.floor(Math.min(tex, rb, canvas) * GL_SIZE_SAFETY);
}

/**
 * Có cần stitch không?
 * @param {string} paperId
 * @param {{ deviceW: number, deviceH: number }} pixels
 * @param {number} maxEdge
 */
export function needsStitch(paperId, pixels, maxEdge) {
  const id = String(paperId || '').toLowerCase();
  if (FORCE_STITCH_PAPERS.has(id)) return true;
  if (SINGLE_FRAME_PAPERS.has(id)) {
    return pixels.deviceW > maxEdge || pixels.deviceH > maxEdge;
  }
  if (CONDITIONAL_STITCH_PAPERS.has(id)) {
    return pixels.deviceW > maxEdge || pixels.deviceH > maxEdge;
  }
  // 2A0/4A0 đã trong FORCE; fallback: vượt cạnh
  return pixels.deviceW > maxEdge || pixels.deviceH > maxEdge;
}

/**
 * Chia [0, total) thành các đoạn có overlap, mỗi đoạn ≤ maxSpan.
 * Trả về { start, end, coreStart, coreEnd } — core = phần không overlap phải viết vào canvas cuối.
 */
export function splitAxis(total, maxSpan, overlap) {
  if (total <= 0) throw new Error('total phải > 0');
  if (maxSpan <= overlap * 2) {
    // Overlap quá lớn so với span — giảm overlap
    overlap = Math.max(0, Math.floor(maxSpan / 4));
  }
  if (total <= maxSpan) {
    return [{ start: 0, end: total, coreStart: 0, coreEnd: total, index: 0 }];
  }
  const step = maxSpan - overlap;
  const tiles = [];
  let start = 0;
  let i = 0;
  while (start < total) {
    let end = Math.min(start + maxSpan, total);
    // Kéo end nếu còn đuôi nhỏ hơn overlap
    if (total - end > 0 && total - end < overlap) {
      end = total;
    }
    const coreStart = i === 0 ? start : start + overlap;
    const coreEnd = end;
    tiles.push({ start, end, coreStart, coreEnd, index: i });
    if (end >= total) break;
    start += step;
    i += 1;
    if (i > 64) throw new Error('quá nhiều ô trên một trục');
  }
  return tiles;
}

/**
 * Lưới ô trên không gian CSS của frame (+ device).
 * @param {{ cssW: number, cssH: number, deviceW: number, deviceH: number, pixelRatio?: number }} pixels
 * @param {number} maxEdge device-px
 * @param {number} [overlapCss=TILE_OVERLAP_CSS_PX]
 */
export function buildTileGrid(pixels, maxEdge, overlapCss = TILE_OVERLAP_CSS_PX) {
  const pr = pixels.pixelRatio || PIXEL_RATIO;
  const maxCssW = Math.floor(maxEdge / pr);
  const maxCssH = Math.floor(maxEdge / pr);
  const ox = Math.min(overlapCss, Math.floor(maxCssW / 4));
  const oy = Math.min(overlapCss, Math.floor(maxCssH / 4));

  const cols = splitAxis(pixels.cssW, maxCssW, ox);
  const rows = splitAxis(pixels.cssH, maxCssH, oy);

  const tiles = [];
  for (const row of rows) {
    for (const col of cols) {
      const cssW = col.end - col.start;
      const cssH = row.end - row.start;
      tiles.push({
        col: col.index,
        row: row.index,
        /** Vùng render (có overlap) trên frame CSS */
        css: { x: col.start, y: row.start, w: cssW, h: cssH },
        /** Phần lõi ghi vào canvas cuối (tránh nhãn đôi / seam) */
        core: {
          x: col.coreStart,
          y: row.coreStart,
          w: col.coreEnd - col.coreStart,
          h: row.coreEnd - row.coreStart
        },
        /** Offset trong canvas ô → vị trí core trên tờ */
        blit: {
          srcX: col.coreStart - col.start,
          srcY: row.coreStart - row.start,
          dstX: col.coreStart,
          dstY: row.coreStart,
          w: col.coreEnd - col.coreStart,
          h: row.coreEnd - row.coreStart
        },
        device: {
          w: Math.round(cssW * pr),
          h: Math.round(cssH * pr)
        },
        /** Ô (0,0) giữ symbol đầy đủ; ô khác tắt nhãn / symbol-placement overlap false */
        labelMode: col.index === 0 && row.index === 0 ? 'full' : 'seamGuard'
      });
    }
  }

  return {
    cols: cols.length,
    rows: rows.length,
    overlapCss: { x: ox, y: oy },
    maxEdge,
    tileCount: tiles.length,
    tiles,
    single: tiles.length === 1
  };
}

/**
 * Bbox địa lý của một ô CSS trong frame (tỷ lệ tuyến tính theo bbox tờ).
 * @param {{ west,south,east,north }} bbox
 * @param {{ cssW, cssH }} frameCss
 * @param {{ x,y,w,h }} tileCss
 */
const DEG = Math.PI / 180;
function latToMercY(lat) {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const sin = Math.sin(clamped * DEG);
  return 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
}
function mercYToLat(y) {
  const n = Math.PI - 2 * Math.PI * y;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

export function tileBbox(bbox, frameCss, tileCss) {
  const lngSpan = bbox.east - bbox.west;
  const west = bbox.west + (tileCss.x / frameCss.cssW) * lngSpan;
  const east = bbox.west + ((tileCss.x + tileCss.w) / frameCss.cssW) * lngSpan;
  // Dùng Web Mercator Y để ghép nhiều ô trên A1–4A0 khớp từng pixel (không lệch vĩ độ tuyến tính).
  const yN = latToMercY(bbox.north);
  const yS = latToMercY(bbox.south);
  const ySpan = yS - yN;
  const tYN = yN + (tileCss.y / frameCss.cssH) * ySpan;
  const tYS = yN + ((tileCss.y + tileCss.h) / frameCss.cssH) * ySpan;
  const north = mercYToLat(tYN);
  const south = mercYToLat(tYS);
  const centerLat = mercYToLat((tYN + tYS) / 2);
  return {
    west,
    south,
    east,
    north,
    center: { lng: (west + east) / 2, lat: centerLat }
  };
}

/**
 * Kế hoạch render: single hoặc stitch.
 */
export function planTiles({ paperId, pixels, glLimits = {}, overlapCss = TILE_OVERLAP_CSS_PX }) {
  const maxEdge = safeMaxEdgePx(glLimits);
  const stitch = needsStitch(paperId, pixels, maxEdge);
  if (!stitch) {
    return {
      mode: 'single',
      reason: 'fits-single-frame',
      maxEdge,
      grid: buildTileGrid(pixels, Math.max(pixels.deviceW, pixels.deviceH, maxEdge), 0)
    };
  }
  const grid = buildTileGrid(pixels, maxEdge, overlapCss);
  const forced = FORCE_STITCH_PAPERS.has(String(paperId).toLowerCase());
  // A1/A0: ưu tiên stitch; nếu vẫn vừa một ô dưới maxEdge thì single (đủ texture)
  return {
    mode: grid.single ? 'single' : 'stitch',
    reason: forced ? 'force-paper-a1-a0' : 'exceeds-gl-limit',
    maxEdge,
    grid
  };
}
