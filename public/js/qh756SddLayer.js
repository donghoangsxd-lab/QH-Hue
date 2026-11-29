// Tab B → QH756: lớp sử dụng đất QH tỉnh (mã RPH/ONT/…), nguồn DXF → public/data/qh756/sdd.json.
import { map, clickLandLot } from './mapEngine.js';
import { planMap, getViewMode, passToolClick } from './planMap.js';
import { getLevel, LEVEL_EVENT } from './mapLevel.js';
import { isLevelPair, mapsForLevel, onSplitPair } from './splitPair.js';
import { withAssetVersion } from './gbaVersion.js';
import { qh756LandName } from './qh756LandNames.js';
import { escapeHtml } from './utils.js';

const DATA_URL = 'data/qh756/sdd.json';
const PANE = 'qh756SddPane';
const $ = (id) => document.getElementById(id);

/** Màu hiển thị theo mã QH tỉnh (không dùng bảng TT16 đô thị). */
export const QH756_COLORS = {
  RPH: '#beff1e',
  RDD: '#6b8e23',
  RSX: '#9acd32',
  ONT: '#f4a460',
  ODT: '#ffa07a',
  CLN: '#90ee90',
  LUA: '#ffe4b5',
  LUC: '#f0e68c',
  NKH: '#daa520',
  NNL: '#bdb76b',
  NTD: '#d3d3d3',
  DGT: '#696969',
  DTL: '#87ceeb',
  DDD: '#cd5c5c',
  SON: '#1e90ff',
  MNC: '#00bfff',
  SKN: '#da70d6',
  SKS: '#ba55d3',
  CQP: '#8b0000',
  CAN: '#a52a2a',
  CKS: '#bc8f8f',
  CNT: '#708090'
};

const FALLBACK = '#94a3b8';

let fc = null;
let loadPromise = null;
/** map → GeoJSON layer (chia đôi: mỗi nửa một lớp). */
const drawn = new Map();
let applying = false;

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

function styleOf(f) {
  const c = colorOf(f.properties?.ma);
  return {
    color: '#334155',
    weight: 0.4,
    opacity: 0.7,
    fillColor: c,
    fillOpacity: 0.55
  };
}

function tenOf(ma, stored) {
  const named = qh756LandName(ma);
  if (named) return named;
  return String(stored || ma || 'Lô QH756');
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

async function sync() {
  clearDrawn();
  const maps = targetMaps();
  if (!maps.length) return;
  try {
    await load();
    maps.forEach(paintOn);
  } catch (err) {
    console.warn('QH756 SDD', err);
    clearDrawn();
  }
}

export function initQh756SddLayer() {
  $('chk_qh756')?.addEventListener('change', () => {
    if (applying) return;
    sync();
  });
  document.addEventListener(LEVEL_EVENT, () => { sync(); });
  onSplitPair(() => { sync(); });
  if (tabWanted() || (isLevelPair() && (mapsForLevel('qh756') || []).length)) sync();
}
