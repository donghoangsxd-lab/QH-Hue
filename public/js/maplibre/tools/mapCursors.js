/**
 * Con trỏ GIS/CAD theo ngữ cảnh — class trên container + CSS;
 * không để canvas.style.cursor xung đột / kẹt.
 *
 * Thứ tự ưu tiên:
 *   draggingHandle / moving (đang kéo)
 *   > draw / measure
 *   > text
 *   > hover núm (vertex / mid)
 *   > hover đối tượng phác thảo
 *   > hover đối tượng GIS (featureHover — hoverHighlightGl)
 *   > đang pan bản đồ
 *   > default
 */

/** Công cụ vẽ/đo dùng crosshair CAD. */
export const DRAW_CURSOR_TOOLS = new Set([
  'measure-distance',
  'measure-area',
  'measure-profile',
  'sketch-point',
  'sketch-line',
  'sketch-polygon',
  'sketch-circle',
  'draw-house'
]);

/** Class cursor do helper quản lý (gỡ hết trước khi gắn lại). */
export const MAP_CURSOR_CLASSES = Object.freeze([
  'map-panning',
  'map-cursor-pointer',
  'map-cursor-move',
  'sketch-snapped',
  'sketch-dragging',
  'sketch-handle-vertex-hover',
  'sketch-handle-mid-hover'
]);

/**
 * @param {{
 *   tool?: string|null,
 *   moving?: boolean,
 *   draggingHandle?: boolean,
 *   sketchDragging?: boolean,
 *   moveReady?: boolean,
 *   textMode?: boolean,
 *   snapped?: boolean,
 *   handleHover?: 'vertex'|'mid'|null,
 *   hoveredId?: string|null,
 *   selectedId?: string|null,
 *   featureHover?: boolean,
 *   mapPanning?: boolean
 * }} s
 * @returns {'dragging'|'move'|'crosshair'|'snap'|'text'|'grab'|'plus'|'pointer'|'grabbing'|'default'}
 */
export function resolveMapCursor(s = {}) {
  if (s.draggingHandle || (s.moving && s.sketchDragging)) return 'dragging';
  if (s.moving || s.moveReady) return 'move';
  if (s.tool && DRAW_CURSOR_TOOLS.has(s.tool)) return s.snapped ? 'snap' : 'crosshair';
  if (s.tool === 'sketch-text' || s.textMode) return 'text';
  if (s.handleHover === 'vertex') return 'grab';
  if (s.handleHover === 'mid') return 'plus';
  if (s.hoveredId && s.selectedId && s.hoveredId === s.selectedId) return 'move';
  if (s.hoveredId) return 'pointer';
  if (s.featureHover) return 'pointer';
  if (s.mapPanning) return 'grabbing';
  return 'default';
}

/**
 * Đồng bộ class theo mode đã resolve; luôn xóa canvas.style.cursor
 * để CSS (và class) quyết định — tránh kẹt grab/pointer.
 * @param {Element|null|undefined} container
 * @param {{ getCanvas?: () => HTMLElement|null }|null|undefined} map
 * @param {ReturnType<typeof resolveMapCursor>} mode
 * @param {{ snapped?: boolean }} [extra]
 */
export function applyMapCursor(container, map, mode, extra = {}) {
  clearInlineCanvasCursor(map);
  if (!container?.classList) return;
  for (const c of MAP_CURSOR_CLASSES) container.classList.remove(c);

  if (extra.snapped && (mode === 'crosshair' || mode === 'snap')) {
    container.classList.add('sketch-snapped');
  }

  switch (mode) {
    case 'dragging':
      container.classList.add('sketch-dragging');
      break;
    case 'move':
      container.classList.add('map-cursor-move');
      break;
    case 'pointer':
      container.classList.add('map-cursor-pointer');
      break;
    case 'grab':
      container.classList.add('sketch-handle-vertex-hover');
      break;
    case 'plus':
      container.classList.add('sketch-handle-mid-hover');
      break;
    case 'grabbing':
      container.classList.add('map-panning');
      break;
    case 'snap':
      container.classList.add('sketch-snapped');
      break;
    default:
      break;
  }
}

export function clearInlineCanvasCursor(map) {
  try {
    const canvas = map?.getCanvas?.();
    if (canvas?.style) canvas.style.cursor = '';
  } catch { /* */ }
}

/**
 * Gắn dragstart/dragend → class map-panning (chỉ khi không tool vẽ/chữ đang chiếm cursor).
 * @returns {{ destroy: () => void }}
 */
export function bindMapPanCursor(map, container, isToolCursorActive) {
  if (!map || !container) return { destroy() {} };
  const onStart = () => {
    if (typeof isToolCursorActive === 'function' && isToolCursorActive()) return;
    container.classList.add('map-panning');
    clearInlineCanvasCursor(map);
  };
  const onEnd = () => {
    container.classList.remove('map-panning');
  };
  map.on('dragstart', onStart);
  map.on('dragend', onEnd);
  return {
    destroy() {
      try {
        map.off('dragstart', onStart);
        map.off('dragend', onEnd);
      } catch { /* */ }
      container.classList.remove('map-panning');
    }
  };
}

/** Bật/tắt sketch-snapped trên container (Leaflet + MapLibre). */
export function setSketchSnapped(container, on) {
  if (!container?.classList) return;
  container.classList.toggle('sketch-snapped', !!on);
}
