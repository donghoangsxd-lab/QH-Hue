/**
 * Đường sắt & đường thủy OSM — MapLibre (#chk_osmRail, #chk_osmWater + #chk_roads).
 */

import { geeApi } from '../api.js';
import { state } from '../state.js';
import { escapeHtml, fmtNum } from '../utils.js';
import { clipOsmFeatures, countGroups } from '../osmClip.js';
import { trackWork } from '../loadProgress.js';
import { ANCHOR } from './style.js';
import { isSketchSessionActive } from './sketchSession.js';

const RAIL_MIN_ZOOM = 11;

const SRC_RAIL = 'base-osm-rail-lines';
const SRC_STOPS = 'base-osm-rail-stops';
const SRC_WATER = 'base-osm-water-lines';
const SRC_FERRY = 'base-osm-ferry-points';

const LAYER_RAIL_BASE = 'base-osm-rail-base';
const LAYER_RAIL_TIES = 'base-osm-rail-ties';
const LAYER_RAIL_STOP = 'base-osm-rail-stop';
const LAYER_WATER_LINE = 'base-osm-water-line';
const LAYER_FERRY_PT = 'base-osm-ferry-point';

const RAIL_BASE = { color: '#1e293b', width: 5.5 };
const RAIL_TIES = { color: '#f8fafc', width: 2, dash: [7, 7] };

const $ = (id) => document.getElementById(id);
const emptyFc = () => ({ type: 'FeatureCollection', features: [] });

let mapRef = null;
let wired = false;
let raw = null;
let clipped = null;
let clippedSource = null;
let promise = null;
let loadError = '';
let waitTimer = null;
let popup = null;

function boundariesReady() {
  return (state.wardLabelsList || []).some((w) => w.geometry);
}

function hueFeatures() {
  if (!raw) return null;
  // Chưa có ranh: hiện raw để lớp không trống khi MapLibre boot trước ward.
  if (!boundariesReady()) return raw;
  if (clipped && clippedSource === state.wardLabelsList) return clipped;
  const geometries = (state.wardLabelsList || []).map((w) => w.geometry).filter(Boolean);
  clipped = clipOsmFeatures(raw, geometries);
  clippedSource = state.wardLabelsList;
  return clipped;
}

function loadOsmOpen() {
  if (!promise) {
    promise = trackWork('Đường sắt, đường thủy', fetch(geeApi('action=getOsmOpen'))
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (!r.ok || !d || d.error || !d.geojson || !Array.isArray(d.geojson.features)) {
          const msg = d && d.rawDataList
            ? 'Máy chủ chưa hỗ trợ lớp OpenStreetMap'
            : ((d && d.message) || `HTTP ${r.status}`);
          throw new Error(msg);
        }
        raw = d.geojson.features;
        clipped = null;
        return d;
      })
      .catch((err) => {
        loadError = err.message || String(err);
        promise = null;
        throw err;
      }));
  }
  return promise;
}

function groupOn(id) {
  return !!$(id)?.checked;
}

function roadsOn() {
  return groupOn('chk_roads');
}

function railWanted() {
  return roadsOn() && groupOn('chk_osmRail');
}

function waterWanted() {
  return roadsOn() && groupOn('chk_osmWater');
}

function syncRoadChildren() {
  const roads = roadsOn();
  ['osmRailRow', 'osmWaterRow'].forEach((id) => {
    const row = $(id);
    if (row) row.hidden = !roads;
  });
  if (roads) return;
  ['chk_osmRail', 'chk_osmWater'].forEach((id) => {
    const el = $(id);
    if (el && el.checked) el.checked = false;
  });
}

function anyOn() {
  return railWanted() || waterWanted();
}

function railZoomOk(map) {
  return (map?.getZoom?.() || 0) >= RAIL_MIN_ZOOM;
}

function insertBefore(map) {
  if (map.getLayer(ANCHOR.labels)) return ANCHOR.labels;
  if (map.getLayer(ANCHOR.admin)) return ANCHOR.admin;
  return undefined;
}

function popupHtml(props) {
  const extra = props.lengthKm > 0 ? `<div>${fmtNum(props.lengthKm)} km</div>` : '';
  return `<b>${escapeHtml(props.name || '')}</b><div>${escapeHtml(props.kind || '')}</div>${extra}<div>OpenStreetMap, trong ranh 40 phường xã</div>`;
}

function ensureLayers(map) {
  const before = insertBefore(map);
  const addSrc = (id, data) => {
    if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: data || emptyFc() });
  };
  addSrc(SRC_RAIL, emptyFc());
  addSrc(SRC_STOPS, emptyFc());
  addSrc(SRC_WATER, emptyFc());
  addSrc(SRC_FERRY, emptyFc());

  const addLine = (id, src, paint, minzoom) => {
    if (map.getLayer(id)) return;
    const spec = {
      id,
      type: 'line',
      source: src,
      minzoom: minzoom ?? 0,
      layout: { visibility: 'none' },
      paint: {
        'line-color': paint.color,
        'line-width': paint.width,
        'line-opacity': paint.opacity ?? 0.95
      }
    };
    if (paint.dash) spec.paint['line-dasharray'] = paint.dash;
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  };

  addLine(LAYER_RAIL_BASE, SRC_RAIL, { ...RAIL_BASE, opacity: 1 }, RAIL_MIN_ZOOM);
  addLine(LAYER_RAIL_TIES, SRC_RAIL, RAIL_TIES, RAIL_MIN_ZOOM);

  if (!map.getLayer(LAYER_RAIL_STOP)) {
    const spec = {
      id: LAYER_RAIL_STOP,
      type: 'circle',
      source: SRC_STOPS,
      minzoom: RAIL_MIN_ZOOM,
      layout: { visibility: 'none' },
      paint: {
        'circle-radius': 5,
        'circle-color': '#ffffff',
        'circle-stroke-color': '#1e293b',
        'circle-stroke-width': 2
      }
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  }

  addLine(LAYER_WATER_LINE, SRC_WATER, { color: '#0284c7', width: 2.5 }, 0);

  if (!map.getLayer(LAYER_FERRY_PT)) {
    const spec = {
      id: LAYER_FERRY_PT,
      type: 'circle',
      source: SRC_FERRY,
      layout: { visibility: 'none' },
      paint: {
        'circle-radius': 5,
        'circle-color': '#ffffff',
        'circle-stroke-color': '#0284c7',
        'circle-stroke-width': 2
      }
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  }
}

function writeSrc(map, id, features) {
  const src = map.getSource(id);
  if (src && typeof src.setData === 'function') {
    src.setData({ type: 'FeatureCollection', features: features || [] });
  }
}

function pickGroup(feats, group) {
  return (feats || []).filter((f) => f.properties && f.properties.group === group);
}

function lineFeatures(feats) {
  return feats.map((f) => ({
    type: 'Feature',
    properties: { ...(f.properties || {}) },
    geometry: f.geometry
  }));
}

function pointFeatures(feats) {
  return feats.map((f) => {
    const p = f.properties || {};
    const lng = Number(p.lng);
    const lat = Number(p.lat);
    return {
      type: 'Feature',
      properties: { ...p },
      geometry: { type: 'Point', coordinates: [lng, lat] }
    };
  });
}

function setVis(map, id, on) {
  if (!map.getLayer(id)) return;
  try {
    map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  } catch { /* */ }
}

function paintRailHint() {
  const hint = $('railHint');
  if (!hint) return;
  const on = railWanted();
  if (!on) { hint.textContent = ''; return; }
  hint.textContent = railZoomOk(mapRef) ? '' : '(phóng tới mức 11)';
}

function paintRail() {
  const legend = $('railLegend');
  const on = railWanted();
  if (legend) legend.style.display = on ? '' : 'none';
  paintRailHint();
  const st = $('railStatus');
  if (!st) return;
  st.classList.remove('is-warn');
  if (!on) { st.textContent = ''; return; }
  if (loadError && !raw) { st.textContent = 'Chưa tải được đường sắt.'; st.classList.add('is-warn'); return; }
  if (!hueFeatures()) { st.textContent = raw ? 'Đang cắt theo ranh phường, xã…' : 'Đang tải đường sắt…'; return; }
  st.textContent = '';
}

function paintBox(data) {
  const box = $('osmOpenBox');
  const legend = $('osmOpenLegend');
  const stats = $('osmOpenStats');
  const water = waterWanted();
  paintRail();
  if (box) box.style.display = water ? '' : 'none';
  if (!water) return;
  if (legend) {
    legend.innerHTML = '<span><i class="sat-swatch" style="background:#0284c7"></i>Sông, kênh, bến thủy</span>';
  }
  if (!stats) return;
  if (!data && loadError) {
    stats.innerHTML = `<div class="flood-muted">${escapeHtml(loadError)}</div>`;
    return;
  }
  const feats = hueFeatures();
  if (!feats) {
    stats.innerHTML = '<div class="flood-muted">Đang cắt theo ranh 40 phường, xã…</div>';
    return;
  }
  const c = countGroups(feats);
  stats.innerHTML = `<div class="flood-wards">
      <span>Sông, kênh <b>${fmtNum(c.water || 0)}</b></span>
      <span>Bến thủy <b>${fmtNum(c.ferry || 0)}</b></span>
    </div>
    <div class="flood-muted">${escapeHtml(data?.note || '')} Số lượng và chiều dài chỉ tính phần nằm trong ranh 40 phường, xã. Nguồn: ${escapeHtml(data?.source || 'OpenStreetMap')}.</div>`;
}

function watchBoundaries(refresh) {
  if (waitTimer || !anyOn() || boundariesReady()) return;
  waitTimer = setInterval(() => {
    if (!anyOn() || boundariesReady()) {
      clearInterval(waitTimer);
      waitTimer = null;
      if (anyOn() && boundariesReady()) refresh();
    }
  }, 400);
}

function drawLayers() {
  const map = mapRef;
  if (!map) return;
  ensureLayers(map);
  const feats = hueFeatures();
  const rail = railWanted();
  const water = waterWanted();
  const railShow = rail && railZoomOk(map);

  if (!feats || (!rail && !water)) {
    writeSrc(map, SRC_RAIL, []);
    writeSrc(map, SRC_STOPS, []);
    writeSrc(map, SRC_WATER, []);
    writeSrc(map, SRC_FERRY, []);
    [LAYER_RAIL_BASE, LAYER_RAIL_TIES, LAYER_RAIL_STOP, LAYER_WATER_LINE, LAYER_FERRY_PT]
      .forEach((id) => setVis(map, id, false));
    return;
  }

  if (railShow) {
    writeSrc(map, SRC_RAIL, lineFeatures(pickGroup(feats, 'rail')));
    writeSrc(map, SRC_STOPS, pointFeatures(pickGroup(feats, 'railStop')));
    setVis(map, LAYER_RAIL_BASE, true);
    setVis(map, LAYER_RAIL_TIES, true);
    setVis(map, LAYER_RAIL_STOP, true);
  } else {
    writeSrc(map, SRC_RAIL, []);
    writeSrc(map, SRC_STOPS, []);
    setVis(map, LAYER_RAIL_BASE, false);
    setVis(map, LAYER_RAIL_TIES, false);
    setVis(map, LAYER_RAIL_STOP, false);
  }

  if (water) {
    writeSrc(map, SRC_WATER, lineFeatures(pickGroup(feats, 'water')));
    writeSrc(map, SRC_FERRY, pointFeatures(pickGroup(feats, 'ferry')));
    setVis(map, LAYER_WATER_LINE, true);
    setVis(map, LAYER_FERRY_PT, true);
  } else {
    writeSrc(map, SRC_WATER, []);
    writeSrc(map, SRC_FERRY, []);
    setVis(map, LAYER_WATER_LINE, false);
    setVis(map, LAYER_FERRY_PT, false);
  }
}

function refresh() {
  syncRoadChildren();
  paintBox(null);
  if (!anyOn()) {
    if (waitTimer) { clearInterval(waitTimer); waitTimer = null; }
    drawLayers();
    return;
  }
  loadOsmOpen()
    .then((d) => { paintBox(d); drawLayers(); watchBoundaries(refresh); })
    .catch(() => { paintBox(null); drawLayers(); });
}

export function setOsmOpenFromChecks() {
  refresh();
}

export function osmOpenGlLayerIds() {
  return [LAYER_RAIL_BASE, LAYER_RAIL_TIES, LAYER_RAIL_STOP, LAYER_WATER_LINE, LAYER_FERRY_PT];
}

export function initOsmOpenGl(map) {
  if (!map) return;
  mapRef = map;
  ensureLayers(map);

  const onInteract = (e) => {
    if (isSketchSessionActive()) return;
    const f = e.features?.[0];
    if (!f?.properties) return;
    const Popup = window.maplibregl?.Popup;
    if (!Popup) return;
    popup?.remove();
    popup = new Popup({ closeOnClick: true, maxWidth: '280px' })
      .setLngLat(e.lngLat)
      .setHTML(popupHtml(f.properties))
      .addTo(map);
  };

  if (!wired) {
    wired = true;
    for (const lid of [LAYER_RAIL_TIES, LAYER_RAIL_STOP, LAYER_WATER_LINE, LAYER_FERRY_PT]) {
      map.on('click', lid, onInteract);
    }
    ['chk_osmRail', 'chk_osmWater', 'chk_roads'].forEach((id) => {
      $(id)?.addEventListener('change', refresh);
    });
    map.on('zoomend', () => {
      if (!railWanted()) return;
      paintRailHint();
      drawLayers();
    });
    syncRoadChildren();
    paintRailHint();
  }
}