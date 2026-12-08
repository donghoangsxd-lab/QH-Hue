/**
 * MapLibre STEP 8 — nhà 3D bằng fill-extrusion (không deck.gl trên đường MapLibre).
 *
 *   import { initBuildings3D } from './buildings3d/index.js';
 *   const b3d = initBuildings3D(map, { manifest, beforeId });
 *   b3d.show(); b3d.hide(); b3d.setOpacity(0.8); b3d.destroy();
 *
 * Không sửa boot.js trong PR này — wire 3–5 dòng sau khi bước 5 merge (docs/maplibre-3d.md).
 * Thiếu key manifest `maplibre/buildings3d.<hash>.pmtiles` → API tắt êm (không lỗi console).
 */

import {
  LAYER,
  MAX_ZOOM,
  MIN_ZOOM,
  SOURCE_ID
} from './constants.js';
import { resolveBuildings3dPmtilesUrl } from './manifest.js';
import { buildExtrusionLayerDefs, opacityPaint, queryLayerIds } from './style.js';
import { attachBuildingPointer } from './popup.js';
import { canAttachBuildings3d, disabledApi } from './webglGuard.js';

/** Fog nhẹ khi nghiêng — tránh dải trắng chân trời khi tile xa chưa về. */
const FOG_3D = {
  range: [1.2, 14],
  color: 'rgba(220, 232, 242, 0.85)',
  'high-color': '#e8eef5',
  'space-color': '#f1f5f9',
  'horizon-blend': 0.18,
  'star-intensity': 0
};

function removeLayers(map) {
  for (const id of [...queryLayerIds(), LAYER.hover]) {
    if (map.getLayer?.(id)) {
      try { map.removeLayer(id); } catch { /* */ }
    }
  }
}

function removeSource(map) {
  if (map.getSource?.(SOURCE_ID)) {
    try { map.removeSource(SOURCE_ID); } catch { /* */ }
  }
}

function waitMapIdle(map, timeoutMs = 12000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const t = setTimeout(finish, timeoutMs);
    try {
      map.once('idle', () => {
        clearTimeout(t);
        finish();
      });
      map.triggerRepaint?.();
    } catch {
      clearTimeout(t);
      finish();
    }
  });
}

function applyFog(map, on) {
  if (typeof map?.setFog !== 'function') return;
  try {
    if (on) map.setFog(FOG_3D);
    else map.setFog(null);
  } catch { /* bản MapLibre cũ */ }
}

/**
 * @param {object} map MapLibre GL map chính (không tạo map mới)
 * @param {{
 *   manifest?: object,
 *   beforeId?: string|null,
 *   url?: string,
 *   opacity?: number,
 *   promoteId?: string,
 *   exposeGlobal?: boolean,
 *   interactive?: boolean,
 *   minzoom?: number,
 *   maxzoom?: number,
 *   deferUntilIdle?: boolean,
 *   atmosphere?: boolean
 * }} [opts]
 */
export function initBuildings3D(map, opts = {}) {
  const guard = canAttachBuildings3d(map);
  if (!guard.ok) {
    return disabledApi(guard.reason || 'no-map');
  }

  const pmUrl = resolveBuildings3dPmtilesUrl(opts.manifest, {
    url: opts.url,
    baseHref: opts.baseHref
  });
  if (!pmUrl) {
    // Tắt êm — không console.error / warn (acceptance).
    return disabledApi('no-manifest');
  }

  let visible = false;
  let opacity = opts.opacity == null ? 0.92 : Number(opts.opacity);
  let detachPointer = null;
  let destroyed = false;
  let fogApplied = false;
  let pendingIdle = null;

  const beforeId = opts.beforeId || null;
  const promoteId = opts.promoteId || 'id';
  // Nguồn chỉ nạp từ MIN_ZOOM (15) — tránh tranh hàng đợi tile quy hoạch ở z13–14.
  const minzoom = opts.minzoom == null ? MIN_ZOOM : opts.minzoom;
  const maxzoom = opts.maxzoom == null ? MAX_ZOOM : opts.maxzoom;
  const deferUntilIdle = opts.deferUntilIdle !== false;
  const wantFog = opts.atmosphere !== false;

  const ensureSource = () => {
    if (map.getSource(SOURCE_ID)) return;
    map.addSource(SOURCE_ID, {
      type: 'vector',
      url: pmUrl,
      promoteId,
      minzoom,
      maxzoom
    });
  };

  const ensureLayers = () => {
    ensureSource();
    const defs = buildExtrusionLayerDefs({ opacity });
    for (const def of defs) {
      if (map.getLayer(def.id)) continue;
      const before = beforeId && map.getLayer(beforeId) ? beforeId : undefined;
      if (before) map.addLayer(def, before);
      else map.addLayer(def);
    }
  };

  const setLayoutVisibility = (vis) => {
    for (const id of queryLayerIds()) {
      if (!map.getLayer(id)) continue;
      map.setLayoutProperty(id, 'visibility', vis);
    }
  };

  const applyOpacity = (value) => {
    opacity = opacityPaint(value);
    for (const id of [LAYER.bldg, LAYER.parts]) {
      if (map.getLayer(id)) map.setPaintProperty(id, 'fill-extrusion-opacity', opacity);
    }
    if (map.getLayer(LAYER.thieu)) {
      map.setPaintProperty(LAYER.thieu, 'fill-extrusion-opacity', Math.min(opacity, 0.75));
    }
  };

  const attachNow = () => {
    if (destroyed) return;
    ensureLayers();
    setLayoutVisibility('visible');
    visible = true;
    if (wantFog && !fogApplied) {
      applyFog(map, true);
      fogApplied = true;
    }
    if (opts.interactive !== false && !detachPointer) {
      detachPointer = attachBuildingPointer(map, { layerIds: queryLayerIds() });
    }
  };

  const api = {
    enabled: true,
    reason: 'ok',
    sourceId: SOURCE_ID,
    minZoom: MIN_ZOOM,
    pmtilesUrl: pmUrl,

    show() {
      if (destroyed) return;
      const again = canAttachBuildings3d(map);
      if (!again.ok) return;
      if (!deferUntilIdle) {
        attachNow();
        return;
      }
      // Ưu tiên tile quy hoạch / nền: chờ idle lần đầu rồi mới add source nhà 3D.
      if (pendingIdle) return;
      pendingIdle = waitMapIdle(map).then(() => {
        pendingIdle = null;
        attachNow();
      });
    },

    hide() {
      if (destroyed) return;
      if (!map.getSource(SOURCE_ID)) {
        visible = false;
        return;
      }
      setLayoutVisibility('none');
      visible = false;
      if (fogApplied) {
        applyFog(map, false);
        fogApplied = false;
      }
    },

    setOpacity(value) {
      if (destroyed) return;
      applyOpacity(value);
    },

    isVisible() {
      return visible && !destroyed;
    },

    getLayerIds() {
      return queryLayerIds().filter((id) => map.getLayer?.(id));
    },

    /** Số canvas MapLibre hiện có (để smoke / parity kiểm trần GL). */
    webglMapCount() {
      return canAttachBuildings3d(map).maps ?? 0;
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      visible = false;
      pendingIdle = null;
      try { detachPointer?.(); } catch { /* */ }
      detachPointer = null;
      removeLayers(map);
      removeSource(map);
      if (fogApplied) {
        applyFog(map, false);
        fogApplied = false;
      }
      if (opts.exposeGlobal && window.__maplibreBuildings3d?.api === api) {
        try { delete window.__maplibreBuildings3d; } catch { window.__maplibreBuildings3d = undefined; }
      }
    }
  };

  if (opts.exposeGlobal) {
    window.__maplibreBuildings3d = { api, map };
  }

  return api;
}

export {
  resolveBuildings3dEntry,
  resolveBuildings3dPmtilesUrl
} from './manifest.js';
export {
  heightExpr,
  baseExpr,
  colorByCExpr,
  colorByFloorExpr,
  floorClassExpr,
  floorBinFromTangExpr,
  bldgFilter,
  buildExtrusionLayerDefs
} from './style.js';
export {
  FLOOR_COLORS,
  FLOOR_CLASS_LABELS,
  VOLUME_FILL_RGBA,
  LAYER,
  SOURCE_ID,
  MIN_ZOOM,
  MAX_WEBGL_MAPS
} from './constants.js';
export { buildingCardHtml } from './popup.js';
export { canAttachBuildings3d, countMapLibreCanvases, disabledApi } from './webglGuard.js';
