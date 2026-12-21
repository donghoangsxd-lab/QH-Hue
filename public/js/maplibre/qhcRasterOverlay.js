/**
 * Lớp raster pháp lý QHC trên MapLibre — ô ảnh DOM (<img>, không crossOrigin).
 * Thứ tự: vệ tinh Google (DOM) → raster gisHue (DOM) → vector MapLibre (canvas trong suốt).
 * Không proxy Worker / GCS; trình duyệt gọi gisHue trực tiếp (IP VN).
 *
 * Neo camera: sơn sync trên 'move'/'render' (không rAF trì frame); vị trí ô bằng map.project
 * (pitch/bearing → matrix3d 4 góc). Cùng lưới cho QHC 1/25.000 và 1/10.000.
 *
 * Nền vệ tinh khi bật raster: chỉ để kéo opacity raster nhìn hiện trạng bên dưới.
 * Giữ cùng URL Google như basemapGl (ô <img>, không crossOrigin). Esri chỉ khi Google kẹt.
 */
import {
  tileUrlAt,
  listQhcRasterLayers,
  getQhcRasterOpacity,
  qhcRasterWantedIds
} from '../qhcRasterLayer.js';
import { GOOGLE_SAT_TILES, currentBasemapGl, HIST_IDS, isHistBasemap } from './basemapGl.js';
import { googleSatTileZoom } from './googleRasterTiles.js';

const MAX_NATIVE_Z = 18;
/** Trần ô DOM sống mỗi lưới — tránh nặng khi zoom xa. */
/** Trần ô DOM — đủ phủ viewport 1280×800 + pad; tránh cắt góc → vài ô rời. */
const MAX_TILES_SAT = 160;
const MAX_TILES_RASTER = 160;
const POOL_CAP = 120;
const PANE_SAT = 'qhcDomSat';
const PANE_RASTER = 'qhcDomRaster';

/** Fallback nếu Google DOM không tải được (không dùng mặc định). */
export const ESRI_WORLD_IMAGERY = {
  url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  attribution: 'Esri, Maxar, Earthstar Geographics',
  maxNativeZoom: 19
};

/** Phương án underlay đang dùng — Google DOM cùng nguồn basemapGl. */
export const SAT_UNDERLAY_MODE = 'google-dom-img';
export const SAT_UNDERLAY_REASON =
  'Giữ Google vệ tinh (cùng mt*.google.com như basemapGl) dạng <img> DOM dưới raster để thanh opacity 0–100% lộ hiện trạng; Esri chỉ khi Google thật sự kẹt.';

let mapRef = null;
let satPane = null;
let rasterPane = null;
let satGrid = null;
let rasterGrids = new Map(); // id → DomTileGrid
let active = false;
let locked = false;
let savedMaxPitch = 60;
let moveBound = false;
/** 'google' | 'esri' — chỉ đổi sang esri khi Google DOM lỗi tải. */
let satProvider = 'google';

function googleTileUrl(z, x, y) {
  const list = GOOGLE_SAT_TILES;
  const tpl = list[(x + y) % list.length] || list[0];
  return tpl
    .replace(/\{z\}/g, String(z))
    .replace(/\{x\}/g, String(x))
    .replace(/\{y\}/g, String(y));
}

function esriTileUrl(z, x, y) {
  return ESRI_WORLD_IMAGERY.url
    .replace(/\{z\}/g, String(z))
    .replace(/\{y\}/g, String(y))
    .replace(/\{x\}/g, String(x));
}

function satTileUrl(z, x, y) {
  return satProvider === 'esri' ? esriTileUrl(z, x, y) : googleTileUrl(z, x, y);
}

function lngLatToTileXY(lng, lat, z) {
  const scale = 2 ** z;
  const x = ((lng + 180) / 360) * scale;
  const sin = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/** Góc NW của ô XYZ (Web Mercator) → lng/lat. tx có thể ngoài [0, 2^z). */
function tileNwLngLat(z, tx, ty) {
  const scale = 2 ** z;
  const lng = (tx / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * ty) / scale;
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(n));
  return { lng, lat };
}

function clampTileZ(zoom, zMin, zMax) {
  // Raster gisHue 256px: cùng quy ước Google sat / Leaflet — ML zoom ≈ LF−1,
  // tile z = floor(ML)+1 → cùng ô native với Leaflet cùng khung (tránh mờ do thiếu 1 cấp).
  return googleSatTileZoom(zoom, {
    zMin: zMin ?? 0,
    zMax: Math.min(zMax ?? MAX_NATIVE_Z, MAX_NATIVE_Z)
  });
}

function clampSatTileZ(zoom, zMin, zMax) {
  return googleSatTileZoom(zoom, { zMin: zMin ?? 0, zMax: zMax ?? MAX_NATIVE_Z });
}

/**
 * matrix3d ánh xạ hình chữ nhật 0..w × 0..h → tứ giác màn hình (pitch/bearing).
 * Các điểm p0..p3 = NW, NE, SE, SW (pixel CSS từ map.project).
 */
function quadMatrix3d(w, h, p0, p1, p2, p3) {
  // Giải hệ từ 4 góc đơn vị → 4 góc đích (homography 2D → CSS matrix3d).
  const x0 = p0.x; const y0 = p0.y;
  const x1 = p1.x; const y1 = p1.y;
  const x2 = p2.x; const y2 = p2.y;
  const x3 = p3.x; const y3 = p3.y;
  const dx1 = x1 - x2; const dy1 = y1 - y2;
  const dx2 = x3 - x2; const dy2 = y3 - y2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy3 = y0 - y1 + y2 - y3;
  let a13 = 0;
  let a23 = 0;
  if (Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) {
    const den = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(den) > 1e-12) {
      a13 = (dx3 * dy2 - dx2 * dy3) / den;
      a23 = (dx1 * dy3 - dx3 * dy1) / den;
    }
  }
  const a11 = x1 - x0 + a13 * x1;
  const a12 = x3 - x0 + a23 * x3;
  const a21 = y1 - y0 + a13 * y1;
  const a22 = y3 - y0 + a23 * y3;
  const a31 = x0;
  const a32 = y0;
  // Ảnh w×h → toạ độ đơn vị rồi homography; nhân sx/sy vào cột x/y (kể cả hạng perspective).
  const sx = 1 / (w || 1);
  const sy = 1 / (h || 1);
  return `matrix3d(${a11 * sx},${a21 * sx},0,${a13 * sx},${a12 * sy},${a22 * sy},0,${a23 * sy},0,0,1,0,${a31},${a32},0,1)`;
}

/**
 * Lưới ô DOM tái dùng <img>, huỷ ngoài khung, trần số ô.
 */
class DomTileGrid {
  /**
   * @param {HTMLElement} pane
   * @param {{ urlAt: (z:number,x:number,y:number)=>string, opacity?: number, zMin?: number, zMax?: number, maxTiles?: number, zoomMode?: 'sat'|'native' }} opts
   */
  constructor(pane, opts) {
    this.pane = pane;
    this.urlAt = opts.urlAt;
    this.opacity = opts.opacity ?? 1;
    this.zMin = opts.zMin ?? 0;
    this.zMax = opts.zMax ?? MAX_NATIVE_Z;
    this.maxTiles = opts.maxTiles ?? MAX_TILES_RASTER;
    // sat + native (gisHue/Esri DOM 256px): cùng +1 khớp Leaflet cùng khung.
    this.zoomMode = opts.zoomMode === 'sat' ? 'sat' : 'native';
    /** @type {Map<string, HTMLImageElement>} */
    this.live = new Map();
    /** @type {HTMLImageElement[]} */
    this.pool = [];
    /** @type {Set<string>} */
    this.pending = new Set();
  }

  setOpacity(o) {
    this.opacity = Math.min(1, Math.max(0, o));
    this.live.forEach((img) => {
      if (img.dataset.ready === '1') img.style.opacity = String(this.opacity);
    });
  }

  /** Ẩn ô — không để nền trắng / broken-image khi lỗi hoặc chưa tải. */
  hideTile(img) {
    if (!img) return;
    img.dataset.ready = '0';
    img.style.opacity = '0';
    img.style.visibility = 'hidden';
  }

  showTile(img) {
    if (!img) return;
    img.dataset.ready = '1';
    img.style.visibility = 'visible';
    img.style.opacity = String(this.opacity);
  }

  bindTileEvents(img) {
    if (img._qhcBound) return;
    img._qhcBound = true;
    img.addEventListener('load', () => {
      const key = img.dataset.key;
      if (key) this.pending.delete(key);
      // Ô rỗng / placeholder quá nhỏ → coi như thiếu, giữ trong suốt.
      if (!img.naturalWidth || img.naturalWidth < 8 || !img.naturalHeight || img.naturalHeight < 8) {
        this.hideTile(img);
        return;
      }
      this.showTile(img);
    });
    img.addEventListener('error', () => {
      const key = img.dataset.key;
      if (key) this.pending.delete(key);
      // Tile lỗi: trong suốt, không ô trắng.
      this.hideTile(img);
      try { img.removeAttribute('src'); } catch { /* */ }
      if (this.pane?.id === PANE_SAT) noteSatTileError();
    });
  }

  acquire(key, url) {
    let img = this.live.get(key);
    if (img) {
      if (img.dataset.url !== url) {
        this.hideTile(img);
        img.dataset.url = url;
        this.pending.add(key);
        img.src = url;
      } else if (img.complete && img.naturalWidth >= 8) {
        this.pending.delete(key);
        this.showTile(img);
      }
      return img;
    }
    img = this.pool.pop() || document.createElement('img');
    img.alt = '';
    img.draggable = false;
    // Không crossOrigin — ACAO gisHue lỗi; Google sat dùng <img> thuần.
    img.removeAttribute('crossorigin');
    img.style.cssText = [
      'position:absolute',
      'top:0',
      'left:0',
      'width:256px',
      'height:256px',
      'margin:0',
      'padding:0',
      'border:0',
      'pointer-events:none',
      'user-select:none',
      'image-rendering:auto',
      'visibility:hidden',
      'opacity:0',
      'background:transparent'
    ].join(';');
    img.dataset.key = key;
    img.dataset.url = url;
    img.dataset.ready = '0';
    this.bindTileEvents(img);
    this.pending.add(key);
    if (img.src !== url) img.src = url;
    else if (img.complete && img.naturalWidth >= 8) {
      this.pending.delete(key);
      this.showTile(img);
    }
    this.pane.appendChild(img);
    this.live.set(key, img);
    return img;
  }

  release(key) {
    const img = this.live.get(key);
    if (!img) return;
    this.live.delete(key);
    this.pending.delete(key);
    img.removeAttribute('src');
    img.removeAttribute('data-url');
    img.removeAttribute('data-ready');
    img.style.transform = '';
    this.hideTile(img);
    if (img.parentNode) img.parentNode.removeChild(img);
    if (this.pool.length < POOL_CAP) this.pool.push(img);
  }

  clear() {
    [...this.live.keys()].forEach((k) => this.release(k));
    this.pending.clear();
  }

  destroy() {
    this.clear();
    this.pool.length = 0;
  }

  pendingCount() {
    return this.pending.size;
  }

  readyCount() {
    let n = 0;
    this.live.forEach((img) => {
      if (img.dataset.ready === '1') n += 1;
    });
    return n;
  }

  /**
   * Neo ô theo camera MapLibre: map.project từng khung hình (kể cả lúc kéo/zoom).
   * Scale luôn lấy từ cạnh ô đã project (không dùng 2^(zoom−z) — dễ tạo khe/ô rời).
   * Pitch/bearing ≠ 0 → matrix3d 4 góc.
   * @param {import('maplibre-gl').Map} map
   */
  update(map) {
    if (!map) return;
    const zoom = map.getZoom();
    const w = map.getContainer().clientWidth || 1;
    const h = map.getContainer().clientHeight || 1;
    if (w < 8 || h < 8) return;
    const tileZ = this.zoomMode === 'sat'
      ? clampSatTileZ(zoom, this.zMin, this.zMax)
      : clampTileZ(zoom, this.zMin, this.zMax);
    const bearing = Number(map.getBearing?.() || 0);
    const pitch = Number(map.getPitch?.() || 0);
    const needQuad = Math.abs(bearing) > 0.05 || Math.abs(pitch) > 0.05;
    const n = 2 ** tileZ;

    // Phạm vi ô theo 4 góc viewport (unproject) — khớp camera khi animate.
    const pad = 2;
    const corners = [
      map.unproject([0, 0]),
      map.unproject([w, 0]),
      map.unproject([w, h]),
      map.unproject([0, h])
    ];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of corners) {
      const t = lngLatToTileXY(c.lng, c.lat, tileZ);
      if (t.x < minX) minX = t.x;
      if (t.x > maxX) maxX = t.x;
      if (t.y < minY) minY = t.y;
      if (t.y > maxY) maxY = t.y;
    }
    const tx0 = Math.floor(minX) - pad;
    const ty0 = Math.floor(minY) - pad;
    const tx1 = Math.ceil(maxX) + pad;
    const ty1 = Math.ceil(maxY) + pad;

    // Trần động theo viewport — đủ phủ kín, không cắt còn vài ô giữa khung.
    const needApprox = (tx1 - tx0 + 1) * (ty1 - ty0 + 1);
    const cap = Math.max(this.maxTiles, Math.min(220, needApprox + 8));

    const want = new Set();
    const ordered = [];
    for (let ty = ty0; ty <= ty1; ty += 1) {
      if (ty < 0 || ty >= n) continue;
      for (let tx = tx0; tx <= tx1; tx += 1) {
        const xWrap = ((tx % n) + n) % n;
        const key = `${tileZ}/${xWrap}/${ty}`;
        if (want.has(key)) continue;
        want.add(key);
        ordered.push({ key, tx, ty, xWrap });
      }
    }

    const cx = (tx0 + tx1) / 2;
    const cy = (ty0 + ty1) / 2;
    ordered.sort((a, b) => {
      const da = (a.tx - cx) ** 2 + (a.ty - cy) ** 2;
      const db = (b.tx - cx) ** 2 + (b.ty - cy) ** 2;
      return da - db;
    });
    const keep = ordered.slice(0, cap);
    const keepKeys = new Set(keep.map((t) => t.key));

    for (const key of [...this.live.keys()]) {
      if (!keepKeys.has(key)) this.release(key);
    }

    for (const t of keep) {
      const url = this.urlAt(tileZ, t.xWrap, t.ty);
      const img = this.acquire(t.key, url);
      const nw = tileNwLngLat(tileZ, t.tx, t.ty);
      const ne = tileNwLngLat(tileZ, t.tx + 1, t.ty);
      const se = tileNwLngLat(tileZ, t.tx + 1, t.ty + 1);
      const sw = tileNwLngLat(tileZ, t.tx, t.ty + 1);
      const p0 = map.project([nw.lng, nw.lat]);
      const p1 = map.project([ne.lng, ne.lat]);
      const p2 = map.project([se.lng, se.lat]);
      const p3 = map.project([sw.lng, sw.lat]);
      if (needQuad) {
        img.style.transform = quadMatrix3d(256, 256, p0, p1, p2, p3);
      } else {
        // Scale từ cạnh đã project — khớp camera, không khe giữa ô.
        const sx = (p1.x - p0.x) / 256;
        const sy = (p3.y - p0.y) / 256;
        img.style.transform = `translate(${p0.x}px, ${p0.y}px) scale(${sx}, ${sy})`;
      }
      img.style.transformOrigin = '0 0';
      if (img.dataset.ready === '1') this.showTile(img);
      else this.hideTile(img);
    }
  }
}

function ensurePanes(map) {
  const root = map.getContainer();
  if (!root) return;
  root.style.background = 'transparent';

  if (!satPane) {
    satPane = document.createElement('div');
    satPane.id = PANE_SAT;
    satPane.className = 'qhc-dom-sat';
    satPane.style.cssText = 'position:absolute;inset:0;z-index:0;overflow:hidden;pointer-events:none;';
  }
  if (!rasterPane) {
    rasterPane = document.createElement('div');
    rasterPane.id = PANE_RASTER;
    rasterPane.className = 'qhc-dom-raster';
    rasterPane.style.cssText = 'position:absolute;inset:0;z-index:1;overflow:hidden;pointer-events:none;';
  }

  const canvasBox = root.querySelector('.maplibregl-canvas-container');
  if (canvasBox) {
    canvasBox.style.zIndex = '2';
    canvasBox.style.background = 'transparent';
    const canvas = canvasBox.querySelector('canvas');
    if (canvas) canvas.style.background = 'transparent';
    if (satPane.parentNode !== root) root.insertBefore(satPane, canvasBox);
    if (rasterPane.parentNode !== root) root.insertBefore(rasterPane, canvasBox);
  } else {
    if (satPane.parentNode !== root) root.insertBefore(satPane, root.firstChild);
    if (rasterPane.parentNode !== root) root.insertBefore(rasterPane, satPane.nextSibling);
  }
}

function setLayerVis(map, id, on) {
  if (!map?.getLayer?.(id)) return;
  try { map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); } catch { /* */ }
}

function setBasemapGlHidden(map, hide) {
  if (!map) return;
  if (hide) {
    setLayerVis(map, 'basemap-sat-fill', false);
    setLayerVis(map, 'basemap-esri-fill', false);
    setLayerVis(map, 'basemap-esri-sat-fill', false);
    for (const id of HIST_IDS) setLayerVis(map, 'basemap-' + id + '-fill', false);
    setLayerVis(map, 'basemap-labels-fill', false);
    for (const layer of map.getStyle()?.layers || []) {
      if (String(layer.id || '').startsWith('ofm-')) setLayerVis(map, layer.id, false);
    }
    return;
  }
  const mode = currentBasemapGl();
  if (mode === 'google') {
    setLayerVis(map, 'basemap-sat-fill', true);
    setLayerVis(map, 'basemap-esri-fill', false);
    setLayerVis(map, 'basemap-esri-sat-fill', false);
    for (const layer of map.getStyle()?.layers || []) {
      if (String(layer.id || '').startsWith('ofm-')) setLayerVis(map, layer.id, false);
    }
  } else if (isHistBasemap(mode)) {
    setLayerVis(map, 'basemap-sat-fill', false);
    setLayerVis(map, 'basemap-esri-fill', false);
    setLayerVis(map, 'basemap-esri-sat-fill', false);
    for (const id of HIST_IDS) setLayerVis(map, 'basemap-' + id + '-fill', id === mode);
    for (const layer of map.getStyle()?.layers || []) {
      if (String(layer.id || '').startsWith('ofm-')) setLayerVis(map, layer.id, false);
    }
  } else if (mode === 'esri') {
    setLayerVis(map, 'basemap-sat-fill', false);
    setLayerVis(map, 'basemap-esri-fill', false);
    setLayerVis(map, 'basemap-esri-sat-fill', true);
    for (const layer of map.getStyle()?.layers || []) {
      if (String(layer.id || '').startsWith('ofm-')) setLayerVis(map, layer.id, false);
    }
  } else {
    setLayerVis(map, 'basemap-sat-fill', false);
    setLayerVis(map, 'basemap-esri-sat-fill', false);
    let ofm = 0;
    for (const layer of map.getStyle()?.layers || []) {
      if (!String(layer.id || '').startsWith('ofm-')) continue;
      setLayerVis(map, layer.id, true);
      ofm += 1;
    }
    setLayerVis(map, 'basemap-esri-fill', ofm === 0);
  }
}

function lockOrientation(map) {
  if (!map || locked) return;
  locked = true;
  savedMaxPitch = map.getMaxPitch?.() ?? 60;
  try {
    map.setBearing(0);
    map.setPitch(0);
    map.setMaxPitch(0);
  } catch { /* */ }
  try { map.dragRotate?.disable?.(); } catch { /* */ }
  try { map.touchPitch?.disable?.(); } catch { /* */ }
  try { map.touchZoomRotate?.disableRotation?.(); } catch { /* */ }
}

function unlockOrientation(map) {
  if (!map || !locked) return;
  locked = false;
  try { map.setMaxPitch(savedMaxPitch || 60); } catch { /* */ }
  try { map.dragRotate?.enable?.(); } catch { /* */ }
  try { map.touchPitch?.enable?.(); } catch { /* */ }
  try { map.touchZoomRotate?.enableRotation?.(); } catch { /* */ }
}

function entryOf(id) {
  return listQhcRasterLayers().find((row) => row.id === id) || null;
}

/**
 * Sơn sync trong cùng lượt camera (không rAF trì 1 frame → raster không trôi khi kéo/zoom).
 */
function paint() {
  if (!mapRef || !active) return;
  ensurePanes(mapRef);
  if (satGrid) satGrid.update(mapRef);
  rasterGrids.forEach((g) => g.update(mapRef));
}

function scheduleUpdate() {
  // Gọi ngoài sự kiện map (đổi opacity, bật lớp…): sơn ngay.
  paint();
}

function bindMove(map) {
  if (moveBound || !map) return;
  moveBound = true;
  // Sơn sync trên 'move' (cùng lượt camera) — không gắn 'render' (tránh thrashing huỷ <img> đang tải).
  const bump = () => paint();
  map.on('move', bump);
  map.on('zoom', bump);
  map.on('resize', bump);
  map._qhcRasterBump = bump;
}

function unbindMove(map) {
  if (!moveBound || !map) return;
  moveBound = false;
  const bump = map._qhcRasterBump;
  if (bump) {
    map.off('move', bump);
    map.off('zoom', bump);
    map.off('resize', bump);
    delete map._qhcRasterBump;
  }
}

function ensureSatGrid() {
  if (!satPane) return;
  if (!satGrid) {
    satGrid = new DomTileGrid(satPane, {
      urlAt: satTileUrl,
      opacity: 1,
      zMin: 0,
      zMax: satProvider === 'esri' ? ESRI_WORLD_IMAGERY.maxNativeZoom : 20,
      maxTiles: MAX_TILES_SAT,
      zoomMode: satProvider === 'esri' ? 'native' : 'sat'
    });
  } else {
    satGrid.urlAt = satTileUrl;
    satGrid.maxTiles = MAX_TILES_SAT;
    satGrid.zMax = satProvider === 'esri' ? ESRI_WORLD_IMAGERY.maxNativeZoom : 20;
    satGrid.zoomMode = satProvider === 'esri' ? 'native' : 'sat';
  }
}

/** Attribution Esri chỉ khi thật sự fallback. */
function setSatAttribution(map, on) {
  if (!map) return;
  try {
    let el = document.getElementById('qhcDomSatAttrib');
    const need = on && satProvider === 'esri';
    if (need) {
      if (!el) {
        el = document.createElement('div');
        el.id = 'qhcDomSatAttrib';
        el.style.cssText = 'position:absolute;left:8px;bottom:8px;z-index:3;pointer-events:none;font:11px/1.3 system-ui,sans-serif;color:#f8fafc;text-shadow:0 1px 2px #000;background:rgba(15,23,42,.45);padding:2px 6px;border-radius:4px';
        map.getContainer()?.appendChild(el);
      }
      el.textContent = ESRI_WORLD_IMAGERY.attribution;
      el.hidden = false;
    } else if (el) {
      el.hidden = true;
    }
  } catch { /* */ }
}

/** Nếu Google DOM lỗi nhiều ô → chuyển Esri (một lần). */
function noteSatTileError() {
  if (satProvider === 'esri' || !satGrid) return;
  satGrid._errN = (satGrid._errN || 0) + 1;
  if (satGrid._errN < 8) return;
  satProvider = 'esri';
  console.warn('[qhc-raster] Google DOM kẹt → fallback Esri World Imagery');
  satGrid.destroy();
  satGrid = null;
  ensureSatGrid();
  setSatAttribution(mapRef, true);
  scheduleUpdate();
}

function syncRasterGrids(ids) {
  if (!rasterPane) return;
  const want = new Set(ids);
  for (const id of [...rasterGrids.keys()]) {
    if (!want.has(id)) {
      rasterGrids.get(id)?.destroy();
      rasterGrids.delete(id);
    }
  }
  for (const id of ids) {
    const entry = entryOf(id);
    if (!entry) continue;
    let g = rasterGrids.get(id);
    if (!g) {
      g = new DomTileGrid(rasterPane, {
        urlAt: (z, x, y) => tileUrlAt(entry, z, x, y),
        opacity: getQhcRasterOpacity(id),
        zMin: entry.zMin || 9,
        zMax: entry.zMax || MAX_NATIVE_Z,
        maxTiles: MAX_TILES_RASTER
      });
      rasterGrids.set(id, g);
    } else {
      g.setOpacity(getQhcRasterOpacity(id));
      g.urlAt = (z, x, y) => tileUrlAt(entry, z, x, y);
      g.zMin = entry.zMin || 9;
      g.zMax = entry.zMax || MAX_NATIVE_Z;
      g.maxTiles = MAX_TILES_RASTER;
    }
  }
}

function rasterPendingCount() {
  let n = 0;
  rasterGrids.forEach((g) => { n += g.pendingCount(); });
  return n;
}

function rasterReadyCount() {
  let n = 0;
  rasterGrids.forEach((g) => { n += g.readyCount(); });
  return n;
}

/** Đợi ô raster settle: pending = 0 và hầu hết ô live đã ready (phủ khung). */
export function waitRasterTiles(timeoutMs = 18000) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const tick = () => {
      scheduleUpdate();
      const pending = rasterPendingCount();
      const ready = rasterReadyCount();
      let live = 0;
      rasterGrids.forEach((g) => { live += g.live?.size || 0; });
      // Ít nhất 70% ô trong lưới đã hiện — tránh chụp khi mới 1–2 ô.
      const covered = live > 0 && ready >= Math.max(4, Math.ceil(live * 0.7));
      if (pending === 0 && covered) {
        resolve({ ok: true, pending, ready, live, ms: performance.now() - t0 });
        return;
      }
      if (performance.now() - t0 >= timeoutMs) {
        resolve({
          ok: pending === 0 && ready > 0,
          pending,
          ready,
          live,
          ms: performance.now() - t0,
          timeout: true
        });
        return;
      }
      setTimeout(tick, 200);
    };
    tick();
  });
}

function setActive(on) {
  const next = !!on;
  if (next === active && mapRef) {
    if (next) scheduleUpdate();
    return;
  }
  active = next;
  if (!mapRef) return;
  if (active) {
    ensurePanes(mapRef);
    ensureSatGrid();
    setBasemapGlHidden(mapRef, true);
    setSatAttribution(mapRef, true);
    lockOrientation(mapRef);
    bindMove(mapRef);
    if (satPane) satPane.hidden = false;
    if (rasterPane) rasterPane.hidden = false;
    scheduleUpdate();
  } else {
    unbindMove(mapRef);
    unlockOrientation(mapRef);
    setBasemapGlHidden(mapRef, false);
    setSatAttribution(mapRef, false);
    satGrid?.clear();
    rasterGrids.forEach((g) => g.destroy());
    rasterGrids.clear();
    if (satPane) satPane.hidden = true;
    if (rasterPane) rasterPane.hidden = true;
  }
}

/** Chỉ cập nhật opacity CSS — gọi khi kéo thanh (mượt 0–100%). */
export function applyOverlayOpacity(id) {
  if (!mapRef || !id) return false;
  const g = rasterGrids.get(id);
  if (!g) {
    syncFromPanel();
    return !!rasterGrids.get(id);
  }
  g.setOpacity(getQhcRasterOpacity(id));
  return true;
}

/** Đồng bộ từ checkbox/opacity panel (cùng logic Leaflet wantedIds). */
export function syncFromPanel() {
  if (!mapRef) return { ok: false, reason: 'no-map' };
  const ids = qhcRasterWantedIds();
  syncRasterGrids(ids);
  setActive(ids.length > 0);
  if (ids.length) scheduleUpdate();
  return { ok: true, ids, active, satProvider };
}

/**
 * @param {object} map MapLibre map
 */
export function attachQhcRasterOverlay(map) {
  if (!map) return null;
  if (mapRef && mapRef !== map) detachQhcRasterOverlay();
  mapRef = map;
  ensurePanes(map);
  ensureSatGrid();
  const api = {
    syncFromPanel,
    applyOverlayOpacity,
    setActive,
    isActive: () => active,
    waitTiles: waitRasterTiles,
    pendingCount: rasterPendingCount,
    readyCount: rasterReadyCount,
    satUnderlay: () => ({
      mode: satProvider === 'esri' ? 'esri-world-imagery' : SAT_UNDERLAY_MODE,
      reason: satProvider === 'esri'
        ? 'Google DOM lỗi tải ô → fallback Esri World Imagery'
        : SAT_UNDERLAY_REASON,
      provider: satProvider
    }),
    imgCount: () => {
      let n = satGrid?.live?.size || 0;
      rasterGrids.forEach((g) => { n += g.live.size; });
      return n;
    },
    destroy: detachQhcRasterOverlay
  };
  window.__maplibreQhcRaster = api;
  syncFromPanel();
  return api;
}

export function detachQhcRasterOverlay() {
  if (mapRef) {
    setActive(false);
    unbindMove(mapRef);
    unlockOrientation(mapRef);
    setBasemapGlHidden(mapRef, false);
  }
  setSatAttribution(mapRef, false);
  satGrid?.destroy();
  satGrid = null;
  rasterGrids.forEach((g) => g.destroy());
  rasterGrids.clear();
  satPane?.remove();
  rasterPane?.remove();
  satPane = null;
  rasterPane = null;
  document.getElementById('qhcDomSatAttrib')?.remove();
  mapRef = null;
  active = false;
  if (window.__maplibreQhcRaster) delete window.__maplibreQhcRaster;
}

export function initQhcRasterOverlay(map) {
  return attachQhcRasterOverlay(map);
}
