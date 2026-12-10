// Lớp «Bản đồ phân lô» theo từng đồ án QHCT: PMTiles riêng (z16+), mặc định tắt.
import { map } from './mapEngine.js';
import { planMap } from './planMap.js';
import { MAP_MAX_ZOOM } from './basemap.js';
import { dataAssetVersion } from './dataManifest.js';
import { isMapDragClick } from './mapGesture.js';
import { watchTiles } from './loadProgress.js';
import { PHANLO_LABEL, filterPhanLoSchemes } from './qhctPhanLoCore.js';

const LIBS = {
  pmtiles: 'https://cdn.jsdelivr.net/npm/pmtiles@4.5.0/+esm',
  vectorTile: 'https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@2.0.5/+esm',
  pbf: 'https://cdn.jsdelivr.net/npm/pbf@4.0.1/+esm'
};
const LAYER = 'lots';
const MIN_ZOOM = 16;
const DATA_ZOOM = 18;
const LABEL_ZOOM = 17;
const PANE = 'qhctPhanLoPane';
const PANE_Z = 442;
const TILE_CACHE = 96;
const STROKE = '#0f172a';
const FILL = 'rgba(248, 250, 252, 0.08)';

let on = false;
let enabledSlugs = new Set();
let libsP = null;
const archives = new Map();
const tileBag = new Map();
let layerL = null;
let layerR = null;
let clickBound = false;
let popup = null;
let mlSync = null;

function archiveUrl(slug) {
  const u = new URL(`data/qhct-phanlo-tiles/${slug}.pmtiles`, document.baseURI);
  u.searchParams.set('v', dataAssetVersion(u.pathname));
  return u.href;
}

function byteSource(url) {
  let whole = null;
  let decided = null;
  return {
    getKey() { return url; },
    getBytes(offset, length) {
      if (whole) return Promise.resolve({ data: whole.slice(offset, offset + length) });
      if (!decided) {
        decided = fetch(url, { headers: { Range: 'bytes=0-16383' } }).then(async (res) => {
          if (!res.ok) throw new Error(`PMTiles HTTP ${res.status}`);
          const declared = Number(res.headers.get('Content-Length') || 0);
          if (res.status === 206 || (declared > 0 && declared <= 16384)) return 'range';
          whole = await res.arrayBuffer();
          return 'buffer';
        }).catch((err) => { decided = null; throw err; });
      }
      return decided.then(async (kind) => {
        if (kind === 'buffer') return { data: whole.slice(offset, offset + length) };
        const res = await fetch(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` } });
        if (!res.ok && res.status !== 206) throw new Error(`PMTiles HTTP ${res.status}`);
        return { data: await res.arrayBuffer() };
      });
    }
  };
}

function ensureLibs() {
  if (!libsP) {
    libsP = Promise.all([import(LIBS.pmtiles), import(LIBS.vectorTile), import(LIBS.pbf)])
      .then(([pm, vt, pbf]) => ({ PMTiles: pm.PMTiles, VectorTile: vt.VectorTile, Pbf: pbf.default }))
      .catch((err) => { libsP = null; throw err; });
  }
  return libsP;
}

function ensureArchive(slug) {
  let p = archives.get(slug);
  if (p) return p;
  p = ensureLibs().then((libs) => ({
    archive: new libs.PMTiles(byteSource(archiveUrl(slug))),
    VectorTile: libs.VectorTile,
    Pbf: libs.Pbf
  })).catch((err) => {
    archives.delete(slug);
    throw err;
  });
  archives.set(slug, p);
  return p;
}

function tileBounds(z, x, y) {
  const n = 2 ** z;
  const west = (x / n) * 360 - 180;
  const east = ((x + 1) / n) * 360 - 180;
  const north = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const south = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 1)) / n))) * 180) / Math.PI;
  return [west, south, east, north];
}

function schemesForTile(z, x, y) {
  return filterPhanLoSchemes(enabledSlugs, tileBounds(z, x, y));
}

function isMapLibreEngine() {
  return window.__qhMapEngine === 'maplibre'
    || document.documentElement?.dataset?.engine === 'maplibre';
}

async function syncMapLibre() {
  if (!isMapLibreEngine()) return;
  if (!mlSync) {
    mlSync = import('./maplibre/qhctPhanLoGl.js')
      .then((mod) => mod.syncQhctPhanLoGl)
      .catch((err) => {
        mlSync = null;
        throw err;
      });
  }
  const sync = await mlSync;
  sync(enabledSlugs);
}

function lngLatOf(z, x, y, px, py, ext) {
  const n = 2 ** z;
  const lng = ((x + px / ext) / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / ext)) / n))) * 180) / Math.PI;
  return [lng, lat];
}

function pointInRing(px, py, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i][1];
    const yj = ring[j][1];
    if ((yi > py) !== (yj > py) && px < ((ring[j][0] - ring[i][0]) * (py - yi)) / (yj - yi) + ring[i][0]) inside = !inside;
  }
  return inside;
}

function loadTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  let p = tileBag.get(key);
  if (p) {
    tileBag.delete(key);
    tileBag.set(key, p);
    return p;
  }
  const schemes = schemesForTile(z, x, y);
  if (!schemes.length) {
    p = Promise.resolve([]);
    tileBag.set(key, p);
    return p;
  }
  p = Promise.all(schemes.map((s) => ensureArchive(s.slug).then(async ({ archive, VectorTile, Pbf }) => {
    const res = await archive.getZxy(z, x, y);
    if (!res || !res.data) return [];
    const layer = new VectorTile(new Pbf(new Uint8Array(res.data))).layers[LAYER];
    if (!layer) return [];
    const out = [];
    for (let i = 0; i < layer.length; i += 1) {
      const f = layer.feature(i);
      const rings = f.loadGeometry().map((r) => r.map((pt) => [pt.x, pt.y]));
      const props = f.properties || {};
      let minx = Infinity;
      let miny = Infinity;
      let maxx = -Infinity;
      let maxy = -Infinity;
      rings.forEach((r) => r.forEach(([px, py]) => {
        if (px < minx) minx = px;
        if (py < miny) miny = py;
        if (px > maxx) maxx = px;
        if (py > maxy) maxy = py;
      }));
      out.push({
        rings,
        extent: layer.extent,
        bbox: [minx, miny, maxx, maxy],
        slug: s.slug,
        name: s.name,
        id: props.i || '',
        code: props.c || '',
        area: props.a || ''
      });
    }
    return out;
  }).catch(() => []))).then((bags) => bags.flat());
  p.catch(() => tileBag.delete(key));
  tileBag.set(key, p);
  while (tileBag.size > TILE_CACHE) tileBag.delete(tileBag.keys().next().value);
  return p;
}

function drawTile(canvas, feats, coords, dz, size, dpr) {
  if (!feats.length) return;
  const ctx = canvas.getContext('2d');
  const ext = feats[0].extent || 4096;
  const f = 2 ** dz;
  const ox = coords.x - ((coords.x >> dz) << dz);
  const oy = coords.y - ((coords.y >> dz) << dz);
  const k = (size * f * dpr) / ext;
  const view = [(ox * ext) / f, (oy * ext) / f, ((ox + 1) * ext) / f, ((oy + 1) * ext) / f];
  const px = (x) => (x - view[0]) * k;
  const py = (y) => (y - view[1]) * k;
  const visible = feats.filter((ft) => !(ft.bbox[2] < view[0] || ft.bbox[0] > view[2] || ft.bbox[3] < view[1] || ft.bbox[1] > view[3]));
  if (!visible.length) return;

  ctx.beginPath();
  visible.forEach((ft) => {
    ft.rings.forEach((r) => {
      if (!r.length) return;
      ctx.moveTo(px(r[0][0]), py(r[0][1]));
      for (let i = 1; i < r.length; i += 1) ctx.lineTo(px(r[i][0]), py(r[i][1]));
      ctx.closePath();
    });
  });
  ctx.fillStyle = FILL;
  ctx.fill('evenodd');
  ctx.strokeStyle = STROKE;
  ctx.lineWidth = (coords.z >= 18 ? 1.1 : coords.z >= 17 ? 0.85 : 0.55) * dpr;
  ctx.lineJoin = 'round';
  ctx.stroke();

  if (coords.z < LABEL_ZOOM) return;
  ctx.font = `${Math.round(10 * dpr)}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#0f172a';
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2.2 * dpr;
  visible.forEach((ft) => {
    const code = String(ft.code || '').trim();
    if (!code) return;
    const cx = (ft.bbox[0] + ft.bbox[2]) / 2;
    const cy = (ft.bbox[1] + ft.bbox[3]) / 2;
    if (cx < view[0] || cy < view[1] || cx >= view[2] || cy >= view[3]) return;
    if ((ft.bbox[2] - ft.bbox[0]) * k < 22 * dpr) return;
    const x = px(cx);
    const y = py(cy);
    ctx.strokeText(code, x, y);
    ctx.fillText(code, x, y);
  });
}

const PhanLoGrid = L.GridLayer.extend({
  createTile(coords, done) {
    const canvas = document.createElement('canvas');
    const size = this.getTileSize().x;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.pointerEvents = 'none';
    const dz = Math.max(0, coords.z - DATA_ZOOM);
    loadTile(coords.z - dz, coords.x >> dz, coords.y >> dz)
      .then((feats) => {
        drawTile(canvas, feats, coords, dz, size, dpr);
        done(null, canvas);
      })
      .catch((err) => done(err, canvas));
    return canvas;
  }
});

function ensurePane(m) {
  if (!m || m.getPane(PANE)) return;
  const el = m.createPane(PANE);
  el.style.zIndex = String(PANE_Z);
  el.style.pointerEvents = 'none';
}

function makeLayer(m) {
  ensurePane(m);
  return watchTiles(
    new PhanLoGrid({
      pane: PANE,
      minZoom: MIN_ZOOM,
      maxZoom: MAP_MAX_ZOOM,
      maxNativeZoom: DATA_ZOOM,
      updateWhenZooming: false,
      keepBuffer: 1
    }),
    PHANLO_LABEL
  ).addTo(m);
}

function clearPopup() {
  if (popup) {
    try { popup.remove(); } catch { /* đã gỡ */ }
    popup = null;
  }
}

function popupHtml(hit) {
  const code = String(hit.code || '').trim() || '—';
  const area = String(hit.area || '').trim();
  const areaLine = area
    ? `<div>Diện tích: <strong>${Number(area).toLocaleString('vi-VN')} m²</strong></div>`
    : '';
  const name = hit.name ? `<div class="muted">${hit.name}</div>` : '';
  return `<div class="phanlo-popup"><div><strong>Mã lô:</strong> ${code}</div>${areaLine}${name}</div>`;
}

async function hitAt(m, latlng) {
  if (!m || !on || m.getZoom() < MIN_ZOOM) return null;
  const zData = Math.min(DATA_ZOOM, Math.floor(m.getZoom()));
  const n = 2 ** zData;
  const rad = (latlng.lat * Math.PI) / 180;
  const xf = ((latlng.lng + 180) / 360) * n;
  const yf = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  const x = Math.floor(xf);
  const y = Math.floor(yf);
  const feats = await loadTile(zData, x, y);
  const px = (xf - x) * 4096;
  const py = (yf - y) * 4096;
  for (let i = feats.length - 1; i >= 0; i -= 1) {
    const ft = feats[i];
    const scale = 4096 / (ft.extent || 4096);
    const hx = px / scale;
    const hy = py / scale;
    if (ft.rings.some((ring) => pointInRing(hx, hy, ring))) return ft;
  }
  return null;
}

function bindClick(m) {
  if (!m || m._qhPhanLoClick) return;
  m._qhPhanLoClick = async (ev) => {
    if (!on || !isMapDragClick(m, ev)) return;
    if (m.getZoom() < MIN_ZOOM) return;
    const hit = await hitAt(m, ev.latlng);
    if (!hit) return;
    clearPopup();
    popup = L.popup({
      maxWidth: 280,
      className: 'land-lot-popup phanlo-popup-wrap',
      autoPanPaddingTopLeft: [40, 90],
      autoPanPaddingBottomRight: [40, 20]
    })
      .setLatLng(ev.latlng)
      .setContent(popupHtml(hit))
      .openOn(m);
  };
  m.on('click', m._qhPhanLoClick);
}

function redrawLeaflet() {
  if (layerL) {
    layerL.remove();
    layerL = null;
  }
  if (layerR) {
    layerR.remove();
    layerR = null;
  }
  tileBag.clear();
  if (!on || isMapLibreEngine()) {
    clearPopup();
    if (!on) archives.clear();
    return;
  }
  [map, planMap].forEach((m, i) => {
    if (!m) return;
    const layer = makeLayer(m);
    if (i === 0) layerL = layer;
    else layerR = layer;
    bindClick(m);
  });
}

function syncLayers() {
  redrawLeaflet();
  syncMapLibre().catch((err) => console.warn('[phanlo] MapLibre', err));
}

/** Bật/tắt theo tập slug đồ án (mặc định rỗng = ẩn). */
export function setQhctPhanLoSlugs(slugs) {
  enabledSlugs = new Set([...(slugs || [])].map((s) => String(s || '').trim()).filter(Boolean));
  on = enabledSlugs.size > 0;
  syncLayers();
}

export function getQhctPhanLoSlugs() {
  return [...enabledSlugs];
}

/** Tương thích cũ: true = giữ slug đang bật; false = tắt hết. */
export function setQhPhanLoVisible(want) {
  if (!want) setQhctPhanLoSlugs([]);
  else if (!enabledSlugs.size) syncLayers();
  else setQhctPhanLoSlugs([...enabledSlugs]);
}

export function initQhctPhanLoLayer() {
  if (!clickBound) {
    clickBound = true;
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') clearPopup();
    });
  }
  redrawLeaflet();
}
