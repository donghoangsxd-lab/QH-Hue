/**
 * Lớp GIS GT25 (cầu / đầu mối / đường thủy) trên MapLibre — parity Leaflet showFile.
 * Nguồn catalog chuyen-nganh qua /data/… (Worker) hoặc /gcs/….
 */

import { withAssetVersion } from '../gbaVersion.js';
import { toFeatureCollection } from '../geoDoc.js';
import { gcsObjectPath } from '../htktModel.js';
import { gtTt16Kind, htktTt16Svg } from '../htktMarkers.js';
import { escapeHtml } from '../utils.js';
import { ANCHOR } from './style.js';
import { parseMapLabel } from './qhcRoadsGl.js';
import { isSketchSessionActive } from './sketchSession.js';

const SRC = {
  bridge: 'gt25-gis-bridge',
  hub: 'gt25-gis-hub',
  water: 'gt25-gis-water'
};
const FOCUS = {
  bridge: 'gt25-gis-bridge-focus',
  hub: 'gt25-gis-hub-focus',
  water: 'gt25-gis-water-focus'
};

const WATER_COLOR = '#0f766e';
const BRIDGE_COLOR = '#f97316';
const BRIDGE_CASING = '#0f172a';

const emptyFc = () => ({ type: 'FeatureCollection', features: [] });

let mapRef = null;
let popup = null;
let tipPopup = null;
let iconsReady = false;
const cache = new Map();
const liveFc = {
  bridge: { type: 'FeatureCollection', features: [] },
  hub: { type: 'FeatureCollection', features: [] },
  water: { type: 'FeatureCollection', features: [] }
};
const wanted = { bridge: false, hub: false, water: false };
const selectId = { bridge: null, hub: null, water: null };
const layerMeta = { bridge: null, hub: null, water: null };

function assetHref(file) {
  const raw = String(file || '');
  const path = gcsObjectPath(raw);
  if (path) return `/gcs/${path}`;
  if (/^projects\//.test(raw)) return `/gcs/${raw}`;
  // Catalog chuyên ngành trên Worker: /data/chuyen-nganh/…
  if (/^data\//.test(raw)) return `/${raw}`;
  return raw;
}

const HUB_LABELS = {
  benxe: 'Bến xe',
  benxe_tai: 'Bến xe tải',
  parking: 'Bãi đỗ xe',
  tramxang: 'Trạm xăng',
  tuynen: 'Hầm / tuy nen',
  ga: 'Ga',
  ga_ngam: 'Ga ngầm',
  bencang_1: 'Cảng',
  bencang_2: 'Cảng hành khách',
  bencang_3: 'Cảng hàng hóa',
  bencang_4: 'Cảng chuyên dụng',
  bencang_pha: 'Bến thuyền / phà',
  bencang_cangcan: 'Cảng cạn',
  nutgiao: 'Nút giao',
  sanbay: 'Cảng hàng không',
  cuakhau: 'Cửa khẩu',
  khac: 'Công trình GT'
};

function titleOf(props, layer, hubKind = '') {
  return parseMapLabel(props.tencongtrinh)
    || parseMapLabel(props.tendoituong)
    || parseMapLabel(props.tenduong)
    || parseMapLabel(props.ten)
    || parseMapLabel(props.name)
    || parseMapLabel(props.nhanbando)
    || (hubKind && HUB_LABELS[hubKind])
    || (layer && layer.name)
    || 'Công trình';
}

function popupHtml(layer, props) {
  const hubKind = props._hub || '';
  const title = titleOf(props, layer, hubKind);
  const typeLabel = (hubKind && HUB_LABELS[hubKind])
    || props.loaicongtrinh || props.loaicaugiaothong || props.loaiduong || '';
  let html = `<div class="qhc-pop"><div class="qhc-pop-head"><b>${escapeHtml(String(title))}</b></div>`;
  html += '<table class="qhc-pop-table">';
  const row = (k, v) => (v != null && v !== ''
    ? `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(String(v))}</td></tr>`
    : '');
  html += row('Loại', typeLabel);
  html += row('Cấp', props.caphangcongtrinh || props.caphangduongbo || props.caphangduongthuy || props.caphangduongsat);
  html += row('Trình bày', props.trinhbaydulieu);
  html += row('Vị trí', props.vitri);
  html += row('Ghi chú', props.ghichu);
  html += '</table>';
  if (layer?.name) {
    html += `<div class="qhc-pop-src">${escapeHtml(layer.name)}</div>`;
  }
  html += '</div>';
  return html;
}

function hubKindOf(layer, props) {
  const tt = gtTt16Kind(layer || { sector: 'giao-thong', kind: 'quy-hoach' }, props);
  if (tt) return tt;
  const code = String(props.loaicongtrinh || '').trim();
  if (code === '17') return 'nutgiao';
  if (code === '8') return 'sanbay';
  if (code === '19') return 'cuakhau';
  return 'khac';
}

/** Máy bay cất cánh: sprite `gt25-hub-sanbay-takeoff` (tránh id `gt25-hub-sanbay` mũi tên). */
function hubIconId(kind) {
  if (kind === 'sanbay') return 'gt25-hub-sanbay-takeoff';
  return `gt25-hub-${kind}`;
}

const HUB_ICON_IMAGE = [
  'match', ['coalesce', ['get', '_hub'], 'khac'],
  'sanbay', 'gt25-hub-sanbay-takeoff',
  ['concat', 'gt25-hub-', ['coalesce', ['get', '_hub'], 'khac']]
];

function hubStrokeColor(kind) {
  if (kind === 'ga' || kind === 'ga_ngam') return '#dc2626';
  if (String(kind).startsWith('bencang')) return '#0000ff';
  if (kind === 'sanbay') return '#0369a1';
  if (kind === 'cuakhau') return '#b45309';
  if (kind === 'nutgiao') return '#334155';
  if (kind === 'parking') return '#15803d';
  if (kind === 'tramxang') return '#b45309';
  return '#1a1a1a';
}

/** Vẽ TT16 / ký hiệu phụ lên canvas (không qua Image/SVG — tránh onerror headless). */
function paintHubIcon(ctx, kind, size) {
  const s = size / 32;
  ctx.save();
  ctx.scale(s, s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const color = hubStrokeColor(kind);
  const dashed = true;

  const frameCircle = () => {
    ctx.beginPath();
    ctx.arc(16, 16, 13.2, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    if (dashed) ctx.setLineDash([3.5, 2.2]);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  const frameRect = () => {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect; else ctx.rect;
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    if (dashed) ctx.setLineDash([3.5, 2.2]);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  const frameDiamond = () => {
    ctx.beginPath();
    ctx.moveTo(16, 3.5); ctx.lineTo(28.5, 16); ctx.lineTo(16, 28.5); ctx.lineTo(3.5, 16);
    ctx.closePath();
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    if (dashed) ctx.setLineDash([3.5, 2.2]);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  const frameTriangle = () => {
    ctx.beginPath();
    ctx.moveTo(16, 3.2); ctx.lineTo(28.5, 27.5); ctx.lineTo(3.5, 27.5);
    ctx.closePath();
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    if (dashed) ctx.setLineDash([3.5, 2.2]);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  const letter = (ch) => {
    ctx.fillStyle = color;
    ctx.font = '700 15px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ch, 16, 17);
  };
  const anchor = () => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    // Vong tron tren
    ctx.beginPath(); ctx.arc(16, 10.2, 1.6, 0, Math.PI * 2); ctx.stroke();
    // Than doc
    ctx.beginPath(); ctx.moveTo(16, 11.8); ctx.lineTo(16, 21); ctx.stroke();
    // Thanh ngang
    ctx.beginPath(); ctx.moveTo(12.2, 14.5); ctx.lineTo(19.8, 14.5); ctx.stroke();
    // Cung day cong XUONG om than — diem giua cung cao hon 2 dau → vong xuong
    ctx.beginPath(); ctx.moveTo(9.5, 18); ctx.quadraticCurveTo(16, 25.5, 22.5, 18); ctx.stroke();
    // 2 dau moc huong len
    ctx.beginPath(); ctx.moveTo(9.5, 18); ctx.lineTo(11.2, 15.8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(22.5, 18); ctx.lineTo(20.8, 15.8); ctx.stroke();
  };
  const bus = () => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect; else ctx.rect;
    ctx.stroke();
    ctx.beginPath(); ctx.moveTo(9, 11); ctx.lineTo(9, 9.2); ctx.lineTo(19.5, 9.2); ctx.stroke();
    ctx.beginPath(); ctx.arc(11.2, 20.4, 1.7, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(20.8, 20.4, 1.7, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(10, 14); ctx.lineTo(14.5, 14); ctx.moveTo(16.2, 14); ctx.lineTo(21.2, 14); ctx.stroke();
  };
  const truck = () => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(6.5, 11.5, 12, 8);
    ctx.beginPath();
    ctx.moveTo(18.5, 13.5); ctx.lineTo(22.7, 13.5); ctx.lineTo(25, 16.7); ctx.lineTo(25, 19.7); ctx.lineTo(18.5, 19.7);
    ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.arc(10.2, 21.2, 1.7, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(21.5, 21.2, 1.7, 0, Math.PI * 2); ctx.stroke();
  };
  const pump = () => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(9, 8.5, 9.5, 14);
    ctx.beginPath(); ctx.moveTo(12, 8.5); ctx.lineTo(12, 7); ctx.lineTo(15.5, 7); ctx.lineTo(15.5, 8.5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(18.5, 12); ctx.lineTo(20.7, 12); ctx.lineTo(20.7, 18.5); ctx.stroke();
    ctx.beginPath(); ctx.arc(22.7, 19.2, 1.3, 0, Math.PI * 2); ctx.stroke();
  };
  const tunnel = () => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(8, 12); ctx.lineTo(24, 12);
    ctx.moveTo(8, 20); ctx.lineTo(24, 20);
    ctx.moveTo(8, 12); ctx.lineTo(8, 20);
    ctx.moveTo(24, 12); ctx.lineTo(24, 20);
    ctx.stroke();
  };

  if (kind === 'nutgiao') {
    ctx.beginPath(); ctx.arc(16, 16, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(16, 6); ctx.lineTo(16, 26);
    ctx.moveTo(6, 16); ctx.lineTo(26, 16);
    ctx.stroke();
  } else if (kind === 'sanbay') {
    frameCircle();
    // Máy bay cất cánh nghiêng lên (góc ~25°): thân nghiêng từ trái-dưới sang phải-trên.
    ctx.save();
    ctx.translate(16, 16);
    ctx.rotate(-0.44); // ~25°
    ctx.fillStyle = color;
    // Thân chính
    ctx.beginPath();
    ctx.ellipse(0, 0, 8.5, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    // Mũi nhọn
    ctx.beginPath();
    ctx.moveTo(8.5, 0); ctx.lineTo(12.5, 0.4); ctx.lineTo(8.5, 2.2);
    ctx.fill();
    // Cánh chính (trên thân)
    ctx.beginPath();
    ctx.moveTo(1, -2.2); ctx.lineTo(5, -9); ctx.lineTo(-2, -9); ctx.lineTo(-4.5, -2.2);
    ctx.closePath(); ctx.fill();
    // Đuôi đứng
    ctx.beginPath();
    ctx.moveTo(-8, -2.2); ctx.lineTo(-8, -6.5); ctx.lineTo(-5.5, -2.2);
    ctx.closePath(); ctx.fill();
    // Cánh ngang đuôi nhỏ
    ctx.beginPath();
    ctx.moveTo(-7.5, -2.2); ctx.lineTo(-6, -5.5); ctx.lineTo(-4, -2.2);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  } else if (kind === 'cuakhau') {
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect; else ctx.rect;
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(8, 16); ctx.lineTo(24, 16);
    ctx.moveTo(16, 8); ctx.lineTo(16, 24);
    ctx.stroke();
  } else if (kind === 'khac') {
    // Giọt HTKT đơn giản.
    ctx.fillStyle = '#0284c7';
    ctx.beginPath();
    ctx.moveTo(16, 28); ctx.quadraticCurveTo(4, 18, 8, 10); ctx.quadraticCurveTo(16, 2, 24, 10);
    ctx.quadraticCurveTo(28, 18, 16, 28); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(16, 13, 7, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'bencang_3' || kind === 'bencang_cangcan') {
    frameRect();
    if (kind === 'bencang_cangcan') {
      ctx.strokeStyle = color; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(3.5, 16); ctx.lineTo(28.5, 16); ctx.stroke();
    }
    anchor();
    if (kind === 'bencang_3') {
      ctx.fillStyle = color; ctx.font = '700 7.5px Arial'; ctx.textAlign = 'center';
      ctx.fillText('3', 24.2, 11.2);
    }
  } else if (kind === 'bencang_4') {
    frameTriangle();
    anchor();
    ctx.fillStyle = color; ctx.font = '700 7.5px Arial'; ctx.textAlign = 'center';
    ctx.fillText('4', 24.2, 14);
  } else if (kind === 'bencang_pha') {
    frameDiamond();
    anchor();
  } else if (String(kind).startsWith('bencang')) {
    frameCircle();
    anchor();
    const num = kind === 'bencang_1' ? '1' : kind === 'bencang_2' ? '2' : '';
    if (num) {
      ctx.fillStyle = color; ctx.font = '700 7.5px Arial'; ctx.textAlign = 'center';
      ctx.fillText(num, 24.2, 11.2);
    }
  } else if (kind === 'ga') {
    frameCircle(); letter('G');
  } else if (kind === 'ga_ngam') {
    frameCircle(); letter('M');
  } else if (kind === 'parking') {
    frameCircle(); letter('P');
  } else if (kind === 'benxe_tai') {
    frameCircle(); truck();
  } else if (kind === 'tramxang') {
    frameCircle(); pump();
  } else if (kind === 'tuynen') {
    frameCircle(); tunnel();
  } else {
    frameCircle(); bus();
  }
  ctx.restore();
}

function rasterHubIcon(kind, size = 32) {
  const pr = 2;
  const canvas = document.createElement('canvas');
  canvas.width = size * pr;
  canvas.height = size * pr;
  const ctx = canvas.getContext('2d');
  ctx.scale(pr, pr);
  paintHubIcon(ctx, kind, size);
  return { data: ctx.getImageData(0, 0, canvas.width, canvas.height), pixelRatio: pr };
}

async function ensureHubIcons(map) {
  if (iconsReady || !map) return;
  const kinds = [
    'benxe', 'benxe_tai', 'parking', 'tramxang', 'tuynen',
    'ga', 'ga_ngam', 'bencang_1', 'bencang_2', 'bencang_3',
    'bencang_4', 'bencang_pha', 'bencang_cangcan',
    'nutgiao', 'sanbay', 'cuakhau', 'khac'
  ];
  let ok = 0;
  for (const kind of kinds) {
    const id = hubIconId(kind);
    if (kind === 'sanbay' && map.hasImage?.('gt25-hub-sanbay')) {
      try { map.removeImage('gt25-hub-sanbay'); } catch { /* */ }
    }
    if (map.hasImage?.(id) && kind !== 'sanbay') { ok += 1; continue; }
    try {
      const packed = rasterHubIcon(kind, kind === 'khac' ? 28 : 32);
      if (map.hasImage?.(id)) map.removeImage(id);
      map.addImage(id, packed.data, { pixelRatio: packed.pixelRatio });
      ok += 1;
    } catch (err) {
      console.warn('[gt25GisGl] icon', kind, err);
    }
  }
  iconsReady = ok > 0;
}

const HUB_COLORS = {
  nutgiao: '#334155',
  bencang_pha: '#2563eb',
  bencang_1: '#2563eb',
  bencang_2: '#2563eb',
  bencang_3: '#2563eb',
  bencang_4: '#2563eb',
  bencang_cangcan: '#2563eb',
  ga: '#4f46e5',
  ga_ngam: '#4f46e5',
  benxe: '#0f172a',
  benxe_tai: '#0f172a',
  parking: '#15803d',
  tramxang: '#b45309',
  sanbay: '#0369a1',
  cuakhau: '#b45309',
  khac: '#0284c7'
};

function enrich(fc, kind, layer) {
  const feats = (fc?.features || []).map((f, i) => {
    const props = f.properties || {};
    const hubKind = kind === 'hub' ? hubKindOf(layer, props) : '';
    const label = titleOf(props, layer, hubKind);
    return {
      ...f,
      properties: {
        ...props,
        _kind: kind,
        _hub: hubKind,
        _hubColor: HUB_COLORS[hubKind] || HUB_COLORS.khac,
        _label: label,
        _fid: `${kind}:${props.madoituong || props.malienket || props.objectid || i}`
      }
    };
  });
  return { type: 'FeatureCollection', features: feats };
}

function ensureSources(map) {
  for (const key of Object.keys(SRC)) {
    if (!map.getSource(SRC[key])) {
      map.addSource(SRC[key], { type: 'geojson', data: emptyFc() });
    }
    if (!map.getSource(FOCUS[key])) {
      map.addSource(FOCUS[key], { type: 'geojson', data: emptyFc() });
    }
  }
}

function ensureLayers(map) {
  ensureSources(map);
  const before = map.getLayer(ANCHOR.labels)
    ? ANCHOR.labels
    : (map.getLayer(ANCHOR.admin) ? ANCHOR.admin : undefined);
  const add = (def) => {
    if (map.getLayer(def.id)) return;
    try { map.addLayer(def, before); }
    catch (err) {
      try { map.addLayer(def); }
      catch (err2) {
        console.warn('[gt25GisGl] addLayer', def.id, err2?.message || err?.message || err2);
      }
    }
  };

  add({
    id: 'gt25-water-casing',
    type: 'line',
    source: SRC.water,
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': '#042f2e',
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2, 14, 5, 17, 8],
      'line-opacity': 0.45
    }
  });
  add({
    id: 'gt25-water-stroke',
    type: 'line',
    source: SRC.water,
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': WATER_COLOR,
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.2, 14, 3.2, 17, 5.5],
      'line-opacity': 0.95,
      'line-dasharray': ['literal', [2, 1.2]]
    }
  });
  add({
    id: 'gt25-water-hit',
    type: 'line',
    source: SRC.water,
    layout: { visibility: 'none' },
    paint: { 'line-color': '#000', 'line-width': 14, 'line-opacity': 0 }
  });
  add({
    id: 'gt25-water-focus',
    type: 'line',
    source: FOCUS.water,
    layout: { visibility: 'none' },
    paint: {
      'line-color': '#38bdf8',
      'line-width': 8,
      'line-opacity': 0.9
    }
  });

  add({
    id: 'gt25-bridge-casing',
    type: 'line',
    source: SRC.bridge,
    layout: { 'line-cap': 'butt', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': BRIDGE_CASING,
      'line-width': ['interpolate', ['linear'], ['zoom'], 11, 4, 15, 8, 17, 11],
      'line-opacity': 0.85
    }
  });
  add({
    id: 'gt25-bridge-stroke',
    type: 'line',
    source: SRC.bridge,
    layout: { 'line-cap': 'butt', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': BRIDGE_COLOR,
      'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2, 15, 4.5, 17, 7],
      'line-opacity': 1,
      'line-dasharray': ['literal', [1.5, 0.6]]
    }
  });
  add({
    id: 'gt25-bridge-hit',
    type: 'line',
    source: SRC.bridge,
    layout: { visibility: 'none' },
    paint: { 'line-color': '#000', 'line-width': 14, 'line-opacity': 0 }
  });
  add({
    id: 'gt25-bridge-focus',
    type: 'line',
    source: FOCUS.bridge,
    layout: { visibility: 'none' },
    paint: {
      'line-color': '#38bdf8',
      'line-width': 9,
      'line-opacity': 0.9
    }
  });

  // Circle tạm (luôn add được); symbol TT16 gắn sau khi sprite sẵn.
  add({
    id: 'gt25-hub-circle',
    type: 'circle',
    source: SRC.hub,
    minzoom: 11,
    filter: [
      'any',
      ['!=', ['get', '_hub'], 'nutgiao'],
      ['>=', ['zoom'], 13]
    ],
    layout: { visibility: 'none' },
    paint: {
      'circle-radius': 5,
      'circle-color': ['coalesce', ['get', '_hubColor'], '#0284c7'],
      'circle-stroke-width': 1.5,
      'circle-stroke-color': '#f8fafc',
      'circle-opacity': 0.95
    }
  });
  add({
    id: 'gt25-hub-focus',
    type: 'circle',
    source: FOCUS.hub,
    layout: { visibility: 'none' },
    paint: {
      'circle-radius': 16,
      'circle-color': '#38bdf8',
      'circle-opacity': 0.35,
      'circle-stroke-width': 2,
      'circle-stroke-color': '#e0f2fe'
    }
  });
  add({
    id: 'gt25-hub-symbol',
    type: 'symbol',
    source: SRC.hub,
    minzoom: 11,
    layout: {
      'icon-image': HUB_ICON_IMAGE,
      'icon-size': 1.1,
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      visibility: 'none'
    }
  });

}

function raiseGisStack(map) {
  const before = map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
  if (!before) return;
  const order = [
    'gt25-water-casing', 'gt25-water-stroke', 'gt25-water-hit', 'gt25-water-focus',
    'gt25-bridge-casing', 'gt25-bridge-stroke', 'gt25-bridge-hit', 'gt25-bridge-focus',
    'gt25-hub-circle', 'gt25-hub-symbol', 'gt25-hub-focus'
  ];
  for (const id of order) {
    if (!map.getLayer(id)) continue;
    try { map.moveLayer(id, before); } catch { /* */ }
  }
}

function ensureHubSymbolLayer(map) {
  if (!map) return;
  if (map.getLayer('gt25-hub-symbol')) {
    try { map.setLayoutProperty('gt25-hub-symbol', 'icon-image', HUB_ICON_IMAGE); } catch { /* */ }
    raiseGisStack(map);
    return;
  }
  if (!map.getSource(SRC.hub)) ensureSources(map);
  const before = map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
  const spec = {
    id: 'gt25-hub-symbol',
    type: 'symbol',
    source: SRC.hub,
    minzoom: 11,
    layout: {
      'icon-image': HUB_ICON_IMAGE,
      'icon-size': [
        'interpolate', ['linear'], ['zoom'],
        11, 0.9,
        13, 1.15,
        15, 1.4
      ],
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'symbol-sort-key': [
        'match', ['coalesce', ['get', '_hub'], 'khac'],
        'nutgiao', 0,
        'khac', 1,
        'parking', 2,
        8
      ],
      visibility: 'none'
    },
    paint: {
      'icon-opacity': [
        'case',
        ['==', ['get', '_hub'], 'nutgiao'],
        ['step', ['zoom'], 0, 13, 0.95],
        1
      ]
    }
  };
  try {
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  } catch (err) {
    try {
      map.addLayer(spec);
    } catch (err2) {
      console.warn('[gt25GisGl] hub symbol', err2?.message || err?.message || err2);
      return;
    }
  }
  if (map.getLayer('gt25-hub-circle')) {
    try { map.setLayoutProperty('gt25-hub-circle', 'visibility', 'none'); } catch { /* */ }
  }
  raiseGisStack(map);
}

function setKindVisible(map, kind, on) {
  const vis = on ? 'visible' : 'none';
  const ids = kind === 'water'
    ? ['gt25-water-casing', 'gt25-water-stroke', 'gt25-water-hit', 'gt25-water-focus']
    : kind === 'bridge'
      ? ['gt25-bridge-casing', 'gt25-bridge-stroke', 'gt25-bridge-hit', 'gt25-bridge-focus']
      : ['gt25-hub-symbol', 'gt25-hub-circle', 'gt25-hub-focus'];
  const useSymbol = kind === 'hub' && iconsReady && !!map.getLayer('gt25-hub-symbol');
  for (const id of ids) {
    if (!map.getLayer(id)) continue;
    if (id === 'gt25-hub-circle' && on && useSymbol) {
      try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
      continue;
    }
    if (id === 'gt25-hub-symbol' && on && !map.getLayer('gt25-hub-symbol')) continue;
    try { map.setLayoutProperty(id, 'visibility', vis); } catch { /* */ }
  }
  if (on) raiseGisStack(map);
}

async function loadLayer(layer) {
  const file = layer?.file;
  if (!file) return emptyFc();
  if (cache.has(file)) return cache.get(file);
  const href = withAssetVersion(assetHref(file));
  const task = fetch(href)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then((data) => toFeatureCollection(data))
    .catch((err) => {
      cache.delete(file);
      throw err;
    });
  cache.set(file, task);
  return task;
}

function clearPopup() {
  try { popup?.remove?.(); } catch { /* */ }
  popup = null;
}

function clearTip() {
  try { tipPopup?.remove?.(); } catch { /* */ }
  tipPopup = null;
}

function setFocus(kind, fid, fc) {
  selectId[kind] = fid;
  const map = mapRef;
  if (!map) return;
  const src = map.getSource(FOCUS[kind]);
  if (!src) return;
  if (!fid) {
    src.setData(emptyFc());
    return;
  }
  src.setData({
    type: 'FeatureCollection',
    features: (fc?.features || []).filter((f) => f.properties?._fid === fid)
  });
}

export async function setGt25GisLayer(layer, on) {
  const map = mapRef;
  if (!map || !layer) return { ok: false };
  const kind = gt25GisKind(layer);
  if (!kind) return { ok: false, reason: 'not-gt25-gis' };
  ensureLayers(map);
  wanted[kind] = !!on;
  layerMeta[kind] = on ? layer : null;
  if (!on) {
    liveFc[kind] = emptyFc();
    map.getSource(SRC[kind])?.setData(liveFc[kind]);
    setFocus(kind, null, null);
    setKindVisible(map, kind, false);
    return { ok: true, kind, on: false };
  }
  if (kind === 'hub') {
    await ensureHubIcons(map);
    ensureHubSymbolLayer(map);
  }
  try {
    const raw = await loadLayer(layer);
    const fc = enrich(raw, kind, layer);
    liveFc[kind] = fc;
    map.getSource(SRC[kind])?.setData(fc);
    setKindVisible(map, kind, true);
    if (selectId[kind]) setFocus(kind, selectId[kind], fc);
    return { ok: true, kind, on: true, n: fc.features.length };
  } catch (err) {
    console.warn('[gt25GisGl]', kind, err);
    setKindVisible(map, kind, false);
    return { ok: false, kind, error: String(err?.message || err) };
  }
}

/** Phân loại lớp con GT25 GIS (không gồm đường bộ/sắt canvas). */
export function gt25GisKind(layer) {
  if (!layer || layer.sector !== 'giao-thong' || layer.kind !== 'quy-hoach') return '';
  if (layer.scheme && layer.scheme !== 'qhc-hue-2045') return '';
  const name = String(layer.name || '');
  const file = String(layer.file || '');
  const blob = `${name} ${file}`.toLowerCase();
  if (/cau-giao-thong|cầu giao thông/.test(blob)) return 'bridge';
  if (/dau-moi|đầu mối/.test(blob)) return 'hub';
  if (/duong-thuy|đường thủy/.test(blob)) return 'water';
  return '';
}

function onClick(e) {
  const map = mapRef;
  if (!map || !e?.lngLat) return;
  if (isSketchSessionActive()) return;
  // Ưu tiên hit mạng đường qhcRoadsGl nếu cùng điểm.
  const roadHits = [
    'qhc-roads-25-hit', 'qhc-roads-25-stroke',
    'qhc-roads-10-hit', 'qhc-roads-10-stroke'
  ].filter((id) => map.getLayer(id));
  if (roadHits.length) {
    try {
      const rh = map.queryRenderedFeatures(e.point, { layers: roadHits }) || [];
      if (rh.some((f) => f?.properties?._fid || f?.properties?._sel)) return;
    } catch { /* */ }
  }
  const layers = [
    wanted.hub && 'gt25-hub-symbol',
    wanted.hub && 'gt25-hub-circle',
    wanted.bridge && 'gt25-bridge-hit',
    wanted.bridge && 'gt25-bridge-stroke',
    wanted.water && 'gt25-water-hit',
    wanted.water && 'gt25-water-stroke'
  ].filter(Boolean);
  if (!layers.length) return;
  let feats = [];
  try { feats = map.queryRenderedFeatures(e.point, { layers }) || []; }
  catch { feats = []; }
  const f = feats[0];
  if (!f?.properties?._fid) return;
  const kind = f.properties._kind;
  const layer = layerMeta[kind];
  setFocus(kind, f.properties._fid, liveFc[kind] || { type: 'FeatureCollection', features: [f] });
  const M = window.maplibregl;
  if (!M?.Popup) return;
  clearPopup();
  popup = new M.Popup({ closeOnClick: true, maxWidth: '300px', className: 'qhc-popup' })
    .setLngLat(e.lngLat)
    .setHTML(popupHtml(layer || { name: kind }, f.properties))
    .addTo(map);
}

function onMove(e) {
  const map = mapRef;
  if (!map || !wanted.hub || !e?.point) {
    clearTip();
    return;
  }
  let feats = [];
  const tipLayers = ['gt25-hub-symbol', 'gt25-hub-circle'].filter((id) => map.getLayer(id));
  try {
    feats = tipLayers.length
      ? (map.queryRenderedFeatures(e.point, { layers: tipLayers }) || [])
      : [];
  } catch { feats = []; }
  const f = feats[0];
  const name = f?.properties?._label;
  if (!name) {
    clearTip();
    map.getCanvas().style.cursor = '';
    return;
  }
  map.getCanvas().style.cursor = 'pointer';
  const M = window.maplibregl;
  if (!M?.Popup) return;
  if (!tipPopup) {
    tipPopup = new M.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      className: 'gt25-hub-tip'
    });
  }
  const kindLabel = HUB_LABELS[f.properties?._hub] || '';
  const tip = kindLabel ? `${kindLabel}: ${name}` : String(name);
  tipPopup.setLngLat(e.lngLat).setText(tip).addTo(map);
}

/**
 * @param {import('maplibre-gl').Map} map
 */
export function initGt25GisGl(map) {
  if (!map) return null;
  mapRef = map;
  ensureLayers(map);
  // Prefetch sprite TT16 (canvas) trước khi bật lớp đầu mối.
  ensureHubIcons(map).then(() => ensureHubSymbolLayer(map)).catch(() => {});
  map.on('click', onClick);
  map.on('mousemove', onMove);
  map.on('mouseleave', () => {
    clearTip();
    try { map.getCanvas().style.cursor = ''; } catch { /* */ }
  });
  const api = {
    setLayer: setGt25GisLayer,
    kindOf: gt25GisKind,
    legendHtml: gt25GisLegendHtml,
    /** Đẩy stack GIS (cầu/đầu mối/thủy) lên trên stack đường GT sau khi raiseRoadStack. */
    raiseStack() { raiseGisStack(mapRef); },
    destroy() {
      map.off('click', onClick);
      map.off('mousemove', onMove);
      clearPopup();
      clearTip();
      mapRef = null;
    }
  };
  window.__maplibreGt25Gis = api;
  return api;
}

/** HTML chú giải điểm đầu mối + cầu + thủy (panel Chú giải). */
export function gt25GisLegendHtml() {
  const row = (color, label) => `<span><i style="background:${color}"></i>${escapeHtml(label)}</span>`;
  const icon = (kind, label) => {
    const svg = kind === 'nutgiao'
      ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="14" height="14" aria-hidden="true"><circle cx="16" cy="16" r="10" fill="#fff" stroke="#334155" stroke-width="2"/><path d="M16 6v20M6 16h20" stroke="#334155" stroke-width="2.2" stroke-linecap="round"/></svg>`
      : htktTt16Svg(kind, { dashed: true, className: 'htkt-tt16 htkt-legend-tt16' });
    return `<span class="cn-legend-drop">${svg}${escapeHtml(label)}</span>`;
  };
  return [
    row(BRIDGE_COLOR, 'Cầu giao thông'),
    row(WATER_COLOR, 'Đường thủy'),
    icon('nutgiao', 'Nút giao'),
    icon('benxe', 'Bến xe'),
    icon('ga', 'Ga'),
    icon('bencang_1', 'Cảng'),
    icon('bencang_pha', 'Bến thuyền / phà'),
    icon('parking', 'Bãi đỗ')
  ].join('');
}
