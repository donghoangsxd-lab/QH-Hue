// Icon mật độ trên thẻ lô: cắt dấu chân theo ranh, đối chiếu mật độ; phần ngoài ranh gạch chéo đỏ, không tính.
// Mở thẻ không gọi mạng và không tính. Popup có hàng icon thì không gắn nút chữ trùng.
import { map, setLotBuildup } from './mapEngine.js';
import { planMap } from './planMap.js';
import { gbaFootprintsIn } from './gbaLayer.js';
import { heightAt, loadBuildingHeights } from './bldgHeight.js';
import { buildupHtml, floorsFromHeight, lotBuildupButtonHtml, LOT_BUILDUP_LABEL } from './lotScreen.js';
import { withAssetVersion } from './gbaVersion.js';
import { geodesicAreaM2 } from './workers/lib/measure.js';


const MAX_TILES = 48;
const BUILDUP_PANE = 'lotBuildupPane';
const BUILDUP_Z = 450;
const HATCH_STEP = 7;

let overridesP = null;
let buildupGroup = null;
let buildupHatch = null;
let buildupMap = null;

function asFeature(geom) {
  if (!geom) return null;
  if (geom.type === 'Feature') return geom;
  if (geom.type === 'FeatureCollection') return (geom.features && geom.features[0]) || null;
  if (geom.type === 'Polygon' || geom.type === 'MultiPolygon') {
    return { type: 'Feature', properties: {}, geometry: geom };
  }
  return null;
}

function closeRing(ring) {
  if (!ring.length) return ring;
  const a = ring[0];
  const b = ring[ring.length - 1];
  if (a[0] === b[0] && a[1] === b[1]) return ring;
  return ring.concat([a]);
}

function featureFromRings(rings) {
  const turf = globalThis.turf;
  if (!turf || !rings.length) return null;
  const parts = [];
  let current = null;
  rings.forEach((ring) => {
    const closed = closeRing(ring);
    if (closed.length < 4) return;
    let sum = 0;
    for (let i = 0, j = closed.length - 1; i < closed.length - 1; j = i++) {
      sum += (closed[j][0] - closed[i][0]) * (closed[j][1] + closed[i][1]);
    }
    if (sum <= 0) {
      if (current) parts.push(current);
      current = [closed];
    } else if (current) current.push(closed);
    else parts.push([closed]);
  });
  if (current) parts.push(current);
  try {
    if (parts.length === 1) return turf.polygon(parts[0]);
    if (parts.length > 1) return turf.multiPolygon(parts);
  } catch (e) { /* vòng không khép */ }
  return null;
}

function bboxOf(feature) {
  const turf = globalThis.turf;
  try {
    const box = turf.bbox(feature);
    return { west: box[0], south: box[1], east: box[2], north: box[3] };
  } catch (e) {
    return null;
  }
}

function ringsBbox(rings) {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  rings.forEach((ring) => ring.forEach(([lng, lat]) => {
    if (lng < west) west = lng;
    if (lng > east) east = lng;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  }));
  return [west, south, east, north];
}

function overlaps(a, b) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

function loadOverridePack() {
  const turf = globalThis.turf;
  if (!turf) return Promise.resolve({ parts: [], zones: [] });
  if (!overridesP) {
    const url = withAssetVersion('data/gba/bldg-overrides.geojson');
    overridesP = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }).then((fc) => {
      const parts = [];
      const zones = [];
      (fc.features || []).forEach((f) => {
        if (!f.properties || !f.geometry) return;
        const g = f.geometry;
        const coords = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
        const floors = Number(f.properties.labelFloors);
        coords.forEach((ring) => {
          try {
            let poly = turf.polygon(ring);
            if (turf.rewind) poly = turf.rewind(poly);
            if (geodesicAreaM2(poly) < 80) return;
            if (f.properties.draw) parts.push(poly);
            if (floors > 0) zones.push({ poly, floors, minArea: Number(f.properties.minArea) || 0 });
          } catch (e) { /* vòng hỏng */ }
        });
      });
      return { parts, zones };
    }).catch((err) => {
      overridesP = null;
      throw err;
    });
  }
  return overridesP;
}

function publishedFloors(center, areaM2, zones) {
  const turf = globalThis.turf;
  if (!center || !zones.length) return null;
  const pt = turf.point(center);
  let best = null;
  zones.forEach((z) => {
    if (z.minArea && areaM2 < z.minArea) return;
    try {
      if (turf.booleanPointInPolygon(pt, z.poly) && (best == null || z.floors > best)) best = z.floors;
    } catch (e) { /* điểm ngoài vòng */ }
  });
  return best;
}

function insideOverride(center, extras) {
  const turf = globalThis.turf;
  if (!center || !extras.length) return false;
  const pt = turf.point(center);
  return extras.some((poly) => {
    try { return turf.booleanPointInPolygon(pt, poly); } catch (e) { return false; }
  });
}

function hostMap() {
  if (planMap && planMap.getContainer()?.offsetParent) return planMap;
  return map;
}

function clearLotBuildupMap() {
  if (buildupHatch && buildupMap) {
    try { buildupMap.removeLayer(buildupHatch); } catch (e) { /* đã gỡ */ }
  }
  if (buildupGroup && buildupMap) {
    try { buildupMap.removeLayer(buildupGroup); } catch (e) { /* đã gỡ */ }
  }
  buildupHatch = null;
  buildupGroup = null;
  buildupMap = null;
  try { window.__maplibreClearBuildup?.(); } catch { /* */ }
}

let OutsideHatch = null;

function outsideHatchClass() {
  const L = globalThis.L;
  if (!L) return null;
  if (OutsideHatch) return OutsideHatch;
  OutsideHatch = L.Layer.extend({
    initialize(geoms) { this._geoms = geoms || []; },
    onAdd(host) {
      if (!host.getPane(BUILDUP_PANE)) {
        const pane = host.createPane(BUILDUP_PANE);
        pane.style.zIndex = String(BUILDUP_Z);
        pane.style.pointerEvents = 'none';
      }
      this._canvas = document.createElement('canvas');
      this._canvas.className = 'lot-buildup-hatch';
      this._canvas.style.pointerEvents = 'none';
      host.getPane(BUILDUP_PANE).appendChild(this._canvas);
      this._ctx = this._canvas.getContext('2d');
      host.on('move zoom viewreset resize zoomend moveend', this._paint, this);
      this._paint();
    },
    onRemove(host) {
      host.off('move zoom viewreset resize zoomend moveend', this._paint, this);
      if (this._raf) cancelAnimationFrame(this._raf);
      this._raf = 0;
      this._canvas?.remove();
      this._canvas = null;
      this._ctx = null;
    },
    _paint() {
      if (!this._map || !this._canvas) return;
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => {
        this._raf = 0;
        this._draw();
      });
    },
    _draw() {
      const host = this._map;
      const canvas = this._canvas;
      if (!host || !canvas) return;
      const size = host.getSize();
      const origin = host.containerPointToLayerPoint([0, 0]);
      L.DomUtil.setPosition(canvas, origin);
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(size.x));
      const h = Math.max(1, Math.round(size.y));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      const ctx = this._ctx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const toPx = (coord) => {
        const p = host.latLngToLayerPoint([coord[1], coord[0]]);
        return { x: p.x - origin.x, y: p.y - origin.y };
      };
      ctx.strokeStyle = '#ef4444';
      ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'square';
      (this._geoms || []).forEach((geom) => {
        const polys = geom?.type === 'Polygon' ? [geom.coordinates]
          : geom?.type === 'MultiPolygon' ? geom.coordinates : [];
        if (!polys.length) return;
        ctx.save();
        ctx.beginPath();
        polys.forEach((poly) => {
          poly.forEach((ring) => {
            ring.forEach((coord, i) => {
              const p = toPx(coord);
              if (i === 0) ctx.moveTo(p.x, p.y);
              else ctx.lineTo(p.x, p.y);
            });
            ctx.closePath();
          });
        });
        ctx.fill('evenodd');
        ctx.clip('evenodd');
        for (let x = -h; x < w + h; x += HATCH_STEP) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x - h, h);
          ctx.stroke();
        }
        ctx.restore();
      });
    }
  });
  return OutsideHatch;
}

function paintBuildup(insides, outsides) {
  clearLotBuildupMap();
  const L = globalThis.L;
  const host = hostMap();
  if ((!L || !host) && window.__qhMapEngine === 'maplibre') {
    try {
      window.__maplibrePaintBuildup?.(insides, outsides);
    } catch { /* */ }
    return;
  }
  if (!L || !host) return;
  if (!host.getPane(BUILDUP_PANE)) {
    const pane = host.createPane(BUILDUP_PANE);
    pane.style.zIndex = String(BUILDUP_Z);
    pane.style.pointerEvents = 'none';
  }
  const group = L.featureGroup();
  insides.forEach((f) => {
    L.geoJSON(f, {
      pane: BUILDUP_PANE,
      interactive: false,
      style: {
        color: '#0ea5e9', weight: 1.4, opacity: 1,
        fillColor: '#38bdf8', fillOpacity: 0.5
      }
    }).addTo(group);
  });
  group.addTo(host);
  buildupGroup = group;
  buildupMap = host;
  const outGeoms = outsides.map((f) => f.geometry || f).filter(Boolean);
  const Hatch = outsideHatchClass();
  if (outGeoms.length && Hatch) {
    buildupHatch = new Hatch(outGeoms);
    host.addLayer(buildupHatch);
  }
}

async function measure(lotFeature, polys, heights, heightReady, zones) {
  const turf = globalThis.turf;
  let footM2 = 0;
  let outM2 = 0;
  let count = 0;
  let gfaM2 = 0;
  let missingHeight = 0;
  let knownArea = 0;
  let maxF = null;
  let minM = null;
  let maxM = null;
  const insides = [];
  const outsides = [];
  for (let i = 0; i < polys.length; i++) {
    const poly = polys[i];
    let clipped = null;
    let outside = null;
    try { clipped = turf.intersect(poly, lotFeature); } catch (e) { clipped = null; }
    try { outside = turf.difference(poly, lotFeature); } catch (e) { outside = null; }
    if (outside) {
      const outArea = geodesicAreaM2(outside);
      if (outArea >= 0.5) {
        outM2 += outArea;
        outsides.push(outside);
      }
    }
    if (!clipped) continue;
    const area = geodesicAreaM2(clipped);
    if (!(area >= 0.5)) continue;
    insides.push(clipped);
    count += 1;
    footM2 += area;
    let center = null;
    try { center = turf.centroid(poly).geometry.coordinates; } catch (e) { center = null; }
    const meters = heightReady && center ? heightAt(center[0], center[1], heights) : null;
    if (meters > 0) {
      if (minM == null || meters < minM) minM = meters;
      if (maxM == null || meters > maxM) maxM = meters;
    }
    const published = center ? publishedFloors(center, geodesicAreaM2(poly), zones) : null;
    const storey = published != null ? published : floorsFromHeight(meters);
    if (storey == null) {
      if (heightReady) missingHeight += 1;
      continue;
    }
    if (maxF == null || storey > maxF) maxF = storey;
    knownArea += area;
    gfaM2 += area * storey;
    if (i % 250 === 249) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return {
    footM2,
    outM2,
    count,
    gfaM2,
    missingHeight,
    maxF,
    meanF: knownArea > 0 ? gfaM2 / knownArea : null,
    minM,
    maxM,
    insides,
    outsides
  };
}

async function compute(lot) {
  const turf = globalThis.turf;
  const feature = asFeature(lot && lot.geometry);
  if (!turf || !feature) return { html: '<span>Không có ranh lô để đối chiếu.</span>' };
  const box = bboxOf(feature);
  if (!box) return { html: '<span>Không tính được diện tích lô.</span>' };
  const lotM2 = geodesicAreaM2(feature);
  let pack;
  try {
    pack = await gbaFootprintsIn(box);
  } catch (e) {
    return { html: '<span>Chưa tải được dấu chân công trình.</span>' };
  }
  if (pack.tiles > MAX_TILES) {
    return {
      html: `<span>Lô phủ ${pack.tiles} ô bản đồ. Chỉ cắt dấu chân khi lô nằm trong ${MAX_TILES} ô mức 16.</span>`
    };
  }
  let extras = [];
  let zones = [];
  try {
    const ov = await loadOverridePack();
    extras = ov.parts;
    zones = ov.zones;
  } catch (e) { extras = []; zones = []; }
  const lotBox = [box.west, box.south, box.east, box.north];
  const extraHits = extras.filter((poly) => {
    const b = bboxOf(poly);
    return b && overlaps([b.west, b.south, b.east, b.north], lotBox);
  });
  const polys = extraHits.slice();
  const seen = new Set();
  pack.features.forEach((item) => {
    if (!overlaps(ringsBbox(item.rings), lotBox)) return;
    const poly = featureFromRings(item.rings);
    if (!poly) return;
    let center = null;
    try { center = turf.centroid(poly).geometry.coordinates; } catch (e) { center = null; }
    if (center) {
      const key = `${center[0].toFixed(5)}|${center[1].toFixed(5)}`;
      if (seen.has(key)) return;
      seen.add(key);
      if (insideOverride(center, extraHits)) return;
    }
    let hit = false;
    try { hit = turf.booleanIntersects(poly, feature); } catch (e) { hit = false; }
    if (!hit) return;
    polys.push(poly);
  });
  let heights = null;
  let heightReady = true;
  try {
    heights = await loadBuildingHeights();
  } catch (e) {
    heightReady = false;
  }
  const measured = await measure(feature, polys, heights, heightReady, zones);
  paintBuildup(measured.insides, measured.outsides);
  return {
    html: buildupHtml({
      lotM2,
      ...measured,
      heightReady,
      plan: lot.plan || null
    }),
    insides: measured.insides,
    outsides: measured.outsides
  };
}

const LOADING = 'Đang đối chiếu dấu chân công trình…';

function relayout(popup) {
  try {
    if (typeof popup._updateLayout === 'function') popup._updateLayout();
    if (typeof popup._updatePosition === 'function') popup._updatePosition();
  } catch (e) { /* thẻ đã đóng */ }
}

function stopMapClick(e) {
  e.preventDefault();
  e.stopPropagation();
  globalThis.L?.DomEvent?.stop(e);
}

function hasBuildupIcon(root) {
  return !!root.querySelector('.pp-buildup-btn, a[data-lot-buildup-run]');
}

function buildupSlot(root) {
  let el = root.querySelector('[data-lot-buildup]');
  if (!el) {
    el = document.createElement('div');
    el.className = 'lot-buildup';
    el.setAttribute('data-lot-buildup', '');
    root.querySelector('.pp, .cad-id.pp, .qhc-pop')?.appendChild(el) || root.appendChild(el);
  }
  // Chỉ popup không có hàng icon (QHCT tĩnh) mới cần nút chữ.
  if (!hasBuildupIcon(root) && !el.querySelector('[data-lot-buildup-run]')) {
    el.innerHTML = lotBuildupButtonHtml();
  }
  return el;
}

function setBuildupPressed(root, on) {
  root.querySelectorAll('[data-lot-buildup-run]').forEach((b) => {
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    const tip = on ? 'Tắt mật độ xây dựng thực tế' : LOT_BUILDUP_LABEL;
    b.title = tip;
    b.setAttribute('aria-label', tip);
  });
}

function clearBuildupPanel(root, el) {
  clearLotBuildupMap();
  delete el.dataset.open;
  delete el.dataset.running;
  delete el.dataset.token;
  el.innerHTML = hasBuildupIcon(root) ? '' : lotBuildupButtonHtml();
  setBuildupPressed(root, false);
}

/**
 * Gắn nút mật độ. Thẻ thửa (#cadParcelCard) tái sử dụng DOM: giữ một listener,
 * mỗi lần mở chỉ cập nhật lot (_qhLotBuildup) — không khóa geometry lần đầu.
 * Bấm lần nữa khi đang mở / đang tải → tắt bảng và lớp bản đồ.
 */
export function attachLotBuildup(popup, lot) {
  const arm = () => {
    const root = popup.getElement();
    if (!root) return;
    root._qhLotBuildup = lot;
    buildupSlot(root);
    if (root.dataset.buildupArmed === '1') return;
    root.dataset.buildupArmed = '1';
    const run = (e) => {
      const btn = e.target.closest?.('[data-lot-buildup-run]');
      if (!btn || !root.contains(btn)) return;
      stopMapClick(e);
      const current = root._qhLotBuildup;
      const el = buildupSlot(root);
      if (el.dataset.open === '1' || el.dataset.running === '1') {
        clearBuildupPanel(root, el);
        relayout(popup);
        return;
      }
      if (!current?.geometry) {
        el.textContent = 'Đang tải hình thửa…';
        relayout(popup);
        return;
      }
      el.dataset.running = '1';
      const token = `${Date.now()}-${Math.random()}`;
      el.dataset.token = token;
      el.textContent = LOADING;
      setBuildupPressed(root, true);
      clearLotBuildupMap();
      relayout(popup);
      const alive = () => popup.isOpen?.() !== false && el.isConnected && el.dataset.token === token;
      compute(current).then((result) => {
        if (!alive()) return;
        el.innerHTML = typeof result === 'string' ? result : result.html;
        el.dataset.open = '1';
        delete el.dataset.running;
        setBuildupPressed(root, true);
        relayout(popup);
      }).catch(() => {
        if (!alive()) return;
        delete el.dataset.running;
        delete el.dataset.open;
        const retry = hasBuildupIcon(root) ? '' : lotBuildupButtonHtml();
        el.innerHTML = `<span class="is-miss pp-sub">Chưa đối chiếu được dấu chân công trình.</span>${retry}`;
        setBuildupPressed(root, false);
        relayout(popup);
      });
    };
    // Capture: nút icon (makeBtn / L.DomEvent.disableClickPropagation) chặn bubble.
    root.addEventListener('click', run, true);
    popup.on?.('remove', () => {
      clearLotBuildupMap();
      if (root.isConnected) setBuildupPressed(root, false);
    });
  };
  // Đợi hàng icon gắn xong rồi mới quyết định có cần nút chữ không.
  const schedule = () => requestAnimationFrame(arm);
  if (popup.getElement()) schedule();
  else popup.once('add', schedule);
}

export { clearLotBuildupMap };

export function initLotBuildup() {
  setLotBuildup(attachLotBuildup);
}
