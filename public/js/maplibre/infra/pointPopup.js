/**
 * Popup chi tiết điểm hạ tầng (infra-ht-circle / infra-ht-pending / điểm CN) trên MapLibre — P4 trục D.
 * Neo tại toạ độ điểm bằng maplibregl.Popup, cùng khối HTML .pp.land-popup như Leaflet cũ
 * (thống kê, bán kính phục vụ, nút vùng phục vụ / bán kính pp-radius-btn, chia sẻ, chỉ đường).
 * Nội dung + hành vi nút do mapEngine.onPointClick dựng (dùng chung với Leaflet) để không lệch.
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

export function getInfraPointPopup() {
  return activePopup;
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
  return {
    isOpen() { return mlPopup.isOpen(); },
    getElement() { return mlPopup.getElement() || null; },
    remove() { try { mlPopup.remove(); } catch { /* */ } if (activePopup === mlPopup) activePopup = null; },
    options: { minWidth: 0, closeOnClick: false, maxWidth: 280 },
    _updateLayout() { mlPopup._update?.(); },
    _updatePosition() { /* */ },
    _adjustPan() { /* */ },
    once(ev, fn) {
      if (typeof fn !== 'function') return;
      if (ev === 'remove') mlPopup.on('close', fn);
      else if (ev === 'add') fn();
    },
    on(ev, fn) {
      if (ev === 'remove') mlPopup.on('close', fn);
      else mlPopup.on(ev, fn);
    },
    _map: fakeMap
  };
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
  const opened = activePopup;
  opened.on('close', () => { if (activePopup === opened) activePopup = null; });
  return opened;
}

/**
 * Click điểm HTXH trên MapLibre (infra-ht-circle / infra-ht-pending): tìm công trình theo id
 * rồi mở bảng chi tiết bằng onPointClick với bản đồ MapLibre → popup neo tại điểm.
 */
export async function openInfraPointDetail(id, glMap) {
  if (id == null || id === '') return false;
  const [{ state }, me] = await Promise.all([
    import('../../state.js'),
    import('../../mapEngine.js')
  ]);
  const list = [...(state.rawDataList || []), ...(state.planDataList || [])];
  const hit = list.find((p) => String(p.id) === String(id) || String(p.ID_DoiTuong) === String(id));
  if (!hit || typeof me.onPointClick !== 'function') return false;
  me.onPointClick(hit, glMap || mapGl());
  return true;
}
