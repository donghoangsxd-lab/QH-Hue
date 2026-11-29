// Lớp CTPTNO: ranh đã khớp trục F hoặc điểm/vùng NOXH. Tắt mặc định. Không bịa vị trí.
import { map } from './mapEngine.js';
import { escapeHtml } from './utils.js';
import { SHELL_V } from './gbaVersion.js';

const PANE = 'ctptnoPane';
const COLOR = { tm: '#f59e0b', noxh: '#4ade80', tdc: '#38bdf8' };

let layer = null;
let rows = [];
let busy = 0;

export function setCtptnoRows(list) {
  rows = Array.isArray(list) ? list : [];
  if (layer) draw();
}

function kindOf(loai) {
  const s = String(loai || '');
  if (/tái định cư/i.test(s)) return 'tdc';
  if (/xã hội/i.test(s)) return 'noxh';
  return 'tm';
}

function clearLayer() {
  if (layer) {
    map.removeLayer(layer);
    layer = null;
  }
}

function popupHtml(row) {
  const bits = [
    row.loai_nha_o,
    row.xa_phuong_moi,
    row.dien_tich_ha ? `${row.dien_tich_ha} ha` : '',
    row.nguon_trang || ''
  ].filter(Boolean);
  const open = row.match_source === 'invest-boundary' || row.match_source === 'invest-sheet'
    ? `<button type="button" class="ctkh-open-f" data-ctptno-open="${escapeHtml(row.match_name || '')}">Mở dự án trục F</button>`
    : '';
  return `<div class="ctptno-pop"><b>${escapeHtml(row.ten_khu_vuc || '')}</b><p>${escapeHtml(bits.join(' · '))}</p>${open}</div>`;
}

async function loadJson(href) {
  const url = new URL(href, import.meta.url);
  url.searchParams.set('v', SHELL_V);
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

async function draw() {
  const seq = ++busy;
  clearLayer();
  if (!map.getPane(PANE)) {
    map.createPane(PANE).style.zIndex = '430';
  }
  const byName = new Map();
  const noxhIds = new Map();
  const own = [];
  rows.forEach(row => {
    if (row.match_geometry) own.push(row);
    if (row.match_source === 'invest-boundary' && row.match_id) byName.set(row.match_id, row);
    if ((row.match_source === 'invest-sheet' || row.match_source === 'invest') && row.match_name) byName.set(row.match_name, row);
    if (row.match_source === 'noxh-plan' && row.match_id) noxhIds.set(row.match_id, row);
  });
  if (!byName.size && !noxhIds.size && !own.length) return;
  let bound = { features: [] };
  let noxh = { items: [] };
  try {
    if (byName.size) bound = await loadJson('../data/invest-boundary.geojson');
    if (noxhIds.size) noxh = await loadJson('../data/gba/noxh-plan.json');
  } catch {
    return;
  }
  if (seq !== busy) return;
  const features = own.map(row => ({
    type: 'Feature',
    geometry: row.match_geometry,
    properties: { _ctptno: row }
  }));
  (bound.features || []).forEach(feature => {
    const row = byName.get(feature?.properties?.name);
    if (!row || !feature.geometry) return;
    features.push({ ...feature, properties: { ...(feature.properties || {}), _ctptno: row } });
  });
  (noxh.items || []).forEach(item => {
    const row = noxhIds.get(item.id);
    if (!row || !item.geometry) return;
    features.push({ type: 'Feature', geometry: item.geometry, properties: { name: item.name, _ctptno: row } });
  });
  if (!features.length || seq !== busy) return;
  layer = L.geoJSON({ type: 'FeatureCollection', features }, {
    pane: PANE,
    style: feature => {
      const color = COLOR[kindOf(feature.properties?._ctptno?.loai_nha_o)] || COLOR.tm;
      return { color, weight: 2, fill: false, fillOpacity: 0 };
    },
    onEachFeature: (feature, poly) => {
      poly.bindPopup(popupHtml(feature.properties._ctptno));
    }
  }).addTo(map);
}

export function setCtptnoVisible(on) {
  if (!on) {
    busy += 1;
    clearLayer();
    return;
  }
  draw();
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest?.('[data-ctptno-open]');
  if (!btn) return;
  const name = btn.getAttribute('data-ctptno-open') || '';
  const [{ ensureInvestCatalogLoaded, focusInvest }] = await Promise.all([
    import('./investLayer.js')
  ]);
  document.querySelector('[data-main-tab="dautu"]')?.click();
  const items = await ensureInvestCatalogLoaded();
  const want = name.replace(/\s+/g, ' ').trim();
  const hit = items.find(item => String(item.title || '').replace(/\s+/g, ' ').trim() === want);
  if (hit) await focusInvest(hit.id);
});
