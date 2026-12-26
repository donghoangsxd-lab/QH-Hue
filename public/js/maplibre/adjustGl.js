/**
 * ĐCCB preview + lớp điều chỉnh đã lưu trên MapLibre (adjustImport / adjustLayer).
 */
import {
  isMapLibreEngine,
  mapGl,
  ensureFillLineCircle,
  setSourceData,
  fitBoundsGl,
  bboxFromGeometry,
  showTip,
  hideTip,
  EMPTY_FC
} from './cadDxfShared.js';
import { ANCHOR } from './style.js';
import { setGeorefImage, clearGeorefImage } from './tools/georef.js';
import { TT16_PATTERN_ZOOM } from '../tt16Symbols.js';
import { lotFillOpacity, lotWhitePatternOpacity } from './symbology.js';
import { registerTt16Images } from './tt16Images.js';
import { resolveAdjustLotPaint, adjustLotProps } from './adjustLotPaint.js';
import { bindMapLibreGesture } from './gesture.js';
import { isMapClickLocked } from './sketchSession.js';
import { GOOGLE_SAT_TILE_URLS } from './googleRasterTiles.js';
import { wipeGrid, bboxOf, polygonsOf, lngLatToWorld, scanCorners } from './adjustWipeMath.js';
import { adjustBoundaryTipText } from './adjustTip.js';

const PREVIEW = {
  src: 'adj-preview',
  fill: 'adj-preview-fill',
  line: 'adj-preview-line',
  circle: 'adj-preview-circle',
  pat: 'adj-preview-pat'
};
const ITEMS = {
  src: 'adj-items',
  fill: 'adj-items-fill',
  line: 'adj-items-line',
  circle: 'adj-items-circle',
  pat: 'adj-items-pat',
  ranh: 'adj-items-ranh',
  ranhCasing: 'adj-items-ranh-casing'
};
// Parity Leaflet adjustLayer: nền vệ tinh cắt theo ranh (che lô gốc) và ảnh scan đã định vị, mỗi hồ sơ một image source
const WIPE_PREFIX = 'adj-wipe-';
const SCAN_PREFIX = 'adj-scan-';
const WIPE_MAX_PX = 2048;
const WIPE_Z_MAX = 19;
const POLY = ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]];
const NOT_BOUNDARY = ['!=', ['get', 'kind'], 'boundary'];

// Độ mờ nền lô ĐCCB mới = lô quy hoạch MapLibre (symbology.lotFillOpacity / lotWhitePatternOpacity).
// tt16SymbolStyle trả fillOpacity = 0,8 × slider; MapLibre mặc định slider 0 (nền hoa văn trong suốt) nên lô mới
// bị trong suốt ở mọi zoom: z < 16 không có hoa văn → chỉ còn viền, vùng khoét lộ ảnh vệ tinh.
// z < 16 (pattern rỗng): tô đặc màu ký hiệu, slider 0 vẫn giữ mức mặc định như lớp solid.
// z ≥ 16 có hoa văn: nền theo slider (mặc định 0 = chỉ nét hoa văn); không hoa văn: tô đặc.
export function adjustLotFillOpacity(pattern, styleOpacity) {
  if (pattern) return lotWhitePatternOpacity();
  if (Number(styleOpacity) > 0) return Number(styleOpacity);
  return lotFillOpacity();
}

// Ranh ĐCCB: xanh dương đậm trên viền nền trắng tương phản (trước: cyan nhạt #22d3ee)
const RANH = '#0052ff';
const RANH_HOVER = '#60a5fa'; // hover sáng rõ hơn mặc định #0052ff
const RANH_CASING = 'rgba(255,255,255,0.92)';
const RANH_W = 3.2;
const RANH_HOVER_W = 4.6;
const RANH_CASING_W = 5.5;
const RANH_CASING_HOVER_W = 7.2;
let previewHandlers = null;
let itemHandlers = null;
let gesture = null;
let wired = false;
let itemRedraw = null;
let lastDetailed = null;
let lastWipes = [];
let lastScans = [];
let scanOpts = {};
const wipeCache = new Map();   // id → { sig, url, corners } | { sig, pending: Promise }
const wipeOn = new Set();      // id có layer raster trên map
const scanOnGl = new Map();    // id → url đang gắn
const scanChips = new Map();   // id → maplibregl.Marker

function ensureTt16Sprites(map) {
  try { registerTt16Images(map); } catch { /* */ }
}

function lotPaintOpts(map, detailed, slug) {
  return {
    detailed,
    slug: slug || '',
    hasImage: (id) => {
      try { return !!map?.hasImage?.(id); } catch { return false; }
    }
  };
}

function ensurePreview(map) {
  ensureTt16Sprites(map);
  ensureFillLineCircle(map, {
    sourceId: PREVIEW.src,
    fillId: PREVIEW.fill,
    lineId: PREVIEW.line,
    circleId: PREVIEW.circle,
    beforeId: ANCHOR.tools
  });
  if (!map.getLayer(PREVIEW.pat)) {
    map.addLayer({
      id: PREVIEW.pat,
      type: 'fill',
      source: PREVIEW.src,
      minzoom: TT16_PATTERN_ZOOM,
      filter: ['all', ['has', 'pattern'], ['!=', ['get', 'pattern'], '']],
      paint: {
        // pattern property = khóa TT16 đã kiểm hasImage khi setData (không phải tên TILES).
        'fill-pattern': ['concat', 'tt16-', ['get', 'pattern']],
        'fill-opacity': 1
      }
    }, ANCHOR.tools);
  }
}

function ensureItems(map) {
  ensureTt16Sprites(map);
  ensureFillLineCircle(map, {
    sourceId: ITEMS.src,
    fillId: ITEMS.fill,
    lineId: ITEMS.line,
    circleId: ITEMS.circle,
    beforeId: ANCHOR.tools,
    // Ranh hồ sơ không tô nền (Leaflet fill:false): bấm trong ranh mà không trúng lô mới thì xuống lô / ranh đồ án bên dưới
    fillFilter: ['all', POLY, NOT_BOUNDARY],
    lineFilter: ['all', POLY, NOT_BOUNDARY],
    linePaint: {
      'line-color': ['coalesce', ['get', 'stroke'], RANH],
      'line-width': ['coalesce', ['get', 'strokeWidth'], 1.2]
    }
  });
  if (!map.getLayer(ITEMS.ranhCasing)) {
    // Viền nền trắng mảnh bên dưới nét đứt xanh dương: nổi rõ trên nền vệ tinh và lô vàng/đỏ
    map.addLayer({
      id: ITEMS.ranhCasing,
      type: 'line',
      source: ITEMS.src,
      filter: ['==', ['get', 'kind'], 'boundary'],
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': RANH_CASING,
        'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], RANH_CASING_HOVER_W, RANH_CASING_W]
      }
    }, ANCHOR.tools);
  }
  if (!map.getLayer(ITEMS.ranh)) {
    // Xanh dương đậm #0052ff 3,2 px nét đứt [4, 2]; rê chuột sáng #60a5fa ~4,6 px
    map.addLayer({
      id: ITEMS.ranh,
      type: 'line',
      source: ITEMS.src,
      filter: ['==', ['get', 'kind'], 'boundary'],
      layout: { 'line-join': 'round', 'line-cap': 'butt' },
      paint: {
        'line-color': ['case', ['boolean', ['feature-state', 'hover'], false], RANH_HOVER, RANH],
        'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], RANH_HOVER_W, RANH_W],
        'line-dasharray': [4, 2]
      }
    }, ANCHOR.tools);
  }
  if (!map.getLayer(ITEMS.pat)) {
    map.addLayer({
      id: ITEMS.pat,
      type: 'fill',
      source: ITEMS.src,
      minzoom: TT16_PATTERN_ZOOM,
      filter: ['all', ['has', 'pattern'], ['!=', ['get', 'pattern'], '']],
      paint: {
        'fill-pattern': ['concat', 'tt16-', ['get', 'pattern']],
        'fill-opacity': 1
      }
    }, ANCHOR.tools);
  }
}

function wire(map) {
  if (wired || !map) return;
  wired = true;
  gesture = bindMapLibreGesture(map);
  map.on('click', onClick);
  map.on('mousemove', onMove);
  map.on('mouseleave', () => {
    hideTip();
    clearHover(map);
  });
  // Qua ngưỡng hoa văn TT16 thì vẽ lại lô mới (Leaflet zoomend → drawOn)
  map.on('zoomend', () => {
    const d = map.getZoom() >= TT16_PATTERN_ZOOM;
    if (lastDetailed != null && d !== lastDetailed && itemRedraw) itemRedraw();
  });
  // Nền che chỉ ghép cho hồ sơ trong khung nhìn
  map.on('moveend', () => { if (lastWipes.length) syncWipes(map, lastWipes); });
  map.on('idle', () => { if (wipeOn.size || scanOnGl.size || lastWipes.length) orderGroup(map); });
}

function groupIds(map) {
  return [
    ...[...wipeOn].map((id) => WIPE_PREFIX + id),
    ITEMS.fill, ITEMS.pat, ITEMS.line,
    ITEMS.circle, ITEMS.ranhCasing, ITEMS.ranh,
    // Ảnh scan JPG trên mọi ranh ĐCCB lân cận — tránh nét đứt xanh đè lên bản vẽ đang xem
    ...[...scanOnGl.keys()].map((id) => SCAN_PREFIX + id)
  ].filter((id) => map.getLayer(id));
}

// Lớp điều chỉnh nằm trên lô và viền lô đồ án (Leaflet pane 446–450 trên overlay quy hoạch 400),
// ngay dưới slot-tools: viền vàng lô đang chọn (maplibre-lots-outline-*) và công cụ vẫn nổi trên.
// Thứ tự: nền che → lô mới → ranh nét đứt → ảnh scan (trên ranh ĐCCB khác).
function orderGroup(map) {
  let layers;
  try { layers = map.getStyle().layers || []; } catch { return; }
  const ids = groupIds(map);
  if (!ids.length) return;
  const anchor = map.getLayer(ANCHOR.tools) ? ANCHOR.tools : undefined;
  const pos = layers.map((l) => l.id);
  const at = ids.map((id) => pos.indexOf(id));
  const anchorAt = anchor ? pos.indexOf(anchor) : pos.length;
  const ok = at.every((v, i) => (i === 0 || v === at[i - 1] + 1)) && at[at.length - 1] + 1 === anchorAt;
  if (ok) return;
  ids.forEach((id) => { try { map.moveLayer(id, anchor); } catch { /* */ } });
}

function loadImg(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('tile'));
    img.src = url;
  });
}

// Ảnh vệ tinh Google (cùng URL ảnh nền Leaflet / MapLibre) ghép thành 1 ảnh rồi destination-in theo ranh:
// trong ranh là ảnh vệ tinh, ngoài ranh trong suốt (Leaflet SatClip).
async function composeWipe(geom) {
  const grid = wipeGrid(bboxOf(geom), { maxPx: WIPE_MAX_PX, zMax: WIPE_Z_MAX });
  if (!grid) return null;
  const canvas = document.createElement('canvas');
  canvas.width = grid.width;
  canvas.height = grid.height;
  const ctx = canvas.getContext('2d');
  const jobs = [];
  for (let x = grid.x0; x <= grid.x1; x += 1) for (let y = grid.y0; y <= grid.y1; y += 1) jobs.push([x, y]);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const [x, y] = jobs[next++];
      const url = GOOGLE_SAT_TILE_URLS[(x + y) % GOOGLE_SAT_TILE_URLS.length]
        .replace('{x}', x).replace('{y}', y).replace('{z}', grid.z);
      try {
        const img = await loadImg(url);
        ctx.drawImage(img, (x - grid.x0) * 256, (y - grid.y0) * 256, 256, 256);
      } catch { /* ô lỗi để trống */ }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  const mask = document.createElement('canvas');
  mask.width = grid.width;
  mask.height = grid.height;
  const m = mask.getContext('2d');
  const ox = grid.x0 * 256;
  const oy = grid.y0 * 256;
  const trace = (rings) => rings.forEach((ring) => {
    ring.forEach(([lng, lat], k) => {
      const [wx, wy] = lngLatToWorld(lng, lat, grid.z);
      if (k) m.lineTo(wx - ox, wy - oy);
      else m.moveTo(wx - ox, wy - oy);
    });
    m.closePath();
  });
  const polys = polygonsOf(geom);
  polys.forEach((rings) => { m.beginPath(); trace(rings); m.fill('evenodd'); });
  m.beginPath();
  polys.forEach(trace);
  m.lineWidth = 2;
  m.lineJoin = 'round';
  m.stroke();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  return { url: URL.createObjectURL(blob), corners: grid.corners };
}

function wipeSig(geom) {
  const b = bboxOf(geom);
  return b ? b.map((v) => v.toFixed(7)).join(',') + ':' + JSON.stringify(geom.coordinates).length : '';
}

function inView(map, geom) {
  const b = bboxOf(geom);
  if (!b) return false;
  try {
    const v = map.getBounds();
    const padX = (v.getEast() - v.getWest()) * 0.25;
    const padY = (v.getNorth() - v.getSouth()) * 0.25;
    return b[0] <= v.getEast() + padX && b[2] >= v.getWest() - padX
      && b[1] <= v.getNorth() + padY && b[3] >= v.getSouth() - padY;
  } catch { return true; }
}

function addWipeLayer(map, id, entry) {
  const sid = WIPE_PREFIX + id;
  if (map.getSource(sid)) {
    try { map.getSource(sid).updateImage({ url: entry.url, coordinates: entry.corners }); } catch { /* */ }
  } else {
    map.addSource(sid, { type: 'image', url: entry.url, coordinates: entry.corners });
    map.addLayer({
      id: sid, type: 'raster', source: sid,
      paint: { 'raster-opacity': 1, 'raster-fade-duration': 0 }
    }, map.getLayer(ITEMS.fill) ? ITEMS.fill : undefined);
  }
  wipeOn.add(id);
}

function removeGl(map, prefix, id) {
  const sid = prefix + id;
  try { if (map.getLayer(sid)) map.removeLayer(sid); } catch { /* */ }
  try { if (map.getSource(sid)) map.removeSource(sid); } catch { /* */ }
}

/** list: [{ id, boundary }] hồ sơ đang thể hiện theo điều chỉnh và bật «Che quy hoạch cũ» */
function syncWipes(map, list) {
  lastWipes = list || [];
  const want = new Map(lastWipes.filter((w) => w && w.boundary).map((w) => [String(w.id), w.boundary]));
  [...wipeOn].forEach((id) => {
    if (!want.has(id)) { removeGl(map, WIPE_PREFIX, id); wipeOn.delete(id); }
  });
  want.forEach((geom, id) => {
    const sig = wipeSig(geom);
    const got = wipeCache.get(id);
    if (got && got.sig === sig && got.url) {
      if (!wipeOn.has(id)) { addWipeLayer(map, id, got); orderGroup(map); }
      return;
    }
    if (got && got.sig === sig && got.pending) return;
    if (!inView(map, geom)) return;
    if (got?.url) URL.revokeObjectURL(got.url);
    const pending = composeWipe(geom).then((entry) => {
      if (!entry) { wipeCache.delete(id); return; }
      wipeCache.set(id, { sig, ...entry });
      if (lastWipes.some((w) => String(w.id) === id)) { addWipeLayer(map, id, entry); orderGroup(map); }
      else URL.revokeObjectURL(entry.url);
    }).catch(() => wipeCache.delete(id));
    wipeCache.set(id, { sig, pending });
  });
}

// Góc ảnh nằm trên-phải nhất trên màn hình (Leaflet chipCorner)
function chipCorner(map, corners) {
  let best = corners[1];
  let score = -Infinity;
  corners.forEach((c) => {
    const p = map.project(c);
    if (p.x - p.y > score) { score = p.x - p.y; best = c; }
  });
  return best;
}

function chipHtml(s) {
  const v = Math.round(s.transparency || 0);
  const esc = (t) => String(t || '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  return `<div class="adj-scanchip" title="${esc(s.title)}">
    <span class="adj-scanchip-ico">${s.icon || ''}</span>
    <label class="adj-scanchip-range"><span>Trong suốt</span>
      <input type="range" min="0" max="100" step="5" value="${v}" data-adj-op="${esc(s.id)}" aria-label="Độ trong suốt bản vẽ scan">
    </label>
    <output data-adj-opv="${esc(s.id)}">${v}%</output>
    <button type="button" class="adj-scanchip-x" data-adj-act="scan" data-adj-id="${esc(s.id)}" title="Tắt bản vẽ scan" aria-label="Tắt bản vẽ scan">${s.closeIcon || '×'}</button>
  </div>`;
}

function addChip(map, s, corners) {
  const ML = typeof window !== 'undefined' ? window.maplibregl : null;
  if (!ML?.Marker) return;
  const el = document.createElement('div');
  el.className = 'adj-scanchip-icon';
  el.innerHTML = chipHtml(s);
  // Host phải có kích thước (không 0×0) để hit-test thanh range; chặn lan xuống canvas MapLibre.
  const stopMap = (e) => { e.stopPropagation(); };
  ['mousedown', 'touchstart', 'pointerdown', 'dblclick', 'wheel', 'contextmenu'].forEach((ev) => {
    el.addEventListener(ev, stopMap, { capture: true });
  });
  const applyOpacity = (e) => {
    const r = e.target?.closest?.('input[data-adj-op]');
    if (!r) return;
    const id = r.dataset.adjOp;
    const v = Number(r.value);
    const n = Number.isFinite(v) ? v : 0;
    const out = el.querySelector(`[data-adj-opv="${id}"]`);
    if (out) out.textContent = `${Math.round(n)}%`;
    scanOpts.onScanOpacity?.(id, n);
  };
  el.addEventListener('input', applyOpacity);
  el.addEventListener('change', applyOpacity);
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target?.closest?.('input[type="range"]')) return;
    scanOpts.onScanAction?.(e);
  });
  const marker = new ML.Marker({ element: el, anchor: 'top-left' }).setLngLat(chipCorner(map, corners)).addTo(map);
  scanChips.set(String(s.id), marker);
}

function removeChip(id) {
  const mk = scanChips.get(id);
  if (mk) { try { mk.remove(); } catch { /* */ } scanChips.delete(id); }
}

/** list: [{ id, url, scan, opacity, transparency, title }] ảnh scan đang bật (Leaflet ScanOverlay + thanh trong suốt) */
function syncScans(map, list) {
  lastScans = list || [];
  const want = new Map();
  lastScans.forEach((s) => {
    const corners = s && s.url ? scanCorners(s.scan) : null;
    if (corners) want.set(String(s.id), { ...s, corners });
  });
  [...scanOnGl.keys()].forEach((id) => {
    if (!want.has(id)) { removeGl(map, SCAN_PREFIX, id); scanOnGl.delete(id); removeChip(id); }
  });
  want.forEach((s, id) => {
    const sid = SCAN_PREFIX + id;
    const key = s.url + '|' + JSON.stringify(s.corners);
    if (scanOnGl.get(id) !== key) {
      removeGl(map, SCAN_PREFIX, id);
      map.addSource(sid, { type: 'image', url: s.url, coordinates: s.corners });
      // Đặt ngay dưới slot-tools (= trên cùng nhóm ĐCCB, kể cả ranh nét đứt)
      map.addLayer({
        id: sid, type: 'raster', source: sid,
        paint: { 'raster-opacity': s.opacity, 'raster-fade-duration': 0 }
      }, map.getLayer(ANCHOR.tools) ? ANCHOR.tools : undefined);
      scanOnGl.set(id, key);
      removeChip(id);
    } else {
      try { map.setPaintProperty(sid, 'raster-opacity', s.opacity); } catch { /* */ }
    }
    if (!scanChips.has(id)) addChip(map, s, s.corners);
  });
}

/** Thanh trong suốt kéo: đổi opacity ảnh scan mà không vẽ lại cả lớp */
export function setAdjustScanOpacityGl(id, opacity) {
  const map = mapGl();
  if (!map) return;
  try { map.setPaintProperty(SCAN_PREFIX + id, 'raster-opacity', opacity); } catch { /* */ }
}

/** Điểm click trúng nét ranh hồ sơ điều chỉnh — không tính lòng vùng hay lô bên trong. */
export function adjustHitAt(map, point) {
  if (!map || !point) return false;
  try {
    if (map.getLayer(ITEMS.ranh)) {
      const box = [[point.x - 4, point.y - 4], [point.x + 4, point.y + 4]];
      if (map.queryRenderedFeatures(box, { layers: [ITEMS.ranh] }).length) return true;
    }
  } catch { /* */ }
  return false;
}

function adjustLotCardProps(lot, slug) {
  const props = adjustLotProps(lot, slug);
  const area = Number(lot?.area);
  if (Number.isFinite(area) && area > 0) props.dien_tich_m2 = area;
  const plan = lot?.plan && typeof lot.plan === 'object' ? lot.plan : null;
  if (plan?.coverage != null && plan.coverage !== '') props.mat_do_xd = plan.coverage;
  if (plan?.floors != null && plan.floors !== '') props.tang_cao = plan.floors;
  if (plan?.far != null && plan.far !== '') props.he_so_sd = plan.far;
  return props;
}

/** Lô điều chỉnh đang hiện tại điểm — thuộc tính đủ để mở thẻ lô như lô quy hoạch. */
export function adjustLotFeatureAt(map, point) {
  if (!map || !point || !map.getLayer?.(ITEMS.fill)) return null;
  let hits = [];
  try { hits = map.queryRenderedFeatures(point, { layers: [ITEMS.fill] }) || []; } catch { return null; }
  const hit = hits.find((f) => f.properties?.kind === 'lot' && !f.properties?.preview);
  if (!hit) return null;
  const props = { ...(hit.properties || {}) };
  if (!props.loai_dat && !props.ten_lo) {
    const src = map.getSource?.(ITEMS.src);
    const raw = (src?._data?.features || []).find((f) => String(f.id) === String(hit.id));
    if (raw?.properties) Object.assign(props, raw.properties);
  }
  return {
    type: 'Feature',
    id: hit.id ?? props.id,
    source: hit.source || ITEMS.src,
    layer: hit.layer,
    geometry: hit.geometry,
    properties: props
  };
}

function itemHits(map, point) {
  const out = [];
  if (map.getLayer(ITEMS.ranh)) {
    const box = [[point.x - 4, point.y - 4], [point.x + 4, point.y + 4]];
    out.push(...map.queryRenderedFeatures(box, { layers: [ITEMS.ranh] }));
  }
  const layers = [PREVIEW.fill, PREVIEW.circle, ITEMS.fill, ITEMS.line, ITEMS.circle].filter((id) => map.getLayer(id));
  if (layers.length) out.push(...map.queryRenderedFeatures(point, { layers }));
  return out;
}

/** Ranh ĐCCB tại điểm: chỉ nét ranh, không lấy cả lòng polygon. */
function boundaryAt(map, point) {
  if (!map.getLayer(ITEMS.ranh)) return null;
  try {
    const box = [[point.x - 6, point.y - 6], [point.x + 6, point.y + 6]];
    return map.queryRenderedFeatures(box, { layers: [ITEMS.ranh] })
      .find((f) => f.properties?.kind === 'boundary') || null;
  } catch {
    return null;
  }
}

let hoverBoundId = null;

function clearHover(map) {
  if (hoverBoundId == null) return;
  try { map.setFeatureState({ source: ITEMS.src, id: hoverBoundId }, { hover: false }); } catch { /* */ }
  hoverBoundId = null;
}

function onClick(e) {
  if (isMapClickLocked()) return;
  if (gesture?.isDragClick?.()) return;
  const map = e.target;
  // Preview đang nhập (dot / stamp) ưu tiên; sau đó ranh (pane 449) rồi lô mới (446) như Leaflet
  const hits = itemHits(map, e.point);
  const prev = hits.find((f) => f.properties?.preview || f.properties?.kind === 'stamp' || f.properties?.kind === 'dot');
  const ft = prev || hits[0];
  if (!ft) return;
  const p = ft.properties || {};
  if (p.kind === 'stamp' && previewHandlers?.onStampClick) {
    previewHandlers.onStampClick(String(p.stampId || ''));
    return;
  }
  if (p.kind === 'lot' && p.preview && previewHandlers?.onLotClick) {
    previewHandlers.onLotClick(Number(p.idx));
    return;
  }
  if (p.kind === 'boundary' && itemHandlers?.onBoundaryClick) {
    itemHandlers.onBoundaryClick(String(p.adjId || ''), e);
    return;
  }
  // Lô điều chỉnh đã lưu: lots/index chọn như lô quy hoạch thường. Preview nhập vẫn đi handler riêng.
}

function onMove(e) {
  const map = e.target;
  const hits = itemHits(map, e.point);
  const lotHit = hits.find((f) => f.properties?.kind === 'lot' || f.properties?.kind === 'stamp' || f.properties?.kind === 'dot');
  const bound = hits.find((f) => f.properties?.kind === 'boundary') || boundaryAt(map, e.point);

  clearHover(map);
  const boundId = bound?.id ?? bound?.properties?.id ?? (bound?.properties?.adjId != null ? `adj-b-${bound.properties.adjId}` : null);
  if (boundId != null) {
    hoverBoundId = boundId;
    try { map.setFeatureState({ source: ITEMS.src, id: boundId }, { hover: true }); } catch { /* */ }
  }

  // Ranh ưu tiên tip Quyết định số; lô / tem bên trong giữ tip lô.
  let tip = '';
  if (bound) tip = bound.properties?.tip || adjustBoundaryTipText(bound.properties || {});
  else if (lotHit?.properties?.tip) tip = lotHit.properties.tip;
  else if (hits[0]?.properties?.tip) tip = hits[0].properties.tip;

  if (tip) showTip(tip, e.point);
  else hideTip();
  map.getCanvas().style.cursor = tip || bound ? 'pointer' : '';
}

/** Preview hồ sơ ĐCCB đang nhập (adjustImport). */
export function drawAdjustPreviewGl(opts) {
  if (!isMapLibreEngine()) return false;
  const map = mapGl();
  if (!map || !opts?.payload) {
    clearAdjustPreviewGl();
    return false;
  }
  ensurePreview(map);
  wire(map);
  previewHandlers = opts.handlers || null;

  const detailed = map.getZoom() >= TT16_PATTERN_ZOOM;
  const features = [];
  const p = opts.payload;
  const draftKeys = new Set(opts.draftKeys || []);
  const slug = p.slug || p.tenQH || '';

  (p.lots || []).forEach((lot, idx) => {
    // Ưu tiên resolveAdjustLotPaint (cùng QHPK); styleOf chỉ bổ sung tip/stroke khi cần.
    const paint = resolveAdjustLotPaint(lot, lotPaintOpts(map, detailed, slug));
    const style = opts.styleOf?.(lot, detailed) || {};
    const pattern = paint.pattern || '';
    features.push({
      type: 'Feature',
      id: `prev-lot-${idx}`,
      properties: {
        kind: 'lot',
        preview: 1,
        idx,
        tip: opts.lotTip?.(lot) || '',
        fill: paint.fill || style.fillColor || style.color || '#94a3b8',
        fillOpacity: paint.pattern
          ? paint.fillOpacity
          : adjustLotFillOpacity(pattern, style.fillOpacity ?? paint.fillOpacity),
        stroke: paint.stroke || style.color || '#1f2937',
        strokeWidth: style.weight != null ? style.weight : paint.strokeWidth,
        pattern
      },
      geometry: lot.geometry
    });
    try {
      if (typeof turf !== 'undefined' && turf.centroid && lot.geometry) {
        const c = turf.centroid({ type: 'Feature', properties: {}, geometry: lot.geometry }).geometry.coordinates;
        const missing = opts.lotMissing?.(lot);
        const inDraft = draftKeys.has(String(idx));
        features.push({
          type: 'Feature',
          id: `prev-dot-${idx}`,
          properties: {
            kind: 'dot',
            fill: missing ? (inDraft ? '#fbbf24' : '#ef4444') : '#22c55e',
            fillOpacity: 0.95,
            stroke: '#fff',
            strokeWidth: 1.5,
            radius: inDraft ? 7 : 5
          },
          geometry: { type: 'Point', coordinates: c }
        });
      }
    } catch { /* */ }
  });

  const pending = new Set((opts.pendingStamps || []).map((s) => s.id));
  (opts.stamps || []).forEach((s) => {
    if (!pending.has(s.id)) return;
    const cur = s.id === opts.stampPick;
    features.push({
      type: 'Feature',
      id: `prev-stamp-${s.id}`,
      properties: {
        kind: 'stamp',
        stampId: s.id,
        tip: opts.stampTip?.(s) || String(s.id),
        fill: cur ? '#f472b6' : '#fb923c',
        fillOpacity: 0.95,
        stroke: '#fff',
        strokeWidth: 1.5,
        radius: cur ? 9 : 6
      },
      geometry: { type: 'Point', coordinates: [s.lng, s.lat] }
    });
  });

  if (p.boundary) {
    features.push({
      type: 'Feature',
      id: 'prev-ranh',
      properties: {
        kind: 'ranh',
        fill: 'transparent',
        fillOpacity: 0,
        stroke: RANH,
        strokeWidth: 5,
        dash: 'ranh'
      },
      geometry: p.boundary
    });
  }

  setSourceData(map, PREVIEW.src, { type: 'FeatureCollection', features });

  if (opts.scan?.url && opts.scan?.georef) {
    try {
      setGeorefImage(map, {
        url: opts.scan.url,
        corners: opts.scan.georef,
        opacity: 1 - (opts.transparency || 0) / 100
      });
    } catch { /* */ }
  }

  if (opts.fit && p.boundary) {
    const b = bboxFromGeometry(p.boundary);
    if (b) fitBoundsGl(map, b, { maxZoom: 18, padding: 40 });
  }
  return true;
}

export function clearAdjustPreviewGl() {
  const map = mapGl();
  if (!map) return;
  setSourceData(map, PREVIEW.src, EMPTY_FC);
  try { clearGeorefImage(map); } catch { /* */ }
  hideTip();
}

/** Lớp ĐCCB đã lưu (adjustLayer.drawOn). */
export function drawAdjustItemsGl(items, opts = {}) {
  if (!isMapLibreEngine()) return false;
  const map = mapGl();
  if (!map) return false;
  ensureItems(map);
  wire(map);
  itemHandlers = opts.handlers || null;
  itemRedraw = opts.redraw || null;
  scanOpts = { onScanOpacity: opts.onScanOpacity, onScanAction: opts.onScanAction };

  const detailed = map.getZoom() >= TT16_PATTERN_ZOOM;
  lastDetailed = detailed;
  const features = [];
  (items || []).forEach((it) => {
    if (!it.boundary) return;
    const qdProps = {
      quyetDinh: it.quyetDinh || it.decision || '',
      title: it.title || '',
      pdfName: it.pdfName || it.pdf?.name || ''
    };
    features.push({
      type: 'Feature',
      id: `adj-b-${it.id}`,
      properties: {
        kind: 'boundary',
        id: `adj-b-${it.id}`,
        adjId: String(it.id),
        quyetDinh: qdProps.quyetDinh,
        title: qdProps.title,
        pdfName: qdProps.pdfName,
        tip: adjustBoundaryTipText(qdProps),
        fill: 'transparent',
        fillOpacity: 0,
        stroke: RANH,
        strokeWidth: 2,
        dash: 'ranh'
      },
      geometry: it.boundary
    });
    const slug = it.slug || it.tenQH || '';
    (it.lots || []).forEach((lot, index) => {
      const paint = resolveAdjustLotPaint(lot, lotPaintOpts(map, detailed, slug));
      const style = opts.styleOf?.(lot, detailed) || {};
      const pattern = paint.pattern || '';
      const name = lot.name || lot.label || lot.layer || 'Lô điều chỉnh';
      features.push({
        type: 'Feature',
        id: `adj-lot-${it.id}-${index}`,
        properties: {
          ...adjustLotCardProps(lot, slug),
          kind: 'lot',
          adjId: String(it.id),
          idx: index,
          id: `adj-lot-${it.id}-${index}`,
          tip: `${name} · ${lot.area || 0} m²`,
          fill: paint.fill || style.fillColor || style.color || '#94a3b8',
          fillOpacity: paint.pattern
            ? paint.fillOpacity
            : adjustLotFillOpacity(pattern, style.fillOpacity ?? paint.fillOpacity),
          stroke: paint.stroke || style.color || '#1f2937',
          strokeWidth: style.weight != null ? style.weight : paint.strokeWidth,
          pattern
        },
        geometry: lot.geometry
      });
    });
  });

  setSourceData(map, ITEMS.src, { type: 'FeatureCollection', features });
  try { syncWipes(map, opts.wipes || []); } catch { /* */ }
  try { syncScans(map, opts.scans || []); } catch { /* */ }
  orderGroup(map);
  return true;
}

export function clearAdjustItemsGl() {
  const map = mapGl();
  if (!map) return;
  setSourceData(map, ITEMS.src, EMPTY_FC);
  try { syncWipes(map, []); } catch { /* */ }
  try { syncScans(map, []); } catch { /* */ }
  hideTip();
}

export function fitAdjustItemGl(boundary) {
  const map = mapGl();
  const b = bboxFromGeometry(boundary);
  if (map && b) fitBoundsGl(map, b, { maxZoom: 18, padding: 40 });
}

export { isMapLibreEngine, adjustBoundaryTipText };
export { normalizeQdNumber, extractAdjustQdNumber } from './adjustTip.js';

