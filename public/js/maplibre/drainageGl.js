/**
 * Thoát nước, khe tụ thủy — MapLibre line (parity drainageLayer.js, bỏ animation canvas).
 * Mũi tên getDrainArrows @ z≥14: GeoJSON thân + đầu (cyan / amber khi flag).
 */

import { geeApi } from '../api.js';
import { trackWork } from '../loadProgress.js';
import { mercXY } from '../drainageNorm.js';
import { ANCHOR } from './style.js';

const SRC = 'env-drainage';
const LINE = 'env-drainage-line';
const LINE_CASING = 'env-drainage-line-casing';
const ARROW_SRC = 'env-drainage-arrows';
const ARROW_BODY = 'env-drainage-arrow-body';
const ARROW_HEAD = 'env-drainage-arrow-head';
const ARROW_BODY_F = 'env-drainage-arrow-body-flag';
const ARROW_HEAD_F = 'env-drainage-arrow-head-flag';
const ARROW_MIN_ZOOM = 14;
const PAD = 0.12;
const $ = (id) => document.getElementById(id);

const emptyFc = () => ({ type: 'FeatureCollection', features: [] });

let mapRef = null;
let wired = false;
let visible = false;
let dataPromise = null;
let fc = null;

let arrowIndex = null;
let arrowIndexPromise = null;
const arrowCache = new Map();
const arrowInflight = new Set();
let arrowRefreshTimer = null;
let moveHandler = null;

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

function fetchJson(url) {
  return fetch(url).then(async (r) => {
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      throw new Error(d.message || `HTTP ${r.status}`);
    }
    return r.json();
  });
}

function ensureArrowIndex() {
  if (arrowIndex) return Promise.resolve(arrowIndex);
  if (!arrowIndexPromise) {
    arrowIndexPromise = fetchJson(geeApi('action=getDrainArrows&t=index'))
      .then((idx) => {
        arrowIndex = { z: Number(idx.z) || 12, at: String(idx.at || ''), tiles: idx.tiles || {} };
        return arrowIndex;
      })
      .catch((err) => {
        console.warn('[drainageGl] mũi tên index:', err.message);
        arrowIndex = { z: 12, at: '', tiles: {} };
        return arrowIndex;
      });
  }
  return arrowIndexPromise;
}

/** Ô: { a: [[x0,y0,dx1,dy1,…]] } kinh/vĩ ×1e5, đỉnh sau là độ lệch. */
function decodeArrowTile(tile) {
  return (tile && Array.isArray(tile.a) ? tile.a : []).map((a) => {
    const ll = [];
    let x = 0;
    let y = 0;
    for (let k = 0; k + 1 < a.length; k += 2) {
      x += a[k];
      y += a[k + 1];
      ll.push([x / 1e5, y / 1e5]);
    }
    return ll;
  }).filter((ll) => ll.length >= 2);
}

function headTriangle(a, b, zoom) {
  const [lng0, lat0] = a;
  const [lng1, lat1] = b;
  const dx = lng1 - lng0;
  const dy = lat1 - lat0;
  const len = Math.hypot(dx, dy) || 1e-12;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  // ~6–10 px đầu mũi tên Leaflet → độ dài địa lý theo zoom
  const mPerPx = 156543.03392 * Math.cos(lat1 * Math.PI / 180) / Math.pow(2, zoom);
  const tipM = Math.max(8, Math.min(18, 9 * mPerPx));
  const tipDeg = tipM / 111320;
  const halfW = tipDeg * 0.45;
  const baseLng = lng1 - ux * tipDeg;
  const baseLat = lat1 - uy * tipDeg;
  return [
    [lng1, lat1],
    [baseLng + px * halfW, baseLat + py * halfW],
    [baseLng - px * halfW, baseLat - py * halfW],
    [lng1, lat1]
  ];
}

function ensureLayers(map) {
  const before = beforeLabels(map);
  if (!map.getSource(SRC)) {
    map.addSource(SRC, { type: 'geojson', data: fc || emptyFc() });
  }
  if (!map.getLayer(LINE_CASING)) {
    map.addLayer({
      id: LINE_CASING,
      type: 'line',
      source: SRC,
      layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': 'rgba(34, 211, 238, 0.22)',
        'line-width': [
          'interpolate', ['linear'], ['get', 'm'],
          1, 3.2, 2, 4.5, 8, 7, 64, 10
        ],
        'line-opacity': 1
      }
    }, before);
  }
  if (!map.getLayer(LINE)) {
    map.addLayer({
      id: LINE,
      type: 'line',
      source: SRC,
      layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        // Khớp CLASSES Leaflet (w 1.1 / 1.7 / 2.5 / 3.6 theo bậc Shreve).
        // dasharray MapLibre = bội số line-width — giữ ngắn để khe nhỏ vẫn thấy.
        'line-color': '#67e8f9',
        'line-width': [
          'interpolate', ['linear'], ['get', 'm'],
          1, 1.1, 2, 1.7, 8, 2.5, 64, 3.6
        ],
        'line-opacity': 0.95,
        'line-dasharray': [2.2, 1.8]
      }
    }, before);
  }
  if (!map.getSource(ARROW_SRC)) {
    map.addSource(ARROW_SRC, { type: 'geojson', data: emptyFc() });
  }
  const arrowBefore = map.getLayer(LINE) ? LINE : before;
  if (!map.getLayer(ARROW_BODY)) {
    map.addLayer({
      id: ARROW_BODY,
      type: 'line',
      source: ARROW_SRC,
      filter: ['all', ['==', ['get', 'kind'], 'body'], ['!', ['to-boolean', ['get', 'flag']]]],
      layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        // SURFACE Leaflet w=2.5
        'line-color': '#22d3ee',
        'line-width': 2.5,
        'line-opacity': 0.95,
        'line-dasharray': [2.8, 2.4]
      }
    }, arrowBefore);
  }
  if (!map.getLayer(ARROW_BODY_F)) {
    map.addLayer({
      id: ARROW_BODY_F,
      type: 'line',
      source: ARROW_SRC,
      filter: ['all', ['==', ['get', 'kind'], 'body'], ['to-boolean', ['get', 'flag']]],
      layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#fbbf24',
        'line-width': 2.5,
        'line-opacity': 0.95,
        'line-dasharray': [2.8, 2.4]
      }
    }, arrowBefore);
  }
  if (!map.getLayer(ARROW_HEAD)) {
    map.addLayer({
      id: ARROW_HEAD,
      type: 'fill',
      source: ARROW_SRC,
      filter: ['all', ['==', ['get', 'kind'], 'head'], ['!', ['to-boolean', ['get', 'flag']]]],
      layout: { visibility: 'none' },
      paint: {
        'fill-color': '#22d3ee',
        'fill-opacity': 0.95,
        'fill-outline-color': '#083344'
      }
    }, arrowBefore);
  }
  if (!map.getLayer(ARROW_HEAD_F)) {
    map.addLayer({
      id: ARROW_HEAD_F,
      type: 'fill',
      source: ARROW_SRC,
      filter: ['all', ['==', ['get', 'kind'], 'head'], ['to-boolean', ['get', 'flag']]],
      layout: { visibility: 'none' },
      paint: {
        'fill-color': '#fbbf24',
        'fill-opacity': 0.95,
        'fill-outline-color': '#083344'
      }
    }, arrowBefore);
  }
}

function setArrowVis(on) {
  if (!mapRef) return;
  for (const id of [ARROW_BODY, ARROW_BODY_F, ARROW_HEAD, ARROW_HEAD_F]) {
    if (!mapRef.getLayer(id)) continue;
    try {
      mapRef.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    } catch { /* */ }
  }
}

function clearArrows() {
  const src = mapRef?.getSource(ARROW_SRC);
  if (src && typeof src.setData === 'function') src.setData(emptyFc());
}

function tilesForBounds(bounds, z) {
  const west = bounds.getWest();
  const east = bounds.getEast();
  const south = bounds.getSouth();
  const north = bounds.getNorth();
  const padLng = (east - west) * PAD;
  const padLat = (north - south) * PAD;
  const [minX, yS] = mercXY(west - padLng, south - padLat);
  const [maxX, yN] = mercXY(east + padLng, north + padLat);
  const minY = Math.min(yN, yS);
  const maxY = Math.max(yN, yS);
  const n = Math.pow(2, z) / 256;
  const out = [];
  for (let tx = Math.floor(minX * n); tx <= Math.floor(maxX * n); tx++) {
    for (let ty = Math.floor(minY * n); ty <= Math.floor(maxY * n); ty++) {
      out.push(`${z}_${tx}_${ty}`);
    }
  }
  return out;
}

async function refreshArrows() {
  if (!visible || !mapRef) return;
  ensureLayers(mapRef);
  const zMap = mapRef.getZoom();
  if (zMap < ARROW_MIN_ZOOM) {
    clearArrows();
    setArrowVis(false);
    return;
  }
  const idx = await ensureArrowIndex();
  if (!visible || !mapRef) return;
  const z = idx.z || 12;
  const want = tilesForBounds(mapRef.getBounds(), z).filter((k) => idx.tiles?.[k]);
  const features = [];
  await Promise.all(want.map(async (key) => {
    try {
      let list = arrowCache.get(key);
      if (!list) {
        if (arrowInflight.has(key)) return;
        arrowInflight.add(key);
        const tile = await fetchJson(
          geeApi(`action=getDrainArrows&t=${key}&v=${encodeURIComponent(idx.at || '')}`)
        );
        list = decodeArrowTile(tile);
        arrowCache.set(key, list);
        arrowInflight.delete(key);
      }
      for (const pts of list) {
        if (pts.length < 2) continue;
        features.push({
          type: 'Feature',
          properties: { kind: 'body', flag: false },
          geometry: { type: 'LineString', coordinates: pts }
        });
        const a = pts[pts.length - 2];
        const b = pts[pts.length - 1];
        features.push({
          type: 'Feature',
          properties: { kind: 'head', flag: false },
          geometry: { type: 'Polygon', coordinates: [headTriangle(a, b, zMap)] }
        });
      }
    } catch (err) {
      arrowInflight.delete(key);
      console.warn(`[drainageGl] ô mũi tên ${key}:`, err.message);
    }
  }));
  if (!visible || !mapRef?.getSource(ARROW_SRC)) return;
  mapRef.getSource(ARROW_SRC).setData({ type: 'FeatureCollection', features });
  setArrowVis(true);
}

function scheduleArrowRefresh() {
  if (!visible) return;
  if (arrowRefreshTimer) clearTimeout(arrowRefreshTimer);
  arrowRefreshTimer = setTimeout(() => {
    arrowRefreshTimer = null;
    refreshArrows().catch(() => {});
  }, 120);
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
  for (const id of [LINE_CASING, LINE]) {
    if (!mapRef?.getLayer(id)) continue;
    try {
      mapRef.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    } catch { /* */ }
  }
}

export function setDrainageVisibleGl(on) {
  visible = !!on;
  const legend = $('drainageLegend');
  if (legend) legend.style.display = visible ? '' : 'none';
  if (!visible) {
    setVis(false);
    setArrowVis(false);
    clearArrows();
    setStatus('');
    return;
  }
  setStatus('Đang tải mạng lưới thoát nước…');
  loadDrainage().then(() => {
    if (!visible || !mapRef) return;
    ensureLayers(mapRef);
    applyZoomFilter();
    setVis(true);
    setStatus('Mạng lưới thoát nước (nét đứt xanh; mũi tên hướng từ z14).');
    scheduleArrowRefresh();
    ensureArrowIndex().then(() => scheduleArrowRefresh());
  }).catch((err) => {
    console.warn('[drainageGl]', err);
    setStatus(`Chưa tải được: ${err.message}`, true);
  });
}

export function drainageGlLayerIds() {
  return [LINE_CASING, LINE, ARROW_BODY, ARROW_BODY_F, ARROW_HEAD, ARROW_HEAD_F];
}

export function initDrainageGl(map) {
  if (!map) return;
  mapRef = map;
  if (wired) return;
  wired = true;
  ensureLayers(map);
  map.on('zoomend', () => {
    if (!visible) return;
    if (fc) applyZoomFilter();
    scheduleArrowRefresh();
  });
  moveHandler = () => { if (visible) scheduleArrowRefresh(); };
  map.on('moveend', moveHandler);

  const chk = $('chk_drainage');
  if (chk && !chk.dataset.mlDrain) {
    chk.dataset.mlDrain = '1';
    chk.addEventListener('change', (e) => setDrainageVisibleGl(!!e.target.checked));
    if (chk.checked) setDrainageVisibleGl(true);
  }

  window.__maplibreDrainage = {
    setVisible: setDrainageVisibleGl,
    layerIds: drainageGlLayerIds,
    refreshArrows: () => refreshArrows()
  };
}
