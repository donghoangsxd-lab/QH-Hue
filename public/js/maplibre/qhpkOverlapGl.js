
/**
 * Chồng lấn / thay thế QHPK trên MapLibre — parity Leaflet (projectLayer.js HatchCanvas + tooltip .qhpk-overlap-tip).
 * - Rê chuột vào ranh / bên trong đồ án QHPK cũ (bị thay thế) → gạch chéo đỏ phần giao đã bị đồ án mới thay thế.
 * - Con trỏ nằm trong vùng giao (qhpk-overlaps.json) → tooltip 3 dòng «Vùng chồng … / đồ án cũ / Đã được thay thế bởi …».
 * - Chỉ khi đang cấp QHPK và lớp QHPK đang hiện. Canvas gạch + tooltip pointer-events: none → không nuốt click lô.
 */
import { getLevel, LEVEL_EVENT } from '../mapLevel.js';
import { state } from '../state.js';
import { pointInGeom } from '../qhpkOverlap.js';
import {
  loadQhpkOverlaps, revealRows, revealTip, setOverlapHover, onOverlapReveal,
  qhpkOverlapTipAllowed, coarsePointer, toggleOverlapPin
} from '../qhpkOverlapIndex.js';

const HATCH_STEP = 8;
const LINE_PX = 8;
const CANVAS_CLASS = 'qhpk-hatch-canvas qhpk-hatch-canvas-gl';
const TIP_CLASS = 'qhpk-overlap-tip qhpk-overlap-tip-gl';

let mapRef = null;
let canvas = null;
let ctx2d = null;
let pattern = null;
let tipEl = null;
let raf = 0;
let moveRaf = 0;
let lastEvt = null;
let rows = [];
const loserSlugs = new Set();
let wired = false;

function isMapLibre() {
  return window.__qhMapEngine === 'maplibre' || document.documentElement.dataset.engine === 'maplibre';
}

function layerVisible(map, id) {
  try {
    return !!map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none';
  } catch { return false; }
}

function qhpkLayerOn(map) {
  if (!map) return false;
  if (layerVisible(map, 'axis-qhpk-catalog-ranh-line')) return true;
  try {
    return (map.getStyle()?.layers || []).some((l) => /^plan-qhpk_2000-(solid|white|pat)/.test(l.id) && layerVisible(map, l.id));
  } catch { return false; }
}

export function overlapTipCtxGl(map = mapRef) {
  const levelId = getLevel();
  return {
    levelId,
    levelKey: levelId === 'qhpk' ? 'QHPK' : String(levelId || '').toUpperCase(),
    scope: levelId === 'qhpk' ? 'QHPK' : '',
    qhpkLayerOn: levelId === 'qhpk' && qhpkLayerOn(map)
  };
}

/** Đồ án QHPK (kể cả QHCT tỷ lệ 1/2.000 xếp ở cấp QHPK) có ranh catalog. */
function qhpkSchemes() {
  const out = [];
  for (const p of state.projectCatalog || []) {
    if (!p?.boundary || p.sheetOnly) continue;
    const g = p.boundary;
    if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') continue;
    const name = String(p.tenQH || p.name || '');
    const lvl = String(p.level || '').toUpperCase();
    if (!(lvl === 'QHPK' || /QHPK|phân khu|1\/2\.?000/i.test(name))) continue;
    if (!p._ovBbox) {
      let w = Infinity; let s = Infinity; let e = -Infinity; let n = -Infinity;
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      for (const poly of polys) for (const c of poly[0] || []) {
        if (c[0] < w) w = c[0]; if (c[0] > e) e = c[0]; if (c[1] < s) s = c[1]; if (c[1] > n) n = c[1];
      }
      try { Object.defineProperty(p, '_ovBbox', { value: [w, s, e, n], enumerable: false, configurable: true }); } catch { p._ovBbox = [w, s, e, n]; }
    }
    out.push(p);
  }
  return out;
}

function bboxArea(b) { return b ? Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]) : Infinity; }

function distToRingPx(map, ring, pt) {
  let best = Infinity;
  let prev = null;
  for (let i = 0; i < ring.length; i += 1) {
    const cur = map.project([ring[i][0], ring[i][1]]);
    if (prev) {
      const dx = cur.x - prev.x; const dy = cur.y - prev.y;
      const len2 = dx * dx + dy * dy;
      let t = len2 ? ((pt.x - prev.x) * dx + (pt.y - prev.y) * dy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(pt.x - (prev.x + t * dx), pt.y - (prev.y + t * dy));
      if (d < best) best = d;
    }
    prev = cur;
  }
  return best;
}

function distToBoundaryPx(map, geom, pt) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  let best = Infinity;
  for (const poly of polys) for (const ring of poly) best = Math.min(best, distToRingPx(map, ring, pt));
  return best;
}

/** Như Leaflet: ưu tiên ranh QHPK sát con trỏ (≤ LINE_PX), không thì đồ án QHPK nhỏ nhất chứa điểm. */
export function qhpkSchemeAtGl(map, point, lngLat) {
  const list = qhpkSchemes();
  const x = lngLat.lng; const y = lngLat.lat;
  const tol = coarsePointer() ? 14 : LINE_PX;
  let line = null; let lineD = tol; let lineSize = Infinity;
  let inside = null; let insideSize = Infinity;
  for (const p of list) {
    const b = p._ovBbox;
    if (b && (x < b[0] - 0.01 || x > b[2] + 0.01 || y < b[1] - 0.01 || y > b[3] + 0.01)) continue;
    const size = bboxArea(b);
    if (b && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && pointInGeom(x, y, p.boundary) && size < insideSize) {
      inside = p; insideSize = size;
    }
    const d = distToBoundaryPx(map, p.boundary, point);
    if (d > tol) continue;
    if (!line || d < lineD - tol * 0.05 || (Math.abs(d - lineD) <= tol * 0.05 && size < lineSize)) {
      line = p; lineD = d; lineSize = size;
    }
  }
  return { line, interior: inside, lineD, interiorSize: insideSize };
}

function ensureCanvas(map) {
  if (canvas && canvas.isConnected) return;
  const host = map.getCanvasContainer();
  canvas = document.createElement('canvas');
  canvas.className = CANVAS_CLASS;
  canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:3;';
  host.appendChild(canvas);
  ctx2d = canvas.getContext('2d');
  pattern = null;
}

function ensurePattern() {
  if (pattern) return pattern;
  const tile = document.createElement('canvas');
  tile.width = HATCH_STEP; tile.height = HATCH_STEP;
  const tc = tile.getContext('2d');
  tc.strokeStyle = '#ef4444';
  tc.lineWidth = 1.75;
  tc.lineCap = 'square';
  tc.beginPath();
  tc.moveTo(0, HATCH_STEP); tc.lineTo(HATCH_STEP, 0);
  tc.moveTo(-HATCH_STEP, HATCH_STEP); tc.lineTo(HATCH_STEP, -HATCH_STEP);
  tc.moveTo(0, HATCH_STEP * 2); tc.lineTo(HATCH_STEP * 2, 0);
  tc.stroke();
  pattern = ctx2d.createPattern(tile, 'repeat');
  return pattern;
}

function draw() {
  const map = mapRef;
  if (!map) return;
  if (!rows.length) {
    if (canvas && ctx2d) ctx2d.clearRect(0, 0, canvas.width, canvas.height);
    if (canvas) canvas.style.display = 'none';
    return;
  }
  ensureCanvas(map);
  canvas.style.display = '';
  const c = map.getCanvas();
  const w = c.clientWidth; const h = c.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  const bw = Math.round(w * dpr); const bh = Math.round(h * dpr);
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw; canvas.height = bh;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  }
  const g = ctx2d;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.fillStyle = ensurePattern() || 'rgba(239,68,68,0.22)';
  for (const row of rows) {
    const geom = row.geom;
    const polys = geom?.type === 'Polygon' ? [geom.coordinates] : geom?.type === 'MultiPolygon' ? geom.coordinates : [];
    if (!polys.length) continue;
    g.beginPath();
    for (const poly of polys) for (const ring of poly) {
      ring.forEach((coord, i) => {
        const p = map.project([coord[0], coord[1]]);
        if (i === 0) g.moveTo(p.x, p.y); else g.lineTo(p.x, p.y);
      });
      g.closePath();
    }
    g.fill('evenodd');
  }
}

function scheduleDraw() {
  if (raf) return;
  raf = requestAnimationFrame(() => { raf = 0; draw(); });
}

function refreshRows() {
  const map = mapRef;
  const allowed = map && qhpkOverlapTipAllowed(overlapTipCtxGl(map));
  rows = allowed ? revealRows() : [];
  scheduleDraw();
}

function hideTip() {
  if (tipEl) tipEl.style.display = 'none';
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function syncTip(point, lngLat) {
  const map = mapRef;
  const ctx = overlapTipCtxGl(map);
  const text = point && lngLat ? revealTip(lngLat.lng, lngLat.lat, ctx) : '';
  if (!text) { hideTip(); return; }
  if (!tipEl || !tipEl.isConnected) {
    tipEl = document.createElement('div');
    tipEl.className = TIP_CLASS;
    tipEl.style.cssText = 'position:absolute;pointer-events:none;z-index:4;';
    map.getCanvasContainer().appendChild(tipEl);
  }
  const html = text.split('\n').filter(Boolean).map((l) => '<span class="ov-tip-line">' + escapeHtml(l) + '</span>').join('');
  if (tipEl.innerHTML !== html) tipEl.innerHTML = html;
  tipEl.style.display = '';
  const c = map.getCanvas();
  const tw = tipEl.offsetWidth; const th = tipEl.offsetHeight;
  let left = point.x + 14;
  let top = point.y + 16;
  if (left + tw > c.clientWidth - 8) left = point.x - tw - 14;
  if (top + th > c.clientHeight - 8) top = point.y - th - 14;
  left = Math.max(8, left); top = Math.max(8, top);
  tipEl.style.left = left + 'px';
  tipEl.style.top = top + 'px';
}

function clearAll() {
  setOverlapHover(null);
  rows = [];
  scheduleDraw();
  hideTip();
}

function processMove() {
  moveRaf = 0;
  const map = mapRef;
  const e = lastEvt;
  if (!map || !e || !isMapLibre()) return;
  if (!qhpkOverlapTipAllowed(overlapTipCtxGl(map))) { clearAll(); return; }
  const hit = qhpkSchemeAtGl(map, e.point, e.lngLat);
  const isLoser = (p) => !!(p && p.slug && loserSlugs.has(p.slug));
  // Ranh đồ án cũ (bị thay thế) được ưu tiên khi con trỏ sát nét; nếu nét sát nhất là đồ án mới
  // nhưng điểm vẫn nằm trong lòng đồ án cũ (mép chung vùng chồng) → vẫn hiện gạch của đồ án cũ như Leaflet.
  let proj = hit.line || hit.interior;
  if (!isLoser(hit.line) && isLoser(hit.interior)) proj = hit.interior;
  if (!coarsePointer()) setOverlapHover(proj ? { slug: proj.slug, name: proj.tenQH || proj.name } : null);
  refreshRows();
  syncTip(e.point, e.lngLat);
}

function onMove(e) {
  lastEvt = { point: e.point, lngLat: e.lngLat };
  if (!moveRaf) moveRaf = requestAnimationFrame(processMove);
}

function onLeave() {
  lastEvt = null;
  if (!coarsePointer()) clearAll(); else hideTip();
}

function onClickPin(e) {
  // Máy cảm ứng: chạm ranh đồ án QHPK cũ để ghim / bỏ ghim gạch chéo (parity Leaflet qhpkBoundaryOpen).
  if (!coarsePointer() || !mapRef) return;
  if (!qhpkOverlapTipAllowed(overlapTipCtxGl(mapRef))) return;
  const hit = qhpkSchemeAtGl(mapRef, e.point, e.lngLat);
  if (hit.line) toggleOverlapPin({ slug: hit.line.slug, name: hit.line.tenQH || hit.line.name });
}

export function initQhpkOverlapGl(map) {
  if (!map || wired) return;
  mapRef = map;
  wired = true;
  map.on('mousemove', onMove);
  map.on('click', onClickPin);
  map.on('move', () => { scheduleDraw(); if (lastEvt) syncTip(null, null); });
  map.on('moveend', () => { if (lastEvt) processMove(); });
  map.on('resize', scheduleDraw);
  map.getCanvas().addEventListener('mouseleave', onLeave);
  // Đổi cấp (sang QHC…) → bỏ gạch / tooltip ngay, không chờ rê chuột (parity Leaflet).
  document.addEventListener(LEVEL_EVENT, () => { if (!qhpkOverlapTipAllowed(overlapTipCtxGl(mapRef))) clearAll(); else refreshRows(); });
  onOverlapReveal(() => { refreshRows(); });
  loadQhpkOverlaps().then((pairs) => {
    (pairs || []).forEach((p) => { if (p?.loser?.slug) loserSlugs.add(p.loser.slug); });
    refreshRows();
  }).catch(() => {});
  window.__maplibreQhpkOverlap = {
    rows: () => rows.length,
    tipVisible: () => !!(tipEl && tipEl.isConnected && tipEl.style.display !== 'none'),
    tipText: () => (tipEl && tipEl.style.display !== 'none' ? tipEl.textContent : ''),
    ctx: () => overlapTipCtxGl(mapRef)
  };
}

export function destroyQhpkOverlapGl() {
  if (!mapRef || !wired) return;
  mapRef.off('mousemove', onMove);
  canvas?.remove(); tipEl?.remove();
  canvas = null; tipEl = null; wired = false; mapRef = null;
}
