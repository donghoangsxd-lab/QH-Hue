// Viền lô QHPK từ mảnh PMTiles: bỏ cạnh cắt đúng mép buffer của ô, giữ cạnh thật.
// Hit-test đọc đúng ô Leaflet đang giữ (khóa x:y:z), không một danh sách riêng chỉ cập nhật lúc zoom.

export const TILE_EXTENT = 4096;
const DETAIL_Z = 13;
const DETAIL_BUFFER = 64;
const LOW_BUFFER = 128;
const CLIP_EPS = 1.5;

export function tileBuffer(z) {
  return z >= DETAIL_Z ? DETAIL_BUFFER : LOW_BUFFER;
}

function onClip(v, extent, buffer) {
  if (Math.abs(v + buffer) <= CLIP_EPS) return -1;
  if (Math.abs(v - (extent + buffer)) <= CLIP_EPS) return 1;
  return 0;
}

/** Cạnh nằm trên một cạnh của hình chữ nhật clip (buffer), không phải cạnh đất. */
export function isClipEdge(a, b, extent = TILE_EXTENT, buffer = DETAIL_BUFFER) {
  if (!a || !b) return false;
  const ax = onClip(a[0], extent, buffer);
  const bx = onClip(b[0], extent, buffer);
  if (ax && ax === bx) return true;
  const ay = onClip(a[1], extent, buffer);
  const by = onClip(b[1], extent, buffer);
  return !!(ay && ay === by);
}

function samePoint(a, b) {
  return a && b && a[0] === b[0] && a[1] === b[1];
}

function ringCount(ring) {
  const n = ring ? ring.length : 0;
  if (n >= 2 && samePoint(ring[0], ring[n - 1])) return n - 1;
  return n;
}

/**
 * Các đoạn cạnh thật của một vòng. closed: vòng không bị cắt.
 * Điểm đầu/cuối của đoạn hở vẫn nằm trên mép clip — chỉ bỏ cạnh dọc mép đó.
 */
export function realRuns(ring, extent = TILE_EXTENT, buffer = DETAIL_BUFFER) {
  const n = ringCount(ring);
  if (n < 2) return [];
  const cut = [];
  let any = false;
  for (let i = 0; i < n; i += 1) {
    const on = isClipEdge(ring[i], ring[(i + 1) % n], extent, buffer);
    cut.push(on);
    if (on) any = true;
  }
  if (!any) {
    const pts = [];
    for (let i = 0; i < n; i += 1) pts.push(ring[i]);
    pts.push(ring[0]);
    return [{ closed: true, pts }];
  }
  const start = cut.indexOf(true);
  const runs = [];
  let run = null;
  for (let k = 0; k <= n; k += 1) {
    const i = (start + k) % n;
    if (k === n || cut[i]) {
      if (run) runs.push({ closed: false, pts: run });
      run = null;
      continue;
    }
    const j = (i + 1) % n;
    if (!run) run = [ring[i], ring[j]];
    else run.push(ring[j]);
  }
  return runs;
}

/** Khóa ô Leaflet GridLayer: x:y:z. */
export function tileRecordKey(x, y, z) {
  return `${x}:${y}:${z}`;
}

/** Feature đã gắn trên ô đang hiển thị. null nếu ô chưa nạp hoặc không còn trong lưới. */
export function featsOfRecord(tiles, key) {
  const rec = tiles && tiles[key];
  const feats = rec && rec.el && rec.el._qhpkFeats;
  return feats && feats.length ? feats : null;
}
