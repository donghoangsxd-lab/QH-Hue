/**
 * Công trình chịu rủi ro ngập / nhiệt — circle MapLibre (parity riskLayer.js).
 */

import { geeApi } from '../api.js';
import { escapeHtml, fmtNum, ico, isApproved } from '../utils.js';
import { seasonYears } from './satRasterGl.js';
import { state, infraLabels, BUFFER_COLORS, layerType, isNetworkType } from '../state.js';
import { trackWork } from '../loadProgress.js';
import { ANCHOR } from './style.js';

const SRC = 'env-risk';
const LAYER = 'env-risk-point';
const $ = (id) => document.getElementById(id);

const RING = { flood: '#38bdf8', heat: '#fb923c', both: '#e879f9' };
const RISK_CONCURRENCY = 4;
const MAX_LIST = 150;

const emptyFc = () => ({ type: 'FeatureCollection', features: [] });

let mapRef = null;
let wired = false;
let visible = false;
let riskPromise = null;
let shown = [];

function beforeLabels(map) {
  return map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
}

async function getJson(query) {
  const r = await fetch(geeApi(query));
  const d = await r.json().catch(() => null);
  if (!r.ok || !d || d.error) throw new Error((d && d.message) || `HTTP ${r.status}`);
  return d;
}

const median = (arr) => {
  if (!arr.length) return null;
  const s = arr.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function mapLimit(jobs, limit, run) {
  const out = new Array(jobs.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, jobs.length) || 1 }, async () => {
    while (i < jobs.length) {
      const idx = i++;
      try {
        out[idx] = { status: 'fulfilled', value: await run(jobs[idx], idx) };
      } catch (reason) {
        out[idx] = { status: 'rejected', reason };
      }
    }
  });
  return Promise.all(workers).then(() => out);
}

function sarSeasons() {
  return seasonYears(2016, '09-15', '12-15');
}
function lstSeasons() {
  return seasonYears(2014, '04-01', '09-01');
}

function loadInfraRisk() {
  if (riskPromise) return riskPromise;
  const sar = sarSeasons();
  const lst = lstSeasons();
  const years = sar.years.filter((y) => y <= sar.def).sort((a, b) => a - b);
  riskPromise = trackWork('Rủi ro', Promise.all([
    mapLimit(years, RISK_CONCURRENCY, (y) => getJson(`action=getInfraRisk&kind=flood&year=${y}`)),
    getJson(`action=getInfraRisk&kind=lst&year=${lst.def}`).catch(() => null)
  ]).then(([floodRes, lstRes]) => {
    const flood = new Map();
    const floodYears = [];
    floodRes.forEach((r, i) => {
      if (r.status !== 'fulfilled') return;
      floodYears.push(years[i]);
      r.value.ids.forEach((id) => flood.set(id, (flood.get(id) || 0) + 1));
    });
    if (!floodYears.length && !lstRes) throw new Error('máy chủ chưa trả được số liệu rủi ro');
    const lstMap = new Map(Object.entries((lstRes && lstRes.vals) || {}));
    return {
      floodYears, flood, failed: years.length - floodYears.length,
      lstYear: lstRes ? lstRes.year : null, lst: lstMap, lstMedian: median([...lstMap.values()])
    };
  }));
  riskPromise.catch(() => { riskPromise = null; });
  return riskPromise;
}

function filters() {
  return {
    group: $('riskGroup')?.value || 'all',
    flood: Number($('riskFlood')?.value) || 0,
    heat: Number($('riskHeat')?.value) || 0
  };
}

function riskOf(it, d, f) {
  const n = d.flood.get(it.id) || 0;
  const v = d.lst.get(it.id);
  const delta = v != null && d.lstMedian != null ? v - d.lstMedian : null;
  const isFlood = f.flood > 0 && n >= f.flood;
  const isHeat = f.heat > 0 && delta != null && delta >= f.heat;
  return (isFlood || isHeat) ? { it, n, v, delta, kind: isFlood && isHeat ? 'both' : isFlood ? 'flood' : 'heat' } : null;
}

function matchList(list, d, f) {
  return list
    .filter((it) => it.id && Number.isFinite(Number(it.lat)) && Number.isFinite(Number(it.lng))
      && (f.group === 'all' || layerType(it) === f.group))
    .map((it) => riskOf(it, d, f))
    .filter(Boolean)
    .sort((a, b) => (b.n - a.n) || ((b.delta ?? -99) - (a.delta ?? -99)));
}

function matchesToFc(matches) {
  return {
    type: 'FeatureCollection',
    features: matches.map((m) => ({
      type: 'Feature',
      properties: { kind: m.kind, id: m.it.id },
      geometry: { type: 'Point', coordinates: [Number(m.it.lng), Number(m.it.lat)] }
    }))
  };
}

function ensureLayers(map) {
  const before = beforeLabels(map);
  if (!map.getSource(SRC)) {
    map.addSource(SRC, { type: 'geojson', data: emptyFc() });
  }
  if (!map.getLayer(LAYER)) {
    map.addLayer({
      id: LAYER,
      type: 'circle',
      source: SRC,
      paint: {
        'circle-radius': 12,
        'circle-color': ['match', ['get', 'kind'], 'flood', RING.flood, 'heat', RING.heat, RING.both],
        'circle-opacity': 0.2,
        'circle-stroke-width': 2.5,
        'circle-stroke-color': ['match', ['get', 'kind'], 'flood', RING.flood, 'heat', RING.heat, RING.both],
        'circle-stroke-opacity': 0.95
      },
      layout: { visibility: 'none' }
    }, before);
  }
}

function statsHtml(matches, d, f) {
  const nFlood = matches.filter((m) => m.kind !== 'heat').length;
  const nHeat = matches.filter((m) => m.kind !== 'flood').length;
  const rows = matches.slice(0, MAX_LIST).map((m, i) => {
    const color = BUFFER_COLORS[layerType(m.it)] || '#94a3b8';
    const badges = [
      m.n ? `<small class="risk-badge risk-flood">${ico('flood')}${m.n}/${d.floodYears.length}</small>` : '',
      m.v != null && m.delta != null && m.delta >= 1 ? `<small class="risk-badge risk-heat">${ico('thermo')}${fmtNum(m.v)}°</small>` : ''
    ].join('');
    const pending = isApproved(m.it.status) ? '' : ' <small class="c-muted">(chờ duyệt)</small>';
    return `<button type="button" class="flood-row risk-row" data-i="${i}"><i style="background:${color}"></i><span>${escapeHtml(m.it.name || 'Công trình')}${pending}</span>${badges}</button>`;
  }).join('');
  const kpi = [];
  if (f.flood) kpi.push(`<div class="flood-kpi"><span>Ngập ≥ ${f.flood}/${d.floodYears.length} mùa lũ</span><b class="risk-k-flood">${fmtNum(nFlood)} công trình</b></div>`);
  if (f.heat) kpi.push(`<div class="flood-kpi"><span>Nóng hơn mức chung ≥ ${f.heat} °C</span><b class="risk-k-heat">${fmtNum(nHeat)} công trình</b></div>`);
  return `${kpi.join('')}
    ${rows ? `<div class="flood-list">${rows}</div>` : '<div class="flood-muted">Không có công trình vượt ngưỡng đã chọn.</div>'}
    <div class="flood-muted">Vòng xanh: ngập · cam: nóng · tím: cả hai.</div>`;
}

async function render() {
  const statsEl = $('riskStats');
  if (!visible) return;
  if (statsEl) statsEl.innerHTML = '<div class="flood-muted">Đang tính trên Google Earth Engine...</div>';
  let d;
  try {
    d = await loadInfraRisk();
  } catch (err) {
    if (statsEl) statsEl.innerHTML = `<div class="flood-muted">Chưa tính được rủi ro: ${escapeHtml(err.message)}</div>`;
    return;
  }
  if (!visible || !mapRef) return;
  const f = filters();
  const byId = new Map();
  [...state.rawDataList, ...(state.planDataList || [])].forEach((it) => {
    if (it.id && !byId.has(it.id)) byId.set(it.id, it);
  });
  const matches = matchList([...byId.values()], d, f);
  shown = matches;
  ensureLayers(mapRef);
  mapRef.getSource(SRC)?.setData(matchesToFc(matches));
  try { mapRef.setLayoutProperty(LAYER, 'visibility', 'visible'); } catch { /* */ }
  if (statsEl) statsEl.innerHTML = statsHtml(matches, d, f);
}

function flyToMatch(m) {
  if (!m || !mapRef) return;
  mapRef.easeTo({ center: [Number(m.it.lng), Number(m.it.lat)], zoom: Math.max(mapRef.getZoom(), 17), duration: 500 });
}

export function setRiskInfraVisibleGl(on) {
  visible = !!on;
  const box = $('riskBox');
  if (box) box.style.display = visible ? '' : 'none';
  if (!visible) {
    if (mapRef?.getLayer(LAYER)) {
      try { mapRef.setLayoutProperty(LAYER, 'visibility', 'none'); } catch { /* */ }
    }
    return;
  }
  render();
}

export function riskInfraGlLayerIds() {
  return [LAYER];
}

export function initRiskInfraGl(map) {
  if (!map) return;
  mapRef = map;
  if (wired) return;
  wired = true;

  const sel = $('riskGroup');
  if (sel && !sel.dataset.mlRisk) {
    sel.dataset.mlRisk = '1';
    const codes = Object.keys(infraLabels).filter((k) => !isNetworkType(k));
    sel.innerHTML = `<option value="all">Mọi nhóm hạ tầng</option>`
      + codes.map((k) => `<option value="${k}">${escapeHtml(infraLabels[k])}${k === '12-CSD' ? ' (quỹ đất)' : ''}</option>`).join('');
  }

  const chk = $('chk_risk');
  if (chk && !chk.dataset.mlRisk) {
    chk.dataset.mlRisk = '1';
    chk.addEventListener('change', (e) => setRiskInfraVisibleGl(!!e.target.checked));
    if (chk.checked) setRiskInfraVisibleGl(true);
  }
  ['riskGroup', 'riskFlood', 'riskHeat'].forEach((id) => {
    $(id)?.addEventListener('change', () => { if (visible) render(); });
  });
  $('riskStats')?.addEventListener('click', (e) => {
    const row = e.target.closest('.risk-row');
    const m = row && shown[Number(row.dataset.i)];
    if (m) flyToMatch(m);
  });

  window.__maplibreRiskInfra = {
    setVisible: setRiskInfraVisibleGl,
    layerIds: riskInfraGlLayerIds
  };
}