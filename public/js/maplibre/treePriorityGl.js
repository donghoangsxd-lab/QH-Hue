/**
 * Ưu tiên trồng cây — vùng fill theo level (parity treeLayer.js).
 */

import { geeApi } from '../api.js';
import { popQuery } from '../popMethod.js';
import { escapeHtml, fmtNum } from '../utils.js';
import { seasonYears } from './satRasterGl.js';
import { startLoadMeter } from '../loadProgress.js';
import { ANCHOR } from './style.js';

const SRC = 'env-tree-priority';
const FILL = 'env-tree-priority-fill';
const OUTLINE = 'env-tree-priority-line';
const $ = (id) => document.getElementById(id);

const LEVELS = {
  3: { label: 'Rất cần', color: '#b91c1c', stroke: '#7f1d1d' },
  2: { label: 'Cần', color: '#c2410c', stroke: '#9a3412' },
  1: { label: 'Theo dõi', color: '#a16207', stroke: '#713f12' }
};

const emptyFc = () => ({ type: 'FeatureCollection', features: [] });

let mapRef = null;
let wired = false;
let visible = false;
let year = null;
let seq = 0;
let task = null;
const cache = new Map();
let popup = null;

function beforeLabels(map) {
  return map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
}

function treeYears() {
  const { years } = seasonYears(2017, '04-01', '09-01');
  const list = years.filter((y) => y >= 2017).slice(0, 4);
  const partial = new Date().getFullYear();
  const def = list.includes(2025) ? 2025 : (list.find((y) => y !== partial) || list[0]);
  return { years: list, partial, def };
}

function opacity() {
  const el = $('treeOpacity');
  return el ? Number(el.value) / 100 : 1;
}

async function getJson(query) {
  const r = await fetch(geeApi(query));
  const d = await r.json().catch(() => null);
  if (!r.ok || !d || d.error) throw new Error((d && d.message) || `HTTP ${r.status}`);
  return d;
}

function loadZones(alive) {
  const key = `${year}|${popQuery()}|zones`;
  if (cache.has(key)) return cache.get(key);
  const q = `action=getTreePriority&part=zones&year=${encodeURIComponent(year)}&pop=${encodeURIComponent(popQuery())}&tv=10`;
  const run = (async () => {
    for (let i = 0; i < 60; i++) {
      if (alive && !alive()) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      const d = await getJson(q);
      if (!d.pending) return d;
      const box = $('treeZones');
      if (box) box.innerHTML = `<div class="flood-muted">Đang khoanh vùng (${fmtNum(d.done)}/${fmtNum(d.total)} phường, xã).</div>`;
      if (task && d.total > 0) task.set(Math.min(99, Math.round((100 * d.done) / d.total)));
      await new Promise((r) => setTimeout(r, 800));
    }
    throw new Error('Chưa khoanh xong vùng. Hãy bật lại lớp sau ít phút.');
  })();
  cache.set(key, run.catch((err) => { cache.delete(key); throw err; }));
  return cache.get(key);
}

function zonesToFc(zones) {
  return {
    type: 'FeatureCollection',
    features: (zones || []).map((z, i) => ({
      type: 'Feature',
      properties: { i, level: z.level },
      geometry: z.geometry
    }))
  };
}

function ensureLayers(map) {
  const before = beforeLabels(map);
  if (!map.getSource(SRC)) {
    map.addSource(SRC, { type: 'geojson', data: emptyFc() });
  }
  if (!map.getLayer(FILL)) {
    map.addLayer({
      id: FILL,
      type: 'fill',
      source: SRC,
      paint: {
        'fill-color': ['match', ['get', 'level'], 3, LEVELS[3].color, 2, LEVELS[2].color, LEVELS[1].color],
        'fill-opacity': ['*', 0.55, opacity()]
      },
      layout: { visibility: 'none' }
    }, before);
  }
  if (!map.getLayer(OUTLINE)) {
    map.addLayer({
      id: OUTLINE,
      type: 'line',
      source: SRC,
      paint: {
        'line-color': ['match', ['get', 'level'], 3, LEVELS[3].stroke, 2, LEVELS[2].stroke, LEVELS[1].stroke],
        'line-width': 1.5
      },
      layout: { visibility: 'none' }
    }, before);
  }
}

function setVis(on) {
  for (const lid of [FILL, OUTLINE]) {
    if (!mapRef?.getLayer(lid)) continue;
    try { mapRef.setLayoutProperty(lid, 'visibility', on ? 'visible' : 'none'); } catch { /* */ }
  }
}

async function show() {
  const my = ++seq;
  const box = $('treeZones');
  if (box) box.innerHTML = '<div class="flood-muted">Đang khoanh vùng trên Google Earth Engine.</div>';
  task?.cancel();
  task = startLoadMeter('Cây xanh');
  try {
    const d = await loadZones(() => my === seq && visible);
    if (my !== seq || !visible) { task.cancel(); return; }
    const fc = zonesToFc(d.zones);
    ensureLayers(mapRef);
    mapRef.getSource(SRC)?.setData(fc);
    try {
      mapRef.setPaintProperty(FILL, 'fill-opacity', ['*', 0.55, opacity()]);
    } catch { /* */ }
    setVis(true);
    task.done();
    const method = $('treeMethod');
    if (method && d.method) method.textContent = d.method;
    if (box) {
      box.innerHTML = (d.zones || []).slice(0, 12).map((z, i) => {
        const lv = LEVELS[z.level] || LEVELS[1];
        return `<button type="button" class="tree-zone" data-i="${i}">${escapeHtml(lv.label)} · ${z.ha == null ? '—' : fmtNum(z.ha)} ha</button>`;
      }).join('') || '<div class="flood-muted">Không có vùng đủ điều kiện.</div>';
    }
  } catch (err) {
    if (err?.name === 'AbortError' || my !== seq || !visible) { task?.cancel(); return; }
    task?.fail();
    if (box) box.innerHTML = `<div class="flood-muted">Chưa tính được: ${escapeHtml(err.message)}</div>`;
  }
}

export function setTreePriorityVisibleGl(on) {
  visible = !!on;
  ['treeBox', 'treeOpBox'].forEach((id) => {
    const el = $(id);
    if (el) el.style.display = visible ? '' : 'none';
  });
  if (!visible) {
    seq += 1;
    task?.cancel();
    setVis(false);
    popup?.remove();
    return;
  }
  show();
}

export function treePriorityGlLayerIds() {
  return [FILL, OUTLINE];
}

export function initTreePriorityGl(map) {
  if (!map) return;
  mapRef = map;
  if (wired) return;
  wired = true;

  const pick = treeYears();
  year = String(pick.def);
  const sel = $('treeYear');
  if (sel) {
    sel.innerHTML = pick.years.map((y) => {
      const note = y === pick.partial ? ' (NDVI chưa đủ năm)' : '';
      return `<option value="${y}"${String(y) === year ? ' selected' : ''}>${y}${note}</option>`;
    }).join('');
    sel.addEventListener('change', () => {
      year = sel.value;
      if (visible) show();
    });
  }

  const chk = $('chk_tree');
  if (chk && !chk.dataset.mlTree) {
    chk.dataset.mlTree = '1';
    chk.addEventListener('change', (e) => setTreePriorityVisibleGl(!!e.target.checked));
    if (chk.checked) setTreePriorityVisibleGl(true);
  }
  $('treeOpacity')?.addEventListener('input', () => {
    if (mapRef?.getLayer(FILL)) {
      try { mapRef.setPaintProperty(FILL, 'fill-opacity', ['*', 0.55, opacity()]); } catch { /* */ }
    }
  });

  window.__maplibreTreePriority = {
    setVisible: setTreePriorityVisibleGl,
    layerIds: treePriorityGlLayerIds
  };
}