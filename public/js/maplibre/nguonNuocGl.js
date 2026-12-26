/**
 * Hành lang bảo vệ nguồn nước và cảnh báo công trình — MapLibre.
 * Lớp nền: #chk_nguon_nuoc, #chk_nguon_nuoc_cb. Chỉ tải khi người dùng bật.
 */

import { escapeHtml, fmtNum } from '../utils.js';
import { withDataVersion } from '../dataManifest.js';
import { trackWork } from '../loadProgress.js';
import { ANCHOR } from './style.js';
import { isMapClickLocked } from './sketchSession.js';
import { colorOfReason, parseWarnRow, reasonLines } from '../nguonNuocCore.js';

const SRC_ZONE = 'base-nguon-nuoc-vung';
const SRC_BANK = 'base-nguon-nuoc-bo';
const SRC_SHORE = 'base-nguon-nuoc-satlo';
const SRC_MARK = 'base-nguon-nuoc-moc';
const SRC_WARN = 'base-nguon-nuoc-cb';
const LAYER_ZONE = 'base-nguon-nuoc-vung-fill';
const LAYER_BANK = 'base-nguon-nuoc-bo-line';
const LAYER_SHORE = 'base-nguon-nuoc-satlo-line';
const LAYER_MARK = 'base-nguon-nuoc-moc-point';
const LAYER_WARN = 'base-nguon-nuoc-cb-point';
const CELL = 0.01;

const $ = (id) => document.getElementById(id);
const emptyFc = () => ({ type: 'FeatureCollection', features: [] });

let mapRef = null;
let wired = false;
let layerOn = false;
let warnOn = false;
let zones = null;
let banks = null;
let shores = null;
let marks = null;
let pack = null;
let popup = null;
const loads = new Map();

function loadJson(key, href) {
  if (loads.has(key)) return loads.get(key);
  const job = fetch(withDataVersion(href)).then((res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }).catch((err) => {
    loads.delete(key);
    throw err;
  });
  loads.set(key, job);
  return job;
}

function indexPack(data) {
  const wards = data.wards || [];
  const grid = new Map();
  const list = (data.pts || []).map((row) => {
    const pt = parseWarnRow(row, wards.map((w) => w.name || w));
    const key = `${Math.floor(pt.lng / CELL)}:${Math.floor(pt.lat / CELL)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(pt);
    return pt;
  });
  return { ...data, list, grid };
}

function beforeId(map) {
  if (map.getLayer(ANCHOR.labels)) return ANCHOR.labels;
  if (map.getLayer(ANCHOR.admin)) return ANCHOR.admin;
  return undefined;
}

function addLayer(map, spec) {
  if (map.getLayer(spec.id)) return;
  const before = beforeId(map);
  if (before) map.addLayer(spec, before);
  else map.addLayer(spec);
}

function ensureLayers(map) {
  const empty = emptyFc();
  if (!map.getSource(SRC_ZONE)) map.addSource(SRC_ZONE, { type: 'geojson', data: empty });
  if (!map.getSource(SRC_BANK)) map.addSource(SRC_BANK, { type: 'geojson', data: empty });
  if (!map.getSource(SRC_SHORE)) map.addSource(SRC_SHORE, { type: 'geojson', data: empty });
  if (!map.getSource(SRC_MARK)) map.addSource(SRC_MARK, { type: 'geojson', data: empty });
  if (!map.getSource(SRC_WARN)) map.addSource(SRC_WARN, { type: 'geojson', data: empty });
  addLayer(map, {
    id: LAYER_ZONE,
    type: 'fill',
    source: SRC_ZONE,
    layout: { visibility: 'none' },
    paint: { 'fill-color': '#38bdf8', 'fill-opacity': 0.28 }
  });
  addLayer(map, {
    id: LAYER_BANK,
    type: 'line',
    source: SRC_BANK,
    layout: { visibility: 'none' },
    paint: { 'line-color': '#0284c7', 'line-width': 2 }
  });
  addLayer(map, {
    id: LAYER_SHORE,
    type: 'line',
    source: SRC_SHORE,
    layout: { visibility: 'none' },
    paint: { 'line-color': '#ea580c', 'line-width': 2.4, 'line-dasharray': [2, 1.4] }
  });
  addLayer(map, {
    id: LAYER_MARK,
    type: 'circle',
    source: SRC_MARK,
    minzoom: 13,
    layout: { visibility: 'none' },
    paint: {
      'circle-radius': 3.5,
      'circle-color': '#e0f2fe',
      'circle-stroke-color': '#0369a1',
      'circle-stroke-width': 1
    }
  });
  addLayer(map, {
    id: LAYER_WARN,
    type: 'circle',
    source: SRC_WARN,
    minzoom: 13,
    layout: { visibility: 'none' },
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 3, 16, 5],
      'circle-color': ['get', 'fill'],
      'circle-stroke-color': '#7f1d1d',
      'circle-stroke-width': 1,
      'circle-opacity': 0.95
    }
  });
}

function setVis(map, id, on) {
  if (!map.getLayer(id)) return;
  map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
}

function writeWarn(map) {
  const src = map.getSource(SRC_WARN);
  if (!src) return;
  if (!warnOn || !pack) {
    src.setData(emptyFc());
    return;
  }
  const b = map.getBounds();
  const pts = (pack.list || []).filter((pt) => (
    pt.lng >= b.getWest() - 0.02 && pt.lng <= b.getEast() + 0.02
    && pt.lat >= b.getSouth() - 0.02 && pt.lat <= b.getNorth() + 0.02
  ));
  src.setData({
    type: 'FeatureCollection',
    features: pts.map((pt) => ({
      type: 'Feature',
      properties: { fill: colorOfReason(pt.reason), ...pt },
      geometry: { type: 'Point', coordinates: [pt.lng, pt.lat] }
    }))
  });
}

function paintBox() {
  const box = $('nguonNuocBox');
  if (!box) return;
  if (!layerOn && !warnOn) {
    box.style.display = 'none';
    return;
  }
  box.style.display = '';
  const t = pack?.totals || {};
  const legal = layerOn
    ? `<p>Hành lang phía đất theo phạm vi từng đoạn. Nét cam là bờ sạt lở, ô nhiễm. QĐ 1760/QĐ-UBND ngày 20/6/2025.</p>`
    : '';
  const warn = warnOn && pack
    ? `<div class="flood-kpis">
        <div class="flood-kpi"><span>Trong hành lang</span><b>${fmtNum(t.corridor || 0)}</b></div>
        <div class="flood-kpi"><span>Sát mép bờ</span><b>${fmtNum(t.bank || 0)}</b></div>
        <div class="flood-kpi"><span>Bờ sạt lở, ô nhiễm</span><b>${fmtNum(t.shore || 0)}</b></div>
      </div>`
    : (warnOn ? '<p class="flood-muted">Đang tải cảnh báo…</p>' : '');
  box.innerHTML = legal + warn;
}

function sync(map) {
  const showLegal = layerOn || warnOn;
  map.getSource(SRC_ZONE)?.setData(showLegal && zones ? zones : emptyFc());
  map.getSource(SRC_BANK)?.setData(showLegal && banks ? banks : emptyFc());
  map.getSource(SRC_SHORE)?.setData(showLegal && shores ? shores : emptyFc());
  map.getSource(SRC_MARK)?.setData(layerOn && marks ? marks : emptyFc());
  setVis(map, LAYER_ZONE, showLegal);
  setVis(map, LAYER_BANK, showLegal);
  setVis(map, LAYER_SHORE, showLegal);
  setVis(map, LAYER_MARK, layerOn);
  setVis(map, LAYER_WARN, warnOn);
  writeWarn(map);
  paintBox();
}

async function ensureLegal() {
  const [z, b, s, m] = await Promise.all([
    loadJson('zone', 'data/nguon-nuoc/hanh-lang-vung.geojson'),
    loadJson('bank', 'data/nguon-nuoc/bo-hanh-lang.geojson'),
    loadJson('shore', 'data/nguon-nuoc/bo-sat-lo.geojson'),
    loadJson('mark', 'data/nguon-nuoc/moc.geojson')
  ]);
  zones = z;
  banks = b;
  shores = s;
  marks = m;
}

async function ensureWarn() {
  if (pack) return pack;
  const data = await loadJson('warn', 'data/gba/nguon-nuoc-canh-bao.json');
  pack = indexPack(data);
  return pack;
}

function linePopup(feature, lngLat) {
  const p = feature?.properties || {};
  const bits = [
    p.tensong || 'Nguồn nước',
    p.bo ? `Bờ ${String(p.bo).toLowerCase()}` : '',
    p.phamvi ? `Phạm vi ${p.phamvi}${/^\d/.test(String(p.phamvi)) ? ' m' : ''}` : '',
    p.chucnang ? `Chức năng ${p.chucnang}` : '',
    p.ghichu || ''
  ].filter(Boolean);
  const Popup = window.maplibregl?.Popup;
  if (!Popup || !mapRef) return;
  popup?.remove();
  popup = new Popup({ closeOnClick: true, maxWidth: '280px' })
    .setLngLat(lngLat)
    .setHTML(`<div class="violate-pop"><b>${escapeHtml(bits[0])}</b>${bits.slice(1).map((x) => `<span>${escapeHtml(x)}</span>`).join('')}<span>QĐ 1760/QĐ-UBND ngày 20/6/2025</span></div>`)
    .addTo(mapRef);
}

export function initNguonNuocGl(map) {
  if (!map) return;
  mapRef = map;
  ensureLayers(map);
  if (wired) return;
  wired = true;

  const refresh = () => {
    if (!layerOn && !warnOn) return;
    sync(map);
  };
  map.on('moveend', refresh);

  map.on('click', LAYER_WARN, (e) => {
    if (isMapClickLocked() || !warnOn) return;
    const f = e.features?.[0];
    if (!f?.properties) return;
    const { fill, ...pt } = f.properties;
    const Popup = window.maplibregl?.Popup;
    if (!Popup) return;
    popup?.remove();
    popup = new Popup({ closeOnClick: true, maxWidth: '300px', className: 'violate-popup' })
      .setLngLat(e.lngLat)
      .setHTML(`<div class="violate-pop"><b>Công trình hành lang, bờ sông</b>${reasonLines(pt).map((line) => `<span>${escapeHtml(line)}</span>`).join('')}<span>Phường, xã: ${escapeHtml(pt.ward || 'chưa rõ')}</span></div>`)
      .addTo(map);
  });
  for (const id of [LAYER_BANK, LAYER_SHORE, LAYER_ZONE]) {
    map.on('click', id, (e) => {
      if (isMapClickLocked() || (!layerOn && !warnOn)) return;
      if (map.getZoom() < 12) return;
      linePopup(e.features?.[0], e.lngLat);
    });
  }

  const chk = $('chk_nguon_nuoc');
  const warn = $('chk_nguon_nuoc_cb');
  if (chk) chk.checked = false;
  if (warn) warn.checked = false;
  chk?.addEventListener('change', () => {
    layerOn = !!chk.checked;
    if (!layerOn && !warnOn) {
      sync(map);
      return;
    }
    trackWork('Hành lang nguồn nước', ensureLegal()).then(() => sync(map)).catch((err) => {
      console.warn('Hành lang nguồn nước:', err);
    });
  });
  warn?.addEventListener('change', () => {
    warnOn = !!warn.checked;
    if (!warnOn && !layerOn) {
      sync(map);
      return;
    }
    const job = Promise.all([ensureLegal(), warnOn ? ensureWarn() : Promise.resolve()]);
    trackWork('Cảnh báo hành lang nguồn nước', job).then(() => sync(map)).catch((err) => {
      console.warn('Cảnh báo hành lang nguồn nước:', err);
      const box = $('nguonNuocBox');
      if (box) box.innerHTML = '<p>Chưa có tệp cảnh báo hành lang nguồn nước.</p>';
    });
  });
}
