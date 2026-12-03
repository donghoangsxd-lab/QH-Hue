// Tooltip chỉ hiện khi rê đúng hình đang chọn. Pane viền thường pointer-events: none
// (cùng kiểu thửa địa chính #209) nên không dựa vào mouseover của layer.

const hovers = new Set();
let moveOn = false;

function ringHas(ring, lng, lat) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi) inside = !inside;
  }
  return inside;
}

function distToSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (!l2) return p.distanceTo(a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return p.distanceTo(L.point(a.x + t * dx, a.y + t * dy));
}

/** Trong ranh, hoặc sát nét viền đang chọn (vài pixel). */
export function geomHit(targetMap, geom, latlng, px = 12) {
  if (!geom || !latlng || !targetMap) return false;
  const g = geom.type === 'Feature' ? geom.geometry : geom;
  const polys = g?.type === 'Polygon' ? [g.coordinates]
    : g?.type === 'MultiPolygon' ? g.coordinates : [];
  if (!polys.length) return false;
  const { lng, lat } = latlng;
  for (const rings of polys) {
    if (rings?.[0] && ringHas(rings[0], lng, lat) && !rings.slice(1).some((h) => ringHas(h, lng, lat))) return true;
  }
  const p = targetMap.latLngToContainerPoint(latlng);
  for (const rings of polys) {
    for (const ring of rings) {
      if (!ring || ring.length < 2) continue;
      let prev = targetMap.latLngToContainerPoint(L.latLng(ring[0][1], ring[0][0]));
      for (let i = 1; i < ring.length; i++) {
        const cur = targetMap.latLngToContainerPoint(L.latLng(ring[i][1], ring[i][0]));
        if (distToSeg(p, prev, cur) <= px) return true;
        prev = cur;
      }
    }
  }
  return false;
}

function hideRec(rec) {
  if (!rec.open) return;
  rec.edge.closeTooltip?.();
  rec.open = false;
}

function showRec(rec, latlng) {
  const tip = rec.edge.getTooltip?.();
  if (!tip) return;
  if (!rec.open) rec.edge.openTooltip(latlng);
  else tip.setLatLng(latlng);
  rec.open = true;
}

function onMove(ev) {
  let shown = null;
  for (const rec of hovers) {
    const targetMap = rec.map;
    const box = targetMap?.getContainer?.();
    if (!box) { hideRec(rec); continue; }
    const r = box.getBoundingClientRect();
    if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) {
      hideRec(rec);
      continue;
    }
    const latlng = targetMap.containerPointToLatLng(L.point(ev.clientX - r.left, ev.clientY - r.top));
    const bounds = rec.edge.getBounds?.();
    if (bounds?.isValid?.()) {
      const sw = targetMap.latLngToContainerPoint(bounds.getSouthWest());
      const ne = targetMap.latLngToContainerPoint(bounds.getNorthEast());
      const p = targetMap.latLngToContainerPoint(latlng);
      const pad = 14;
      const insideBox = p.x >= Math.min(sw.x, ne.x) - pad && p.x <= Math.max(sw.x, ne.x) + pad
        && p.y >= Math.min(sw.y, ne.y) - pad && p.y <= Math.max(sw.y, ne.y) + pad;
      if (!insideBox) { hideRec(rec); continue; }
    }
    if (geomHit(targetMap, rec.geom, latlng)) shown = { rec, latlng };
    else hideRec(rec);
  }
  if (!shown) return;
  for (const rec of hovers) if (rec !== shown.rec) hideRec(rec);
  showRec(shown.rec, shown.latlng);
}

function ensureMove() {
  if (moveOn || typeof document === 'undefined') return;
  moveOn = true;
  document.addEventListener('mousemove', onMove, { passive: true });
}

const SVGNS = 'http://www.w3.org/2000/svg';

function glowPathsOf(layer, out = []) {
  layer?.eachLayer?.((l) => {
    if (l._path) out.push(l._path);
    else glowPathsOf(l, out);
  });
  return out;
}

/** Nét quầng căn giữa ranh: cắt nửa trong, chỉ còn dải sáng phía ngoài viền. */
function syncOuterGlowClip(glowLayer, map, id) {
  const paths = glowPathsOf(glowLayer);
  if (!paths.length || !paths[0].parentNode) return;
  const g = paths[0].parentNode;
  let clip = g.querySelector(`#${CSS.escape(id)}`);
  if (!clip) {
    clip = document.createElementNS(SVGNS, 'clipPath');
    clip.id = id;
    clip.setAttribute('clipPathUnits', 'userSpaceOnUse');
    g.insertBefore(clip, g.firstChild);
  }
  const parcelD = paths.map(p => p.getAttribute('d') || '').filter(Boolean).join(' ');
  let hole = clip.querySelector('path');
  if (!hole) {
    hole = document.createElementNS(SVGNS, 'path');
    hole.setAttribute('clip-rule', 'evenodd');
    clip.appendChild(hole);
  }
  hole.setAttribute('d', `M-1e10 -1e10 H1e10 V1e10 H-1e10 Z ${parcelD}`);
  const ref = `url(#${id})`;
  paths.forEach(p => p.setAttribute('clip-path', ref));
}

/** Gắn clip mặt ngoài cho nét quầng. Trả hàm gỡ. */
export function bindOuterGlowClip(glowLayer, map) {
  if (!glowLayer || !map) return () => {};
  const id = `cadOuterClip${L.stamp(glowLayer)}`;
  const sync = () => syncOuterGlowClip(glowLayer, map, id);
  const later = () => requestAnimationFrame(sync);
  glowLayer.on?.('add', later);
  sync();
  later();
  map.on('zoomend viewreset', later);
  return () => {
    glowLayer.off?.('add', later);
    map.off('zoomend viewreset', later);
    document.getElementById(id)?.remove();
  };
}

/** Tooltip đã bind trên edge: chỉ mở khi con trỏ nằm trên geom. Trả hàm gỡ. */
export function bindGeomHoverTip(edge, targetMap, geom) {
  const rec = { edge, map: targetMap, geom, open: false };
  hovers.add(rec);
  ensureMove();
  return () => {
    hideRec(rec);
    hovers.delete(rec);
  };
}
