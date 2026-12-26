// Hành lang bảo vệ nguồn nước trên Leaflet. MapLibre dùng maplibre/nguonNuocGl.js.
import { map } from './mapEngine.js';
import { escapeHtml, fmtNum } from './utils.js';
import { withDataVersion } from './dataManifest.js';
import { trackWork } from './loadProgress.js';
import { colorOfReason, parseWarnRow, reasonLines } from './nguonNuocCore.js';

const $ = (id) => document.getElementById(id);

let layerOn = false;
let warnOn = false;
let group = null;
let warnGroup = null;
let pack = null;
const cache = new Map();

function loadJson(href) {
  if (!cache.has(href)) {
    cache.set(href, fetch(withDataVersion(href)).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }).catch((err) => {
      cache.delete(href);
      throw err;
    }));
  }
  return cache.get(href);
}

function clear() {
  if (group && map) map.removeLayer(group);
  if (warnGroup && map) map.removeLayer(warnGroup);
  group = null;
  warnGroup = null;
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
  box.innerHTML = (layerOn ? '<p>Hành lang phía đất theo phạm vi từng đoạn. Nét cam là bờ sạt lở, ô nhiễm. QĐ 1760/QĐ-UBND ngày 20/6/2025.</p>' : '')
    + (warnOn && pack
      ? `<div class="flood-kpis"><div class="flood-kpi"><span>Trong hành lang</span><b>${fmtNum(t.corridor || 0)}</b></div><div class="flood-kpi"><span>Sát mép bờ</span><b>${fmtNum(t.bank || 0)}</b></div><div class="flood-kpi"><span>Bờ sạt lở, ô nhiễm</span><b>${fmtNum(t.shore || 0)}</b></div></div>`
      : '');
}

async function draw() {
  if (!map) return;
  clear();
  if (!layerOn && !warnOn) {
    paintBox();
    return;
  }
  const [zones, banks, shores, marks] = await Promise.all([
    loadJson('data/nguon-nuoc/hanh-lang-vung.geojson'),
    loadJson('data/nguon-nuoc/bo-hanh-lang.geojson'),
    loadJson('data/nguon-nuoc/bo-sat-lo.geojson'),
    loadJson('data/nguon-nuoc/moc.geojson')
  ]);
  const L = window.L;
  group = L.layerGroup();
  L.geoJSON(zones, { style: { color: '#0284c7', weight: 1, fillColor: '#38bdf8', fillOpacity: 0.28 } }).addTo(group);
  L.geoJSON(banks, {
    style: { color: '#0284c7', weight: 2 },
    onEachFeature: (f, lyr) => {
      const p = f.properties || {};
      lyr.bindPopup(`<b>${escapeHtml(p.tensong || '')}</b><br>Bờ ${escapeHtml(p.bo || '')}<br>Phạm vi ${escapeHtml(String(p.phamvi || ''))}<br>QĐ 1760/QĐ-UBND`);
    }
  }).addTo(group);
  L.geoJSON(shores, { style: { color: '#ea580c', weight: 2.4, dashArray: '4 3' } }).addTo(group);
  if (layerOn) {
    L.geoJSON(marks, {
      pointToLayer: (f, latlng) => L.circleMarker(latlng, { radius: 3.5, color: '#0369a1', fillColor: '#e0f2fe', fillOpacity: 1, weight: 1 })
    }).addTo(group);
  }
  group.addTo(map);
  if (warnOn) {
    const data = await loadJson('data/gba/nguon-nuoc-canh-bao.json');
    const wards = (data.wards || []).map((w) => w.name || w);
    pack = data;
    warnGroup = L.layerGroup();
    for (const row of data.pts || []) {
      const pt = parseWarnRow(row, wards);
      const mk = L.circleMarker([pt.lat, pt.lng], {
        radius: 4,
        color: '#7f1d1d',
        fillColor: colorOfReason(pt.reason),
        fillOpacity: 0.95,
        weight: 1
      });
      mk.bindPopup(`<b>Công trình hành lang, bờ sông</b><br>${reasonLines(pt).map(escapeHtml).join('<br>')}<br>${escapeHtml(pt.ward || '')}`);
      mk.addTo(warnGroup);
    }
    warnGroup.addTo(map);
  }
  paintBox();
}

export function initNguonNuocLayer() {
  if (!map) return;
  const chk = $('chk_nguon_nuoc');
  const warn = $('chk_nguon_nuoc_cb');
  if (chk) chk.checked = false;
  if (warn) warn.checked = false;
  const run = () => {
    trackWork('Hành lang nguồn nước', draw()).catch((err) => console.warn('Hành lang nguồn nước:', err));
  };
  chk?.addEventListener('change', () => {
    layerOn = !!chk.checked;
    run();
  });
  warn?.addEventListener('change', () => {
    warnOn = !!warn.checked;
    run();
  });
}
