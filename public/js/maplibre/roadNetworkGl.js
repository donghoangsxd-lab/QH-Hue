/**
 * «Mạng lưới đường» (#chk_roads) trên MapLibre — parity Leaflet roadNetworkLayer.js.
 * Nguồn: getMainRoads (toàn TP) / getRoads theo ô; không dùng infra-roads PMTiles.
 */

import { geeApi } from '../api.js';
import { roadWaysAround } from '../serviceArea.js';
import { customRoadsVersion } from '../wardRoads.js';
import { trackJob } from '../loadProgress.js';
import { ANCHOR } from './style.js';

const SRC = 'base-roads';
const LAYERS = {
  kiet: 'base-roads-kiet',
  unknown: 'base-roads-unknown',
  named: 'base-roads-named',
  main: 'base-roads-main',
  bike: 'base-roads-bike'
};

const STYLES = {
  kiet: { color: '#cbd5e1', width: 1 },
  unknown: { color: '#fde047', width: 1.3 },
  named: { color: '#60a5fa', width: 1.8 },
  main: { color: '#fb923c', width: 2.6 },
  bike: { color: '#4ade80', width: 2.2, dash: [2, 1.5] }
};

const MIN_ZOOM = 14;
const ZOOM_NAMED = 15;
const ZOOM_ALL = 16;
const CELL_DEG = 0.02;
const CELL_RADIUS_M = 1600;
const MAX_CELLS = 60;
const MAX_PARALLEL = 3;
const GROUP_KEYS = { 0: 'kiet', 1: 'main', 2: 'named', 3: 'bike' };
/** Khớp mapEngine.CITY_PIE_MAX_ZOOM + 1 — tránh import vòng mapEngine. */
const MAIN_MIN_ZOOM = 11;
const mainMinZoom = () => MAIN_MIN_ZOOM;
const groupKey = (g) => GROUP_KEYS[g] || 'unknown';
const emptyFc = () => ({ type: 'FeatureCollection', features: [] });
const $ = (id) => document.getElementById(id);

let mapRef = null;
let visible = false;
let wired = false;
const cells = new Map();
let active = 0;
const queue = [];
let overviewCache = null;
let overviewGen = 0;
let overviewShown = false;
let moveBound = false;

function setHint(text) {
  const el = $('roadsHint');
  if (el) el.textContent = text;
}

function keysForZoom(z) {
  if (z >= ZOOM_ALL) return null;
  return new Set(z >= ZOOM_NAMED ? ['main', 'named', 'bike'] : ['main']);
}

function latLngLinesToFc(lines, group) {
  const features = [];
  for (const line of lines || []) {
    if (!Array.isArray(line) || line.length < 2) continue;
    const coords = line.map((p) => {
      if (Array.isArray(p) && p.length >= 2) {
        // Leaflet polyline: [lat, lng] → GeoJSON [lng, lat]
        const a = +p[0];
        const b = +p[1];
        if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
        // Heuristic: Huế ~16N, 107E — lat trước nếu |a|<90 và |b|>90? Huế both < 180.
        // roadNetworkLayer stores [lat, lon]; getMainRoads same.
        return [b, a];
      }
      if (p && Number.isFinite(+p.lat) && Number.isFinite(+p.lon)) return [+p.lon, +p.lat];
      if (p && Number.isFinite(+p.lat) && Number.isFinite(+p.lng)) return [+p.lng, +p.lat];
      return null;
    }).filter(Boolean);
    if (coords.length < 2) continue;
    features.push({
      type: 'Feature',
      properties: { g: group },
      geometry: { type: 'LineString', coordinates: coords }
    });
  }
  return { type: 'FeatureCollection', features };
}

function ensureLayers(map) {
  if (!map.getSource(SRC)) {
    map.addSource(SRC, { type: 'geojson', data: emptyFc() });
  }
  const before = map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
  for (const [key, id] of Object.entries(LAYERS)) {
    if (map.getLayer(id)) continue;
    const s = STYLES[key];
    const layout = { visibility: 'none' };
    const paint = {
      'line-color': s.color,
      'line-width': s.width,
      'line-opacity': 0.9
    };
    if (s.dash) paint['line-dasharray'] = s.dash;
    const spec = {
      id,
      type: 'line',
      source: SRC,
      filter: ['==', ['get', 'g'], key],
      layout,
      paint
    };
    try {
      if (before) map.addLayer(spec, before);
      else map.addLayer(spec);
    } catch (err) {
      console.warn('[roadNetworkGl] addLayer', id, err);
    }
  }
}

function setGroupVisibility(map, shown) {
  for (const [key, id] of Object.entries(LAYERS)) {
    if (!map.getLayer(id)) continue;
    const on = visible && (!shown || shown.has(key));
    try {
      map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    } catch { /* */ }
  }
}

function writeFc(map, fc) {
  const src = map.getSource(SRC);
  if (src && typeof src.setData === 'function') src.setData(fc || emptyFc());
}

function mergeCellLines(keys, shown) {
  const byGroup = { main: [], named: [], kiet: [], bike: [], unknown: [] };
  for (const key of keys) {
    const c = cells.get(key);
    if (!c?.lines) continue;
    for (const g of Object.keys(byGroup)) {
      if (shown && !shown.has(g)) continue;
      if (c.lines[g]?.length) byGroup[g].push(...c.lines[g]);
    }
  }
  const features = [];
  for (const [g, lines] of Object.entries(byGroup)) {
    const fc = latLngLinesToFc(lines, g);
    features.push(...fc.features);
  }
  return { type: 'FeatureCollection', features };
}

function cellKeysInView(map) {
  const b = map.getBounds();
  const pad = 0.15;
  const west = b.getWest() - (b.getEast() - b.getWest()) * pad;
  const east = b.getEast() + (b.getEast() - b.getWest()) * pad;
  const south = b.getSouth() - (b.getNorth() - b.getSouth()) * pad;
  const north = b.getNorth() + (b.getNorth() - b.getSouth()) * pad;
  const keys = [];
  for (let i = Math.floor(south / CELL_DEG); i <= Math.floor(north / CELL_DEG); i++) {
    for (let j = Math.floor(west / CELL_DEG); j <= Math.floor(east / CELL_DEG); j++) {
      keys.push(`${i}:${j}`);
    }
  }
  return keys;
}

function trimCache(inView) {
  for (const [key, cell] of cells) {
    if (cells.size <= MAX_CELLS) break;
    if (!inView.has(key) && !cell.loading) cells.delete(key);
  }
}

function pump() {
  while (active < MAX_PARALLEL && queue.length) {
    const key = queue.shift();
    const [i, j] = key.split(':').map(Number);
    active += 1;
    const endCell = trackJob('Mạng lưới đường');
    roadWaysAround((i + 0.5) * CELL_DEG, (j + 0.5) * CELL_DEG, CELL_RADIUS_M)
      .then((ways) => {
        const lines = { main: [], named: [], kiet: [], bike: [], unknown: [] };
        ways.forEach((w) => {
          const g = groupKey(w.group);
          const geom = (w.geometry || []).map((p) => [p.lat, p.lon]);
          if (geom.length >= 2) lines[g].push(geom);
        });
        cells.set(key, { lines });
      })
      .catch(() => { cells.delete(key); })
      .finally(() => {
        endCell();
        active -= 1;
        if (visible) update();
        pump();
      });
  }
}

async function overviewLines() {
  const cv = await customRoadsVersion().catch(() => 0);
  if (overviewCache && overviewCache.cv === cv) return overviewCache.lines;
  const endMain = trackJob('Mạng lưới đường');
  try {
    const res = await fetch(geeApi(`action=getMainRoads&cv=${cv}`));
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(data.lines)) throw new Error(data.message || `HTTP ${res.status}`);
    overviewCache = { cv, lines: data.lines };
    return data.lines;
  } finally {
    endMain();
  }
}

function showOverview(map) {
  if (overviewShown && overviewCache) {
    setHint('trục chính — phóng to xem đường khu vực');
    return;
  }
  const gen = ++overviewGen;
  setHint('đang tải đường trục chính...');
  overviewLines()
    .then((lines) => {
      if (!visible || gen !== overviewGen || !mapRef) return;
      const z = map.getZoom();
      if (z < mainMinZoom() || z >= MIN_ZOOM) return;
      writeFc(map, latLngLinesToFc(lines, 'main'));
      setGroupVisibility(map, new Set(['main']));
      overviewShown = true;
      setHint('trục chính — phóng to xem đường khu vực');
    })
    .catch((err) => {
      if (!visible || gen !== overviewGen) return;
      console.warn('[roadNetworkGl] getMainRoads', err?.message || err);
      setHint('chưa tải được đường trục chính');
    });
}

function update() {
  const map = mapRef;
  if (!visible || !map) return;
  ensureLayers(map);
  const z = map.getZoom();
  if (z < mainMinZoom()) {
    overviewGen += 1;
    writeFc(map, emptyFc());
    setGroupVisibility(map, null);
    setHint('(zoom để xem)');
    return;
  }
  if (z < MIN_ZOOM) {
    showOverview(map);
    return;
  }
  overviewGen += 1;
  overviewShown = false;
  const keys = cellKeysInView(map);
  trimCache(new Set(keys));
  keys.forEach((key) => {
    if (!cells.has(key)) {
      cells.set(key, { loading: true });
      queue.push(key);
    }
  });
  const loading = keys.filter((k) => cells.get(k)?.loading).length;
  setHint(loading
    ? `đang tải ${keys.length - loading}/${keys.length} ô...`
    : z < ZOOM_NAMED
      ? 'trục chính — phóng to xem đường khu vực'
      : z < ZOOM_ALL
        ? 'trục chính + khu vực — phóng to xem đường nội bộ'
        : '');
  const shown = keysForZoom(z);
  writeFc(map, mergeCellLines(keys, shown));
  setGroupVisibility(map, shown);
  pump();
}

export function setRoadNetworkVisibleGl(on) {
  visible = !!on;
  const legend = $('roadsLegend');
  if (legend) legend.style.display = visible ? '' : 'none';
  const map = mapRef;
  if (!map) return;
  ensureLayers(map);
  if (visible) {
    update();
  } else {
    queue.length = 0;
    [...cells.keys()].forEach((k) => {
      if (cells.get(k).loading) cells.delete(k);
    });
    overviewShown = false;
    writeFc(map, emptyFc());
    setGroupVisibility(map, null);
    setHint('(zoom để xem)');
  }
}

export function refreshRoadNetworkGl() {
  queue.length = 0;
  cells.clear();
  overviewCache = null;
  if (visible) update();
}

/** Layer id dùng trong test / debug. */
export function roadNetworkGlLayerIds() {
  return Object.values(LAYERS);
}

export function initRoadNetworkGl(map) {
  if (!map || wired) {
    if (map) mapRef = map;
    return;
  }
  wired = true;
  mapRef = map;
  ensureLayers(map);
  if (!moveBound) {
    moveBound = true;
    map.on('moveend', () => { if (visible) update(); });
  }
  const chk = $('chk_roads');
  if (chk && !chk.dataset.mlRoads) {
    chk.dataset.mlRoads = '1';
    chk.addEventListener('change', (e) => setRoadNetworkVisibleGl(!!e.target.checked));
    if (chk.checked) setRoadNetworkVisibleGl(true);
  }
  window.__maplibreRoads = {
    setVisible: setRoadNetworkVisibleGl,
    refresh: refreshRoadNetworkGl,
    layerIds: roadNetworkGlLayerIds
  };
}
