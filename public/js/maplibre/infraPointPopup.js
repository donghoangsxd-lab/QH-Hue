/**
 * Popup điểm HTKT / sheet infra trên MapLibre — neo tại toạ độ click (maplibregl.Popup + tip),
 * cùng khối HTML .pp.land-popup như Leaflet, không ghim dock-card góc màn hình.
 */
import { escapeHtml } from '../utils.js';

let activePopup = null;

function mapGl() {
  return window.__maplibreProto?.map || null;
}

export function closeInfraPointPopup() {
  if (!activePopup) return;
  try { activePopup.remove(); } catch { /* */ }
  activePopup = null;
}

/** Wrapper tối thiểu để onPointClick gắn listener giống L.Popup. */
export function wrapInfraPopup(mlPopup) {
  if (!mlPopup) return null;
  // _map + options stubs để addPopupCollapseToggle (L.DomUtil/L.DomEvent) chạy được.
  const fakeMap = { options: { closePopupOnClick: false }, on() {}, off() {} };
  return {
    isOpen() { return mlPopup.isOpen(); },
    getElement() {
      return mlPopup.getElement()?.querySelector('.maplibregl-popup-content') || mlPopup.getElement();
    },
    options: { minWidth: 0, closeOnClick: false },
    _updateLayout() { mlPopup._update?.(); },
    _updatePosition() { /* */ },
    _adjustPan() { /* */ },
    on(ev, fn) { mlPopup.on(ev, fn); },
    _map: fakeMap
  };
}

export function openInfraPointPopup(html, lng, lat) {
  const map = mapGl();
  const maplibregl = window.maplibregl;
  if (!map || !maplibregl?.Popup) return null;
  const lngN = +lng;
  const latN = +lat;
  if (!Number.isFinite(lngN) || !Number.isFinite(latN)) return null;
  closeInfraPointPopup();
  activePopup = new maplibregl.Popup({
    closeButton: true,
    closeOnClick: false,
    maxWidth: '300px',
    className: 'maplibre-infra-popup infra-popup',
    anchor: 'bottom',
    offset: [0, -10]
  })
    .setLngLat([lngN, latN])
    .setHTML(html)
    .addTo(map);
  return activePopup;
}

/** Popup điểm công trình CN (PMTiles) — khớp popupHtml Leaflet (chữ đậm). */
export function cnFeaturePopupHtml(props) {
  const title = props.tencongtrinh || props.tendoituong || props.tenduong || props.ten || props.name || 'Công trình';
  let body = `<div class="pp land-popup htkt-cn-popup"><div class="pp-title lp-head"><div class="lp-head-main"><div class="lp-title-row"><span class="lp-title">${escapeHtml(String(title))}</span></div></div></div><div class="lp-meta lp-info">`;
  const bits = [];
  if (props.loai) bits.push(props.loai);
  if (props.capDuong) bits.push(props.capDuong);
  if (props.loGioi) bits.push(`lộ giới ${props.loGioi}`);
  if (props.matCat) bits.push(`mặt cắt ${props.matCat}`);
  if (bits.length) {
    body += `<div class="pp-row"><span>Thông tin</span><b>${escapeHtml(bits.join(' · '))}</b></div>`;
  }
  if (props.tam_thoi) {
    const scale = props.nguon_ty_le ? `1/${Number(props.nguon_ty_le).toLocaleString('vi-VN')}` : '';
    const src = [props.nguon_ten || props.nguon_do_an, props.nguon_nam, scale].filter(Boolean);
    body += `<div class="pp-row pp-sub"><span>Nguồn</span><b>${escapeHtml(src.join(' · ') || 'không rõ đồ án')}</b></div>`;
  }
  body += '</div></div>';
  return body;
}

export function openCnFeaturePopup(props, lngLat) {
  const html = cnFeaturePopupHtml(props || {});
  const lng = lngLat?.lng ?? lngLat?.[0];
  const lat = lngLat?.lat ?? lngLat?.[1];
  return openInfraPointPopup(html, lng, lat);
}