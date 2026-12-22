/**
 * Trượt lở đất đá 1:50.000 — lớp chuyên đề MapLibre độc lập (tách khỏi kịch bản ngập).
 * Lazy-load /data/truotlo/*.geojson lần đầu bật; cache bộ nhớ để bật/tắt tức thì.
 */

import { escapeHtml } from '../utils.js';
import { ANCHOR } from './style.js';
import { isMapClickLocked } from './sketchSession.js';

const $ = (id) => document.getElementById(id);

const SOURCE_NOTE =
  'Nguồn: Công văn số 7323/SNNMT-TN (tháng 9/2026) của Sở Nông nghiệp và Môi trường TP Huế — Bản đồ hiện trạng trượt lở đất đá khu vực miền núi TP Huế tỷ lệ 1:50.000 (điều tra 2019, cập nhật địa giới 2025). Lưu ý: Bản đồ tỷ lệ 1:50.000 mang tính chất tham khảo cấp vùng.';

const POPUP_SOURCE =
  'Nguồn: CV 7323/SNNMT-TN (09/2026) — Sở NN&MT TP Huế (tỷ lệ 1:50.000, điều tra 2019, địa giới 2025)';

const FILES = {
  diem: 'diem_truot_lo.geojson',
  vungGd: 'vung_truot_lo_gd.geojson',
  vungKs: 'vung_ks_chitiet.geojson',
  luQuet: 'lu_quet.geojson',
  xoiLo: 'xoi_lo_bo_song.geojson'
};

const SRC = {
  diem: 'env-truotlo-diem',
  vungGd: 'env-truotlo-vung-gd',
  vungKs: 'env-truotlo-vung-ks',
  luQuet: 'env-truotlo-lu-quet',
  xoiLo: 'env-truotlo-xoi-lo',
  hover: 'env-truotlo-hover'
};

const LAYER = {
  vungGdFill: 'env-truotlo-vung-gd-fill',
  vungGdLine: 'env-truotlo-vung-gd-line',
  vungKsFill: 'env-truotlo-vung-ks-fill',
  vungKsLine: 'env-truotlo-vung-ks-line',
  diem: 'env-truotlo-diem-circle',
  luQuet: 'env-truotlo-lu-quet-circle',
  xoiLo: 'env-truotlo-xoi-lo-circle',
  hoverHalo: 'env-truotlo-hover-halo',
  hoverLine: 'env-truotlo-hover-line',
  hoverCircle: 'env-truotlo-hover-circle'
};

const COUNTS = {
  diem: 205,
  vungGd: 134,
  vungKs: 9,
  luQuet: 1,
  xoiLo: 9
};

const POINT_LAYERS = [LAYER.diem, LAYER.luQuet, LAYER.xoiLo];
const FILL_LAYERS = [LAYER.vungGdFill, LAYER.vungKsFill];
const ALL_LAYERS = [
  LAYER.vungGdFill, LAYER.vungGdLine,
  LAYER.vungKsFill, LAYER.vungKsLine,
  LAYER.diem, LAYER.luQuet, LAYER.xoiLo,
  LAYER.hoverHalo, LAYER.hoverLine, LAYER.hoverCircle
];

const emptyFc = () => ({ type: 'FeatureCollection', features: [] });

const HIGH_RISK = new Set(['cao', 'lớn', 'lon', 'rất lớn', 'rat lon']);
const MID_RISK = new Set(['trung bình', 'trung binh']);

let mapRef = null;
let wired = false;
let visible = false;
let loadPromise = null;
let cache = null;
let popup = null;
let clickWired = false;
let hoverWired = false;
let hoverKey = '';

function beforeLabels(map) {
  return map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
}

function dataUrl(file) {
  return new URL(`/data/truotlo/${file}`, document.baseURI || window.location.href).href;
}

function riskColor(raw) {
  const key = String(raw ?? '').trim().toLowerCase().normalize('NFC');
  if (HIGH_RISK.has(key)) return '#b91c1c';
  if (MID_RISK.has(key)) return '#ea580c';
  return '#eab308';
}

/** MapLibre match: Cao / Lớn / Rất lớn → đỏ; Trung bình → cam; còn lại → vàng. */
const DIEM_COLOR_EXPR = [
  'match',
  ['downcase', ['coalesce', ['get', 'muc_do_rui_ro'], '']],
  'cao', '#b91c1c',
  'lớn', '#b91c1c',
  'lon', '#b91c1c',
  'rất lớn', '#b91c1c',
  'rat lon', '#b91c1c',
  'trung bình', '#ea580c',
  'trung binh', '#ea580c',
  '#eab308'
];

const VUNG_GD_COLOR = [
  'match',
  ['to-number', ['coalesce', ['get', 'muc_do'], 0]],
  1, '#ea580c',
  '#f59e0b'
];

const VUNG_GD_OPACITY = [
  'match',
  ['to-number', ['coalesce', ['get', 'muc_do'], 0]],
  1, 0.26,
  0.16
];

function hasValue(v) {
  if (v == null) return false;
  if (typeof v === 'number') return Number.isFinite(v);
  const s = String(v).trim();
  return s !== '' && s !== '-' && s !== 'null' && s !== 'undefined';
}

function fmtVal(v) {
  if (typeof v === 'number' && Number.isFinite(v)) {
    return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  }
  return String(v).trim();
}

function row(label, value) {
  if (!hasValue(value)) return '';
  return `<div class="truotlo-row"><span>${escapeHtml(label)}</span><b>${escapeHtml(fmtVal(value))}</b></div>`;
}

function joinXa(p) {
  const xa = p.xa_2025;
  const sn = p.sap_nhap;
  if (!hasValue(xa) && !hasValue(sn)) return '';
  if (hasValue(xa) && hasValue(sn)) return `${fmtVal(xa)} (${fmtVal(sn)})`;
  return hasValue(xa) ? fmtVal(xa) : fmtVal(sn);
}

function pointPopupHtml(p, kind) {
  const parts = [
    row('Số hiệu', p.so_hieu),
    row('Loại điểm', p.loai_diem || kind),
    row('Xã/Phường 2025', joinXa(p)),
    row('Xã cũ', p.xa_cu),
    row('Huyện cũ', p.huyen_cu),
    row('Vị trí', p.vi_tri),
    row('Thôn', p.thon),
    row('Kiểu trượt', p.kieu_truot),
    row('Kiểu xói lở', p.kieu_xoi_lo),
    row('Quy mô', p.quy_mo),
    row('Thể tích (m³)', p.the_tich_m3),
    row('Chiều cao (m)', p.chieu_cao_m),
    row('Chiều rộng (m)', p.chieu_rong_m),
    row('Chiều dài (m)', p.chieu_dai_m),
    row('Tác nhân', p.tac_nhan),
    row('Nguy cơ', p.nguy_co),
    row('Mức độ rủi ro', p.muc_do_rui_ro),
    row('Khả năng xảy ra', p.kha_nang_xay_ra)
  ];
  for (const [k, v] of Object.entries(p)) {
    if (!k.startsWith('thiet_hai_')) continue;
    const label = k === 'thiet_hai_nguoi' ? 'Thiệt hại người'
      : k === 'thiet_hai_nha' ? 'Thiệt hại nhà'
        : k === 'thiet_hai_duong' ? 'Thiệt hại đường'
          : k === 'thiet_hai_khac' ? 'Thiệt hại khác'
            : k.replace(/^thiet_hai_/, 'Thiệt hại ');
    parts.push(row(label, v));
  }
  if (hasValue(p.tong_thiet_hai)) parts.push(row('Tổng thiệt hại', p.tong_thiet_hai));
  parts.push(
    row('Biện pháp khắc phục', p.bien_phap || p.bien_phap_de_xuat),
    row('Ngày khảo sát', p.ngay_ks),
    row('Đơn vị', p.co_quan)
  );
  const body = parts.filter(Boolean).join('') || '<div class="truotlo-muted">Không có thuộc tính hiển thị.</div>';
  const title = escapeHtml(p.so_hieu || kind || 'Điểm');
  return `<div class="truotlo-popup"><div class="truotlo-popup-title">${title}</div>${body}<div class="truotlo-popup-src">${escapeHtml(POPUP_SOURCE)}</div></div>`;
}

function adviceHtml(text) {
  return `<div class="truotlo-advice">${escapeHtml(text)}</div>`;
}

function polyPopupHtml(p, lid) {
  let title = p.ten || 'Vùng';
  let parts = [];
  let advice = '';

  if (lid === LAYER.vungGdFill) {
    title = p.ten || 'Vùng trượt lở giải đoán';
    let phanLoai = '';
    if (p.muc_do === 1 || p.muc_do === '1') {
      phanLoai = 'Mức 1 — Ưu tiên kiểm tra thực địa';
    } else if (p.muc_do === 0 || p.muc_do === '0') {
      phanLoai = 'Mức 0 — Vùng giải đoán mức thường';
    }
    parts = [
      row('Loại vùng', 'Vùng trượt lở giải đoán (ảnh viễn thám)'),
      row('Tên vùng', p.ten),
      row('Xã/Phường 2025', p.xa_2025),
      row('Ngày ảnh giải đoán', p.ngay_ghi_nhan),
      phanLoai ? row('Phân loại gốc', phanLoai) : ''
    ];
    advice = adviceHtml(
      'Khuyến cáo: Khu vực có dấu hiệu trượt lở theo giải đoán ảnh viễn thám (tỷ lệ 1:50.000, chưa đo vẽ chi tiết thực địa). Cần khảo sát địa chất công trình thực địa để kiểm chứng trước khi bố trí dân cư hoặc công trình hạ tầng.'
    );
  } else if (lid === LAYER.vungKsFill) {
    title = p.ten || p.id || 'Vùng khảo sát chi tiết';
    parts = [
      row('Loại vùng', 'Vùng khoanh khảo sát chi tiết trượt lở'),
      row('Mã vùng', p.ten || p.id),
      row('Xã/Phường 2025', p.xa_2025)
    ];
    advice = adviceHtml(
      'Khuyến cáo: Khu vực nằm trong phạm vi đã khoanh khảo sát chi tiết trượt lở. Cần đối chiếu hồ sơ khảo sát địa chất của Sở NN&MT trước khi đề xuất quy hoạch hoặc đầu tư xây dựng.'
    );
  } else {
    parts = [
      row('Tên vùng', p.ten),
      row('Xã/Phường 2025', p.xa_2025)
    ];
  }

  const body = parts.filter(Boolean).join('') || '<div class="truotlo-muted">Không có thuộc tính hiển thị.</div>';
  return `<div class="truotlo-popup"><div class="truotlo-popup-title">${escapeHtml(fmtVal(title))}</div>${body}${advice}<div class="truotlo-popup-src">${escapeHtml(POPUP_SOURCE)}</div></div>`;
}

function ensureLegendDom() {
  let el = $('truotLoLegend');
  if (el) return el;
  const host = $('mapArea') || document.body;
  el = document.createElement('aside');
  el.id = 'truotLoLegend';
  el.className = 'truotlo-legend';
  el.hidden = true;
  el.setAttribute('aria-label', 'Chú giải trượt lở đất đá');
  el.innerHTML = `
    <div class="truotlo-legend-head">
      <strong>Chú giải — Trượt lở đất đá 1:50.000</strong>
      <span class="truotlo-legend-actions">
        <button type="button" class="truotlo-legend-btn" id="btnTruotLoLegendCollapse" title="Thu gọn chú giải" aria-expanded="true" aria-controls="truotLoLegendBody">−</button>
        <button type="button" class="truotlo-legend-btn" id="btnTruotLoLegendClose" title="Đóng chú giải" aria-label="Đóng chú giải">×</button>
      </span>
    </div>
    <div class="truotlo-legend-body" id="truotLoLegendBody">
      <div class="truotlo-legend-item"><i class="truotlo-swatch point" style="--c:#b91c1c"></i><span>Điểm trượt lở <small>(${COUNTS.diem})</small></span></div>
      <div class="truotlo-legend-item"><i class="truotlo-swatch fill" style="--c:#ea580c;--a:.45"></i><span>Vùng trượt lở giải đoán <small>(${COUNTS.vungGd})</small></span></div>
      <div class="truotlo-legend-item"><i class="truotlo-swatch fill" style="--c:#9333ea;--a:.25"></i><span>Vùng khảo sát chi tiết <small>(${COUNTS.vungKs})</small></span></div>
      <div class="truotlo-legend-item"><i class="truotlo-swatch point" style="--c:#0284c7"></i><span>Lũ quét <small>(${COUNTS.luQuet})</small></span></div>
      <div class="truotlo-legend-item"><i class="truotlo-swatch point" style="--c:#0d9488"></i><span>Xói lở bờ sông <small>(${COUNTS.xoiLo})</small></span></div>
      <p class="truotlo-legend-src">${escapeHtml(SOURCE_NOTE)}</p>
    </div>`;
  host.appendChild(el);
  $('btnTruotLoLegendCollapse')?.addEventListener('click', () => {
    const body = $('truotLoLegendBody');
    const btn = $('btnTruotLoLegendCollapse');
    if (!body || !btn) return;
    const open = body.hidden;
    body.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = open ? '−' : '+';
    btn.title = open ? 'Thu gọn chú giải' : 'Mở chú giải';
  });
  $('btnTruotLoLegendClose')?.addEventListener('click', () => {
    el.hidden = true;
  });
  return el;
}

function setLegendVisible(on) {
  const el = ensureLegendDom();
  if (!on) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const body = $('truotLoLegendBody');
  const btn = $('btnTruotLoLegendCollapse');
  if (body) body.hidden = false;
  if (btn) {
    btn.setAttribute('aria-expanded', 'true');
    btn.textContent = '−';
    btn.title = 'Thu gọn chú giải';
  }
}

async function fetchFc(file) {
  const r = await fetch(dataUrl(file));
  if (!r.ok) throw new Error(`HTTP ${r.status} (${file})`);
  const j = await r.json();
  if (!j || j.type !== 'FeatureCollection' || !Array.isArray(j.features)) {
    throw new Error(`GeoJSON không hợp lệ: ${file}`);
  }
  return j;
}

function loadAll() {
  if (cache) return Promise.resolve(cache);
  if (loadPromise) return loadPromise;
  loadPromise = Promise.all([
    fetchFc(FILES.diem),
    fetchFc(FILES.vungGd),
    fetchFc(FILES.vungKs),
    fetchFc(FILES.luQuet),
    fetchFc(FILES.xoiLo)
  ]).then(([diem, vungGd, vungKs, luQuet, xoiLo]) => {
    // Gắn màu rủi ro vào props để circle-color ổn định (NFC / casing).
    for (const f of diem.features) {
      const p = f.properties || (f.properties = {});
      p.__risk_color = riskColor(p.muc_do_rui_ro);
    }
    cache = { diem, vungGd, vungKs, luQuet, xoiLo };
    return cache;
  }).catch((err) => {
    loadPromise = null;
    throw err;
  });
  return loadPromise;
}

function ensureLayers(map) {
  const before = beforeLabels(map);
  const addSrc = (id) => {
    if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: emptyFc() });
  };
  addSrc(SRC.vungGd);
  addSrc(SRC.vungKs);
  addSrc(SRC.diem);
  addSrc(SRC.luQuet);
  addSrc(SRC.xoiLo);
  addSrc(SRC.hover);

  if (!map.getLayer(LAYER.vungGdFill)) {
    map.addLayer({
      id: LAYER.vungGdFill,
      type: 'fill',
      source: SRC.vungGd,
      paint: { 'fill-color': VUNG_GD_COLOR, 'fill-opacity': VUNG_GD_OPACITY },
      layout: { visibility: 'none' }
    }, before);
  }
  if (!map.getLayer(LAYER.vungGdLine)) {
    map.addLayer({
      id: LAYER.vungGdLine,
      type: 'line',
      source: SRC.vungGd,
      paint: {
        'line-color': VUNG_GD_COLOR,
        'line-width': 1.2,
        'line-opacity': 0.85
      },
      layout: { visibility: 'none' }
    }, before);
  }
  if (!map.getLayer(LAYER.vungKsFill)) {
    map.addLayer({
      id: LAYER.vungKsFill,
      type: 'fill',
      source: SRC.vungKs,
      paint: { 'fill-color': '#9333ea', 'fill-opacity': 0.12 },
      layout: { visibility: 'none' }
    }, before);
  }
  if (!map.getLayer(LAYER.vungKsLine)) {
    map.addLayer({
      id: LAYER.vungKsLine,
      type: 'line',
      source: SRC.vungKs,
      paint: { 'line-color': '#9333ea', 'line-width': 2, 'line-opacity': 0.95 },
      layout: { visibility: 'none' }
    }, before);
  }
  if (!map.getLayer(LAYER.diem)) {
    map.addLayer({
      id: LAYER.diem,
      type: 'circle',
      source: SRC.diem,
      paint: {
        'circle-color': ['coalesce', ['get', '__risk_color'], DIEM_COLOR_EXPR],
        'circle-radius': 5.5,
        'circle-stroke-width': 1.6,
        'circle-stroke-color': '#ffffff'
      },
      layout: { visibility: 'none' }
    }, before);
  }
  if (!map.getLayer(LAYER.luQuet)) {
    map.addLayer({
      id: LAYER.luQuet,
      type: 'circle',
      source: SRC.luQuet,
      paint: {
        'circle-color': '#0284c7',
        'circle-radius': 7.5,
        'circle-stroke-width': 2,
        'circle-stroke-color': '#ffffff'
      },
      layout: { visibility: 'none' }
    }, before);
  }
  if (!map.getLayer(LAYER.xoiLo)) {
    map.addLayer({
      id: LAYER.xoiLo,
      type: 'circle',
      source: SRC.xoiLo,
      paint: {
        'circle-color': '#0d9488',
        'circle-radius': 5.5,
        'circle-stroke-width': 1.6,
        'circle-stroke-color': '#ffffff'
      },
      layout: { visibility: 'none' }
    }, before);
  }

  // Highlight hover — nằm trên lớp trượt lở, vẫn trước nhãn.
  if (!map.getLayer(LAYER.hoverHalo)) {
    map.addLayer({
      id: LAYER.hoverHalo,
      type: 'line',
      source: SRC.hover,
      filter: ['any',
        ['==', ['geometry-type'], 'Polygon'],
        ['==', ['geometry-type'], 'MultiPolygon']
      ],
      paint: {
        'line-color': '#ffffff',
        'line-width': 6,
        'line-opacity': 0.95
      },
      layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' }
    }, before);
  }
  if (!map.getLayer(LAYER.hoverLine)) {
    map.addLayer({
      id: LAYER.hoverLine,
      type: 'line',
      source: SRC.hover,
      filter: ['any',
        ['==', ['geometry-type'], 'Polygon'],
        ['==', ['geometry-type'], 'MultiPolygon']
      ],
      paint: {
        'line-color': '#fde047',
        'line-width': 3.5,
        'line-opacity': 1
      },
      layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' }
    }, before);
  }
  if (!map.getLayer(LAYER.hoverCircle)) {
    map.addLayer({
      id: LAYER.hoverCircle,
      type: 'circle',
      source: SRC.hover,
      filter: ['any',
        ['==', ['geometry-type'], 'Point'],
        ['==', ['geometry-type'], 'MultiPoint']
      ],
      paint: {
        'circle-radius': 10,
        'circle-color': 'rgba(253, 224, 71, 0.22)',
        'circle-stroke-width': 3,
        'circle-stroke-color': '#fde047'
      },
      layout: { visibility: 'none' }
    }, before);
  }
}

function setVis(on) {
  if (!mapRef) return;
  for (const lid of ALL_LAYERS) {
    if (!mapRef.getLayer(lid)) continue;
    try {
      mapRef.setLayoutProperty(lid, 'visibility', on ? 'visible' : 'none');
    } catch { /* */ }
  }
}

function openPopup(lngLat, html) {
  const Popup = window.maplibregl?.Popup || window.__maplibreProto?.maplibregl?.Popup;
  if (!Popup || !mapRef) return;
  popup?.remove();
  popup = new Popup({
    closeOnClick: true,
    maxWidth: '320px',
    className: 'truotlo-popup-wrap',
    offset: 12
  })
    .setLngLat(lngLat)
    .setHTML(html)
    .addTo(mapRef);
}

function kindFromLayer(lid) {
  if (lid === LAYER.diem) return 'Điểm trượt lở';
  if (lid === LAYER.luQuet) return 'Lũ quét';
  if (lid === LAYER.xoiLo) return 'Xói lở bờ sông';
  if (lid === LAYER.vungGdFill) return 'Vùng trượt lở giải đoán';
  if (lid === LAYER.vungKsFill) return 'Vùng khảo sát chi tiết';
  return '';
}

function queryHit(point) {
  if (!mapRef) return null;
  const livePts = POINT_LAYERS.filter((id) => mapRef.getLayer(id));
  const liveFill = FILL_LAYERS.filter((id) => mapRef.getLayer(id));
  let hits = [];
  try {
    if (livePts.length) hits = mapRef.queryRenderedFeatures(point, { layers: livePts }) || [];
  } catch { hits = []; }
  if (!hits.length && liveFill.length) {
    try {
      hits = mapRef.queryRenderedFeatures(point, { layers: liveFill }) || [];
    } catch { hits = []; }
  }
  return hits[0] || null;
}

function featureHoverKey(f) {
  if (!f) return '';
  const lid = f.layer?.id || '';
  const p = f.properties || {};
  const id = p.id ?? p.ten ?? p.so_hieu ?? p.__id ?? '';
  return `${lid}|${id}|${f.geometry?.type || ''}`;
}

function clearHover() {
  hoverKey = '';
  if (mapRef?.getSource(SRC.hover)) {
    try { mapRef.getSource(SRC.hover).setData(emptyFc()); } catch { /* */ }
  }
  if (mapRef) {
    try { mapRef.getCanvas().style.cursor = ''; } catch { /* */ }
  }
}

function setHoverFeature(f) {
  if (!mapRef?.getSource(SRC.hover)) return;
  const key = featureHoverKey(f);
  if (key && key === hoverKey) {
    try { mapRef.getCanvas().style.cursor = 'pointer'; } catch { /* */ }
    return;
  }
  hoverKey = key;
  if (!f?.geometry) {
    clearHover();
    return;
  }
  try {
    mapRef.getSource(SRC.hover).setData({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        geometry: f.geometry,
        properties: f.properties || {}
      }]
    });
    mapRef.getCanvas().style.cursor = 'pointer';
  } catch { /* */ }
}

function onMapClick(e) {
  if (!visible || !mapRef || isMapClickLocked()) return;
  const f = queryHit(e.point);
  if (!f) return;
  const lid = f.layer?.id;
  const p = f.properties || {};
  const html = POINT_LAYERS.includes(lid)
    ? pointPopupHtml(p, kindFromLayer(lid))
    : polyPopupHtml(p, lid);
  openPopup(e.lngLat, html);
  try { e.originalEvent?.stopPropagation?.(); } catch { /* */ }
  try { e.preventDefault?.(); } catch { /* */ }
}

function onMapMove(e) {
  if (!visible || !mapRef || isMapClickLocked()) {
    if (hoverKey) clearHover();
    return;
  }
  const f = queryHit(e.point);
  if (!f) {
    clearHover();
    return;
  }
  setHoverFeature(f);
}

function wireClick(map) {
  if (clickWired) return;
  clickWired = true;
  map.on('click', onMapClick);
}

function wireHover(map) {
  if (hoverWired) return;
  hoverWired = true;
  map.on('mousemove', onMapMove);
  map.on('mouseout', () => { if (hoverKey) clearHover(); });
}

function setStatus(text, warn) {
  const el = $('truotLoStatus');
  if (!el) return;
  el.textContent = text || '';
  el.classList.toggle('is-warn', !!warn);
}

export function setTruotLoVisibleGl(on) {
  visible = !!on;
  const box = $('truotLoBox');
  if (box) box.style.display = visible ? '' : 'none';
  if (!visible) {
    setVis(false);
    setLegendVisible(false);
    clearHover();
    popup?.remove();
    popup = null;
    setStatus('');
    return;
  }
  setStatus('Đang tải lớp trượt lở…');
  ensureLayers(mapRef);
  wireClick(mapRef);
  wireHover(mapRef);
  loadAll().then((data) => {
    if (!visible || !mapRef) return;
    mapRef.getSource(SRC.diem)?.setData(data.diem);
    mapRef.getSource(SRC.vungGd)?.setData(data.vungGd);
    mapRef.getSource(SRC.vungKs)?.setData(data.vungKs);
    mapRef.getSource(SRC.luQuet)?.setData(data.luQuet);
    mapRef.getSource(SRC.xoiLo)?.setData(data.xoiLo);
    setVis(true);
    setLegendVisible(true);
    setStatus('');
  }).catch((err) => {
    console.warn('[truotLoGl]', err);
    setStatus(`Chưa tải được: ${err.message}`, true);
    setVis(false);
    setLegendVisible(false);
    clearHover();
  });
}

export function truotLoGlLayerIds() {
  return ALL_LAYERS.slice();
}

export function initTruotLoGl(map) {
  if (!map) return;
  mapRef = map;
  ensureLegendDom();
  if (wired) return;
  wired = true;

  const chk = $('chk_truotlo');
  if (chk && !chk.dataset.mlTruotlo) {
    chk.dataset.mlTruotlo = '1';
    chk.addEventListener('change', (e) => setTruotLoVisibleGl(!!e.target.checked));
    if (chk.checked) setTruotLoVisibleGl(true);
  }

  window.__maplibreTruotLo = {
    setVisible: setTruotLoVisibleGl,
    layerIds: truotLoGlLayerIds,
    sourceNote: SOURCE_NOTE,
    popupSource: POPUP_SOURCE,
    files: { ...FILES },
    independentFromFlood: true
  };
}
