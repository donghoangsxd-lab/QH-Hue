// Kéo ≠ click trên canvas MapLibre — cùng ngưỡng mapGesture.js Leaflet.

import { createMapGesture, MAP_DRAG_MOUSE_PX, MAP_DRAG_TOUCH_PX } from '../mapGesture.js';

export { MAP_DRAG_MOUSE_PX, MAP_DRAG_TOUCH_PX };

/**
 * Gắn gesture lên map MapLibre. Trả về { isDragClick, destroy }.
 */
export function bindMapLibreGesture(map) {
  const g = createMapGesture();
  const canvas = map.getCanvas();
  if (!canvas) return { isDragClick: () => false, destroy() {} };

  const onDown = (e) => {
    g.pointerDown({
      x: e.clientX,
      y: e.clientY,
      pointerType: e.pointerType || 'mouse',
      button: e.button,
      pointerId: e.pointerId,
      time: e.timeStamp,
      onMap: true,
      isPrimary: e.isPrimary
    });
  };
  const onMove = (e) => {
    g.pointerMove({
      x: e.clientX,
      y: e.clientY,
      pointerId: e.pointerId
    });
  };
  const onUp = (e) => {
    g.pointerUp({ pointerId: e.pointerId });
  };
  const onCancel = (e) => {
    g.pointerCancel({ pointerId: e.pointerId });
  };
  const onDragStart = () => g.noteDragStart();
  const onMoveStart = () => g.noteMoveStart();

  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  map.on('dragstart', onDragStart);
  map.on('movestart', onMoveStart);

  return {
    isDragClick() {
      return g.isDragClick();
    },
    destroy() {
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      map.off('dragstart', onDragStart);
      map.off('movestart', onMoveStart);
    }
  };
}
