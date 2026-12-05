// Vẽ lô QHPK từ PMTiles trên Leaflet. Màu / hatch vẫn landParcelStyle.
// Canvas không bắt chuột: chỗ trống xuyên xuống lớp dưới. Bấm trúng lô từ zoom 13 thì chặn và mở popup từ file gốc.
// Zoom 10–12 chỉ tô màu phẳng (không hoa văn, không rê, không popup). Bấm vùng màu thì phóng tới zoom 13.
// Pane z 439, dưới projectLotPane (440).
import { map, openProjectLotAt, refreshQhpkTiles } from './mapEngine.js';
import { planMap } from './planMap.js';
import { ensureCachedLot, parcelsOfScheme, projectLotsDrawn } from './projectFiles.js';
import { state } from './state.js';
import { lotMissingStampAttrs } from './landStamp.js';
import { landParcelStyle, landPatternKey, isTransportLand, tt16Detailed, LOT_OPACITY_EVENT, PRINT_TT16_DETAIL_EVENT } from './tt16Symbols.js';
import { BASEMAP_EVENT, MAP_MAX_ZOOM } from './basemap.js';
import { SHELL_V } from './gbaVersion.js';
import {
  QHPK_TILE_SCHEMES, QHPK_TILE_LAYER, QHPK_TILE_MIN_Z, QHPK_TILE_DETAIL_Z, QHPK_TILE_MAX_Z,
  QHPK_TILE_EVENT, markQhpkScheme, qhpkTilesOn
} from './qhpkTiles.js';

const LIBS = {
  pmtiles: 'https://cdn.jsdelivr.net/npm/pmtiles@4.5.0/+esm',
  vectorTile: 'https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@2.0.5/+esm',
  pbf: 'https://cdn.jsdelivr.net/npm/pbf@4.0.1/+esm'
};
const PANE = 'qhpkTilePane';
const PANE_Z = '439';
const TILE_CACHE = 96;

const layers = new WeakMap();
const tileCaches = new Map();
const tileSync = new Map();
const readies = new Map();
let libsP = null;
let clickBusy = false;

function archiveUrl(slug) {
  const u = new URL(`data/qhpk-pilot/${slug}.pmtiles`, document.baseURI);
  u.searchParams.set('v', SHELL_V);
  return u.href;
}

function cacheOf(slug) {
  let bag = tileCaches.get(slug);
  if (!bag) {
    bag = new Map();
    tileCaches.set(slug, bag);
  }
  return bag;
}

function loadLibs() {
  if (!libsP) {
    libsP = Promise.all([
      import(LIBS.pmtiles), import(LIBS.vectorTile), import(LIBS.pbf)
    ]).then(([pm, vt, pbf]) => ({
      PMTiles: pm.PMTiles, VectorTile: vt.VectorTile, Pbf: pbf.default
    }));
    libsP.catch(() => { libsP = null; });
  }
  return libsP;
}

// Asset Worker production trả 206. Wrangler local bỏ Range và trả 200 cả file (~200 KB): cắt trong bộ nhớ.
function byteSource(url) {
  let whole = null;
  let decided = null;
  return {
    getKey() { return url; },
    getBytes(offset, length) {
      if (whole) return Promise.resolve({ data: whole.slice(offset, offset + length) });
      if (!decided) {
        decided = fetch(url, { headers: { Range: `bytes=0-16383` } }).then(async (res) => {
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

function ensureReady(slug) {
  let ready = readies.get(slug);
  if (!ready) {
    ready = loadLibs().then((libs) => ({
      ...libs,
      archive: new libs.PMTiles(byteSource(archiveUrl(slug)))
    }));
    ready.catch((err) => {
      console.warn(`Không mở được PMTiles ${slug}:`, err);
      readies.delete(slug);
    });
    readies.set(slug, ready);
  }
  return ready;
}

function ringBox(rings) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  rings.forEach((r) => r.forEach(([x, y]) => {
    if (x < b[0]) b[0] = x;
    if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x;
    if (y > b[3]) b[3] = y;
  }));
  return b;
}

function loadTile(slug, z, x, y) {
  const bag = cacheOf(slug);
  const key = `${z}/${x}/${y}`;
  let p = bag.get(key);
  if (p) {
    bag.delete(key);
    bag.set(key, p);
    return p;
  }
  p = ensureReady(slug).then(async ({ archive, VectorTile, Pbf }) => {
    const res = await archive.getZxy(z, x, y);
    if (!res || !res.data) return [];
    const layer = new VectorTile(new Pbf(new Uint8Array(res.data))).layers[QHPK_TILE_LAYER];
    const out = [];
    for (let i = 0; layer && i < layer.length; i += 1) {
      const f = layer.feature(i);
      const rings = f.loadGeometry().map((r) => r.map((pt) => [pt.x, pt.y]));
      if (!rings.length) continue;
      out.push({ rings, props: f.properties || {}, bbox: ringBox(rings), extent: layer.extent || 4096 });
    }
    rememberTile(slug, key, out);
    return out;
  });
  p.catch(() => bag.delete(key));
  bag.set(key, p);
  while (bag.size > TILE_CACHE) bag.delete(bag.keys().next().value);
  return p;
}

function rememberTile(slug, key, feats) {
  let bag = tileSync.get(slug);
  if (!bag) {
    bag = new Map();
    tileSync.set(slug, bag);
  }
  bag.set(key, feats);
  while (bag.size > TILE_CACHE) bag.delete(bag.keys().next().value);
}

function lotRank(ft) {
  const p = ft.props || {};
  const name = String(p.n || '');
  const layer = String(p.l || '');
  const key = landPatternKey(layer, name);
  if (p.k === 'I') return 2;
  if (key === 'GT' || isTransportLand(key, layer, name)) return 0;
  return 1;
}

function bboxArea(ft) {
  const b = ft.bbox;
  return Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
}

function ordered(feats) {
  return feats.slice().sort((a, b) => lotRank(a) - lotRank(b) || bboxArea(b) - bboxArea(a));
}

function styleOf(ft, detailed) {
  const p = ft.props || {};
  return landParcelStyle(String(p.l || ''), {
    detailed,
    phase: p.ph === 'HT' ? 'HT' : 'QH',
    name: String(p.n || '')
  });
}

function sourceOf(coords) {
  const dz = Math.max(0, coords.z - QHPK_TILE_MAX_Z);
  const z = coords.z - dz;
  const x = coords.x >> dz;
  const y = coords.y >> dz;
  return { dz, z, x, y, f: 2 ** dz, ox: coords.x - (x << dz), oy: coords.y - (y << dz) };
}

function showStampGaps() {
  return state.currentUserRole === 'ADMIN' && !!state.authToken;
}

function insideRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi) inside = !inside;
  }
  return inside;
}

function hitAt(feats, src, cssW, cssH, oxCss, oyCss) {
  const ext = (feats[0] && feats[0].extent) || 4096;
  const tx = (oxCss / cssW + src.ox) * ext / src.f;
  const ty = (oyCss / cssH + src.oy) * ext / src.f;
  const list = ordered(feats);
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const ft = list[i];
    const b = ft.bbox;
    if (tx < b[0] || tx > b[2] || ty < b[1] || ty > b[3]) continue;
    let n = 0;
    ft.rings.forEach((ring) => { if (insideRing(ring, tx, ty)) n += 1; });
    if (n % 2 === 1) return ft;
  }
  return null;
}

function leafletClick(m, ev) {
  const containerPoint = m.mouseEventToContainerPoint(ev);
  return {
    latlng: m.containerPointToLatLng(containerPoint),
    containerPoint,
    layerPoint: m.containerPointToLayerPoint(containerPoint),
    originalEvent: ev
  };
}

const FRAME_BUDGET_MS = 12;
const jobs = [];
let scheduled = false;

function enqueue(job) {
  jobs.push(job);
  if (!scheduled) {
    scheduled = true;
    requestAnimationFrame(runJobs);
  }
}

function runJobs() {
  const t0 = performance.now();
  while (jobs.length && performance.now() - t0 < FRAME_BUDGET_MS) {
    let more = false;
    try { more = jobs[0]() === true; }
    catch { more = false; }
    if (!more) jobs.shift();
  }
  if (jobs.length) requestAnimationFrame(runJobs);
  else scheduled = false;
}

function drawOne(ctx, ft, src, size, detailed, gaps, flat) {
  const ext0 = (ft.extent) || 4096;
  const view = {
    minx: (src.ox * ext0) / src.f,
    miny: (src.oy * ext0) / src.f,
    maxx: ((src.ox + 1) * ext0) / src.f,
    maxy: ((src.oy + 1) * ext0) / src.f
  };
  const b = ft.bbox;
  if (b[2] < view.minx || b[0] > view.maxx || b[3] < view.miny || b[1] > view.maxy) return;
  const ext = ft.extent || 4096;
  const style = styleOf(ft, detailed && !flat);
  ctx.beginPath();
  ft.rings.forEach((ring) => {
    if (ring.length < 3) return;
    ring.forEach(([x, y], i) => {
      const cx = ((x / ext) * src.f - src.ox) * size;
      const cy = ((y / ext) * src.f - src.oy) * size;
      if (i === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.closePath();
  });
  if (style.fill !== false) {
    ctx.globalAlpha = Number.isFinite(style.fillOpacity) ? style.fillOpacity : 1;
    ctx.fillStyle = style.fillColor || style.color || '#94a3b8';
    ctx.fill('evenodd');
  }
  if (!flat && style.stroke !== false && style.weight) {
    ctx.globalAlpha = Number.isFinite(style.opacity) ? style.opacity : 1;
    ctx.strokeStyle = style.color || '#334155';
    ctx.lineWidth = style.weight;
    ctx.lineJoin = style.lineJoin || 'miter';
    ctx.lineCap = style.lineCap || 'butt';
    ctx.setLineDash(style.dashArray ? String(style.dashArray).split(/[ ,]+/).map(Number).filter(n => n >= 0) : []);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  if (gaps && String(ft.props.g) === '1' && ft.rings[0]?.length) {
    const ring = ft.rings[0];
    let sx = 0;
    let sy = 0;
    ring.forEach(([x, y]) => { sx += x; sy += y; });
    sx /= ring.length;
    sy /= ring.length;
    const cx = ((sx / ext) * src.f - src.ox) * size;
    const cy = ((sy / ext) * src.f - src.oy) * size;
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ef4444';
    ctx.globalAlpha = 0.95;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

const QhpkGrid = L.GridLayer.extend({
  createTile(coords, done) {
    const canvas = document.createElement('canvas');
    const size = this.getTileSize().x;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.pointerEvents = 'none';
    const src = sourceOf(coords);
    const m = this._map;
    const scheme = this.options.scheme;
    loadTile(scheme.slug, src.z, src.x, src.y).then((feats) => {
      const mapZ = m?.getZoom?.() ?? coords.z;
      const flat = mapZ < QHPK_TILE_DETAIL_Z;
      const detailed = !flat && tt16Detailed(mapZ);
      const gaps = !flat && showStampGaps();
      if (!feats.length) { done(null, canvas); return; }
      const list = ordered(feats);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      let i = 0;
      let marked = false;
      enqueue(() => {
        const t0 = performance.now();
        while (i < list.length && performance.now() - t0 < FRAME_BUDGET_MS) {
          drawOne(ctx, list[i], src, size, detailed, gaps, flat);
          i += 1;
        }
        if (!marked && i > 0) { marked = true; markQhpkScheme(scheme.slug); }
        if (i < list.length) return true;
        done(null, canvas);
        return false;
      });
    }).catch((err) => done(err, canvas));
    return canvas;
  }
});

function ringLatLngs(z, x, y, ring, extent) {
  const n = 2 ** z;
  const ext = extent || 4096;
  return ring.map(([px, py]) => {
    const lng = ((x + px / ext) / n) * 360 - 180;
    const merc = Math.PI * (1 - 2 * (y + py / ext) / n);
    const lat = (180 / Math.PI) * Math.atan(Math.sinh(merc));
    return [lat, lng];
  });
}

function aboveTiles(ev) {
  const node = ev.target;
  if (node?.closest?.('.leaflet-control, .leaflet-popup, .leaflet-tooltip')) return true;
  const pane = node?.closest?.('.leaflet-pane');
  if (!pane || pane.classList.contains('leaflet-qhpkTile-pane')) return false;
  // Nét ranh QHPK nằm trên lô (z 442) nhưng không được nuốt click — hit-test tự xử lý.
  if (pane.classList.contains('leaflet-projectOutline-pane')) return false;
  const z = parseInt(getComputedStyle(pane).zIndex, 10) || 0;
  return z > Number(PANE_Z);
}

let boundaryAt = null;
let boundaryOpen = null;

/** projectLayer đăng ký: at(map, latlng) → { label, project } | null; open(hit) mở info đồ án. */
export function bindQhpkBoundary(handlers) {
  boundaryAt = handlers && handlers.at ? handlers.at : null;
  boundaryOpen = handlers && handlers.open ? handlers.open : null;
}

function lineAt(m, ev) {
  if (!boundaryAt) return null;
  try { return boundaryAt(m, m.mouseEventToLatLng(ev)); }
  catch { return null; }
}

function schemeTip(m, hit, latlng) {
  if (!m._qhpkSchemeTip) m._qhpkSchemeTip = L.tooltip({ direction: 'top', opacity: 0.95, className: 'dot-tip' });
  const tip = m._qhpkSchemeTip;
  if (hit && hit.label && latlng) {
    tip.setLatLng(latlng).setContent(hit.label);
    if (!m.hasLayer(tip)) tip.addTo(m);
    return;
  }
  if (m.hasLayer(tip)) tip.remove();
}

function schemeAreaOf(scheme) {
  const b = scheme && scheme.bbox;
  if (!b || b.length < 4) return Infinity;
  return Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
}

function paintHover(m) {
  const canvas = m._qhpkHover;
  const hit = m._qhpkHit;
  if (!canvas || canvas._painting) return;
  canvas._painting = true;
  try { paintHoverBody(m, canvas, hit); }
  finally { canvas._painting = false; }
}

function paintHoverBody(m, canvas, hit) {
  const size = m.getSize();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(size.x * dpr));
  const h = Math.max(1, Math.round(size.y * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${size.x}px`;
    canvas.style.height = `${size.y}px`;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size.x, size.y);
  if (!hit) return;
  ctx.beginPath();
  hit.rings.forEach((ring) => {
    ringLatLngs(hit.z, hit.x, hit.y, ring, hit.extent).forEach(([lat, lng], i) => {
      const p = m.latLngToContainerPoint([lat, lng]);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
  });
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(15,23,42,0.9)';
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
}

function ensureHover(m) {
  if (m._qhpkHover) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'qhpk-hover';
  canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:650;';
  m.getContainer().appendChild(canvas);
  m._qhpkHover = canvas;
  m.on('move', () => { if (m._qhpkHit) paintHover(m); });
}

function gapTip(m, hit, latlng) {
  if (!m._qhpkTip) m._qhpkTip = L.tooltip({ direction: 'top', opacity: 0.95 });
  const tip = m._qhpkTip;
  if (showStampGaps() && hit && String(hit.props.g) === '1') {
    tip.setLatLng(latlng).setContent('Lô chưa có thuộc tính tem — bấm để sửa');
    if (!m.hasLayer(tip)) tip.addTo(m);
    return;
  }
  if (m.hasLayer(tip)) tip.remove();
}

function hitOnMap(m, ev, minZoom = QHPK_TILE_DETAIL_Z) {
  const bag = layers.get(m);
  if (!bag || !bag.size || m.getZoom() < minZoom) return null;
  const ll = m.mouseEventToLatLng(ev);
  const z = Math.max(minZoom, Math.min(QHPK_TILE_MAX_Z, Math.floor(m.getZoom())));
  const projected = m.project(ll, z);
  const size = 256;
  const x = Math.floor(projected.x / size);
  const y = Math.floor(projected.y / size);
  const scale = m.getZoomScale(m.getZoom(), z);
  const css = size * scale;
  const rect = m.latLngToContainerPoint(ll);
  const tileOrigin = m.latLngToContainerPoint(m.unproject([x * size, y * size], z));
  const ox = rect.x - tileOrigin.x;
  const oy = rect.y - tileOrigin.y;
  const schemes = [...bag.values()].map(layer => layer.options.scheme)
    .sort((a, b) => schemeAreaOf(b) - schemeAreaOf(a));
  let best = null;
  let bestRank = -1;
  let bestArea = Infinity;
  schemes.forEach((scheme, order) => {
    const feats = tileSync.get(scheme.slug)?.get(`${z}/${x}/${y}`);
    if (!feats || !feats.length) return;
    const hit = hitAt(feats, { z, x, y, f: 1, ox: 0, oy: 0 }, css, css, ox, oy);
    if (!hit) return;
    const rank = lotRank(hit);
    const area = bboxArea(hit);
    const better = !best
      || rank > bestRank
      || (rank === bestRank && area < bestArea)
      || (rank === bestRank && area === bestArea && order >= best.order);
    if (!better) return;
    best = { ...hit, z, x, y, scheme, latlng: ll, order };
    bestRank = rank;
    bestArea = area;
  });
  return best;
}

function bindPointer(m) {
  if (!m || m._qhpkPtr) return;
  m._qhpkPtr = true;
  ensureHover(m);
  const el = m.getContainer();
  let hoverRaf = 0;
  let lastEv = null;
  el.addEventListener('mousemove', (ev) => {
    lastEv = ev;
    if (hoverRaf) return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0;
      const e = lastEv;
      if (!e) return;
      if (aboveTiles(e)) {
        m._qhpkHit = null;
        el.style.cursor = '';
        paintHover(m);
        gapTip(m, null);
        schemeTip(m, null);
        return;
      }
      const line = lineAt(m, e);
      if (line) {
        m._qhpkHit = null;
        el.style.cursor = 'pointer';
        paintHover(m);
        gapTip(m, null);
        schemeTip(m, line, m.mouseEventToLatLng(e));
        return;
      }
      schemeTip(m, null);
      if (m.getZoom() < QHPK_TILE_DETAIL_Z) {
        m._qhpkHit = null;
        paintHover(m);
        gapTip(m, null);
        el.style.cursor = hitOnMap(m, e, QHPK_TILE_MIN_Z) ? 'zoom-in' : '';
        return;
      }
      const hit = hitOnMap(m, e);
      m._qhpkHit = hit;
      el.style.cursor = hit ? 'pointer' : '';
      paintHover(m);
      gapTip(m, hit, hit && hit.latlng);
    });
  }, true);
  el.addEventListener('mouseout', (ev) => {
    if (el.contains(ev.relatedTarget)) return;
    m._qhpkHit = null;
    el.style.cursor = '';
    paintHover(m);
    gapTip(m, null);
    schemeTip(m, null);
  }, true);
  el.addEventListener('click', (ev) => {
    if (clickBusy || aboveTiles(ev)) return;
    const line = lineAt(m, ev);
    if (line) {
      ev.stopPropagation();
      ev.preventDefault();
      if (boundaryOpen) boundaryOpen(line);
      return;
    }
    if (m.getZoom() < QHPK_TILE_DETAIL_Z) {
      const low = hitOnMap(m, ev, QHPK_TILE_MIN_Z);
      if (!low) return;
      ev.stopPropagation();
      ev.preventDefault();
      m.setView(low.latlng, QHPK_TILE_DETAIL_Z, { animate: true });
      return;
    }
    const hit = hitOnMap(m, ev);
    if (!hit) return;
    ev.stopPropagation();
    ev.preventDefault();
    clickBusy = true;
    m._qhpkHit = hit;
    paintHover(m);
    ensureCachedLot(hit.scheme.name, hit.props.i).then((lot) => {
      if (lot) openProjectLotAt(lot, m, leafletClick(m, ev));
    }).finally(() => { clickBusy = false; });
  }, true);
  m.on('moveend zoomend', () => refreshQhpkTiles());
}

function ensurePane(m) {
  let pane = m.getPane(PANE);
  if (!pane) pane = m.createPane(PANE);
  pane.style.zIndex = PANE_Z;
  pane.style.pointerEvents = 'none';
  return pane;
}

function boxHits(b, bounds) {
  if (!b || b.length < 4 || !bounds) return true;
  return b[0] <= bounds.getEast() && b[2] >= bounds.getWest() && b[1] <= bounds.getNorth() && b[3] >= bounds.getSouth();
}

/** In vector: dựng tạm polygon từ file gốc cho đồ án tile đang thấy. Gỡ layer trả về sau khi chụp. */
export async function attachQhpkPrintLots(m) {
  if (!m || !qhpkTilesOn() || m.getZoom() < QHPK_TILE_DETAIL_Z) return null;
  let bounds = null;
  try { bounds = m.getBounds(); } catch { bounds = null; }
  const schemes = QHPK_TILE_SCHEMES.filter(s => projectLotsDrawn(s.name) && boxHits(s.bbox, bounds));
  if (!schemes.length) return null;
  const group = L.featureGroup();
  const detailed = tt16Detailed(m.getZoom());
  const gaps = showStampGaps();
  for (const scheme of schemes) {
    const parcels = await parcelsOfScheme(scheme.name);
    parcels.forEach((p) => {
      const g = p && p.geometry;
      if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) return;
      const style = landParcelStyle(String(p.layer || ''), {
        detailed,
        phase: p.phase === 'HT' ? 'HT' : 'QH',
        name: String(p.name || '')
      });
      group.addLayer(L.geoJSON(g, { interactive: false, style: () => style }));
      if (!gaps || p.phase === 'HT' || p.kind === 'INFRA') return;
      if (!lotMissingStampAttrs(p) || landPatternKey(p.layer, p.name || '') === 'GT') return;
      try {
        const c = turf.centroid(g).geometry.coordinates;
        group.addLayer(L.circleMarker([c[1], c[0]], {
          radius: 5, color: '#fff', weight: 1.5, fillColor: '#ef4444', fillOpacity: 0.95, interactive: false
        }));
      } catch { /* lô không có tâm */ }
    });
  }
  if (!group.getLayers().length) return null;
  group.addTo(m);
  return group;
}

function syncMap(m, schemes) {
  if (!m) return;
  bindPointer(m);
  const want = new Map((schemes || []).filter(s => s && s.slug).map(s => [s.slug, s]));
  let bag = layers.get(m);
  if (!bag) {
    bag = new Map();
    layers.set(m, bag);
  }
  for (const [slug, layer] of [...bag]) {
    if (want.has(slug)) continue;
    layer.remove();
    bag.delete(slug);
  }
  if (!want.size) return;
  ensurePane(m);
  const pending = [];
  for (const scheme of want.values()) {
    if (!bag.has(scheme.slug)) pending.push(scheme);
  }
  pending.sort((a, b) => schemeAreaOf(b) - schemeAreaOf(a));
  const gen = (m._qhpkSync || 0) + 1;
  m._qhpkSync = gen;
  const addOne = () => {
    if (m._qhpkSync !== gen) return false;
    const scheme = pending.shift();
    if (!scheme) return false;
    if (bag.has(scheme.slug)) return pending.length > 0;
    const b = scheme.bbox;
    // Nới nửa ô zoom 12 để lô sát mép không bị cắt khi ô kề chưa có.
    const pad = 360 / 2 ** 12 / 2;
    const layer = new QhpkGrid({
      scheme,
      pane: PANE,
      minZoom: QHPK_TILE_MIN_Z,
      maxZoom: MAP_MAX_ZOOM,
      updateWhenZooming: false,
      keepBuffer: 1,
      bounds: b && b.length >= 4
        ? L.latLngBounds([b[1] - pad, b[0] - pad], [b[3] + pad, b[2] + pad])
        : undefined
    });
    layer.addTo(m);
    bag.set(scheme.slug, layer);
    return pending.length > 0;
  };
  if (pending.length) enqueue(addOne);
}

function restyle() {
  [map, planMap].forEach((m) => {
    const bag = m && layers.get(m);
    if (!bag) return;
    for (const layer of bag.values()) layer.redraw();
  });
}

export function initQhpkTileLayer() {
  document.addEventListener(QHPK_TILE_EVENT, (e) => syncMap(e.detail?.map, e.detail?.schemes));
  window.addEventListener(LOT_OPACITY_EVENT, restyle);
  window.addEventListener(BASEMAP_EVENT, restyle);
  window.addEventListener(PRINT_TT16_DETAIL_EVENT, restyle);
  document.addEventListener('qh-admin-changed', restyle);
}
