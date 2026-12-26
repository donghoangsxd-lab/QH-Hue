/**
 * Lớp vẽ / thao tác admin trên MapLibre (parity Leaflet: tuyến, pixel dân cư,
 * hàng chờ, chấm tem, mật độ, kéo đỉnh, scan SDD, cờ đảo, thửa HT).
 */
import { state } from '../state.js';
import { lotMissingStampAttrs } from '../landStamp.js';
import { landPatternKey } from '../tt16Symbols.js';
import { planningQueryLayers } from './planning.js';
import {
  mapGl, mlLib, mlReady, emptyFc, ensureGeoJson, setSourceData, setLayerVis,
  latLngOf, centroidOfGeom, fitLngLats
} from './hostGl.js';

const SRC = {
  roads: 'ml-admin-roads',
  roadDraft: 'ml-admin-road-draft',
  pop: 'ml-admin-pop',
  popDraft: 'ml-admin-pop-draft',
  preview: 'ml-review-preview',
  stamp: 'ml-stamp-dots',
  buildupIn: 'ml-buildup-in',
  buildupOut: 'ml-buildup-out',
  lotOver: 'ml-lot-over',
  parcelInfra: 'ml-parcel-infra',
  shape: 'ml-lot-shape',
  csd: 'ml-csd-proof',
  bldg: 'ml-bldg-add',
  bldgDraft: 'ml-bldg-draft'
};

const markerBags = new Map();
const scanImgs = new Map();
let scanSync = null;
let islandMarkers = [];
let shapeSession = null;
let stampBound = false;
let adminClickBound = false;
let moveHandlers = new Map();

function map() {
  return mapGl();
}

function ensureAdminLayers() {
  const m = map();
  if (!m) return null;
  ensureGeoJson(m, SRC.roads, [
    { id: 'ml-admin-roads-casing', type: 'line', source: SRC.roads, paint: { 'line-color': '#020617', 'line-width': 7, 'line-opacity': 0.45 } },
    { id: 'ml-admin-roads-line', type: 'line', source: SRC.roads, paint: { 'line-color': ['coalesce', ['get', 'color'], '#60a5fa'], 'line-width': 4 } }
  ]);
  ensureGeoJson(m, SRC.roadDraft, [
    { id: 'ml-admin-road-draft-line', type: 'line', source: SRC.roadDraft, paint: { 'line-color': ['coalesce', ['get', 'color'], '#60a5fa'], 'line-width': 4, 'line-dasharray': [2, 1.4] } }
  ]);
  ensureGeoJson(m, SRC.pop, [
    { id: 'ml-admin-pop-fill', type: 'fill', source: SRC.pop, paint: { 'fill-color': ['coalesce', ['get', 'color'], '#f87171'], 'fill-opacity': 0.18 } },
    { id: 'ml-admin-pop-line', type: 'line', source: SRC.pop, paint: { 'line-color': ['coalesce', ['get', 'color'], '#f87171'], 'line-width': 2 } }
  ]);
  ensureGeoJson(m, SRC.popDraft, [
    { id: 'ml-admin-pop-draft-fill', type: 'fill', source: SRC.popDraft, paint: { 'fill-color': ['coalesce', ['get', 'color'], '#f87171'], 'fill-opacity': 0.25 } },
    { id: 'ml-admin-pop-draft-line', type: 'line', source: SRC.popDraft, paint: { 'line-color': ['coalesce', ['get', 'color'], '#f87171'], 'line-width': 2, 'line-dasharray': [2, 1.2] } },
    { id: 'ml-admin-pop-draft-pt', type: 'circle', source: SRC.popDraft, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 4, 'circle-color': '#0f172a', 'circle-stroke-width': 2, 'circle-stroke-color': ['coalesce', ['get', 'color'], '#f87171'] } }
  ]);
  ensureGeoJson(m, SRC.preview, [
    { id: 'ml-review-preview-fill', type: 'fill', source: SRC.preview, paint: { 'fill-color': ['coalesce', ['get', 'fill'], '#fdba74'], 'fill-opacity': ['coalesce', ['get', 'fillOpacity'], 0.35] } },
    { id: 'ml-review-preview-line', type: 'line', source: SRC.preview, paint: { 'line-color': ['coalesce', ['get', 'line'], '#b45309'], 'line-width': ['coalesce', ['get', 'weight'], 2] } },
    { id: 'ml-review-preview-pt', type: 'circle', source: SRC.preview, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 6, 'circle-color': '#fb923c', 'circle-stroke-width': 2, 'circle-stroke-color': '#9a3412' } }
  ]);
  ensureGeoJson(m, SRC.stamp, [
    { id: 'ml-stamp-dots', type: 'circle', source: SRC.stamp, paint: { 'circle-radius': 5, 'circle-color': '#ef4444', 'circle-stroke-width': 1.5, 'circle-stroke-color': '#ffffff' } }
  ]);
  ensureGeoJson(m, SRC.buildupIn, [
    { id: 'ml-buildup-in-fill', type: 'fill', source: SRC.buildupIn, paint: { 'fill-color': '#38bdf8', 'fill-opacity': 0.5 } },
    { id: 'ml-buildup-in-line', type: 'line', source: SRC.buildupIn, paint: { 'line-color': '#0ea5e9', 'line-width': 1.4 } }
  ]);
  ensureGeoJson(m, SRC.buildupOut, [
    { id: 'ml-buildup-out-fill', type: 'fill', source: SRC.buildupOut, paint: { 'fill-color': '#ef4444', 'fill-opacity': 0.18 } },
    { id: 'ml-buildup-out-line', type: 'line', source: SRC.buildupOut, paint: { 'line-color': '#b91c1c', 'line-width': 1, 'line-dasharray': [1.2, 1.2] } }
  ]);
  ensureGeoJson(m, SRC.lotOver, [
    { id: 'ml-lot-over', type: 'circle', source: SRC.lotOver, paint: { 'circle-radius': 12, 'circle-color': '#fecaca', 'circle-opacity': 0.55, 'circle-stroke-width': 3, 'circle-stroke-color': '#b91c1c' } }
  ]);
  ensureGeoJson(m, SRC.parcelInfra, [
    { id: 'ml-parcel-infra-fill', type: 'fill', source: SRC.parcelInfra, paint: { 'fill-color': ['coalesce', ['get', 'color'], '#38bdf8'], 'fill-opacity': ['coalesce', ['get', 'opacity'], 0.28] } },
    { id: 'ml-parcel-infra-line', type: 'line', source: SRC.parcelInfra, paint: { 'line-color': ['coalesce', ['get', 'color'], '#38bdf8'], 'line-width': 2 } }
  ]);
  ensureGeoJson(m, SRC.shape, [
    { id: 'ml-lot-shape-fill', type: 'fill', source: SRC.shape, paint: { 'fill-color': '#fde047', 'fill-opacity': 0.18 } },
    { id: 'ml-lot-shape-line', type: 'line', source: SRC.shape, paint: { 'line-color': '#fde047', 'line-width': 2.5, 'line-dasharray': [2, 1.2] } }
  ]);
  ensureGeoJson(m, SRC.bldg, [
    { id: 'ml-bldg-add-fill', type: 'fill', source: SRC.bldg, paint: { 'fill-color': ['coalesce', ['get', 'fill'], '#9a3412'], 'fill-opacity': ['coalesce', ['get', 'fillOpacity'], 0.35] } },
    { id: 'ml-bldg-add-line', type: 'line', source: SRC.bldg, paint: { 'line-color': ['coalesce', ['get', 'line'], '#9a3412'], 'line-width': 2 } }
  ]);
  ensureGeoJson(m, SRC.bldgDraft, [
    { id: 'ml-bldg-draft-fill', type: 'fill', source: SRC.bldgDraft, paint: { 'fill-color': '#fb923c', 'fill-opacity': 0.2 } },
    { id: 'ml-bldg-draft-line', type: 'line', source: SRC.bldgDraft, paint: { 'line-color': '#ea580c', 'line-width': 2, 'line-dasharray': [2, 1.4] } },
    { id: 'ml-bldg-draft-pt', type: 'circle', source: SRC.bldgDraft, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#9a3412', 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' } }
  ]);
  ensureGeoJson(m, SRC.csd, [
    { id: 'ml-csd-mask', type: 'fill', source: SRC.csd, filter: ['==', ['get', 'role'], 'mask'], paint: { 'fill-color': '#020617', 'fill-opacity': 0.5 } },
    { id: 'ml-csd-ward', type: 'line', source: SRC.csd, filter: ['==', ['get', 'role'], 'ward'], paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [1, 2] } },
    { id: 'ml-csd-exist', type: 'line', source: SRC.csd, filter: ['==', ['get', 'role'], 'exist'], paint: { 'line-color': ['coalesce', ['get', 'color'], '#38bdf8'], 'line-width': 1.2, 'line-dasharray': [2, 2] } },
    { id: 'ml-csd-net-fill', type: 'fill', source: SRC.csd, filter: ['==', ['get', 'role'], 'net'], paint: { 'fill-color': '#22d3ee', 'fill-opacity': 0.08 } },
    { id: 'ml-csd-net-line', type: 'line', source: SRC.csd, filter: ['==', ['get', 'role'], 'net'], paint: { 'line-color': '#22d3ee', 'line-width': 2 } },
    { id: 'ml-csd-cand', type: 'line', source: SRC.csd, filter: ['==', ['get', 'role'], 'cand'], paint: { 'line-color': '#facc15', 'line-width': 3, 'line-dasharray': [3, 2] } },
    { id: 'ml-csd-pt', type: 'circle', source: SRC.csd, filter: ['==', ['get', 'role'], 'pt'], paint: { 'circle-radius': 7, 'circle-color': ['coalesce', ['get', 'color'], '#facc15'], 'circle-stroke-width': 2, 'circle-stroke-color': '#0f172a' } }
  ]);
  return m;
}

function clearMarkers(key) {
  const bag = markerBags.get(key) || [];
  bag.forEach((mk) => { try { mk.remove(); } catch { /* */ } });
  markerBags.set(key, []);
}

function addMarker(key, lng, lat, className, title, handlers = {}) {
  const m = map();
  const ML = mlLib();
  if (!m || !ML?.Marker) return null;
  const el = document.createElement('div');
  el.className = className;
  if (title) el.title = title;
  const mk = new ML.Marker({ element: el, draggable: !!handlers.drag, anchor: 'center' })
    .setLngLat([lng, lat])
    .addTo(m);
  if (handlers.drag) {
    mk.on('dragstart', () => handlers.dragstart?.(mk.getLngLat()));
    mk.on('drag', () => handlers.drag?.(mk.getLngLat()));
    mk.on('dragend', () => handlers.dragend?.(mk.getLngLat()));
  }
  if (handlers.click) el.addEventListener('click', (ev) => { ev.stopPropagation(); handlers.click(); });
  if (handlers.contextmenu) {
    el.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      handlers.contextmenu();
    });
  }
  const bag = markerBags.get(key) || [];
  bag.push(mk);
  markerBags.set(key, bag);
  return mk;
}

export function setAdminCursor(on) {
  const m = map();
  const canvas = m?.getCanvas?.();
  if (canvas) canvas.style.cursor = on ? 'crosshair' : '';
}

export function setAdminPanEnabled(on) {
  const m = map();
  if (!m?.dragPan) return;
  if (on) m.dragPan.enable();
  else m.dragPan.disable();
}

export function bindGlMove(key, fn) {
  const m = map();
  if (!m || typeof fn !== 'function') return;
  unbindGlMove(key);
  const wrap = (e) => fn(latLngOf(e), e);
  m.on('mousemove', wrap);
  moveHandlers.set(key, wrap);
}

export function unbindGlMove(key) {
  const m = map();
  const wrap = moveHandlers.get(key);
  if (m && wrap) {
    try { m.off('mousemove', wrap); } catch { /* */ }
  }
  moveHandlers.delete(key);
}

export function zoomGl() {
  return map()?.getZoom?.() || 0;
}

export function fitLatLngPairs(latlngs) {
  const pairs = (latlngs || []).map((ll) => (Array.isArray(ll) ? [ll[1], ll[0]] : [ll.lng, ll.lat]));
  fitLngLats(map(), pairs, { maxZoom: 18, padding: 40 });
}

function lineFeat(latlngs, props = {}) {
  return {
    type: 'Feature',
    properties: props,
    geometry: { type: 'LineString', coordinates: (latlngs || []).map((ll) => [ll[1] ?? ll.lng, ll[0] ?? ll.lat]) }
  };
}

export function paintCustomRoadsGl(roads, editingId, types) {
  const m = ensureAdminLayers();
  if (!m) return;
  const features = [];
  (roads || []).forEach((r) => {
    const latlngs = [];
    for (let i = 0; i < r.flat.length; i += 2) latlngs.push([r.flat[i], r.flat[i + 1]]);
    const t = (types && types[r.g]) || { color: '#60a5fa' };
    features.push(lineFeat(latlngs, {
      id: r.id,
      color: r.id === editingId ? '#94a3b8' : t.color,
      name: r.name || ''
    }));
  });
  setSourceData(m, SRC.roads, { type: 'FeatureCollection', features });
  setLayerVis(m, ['ml-admin-roads-casing', 'ml-admin-roads-line'], true);
}

export function clearCustomRoadsGl() {
  const m = map();
  if (!m) return;
  setSourceData(m, SRC.roads, emptyFc());
  setSourceData(m, SRC.roadDraft, emptyFc());
  clearMarkers('road');
}

export function paintRoadDraftGl(vertices, color, guide) {
  const m = ensureAdminLayers();
  if (!m) return;
  const features = [];
  if (vertices?.length >= 2) {
    features.push(lineFeat(vertices.map((v) => [v.lat, v.lng]), { color }));
  }
  if (guide && vertices?.length) {
    const last = vertices[vertices.length - 1];
    features.push(lineFeat([[last.lat, last.lng], [guide.lat, guide.lng]], { color }));
  }
  setSourceData(m, SRC.roadDraft, { type: 'FeatureCollection', features });
}

export function bindRoadDraftMarkers(vertices, color, handlers) {
  clearMarkers('road');
  (vertices || []).forEach((v, i) => {
    addMarker('road', v.lng, v.lat, `road-vtx${v.node ? ' snapped' : ''}`, `Đỉnh ${i + 1}`, {
      drag: true,
      dragstart: () => handlers.vertexStart?.(i),
      drag: (ll) => handlers.vertexDrag?.(i, { lat: ll.lat, lng: ll.lng }),
      dragend: () => handlers.vertexEnd?.(i),
      contextmenu: () => handlers.vertexDelete?.(i)
    });
    const next = vertices[i + 1];
    if (!next) return;
    addMarker('road', (v.lng + next.lng) / 2, (v.lat + next.lat) / 2, 'road-mid', 'Kéo hoặc bấm để thêm đỉnh', {
      drag: true,
      dragstart: () => handlers.midStart?.(i),
      drag: (ll) => handlers.midDrag?.(i, { lat: ll.lat, lng: ll.lng }),
      dragend: () => handlers.midEnd?.(i),
      click: () => handlers.midClick?.(i)
    });
  });
}

export function paintPopEditsGl(edits, ops) {
  const m = ensureAdminLayers();
  if (!m) return;
  const features = (edits || []).map((e) => {
    const o = (ops && ops[e.op]) || { color: '#f87171' };
    const rings = [e.ring, ...(e.holes || [])];
    return {
      type: 'Feature',
      properties: { color: o.color, name: e.name || '' },
      geometry: { type: 'Polygon', coordinates: rings }
    };
  });
  setSourceData(m, SRC.pop, { type: 'FeatureCollection', features });
  setLayerVis(m, ['ml-admin-pop-fill', 'ml-admin-pop-line'], true);
}

export function clearPopEditsGl() {
  const m = map();
  if (!m) return;
  setSourceData(m, SRC.pop, emptyFc());
  setSourceData(m, SRC.popDraft, emptyFc());
}

export function paintPopDraftGl({ tool, vertices, merged, stroke, color }) {
  const m = ensureAdminLayers();
  if (!m) return;
  const features = [];
  if (tool === 'brush') {
    const geoms = [];
    if (merged?.geometry) geoms.push(merged.geometry);
    else if (merged?.type === 'FeatureCollection') (merged.features || []).forEach((f) => f.geometry && geoms.push(f.geometry));
    geoms.forEach((g) => features.push({ type: 'Feature', properties: { color }, geometry: g }));
    if (stroke?.length) {
      features.push(lineFeat(stroke.map((p) => [p.lat, p.lng]), { color }));
    }
  } else {
    (vertices || []).forEach((v) => {
      features.push({ type: 'Feature', properties: { color }, geometry: { type: 'Point', coordinates: [v.lng, v.lat] } });
    });
    if (vertices?.length >= 3) {
      const ring = [...vertices.map((v) => [v.lng, v.lat]), [vertices[0].lng, vertices[0].lat]];
      features.push({ type: 'Feature', properties: { color }, geometry: { type: 'Polygon', coordinates: [ring] } });
    } else if (vertices?.length === 2) {
      features.push(lineFeat(vertices.map((v) => [v.lat, v.lng]), { color }));
    }
  }
  setSourceData(m, SRC.popDraft, { type: 'FeatureCollection', features });
}

export function showReviewPreviewGl(fc) {
  const m = ensureAdminLayers();
  if (!m) return;
  const features = (fc?.features || []).map((f) => {
    const red = f.properties && f.properties._mau === 'do';
    const cut = red && f.properties._status === 'cat';
    return {
      ...f,
      properties: {
        ...(f.properties || {}),
        fill: red ? '#f87171' : '#fdba74',
        fillOpacity: red ? (cut ? 0.12 : 0.45) : 0.35,
        line: red ? '#dc2626' : '#b45309',
        weight: red && cut ? 3 : 2
      }
    };
  });
  setSourceData(m, SRC.preview, { type: 'FeatureCollection', features });
  const coords = [];
  features.forEach((f) => {
    const g = f.geometry;
    if (!g) return;
    if (g.type === 'Point') coords.push(g.coordinates);
    else if (g.type === 'LineString') coords.push(...g.coordinates);
    else if (g.type === 'Polygon') coords.push(...(g.coordinates[0] || []));
    else if (g.type === 'MultiPolygon') (g.coordinates || []).forEach((p) => coords.push(...(p[0] || [])));
  });
  if (coords.length) fitLngLats(m, coords, { padding: 48, maxZoom: 18 });
}

export function clearReviewPreviewGl() {
  const m = map();
  if (m) setSourceData(m, SRC.preview, emptyFc());
}

export function paintBuildupGl(insides, outsides) {
  const m = ensureAdminLayers();
  if (!m) return;
  const inn = (insides || []).map((f) => (f.type === 'Feature' ? f : { type: 'Feature', properties: {}, geometry: f.geometry || f }));
  const out = (outsides || []).map((f) => (f.type === 'Feature' ? f : { type: 'Feature', properties: {}, geometry: f.geometry || f }));
  setSourceData(m, SRC.buildupIn, { type: 'FeatureCollection', features: inn });
  setSourceData(m, SRC.buildupOut, { type: 'FeatureCollection', features: out });
}

export function clearBuildupGl() {
  const m = map();
  if (!m) return;
  setSourceData(m, SRC.buildupIn, emptyFc());
  setSourceData(m, SRC.buildupOut, emptyFc());
}

export function markLotOverGl(lat, lng) {
  const m = ensureAdminLayers();
  if (!m) return;
  setSourceData(m, SRC.lotOver, {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [lng, lat] } }]
  });
}

export function clearLotOverGl() {
  const m = map();
  if (m) setSourceData(m, SRC.lotOver, emptyFc());
}

export function paintParcelInfraGl(rows, colors) {
  const m = ensureAdminLayers();
  if (!m) return;
  const features = (rows || []).filter((r) => r?.geometry).map((r) => ({
    type: 'Feature',
    properties: {
      color: (colors && colors[r.loai]) || '#38bdf8',
      opacity: r.tinhTrang === 'ngung' ? 0.08 : 0.28
    },
    geometry: r.geometry
  }));
  setSourceData(m, SRC.parcelInfra, { type: 'FeatureCollection', features });
}

function stampProps(props = {}) {
  return {
    // Tên lô trên tile (`n` / `ten_lo`) không phải ký hiệu tem — khớp Leaflet `lotMissingStampAttrs`.
    lotCode: props.lotCode || props.ky_hieu || props.kyHieu || props.KyHieu || '',
    floors: props.tang_cao || props.TangCao || props.floors || '',
    coverage: props.mat_do_xd || props.MatDoXD || props.coverage || '',
    far: props.he_so_sd || props.HeSoSDD || props.far || '',
    plan: {
      floors: props.tang_cao || props.TangCao || props.floors,
      coverage: props.mat_do_xd || props.MatDoXD || props.coverage,
      far: props.he_so_sd || props.HeSoSDD || props.far
    },
    layer: props.layer_goc || props.l || props.loai_dat || '',
    name: props.n || props.ten_lo || props.name || ''
  };
}

function lotNeedsStamp(props, source) {
  if (props?.ph === 'HT' || props?.trang_thai === 'hien_trang') return false;
  const p = stampProps(props);
  if (landPatternKey(p.layer, p.name) === 'GT') return false;
  const src = String(source || '');
  const qhpk = /qhpk/i.test(src);
  const qhct = /qhct/i.test(src);
  if (!qhpk && !qhct) return false;
  return lotMissingStampAttrs(p);
}

function refreshStampDots() {
  const m = ensureAdminLayers();
  if (!m) return;
  const admin = state.currentUserRole === 'ADMIN' && !!state.authToken;
  if (!admin) {
    setSourceData(m, SRC.stamp, emptyFc());
    setLayerVis(m, ['ml-stamp-dots'], false);
    return;
  }
  const layers = (typeof planningQueryLayers === 'function' ? planningQueryLayers() : [])
    .filter((id) => m.getLayer(id));
  let feats = [];
  try { feats = m.queryRenderedFeatures({ layers }) || []; } catch { feats = []; }
  const seen = new Set();
  const points = [];
  feats.forEach((f) => {
    if (!lotNeedsStamp(f.properties, f.source)) return;
    const c = centroidOfGeom(f.geometry);
    if (!c) return;
    const key = `${f.source}|${f.id ?? f.properties?.i ?? ''}|${c.lng.toFixed(5)}|${c.lat.toFixed(5)}`;
    if (seen.has(key)) return;
    seen.add(key);
    points.push({
      type: 'Feature',
      properties: { ...(f.properties || {}), _src: f.source, _id: f.id },
      geometry: { type: 'Point', coordinates: [c.lng, c.lat] }
    });
  });
  setSourceData(m, SRC.stamp, { type: 'FeatureCollection', features: points });
  setLayerVis(m, ['ml-stamp-dots'], true);
}

export function initStampDotsGl() {
  const m = map();
  if (!m || stampBound) return;
  stampBound = true;
  ensureAdminLayers();
  const bump = () => { try { refreshStampDots(); } catch { /* */ } };
  m.on('moveend', bump);
  m.on('idle', bump);
  document.addEventListener('qh-admin-changed', bump);
  m.on('click', 'ml-stamp-dots', (e) => {
    const f = e.features && e.features[0];
    if (!f) return;
    e.preventDefault?.();
    const api = window.__maplibreLots?.api;
    try {
      const layers = (typeof planningQueryLayers === 'function' ? planningQueryLayers() : []).filter((id) => m.getLayer(id));
      const hits = m.queryRenderedFeatures(e.point, { layers }) || [];
      if (hits[0]) api?.selectFeature?.(hits[0]);
    } catch { /* */ }
  });
  bump();
}

function toPolys(geom) {
  const list = geom?.type === 'Polygon' ? [geom.coordinates] : geom?.type === 'MultiPolygon' ? geom.coordinates : [];
  return list.map((rings) => rings.map((ring) => {
    const pts = ring.map((c) => [Number(c[0]), Number(c[1])]);
    const a = pts[0];
    const b = pts[pts.length - 1];
    if (pts.length > 1 && a && b && a[0] === b[0] && a[1] === b[1]) pts.pop();
    return pts;
  }));
}

function toGeometry(polys) {
  const closed = polys.map((rings) => rings.map((ring) => [...ring.map((c) => [c[0], c[1]]), [ring[0][0], ring[0][1]]]));
  return closed.length === 1 ? { type: 'Polygon', coordinates: closed[0] } : { type: 'MultiPolygon', coordinates: closed };
}

function paintShape(polys) {
  const m = ensureAdminLayers();
  if (!m) return;
  const geometry = toGeometry(polys);
  setSourceData(m, SRC.shape, { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry }] });
}

export function startShapeEditGl(geometry, onChange) {
  stopShapeEditGl();
  const m = ensureAdminLayers();
  if (!m) return null;
  let polys = toPolys(geometry);
  let stopped = false;
  const emit = () => { if (!stopped) onChange?.(toGeometry(polys)); };
  const render = () => {
    if (stopped) return;
    clearMarkers('shape');
    paintShape(polys);
    polys.forEach((rings) => rings.forEach((ring) => {
      ring.forEach((c, i) => {
        const next = ring[(i + 1) % ring.length];
        addMarker('shape', (c[0] + next[0]) / 2, (c[1] + next[1]) / 2, 'road-mid', 'Kéo hoặc bấm để thêm đỉnh', {
          drag: true,
          dragstart: (ll) => { ring.splice(i + 1, 0, [ll.lng, ll.lat]); },
          drag: (ll) => {
            const added = ring[i + 1];
            if (!added) return;
            added[0] = ll.lng;
            added[1] = ll.lat;
            paintShape(polys);
            emit();
          },
          dragend: () => { render(); emit(); },
          click: () => {
            ring.splice(i + 1, 0, [(c[0] + next[0]) / 2, (c[1] + next[1]) / 2]);
            render();
            emit();
          }
        });
        addMarker('shape', c[0], c[1], 'road-vtx', `Đỉnh ${i + 1}`, {
          drag: true,
          drag: (ll) => {
            c[0] = ll.lng;
            c[1] = ll.lat;
            paintShape(polys);
            emit();
          },
          dragend: () => { render(); emit(); },
          contextmenu: () => {
            if (ring.length <= 3) return;
            ring.splice(i, 1);
            render();
            emit();
          }
        });
      });
    }));
  };
  state.lotShapeEdit = true;
  render();
  shapeSession = {
    geometry: () => toGeometry(polys),
    reset(geom) {
      polys = toPolys(geom);
      render();
      emit();
    },
    stop() {
      if (stopped) return;
      stopped = true;
      clearMarkers('shape');
      const mm = map();
      if (mm) setSourceData(mm, SRC.shape, emptyFc());
      state.lotShapeEdit = false;
    }
  };
  return shapeSession;
}

export function stopShapeEditGl() {
  try { shapeSession?.stop?.(); } catch { /* */ }
  shapeSession = null;
}

function brCorner(tl, tr, bl) {
  return [tr[0] + bl[0] - tl[0], tr[1] + bl[1] - tl[1]];
}

function syncScanImgs() {
  const m = map();
  if (!m) return;
  scanImgs.forEach((row) => {
    const img = row.img;
    const [tl, tr, bl] = row.corners;
    const ptl = m.project([tl[1], tl[0]]);
    const ptr = m.project([tr[1], tr[0]]);
    const pbl = m.project([bl[1], bl[0]]);
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) return;
    img.style.width = `${w}px`;
    img.style.height = `${h}px`;
    img.style.transform = `matrix(${(ptr.x - ptl.x) / w},${(ptr.y - ptl.y) / w},${(pbl.x - ptl.x) / h},${(pbl.y - ptl.y) / h},${ptl.x},${ptl.y})`;
  });
}

export function paintSddScansGl(items, urlOf) {
  clearSddScansGl();
  const m = map();
  if (!m || !items?.length) return;
  if (m.getZoom() < 15) return;
  const host = m.getCanvasContainer?.() || m.getContainer();
  items.forEach((it) => {
    if (it.on === false || !it.tl || !it.tr || !it.bl) return;
    const url = urlOf ? urlOf(it) : it.url;
    if (!url) return;
    const img = document.createElement('img');
    img.className = 'scan-overlay ml-sdd-scan';
    img.alt = '';
    img.draggable = false;
    img.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;transform-origin:0 0;z-index:2;';
    img.style.opacity = String(it.opacity == null ? 0.75 : Number(it.opacity));
    img.onload = () => syncScanImgs();
    img.src = url;
    host.appendChild(img);
    scanImgs.set(it.id, { img, corners: [it.tl, it.tr, it.bl, brCorner(it.tl, it.tr, it.bl)] });
  });
  if (!scanSync) {
    scanSync = () => syncScanImgs();
    m.on('move', scanSync);
    m.on('zoom', scanSync);
    m.on('resize', scanSync);
  }
  syncScanImgs();
}

export function clearSddScansGl() {
  scanImgs.forEach((row) => { try { row.img.remove(); } catch { /* */ } });
  scanImgs.clear();
}

const FLAG_SVG = '<svg class="island-flag-svg" viewBox="0 0 30 20" aria-hidden="true">'
  + '<rect width="30" height="20" fill="#da251d"/>'
  + '<polygon fill="#ffff00" points="15,4 16.35,8.15 20.71,8.15 17.18,10.71 18.53,14.85 15,12.29 11.47,14.85 12.82,10.71 9.29,8.15 13.65,8.15"/>'
  + '</svg>';

export function addIslandFlagsGl() {
  const m = map();
  const ML = mlLib();
  if (!m || !ML?.Marker || islandMarkers.length) return;
  [
    { lat: 16.5, lng: 112.0, name: 'Quần đảo Hoàng Sa' },
    { lat: 10.0, lng: 114.0, name: 'Quần đảo Trường Sa' }
  ].forEach((it) => {
    const el = document.createElement('div');
    el.className = 'island-flag';
    el.innerHTML = `<div class="island-flag-body">${FLAG_SVG}<span class="island-flag-label">`
      + `<b class="island-flag-name">${it.name}</b><span class="island-flag-country">★ Việt Nam ★</span></span></div>`;
    const mk = new ML.Marker({ element: el, anchor: 'left' }).setLngLat([it.lng, it.lat]).addTo(m);
    islandMarkers.push(mk);
  });
}

export function paintCsdProofGl(features) {
  const m = ensureAdminLayers();
  if (!m) return;
  setSourceData(m, SRC.csd, { type: 'FeatureCollection', features: features || [] });
}

export function clearCsdProofGl() {
  const m = map();
  if (m) setSourceData(m, SRC.csd, emptyFc());
}

export function paintBldgAdditionsGl(features) {
  const m = ensureAdminLayers();
  if (!m) return;
  setSourceData(m, SRC.bldg, { type: 'FeatureCollection', features: features || [] });
  setLayerVis(m, ['ml-bldg-add-fill', 'ml-bldg-add-line'], true);
}

export function clearBldgAdditionsGl() {
  const m = map();
  if (m) setSourceData(m, SRC.bldg, emptyFc());
}

export function paintBldgDraftGl({ vertices, ring, towerRing, guide }) {
  const m = ensureAdminLayers();
  if (!m) return;
  const features = [];
  const close = (r) => {
    if (!r?.length) return null;
    const coords = r.map((p) => (Array.isArray(p) ? [p[0], p[1]] : [p.lng, p.lat]));
    const a = coords[0];
    const b = coords[coords.length - 1];
    if (a && b && (a[0] !== b[0] || a[1] !== b[1])) coords.push([a[0], a[1]]);
    return coords;
  };
  const poly = close(ring);
  if (poly) features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [poly] } });
  const tower = close(towerRing);
  if (tower) features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [tower] } });
  const verts = vertices || [];
  verts.forEach((v) => {
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [v.lng, v.lat] } });
  });
  if (verts.length >= 2) {
    features.push({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: verts.map((v) => [v.lng, v.lat]) }
    });
  }
  if (guide && verts.length) {
    const last = verts[verts.length - 1];
    features.push({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: [[last.lng, last.lat], [guide.lng, guide.lat]] }
    });
  }
  setSourceData(m, SRC.bldgDraft, { type: 'FeatureCollection', features });
}

export function clearBldgDraftGl() {
  const m = map();
  if (m) setSourceData(m, SRC.bldgDraft, emptyFc());
}

export function bindAdminMapClicksGl(handlers) {
  const m = map();
  if (!m || adminClickBound) return;
  adminClickBound = true;
  m.on('click', async (e) => {
    if (state.lotShapeEdit) return;
    const ll = latLngOf(e);
    if (!ll) return;
    if (handlers.floor) {
      try {
        const handled = await handlers.floor({ latlng: ll }, m);
        if (handled) return;
      } catch { /* */ }
    }
    if (!state.adminDrawMode && !state.isPickMode) return;
    if (state.isPickMode && handlers.pick) {
      handlers.pick(ll);
      return;
    }
    if (state.adminDrawMode === 'road') handlers.road?.(ll);
    else if (state.adminDrawMode === 'bldg') handlers.bldg?.(ll);
    else if (state.adminDrawMode === 'pop') handlers.pop?.(ll);
  });
  m.on('mousedown', (e) => handlers.brushDown?.(latLngOf(e), e));
  m.on('mousemove', (e) => handlers.brushMove?.(latLngOf(e), e));
  document.addEventListener('mouseup', () => handlers.brushUp?.());
}

export async function cloneSelectionToSketchGl() {
  const t = window.__maplibreTools;
  if (!t?.addItem) return null;
  const lots = window.__maplibreLots?.api?.getSelection?.() || [];
  const sources = [];
  lots.forEach((row) => {
    const geom = row?.feat?.geometry;
    if (geom) sources.push({ geometry: geom, label: row.feat?.properties?.n || 'Lô quy hoạch' });
  });
  if (!sources.length) {
    const parcelHost = document.getElementById('maplibreParcelPanel');
    if (parcelHost?.classList.contains('is-open')) {
      try {
        const src = map()?.getSource?.('cadastre-parcel-sel');
        const data = src?._data || src?.serialize?.()?.data;
        const geom = data?.features?.[0]?.geometry;
        if (geom) sources.push({ geometry: geom, label: 'Thửa đất' });
      } catch { /* */ }
    }
  }
  if (!sources.length) {
    try {
      const { focusedProjectSketchSource } = await import('../projectLayer.js');
      const project = focusedProjectSketchSource();
      if (project?.geometry) sources.push(project);
    } catch { /* */ }
  }
  if (!sources.length) {
    const name = state.selectedWard;
    const ward = name && (state.wardLabelsList || []).find((w) => w.name === name);
    if (ward?.geometry) sources.push({ geometry: ward.geometry, label: name });
  }
  if (!sources.length) return null;
  const ringsOf = (geom) => {
    if (!geom) return [];
    if (geom.type === 'Polygon') return [geom.coordinates[0]];
    if (geom.type === 'MultiPolygon') return geom.coordinates.map((p) => p[0]);
    return [];
  };
  let count = 0;
  sources.forEach((src) => {
    ringsOf(src.geometry).forEach((ring) => {
      const pts = (ring || []).map((c) => ({ lng: +c[0], lat: +c[1] }));
      if (pts.length < 3) return;
      t.addItem({ tool: 'polygon', pts, label: src.label });
      count += 1;
    });
  });
  if (count) t.setSessionActive?.(true);
  return count ? { count, label: sources[0].label } : null;
}

export { mlReady };
