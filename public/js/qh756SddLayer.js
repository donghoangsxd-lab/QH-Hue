// Tab B → QH756: lớp sử dụng đất QH tỉnh (mã RPH/ONT/…), nguồn DXF → public/data/qh756/sdd.json.
import { map, clickLandLot } from './mapEngine.js';
import { planMap, getViewMode, passToolClick } from './planMap.js';
import { getLevel, LEVEL_EVENT } from './mapLevel.js';
import { withAssetVersion } from './gbaVersion.js';
import { qh756LandName } from './qh756LandNames.js';
import { getLotOpacity, LOT_OPACITY_EVENT } from './tt16Symbols.js';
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
let group = null;
let applying = false;

function hosts() {
  return [map, planMap].filter(Boolean);
}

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

// Nền đầy khi thanh Độ trong suốt = 100% (qh_lot_opacity, mặc định 1).
// Không gọi setLotOpacity: giá trị đã kéo trong phiên (và bản đã lưu khác mặc định) giữ nguyên.
function fillOf() {
  return getLotOpacity();
}

function styleOf(f) {
  const c = colorOf(f.properties?.ma);
  return {
    color: '#334155',
    weight: 0.4,
    opacity: 0.7,
    fillColor: c,
    fillOpacity: fillOf()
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
  if (!group) return;
  hosts().forEach((m) => {
    if (m.hasLayer(group)) m.removeLayer(group);
  });
  group = null;
}

function paint() {
  clearDrawn();
  if (!fc?.features?.length) return;
  const host = getViewMode() === 'QH' && planMap ? planMap : map;
  if (!host) return;
  ensurePane(host);
  group = L.geoJSON(fc, {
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
  group.addTo(host);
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

function wanted() {
  return getLevel() === 'qh756' && !!$('chk_qh756')?.checked;
}

async function sync() {
  if (!wanted()) {
    clearDrawn();
    return;
  }
  try {
    await load();
    paint();
  } catch (err) {
    console.warn('QH756 SDD', err);
    clearDrawn();
  }
}

function restyleFill() {
  if (group) group.setStyle(styleOf);
}

export function initQh756SddLayer() {
  $('chk_qh756')?.addEventListener('change', () => {
    if (applying) return;
    sync();
  });
  document.addEventListener(LEVEL_EVENT, () => { sync(); });
  window.addEventListener(LOT_OPACITY_EVENT, restyleFill);
  if (wanted()) sync();
}
