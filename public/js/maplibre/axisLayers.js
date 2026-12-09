/**
 * STEP 11 — Đồng bộ lớp GL theo trục A–F (ẩn QHPK khi không phải B; bật lớp đặc trưng).
 * Raster QHC (catalog qhc-raster): bản vẽ pháp lý — NYI trên MapLibre; PR riêng hiển thị.
 * QHC25 vẫn hiện ranh vàng tỉnh/huyện (vector ward). Không thay raster bằng vector khác.
 */

import { setOverlayData } from './overlay.js';
import { LAYER as INFRA_LAYER, CN_LAYER_KEYS } from './infra/constants.js';
import { state } from '../state.js';
import { getLevel, setLevel } from '../mapLevel.js';
import { wardLevel614, URBANS_614 } from '../urbanStatus.js';
import { planLevelOf } from '../generalPlan.js';
import { loadCatalog } from '../projectFiles.js';
import { schemesForLevel } from './planCatalog.js';

/** Cấp B lần sync gần nhất — countAxisFeatures ưu tiên hơn DOM nếu lệch. */
let lastSyncedLevel = null;

const WARD_URL = 'data/ward-boundary.json';
const URBAN_URL = 'data/urban614.geojson';
const ARCH_URL = 'data/kien-truc/cong-trinh.json';
const INVEST_BOUND = 'data/invest-boundary.geojson';

/** Màu tô ĐVHC khớp urbanAreaLayer.js (QĐ 614). */
const LEVEL_FILL = { II: '#ef4444', III: '#fb923c' };
const RURAL_FILL = '#4ade80';
const URBAN_LINE = '#f8fafc';

const SRC = {
  arch: 'axis-arch-points',
  urbanPts: 'axis-urban-pts',
  investPts: 'axis-invest-pts',
  qhctRanh: 'axis-qhct-catalog-ranh'
};
const LYR = {
  arch: 'axis-arch-circle',
  urbanCircle: 'axis-urban-circle',
  urbanLabel: 'axis-urban-label',
  investPts: 'axis-invest-circle',
  qhctRanhFill: 'axis-qhct-catalog-ranh-fill',
  qhctRanhLine: 'axis-qhct-catalog-ranh-line'
};

/**
 * Nét: qhctLayer.js OUTLINE_STYLE (weight 2, opacity 1, dashArray «10 6»).
 * Fill: projectLayer.js OUTLINE_FILL.QHCT 0.14 + palette màu.
 * dashArray Leaflet px / weight → MapLibre [10/2, 6/2].
 */
const QHCT_OUTLINE = {
  weight: 2,
  opacity: 1,
  dash: [10 / 2, 6 / 2],
  fillOpacity: 0.14
};
const QHCT_PALETTE = [
  '#c084fc', '#a855f7', '#8b5cf6', '#d946ef', '#e879f9',
  '#a78bfa', '#f0abfc', '#7c3aed', '#c026d3'
];

/** Gaps — raster QHC pháp lý chưa hiển thị trên MapLibre (không thay bằng vector). */
export const QHC_RASTER_NYI_NOTE = 'bản vẽ pháp lý — xem trên Leaflet (?engine=leaflet) trong khi chờ';

export const AXIS_DATA_GAPS = {
  qhc25_raster: {
    layer: 'qhc25',
    note: `QHC 1/25.000 raster: ${QHC_RASTER_NYI_NOTE}`,
    detail: 'Catalog public/data/qhc-raster (13 bản 1/25.000) là bản scan đóng dấu. Hiển thị raster: PR riêng.'
  },
  qhc10_raster: {
    layer: 'qhc10',
    note: `QHC 1/10.000 raster: ${QHC_RASTER_NYI_NOTE}`,
    detail: 'Catalog public/data/qhc-raster (14 bản 1/10.000) là bản scan đóng dấu. Hiển thị raster: PR riêng.'
  }
};

let adminFc = null;
let urbanFc = null;
let urbanPtsFc = null;
let archFc = null;
let investFc = null;
let investPtsFc = null;
/** Số đồ án trong nguồn axis-qhct-catalog-ranh lần nạp gần nhất. */
let qhctRanhLastN = 0;

function mapGl() {
  return window.__maplibreProto?.map || null;
}

function paintInfo() {
  return window.__maplibreProto?.paintInfo || null;
}

function infraApi() {
  return window.__maplibreInfra || null;
}

function emptyFc() {
  return { type: 'FeatureCollection', features: [] };
}

async function fetchJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}

function ringCentroid(ring) {
  if (!ring?.length) return null;
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const p of ring) {
    if (!Array.isArray(p) || p.length < 2) continue;
    sx += +p[0];
    sy += +p[1];
    n += 1;
  }
  if (!n) return null;
  return [sx / n, sy / n];
}

function geomCentroid(geom) {
  if (!geom) return null;
  if (geom.type === 'Point') return geom.coordinates;
  if (geom.type === 'Polygon') return ringCentroid(geom.coordinates?.[0]);
  if (geom.type === 'MultiPolygon') return ringCentroid(geom.coordinates?.[0]?.[0]);
  return null;
}

/**
 * Ghi chú NYI cho mục raster catalog (giữ tên mục; không đổi thành vector).
 * @param {'qhc25'|'qhc10'} level
 */
export function setQhcRasterNyiNotice(level, on) {
  const id = level === 'qhc10' ? 'maplibreQhc10Nyi' : 'maplibreQhc25Nyi';
  let el = document.getElementById(id);
  if (!on) {
    if (el) el.hidden = true;
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    el.setAttribute('role', 'status');
    el.style.cssText = 'margin:6px 8px 4px;padding:6px 8px;border-radius:6px;background:rgba(251,191,36,.14);border:1px solid rgba(251,191,36,.45);font-size:12px;line-height:1.35;color:#fde68a';
    const host = document.getElementById(level === 'qhc10' ? 'qhc10Layers' : 'qhc25Layers')
      || document.getElementById('projectList')
      || document.querySelector('#layerMain [data-main-pane="quyhoach"]');
    if (host) host.prepend(el);
    else document.body.appendChild(el);
  }
  const scale = level === 'qhc10' ? '1/10.000' : '1/25.000';
  el.textContent = `Bản đồ raster QHC ${scale}: ${QHC_RASTER_NYI_NOTE}`;
  el.hidden = false;
}

export function setQhc25NyiNotice(on) {
  setQhcRasterNyiNotice('qhc25', on);
}

/** mode: 'urban' (tô A) | 'qhc25' (viền vàng tỉnh/huyện). */
function styleAdminLayers(map, mode = 'urban') {
  if (map.getLayer('overlay-admin-fill')) {
    if (mode === 'qhc25') {
      map.setPaintProperty('overlay-admin-fill', 'fill-opacity', 0);
    } else {
      map.setPaintProperty('overlay-admin-fill', 'fill-color', [
        'coalesce', ['get', 'fillColor'], RURAL_FILL
      ]);
      map.setPaintProperty('overlay-admin-fill', 'fill-opacity', 0.42);
    }
  }
  if (map.getLayer('overlay-admin-line')) {
    if (mode === 'qhc25') {
      map.setPaintProperty('overlay-admin-line', 'line-color', '#fde68a');
      map.setPaintProperty('overlay-admin-line', 'line-width', 2.2);
      map.setPaintProperty('overlay-admin-line', 'line-opacity', 1);
      try { map.setPaintProperty('overlay-admin-line', 'line-dasharray', [1, 0]); } catch { /* */ }
    } else {
      map.setPaintProperty('overlay-admin-line', 'line-color', URBAN_LINE);
      map.setPaintProperty('overlay-admin-line', 'line-width', 1.8);
      map.setPaintProperty('overlay-admin-line', 'line-dasharray', [2, 1.4]);
      map.setPaintProperty('overlay-admin-line', 'line-opacity', 0.95);
    }
  }
}

function ensureUrbanBadgeLayers(map) {
  if (!map.getSource(SRC.urbanPts)) {
    map.addSource(SRC.urbanPts, { type: 'geojson', data: emptyFc() });
  }
  if (!map.getLayer(LYR.urbanCircle)) {
    map.addLayer({
      id: LYR.urbanCircle,
      type: 'circle',
      source: SRC.urbanPts,
      paint: {
        'circle-radius': [
          'match', ['get', 'cls'],
          'I', 9,
          'II', 7,
          6
        ],
        'circle-color': [
          'match', ['get', 'cls'],
          'I', '#ef4444',
          'II', '#ef4444',
          '#fb923c'
        ],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#fff'
      },
      layout: { visibility: 'none' }
    });
  }
  if (!map.getLayer(LYR.urbanLabel)) {
    map.addLayer({
      id: LYR.urbanLabel,
      type: 'symbol',
      source: SRC.urbanPts,
      layout: {
        'text-field': ['get', 'cls'],
        'text-size': 11,
        'text-font': ['Roboto Regular'],
        'text-offset': [0, 1.35],
        'text-anchor': 'top',
        visibility: 'none'
      },
      paint: {
        'text-color': '#fff',
        'text-halo-color': '#0f172a',
        'text-halo-width': 1.2
      }
    });
  }
}

export async function ensureAdminOverlay() {
  const map = mapGl();
  if (!map) return { ok: false, n: 0 };
  if (!adminFc) {
    const raw = await fetchJson(WARD_URL);
    const feats = (raw?.features || []).map((f) => {
      const name = f.properties?.tenXa || f.properties?.name || '';
      const lvl = wardLevel614(name)?.level || null;
      return {
        ...f,
        properties: {
          ...(f.properties || {}),
          fillColor: lvl ? (LEVEL_FILL[lvl] || RURAL_FILL) : RURAL_FILL,
          level: lvl || 'rural'
        }
      };
    });
    adminFc = { type: 'FeatureCollection', features: feats };
  }
  if (!urbanPtsFc) {
    const urban = await fetchJson(URBAN_URL).catch(() => emptyFc());
    urbanFc = urban?.type === 'FeatureCollection' ? urban : emptyFc();
    const byId = new Map(URBANS_614.map((u) => [u.id, u]));
    const pts = [];
    for (const f of urbanFc.features || []) {
      const u = byId.get(f.properties?.id);
      if (!u) continue;
      const anchor = Array.isArray(f.properties?.anchor)
        ? f.properties.anchor
        : geomCentroid(f.geometry);
      if (!anchor || !Number.isFinite(+anchor[0]) || !Number.isFinite(+anchor[1])) continue;
      pts.push({
        type: 'Feature',
        properties: { id: u.id, name: u.name, cls: u.cls },
        geometry: { type: 'Point', coordinates: [+anchor[0], +anchor[1]] }
      });
    }
    urbanPtsFc = { type: 'FeatureCollection', features: pts };
  }
  setOverlayData(map, 'admin', adminFc);
  styleAdminLayers(map, 'urban');
  ensureUrbanBadgeLayers(map);
  map.getSource(SRC.urbanPts)?.setData(urbanPtsFc);
  for (const id of ['overlay-admin-fill', 'overlay-admin-line', LYR.urbanCircle, LYR.urbanLabel]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
  }
  return {
    ok: true,
    n: (adminFc.features?.length || 0) + (urbanPtsFc.features?.length || 0),
    layer: 'overlay-admin+urban-badge'
  };
}

/** Ranh vàng QHC25 (Leaflet ward line) — không thay raster. */
export async function ensureQhc25Boundaries() {
  const map = mapGl();
  if (!map) return { ok: false, n: 0 };
  await ensureAdminOverlay().catch(() => {});
  styleAdminLayers(map, 'qhc25');
  if (map.getLayer('overlay-admin-fill')) {
    map.setLayoutProperty('overlay-admin-fill', 'visibility', 'none');
  }
  if (map.getLayer('overlay-admin-line')) {
    map.setLayoutProperty('overlay-admin-line', 'visibility', 'visible');
  }
  for (const id of [LYR.urbanCircle, LYR.urbanLabel]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
  }
  const n = countRendered(['overlay-admin-line']);
  return {
    ok: n > 0 || !!(adminFc?.features?.length),
    n: n || (adminFc?.features?.length || 0),
    layer: 'overlay-admin-line'
  };
}

function setAdminVisible(on) {
  const map = mapGl();
  if (!map) return;
  if (on) styleAdminLayers(map, 'urban');
  for (const id of ['overlay-admin-fill', 'overlay-admin-line', LYR.urbanCircle, LYR.urbanLabel]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }
}

function bboxPolygon(bbox) {
  if (!Array.isArray(bbox) || bbox.length < 4) return null;
  const [minx, miny, maxx, maxy] = bbox.map(Number);
  if (![minx, miny, maxx, maxy].every(Number.isFinite)) return null;
  return {
    type: 'Polygon',
    coordinates: [[[minx, miny], [maxx, miny], [maxx, maxy], [minx, maxy], [minx, miny]]]
  };
}

/** Geom từ PMTiles ranh_do_an (đã load tile) — ưu tiên hơn bbox index. */
function ranhDoAnGeomBySlug(map) {
  const out = new Map();
  if (!map?.querySourceFeatures || !map.getSource?.('plan-ranh_do_an')) return out;
  try {
    const feats = map.querySourceFeatures('plan-ranh_do_an', {
      sourceLayer: 'ranh',
      filter: ['==', ['get', 'cap'], 'qhct']
    }) || [];
    for (const f of feats) {
      const slug = f.properties?.ma_do_an || f.properties?.slug;
      if (!slug || !f.geometry || out.has(slug)) continue;
      if (f.properties?.loai_dat === 'RANH_BBOX' || f.properties?.approximate) continue;
      out.set(String(slug), f.geometry);
    }
  } catch { /* */ }
  return out;
}

/**
 * Đúng danh sách QHCT index (cùng panel 63 đồ án).
 * Ưu tiên: catalog Leaflet → geom PMTiles ranh_do_an → bbox index.
 */
function buildQhctRanhFeatures(map) {
  const bySlug = new Map();
  const byName = new Map();
  for (const p of state.projectCatalog || []) {
    if (!p?.boundary) continue;
    const name = p.tenQH || p.name || '';
    const levelHint = String(p.level || '').toUpperCase();
    if (planLevelOf(name) !== 'QHCT' && levelHint !== 'QHCT') continue;
    if (p.slug) bySlug.set(p.slug, p);
    if (name) byName.set(name, p);
  }
  const fromRanh = ranhDoAnGeomBySlug(map);
  const rows = schemesForLevel('qhct');
  const feats = [];
  rows.forEach((row, i) => {
    if (!row?.slug) return;
    const hit = bySlug.get(row.slug) || byName.get(row.name);
    let geom = hit?.boundary || null;
    let source = 'catalog';
    if (!geom && fromRanh.has(row.slug)) {
      geom = fromRanh.get(row.slug);
      source = 'ranh_do_an';
    }
    if (!geom) {
      geom = bboxPolygon(row.bbox);
      source = 'index-bbox';
    }
    if (!geom) return;
    feats.push({
      type: 'Feature',
      properties: {
        id: row.slug,
        slug: row.slug,
        name: row.name || hit?.tenQH || row.slug,
        color: QHCT_PALETTE[i % QHCT_PALETTE.length],
        source,
        approximate: source === 'index-bbox'
      },
      geometry: geom
    });
  });
  return feats;
}

function setQhctCatalogRanhVisible(on) {
  const map = mapGl();
  if (!map) return;
  const vis = on ? 'visible' : 'none';
  for (const id of [LYR.qhctRanhFill, LYR.qhctRanhLine]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
  }
}

/**
 * Ranh QHCT tổng quan = cùng nguồn Leaflet (projectCatalog.boundary).
 * PMTiles ranh_do_an hay drop/simplify ở zoom tỉnh → GeoJSON catalog không mất đối tượng.
 */
export async function ensureQhctCatalogRanh(on) {
  const map = mapGl();
  if (!map) return { n: 0, expected: schemesForLevel('qhct').length };
  if (!on) {
    setQhctCatalogRanhVisible(false);
    return { n: 0, expected: schemesForLevel('qhct').length };
  }
  if (!(state.projectCatalog || []).length) {
    try { await loadCatalog(); } catch { /* */ }
  }
  // Bật PMTiles ranh tạm để querySourceFeatures lấy geom thật trước khi dựng GeoJSON.
  try { paintInfo()?.setPlanVisible?.('ranh_do_an', true); } catch { /* */ }
  try { paintInfo()?.styleRanhForCap?.('qhct'); } catch { /* */ }
  await waitIdle(1500);
  const expected = schemesForLevel('qhct').length;
  const feats = buildQhctRanhFeatures(map);
  qhctRanhLastN = feats.length;
  const fc = { type: 'FeatureCollection', features: feats };
  try {
    if (!map.getSource(SRC.qhctRanh)) {
      map.addSource(SRC.qhctRanh, { type: 'geojson', data: fc });
    } else {
      map.getSource(SRC.qhctRanh).setData(fc);
    }
  } catch (err) {
    return { n: 0, expected, err: String(err?.message || err) };
  }
  const before = map.getLayer('overlay-admin-fill') ? 'overlay-admin-fill' : undefined;
  const add = (def) => {
    if (map.getLayer(def.id)) return true;
    try {
      map.addLayer(def, before);
      return !!map.getLayer(def.id);
    } catch {
      try {
        map.addLayer(def);
        return !!map.getLayer(def.id);
      } catch (err2) {
        console.warn('[qhct-ranh]', def.id, err2);
        return false;
      }
    }
  };
  const fillOk = add({
    id: LYR.qhctRanhFill,
    type: 'fill',
    source: SRC.qhctRanh,
    paint: {
      'fill-color': ['coalesce', ['get', 'color'], '#c084fc'],
      'fill-opacity': QHCT_OUTLINE.fillOpacity
    }
  });
  const lineOk = add({
    id: LYR.qhctRanhLine,
    type: 'line',
    source: SRC.qhctRanh,
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: {
      'line-color': ['coalesce', ['get', 'color'], '#d946ef'],
      'line-width': QHCT_OUTLINE.weight,
      'line-opacity': QHCT_OUTLINE.opacity,
      'line-dasharray': QHCT_OUTLINE.dash
    }
  });
  setQhctCatalogRanhVisible(fillOk || lineOk);
  return {
    n: feats.length,
    real: feats.filter((f) => f.properties?.source === 'catalog').length,
    bbox: feats.filter((f) => f.properties?.approximate).length,
    expected,
    layers: { fillOk, lineOk }
  };
}

/** Số đồ án QHCT đang vẽ — parity với index tile / panel (cùng expected). */
export function countQhctRanhProjects() {
  const map = mapGl();
  const expected = schemesForLevel('qhct').length;
  let n = qhctRanhLastN;
  if ((!n || !map?.getLayer?.(LYR.qhctRanhLine)) && map?.querySourceFeatures && map.getSource?.(SRC.qhctRanh)) {
    try {
      const ids = new Set();
      for (const f of map.querySourceFeatures(SRC.qhctRanh) || []) {
        const id = f.properties?.id || f.properties?.slug || f.id;
        if (id != null) ids.add(String(id));
      }
      if (ids.size) n = ids.size;
    } catch { /* */ }
  }
  const hasLayer = !!(map?.getLayer?.(LYR.qhctRanhLine) || map?.getLayer?.(LYR.qhctRanhFill));
  return {
    n,
    expected,
    hasLayer,
    ok: hasLayer && n > 0 && n === expected
  };
}

function setPlanSourcesVisible(which) {
  const info = paintInfo();
  if (!info?.setPlanVisible) return;
  const all = ['qhc_10000', 'qhpk_2000', 'qhct_500'];
  for (const slug of all) {
    info.setPlanVisible(slug, which === slug);
  }
  const isQhct = which === 'qhct_500';
  const map = mapGl();
  const catalogOn = isQhct && !!(map?.getLayer?.(LYR.qhctRanhLine) || map?.getLayer?.(LYR.qhctRanhFill));
  // QHCT: ưu tiên catalog GeoJSON; chỉ ẩn PMTiles khi catalog đã gắn lớp.
  info.setPlanVisible?.('ranh_do_an', which != null && which !== 'none' && !catalogOn);
  if (!isQhct) setQhctCatalogRanhVisible(false);
  const cap = isQhct ? 'qhct'
    : which === 'qhpk_2000' ? 'qhpk'
      : which === 'qhc_10000' ? 'qhc'
        : null;
  try { info.styleRanhForCap?.(cap); } catch { /* */ }
}

/** Raster QHC: không vẽ trên MapLibre; NYI pháp lý + ghi chú panel. */
export async function ensureQhc25Raster(on) {
  setQhcRasterNyiNotice('qhc25', !!on);
  if (!on) setQhcRasterNyiNotice('qhc10', false);
  const map = mapGl();
  if (map?.getLayer?.('axis-qhc25-raster')) {
    try { map.setLayoutProperty('axis-qhc25-raster', 'visibility', 'none'); } catch { /* */ }
  }
  if (!on) return { ok: true, visible: false, nyi: false };
  return {
    ok: false,
    visible: false,
    nyi: true,
    gap: 'qhc25_raster',
    layer: 'qhc25',
    note: AXIS_DATA_GAPS.qhc25_raster.note
  };
}

export function ensureQhc10RasterNyi(on) {
  setQhcRasterNyiNotice('qhc10', !!on);
  return {
    ok: !on,
    nyi: !!on,
    gap: 'qhc10_raster',
    note: AXIS_DATA_GAPS.qhc10_raster.note
  };
}

async function ensureArch() {
  const map = mapGl();
  if (!map) return { ok: false, n: 0 };
  if (!archFc) {
    const doc = await fetchJson(ARCH_URL);
    const items = doc?.congTrinh?.items || doc?.items || [];
    const features = [];
    for (const it of items) {
      const lat = +it.lat || +it.Latitude;
      const lng = +it.lng || +it.Longitude;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      features.push({
        type: 'Feature',
        properties: { id: it.id || '', name: it.name || it.ten || '' },
        geometry: { type: 'Point', coordinates: [lng, lat] }
      });
    }
    archFc = { type: 'FeatureCollection', features };
  }
  if (!map.getSource(SRC.arch)) {
    map.addSource(SRC.arch, { type: 'geojson', data: archFc });
  } else {
    map.getSource(SRC.arch).setData(archFc);
  }
  // Màu ghim Leaflet ARCH_DROP (#c2410c); bán kính theo zoom (ẩn tên khi z<16 trên Leaflet).
  const archPaint = {
    'circle-radius': [
      'interpolate', ['linear'], ['zoom'],
      9, 5,
      12, 7,
      16, 10
    ],
    'circle-color': '#c2410c',
    'circle-stroke-width': 2,
    'circle-stroke-color': '#fff'
  };
  if (!map.getLayer(LYR.arch)) {
    map.addLayer({
      id: LYR.arch,
      type: 'circle',
      source: SRC.arch,
      paint: archPaint,
      layout: { visibility: 'none' }
    });
  } else {
    for (const [k, v] of Object.entries(archPaint)) {
      try { map.setPaintProperty(LYR.arch, k, v); } catch { /* */ }
    }
  }
  return { ok: true, n: archFc.features.length, layer: LYR.arch };
}

async function ensureInvest() {
  const map = mapGl();
  if (!map) return { ok: false, n: 0 };
  const api = infraApi();
  if (!investFc) {
    const raw = await fetchJson(INVEST_BOUND);
    investFc = raw?.type === 'FeatureCollection' ? raw : emptyFc();
    const pts = [];
    for (const f of investFc.features || []) {
      const c = geomCentroid(f.geometry);
      if (!c) continue;
      pts.push({
        type: 'Feature',
        properties: { name: f.properties?.name || '' },
        geometry: { type: 'Point', coordinates: c }
      });
    }
    investPtsFc = { type: 'FeatureCollection', features: pts };
  }
  if (api?.setInvest) {
    api.setInvest(investFc);
    api.setLayerVisible?.(INFRA_LAYER.investFill, true);
    api.setLayerVisible?.(INFRA_LAYER.investLine, true);
    // Magenta giống Leaflet (đè paint mặc định nếu layer đã tạo trước).
    try {
      if (map.getLayer(INFRA_LAYER.investFill)) {
        map.setPaintProperty(INFRA_LAYER.investFill, 'fill-color', '#ff00ff');
        map.setPaintProperty(INFRA_LAYER.investFill, 'fill-opacity', 0.18);
      }
      if (map.getLayer(INFRA_LAYER.investLine)) {
        map.setPaintProperty(INFRA_LAYER.investLine, 'line-color', '#ff00ff');
        map.setPaintProperty(INFRA_LAYER.investLine, 'line-width', 2.6);
      }
    } catch { /* */ }
  } else {
    return { ok: false, n: 0, err: 'infra.setInvest missing', layer: INFRA_LAYER.investFill };
  }
  if (!map.getSource(SRC.investPts)) {
    map.addSource(SRC.investPts, { type: 'geojson', data: investPtsFc });
  } else {
    map.getSource(SRC.investPts).setData(investPtsFc);
  }
  if (!map.getLayer(LYR.investPts)) {
    map.addLayer({
      id: LYR.investPts,
      type: 'circle',
      source: SRC.investPts,
      paint: {
        'circle-radius': 8,
        'circle-color': '#ec4899',
        'circle-stroke-width': 2,
        'circle-stroke-color': '#fff'
      },
      layout: { visibility: 'visible' }
    });
  } else {
    map.setLayoutProperty(LYR.investPts, 'visibility', 'visible');
  }
  return {
    ok: true,
    n: (investFc.features?.length || 0) + (investPtsFc.features?.length || 0),
    layer: INFRA_LAYER.investFill
  };
}

function setLayerVis(id, on) {
  const map = mapGl();
  if (!map?.getLayer(id)) return false;
  map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  return true;
}

function setAllCn(on) {
  const api = infraApi();
  if (!api) return { ok: false, n: 0 };
  const ready = api.getCnLayers?.() || [];
  for (const key of CN_LAYER_KEYS) {
    try { api.setLayerVisible(key, on && ready.includes(key)); } catch { /* */ }
  }
  try { api.setLayerVisible('roads', !!on); } catch { /* */ }
  return { ok: ready.length > 0, n: ready.length, layers: ready };
}

function setHtVisible(on) {
  const api = infraApi();
  const map = mapGl();
  if (api) {
    api.setLayerVisible?.(INFRA_LAYER.htCircle, on);
    api.setLayerVisible?.(INFRA_LAYER.htPending, on);
  }
  if (map?.getLayer(INFRA_LAYER.htCircle) && on) {
    map.setLayoutProperty(INFRA_LAYER.htCircle, 'visibility', 'visible');
  }
}

function countRendered(layerIds) {
  const map = mapGl();
  if (!map) return 0;
  const live = (layerIds || []).filter((id) => map.getLayer(id));
  if (!live.length) return 0;
  try {
    const canvas = map.getCanvas();
    const w = canvas?.width || 800;
    const h = canvas?.height || 600;
    return map.queryRenderedFeatures([[0, 0], [w, h]], { layers: live }).length;
  } catch {
    return 0;
  }
}

function stateHasHt() {
  try {
    const list = state?.rawDataList || [];
    if (Array.isArray(list) && list.length) return true;
    return countRendered([INFRA_LAYER.htCircle, INFRA_LAYER.htPending]) > 0;
  } catch {
    return false;
  }
}

function waitEvent(name, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => {
      document.removeEventListener(name, on);
      resolve(false);
    }, ms);
    function on() {
      clearTimeout(t);
      document.removeEventListener(name, on);
      resolve(true);
    }
    document.addEventListener(name, on, { once: true });
  });
}

function waitIdle(ms) {
  const map = mapGl();
  if (!map) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    try {
      map.once('idle', () => { clearTimeout(t); resolve(); });
    } catch {
      clearTimeout(t);
      resolve();
    }
  });
}

/**
 * @param {string} axis
 * @param {{ level?: string }} [opts]
 */
export async function syncAxisLayers(axis, opts = {}) {
  const map = mapGl();
  const level = opts.level || getLevel() || document.getElementById('qhLevelSelect')?.value || 'qhpk';
  lastSyncedLevel = level;
  if (opts.level && getLevel() !== opts.level) {
    try { setLevel(opts.level, { keepView: true, fromHold: true }); } catch { /* */ }
  }
  const report = { axis, level, layers: [], gaps: [] };

  setAdminVisible(false);
  setAllCn(false);
  setHtVisible(false);
  setLayerVis(LYR.arch, false);
  setLayerVis(LYR.investPts, false);
  {
    const api = infraApi();
    api?.setLayerVisible?.(INFRA_LAYER.investFill, false);
    api?.setLayerVisible?.(INFRA_LAYER.investLine, false);
  }
  setQhcRasterNyiNotice('qhc25', false);
  setQhcRasterNyiNotice('qhc10', false);
  await ensureQhc25Raster(false);
  setPlanSourcesVisible(null);

  if (axis === 'hanhchinh') {
    const a = await ensureAdminOverlay().catch((e) => ({ ok: false, err: String(e) }));
    await waitIdle(1500);
    const layers = ['overlay-admin-fill', 'overlay-admin-line', LYR.urbanCircle, LYR.urbanLabel];
    const n = countRendered(layers);
    report.layers.push({ id: 'overlay-admin+badge', n: n || a.n || 0, ok: !!a.ok && ((n || a.n || 0) > 0) });
    if (!a.ok || !(n > 0 || a.n > 0)) {
      report.gaps.push({ layer: 'overlay-admin', err: a.err || 'empty' });
    }
    return report;
  }

  if (axis === 'quyhoach') {
    if (level === 'qhc25') {
      // Raster pháp lý = NYI; vẫn hiện ranh vàng tỉnh/huyện.
      const r = await ensureQhc25Raster(true);
      const bound = await ensureQhc25Boundaries().catch((e) => ({ ok: false, n: 0, err: String(e) }));
      await waitIdle(1200);
      const boundN = countRendered(['overlay-admin-line']) || bound.n || 0;
      report.layers.push({ id: 'qhc25-bound', n: boundN, ok: boundN > 0 });
      report.layers.push({ id: 'qhc25-raster', ok: false, nyi: true, note: r.note });
      report.gaps.push({ ...AXIS_DATA_GAPS.qhc25_raster });
      report.nyi = true;
      report.boundN = boundN;
      setPlanSourcesVisible(null);
      return report;
    }
    if (level === 'qhc10') {
      // Lô vector QHC 1/10.000 (chk_qhc10) giữ như cũ; mục raster catalog = NYI pháp lý.
      ensureQhc10RasterNyi(true);
      setPlanSourcesVisible('qhc_10000');
      await waitIdle(2000);
      const mapLayers = (map?.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) => id.startsWith('plan-qhc_10000') || id.includes('qhc_10000'));
      const n = countRendered(mapLayers);
      report.layers.push({ id: 'qhc_10000', n, ok: n > 0 });
      report.layers.push({ id: 'qhc10-raster', ok: false, nyi: true, note: AXIS_DATA_GAPS.qhc10_raster.note });
      report.gaps.push({ ...AXIS_DATA_GAPS.qhc10_raster });
      report.nyi = true;
      if (!(n > 0)) report.gaps.push({ layer: 'qhc_10000', note: '0 feature trong viewport' });
      return report;
    }
    const slug = level === 'qhct' ? 'qhct_500'
      : level === 'qhpk' ? 'qhpk_2000'
        : null;
    if (slug) {
      // QHCT tổng quan Leaflet: ranh vàng ward + ranh đồ án magenta từ catalog.
      let qhctRanh = null;
      if (level === 'qhct') {
        await ensureQhc25Boundaries().catch(() => {});
        qhctRanh = await ensureQhctCatalogRanh(true).catch(() => ({ n: 0 }));
      }
      setPlanSourcesVisible(slug);
      await waitIdle(2000);
      const mapLayers = (map?.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) => id.startsWith(`plan-${slug}`)
          || id.startsWith('plan-ranh_do_an')
          || id.startsWith('axis-qhct-catalog-ranh')
          || id.includes(slug));
      const n = countRendered(mapLayers);
      const catalogN = qhctRanh?.n || countQhctRanhProjects().n || 0;
      const ranhN = level === 'qhct'
        ? catalogN
        : countRendered(['plan-ranh_do_an-ranh', 'plan-ranh_do_an-ranh-fill']);
      report.layers.push({ id: slug, n, ok: n > 0 || (level === 'qhct' && ranhN > 0) });
      if (level === 'qhct') {
        report.layers.push({
          id: 'qhct-catalog-ranh',
          n: catalogN,
          expected: qhctRanh?.expected || schemesForLevel('qhct').length,
          ok: catalogN > 0
        });
        report.qhctRanh = countQhctRanhProjects();
      }
      if (!(n > 0) && !(level === 'qhct' && ranhN > 0)) {
        report.gaps.push({ layer: slug, note: '0 feature trong viewport' });
      }
    } else {
      report.gaps.push({ layer: level, note: 'Chưa có nguồn MapLibre riêng cho cấp này' });
      report.layers.push({ id: level, ok: false, nyi: true });
      report.nyi = true;
    }
    return report;
  }

  if (axis === 'hatang') {
    const api = infraApi();
    if (api?.ready) await api.ready.catch(() => {});
    const cn = setAllCn(true);
    await waitIdle(2500);
    const counted = countAxisFeatures('hatang');
    report.layers.push({
      id: 'cn_*',
      n: counted.n,
      ready: cn.layers,
      ok: counted.n > 0
    });
    if (!(counted.n > 0)) {
      report.gaps.push({
        layer: 'cn_giao_thong…',
        note: cn.ok
          ? 'CN đã mount nhưng 0 feature trong viewport'
          : 'PMTiles CN chưa mount (kiểm tra /gcs/maplibre/data-manifest.json + dataBase=/gcs/)'
      });
    }
    return report;
  }

  if (axis === 'xahoi') {
    const api = infraApi();
    if (api?.ready) await api.ready.catch(() => {});
    if (!(stateHasHt())) await waitEvent('infra:ready', 8000);
    setHtVisible(true);
    const on = ['c1', 'c2', 'c3', 'c4', 'c5', 'c10', 'c6', 'c7', 'c8', 'c9', 'c11', 'c12', 'c13']
      .filter((k) => document.getElementById(`chk_${k}`)?.checked).length;
    if (on === 0) {
      for (const k of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9']) {
        const el = document.getElementById(`chk_${k}`);
        if (el && !el.checked) {
          el.checked = true;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    }
    try { window.__maplibreAxes?.applyHtPointFilter?.(); } catch { /* */ }
    await waitIdle(1200);
    const n = countRendered([INFRA_LAYER.htCircle, INFRA_LAYER.htPending]);
    report.layers.push({ id: INFRA_LAYER.htCircle, n, ok: n > 0 });
    if (n === 0) {
      report.gaps.push({
        layer: INFRA_LAYER.htCircle,
        note: 'Chưa có điểm HTXH trên nguồn (infraListUrl / setHtPoints)'
      });
    }
    return report;
  }

  if (axis === 'kientruc') {
    // Leaflet E: ranh vàng ward + ghim toàn tỉnh (27 công trình).
    const bound = await ensureQhc25Boundaries().catch((e) => ({ ok: false, n: 0, err: String(e) }));
    const a = await ensureArch().catch((e) => ({ ok: false, err: String(e) }));
    setLayerVis(LYR.arch, true);
    await waitIdle(1200);
    const n = countRendered([LYR.arch]);
    const boundN = countRendered(['overlay-admin-line']) || bound.n || 0;
    report.layers.push({ id: 'kientruc-bound', n: boundN, ok: boundN > 0 });
    report.layers.push({
      id: LYR.arch,
      n: n || a.n || 0,
      total: a.n || 0,
      ok: !!a.ok && ((n || a.n || 0) > 0)
    });
    if (!a.ok || !(n > 0 || a.n > 0)) report.gaps.push({ layer: LYR.arch, err: a.err || 'empty' });
    if (!(boundN > 0)) report.gaps.push({ layer: 'overlay-admin-line', note: 'thiếu ranh vàng E' });
    return report;
  }

  if (axis === 'dautu') {
    const a = await ensureInvest().catch((e) => ({ ok: false, err: String(e) }));
    await waitIdle(1500);
    const layers = [INFRA_LAYER.investFill, INFRA_LAYER.investLine, LYR.investPts]
      .filter((id) => mapGl()?.getLayer(id));
    const n = countRendered(layers);
    report.layers.push({
      id: INFRA_LAYER.investFill,
      n: n || a.n || 0,
      ok: !!a.ok && ((n || a.n || 0) > 0)
    });
    if (!a.ok || !(n > 0 || a.n > 0)) {
      report.gaps.push({ layer: INFRA_LAYER.investFill, err: a.err || 'empty' });
    }
    return report;
  }

  return report;
}

/** Đếm feature đặc trưng theo trục (cho core-ui / shot). */
export function countAxisFeatures(axis) {
  const map = mapGl();
  if (!map) return { n: 0, layers: [] };
  if (axis === 'hanhchinh') {
    const layers = ['overlay-admin-fill', 'overlay-admin-line', LYR.urbanCircle, LYR.urbanLabel]
      .filter((id) => map.getLayer(id));
    return { n: countRendered(layers), layers };
  }
  if (axis === 'hatang') {
    const api = infraApi();
    const ready = api?.getCnLayers?.() || [];
    const layers = [];
    for (const key of ready) {
      const ids = api.getLayerIds?.()?.filter((id) => String(id).includes(key)) || [];
      for (const suffix of ['-fill', '-line', '-circle']) {
        const id = `infra-cn-${key}${suffix}`;
        if (map.getLayer(id)) layers.push(id);
      }
      layers.push(...ids);
    }
    const uniq = [...new Set(layers)].filter((id) => map.getLayer(id));
    return { n: countRendered(uniq), layers: uniq };
  }
  if (axis === 'xahoi') {
    const layers = [INFRA_LAYER.htCircle, INFRA_LAYER.htPending].filter((id) => map.getLayer(id));
    return { n: countRendered(layers), layers };
  }
  if (axis === 'kientruc') {
    const layers = [LYR.arch, 'overlay-admin-line'].filter((id) => map.getLayer(id)
      && map.getLayoutProperty(id, 'visibility') !== 'none');
    return { n: countRendered(layers), layers };
  }
  if (axis === 'dautu') {
    const layers = [INFRA_LAYER.investFill, INFRA_LAYER.investLine, LYR.investPts]
      .filter((id) => map.getLayer(id));
    return { n: countRendered(layers), layers };
  }
  if (axis === 'quyhoach') {
    const level = lastSyncedLevel || getLevel() || document.getElementById('qhLevelSelect')?.value;
    if (level === 'qhc25') {
      const layers = ['overlay-admin-line'].filter((id) => map.getLayer(id)
        && map.getLayoutProperty(id, 'visibility') !== 'none');
      return {
        n: countRendered(layers),
        layers,
        nyi: true,
        note: AXIS_DATA_GAPS.qhc25_raster.note
      };
    }
    const slug = level === 'qhc10' ? 'qhc_10000' : level === 'qhct' ? 'qhct_500' : 'qhpk_2000';
    const layers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => {
        if (map.getLayoutProperty(id, 'visibility') === 'none') return false;
        if (id.includes(slug)) return true;
        // QHCT tổng quan: ranh magenta catalog + ward vàng.
        if (level === 'qhct' && (
          id.startsWith('axis-qhct-catalog-ranh')
          || id.startsWith('plan-ranh_do_an')
          || id === 'overlay-admin-line'
        )) return true;
        return false;
      });
    const base = {
      n: countRendered(layers),
      layers,
      ...(level === 'qhc10' ? { nyi: true, note: AXIS_DATA_GAPS.qhc10_raster.note } : {})
    };
    if (level === 'qhct') base.qhctRanh = countQhctRanhProjects();
    return base;
  }
  return { n: 0, layers: [] };
}

export { LYR as AXIS_LAYER_IDS, SRC as AXIS_SOURCE_IDS };
