/**
 * Hover / click nhà 3D — thẻ thông tin gọn (parity thông tin gbaLayer / parts).
 */

import { FLOOR_CLASS_LABELS, FLOOR_COLORS, POPUP_HOST_ID } from './constants.js';
import { queryLayerIds } from './style.js';
import { isSketchSessionActive } from '../sketchSession.js';

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function num(v, digits = 1) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('vi-VN', {
    maximumFractionDigits: digits,
    minimumFractionDigits: Number.isInteger(n) ? 0 : Math.min(digits, 1)
  });
}

function floorClassLabel(bin) {
  const i = Math.max(0, Math.min(3, Number(bin) || 0));
  return FLOOR_CLASS_LABELS[i];
}

/** Bin nhóm tầng: fc → tang (floorBin) — không dùng `c` (phân vị cũ). */
function floorBinOf(p) {
  if (p.fc != null && p.fc !== '' && Number.isFinite(Number(p.fc))) {
    return Math.max(0, Math.min(3, Number(p.fc)));
  }
  const tang = Number(p.tang);
  if (Number.isFinite(tang) && tang > 0) {
    if (tang <= 2) return 0;
    if (tang <= 5) return 1;
    if (tang <= 10) return 2;
    return 3;
  }
  return null;
}

/**
 * HTML thẻ từ properties tile (bldg / parts / thieu).
 * @param {object} props
 * @param {string} [sourceLayer]
 */
export function buildingCardHtml(props = {}, sourceLayer = 'bldg') {
  const p = props || {};
  const title = p.ten || (sourceLayer === 'thieu' ? 'Dấu chân bổ sung' : sourceLayer === 'parts' ? (p.role || 'Khối nhà') : 'Công trình');
  const bin = floorBinOf(p);
  const color = bin != null && FLOOR_COLORS[bin] ? FLOOR_COLORS[bin] : FLOOR_COLORS[1];
  const rows = [];
  if (p.id != null && p.id !== '') rows.push(['Mã', esc(p.id)]);
  if (p.tang != null && p.tang !== '') rows.push(['Số tầng', num(p.tang, 0)]);
  if (p.h != null && p.h !== '') rows.push(['Chiều cao', `${num(p.h, 1)} m`]);
  if (p.h0 != null && p.h0 !== '' && Number(p.h0) > 0) rows.push(['Đế (base)', `${num(p.h0, 1)} m`]);
  if (p.dt != null && p.dt !== '') rows.push(['Diện tích', `${num(p.dt, 0)} m²`]);
  if (bin != null) {
    rows.push([
      'Nhóm màu',
      `<span style="display:inline-flex;align-items:center;gap:6px"><i style="width:12px;height:12px;border-radius:2px;background:${color}"></i>${esc(floorClassLabel(bin))}</span>`
    ]);
  }
  if (p.zn) rows.push(['Nguồn tầng', 'Vùng công bố (overrides)']);
  if (p.role) rows.push(['Vai trò', esc(p.role)]);
  if (p.phuong) rows.push(['Phường/xã', esc(p.phuong)]);
  if (p.src) rows.push(['Nguồn', esc(p.src)]);
  if (p.ov) rows.push(['Khối phức hợp', esc(p.ov)]);

  const body = rows.map(([k, v]) => `<div class="pp-row"><span>${esc(k)}</span><b>${v}</b></div>`).join('');
  return `<div class="maplibre-bldg-card land-popup">
    <div class="lp-head"><b>${esc(title)}</b></div>
    <div class="lp-metrics">${body || '<div class="pp-row"><span>Thông tin</span><b>Không có thuộc tính</b></div>'}</div>
  </div>`;
}

function ensureHost(doc = document) {
  let host = doc.getElementById(POPUP_HOST_ID);
  if (host) return host;
  host = doc.createElement('div');
  host.id = POPUP_HOST_ID;
  host.setAttribute('role', 'dialog');
  host.style.cssText = [
    'position:absolute', 'z-index:50', 'display:none',
    'min-width:200px', 'max-width:280px', 'pointer-events:auto',
    'background:#0f172a', 'color:#f8fafc', 'border-radius:10px',
    'box-shadow:0 12px 32px rgba(0,0,0,.45)', 'padding:10px 12px',
    'font:13px/1.4 system-ui,sans-serif'
  ].join(';');
  const area = doc.getElementById('mapArea') || doc.getElementById('map')?.parentElement || doc.body;
  area.appendChild(host);
  return host;
}

function placeHost(host, map, lngLat) {
  if (!host || !map || !lngLat) return;
  const pt = map.project([lngLat.lng, lngLat.lat]);
  const canvas = map.getCanvas?.() || map.getContainer?.();
  const rect = canvas?.getBoundingClientRect?.();
  const parent = host.offsetParent || host.parentElement;
  const pref = parent?.getBoundingClientRect?.() || { left: 0, top: 0 };
  const left = (rect ? rect.left : 0) + pt.x - pref.left + 14;
  const top = (rect ? rect.top : 0) + pt.y - pref.top - 12;
  host.style.left = `${Math.round(left)}px`;
  host.style.top = `${Math.round(top)}px`;
  host.style.display = 'block';
}

/**
 * Gắn hover + click trên các lớp extrusion.
 * @returns {() => void} detach
 */
export function attachBuildingPointer(map, opts = {}) {
  const layers = opts.layerIds || queryLayerIds();
  const host = ensureHost(opts.documentRef || document);
  let lastId = null;
  let pinned = false;

  const hide = () => {
    if (pinned) return;
    host.style.display = 'none';
    host.innerHTML = '';
    lastId = null;
  };

  const showFeat = (feat, lngLat, pin) => {
    if (!feat) return hide();
    const props = feat.properties || {};
    const sid = feat.layer?.['source-layer'] || feat.sourceLayer || 'bldg';
    const key = `${sid}:${props.id || ''}`;
    if (!pin && key === lastId && host.style.display !== 'none') {
      placeHost(host, map, lngLat);
      return;
    }
    lastId = key;
    pinned = !!pin;
    host.innerHTML = buildingCardHtml(props, sid);
    placeHost(host, map, lngLat);
  };

  const onMove = (e) => {
    if (pinned) return;
    const feats = map.queryRenderedFeatures(e.point, { layers: layers.filter((id) => map.getLayer(id)) });
    if (!feats.length) {
      hide();
      map.getCanvas().style.cursor = '';
      return;
    }
    map.getCanvas().style.cursor = 'pointer';
    showFeat(feats[0], e.lngLat, false);
  };

  const onClick = (e) => {
    if (isSketchSessionActive()) return;
    const feats = map.queryRenderedFeatures(e.point, { layers: layers.filter((id) => map.getLayer(id)) });
    if (!feats.length) {
      pinned = false;
      hide();
      return;
    }
    e.originalEvent?.stopPropagation?.();
    showFeat(feats[0], e.lngLat, true);
  };

  map.on('mousemove', onMove);
  map.on('click', onClick);
  map.on('mouseout', hide);

  return () => {
    map.off('mousemove', onMove);
    map.off('click', onClick);
    map.off('mouseout', hide);
    pinned = false;
    host.style.display = 'none';
    host.innerHTML = '';
    try { map.getCanvas().style.cursor = ''; } catch { /* */ }
  };
}
