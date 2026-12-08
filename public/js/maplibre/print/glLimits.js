/**
 * Đọc giới hạn WebGL + khóa 1 context in đồng thời.
 * Trình duyệt only — Node trả về null / stub.
 */

import { DEFAULT_MAX_CANVAS, MAX_PRINT_GL_CONTEXTS } from './constants.js';

let printSlots = MAX_PRINT_GL_CONTEXTS;
const waiters = [];

export function readGlLimits(documentRef = typeof document !== 'undefined' ? document : null) {
  if (!documentRef || typeof documentRef.createElement !== 'function') {
    return {
      maxTextureSize: null,
      maxRenderbufferSize: null,
      maxCanvasSize: DEFAULT_MAX_CANVAS,
      webgl: false
    };
  }
  try {
    const c = documentRef.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) {
      return {
        maxTextureSize: null,
        maxRenderbufferSize: null,
        maxCanvasSize: DEFAULT_MAX_CANVAS,
        webgl: false
      };
    }
    const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const maxRenderbufferSize = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return {
      maxTextureSize,
      maxRenderbufferSize,
      maxCanvasSize: DEFAULT_MAX_CANVAS,
      webgl: true
    };
  } catch {
    return {
      maxTextureSize: null,
      maxRenderbufferSize: null,
      maxCanvasSize: DEFAULT_MAX_CANVAS,
      webgl: false
    };
  }
}

/** Nới maxCanvasSize MapLibre trước khi tạo map in */
export function raiseMaxCanvasSize(maplibregl, glLimits) {
  const edge = Math.max(
    DEFAULT_MAX_CANVAS,
    Math.floor(Math.min(
      glLimits.maxTextureSize || DEFAULT_MAX_CANVAS,
      glLimits.maxRenderbufferSize || DEFAULT_MAX_CANVAS
    ) * 0.95)
  );
  if (typeof maplibregl.setMaxCanvasSize === 'function') {
    maplibregl.setMaxCanvasSize(edge);
  } else if (maplibregl.config) {
    maplibregl.config.MAX_CANVAS_SIZE = edge;
  }
  return edge;
}

/**
 * Thuê 1 slot GL in (trần MAX_PRINT_GL_CONTEXTS).
 * @returns {Promise<() => void>} release
 */
export function acquirePrintGlSlot() {
  if (printSlots > 0) {
    printSlots -= 1;
    return Promise.resolve(release);
  }
  return new Promise((resolve) => {
    waiters.push(() => {
      printSlots -= 1;
      resolve(release);
    });
  });

  function release() {
    printSlots = Math.min(MAX_PRINT_GL_CONTEXTS, printSlots + 1);
    const next = waiters.shift();
    if (next) next();
  }
}

/** Chỉ dùng trong test */
export function _resetPrintGlSlots() {
  printSlots = MAX_PRINT_GL_CONTEXTS;
  waiters.length = 0;
}

export function _printGlSlotState() {
  return { free: printSlots, waiting: waiters.length };
}
