// Vẽ lô QHPK khu A An Vân Dương từ PMTiles trên Leaflet (cùng kiểu cadastreLayer).
// Màu / hatch vẫn landParcelStyle. Bấm lô lấy hình và thuộc tính đầy đủ từ file gốc theo id.
// Pane z 439: dưới projectLotPane (440) để lô đồ án khác vẫn nhận chuột; trên hatch 430.
import { map, openProjectLotAt } from './mapEngine.js';
import { planMap } from './planMap.js';
import { ensureCachedLot } from './projectFiles.js';
import { landParcelStyle, landPatternKey, isTransportLand, tt16Detailed, LOT_OPACITY_EVENT, PRINT_TT16_DETAIL_EVENT } from './tt16Symbols.js';
import { BASEMAP_EVENT, MAP_MAX_ZOOM } from './basemap.js';
import { SHELL_V } from './gbaVersion.js';
import {
  QHPK_TILE_LAYER, QHPK_TILE_MIN_Z, QHPK_TILE_MAX_Z,
  QHPK_TILE_EVENT, markQhpkScheme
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
    return out;
  });
  p.catch(() => bag.delete(key));
  bag.set(key, p);
  while (bag.size > TILE_CACHE) bag.delete(bag.keys().next().value);
  return p;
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

function drawFeats(canvas, feats, src, size, dpr, detailed) {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  const ext0 = (feats[0] && feats[0].extent) || 4096;
  const view = {
    minx: (src.ox * ext0) / src.f,
    miny: (src.oy * ext0) / src.f,
    maxx: ((src.ox + 1) * ext0) / src.f,
    maxy: ((src.oy + 1) * ext0) / src.f
  };
  ordered(feats).forEach((ft) => {
    const b = ft.bbox;
    if (b[2] < view.minx || b[0] > view.maxx || b[3] < view.miny || b[1] > view.maxy) return;
    const ext = ft.extent || 4096;
    const style = styleOf(ft, detailed);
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
    if (style.stroke !== false && style.weight) {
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
  });
}

function insideRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i) {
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
      // Nhường một nhịp để kéo/bấm không bị kẹt khi nhiều ô vẽ cùng lúc.
      setTimeout(() => {
        try {
          const detailed = tt16Detailed(m?.getZoom?.() ?? coords.z);
          if (feats.length) {
            drawFeats(canvas, feats, src, size, dpr, detailed);
            canvas.style.pointerEvents = 'auto';
            markQhpkScheme(scheme.slug);
          }
          done(null, canvas);
        } catch (err) {
          done(err, canvas);
        }
      }, 0);
    }).catch((err) => done(err, canvas));
    canvas.addEventListener('mousemove', (ev) => {
      loadTile(scheme.slug, src.z, src.x, src.y).then((feats) => {
        const rect = canvas.getBoundingClientRect();
        const hit = feats.length ? hitAt(feats, src, rect.width, rect.height, ev.clientX - rect.left, ev.clientY - rect.top) : null;
        canvas.style.cursor = hit ? 'pointer' : '';
      }).catch(() => {});
    });
    canvas.addEventListener('mouseout', () => { canvas.style.cursor = ''; });
    canvas.addEventListener('click', (ev) => {
      if (clickBusy) return;
      clickBusy = true;
      loadTile(scheme.slug, src.z, src.x, src.y).then(async (feats) => {
        try {
          const rect = canvas.getBoundingClientRect();
          const hit = feats.length ? hitAt(feats, src, rect.width, rect.height, ev.clientX - rect.left, ev.clientY - rect.top) : null;
          if (!hit) return;
          ev.stopPropagation();
          const lot = await ensureCachedLot(scheme.name, hit.props.i);
          if (!lot || !m) return;
          openProjectLotAt(lot, m, leafletClick(m, ev));
        } finally {
          clickBusy = false;
        }
      }).catch(() => { clickBusy = false; });
    });
    return canvas;
  }
});

function ensurePane(m) {
  let pane = m.getPane(PANE);
  if (!pane) pane = m.createPane(PANE);
  pane.style.zIndex = PANE_Z;
  pane.style.pointerEvents = 'none';
  return pane;
}

function syncMap(m, schemes) {
  if (!m) return;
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
  for (const scheme of want.values()) {
    if (bag.has(scheme.slug)) continue;
    const layer = new QhpkGrid({
      scheme,
      pane: PANE,
      minZoom: QHPK_TILE_MIN_Z,
      maxZoom: MAP_MAX_ZOOM,
      updateWhenZooming: false,
      keepBuffer: 2
    });
    layer.addTo(m);
    bag.set(scheme.slug, layer);
  }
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
}
