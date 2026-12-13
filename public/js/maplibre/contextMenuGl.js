/**
 * Menu chuột phải / chạm giữ trên MapLibre — cùng mapContext.js (Leaflet).
 * app.js early-return khi boot MapLibre nên không gọi initMapContext([map, planMap]).
 */
import { initMapContext } from '../mapContext.js';
import { isSketchSessionActive } from './sketchSession.js';

let bound = false;

/**
 * Facade tối thiểu: mapContext gọi m.on('contextmenu'|'movestart'), getContainer, latLngToContainerPoint.
 * @param {import('maplibre-gl').Map} map
 */
export function installMapLibreContextFacade(map) {
  if (!map) return null;
  const handlers = new Map();
  const facade = {
    _maplibre: map,
    getContainer() {
      return map.getContainer();
    },
    latLngToContainerPoint(latlng) {
      const lat = Array.isArray(latlng) ? latlng[0] : latlng.lat;
      const lng = Array.isArray(latlng) ? latlng[1] : latlng.lng;
      const p = map.project([lng, lat]);
      return { x: p.x, y: p.y };
    },
    on(type, fn) {
      if (typeof fn !== 'function') return facade;
      if (type === 'contextmenu') {
        const wrap = (e) => {
          if (isSketchSessionActive()) return;
          // cadastreGl đánh dấu khi đã chọn thửa → không mở menu chuột phải chung.
          if (e.originalEvent?._cadastreHandled) return;
          try { e.originalEvent?.preventDefault?.(); } catch { /* */ }
          fn({
            originalEvent: e.originalEvent,
            latlng: { lat: e.lngLat.lat, lng: e.lngLat.lng },
            point: e.point,
            target: facade
          });
        };
        handlers.set(fn, { type, wrap });
        map.on('contextmenu', wrap);
      } else if (type === 'movestart') {
        handlers.set(fn, { type, wrap: fn });
        map.on('movestart', fn);
      }
      return facade;
    },
    off(type, fn) {
      const row = handlers.get(fn);
      if (row) {
        try { map.off(row.type, row.wrap); } catch { /* */ }
        handlers.delete(fn);
      }
      return facade;
    },
    fire() { return facade; },
    // openParcel / Street View có thể gọi addLayer — bỏ qua an toàn.
    addLayer() { return facade; },
    removeLayer() { return facade; },
    hasLayer() { return false; },
    fitBounds() { return facade; },
    panTo() { return facade; },
    setView() { return facade; },
    getZoom() { return map.getZoom(); },
    getCenter() {
      const c = map.getCenter();
      return { lat: c.lat, lng: c.lng };
    }
  };
  return facade;
}

/** Gắn một lần sau boot MapLibre (tools đã sẵn để đo từ menu). */
export function bindMapLibreContextMenu(map) {
  if (!map || bound) return bound;
  const facade = installMapLibreContextFacade(map);
  if (!facade) return false;
  initMapContext([facade]);
  bound = true;
  try { window.__maplibreContext = { facade, map }; } catch { /* */ }
  return true;
}
