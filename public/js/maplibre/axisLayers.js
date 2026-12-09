/**
 * STEP 11 — Đồng bộ lớp GL theo trục A–F (ẩn QHPK khi không phải B; bật lớp đặc trưng).
 * QHC 1/25.000: không có PMTiles — dùng raster XYZ gisHue (catalog qhc-raster), giống Leaflet.
 */

import { setOverlayData } from './overlay.js';
import { LAYER as INFRA_LAYER, CN_LAYER_KEYS } from './infra/constants.js';
import { state } from '../state.js';
import { getLevel, setLevel } from '../mapLevel.js';

/** Cấp B lần sync gần nhất — countAxisFeatures ưu tiên hơn DOM nếu lệch. */
let lastSyncedLevel = null;

const WARD_URL = 'data/ward-boundary.json';
const ARCH_URL = 'data/kien-truc/cong-trinh.json';
/** Ranh dự án đầu tư (KML→GeoJSON) — sheet không có lat/lng. */
const INVEST_BOUND = 'data/invest-boundary.geojson';
const QHC_RASTER_CAT = 'data/qhc-raster/catalog.json';
/** Proxy Worker (ACAO *) — gisHue gốc không CORS nên MapLibre không ăn được tile trực tiếp. */
const GIS_PROXY = '/gis-hue';

const SRC = {
  arch: 'axis-arch-points'
};
const LYR = {
  arch: 'axis-arch-circle',
  qhc25: 'axis-qhc25-raster'
};

/** Gaps dữ liệu — core-ui / báo cáo dùng tên lớp này khi NYI. */
export const AXIS_DATA_GAPS = {
  qhc25_pmtiles: {
    layer: 'qhc25 / QHC 1/25.000 PMTiles',
    note: 'Không có file PMTiles QHC 1/25.000 trên GCS. Leaflet: raster gisHue trực tiếp (catalog qhc-raster, mapid 21817). MapLibre: cùng catalog qua proxy Worker /gis-hue/* (gisHue không ACAO). PMTiles vector có: qhc_10000, qhpk_2000, qhct_500, ranh_do_an.'
  }
};

let adminFc = null;
let archFc = null;
let investFc = null;
let rasterCat = null;
let rasterReady = false;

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

export async function ensureAdminOverlay() {
  const map = mapGl();
  if (!map) return { ok: false, n: 0 };
  if (!adminFc) {
    const raw = await fetchJson(WARD_URL);
    adminFc = raw?.type === 'FeatureCollection' ? raw : emptyFc();
  }
  setOverlayData(map, 'admin', adminFc);
  for (const id of ['overlay-admin-fill', 'overlay-admin-line']) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
  }
  return { ok: true, n: adminFc.features?.length || 0, layer: 'overlay-admin' };
}

function setAdminVisible(on) {
  const map = mapGl();
  if (!map) return;
  for (const id of ['overlay-admin-fill', 'overlay-admin-line']) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }
}

function setPlanSourcesVisible(which) {
  const info = paintInfo();
  if (!info?.setPlanVisible) return;
  // which: null = tắt hết lô gộp; string sourceSlug = chỉ bật một; 'none' = tắt kể cả ranh
  const all = ['qhc_10000', 'qhpk_2000', 'qhct_500'];
  for (const slug of all) {
    info.setPlanVisible(slug, which === slug);
  }
  info.setPlanVisible?.('ranh_do_an', which != null && which !== 'none');
}

export async function ensureQhc25Raster(on) {
  const map = mapGl();
  if (!map) return { ok: false };
  if (!on) {
    if (map.getLayer(LYR.qhc25)) map.setLayoutProperty(LYR.qhc25, 'visibility', 'none');
    return { ok: true, visible: false, layer: LYR.qhc25, via: 'raster-gisHue' };
  }
  if (!rasterCat) {
    rasterCat = await fetchJson(QHC_RASTER_CAT);
  }
  // Ưu tiên bản đồ định hướng không gian QH 1/25.000 (Leaflet mặc định nhóm a/b).
  const entry = (rasterCat.layers || []).find((l) => l.level === 'qhc25' && l.phase === 'QH' && !l.sector)
    || (rasterCat.layers || []).find((l) => l.level === 'qhc25' && l.phase === 'QH');
  if (!entry?.path) {
    return { ok: false, gap: 'qhc25_pmtiles', layer: 'qhc25-raster' };
  }
  const path = String(entry.path)
    .replace(/^\//, '')
    .replace(/\$\{z\}/g, '{z}')
    .replace(/\$\{x\}/g, '{x}')
    .replace(/\$\{y\}/g, '{y}');
  // Cùng origin Worker `/gis-hue/*` (ACAO *) — gisHue gốc hay thiếu/CORS lỗi với WebGL.
  const tiles = [`${GIS_PROXY}/${path}`];
  const sid = 'axis-qhc25-raster-src';
  if (!map.getSource(sid)) {
    map.addSource(sid, {
      type: 'raster',
      tiles,
      tileSize: 256,
      minzoom: entry.zMin || 9,
      maxzoom: entry.zMax || 17,
      attribution: 'gisHue QHC 1/25.000 (proxy)'
    });
  } else {
    // Source đã có — đảm bảo hiện (đổi URL cần reload trang nếu catalog đổi).
  }
  if (!map.getLayer(LYR.qhc25)) {
    const before = map.getLayer('slot-planning') ? 'slot-planning' : undefined;
    map.addLayer({
      id: LYR.qhc25,
      type: 'raster',
      source: sid,
      paint: { 'raster-opacity': 0.72 }
    }, before);
  }
  map.setLayoutProperty(LYR.qhc25, 'visibility', 'visible');
  rasterReady = true;
  return {
    ok: true,
    visible: true,
    layer: LYR.qhc25,
    sourceId: entry.id,
    via: 'raster-gisHue',
    gapNote: AXIS_DATA_GAPS.qhc25_pmtiles.note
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
  if (!map.getLayer(LYR.arch)) {
    map.addLayer({
      id: LYR.arch,
      type: 'circle',
      source: SRC.arch,
      paint: {
        'circle-radius': 7,
        'circle-color': '#c2410c',
        'circle-stroke-width': 1.5,
        'circle-stroke-color': '#fff'
      },
      layout: { visibility: 'none' }
    });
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
  }
  if (api?.setInvest) {
    api.setInvest(investFc);
    api.setLayerVisible?.(INFRA_LAYER.investFill, true);
    api.setLayerVisible?.(INFRA_LAYER.investLine, true);
  } else {
    return { ok: false, n: 0, err: 'infra.setInvest missing', layer: INFRA_LAYER.investFill };
  }
  return {
    ok: true,
    n: investFc.features?.length || 0,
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
    // Toàn viewport (pixel) — không hẹp box tâm.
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
  // Giữ droplist khớp cấp đang sync (tránh countAxisFeatures đọc qhc25 khi đang vẽ qhpk).
  if (opts.level && getLevel() !== opts.level) {
    try { setLevel(opts.level, { keepView: true, fromHold: true }); } catch { /* */ }
  }
  const report = { axis, level, layers: [], gaps: [] };

  // Mặc định tắt hết lớp trục trước khi bật đúng nhóm.
  setAdminVisible(false);
  setAllCn(false);
  setHtVisible(false);
  setLayerVis(LYR.arch, false);
  {
    const api = infraApi();
    api?.setLayerVisible?.(INFRA_LAYER.investFill, false);
    api?.setLayerVisible?.(INFRA_LAYER.investLine, false);
  }
  await ensureQhc25Raster(false);
  setPlanSourcesVisible(null);

  if (axis === 'hanhchinh') {
    const a = await ensureAdminOverlay().catch((e) => ({ ok: false, err: String(e) }));
    await waitIdle(1500);
    const n = countRendered(['overlay-admin-fill', 'overlay-admin-line']);
    report.layers.push({ id: 'overlay-admin', n: n || a.n || 0, ok: !!a.ok && ((n || a.n || 0) > 0) });
    if (!a.ok || !(n > 0 || a.n > 0)) {
      report.gaps.push({ layer: 'overlay-admin', err: a.err || 'empty' });
    }
    return report;
  }

  if (axis === 'quyhoach') {
    if (level === 'qhc25') {
      const r = await ensureQhc25Raster(true);
      report.layers.push({
        id: LYR.qhc25,
        ok: !!r.ok,
        via: r.via,
        sourceId: r.sourceId,
        note: 'QHC 1/25.000 = raster gisHue (không PMTiles)'
      });
      report.gaps.push({ ...AXIS_DATA_GAPS.qhc25_pmtiles, mitigated: 'raster-xyz' });
      setPlanSourcesVisible(null);
      return report;
    }
    const slug = level === 'qhc10' ? 'qhc_10000'
      : level === 'qhct' ? 'qhct_500'
        : level === 'qhpk' ? 'qhpk_2000'
          : null;
    if (slug) {
      setPlanSourcesVisible(slug);
      const lidPrefix = `plan-${slug}`;
      const mapLayers = (map?.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) => id.startsWith(lidPrefix) || id.includes(slug));
      const n = countRendered(mapLayers.length ? mapLayers : undefined);
      report.layers.push({ id: slug, n, ok: true });
    } else {
      // qh756 / urban / ctkh — chưa có nguồn GL đặc trưng trong STEP 11
      report.gaps.push({ layer: level, note: 'Chưa có nguồn MapLibre riêng cho cấp này' });
      report.layers.push({ id: level, ok: false, nyi: true });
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
    // Chờ điểm HT nếu axesUi đang nạp (tối đa ~8s).
    if (!(stateHasHt())) {
      await waitEvent('infra:ready', 8000);
    }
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
    // Áp filter sau khi tick checkbox.
    try {
      window.__maplibreAxes?.applyHtPointFilter?.();
    } catch { /* */ }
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
    const a = await ensureArch().catch((e) => ({ ok: false, err: String(e) }));
    setLayerVis(LYR.arch, true);
    report.layers.push({ id: LYR.arch, n: a.n || 0, ok: !!a.ok && (a.n || 0) > 0 });
    if (!a.ok || !(a.n > 0)) report.gaps.push({ layer: LYR.arch, err: a.err || 'empty' });
    return report;
  }

  if (axis === 'dautu') {
    const a = await ensureInvest().catch((e) => ({ ok: false, err: String(e) }));
    report.layers.push({
      id: INFRA_LAYER.investFill,
      n: a.n || 0,
      ok: !!a.ok && (a.n || 0) > 0
    });
    if (!a.ok || !(a.n > 0)) {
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
    const layers = ['overlay-admin-fill', 'overlay-admin-line'].filter((id) => map.getLayer(id));
    return { n: countRendered(layers), layers };
  }
  if (axis === 'hatang') {
    const api = infraApi();
    const ready = api?.getCnLayers?.() || [];
    const layers = [];
    for (const key of ready) {
      const ids = api.getLayerIds?.()?.filter((id) => String(id).includes(key)) || [];
      // fallback: convention infra-cn-<key>-*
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
    return { n: countRendered([LYR.arch]), layers: [LYR.arch] };
  }
  if (axis === 'dautu') {
    const layers = [INFRA_LAYER.investFill, INFRA_LAYER.investLine].filter((id) => map.getLayer(id));
    return { n: countRendered(layers), layers };
  }
  if (axis === 'quyhoach') {
    const level = lastSyncedLevel || getLevel() || document.getElementById('qhLevelSelect')?.value;
    if (level === 'qhc25') {
      const vis = map.getLayer(LYR.qhc25)
        ? map.getLayoutProperty(LYR.qhc25, 'visibility')
        : 'missing';
      return { n: vis === 'visible' ? 1 : 0, layers: [LYR.qhc25], raster: true, via: 'raster-gisHue' };
    }
    const slug = level === 'qhc10' ? 'qhc_10000' : level === 'qhct' ? 'qhct_500' : 'qhpk_2000';
    const layers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => id.includes(slug) && map.getLayoutProperty(id, 'visibility') !== 'none');
    return { n: countRendered(layers), layers };
  }
  return { n: 0, layers: [] };
}

export { LYR as AXIS_LAYER_IDS, SRC as AXIS_SOURCE_IDS };
