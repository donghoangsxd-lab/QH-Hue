// Shell MapLibre: parity facade + mở panel. Droplist/trục A–F do axesUi + chuyenNganh/mapLevel
// (STEP 11) — không chiếm #qhLevelSelect / mag menu bằng stub STEP 5.

import { allSchemeCatalog } from './planCatalog.js';

/** Facade Leaflet-like cho parity harness (__qhParityMap). */
export function installParityFacade(map) {
  const facade = {
    getCenter() {
      const c = map.getCenter();
      return { lat: c.lat, lng: c.lng };
    },
    getZoom() {
      return map.getZoom();
    },
    setView(latlng, z) {
      const lat = Array.isArray(latlng) ? latlng[0] : latlng.lat;
      const lng = Array.isArray(latlng) ? latlng[1] : latlng.lng;
      map.jumpTo({ center: [lng, lat], zoom: z ?? map.getZoom() });
      return facade;
    },
    panBy() { /* no-op */ },
    on() { return facade; },
    off() { return facade; },
    fire() { return facade; },
    invalidateSize() {
      try { map.resize(); } catch { /* */ }
    },
    getContainer() {
      return map.getContainer();
    },
    latLngToContainerPoint(latlng) {
      const lat = Array.isArray(latlng) ? latlng[0] : latlng.lat;
      const lng = Array.isArray(latlng) ? latlng[1] : latlng.lng;
      const p = map.project([lng, lat]);
      return { x: p.x, y: p.y };
    },
    _maplibre: map
  };
  window.__qhParityMap = facade;
  window.__qhParityBindMap = () => {
    window.__qhParityMap = facade;
    return facade;
  };
  return facade;
}

/**
 * Shell tối thiểu — không wireAxisTabs / wireQhLevel (đã gây droplist chết trên #293).
 * axesUi boot sau sẽ gắn chuyenNganh + mapLevel.
 */
export function initMapLibreShell({ map }) {
  installParityFacade(map);

  // Giữ right-collapsed từ HTML (panel trái thu mặc định lúc mở trang).
  // Mở panel khi người dùng bấm trục A–F / lô / toggle — không tự mở lúc boot.
  const layerMain = document.getElementById('layerMain');
  if (layerMain) layerMain.hidden = false;
  const panel = document.getElementById('layerPanel') || document.getElementById('leftPanel');
  if (panel) {
    panel.hidden = false;
    panel.classList.remove('is-collapsed', 'collapsed');
  }

  // Hook tạm cho script cũ gọi __maplibreShowAxis — ủy quyền sự kiện thật (không paint stub).
  window.__maplibreShowAxis = (rawId) => {
    const id = rawId === 'htkt' ? 'hatang' : rawId;
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id, openPanel: true, keepCamera: true }
    }));
  };
}

export { allSchemeCatalog };
