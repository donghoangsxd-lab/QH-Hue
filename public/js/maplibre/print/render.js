/**
 * Render một khung MapLibre offscreen (preserveDrawingBuffer), chờ idle + tiles,
 * luôn map.remove() và nhả WebGL. Trần 1 context in đồng thời.
 *
 * Không import style/planning từ prototype — caller truyền `style` / `onMapReady`.
 */

import { IDLE_TIMEOUT_MS, PIXEL_RATIO } from './constants.js';
import { acquirePrintGlSlot, raiseMaxCanvasSize, readGlLimits } from './glLimits.js';
import { tileBbox } from './tiling.js';

/**
 * Áp dụng guard nhãn cho ô seam: tắt text/symbol hoặc cấm overlap tại mép.
 * @param {maplibregl.Map} map
 * @param {'full'|'seamGuard'} mode
 */
export function applyLabelGuard(map, mode) {
  if (mode === 'full' || !map?.getStyle) return;
  const style = map.getStyle();
  if (!style?.layers) return;
  for (const layer of style.layers) {
    if (layer.type === 'symbol') {
      try {
        map.setLayoutProperty(layer.id, 'symbol-overlap', false);
        map.setLayoutProperty(layer.id, 'text-allow-overlap', false);
        map.setLayoutProperty(layer.id, 'icon-allow-overlap', false);
        // Ô không phải (0,0): ẩn nhãn để tránh nhân đôi khi blit core
        map.setLayoutProperty(layer.id, 'visibility', 'none');
      } catch {
        /* layer có thể không hỗ trợ mọi property */
      }
    }
  }
}

function waitIdle(map, timeoutMs = IDLE_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    map.once('idle', done);
    // loaded() false khi còn tile; idle thường đủ — thêm trần thời gian
    setTimeout(done, timeoutMs);
  });
}

function waitLoad(map) {
  return new Promise((resolve, reject) => {
    if (map.loaded && map.loaded()) return resolve();
    map.once('load', resolve);
    map.once('error', (e) => reject(e?.error || e));
  });
}

/**
 * Fit map tới bbox WGS84 (west,south,east,north) với padding 0.
 */
export function fitMapToBbox(map, bbox, maplibregl) {
  const bounds = new maplibregl.LngLatBounds(
    [bbox.west, bbox.south],
    [bbox.east, bbox.north]
  );
  map.fitBounds(bounds, { animate: false, padding: 0, duration: 0 });
  // Ép camera settle
  if (typeof map.resize === 'function') map.resize();
}

/**
 * Render một ô (hoặc cả frame) vào canvas MapLibre.
 *
 * @param {object} deps
 * @param {*} deps.maplibregl
 * @param {object|string} deps.style — MapLibre style
 * @param {function} [deps.onMapReady] — async (map) => {} gắn lớp quy hoạch
 * @param {object} opts
 * @param {number} opts.cssW
 * @param {number} opts.cssH
 * @param {number} [opts.pixelRatio]
 * @param {{ west,south,east,north }} opts.bbox
 * @param {'full'|'seamGuard'} [opts.labelMode='full']
 * @param {HTMLElement} [opts.documentBody]
 * @returns {Promise<{ canvas: HTMLCanvasElement, glLimits: object, removed: boolean, cssSize: object }>}
 */
export async function renderOffscreenMap(deps, opts) {
  const { maplibregl, style, onMapReady } = deps;
  if (!maplibregl) throw new Error('renderOffscreenMap cần maplibregl');

  const release = await acquirePrintGlSlot();
  const doc = opts.document || (typeof document !== 'undefined' ? document : null);
  if (!doc) {
    release();
    throw new Error('renderOffscreenMap cần DOM (trình duyệt)');
  }

  const glLimits = readGlLimits(doc);
  if (!glLimits.webgl) {
    release();
    throw new Error('WebGL không khả dụng — không thể in MapLibre');
  }

  const cssW = Math.round(opts.cssW);
  const cssH = Math.round(opts.cssH);
  const pixelRatio = opts.pixelRatio || PIXEL_RATIO;
  const raised = raiseMaxCanvasSize(maplibregl, glLimits);
  glLimits.maxCanvasSize = raised;

  const host = doc.createElement('div');
  host.style.cssText =
    `position:fixed;left:-10000px;top:0;width:${cssW}px;height:${cssH}px;` +
    'opacity:0;pointer-events:none;overflow:hidden;';
  (opts.documentBody || doc.body).appendChild(host);

  let printMap = null;
  let removed = false;

  const cleanup = () => {
    if (printMap) {
      try {
        printMap.remove();
      } catch { /* */ }
      printMap = null;
    }
    if (host.parentNode) host.parentNode.removeChild(host);
    removed = true;
    release();
  };

  try {
    printMap = new maplibregl.Map({
      container: host,
      style,
      center: [
        opts.bbox.center?.lng ?? (opts.bbox.west + opts.bbox.east) / 2,
        opts.bbox.center?.lat ?? (opts.bbox.south + opts.bbox.north) / 2
      ],
      zoom: opts.zoom ?? 14,
      bearing: opts.bearing || 0,
      pitch: 0,
      interactive: false,
      attributionControl: false,
      preserveDrawingBuffer: true,
      pixelRatio,
      fadeDuration: 0,
      collectResourceTiming: false
    });

    await waitLoad(printMap);
    fitMapToBbox(printMap, opts.bbox, maplibregl);

    if (typeof onMapReady === 'function') {
      await onMapReady(printMap, { labelMode: opts.labelMode || 'full' });
    }
    applyLabelGuard(printMap, opts.labelMode || 'full');

    await waitIdle(printMap);
    // Một frame thêm sau idle để tile decode kịp
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const canvas = printMap.getCanvas();
    // Clone pixel trước khi remove (WebGL buffer mất sau remove)
    const clone = doc.createElement('canvas');
    clone.width = canvas.width;
    clone.height = canvas.height;
    const ctx = clone.getContext('2d');
    ctx.drawImage(canvas, 0, 0);

    cleanup();
    return {
      canvas: clone,
      glLimits,
      removed: true,
      cssSize: { w: cssW, h: cssH },
      canvasSize: { w: clone.width, h: clone.height },
      pixelRatio
    };
  } catch (err) {
    cleanup();
    throw err;
  }
}

/**
 * Render đúng một tile trong lưới stitch.
 */
export async function renderPrintTile(deps, layoutJob, tile, frameCss) {
  const bbox = tileBbox(layoutJob.bbox, frameCss, tile.css);
  return renderOffscreenMap(deps, {
    cssW: tile.css.w,
    cssH: tile.css.h,
    pixelRatio: layoutJob.pixelRatio,
    bbox: { ...bbox, center: bbox.center },
    labelMode: tile.labelMode
  });
}
