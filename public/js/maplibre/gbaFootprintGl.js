/**
 * Dấu chân GBA 2D — MapLibre. Cùng buildings.pmtiles; ẩn khi pitchMode (khối 3D).
 */

import { geeApi } from '../api.js';
import { withAssetVersion } from '../gbaVersion.js';
import { trackWork } from '../loadProgress.js';
import { ANCHOR } from './style.js';
import {
  outlineFeaturesFromPolygon,
  EMPTY_OUTLINE_FC
} from './tileEdgeLine.js';

const GBA_FLOOR_COLORS = ['#ffedd5', '#fdba74', '#ea580c', '#9a3412'];

const SRC = 'base-gba';
const OUTLINE_SRC = 'base-gba-outline';
const FILL_ID = 'base-gba-fill';
const OUTLINE_ID = 'base-gba-outline';
const SOURCE_LAYER = 'gba';
const MIN_ZOOM = 13;
const OUTLINE_ZOOM = 16;
const OUTLINE_FEAT_CAP = 8000;

const $ = (id) => document.getElementById(id);

let mapRef = null;
let visible = false;
let wired = false;
let mountP = null;

function pitchMode() {
  return !!window.__maplibreBuildings3d?.pitchMode;
}

function insertBefore(map) {
  if (map.getLayer(ANCHOR.labels)) return ANCHOR.labels;
  if (map.getLayer(ANCHOR.admin)) return ANCHOR.admin;
  return undefined;
}

function toPmtilesUrl(href) {
  return `pmtiles://${new URL(href, document.baseURI).href}`;
}

function localPmtiles() {
  return withAssetVersion(new URL('data/gba/buildings.pmtiles', document.baseURI).href);
}

async function probeUrl(abs) {
  try {
    const res = await fetch(abs, { headers: { Range: 'bytes=0-7' } });
    return res.ok || res.status === 206;
  } catch {
    return false;
  }
}

async function resolvePmtilesUrl() {
  const local = localPmtiles();
  try {
    const res = await fetch(geeApi('action=getGbaInfo'));
    if (res.ok) {
      const info = await res.json();
      if (info?.pmtiles) {
        const remote = withAssetVersion(info.pmtiles);
        if (await probeUrl(remote)) return toPmtilesUrl(remote);
      }
    }
  } catch { /* */ }
  if (await probeUrl(local)) return toPmtilesUrl(local);
  return toPmtilesUrl(local);
}

function floorColorExpr() {
  return [
    'match',
    ['to-number', ['coalesce', ['get', 'c'], -1]],
    0, GBA_FLOOR_COLORS[0],
    1, GBA_FLOOR_COLORS[1],
    2, GBA_FLOOR_COLORS[2],
    3, GBA_FLOOR_COLORS[3],
    GBA_FLOOR_COLORS[0]
  ];
}

function setOutlineData(map, fc) {
  const src = map.getSource(OUTLINE_SRC);
  if (src && typeof src.setData === 'function') src.setData(fc || EMPTY_OUTLINE_FC);
}

function syncOutline() {
  const map = mapRef;
  if (!map || !visible || pitchMode() || !map.getLayer(FILL_ID)) {
    if (map) setOutlineData(map, EMPTY_OUTLINE_FC);
    return;
  }
  const z = map.getZoom() || 0;
  if (z < OUTLINE_ZOOM - 0.05) {
    setOutlineData(map, EMPTY_OUTLINE_FC);
    return;
  }
  let feats = [];
  try {
    feats = map.queryRenderedFeatures({ layers: [FILL_ID] }) || [];
  } catch {
    setOutlineData(map, EMPTY_OUTLINE_FC);
    return;
  }
  const clipZ = Math.min(Math.max(0, Math.floor(z)), OUTLINE_ZOOM);
  const out = [];
  const seen = new Set();
  for (const f of feats) {
    if (!f?.geometry) continue;
    const props = f.properties || {};
    const fid = f.id ?? props.id ?? props.i;
    const c0 = f.geometry.type === 'Polygon'
      ? f.geometry.coordinates?.[0]?.[0]
      : f.geometry.coordinates?.[0]?.[0]?.[0];
    const sig = `${f.source}:${fid}:${c0?.[0]}:${c0?.[1]}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(...outlineFeaturesFromPolygon(f, clipZ, { ink: 'rgba(15, 23, 42, 0.55)' }));
    if (out.length >= OUTLINE_FEAT_CAP) break;
  }
  setOutlineData(map, {
    type: 'FeatureCollection',
    features: out.length > OUTLINE_FEAT_CAP ? out.slice(0, OUTLINE_FEAT_CAP) : out
  });
}

function ensureOutlineLayer(map) {
  const before = insertBefore(map);
  if (!map.getSource(OUTLINE_SRC)) {
    map.addSource(OUTLINE_SRC, { type: 'geojson', data: EMPTY_OUTLINE_FC });
  }
  if (!map.getLayer(OUTLINE_ID)) {
    const spec = {
      id: OUTLINE_ID,
      type: 'line',
      source: OUTLINE_SRC,
      minzoom: OUTLINE_ZOOM,
      layout: { visibility: 'none' },
      paint: {
        'line-color': 'rgba(15, 23, 42, 0.55)',
        'line-width': 0.8,
        'line-opacity': 0.85
      }
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  }
}

async function mountSource(map) {
  if (map.getSource(SRC)) return;
  const url = await trackWork('Công trình GBA', resolvePmtilesUrl());
  const before = insertBefore(map);
  map.addSource(SRC, {
    type: 'vector',
    url,
    minzoom: MIN_ZOOM,
    maxzoom: OUTLINE_ZOOM
  });
  if (!map.getLayer(FILL_ID)) {
    const spec = {
      id: FILL_ID,
      type: 'fill',
      source: SRC,
      'source-layer': SOURCE_LAYER,
      minzoom: MIN_ZOOM,
      maxzoom: 22,
      layout: { visibility: 'none' },
      paint: {
        // Leaflet canvas globalAlpha 0.72; WebGL đậm hơn cùng số — ~0.55 khớp cam nhạt.
        'fill-color': floorColorExpr(),
        'fill-opacity': 0.55
      }
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  }
  ensureOutlineLayer(map);
}

function effectiveOn() {
  return visible && !pitchMode();
}

function setLayerVis(map, on) {
  const show = on && effectiveOn();
  for (const id of [FILL_ID, OUTLINE_ID]) {
    if (!map.getLayer(id)) continue;
    try {
      map.setLayoutProperty(id, 'visibility', show ? 'visible' : 'none');
    } catch { /* */ }
  }
  if (!show) setOutlineData(map, EMPTY_OUTLINE_FC);
}

async function applyVisible(on) {
  visible = !!on;
  const map = mapRef;
  if (!map) return;
  if (!visible) {
    setLayerVis(map, false);
    return;
  }
  if (!mountP) mountP = mountSource(map);
  try {
    await mountP;
  } catch (err) {
    console.warn('[gbaFootprintGl] mount', err?.message || err);
    return;
  }
  setLayerVis(map, true);
  syncOutline();
}

export function setGbaFootprintVisibleGl(on) {
  applyVisible(on).catch((err) => console.warn('[gbaFootprintGl] visible', err));
}

export function gbaFootprintGlLayerIds() {
  return [FILL_ID, OUTLINE_ID];
}

export function initGbaFootprintGl(map) {
  if (!map) return;
  mapRef = map;
  ensureOutlineLayer(map);

  const runSync = () => {
    if (!visible) return;
    if (pitchMode()) {
      setLayerVis(map, false);
      return;
    }
    setLayerVis(map, true);
    syncOutline();
  };
  map.on('moveend', runSync);
  map.on('idle', runSync);

  if (wired) return;
  wired = true;

  const chk = $('chk_gba');
  if (chk && !chk.dataset.mlGbaFoot) {
    chk.dataset.mlGbaFoot = '1';
    chk.addEventListener('change', (ev) => setGbaFootprintVisibleGl(!!ev.target.checked));
    if (chk.checked) setGbaFootprintVisibleGl(true);
  }
}