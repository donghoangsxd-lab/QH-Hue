/**
 * Tôn trọng trần số map WebGL (migration §8 / §10).
 * Module 3D CHỈ gắn lớp lên map chính — không tạo MapLibre.Map / canvas WebGL mới.
 */

import { MAX_WEBGL_MAPS } from './constants.js';

/**
 * Đếm canvas MapLibre còn sống trong document (xấp xỉ số context GL).
 * @param {Document} [doc]
 */
export function countMapLibreCanvases(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc?.querySelectorAll) return 0;
  return doc.querySelectorAll('.maplibregl-canvas, .mapboxgl-canvas').length;
}

/**
 * Có được phép bật lớp 3D trên `map` không.
 * Không tạo map mới; nếu đã vượt trần GL (ví dụ đang in + so sánh), từ chối show().
 *
 * @param {object} map MapLibre map chính
 * @param {{ maxMaps?: number, documentRef?: Document }} [opts]
 */
export function canAttachBuildings3d(map, opts = {}) {
  if (!map || typeof map.addLayer !== 'function' || typeof map.addSource !== 'function') {
    return { ok: false, reason: 'no-map' };
  }
  const max = opts.maxMaps == null ? MAX_WEBGL_MAPS : opts.maxMaps;
  const n = countMapLibreCanvases(opts.documentRef);
  // Map chính đã có ≥1 canvas; phụ thêm không được vượt max.
  if (n > max) {
    return { ok: false, reason: 'webgl-ceiling', maps: n, max };
  }
  return { ok: true, maps: n, max };
}

/** Stub API khi tắt êm (thiếu tile / vượt trần / destroy). */
export function disabledApi(reason = 'disabled') {
  const noop = () => {};
  return {
    enabled: false,
    reason,
    show: noop,
    hide: noop,
    setOpacity: noop,
    destroy: noop,
    getLayerIds: () => [],
    isVisible: () => false
  };
}
