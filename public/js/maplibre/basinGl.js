/**
 * Lưu vực, đường phân thủy — MapLibre (parity basinLayer.js).
 */

import { geeApi } from '../api.js';
import { escapeHtml } from '../utils.js';
import { loadOsmOpen, osmWaterInput } from '../osmOpen.js';
import { FLAG_M, buildWaterIndex, nearestOnRing, waterwaysFromFeatures } from '../drainageNorm.js';
import { trackWork } from '../loadProgress.js';
import { ANCHOR } from './style.js';
import { isMapClickLocked } from './sketchSession.js';

const SRC_LINE = 'env-basin';
const SRC_FILL = 'env-basin-fill-src';
const SRC_LABEL = 'env-basin-label-src';
const LINE = 'env-basin-line';
const FILL = 'env-basin-fill';
const LABEL = 'env-basin-label';
const HIGHLIGHT = 'env-basin-highlight';

const $ = (id) => document.getElementById(id);
const emptyFc = () => ({ type: 'FeatureCollection', features: [] });

const LEVELS = {
  1: { key: 'major', short: 'LV', kind: 'Lưu vực sông', labelZoom: 0, fill: '#f8fafc' },
  2: { key: 'sub', short: 'TLV', kind: 'Tiểu lưu vực', labelZoom: 12, fill: '#facc15' },
  3: { key: 'low', short: 'Ô', kind: 'Ô tiêu nước vùng thấp', labelZoom: 14, fill: '#38bdf8' }
};

const ARC_STYLES = {
  edge: { zoom: 10, color: '#f8fafc', width: 1, opacity: 0.35, dash: [1, 4] },
  low: { zoom: 12, color: '#38bdf8', width: 1.8, opacity: 0.85, dash: [1, 5] },
  sub: { zoom: 11, color: '#facc15', width: 1.4, opacity: 0.95, dash: [5, 5] },
  major: { zoom: 0, color: '#f8fafc', width: 2.2, opacity: 0.95, dash: [10, 6] }
};

let mapRef = null;
let wired = false;
let visible = false;
let data = null;
let dataPromise = null;
let popup = null;

function beforeLabels(map) {
  return map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
}

function chaikin(pts, iter) {
  let p = pts;
  for (let k = 0; k < iter && p.length > 2; k++) {
    const out = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i];
      const b = p[i + 1];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    out.push(p[p.length - 1]);
    p = out;
  }
  return p;
}

function arcClass(n) {
  if (n[1] >= 2) return 'major';
  if (n[2] >= 2) return 'sub';
  if (n[3] >= 1) return 'low';
  return 'edge';
}

function decodeTopo(topo) {
  const SMOOTH_ITER = 2;
  const tf = topo.transform;
  const arcs = (topo.arcs || []).map((arc) => {
    let x = 0;
    let y = 0;
    return chaikin(arc.map((p) => {
      if (!tf) return [p[1], p[0]];
      x += p[0];
      y += p[1];
      return [y * tf.scale[1] + tf.translate[1], x * tf.scale[0] + tf.translate[0]];
    }), SMOOTH_ITER);
  });
  const uses = arcs.map(() => [0, 0, 0, 0]);
  const obj = topo.objects && (topo.objects.data || Object.values(topo.objects)[0]);
  const basins = [];
  (obj && obj.geometries || []).forEach((g) => {
    const polys = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [];
    if (!polys.length) return;
    const p = g.properties || {};
    const cap = LEVELS[p.cap] ? Number(p.cap) : 2;
    const seen = new Set();
    polys.forEach((rings) => rings.forEach((ring) => ring.forEach((i) => {
      const a = i < 0 ? ~i : i;
      if (seen.has(a)) return;
      seen.add(a);
      uses[a][cap] += 1;
    })));
    basins.push({
      cap,
      polys,
      name: String(p.ten || ''),
      code: String(p.ma || ''),
      km2: Number(p.km2) || 0,
      parent: String(p.p || ''),
      subs: Number(p.n) || 0,
      zmin: p.z === undefined || p.z === null ? null : Number(p.z),
      lp: Array.isArray(p.lp) ? [p.lp[1], p.lp[0]] : null
    });
  });
  return { arcs, cls: uses.map(arcClass), basins };
}

function ringLngLat(arcs, ring) {
  const out = [];
  ring.forEach((i) => {
    const a = arcs[i < 0 ? ~i : i];
    const seq = i < 0 ? a.slice().reverse() : a;
    seq.forEach((pt, k) => { if (k || !out.length) out.push([pt[1], pt[0]]); });
  });
  return out;
}

function buildGeo(dataDecoded) {
  const lineFeatures = [];
  dataDecoded.arcs.forEach((arcLatLng, i) => {
    const cls = dataDecoded.cls[i];
    const coords = arcLatLng.map(([lat, lng]) => [lng, lat]);
    if (coords.length < 2) return;
    lineFeatures.push({
      type: 'Feature',
      properties: { cls },
      geometry: { type: 'LineString', coordinates: coords }
    });
  });
  const labelFeatures = [];
  const polyFeatures = [];
  dataDecoded.basins.forEach((b, idx) => {
    const lv = LEVELS[b.cap] || LEVELS[2];
    const title = b.name || `${lv.key === 'major' ? 'Lưu vực' : lv.kind} ${b.code}`;
    const text = b.name || `${LEVELS[b.cap]?.short || 'LV'} ${b.code}`;
    if (b.lp) {
      labelFeatures.push({
        type: 'Feature',
        properties: { idx, cap: b.cap, title, text, labelZoom: lv.labelZoom },
        geometry: { type: 'Point', coordinates: [b.lp[1], b.lp[0]] }
      });
    }
    (b.polys || []).forEach((rings) => {
      const outer = rings[0];
      if (!outer) return;
      const ring = ringLngLat(dataDecoded.arcs, outer);
      if (ring.length < 4) return;
      polyFeatures.push({
        type: 'Feature',
        properties: { idx, cap: b.cap, fill: lv.fill },
        geometry: { type: 'Polygon', coordinates: [ring] }
      });
    });
  });
  return {
    lines: { type: 'FeatureCollection', features: lineFeatures },
    labels: { type: 'FeatureCollection', features: labelFeatures },
    polys: { type: 'FeatureCollection', features: polyFeatures }
  };
}

const fmtKm2 = (v) => v.toLocaleString('vi-VN', { maximumFractionDigits: v < 10 ? 2 : 1 });

function popupHtml(b) {
  const lv = LEVELS[b.cap] || LEVELS[2];
  const rows = [`${lv.kind} · ${fmtKm2(b.km2)} km²`];
  if (b.cap === 1 && b.subs) rows.push(`Gồm ${b.subs} tiểu lưu vực`);
  if (b.parent) rows.push(`Thuộc lưu vực ${escapeHtml(b.parent)}`);
  if (Number.isFinite(b.zmin)) rows.push(`Cao độ cửa xả ≈ ${b.zmin.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} m`);
  if (b.receiver && b.receiverFlag !== 'far') rows.push(`Nguồn tiếp nhận: ${escapeHtml(b.receiver)}`);
  else if (b.receiver) rows.push(`Nguồn tiếp nhận gần nhất: ${escapeHtml(b.receiver)} (xa tuyến nước)`);
  return `<div class="basin-popup"><b>${escapeHtml(b.name || lv.kind)}</b><br>${rows.join('<br>')}</div>`;
}

function attachReceivers() {
  if (!data) return;
  const src = osmWaterInput();
  if (!src || data.waterSrc === src) return;
  const index = buildWaterIndex(waterwaysFromFeatures(src));
  if (!index.segs.length) return;
  data.basins.forEach((b) => {
    const ring = [];
    (b.polys || []).forEach((rings) => {
      const outer = rings[0];
      if (outer) ringLngLat(data.arcs, outer).forEach(([lng, lat]) => ring.push([lng, lat]));
    });
    const hit = nearestOnRing(ring, index);
    b.receiver = hit ? hit.name : '';
    b.receiverFlag = hit && hit.dist <= FLAG_M ? '' : 'far';
  });
  data.waterSrc = src;
  data.receiverState = 'ok';
}

function loadBasins() {
  if (data) return Promise.resolve(data);
  if (!dataPromise) {
    dataPromise = trackWork('Lưu vực', fetch(geeApi('action=getBasins'))
      .then(async (r) => {
        if (!r.ok) {
          const d = await r.json().catch(() => ({}));
          throw new Error(d.message || `HTTP ${r.status}`);
        }
        return r.json();
      })
      .then((topo) => {
        const decoded = decodeTopo(topo);
        data = { ...decoded, geo: buildGeo(decoded), waterSrc: null, receiverState: null };
        return data;
      }))
      .catch((err) => { dataPromise = null; throw err; });
  }
  return dataPromise;
}

function ensureLayers(map) {
  const before = beforeLabels(map);
  const g = data?.geo;
  if (!map.getSource(SRC_LINE)) {
    map.addSource(SRC_LINE, { type: 'geojson', data: g?.lines || emptyFc() });
  }
  if (!map.getSource(SRC_FILL)) {
    map.addSource(SRC_FILL, { type: 'geojson', data: emptyFc() });
  }
  if (!map.getSource(SRC_LABEL)) {
    map.addSource(SRC_LABEL, { type: 'geojson', data: g?.labels || emptyFc() });
  }
  if (!map.getLayer(LINE)) {
    map.addLayer({
      id: LINE,
      type: 'line',
      source: SRC_LINE,
      layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['match', ['get', 'cls'],
          'major', ARC_STYLES.major.color,
          'sub', ARC_STYLES.sub.color,
          'low', ARC_STYLES.low.color,
          ARC_STYLES.edge.color],
        'line-width': ['match', ['get', 'cls'], 'major', 2.2, 'sub', 1.4, 'low', 1.8, 1],
        'line-opacity': ['match', ['get', 'cls'], 'edge', 0.35, 0.9],
        'line-dasharray': ['match', ['get', 'cls'],
          'major', ['literal', [10, 6]],
          'sub', ['literal', [5, 5]],
          'low', ['literal', [1, 5]],
          ['literal', [1, 4]]]
      }
    }, before);
  }
  if (!map.getLayer(FILL)) {
    map.addLayer({
      id: FILL,
      type: 'fill',
      source: SRC_FILL,
      paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': 0.14 },
      layout: { visibility: 'none' }
    }, before);
  }
  if (!map.getLayer(HIGHLIGHT)) {
    map.addLayer({
      id: HIGHLIGHT,
      type: 'line',
      source: SRC_FILL,
      paint: { 'line-color': ['get', 'fill'], 'line-width': 2.5 },
      layout: { visibility: 'none' }
    }, before);
  }
  if (!map.getLayer(LABEL)) {
    map.addLayer({
      id: LABEL,
      type: 'symbol',
      source: SRC_LABEL,
      layout: {
        visibility: 'none',
        'text-field': ['get', 'text'],
        'text-size': 11,
        'text-font': ['Roboto Regular'],
        'text-allow-overlap': false
      },
      paint: {
        'text-color': '#f8fafc',
        'text-halo-color': '#0f172a',
        'text-halo-width': 1.2
      }
    }, before);
  }
}

function syncZoomVisibility() {
  if (!mapRef || !data) return;
  const z = mapRef.getZoom();
  const lineVis = {};
  for (const [cls, st] of Object.entries(ARC_STYLES)) {
    lineVis[cls] = z >= st.zoom;
  }
  try {
    mapRef.setFilter(LINE, ['any',
      ['all', ['==', ['get', 'cls'], 'major'], ['literal', lineVis.major]],
      ['all', ['==', ['get', 'cls'], 'sub'], ['literal', lineVis.sub]],
      ['all', ['==', ['get', 'cls'], 'low'], ['literal', lineVis.low]],
      ['all', ['==', ['get', 'cls'], 'edge'], ['literal', lineVis.edge]]
    ]);
    mapRef.setFilter(LABEL, ['<=', ['get', 'labelZoom'], z]);
  } catch { /* */ }
}

function setVis(on) {
  for (const lid of [LINE, FILL, LABEL, HIGHLIGHT]) {
    if (!mapRef?.getLayer(lid)) continue;
    try {
      const show = on && lid !== HIGHLIGHT;
      mapRef.setLayoutProperty(lid, 'visibility', show ? 'visible' : 'none');
    } catch { /* */ }
  }
}

function setStatus(text, warn) {
  const el = $('basinStatus');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('is-warn', !!warn);
}

function showHighlight(basinIdx) {
  if (!mapRef || !data?.geo) return;
  const feats = data.geo.polys.features.filter((f) => f.properties.idx === basinIdx);
  const src = mapRef.getSource(SRC_FILL);
  if (src) src.setData({ type: 'FeatureCollection', features: feats });
  try {
    mapRef.setLayoutProperty(HIGHLIGHT, 'visibility', feats.length ? 'visible' : 'none');
    mapRef.setLayoutProperty(FILL, 'visibility', feats.length ? 'visible' : 'none');
  } catch { /* */ }
}

function wireClick() {
  if (!mapRef || mapRef._basinClick) return;
  mapRef._basinClick = true;
  mapRef.on('click', LABEL, (e) => {
    if (isMapClickLocked()) return;
    const f = e.features?.[0];
    if (!f) return;
    const idx = f.properties.idx;
    const b = data.basins[idx];
    if (!b) return;
    showHighlight(idx);
    const coords = e.lngLat;
    const html = popupHtml(b);
    if (!popup && mapRef) {
      const Popup = window.__maplibreProto?.maplibregl?.Popup;
      if (Popup) popup = new Popup({ maxWidth: 260, className: 'basin-popup-wrap' });
    }
    if (popup) popup.setLngLat(coords).setHTML(html).addTo(mapRef);
  });
  mapRef.on('mouseenter', LABEL, () => { mapRef.getCanvas().style.cursor = 'pointer'; });
  mapRef.on('mouseleave', LABEL, () => { mapRef.getCanvas().style.cursor = ''; });
}

export function setBasinVisibleGl(on) {
  visible = !!on;
  const legend = $('basinLegend');
  if (legend) legend.style.display = visible ? '' : 'none';
  if (!visible) {
    setVis(false);
    popup?.remove();
    setStatus('');
    return;
  }
  setStatus('Đang tải ranh lưu vực…');
  loadBasins().then(() => {
    if (!visible || !mapRef) return;
    ensureLayers(mapRef);
    const srcLine = mapRef.getSource(SRC_LINE);
    if (srcLine && data.geo) srcLine.setData(data.geo.lines);
    const srcLabel = mapRef.getSource(SRC_LABEL);
    if (srcLabel && data.geo) srcLabel.setData(data.geo.labels);
    syncZoomVisibility();
    setVis(true);
    wireClick();
    setStatus('');
    return loadOsmOpen().then(() => {
      attachReceivers();
    }).catch(() => { /* */ });
  }).catch((err) => {
    setStatus(`Chưa tải được: ${err.message}`, true);
  });
}

export function basinGlLayerIds() {
  return [LINE, FILL, LABEL, HIGHLIGHT];
}

export function initBasinGl(map) {
  if (!map) return;
  mapRef = map;
  if (wired) return;
  wired = true;
  map.on('zoomend', () => { if (visible) syncZoomVisibility(); });

  const chk = $('chk_basin');
  if (chk && !chk.dataset.mlBasin) {
    chk.dataset.mlBasin = '1';
    chk.addEventListener('change', (e) => setBasinVisibleGl(!!e.target.checked));
    if (chk.checked) setBasinVisibleGl(true);
  }
  window.__maplibreBasin = { setVisible: setBasinVisibleGl, layerIds: basinGlLayerIds };
}