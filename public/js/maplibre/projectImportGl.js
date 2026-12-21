/**
 * Đồ án nhập CAD/KML KHÔNG có PMTiles (vd. QHCT Độn Sầm, Phú Mỹ An, Thủy Thanh…) trên MapLibre.
 * Leaflet vẽ các đồ án này bằng GeoJSON (projectLayer ranh/nhãn + mapEngine lô/bản vẽ ngành).
 * MapLibre chỉ vẽ lô/ranh từ PMTiles + ranh catalog theo tile index → các đồ án không có tile bị trống.
 *
 * Parity Leaflet:
 *  - Ranh: outlineList (đúng cấp đang chọn ở droplist trục B, không ẩn, không tắt lớp ranh-giới, không lưu trữ),
 *    kiểu nét theo cấp (QHPK đỏ đứt 8 4 1 4; QHCT màu đồ án đứt 6 4 / liền nếu ranh GIS; QHC liền).
 *  - Nhãn: tên tóm tắt ở tâm ranh khi ranh hiện.
 *  - Lô: projectLotsDrawn (QHCT: tick / đang mở; QHPK: mở chi tiết / tick) — QH tô TT16 (đặc < z16, hoa văn ≥ z16),
 *    HT khi lớp hien-trang không tắt; click lô → thẻ lô (window.__maplibreLots.api.selectFeature).
 *  - Bản vẽ ngành (shownProjectNets) màu NET_LAYERS.
 *  - Click ranh → mở thông tin đồ án (openProjectByName) như bấm ranh Leaflet.
 *  - Ẩn / xóa đồ án / rời cấp → dữ liệu nguồn được dựng lại, không còn sót.
 */
import { state } from '../state.js';
import { loadCatalog, projectLotsDrawn, lotShown, isLayerHidden, isNetOn, NET_LAYERS, parcelsOfScheme, ensureProjectNet } from '../projectFiles.js';
import { getLevel, LEVEL_EVENT } from '../mapLevel.js';
import { planLevelOf } from '../generalPlan.js';
import { planKeyOf } from '../planKey.js';
import { isSchemeArchived } from '../schemeValidity.js';
import { tomTatNameOfProject } from '../soTayDisplay.js';
import { QHPK_TILE_INDEX } from '../qhpkTileIndex.js';
import { QHC_TILE_INDEX } from '../qhcTileIndex.js';
import { QHCT_TILE_INDEX } from '../qhctTileIndex.js';
import { resolveLotPaint } from './symbology.js';
import { registerTt16Images, imageIdForKey } from './tt16Images.js';
import { lotFillOpacity, lotWhitePatternOpacity } from './symbology.js';
import { TT16_PATTERN_ZOOM, LOT_OPACITY_EVENT } from '../tt16Symbols.js';
import { isMapClickLocked } from './sketchSession.js';
import { ANCHOR } from './style.js';

export const PI_SRC = {
  ranh: 'project-import-ranh-src',
  lots: 'project-import-lots-src',
  nets: 'project-import-nets-src',
  labels: 'project-import-label-src'
};
export const PI_LYR = {
  ranhFill: 'project-import-ranh-fill',
  ranhLine: 'project-import-ranh-line',
  ranhLineSolid: 'project-import-ranh-line-solid',
  ranhLineQhpk: 'project-import-ranh-line-qhpk',
  lotFill: 'project-import-lot-fill',
  lotWhite: 'project-import-lot-white',
  lotLine: 'project-import-lot-line',
  netLine: 'project-import-net-line',
  netFill: 'project-import-net-fill',
  netPoint: 'project-import-net-point',
  label: 'project-import-label'
};
const PAT_PREFIX = 'project-import-lot-pat-';

const TILE_SLUGS = new Set([...QHPK_TILE_INDEX, ...QHC_TILE_INDEX, ...QHCT_TILE_INDEX].map((s) => String(s.slug || '')));
const LEVEL_OF_UI = { qhc10: 'QHC', qhpk: 'QHPK', qhct: 'QHCT' };
const OUTLINE_FILL = { QHC: 0.2, QHPK: 0.14, QHCT: 0.14 };
const PALETTES = {
  QHC: ['#38bdf8', '#0ea5e9', '#0284c7', '#22d3ee', '#06b6d4', '#67e8f9', '#2dd4bf', '#14b8a6', '#0d9488', '#34d399', '#10b981', '#22c55e', '#4ade80', '#86efac'],
  QHPK: ['#fb923c', '#f97316', '#ea580c', '#c2410c', '#f43f5e', '#e11d48', '#fb7185', '#be123c'],
  QHCT: ['#c084fc', '#a855f7', '#8b5cf6', '#d946ef', '#e879f9', '#a78bfa', '#f0abfc', '#7c3aed', '#c026d3']
};
const EMPTY = { type: 'FeatureCollection', features: [] };

let mapRef = null;
let bound = false;
let seq = 0;
let timer = 0;
const lotCache = new Map(); // tenQH → parcels[]
const patLayers = new Set();

const isGl = () => typeof window !== 'undefined'
  && (window.__qhMapEngine === 'maplibre' || document.documentElement?.dataset?.engine === 'maplibre');

function levelOf(p) {
  const lv = String(p?.level || '').toUpperCase();
  if (lv === 'QHC' || lv === 'QHPK' || lv === 'QHCT') {
    if (planLevelOf(p.tenQH) === 'QHC') return 'QHC';
    return lv;
  }
  return planLevelOf(p?.tenQH || '');
}

/** Đồ án đã được PMTiles vẽ (slug chính hoặc slug khóa ổn định nằm trong tile index). */
export function coveredByTiles(p) {
  const slug = String(p?.slug || '').trim();
  if (slug && TILE_SLUGS.has(slug)) return true;
  const key = planKeyOf(slug || p?.tenQH || '');
  return !!(key && TILE_SLUGS.has(key));
}

/** Danh sách đồ án nhập không có tile, còn trong catalog (đã bỏ legacy trùng / superseded ở loadCatalog). */
export function importedNonTileProjects(catalog = state.projectCatalog || []) {
  const seen = new Set();
  const out = [];
  (catalog || []).forEach((p) => {
    if (!p || !p.tenQH || p.sheetOnly) return;
    if (!p.boundary && !(Number(p.lands) > 0)) return;
    if (coveredByTiles(p)) return;
    const lv = levelOf(p);
    if (lv !== 'QHC' && lv !== 'QHPK' && lv !== 'QHCT') return;
    if (seen.has(p.tenQH)) return;
    seen.add(p.tenQH);
    out.push({ ...p, _lv: lv });
  });
  // màu theo thứ tự tên trong cùng cấp (gần đúng assignColors của Leaflet)
  ['QHC', 'QHPK', 'QHCT'].forEach((lv) => {
    const pal = PALETTES[lv];
    out.filter((p) => p._lv === lv).sort((a, b) => String(a.tenQH).localeCompare(String(b.tenQH), 'vi'))
      .forEach((p, i) => { p._color = pal[i % pal.length]; });
  });
  return out;
}

function axisLevel() {
  if (document.body?.classList.contains('plan-ctkh')) return null;
  return LEVEL_OF_UI[getLevel()] || null;
}

function chk(id) { return !!document.getElementById(id)?.checked; }

/** Cấp của đồ án có đang bật trên trục B không (cấp đang chọn, hoặc ô lớp cấp đó bật thêm để so sánh). */
function levelActive(lv, selected) {
  if (!selected) return false;
  if (lv === selected) return true;
  if (lv === 'QHC') return chk('chk_qhc10');
  if (lv === 'QHCT') return chk('chk_qhct');
  if (lv === 'QHPK') return state.showProjects !== false && chk('chk_projects');
  return false;
}

function hiddenByEye(name) {
  return (state.hiddenProjects instanceof Set && state.hiddenProjects.has(name)) || isLayerHidden(name, 'ranh-gioi');
}

/** Ranh + nhãn cần vẽ (parity outlineList cho cấp đang chọn). */
export function importedOutlineList(list = importedNonTileProjects()) {
  const selected = axisLevel();
  return list.filter((p) => {
    if (!p.boundary) return false;
    if (!levelActive(p._lv, selected)) return false;
    if (isSchemeArchived(p.tenQH) || isSchemeArchived(p.slug)) return p.tenQH === state.focusedProject;
    if (hiddenByEye(p.tenQH)) return false;
    return true;
  });
}

/** Lô cần vẽ (parity projectLotsDrawn). */
export function importedLotList(list = importedNonTileProjects()) {
  const selected = axisLevel();
  return list.filter((p) => {
    if (!levelActive(p._lv, selected)) return false;
    if (isSchemeArchived(p.tenQH) && p.tenQH !== state.focusedProject) return false;
    try { return !!projectLotsDrawn(p.tenQH) || lotShown(p.tenQH) && (state.lotProjects?.has(p.tenQH) || state.focusedProject === p.tenQH); }
    catch { return false; }
  });
}

function lineKind(p) {
  if (p._lv === 'QHPK' || p._lv === 'QHC') return p._lv === 'QHC' ? 'solid' : 'qhpk';
  return p.boundarySource === 'gis' ? 'solid' : 'dash';
}

function labelOf(p) {
  return tomTatNameOfProject({ slug: p.slug, tenQH: p.tenQH, name: p.tenQH }) || String(p.tenRutGon || p.tenQH || '');
}

function centroidOf(geom) {
  try {
    if (typeof turf !== 'undefined') {
      const c = turf.pointOnFeature(turf.feature(geom));
      return c.geometry.coordinates;
    }
  } catch { /* */ }
  const ring = geom?.type === 'Polygon' ? geom.coordinates[0] : geom?.type === 'MultiPolygon' ? geom.coordinates[0]?.[0] : null;
  if (!ring?.length) return null;
  let x = 0; let y = 0;
  ring.forEach((c) => { x += c[0]; y += c[1]; });
  return [x / ring.length, y / ring.length];
}

function ensureLayers(map) {
  Object.values(PI_SRC).forEach((id) => {
    if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: EMPTY });
  });
  try { registerTt16Images(map); } catch { /* */ }
  const beforeLots = map.getLayer(ANCHOR.admin) ? ANCHOR.admin : undefined;
  const add = (def, before) => { if (!map.getLayer(def.id)) { try { map.addLayer(def, before); } catch { map.addLayer(def); } } };
  const POLY = ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]];
  add({
    id: PI_LYR.lotFill, type: 'fill', source: PI_SRC.lots, maxzoom: TT16_PATTERN_ZOOM,
    filter: POLY, paint: { 'fill-color': ['coalesce', ['get', 'fill'], '#94a3b8'], 'fill-opacity': lotFillOpacity() }
  }, beforeLots);
  add({
    id: PI_LYR.lotWhite, type: 'fill', source: PI_SRC.lots, minzoom: TT16_PATTERN_ZOOM,
    filter: POLY,
    paint: {
      'fill-color': ['case', ['get', 'pat'], '#ffffff', ['coalesce', ['get', 'fill'], '#94a3b8']],
      'fill-opacity': ['case', ['get', 'pat'], lotWhitePatternOpacity(), lotFillOpacity()]
    }
  }, beforeLots);
  add({
    id: PI_LYR.lotLine, type: 'line', source: PI_SRC.lots,
    filter: ['all', POLY, ['!', ['get', 'transport']]],
    paint: { 'line-color': ['coalesce', ['get', 'stroke'], '#475569'], 'line-width': 0.6, 'line-opacity': 0.9 }
  }, beforeLots);
  add({
    id: PI_LYR.netFill, type: 'fill', source: PI_SRC.nets, filter: POLY,
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.2 }
  });
  add({
    id: PI_LYR.netLine, type: 'line', source: PI_SRC.nets,
    filter: ['in', ['geometry-type'], ['literal', ['LineString', 'MultiLineString', 'Polygon', 'MultiPolygon']]],
    paint: {
      'line-color': ['get', 'color'], 'line-width': ['coalesce', ['get', 'w'], 2], 'line-opacity': 0.92,
      'line-dasharray': ['case', ['get', 'matcat'], ['literal', [1, 3]], ['literal', [1, 0]]]
    }
  });
  add({
    id: PI_LYR.netPoint, type: 'circle', source: PI_SRC.nets,
    filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 4.5, 'circle-color': ['get', 'color'], 'circle-opacity': 0.9, 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': 1.5 }
  });
  add({
    id: PI_LYR.ranhFill, type: 'fill', source: PI_SRC.ranh, filter: POLY,
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['get', 'fillOp'] }
  });
  const lineBase = { type: 'line', source: PI_SRC.ranh, layout: { 'line-join': 'round' } };
  add({
    ...lineBase, id: PI_LYR.ranhLine, filter: ['==', ['get', 'lk'], 'dash'],
    paint: { 'line-color': ['get', 'color'], 'line-width': 1.6, 'line-opacity': 0.9, 'line-dasharray': [3.75, 2.5] }
  });
  add({
    ...lineBase, id: PI_LYR.ranhLineSolid,
    filter: ['==', ['get', 'lk'], 'solid'],
    paint: { 'line-color': ['case', ['==', ['get', 'lv'], 'QHC'], ['get', 'color'], ['get', 'color']], 'line-width': ['case', ['==', ['get', 'lv'], 'QHC'], 2.8, 1.8], 'line-opacity': 0.95 }
  });
  add({
    ...lineBase, id: PI_LYR.ranhLineQhpk, filter: ['==', ['get', 'lk'], 'qhpk'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ef4444', 'line-width': 3, 'line-opacity': 0.95, 'line-dasharray': [2.67, 1.33, 0.33, 1.33] }
  });
  add({
    id: PI_LYR.label, type: 'symbol', source: PI_SRC.labels,
    layout: {
      'text-field': ['get', 'short'], 'text-size': 11, 'text-font': ['Roboto Regular'],
      'text-max-width': 9, 'text-allow-overlap': false, 'text-padding': 4
    },
    paint: { 'text-color': '#f1f5f9', 'text-halo-color': 'rgba(15, 23, 42, 0.85)', 'text-halo-width': 2.2 }
  });
}

function ensurePatternLayer(map, key) {
  const id = PAT_PREFIX + key;
  if (map.getLayer(id)) return;
  const img = imageIdForKey(key);
  if (!map.hasImage(img)) return;
  const before = map.getLayer(PI_LYR.lotLine) ? PI_LYR.lotLine : undefined;
  try {
    map.addLayer({
      id, type: 'fill', source: PI_SRC.lots, minzoom: TT16_PATTERN_ZOOM,
      filter: ['==', ['get', 'key'], key],
      paint: { 'fill-pattern': img, 'fill-opacity': 1, 'fill-antialias': false, 'fill-outline-color': 'rgba(0,0,0,0)' }
    }, before);
    patLayers.add(id);
  } catch { /* */ }
}

function setData(map, id, features) {
  const src = map.getSource(id);
  if (src?.setData) src.setData({ type: 'FeatureCollection', features });
}

async function lotsOf(p) {
  const k = p.tenQH;
  if (lotCache.has(k)) return lotCache.get(k);
  let rows = [];
  try { rows = await parcelsOfScheme(k); } catch { rows = []; }
  lotCache.set(k, rows || []);
  return rows || [];
}

function lotFeature(p, proj) {
  const phase = p.phase === 'QH' ? 'QH' : 'HT';
  const props = { l: p.layer || '', n: p.name || p.lotCode || p.layer || '', s: proj.slug || '', ph: phase };
  let paint = null;
  try { paint = resolveLotPaint(props); } catch { paint = null; }
  const key = paint?.key || '';
  const pat = !!(key && paint?.patternName && !paint?.transport);
  return {
    type: 'Feature',
    geometry: p.geometry,
    properties: {
      ...props,
      id: p.id ?? '',
      file: proj.tenQH,
      key,
      pat,
      transport: !!paint?.transport,
      fill: paint?.solidColor || '#94a3b8',
      stroke: paint?.strokeColor || '#475569',
      kind: p.kind || ''
    }
  };
}

function netWeight(f) {
  const loai = String(f?.props?.loai || '');
  if (loai === 'Đường bộ' || loai === 'Cầu') return 3.2;
  if (loai === 'Đường sắt' || loai === 'Đường thủy' || loai === 'Hầm') return 2.4;
  if (loai === 'Bó vỉa' || loai === 'Mặt cắt' || loai === 'Mặt đường') return 1.3;
  return String(f?.geometry?.type || '').includes('Line') ? 2.6 : 1.4;
}

async function netsOf(proj, lotNames) {
  const out = [];
  if (!lotNames.has(proj.tenQH)) return out;
  const counts = proj.nets || {};
  for (const def of NET_LAYERS) {
    if (!(Number(counts[def.key]) > 0) || !isNetOn(proj.tenQH, def.key)) continue;
    let feats = [];
    try {
      await ensureProjectNet(proj.tenQH, def.key);
      const baseUrl = state.projectBase || '';
      if (baseUrl && proj.slug) {
        const res = await fetch(baseUrl + proj.slug + '/' + def.key + '.json?v=' + (proj.saved || 0));
        if (res.ok) { const d = await res.json(); feats = Array.isArray(d?.features) ? d.features : []; }
      }
    } catch { feats = []; }
    (feats || []).forEach((f) => {
      if (!f?.geometry) return;
      out.push({
        type: 'Feature', geometry: f.geometry,
        properties: { color: def.color, w: netWeight(f), matcat: f?.props?.loai === 'Mặt cắt', file: proj.tenQH, key: def.key }
      });
    });
  }
  return out;
}

export async function refreshProjectImportGl(map = mapRef || window.__maplibreProto?.map) {
  if (!map || !isGl()) return null;
  const my = ++seq;
  if (!(state.projectCatalog || []).length) { try { await loadCatalog(); } catch { /* */ } }
  if (my !== seq) return null;
  try { ensureLayers(map); } catch { return null; }
  const all = importedNonTileProjects();
  const outlines = importedOutlineList(all);
  const lotsP = importedLotList(all);
  const openLots = new Set(lotsP.map((p) => p.tenQH));

  const ranh = [];
  const labels = [];
  outlines.forEach((p) => {
    const lotsOpen = openLots.has(p.tenQH);
    ranh.push({
      type: 'Feature', geometry: p.boundary,
      properties: {
        name: p.tenQH, slug: p.slug || '', lv: p._lv, color: p._color, lk: lineKind(p),
        fillOp: lotsOpen ? 0 : (OUTLINE_FILL[p._lv] ?? 0.14)
      }
    });
    const at = centroidOf(p.boundary);
    if (at) labels.push({ type: 'Feature', geometry: { type: 'Point', coordinates: at }, properties: { short: labelOf(p), name: p.tenQH } });
  });

  const lots = [];
  const nets = [];
  for (const p of lotsP) {
    const rows = await lotsOf(p);
    if (my !== seq) return null;
    const htOff = isLayerHidden(p.tenQH, 'hien-trang');
    const qhOff = isLayerHidden(p.tenQH, 'su-dung-dat');
    rows.forEach((r) => {
      if (!r?.geometry) return;
      const phase = r.phase === 'QH' ? 'QH' : 'HT';
      if (phase === 'HT' ? htOff : qhOff) return;
      lots.push(lotFeature(r, p));
    });
    nets.push(...await netsOf(p, openLots));
    if (my !== seq) return null;
  }
  try {
    setData(map, PI_SRC.ranh, ranh);
    setData(map, PI_SRC.labels, labels);
    setData(map, PI_SRC.lots, lots);
    setData(map, PI_SRC.nets, nets);
    lots.forEach((f) => { if (f.properties.pat) ensurePatternLayer(map, f.properties.key); });
  } catch (err) { console.warn('[projectImportGl]', err); }
  const info = { candidates: all.map((p) => p.tenQH), outlines: outlines.map((p) => p.tenQH), lotsProjects: [...openLots], lotFeatures: lots.length, nets: nets.length };
  window.__projectImportGl = info;
  return info;
}

export function scheduleProjectImportGl() {
  clearTimeout(timer);
  timer = setTimeout(() => { refreshProjectImportGl().catch(() => {}); }, 150);
}

function clickable(map, ids) { return ids.filter((id) => map.getLayer(id)); }

function onClick(e) {
  const map = mapRef;
  if (!map || isMapClickLocked?.()) return;
  const lotIds = clickable(map, [PI_LYR.lotFill, PI_LYR.lotWhite, ...patLayers]);
  if (lotIds.length) {
    let hits = [];
    try { hits = map.queryRenderedFeatures(e.point, { layers: lotIds }); } catch { hits = []; }
    const hit = hits.find((f) => f.properties?.kind !== 'DXF') || hits[0];
    if (hit) {
      const api = window.__maplibreLots?.api;
      if (api?.selectFeature) {
        const full = (lotCache.get(hit.properties.file) || []).find((r) => String(r.id) === String(hit.properties.id) && ((r.phase === 'QH') === (hit.properties.ph === 'QH')));
        api.selectFeature({ type: 'Feature', geometry: full?.geometry || hit.geometry, properties: { ...hit.properties } }, { multi: !!e.originalEvent?.shiftKey });
      }
      return;
    }
  }
  const ranhIds = clickable(map, [PI_LYR.ranhFill, PI_LYR.ranhLine, PI_LYR.ranhLineSolid, PI_LYR.ranhLineQhpk]);
  if (!ranhIds.length) return;
  let rh = [];
  try { rh = map.queryRenderedFeatures(e.point, { layers: ranhIds }); } catch { rh = []; }
  if (!rh.length) return;
  // Đã mở lô: click trong lòng ranh để dành cho lô / nền.
  const name = rh[0].properties?.name;
  if (!name) return;
  if (state.focusedProject === name) return;
  import('../projectLayer.js').then((m) => { m.openProjectByName?.(name); scheduleProjectImportGl(); }).catch(() => {});
}

function onMove(e) {
  const map = mapRef;
  if (!map) return;
  const ids = clickable(map, [PI_LYR.ranhFill]);
  let hit = false;
  try { hit = ids.length ? map.queryRenderedFeatures(e.point, { layers: ids }).length > 0 : false; } catch { hit = false; }
  map.getCanvas().style.cursor = hit ? 'pointer' : '';
}

export function initProjectImportGl(map) {
  mapRef = map || window.__maplibreProto?.map;
  if (!mapRef || bound) return;
  bound = true;
  const m = mapRef;
  m.on('click', onClick);
  m.on('mousemove', onMove);
  m.on('styledata', () => {
    if (!m.getSource(PI_SRC.ranh) && (state.projectCatalog || []).length) scheduleProjectImportGl();
  });
  document.addEventListener(LEVEL_EVENT, scheduleProjectImportGl);
  document.addEventListener('qh:program-tab', scheduleProjectImportGl);
  document.addEventListener('qh:project-list-painted', scheduleProjectImportGl);
  document.addEventListener('qh:project-info', scheduleProjectImportGl);
  document.addEventListener('qh:project-unfocus', scheduleProjectImportGl);
  document.addEventListener('qh:project-view-exit', scheduleProjectImportGl);
  window.addEventListener(LOT_OPACITY_EVENT, () => {
    try {
      if (m.getLayer(PI_LYR.lotFill)) m.setPaintProperty(PI_LYR.lotFill, 'fill-opacity', lotFillOpacity());
      if (m.getLayer(PI_LYR.lotWhite)) m.setPaintProperty(PI_LYR.lotWhite, 'fill-opacity', ['case', ['get', 'pat'], lotWhitePatternOpacity(), lotFillOpacity()]);
    } catch { /* */ }
  });
  const axis = document.getElementById('axisQuyHoach');
  axis?.addEventListener('change', scheduleProjectImportGl);
  axis?.addEventListener('click', () => setTimeout(scheduleProjectImportGl, 0));
  document.addEventListener('change', (e) => {
    const id = e.target?.id || '';
    if (id === 'chk_projects' || id === 'chk_qhc10' || id === 'chk_qhct' || id.startsWith('chk_ranh_')) scheduleProjectImportGl();
  });
  // Danh mục nạp bất đồng bộ: thử lại vài lần đầu.
  [800, 2500, 6000].forEach((ms) => setTimeout(scheduleProjectImportGl, ms));
  scheduleProjectImportGl();
}
