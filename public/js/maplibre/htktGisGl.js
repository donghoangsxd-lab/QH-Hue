/**
 * Catalog HTKT (Giao thông / cấp nước / …) trên MapLibre — parity Leaflet showFile.
 * Nguồn GCS hoặc data/chuyen-nganh qua /gcs/… hoặc /data/….
 * GT25 cầu/đầu mối/thủy vẫn do gt25GisGl xử lý trước.
 * Click/popup/highlight: parity qhcRoadsGl / gt25GisGl — QHC · QHPK · QHCT chung một kênh.
 */
import { withAssetVersion } from '../gbaVersion.js';
import { toFeatureCollection } from '../geoDoc.js';
import { gcsObjectPath, geomKind } from '../htktModel.js';
import { escapeHtml } from '../utils.js';
import { ANCHOR } from './style.js';
import { isMapClickLocked } from './sketchSession.js';

/** Bán kính hit-test (px) quanh điểm click — nét tim/hè mỏng vẫn bắt được. */
export const HTKT_HIT_PAD_PX = 8;

const FOCUS_SRC = 'htkt-gis-focus';
const FOCUS_GLOW = 'htkt-gis-focus-glow';
const FOCUS_STROKE = 'htkt-gis-focus-stroke';
const FOCUS_FILL = 'htkt-gis-focus-fill';
const FOCUS_CIRCLE = 'htkt-gis-focus-circle';

const SECTOR_COLOR = {
  'khong-gian': '#f59e0b',
  'giao-thong': '#0284c7',
  'cap-nuoc': '#38bdf8',
  'cap-dien': '#dc2626',
  'san-nen-thoat-mua': '#a16207',
  'thoat-nuoc-thai': '#7c2d12',
  'chat-thai-ran-nghia-trang': '#57534e',
  'thong-tin-lien-lac': '#7c3aed',
  'tong-hop-duong-ong': '#0f766e'
};

const NHOM_COLOR = {
  'duong-sat': '#b45309',
  'duong-thuy': '#0f766e',
  'mat-cat': '#64748b',
  'nang-luong': '#ea580c'
};

/** TT 16/2025/TT-BXD — HTKT giao thông (Màu 1 tim / 7 lòng·bó vỉa / 5 hè). */
const TT16_GT_LINE = {
  'tim-duong': { color: '#ff0000', weight: 2.2, dash: [12, 5, 2, 5], fillOp: 0 },
  'long-duong': { color: '#1a1a1a', weight: 1.8, dash: null, fill: '#4a4a4a', fillOp: 0.32 },
  // Hè đường (Màu 5): nét xanh mỏng hơn lòng/bó vỉa để không át tim đường.
  'he-duong': { color: '#0000ff', weight: 1.15, dash: null, fill: '#2563eb', fillOp: 0.18 },
  'mat-cat': { color: '#64748b', weight: 1.5, dash: null, fillOp: 0 }
};

const cache = new Map();
const live = new Map();
let mapRef = null;
let popup = null;
let selectFid = null;
let wired = false;

export function assetHrefForHtkt(file) {
  const raw = String(file || '');
  const path = gcsObjectPath(raw);
  if (path) return `/gcs/${path}`;
  if (/^projects\//.test(raw)) return `/gcs/${raw}`;
  if (/^data\//.test(raw)) return `/${raw}`;
  return raw;
}

/**
 * Id nguồn MapLibre ổn định theo lớp.
 * Catalog QHPK dùng URL GCS làm layer.id — phần đầu giống nhau; chỉ cắt đầu
 * (slice 80) làm mọi lớp giao thông một đồ án chung một source → lớp tải sau
 * (Mặt đường / Bó vỉa) ghi đè Tim đường (~vài giây rồi mất).
 */
export function htktGisSourceId(layerId) {
  const sanitized = String(layerId || '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!sanitized) return 'htkt-gis-x';
  if (sanitized.length <= 96) return `htkt-gis-${sanitized}`;
  // Giữ đầu + đuôi (tên file .geojson) để URL GCS dài vẫn khác nhau.
  return `htkt-gis-${sanitized.slice(0, 40)}--${sanitized.slice(-48)}`;
}

export function foldGtLabel(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
}

/**
 * Vai trò nét GT theo lớp + thuộc tính — khớp chuyenNganh.gtRoadRole.
 * Bó vỉa / lòng / mặt đường = Màu 7 (xám đen); hè / vỉa hè / lề = Màu 5 (xanh).
 * Không gộp «bó vỉa» vào hè — trước đây layer «Bó vỉa» bị sơn xanh dày.
 */
export function gtRoadRole(layer, props = {}) {
  if (!layer || layer.sector !== 'giao-thong') return '';
  if (props.nhom === 'mat-cat') return 'mat-cat';
  const layerKey = foldGtLabel(`${layer.name || ''} ${layer.file || ''}`);
  const propKey = foldGtLabel([
    props.loaimatduong, props.loaidoituong, props.ghichu, props.thanhphanduong, props.loai
  ].filter(Boolean).join(' '));
  if (/mat[-_ ]?cat/.test(layerKey)) return 'mat-cat';
  if (/mang[-_ ]?luoi[-_ ]?giao[-_ ]?thong|tim[-_ ]?duong/.test(layerKey)) return 'tim-duong';
  // Bó vỉa trước hè: tránh «bo via» trong thuộc tính bị nuốt sang he-duong.
  if (/bo[-_ ]?via/.test(layerKey) || /bo[-_ ]?via/.test(propKey)) return 'long-duong';
  if (/long[-_ ]?duong/.test(propKey)) return 'long-duong';
  if (/le[-_ ]?duong|he[-_ ]?duong|via[-_ ]?he|le duong/.test(propKey)) return 'he-duong';
  if (/dai[-_ ]?phan[-_ ]?cach|bung[-_ ]?binh/.test(propKey)) return 'long-duong';
  if (/he[-_ ]?duong|via[-_ ]?he/.test(layerKey)) return 'he-duong';
  if (/mat[-_ ]?duong|long[-_ ]?duong/.test(layerKey)) return 'long-duong';
  return '';
}

export function featurePaint(layer, props = {}) {
  const role = gtRoadRole(layer, props);
  if (role && TT16_GT_LINE[role]) {
    const base = TT16_GT_LINE[role];
    return {
      color: base.color,
      weight: base.weight,
      dash: base.dash,
      fill: base.fill || base.color,
      fillOp: base.fillOp ?? 0
    };
  }
  const color = NHOM_COLOR[props.nhom] || SECTOR_COLOR[layer?.sector] || '#94a3b8';
  return {
    color,
    weight: props.nhom === 'mat-cat' ? 1.5 : 2.6,
    dash: layer?.kind === 'quy-hoach' ? [8, 6] : null,
    fill: color,
    fillOp: 0.18
  };
}

function emptyFc() {
  return { type: 'FeatureCollection', features: [] };
}

function loadFile(file) {
  if (!fileCacheHas(file)) {
    const href = withAssetVersion(assetHrefForHtkt(file));
    cache.set(file, fetch(href).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json().then(toFeatureCollection);
    }).catch((err) => {
      cache.delete(file);
      throw err;
    }));
  }
  return cache.get(file);
}

function fileCacheHas(file) {
  return cache.has(file);
}

function enrich(fc, layer) {
  const dashQh = layer?.kind === 'quy-hoach';
  const feats = (fc?.features || []).map((f, i) => {
    const props = f.properties || {};
    const paint = featurePaint(layer, props);
    const g = f.geometry?.type || '';
    return {
      ...f,
      properties: {
        ...props,
        _fid: `${layer.id}:${props.madoituong || props.objectid || i}`,
        _color: paint.color,
        _fill: paint.fill,
        _fillOp: paint.fillOp,
        _w: paint.weight,
        _dash: paint.dash ? paint.dash.join(' ') : '',
        _line: /Line/i.test(g) ? 1 : 0,
        _poly: /Polygon/i.test(g) ? 1 : 0,
        _pt: /Point/i.test(g) ? 1 : 0,
        _qh: dashQh ? 1 : 0
      }
    };
  });
  return { type: 'FeatureCollection', features: feats };
}

/** Id lớp stack theo source — export cho test parity QHC/QHPK/QHCT. */
export function htktGisLayerIds(srcId) {
  return {
    fill: `${srcId}-fill`,
    line: `${srcId}-line`,
    lineDash: `${srcId}-line-dash`,
    circle: `${srcId}-circle`,
    // Hit vô hình rộng — queryRenderedFeatures bắt nét mỏng (tim đường ~2px).
    hit: `${srcId}-hit`
  };
}

function layerIds(srcId) {
  return htktGisLayerIds(srcId);
}

/** Lớp query khi click (ưu tiên hit → fill/line/circle). */
export function htktGisPickLayerIds(srcId) {
  const ids = htktGisLayerIds(srcId);
  return [ids.hit, ids.fill, ids.line, ids.lineDash, ids.circle];
}

/** Hộp hit-test quanh điểm (MapLibre queryRenderedFeatures). */
export function htktHitPadBox(point, pad = HTKT_HIT_PAD_PX) {
  const x = Number(point?.x);
  const y = Number(point?.y);
  const p = Math.max(0, Number(pad) || 0);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return [[0, 0], [0, 0]];
  }
  return [[x - p, y - p], [x + p, y + p]];
}

/**
 * Cấp quy hoạch từ layer catalog — dùng để assert parity click QHC/QHPK/QHCT.
 * @returns {'qhc'|'qhpk'|'qhct'|'other'}
 */
export function htktPlanLevel(layer) {
  const blob = foldGtLabel([
    layer?.level, layer?.scheme, layer?.id, layer?.file, layer?.name
  ].filter(Boolean).join(' '));
  if (/\bqhct\b|chi[-_ ]?tiet/.test(blob)) return 'qhct';
  if (/\bqhpk\b|phan[-_ ]?khu/.test(blob)) return 'qhpk';
  if (/\bqhc\b|chung|1[-_ /]?25|1[-_ /]?10/.test(blob)) return 'qhc';
  return 'other';
}

/** Chọn feature có _fid trong kết quả query (bỏ hit rỗng). */
export function pickHtktRenderedFeature(feats) {
  if (!Array.isArray(feats) || !feats.length) return null;
  return feats.find((f) => f?.properties?._fid) || null;
}

export function htktFeatureTitle(props, layer) {
  const p = props || {};
  return p.tencongtrinh || p.tendoituong || p.tenduong || p.ten || p.name
    || layer?.name || 'Đối tượng HTKT';
}

/** HTML popup — parity Leaflet chuyenNganh.popupHtml (rút gọn, không cap-nuoc đặc thù). */
export function htktPopupHtml(layer, props) {
  const p = props || {};
  const title = htktFeatureTitle(p, layer);
  let html = `<div class="qhc-pop"><div class="qhc-pop-head"><b>${escapeHtml(String(title))}</b></div>`;
  html += '<table class="qhc-pop-table">';
  const row = (k, v) => (v != null && v !== ''
    ? `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(String(v))}</td></tr>`
    : '');
  html += row('Loại', p.loai || p.loaidoituong || p.loaimatduong || p.thanhphanduong);
  html += row('Cấp đường', p.capDuong || p.caphangduongbo || p.cap);
  html += row('Lộ giới', p.loGioi || p.logioi);
  html += row('Mặt cắt', p.matCat || p.matcat);
  html += row('Ghi chú', p.ghichu || p.Note || p.note);
  html += '</table>';
  if (layer?.name) {
    html += `<div class="qhc-pop-src">${escapeHtml(layer.name)}</div>`;
  }
  html += '</div>';
  return html;
}

/** Id lớp hit mạng đường QHC — click HTKT nhường nếu trùng điểm. */
export function qhcRoadPriorityHitIds() {
  return [
    'qhc-roads-25-hit', 'qhc-roads-25-stroke',
    'qhc-roads-10-hit', 'qhc-roads-10-stroke'
  ];
}

/** Gom mọi lớp pick đang live (mọi cấp QHC/QHPK/QHCT). */
export function collectHtktPickLayerIds(liveEntries) {
  const out = [];
  for (const entry of liveEntries || []) {
    const srcId = entry?.srcId || (entry?.id ? htktGisSourceId(entry.id) : '');
    if (!srcId) continue;
    for (const id of htktGisPickLayerIds(srcId)) out.push(id);
  }
  return out;
}

function ensureLayerStack(map, srcId) {
  if (!map.getSource(srcId)) {
    map.addSource(srcId, { type: 'geojson', data: emptyFc() });
  }
  const ids = layerIds(srcId);
  const before = map.getLayer(ANCHOR.labels)
    ? ANCHOR.labels
    : (map.getLayer(ANCHOR.admin) ? ANCHOR.admin : undefined);
  const add = (def) => {
    if (map.getLayer(def.id)) return;
    try { map.addLayer(def, before); }
    catch {
      try { map.addLayer(def); } catch (err) {
        console.warn('[htktGisGl] addLayer', def.id, err?.message || err);
      }
    }
  };
  add({
    id: ids.fill,
    type: 'fill',
    source: srcId,
    filter: ['==', ['get', '_poly'], 1],
    layout: { visibility: 'none' },
    paint: {
      'fill-color': ['coalesce', ['get', '_fill'], '#94a3b8'],
      'fill-opacity': ['coalesce', ['get', '_fillOp'], 0.18]
    }
  });
  add({
    id: ids.line,
    type: 'line',
    source: srcId,
    filter: [
      'all',
      ['any', ['==', ['get', '_line'], 1], ['==', ['get', '_poly'], 1]],
      ['==', ['get', '_dash'], '']
    ],
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': ['coalesce', ['get', '_color'], '#94a3b8'],
      'line-width': ['coalesce', ['get', '_w'], 2.2],
      'line-opacity': 0.95
    }
  });
  add({
    id: ids.lineDash,
    type: 'line',
    source: srcId,
    filter: [
      'all',
      ['any', ['==', ['get', '_line'], 1], ['==', ['get', '_poly'], 1]],
      ['!=', ['get', '_dash'], '']
    ],
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': ['coalesce', ['get', '_color'], '#94a3b8'],
      'line-width': ['coalesce', ['get', '_w'], 2.2],
      'line-opacity': 0.95,
      'line-dasharray': [2, 1.5]
    }
  });
  add({
    id: ids.circle,
    type: 'circle',
    source: srcId,
    filter: ['==', ['get', '_pt'], 1],
    layout: { visibility: 'none' },
    paint: {
      'circle-radius': 5,
      'circle-color': ['coalesce', ['get', '_color'], '#0284c7'],
      'circle-stroke-width': 1.2,
      'circle-stroke-color': '#f8fafc',
      'circle-opacity': 0.95
    }
  });
  // Hit vô hình (opacity 0) — rộng hơn nét vẽ để click tim/hè mỏng.
  add({
    id: ids.hit,
    type: 'line',
    source: srcId,
    filter: ['any', ['==', ['get', '_line'], 1], ['==', ['get', '_poly'], 1]],
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': '#000',
      'line-width': 14,
      'line-opacity': 0
    }
  });
  return ids;
}

function ensureFocusStack(map) {
  if (!map.getSource(FOCUS_SRC)) {
    map.addSource(FOCUS_SRC, { type: 'geojson', data: emptyFc() });
  }
  const before = map.getLayer(ANCHOR.labels)
    ? ANCHOR.labels
    : (map.getLayer(ANCHOR.admin) ? ANCHOR.admin : undefined);
  const add = (def) => {
    if (map.getLayer(def.id)) return;
    try { map.addLayer(def, before); }
    catch {
      try { map.addLayer(def); } catch { /* */ }
    }
  };
  add({
    id: FOCUS_FILL,
    type: 'fill',
    source: FOCUS_SRC,
    filter: ['==', ['get', '_poly'], 1],
    layout: { visibility: 'none' },
    paint: {
      'fill-color': '#fbbf24',
      'fill-opacity': 0.28
    }
  });
  add({
    id: FOCUS_GLOW,
    type: 'line',
    source: FOCUS_SRC,
    filter: ['any', ['==', ['get', '_line'], 1], ['==', ['get', '_poly'], 1]],
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': '#f8fafc',
      'line-width': 10,
      'line-opacity': 0.45,
      'line-blur': 1.1
    }
  });
  add({
    id: FOCUS_STROKE,
    type: 'line',
    source: FOCUS_SRC,
    filter: ['any', ['==', ['get', '_line'], 1], ['==', ['get', '_poly'], 1]],
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': '#f59e0b',
      'line-width': 3.2,
      'line-opacity': 0.95
    }
  });
  add({
    id: FOCUS_CIRCLE,
    type: 'circle',
    source: FOCUS_SRC,
    filter: ['==', ['get', '_pt'], 1],
    layout: { visibility: 'none' },
    paint: {
      'circle-radius': 8,
      'circle-color': '#f59e0b',
      'circle-stroke-width': 2,
      'circle-stroke-color': '#fff',
      'circle-opacity': 0.95
    }
  });
}

function setFocusVisible(map, on) {
  const vis = on ? 'visible' : 'none';
  for (const id of [FOCUS_FILL, FOCUS_GLOW, FOCUS_STROKE, FOCUS_CIRCLE]) {
    if (!map.getLayer(id)) continue;
    try { map.setLayoutProperty(id, 'visibility', vis); } catch { /* */ }
  }
}

function clearPopup() {
  try { popup?.remove?.(); } catch { /* */ }
  popup = null;
}

function clearFocus(map = mapRef) {
  selectFid = null;
  if (!map) return;
  try { map.getSource(FOCUS_SRC)?.setData(emptyFc()); } catch { /* */ }
  setFocusVisible(map, false);
  clearPopup();
}

function setFocusFeature(map, feature) {
  if (!map || !feature) {
    clearFocus(map);
    return;
  }
  ensureFocusStack(map);
  selectFid = feature.properties?._fid || null;
  const g = feature.geometry?.type || '';
  const props = {
    ...(feature.properties || {}),
    _poly: /Polygon/i.test(g) ? 1 : 0,
    _line: /Line/i.test(g) ? 1 : 0,
    _pt: /Point/i.test(g) ? 1 : 0
  };
  try {
    map.getSource(FOCUS_SRC)?.setData({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: props, geometry: feature.geometry }]
    });
  } catch { /* */ }
  setFocusVisible(map, true);
  // Highlight trên cùng (dưới labels).
  const before = map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
  for (const id of [FOCUS_FILL, FOCUS_GLOW, FOCUS_STROKE, FOCUS_CIRCLE]) {
    if (!map.getLayer(id)) continue;
    try { map.moveLayer(id, before); } catch { /* */ }
  }
}

function openHtktPopup(map, layer, props, lngLat) {
  const M = typeof window !== 'undefined' ? window.maplibregl : null;
  if (!M?.Popup || !map || !lngLat) return;
  clearPopup();
  popup = new M.Popup({
    closeOnClick: true,
    maxWidth: '320px',
    className: 'qhc-popup'
  })
    .setLngLat(lngLat)
    .setHTML(htktPopupHtml(layer, props))
    .addTo(map);
}

function livePickLayerIds(map) {
  const ids = collectHtktPickLayerIds(
    [...live.entries()].map(([id, v]) => ({ id, srcId: v.srcId }))
  );
  return ids.filter((id) => map.getLayer(id));
}

function qhcRoadsHitAt(map, point) {
  const layers = qhcRoadPriorityHitIds().filter((id) => map.getLayer(id));
  if (!layers.length) return false;
  try {
    const rh = map.queryRenderedFeatures(point, { layers }) || [];
    return rh.some((f) => f?.properties?._fid || f?.properties?._sel);
  } catch {
    return false;
  }
}

function onMapClick(e) {
  const map = mapRef;
  if (!map || !e?.lngLat) return;
  if (isMapClickLocked()) return;
  if (!live.size) return;
  // Nhường mạng đường QHC canvas nếu cùng điểm (parity gt25GisGl).
  if (qhcRoadsHitAt(map, e.point)) return;
  const layers = livePickLayerIds(map);
  if (!layers.length) return;
  const box = htktHitPadBox(e.point, HTKT_HIT_PAD_PX);
  let feats = [];
  try { feats = map.queryRenderedFeatures(box, { layers }) || []; }
  catch { feats = []; }
  const f = pickHtktRenderedFeature(feats);
  if (!f) {
    // Click trống trên vùng không có HTKT — bỏ highlight cũ, để lotClick xử lý SDĐ.
    clearFocus(map);
    return;
  }
  const layerId = String(f.properties?._fid || '').split(':')[0];
  const meta = live.get(layerId)?.layer
    || [...live.values()].find((v) => v.srcId === f.source)?.layer
    || { name: 'HTKT', sector: 'giao-thong' };
  setFocusFeature(map, f);
  openHtktPopup(map, meta, f.properties, e.lngLat);
  try { e.originalEvent?.stopPropagation?.(); } catch { /* */ }
}

function setStackVisible(map, srcId, on) {
  const ids = layerIds(srcId);
  const vis = on ? 'visible' : 'none';
  for (const id of Object.values(ids)) {
    if (!map.getLayer(id)) continue;
    try { map.setLayoutProperty(id, 'visibility', vis); } catch { /* */ }
  }
}

function raiseStack(map, srcId) {
  const before = map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
  if (!before) return;
  const ids = layerIds(srcId);
  // fill → line → dash → circle → hit (hit trên cùng trong stack để bắt click).
  const order = [ids.fill, ids.line, ids.lineDash, ids.circle, ids.hit];
  for (const id of order) {
    if (!map.getLayer(id)) continue;
    try { map.moveLayer(id, before); } catch { /* */ }
  }
}

/**
 * Thứ tự z trong nhóm đường TT16: lòng/hè dưới, tim đường luôn trên cùng
 * (tránh lớp tải sau raiseStack đè mất nét đỏ ~vài giây).
 */
export function gtRoadZRank(role) {
  if (role === 'long-duong') return 10;
  if (role === 'he-duong') return 20;
  if (role === 'mat-cat') return 30;
  if (role === 'tim-duong') return 100;
  return 50;
}

/** Đưa mọi stack HTKT đang live lên đúng thứ tự vai trò (tim đường cuối = trên cùng). */
export function raiseHtktStacksByRole(map) {
  if (!map?.moveLayer) return;
  const entries = [...live.values()].map((v) => ({
    srcId: v.srcId,
    rank: gtRoadZRank(gtRoadRole(v.layer || {}, {}))
  }));
  entries.sort((a, b) => a.rank - b.rank);
  for (const e of entries) raiseStack(map, e.srcId);
}

function fitToFc(map, fc, bbox) {
  if (!map) return;
  let bounds = null;
  if (Array.isArray(bbox) && bbox.length >= 4) {
    const [w, s, e, n] = bbox.map(Number);
    if ([w, s, e, n].every(Number.isFinite)) bounds = [[w, s], [e, n]];
  }
  if (!bounds) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const walk = (coords) => {
      if (!Array.isArray(coords)) return;
      if (typeof coords[0] === 'number') {
        const x = coords[0];
        const y = coords[1];
        if (Number.isFinite(x) && Number.isFinite(y)) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
        return;
      }
      coords.forEach(walk);
    };
    (fc?.features || []).forEach((f) => walk(f.geometry?.coordinates));
    if (Number.isFinite(minX) && minX !== Infinity) bounds = [[minX, minY], [maxX, maxY]];
  }
  if (!bounds) return;
  try {
    map.fitBounds(bounds, { padding: 28, maxZoom: 14, duration: 450, essential: true });
  } catch { /* */ }
}

/**
 * Bật/tắt một lớp catalog HTKT trên MapLibre.
 * @returns {{ ok: boolean, reason?: string, n?: number }}
 */
export async function setHtktGisLayer(layer, on, opts = {}) {
  const map = mapRef || (typeof window !== 'undefined' ? window.__maplibreProto?.map : null);
  if (!map || !layer?.id) return { ok: false, reason: 'no-map' };
  if (!layer.file) return { ok: false, reason: 'no-file' };
  const srcId = htktGisSourceId(layer.id);
  ensureLayerStack(map, srcId);
  ensureFocusStack(map);
  if (!on) {
    live.delete(layer.id);
    try { map.getSource(srcId)?.setData(emptyFc()); } catch { /* */ }
    setStackVisible(map, srcId, false);
    if (selectFid && String(selectFid).startsWith(`${layer.id}:`)) clearFocus(map);
    return { ok: true, on: false };
  }
  try {
    const raw = await loadFile(layer.file);
    const fc = enrich(raw, layer);
    live.set(layer.id, {
      srcId,
      layer,
      n: fc.features.length,
      role: gtRoadRole(layer, {}),
      level: htktPlanLevel(layer)
    });
    map.getSource(srcId)?.setData(fc);
    setStackVisible(map, srcId, true);
    // Không raise một lớp đơn — xếp lại cả nhóm (tim đường luôn trên lòng/hè).
    raiseHtktStacksByRole(map);
    if (opts.frame) fitToFc(map, fc, layer.bbox);
    return { ok: true, on: true, n: fc.features.length, srcId, level: htktPlanLevel(layer) };
  } catch (err) {
    console.warn('[htktGisGl]', layer.id, err);
    setStackVisible(map, srcId, false);
    return { ok: false, reason: String(err?.message || err) };
  }
}

export function clearHtktGisLayer(layerId) {
  const map = mapRef;
  if (!map || !layerId) return;
  const srcId = htktGisSourceId(layerId);
  live.delete(layerId);
  try { map.getSource(srcId)?.setData(emptyFc()); } catch { /* */ }
  setStackVisible(map, srcId, false);
  if (selectFid && String(selectFid).startsWith(`${layerId}:`)) clearFocus(map);
}

export function initHtktGisGl(map) {
  if (!map) return null;
  mapRef = map;
  ensureFocusStack(map);
  if (!wired) {
    wired = true;
    map.on('click', onMapClick);
  }
  const api = {
    setLayer: setHtktGisLayer,
    clear: clearHtktGisLayer,
    sourceId: htktGisSourceId,
    layerIds: htktGisLayerIds,
    pickLayerIds: htktGisPickLayerIds,
    clearFocus: () => clearFocus(mapRef),
    live: () => [...live.entries()].map(([id, v]) => ({ id, ...v })),
    destroy() {
      if (mapRef && wired) {
        try { mapRef.off('click', onMapClick); } catch { /* */ }
      }
      clearFocus(mapRef);
      wired = false;
      mapRef = null;
    }
  };
  if (typeof window !== 'undefined') window.__maplibreHtktGis = api;
  return api;
}

/** Kiểm tra lớp có nên đi qua htktGisGl (không phải GT25 GIS đặc thù). */
export function htktGisEligible(layer) {
  if (!layer || !layer.file || !layer.id) return false;
  if (layer.bind || layer.base) return false;
  // Không vẽ lớp SDĐ qua kênh HTKT (đã có PMTiles / htLotsGl).
  if (layer.sector === 'sdd') return false;
  return true;
}

/** Pure: có cần stack line/fill/circle theo geomType catalog không. */
export function htktGisGeomKinds(layer) {
  const k = geomKind(layer);
  if (k === 'point') return ['circle'];
  if (k === 'line') return ['line'];
  if (k === 'polygon') return ['fill', 'line'];
  return ['fill', 'line', 'circle'];
}
