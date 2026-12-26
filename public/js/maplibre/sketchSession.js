/** Palette phác thảo đang mở → click bản đồ chỉ cho sketch (MapLibre). */
import { state } from '../state.js';


export function isSketchPaletteOpen() {
  const pal = document.getElementById('sketchPalette');
  if (!pal || pal.hidden) return false;
  const cs = getComputedStyle(pal);
  return cs.display !== 'none' && cs.visibility !== 'hidden';
}

const MEASURE_TOOLS = new Set(['measure-distance', 'measure-area', 'measure-profile']);

/**
 * Tool đo khoảng cách / đo diện tích đang bật (MapLibre).
 * tools/index.js ghi dataset.tool trên container bản đồ khi activate và xóa khi deactivate,
 * nên khóa tự mở lại khi tắt tool đo (bấm lại nút, Esc, mở phác thảo…).
 * Khi đang chỉnh đỉnh phép đo (edit-vertices) thì xét loại của đối tượng đang chọn.
 */
export function isMeasureToolActive() {
  if (typeof document === 'undefined') return false;
  const nodes = document.querySelectorAll('.maplibre-tools[data-tool]');
  for (const el of nodes) {
    const t = el.dataset?.tool;
    if (MEASURE_TOOLS.has(t)) return true;
    if (t === 'edit-vertices') {
      try {
        const api = window.__maplibreTools;
        const sel = api?.getSelectedId?.();
        const it = sel ? (api?.getItems?.() || []).find((x) => x?.id === sel) : null;
        if (it && MEASURE_TOOLS.has(it.tool)) return true;
      } catch { /* */ }
    }
  }
  try {
    if (MEASURE_TOOLS.has(window.__maplibreTools?.getTool?.())) return true;
  } catch { /* */ }
  return false;
}

/** Khớp UI-spec: phiên phác thảo = palette hiển thị (không chỉ khi đang vẽ). */
export function isSketchSessionActive() {
  return isSketchPaletteOpen();
}

/** Khóa click chọn đối tượng bản đồ: đang phác thảo, đo, vẽ admin, kéo đỉnh lô hoặc sửa tầng nhà. */
export function isMapClickLocked() {
  if (state.adminDrawMode || state.lotShapeEdit || state.isPickMode || state.gbaFloorEdit) return true;
  return isSketchPaletteOpen() || isMeasureToolActive();
}
