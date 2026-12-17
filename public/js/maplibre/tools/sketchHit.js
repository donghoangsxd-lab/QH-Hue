/**
 * Bắt hình phác thảo / đo tại một điểm trên MapLibre (chuột phải mở menu hình).
 * Toạ độ tính theo pixel màn hình qua map.project nên đúng cả khi xoay / nghiêng.
 */

function distToSeg(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function inRingPx(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function nearRing(p, ring, tol, closed) {
  for (let i = 1; i < ring.length; i++) {
    if (distToSeg(p, ring[i - 1], ring[i]) <= tol) return true;
  }
  if (closed && ring.length > 2 && distToSeg(p, ring[ring.length - 1], ring[0]) <= tol) return true;
  return false;
}

/**
 * @param {object} map MapLibre (cần project)
 * @param {object[]} items danh sách hình của tools
 * @param {{lng:number, lat:number}} ll điểm chuột phải
 * @param {number} [tolPx]
 * @returns {object|null} hình trên cùng (vẽ sau) trúng điểm
 */
export function hitSketchItemAt(map, items, ll, tolPx = 10) {
  if (!map?.project || !ll) return null;
  const p = map.project([ll.lng, ll.lat]);
  const list = items || [];
  for (let k = list.length - 1; k >= 0; k--) {
    const it = list[k];
    const pts = it?.pts || [];
    if (!pts.length) continue;
    const proj = pts.map((q) => map.project([q.lng, q.lat]));
    if (it.tool === 'text' || it.tool === 'point' || (proj.length === 1 && it.tool !== 'circle')) {
      const extra = it.tool === 'text' ? 14 : 4;
      if (Math.hypot(p.x - proj[0].x, p.y - proj[0].y) <= tolPx + extra) return it;
      continue;
    }
    if (it.tool === 'circle') {
      const ring = (it.ring || []).map((c) => map.project([c[0], c[1]]));
      if (ring.length >= 3) {
        if (inRingPx(p, ring) || nearRing(p, ring, tolPx, true)) return it;
        continue;
      }
      if (proj.length >= 2) {
        const r = Math.hypot(proj[1].x - proj[0].x, proj[1].y - proj[0].y);
        if (Math.hypot(p.x - proj[0].x, p.y - proj[0].y) <= r + tolPx) return it;
      }
      continue;
    }
    const area = (it.tool === 'polygon' || it.tool === 'house' || it.tool === 'measure-area') && proj.length >= 3;
    if (area && inRingPx(p, proj)) return it;
    if (nearRing(p, proj, tolPx, area)) return it;
  }
  return null;
}

/** Chỉ số đỉnh nét đang chấm gần điểm nhất (chuột phải xóa đỉnh khi đang vẽ, như Leaflet). -1 nếu không có. */
export function nearestDraftIndex(map, draftPts, ll, tolPx = 14) {
  if (!map?.project || !ll || !draftPts?.length) return -1;
  const p = map.project([ll.lng, ll.lat]);
  let best = -1;
  let bestD = tolPx;
  draftPts.forEach((q, i) => {
    const s = map.project([q.lng, q.lat]);
    const d = Math.hypot(p.x - s.x, p.y - s.y);
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
