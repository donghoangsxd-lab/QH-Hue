// Lớp CTPTNO: ranh đã khớp trục F hoặc điểm/vùng NOXH. Tắt mặc định. Không bịa vị trí.
// Trục B đang xem quy hoạch thì bản đồ hiện trạng (#map) nằm dưới #mapPlan.
// Vẽ lên đúng bản đồ đang thấy (shownMaps), nếu không ranh bị bản đồ quy hoạch che.
import { map } from './mapEngine.js';
import { shownMaps, onCompareChange } from './planMap.js';
import { escapeHtml } from './utils.js';
import { SHELL_V } from './gbaVersion.js';

const PANE = 'ctptnoPane';
const COLOR = { tm: '#f59e0b', noxh: '#4ade80', tdc: '#38bdf8' };

let layers = [];
let rows = [];
let busy = 0;
let want = false;
let boundCache = null;
let noxhCache = null;


// ===== MapLibre: map Leaflet = null, shownMaps() rong -> ve bang nguon GeoJSON + lop line tren ban do GL =====
const GL_SRC = 'ctptno-src';
const GL_LINE = 'ctptno-line';
const GL_FILL = 'ctptno-fill';
let glPopup = null;
let glHooked = null;
let lastFc = { type: 'FeatureCollection', features: [] };

function isGl() {
  return typeof window !== 'undefined'
    && (window.__qhMapEngine === 'maplibre' || document.documentElement?.dataset?.engine === 'maplibre');
}
function glMap() { return window.__maplibreProto?.map || null; }
function onProgramTab() { return !!document.body?.classList.contains('plan-ctkh'); }

function ensureGlLayers(m) {
  if (!m.getSource(GL_SRC)) m.addSource(GL_SRC, { type: 'geojson', data: lastFc });
  const color = ['match', ['get', '_kind'], 'noxh', COLOR.noxh, 'tdc', COLOR.tdc, COLOR.tm];
  if (!m.getLayer(GL_FILL)) {
    m.addLayer({ id: GL_FILL, type: 'fill', source: GL_SRC,
      filter: ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]],
      paint: { 'fill-color': color, 'fill-opacity': 0.001 } });
  }
  if (!m.getLayer(GL_LINE)) {
    m.addLayer({ id: GL_LINE, type: 'line', source: GL_SRC, layout: { 'line-join': 'round' },
      paint: { 'line-color': color, 'line-width': 2, 'line-opacity': 1 } });
  }
}

function setGlData(fc) {
  lastFc = fc;
  const m = glMap();
  if (!m) return;
  try { ensureGlLayers(m); m.getSource(GL_SRC)?.setData(fc); } catch (err) { console.warn('[ctptno-gl]', err); }
  if (glHooked !== m && typeof m.on === 'function') {
    glHooked = m;
    m.on('styledata', () => {
      if (want && onProgramTab() && !m.getSource(GL_SRC)) { try { ensureGlLayers(m); m.getSource(GL_SRC)?.setData(lastFc); } catch { /* */ } }
    });
    const openPop = (e) => {
      const ft = e.features && e.features[0];
      if (!ft) return;
      let row = ft.properties?._ctptno;
      try { if (typeof row === 'string') row = JSON.parse(row); } catch { row = null; }
      if (!row) return;
      try { glPopup?.remove(); } catch { /* */ }
      const P = window.maplibregl?.Popup;
      if (!P) return;
      glPopup = new P({ closeButton: true, maxWidth: '320px', className: 'ctptno-pop-wrap' })
        .setLngLat(e.lngLat).setHTML(popupHtml(row)).addTo(m);
    };
    m.on('click', GL_FILL, openPop);
    m.on('click', GL_LINE, openPop);
    [GL_FILL, GL_LINE].forEach((id) => {
      m.on('mouseenter', id, () => { m.getCanvas().style.cursor = 'pointer'; });
      m.on('mouseleave', id, () => { m.getCanvas().style.cursor = ''; });
    });
  }
}

function clearGl() {
  lastFc = { type: 'FeatureCollection', features: [] };
  const m = glMap();
  try { m?.getSource(GL_SRC)?.setData(lastFc); } catch { /* */ }
  try { glPopup?.remove(); } catch { /* */ }
  glPopup = null;
}

export function setCtptnoRows(list) {
  rows = Array.isArray(list) ? list : [];
  if (want) draw();
}

function kindOf(loai) {
  const s = String(loai || '');
  if (/tái định cư/i.test(s)) return 'tdc';
  if (/xã hội/i.test(s)) return 'noxh';
  return 'tm';
}

function clearLayer() {
  layers.forEach((item) => item.remove());
  layers = [];
}

function hosts() {
  const shown = shownMaps().filter(Boolean);
  if (shown.length) return shown;
  return map ? [map] : [];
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

function addTo(host, fc) {
  if (!host.getPane(PANE)) {
    const pane = host.createPane(PANE);
    pane.style.zIndex = '430';
  }
  // Hai bản đồ dùng renderer canvas ở overlayPane. Pane riêng không dùng canvas đó,
  // Leaflet tạo SVG trên pane này nên viền vẫn bấm được.
  const layer = L.geoJSON(fc, {
    pane: PANE,
    style: feature => {
      const color = COLOR[kindOf(feature.properties?._ctptno?.loai_nha_o)] || COLOR.tm;
      return { color, weight: 2, fill: false, fillOpacity: 0 };
    },
    onEachFeature: (feature, poly) => {
      poly.bindPopup(popupHtml(feature.properties._ctptno));
    }
  }).addTo(host);
  layers.push(layer);
}

async function draw() {
  const seq = ++busy;
  clearLayer();
  if (!want) return;
  const gl = isGl();
  if (gl && !glMap()) return;
  const targets = gl ? [] : hosts();
  if (!gl && !targets.length) return;
  if (gl && !onProgramTab()) { clearGl(); return; }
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
    if (byName.size) {
      if (!boundCache) boundCache = await loadJson('../data/invest-boundary.geojson');
      bound = boundCache;
    }
    if (noxhIds.size) {
      if (!noxhCache) noxhCache = await loadJson('../data/gba/noxh-plan.json');
      noxh = noxhCache;
    }
  } catch {
    return;
  }
  if (seq !== busy || !want) return;
  const features = own.map(row => ({
    type: 'Feature',
    geometry: row.match_geometry,
    properties: { _ctptno: row, _kind: kindOf(row.loai_nha_o) }
  }));
  (bound.features || []).forEach(feature => {
    const row = byName.get(feature?.properties?.name);
    if (!row || !feature.geometry) return;
    features.push({ ...feature, properties: { ...(feature.properties || {}), _ctptno: row, _kind: kindOf(row.loai_nha_o) } });
  });
  (noxh.items || []).forEach(item => {
    const row = noxhIds.get(item.id);
    if (!row || !item.geometry) return;
    features.push({ type: 'Feature', geometry: item.geometry, properties: { name: item.name, _ctptno: row, _kind: kindOf(row.loai_nha_o) } });
  });
  if (!features.length || seq !== busy || !want) return;
  const fc = { type: 'FeatureCollection', features };
  if (gl) {
    setGlData({ type: 'FeatureCollection', features: features.map((ft) => ({ ...ft, properties: { ...ft.properties, _ctptno: JSON.stringify(ft.properties._ctptno) } })) });
    window.__ctptnoGl = { features: features.length };
    return;
  }
  hosts().forEach((host) => addTo(host, fc));
}

export function setCtptnoVisible(on) {
  want = !!on;
  if (!want) {
    busy += 1;
    clearLayer();
    if (isGl()) clearGl();
    return;
  }
  draw();
}

onCompareChange(() => { if (want) draw(); });

document.addEventListener('click', async (e) => {
  const btn = e.target.closest?.('[data-ctptno-open]');
  if (!btn) return;
  const name = btn.getAttribute('data-ctptno-open') || '';
  const [{ ensureInvestCatalogLoaded, focusInvest }] = await Promise.all([
    import('./investLayer.js')
  ]);
  document.querySelector('[data-main-tab="dautu"]')?.click();
  const items = await ensureInvestCatalogLoaded();
  const label = name.replace(/\s+/g, ' ').trim();
  const hit = items.find(item => String(item.title || '').replace(/\s+/g, ' ').trim() === label);
  if (hit) await focusInvest(hit.id);
});

// Rời tab «Chương trình & Đề án» (chọn cấp khác / rời trục) → ẩn lớp; quay lại mà ô vẫn tick → hiện lại.
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined' && document.body) {
  let wasCtkh = onProgramTab();
  new MutationObserver(() => {
    const now = onProgramTab();
    if (now === wasCtkh) return;
    wasCtkh = now;
    if (!want || !isGl()) return;
    if (!now) { busy += 1; clearGl(); } else draw();
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
}
