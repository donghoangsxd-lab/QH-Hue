/**
 * Thành phần khung in (title block / chú giải / mũi tên Bắc / thước tỷ lệ) —
 * cùng bố cục cột phải Leaflet `sideHtml`, nhưng thuần canvas/PDF không DOM app.
 */

import { CITY_ORG, DEFAULT_NOTE, NICE_STEPS } from './constants.js';
import { layoutPxToMm, pickScaleBarLength } from './layout.js';

const INK = [15, 23, 42];

/**
 * Mô tả composition để UI / PDF / PNG dùng chung.
 */
export function buildComposition({
  sheet,
  scaleBar,
  title = 'BẢN ĐỒ QUY HOẠCH',
  place = 'Thành phố Huế',
  note = DEFAULT_NOTE,
  legendItems = [],
  date = null,
  basemapLabel = 'Nền vệ tinh',
  gridStepM = 500
} = {}) {
  const cs = sheet.cs || 1;
  const stamp = date || formatStamp(new Date());
  const mpp = scaleBar?.mPerFramePx || 1;
  const lenM = scaleBar?.lengthM || pickScaleBarLength(mpp, cs);
  const barCss = lenM / mpp;

  return {
    paper: sheet.paper,
    page: { w: sheet.pageW, h: sheet.pageH, wMm: sheet.paper.wMm, hMm: sheet.paper.hMm },
    mapFrame: sheet.frame,
    chrome: sheet.chrome,
    kind: sheet.kind,
    title,
    place,
    note: (note || '').trim() || DEFAULT_NOTE,
    org: CITY_ORG,
    legendItems,
    north: true,
    scale: {
      ratio: scaleBar?.reportedRatio || scaleBar?.ratio,
      lengthM: lenM,
      barCssPx: barCss,
      mPerFramePx: mpp,
      note: `(khi in đúng khổ ${sheet.paper.label})`
    },
    meta: {
      paper: `${sheet.paper.label} ${sheet.paper.orientation === 'portrait' ? 'đứng' : 'ngang'}`,
      tn: `VN-2000, KTT 107°00', múi 3° – lưới ${dotted(gridStepM)} m`,
      basemap: basemapLabel,
      source: 'Hạ tầng đô thị TP. Huế (Sở XD), OSM',
      date: stamp
    },
    cs
  };
}

/**
 * Vẽ khung đôi + cột ngăn (mm) lên jsPDF — khớp drawPageChrome Leaflet.
 * @param {*} pdf jsPDF instance
 * @param {object} sheet
 */
export function drawPageChromePdf(pdf, sheet) {
  const u = layoutPxToMm(1);
  const M = sheet.M * u;
  const W = sheet.pageW * u;
  const H = sheet.pageH * u;
  const inset = 4 * u * (sheet.s || 1);
  pdf.setDrawColor(...INK);
  pdf.setLineJoin('miter');
  pdf.setLineWidth(2.4 * u);
  pdf.rect(M, M, W - 2 * M, H - 2 * M, 'S');
  pdf.setLineWidth(0.8 * u);
  pdf.rect(M + inset, M + inset, W - 2 * M - 2 * inset, H - 2 * M - 2 * inset, 'S');
  if (sheet.SIDE_W > 0) {
    const sepX = (sheet.pageW - sheet.M - sheet.SIDE_W) * u;
    pdf.line(sepX, M + inset, sepX, H - M - inset);
  }
}

/**
 * Vẽ khung map (mm) trên PDF.
 */
export function drawMapFramePdf(pdf, sheet) {
  const u = layoutPxToMm(1);
  const F = sheet.frame;
  pdf.setDrawColor(...INK);
  pdf.setLineWidth(1.4 * u);
  pdf.rect(F.x * u, F.y * u, F.w * u, F.h * u, 'S');
}

/**
 * Đặt ảnh map vào khung PDF (mm).
 * @param {*} pdf
 * @param {string} dataUrl PNG data URL
 * @param {object} sheet
 */
export function placeMapImagePdf(pdf, dataUrl, sheet) {
  const u = layoutPxToMm(1);
  const F = sheet.frame;
  pdf.addImage(dataUrl, 'PNG', F.x * u, F.y * u, F.w * u, F.h * u, undefined, 'FAST');
}

/**
 * Vẽ mũi tên Bắc đơn giản + chữ tỷ lệ trên PDF (cột chrome).
 */
export function drawNorthAndScalePdf(pdf, composition) {
  const chrome = composition.chrome;
  if (!chrome?.regions?.northScale) return;
  const r = chrome.regions.northScale;
  const u = layoutPxToMm(1);
  const cs = composition.cs || 1;
  const x = r.x * u;
  const y = r.y * u;

  // North arrow (tam giác)
  const ax = x + 6 * u * cs;
  const ay = y + 8 * u * cs;
  pdf.setFillColor(...INK);
  pdf.triangle(ax, ay, ax - 3 * u * cs, ay + 14 * u * cs, ax + 3 * u * cs, ay + 14 * u * cs, 'F');
  pdf.setFontSize(8 * cs);
  pdf.setTextColor(...INK);
  pdf.text('N', ax, ay - 1 * u * cs, { align: 'center' });

  const sx = x + 18 * u * cs;
  pdf.setFontSize(10 * cs);
  const ratio = composition.scale?.ratio;
  if (ratio) pdf.text(`Tỷ lệ 1:${dotted(ratio)}`, sx, y + 10 * u * cs);
  const barW = (composition.scale?.barCssPx || 80) * u;
  const barY = y + 18 * u * cs;
  pdf.setFillColor(15, 23, 42);
  pdf.rect(sx, barY, barW / 2, 2.2 * u * cs, 'F');
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(...INK);
  pdf.rect(sx + barW / 2, barY, barW / 2, 2.2 * u * cs, 'FD');
  pdf.setFontSize(7 * cs);
  const lenM = composition.scale?.lengthM || 0;
  const unit = lenM >= 1000 ? 'km' : 'm';
  const label = lenM >= 1000 ? `${lenM / 1000}` : `${Math.round(lenM)}`;
  pdf.text(`0`, sx, barY + 8 * u * cs);
  pdf.text(`${label} ${unit}`, sx + barW, barY + 8 * u * cs, { align: 'right' });
  if (composition.scale?.note) {
    pdf.setFontSize(6.5 * cs);
    pdf.text(composition.scale.note, sx, barY + 14 * u * cs);
  }
}

/**
 * Vẽ khối org/title/place/legend/notes/meta tối giản trên PDF.
 */
export function drawSideChromePdf(pdf, composition) {
  const chrome = composition.chrome;
  if (!chrome?.regions) return;
  const u = layoutPxToMm(1);
  const cs = composition.cs || 1;
  const { org, title, place, legend, notes, meta } = chrome.regions;
  pdf.setTextColor(...INK);

  pdf.setFontSize(8 * cs);
  pdf.text(composition.org.line1, org.x * u, (org.y + 10 * cs) * u);
  pdf.setFont(undefined, 'bold');
  pdf.setFontSize(10 * cs);
  pdf.text(composition.org.line2, org.x * u, (org.y + 22 * cs) * u);
  pdf.setFont(undefined, 'normal');

  pdf.setFontSize(12 * cs);
  pdf.setFont(undefined, 'bold');
  const titleLines = pdf.splitTextToSize(composition.title, title.w * u);
  pdf.text(titleLines, title.x * u, (title.y + 14 * cs) * u);
  pdf.setFont(undefined, 'normal');

  pdf.setFontSize(9 * cs);
  pdf.text(composition.place, place.x * u, (place.y + 12 * cs) * u);

  drawNorthAndScalePdf(pdf, composition);

  pdf.setFontSize(8 * cs);
  pdf.setFont(undefined, 'bold');
  pdf.text('CHÚ GIẢI', legend.x * u, (legend.y + 10 * cs) * u);
  pdf.setFont(undefined, 'normal');
  let ly = legend.y + 22 * cs;
  const items = composition.legendItems?.length
    ? composition.legendItems
    : [{ label: 'Không bật lớp chuyên đề nào' }];
  for (const it of items.slice(0, 24)) {
    const label = typeof it === 'string' ? it : it.label;
    pdf.setFontSize(7.5 * cs);
    pdf.text(String(label), legend.x * u, ly * u);
    ly += 11 * cs;
    if (ly > legend.y + legend.h - 4 * cs) break;
  }

  pdf.setFont(undefined, 'bold');
  pdf.setFontSize(8 * cs);
  pdf.text('GHI CHÚ', notes.x * u, (notes.y + 10 * cs) * u);
  pdf.setFont(undefined, 'normal');
  pdf.setFontSize(7 * cs);
  const noteLines = pdf.splitTextToSize(composition.note, notes.w * u);
  pdf.text(noteLines, notes.x * u, (notes.y + 20 * cs) * u);

  pdf.setFontSize(6.5 * cs);
  let my = meta.y + 8 * cs;
  const metaLines = [
    `Khổ: ${composition.meta.paper}`,
    `TN: ${composition.meta.tn}`,
    `Nền: ${composition.meta.basemap}`,
    `Nguồn: ${composition.meta.source}`,
    `Ngày: ${composition.meta.date}`
  ];
  for (const line of metaLines) {
    pdf.text(line, meta.x * u, my * u);
    my += 9 * cs;
  }
}

/**
 * Compose PNG cả trang trên Offscreen/Canvas2D (trình duyệt).
 * @param {HTMLCanvasElement|OffscreenCanvas} mapCanvas — chỉ vùng map (device px)
 * @param {object} composition
 * @param {object} sheet
 * @param {number} [pagePr=1] pixelRatio trang (thường 1–2, không cần 300dpi chữ)
 */
export async function composePagePng(mapCanvas, composition, sheet, pagePr = 1) {
  const W = Math.round(sheet.pageW * pagePr);
  const H = Math.round(sheet.pageH * pagePr);
  const canvas = typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(W, H)
    : Object.assign(document.createElement('canvas'), { width: W, height: H });
  if (!(canvas instanceof OffscreenCanvas)) {
    canvas.width = W;
    canvas.height = H;
  }
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2 * pagePr * (sheet.s || 1);
  const M = sheet.M * pagePr;
  ctx.strokeRect(M, M, W - 2 * M, H - 2 * M);

  const F = sheet.frame;
  ctx.drawImage(
    mapCanvas,
    F.x * pagePr,
    F.y * pagePr,
    F.w * pagePr,
    F.h * pagePr
  );
  ctx.lineWidth = 1.2 * pagePr;
  ctx.strokeRect(F.x * pagePr, F.y * pagePr, F.w * pagePr, F.h * pagePr);

  if (sheet.SIDE_W > 0) {
    const sepX = (sheet.pageW - sheet.M - sheet.SIDE_W) * pagePr;
    ctx.beginPath();
    ctx.moveTo(sepX, M);
    ctx.lineTo(sepX, H - M);
    ctx.stroke();
    drawSideChromeCanvas(ctx, composition, pagePr);
  }

  if (canvas.convertToBlob) {
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return { canvas, blob };
  }
  const blob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  return { canvas, blob };
}

function drawSideChromeCanvas(ctx, composition, pr) {
  const chrome = composition.chrome;
  if (!chrome) return;
  const cs = composition.cs || 1;
  ctx.fillStyle = '#0f172a';
  ctx.textBaseline = 'top';
  const x = chrome.x * pr;
  let y = chrome.y * pr;
  ctx.font = `${8 * cs * pr}px sans-serif`;
  ctx.fillText(composition.org.line1, x, y);
  y += 12 * cs * pr;
  ctx.font = `bold ${10 * cs * pr}px sans-serif`;
  ctx.fillText(composition.org.line2, x, y);
  y += 18 * cs * pr;
  ctx.font = `bold ${12 * cs * pr}px sans-serif`;
  wrapFillText(ctx, composition.title, x, y, chrome.w * pr, 14 * cs * pr);
  y += 36 * cs * pr;
  ctx.font = `${9 * cs * pr}px sans-serif`;
  ctx.fillText(composition.place, x, y);
  y += 20 * cs * pr;
  ctx.font = `${10 * cs * pr}px sans-serif`;
  if (composition.scale?.ratio) {
    ctx.fillText(`Tỷ lệ 1:${dotted(composition.scale.ratio)}`, x, y);
  }
}

function wrapFillText(ctx, text, x, y, maxW, lineH) {
  const words = String(text).split(/\s+/);
  let line = '';
  let yy = y;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, yy);
      line = w;
      yy += lineH;
    } else line = test;
  }
  if (line) ctx.fillText(line, x, yy);
}

function dotted(n) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function formatStamp(now) {
  const p2 = (n) => String(n).padStart(2, '0');
  return `${p2(now.getDate())}/${p2(now.getMonth() + 1)}/${now.getFullYear()} ${p2(now.getHours())}:${p2(now.getMinutes())}`;
}

export { NICE_STEPS, INK };
