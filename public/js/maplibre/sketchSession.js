/** Palette phác thảo đang mở → click bản đồ chỉ cho sketch (MapLibre). */

export function isSketchPaletteOpen() {
  const pal = document.getElementById('sketchPalette');
  if (!pal || pal.hidden) return false;
  const cs = getComputedStyle(pal);
  return cs.display !== 'none' && cs.visibility !== 'hidden';
}

/** Khớp UI-spec: phiên phác thảo = palette hiển thị (không chỉ khi đang vẽ). */
export function isSketchSessionActive() {
  return isSketchPaletteOpen();
}