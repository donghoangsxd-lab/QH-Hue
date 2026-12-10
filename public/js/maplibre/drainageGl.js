/**
 * Thoát nước, khe tụ thủy — MapLibre line (parity drainageLayer.js, bỏ animation canvas).
 * Mũi tên getDrainArrows @ z≥14: NYI pass 1 — Leaflet dùng canvas theo ô; xem ghi chú cuối file.
 */

import { geeApi } from '../api.js';
import { trackWork } from '../loadProgress.js';
import { ANCHOR } from './style.js';

const SRC = 'env-drainage';
const LINE = 'env-drainage-line';
const $ = (id) => document.getElementById(id);

const emptyFc = () => ({ type: 'FeatureCollection', features: [] });

let mapRef = null;
let wired = false;
let visible = false;
let dataPromise = null;
let fc = null;

function beforeLabels(map) {
  return map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
}

function minMagFor(z) {
  if (z >= 13) return 1;
  if (z >= 12) return 2;
  if (z >= 11) return 4;
  if (z >= 10) return 8;
  return 32;
}

/** TopoJSON → GeoJSON LineString [lng, lat], thuộc tính m (bậc Shreve). */
function topoToFc(topo) {
  const tf = topo.transform;
  const arcs = topo.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    const coords = [];
    arc.forEach((pt) => {
      let lng = pt[0];
      let lat = pt[1];
      if (tf) {
        x += pt[0];
        y += pt[1];
        lng = x * tf.scale[0] + tf.translate[0];
        lat = y * tf.scale[1] + tf.translate[1];
      }
      coords.push([lng, lat]);
    });
    return coords;
  });
  const obj = topo.objects && (topo.objects.data || Object.values(topo.objects)[0]);
  const features = [];
  (obj && obj.geometries || []).forEach((g) => {
    if (g.type !== 'LineString' || !Array.isArray(g.arcs)) return;
    const rings = [];
    g.arcs.forEach((i) => {
      const arc = i >= 0 ? arcs[i] : arcs[~i].slice().reverse();
      if (!rings.length) rings.push(...arc);
      else {
        const tail = rings[rings.length - 1];
        const head = arc[0];
        if (tail[0] === head[0] && tail[1] === head[1]) rings.push(...arc.slice(1));
        else rings.push(...arc);
      }
    });
    if (rings.length < 2) return;
    const p = g.properties || {};
    features.push({
      type: 'Feature',
      properties: { m: Number(p.m) || 1 },
      geometry: { type: 'LineString', coordinates: rings }
    });
  });
  return { type: 'FeatureCollection', features };
}

function loadDrainage() {
  if (fc) return Promise.resolve(fc);
  if (!dataPromise) {
    dataPromise = trackWork('Thoát nước', fetch(geeApi('action=getDrainage'))
      .then(async (r) => {
        if (!r.ok) {
          const d = await r.json().catch(() => ({}));
          throw new Error(d.message || `HTTP ${r.status}`);
        }
        return r.json();
      })
      .then((topo) => {
        fc = topoToFc(topo);
        return fc;
      }))
      .catch((err) => { dataPromise = null; throw err; });
  }
  return dataPromise;
}

function ensureLayers(map) {
  const before = beforeLabels(map);
  if (!map.getSource(SRC)) {
    map.addSource(SRC, { type: 'geojson', data: fc || emptyFc() });
  }
  if (!map.getLayer(LINE)) {
    map.addLayer({
      id: LINE,
      type: 'line',
      source: SRC,
      layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#67e8f9',
        'line-width': ['interpolate', ['linear'], ['get', 'm'], 1, 1.1, 8, 2, 64, 3.2],
        'line-opacity': 0.85,
        'line-dasharray': [4, 6]
      }
    }, before);
  }
}

function applyZoomFilter() {
  if (!mapRef || !fc) return;
  const z = mapRef.getZoom();
  const minM = minMagFor(z);
  const filtered = {
    type: 'FeatureCollection',
    features: fc.features.filter((f) => (f.properties?.m || 1) >= minM)
  };
  const src = mapRef.getSource(SRC);
  if (src && typeof src.setData === 'function') src.setData(filtered);
}

function setStatus(text, warn) {
  const el = $('drainageStatus');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('is-warn', !!warn);
}

function setVis(on) {
  if (!mapRef?.getLayer(LINE)) return;
  try {
    mapRef.setLayoutProperty(LINE, 'visibility', on ? 'visible' : 'none');
  } catch { /* */ }
}

export function setDrainageVisibleGl(on) {
  visible = !!on;
  const legend = $('drainageLegend');
  if (legend) legend.style.display = visible ? '' : 'none';
  if (!visible) {
    setVis(false);
    setStatus('');
    return;
  }
  setStatus('Đang tải mạng lưới thoát nước…');
  loadDrainage().then(() => {
    if (!visible || !mapRef) return;
    ensureLayers(mapRef);
    applyZoomFilter();
    setVis(true);
    setStatus('Mạng lưới thoát nước (nét đứt xanh; mũi tên hướng chưa có bản MapLibre).');
  }).catch((err) => {
    console.warn('[drainageGl]', err);
    setStatus(`Chưa tải được: ${err.message}`, true);
  });
}

export function drainageGlLayerIds() {
  return [LINE];
}

export function initDrainageGl(map) {
  if (!map) return;
  mapRef = map;
  if (wired) return;
  wired = true;
  ensureLayers(map);
  map.on('zoomend', () => { if (visible && fc) applyZoomFilter(); });

  const chk = $('chk_drainage');
  if (chk && !chk.dataset.mlDrain) {
    chk.dataset.mlDrain = '1';
    chk.addEventListener('change', (e) => setDrainageVisibleGl(!!e.target.checked));
    if (chk.checked) setDrainageVisibleGl(true);
  }

  window.__maplibreDrainage = {
    setVisible: setDrainageVisibleGl,
    layerIds: drainageGlLayerIds
  };
}

/**
 * TODO pass 2: mũi tên thoát mặt (getDrainArrows) — Leaflet vẽ canvas theo ô z≥14;
 * MapLibre có thể dùng symbol-layer hướng từ segment hoặc custom layer.
 */