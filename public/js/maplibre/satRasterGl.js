/**
 * Lớp vệ tinh (SAR, LST, NDVI, newdev, forest) — MapLibre raster, parity satLayers.js.
 * Chỉ gọi getSatMeta / thống kê khi bật checkbox; ẩn layer (visibility) khi tắt, giữ source theo năm.
 */

import { geeApi, gcsUrl } from '../api.js';
import { fetchGeeTile } from '../geeTiles.js';
import { popQuery } from '../popMethod.js';
import { escapeHtml, fmtNum, startTaskProgress } from '../utils.js';
import {
  devFromYears, loadNewDevStats, devLegend, devStats, DEV_MIN_ZOOM
} from '../newDev.js';
import { state, BUFFER_COLORS, layerType } from '../state.js';
import { ANCHOR } from './style.js';

const $ = (id) => document.getElementById(id);
const MAX_LIST = 150;
/** [west, south, east, north] — MapLibre raster bounds. */
const HUE_BOUNDS = [106.9, 15.9, 108.3, 16.9];
const GCS_PREFIX = 'https://storage.googleapis.com/hue-infra-data-us/';
const SERVER_PCT = 50;
const SERVER_TAU_MS = 4000;
const SAT_PROTO = 'qhsat';
const satSpecs = new Map();
let satProtoOn = false;

function apiTileUrl(fmt) {
  const q = String(fmt).replace(/^\/?api\/gee\?/, '').replace(/^\?/, '');
  return geeApi(q);
}

/**
 * MapLibre WebGL cần CORS — không dùng URL GCS trần (Leaflet <img> thì được).
 * Ưu tiên /gcs/… cùng origin; ô chưa có trên bucket thì fallbackFormat getSatTile, giống geeTiles.js.
 */
export function satTileSpec(tile) {
  let primary = '';
  const gcs = tile?.urlFormat;
  if (typeof gcs === 'string' && gcs.startsWith(GCS_PREFIX)) {
    primary = gcsUrl(gcs.slice(GCS_PREFIX.length));
  } else if (typeof gcs === 'string' && gcs.includes('action=getSatTile')) {
    primary = apiTileUrl(gcs);
  } else if (typeof gcs === 'string' && gcs) {
    primary = gcs;
  }
  let fallback = '';
  const fb = tile?.fallbackFormat;
  if (typeof fb === 'string' && fb.includes('action=getSatTile')) fallback = apiTileUrl(fb);
  if (!primary && fallback) {
    primary = fallback;
    fallback = '';
  }
  if (fallback && fallback === primary) fallback = '';
  if (!primary) throw new Error('máy chủ chưa hỗ trợ lớp này');
  return { primary, fallback };
}

function fillTpl(tpl, z, x, y) {
  return String(tpl).replaceAll('{z}', String(z)).replaceAll('{x}', String(x)).replaceAll('{y}', String(y));
}

async function loadSatProtocolTile(params, abortController) {
  const u = new URL(params.url);
  const spec = satSpecs.get(u.hostname);
  const [, z, x, y] = u.pathname.split('/');
  if (!spec || !z) throw new Error('ô vệ tinh');
  const signal = abortController?.signal;
  try {
    const blob = await fetchGeeTile(fillTpl(spec.primary, z, x, y), { signal });
    return { data: await blob.arrayBuffer() };
  } catch (err) {
    if (!spec.fallback || err?.name === 'AbortError') throw err;
    const status = err?.status;
    if (status && status !== 404 && status !== 403 && status < 500) throw err;
    const blob = await fetchGeeTile(fillTpl(spec.fallback, z, x, y), { signal });
    return { data: await blob.arrayBuffer() };
  }
}

function installSatProtocol() {
  if (satProtoOn) return;
  const ml = typeof window !== 'undefined' ? window.maplibregl : null;
  if (!ml?.addProtocol) return;
  satProtoOn = true;
  ml.addProtocol(SAT_PROTO, loadSatProtocolTile);
}

function maplibreTileTemplate(tile, specKey) {
  const spec = satTileSpec(tile);
  installSatProtocol();
  if (!satProtoOn) return spec.fallback || spec.primary;
  const key = String(specKey || 'sat').replace(/[^\w.-]+/g, '-');
  satSpecs.set(key, spec);
  return `${SAT_PROTO}://${key}/{z}/{x}/{y}`;
}

export function seasonYears(first, startMMDD, endMMDD) {
  const now = new Date();
  const y = now.getFullYear();
  const last = now >= new Date(`${y}-${startMMDD}T00:00:00`) ? y : y - 1;
  const lastDone = now >= new Date(`${y}-${endMMDD}T00:00:00`) ? y : y - 1;
  const years = [];
  for (let i = last; i >= first; i--) years.push(i);
  return { years, partial: last > lastDone ? last : null, def: Math.max(first, lastDone) };
}

const sarSeasons = () => seasonYears(2016, '09-15', '12-15');
const lstSeasons = () => seasonYears(2014, '04-01', '09-01');
function ndviSeasons() {
  const y = new Date().getFullYear();
  const years = [];
  for (let i = y; i >= 2017; i--) years.push(i);
  return { years, partial: y, def: y - 1 };
}

const LAYER_IDS = {
  sar: 'env-sarflood-raster',
  lst: 'env-lst-raster',
  ndvi: 'env-ndvi-raster',
  dev: 'base-newdev-raster',
  forest: 'env-forest-raster'
};

const LAYERS = {
  sar: {
    label: 'ngập thực tế (Sentinel-1)',
    ids: { chk: 'chk_sarflood', box: 'sarFloodBox', opBox: 'sarFloodOpBox', opacity: 'sarFloodOpacity', year: 'sarFloodYear', legend: 'sarFloodLegend', stats: 'sarFloodStats' },
    maxNativeZoom: 15,
    seasons: sarSeasons,
    extra: [['all', 'Số mùa lũ bị ngập (mọi năm)']],
    tileQuery: (y) => `action=getSatMeta&layer=sar&year=${encodeURIComponent(y)}`,
    statsQuery: (y) => (y === 'all' ? null : `action=getSarFloodStats&year=${y}&dem=fabdem`),
    renderLegend: sarLegend,
    renderStats: sarStats
  },
  lst: {
    label: 'nhiệt độ bề mặt (Landsat)',
    ids: { chk: 'chk_lst', box: 'lstBox', opBox: 'lstOpBox', opacity: 'lstOpacity', year: 'lstYear', legend: 'lstLegend', stats: 'lstStats' },
    maxNativeZoom: 14,
    seasons: lstSeasons,
    tileQuery: (y) => `action=getSatMeta&layer=lst&year=${encodeURIComponent(y)}`,
    statsQuery: (y) => `action=getLstStats&year=${y}`,
    renderLegend: lstLegend,
    renderStats: lstStats
  },
  ndvi: {
    label: 'NDVI (Sentinel-2)',
    ids: { chk: 'chk_ndvi', box: 'ndviBox', opBox: 'ndviOpBox', opacity: 'ndviOpacity', year: 'ndviYear', compare: 'ndviCompare', legend: 'ndviLegend', stats: 'ndviStats' },
    yearKey: ndviYearKey,
    maxNativeZoom: 15,
    seasons: ndviSeasons,
    tileQuery: (y) => ndviQuery('getSatMeta', y).replace('action=getSatMeta', 'action=getSatMeta&layer=ndvi'),
    statsQuery: (y) => ndviQuery('getNdviStats', y),
    renderLegend: ndviLegend,
    renderStats: ndviStats
  },
  dev: {
    label: 'đất xây dựng (vệ tinh)',
    ids: { chk: 'chk_newdev', box: 'newDevBox', opBox: 'newDevOpBox', opacity: 'newDevOpacity', year: 'newDevYear', legend: 'newDevLegend', stats: 'newDevStats' },
    minZoom: DEV_MIN_ZOOM,
    maxNativeZoom: 15,
    seasons: devFromYears,
    tileQuery: (y) => `action=getSatMeta&layer=dev&from=${encodeURIComponent(y)}`,
    statsQuery: (y) => `action=getNewDevStats&from=${y}`,
    loadStats: loadNewDevStats,
    renderLegend: devLegend,
    renderStats: devStats
  },
  forest: {
    label: 'rừng, phủ thực vật',
    ids: { chk: 'chk_forest', box: 'forestBox', opBox: 'forestOpBox', opacity: 'forestOpacity', year: 'forestYear', legend: 'forestLegend', stats: 'forestStats' },
    maxNativeZoom: 14,
    seasons: () => ({ years: ['cover', 'loss'], partial: null, def: 'cover' }),
    yearText: (y) => (y === 'loss' ? 'Mất rừng 2001–2025 (Hansen)' : 'Phủ thực vật 2021 (WorldCover)'),
    tileQuery: (y) => `action=getSatMeta&layer=forest&mode=${encodeURIComponent(y)}`,
    statsQuery: (y) => `action=getForestStats&mode=${y}`,
    renderLegend: forestLegend,
    renderStats: forestStats
  }
};

let mapRef = null;
let wired = false;
const runtime = {};

function beforeLabels(map) {
  return map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
}

async function getJson(query) {
  const r = await fetch(geeApi(query));
  const d = await r.json().catch(() => null);
  if (!r.ok || !d || d.error) throw new Error((d && d.message) || `HTTP ${r.status}`);
  return d;
}

function cached(store, key, load) {
  if (!store.has(key)) store.set(key, load().catch((err) => { store.delete(key); throw err; }));
  return store.get(key);
}

function rampHtml(palette, ticks, title) {
  return `<div class="sat-legend-title">${title}</div>
    <div class="sat-legend-bar" style="background:linear-gradient(90deg, ${palette.join(', ')})"></div>
    <div class="sat-legend-ticks">${ticks.map((t) => `<span>${t}</span>`).join('')}</div>`;
}

function sarLegend(legend, year) {
  if (legend.palette) {
    const ticks = [];
    for (let i = legend.min; i <= legend.max; i++) ticks.push(i === legend.max ? `≥ ${i}` : i);
    return rampHtml(legend.palette, ticks, 'Số mùa lũ bị ngập');
  }
  return `<span class="sat-swatch" style="background:${legend.color}"></span>Bị ngập ít nhất 1 lần chụp, 15/9–15/12/${year}`;
}

function ndviYearKey() {
  const y = $('ndviYear')?.value || '';
  const c = $('ndviCompare')?.value || '';
  return c ? `${y}:${c}` : y;
}

function ndviQuery(action, key) {
  const [year, compare] = String(key).split(':');
  return `action=${action}&year=${encodeURIComponent(year || '')}${compare ? `&compare=${encodeURIComponent(compare)}` : ''}`;
}

function ndviLegend(legend) {
  if (legend.diff) return rampHtml(legend.palette, [legend.min, 0, `+${legend.max}`], `NDVI ${legend.year} trừ ${legend.compare}`);
  return rampHtml(legend.palette, [legend.min, 0.35, legend.max], 'NDVI trung vị cả năm (Sentinel-2)');
}

function ndviStats(d) {
  const hot = d.wards.slice().sort((a, b) => b.mean - a.mean);
  const chip = (w) => `<span>${escapeHtml(w.name)} <b>${fmtNum(w.mean)}</b></span>`;
  const title = d.compare ? `NDVI trung bình ${d.year} − ${d.compare}` : `NDVI trung bình ${d.year}`;
  const high = d.compare ? 'Tăng nhiều nhất' : 'Cao nhất';
  const low = d.compare ? 'Giảm nhiều nhất' : 'Thấp nhất';
  return `<div class="flood-kpi"><span>${title}</span><b>${d.city == null ? '—' : fmtNum(d.city)}</b></div>
    <div class="flood-sub">${high}</div><div class="flood-wards sat-hot">${hot.slice(0, 5).map(chip).join('')}</div>
    <div class="flood-sub">${low}</div><div class="flood-wards sat-cool">${hot.slice(-3).reverse().map(chip).join('')}</div>
    <div class="flood-muted">Trung vị ảnh Sentinel-2 đã bỏ mây, lưới thống kê 100 m. Nước và đất trống thường thấp hơn cây.</div>`;
}

function forestLegend(legend) {
  if (legend.mode === 'loss' || legend.palette) {
    return rampHtml(legend.palette, [legend.from, Math.round((legend.from + legend.to) / 2), legend.to], legend.title);
  }
  const rows = (legend.classes || []).map((c) => `<span><i class="sat-swatch" style="background:${c.color}"></i>${escapeHtml(c.name)}</span>`).join('');
  return `<div class="sat-legend-title">${escapeHtml(legend.title || 'Phủ thực vật')}</div><div class="flood-wards">${rows}</div>`;
}

function forestStats(d) {
  if (!d || !Array.isArray(d.wards)) return '<div class="flood-muted">Máy chủ chưa trả thống kê rừng.</div>';
  if (d.mode === 'loss') {
    const hot = d.wards.slice().sort((a, b) => b.lossHa - a.lossHa).slice(0, 8);
    const chip = (w) => `<span>${escapeHtml(w.name)} <b>${fmtNum(w.lossHa)}</b></span>`;
    return `<div class="flood-kpi"><span>Tán cây năm 2000</span><b>≈ ${fmtNum(d.city.coverHa)} ha</b></div>
      <div class="flood-kpi"><span>Mất rừng 2001–2025</span><b>≈ ${fmtNum(d.city.lossHa)} ha</b></div>
      <div class="flood-sub">Phường, xã mất nhiều nhất (ha)</div><div class="flood-wards">${hot.map(chip).join('')}</div>
      <div class="flood-muted">${escapeHtml(d.source)}. Ước tính vệ tinh, không phải ranh 3 loại rừng. Chưa đối chiếu từng lô đồ án.</div>`;
  }
  const keys = d.classes || [];
  const rows = keys.map((c) => `<span>${escapeHtml(c.name)} <b>${fmtNum(d.city[c.key])}</b></span>`).join('');
  const top = d.wards.slice().sort((a, b) => (b.tree || 0) - (a.tree || 0)).slice(0, 6)
    .map((w) => `<span>${escapeHtml(w.name)} <b>${fmtNum(w.tree)}</b></span>`).join('');
  return `<div class="flood-kpi"><span>Cây che phủ toàn thành phố</span><b>≈ ${fmtNum(d.city.tree)} ha</b></div>
    <div class="flood-sub">Toàn thành phố (ha)</div><div class="flood-wards">${rows}</div>
    <div class="flood-sub">Phường, xã nhiều cây che phủ nhất (ha)</div><div class="flood-wards">${top}</div>
    <div class="flood-muted">${escapeHtml(d.source)}. Ước tính vệ tinh, không phải ranh 3 loại rừng. Chưa đối chiếu từng lô đồ án.</div>`;
}

function lstLegend(legend) {
  const mid = Math.round((legend.min + legend.max) / 2);
  return rampHtml(legend.palette, [`≤ ${legend.min}`, mid, `≥ ${legend.max} °C`], 'Nhiệt độ bề mặt trung vị tháng 4–8 (°C)');
}

function sarStats(d, rt) {
  const byId = new Map(state.rawDataList.map((it) => [it.id, it]));
  const list = d.ids.map((id) => byId.get(id)).filter(Boolean);
  rt.shown = list;
  const pct = d.popAll ? ` (${fmtNum(Math.round(d.pop / d.popAll * 1000) / 10)}%)` : '';
  const wards = d.wards.slice(0, 5).map((w) => `<span>${escapeHtml(w.name)} <b>${fmtNum(Math.round(w.pop / 10) * 10)}</b></span>`).join('');
  const rows = list.slice(0, MAX_LIST).map((it, i) => {
    const color = BUFFER_COLORS[layerType(it)] || '#94a3b8';
    return `<button type="button" class="flood-row" data-i="${i}" title="Phóng tới công trình"><i style="background:${color}"></i><span>${escapeHtml(it.name || 'Công trình')}</span></button>`;
  }).join('');
  return `<div class="flood-kpi"><span>Diện tích ngập</span><b>≈ ${fmtNum(Math.round(d.area / 1e5) / 10)} km²</b></div>
    <div class="flood-kpi"><span>Dân cư trong vùng ngập</span><b>≈ ${fmtNum(Math.round(d.pop / 10) * 10)} người${pct}</b></div>
    ${wards ? `<div class="flood-sub">Phường/xã ảnh hưởng nhiều nhất</div><div class="flood-wards">${wards}</div>` : ''}
    <div class="flood-sub">Công trình hiện trạng trong vùng ngập <b class="sat-count">${list.length}</b></div>
    ${rows ? `<div class="flood-list">${rows}</div>` : '<div class="flood-muted">Không có công trình đã duyệt nằm trong vùng ngập.</div>'}
    ${list.length > MAX_LIST ? `<div class="flood-muted">... và ${list.length - MAX_LIST} công trình khác</div>` : ''}
    <div class="flood-muted">Radar khó thấy ngập giữa nhà cửa dày đặc, số liệu khu đô thị là cận dưới.</div>`;
}

function lstStats(d) {
  const hot = d.wards.slice().sort((a, b) => b.mean - a.mean);
  const chip = (w) => `<span>${escapeHtml(w.name)} <b>${fmtNum(w.mean)}°</b></span>`;
  return `<div class="flood-kpi"><span>Trung bình toàn thành phố</span><b>${d.city == null ? '—' : `${fmtNum(d.city)} °C`}</b></div>
    <div class="flood-sub">Nóng nhất</div><div class="flood-wards sat-hot">${hot.slice(0, 5).map(chip).join('')}</div>
    <div class="flood-sub">Mát nhất</div><div class="flood-wards sat-cool">${hot.slice(-3).reverse().map(chip).join('')}</div>
    <div class="flood-muted">Nhiệt độ mặt đất lúc vệ tinh bay qua (~10 giờ sáng), không phải nhiệt độ không khí.</div>`;
}

function opacityOf(cfg) {
  const el = $(cfg.ids.opacity);
  return el ? Number(el.value) / 100 : 0.7;
}

function srcId(key) {
  return `env-sat-${key}`;
}

function ensureRaster(map, key, url, cfg) {
  const sid = srcId(key);
  const lid = LAYER_IDS[key];
  const minZ = cfg.minZoom || 0;
  const maxZ = cfg.maxNativeZoom || 15;
  const before = beforeLabels(map);
  if (!map.getSource(sid)) {
    map.addSource(sid, {
      type: 'raster',
      tiles: [url],
      tileSize: 256,
      bounds: HUE_BOUNDS,
      minzoom: minZ,
      maxzoom: 22
    });
  } else {
    const src = map.getSource(sid);
    if (src && typeof src.setTiles === 'function' && src.tiles?.[0] !== url) {
      src.setTiles([url]);
    }
  }
  if (!map.getLayer(lid)) {
    map.addLayer({
      id: lid,
      type: 'raster',
      source: sid,
      minzoom: minZ,
      maxzoom: 22,
      paint: { 'raster-opacity': opacityOf(cfg), 'raster-fade-duration': 0 },
      layout: { visibility: 'none' }
    }, before);
  } else {
    try {
      map.setPaintProperty(lid, 'raster-opacity', opacityOf(cfg));
    } catch { /* */ }
  }
}

function setLayerVis(map, key, vis) {
  const lid = LAYER_IDS[key];
  if (!map.getLayer(lid)) return;
  try {
    map.setLayoutProperty(lid, 'visibility', vis ? 'visible' : 'none');
  } catch { /* */ }
}

function flyToItem(it) {
  if (!it || !mapRef) return;
  const lat = Number(it.lat);
  const lng = Number(it.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const z = Math.max(mapRef.getZoom(), 17);
  mapRef.easeTo({ center: [lng, lat], zoom: z, duration: 500 });
}

async function show(key) {
  const cfg = LAYERS[key];
  const rt = runtime[key];
  const seq = ++rt.seq;
  const year = rt.year;
  const statsEl = $(cfg.ids.stats);
  const legendEl = $(cfg.ids.legend);
  if (statsEl) statsEl.innerHTML = '<div class="flood-muted">Đang tính trên Google Earth Engine...</div>';
  rt.task?.cancel();
  const task = rt.task = startTaskProgress(`Đang tính ${cfg.label} (GEE)`);
  task.creep(SERVER_PCT, SERVER_TAU_MS);
  try {
    const tile = await cached(rt.tiles, year, () => getJson(cfg.tileQuery(year)).then((d) => {
      if (!d.urlFormat && !d.fallbackFormat) throw new Error('máy chủ chưa hỗ trợ lớp này');
      return d;
    }));
    if (seq !== rt.seq || !rt.visible) { task.cancel(); return; }
    task.done();
    const tpl = maplibreTileTemplate(tile, `${key}-${year}`);
    rt.url = tpl;
    if (mapRef) ensureRaster(mapRef, key, tpl, cfg);
    setLayerVis(mapRef, key, true);
    rt.legend = tile.legend;
    if (legendEl) legendEl.innerHTML = cfg.renderLegend(tile.legend, year);
  } catch (err) {
    if (seq === rt.seq) {
      task.fail(`Không tải được ${cfg.label}`);
      if (statsEl) statsEl.innerHTML = `<div class="flood-muted">Không tải được ảnh vệ tinh: ${escapeHtml(err.message)}</div>`;
    } else {
      task.cancel();
    }
    return;
  }
  let q = cfg.statsQuery(year);
  if (!q) {
    if (statsEl) statsEl.innerHTML = '<div class="flood-muted">Màu càng đậm = càng nhiều mùa lũ bị ngập. Chọn 1 năm để xem số liệu theo phường.</div>';
    return;
  }
  const popStats = key === 'sar' || key === 'dev';
  if (popStats) q += `&pop=${encodeURIComponent(popQuery())}`;
  if (statsEl) statsEl.innerHTML = '<div class="flood-muted">Đang thống kê theo phường/xã (có thể mất 10–30 giây lần đầu)...</div>';
  try {
    const statsKey = popStats ? `${year}|${popQuery()}` : year;
    const d = await cached(rt.stats, statsKey, () => (cfg.loadStats ? cfg.loadStats(year) : getJson(q)));
    if (d && d.rawDataList && !d.wards && !d.city) throw new Error('máy chủ chưa hỗ trợ thống kê này');
    if (seq !== rt.seq || !rt.visible || !statsEl) return;
    statsEl.innerHTML = cfg.renderStats(d, rt);
  } catch (err) {
    if (seq === rt.seq && statsEl) statsEl.innerHTML = `<div class="flood-muted">Chưa thống kê được: ${escapeHtml(err.message)}</div>`;
  }
}

function setVisible(key, on) {
  const cfg = LAYERS[key];
  const rt = runtime[key];
  rt.visible = !!on;
  [cfg.ids.box, cfg.ids.opBox].forEach((id) => {
    const el = $(id);
    if (el) el.style.display = rt.visible ? '' : 'none';
  });
  if (rt.visible) {
    show(key);
  } else {
    rt.seq += 1;
    rt.task?.cancel();
    rt.task = null;
    if (mapRef) setLayerVis(mapRef, key, false);
    rt.url = null;
  }
}

function fillYears(cfg, rt) {
  const sel = $(cfg.ids.year);
  const { years, partial, def } = cfg.seasons();
  rt.year = String(def);
  if (!sel) return;
  const text = (y) => (cfg.yearText ? cfg.yearText(y) : `${y}${y === partial ? ' (đang cập nhật)' : ''}`);
  sel.innerHTML = years.map((y) => `<option value="${y}"${String(y) === rt.year ? ' selected' : ''}>${text(y)}</option>`).join('')
    + (cfg.extra || []).map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
}

function wireLayer(key, cfg) {
  const rt = runtime[key];
  const chk = $(cfg.ids.chk);
  if (chk && !chk.dataset.mlSat) {
    chk.dataset.mlSat = '1';
    chk.addEventListener('change', (e) => setVisible(key, e.target.checked));
    if (chk.checked) setVisible(key, true);
  }
  fillYears(cfg, rt);
  $(cfg.ids.year)?.addEventListener('change', () => {
    rt.year = cfg.yearKey ? cfg.yearKey() : $(cfg.ids.year).value;
    if (rt.visible) show(key);
  });
  if (cfg.ids.compare) {
    const cmp = $(cfg.ids.compare);
    if (cmp && !cmp.dataset.mlSat) {
      cmp.dataset.mlSat = '1';
      const { years } = cfg.seasons();
      cmp.innerHTML = '<option value="">Không so sánh</option>' + years.map((y) => `<option value="${y}">so với ${y}</option>`).join('');
      cmp.addEventListener('change', () => {
        rt.year = cfg.yearKey();
        if (rt.visible) show(key);
      });
    }
  }
  $(cfg.ids.opacity)?.addEventListener('input', () => {
    const o = opacityOf(cfg);
    const lid = LAYER_IDS[key];
    if (mapRef?.getLayer(lid)) {
      try { mapRef.setPaintProperty(lid, 'raster-opacity', o); } catch { /* */ }
    }
  });
  $(cfg.ids.stats)?.addEventListener('click', (e) => {
    const row = e.target.closest('.flood-row');
    const it = row && rt.shown?.[Number(row.dataset.i)];
    if (it) flyToItem(it);
  });
}

export function satRasterGlLayerIds() {
  return Object.values(LAYER_IDS);
}

export function initSatRasterGl(map) {
  if (!map) return;
  mapRef = map;
  installSatProtocol();
  if (!wired) {
    wired = true;
    Object.entries(LAYERS).forEach(([key, cfg]) => {
      runtime[key] = {
        visible: false, year: null, url: null, task: null,
        tiles: new Map(), stats: new Map(), legend: null, seq: 0, shown: []
      };
      wireLayer(key, cfg);
    });
  }
  window.__maplibreSatRaster = { layerIds: satRasterGlLayerIds };
}