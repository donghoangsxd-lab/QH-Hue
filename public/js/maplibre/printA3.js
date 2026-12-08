// In prototype A3: một frame pixelRatio ≈ 300/96, maxCanvasSize↑, log MAX_TEXTURE_SIZE, PNG, map.remove().

import { buildPrototypeStyle } from './style.js';
import { addPlanningLayers } from './planning.js';
import { PROTO_CENTER, PROTO_PLANS } from './plans.js';

export const A3_MM = { w: 420, h: 297 };
export const PRINT_DPI = 300;
export const PIXEL_RATIO = PRINT_DPI / 96; // ≈ 3.125

function mmToCssPx(mm) {
  return (mm / 25.4) * 96;
}

function readMaxTextureSize() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return null;
    const n = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return n;
  } catch {
    return null;
  }
}

/**
 * Vẽ một khung A3 landscape tại tâm/zoom hiện tại (hoặc opts), xuất PNG, gỡ map tạm.
 * @returns {Promise<{ blob: Blob, maxTextureSize: number|null, pixelRatio: number, cssSize: {w:number,h:number}, removed: boolean }>}
 */
export async function printA3Prototype(maplibregl, Protocol, view = {}, plans = PROTO_PLANS) {
  const maxTextureSize = readMaxTextureSize();
  console.info('[maplibre-print] MAX_TEXTURE_SIZE=', maxTextureSize);

  const cssW = Math.round(mmToCssPx(A3_MM.w));
  const cssH = Math.round(mmToCssPx(A3_MM.h));
  const pixelRatio = PIXEL_RATIO;

  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${cssW}px;height:${cssH}px;opacity:0;pointer-events:none;`;
  document.body.appendChild(host);

  // Nới trần canvas MapLibre trước khi tạo map in.
  if (typeof maplibregl.setMaxCanvasSize === 'function') {
    maplibregl.setMaxCanvasSize(Math.max(8192, Math.floor((maxTextureSize || 8192) * 0.95)));
  } else if (maplibregl.config) {
    maplibregl.config.MAX_CANVAS_SIZE = Math.max(8192, Math.floor((maxTextureSize || 8192) * 0.95));
  }

  // Protocol pmtiles có thể đã đăng ký ở boot chính — không gỡ sau in (map chính còn dùng).
  try {
    const protocol = new Protocol();
    maplibregl.addProtocol('pmtiles', protocol.tile);
  } catch { /* already registered */ }

  const printMap = new maplibregl.Map({
    container: host,
    style: buildPrototypeStyle(),
    center: view.center || [PROTO_CENTER.lng, PROTO_CENTER.lat],
    zoom: view.zoom ?? 15,
    bearing: view.bearing || 0,
    pitch: 0,
    interactive: false,
    attributionControl: false,
    pixelRatio,
    fadeDuration: 0
  });

  try {
    await new Promise((resolve, reject) => {
      printMap.once('load', resolve);
      printMap.once('error', (e) => reject(e?.error || e));
    });
    addPlanningLayers(printMap, plans);
    await new Promise((resolve) => {
      const done = () => resolve();
      printMap.once('idle', done);
      setTimeout(done, 8000);
    });

    const canvas = printMap.getCanvas();
    const blob = await new Promise((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/png');
    });
    return {
      blob,
      maxTextureSize,
      pixelRatio,
      cssSize: { w: cssW, h: cssH },
      canvasSize: { w: canvas.width, h: canvas.height },
      removed: false
    };
  } finally {
    try {
      printMap.remove();
    } catch { /* */ }
    host.remove();
  }
}

export async function downloadA3Png(maplibregl, Protocol, view) {
  const result = await printA3Prototype(maplibregl, Protocol, view);
  if (result.blob) {
    const url = URL.createObjectURL(result.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'qh-hue-maplibre-a3.png';
    a.click();
    URL.revokeObjectURL(url);
  }
  result.removed = true;
  return result;
}
