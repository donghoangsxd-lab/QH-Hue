/**
 * Thẻ thửa đất địa chính (parcel card) trong panel MapLibre — #planInfoSlot
 * dưới thẻ lô quy hoạch.
 *
 * API:
 *   selectParcelGl(map, props, lngLat)   — chuột phải / chạm giữ → chọn thửa
 *   clearParcelGl()                       — xóa thửa (nút X trên thẻ)
 *   initParcelGl(map)                     — khởi tạo lớp outline + Esc
 *   isParcelPanelOpen()                   — kiểm tra thẻ đang hiện
 */

import { escapeHtml, fmtNum, ico, showLotCiteCopiedTip } from '../../utils.js';
import { mountParcelAssign } from '../../parcelInfra.js';
import { lotBuildupSlotHtml } from '../../lotScreen.js';
import { attachLotBuildup } from '../../lotBuildup.js';
import { ensureQuyHoachPane, wardNameAt } from '../../mapEngine.js';
import { resolvePanelParent } from './panel.js';
import { ANCHOR } from '../style.js';

const HOST_ID = 'maplibreParcelPanel';
const STYLE_ID = 'maplibre-parcel-panel-css';
const OUTLINE_SRC = 'cadastre-parcel-sel';
const OUTLINE_FILL = 'cadastre-parcel-sel-fill';
const OUTLINE_LINE = 'cadastre-parcel-sel-line';
const SRC_CADASTRE = 'base-cadastre';
const SOURCE_LAYER_THUADAT = 'thuadat';
const SEL_YELLOW = '#FFD400';
const SEL_LINE_WIDTH = [
  'interpolate', ['linear'], ['zoom'],
  15, 3,
  17, 3.6,
  19, 4.2,
  21, 5
];

// Mã loại đất (theo Thông tư 28/2014/TT-BTNMT, Phụ lục 01) — cùng cadastreLayer.js
const LAND_NAMES = {
  LUC: 'Đất chuyên trồng lúa nước', LUK: 'Đất trồng lúa nước còn lại', LUN: 'Đất trồng lúa nương',
  BHK: 'Đất bằng trồng cây hàng năm khác', NHK: 'Đất nương rẫy trồng cây hàng năm khác',
  CLN: 'Đất trồng cây lâu năm', RSX: 'Đất rừng sản xuất', RPH: 'Đất rừng phòng hộ',
  RDD: 'Đất rừng đặc dụng', NTS: 'Đất nuôi trồng thủy sản', LMU: 'Đất làm muối',
  NKH: 'Đất nông nghiệp khác', ONT: 'Đất ở tại nông thôn', ODT: 'Đất ở tại đô thị',
  TSC: 'Đất xây dựng trụ sở cơ quan', DVH: 'Đất xây dựng cơ sở văn hóa',
  DYT: 'Đất xây dựng cơ sở y tế', DGD: 'Đất xây dựng cơ sở giáo dục và đào tạo',
  DTT: 'Đất xây dựng cơ sở thể dục thể thao',
  CQP: 'Đất quốc phòng', CAN: 'Đất an ninh',
  SKK: 'Đất khu công nghiệp', SKN: 'Đất cụm công nghiệp', TMD: 'Đất thương mại, dịch vụ',
  SKC: 'Đất cơ sở sản xuất phi nông nghiệp', DGT: 'Đất giao thông', DTL: 'Đất thủy lợi',
  DDT: 'Đất có di tích lịch sử - văn hóa', DSH: 'Đất sinh hoạt cộng đồng',
  DKV: 'Đất khu vui chơi, giải trí công cộng', DNL: 'Đất công trình năng lượng',
  DBV: 'Đất công trình bưu chính, viễn thông', DCH: 'Đất chợ',
  DRA: 'Đất bãi thải, xử lý chất thải', DCK: 'Đất công trình công cộng khác',
  TON: 'Đất cơ sở tôn giáo', TIN: 'Đất cơ sở tín ngưỡng',
  NTD: 'Đất làm nghĩa trang, nghĩa địa, nhà tang lễ, nhà hỏa táng',
  SON: 'Đất sông, ngòi, kênh, rạch, suối', MNC: 'Đất có mặt nước chuyên dùng',
  BCS: 'Đất bằng chưa sử dụng', DCS: 'Đất đồi núi chưa sử dụng',
  NCS: 'Núi đá không có rừng cây'
};

const LAND_COLORS = {
  LUC: '#ffff64', LUK: '#ffff78', LUN: '#ffff8c', LUA: '#ffff78',
  BHK: '#fff0b4', NHK: '#fff0b4', HNK: '#fff0b4', CLN: '#ffd7aa',
  NKH: '#f5f08c', RSX: '#b4ffb4', RPH: '#beff1e', RDD: '#6eff64',
  NTS: '#aaffff', LMU: '#fafafa', ODT: '#ffa0ff', ONT: '#ffd0ff',
  CQP: '#ff5046', CAN: '#ff5046', DGT: '#ffaa32', DTL: '#aaffff',
  SON: '#a0ffff', MNC: '#b4ffff', NTD: '#d2d2d2',
  SKS: '#cdaacd', SKX: '#cdaacd', DRA: '#cdaacd',
  BCS: '#fafafa', DCS: '#fafafa', NCS: '#e6e6c8'
};
const NO_CODE_COLOR = '#d4d4d4';
const PUBLIC_COLOR = '#ffaaa0';

function landCode(l) {
  return (String(l || '').toUpperCase().match(/^[A-Z]{3}/) || [''])[0];
}
function colorOf(l) {
  const code = landCode(l);
  return code ? (LAND_COLORS[code] || PUBLIC_COLOR) : NO_CODE_COLOR;
}
function nameOf(l) {
  const code = landCode(l);
  return code ? LAND_NAMES[code] || '' : '';
}

const PANEL_CSS = `
#${HOST_ID} {
  display: none;
  flex-direction: column;
  pointer-events: auto;
  font-family: var(--axis-font, system-ui, sans-serif);
  font-size: var(--axis-fs-row, 12px);
  color: var(--text-main, #e2e8f0);
  flex: 0 0 auto;
  margin-top: 4px;
}
#${HOST_ID}.is-open { display: flex; }
#${HOST_ID} .parcel-wrap {
  position: relative;
  background: #0f172a;
  border: 1px solid rgba(154, 52, 18, 0.55);
  border-radius: var(--r-lg, 10px);
  box-shadow: 0 8px 24px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.05);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
#${HOST_ID} .parcel-content {
  padding: 8px 10px;
  padding-right: 54px;
  overflow-y: auto;
  max-height: min(50vh, 300px);
}
#${HOST_ID} .parcel-eyebrow {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--axis-color-muted, #94a3b8);
  margin-bottom: 4px;
}
#${HOST_ID} .parcel-eyebrow-label {
  font-weight: 600;
  color: #f97316;
  letter-spacing: .02em;
}
#${HOST_ID} .parcel-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-main, #e2e8f0);
  line-height: 1.4;
  word-break: break-word;
}
#${HOST_ID} .parcel-swatch {
  display: inline-block;
  width: 10px; height: 10px;
  border-radius: 2px;
  border: 1px solid rgba(255,255,255,.18);
  margin-right: 2px;
  vertical-align: middle;
  flex-shrink: 0;
}
#${HOST_ID} .parcel-info {
  margin-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
#${HOST_ID} .parcel-row {
  display: flex;
  gap: 4px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-main, #e2e8f0);
}
#${HOST_ID} .parcel-row-k {
  color: var(--axis-color-muted, #94a3b8);
  flex-shrink: 0;
  min-width: 72px;
}
#${HOST_ID} .parcel-row-v { word-break: break-word; }
#${HOST_ID} .parcel-source {
  margin-top: 6px;
  font-size: 10px;
  color: var(--axis-color-muted, #94a3b8);
  font-style: italic;
}
#${HOST_ID} .parcel-tools {
  position: absolute;
  top: 4px;
  right: 4px;
  display: flex;
  gap: 2px;
  z-index: 2;
}
#${HOST_ID} .parcel-tool-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px; height: 22px;
  border: 0;
  background: transparent;
  color: var(--text-muted, #94a3b8);
  cursor: pointer;
  border-radius: var(--r-sm, 6px);
  font: 15px/22px Tahoma, Verdana, sans-serif;
  text-decoration: none;
  flex-shrink: 0;
}
#${HOST_ID} .parcel-tool-btn:hover { color: #fff; background: rgba(255,255,255,.08); }
#${HOST_ID} .parcel-tool-btn.is-ok { color: #22c55e; }
`;

let mapRef = null;
let selectedProps = null;
let selectedLngLat = null;
let escHandlerBound = false;
let selMoveSync = null;
let parcelAxisId = '';

function injectCss() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = PANEL_CSS;
  document.head.appendChild(s);
}

function selLayerBefore(map) {
  if (map.getLayer(ANCHOR.tools)) return ANCHOR.tools;
  if (map.getLayer(ANCHOR.labels)) return ANCHOR.labels;
  return undefined;
}

function ensureOutlineLayers(map) {
  if (!map) return;
  const before = selLayerBefore(map);
  if (!map.getSource(OUTLINE_SRC)) {
    map.addSource(OUTLINE_SRC, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });
  }
  if (!map.getLayer(OUTLINE_FILL)) {
    const spec = {
      id: OUTLINE_FILL,
      type: 'fill',
      source: OUTLINE_SRC,
      paint: { 'fill-color': SEL_YELLOW, 'fill-opacity': 0.28 }
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  }
  if (!map.getLayer(OUTLINE_LINE)) {
    const spec = {
      id: OUTLINE_LINE,
      type: 'line',
      source: OUTLINE_SRC,
      paint: { 'line-color': SEL_YELLOW, 'line-width': SEL_LINE_WIDTH, 'line-opacity': 1 }
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  }
  try {
    if (map.getLayer(OUTLINE_FILL)) {
      map.setPaintProperty(OUTLINE_FILL, 'fill-color', SEL_YELLOW);
      map.setPaintProperty(OUTLINE_FILL, 'fill-opacity', 0.28);
    }
    if (map.getLayer(OUTLINE_LINE)) {
      map.setPaintProperty(OUTLINE_LINE, 'line-color', SEL_YELLOW);
      map.setPaintProperty(OUTLINE_LINE, 'line-width', SEL_LINE_WIDTH);
    }
    if (before && map.getLayer(OUTLINE_FILL)) map.moveLayer(OUTLINE_FILL, before);
    if (before && map.getLayer(OUTLINE_LINE)) map.moveLayer(OUTLINE_LINE, before);
  } catch { /* */ }
}

function setParcelOutlineData(map, geom) {
  if (!map?.getSource(OUTLINE_SRC)) return;
  if (!geom) {
    map.getSource(OUTLINE_SRC).setData({ type: 'FeatureCollection', features: [] });
    return;
  }
  map.getSource(OUTLINE_SRC).setData({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: geom }]
  });
}

function clearParcelOutline() {
  if (mapRef && selMoveSync) {
    mapRef.off('moveend', selMoveSync);
    selMoveSync = null;
  }
  if (!mapRef) return;
  setParcelOutlineData(mapRef, null);
}

function sameParcelProps(p, props) {
  return String(p?.s ?? '') === String(props?.s ?? '')
    && String(p?.t ?? '') === String(props?.t ?? '')
    && String(p?.m ?? '') === String(props?.m ?? '');
}

function collectParcelPieces(map, props) {
  const FILL_ID = 'base-cadastre-fill';
  if (!map?.getLayer(FILL_ID)) return [];
  let feats = [];
  try {
    if (map.getSource(SRC_CADASTRE)) {
      feats = map.querySourceFeatures(SRC_CADASTRE, { sourceLayer: SOURCE_LAYER_THUADAT }) || [];
    }
  } catch { /* */ }
  if (!feats.length) {
    try { feats = map.queryRenderedFeatures({ layers: [FILL_ID] }) || []; } catch { return []; }
  }
  const matched = feats.filter((f) => sameParcelProps(f.properties || {}, props));
  if (matched.length) return matched;
  if (!props) return [];
  try {
    const at = map.queryRenderedFeatures({ layers: [FILL_ID] }) || [];
    return at.filter((f) => sameParcelProps(f.properties || {}, props));
  } catch {
    return [];
  }
}

function unionPolygonGeoms(geoms) {
  const polys = geoms.filter((g) => g?.type === 'Polygon' || g?.type === 'MultiPolygon');
  if (!polys.length) return null;
  if (polys.length === 1 && polys[0].type === 'Polygon') return polys[0];
  const t = typeof turf !== 'undefined' ? turf : null;
  if (!t?.union) {
    const coords = polys.flatMap((g) => (g.type === 'Polygon' ? [g.coordinates] : (g.coordinates || [])));
    return coords.length === 1
      ? { type: 'Polygon', coordinates: coords[0] }
      : { type: 'MultiPolygon', coordinates: coords };
  }
  try {
    let acc = t.feature(polys[0]);
    for (let i = 1; i < polys.length; i++) {
      const next = t.feature(polys[i]);
      let u = null;
      try { u = t.union(acc, next); } catch { u = null; }
      if (u?.geometry) acc = u;
    }
    return acc.geometry || polys[0];
  } catch {
    return polys[0];
  }
}

/** Ghép geometry thửa từ các mảnh tile cùng s/t/m (querySourceFeatures + union). */
function assembleParcelGeom(map, props) {
  const same = collectParcelPieces(map, props);
  if (!same.length) return null;
  return unionPolygonGeoms(same.map((f) => f.geometry));
}

function buildParcelCopyText(props, lngLat) {
  const so = String(props?.s ?? '').trim();
  const to = String(props?.t ?? '').trim();
  const area = Number(props?.a ?? props?.dt);
  const landRaw = String(props?.l ?? '').trim();
  const code = landCode(landRaw);
  const name = nameOf(landRaw);
  let ward = '';
  try { if (lngLat) ward = wardNameAt(lngLat.lat, lngLat.lng) || ''; } catch { ward = ''; }
  const lines = ['Thửa đất địa chính (2016)'];
  const idParts = [];
  if (so) idParts.push(`Thửa số ${so}`);
  if (to) idParts.push(`Tờ bản đồ ${to}`);
  if (ward) idParts.push(ward);
  if (idParts.length) lines.push(idParts.join(', '));
  if (area > 0) lines.push(`Diện tích: ${fmtNum(area)} m²`);
  if (code) lines.push(`Loại đất: ${code}${name ? ` - ${name}` : ''}`);
  lines.push('Nguồn: gis21.hue.gov.vn (lập năm 2016)');
  return lines.join('\n');
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(String(text || ''));
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = String(text || '');
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch { return false; }
  }
}

function buildCardHtml(props, lngLat) {
  const so = String(props?.s ?? '').trim();
  const to = String(props?.t ?? '').trim();
  const area = Number(props?.a ?? props?.dt);
  const landRaw = String(props?.l ?? '').trim();
  const code = landCode(landRaw);
  const name = nameOf(landRaw);
  const color = colorOf(landRaw);
  let ward = '';
  try { if (lngLat) ward = wardNameAt(lngLat.lat, lngLat.lng) || ''; } catch { ward = ''; }

  const title = [so ? `Thửa số ${so}` : '', to ? `Tờ bản đồ ${to}` : '', ward]
    .filter(Boolean).join(' · ');

  const rows = [
    area > 0 ? { k: 'Diện tích', v: `${fmtNum(area)} m²` } : null,
    landRaw ? { k: 'Loại đất', v: `${escapeHtml(code)}${name ? ` · ${escapeHtml(name)}` : ''}` } : null
  ].filter(Boolean);

  return `<div class="parcel-wrap">
    <div class="parcel-tools">
      <a href="#" class="parcel-tool-btn pp-buildup-btn" role="button" data-lot-buildup-run title="Xem mật độ xây dựng thực tế" aria-label="Xem mật độ xây dựng thực tế">${ico('coverage')}</a>
      <a href="#" class="parcel-tool-btn parcel-copy-btn" title="Chép thông tin thửa đất" aria-label="Chép">${ico('copy')}</a>
      <a href="#" class="parcel-tool-btn parcel-close-btn" title="Đóng thẻ thửa" aria-label="Đóng">&times;</a>
    </div>
    <div class="parcel-content">
      <div class="parcel-eyebrow">
        <i class="parcel-swatch" style="background:${escapeHtml(color)}"></i>
        <span class="parcel-eyebrow-label">Thửa đất địa chính 2016</span>
      </div>
      <div class="parcel-title">${escapeHtml(title || '—')}</div>
      <div class="parcel-info">
        ${rows.map((r) => `<div class="parcel-row"><span class="parcel-row-k">${escapeHtml(r.k)}</span><span class="parcel-row-v">${r.v}</span></div>`).join('')}
      </div>
      <div class="parcel-source">Nguồn: gis21.hue.gov.vn (lập năm 2016)</div>
      ${lotBuildupSlotHtml()}
      <div class="ht-assign"></div>
    </div>
  </div>`;
}

function getOrCreateHost() {
  let host = document.getElementById(HOST_ID);
  if (!host) {
    host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('role', 'complementary');
    host.setAttribute('aria-label', 'Thông tin thửa đất');
    const park = document.getElementById('mapArea') || document.body;
    park.appendChild(host);
  }
  return host;
}

function placeHostInSlot(host = getOrCreateHost()) {
  const parent = resolvePanelParent({ forShow: true });
  if (!parent || !host) return false;
  if (host.parentElement !== parent) parent.appendChild(host);
  if (parent.id === 'planInfoSlot') {
    parent.hidden = false;
    document.body.classList.add('plan-info-open');
  }
  return parent.id === 'planInfoSlot';
}

function updatePlanInfoState() {
  const slot = document.getElementById('planInfoSlot');
  if (!slot) return;
  const hasLot = slot.querySelector('.maplibre-lots-host.is-open');
  const hasParcel = slot.querySelector(`#${HOST_ID}.is-open`);
  if (hasLot || hasParcel) {
    document.body.classList.add('plan-info-open');
    slot.hidden = false;
  } else {
    document.body.classList.remove('plan-info-open');
    slot.hidden = true;
  }
}

export function isParcelPanelOpen() {
  const host = document.getElementById(HOST_ID);
  return !!(host && host.classList.contains('is-open'));
}

export function clearParcelGl() {
  const host = document.getElementById(HOST_ID);
  if (host) {
    try { host.dispatchEvent(new Event('qh-parcel-close')); } catch { /* */ }
    host.classList.remove('is-open');
    host.style.display = 'none';
    const wrap = host.querySelector('.parcel-wrap');
    if (wrap) wrap.innerHTML = '';
  }
  selectedProps = null;
  selectedLngLat = null;
  clearParcelOutline();
  updatePlanInfoState();
}

function bindCardEvents(host, props, lngLat) {
  const closeBtn = host.querySelector('.parcel-close-btn');
  const copyBtn = host.querySelector('.parcel-copy-btn');
  if (closeBtn) {
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      clearParcelGl();
    });
  }
  host.querySelector('[data-lot-buildup-run]')?.addEventListener('click', (e) => {
    e.preventDefault();
  });
  if (copyBtn) {
    copyBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const text = buildParcelCopyText(props, lngLat);
      const ok = await copyText(text);
      copyBtn.classList.toggle('is-ok', ok);
      if (ok) showLotCiteCopiedTip(copyBtn);
    });
  }
}

export function selectParcelGl(map, props, lngLat) {
  if (props == null) return;
  ensureQuyHoachPane();
  injectCss();
  if (map && map !== mapRef) mapRef = map;
  ensureOutlineLayers(mapRef || map);

  selectedProps = props;
  selectedLngLat = lngLat;

  const host = getOrCreateHost();
  host.innerHTML = buildCardHtml(props, lngLat);
  host.classList.add('is-open');
  host.style.display = 'flex';
  host.style.flexDirection = 'column';

  placeHostInSlot(host);
  bindCardEvents(host, props, lngLat);
  const geomNow = assembleParcelGeom(mapRef || map, props);
  mountParcelAssign(host.querySelector('.ht-assign'), {
    soTo: String(props?.t ?? ''),
    soThua: String(props?.s ?? ''),
    maXa: String(props?.m ?? ''),
    xa: wardNameAt(lngLat?.lat, lngLat?.lng) || '',
    diaChi: String(props?.d || ''),
    dienTich: Number(props?.a ?? props?.dt) || 0,
    lat: lngLat?.lat,
    lng: lngLat?.lng,
    geomTask: Promise.resolve(geomNow)
  });
  attachLotBuildup({
    getElement: () => host,
    isOpen: () => host.classList.contains('is-open'),
    once(ev, fn) { if (ev === 'remove' && typeof fn === 'function') host.addEventListener('qh-parcel-close', fn, { once: true }); },
    on(ev, fn) { if (ev === 'remove' && typeof fn === 'function') host.addEventListener('qh-parcel-close', fn); },
    _updateLayout() {},
    _updatePosition() {}
  }, { geometry: geomNow });
  updatePlanInfoState();
  try { document.dispatchEvent(new CustomEvent('qh-plan-info')); } catch { /* */ }

  let geom = assembleParcelGeom(mapRef || map, props);
  if (!geom && map && lngLat) {
    try {
      const pt = map.project([lngLat.lng, lngLat.lat]);
      const hit = (map.queryRenderedFeatures(pt, { layers: ['base-cadastre-fill'] }) || [])[0];
      if (hit?.geometry) geom = hit.geometry;
    } catch { /* */ }
  }
  if (geom) setParcelOutlineData(mapRef || map, geom);

  if (map) {
    if (selMoveSync) map.off('moveend', selMoveSync);
    selMoveSync = () => {
      if (!isParcelPanelOpen()) {
        map.off('moveend', selMoveSync);
        selMoveSync = null;
        return;
      }
      const updated = assembleParcelGeom(map, props);
      if (updated) setParcelOutlineData(map, updated);
    };
    map.on('moveend', selMoveSync);
    map.once('idle', selMoveSync);
  }
}

function handleEsc(e) {
  if (e.key !== 'Escape') return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  const hasLot = document.getElementById('maplibreLotsPanel')?.classList.contains('is-open');
  if (!isParcelPanelOpen() && !hasLot) return;
  clearParcelGl();
  try { window.__maplibreLots?.api?.clear?.(); } catch { /* */ }
}

export function initParcelGl(map) {
  if (!map) return;
  mapRef = map;
  injectCss();
  ensureOutlineLayers(map);
  if (!escHandlerBound) {
    document.addEventListener('keydown', handleEsc);
    escHandlerBound = true;
  }
  document.addEventListener('qh:axis-tab', (e) => {
    const id = String(e.detail?.id || '');
    if (id && id === parcelAxisId) return;
    if (id) parcelAxisId = id;
    clearParcelGl();
  });
}

export { HOST_ID as PARCEL_HOST_ID };
