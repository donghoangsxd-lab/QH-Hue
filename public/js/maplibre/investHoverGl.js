/**
 * Hover tip ranh dự án trục F trên MapLibre.
 * Viền sáng mỏng do hoverHighlightGl (motif hệ thống) — module này chỉ tooltip.
 */
const HIT_LAYERS = ['infra-invest-fill', 'infra-invest-line'];
const HIT_PAD = 6;
const MOVE_MIN = 2;

let wired = false;
let popup = null;
let raf = 0;
let pending = null;
let lastPt = null;
let lastKey = '';

function maplibregl() {
  return window.maplibregl || null;
}

function ensurePopup() {
  const M = maplibregl();
  if (!M?.Popup) return null;
  if (popup) return popup;
  popup = new M.Popup({
    closeButton: false,
    closeOnClick: false,
    closeOnMove: false,
    offset: 10,
    maxWidth: '280px',
    className: 'invest-tip-popup',
    anchor: 'bottom'
  });
  return popup;
}

function clearHover(_map) {
  lastKey = '';
  try { popup?.remove(); } catch { /* */ }
}

function liveLayers(map) {
  return HIT_LAYERS.filter((id) => {
    try {
      return map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none';
    } catch {
      return false;
    }
  });
}

function pickHit(map, point) {
  const layers = liveLayers(map);
  if (!layers.length) return null;
  const box = [
    [point.x - HIT_PAD, point.y - HIT_PAD],
    [point.x + HIT_PAD, point.y + HIT_PAD]
  ];
  const hits = map.queryRenderedFeatures(box, { layers });
  const f = hits?.[0];
  if (!f) return null;
  const name = String(f.properties?.name || f.properties?.title || '').trim();
  const key = String(
    f.properties?._key
    || f.properties?.groupId
    || f.properties?.dtGroup
    || name
    || ''
  );
  return { f, name: name || 'Dự án đầu tư', key: key || name || 'hit' };
}

function showHover(map, lngLat, hit) {
  const p = ensurePopup();
  if (!p) return;
  if (hit.key !== lastKey) {
    p.setHTML(`<div class="invest-map-tip">${escapeHtml(hit.name)}</div>`);
    lastKey = hit.key;
  }
  p.setLngLat(lngLat);
  if (!p.isOpen()) p.addTo(map);
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function onMove(map, e) {
  pending = e;
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    const ev = pending;
    pending = null;
    if (!ev?.point || !ev?.lngLat) return;
    if (lastPt) {
      const dx = ev.point.x - lastPt.x;
      const dy = ev.point.y - lastPt.y;
      if (dx * dx + dy * dy < MOVE_MIN * MOVE_MIN && lastKey) return;
    }
    lastPt = { x: ev.point.x, y: ev.point.y };
    const hit = pickHit(map, ev.point);
    if (!hit) {
      if (lastKey) clearHover(map);
      return;
    }
    showHover(map, ev.lngLat, hit);
  });
}

/**
 * Gắn hover tip + highlight ranh F. Idempotent.
 * @param {import('maplibre-gl').Map} map
 */
export function wireInvestHoverGl(map) {
  if (!map || wired) return;
  wired = true;
  map.on('mousemove', (e) => onMove(map, e));
  map.on('mouseout', () => clearHover(map));
  document.addEventListener('qh:invest-pins', () => clearHover(map));
  document.addEventListener('qh:axis-shown', (e) => {
    if (e.detail?.id !== 'dautu') clearHover(map);
  });
}
