/**
 * Xuất PNG / PDF — tái sử dụng jsPDF (CDN app đã dùng qua loadJsPdf / printVector.createPdf).
 * Không import Leaflet; nhận jsPDF constructor hoặc instance factory từ UI sau này.
 */

import {
  buildComposition,
  composePagePng,
  drawPageChromePdf,
  drawMapFramePdf,
  placeMapImagePdf,
  drawSideChromePdf
} from './compose.js';

/**
 * Canvas → PNG Blob
 * @param {HTMLCanvasElement} canvas
 * @returns {Promise<Blob>}
 */
export function canvasToPngBlob(canvas) {
  if (canvas.convertToBlob) {
    return canvas.convertToBlob({ type: 'image/png' });
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob thất bại'))), 'image/png');
  });
}

export function canvasToDataUrl(canvas, type = 'image/png') {
  return canvas.toDataURL(type);
}

/**
 * Xuất PNG chỉ vùng map (không chrome trang).
 */
export async function exportMapPng(mapCanvas) {
  const blob = await canvasToPngBlob(mapCanvas);
  return { blob, kind: 'map-png', width: mapCanvas.width, height: mapCanvas.height };
}

/**
 * Xuất PNG cả tờ (map + chrome).
 */
export async function exportPagePng(mapCanvas, layoutJob, meta = {}) {
  const composition = buildComposition({
    sheet: layoutJob.sheet,
    scaleBar: layoutJob.scaleBar,
    ...meta
  });
  const { canvas, blob } = await composePagePng(
    mapCanvas,
    composition,
    layoutJob.sheet,
    meta.pagePixelRatio || 1
  );
  return {
    blob,
    canvas,
    composition,
    kind: 'page-png',
    width: canvas.width,
    height: canvas.height
  };
}

/**
 * Tạo jsPDF landscape theo khổ — cùng quy ước printVector.createPdf
 * (format = [hMm, wMm] đứng + orientation landscape).
 *
 * @param {function|object} jsPdf — constructor `window.jspdf.jsPDF` hoặc factory `(opts)=>pdf`
 * @param {{ wMm: number, hMm: number, orientation?: string }} paper
 * @param {object[]} [fonts] — [{ file, b64, style }] nếu đã load (Be Vietnam Pro)
 */
export function createPrintPdf(jsPdf, paper, fonts = []) {
  const orientation = paper.orientation === 'portrait' ? 'portrait' : 'landscape';
  // jsPDF: mảng [w,h] là khổ đứng; landscape đảo cạnh
  const format = orientation === 'landscape'
    ? [paper.hMm, paper.wMm]
    : [paper.wMm, paper.hMm];

  const Ctor = jsPdf.jsPDF || jsPdf;
  const pdf = typeof Ctor === 'function'
    ? new Ctor({ unit: 'mm', format, orientation, compress: true })
    : Ctor({ unit: 'mm', format, orientation, compress: true });

  for (const f of fonts) {
    if (f?.file && f?.b64) {
      pdf.addFileToVFS(f.file, f.b64);
      pdf.addFont(f.file, f.fontName || 'BeVietnamPro', f.style || 'normal');
    }
  }
  if (fonts.length) {
    try {
      pdf.setFont(fonts[0].fontName || 'BeVietnamPro', 'normal');
    } catch { /* */ }
  }
  return pdf;
}

/**
 * PDF: ảnh map trong khung + chrome vector (khớp bố cục Leaflet side).
 *
 * @param {HTMLCanvasElement} mapCanvas
 * @param {object} layoutJob
 * @param {object} opts
 * @param {*} opts.jsPdf — bắt buộc (loadJsPdf() rồi window.jspdf)
 * @param {object[]} [opts.fonts]
 * @param {object} [opts.meta] — title, place, note, legendItems…
 * @returns {{ pdf, composition, blobPromise: Promise<Blob> }}
 */
export function exportPrintPdf(mapCanvas, layoutJob, opts = {}) {
  if (!opts.jsPdf) {
    throw new Error('exportPrintPdf cần opts.jsPdf (jspdf đã load — cùng lib app dùng)');
  }
  const composition = buildComposition({
    sheet: layoutJob.sheet,
    scaleBar: layoutJob.scaleBar,
    ...opts.meta
  });
  const pdf = createPrintPdf(opts.jsPdf, layoutJob.sheet.paper, opts.fonts || []);
  const dataUrl = canvasToDataUrl(mapCanvas);

  placeMapImagePdf(pdf, dataUrl, layoutJob.sheet);
  drawMapFramePdf(pdf, layoutJob.sheet);
  drawPageChromePdf(pdf, layoutJob.sheet);
  drawSideChromePdf(pdf, composition);

  const blobPromise = Promise.resolve(pdf.output('blob'));
  return { pdf, composition, blobPromise, kind: 'pdf' };
}

/**
 * Tải xuống Blob (trình duyệt).
 */
export function downloadBlob(blob, filename) {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
