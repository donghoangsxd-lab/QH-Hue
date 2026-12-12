/**
 * Popup điểm hạ tầng (sheet infra) trên MapLibre — neo tại toạ độ điểm (maplibregl.Popup),
 * cùng khối HTML .pp.land-popup như Leaflet. Không ghim dock-card góc màn hình.
 */

let activePopup = null;

function mapGl() {
  return window.__maplibreProto?.map || null;
}

export function closeInfraPointPopup() {
  if (!activePopup) return;
  try { activePopup.remove(); } catch { /* */ }
  activePopup = null;
}

function wireLeafletCloseButton(root, mlPopup) {
  const L = window.L;
  if (!root || !L?.DomUtil || root.querySelector('a.leaflet-popup-close-button')) return;
  const btn = L.DomUtil.create('a', 'leaflet-popup-close-button', root);
  btn.href = '#';
  btn.setAttribute('aria-label', 'Đóng');
  btn.innerHTML = '×';
  L.DomEvent.disableClickPropagation(btn);
  L.DomEvent.on(btn, 'click', (e) => {
    L.DomEvent.stop(e);
    try { mlPopup.remove(); } catch { /* */ }
    if (activePopup === mlPopup) activePopup = null;
  });
}

/**
 * Wrapper tối thiểu để onPointClick dùng popup như L.Popup:
 * isOpen, getElement (phần tử ngoài .maplibregl-popup), options stub, _updateLayout, on, _map.
 */
export function wrapInfraPopup(mlPopup) {
  if (!mlPopup) return null;
  const fakeMap = { options: { closePopupOnClick: false }, on() {}, off() {} };
  const wrapper = {
    isOpen() { return mlPopup.isOpen(); },
    getElement() {
      return mlPopup.getElement() || null;
    },
    options: { minWidth: 0, closeOnClick: false, maxWidth: 280 },
    _updateLayout() { mlPopup._update?.(); },
    _updatePosition() { /* */ },
    _adjustPan() { /* */ },
    on(ev, fn) {
      if (ev === 'remove') mlPopup.on('close', fn);
      else mlPopup.on(ev, fn);
    },
    _map: fakeMap
  };
  return wrapper;
}

/**
 * Mở popup MapLibre tại (lng, lat) với HTML đã dựng sẵn.
 * Không dùng nút × mặc định MapLibre — dùng .leaflet-popup-close-button như Leaflet.
 */
export function openInfraPointPopup(html, lng, lat) {
  const glMap = mapGl();
  const maplibregl = window.maplibregl;
  if (!glMap || !maplibregl?.Popup) return null;
  const lngN = +lng;
  const latN = +lat;
  if (!Number.isFinite(lngN) || !Number.isFinite(latN)) return null;
  closeInfraPointPopup();
  activePopup = new maplibregl.Popup({
    closeButton: false,
    closeOnClick: false,
    maxWidth: '320px',
    className: 'maplibre-infra-popup infra-popup',
    anchor: 'bottom',
    offset: [0, -10]
  })
    .setLngLat([lngN, latN])
    .setHTML(html)
    .addTo(glMap);
  const root = activePopup.getElement();
  wireLeafletCloseButton(root, activePopup);
  return activePopup;
}