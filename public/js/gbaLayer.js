// Dấu chân Global Building Atlas: PMTiles z13–16. Mã c trong tile là phân vị cũ;
// màu vẽ theo số tầng (chiều cao mét / 4) từ bldg-hf.bin. Nhà có labelFloors giữ số công bố.
// Từ mức phóng 17, số tầng ghi trên dấu chân đủ rộng, tại điểm xa biên nhất.
// Lưới cường độ 150 m không còn là lớp riêng. Số liệu lô / phường vẫn lấy từ agg.json.
import { map } from './mapEngine.js';
import { planMap } from './planMap.js';
import { MAP_MAX_ZOOM } from './basemap.js';
import { geeApi } from './api.js';
import { setWardGbaHtml } from './uiComponents.js';
import { GBA_FLOOR_CLASSES, GBA_FLOOR_COLORS, FLOOR_LABEL_ZOOM, floorClassIndex, floorLabelVisible, floorsForReading, gbaStatsHtml, gbaWardExtra, poleOfInaccessibility } from './gbaStats.js';
import { heightAt, loadBuildingHeights } from './bldgHeight.js';
import { withAssetVersion } from './gbaVersion.js';
import { trackWork, watchTiles } from './loadProgress.js';
import { state } from './state.js';
import { showToast } from './utils.js';
import { floorsAt, mergeFloorEdit, parseFloorPack } from './bldgFloorEdits.js';
import { confirmedPartFeatures, partFloorLabel } from './bldgParts.js';
import { prepareGraveMask, isCemeteryGrave } from './graveFilter.js';
import { MISSING_FILL, MISSING_STROKE, missingPaintForTile, prepareMissingFootprints } from './bldgMissing.js';
import { initBldgDraw, noteBldgFloorEdit, syncBldgFeet } from './bldgDraw.js';
import { mlReady, mapGl, openGlHtmlPopup, closeGlHtmlPopup, glHtmlPopupEl } from './maplibre/hostGl.js';

const LIBS = {
  pmtiles: 'https://cdn.jsdelivr.net/npm/pmtiles@4.5.0/+esm',
  vectorTile: 'https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@2.0.5/+esm',
  pbf: 'https://cdn.jsdelivr.net/npm/pbf@4.0.1/+esm'
};
const LAYER = 'gba';
const MIN_ZOOM = 13;
const DATA_ZOOM = 16;
// Dưới mức này chỉ tô mảng theo nhóm tầng, không viền từng dấu chân.
const OUTLINE_ZOOM = 16;
// Trên thửa địa chính (cadastrePane 405) và hatch quy hoạch (overlayPane 400).
const FOOT_PANE = 'gbaPane';
const FOOT_Z = 408;
const PART_PANE = 'gbaPartPane';
const PART_Z = 409;
const TILE_CACHE = 64;
const ATTR = 'Công trình © TUM (Global Building Atlas), Google, Microsoft, OpenStreetMap · CC BY-NC 4.0, ODbL';

const $ = (id) => document.getElementById(id);

let feetOn = false;
let agg = null;
let aggP = null;
let ready = null;
let floorZonesP = null;
let floorZones = [];
let heightsIdx = null;
const tiles = new Map();
const repaints = [];
let footL = null, footR = null;
let partL = null, partR = null;
let partP = null;
let partRings = [];
let attrOn = false;
let floorPack = { v: 1, saved: 0, edits: {} };
let editOn = false;
let graveMask = null;
let graveMaskP = null;
let missingList = null;
let missingReady = false;
let missingP = null;
let additionRings = [];
const FLOOR_STORE = 'qh_bldg_floors';

function pixelRatio() {
  const dpr = window.devicePixelRatio || 1;
  let phone = false;
  try { phone = window.matchMedia('(pointer: coarse), (max-width: 840px)').matches; } catch (e) { /* không có matchMedia */ }
  return phone ? 1 : Math.min(dpr, 2);
}

function localSources() {
  return {
    pmtiles: new URL('data/gba/buildings.pmtiles', document.baseURI).href,
    agg: new URL('data/gba/agg.json', document.baseURI).href
  };
}

function versionedSources(info) {
  return {
    pmtiles: withAssetVersion(info.pmtiles),
    agg: withAssetVersion(info.agg)
  };
}

function sources() {
  const local = versionedSources(localSources());
  return fetch(geeApi('action=getGbaInfo'))
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('api'))))
    .then((info) => {
      if (!info || !info.pmtiles || !info.agg) throw new Error('api');
      const remote = versionedSources(info);
      return fetch(remote.pmtiles, { headers: { Range: 'bytes=0-7' } }).then((probe) => {
        if (probe.status === 206 || probe.ok) return remote;
        throw new Error('tiles');
      });
    })
    .catch(() => local);
}

function loadAgg() {
  if (agg) return Promise.resolve(agg);
  if (!aggP) {
    aggP = sources().then((info) => fetch(info.agg)).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }).then((data) => { agg = data; return data; })
      .catch((err) => { aggP = null; throw err; });
  }
  return aggP;
}

// GCS trả 206. python http.server bỏ Range và trả cả file (200): tải một lần rồi cắt, kẻo PMTiles từ chối.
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
        if (!res.ok) throw new Error(`PMTiles HTTP ${res.status}`);
        return { data: await res.arrayBuffer() };
      });
    }
  };
}

function ensureReady() {
  if (!ready) {
    ready = Promise.all([
      sources(),
      import(LIBS.pmtiles), import(LIBS.vectorTile), import(LIBS.pbf)
    ]).then(([info, pm, vt, pbf]) => ({
      info,
      archive: new pm.PMTiles(byteSource(info.pmtiles)),
      VectorTile: vt.VectorTile,
      Pbf: pbf.default
    }));
    ready.catch(() => { ready = null; });
  }
  return ready;
}

function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i][1];
    const yj = ring[j][1];
    if ((yi > lat) !== (yj > lat) && lng < ((ring[j][0] - ring[i][0]) * (lat - yi)) / (yj - yi) + ring[i][0]) inside = !inside;
  }
  return inside;
}

function footprintAreaM2(z, x, y, ring, extent) {
  if (!ring || ring.length < 3) return 0;
  const ll = ring.map(([px, py]) => lngLatOf(z, x, y, px, py, extent));
  const mlat = 110540;
  const mlng = 111320 * Math.cos(ll[0][1] * Math.PI / 180);
  let sum = 0;
  for (let i = 0, j = ll.length - 1; i < ll.length; j = i++) {
    sum += (ll[j][0] * mlng) * (ll[i][1] * mlat) - (ll[i][0] * mlng) * (ll[j][1] * mlat);
  }
  return Math.abs(sum) / 2;
}

function loadFloorZones() {
  if (!floorZonesP) {
    const url = withAssetVersion('data/gba/bldg-overrides.geojson');
    floorZonesP = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }).then((fc) => {
      floorZones = (fc.features || []).flatMap((f) => {
        const floors = Number(f.properties && f.properties.labelFloors);
        const geom = f.geometry;
        if (!(floors > 0) || !geom) return [];
        const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
        if (!polys.length) return [];
        return [{ floors, minArea: Number(f.properties.minArea) || 0, polys }];
      });
      return floorZones;
    }).catch(() => { floorZonesP = null; floorZones = []; return []; });
  }
  return floorZonesP;
}

function zoneFloors(lng, lat, area, zones) {
  let best = null;
  (zones || []).forEach((z) => {
    if (z.minArea && area < z.minArea) return;
    const hit = z.polys.some((poly) => poly[0] && pointInRing(lng, lat, poly[0]));
    if (hit && (best == null || z.floors > best)) best = z.floors;
  });
  return best;
}

function loadTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  let p = tiles.get(key);
  if (p) { tiles.delete(key); tiles.set(key, p); return p; }
  p = Promise.all([ensureReady(), loadFloorZones()]).then(async ([{ archive, VectorTile, Pbf }]) => {
    const res = await archive.getZxy(z, x, y);
    if (!res || !res.data) return [];
    const layer = new VectorTile(new Pbf(new Uint8Array(res.data))).layers[LAYER];
    const out = [];
    for (let i = 0; layer && i < layer.length; i++) {
      const f = layer.feature(i);
      const rings = f.loadGeometry().map((r) => r.map((pt) => [pt.x, pt.y]));
      const ring = rings[0] || [];
      let sx = 0;
      let sy = 0;
      ring.forEach(([px, py]) => { sx += px; sy += py; });
      const n = ring.length || 1;
      const [lng, lat] = lngLatOf(z, x, y, sx / n, sy / n, layer.extent);
      out.push({
        rings,
        extent: layer.extent,
        lng,
        lat,
        area: footprintAreaM2(z, x, y, ring, layer.extent)
      });
    }
    return out;
  });
  p.catch(() => tiles.delete(key));
  tiles.set(key, p);
  while (tiles.size > TILE_CACHE) tiles.delete(tiles.keys().next().value);
  return p;
}

function coveredByAddition(lng, lat) {
  return additionRings.some((ring) => pointInRing(lng, lat, ring));
}

function readingOf(ft) {
  const edited = floorsAt(floorPack, ft.lng, ft.lat);
  const h = heightsIdx ? heightAt(ft.lng, ft.lat, heightsIdx) : null;
  const published = edited != null ? edited : zoneFloors(ft.lng, ft.lat, ft.area, floorZones);
  const floors = floorsForReading(h, published);
  return { floors, edited, h, fc: floorClassIndex(edited != null ? null : h, floors) };
}

function paintFeatures(raw) {
  return raw.flatMap((ft) => {
    const read = readingOf(ft);
    if (coveredByAddition(ft.lng, ft.lat)) return [];
    if (read.edited == null && isCemeteryGrave(graveMask, ft.area, read.h, ft.lng, ft.lat)) return [];
    const hidePublished = read.edited == null && coveredByPart(ft.lng, ft.lat);
    const anchor = read.floors == null || hidePublished ? null : poleOfInaccessibility(ft.rings, 8);
    return {
      rings: ft.rings,
      extent: ft.extent,
      fc: read.fc,
      floors: read.floors,
      label: anchor
    };
  });
}

function drawFoot(canvas, feats, coords, dz, size, dpr) {
  if (!feats.length) return;
  const ctx = canvas.getContext('2d');
  const ext = feats[0].extent;
  const f = 2 ** dz;
  const ox = coords.x - ((coords.x >> dz) << dz);
  const oy = coords.y - ((coords.y >> dz) << dz);
  const k = (size * f * dpr) / ext;
  const view = [(ox * ext) / f, (oy * ext) / f, ((ox + 1) * ext) / f, ((oy + 1) * ext) / f];
  const px = (x) => (x - view[0]) * k;
  const py = (y) => (y - view[1]) * k;
  const by = new Map();
  feats.forEach((ft) => {
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    ft.rings.forEach((r) => r.forEach(([x, y]) => {
      if (x < minx) minx = x;
      if (y < miny) miny = y;
      if (x > maxx) maxx = x;
      if (y > maxy) maxy = y;
    }));
    if (maxx < view[0] || minx > view[2] || maxy < view[1] || miny > view[3]) return;
    const c = ft.unknown ? -1 : Math.max(0, Math.min(3, ft.fc || 0));
    if (!by.has(c)) by.set(c, []);
    by.get(c).push(ft);
  });
  const outline = coords.z >= OUTLINE_ZOOM;
  ctx.lineWidth = 0.6 * dpr;
  ctx.lineJoin = 'round';
  by.forEach((list, c) => {
    ctx.beginPath();
    list.forEach((ft) => ft.rings.forEach((r) => {
      ctx.moveTo(px(r[0][0]), py(r[0][1]));
      for (let i = 1; i < r.length; i++) ctx.lineTo(px(r[i][0]), py(r[i][1]));
      ctx.closePath();
    }));
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = c < 0 ? MISSING_FILL : GBA_FLOOR_COLORS[c];
    ctx.fill('evenodd');
    if (!outline) return;
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = c < 0 ? MISSING_STROKE : '#431407';
    ctx.stroke();
  });
  ctx.globalAlpha = 1;
  if (coords.z < 17) return;
  ctx.save();
  ctx.font = `600 ${Math.round(11 * dpr)}px "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.lineWidth = 1.35 * dpr;
  ctx.strokeStyle = 'rgba(28, 16, 8, 0.92)';
  ctx.fillStyle = '#ffffff';
  feats.forEach((ft) => {
    const anchor = ft.label;
    if (!anchor || ft.floors == null) return;
    if (anchor.x < view[0] || anchor.y < view[1] || anchor.x >= view[2] || anchor.y >= view[3]) return;
    const cssR = (anchor.d * size * f) / ext;
    if (!floorLabelVisible(coords.z, ft.floors, cssR)) return;
    const x = px(anchor.x);
    const y = py(anchor.y);
    const text = String(ft.floors);
    ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
  });
  ctx.restore();
}

const FootGrid = L.GridLayer.extend({
  createTile(coords, done) {
    const canvas = document.createElement('canvas');
    const size = this.getTileSize().x;
    const dpr = pixelRatio();
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const dz = Math.max(0, coords.z - DATA_ZOOM);
    loadTile(coords.z - dz, coords.x >> dz, coords.y >> dz)
      .then((raw) => {
        const paint = () => drawFoot(canvas, paintFeatures(raw).concat(missingFor(coords, dz)), coords, dz, size, dpr);
        paint();
        if (!heightsIdx || !graveMask || !missingReady) repaints.push(paint);
        done(null, canvas);
      })
      .catch((err) => done(err, canvas));
    return canvas;
  }
});

function pane(m, name, z) {
  if (m.getPane(name)) return;
  const el = m.createPane(name);
  el.style.zIndex = String(z);
  el.style.pointerEvents = 'none';
}

function syncAttr() {
  const on = feetOn;
  [map, planMap].forEach((m) => {
    if (!m || !m.attributionControl) return;
    if (on && !attrOn) m.attributionControl.addAttribution(ATTR);
    if (!on && attrOn) m.attributionControl.removeAttribution(ATTR);
  });
  attrOn = on;
}

function legendHtml() {
  const swatch = GBA_FLOOR_CLASSES.map((name, i) => `<span><i style="background:${GBA_FLOOR_COLORS[i]}"></i>${name}</span>`).join('');
  const missing = `<span><i style="background:${MISSING_FILL}"></i>Chưa rõ tầng</span>`;
  return `<div class="gba-legend" aria-label="Số tầng công trình, chiều cao chia 4">${swatch}${missing}</div>`;
}

function paintBox() {
  const box = $('gbaBox');
  if (box) box.style.display = feetOn ? '' : 'none';
  const hint = $('gbaHint');
  if (hint) hint.textContent = feetOn && map && map.getZoom() < MIN_ZOOM ? '(phóng tới mức 13)' : '';
}

function addFeet(m) {
  pane(m, FOOT_PANE, FOOT_Z);
  return watchTiles(new FootGrid({ pane: FOOT_PANE, minZoom: MIN_ZOOM, maxZoom: MAP_MAX_ZOOM, updateWhenZooming: false, keepBuffer: 1 }), 'Công trình xây dựng').addTo(m);
}

function missingFor(coords, dz) {
  if (!missingList) return [];
  return missingPaintForTile(missingList, { z: coords.z - dz, x: coords.x >> dz, y: coords.y >> dz });
}

function flushRepaints() {
  if (!heightsIdx || !graveMask || !missingReady) return;
  const jobs = repaints.splice(0);
  jobs.forEach((paint) => { try { paint(); } catch (err) { /* ô đã gỡ */ } });
}

function loadMissingFootprints() {
  if (missingReady && missingList) return Promise.resolve(missingList);
  if (!missingP) {
    const url = withAssetVersion('data/gba/bldg-missing.geojson');
    missingP = fetch(url).then((res) => (res.ok ? res.json() : null)).then((data) => {
      missingList = prepareMissingFootprints(data);
      missingReady = true;
      flushRepaints();
      return missingList;
    }).catch(() => {
      missingP = null;
      missingList = [];
      missingReady = true;
      flushRepaints();
      return missingList;
    });
  }
  return missingP;
}

function loadGraveMask() {
  if (graveMask) return Promise.resolve(graveMask);
  if (!graveMaskP) {
    const url = withAssetVersion('data/gba/cemetery-mask.geojson');
    graveMaskP = fetch(url).then((res) => (res.ok ? res.json() : null)).then((data) => {
      graveMask = prepareGraveMask(data);
      flushRepaints();
      return graveMask;
    }).catch(() => {
      graveMaskP = null;
      graveMask = prepareGraveMask(null);
      flushRepaints();
      return graveMask;
    });
  }
  return graveMaskP;
}

function redrawFeet() {
  try { footL?.redraw(); } catch (e) { /* lớp chưa gắn */ }
  try { footR?.redraw(); } catch (e) { /* lớp chưa gắn */ }
  if (!map && mlReady()) {
    try { window.__maplibreGba?.setVisible?.(!!document.getElementById('chk_gba')?.checked); } catch { /* */ }
  }
}

function rememberFloors(pack) {
  floorPack = pack;
  try { sessionStorage.setItem(FLOOR_STORE, JSON.stringify({ v: 1, saved: pack.saved, edits: pack.edits })); } catch (e) { /* riêng tư */ }
  document.querySelectorAll('.view3d-frame').forEach((frame) => {
    try { frame.contentWindow?.postMessage({ type: 'qh-floor-edit', saved: pack.saved }, location.origin); } catch (err) { /* khung đã đóng */ }
  });
}

async function loadFloorEdits() {
  try {
    const res = await fetch(geeApi('action=getBldgFloors'));
    if (!res.ok) return;
    floorPack = parseFloorPack(await res.json());
    redrawFeet();
    refreshPartLabels();
  } catch (e) { /* chưa có file hoặc máy chủ tĩnh */ }
}

function isAdmin() {
  return state.currentUserRole === 'ADMIN' && !!state.authToken;
}

function syncFloorBtn() {
  const btn = $('btnGbaFloors');
  if (!btn) return;
  const admin = isAdmin();
  btn.hidden = !admin;
  if (!admin && editOn) setFloorEdit(false);
}

function setFloorEdit(on) {
  editOn = !!on && isAdmin();
  state.gbaFloorEdit = editOn;
  $('btnGbaFloors')?.classList.toggle('active', editOn);
  $('btnGbaFloors')?.setAttribute('aria-pressed', editOn ? 'true' : 'false');
  [map, planMap].forEach((m) => m?.getContainer()?.classList.toggle('gba-floor-edit', editOn));
  try { mapGl()?.getContainer?.()?.classList.toggle('gba-floor-edit', editOn); } catch { /* */ }
  noteBldgFloorEdit(editOn);
}

function tileIndex(lat, lng) {
  const z = DATA_ZOOM;
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const rad = lat * Math.PI / 180;
  const y = Math.floor((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n);
  return { z, x, y };
}

async function footprintAt(lat, lng) {
  const { z, x, y } = tileIndex(lat, lng);
  const feats = await loadTile(z, x, y);
  let best = null;
  feats.forEach((ft) => {
    const extent = ft.extent || 4096;
    const ring = (ft.rings[0] || []).map(([px, py]) => lngLatOf(z, x, y, px, py, extent));
    if (!pointInRing(lng, lat, ring)) return;
    const read = readingOf(ft);
    if (read.edited == null && isCemeteryGrave(graveMask, ft.area, read.h, ft.lng, ft.lat)) return;
    if (!best || ft.area < best.area) best = ft;
  });
  if (!best) return null;
  const read = readingOf(best);
  return { lng: best.lng, lat: best.lat, area: best.area, floors: read.floors, edited: read.edited };
}

function openFloorEditor(targetMap, hit) {
  const current = hit.floors != null ? String(hit.floors) : '';
  const note = hit.edited != null ? 'Đang dùng số quản trị đã lưu.' : 'Đang lấy từ chiều cao hoặc số đã công bố.';
  const html = `<form class="gba-floor-form">
    <b>Sửa số tầng</b>
    <span>${note}</span>
    <label>Số tầng<input name="floors" type="number" min="1" max="80" step="1" inputmode="numeric" value="${current}" required></label>
    <button type="submit" class="bp-btn">Lưu</button>
    ${hit.edited != null ? '<button type="button" class="bp-btn" data-clear>Bỏ hiệu chỉnh</button>' : ''}
  </form>`;
  const gl = !map && mlReady();
  let form = null;
  if (gl) {
    openGlHtmlPopup(hit.lng, hit.lat, html, { maxWidth: '240px' });
    form = glHtmlPopupEl()?.querySelector('form');
  } else {
    const pop = L.popup({ className: 'gba-floor-pop', closeButton: true, autoPan: true, maxWidth: 240 })
      .setLatLng([hit.lat, hit.lng])
      .setContent(html)
      .openOn(targetMap);
    form = pop.getElement()?.querySelector('form');
  }
  if (!form) return;
  const send = async (floors) => {
    const next = mergeFloorEdit(floorPack, hit.lng, hit.lat, floors);
    if (!next) {
      showToast('Số tầng từ 1 đến 80.', 'error');
      return;
    }
    let res;
    try {
      res = await fetch(geeApi('action=saveBldgFloor'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.authToken}` },
        body: JSON.stringify({ lng: hit.lng, lat: hit.lat, floors, base: floorPack.saved || 0 })
      });
    } catch (err) {
      showToast('Chưa lưu được số tầng.', 'error');
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.message || 'Chưa lưu được số tầng.', 'error');
      if (res.status === 409) loadFloorEdits();
      return;
    }
    rememberFloors(parseFloorPack({ v: 1, saved: data.at, edits: data.edits }));
    redrawFeet();
    refreshPartLabels();
    if (gl) closeGlHtmlPopup();
    else targetMap.closePopup();
    showToast(floors == null ? 'Đã bỏ hiệu chỉnh số tầng.' : `Đã lưu ${floors} tầng.`, 'success');
  };
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const n = Math.round(Number(new FormData(form).get('floors')));
    send(n);
  });
  form.querySelector('[data-clear]')?.addEventListener('click', () => send(null));
}

/** true khi đang sửa tầng: nuốt click để không đổi phường. */
export async function gbaFloorEditClick(e, targetMap) {
  if (!editOn || !isAdmin()) return false;
  if (!feetOn) {
    showToast('Bật lớp công trình xây dựng trước khi sửa tầng.', 'info');
    return true;
  }
  const zoomHost = targetMap && typeof targetMap.getZoom === 'function' ? targetMap : mapGl();
  if (!zoomHost || zoomHost.getZoom() < DATA_ZOOM) {
    showToast('Phóng tới mức 16 để sửa tầng.', 'info');
    return true;
  }
  let hit = null;
  try { hit = await footprintAt(e.latlng.lat, e.latlng.lng); } catch (err) { hit = null; }
  if (!hit) {
    showToast('Không có dấu chân tại điểm này.', 'info');
    return true;
  }
  openFloorEditor(targetMap, hit);
  return true;
}

function partStyle(feature) {
  const podium = feature.properties && feature.properties.role === 'podium';
  return podium
    ? { color: '#fdba74', weight: 2, dashArray: '5 4', fillColor: '#ffedd5', fillOpacity: 0.4, opacity: 1 }
    : { color: '#9a3412', weight: 2.5, fillColor: '#9a3412', fillOpacity: 0.35, opacity: 1 };
}

function loadPartOutlines() {
  if (!partP) {
    const url = withAssetVersion('data/gba/bldg-overrides.geojson');
    partP = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }).then((fc) => confirmedPartFeatures(fc))
      .catch(() => { partP = null; return { type: 'FeatureCollection', features: [] }; });
  }
  return partP;
}

function partMid(feature) {
  const geom = feature && feature.geometry;
  const ring = geom && geom.type === 'Polygon' ? geom.coordinates[0]
    : geom && geom.type === 'MultiPolygon' && geom.coordinates[0] ? geom.coordinates[0][0] : null;
  if (!ring || ring.length < 3) return null;
  let x = 0;
  let y = 0;
  let n = 0;
  for (const p of ring) {
    if (n && p[0] === ring[0][0] && p[1] === ring[0][1]) continue;
    x += p[0];
    y += p[1];
    n += 1;
  }
  return n ? [x / n, y / n] : null;
}

function partLabelText(feature) {
  const props = (feature && feature.properties) || {};
  const mid = partMid(feature);
  const edited = mid ? floorsAt(floorPack, mid[0], mid[1]) : null;
  return partFloorLabel(props.role, edited != null ? edited : props.floors);
}

function rememberParts(fc) {
  partRings = [];
  for (const f of (fc && fc.features) || []) {
    const geom = f.geometry;
    const polys = !geom ? [] : geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    for (const poly of polys) if (poly[0]) partRings.push(poly[0]);
  }
}

function coveredByPart(lng, lat) {
  return partRings.some((ring) => pointInRing(lng, lat, ring));
}

function addParts(m, fc) {
  pane(m, PART_PANE, PART_Z);
  const layer = L.geoJSON(fc, {
    pane: PART_PANE,
    interactive: false,
    style: partStyle,
    onEachFeature(feature, l) {
      const text = partLabelText(feature);
      if (!text) return;
      l.bindTooltip(text, { permanent: false, direction: 'center', className: 'gba-part-label', opacity: 1 });
    }
  }).addTo(m);
  return layer;
}

function dropParts() {
  partL?.remove(); partL = null;
  partR?.remove(); partR = null;
}

function refreshPartZoom() {
  [[map, partL], [planMap, partR]].forEach(([m, layer]) => {
    if (!m || !layer) return;
    const zoom = m.getZoom();
    const show = zoom >= MIN_ZOOM;
    const label = zoom >= FLOOR_LABEL_ZOOM;
    layer.eachLayer((l) => {
      const el = l.getElement?.();
      if (el) el.style.display = show ? '' : 'none';
      if (!l.getTooltip?.()) return;
      if (show && label) l.openTooltip();
      else l.closeTooltip();
    });
  });
}

function refreshPartLabels() {
  [partL, partR].forEach((layer) => {
    layer?.eachLayer((l) => {
      const text = partLabelText(l.feature);
      const tip = l.getTooltip?.();
      if (tip && text) tip.setContent(text);
    });
  });
  refreshPartZoom();
}

function applyParts() {
  if (!feetOn) { dropParts(); return; }
  loadPartOutlines().then((fc) => {
    if (!feetOn) return;
    rememberParts(fc);
    redrawFeet();
    dropParts();
    if (map) partL = addParts(map, fc);
    if (planMap) partR = addParts(planMap, fc);
    refreshPartZoom();
  }).catch(() => {});
}

function applyFeet() {
  if (feetOn) {
    if (map && !footL) footL = addFeet(map);
    if (planMap && !footR) footR = addFeet(planMap);
  } else {
    footL?.remove(); footL = null;
    footR?.remove(); footR = null;
  }
  applyParts();
  syncBldgFeet(feetOn);
}

function ensureAgg() {
  if (!agg) loadAgg().catch(() => {});
}

function wardHtml(name) {
  ensureAgg();
  const row = agg && (agg.wards || []).find((w) => w.name === name);
  if (!row) return '';
  const line = [row.n, row.fp, row.cov, row.cls, row.fai];
  if (Number.isFinite(Number(row.rn))) line.push(row.rn, row.rfp, row.rcov, null);
  return gbaStatsHtml(line, gbaWardExtra(row, { largeM2: agg.largeM2, smallM2: agg.smallM2 }));
}

function lngLatOf(z, x, y, px, py, extent) {
  const n = 2 ** z;
  const gx = x + px / extent;
  const gy = y + py / extent;
  const lng = (gx / n) * 360 - 180;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * gy) / n))) * (180 / Math.PI);
  return [lng, lat];
}

function tilesCovering(box) {
  const z = DATA_ZOOM;
  const n = 2 ** z;
  const latY = (lat) => {
    const rad = lat * Math.PI / 180;
    return Math.floor((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n);
  };
  const x0 = Math.max(0, Math.floor(((box.west + 180) / 360) * n));
  const x1 = Math.min(n - 1, Math.floor(((box.east + 180) / 360) * n));
  const y0 = Math.max(0, latY(box.north));
  const y1 = Math.min(n - 1, latY(box.south));
  const tiles = [];
  if (x1 < x0 || y1 < y0) return tiles;
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push([x, y]);
  return tiles;
}

/** Dấu chân trong khung {west,south,east,north}, mức 16. Quá 48 ô thì chỉ trả số ô, không tải. */
export async function gbaFootprintsIn(box) {
  const tiles = tilesCovering(box);
  if (tiles.length > 48) return { tiles: tiles.length, features: [] };
  const loaded = await Promise.all(tiles.map(([x, y]) => loadTile(DATA_ZOOM, x, y)
    .then((feats) => ({ x, y, feats }))
    .catch(() => ({ x, y, feats: [] }))));
  const features = [];
  loaded.forEach(({ x, y, feats }) => {
    feats.forEach((ft) => {
      const extent = ft.extent || 4096;
      features.push({
        rings: ft.rings.map((ring) => ring.map(([px, py]) => lngLatOf(DATA_ZOOM, x, y, px, py, extent)))
      });
    });
  });
  return { tiles: tiles.length, features };
}

export function initGbaLayer() {
  const gl = !map && mlReady();
  if (!map && !gl) return;
  const box = $('gbaBox');
  if (box) box.innerHTML = legendHtml();
  setWardGbaHtml(wardHtml);
  if (map) {
    map.on('zoomend', paintBox);
    map.on('zoomend', refreshPartZoom);
    planMap?.on('zoomend', refreshPartZoom);
  }
  syncFloorBtn();
  document.addEventListener('qh-admin-changed', syncFloorBtn);
  document.addEventListener('qh-bldg-covers', (e) => {
    additionRings = Array.isArray(e.detail) ? e.detail : [];
    redrawFeet();
  });
  initBldgDraw();
  loadFloorEdits();
  loadGraveMask();
  loadMissingFootprints();
  if (gl) {
    feetOn = !!$('chk_gba')?.checked;
    syncBldgFeet(feetOn);
  }
  $('btnGbaFloors')?.addEventListener('click', () => {
    if (!isAdmin()) return;
    if (!feetOn) {
      const chk = $('chk_gba');
      if (chk && !chk.checked) {
        chk.checked = true;
        chk.dispatchEvent(new Event('change'));
      }
    }
    setFloorEdit(!editOn);
    if (editOn) showToast('Bấm một dấu chân để sửa số tầng.', 'info');
  });
  $('chk_gba')?.addEventListener('change', (e) => {
    feetOn = !!e.target.checked;
    if (feetOn) {
      trackWork('Công trình xây dựng', loadAgg().catch(() => {}));
      trackWork('Công trình xây dựng', loadGraveMask());
      trackWork('Công trình xây dựng', loadMissingFootprints());
      trackWork('Công trình xây dựng', loadBuildingHeights().then((idx) => {
        heightsIdx = idx;
        flushRepaints();
      }).catch(() => { repaints.length = 0; }));
    } else {
      repaints.length = 0;
      if (editOn) setFloorEdit(false);
    }
    applyFeet();
    syncAttr();
    paintBox();
  });
}
