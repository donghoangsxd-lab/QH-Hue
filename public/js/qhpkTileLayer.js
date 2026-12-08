// Vẽ lô QHPK từ PMTiles trên Leaflet. Màu / hatch vẫn landParcelStyle.
// Canvas không bắt chuột: chỗ trống xuyên xuống lớp dưới. Bấm trúng lô từ zoom 13 thì chặn và mở popup từ file gốc.
// Zoom 10–12 chỉ tô màu phẳng (không hoa văn, không rê, không popup). Bấm vùng màu thì phóng tới zoom 13.
// Pane z 439, dưới projectLotPane (440).
import { map, openProjectLotAt, refreshQhpkTiles } from './mapEngine.js';
import { isMapDragClick } from './mapGesture.js';
import { planMap } from './planMap.js';
import { cachedLot, ensureCachedLot, parcelsOfScheme, projectLotsDrawn } from './projectFiles.js';
import { state } from './state.js';
import { lotMissingStampAttrs } from './landStamp.js';
import { landParcelStyle, landPatternKey, landPatternKeyForScheme, isTransportLand, tt16Detailed, tt16SymbolStyle, TT16_STYLES, LOT_OPACITY_EVENT, TRAFFIC_WASH_EVENT, PRINT_TT16_DETAIL_EVENT, getLotOpacity, LOT_FILL_FULL, lotFrameWeight } from './tt16Symbols.js';
// LOT_FILL_FULL: nền trong pattern cũ; nay nền đặc + CSS opacity slider trên .qhpk-tile-fill.
import { trafficWashOn, washFillOpacity } from './trafficWash.js';
import { BASEMAP_EVENT, MAP_MAX_ZOOM } from './basemap.js';
import { dataAssetVersion } from './dataManifest.js';
import {
  QHPK_TILE_SCHEMES, QHC_TILE_SCHEMES, QHCT_TILE_SCHEMES, QHPK_TILE_LAYER, QHPK_TILE_MIN_Z, QHPK_TILE_DETAIL_Z, QHPK_TILE_MAX_Z,
  QHPK_TILE_EVENT, markQhpkScheme, qhpkTilesOn, tileRootOf
} from './qhpkTiles.js';
import { qhcLandStageOn } from './qhc2045.js';
import { realRuns, tileBuffer } from './qhpkTileOutline.js';
import {
  coarsePointer, clearOverlapPin, hiddenAt, loadQhpkOverlaps,
  onOverlapReveal, overlapSchemeSlugs
} from './qhpkOverlapIndex.js';
import {
  TOGGLE_REPAINT_MS,
  createToggleRepaintScheduler,
  diffSchemeSlugs,
  shouldRepaintForSchemeChange
} from './qhpkToggleRepaint.js';

const LIBS = {
  pmtiles: 'https://cdn.jsdelivr.net/npm/pmtiles@4.5.0/+esm',
  vectorTile: 'https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@2.0.5/+esm',
  pbf: 'https://cdn.jsdelivr.net/npm/pbf@4.0.1/+esm'
};
const PANE = 'qhpkTilePane';
const PANE_Z = '439';
const TILE_CACHE = 48;
const TILE_CACHE_ALL = 240;
/** Trần bộ nhớ ước lượng cho feature đã decode (plan+z/x/y); đuổi theo byte, không chỉ theo số ô. */
const TILE_CACHE_BYTES = 64 * 1024 * 1024;
const TILE_SLOTS = 6;
const DRAW_SLICE = 40;
const COMPOSITE = '*';
const SLOT_TIMEOUT_MS = 20000;
/** Archive PMTiles ngoài khung giữ gần đây (LRU) để pan/zoom không tải lại ~chục MB. */
const ARCHIVE_LRU = 16;
/** Ô đệm quanh viewport — pan ngắn không phải tạo lại mép. */
const TILE_KEEP_BUFFER = 2;

const layers = new WeakMap();
const tileCaches = new Map();
const liveByMap = new WeakMap();
const cacheIndex = [];
let cacheBytes = 0;
let slotActive = 0;
const slotWait = [];
const readies = new Map();
const archiveAt = new Map();
let libsP = null;
let clickBusy = false;
let tileCacheHits = 0;
let tileCacheMisses = 0;

/** Layer composite đang gắn map (soak / pan-stable). Không phụ thuộc đối số map — tránh lệch instance khi dynamic import. */
export function liveQhpkLayer(m) {
  if (m) {
    const hit = layers.get(m)?.get(COMPOSITE);
    if (hit) return hit;
  }
  for (const host of [map, planMap]) {
    const hit = host && layers.get(host)?.get(COMPOSITE);
    if (hit) return hit;
  }
  return null;
}

/** Số liệu cho soak test / gỡ lỗi: ô đã tô, hàng đợi slot, cache, đồ án/ô. */
export function qhpkTileStats() {
  let painted = 0;
  let ink = 0;
  let liveTiles = 0;
  let schemesActive = 0;
  let schemesPerTileSum = 0;
  let featsPerTileSum = 0;
  let tilesWithFeats = 0;
  [map, planMap].forEach((m) => {
    const layer = m && layers.get(m)?.get(COMPOSITE);
    if (!layer) return;
    schemesActive = Math.max(schemesActive, (layer.options.schemes || []).length);
    const tiles = layer._tiles;
    if (!tiles) return;
    Object.values(tiles).forEach((rec) => {
      const el = rec && rec.el;
      if (!el) return;
      liveTiles += 1;
      if (el.dataset && el.dataset.qhPainted === '1') painted += 1;
      if (el.dataset && el.dataset.qhInk === '1') ink += 1;
      const groups = el._qhpkGroups;
      if (Array.isArray(groups)) {
        schemesPerTileSum += groups.filter((g) => g && g.feats && g.feats.length).length;
        tilesWithFeats += 1;
      }
      const feats = el._qhpkFeats;
      if (Array.isArray(feats)) featsPerTileSum += feats.length;
    });
  });
  return {
    slotActive,
    slotWait: slotWait.length,
    jobs: jobs.length,
    cacheEntries: cacheIndex.length,
    cacheBags: tileCaches.size,
    cacheCap: TILE_CACHE_ALL,
    cacheBytes,
    cacheByteCap: TILE_CACHE_BYTES,
    bagCap: TILE_CACHE,
    slotCap: TILE_SLOTS,
    liveTiles,
    painted,
    ink,
    schemesActive,
    schemesPerTile: tilesWithFeats ? Number((schemesPerTileSum / tilesWithFeats).toFixed(2)) : 0,
    featsPerTile: liveTiles ? Number((featsPerTileSum / liveTiles).toFixed(1)) : 0,
    readies: readies.size,
    archiveLru: ARCHIVE_LRU,
    tileCacheHits,
    tileCacheMisses
  };
}

/** Đặt lại bộ đếm cache ô (probe/test pan ổn định). */
export function resetTileFetchStats() {
  tileCacheHits = 0;
  tileCacheMisses = 0;
  gridFullRedraws = 0;
}

function archiveUrl(scheme) {
  const slug = scheme && scheme.slug ? scheme.slug : scheme;
  const root = tileRootOf(scheme && scheme.slug ? scheme : null);
  const u = new URL(`data/${root}/${slug}.pmtiles`, document.baseURI);
  u.searchParams.set('v', dataAssetVersion(u.pathname));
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

function withSlot(fn) {
  return new Promise((resolve, reject) => {
    const run = () => {
      slotActive += 1;
      let done = false;
      const free = () => {
        slotActive = Math.max(0, slotActive - 1);
        const next = slotWait.shift();
        if (next) next();
      };
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        free();
        reject(new Error('PMTiles slot timeout'));
      }, SLOT_TIMEOUT_MS);
      Promise.resolve().then(fn).then(
        (v) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          free();
          resolve(v);
        },
        (e) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          free();
          reject(e);
        }
      );
    };
    if (slotActive < TILE_SLOTS) run();
    else slotWait.push(run);
  });
}

function forgetBag(bag) {
  for (let i = cacheIndex.length - 1; i >= 0; i -= 1) {
    if (cacheIndex[i].bag === bag) {
      cacheBytes = Math.max(0, cacheBytes - (cacheIndex[i].bytes || 0));
      cacheIndex.splice(i, 1);
    }
  }
}

function dropBag(key) {
  const bag = tileCaches.get(key);
  if (!bag) return;
  tileCaches.delete(key);
  forgetBag(bag);
}

function featsByteSize(feats) {
  if (!Array.isArray(feats) || !feats.length) return 64;
  let n = 0;
  for (let i = 0; i < feats.length; i += 1) {
    const ft = feats[i];
    n += 64;
    const rings = ft && ft.rings;
    if (!rings) continue;
    for (let r = 0; r < rings.length; r += 1) {
      n += (rings[r]?.length || 0) * 16;
    }
  }
  return n;
}

function dropSettledCache(pred) {
  const idx = cacheIndex.findIndex((it) => {
    const cur = it.bag.get(it.key);
    if (cur && !cur._qhSettled) return false;
    return pred(it);
  });
  if (idx < 0) return false;
  const old = cacheIndex[idx];
  cacheIndex.splice(idx, 1);
  cacheBytes = Math.max(0, cacheBytes - (old.bytes || 0));
  const cur = old.bag.get(old.key);
  if (!cur || cur._qhSettled) old.bag.delete(old.key);
  return true;
}

function cacheOverCap() {
  return cacheIndex.length > TILE_CACHE_ALL || cacheBytes > TILE_CACHE_BYTES;
}

/** Sau pan/thrash nhiều ô unsettled có thể đẩy cacheIndex quá trần; gọi khi slot đã rảnh. */
function pruneSettledCache() {
  while (cacheOverCap() && dropSettledCache(() => true)) { /* ô đã xong / quá byte */ }
}

function touchCache(bag, key, byteSize) {
  let prevBytes = 0;
  for (let i = cacheIndex.length - 1; i >= 0; i -= 1) {
    if (cacheIndex[i].bag === bag && cacheIndex[i].key === key) {
      prevBytes = cacheIndex[i].bytes || 0;
      cacheIndex.splice(i, 1);
      break;
    }
  }
  const bytes = byteSize != null ? byteSize : prevBytes;
  cacheBytes = Math.max(0, cacheBytes - prevBytes) + (bytes || 0);
  cacheIndex.push({ bag, key, bytes: bytes || 0 });
  while (cacheOverCap() && dropSettledCache(() => true)) { /* ô đã xong / quá byte */ }
  while (bag.size > TILE_CACHE && dropSettledCache((it) => it.bag === bag)) { /* trong một file */ }
}

function latOfTileY(y, n) {
  const merc = Math.PI * (1 - (2 * y) / n);
  return (180 / Math.PI) * Math.atan(Math.sinh(merc));
}

function tileHitsScheme(z, x, y, scheme) {
  const b = scheme && scheme.bbox;
  if (!b || b.length < 4) return true;
  const n = 2 ** z;
  const pad = 360 / n / 64;
  const west = (x / n) * 360 - 180;
  const east = ((x + 1) / n) * 360 - 180;
  const north = latOfTileY(y, n);
  const south = latOfTileY(y + 1, n);
  return b[0] - pad <= east && b[2] + pad >= west && b[1] - pad <= north && b[3] + pad >= south;
}

function loadGroups(schemes, z, x, y, signal) {
  const list = (schemes || []).filter((s) => tileHitsScheme(z, x, y, s));
  if (!list.length) return Promise.resolve([]);
  return Promise.all(list.map((scheme) => loadTile(scheme, z, x, y, signal).then(
    (feats) => ({ scheme, feats: feats || [] }),
    (err) => {
      if (err && (err.name === 'AbortError' || signal?.aborted)) throw err;
      return { scheme, feats: [] };
    }
  )));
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
// signal: hủy Range khi ô/zoom đã cũ — không để fetch treo chiếm slot.
function byteSource(url) {
  let whole = null;
  let decided = null;
  return {
    getKey() { return url; },
    getBytes(offset, length, signal) {
      if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
      if (whole) return Promise.resolve({ data: whole.slice(offset, offset + length) });
      if (!decided) {
        decided = fetch(url, { headers: { Range: `bytes=0-16383` }, signal }).then(async (res) => {
          if (!res.ok) throw new Error(`PMTiles HTTP ${res.status}`);
          const declared = Number(res.headers.get('Content-Length') || 0);
          if (res.status === 206 || (declared > 0 && declared <= 16384)) return 'range';
          whole = await res.arrayBuffer();
          return 'buffer';
        }).catch((err) => { decided = null; throw err; });
      }
      return decided.then(async (kind) => {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        if (kind === 'buffer') return { data: whole.slice(offset, offset + length) };
        const res = await fetch(url, {
          headers: { Range: `bytes=${offset}-${offset + length - 1}` },
          signal
        });
        if (!res.ok && res.status !== 206) throw new Error(`PMTiles HTTP ${res.status}`);
        return { data: await res.arrayBuffer() };
      });
    }
  };
}

function readyKey(scheme) {
  const slug = scheme && scheme.slug ? scheme.slug : scheme;
  return `${tileRootOf(scheme && scheme.slug ? scheme : null)}/${slug}`;
}

function touchArchive(key) {
  archiveAt.set(key, Date.now());
}

function ensureReady(scheme) {
  const key = readyKey(scheme);
  let ready = readies.get(key);
  if (!ready) {
    ready = loadLibs().then((libs) => ({
      ...libs,
      archive: new libs.PMTiles(byteSource(archiveUrl(scheme)))
    }));
    ready.catch((err) => {
      console.warn(`Không mở được PMTiles ${key}:`, err);
      readies.delete(key);
      archiveAt.delete(key);
    });
    readies.set(key, ready);
  }
  touchArchive(key);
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

function raceAbort(p, signal) {
  if (!signal) return p;
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    p.then(
      (v) => { signal.removeEventListener('abort', onAbort); resolve(v); },
      (e) => { signal.removeEventListener('abort', onAbort); reject(e); }
    );
  });
}

function loadTile(scheme, z, x, y, signal) {
  const bag = cacheOf(readyKey(scheme));
  const key = `${z}/${x}/${y}`;
  let p = bag.get(key);
  if (p) {
    tileCacheHits += 1;
    touchCache(bag, key, p._qhBytes);
    return raceAbort(p, signal);
  }
  tileCacheMisses += 1;
  // Fetch dùng chung (không gắn AbortSignal vào Range): ô khác cùng z/x/y vẫn nhận cache.
  // Caller hủy bằng raceAbort — createTile abandon / bỏ job vẽ.
  p = withSlot(() => ensureReady(scheme).then(async ({ archive, VectorTile, Pbf }) => {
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
  }));
  p._qhSettled = false;
  p._qhBytes = 0;
  p.then((feats) => {
    p._qhSettled = true;
    p._qhBytes = featsByteSize(feats);
    if (bag.get(key) === p) touchCache(bag, key, p._qhBytes);
  }, () => { p._qhSettled = true; });
  p.catch(() => { if (bag.get(key) === p) bag.delete(key); });
  bag.set(key, p);
  touchCache(bag, key, 0);
  return raceAbort(p, signal);
}

function lotRank(ft) {
  const p = ft.props || {};
  const name = String(p.n || '');
  const layer = String(p.l || '');
  const key = landPatternKeyForScheme(p.s, layer, name);
  if (p.k === 'I') return 2;
  if (key === 'GT' || isTransportLand(key, layer, name)) return 0;
  return 1;
}

function bboxArea(ft) {
  const b = ft.bbox;
  return Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
}

function stageRank(ft) {
  const stage = stageOf(ft);
  return stage ? Number(stage[1]) : 1;
}

function ordered(feats) {
  // Giai đoạn thấp vẽ trước → S2 đè S1/S0 (tô đặc trên offscreen, không cộng alpha).
  return feats.slice().sort((a, b) => lotRank(a) - lotRank(b) || stageRank(a) - stageRank(b) || bboxArea(b) - bboxArea(a));
}

function stageOf(ft) {
  return /^S([012])$/.exec(String(ft && ft.props && ft.props.ph || ''));
}

export function lotTileVisible(ft) {
  const stage = stageOf(ft);
  if (!stage) return true;
  return qhcLandStageOn(Number(stage[1]));
}

function styleOf(ft, detailed) {
  const p = ft.props || {};
  const stage = stageOf(ft);
  const layerName = String(p.l || '');
  const lotName = String(p.n || '');
  const tone = p.c != null && String(p.c).trim() ? String(p.c).trim() : '';
  const hexTone = tone && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(tone) ? tone : '';
  // Ưu tiên khóa TT16 sẵn; không khớp thì landPatternKey; vẫn truyền hex c để ô không ký hiệu (dự trữ/CNC) không xám.
  const slug = String(p.s || '');
  const known = (layerName && TT16_STYLES[layerName] ? layerName : '')
    || landPatternKeyForScheme(slug, layerName, lotName);
  if (stage) {
    if (!qhcLandStageOn(Number(stage[1]))) return null;
    const layer = ['HT', 'QHDD', 'QHDH'][Number(stage[1])];
    return tt16SymbolStyle(known || null, hexTone || null, layer, {
      scenario: 'QH', detailed, name: lotName
    });
  }
  if (known && TT16_STYLES[known]) {
    // Rú Chá: khóa scheme đã map CX-HC trồng ngập mặn → 1-CV; các đồ án khác giữ layer gốc.
    if (known === '1-CV' && landPatternKey(layerName, lotName) === 'CX-HC') {
      return landParcelStyle('1-CV', { detailed, phase: p.ph === 'HT' ? 'HT' : 'QH', name: lotName });
    }
    // Truyền tên lớp GIS gốc (không chỉ khóa TT16) để khóa GT/mặt nước và isTransportLand đọc đúng.
    return landParcelStyle(layerName || known, { detailed, phase: p.ph === 'HT' ? 'HT' : 'QH', name: lotName });
  }
  if (hexTone) {
    return tt16SymbolStyle(null, hexTone, layerName, {
      scenario: p.ph === 'HT' ? 'HT' : 'QH', detailed, name: lotName
    });
  }
  return landParcelStyle(layerName, {
    detailed,
    phase: p.ph === 'HT' ? 'HT' : 'QH',
    name: lotName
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
    if (!lotTileVisible(ft)) continue;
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

/** Bỏ job vẽ cũ khi đổi zoom/view — tránh hàng đợi tô ô đã abandon. */
function flushDrawJobs() {
  jobs.length = 0;
  scheduled = false;
}

function runJobs() {
  const t0 = performance.now();
  let spins = jobs.length;
  while (jobs.length && spins > 0 && performance.now() - t0 < FRAME_BUDGET_MS) {
    spins -= 1;
    const job = jobs.shift();
    let more = false;
    try { more = job() === true; }
    catch { more = false; }
    if (more) jobs.push(job);
  }
  if (jobs.length) requestAnimationFrame(runJobs);
  else scheduled = false;
}

function fillPaintAlpha(style) {
  if (trafficWashOn()) return washFillOpacity(LOT_FILL_FULL);
  // Nền đặc: alpha LOT_FILL_FULL trên canvas; slider = CSS opacity .qhpk-tile-fill.
  if (style && style.fillOpacity != null && Number.isFinite(style.fillOpacity)) {
    // GeoJSON đã nhân slider vào fillOpacity — canvas tile tự nhân qua CSS.
    return LOT_FILL_FULL;
  }
  return LOT_FILL_FULL;
}

function traceRings(ctx, ft, src, size) {
  const ext = ft.extent || 4096;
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
}

function drawOne(fillCtx, hatchCtx, strokeCtx, ft, src, size, detailed, gaps, flat, mapZ, opaqueFill = false) {
  const ext0 = (ft.extent) || 4096;
  const view = {
    minx: (src.ox * ext0) / src.f,
    miny: (src.oy * ext0) / src.f,
    maxx: ((src.ox + 1) * ext0) / src.f,
    maxy: ((src.oy + 1) * ext0) / src.f
  };
  const b = ft.bbox;
  if (b[2] < view.minx || b[0] > view.maxx || b[3] < view.miny || b[1] > view.maxy) return;
  if (!lotTileVisible(ft)) return;
  const ext = ft.extent || 4096;
  const style = styleOf(ft, detailed && !flat);
  if (!style) return;
  if (fillCtx && style.fill !== false) {
    fillCtx.beginPath();
    traceRings(fillCtx, ft, src, size);
    // Nền màu đặc (không pattern). opaqueFill: buffer S0+S1.
    const fillStyle = typeof style.fillColor === 'string'
      ? style.fillColor
      : (style.color || '#94a3b8');
    fillCtx.globalAlpha = opaqueFill ? 1 : fillPaintAlpha(style);
    fillCtx.fillStyle = fillStyle;
    fillCtx.fill('evenodd');
    fillCtx.globalAlpha = 1;
  }
  // Pass hoa văn: canvas riêng, không chịu CSS opacity slider.
  if (hatchCtx && !flat && style.hatchPattern) {
    hatchCtx.beginPath();
    traceRings(hatchCtx, ft, src, size);
    hatchCtx.globalAlpha = Number.isFinite(style.hatchOpacity) && style.hatchOpacity > 0
      ? style.hatchOpacity
      : 1;
    hatchCtx.fillStyle = style.hatchPattern;
    hatchCtx.fill('evenodd');
    hatchCtx.globalAlpha = 1;
  }
  const weight = lotFrameWeight(mapZ, style.weight);
  if (!flat && strokeCtx && style.stroke !== false && weight) {
    // Cạnh cắt buffer nằm ngoài ô nhìn thấy. Chỉ kẻ cạnh thật để không thành đường mép tile.
    strokeCtx.beginPath();
    const buffer = tileBuffer(src.z);
    ft.rings.forEach((ring) => {
      realRuns(ring, ext, buffer).forEach((run) => {
        run.pts.forEach(([x, y], i) => {
          const cx = ((x / ext) * src.f - src.ox) * size;
          const cy = ((y / ext) * src.f - src.oy) * size;
          if (i === 0) strokeCtx.moveTo(cx, cy);
          else strokeCtx.lineTo(cx, cy);
        });
        if (run.closed) strokeCtx.closePath();
      });
    });
    strokeCtx.globalAlpha = Number.isFinite(style.opacity) ? style.opacity : 1;
    strokeCtx.strokeStyle = style.color || '#334155';
    strokeCtx.lineWidth = weight;
    strokeCtx.lineJoin = style.lineJoin || 'miter';
    strokeCtx.lineCap = style.lineCap || 'butt';
    strokeCtx.setLineDash(style.dashArray ? String(style.dashArray).split(/[ ,]+/).map(Number).filter(n => n >= 0) : []);
    strokeCtx.stroke();
    strokeCtx.globalAlpha = 1;
    strokeCtx.setLineDash([]);
  }
  if (!strokeCtx || !gaps || String(ft.props.g) !== '1' || !ft.rings[0]?.length) return;
  const ring = ft.rings[0];
  let sx = 0;
  let sy = 0;
  ring.forEach(([x, y]) => { sx += x; sy += y; });
  sx /= ring.length;
  sy /= ring.length;
  const cx = ((sx / ext) * src.f - src.ox) * size;
  const cy = ((sy / ext) * src.f - src.oy) * size;
  strokeCtx.beginPath();
  strokeCtx.arc(cx, cy, 5, 0, Math.PI * 2);
  strokeCtx.fillStyle = '#ef4444';
  strokeCtx.globalAlpha = 0.95;
  strokeCtx.fill();
  strokeCtx.lineWidth = 1.5;
  strokeCtx.strokeStyle = '#fff';
  strokeCtx.setLineDash([]);
  strokeCtx.stroke();
  strokeCtx.globalAlpha = 1;
}

function tileCanvas(size, dpr, className) {
  const canvas = document.createElement('canvas');
  if (className) canvas.className = className;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  canvas.style.cssText = `position:absolute;left:0;top:0;width:${size}px;height:${size}px;pointer-events:none;`;
  return canvas;
}

function ringCentroid(g) {
  const ring = g && g.type === 'Polygon' ? g.coordinates[0]
    : g && g.type === 'MultiPolygon' && g.coordinates[0] ? g.coordinates[0][0] : null;
  if (!ring || ring.length < 4) return null;
  const closed = ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
  const last = closed ? ring.length - 1 : ring.length;
  let x = 0;
  let y = 0;
  for (let i = 0; i < last; i += 1) { x += ring[i][0]; y += ring[i][1]; }
  return last ? [x / last, y / last] : null;
}

let overlapInPlace = 0;
let overlapHoverRepaints = 0;
let gridFullRedraws = 0;

/** Số lần tô lại vùng chồng tại chỗ (không _removeAllTiles / không fetch). */
export function overlapPaintStats() {
  return { inPlace: overlapInPlace, hoverRepaints: overlapHoverRepaints, fullRedraws: gridFullRedraws };
}

/** Tâm gần đúng của feature MVT (hệ ô src) → [lng, lat]. */
function featCenterLngLat(ft, src) {
  const b = ft && ft.bbox;
  if (!b || !src) return null;
  const ext = ft.extent || 4096;
  const px = (b[0] + b[2]) / 2;
  const py = (b[1] + b[3]) / 2;
  const n = 2 ** src.z;
  const lng = ((src.x + px / ext) / n) * 360 - 180;
  const merc = Math.PI * (1 - 2 * (src.y + py / ext) / n);
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(merc));
  return [lng, lat];
}

/**
 * Tô thẳng lên canvas ô. Không punch destination-out trên canvas chung.
 * Vùng chồng: ẩn feature khi midpoint nằm trong geom giao (hiddenAt) — đồ án thua
 * đã được cắt phần giao trong pipeline (qhpkSupersedeClip) nên phần ngoài ranh còn vẽ;
 * trước khi cắt, lô lớn bị ẩn cả polygon → trống phần còn hiệu lực.
 */
function paintSharedList(fillCtx, hatchCtx, strokeCtx, list, src, size, detailed, gaps, flat, mapZ, shouldAbort) {
  if (!fillCtx || !list.length) return false;
  let i = 0;
  const marked = new Set();
  const step = () => {
    if (shouldAbort && shouldAbort()) return false;
    let n = 0;
    while (i < list.length && n < DRAW_SLICE) {
      const row = list[i];
      const mid = featCenterLngLat(row.ft, src);
      const skip = mid && hiddenAt(row.slug, mid[0], mid[1]);
      if (!skip) {
        drawOne(fillCtx, hatchCtx, strokeCtx, row.ft, src, size, detailed, gaps, flat, mapZ);
      }
      if (row.slug && !marked.has(row.slug)) { marked.add(row.slug); markQhpkScheme(row.slug); }
      i += 1;
      n += 1;
    }
    return i < list.length;
  };
  return step;
}

function listFromKept(kept) {
  const list = [];
  (kept || []).forEach((g) => {
    const slug = g.scheme && g.scheme.slug;
    ordered(g.feats || []).forEach((ft) => list.push({ ft, slug }));
  });
  return list;
}

/** Vẽ kept lên canvas ô đã có — clear+draw trong cùng task (không await giữa chừng → không nháy trắng). */
function paintGroupsOntoTile(el, kept, src, size, dpr, detailed, gaps, flat, mapZ) {
  const fill = el.querySelector?.('.qhpk-tile-fill') || el.querySelector?.('canvas');
  if (!fill) return;
  const hatch = el.querySelector?.('.qhpk-tile-hatch') || null;
  const stroke = [...(el.querySelectorAll?.('canvas') || [])]
    .find((c) => c !== fill && c !== hatch) || null;
  const fillCtx = fill.getContext('2d');
  if (!fillCtx) return;
  const hatchCtx = hatch ? hatch.getContext('2d') : null;
  const strokeCtx = stroke ? stroke.getContext('2d') : null;
  const resetCtx = (ctx, node) => {
    if (!ctx || !node) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, node.width, node.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resetCtx(fillCtx, fill);
  resetCtx(hatchCtx, hatch);
  resetCtx(strokeCtx, stroke);
  if (src.dz > 0) {
    [fillCtx, hatchCtx, strokeCtx].forEach((ctx) => {
      if (!ctx) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, size, size);
      ctx.clip();
    });
  }
  const list = listFromKept(kept);
  el._qhpkGroups = kept;
  el._qhpkFeats = [];
  kept.forEach((g) => g.feats.forEach((ft) => el._qhpkFeats.push(ft)));
  if (list.length) {
    const step = paintSharedList(
      fillCtx, hatchCtx, strokeCtx, list, src, size, detailed, gaps, flat, mapZ, null
    );
    if (typeof step === 'function') {
      while (step()) { /* đồng bộ */ }
    }
    el.dataset.qhInk = '1';
  } else {
    delete el.dataset.qhInk;
  }
  if (src.dz > 0) {
    [fillCtx, hatchCtx, strokeCtx].forEach((ctx) => { if (ctx) ctx.restore(); });
  }
}

/** Tô lại ô đã có _qhpkGroups theo holesFor — không xóa tile / không fetch. */
function repaintOverlapLayers() {
  const want = overlapSchemeSlugs();
  if (!want.size) return;
  overlapInPlace += 1;
  [map, planMap].forEach((m) => {
    const layer = m && layers.get(m)?.get(COMPOSITE);
    if (!layer || !layer._tiles) return;
    const schemes = layer.options.schemes || [];
    if (!schemes.some((s) => want.has(s.slug))) return;
    const size = layer.getTileSize().x;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const mapZ = m?.getZoom?.() ?? layer._tileZoom ?? 0;
    const flat = mapZ < QHPK_TILE_DETAIL_Z;
    const detailed = !flat && tt16Detailed(mapZ);
    const gaps = !flat && showStampGaps();
    Object.values(layer._tiles).forEach((rec) => {
      const el = rec && rec.el;
      if (!el || !el._qhpkGroups || !el._qhpkSrc || el.dataset.qhPainted !== '1') return;
      paintGroupsOntoTile(el, el._qhpkGroups, el._qhpkSrc, size, dpr, detailed, gaps, flat, mapZ);
    });
  });
}

function schemeBySlug(slug) {
  const id = String(slug || '');
  if (!id) return null;
  return QHPK_TILE_SCHEMES.find((s) => s.slug === id)
    || QHC_TILE_SCHEMES.find((s) => s.slug === id)
    || QHCT_TILE_SCHEMES.find((s) => s.slug === id)
    || null;
}

/** Chữ ký đồ án đang bật (tick/focus), không lọc bbox — pan không đổi chữ ký này. */
function visibilitySig() {
  const keys = [];
  QHPK_TILE_SCHEMES.forEach((s) => {
    if (projectLotsDrawn(s.name)) keys.push(readyKey(s));
  });
  QHC_TILE_SCHEMES.forEach((s) => {
    if (s.center) return;
    if (projectLotsDrawn(s.name)) keys.push(readyKey(s));
  });
  QHCT_TILE_SCHEMES.forEach((s) => {
    if (projectLotsDrawn(s.name)) keys.push(readyKey(s));
  });
  try {
    if (document.getElementById('chk_qhc10')?.checked) {
      QHC_TILE_SCHEMES.forEach((s) => {
        if (s.center) keys.push(readyKey(s));
      });
    }
  } catch { /* không có document */ }
  keys.sort();
  return keys.join('\n');
}

function ensureToggleScheduler(layer) {
  if (layer._qhToggleSched) return layer._qhToggleSched;
  layer._qhToggleSched = createToggleRepaintScheduler({
    delay: TOGGLE_REPAINT_MS,
    repaint: (union) => {
      layer._qhRedrawTimer = 0;
      repaintTilesForSlugs(layer, union);
    }
  });
  return layer._qhToggleSched;
}

/**
 * Tô lại ô đang hiện giao bbox đồ án vừa tick/bỏ tick.
 * Bỏ tick: lọc _qhpkGroups sẵn có rồi vẽ đồng bộ — không đụng slot/PMTiles.
 * Tick thêm: chỉ loadGroups đồ án mới thiếu trên ô (cache hit thì không chiếm slot).
 */
function repaintTilesForSlugs(layer, slugs) {
  if (!layer || !layer._tiles || !slugs?.length) return;
  const affected = [...new Set(slugs)].map(schemeBySlug).filter(Boolean);
  if (!affected.length) return;
  const wantSchemes = layer.options.schemes || [];
  const wantKeys = new Set(wantSchemes.map((s) => readyKey(s)));
  const addedKeys = new Set(
    affected.filter((s) => wantKeys.has(readyKey(s))).map((s) => readyKey(s))
  );
  const size = layer.getTileSize().x;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const m = layer._map;
  const mapZ = m?.getZoom?.() ?? layer._tileZoom ?? 0;
  const flat = mapZ < QHPK_TILE_DETAIL_Z;
  const detailed = !flat && tt16Detailed(mapZ);
  const gaps = !flat && showStampGaps();
  Object.values(layer._tiles).forEach((rec) => {
    const el = rec && rec.el;
    if (!el || !el._qhpkSrc || el.dataset.qhPainted !== '1') return;
    const src = el._qhpkSrc;
    if (!affected.some((s) => tileHitsScheme(src.z, src.x, src.y, s))) return;
    const prev = el._qhpkGroups || [];
    const kept = prev.filter((g) => g.scheme && wantKeys.has(readyKey(g.scheme)));
    const have = new Set(kept.map((g) => readyKey(g.scheme)));
    const toFetch = wantSchemes.filter((s) => (
      addedKeys.has(readyKey(s))
      && !have.has(readyKey(s))
      && tileHitsScheme(src.z, src.x, src.y, s)
    ));
    if (!toFetch.length) {
      paintGroupsOntoTile(el, kept, src, size, dpr, detailed, gaps, flat, mapZ);
      return;
    }
    // Giữ canvas cũ đến khi nhóm mới sẵn sàng rồi clear+draw cùng frame (không nháy trắng).
    loadGroups(toFetch, src.z, src.x, src.y).then((groups) => {
      if (!el.isConnected || el.dataset.qhPainted !== '1') return;
      if (el._qhpkSrc !== src) return;
      const extra = groups.filter((g) => g.feats && g.feats.length);
      paintGroupsOntoTile(el, kept.concat(extra), src, size, dpr, detailed, gaps, flat, mapZ);
    }).catch(() => { /* bỏ qua ô lỗi — pan sau sẽ nạp lại */ });
  });
}

function releaseTileCanvases(el) {
  if (!el) return;
  el.querySelectorAll?.('canvas')?.forEach((c) => {
    c.width = 0;
    c.height = 0;
  });
  el._qhpkFeats = null;
  el._qhpkGroups = null;
  el._qhpkSrc = null;
}

const QhpkGrid = L.GridLayer.extend({
  onAdd(mapHost) {
    L.GridLayer.prototype.onAdd.call(this, mapHost);
    this.on('tileunload', this._qhOnTileUnload, this);
    mapHost.on('zoomstart', this._qhOnZoomStart, this);
    mapHost.on('zoomend', this._qhOnZoomEnd, this);
  },
  onRemove(mapHost) {
    this.off('tileunload', this._qhOnTileUnload, this);
    mapHost.off('zoomstart', this._qhOnZoomStart, this);
    mapHost.off('zoomend', this._qhOnZoomEnd, this);
    this._qhAbortAllTileFetches();
    L.GridLayer.prototype.onRemove.call(this, mapHost);
  },
  _qhOnTileUnload(ev) {
    const tile = ev && ev.tile;
    if (tile && tile._qhAbort) {
      try { tile._qhAbort.abort(); } catch { /* đã abort */ }
      tile._qhAbort = null;
    }
    releaseTileCanvases(tile);
  },
  _qhAbortAllTileFetches() {
    Object.values(this._tiles || {}).forEach((rec) => {
      const el = rec && rec.el;
      if (el && el._qhAbort) {
        try { el._qhAbort.abort(); } catch { /* đã abort */ }
        el._qhAbort = null;
      }
    });
  },
  _qhOnZoomStart() {
    // Giữ canvas level cũ (Leaflet CSS-scale); hủy vẽ/fetch ô dở của mức sắp bỏ.
    this._qhZoomHold = true;
    flushDrawJobs();
    this._qhAbortAllTileFetches();
    this._paintGen = (this._paintGen || 0) + 1;
  },
  _qhOnZoomEnd() {
    this._qhZoomHold = false;
    try { this._qhHideOtherLevels(); this._pruneTiles(); } catch { /* map gỡ */ }
  },
  _qhLevelHasInk(level) {
    if (!level || !this._tiles) return false;
    return Object.values(this._tiles).some((rec) => {
      if (!rec || rec.el == null || rec.coords == null) return false;
      if (rec.coords.z !== level.zoom && Number(rec.coords.z) !== Number(level.zoom)) {
        // Leaflet level.zoom khớp coords.z
      }
      const z = this._tileZoom;
      if (rec.coords.z !== z) return false;
      return rec.el.dataset && rec.el.dataset.qhInk === '1';
    });
  },
  // Không fade wrap: độ đục chỉ trên canvas.qhpk-tile-fill. Fade Leaflet + level cha
  // còn giữ khi zoom → chồng alpha theo ô vuông (bàn cờ).
  _updateOpacity() {
    if (!this._map) return;
    Object.values(this._tiles || {}).forEach((tile) => {
      if (!tile?.el) return;
      tile.el.style.opacity = '1';
      tile.active = true;
    });
    // Đang zoom: giữ mọi level để CSS-scale, không prune (tránh trắng).
    if (this._map._animatingZoom || this._qhZoomHold) return;
    this._qhHideOtherLevels();
    this._pruneTiles();
  },
  _qhHideOtherLevels() {
    const mapHost = this._map;
    // Zoom đang chạy: Leaflet _setZoomTransform scale level cũ — không ẩn.
    if (mapHost && (mapHost._animatingZoom || this._qhZoomHold)) {
      Object.keys(this._levels || {}).forEach((key) => {
        const level = this._levels[key];
        if (level?.el) level.el.style.visibility = '';
      });
      return;
    }
    const z = this._tileZoom;
    const curReady = this._qhLevelHasInk({ zoom: z });
    Object.keys(this._levels || {}).forEach((key) => {
      const level = this._levels[key];
      if (!level?.el) return;
      if (Number(key) === z) {
        level.el.style.visibility = '';
      } else if (!curReady) {
        // Level mới chưa có mực: giữ level cũ (đã CSS-scale) đến khi tô xong.
        level.el.style.visibility = '';
      } else {
        level.el.style.visibility = 'hidden';
      }
    });
  },
  _updateLevels() {
    const out = L.GridLayer.prototype._updateLevels.call(this);
    this._qhHideOtherLevels();
    return out;
  },
  // Cập nhật danh sách đồ án trước khi GridLayer tạo ô mép — tránh ô mới thiếu scheme
  // (listener moveend của layer thường chạy trước refreshQhpkTiles ở bindPointer).
  _onMoveEnd() {
    if (!this._map || this._map._animatingZoom) return;
    try { refreshQhpkTiles(); } catch { /* mapEngine chưa sẵn */ }
    L.GridLayer.prototype._onMoveEnd.call(this);
  },
  // Leaflet GridLayer.redraw() dùng getZoom() không làm tròn: zoom lẻ (lăn chuột, zoomSnap 0,5)
  // cho tileZoom lẻ → sourceOf() ra z/x/y sai → mọi ô rỗng. _setView luôn Math.round.
  redraw() {
    const mapHost = this._map;
    if (!mapHost) return this;
    gridFullRedraws += 1;
    flushDrawJobs();
    this._qhAbortAllTileFetches();
    this._removeAllTiles();
    const tileZoom = this._clampZoom(Math.round(mapHost.getZoom()));
    if (tileZoom !== this._tileZoom) {
      this._tileZoom = tileZoom;
      this._updateLevels();
    }
    this._qhHideOtherLevels();
    this._update();
    pruneSettledCache();
    return this;
  },
  createTile(coords, done) {
    const wrap = document.createElement('div');
    wrap.style.opacity = '1';
    const size = this.getTileSize().x;
    // Canvas theo đúng zoom bản đồ (không maxNativeZoom): z>16 vẽ lại từ vector cha z16.
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const m = this._map;
    const mapZ0 = m?.getZoom?.() ?? coords.z;
    const fill = tileCanvas(size, dpr, 'qhpk-tile-fill');
    // Nền dưới cùng, chịu slider. Hoa văn đè lên (z-index cao hơn), opacity cố định 1.
    fill.style.opacity = String(getLotOpacity());
    fill.style.zIndex = '1';
    const needDetail = mapZ0 >= QHPK_TILE_DETAIL_Z;
    const hatch = needDetail && tt16Detailed(mapZ0) ? tileCanvas(size, dpr, 'qhpk-tile-hatch') : null;
    if (hatch) {
      hatch.style.opacity = '1';
      hatch.style.zIndex = '2';
    }
    const stroke = needDetail ? tileCanvas(size, dpr) : null;
    if (stroke) stroke.style.zIndex = '3';
    wrap.style.pointerEvents = 'none';
    wrap.append(fill);
    if (hatch) wrap.append(hatch);
    if (stroke) wrap.append(stroke);
    const src = sourceOf(coords);
    const schemes = this.options.schemes || [];
    const token = this._paintGen || 0;
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    wrap._qhAbort = ac;
    const finish = (err) => {
      if (wrap.dataset.qhPainted) return;
      wrap.dataset.qhPainted = '1';
      wrap.style.opacity = '1';
      wrap._qhAbort = null;
      done(err, wrap);
      // Ô hiện tại đã tô: ẩn level zoom khác khi đã có mực (giữ level cũ nếu chưa).
      try { this._qhHideOtherLevels(); if (!this._qhZoomHold) this._pruneTiles(); } catch { /* map gỡ giữa chừng */ }
    };
    const abandon = () => {
      // Không gọi done: _tileReady tra theo coords có thể đánh dấu ô mới (cùng key) là đã tải.
      wrap.dataset.qhPainted = '1';
      if (ac) {
        try { ac.abort(); } catch { /* đã abort */ }
      }
      wrap._qhAbort = null;
      releaseTileCanvases(wrap);
    };
    loadGroups(schemes, src.z, src.x, src.y, ac?.signal).then((groups) => {
      if ((this._paintGen || 0) !== token || ac?.signal?.aborted) { abandon(); return; }
      // Tick/ẩn trong lúc fetch: chỉ giữ đồ án còn trong options.schemes hiện tại.
      const liveKeys = new Set((this.options.schemes || []).map((s) => readyKey(s)));
      const kept = groups.filter((g) => g.feats && g.feats.length && liveKeys.has(readyKey(g.scheme)));
      const feats = [];
      kept.forEach((g) => g.feats.forEach((ft) => feats.push(ft)));
      wrap._qhpkGroups = kept;
      wrap._qhpkFeats = feats;
      wrap._qhpkSrc = src;
      if (m) schedulePointer(m);
      const mapZ = m?.getZoom?.() ?? coords.z;
      const flat = mapZ < QHPK_TILE_DETAIL_Z;
      const detailed = !flat && tt16Detailed(mapZ);
      const gaps = !flat && showStampGaps();
      if (!feats.length) { finish(null); return; }
      const list = listFromKept(kept);
      const fillCtx = fill.getContext('2d');
      const hatchCtx = hatch ? hatch.getContext('2d') : null;
      const strokeCtx = stroke ? stroke.getContext('2d') : null;
      if (!fillCtx) { finish(new Error('canvas context lost')); return; }
      fillCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (hatchCtx) hatchCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (strokeCtx) strokeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Clip ô con khi overzoom (z>16): vector cha z16 có thể tràn ngoài canvas 256px.
      if (src.dz > 0) {
        [fillCtx, hatchCtx, strokeCtx].forEach((ctx) => {
          if (!ctx) return;
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, size, size);
          ctx.clip();
        });
      }
      const step = paintSharedList(
        fillCtx, hatchCtx, strokeCtx, list, src, size, detailed, gaps, flat, mapZ,
        () => (this._paintGen || 0) !== token || !!ac?.signal?.aborted
      );
      enqueue(() => {
        if ((this._paintGen || 0) !== token || ac?.signal?.aborted) { abandon(); return false; }
        const more = step();
        if (more) return true;
        if ((this._paintGen || 0) !== token || ac?.signal?.aborted) { abandon(); return false; }
        if (src.dz > 0) {
          [fillCtx, hatchCtx, strokeCtx].forEach((ctx) => { if (ctx) ctx.restore(); });
        }
        if (list.length) wrap.dataset.qhInk = '1';
        finish(null);
        return false;
      });
    }).catch((err) => {
      if (err && err.name === 'AbortError') { abandon(); return; }
      finish(err);
    });
    return wrap;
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
  if (pane.classList.contains('leaflet-qhcWashPane-pane')) return false;
  const z = parseInt(getComputedStyle(pane).zIndex, 10) || 0;
  return z > Number(PANE_Z);
}

let boundaryAt = null;
let boundaryOpen = null;
let extraBoundary = null;

/** projectLayer đăng ký: at(map, latlng) → { label, project } | null; open(hit) mở info đồ án. */
export function bindQhpkBoundary(handlers) {
  boundaryAt = handlers && handlers.at ? handlers.at : null;
  boundaryOpen = handlers && handlers.open ? handlers.open : null;
}

/** Ranh không nằm trong danh sách đồ án (đô thị trung tâm). at → { label, open } | null. */
export function bindExtraBoundary(fn) {
  extraBoundary = typeof fn === 'function' ? fn : null;
}

function lineAt(m, ev) {
  let hit = null;
  const latlng = m.mouseEventToLatLng(ev);
  if (boundaryAt) {
    try { hit = boundaryAt(m, latlng); }
    catch { hit = null; }
  }
  if (hit) return { ...hit, latlng };
  if (!extraBoundary) return null;
  try { return extraBoundary(m, m.mouseEventToLatLng(ev)); }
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

function pointLatLng(z, x, y, pt, extent) {
  const n = 2 ** z;
  const ext = extent || 4096;
  const lng = ((x + pt[0] / ext) / n) * 360 - 180;
  const merc = Math.PI * (1 - 2 * (y + pt[1] / ext) / n);
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(merc));
  return [lat, lng];
}

function traceGeo(ctx, m, geometry) {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates]
    : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  polys.forEach((poly) => poly.forEach((ring) => {
    ring.forEach(([lng, lat], i) => {
      const p = m.latLngToContainerPoint([lat, lng]);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
  }));
}

function traceRuns(ctx, m, part) {
  const extent = part.extent || 4096;
  const buffer = tileBuffer(part.z);
  part.rings.forEach((ring) => {
    realRuns(ring, extent, buffer).forEach((run) => {
      run.pts.forEach((pt, i) => {
        const p = m.latLngToContainerPoint(pointLatLng(part.z, part.x, part.y, pt, extent));
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      if (run.closed) ctx.closePath();
    });
  });
}

/** Mảnh cùng id trên các ô Leaflet đang giữ của đồ án. Không tải thêm. */
function partsOfLot(layer, id, slug) {
  const want = String(id || '');
  if (!want || !layer?._tiles) return [];
  const seen = new Set();
  const parts = [];
  Object.values(layer._tiles).forEach((rec) => {
    const el = rec && rec.el;
    const src = el && el._qhpkSrc;
    if (!src) return;
    const groups = el._qhpkGroups;
    const feats = groups
      ? groups.filter((g) => !slug || g.scheme?.slug === slug).flatMap((g) => g.feats || [])
      : (el._qhpkFeats || null);
    if (!feats) return;
    const tileKey = `${src.z}/${src.x}/${src.y}`;
    feats.forEach((ft, i) => {
      if (String(ft.props?.i || '') !== want) return;
      const k = `${tileKey}#${i}`;
      if (seen.has(k)) return;
      seen.add(k);
      parts.push({ rings: ft.rings, extent: ft.extent || 4096, z: src.z, x: src.x, y: src.y });
    });
  });
  return parts;
}

function paintHoverBody(m, canvas, hit) {
  const size = m.getSize();
  const dpr = Math.min(3, window.devicePixelRatio || 1);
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
  const id = String(hit.props?.i || '');
  const full = id && hit.scheme ? cachedLot(hit.scheme.name, id) : null;
  ctx.beginPath();
  if (full?.geometry) traceGeo(ctx, m, full.geometry);
  else {
    const layer = layers.get(m)?.get(COMPOSITE);
    const parts = partsOfLot(layer, id, hit.scheme && hit.scheme.slug);
    const use = parts.length ? parts : [hit];
    use.forEach((part) => traceRuns(ctx, m, part));
  }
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

// Hit-test đọc ô Leaflet đang giữ (_tiles theo _tileZoom). Kéo bản đồ hoặc ô vừa nạp không phụ thuộc cache riêng.
function tileUnder(m, layer, ll) {
  const z = layer._tileZoom;
  if (z == null) return null;
  const size = layer.getTileSize?.().x || 256;
  const projected = m.project(ll, z);
  const x = Math.floor(projected.x / size);
  const y = Math.floor(projected.y / size);
  const rec = layer._tiles?.[`${x}:${y}:${z}`];
  if (!rec?.el) return null;
  return { rec, x, y, z, size };
}

function hitOnMap(m, ev, minZoom = QHPK_TILE_DETAIL_Z) {
  const layer = layers.get(m)?.get(COMPOSITE);
  if (!layer || m.getZoom() < minZoom) return null;
  const ll = m.mouseEventToLatLng(ev);
  const rect = m.latLngToContainerPoint(ll);
  const under = tileUnder(m, layer, ll);
  const el = under?.rec.el;
  const groups = el?._qhpkGroups;
  const src = el?._qhpkSrc;
  if (!under || !groups?.length || !src) return null;
  const scale = m.getZoomScale(m.getZoom(), under.z);
  const css = under.size * scale;
  const origin = m.latLngToContainerPoint(m.unproject([under.x * under.size, under.y * under.size], under.z));
  const ox = rect.x - origin.x;
  const oy = rect.y - origin.y;
  let best = null;
  let bestRank = -1;
  let bestArea = Infinity;
  groups.forEach((group, order) => {
    const hit = hitAt(group.feats, src, css, css, ox, oy);
    if (!hit) return;
    if (hiddenAt(group.scheme && group.scheme.slug, ll.lng, ll.lat)) return;
    const rank = lotRank(hit);
    const area = bboxArea(hit);
    const better = !best
      || rank > bestRank
      || (rank === bestRank && area < bestArea)
      || (rank === bestRank && area === bestArea && order >= best.order);
    if (!better) return;
    best = {
      ...hit, z: src.z, x: src.x, y: src.y, scheme: group.scheme, latlng: ll, order
    };
    bestRank = rank;
    bestArea = area;
  });
  return best;
}

function schedulePointer(m) {
  if (!m || m._qhpkRaf) return;
  m._qhpkRaf = requestAnimationFrame(() => {
    m._qhpkRaf = 0;
    const ev = m._qhpkLastEv;
    if (ev) handlePointer(m, ev);
  });
}

function handlePointer(m, e) {
  const el = m.getContainer();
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
}

function bindPointer(m) {
  if (!m || m._qhpkPtr) return;
  m._qhpkPtr = true;
  ensureHover(m);
  const el = m.getContainer();
  el.addEventListener('mousemove', (ev) => {
    m._qhpkLastEv = ev;
    schedulePointer(m);
  }, true);
  el.addEventListener('mouseout', (ev) => {
    if (el.contains(ev.relatedTarget)) return;
    m._qhpkLastEv = null;
    m._qhpkHit = null;
    el.style.cursor = '';
    paintHover(m);
    gapTip(m, null);
    schemeTip(m, null);
  }, true);
  el.addEventListener('click', (ev) => {
    if (isMapDragClick() || clickBusy || aboveTiles(ev)) return;
    const line = lineAt(m, ev);
    if (line) {
      ev.stopPropagation();
      ev.preventDefault();
      if (typeof line.open === 'function') line.open();
      else if (boundaryOpen) boundaryOpen(line);
      return;
    }
    if (m.getZoom() < QHPK_TILE_DETAIL_Z) {
      const low = hitOnMap(m, ev, QHPK_TILE_MIN_Z);
      if (!low) {
        if (coarsePointer()) clearOverlapPin();
        return;
      }
      ev.stopPropagation();
      ev.preventDefault();
      m.setView(low.latlng, QHPK_TILE_DETAIL_Z, { animate: true });
      return;
    }
    const hit = hitOnMap(m, ev);
    if (!hit) {
      if (coarsePointer()) clearOverlapPin();
      return;
    }
    ev.stopPropagation();
    ev.preventDefault();
    clickBusy = true;
    m._qhpkHit = hit;
    paintHover(m);
    if (hit.scheme && hit.scheme.center) {
      import('./qhc2045Layer.js').then((mod) => mod.openQhcCenterLot(hit.props.i, m, leafletClick(m, ev)))
        .finally(() => { clickBusy = false; });
      return;
    }
    ensureCachedLot(hit.scheme.name, hit.props.i).then((lot) => {
      if (lot && m._qhpkHit && String(m._qhpkHit.props?.i) === String(hit.props?.i)) paintHover(m);
      if (lot) openProjectLotAt(lot, m, leafletClick(m, ev));
    }).finally(() => { clickBusy = false; });
  }, true);
  m.on('moveend zoomend', () => {
    refreshQhpkTiles();
    schedulePointer(m);
  });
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
  const schemes = [...QHPK_TILE_SCHEMES, ...QHC_TILE_SCHEMES, ...QHCT_TILE_SCHEMES]
    .filter(s => !s.center && projectLotsDrawn(s.name) && boxHits(s.bbox, bounds));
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
      const mid = ringCentroid(g);
      if (mid && hiddenAt(scheme.slug, mid[0], mid[1])) return;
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

function unionBounds(schemes) {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  (schemes || []).forEach((sc) => {
    const b = sc && sc.bbox;
    if (!b || b.length < 4) return;
    if (b[0] < w) w = b[0];
    if (b[1] < s) s = b[1];
    if (b[2] > e) e = b[2];
    if (b[3] > n) n = b[3];
  });
  if (!Number.isFinite(w)) return undefined;
  // Nới nửa ô zoom 12 để lô sát mép không bị cắt khi ô kề chưa có.
  const pad = 360 / 2 ** 12 / 2;
  return L.latLngBounds([s - pad, w - pad], [n + pad, e + pad]);
}

function releaseUnused() {
  const keep = new Set();
  [map, planMap].forEach((m) => {
    const set = m && liveByMap.get(m);
    if (set) set.forEach((key) => keep.add(key));
  });
  for (const key of [...tileCaches.keys()]) {
    if (!keep.has(key)) dropBag(key);
  }
  // Giữ archive đang live + LRU gần đây; chỉ thả phần thừa để khỏi tải lại khi pan.
  const idle = [...readies.keys()].filter((key) => !keep.has(key));
  idle.sort((a, b) => (archiveAt.get(b) || 0) - (archiveAt.get(a) || 0));
  for (const key of idle.slice(ARCHIVE_LRU)) {
    readies.delete(key);
    archiveAt.delete(key);
  }
  for (const key of [...archiveAt.keys()]) {
    if (!readies.has(key)) archiveAt.delete(key);
  }
  pruneSettledCache();
}

function cancelSchemeRedraw(layer) {
  if (!layer) return;
  if (layer._qhToggleSched) layer._qhToggleSched.cancel();
  if (!layer._qhRedrawTimer) return;
  clearTimeout(layer._qhRedrawTimer);
  layer._qhRedrawTimer = 0;
}

function syncMap(m, schemes) {
  if (!m) return;
  bindPointer(m);
  const want = (schemes || []).filter((s) => s && s.slug);
  want.sort((a, b) => schemeAreaOf(b) - schemeAreaOf(a));
  liveByMap.set(m, new Set(want.map((s) => readyKey(s))));
  let bag = layers.get(m);
  if (!bag) {
    bag = new Map();
    layers.set(m, bag);
  }
  for (const [slug, layer] of [...bag]) {
    if (slug === COMPOSITE) continue;
    layer.remove();
    bag.delete(slug);
  }
  const sig = want.map((s) => readyKey(s)).join('\n');
  const vis = visibilitySig();
  let layer = bag.get(COMPOSITE);
  if (!want.length) {
    if (layer) {
      cancelSchemeRedraw(layer);
      layer._paintGen = (layer._paintGen || 0) + 1;
      layer.remove();
      bag.delete(COMPOSITE);
    }
    releaseUnused();
    return;
  }
  ensurePane(m);
  const bounds = unionBounds(want);
  if (!layer) {
    layer = new QhpkGrid({
      pane: PANE,
      minZoom: QHPK_TILE_MIN_Z,
      maxZoom: MAP_MAX_ZOOM,
      // Không maxNativeZoom: mỗi mức tới MAP_MAX_ZOOM có canvas riêng; dữ liệu vector vẫn z≤16 (sourceOf).
      // false: không tạo ô mới giữa zoom — level cũ CSS-scale (_qhHideOtherLevels giữ hiển thị).
      updateWhenZooming: false,
      keepBuffer: TILE_KEEP_BUFFER,
      schemes: want,
      bounds
    });
    layer._schemeSig = sig;
    layer._visSig = vis;
    layer.addTo(m);
    bag.set(COMPOSITE, layer);
  } else if (layer._schemeSig !== sig) {
    // Pan / đổi mép đồ án: cập nhật schemes cho ô mới; không _removeAllTiles / không bump paintGen.
    // Tick/ẩn đồ án (visibilitySig đổi): debounce tô lại ô đang hiện giao bbox — không nháy trắng, không refetch nếu còn cache.
    const prevSlugs = (layer.options.schemes || []).map((s) => s.slug);
    const nextSlugs = want.map((s) => s.slug);
    const { added, removed } = diffSchemeSlugs(prevSlugs, nextSlugs);
    const visChanged = layer._visSig !== vis;
    layer.options.schemes = want;
    layer.options.bounds = bounds;
    layer._schemeSig = sig;
    layer._visSig = vis;
    if (layer._map && typeof layer._update === 'function') {
      try { layer._update(); } catch { /* map gỡ giữa chừng */ }
    }
    if (shouldRepaintForSchemeChange({ visibilityChanged: visChanged, added, removed })) {
      ensureToggleScheduler(layer).schedule([...added, ...removed]);
    }
  } else {
    layer._visSig = vis;
  }
  releaseUnused();
}

function restyle() {
  [map, planMap].forEach((m) => {
    const layer = m && layers.get(m)?.get(COMPOSITE);
    if (!layer) return;
    layer._paintGen = (layer._paintGen || 0) + 1;
    layer.redraw();
  });
}

let opacityRaf = 0;
function onLotOpacity() {
  if (opacityRaf) return;
  opacityRaf = requestAnimationFrame(() => {
    opacityRaf = 0;
    const value = String(getLotOpacity());
    document.querySelectorAll('.qhpk-tile-fill').forEach((canvas) => { canvas.style.opacity = value; });
  });
}

export function initQhpkTileLayer() {
  onOverlapReveal(() => {
    overlapHoverRepaints += 1;
    repaintOverlapLayers();
  });
  loadQhpkOverlaps().then(() => repaintOverlapLayers());
  document.addEventListener(QHPK_TILE_EVENT, (e) => syncMap(e.detail?.map, e.detail?.schemes));
  document.addEventListener('qh:qhc-stages', restyle);
  window.addEventListener(LOT_OPACITY_EVENT, onLotOpacity);
  window.addEventListener(TRAFFIC_WASH_EVENT, restyle);
  window.addEventListener(BASEMAP_EVENT, restyle);
  window.addEventListener(PRINT_TT16_DETAIL_EVENT, restyle);
  document.addEventListener('qh-admin-changed', restyle);
}
