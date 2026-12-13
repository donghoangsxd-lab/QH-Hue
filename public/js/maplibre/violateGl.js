/**
 * Công trình vi phạm hành lang / rừng / mở đường / cây xanh — MapLibre (#chk_violate).
 */

import { escapeHtml, fmtNum } from '../utils.js';
import { setRiverCounts, setWardRiverHtml } from '../uiComponents.js';
import { trackWork } from '../loadProgress.js';
import { ANCHOR } from './style.js';
import { isSketchSessionActive } from './sketchSession.js';

const SRC_PT = 'base-violate-points';
const SRC_CORRIDOR = 'base-violate-corridor';
const LAYER_PT = 'base-violate-point';
const LAYER_CORRIDOR = 'base-violate-corridor';
const MIN_CLICK_Z = 14;
const CELL = 0.008;
const MAX_MARKS = 4000;

const REASON_CORRIDOR = 1;
const REASON_FOREST = 6;
const REASON_ROAD = 8;
const REASON_GREEN = 16;

const $ = (id) => document.getElementById(id);
const emptyFc = () => ({ type: 'FeatureCollection', features: [] });

let mapRef = null;
let visible = false;
let wired = false;
let pack = null;
let loadP = null;
let lineGeo = null;
let lineP = null;
let popup = null;

function colorOf(reason) {
  // GeoJSON / feature-state có thể stringify — ép số như Leaflet.
  const r = Number(reason) || 0;
  const corridor = r & REASON_CORRIDOR;
  const forest = r & REASON_FOREST;
  const road = r & REASON_ROAD;
  const green = r & REASON_GREEN;
  const n = (corridor ? 1 : 0) + (forest ? 1 : 0) + (road ? 1 : 0) + (green ? 1 : 0);
  if (n > 1) return '#c084fc';
  if (corridor) return '#f87171';
  if (forest) return '#fbbf24';
  if (road) return '#38bdf8';
  if (green) return '#4ade80';
  return '#f87171';
}

function parseRow(row, wards, version) {
  // Khớp violateLayer.js: v≥5 hoặc hàng ≥8 cột → reason ở [6] (bit GREEN=16, ROAD=8…).
  if ((version >= 5) || row.length >= 8) {
    return {
      lng: Number(row[0]), lat: Number(row[1]),
      ac: Number(row[2]) || 0, af: Number(row[3]) || 0,
      ar: Number(row[4]) || 0, ag: Number(row[5]) || 0,
      reason: Number(row[6]) || 0,
      ward: wards[row[7]] ? wards[row[7]].name : ''
    };
  }
  return {
    lng: Number(row[0]), lat: Number(row[1]),
    ac: Number(row[2]) || 0, af: Number(row[3]) || 0,
    ar: 0, ag: 0, reason: Number(row[4]) || 0,
    ward: wards[row[5]] ? wards[row[5]].name : ''
  };
}

function indexPoints(pts, wards, version) {
  const grid = new Map();
  const list = (pts || []).map((row) => {
    const pt = parseRow(row, wards, version);
    const key = `${Math.floor(pt.lng / CELL)}:${Math.floor(pt.lat / CELL)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(pt);
    return pt;
  });
  return { list, grid };
}

function cellsInBounds(bounds) {
  const x0 = Math.floor(bounds.getWest() / CELL);
  const x1 = Math.floor(bounds.getEast() / CELL);
  const y0 = Math.floor(bounds.getSouth() / CELL);
  const y1 = Math.floor(bounds.getNorth() / CELL);
  const keys = [];
  for (let x = x0; x <= x1; x += 1) {
    for (let y = y0; y <= y1; y += 1) keys.push(`${x}:${y}`);
  }
  return keys;
}

function pointsInBounds(bounds) {
  // Khớp Leaflet: pointsIn(m.getBounds().pad(0.2)) — pad tỷ lệ cạnh khung.
  if (!pack?.grid) return [];
  const pad = 0.2;
  const w0 = bounds.getWest();
  const e0 = bounds.getEast();
  const s0 = bounds.getSouth();
  const n0 = bounds.getNorth();
  const dx = (e0 - w0) * pad;
  const dy = (n0 - s0) * pad;
  const w = w0 - dx;
  const e = e0 + dx;
  const s = s0 - dy;
  const n = n0 + dy;
  const out = [];
  const keys = cellsInBounds({ getWest: () => w, getEast: () => e, getSouth: () => s, getNorth: () => n });
  keys.forEach((key) => {
    (pack.grid.get(key) || []).forEach((pt) => {
      if (pt.lng >= w && pt.lng <= e && pt.lat >= s && pt.lat <= n) out.push(pt);
    });
  });
  return out;
}

function reasonText(pt) {
  const parts = [];
  if (pt.reason & REASON_CORRIDOR) {
    parts.push(`Hành lang 50 m ngoài mép nước, đoạn sông rộng hơn 100 m tại chỗ. Diện tích dấu chân trong hành lang ${fmtNum(pt.ac)} m².`);
  }
  if (pt.reason & 2) parts.push('Nằm trên đất rừng phòng hộ quy hoạch.');
  if (pt.reason & 4) parts.push('Nằm trên đất rừng đặc dụng quy hoạch.');
  if (pt.reason & REASON_FOREST) parts.push(`Diện tích dấu chân trên đất rừng ${fmtNum(pt.af)} m².`);
  if (pt.reason & REASON_ROAD) {
    parts.push(`Nằm trong phạm vi quy hoạch mở đường (đất giao thông). Diện tích dấu chân ${fmtNum(pt.ar)} m².`);
  }
  if (pt.reason & REASON_GREEN) {
    parts.push(`Nằm trên đất quy hoạch công viên / cây xanh. Diện tích dấu chân ${fmtNum(pt.ag)} m².`);
  }
  return parts;
}

function popupHtml(pt) {
  const lines = reasonText(pt).map((line) => `<span>${escapeHtml(line)}</span>`).join('');
  return `<div class="violate-pop"><b>Công trình trong hành lang / đất rừng / mở đường / cây xanh</b>${lines}<span>Phường, xã: ${escapeHtml(pt.ward || 'chưa rõ')}</span></div>`;
}

function loadPack() {
  if (pack) return Promise.resolve(pack);
  if (!loadP) {
    const url = new URL('data/gba/bank-forest.json?v=6', document.baseURI).href;
    loadP = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }).then((data) => {
      const version = Number(data.v) || 1;
      const indexed = indexPoints(data.pts || [], data.wards || [], version);
      pack = { ...data, ...indexed };
      return pack;
    }).catch((err) => {
      loadP = null;
      throw err;
    });
  }
  return loadP;
}

function loadLines() {
  if (lineGeo) return Promise.resolve(lineGeo);
  if (!lineP) {
    const url = new URL('data/gba/river-corridor.json?v=2', document.baseURI).href;
    lineP = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }).then((geo) => {
      lineGeo = geo;
      return geo;
    }).catch((err) => {
      lineP = null;
      throw err;
    });
  }
  return lineP;
}

function publishCounts(data) {
  const byName = new Map((data.wards || []).map((w) => [w.name, w]));
  setRiverCounts((name) => {
    const w = byName.get(name);
    return w
      ? { corridor: w.corridor || 0, forest: w.forest || 0, road: w.road || 0, green: w.green || 0 }
      : { corridor: 0, forest: 0, road: 0, green: 0 };
  });
}

function insertBefore(map) {
  if (map.getLayer(ANCHOR.labels)) return ANCHOR.labels;
  if (map.getLayer(ANCHOR.admin)) return ANCHOR.admin;
  return undefined;
}

function ensureLayers(map) {
  const before = insertBefore(map);
  if (!map.getSource(SRC_PT)) {
    map.addSource(SRC_PT, { type: 'geojson', data: emptyFc() });
  }
  if (!map.getSource(SRC_CORRIDOR)) {
    map.addSource(SRC_CORRIDOR, { type: 'geojson', data: emptyFc() });
  }
  if (!map.getLayer(LAYER_CORRIDOR)) {
    const lineSpec = {
      id: LAYER_CORRIDOR,
      type: 'line',
      source: SRC_CORRIDOR,
      layout: { visibility: 'none' },
      paint: {
        'line-color': '#22d3ee',
        'line-width': 2.5,
        'line-opacity': 1,
        'line-dasharray': [7, 5]
      }
    };
    if (before) map.addLayer(lineSpec, before);
    else map.addLayer(lineSpec);
  }
  if (!map.getLayer(LAYER_PT)) {
    const circleSpec = {
      id: LAYER_PT,
      type: 'circle',
      source: SRC_PT,
      minzoom: MIN_CLICK_Z,
      layout: { visibility: 'none' },
      paint: {
        // Leaflet: r=3 khi Lz<16, r=5 khi Lz≥16. MapLibre cùng khung = Lz−1
        // → ML z≥15 tương đương Leaflet z≥16.
        'circle-radius': [
          'interpolate', ['linear'], ['zoom'],
          14, 3, 14.99, 3, 15, 5
        ],
        'circle-color': ['get', 'fill'],
        'circle-stroke-color': '#7f1d1d',
        'circle-stroke-width': 1,
        'circle-opacity': 0.95
      }
    };
    if (before) map.addLayer(circleSpec, before);
    else map.addLayer(circleSpec);
  }
}

function writePoints(map) {
  const src = map.getSource(SRC_PT);
  if (!src || typeof src.setData !== 'function') return;
  if (!visible || !pack) {
    src.setData(emptyFc());
    return;
  }
  const pts = pointsInBounds(map.getBounds());
  // Leaflet: subsample khi >4000 và Lz<16. ML cùng khung = Lz−1 → ngưỡng z<15.
  const zoom = map.getZoom() || 0;
  const step = pts.length > MAX_MARKS && zoom < 15 ? Math.ceil(pts.length / MAX_MARKS) : 1;
  const picked = step === 1 ? pts : pts.filter((_, i) => i % step === 0);
  src.setData({
    type: 'FeatureCollection',
    features: picked.map((pt) => ({
      type: 'Feature',
      properties: { fill: colorOf(pt.reason), ...pt },
      geometry: { type: 'Point', coordinates: [pt.lng, pt.lat] }
    }))
  });
}

function writeCorridor(map) {
  const src = map.getSource(SRC_CORRIDOR);
  if (!src || typeof src.setData !== 'function') return;
  if (!visible || !lineGeo) {
    src.setData(emptyFc());
    return;
  }
  src.setData(lineGeo);
}

function setLayerVis(map, on) {
  for (const id of [LAYER_PT, LAYER_CORRIDOR]) {
    if (!map.getLayer(id)) continue;
    try {
      map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    } catch { /* */ }
  }
}

function syncData() {
  const map = mapRef;
  if (!map) return;
  writePoints(map);
  writeCorridor(map);
}

function statsHtml(data) {
  const t = data.totals || {};
  const rank = data.wardRank || [];
  const byName = new Map((data.wards || []).map((row) => [row.name, row]));
  const rows = rank.map((name) => byName.get(name)).filter(Boolean).slice(0, 40);
  const body = rows.map((row) => `<tr><td>${escapeHtml(row.name)}</td>`
    + `<td>${fmtNum(row.corridor)}</td><td>${fmtNum(row.forest)}</td>`
    + `<td>${fmtNum(row.road || 0)}</td><td>${fmtNum(row.green || 0)}</td>`
    + `<td>${fmtNum(row.both)}</td></tr>`).join('');
  return `<p>${escapeHtml(data.note || '')}</p>
    <div class="flood-kpi"><span>Trong hành lang sông</span><b>${fmtNum(t.corridor || 0)}</b></div>
    <div class="flood-kpi"><span>Trên đất rừng phòng hộ, đặc dụng</span><b>${fmtNum(t.forest || 0)}</b></div>
    <div class="flood-kpi"><span>Trong quy hoạch mở đường</span><b>${fmtNum(t.road || 0)}</b></div>
    <div class="flood-kpi"><span>Trên đất công viên / cây xanh QH</span><b>${fmtNum(t.green || 0)}</b></div>
    <div class="flood-kpi"><span>Hành lang và rừng trùng</span><b>${fmtNum(t.both || 0)}</b></div>
    <div class="violate-legend">
      <span><i style="background:#f87171"></i>Hành lang</span>
      <span><i style="background:#fbbf24"></i>Đất rừng</span>
      <span><i style="background:#38bdf8"></i>Mở đường</span>
      <span><i style="background:#4ade80"></i>Cây xanh</span>
      <span><i style="background:#c084fc"></i>Nhiều lý do</span>
      <span><i class="violate-line"></i>Ranh 50 m</span>
    </div>
    <p class="flood-muted">Phóng tới mức 16 và bấm dấu tròn để xem lý do, diện tích.</p>
    <details class="detail-more"><summary>Bảng phường, xã</summary>
      <div class="violate-table-wrap"><table class="violate-table"><thead><tr>
        <th>Phường, xã</th><th>Hành lang</th><th>Rừng</th><th>Mở đường</th><th>Cây xanh</th><th>HL∩Rừng</th>
      </tr></thead><tbody>${body}</tbody></table></div>
    </details>`;
}

function wardHtml(name) {
  if (!pack) return '';
  const row = (pack.wards || []).find((w) => w.name === name)
    || { corridor: 0, forest: 0, both: 0, road: 0, green: 0 };
  return `<section class="lot-over river-ward">
    <h4>Hành lang sông, đất rừng, mở đường, cây xanh</h4>
    <div class="lot-over-kpis">
      <div><span>Hành lang sông</span><b>${fmtNum(row.corridor)}</b></div>
      <div><span>Rừng phòng hộ, đặc dụng</span><b>${fmtNum(row.forest)}</b></div>
      <div><span>Quy hoạch mở đường</span><b>${fmtNum(row.road || 0)}</b></div>
      <div><span>Công viên / cây xanh QH</span><b>${fmtNum(row.green || 0)}</b></div>
    </div>
  </section>`;
}

async function applyVisible(on) {
  visible = !!on;
  const box = $('violateBox');
  if (box) box.style.display = visible ? '' : 'none';
  const map = mapRef;
  if (!map) return;
  if (!visible) {
    setLayerVis(map, false);
    writePoints(map);
    writeCorridor(map);
    popup?.remove();
    popup = null;
    return;
  }
  if (box) box.innerHTML = '<p class="flood-muted">Đang tải số liệu…</p>';
  try {
    await trackWork('Công trình vi phạm', Promise.all([loadPack(), loadLines()]));
    if (!visible) return;
    ensureLayers(map);
    setLayerVis(map, true);
    try { publishCounts(pack); } catch (err) { console.warn('[violateGl] counts', err); }
    writeCorridor(map);
    syncData();
    if (box && pack) box.innerHTML = statsHtml(pack);
  } catch (err) {
    console.warn('[violateGl] load', err);
    if (box) box.innerHTML = '<p>Chưa có tệp số liệu hành lang, đất rừng, mở đường và cây xanh.</p>';
    setLayerVis(map, false);
  }
}

export function setViolateVisibleGl(on) {
  applyVisible(on).catch((err) => console.warn('[violateGl] visible', err));
}

export function violateGlLayerIds() {
  return [LAYER_PT, LAYER_CORRIDOR];
}

export function initViolateGl(map) {
  if (!map) return;
  mapRef = map;
  ensureLayers(map);
  setWardRiverHtml(wardHtml);

  const runSync = () => {
    if (!visible) return;
    syncData();
  };
  map.on('moveend', runSync);
  map.on('idle', runSync);

  if (wired) return;
  wired = true;

  map.on('click', LAYER_PT, (e) => {
    if (isSketchSessionActive()) return;
    if (!visible || (map.getZoom() || 0) < MIN_CLICK_Z) return;
    const f = e.features?.[0];
    if (!f?.properties) return;
    const Popup = window.maplibregl?.Popup;
    if (!Popup) return;
    const { fill, ...pt } = f.properties;
    popup?.remove();
    popup = new Popup({ closeOnClick: true, maxWidth: '300px', className: 'violate-popup' })
      .setLngLat(e.lngLat)
      .setHTML(popupHtml(pt))
      .addTo(map);
  });

  const chk = $('chk_violate');
  if (chk && !chk.dataset.mlViolate) {
    chk.dataset.mlViolate = '1';
    if (chk.checked) chk.checked = false;
    chk.addEventListener('change', (ev) => setViolateVisibleGl(!!ev.target.checked));
  }

  window.__maplibreViolate = {
    setVisible: setViolateVisibleGl,
    layerIds: violateGlLayerIds,
    sync: () => syncData()
  };
}