/**
 * Vẽ đối tượng phác thảo / đo / chữ MapLibre lên PDF (vector), khớp lớp tools + HTML overlay.
 * Dùng sau khi đã đặt ảnh nền map — không phụ thuộc Leaflet / html2canvas.
 */

import { parseColor, setAlpha, cleanText, setFont } from '../../printVector.js';
import { SRC, LAYER } from '../tools/constants.js';

/** ISO 216 — cạnh ngắn × dài (mm đứng). Landscape: w = dài, h = ngắn. */
export const ISO_PAPER_MM = Object.freeze({
  a4: { id: 'a4', label: 'A4', shortMm: 210, longMm: 297 },
  a3: { id: 'a3', label: 'A3', shortMm: 297, longMm: 420 },
  a2: { id: 'a2', label: 'A2', shortMm: 420, longMm: 594 },
  a1: { id: 'a1', label: 'A1', shortMm: 594, longMm: 841 },
  a0: { id: 'a0', label: 'A0', shortMm: 841, longMm: 1189 },
  '2a0': { id: '2a0', label: '2A0', shortMm: 1189, longMm: 1682 },
  '4a0': { id: '4a0', label: '4A0', shortMm: 1682, longMm: 2378 }
});

/** jsPDF 2.5.1 không có named format 2a0/4a0 → string id sẽ rơi về A4. */
export const JSPDF_NAMED_FORMATS = new Set([
  'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10',
  'b0', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9', 'b10',
  'c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10',
  'letter', 'legal', 'tabloid', 'ledger', 'junior-legal', 'credit-card'
]);

const STROKE_K_CAP = 0.55;
const TOOL_LAYER_IDS = Object.values(LAYER);
const TOOL_SOURCE_IDS = Object.values(SRC);

/**
 * Chuẩn hóa khổ giấy → kích thước landscape (mm) + format portrait cho jsPDF.
 * @param {string|{id?:string,wMm?:number,hMm?:number,shortMm?:number,longMm?:number}|number[]} paperOrFormat
 * @returns {{ id: string, label: string, wMm: number, hMm: number, orientation: 'landscape', formatPortraitMm: [number, number] }}
 */
export function resolveLandscapePaperMm(paperOrFormat) {
  if (Array.isArray(paperOrFormat) && paperOrFormat.length >= 2) {
    const a = Number(paperOrFormat[0]);
    const b = Number(paperOrFormat[1]);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) {
      throw new Error('resolveLandscapePaperMm: mảng format không hợp lệ');
    }
    const wMm = Math.max(a, b);
    const hMm = Math.min(a, b);
    return {
      id: 'custom',
      label: `${Math.round(wMm)}×${Math.round(hMm)}`,
      wMm,
      hMm,
      orientation: 'landscape',
      formatPortraitMm: [hMm, wMm]
    };
  }

  if (paperOrFormat && typeof paperOrFormat === 'object') {
    const id = String(paperOrFormat.id || '').toLowerCase();
    const known = id ? ISO_PAPER_MM[id] : null;
    let wMm = Number(paperOrFormat.wMm);
    let hMm = Number(paperOrFormat.hMm);
    if ((!Number.isFinite(wMm) || !Number.isFinite(hMm) || wMm <= 0 || hMm <= 0) && known) {
      wMm = known.longMm;
      hMm = known.shortMm;
    }
    if ((!Number.isFinite(wMm) || !Number.isFinite(hMm)) && Number.isFinite(paperOrFormat.longMm)) {
      wMm = Number(paperOrFormat.longMm);
      hMm = Number(paperOrFormat.shortMm);
    }
    if (!Number.isFinite(wMm) || !Number.isFinite(hMm) || wMm <= 0 || hMm <= 0) {
      throw new Error('resolveLandscapePaperMm: thiếu wMm/hMm');
    }
    // Đảm bảo landscape: cạnh dài = width
    if (hMm > wMm) {
      const t = wMm;
      wMm = hMm;
      hMm = t;
    }
    const def = known || { id: id || 'custom', label: paperOrFormat.label || id || 'custom' };
    return {
      id: def.id,
      label: paperOrFormat.label || def.label,
      wMm,
      hMm,
      orientation: 'landscape',
      formatPortraitMm: [hMm, wMm]
    };
  }

  if (typeof paperOrFormat === 'string') {
    const id = paperOrFormat.toLowerCase();
    const known = ISO_PAPER_MM[id];
    if (!known) {
      throw new Error(
        `resolveLandscapePaperMm: khổ "${paperOrFormat}" không hỗ trợ` +
        (JSPDF_NAMED_FORMATS.has(id) ? '' : ' (jsPDF cũng không có named format này — sẽ rơi về A4)')
      );
    }
    return {
      id: known.id,
      label: known.label,
      wMm: known.longMm,
      hMm: known.shortMm,
      orientation: 'landscape',
      formatPortraitMm: [known.shortMm, known.longMm]
    };
  }

  throw new Error('resolveLandscapePaperMm: đầu vào không hợp lệ');
}

/**
 * Kiểm tra pageSize jsPDF khớp khổ landscape (mm).
 * @returns {{ ok: boolean, width: number, height: number, expectedW: number, expectedH: number }}
 */
export function assertPdfPageSizeMm(pdf, paper, eps = 0.75) {
  const resolved = resolveLandscapePaperMm(paper);
  const width = Number(pdf?.internal?.pageSize?.getWidth?.() ?? pdf?.internal?.pageSize?.width);
  const height = Number(pdf?.internal?.pageSize?.getHeight?.() ?? pdf?.internal?.pageSize?.height);
  const ok = Number.isFinite(width) && Number.isFinite(height)
    && Math.abs(width - resolved.wMm) <= eps
    && Math.abs(height - resolved.hMm) <= eps;
  return {
    ok,
    width,
    height,
    expectedW: resolved.wMm,
    expectedH: resolved.hMm,
    id: resolved.id
  };
}

/** Thống kê item phác thảo — dùng test + debug xuất PDF */
export function sketchExportCoverage(items) {
  const list = Array.isArray(items) ? items : [];
  let shapes = 0;
  let texts = 0;
  let labels = 0;
  for (const it of list) {
    if (!it) continue;
    if (it.tool === 'text') {
      if (String(it.text || '').trim()) texts += 1;
      continue;
    }
    shapes += 1;
    if (String(it.label || '').trim()) labels += 1;
  }
  return {
    total: list.length,
    shapes,
    texts,
    labels,
    hasSketchOrText: shapes > 0 || texts > 0,
    pathTokens: ['paintSketchItemsToPdf', 'resolveLandscapePaperMm', 'assertPdfPageSizeMm', 'injectToolsIntoPrintStyle']
  };
}

/**
 * Ép nguồn tools-* trong style in từ items live (tránh getStyle() mất data GeoJSON).
 * @param {object} style — MapLibre style object (mutable)
 * @param {object[]} items
 * @returns {{ injected: boolean, featureCount: number }}
 */
export function injectToolsIntoPrintStyle(style, items) {
  if (!style || typeof style !== 'object') return { injected: false, featureCount: 0 };
  const features = [];
  for (const it of items || []) {
    for (const f of itemToPrintFeatures(it)) features.push(f);
  }
  const fc = { type: 'FeatureCollection', features };
  style.sources = style.sources || {};
  for (const sid of TOOL_SOURCE_IDS) {
    const prev = style.sources[sid];
    if (sid === SRC.features) {
      style.sources[sid] = {
        type: 'geojson',
        data: fc,
        promoteId: prev?.promoteId || 'id'
      };
    } else if (!prev) {
      style.sources[sid] = {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
        promoteId: 'id'
      };
    } else if (prev.type === 'geojson' && prev.data === undefined) {
      prev.data = { type: 'FeatureCollection', features: [] };
    }
  }
  return { injected: true, featureCount: features.length };
}

/** Đưa lớp tools lên trên cùng trên map in (tránh bị lớp khác đè). */
export function raiseToolLayersOnMap(map) {
  if (!map?.moveLayer) return 0;
  let n = 0;
  for (const id of TOOL_LAYER_IDS) {
    if (map.getLayer?.(id)) {
      try {
        map.moveLayer(id);
        n += 1;
      } catch { /* */ }
    }
  }
  return n;
}

/**
 * Project lng/lat → mm trong khung in.
 * @param {*} map MapLibre map (cần .project)
 * @param {{x:number,y:number,w:number,h:number}} rect vùng chụp (CSS px trên map container)
 * @param {{x:number,y:number,w:number,h:number}} frameMm khung trên giấy
 */
export function projectLngLatToFrameMm(map, lng, lat, rect, frameMm) {
  const p = map.project([lng, lat]);
  const k = frameMm.w / Math.max(1e-9, rect.w);
  return {
    x: frameMm.x + (p.x - rect.x) * k,
    y: frameMm.y + (p.y - rect.y) * k
  };
}

function itemToPrintFeatures(it) {
  if (!it || it.tool === 'text') return [];
  const color = it.color || '#f43f5e';
  const base = {
    id: it.id,
    kind: it.kind || it.tool,
    tool: it.tool,
    color,
    weight: it.weight || (String(it.tool || '').startsWith('measure') ? 5 : 3),
    dash: !!it.dash,
    opacity: it.opacity == null ? 1 : +it.opacity,
    label: it.label || ''
  };
  const pts = it.pts || [];
  const out = [];
  if (it.tool === 'point' || (pts.length === 1 && it.tool !== 'circle')) {
    const p = pts[0];
    if (!p) return out;
    out.push({
      type: 'Feature',
      properties: base,
      geometry: { type: 'Point', coordinates: [+p.lng, +p.lat] }
    });
    return out;
  }
  if (it.tool === 'circle' && it.ring?.length) {
    out.push({
      type: 'Feature',
      properties: { ...base, tool: 'circle' },
      geometry: { type: 'Polygon', coordinates: [it.ring.map((c) => Array.isArray(c) ? [+c[0], +c[1]] : [+c.lng, +c.lat])] }
    });
    return out;
  }
  if (it.tool === 'polygon' || it.tool === 'house' || it.tool === 'measure-area') {
    const ring = pts.map((p) => [+p.lng, +p.lat]);
    if (ring.length && (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])) {
      ring.push(ring[0]);
    }
    if (ring.length >= 4) {
      out.push({
        type: 'Feature',
        properties: base,
        geometry: { type: 'Polygon', coordinates: [ring] }
      });
    }
    return out;
  }
  if (pts.length >= 2) {
    out.push({
      type: 'Feature',
      properties: base,
      geometry: {
        type: 'LineString',
        coordinates: pts.map((p) => [+p.lng, +p.lat])
      }
    });
  }
  return out;
}

function applyStrokeStyle(pdf, color, weightMm, dash, opacity) {
  const c = parseColor(color) || { r: 244, g: 63, b: 94, a: 1 };
  pdf.setDrawColor(c.r, c.g, c.b);
  pdf.setLineWidth(Math.max(0.05, weightMm));
  if (dash) pdf.setLineDashPattern([Math.max(0.4, weightMm * 2.2), Math.max(0.3, weightMm * 1.6)], 0);
  else pdf.setLineDashPattern([], 0);
  setAlpha(pdf, opacity * (c.a || 1), opacity * (c.a || 1));
}

function applyFillStyle(pdf, color, opacity) {
  const c = parseColor(color) || { r: 244, g: 63, b: 94, a: 1 };
  pdf.setFillColor(c.r, c.g, c.b);
  setAlpha(pdf, opacity * (c.a || 1) * 0.28, 1);
}

/**
 * Vẽ toàn bộ items phác thảo + chữ + nhãn đo lên PDF trong khung map.
 * @returns {{ shapes: number, texts: number, labels: number }}
 */
export function paintSketchItemsToPdf(pdf, map, rect, frameMm, items, opts = {}) {
  const list = Array.isArray(items) ? items : [];
  const stats = { shapes: 0, texts: 0, labels: 0 };
  if (!pdf || !map || !rect || !frameMm || !list.length) return stats;

  const k = frameMm.w / Math.max(1e-9, rect.w);
  const strokeK = Math.min(k, opts.strokeKCap != null ? opts.strokeKCap : STROKE_K_CAP);
  const toMm = (lng, lat) => projectLngLatToFrameMm(map, lng, lat, rect, frameMm);

  pdf.saveGraphicsState?.();
  try {
    if (typeof pdf.rect === 'function' && typeof pdf.clip === 'function') {
      pdf.rect(frameMm.x, frameMm.y, frameMm.w, frameMm.h, null);
      pdf.clip();
      pdf.discardPath?.();
    }
  } catch { /* clip optional */ }

  for (const it of list) {
    if (!it) continue;
    if (it.tool === 'text') {
      const p = it.pts?.[0];
      const text = String(it.text || '').trim();
      if (!p || !text) continue;
      const pt = toMm(+p.lng, +p.lat);
      const sizePx = Number(it.sizePx) || 16;
      const color = parseColor(it.color || '#22d3ee') || { r: 34, g: 211, b: 238, a: 1 };
      // px màn → pt PDF; trần scale tránh chữ phình trên 4A0
      const fontPt = Math.max(5, Math.min(48, sizePx * 0.75 * Math.min(Math.max(k, 0.35), 1.35)));
      try { setFont(pdf, !!it.bold, fontPt / 0.75); } catch {
        try { pdf.setFontSize(fontPt); } catch { /* */ }
      }
      pdf.setTextColor(color.r, color.g, color.b);
      setAlpha(pdf, (it.opacity == null ? 1 : +it.opacity) * (color.a || 1), 1);
      const lines = cleanText(text).split(/\n/);
      const lineH = fontPt * 0.42;
      lines.forEach((line, i) => {
        pdf.text(line, pt.x, pt.y + i * lineH, {
          align: 'center',
          baseline: 'middle'
        });
      });
      if (it.underline) {
        const tw = pdf.getTextWidth?.(lines[0] || '') || fontPt * 0.5 * (lines[0] || '').length;
        pdf.setDrawColor(color.r, color.g, color.b);
        pdf.setLineWidth(0.15);
        pdf.line(pt.x - tw / 2, pt.y + lineH * 0.55, pt.x + tw / 2, pt.y + lineH * 0.55);
      }
      stats.texts += 1;
      continue;
    }

    const opacity = it.opacity == null ? 1 : +it.opacity;
    const weightMm = Math.max(0.08, (Number(it.weight) || 3) * strokeK);
    const color = it.color || '#f43f5e';

    if (it.tool === 'point' || ((it.pts || []).length === 1 && it.tool !== 'circle' && it.tool !== 'polygon' && it.tool !== 'house' && it.tool !== 'measure-area')) {
      const p = it.pts?.[0];
      if (!p) continue;
      const pt = toMm(+p.lng, +p.lat);
      const r = Math.max(0.35, 2.2 * strokeK);
      applyFillStyle(pdf, color, opacity);
      pdf.circle(pt.x, pt.y, r, 'F');
      applyStrokeStyle(pdf, '#020617', Math.max(0.08, 0.35 * strokeK), false, 1);
      pdf.circle(pt.x, pt.y, r, 'S');
      stats.shapes += 1;
      continue;
    }

    let ring = null;
    if (it.tool === 'circle' && it.ring?.length) {
      ring = it.ring.map((c) => (Array.isArray(c) ? { lng: +c[0], lat: +c[1] } : { lng: +c.lng, lat: +c.lat }));
    } else if (it.tool === 'polygon' || it.tool === 'house' || it.tool === 'measure-area') {
      ring = (it.pts || []).map((p) => ({ lng: +p.lng, lat: +p.lat }));
    }

    if (ring && ring.length >= 3) {
      const mm = ring.map((p) => toMm(p.lng, p.lat));
      applyFillStyle(pdf, color, opacity);
      pdf.moveTo(mm[0].x, mm[0].y);
      for (let i = 1; i < mm.length; i++) pdf.lineTo(mm[i].x, mm[i].y);
      pdf.close?.();
      pdf.fill();
      applyStrokeStyle(pdf, color, weightMm, !!it.dash, opacity);
      pdf.moveTo(mm[0].x, mm[0].y);
      for (let i = 1; i < mm.length; i++) pdf.lineTo(mm[i].x, mm[i].y);
      pdf.close?.();
      pdf.stroke();
      stats.shapes += 1;
    } else if ((it.pts || []).length >= 2) {
      const mm = it.pts.map((p) => toMm(+p.lng, +p.lat));
      applyStrokeStyle(pdf, color, weightMm, !!it.dash, opacity);
      pdf.moveTo(mm[0].x, mm[0].y);
      for (let i = 1; i < mm.length; i++) pdf.lineTo(mm[i].x, mm[i].y);
      pdf.stroke();
      // Mũi tên (arrow): đầu nhọn tại điểm cuối
      if (it.tool === 'arrow' && mm.length >= 2) {
        const a = mm[mm.length - 2];
        const b = mm[mm.length - 1];
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const ah = Math.max(0.8, 4 * strokeK);
        applyFillStyle(pdf, color, opacity);
        pdf.moveTo(b.x, b.y);
        pdf.lineTo(b.x - ah * Math.cos(ang - 0.4), b.y - ah * Math.sin(ang - 0.4));
        pdf.lineTo(b.x - ah * Math.cos(ang + 0.4), b.y - ah * Math.sin(ang + 0.4));
        pdf.close?.();
        pdf.fill();
      }
      stats.shapes += 1;
    }

    const label = String(it.label || '').trim();
    if (label && (it.pts || []).length) {
      const mid = it.pts[Math.floor(it.pts.length / 2)];
      const pt = toMm(+mid.lng, +mid.lat);
      const lc = parseColor(it.color || '#38bdf8') || { r: 56, g: 189, b: 248, a: 1 };
      try { pdf.setFontSize(Math.max(6, Math.min(18, 9 * Math.min(k, 1.2)))); } catch { /* */ }
      pdf.setTextColor(lc.r, lc.g, lc.b);
      setAlpha(pdf, 1, 1);
      pdf.text(cleanText(label), pt.x, pt.y - 1.2 * Math.min(k, 1), {
        align: 'center',
        baseline: 'bottom'
      });
      stats.labels += 1;
    }
  }

  try { pdf.restoreGraphicsState?.(); } catch { /* */ }
  pdf.setLineDashPattern?.([], 0);
  setAlpha(pdf, 1, 1);
  return stats;
}

/**
 * Lấy items từ API tools (window.__maplibreTools) — an toàn khi thiếu.
 */
export function readLiveSketchItems() {
  try {
    const api = typeof window !== 'undefined' ? window.__maplibreTools : null;
    const items = api?.getItems?.();
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}
