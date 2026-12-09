/**
 * Lớp raster pháp lý QHC trên MapLibre — ô ảnh DOM (<img>, không crossOrigin).
 * Thứ tự: vệ tinh Google (DOM) → raster gisHue (DOM) → vector MapLibre (canvas trong suốt).
 * Không proxy Worker / GCS; trình duyệt gọi gisHue trực tiếp (IP VN).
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
import { GOOGLE_SAT_TILES, currentBasemapGl } from './basemapGl.js';

const MAX_NATIVE_Z = 18;
/** Trần ô DOM sống mỗi lưới — tránh nặng khi zoom xa. */
const MAX_TILES_SAT = 64;
const MAX_TILES_RASTER = 48;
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
let raf = 0;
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

function lngLatToWorld(lng, lat, zoom) {
  const scale = 256 * 2 ** zoom;
  const x = ((lng + 180) / 360) * scale;
  const sin = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function clampTileZ(zoom, zMin, zMax) {
  // Chỉ xin z trong [zMin, zMax] catalog/server; scale CSS bù phần lẻ / overzoom.
  const hi = Math.max(0, Math.min(zMax ?? MAX_NATIVE_Z, MAX_NATIVE_Z));
  const lo = Math.max(0, Math.min(zMin ?? 0, hi));
  let z = Math.floor(Number(zoom) + 1e-6);
  if (!Number.isFinite(z)) z = lo;
  if (z > hi) z = hi;
  if (z < lo) z = lo;
  return z;
}

/**
 * Lưới ô DOM tái dùng <img>, huỷ ngoài khung, trần số ô.
 */
class DomTileGrid {
  /**
   * @param {HTMLElement} pane
   * @param {{ urlAt: (z:number,x:number,y:number)=>string, opacity?: number, zMin?: number, zMax?: number, maxTiles?: number }} opts
   */
  constructor(pane, opts) {
    this.pane = pane;
    this.urlAt = opts.urlAt;
    this.opacity = opts.opacity ?? 1;
    this.zMin = opts.zMin ?? 0;
    this.zMax = opts.zMax ?? MAX_NATIVE_Z;
    this.maxTiles = opts.maxTiles ?? MAX_TILES_RASTER;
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
   * @param {import('maplibre-gl').Map} map
   */
  update(map) {
    if (!map) return;
    const zoom = map.getZoom();
    const center = map.getCenter();
    const w = map.getContainer().clientWidth || 1;
    const h = map.getContainer().clientHeight || 1;
    const tileZ = clampTileZ(zoom, this.zMin, this.zMax);
    const scale = 2 ** (zoom - tileZ);
    const tileSize = 256 * scale;
    const world = lngLatToWorld(center.lng, center.lat, zoom);
    const left = world.x - w / 2;
    const top = world.y - h / 2;

    const tx0 = Math.floor(left / tileSize) - 1;
    const ty0 = Math.floor(top / tileSize) - 1;
    const tx1 = Math.ceil((left + w) / tileSize) + 1;
    const ty1 = Math.ceil((top + h) / tileSize) + 1;
    const n = 2 ** tileZ;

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

    // Ưu tiên ô gần tâm; cắt trần.
    const cx = (tx0 + tx1) / 2;
    const cy = (ty0 + ty1) / 2;
    ordered.sort((a, b) => {
      const da = (a.tx - cx) ** 2 + (a.ty - cy) ** 2;
      const db = (b.tx - cx) ** 2 + (b.ty - cy) ** 2;
      return da - db;
    });
    const keep = ordered.slice(0, this.maxTiles);
    const keepKeys = new Set(keep.map((t) => t.key));

    for (const key of [...this.live.keys()]) {
      if (!keepKeys.has(key)) this.release(key);
    }

    for (const t of keep) {
      const url = this.urlAt(tileZ, t.xWrap, t.ty);
      const img = this.acquire(t.key, url);
      const px = t.tx * tileSize - left;
      const py = t.ty * tileSize - top;
      img.style.transform = `translate(${px}px, ${py}px) scale(${scale})`;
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
    for (const layer of map.getStyle()?.layers || []) {
      if (String(layer.id || '').startsWith('ofm-')) setLayerVis(map, layer.id, false);
    }
  } else {
    setLayerVis(map, 'basemap-sat-fill', false);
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

function scheduleUpdate() {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    paint();
  });
}

function paint() {
  if (!mapRef || !active) return;
  ensurePanes(mapRef);
  if (satGrid) satGrid.update(mapRef);
  rasterGrids.forEach((g) => g.update(mapRef));
}

function bindMove(map) {
  if (moveBound || !map) return;
  moveBound = true;
  const bump = () => scheduleUpdate();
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
      maxTiles: MAX_TILES_SAT
    });
  } else {
    satGrid.urlAt = satTileUrl;
    satGrid.maxTiles = MAX_TILES_SAT;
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

/** Đợi ô raster settle (pending = 0 hoặc timeout). */
export function waitRasterTiles(timeoutMs = 12000) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const tick = () => {
      scheduleUpdate();
      const pending = rasterPendingCount();
      const ready = rasterReadyCount();
      if (pending === 0 && ready > 0) {
        resolve({ ok: true, pending, ready, ms: performance.now() - t0 });
        return;
      }
      if (performance.now() - t0 >= timeoutMs) {
        resolve({ ok: pending === 0, pending, ready, ms: performance.now() - t0, timeout: true });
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
