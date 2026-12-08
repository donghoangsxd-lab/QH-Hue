/**
 * Toán bố cục tờ in: khổ giấy → khung map / cột ghi chú / bbox địa lý / kích thước pixel.
 * Khớp `sheetOf` / `chromeScale` Leaflet `printLayout.js` cho khung `side` và `plain`.
 */

import {
  LAYOUT_DPI,
  PRINT_DPI,
  PIXEL_RATIO,
  A3_REF,
  PAPER_DEFS,
  MAP_SCALES,
  NICE_STEPS
} from './constants.js';

const M_PER_DEG_LAT = 111_320;

/** Chữ / bề rộng cột ghi chú: tăng chậm theo khổ (s^0.4) — khớp Leaflet */
export function chromeScale(s) {
  return Math.pow(Math.max(s, 1e-6), 0.4);
}

export function paperDef(id) {
  return PAPER_DEFS.find((p) => p.id === id) || PAPER_DEFS.find((p) => p.id === 'a3');
}

/**
 * Kích thước tờ theo hướng (mm).
 * @param {string} paperId
 * @param {'landscape'|'portrait'} orientation
 */
export function paperSizeMm(paperId, orientation = 'landscape') {
  const p = paperDef(paperId);
  if (orientation === 'portrait') {
    return { id: p.id, label: p.label, wMm: p.shortMm, hMm: p.longMm, orientation };
  }
  return { id: p.id, label: p.label, wMm: p.longMm, hMm: p.shortMm, orientation };
}

export function mmToLayoutPx(mm) {
  return (mm / 25.4) * LAYOUT_DPI;
}

export function layoutPxToMm(px) {
  return (px / LAYOUT_DPI) * 25.4;
}

/**
 * Bố cục tờ: pageW/pageH (CSS px @ 96dpi), frame map, cột ghi chú (side), lề.
 * @param {object} opts
 * @param {string} [opts.paperId='a3']
 * @param {'landscape'|'portrait'} [opts.orientation='landscape']
 * @param {'side'|'plain'} [opts.kind='side'] — side = ghi chú phải (Leaflet mặc định)
 */
export function sheetOf({ paperId = 'a3', orientation = 'landscape', kind = 'side' } = {}) {
  const paper = paperSizeMm(paperId, orientation);
  const pageW = Math.floor(mmToLayoutPx(paper.wMm));
  const pageH = Math.floor(mmToLayoutPx(paper.hMm));
  // Scale so với A3 ngang tham chiếu (cạnh dài 1587) — Leaflet dùng pageW / A3.pageW
  const s = pageW / A3_REF.pageW;
  const cs = chromeScale(s);
  const M = A3_REF.m * s;
  const GUT_X = A3_REF.gutX * s;
  const GUT_Y = A3_REF.gutY * s;

  if (kind === 'plain') {
    const gut = 36 * s;
    const maxW = pageW - 2 * M - 2 * gut;
    const maxH = pageH - 2 * M - 2 * gut;
    const aspect = pageW / pageH;
    let w = maxW;
    let h = w / aspect;
    if (h > maxH) {
      h = maxH;
      w = h * aspect;
    }
    return {
      paper,
      pageW,
      pageH,
      s,
      cs,
      M,
      SIDE_W: 0,
      GUT_X: gut,
      GUT_Y: gut,
      dual: false,
      kind: 'plain',
      notesBand: null,
      frame: {
        x: M + gut + (maxW - w) / 2,
        y: M + gut + (maxH - h) / 2,
        w,
        h
      },
      // Vùng chrome (title block / legend / north / scale) — plain không có cột side
      chrome: null
    };
  }

  const SIDE_W = Math.min(A3_REF.side * cs, pageW * 0.22);
  const maxW = pageW - SIDE_W - 2 * M - 2 * GUT_X;
  const maxH = pageH - 2 * M - 2 * GUT_Y;
  const frame = { x: M + GUT_X, y: M + GUT_Y, w: maxW, h: maxH };
  const sideX = pageW - M - SIDE_W;
  const pad = 12 * cs;

  return {
    paper,
    pageW,
    pageH,
    s,
    cs,
    M,
    SIDE_W,
    GUT_X,
    GUT_Y,
    dual: false,
    kind: 'side',
    notesBand: null,
    frame,
    /** Vùng cột phải: org + title + place + north/scale + legend + notes + meta */
    chrome: {
      x: sideX + pad,
      y: M + pad,
      w: SIDE_W - 2 * pad,
      h: pageH - 2 * M - 2 * pad,
      regions: chromeRegions(sideX + pad, M + pad, SIDE_W - 2 * pad, pageH - 2 * M - 2 * pad, cs)
    }
  };
}

/** Chia cột ghi chú thành các khối (ước lượng tỷ lệ — UI sau có thể tinh chỉnh) */
function chromeRegions(x, y, w, h, cs) {
  const orgH = 36 * cs;
  const titleH = 48 * cs;
  const placeH = 28 * cs;
  const scaleH = 72 * cs;
  const metaH = 64 * cs;
  const notesH = 56 * cs;
  let y0 = y;
  const org = { id: 'org', x, y: y0, w, h: orgH };
  y0 += orgH + 4 * cs;
  const title = { id: 'title', x, y: y0, w, h: titleH };
  y0 += titleH + 2 * cs;
  const place = { id: 'place', x, y: y0, w, h: placeH };
  y0 += placeH + 6 * cs;
  const northScale = { id: 'northScale', x, y: y0, w, h: scaleH };
  y0 += scaleH + 8 * cs;
  const legendBottom = y + h - notesH - metaH - 8 * cs;
  const legend = { id: 'legend', x, y: y0, w, h: Math.max(40 * cs, legendBottom - y0) };
  const notes = { id: 'notes', x, y: y + h - notesH - metaH, w, h: notesH };
  const meta = { id: 'meta', x, y: y + h - metaH, w, h: metaH };
  return { org, title, place, northScale, legend, notes, meta };
}

/**
 * Mét/độ kinh tại vĩ độ (WGS84 gần đúng).
 * @param {number} latDeg
 */
export function metersPerDegLng(latDeg) {
  return M_PER_DEG_LAT * Math.cos((latDeg * Math.PI) / 180);
}

/**
 * Bbox WGS84 [west, south, east, north] từ tâm + tỷ lệ 1:scale + khung mm.
 * 1 mm giấy = scale mm thực địa = scale/1000 m.
 */
export function bboxFromCenterScale(center, scale, frameMm) {
  const [lng, lat] = Array.isArray(center) ? center : [center.lng, center.lat];
  const S = Number(scale);
  if (!Number.isFinite(S) || S <= 0) throw new Error(`tỷ lệ không hợp lệ: ${scale}`);
  const groundW = (frameMm.w * S) / 1000;
  const groundH = (frameMm.h * S) / 1000;
  const dLng = groundW / metersPerDegLng(lat) / 2;
  const dLat = groundH / M_PER_DEG_LAT / 2;
  return {
    west: lng - dLng,
    south: lat - dLat,
    east: lng + dLng,
    north: lat + dLat,
    center: { lng, lat },
    groundW,
    groundH,
    scale: S
  };
}

/** Khung map (CSS px) → mm giấy */
export function frameMmFromSheet(sheet) {
  return {
    w: layoutPxToMm(sheet.frame.w),
    h: layoutPxToMm(sheet.frame.h)
  };
}

/**
 * Kích thước pixel render mục tiêu cho vùng map.
 * @returns {{ cssW, cssH, deviceW, deviceH, pixelRatio, bytesRGBA }}
 */
export function targetPixelSize(sheet, pixelRatio = PIXEL_RATIO) {
  const cssW = Math.round(sheet.frame.w);
  const cssH = Math.round(sheet.frame.h);
  const deviceW = Math.round(cssW * pixelRatio);
  const deviceH = Math.round(cssH * pixelRatio);
  return {
    cssW,
    cssH,
    deviceW,
    deviceH,
    pixelRatio,
    bytesRGBA: deviceW * deviceH * 4
  };
}

/**
 * Mét trên mỗi CSS px khung in (để vẽ scale bar).
 * frameMm.w mét thực = groundW; css = frame.w
 */
export function mPerFramePx(bbox, sheet) {
  return bbox.groundW / sheet.frame.w;
}

/** Tỷ lệ làm tròn kiểu Leaflet scaleInfo (denominator) */
export function niceScaleRatio(rawRatio) {
  if (!Number.isFinite(rawRatio) || rawRatio <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(rawRatio)) - 1);
  return Math.round(rawRatio / mag) * mag;
}

/**
 * Chọn bước thước (m) vừa khối scalebar (~260*cs CSS px).
 */
export function pickScaleBarLength(mPerCssPx, cs = 1, maxCss = 260) {
  const limit = maxCss * cs;
  return NICE_STEPS.filter((step) => step / mPerCssPx <= limit).pop() || NICE_STEPS[0];
}

/**
 * Job in đầy đủ phần thuần (không GL): sheet + bbox + pixels.
 */
export function computeLayoutJob({
  paperId = 'a3',
  orientation = 'landscape',
  kind = 'side',
  scale = 2000,
  center = [107.59, 16.46],
  pixelRatio = PIXEL_RATIO,
  dpi = PRINT_DPI
} = {}) {
  if (!MAP_SCALES.includes(Number(scale)) && !Number.isFinite(Number(scale))) {
    throw new Error(`scale phải là số (gợi ý: ${MAP_SCALES.join('/')})`);
  }
  const sheet = sheetOf({ paperId, orientation, kind });
  const frameMm = frameMmFromSheet(sheet);
  const bbox = bboxFromCenterScale(center, Number(scale), frameMm);
  const pixels = targetPixelSize(sheet, pixelRatio);
  const mpp = mPerFramePx(bbox, sheet);
  const ratioCheck = niceScaleRatio(mpp / (25.4 / LAYOUT_DPI / 1000));
  return {
    sheet,
    frameMm,
    bbox,
    pixels,
    dpi,
    layoutDpi: LAYOUT_DPI,
    printDpi: dpi,
    pixelRatio,
    scale: Number(scale),
    scaleBar: {
      mPerFramePx: mpp,
      lengthM: pickScaleBarLength(mpp, sheet.cs),
      reportedRatio: ratioCheck
    }
  };
}

export { MAP_SCALES, PAPER_DEFS, PIXEL_RATIO, LAYOUT_DPI, PRINT_DPI, NICE_STEPS };
