/**
 * Dấu chân GBA 2D — MapLibre. Cùng buildings.pmtiles; ẩn khi pitchMode (khối 3D).
 *
 * Leaflet (gbaLayer.js): mã `c` trong tile là phân vị cũ — KHÔNG dùng tô màu.
 * Màu = GBA_FLOOR_COLORS[floorClassIndex(h, floors)] với h từ bldg-hf.bin,
 * floors từ bldg-overrides (labelFloors); fill globalAlpha 0.72; viền từ OUTLINE_ZOOM.
 */

import { geeApi } from '../api.js';
import { withAssetVersion } from '../gbaVersion.js';
import { trackWork } from '../loadProgress.js';
import { heightAt, loadBuildingHeights } from '../bldgHeight.js';
import {
  GBA_FLOOR_COLORS,
  floorClassIndex,
  floorsForReading
} from '../gbaStats.js';
import { ANCHOR } from './style.js';
import {
  outlineFeaturesFromPolygon,
  EMPTY_OUTLINE_FC
} from './tileEdgeLine.js';

const SRC = 'base-gba';
const FILL_SRC = 'base-gba-fill-fc';
const OUTLINE_SRC = 'base-gba-outline';
const FILL_ID = 'base-gba-fill';
const OUTLINE_ID = 'base-gba-outline';
const SOURCE_LAYER = 'gba';
const MIN_ZOOM = 13;
const OUTLINE_ZOOM = 16;
const FILL_FEAT_CAP = 12000;
const OUTLINE_FEAT_CAP = 8000;
/**
 * Leaflet canvas: globalAlpha 0.72. WebGL cùng số + mép tile chồng
 * trông đậm hơn — ~0.35 khớp cảm nhận cam nhạt trên sat.
 */
const FILL_OPACITY = 0.35;

const $ = (id) => document.getElementById(id);
const EMPTY_FC = () => ({ type: 'FeatureCollection', features: [] });

let mapRef = null;
let visible = false;
let wired = false;
let mountP = null;
let heightsIdx = null;
let heightsP = null;
let floorZones = [];
let floorZonesP = null;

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

function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i][1];
    const yj = ring[j][1];
    if ((yi > lat) !== (yj > lat)
      && lng < ((ring[j][0] - ring[i][0]) * (lat - yi)) / (yj - yi) + ring[i][0]) {
      inside = !inside;
    }
  }
  return inside;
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
        const polys = geom.type === 'Polygon'
          ? [geom.coordinates]
          : geom.type === 'MultiPolygon' ? geom.coordinates : [];
        if (!polys.length) return [];
        return [{ floors, minArea: Number(f.properties.minArea) || 0, polys }];
      });
      return floorZones;
    }).catch(() => {
      floorZonesP = null;
      floorZones = [];
      return [];
    });
  }
  return floorZonesP;
}

function zoneFloors(lng, lat, area) {
  let best = null;
  for (const z of floorZones) {
    if (z.minArea && area < z.minArea) continue;
    const hit = z.polys.some((poly) => poly[0] && pointInRing(lng, lat, poly[0]));
    if (hit && (best == null || z.floors > best)) best = z.floors;
  }
  return best;
}

function ensureHeights() {
  if (heightsIdx) return Promise.resolve(heightsIdx);
  if (!heightsP) {
    heightsP = trackWork('Chiều cao GBA', loadBuildingHeights())
      .then((idx) => {
        heightsIdx = idx;
        return idx;
      })
      .catch((err) => {
        heightsP = null;
        console.warn('[gbaFootprintGl] heights', err?.message || err);
        return null;
      });
  }
  return heightsP;
}

function ringCentroid(ring) {
  if (!ring?.length) return null;
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const p of ring) {
    if (!Array.isArray(p) || p.length < 2) continue;
    sx += Number(p[0]);
    sy += Number(p[1]);
    n += 1;
  }
  if (!n) return null;
  return [sx / n, sy / n];
}

function featureCentroid(geom) {
  if (!geom) return null;
  if (geom.type === 'Polygon') return ringCentroid(geom.coordinates?.[0]);
  if (geom.type === 'MultiPolygon') return ringCentroid(geom.coordinates?.[0]?.[0]);
  return null;
}

function approxAreaM2(ring) {
  if (!ring || ring.length < 3) return 0;
  const mlat = 110540;
  const mlng = 111320 * Math.cos(ring[0][1] * Math.PI / 180);
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += (ring[j][0] * mlng) * (ring[i][1] * mlat)
      - (ring[i][0] * mlng) * (ring[j][1] * mlat);
  }
  return Math.abs(sum) / 2;
}

function featureArea(geom) {
  if (!geom) return 0;
  if (geom.type === 'Polygon') return approxAreaM2(geom.coordinates?.[0]);
  if (geom.type === 'MultiPolygon') {
    return (geom.coordinates || []).reduce((s, poly) => s + approxAreaM2(poly?.[0]), 0);
  }
  return 0;
}

function floorFillFor(lng, lat, area) {
  const published = zoneFloors(lng, lat, area);
  const h = heightsIdx ? heightAt(lng, lat, heightsIdx) : null;
  const floors = floorsForReading(h, published);
  const fc = floorClassIndex(published != null ? null : h, floors);
  const i = Math.max(0, Math.min(3, fc || 0));
  return GBA_FLOOR_COLORS[i];
}

function setGeoData(sourceId, fc) {
  const src = mapRef?.getSource(sourceId);
  if (src && typeof src.setData === 'function') src.setData(fc || EMPTY_FC());
}

function syncFills() {
  const map = mapRef;
  if (!map || !visible || pitchMode() || !map.getSource(SRC)) {
    setGeoData(FILL_SRC, EMPTY_FC());
    return;
  }
  const z = map.getZoom() || 0;
  if (z < MIN_ZOOM - 0.05) {
    setGeoData(FILL_SRC, EMPTY_FC());
    return;
  }
  let raw = [];
  try {
    raw = map.querySourceFeatures(SRC, { sourceLayer: SOURCE_LAYER }) || [];
  } catch {
    setGeoData(FILL_SRC, EMPTY_FC());
    return;
  }
  const b = map.getBounds();
  const padLng = (b.getEast() - b.getWest()) * 0.15;
  const padLat = (b.getNorth() - b.getSouth()) * 0.15;
  const west = b.getWest() - padLng;
  const east = b.getEast() + padLng;
  const south = b.getSouth() - padLat;
  const north = b.getNorth() + padLat;
  const out = [];
  const seen = new Set();
  for (const f of raw) {
    if (!f?.geometry) continue;
    const c0 = featureCentroid(f.geometry);
    if (!c0) continue;
    if (c0[0] < west || c0[0] > east || c0[1] < south || c0[1] > north) continue;
    // Lưới ~1 m — tránh tô chồng mép tile (cùng nhà nhiều bản → đậm giả).
    const sig = `${c0[0].toFixed(5)}:${c0[1].toFixed(5)}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    const area = featureArea(f.geometry);
    out.push({
      type: 'Feature',
      properties: { fill: floorFillFor(c0[0], c0[1], area) },
      geometry: f.geometry
    });
    if (out.length >= FILL_FEAT_CAP) break;
  }
  setGeoData(FILL_SRC, { type: 'FeatureCollection', features: out });
}

function syncOutline() {
  const map = mapRef;
  if (!map || !visible || pitchMode() || !map.getLayer(FILL_ID)) {
    setGeoData(OUTLINE_SRC, EMPTY_OUTLINE_FC);
    return;
  }
  const z = map.getZoom() || 0;
  if (z < OUTLINE_ZOOM - 0.05) {
    setGeoData(OUTLINE_SRC, EMPTY_OUTLINE_FC);
    return;
  }
  let feats = [];
  try {
    feats = map.queryRenderedFeatures({ layers: [FILL_ID] }) || [];
  } catch {
    setGeoData(OUTLINE_SRC, EMPTY_OUTLINE_FC);
    return;
  }
  const clipZ = Math.min(Math.max(0, Math.floor(z)), OUTLINE_ZOOM);
  const out = [];
  const seen = new Set();
  for (const f of feats) {
    if (!f?.geometry) continue;
    const c0 = featureCentroid(f.geometry);
    const sig = c0 ? `${c0[0].toFixed(6)}:${c0[1].toFixed(6)}` : String(out.length);
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(...outlineFeaturesFromPolygon(f, clipZ, { ink: 'rgba(67, 20, 7, 0.9)' }));
    if (out.length >= OUTLINE_FEAT_CAP) break;
  }
  setGeoData(OUTLINE_SRC, {
    type: 'FeatureCollection',
    features: out.length > OUTLINE_FEAT_CAP ? out.slice(0, OUTLINE_FEAT_CAP) : out
  });
}

function ensureLayers(map) {
  const before = insertBefore(map);
  if (!map.getSource(FILL_SRC)) {
    map.addSource(FILL_SRC, { type: 'geojson', data: EMPTY_FC() });
  }
  if (!map.getSource(OUTLINE_SRC)) {
    map.addSource(OUTLINE_SRC, { type: 'geojson', data: EMPTY_OUTLINE_FC });
  }
  if (!map.getLayer(FILL_ID)) {
    const spec = {
      id: FILL_ID,
      type: 'fill',
      source: FILL_SRC,
      minzoom: MIN_ZOOM,
      maxzoom: 22,
      layout: { visibility: 'none' },
      paint: {
        'fill-color': ['coalesce', ['get', 'fill'], GBA_FLOOR_COLORS[0]],
        'fill-opacity': FILL_OPACITY
      }
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  }
  if (!map.getLayer(OUTLINE_ID)) {
    const spec = {
      id: OUTLINE_ID,
      type: 'line',
      source: OUTLINE_SRC,
      minzoom: OUTLINE_ZOOM,
      layout: { visibility: 'none' },
      paint: {
        // Leaflet stroke #431407 @ alpha 0.9 khi z≥OUTLINE_ZOOM
        'line-color': '#431407',
        'line-width': 0.6,
        'line-opacity': 0.9
      }
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  }
}

async function mountSource(map) {
  if (!map.getSource(SRC)) {
    const url = await trackWork('Công trình GBA', resolvePmtilesUrl());
    map.addSource(SRC, {
      type: 'vector',
      url,
      minzoom: MIN_ZOOM,
      maxzoom: OUTLINE_ZOOM
    });
  }
  ensureLayers(map);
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
  if (!show) {
    setGeoData(FILL_SRC, EMPTY_FC());
    setGeoData(OUTLINE_SRC, EMPTY_OUTLINE_FC);
  }
}

function syncPaint() {
  syncFills();
  syncOutline();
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
  await Promise.all([ensureHeights(), loadFloorZones()]);
  setLayerVis(map, true);
  // Chờ tile vector vào nguồn rồi tô màu theo chiều cao.
  map.once('idle', () => {
    if (!visible) return;
    syncPaint();
  });
  syncPaint();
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
  ensureLayers(map);

  const runSync = () => {
    if (!visible) return;
    if (pitchMode()) {
      setLayerVis(map, false);
      return;
    }
    setLayerVis(map, true);
    syncPaint();
  };
  map.on('moveend', runSync);
  map.on('idle', runSync);
  map.on('sourcedata', (ev) => {
    if (!visible || ev.sourceId !== SRC || !ev.isSourceLoaded) return;
    syncPaint();
  });

  if (wired) return;
  wired = true;

  const chk = $('chk_gba');
  if (chk && !chk.dataset.mlGbaFoot) {
    chk.dataset.mlGbaFoot = '1';
    chk.addEventListener('change', (ev) => setGbaFootprintVisibleGl(!!ev.target.checked));
    if (chk.checked) setGbaFootprintVisibleGl(true);
  }

  window.__maplibreGba = {
    setVisible: setGbaFootprintVisibleGl,
    layerIds: gbaFootprintGlLayerIds,
    sync: () => syncPaint()
  };
}
