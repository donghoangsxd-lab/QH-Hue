// Tab B → QH756: lớp sử dụng đất QH tỉnh (mã RPH/ONT/…), nguồn DXF → public/data/qh756/sdd.json.
import { map, clickLandLot } from './mapEngine.js';
import { planMap, getViewMode, passToolClick } from './planMap.js';
import { getLevel, LEVEL_EVENT } from './mapLevel.js';
import { isLevelPair, mapsForLevel, onSplitPair } from './splitPair.js';
import { withAssetVersion } from './gbaVersion.js';
import { QH756_LAND_NAMES, qh756LandName } from './qh756LandNames.js';
import { getLotOpacity, LOT_OPACITY_EVENT, TRAFFIC_WASH_EVENT, washTone, washFillOpacity } from './tt16Symbols.js';
import { analyzeParcelZones, parcelZonesHtml, planPlace } from './planLandStats.js';
import { escapeHtml } from './utils.js';
import {
  QH756_LABEL_FONT_PX,
  QH756_LABEL_MIN_ZOOM,
  decodeQh756Labels,
  indexQh756Labels,
  labelsInView,
  placeQh756Labels
} from './qh756Labels.js';

const DATA_URL = 'data/qh756/sdd.json';
const LABEL_URL = 'data/qh756/labels.json';
const PANE = 'qh756SddPane';
const LABEL_PANE = 'qh756LabelPane';
const $ = (id) => document.getElementById(id);

/**
 * Màu tô theo Phụ lục V mục 9.7 Thông tư 08/2024/TT-BTNMT (RGB → hex).
 * Không dùng bảng TT16 đô thị; khớp ký hiệu CAD/bản đồ hiện trạng SDĐ.
 * NNL không có dòng riêng → màu nhóm NNP; CKS = CSK.
 */
export const QH756_COLORS = {
  LUA: '#fffc82',
  LUC: '#fffc8c',
  CLN: '#ffd2a0',
  RDD: '#6eff64',
  RPH: '#beff1e',
  RSX: '#b4ffb4',
  CNT: '#e6e682',
  NKH: '#f5ffb4',
  NNL: '#ffff64',
  ONT: '#ffd0ff',
  ODT: '#ffa0ff',
  CQP: '#ff6450',
  CAN: '#ff5046',
  CKS: '#ffa0aa',
  SKN: '#faaaa0',
  SKC: '#faaaa0',
  TMD: '#faaaa0',
  SKS: '#cdaacd',
  DGT: '#ffaa32',
  DTL: '#aaffff',
  DDD: '#ffaaa0',
  NTD: '#d2d2d2',
  MNC: '#b4ffff',
  SON: '#a0ffff'
};

const FALLBACK = '#94a3b8';

/** Thứ tự chú giải: bảng tên trước, rồi mã còn trong bảng màu. */
export function qh756LegendCodes() {
  const seen = new Set();
  const out = [];
  for (const ma of Object.keys(QH756_LAND_NAMES)) {
    if (!QH756_COLORS[ma] || seen.has(ma)) continue;
    seen.add(ma);
    out.push(ma);
  }
  for (const ma of Object.keys(QH756_COLORS)) {
    if (seen.has(ma)) continue;
    seen.add(ma);
    out.push(ma);
  }
  return out;
}

function inkOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return '#0f172a';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  // Nền tối → chữ trắng; nền sáng → chữ đen (giống mẫu CAD).
  return (0.299 * r + 0.587 * g + 0.114 * b) < 140 ? '#f8fafc' : '#0f172a';
}

const foldLegend = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();

/** Hàng chú giải: ô màu + mã 3 ký tự giữa ô, rồi tên loại đất. */
export function qh756LegendHtml() {
  const rows = qh756LegendCodes().map((ma) => {
    const ten = qh756LandName(ma) || ma;
    const color = QH756_COLORS[ma] || FALLBACK;
    const search = foldLegend(`${ma} ${ten}`);
    return `<div class="tt16-row qh756-legend-item" title="${escapeHtml(ma)} — ${escapeHtml(ten)}" data-search="${escapeHtml(search)}">
      <i class="qh756-sw" style="background:${color};color:${inkOn(color)};border-color:${color}">${escapeHtml(ma)}</i>
      <span>${escapeHtml(ten)}</span>
    </div>`;
  }).join('');
  return `<div class="tt16-set ua-legend-flat" data-legend-pane="QH756" hidden>${rows}</div>`;
}

let fc = null;
let loadPromise = null;
/** map → GeoJSON layer (chia đôi: mỗi nửa một lớp). */
const drawn = new Map();
/** map → canvas nhãn mã loại đất, cùng nhịp bật/tắt với lớp tô. */
const labelDrawn = new Map();
let labelIndex = null;
let labelPromise = null;
let applying = false;
const textWidth = new Map();

function ensurePane(m) {
  if (!m.getPane(PANE)) {
    m.createPane(PANE);
    // Trên overlayPane (400) và canvas ranh đồ án (405): hai lớp đó nuốt click nếu lô nằm dưới.
    m.getPane(PANE).style.zIndex = 408;
  }
}

const featIds = new WeakMap();
let featSeq = 0;
function featId(f) {
  let id = featIds.get(f);
  if (id == null) {
    id = `qh756-${++featSeq}`;
    featIds.set(f, id);
  }
  return id;
}

function lotOf(f) {
  const p = f.properties || {};
  // ma = tên layer DXF (group 8) đã gộp; layer giữ chuỗi gốc nếu build sau ghi thêm.
  const rawLayer = String(p.layer || p.ma || '').trim();
  const ma = rawLayer.toUpperCase();
  const ten = tenOf(ma, p.ten);
  return {
    geometry: f.geometry,
    phase: 'QH',
    pickLevel: 'qh756',
    id: featId(f),
    layer: rawLayer,
    name: ma,
    lotCode: ma,
    nhom: ten,
    area: Number(p.area) || 0,
    fillColor: colorOf(ma),
    mixId: ma || ten,
    mixLabel: ten,
    mixColor: colorOf(ma)
  };
}

function colorOf(ma) {
  return QH756_COLORS[String(ma || '').toUpperCase()] || FALLBACK;
}

// QH 756 không nhân 0,80: slider 100% = alpha 1. Mở cấp thì chú giải đặt slider về 100%.
function fillOf() {
  return getLotOpacity();
}

function styleOf(f) {
  const c = washTone(colorOf(f.properties?.ma));
  return {
    color: washTone('#334155'),
    weight: 0.4,
    opacity: 0.7,
    fillColor: c,
    fillOpacity: washFillOpacity(fillOf())
  };
}

function tenOf(ma, stored) {
  const named = qh756LandName(ma);
  if (named) return named;
  return String(stored || ma || 'Lô QH756');
}

/** Lô QH756 chứa điểm (ưu tiên diện tích nhỏ nhất). null nếu không có. */
export async function qh756LotAt(latlng) {
  if (!latlng || typeof turf === 'undefined') return null;
  try { await load(); } catch { return null; }
  if (!fc?.features?.length) return null;
  const lng = Number(latlng.lng);
  const lat = Number(latlng.lat);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  const pt = turf.point([lng, lat]);
  let best = null;
  let bestArea = Infinity;
  for (const f of fc.features) {
    if (!f?.geometry) continue;
    try {
      if (!turf.booleanPointInPolygon(pt, turf.feature(f.geometry))) continue;
      const a = Number(f.properties?.area) > 0
        ? Number(f.properties.area)
        : turf.area(turf.feature(f.geometry));
      if (a < bestArea) {
        best = f;
        bestArea = a;
      }
    } catch { /* bỏ feature lỗi */ }
  }
  return best ? lotOf(best) : null;
}

function featArea(f) {
  const n = Number(f?.properties?.area);
  if (n > 0) return n;
  try { return turf.area(turf.feature(f.geometry)); } catch { return Number.POSITIVE_INFINITY; }
}

/**
 * Đối chiếu hình thửa/vùng đo với lớp SDĐ QH tỉnh (QĐ 756).
 * Lô nhỏ hơn ưu tiên khi chồng (cùng quy ước qh756LotAt).
 */
export async function parcelQh756Html(geometry, recorded, place) {
  const w = planPlace(place);
  try { await load(); } catch (err) {
    throw new Error(err?.message || 'Không tải được lớp QHTP (756)');
  }
  const feats = (fc?.features || [])
    .filter(f => f?.geometry)
    .slice()
    .sort((a, b) => featArea(b) - featArea(a));
  const res = await analyzeParcelZones(geometry, feats, (f) => {
    const p = f.properties || {};
    const ma = String(p.layer || p.ma || '').trim().toUpperCase();
    const ten = tenOf(ma, p.ten);
    const label = ma && ten && ten !== ma ? `${ma} · ${ten}` : (ten || ma || 'Lô QHTP');
    return {
      label,
      color: colorOf(ma),
      key: '',
      name: ma || ten,
      sub: ma && ten !== ma ? ma : '',
      desc: '',
      file: 'QHTP (756/QĐ)'
    };
  });
  return {
    html: parcelZonesHtml(res, recorded, {
      title: 'Thông tin quy hoạch:',
      unit: 'lô',
      cover: 'Thuộc lô QHTP (756/QĐ)',
      none: 'Ngoài lớp SDĐ QĐ 756',
      empty: `${w.it} chưa nằm trong lô sử dụng đất QHTP (756/QĐ).`,
      partsHead: 'Loại đất theo QĐ 756',
      place,
      compact: place !== 'measure'
    }),
    shapes: res.shapes
  };
}

function tipHtml(f) {
  const p = f.properties || {};
  const ma = escapeHtml(p.ma || '—');
  const ten = escapeHtml(tenOf(p.ma, p.ten));
  const ha = Number(p.area) > 0 ? `${(Number(p.area) / 10000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ha` : '—';
  return `<b>${ma}</b>${ten ? ` — ${ten}` : ''}<br>Diện tích (CAD): ${ha}`;
}

function clearDrawn() {
  drawn.forEach((layer, m) => {
    if (m.hasLayer(layer)) m.removeLayer(layer);
  });
  drawn.clear();
  labelDrawn.forEach((layer, m) => {
    if (m.hasLayer(layer)) m.removeLayer(layer);
  });
  labelDrawn.clear();
}

function ensureLabelPane(m) {
  if (m.getPane(LABEL_PANE)) return;
  const pane = m.createPane(LABEL_PANE);
  pane.style.zIndex = '409';
  pane.style.pointerEvents = 'none';
}

function widthOf(ctx, ma) {
  let w = textWidth.get(ma);
  if (w == null) {
    w = ctx.measureText(ma).width;
    if (!(w > 0)) w = ma.length * 7.2;
    textWidth.set(ma, w);
  }
  return w;
}

let LabelCanvas = null;
function labelCanvasClass() {
  if (LabelCanvas) return LabelCanvas;
  LabelCanvas = L.Layer.extend({
    onAdd(host) {
      ensureLabelPane(host);
      const canvas = document.createElement('canvas');
      canvas.className = 'qh756-label-canvas';
      canvas.style.pointerEvents = 'none';
      host.getPane(LABEL_PANE).appendChild(canvas);
      this._canvas = canvas;
      this._ctx = canvas.getContext('2d');
      host.on('move zoomend viewreset resize moveend', this._schedule, this);
      this._schedule();
    },
    onRemove(host) {
      host.off('move zoomend viewreset resize moveend', this._schedule, this);
      if (this._raf) cancelAnimationFrame(this._raf);
      this._raf = 0;
      this._canvas?.remove();
      this._canvas = null;
      this._ctx = null;
    },
    _schedule() {
      if (!this._map || this._map._animatingZoom) return;
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => {
        this._raf = 0;
        this._draw();
      });
    },
    _draw() {
      const host = this._map;
      const canvas = this._canvas;
      const ctx = this._ctx;
      if (!host || !canvas || !ctx) return;
      const size = host.getSize();
      const origin = host.containerPointToLayerPoint([0, 0]);
      L.DomUtil.setPosition(canvas, origin);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(size.x));
      const h = Math.max(1, Math.round(size.y));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!labelIndex || host.getZoom() < QH756_LABEL_MIN_ZOOM) return;
      const b = host.getBounds().pad(0.05);
      const view = { south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast() };
      ctx.font = `600 ${QH756_LABEL_FONT_PX}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.fillStyle = '#111111';
      const placed = placeQh756Labels(labelsInView(labelIndex, view), {
        zoom: host.getZoom(),
        minZoom: QH756_LABEL_MIN_ZOOM,
        fontPx: QH756_LABEL_FONT_PX,
        view,
        project: (lat, lng) => {
          const p = host.latLngToLayerPoint([lat, lng]);
          return { x: p.x - origin.x, y: p.y - origin.y };
        },
        measure: (ma) => widthOf(ctx, ma)
      });
      for (let i = 0; i < placed.length; i++) {
        const lb = placed[i];
        ctx.strokeText(lb.ma, lb.x, lb.y);
        ctx.fillText(lb.ma, lb.x, lb.y);
      }
    }
  });
  return LabelCanvas;
}

function paintOn(host) {
  if (!host || !fc?.features?.length) return;
  ensurePane(host);
  const layer = L.geoJSON(fc, {
    pane: PANE,
    bubblingMouseEvents: false,
    style: styleOf,
    onEachFeature: (f, layer) => {
      layer.bindTooltip(tipHtml(f), { sticky: true, opacity: 0.95, className: 'ua-tip' });
      layer.on('click', (e) => {
        const host = e.target?._map;
        if (!host || passToolClick(host, e)) return;
        L.DomEvent.stop(e);
        clickLandLot(lotOf(f), host, e);
      });
    }
  });
  layer.addTo(host);
  drawn.set(host, layer);
  if (!labelIndex) return;
  const labels = new (labelCanvasClass())();
  labels.addTo(host);
  labelDrawn.set(host, labels);
}

function loadLabels() {
  if (labelIndex) return Promise.resolve(labelIndex);
  if (labelPromise) return labelPromise;
  labelPromise = fetch(withAssetVersion(LABEL_URL))
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then((doc) => {
      labelIndex = indexQh756Labels(decodeQh756Labels(doc));
      return labelIndex;
    })
    .catch((err) => {
      labelPromise = null;
      throw err;
    });
  return labelPromise;
}

function load() {
  if (fc) return Promise.resolve(fc);
  if (loadPromise) return loadPromise;
  loadPromise = fetch(withAssetVersion(DATA_URL))
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then((doc) => {
      fc = doc;
      return fc;
    })
    .catch((err) => {
      loadPromise = null;
      throw err;
    });
  return loadPromise;
}

function tabWanted() {
  return getLevel() === 'qh756' && !!$('chk_qh756')?.checked;
}

/** Bản đồ cần vẽ QH756: so sánh cấp → đúng nửa; còn lại → bản đồ đang xem. */
function targetMaps() {
  if (isLevelPair()) return mapsForLevel('qh756') || [];
  if (!tabWanted()) return [];
  const host = getViewMode() === 'QH' && planMap ? planMap : map;
  return host ? [host] : [];
}

let syncGen = 0;

async function sync() {
  const gen = ++syncGen;
  clearDrawn();
  if (!targetMaps().length) return;
  try {
    await Promise.all([
      load(),
      loadLabels().catch((err) => {
        console.warn('QH756 nhãn', err);
        return null;
      })
    ]);
    // Lần sync mới hơn (tắt lớp, đổi cấp) đã chạy trong lúc tải: không vẽ đè.
    if (gen !== syncGen) return;
    clearDrawn();
    targetMaps().forEach(paintOn);
  } catch (err) {
    if (gen !== syncGen) return;
    console.warn('QH756 SDD', err);
    clearDrawn();
  }
}

function restyleFill() {
  drawn.forEach((layer) => {
    if (typeof layer.resetStyle === 'function') layer.resetStyle();
  });
}

export function initQh756SddLayer() {
  $('chk_qh756')?.addEventListener('change', () => {
    if (applying) return;
    sync();
  });
  document.addEventListener(LEVEL_EVENT, () => { sync(); });
  onSplitPair(() => { sync(); });
  window.addEventListener(LOT_OPACITY_EVENT, restyleFill);
  window.addEventListener(TRAFFIC_WASH_EVENT, restyleFill);
  if (tabWanted() || (isLevelPair() && (mapsForLevel('qh756') || []).length)) sync();
}
