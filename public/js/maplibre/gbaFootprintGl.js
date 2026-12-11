/**
 * Dấu chân GBA 2D — MapLibre. Cùng buildings.pmtiles; ẩn khi pitchMode (khối 3D).
 *
 * Leaflet (gbaLayer.js drawFoot):
 *   ctx.globalAlpha = 0.72;
 *   ctx.fillStyle = unknown ? MISSING_FILL (#94a3b8) : GBA_FLOOR_COLORS[fc];
 *   stroke #431407 @ alpha 0.9 (OUTLINE_ZOOM 16); nhãn @ FLOOR_LABEL_ZOOM 17.
 * Mã `c` trong tile = phân vị cũ — KHÔNG dùng tô màu.
 * Màu = GBA_FLOOR_COLORS[floorClassIndex(h, floors)] từ bldg-hf.bin + overrides.
 *
 * Zoom MapLibre ≈ Leaflet − 1 → OUTLINE 15, LABEL 16.
 * Vector chỉ để nạp tile; tô/viền/nhãn + missing qua GeoJSON (đúng alpha 0.72).
 */

import { geeApi } from '../api.js';
import { withAssetVersion } from '../gbaVersion.js';
import { trackWork } from '../loadProgress.js';
import { heightAt, loadBuildingHeights } from '../bldgHeight.js';
import {
  GBA_FLOOR_COLORS,
  FLOOR_LABEL_ZOOM,
  floorClassIndex,
  floorLabelVisible,
  floorsForReading,
  poleOfInaccessibility
} from '../gbaStats.js';
import {
  MISSING_FILL,
  MISSING_STROKE,
  acceptMissingFeature,
  prepareMissingFootprints
} from '../bldgMissing.js';
import { ANCHOR } from './style.js';

const SRC = 'base-gba';
const FILL_SRC = 'base-gba-fill-fc';
const MISSING_SRC = 'base-gba-missing-fc';
const LABEL_SRC = 'base-gba-label-fc';
/** Lớp vector opacity rất nhỏ — buộc nạp tile (không layer thì querySourceFeatures rỗng). */
const HIT_ID = 'base-gba-src';
const FILL_ID = 'base-gba-fill';
const OUTLINE_ID = 'base-gba-outline';
const MISSING_FILL_ID = 'base-gba-missing-fill';
const MISSING_OUTLINE_ID = 'base-gba-missing-outline';
const LABEL_ID = 'base-gba-label';
const SOURCE_LAYER = 'gba';
const MIN_ZOOM = 13;
/** Leaflet OUTLINE_ZOOM 16 → MapLibre − 1. */
const OUTLINE_ZOOM = 15;
/** Leaflet FLOOR_LABEL_ZOOM 17 → MapLibre − 1. */
const LABEL_ZOOM = FLOOR_LABEL_ZOOM - 1;
const FILL_FEAT_CAP = 12000;
const LABEL_FEAT_CAP = 4000;
/** Leaflet drawFoot: ctx.globalAlpha = 0.72 — áp y hệt. */
const FILL_OPACITY = 0.72;
const OUTLINE_OPACITY = 0.9;
const GCS_GBA_PM = 'https://storage.googleapis.com/hue-infra-data-us/gba/buildings.pmtiles';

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
let missingFc = null;
let missingP = null;

function pitchMode() {
  return !!window.__maplibreBuildings3d?.pitchMode;
}

function insertBefore(map) {
  if (map.getLayer(ANCHOR.labels)) return ANCHOR.labels;
  if (map.getLayer(ANCHOR.admin)) return ANCHOR.admin;
  return undefined;
}

function toPmtilesUrl(href) {
  // Không gắn ?v= lên URL pmtiles:// — query làm lệch byte-range PMTiles.
  const abs = new URL(href, document.baseURI).href;
  return `pmtiles://${abs}`;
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
  try {
    const res = await fetch(geeApi('action=getGbaInfo'));
    if (res.ok) {
      const info = await res.json();
      if (info?.pmtiles && await probeUrl(info.pmtiles)) return toPmtilesUrl(info.pmtiles);
    }
  } catch { /* API tắt — fallback */ }
  const worker = new URL('/gcs/gba/buildings.pmtiles', document.baseURI).href;
  if (await probeUrl(worker)) return toPmtilesUrl(worker);
  if (await probeUrl(GCS_GBA_PM)) return toPmtilesUrl(GCS_GBA_PM);
  const local = withAssetVersion(new URL('data/gba/buildings.pmtiles', document.baseURI).href);
  if (await probeUrl(local)) return toPmtilesUrl(local);
  return toPmtilesUrl(worker);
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

function loadMissing() {
  if (missingFc) return Promise.resolve(missingFc);
  if (!missingP) {
    const url = withAssetVersion('data/gba/bldg-missing.geojson');
    missingP = fetch(url).then((res) => (res.ok ? res.json() : null)).then((data) => {
      const list = prepareMissingFootprints(data);
      const features = [];
      for (const ft of list) {
        if (!ft?.rings?.length) continue;
        features.push({
          type: 'Feature',
          properties: { fill: MISSING_FILL, stroke: MISSING_STROKE, unknown: 1 },
          geometry: { type: 'Polygon', coordinates: ft.rings }
        });
      }
      // Giữ luôn FeatureCollection (kể cả rỗng) để syncMissing lọc theo viewport.
      missingFc = {
        type: 'FeatureCollection',
        features: features.length
          ? features
          : (data?.features || []).filter((f) => acceptMissingFeature(f)).map((f) => ({
            type: 'Feature',
            properties: { fill: MISSING_FILL, stroke: MISSING_STROKE, unknown: 1 },
            geometry: f.geometry
          }))
      };
      return missingFc;
    }).catch((err) => {
      missingP = null;
      missingFc = EMPTY_FC();
      console.warn('[gbaFootprintGl] missing', err?.message || err);
      return missingFc;
    });
  }
  return missingP;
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

function outerRings(geom) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return geom.coordinates ? [geom.coordinates] : [];
  if (geom.type === 'MultiPolygon') return geom.coordinates || [];
  return [];
}

/** Khớp readingOf + paintFeatures Leaflet: fc từ chiều cao / số tầng công bố. */
function floorMeta(lng, lat, area) {
  const published = zoneFloors(lng, lat, area);
  const h = heightsIdx ? heightAt(lng, lat, heightsIdx) : null;
  const floors = floorsForReading(h, published);
  const fc = floorClassIndex(published != null ? null : h, floors);
  const i = Math.max(0, Math.min(3, fc || 0));
  return { fill: GBA_FLOOR_COLORS[i], floors, fc: i };
}

function inscribedCssPx(map, pole) {
  if (!map || !pole || !(pole.d > 0)) return 0;
  try {
    const a = map.project([pole.x, pole.y]);
    const b = map.project([pole.x + pole.d, pole.y]);
    const c = map.project([pole.x, pole.y + pole.d]);
    const dx = Math.hypot(b.x - a.x, b.y - a.y);
    const dy = Math.hypot(c.x - a.x, c.y - a.y);
    return Math.min(dx, dy);
  } catch {
    return 0;
  }
}

function setGeoData(sourceId, fc) {
  const src = mapRef?.getSource(sourceId);
  if (src && typeof src.setData === 'function') src.setData(fc || EMPTY_FC());
}

function syncMissing() {
  const map = mapRef;
  if (!map || !visible || pitchMode() || !missingFc?.features?.length) {
    setGeoData(MISSING_SRC, EMPTY_FC());
    return;
  }
  const z = map.getZoom() || 0;
  if (z < MIN_ZOOM - 0.05) {
    setGeoData(MISSING_SRC, EMPTY_FC());
    return;
  }
  const b = map.getBounds();
  const padLng = (b.getEast() - b.getWest()) * 0.2;
  const padLat = (b.getNorth() - b.getSouth()) * 0.2;
  const west = b.getWest() - padLng;
  const east = b.getEast() + padLng;
  const south = b.getSouth() - padLat;
  const north = b.getNorth() + padLat;
  const out = [];
  for (const f of missingFc.features) {
    const c0 = featureCentroid(f.geometry);
    if (!c0) continue;
    if (c0[0] < west || c0[0] > east || c0[1] < south || c0[1] > north) continue;
    out.push(f);
    if (out.length >= 2000) break;
  }
  setGeoData(MISSING_SRC, { type: 'FeatureCollection', features: out });
}

function syncFillsAndLabels() {
  const map = mapRef;
  if (!map || !visible || pitchMode() || !map.getSource(SRC)) {
    setGeoData(FILL_SRC, EMPTY_FC());
    setGeoData(LABEL_SRC, EMPTY_FC());
    return;
  }
  const z = map.getZoom() || 0;
  if (z < MIN_ZOOM - 0.05) {
    setGeoData(FILL_SRC, EMPTY_FC());
    setGeoData(LABEL_SRC, EMPTY_FC());
    return;
  }
  let raw = [];
  try {
    raw = map.querySourceFeatures(SRC, { sourceLayer: SOURCE_LAYER }) || [];
  } catch {
    setGeoData(FILL_SRC, EMPTY_FC());
    setGeoData(LABEL_SRC, EMPTY_FC());
    return;
  }
  const b = map.getBounds();
  const padLng = (b.getEast() - b.getWest()) * 0.15;
  const padLat = (b.getNorth() - b.getSouth()) * 0.15;
  const west = b.getWest() - padLng;
  const east = b.getEast() + padLng;
  const south = b.getSouth() - padLat;
  const north = b.getNorth() + padLat;
  const fills = [];
  const labels = [];
  const seen = new Set();
  const wantLabels = z >= LABEL_ZOOM - 0.05;
  const leafletZ = z + 1;
  for (const f of raw) {
    if (!f?.geometry) continue;
    const c0 = featureCentroid(f.geometry);
    if (!c0) continue;
    if (c0[0] < west || c0[0] > east || c0[1] < south || c0[1] > north) continue;
    const sig = `${c0[0].toFixed(5)}:${c0[1].toFixed(5)}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    const area = featureArea(f.geometry);
    const meta = floorMeta(c0[0], c0[1], area);
    fills.push({
      type: 'Feature',
      properties: { fill: meta.fill, fc: meta.fc },
      geometry: f.geometry
    });
    if (wantLabels && meta.floors != null && Number(meta.floors) >= 1 && labels.length < LABEL_FEAT_CAP) {
      const ringsList = outerRings(f.geometry);
      for (const rings of ringsList) {
        const pole = poleOfInaccessibility(rings, 1e-5);
        if (!pole) continue;
        const cssR = inscribedCssPx(map, pole);
        if (!floorLabelVisible(leafletZ, meta.floors, cssR)) continue;
        labels.push({
          type: 'Feature',
          properties: { floors: String(Math.round(Number(meta.floors))) },
          geometry: { type: 'Point', coordinates: [pole.x, pole.y] }
        });
        break;
      }
    }
    if (fills.length >= FILL_FEAT_CAP) break;
  }
  setGeoData(FILL_SRC, { type: 'FeatureCollection', features: fills });
  setGeoData(LABEL_SRC, { type: 'FeatureCollection', features: labels });
}

function ensureHitLayer(map) {
  if (!map.getSource(SRC) || map.getLayer(HIT_ID)) return;
  const before = insertBefore(map);
  const spec = {
    id: HIT_ID,
    type: 'fill',
    source: SRC,
    'source-layer': SOURCE_LAYER,
    minzoom: MIN_ZOOM,
    maxzoom: 22,
    layout: { visibility: 'none' },
    paint: {
      'fill-color': '#000000',
      'fill-opacity': 0.01
    }
  };
  if (before) map.addLayer(spec, before);
  else map.addLayer(spec);
}

function ensureLayers(map) {
  const before = insertBefore(map);
  if (!map.getSource(FILL_SRC)) {
    map.addSource(FILL_SRC, { type: 'geojson', data: EMPTY_FC() });
  }
  if (!map.getSource(MISSING_SRC)) {
    map.addSource(MISSING_SRC, { type: 'geojson', data: EMPTY_FC() });
  }
  if (!map.getSource(LABEL_SRC)) {
    map.addSource(LABEL_SRC, { type: 'geojson', data: EMPTY_FC() });
  }
  ensureHitLayer(map);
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
      source: FILL_SRC,
      minzoom: OUTLINE_ZOOM,
      maxzoom: 22,
      layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#431407',
        'line-width': 0.6,
        'line-opacity': OUTLINE_OPACITY
      }
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  }
  if (!map.getLayer(MISSING_FILL_ID)) {
    const spec = {
      id: MISSING_FILL_ID,
      type: 'fill',
      source: MISSING_SRC,
      minzoom: MIN_ZOOM,
      maxzoom: 22,
      layout: { visibility: 'none' },
      paint: {
        'fill-color': MISSING_FILL,
        'fill-opacity': FILL_OPACITY
      }
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  }
  if (!map.getLayer(MISSING_OUTLINE_ID)) {
    const spec = {
      id: MISSING_OUTLINE_ID,
      type: 'line',
      source: MISSING_SRC,
      minzoom: OUTLINE_ZOOM,
      maxzoom: 22,
      layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': MISSING_STROKE,
        'line-width': 0.6,
        'line-opacity': OUTLINE_OPACITY
      }
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  }
  if (!map.getLayer(LABEL_ID)) {
    const spec = {
      id: LABEL_ID,
      type: 'symbol',
      source: LABEL_SRC,
      minzoom: LABEL_ZOOM,
      maxzoom: 22,
      layout: {
        visibility: 'none',
        'text-field': ['get', 'floors'],
        'text-font': ['Roboto Bold', 'Roboto Regular'],
        'text-size': 11,
        'text-anchor': 'center',
        'text-allow-overlap': false,
        'text-ignore-placement': false,
        'text-padding': 2
      },
      paint: {
        'text-color': '#ffffff',
        'text-halo-color': 'rgba(28, 16, 8, 0.92)',
        'text-halo-width': 1.35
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
      maxzoom: 16
    });
  }
  ensureLayers(map);
  ensureHitLayer(map);
}

function effectiveOn() {
  return visible && !pitchMode();
}

function setLayerVis(map, on) {
  const show = on && effectiveOn();
  // HIT phải visible để nạp tile; FILL/MISSING/LABEL hiện khi bật.
  for (const id of [HIT_ID, FILL_ID, OUTLINE_ID, MISSING_FILL_ID, MISSING_OUTLINE_ID, LABEL_ID]) {
    if (!map.getLayer(id)) continue;
    try {
      map.setLayoutProperty(id, 'visibility', show ? 'visible' : 'none');
    } catch { /* */ }
  }
  if (!show) {
    setGeoData(FILL_SRC, EMPTY_FC());
    setGeoData(MISSING_SRC, EMPTY_FC());
    setGeoData(LABEL_SRC, EMPTY_FC());
  }
}

function syncPaint() {
  syncFillsAndLabels();
  syncMissing();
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
  await Promise.all([ensureHeights(), loadFloorZones(), loadMissing()]);
  setLayerVis(map, true);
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
  return [HIT_ID, FILL_ID, OUTLINE_ID, MISSING_FILL_ID, MISSING_OUTLINE_ID, LABEL_ID];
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
