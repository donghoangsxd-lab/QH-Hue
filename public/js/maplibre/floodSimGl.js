/**
 * Mô phỏng ngập — MapLibre color-relief trên FABDEM (parity floodSim.js tô theo mực nước).
 * getFloodBins chỉ trả bảng phường (không polygon) — dùng cho panel thống kê, không vẽ fill vector.
 */

import { geeApi } from '../api.js';
import { escapeHtml, fmtNum } from '../utils.js';
import { state, BUFFER_COLORS, layerType } from '../state.js';
import { POP_METHOD_EVENT, floodPopulation, popMethod } from '../popMethod.js';
import { trackWork } from '../loadProgress.js';
import { ANCHOR } from './style.js';
import { demProtocolTiles } from './terrainGl.js';

const DEM_SRC = 'env-flood-dem';
const LAYER = 'env-flood-fill';
const $ = (id) => document.getElementById(id);

const AWS_URL = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png';
const DEPTH_STOPS = [[0, '#bae6fd'], [0.5, '#38bdf8'], [1.5, '#2563eb'], [3, '#1e3a8a']];

let mapRef = null;
let wired = false;
let visible = false;
let level = 5;
let demUrl = null;
let demPromise = null;
let binsPromise = null;
let binsData = null;

function beforeLabels(map) {
  return map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
}

/** color-relief-color chỉ nhận interpolate. Cao độ ≤ 0 m (biển, phá) và ≥ mực nước để trong suốt, khớp floodSim.js. */
export function depthColorExpr(waterLevel) {
  const level = Math.max(0.5, Number(waterLevel) || 5);
  const clear = 'rgba(0,0,0,0)';
  const expr = ['interpolate', ['linear'], ['elevation'], -50, clear, 0, clear];
  const stops = [];
  for (let i = DEPTH_STOPS.length - 1; i >= 0; i--) {
    const [depth, color] = DEPTH_STOPS[i];
    const elev = Math.round((level - depth) * 100) / 100;
    if (elev > 0.05 && elev < level) stops.push([elev, color]);
  }
  if (!stops.length || stops[0][0] > 0.05) {
    stops.unshift([0.05, DEPTH_STOPS[DEPTH_STOPS.length - 1][1]]);
  }
  let prev = 0;
  for (const [elev, color] of stops) {
    if (elev <= prev) continue;
    expr.push(elev, color);
    prev = elev;
  }
  if (level > prev) expr.push(level, DEPTH_STOPS[0][1]);
  expr.push(Math.round((level + 0.05) * 100) / 100, clear);
  return expr;
}

function resolveDem() {
  if (demUrl) return Promise.resolve(demUrl);
  if (!demPromise) {
    demPromise = fetch(geeApi('action=getDemTile&dem=fabdem'))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => {
        if (!d?.urlFormat) throw new Error('no urlFormat');
        demUrl = demProtocolTiles(d.urlFormat);
        return demUrl;
      })
      .catch((err) => {
        console.warn('[floodSimGl] FABDEM, dùng AWS:', err.message);
        demUrl = demProtocolTiles(AWS_URL);
        return demUrl;
      });
  }
  return demPromise;
}

function ensureLayer(map, url) {
  const before = beforeLabels(map);
  if (!map.getSource(DEM_SRC)) {
    map.addSource(DEM_SRC, {
      type: 'raster-dem',
      tiles: [url],
      tileSize: 256,
      encoding: 'terrarium',
      maxzoom: 15
    });
  } else {
    const src = map.getSource(DEM_SRC);
    if (src && typeof src.setTiles === 'function' && src.tiles?.[0] !== url) {
      src.setTiles([url]);
    }
  }
  if (!map.getLayer(LAYER)) {
    map.addLayer({
      id: LAYER,
      type: 'color-relief',
      source: DEM_SRC,
      paint: {
        'color-relief-color': depthColorExpr(level),
        'color-relief-opacity': 0.85
      },
      layout: { visibility: 'none' }
    }, before);
  }
}

function applyLevel() {
  if (!mapRef?.getLayer(LAYER)) return;
  try {
    mapRef.setPaintProperty(LAYER, 'color-relief-color', depthColorExpr(level));
  } catch { /* */ }
}

function ensureBins() {
  if (!binsPromise) {
    binsPromise = trackWork('Mô phỏng ngập', fetch(geeApi('action=getFloodBins&dem=fabdem'))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => {
        if (!d || !Array.isArray(d.wards)) throw new Error('phản hồi không có bảng phường');
        binsData = d;
        return d;
      }))
      .catch((err) => {
        console.warn('[floodSimGl] getFloodBins:', err.message);
        binsPromise = null;
        return null;
      });
  }
  return binsPromise;
}

function exposureByWard() {
  if (popMethod() === 'b') {
    const built = floodPopulation(level);
    if (built) {
      const areaBy = new Map();
      if (binsData) {
        binsData.wards.forEach((w) => {
          let wa = 0;
          (w.bins || []).forEach(([b, , a]) => { if (b < level && b > 0) wa += a; });
          areaBy.set(w.name, wa);
        });
      }
      const wards = built.wards.map((w) => ({ ...w, area: areaBy.get(w.name) || 0 }));
      const area = wards.reduce((s, w) => s + w.area, 0);
      return { pop: built.pop, area, popAll: built.popAll, wards, source: 'nhà ở' };
    }
  }
  if (!binsData) return null;
  let pop = 0;
  let area = 0;
  let popAll = 0;
  const wards = binsData.wards.map((w) => {
    let wp = 0;
    let wa = 0;
    w.bins.forEach(([b, p, a]) => {
      popAll += p;
      if (b >= level) return;
      wp += p;
      if (b > 0) wa += a;
    });
    pop += wp;
    area += wa;
    return { name: w.name, pop: wp, area: wa };
  });
  return {
    pop, area, popAll,
    wards: wards.filter((w) => w.pop >= 1 || w.area > 0).sort((a, b) => b.pop - a.pop),
    source: 'pixel'
  };
}

function renderStats() {
  const box = $('floodStats');
  if (!box || !visible) return;
  const ex = exposureByWard();
  const popLine = ex
    ? `<div class="flood-kpi"><span>Diện tích ngập</span><b>≈ ${fmtNum(Math.round(ex.area / 1e5) / 10)} km²</b></div>
       <div class="flood-kpi"><span>Dân cư trong vùng ngập${ex.source === 'nhà ở' ? ' (nhà ở)' : ''}</span><b>≈ ${fmtNum(Math.round(ex.pop / 10) * 10)} người${ex.popAll ? ` (${fmtNum(Math.round(ex.pop / ex.popAll * 1000) / 10)}%)` : ''}</b></div>`
    : `<div class="flood-kpi"><span>Dân cư, diện tích</span><b class="flood-muted">${binsPromise ? 'đang tính...' : 'chưa tải được'}</b></div>`;
  const wardsLine = ex && ex.wards.length
    ? `<div class="flood-sub">Phường/xã ảnh hưởng nhiều nhất</div><div class="flood-wards">${ex.wards.slice(0, 5).map((w) =>
      `<span>${escapeHtml(w.name)} <b>${fmtNum(Math.round(w.pop / 10) * 10)}</b></span>`).join('')}</div>`
    : '';
  box.innerHTML = `${popLine}${wardsLine}<div class="flood-muted">Mực nước giả định ${level} m (EGM2008). Bản MapLibre tô theo FABDEM color-relief; không có polygon từ getFloodBins.</div>`;
}

function renderLegend() {
  const bar = $('floodLegendBar');
  if (!bar) return;
  const last = DEPTH_STOPS[DEPTH_STOPS.length - 1][0];
  bar.style.background = `linear-gradient(90deg, ${DEPTH_STOPS.map(([d, c]) => `${c} ${(d / last * 100).toFixed(0)}%`).join(', ')})`;
}

function setVis(on) {
  if (!mapRef?.getLayer(LAYER)) return;
  try {
    mapRef.setLayoutProperty(LAYER, 'visibility', on ? 'visible' : 'none');
  } catch { /* */ }
}

export function setFloodVisibleGl(on) {
  visible = !!on;
  ['floodBox', 'floodOpBox'].forEach((id) => {
    const el = $(id);
    if (el) el.style.display = visible ? '' : 'none';
  });
  if (!visible) {
    setVis(false);
    return;
  }
  renderLegend();
  Promise.all([resolveDem(), ensureBins()]).then(([url]) => {
    if (!visible || !mapRef) return;
    ensureLayer(mapRef, url);
    applyLevel();
    setVis(true);
    renderStats();
  });
}

function setLevelGl(v) {
  level = Number(v) || level;
  const val = $('floodLevelVal');
  if (val) val.textContent = `${level} m`;
  applyLevel();
  if (visible) renderStats();
}

export function floodSimGlLayerIds() {
  return [LAYER];
}

export function initFloodSimGl(map) {
  if (!map) return;
  mapRef = map;
  if (wired) return;
  wired = true;
  renderLegend();

  const chk = $('chk_flood');
  if (chk && !chk.dataset.mlFlood) {
    chk.dataset.mlFlood = '1';
    chk.addEventListener('change', (e) => setFloodVisibleGl(!!e.target.checked));
    if (chk.checked) setFloodVisibleGl(true);
  }
  const slider = $('floodLevel');
  if (slider) {
    level = Number(slider.value) || level;
    slider.addEventListener('input', () => setLevelGl(Number(slider.value)));
  }

  window.addEventListener(POP_METHOD_EVENT, () => { if (visible) renderStats(); });

  window.__maplibreFloodSim = {
    setVisible: setFloodVisibleGl,
    setLevel: setLevelGl,
    layerIds: floodSimGlLayerIds
  };
}