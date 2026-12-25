/**
 * Tooltip hover trục A trên MapLibre — parity urbanAreaLayer.js + dvhcClassLayer.js (Leaflet).
 * Một Popup tái sử dụng; mousemove throttle rAF; query bbox nhỏ (không mỗi pixel).
 * Không gắn click (click → thẻ info vẫn qua wireAdminUrbanClick).
 */
import {
  urbanHoverTipHtml,
  wardHoverTipHtml,
  urbanMetaById
} from '../urbanAreaLayer.js';
import { dvhcClassTipHtml } from '../dvhcClassLayer.js';

/** LF WARD_HOVER_MAX_ZOOM=12; ML ≈ LF−1 → ≤11 cùng khung. */
const WARD_HOVER_MAX_ZOOM_ML = 11;
const HIT_PAD_PX = 8;
const MOVE_MIN_PX = 2;

const URBAN_BADGE_LAYERS = ['axis-urban-circle', 'axis-urban-label'];
const URBAN_GEOM_LAYERS = ['axis-urban-outline-line', 'axis-urban-areas-fill'];
const WARD_LAYERS = ['overlay-admin-fill'];

let wired = false;
let popup = null;
let raf = 0;
let pending = null;
let lastPt = null;
let lastKey = '';
let pointerOnUrban = false;

function maplibregl() {
  return window.maplibregl || null;
}

function urbanSide() {
  return document.body.classList.contains('urban-plan-on-base') ? 'QH' : 'HT';
}

function urbanOn() {
  return !!document.getElementById('chk_urban')?.checked
    && (document.body.classList.contains('dothi-browse')
      || document.getElementById('layerMain')?.dataset?.active === 'hanhchinh');
}

function dvhcOn() {
  return !!document.getElementById('chk_dvhc')?.checked
    && document.body.classList.contains('dvhc-browse');
}

function ensurePopup(map) {
  const M = maplibregl();
  if (!M?.Popup) return null;
  if (popup) return popup;
  popup = new M.Popup({
    closeButton: false,
    closeOnClick: false,
    closeOnMove: false,
    offset: 12,
    maxWidth: '320px',
    className: 'ua-tip-popup',
    anchor: 'bottom'
  });
  return popup;
}

function hideTip(_map) {
  lastKey = '';
  pointerOnUrban = false;
  try { popup?.remove(); } catch { /* */ }
  // Cursor pointer do hoverHighlightGl + mapCursors — không ghi canvas.style.cursor.
}

function showTip(map, lngLat, html, key, { pointer = true, urban = false } = {}) {
  const p = ensurePopup(map);
  if (!p || !html) return;
  pointerOnUrban = !!urban;
  void pointer;
  if (key !== lastKey) {
    p.setHTML(`<div class="ua-tip">${html}</div>`);
    lastKey = key;
  }
  p.setLngLat(lngLat);
  if (!p.isOpen()) p.addTo(map);
}

function liveLayers(map, ids) {
  return ids.filter((id) => {
    try {
      return map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none';
    } catch {
      return false;
    }
  });
}

function pickUrban(map, point) {
  const badgeLayers = liveLayers(map, URBAN_BADGE_LAYERS);
  const geomLayers = liveLayers(map, URBAN_GEOM_LAYERS);
  if (!badgeLayers.length && !geomLayers.length) return null;
  const box = [
    [point.x - HIT_PAD_PX, point.y - HIT_PAD_PX],
    [point.x + HIT_PAD_PX, point.y + HIT_PAD_PX]
  ];
  // Badge trước fill/outline — tip loại I không bị loại II che khi ký hiệu chồng polygon.
  const ordered = [
    ...badgeLayers.map((id) => ({ id, geom: box })),
    ...geomLayers.map((id) => ({ id, geom: point }))
  ];
  for (const { id: layerId, geom } of ordered) {
    let hits = [];
    try { hits = map.queryRenderedFeatures(geom, { layers: [layerId] }); } catch { continue; }
    for (const f of hits) {
      const id = f.properties?.id;
      if (!id) continue;
      const side = urbanSide();
      const u = urbanMetaById(id, side);
      if (!u) continue;
      return { id, u, side, layer: f.layer?.id || layerId };
    }
  }
  return null;
}

function pickWard(map, point) {
  const layers = liveLayers(map, WARD_LAYERS);
  if (!layers.length) return null;
  const hits = map.queryRenderedFeatures(point, { layers });
  const f = hits[0];
  if (!f) return null;
  const name = f.properties?.tenXa || f.properties?.name || '';
  return name ? { name } : null;
}

function onMove(map, e) {
  const isDvhc = dvhcOn();
  const isUrban = urbanOn();

  if (!isUrban && !isDvhc) {
    hideTip(map);
    return;
  }
  // Nhường tip lớp khác (lô, công trình…) nếu DOM target có interactive riêng.
  const t = e.originalEvent?.target;
  if (t?.closest?.('.maplibregl-popup, .admin-info-card, [data-admin-card]')) return;

  const point = e.point;
  if (lastPt
    && Math.abs(point.x - lastPt.x) < MOVE_MIN_PX
    && Math.abs(point.y - lastPt.y) < MOVE_MIN_PX) {
    return;
  }
  lastPt = { x: point.x, y: point.y };

  // Tab Đô thị: đô thị trước, phường sau (parity urbanAreaLayer.js).
  if (isUrban) {
    const urban = pickUrban(map, point);
    if (urban) {
      const html = urbanHoverTipHtml(urban.u, urban.side, {
        approx: !!urban.u.approx,
        hasArea: true
      });
      showTip(map, e.lngLat, html, `u:${urban.side}:${urban.id}`, { urban: true });
      return;
    }
  }

  // Tab ĐVHC: hiện tip phân loại II/III tại mọi zoom — parity dvhcClassLayer.js bindTooltip
  // (Leaflet không có giới hạn zoom cho DVHC tooltip). Phải trước kiểm z>WARD_HOVER_MAX_ZOOM_ML.
  if (isDvhc) {
    const ward = pickWard(map, point);
    if (ward) {
      const html = dvhcClassTipHtml(ward.name);
      if (html) {
        showTip(map, e.lngLat, html, `dvhc:${ward.name}`, { urban: false });
        return;
      }
    }
  }

  const z = map.getZoom();
  if (z > WARD_HOVER_MAX_ZOOM_ML) {
    hideTip(map);
    return;
  }
  if (isUrban) {
    const ward = pickWard(map, point);
    if (ward) {
      const side = urbanSide();
      const html = wardHoverTipHtml(ward.name, side);
      showTip(map, e.lngLat, html, `w:${side}:${ward.name}`, { urban: false });
      return;
    }
  }
  hideTip(map);
}

/**
 * Gắn hover tip trục A. Idempotent.
 * @returns {{ ok: boolean, bound?: boolean }}
 */
export function wireUrbanHoverGl(map) {
  if (!map || wired) return { ok: !!wired, bound: false };
  if (!maplibregl()?.Popup) return { ok: false };
  wired = true;
  ensurePopup(map);

  const schedule = (e) => {
    pending = e;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const ev = pending;
      pending = null;
      if (!ev) return;
      try { onMove(map, ev); } catch (err) {
        console.warn('[maplibre] urbanHover', err);
      }
    });
  };

  map.on('mousemove', schedule);
  map.on('mouseout', () => hideTip(map));
  map.getContainer()?.addEventListener('mouseleave', () => hideTip(map));

  // Đổi tab / tắt lớp → ẩn tip.
  document.addEventListener('qh:axis-tab', () => hideTip(map));
  document.addEventListener('change', (ev) => {
    const id = ev.target?.id;
    if (id === 'chk_urban' || id === 'chk_dvhc' || id === 'adminTabSelect') hideTip(map);
  });

  return { ok: true, bound: true, wardMaxZ: WARD_HOVER_MAX_ZOOM_ML };
}

export function isUrbanHoverPointer() {
  return pointerOnUrban;
}

export { WARD_HOVER_MAX_ZOOM_ML };
