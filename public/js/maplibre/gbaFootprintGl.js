/**
 * Dấu chân GBA 2D — MapLibre native vector tiles (PMTiles tĩnh).
 *
 * Nguồn: buildings-vt-d75e395a.pmtiles (z13–z16)
 *   - Lớp vector: 'gba'
 *   - Thuộc tính: fc (0-3 nhóm tầng), f (số tầng thực)
 *   - z16: fc/f từ bldg-hf.bin (index chiều cao thực tế, 56 555 công trình)
 *   - z13-z15: fc từ phân vị tippecanoe (c → fc), f ước tính
 *
 * Leaflet (gbaLayer.js drawFoot):
 *   ctx.globalAlpha = 0.72;
 *   ctx.fillStyle = unknown ? MISSING_FILL (#94a3b8) : GBA_FLOOR_COLORS[fc];
 *   stroke #431407 @ alpha 0.9 (OUTLINE_ZOOM 16); nhãn @ FLOOR_LABEL_ZOOM 17.
 *
 * MapLibre zoom ≈ Leaflet − 1 → OUTLINE 15, LABEL 16.
 * Dùng native MapLibre fill/line/symbol layers để nạp tile tự động, không setData/querySourceFeatures.
 *
 * Hiệu năng (20261212c):
 *   - Native PMTiles vector source — MapLibre chỉ nạp tile đang xem.
 *   - Không syncFillsAndLabels, không setData, không querySourceFeatures.
 *   - Màu fill baked vào layer expression ['match', ['get', 'fc'], …].
 *   - Missing buildings (bldg-missing.geojson, ~44 KB) vẫn dùng GeoJSON nhỏ.
 */

import { geeApi } from '../api.js';
import { withAssetVersion } from '../gbaVersion.js';
import { trackWork } from '../loadProgress.js';
import { confirmedPartFeatures, partFloorLabel } from '../bldgParts.js';
import { GBA_FLOOR_COLORS, FLOOR_LABEL_ZOOM, floorClassIndex } from '../gbaStats.js';
import {
  MISSING_FILL,
  MISSING_STROKE,
  acceptMissingFeature,
  prepareMissingFootprints
} from '../bldgMissing.js';
import { ANCHOR } from './style.js';

const SRC                = 'base-gba';
const MISSING_SRC        = 'base-gba-missing-fc';
const PART_SRC           = 'base-gba-parts-fc';
const PART_LABEL_SRC     = 'base-gba-parts-label-fc';
const FILL_ID            = 'base-gba-fill';
const OUTLINE_ID         = 'base-gba-outline';
const MISSING_FILL_ID    = 'base-gba-missing-fill';
const MISSING_OUTLINE_ID = 'base-gba-missing-outline';
const PART_FILL_ID       = 'base-gba-parts-fill';
const PART_OUTLINE_ID    = 'base-gba-parts-outline';
const PART_LABEL_ID      = 'base-gba-parts-label';
const LABEL_ID           = 'base-gba-label';
const SOURCE_LAYER       = 'gba';
const MIN_ZOOM           = 13;
/** Leaflet OUTLINE_ZOOM 16 → MapLibre − 1 = 15 */
const OUTLINE_ZOOM       = 15;
/** Leaflet FLOOR_LABEL_ZOOM 17 → MapLibre − 1 = 16 */
const LABEL_ZOOM         = FLOOR_LABEL_ZOOM - 1;
const FILL_OPACITY       = 0.72;
const OUTLINE_OPACITY    = 0.9;
const VT_LABEL_FILTER    = ['>=', ['get', 'f'], 3];

/** GCS URL của PMTiles mới có fc + f baked-in. */
const GCS_GBA_VT     = 'https://storage.googleapis.com/hue-infra-data-us/gba/buildings-vt-d75e395a.pmtiles';
const GCS_VT_FILENAME = 'buildings-vt-d75e395a.pmtiles';

const $ = (id) => document.getElementById(id);
const EMPTY_FC = () => ({ type: 'FeatureCollection', features: [] });

let mapRef   = null;
let visible  = false;
let wired    = false;
let mountP   = null;
let missingFc    = null;
let missingP     = null;
let partsFillFc  = null;
let partsLabelFc = null;
let partsP       = null;
let overlayReadyP = null;

function pitchMode() {
  return !!window.__maplibreBuildings3d?.pitchMode;
}

function insertBefore(map) {
  if (map.getLayer(ANCHOR.labels)) return ANCHOR.labels;
  if (map.getLayer(ANCHOR.admin))  return ANCHOR.admin;
  return undefined;
}

function toPmtilesUrl(href) {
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
  // 1) API endpoint (may supply a custom URL for the VT file)
  try {
    const res = await fetch(geeApi('action=getGbaInfo'));
    if (res.ok) {
      const info = await res.json();
      if (info?.pmtilesVt && await probeUrl(info.pmtilesVt)) return toPmtilesUrl(info.pmtilesVt);
    }
  } catch { /* fallback */ }
  // 2) Wrangler /gcs/ proxy
  const worker = new URL(`/gcs/gba/${GCS_VT_FILENAME}`, document.baseURI).href;
  if (await probeUrl(worker)) return toPmtilesUrl(worker);
  // 3) Direct GCS
  if (await probeUrl(GCS_GBA_VT)) return toPmtilesUrl(GCS_GBA_VT);
  // 4) Local (dev builds)
  const local = withAssetVersion(new URL(`data/gba/${GCS_VT_FILENAME}`, document.baseURI).href);
  if (await probeUrl(local)) return toPmtilesUrl(local);
  return toPmtilesUrl(worker);
}

// ── Floor-colour expression ───────────────────────────────────────────────────

/** ['match', ['get', 'fc'], 0, color0, 1, color1, … fallback] */
const FC_COLOR_EXPR = [
  'match', ['get', 'fc'],
  0, GBA_FLOOR_COLORS[0],
  1, GBA_FLOOR_COLORS[1],
  2, GBA_FLOOR_COLORS[2],
  3, GBA_FLOOR_COLORS[3],
  GBA_FLOOR_COLORS[0]
];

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

function paintOverrideParts(rawFc) {
  const fillFeatures = [];
  const labelFeatures = [];
  for (const f of (rawFc && rawFc.features) || []) {
    const props = f.properties || {};
    const floors = Number(props.floors) || 0;
    const fc = Math.max(0, Math.min(3, floorClassIndex(null, floors)));
    fillFeatures.push({
      type: 'Feature',
      geometry: f.geometry,
      properties: {
        role: props.role || 'tower',
        id: props.id || '',
        fill: GBA_FLOOR_COLORS[fc],
        floors
      }
    });
    const text = partFloorLabel(props.role, floors);
    const mid = partMid(f);
    if (text && mid) {
      labelFeatures.push({
        type: 'Feature',
        properties: { label: text },
        geometry: { type: 'Point', coordinates: mid }
      });
    }
  }
  return {
    fill: { type: 'FeatureCollection', features: fillFeatures },
    labels: { type: 'FeatureCollection', features: labelFeatures }
  };
}

function collectPartPolygons(partFillFc) {
  const polys = [];
  for (const f of (partFillFc && partFillFc.features) || []) {
    const g = f.geometry;
    if (!g) continue;
    if (g.type === 'Polygon') polys.push({ type: 'Polygon', coordinates: g.coordinates });
    else if (g.type === 'MultiPolygon') {
      for (const poly of g.coordinates) polys.push({ type: 'Polygon', coordinates: poly });
    }
  }
  return polys;
}

function buildPartSuppressFilter(partFillFc) {
  const polys = collectPartPolygons(partFillFc);
  if (!polys.length) return null;
  const withinExprs = polys.map((p) => ['within', p]);
  if (withinExprs.length === 1) return ['!', withinExprs[0]];
  return ['!', ['any', ...withinExprs]];
}

function loadParts() {
  if (partsFillFc && partsLabelFc) {
    return Promise.resolve({ fill: partsFillFc, labels: partsLabelFc });
  }
  if (!partsP) {
    const url = withAssetVersion('data/gba/bldg-overrides.geojson');
    partsP = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((fc) => paintOverrideParts(confirmedPartFeatures(fc)))
      .then((packed) => {
        partsFillFc = packed.fill;
        partsLabelFc = packed.labels;
        return packed;
      })
      .catch((err) => {
        partsP = null;
        partsFillFc = EMPTY_FC();
        partsLabelFc = EMPTY_FC();
        console.warn('[gbaFootprintGl] parts', err?.message || err);
        return { fill: partsFillFc, labels: partsLabelFc };
      });
  }
  return partsP;
}

function applyPartSuppressFilter(map, partFillFc) {
  const suppress = buildPartSuppressFilter(partFillFc);
  for (const id of [FILL_ID, OUTLINE_ID]) {
    if (!map.getLayer(id)) continue;
    try {
      if (suppress) map.setFilter(id, suppress);
      else map.setFilter(id, null);
    } catch { /* */ }
  }
  if (map.getLayer(LABEL_ID)) {
    try {
      map.setFilter(LABEL_ID, suppress ? ['all', VT_LABEL_FILTER, suppress] : VT_LABEL_FILTER);
    } catch { /* */ }
  }
}

function setGeoData(sourceId, fc) {
  const src = mapRef?.getSource(sourceId);
  if (src && typeof src.setData === 'function') src.setData(fc || EMPTY_FC());
}

function setPartsData(fill, labels) {
  setGeoData(PART_SRC, fill);
  setGeoData(PART_LABEL_SRC, labels);
}

// ── Missing buildings (small GeoJSON) ─────────────────────────────────────────

function loadMissing() {
  if (missingFc) return Promise.resolve(missingFc);
  if (!missingP) {
    const url = withAssetVersion('data/gba/bldg-missing.geojson');
    missingP = fetch(url)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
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
      })
      .catch((err) => {
        missingP = null;
        missingFc = EMPTY_FC();
        console.warn('[gbaFootprintGl] missing', err?.message || err);
        return missingFc;
      });
  }
  return missingP;
}

function setMissingData(fc) {
  setGeoData(MISSING_SRC, fc);
}

// ── Layer setup ───────────────────────────────────────────────────────────────

function ensureLayers(map) {
  const before = insertBefore(map);

  if (!map.getSource(MISSING_SRC)) {
    map.addSource(MISSING_SRC, { type: 'geojson', data: EMPTY_FC() });
  }
  if (!map.getSource(PART_SRC)) {
    map.addSource(PART_SRC, { type: 'geojson', data: EMPTY_FC() });
  }
  if (!map.getSource(PART_LABEL_SRC)) {
    map.addSource(PART_LABEL_SRC, { type: 'geojson', data: EMPTY_FC() });
  }

  if (map.getSource(SRC) && !map.getLayer(FILL_ID)) {
    const spec = {
      id: FILL_ID,
      type: 'fill',
      source: SRC,
      'source-layer': SOURCE_LAYER,
      minzoom: MIN_ZOOM,
      maxzoom: 22,
      layout: { visibility: 'none' },
      paint: {
        'fill-color': FC_COLOR_EXPR,
        'fill-opacity': FILL_OPACITY
      }
    };
    if (before) map.addLayer(spec, before); else map.addLayer(spec);
  }

  if (map.getSource(SRC) && !map.getLayer(OUTLINE_ID)) {
    const spec = {
      id: OUTLINE_ID,
      type: 'line',
      source: SRC,
      'source-layer': SOURCE_LAYER,
      minzoom: OUTLINE_ZOOM,
      maxzoom: 22,
      layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#431407',
        'line-width': 0.6,
        'line-opacity': OUTLINE_OPACITY
      }
    };
    if (before) map.addLayer(spec, before); else map.addLayer(spec);
  }

  if (!map.getLayer(MISSING_FILL_ID)) {
    const spec = {
      id: MISSING_FILL_ID,
      type: 'fill',
      source: MISSING_SRC,
      minzoom: MIN_ZOOM,
      maxzoom: 22,
      layout: { visibility: 'none' },
      paint: { 'fill-color': MISSING_FILL, 'fill-opacity': FILL_OPACITY }
    };
    if (before) map.addLayer(spec, before); else map.addLayer(spec);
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
    if (before) map.addLayer(spec, before); else map.addLayer(spec);
  }

  if (!map.getLayer(PART_FILL_ID)) {
    const spec = {
      id: PART_FILL_ID,
      type: 'fill',
      source: PART_SRC,
      minzoom: MIN_ZOOM,
      maxzoom: 22,
      layout: { visibility: 'none' },
      paint: {
        'fill-color': ['coalesce', ['get', 'fill'], GBA_FLOOR_COLORS[3]],
        'fill-opacity': FILL_OPACITY
      }
    };
    if (before) map.addLayer(spec, before); else map.addLayer(spec);
  }

  if (!map.getLayer(PART_OUTLINE_ID)) {
    const spec = {
      id: PART_OUTLINE_ID,
      type: 'line',
      source: PART_SRC,
      minzoom: OUTLINE_ZOOM,
      maxzoom: 22,
      layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#431407',
        'line-width': 0.8,
        'line-opacity': OUTLINE_OPACITY,
        'line-dasharray': [
          'match', ['get', 'role'],
          'podium', ['literal', [5, 4]],
          ['literal', [1]]
        ]
      }
    };
    if (before) map.addLayer(spec, before); else map.addLayer(spec);
  }

  if (map.getSource(SRC) && !map.getLayer(LABEL_ID)) {
    const spec = {
      id: LABEL_ID,
      type: 'symbol',
      source: SRC,
      'source-layer': SOURCE_LAYER,
      minzoom: LABEL_ZOOM,
      maxzoom: 22,
      filter: VT_LABEL_FILTER,
      layout: {
        visibility: 'none',
        'text-field': ['to-string', ['get', 'f']],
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
    if (before) map.addLayer(spec, before); else map.addLayer(spec);
  }

  if (!map.getLayer(PART_LABEL_ID)) {
    const spec = {
      id: PART_LABEL_ID,
      type: 'symbol',
      source: PART_LABEL_SRC,
      minzoom: LABEL_ZOOM,
      maxzoom: 22,
      filter: ['has', 'label'],
      layout: {
        visibility: 'none',
        'text-field': ['get', 'label'],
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
    if (before) map.addLayer(spec, before); else map.addLayer(spec);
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
}

// ── Visibility control ────────────────────────────────────────────────────────

function effectiveOn() {
  return visible && !pitchMode();
}

const GBA_LAYER_IDS = [
  FILL_ID, OUTLINE_ID, MISSING_FILL_ID, MISSING_OUTLINE_ID,
  PART_FILL_ID, PART_OUTLINE_ID, LABEL_ID, PART_LABEL_ID
];

function setLayerVis(map, on) {
  const show = on && effectiveOn();
  for (const id of GBA_LAYER_IDS) {
    if (!map.getLayer(id)) continue;
    try { map.setLayoutProperty(id, 'visibility', show ? 'visible' : 'none'); } catch { /* */ }
  }
  if (!show) setMissingData(EMPTY_FC());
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
  try { await mountP; } catch (err) {
    console.warn('[gbaFootprintGl] mount', err?.message || err);
    return;
  }
  overlayReadyP = (async () => {
    try {
      const [miss, packed] = await Promise.all([loadMissing(), loadParts()]);
      if (!visible) return;
      setMissingData(miss);
      setPartsData(packed.fill, packed.labels);
      applyPartSuppressFilter(map, packed.fill);
    } catch { /* silent */ }
    setLayerVis(map, true);
  })();
  await overlayReadyP;
  overlayReadyP = null;
}

export function setGbaFootprintVisibleGl(on) {
  return applyVisible(on).catch((err) => {
    console.warn('[gbaFootprintGl] visible', err?.message || err);
  });
}

export function gbaFootprintGlLayerIds() {
  return GBA_LAYER_IDS;
}

export function initGbaFootprintGl(map) {
  if (!map) return;
  mapRef = map;
  ensureLayers(map);

  // Hide when pitch-mode (3D buildings) active
  map.on('moveend', () => {
    if (!visible) return;
    if (pitchMode()) setLayerVis(map, false);
    else setLayerVis(map, true);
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
    whenReady: () => overlayReadyP || Promise.resolve(),
    layerIds: gbaFootprintGlLayerIds
  };
}
