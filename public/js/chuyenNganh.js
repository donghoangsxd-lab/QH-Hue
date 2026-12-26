// Sáu trục A–F là tab cấp một của panel Lớp dữ liệu. Cùng một cờ bật/tắt: checkbox có bind dùng lớp sẵn,
// lớp catalog chỉ tải GeoJSON khi bật và gỡ layer khi tắt.
import {
  map, focusWard, clearWardHighlight, centerOnCity, wardNameAt, getLeftObstruction, getRightObstruction,
  highlightWardNames, isShiftClick, renderGroupedPoints, refreshHeatmapOnly, flyToVisible
} from './mapEngine.js';
import { showUrbanPlanOnBase } from './urbanAreaLayer.js';
import {
  setDvhcClassMode, setDvhcClassVisible
} from './dvhcClassLayer.js';
import { planMap, getViewMode, setViewMode, onViewChange, isSplitOn } from './planMap.js';
import { getLevel, setLevel, LEVEL_EVENT, ensurePlanTab } from './mapLevel.js';
import { setClassicSplitSides, refreshSplitPair } from './splitPair.js';
import {
  planLevelAllOn, planLevelAllTip, toggleActivePlanLevel, anyPlanLayerOn, clearAllPlanLayers,
  planLevelHasLayers, clearPlanLevelLayers, editProjectNetForSector, applyProjectListQuery
} from './projectLayer.js';
import { investAxisAllOn, investAxisAllTip, toggleInvestAxisAll, ensureDauTuAxis, resetInvestPins } from './investLayer.js';
import { clearChamDiemMap } from './chamDiemMap.js';
import { isMapDragClick } from './mapGesture.js';
import { setChamDiemOpen } from './chamDiemUi.js';
import { state } from './state.js';
import { escapeHtml, ico, showToast, RIGHT_TAB_EVENT, LAYER_SEARCH_EVENT, bindCommitSearch, setCommittedSearch, committedSearchOf } from './utils.js';
import { geeApi } from './api.js';
import { PDF_ADMIN_MAX_BYTES } from './pdfLimits.js';
import { openMedia } from './mediaViewer.js';
import { openInlinePdf } from './decisionViewer.js';
import { quyChePdfHrefFromPrinted, QUYCHE_PDF_URL } from './quyChePdfPages.js';
import { withAssetVersion } from './gbaVersion.js';
import { toFeatureCollection } from './geoDoc.js';
import { GP_SCOPE_EVENT, URBAN_FOCUS_EVENT } from './generalPlan.js';
import { ROAD_CLASSES, RAIL_KINDS, ROAD_STAGES } from './qhcRoads.js';
import {
  AXES, AREA_TP, SECTORS, FACET_LEVELS, listAreas, areaLabel, formatKv, parseKv, getLayers,
  getAreaFilter, isLayerOn, setLayerFlag, layerPassesFilter, noteUrbanFocus, setBrowseState,
  setAreaFilter, readFacetUrl, loadFacetCatalog, onFacet, schemesAt, schemesForSector, layersFor, baseLayers,
  browseState, areaCodeFromName
} from './facetStore.js';
import { DVHC_CITY, dvhcOf, shortPlaceName } from './dvhcStats.js';
import { wardMarks, PLAN_FOOT } from './doThiQd756.js';
import {
  HTKT_GROUPS, PIPE_SECTORS, SYNTH_LABEL, formAllows, gcsObjectPath, geomKind,
  isCotDenLayer, qhpkLayersFromHook
} from './htktModel.js';
import { formatRadius, getPlanRadii, loadPlanRadii, planRadiusM } from './planRadius.js';
import { loadCongSuat } from './congSuat.js';
import { capacityPanelHtml, initCapacityEditor, mountCapacityHosts } from './congSuatUi.js';
import { initXahoiList, paintXahoiList } from './xahoiList.js';
import {
  loadCapNuocDoc, initCapNuocMap, capNuocDossierHtml, capNuocLegendHtml, capNuocPopupExtra, capNuocPopupTitle,
  capNuocPointStyle, capNuocPlant, syncCapNuoc, pickCapNuocPlant, pickCapNuocZone, setCapNuocZones,
  setCapNuocZoneOn, capNuocPlantLayer
} from './capNuocQhc.js';
import { htktPointIcon, htktDropSvg, htktSectorLook } from './htktMarkers.js';
import { rasterRowsHtml, rasterSectorHas, refreshQhcRasterPaint } from './qhcRasterLayer.js';
import { refreshGt25Roads } from './qhc2045Layer.js';

const STORE_KEY = 'qh_axes_v1';
// Không còn lưu / khôi phục lớp trên máy. Xóa khóa cũ khi mở trang.
try { localStorage.removeItem(STORE_KEY); } catch (e) { /* chế độ riêng tư */ }
const EXTRA_CHECKS = ['chk_gt25', 'chk_gt10', 'chk_gt10rail', 'chk_bound', 'chk_urban', 'chk_dvhc', 'chk_projects', 'chk_qhct'];
const SHARE_KEYS = ['ll', 'ly', 'lv', 'm', 'sp', 'bf', 'lb', 'tho', 'da'];
const KIND_LABEL = { 'hien-trang': 'Hiện trạng khi lập đồ án', 'quy-hoach': 'Quy hoạch' };
const QHC25_SCHEME = 'qhc-hue-2045';
const QHC25_LEVEL = 'QHC25';
const QHC25_PHASE_TITLE = {
  'hien-trang': 'Bản đồ hiện trạng tỷ lệ 1/25.000',
  'quy-hoach': 'Bản đồ quy hoạch tỷ lệ 1/25.000'
};
// Trên B → QHC 1/25.000: không gian + đủ ngành HTKT. QH giao thông: #chk_gt25 = group = 5 lớp con (#gt25Children).
const QHC25_SECTORS = HTKT_GROUPS.filter(g => !g.pipe);
const QHC25_GT_SECTOR = 'giao-thong';
const QHC25_SPACE = 'khong-gian';
let gt25HeadApplying = false;

const ICONS = {
  'khong-gian': '<path d="M4 6h16v12H4z"/><path d="m4 14 4-3 3 2 4-4 5 5"/>',
  'giao-thong': '<path d="M8 3 4 21M16 3l4 18M12 4v3M12 10.5v3M12 17v3"/>',
  'cap-nuoc': '<path d="M12 3s6 6.2 6 10.2A6 6 0 0 1 6 13.2C6 9.2 12 3 12 3z"/>',
  'cap-dien': '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  'san-nen-thoat-mua': '<path d="m3 18 5-8 4 5 3-4 6 7"/><path d="M4 21h16"/>',
  'thoat-nuoc-thai': '<path d="M4 7h16M6 7c0 6 2 8 6 8s6-2 6-8"/><path d="M12 15v4M9 19h6"/>',
  'chat-thai-ran-nghia-trang': '<path d="M12 3v18M7 7.5h10M8.5 21l3.5-6 3.5 6"/>',
  'thong-tin-lien-lac': '<path d="M12 20v-6"/><path d="M8 14a6 6 0 0 1 8 0"/><path d="M5 11a10 10 0 0 1 14 0"/><circle cx="12" cy="20" r="1.2" fill="currentColor"/>',
  'tong-hop-duong-ong': '<path d="M3 8h7v8H3zM14 8h7v8h-7zM10 12h4"/>'
};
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
const DOCK_ICON = {
  hanhchinh: '<path d="M4 20h16M6 20V9l6-5 6 5v11"/><path d="M10 20v-6h4v6"/>',
  quyhoach: '<path d="M4 5h16v14H4z"/><path d="M4 10h16M10 10v9"/>',
  hatang: '<path d="M4 17h16M6 17V8h4v9M14 17V5h4v12"/>',
  xahoi: '<circle cx="9" cy="8" r="3"/><path d="M3 19a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.4"/><path d="M16 19a5 5 0 0 1 5-4"/>',
  kientruc: '<path d="M3 20h18M5 20V9l7-5 7 5v11"/><path d="M9 20v-5h6v5"/>'
};

const NHOM_COLOR = {
  'duong-sat': '#b45309',
  'duong-thuy': '#0f766e',
  'mat-cat': '#64748b',
  'nang-luong': '#ea580c'
};
// TT 16/2025/TT-BXD — Tim ACI 1; Lòng/bó vỉa ACI 7; Hè/vỉa hè ACI 5 (không gộp bó vỉa vào hè).
// ACI 7 trên nền sáng hiển thị đen (cùng quy ước CAD giấy trắng).
const TT16_GT_LINE = {
  'tim-duong': { color: '#ff0000', weight: 2.2, dashArray: '12 5 2 5', fillOpacity: 0 },
  'long-duong': { color: '#1a1a1a', weight: 1.8, dashArray: null, fillColor: '#4a4a4a', fillOpacity: 0.32 },
  'he-duong': { color: '#0000ff', weight: 1.15, dashArray: null, fillColor: '#2563eb', fillOpacity: 0.18 },
  'mat-cat': { color: '#64748b', weight: 1.5, dashArray: null, fillOpacity: 0 }
};
const fileCache = new Map();
const drawn = new Map();
const openSchemes = new Set([
  'qhc-hue-2045', 'qhc-trung-tam', 'qhc-khe-tre', 'qhc-chan-may',
  'qhc-tt-phu-loc-19e96a86', 'qhc-do-thi-moi-vinh-hung-8899f27b', 'qhc-khu-cong-nghiep-phong-dien-f997bd2c',
  'qhc-xa-thuong-long-3f2c4da4'
]);
// Sơ đồ (#chk_qhc25) bật khi mở trang; fold Không gian và ngành khác mặc định thu — xổ mới thấy lớp thành phần.
const qhc25OpenSectors = new Set();
// Đồ án nhập trên B: khóa `${slug}|${kind}|${sector}` — mặc định thu.
const projectHtktOpen = new Set();
let gt25ChildrenOpen = false;
const capOpen = new Set();
let layerQuery = '';
let applying = false;
let booted = false;
let ready = false;
let kienTruc = null;
let qcTab = 'phamvi';
let qcSearch = '';
let qcSelLoai = '';
let qcPhamVi = null;
let qcLoaiCt = null;
const archHidden = new Set();
const archOpen = new Set();
const archClosed = new Set();
let archPicked = null;
let archTab = 'congtrinh';
let archTep = null;
let archTepTask = null;
let archGroups = [];
const archById = new Map();
const ARCH_IMG_MAX = 2 * 1024 * 1024;
const ARCH_DROP = '<svg class="arch-drop" viewBox="0 0 70 96" width="22" height="30" aria-hidden="true"><path d="M35 2C16.8 2 2 16.8 2 35c0 21 24 41 31 57a2.2 2.2 0 004 0c7-16 31-36 31-57C68 16.8 53.2 2 35 2z" fill="#c2410c" stroke="#7c2d12" stroke-width="3"/><circle cx="35" cy="34" r="16" fill="#fff"/><path d="M35 22l12 10h-4v12H27V32h-4z" fill="#c2410c"/></svg>';

const icon = (id) => `<svg class="cn-ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[id] || ''}</svg>`;

function hosts() {
  return [map, planMap].filter(Boolean);
}

function shownHost() {
  if (planMap && getViewMode() === 'QH' && planMap.getContainer()?.offsetParent) return planMap;
  return map;
}

function clearDrawn(id) {
  (drawn.get(id) || []).forEach(g => g.remove());
  drawn.delete(id);
}

function assetHref(file) {
  const raw = String(file || '');
  const path = gcsObjectPath(raw);
  if (path) return `/gcs/${path}`;
  // Cùng nguồn admin ghi lô: projects/<slug>/su-dung-dat.json | hien-trang.json
  if (/^projects\//.test(raw)) return `/gcs/${raw}`;
  return raw;
}

function loadFile(file) {
  if (!fileCache.has(file)) {
    fileCache.set(file, fetch(withAssetVersion(assetHref(file))).then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json().then(toFeatureCollection);
    }).catch(err => { fileCache.delete(file); throw err; }));
  }
  return fileCache.get(file);
}

function featureColor(layer, props) {
  return NHOM_COLOR[props && props.nhom] || SECTOR_COLOR[layer.sector] || '#94a3b8';
}

function foldGt(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
}

/** Vai trò nét GT theo lớp + thuộc tính — TT16 Phụ lục HTKT_GT_* (khớp htktGisGl). */
function gtRoadRole(layer, props = {}) {
  if (!layer || layer.sector !== 'giao-thong') return '';
  if (props.nhom === 'mat-cat') return 'mat-cat';
  const layerKey = foldGt(`${layer.name || ''} ${layer.file || ''}`);
  const propKey = foldGt([
    props.loaimatduong, props.loaidoituong, props.ghichu, props.thanhphanduong, props.loai
  ].filter(Boolean).join(' '));
  if (/mat[-_ ]?cat/.test(layerKey)) return 'mat-cat';
  if (/mang[-_ ]?luoi[-_ ]?giao[-_ ]?thong|tim[-_ ]?duong/.test(layerKey)) return 'tim-duong';
  if (/bo[-_ ]?via/.test(layerKey) || /bo[-_ ]?via/.test(propKey)) return 'long-duong';
  if (/long[-_ ]?duong/.test(propKey)) return 'long-duong';
  if (/le[-_ ]?duong|he[-_ ]?duong|via[-_ ]?he|le duong/.test(propKey)) return 'he-duong';
  if (/dai[-_ ]?phan[-_ ]?cach|bung[-_ ]?binh/.test(propKey)) return 'long-duong';
  if (/he[-_ ]?duong|via[-_ ]?he/.test(layerKey)) return 'he-duong';
  if (/mat[-_ ]?duong|long[-_ ]?duong/.test(layerKey)) return 'long-duong';
  return '';
}

function featureStyle(layer, props, { dashQh, polygon } = {}) {
  const role = gtRoadRole(layer, props);
  if (role && TT16_GT_LINE[role]) {
    const base = TT16_GT_LINE[role];
    return {
      color: base.color,
      weight: base.weight,
      opacity: 0.95,
      dashArray: base.dashArray,
      fillColor: base.fillColor || base.color,
      fillOpacity: polygon ? (base.fillOpacity || 0.18) : 0
    };
  }
  const color = featureColor(layer, props);
  return {
    color,
    weight: props.nhom === 'mat-cat' ? 1.5 : 2.6,
    opacity: 0.95,
    dashArray: dashQh || null,
    fillColor: color,
    fillOpacity: polygon ? 0.18 : 0
  };
}

function featureTitle(props, layer) {
  return props.tencongtrinh || props.tendoituong || props.tenduong || props.ten || props.name || layer.name;
}

function popupHtml(layer, props) {
  const baseName = featureTitle(props, layer);
  const title = capNuocPopupTitle(layer, props, baseName) || baseName;
  const waterExtra = capNuocPopupExtra(layer, props);
  let html = `<b>${escapeHtml(String(title || layer.name))}</b>`;
  if (waterExtra) {
    html += waterExtra;
    return html;
  }
  if (geomKind(layer) === 'point') {
    html += `<br>Bán kính phục vụ: ${escapeHtml(formatRadius(planRadiusM(getPlanRadii(), layer)))}`;
  }
  const bits = [];
  if (props.loai) bits.push(props.loai);
  if (props.capDuong) bits.push(props.capDuong);
  if (props.loGioi) bits.push(`lộ giới ${props.loGioi}`);
  if (props.matCat) bits.push(`mặt cắt ${props.matCat}`);
  if (bits.length) html += `<br>${escapeHtml(bits.join(' · '))}`;
  if (props.tam_thoi) {
    const scale = props.nguon_ty_le ? `1/${Number(props.nguon_ty_le).toLocaleString('vi-VN')}` : '';
    const src = [props.nguon_ten || props.nguon_do_an, props.nguon_nam, scale].filter(Boolean);
    html += `<br><small>Tạm thời. Nguồn: ${escapeHtml(src.join(' · ') || 'không rõ đồ án')}</small>`;
  } else if (!bits.length) html += `<br>${escapeHtml(layer.name)}`;
  return html;
}

async function showFile(layer, frame) {
  if (!layer.file || typeof L === 'undefined') return;
  const fc = await loadFile(layer.file);
  if (!isLayerOn(layer.id)) return;
  clearDrawn(layer.id);
  const dashQh = layer.kind === 'quy-hoach' ? '8 6' : null;
  const groups = hosts().map(m => L.geoJSON(fc, {
    renderer: L.canvas({ padding: 0.3 }),
    style: (f) => {
      const props = f.properties || {};
      const polygon = /Polygon/.test(f.geometry && f.geometry.type || '');
      return featureStyle(layer, props, { dashQh, polygon });
    },
    pointToLayer: (f, latlng) => {
      const props = f.properties || {};
      const styled = capNuocPointStyle(layer, props);
      // Điểm GT: ký hiệu TT16 khi có loại; ngành khác: giọt nước.
      return L.marker(latlng, {
        icon: htktPointIcon(layer, props, styled),
        keyboard: false,
        bubblingMouseEvents: false
      });
    },
    onEachFeature: (f, l) => {
      const props = f.properties || {};
      const plant = capNuocPlant(layer, props);
      if (props.tam_thoi) {
        const src = props.nguon_ten || props.nguon_do_an || 'đồ án';
        l.bindTooltip(`Nguồn: ${src}`, { sticky: true, opacity: 0.95 });
      } else if (plant) {
        const tip = capNuocPopupTitle(layer, props, plant.ten) || plant.ten;
        l.bindTooltip(tip, { sticky: true, direction: 'top', opacity: 0.95 });
      }
      l.bindPopup(popupHtml(layer, props));
    }
  }).addTo(m));
  drawn.set(layer.id, groups);
  if (!frame) return;
  const host = shownHost();
  const bounds = layer.bbox
    ? L.latLngBounds([layer.bbox[1], layer.bbox[0]], [layer.bbox[3], layer.bbox[2]])
    : groups[0]?.getBounds();
  if (host && bounds && bounds.isValid()) host.fitBounds(bounds, { padding: [28, 28], maxZoom: 14 });
}

function reflectBind(bind, on) {
  const el = document.getElementById(bind);
  if (!el || el.checked === on) return;
  applying = true;
  el.checked = on;
  el.dispatchEvent(new Event('change', { bubbles: true }));
  applying = false;
}

/** Lớp con GT25 vẽ bằng canvas ký hiệu (không tải raw GeoJSON). */
function gt25CanvasKind(layer) {
  if (!layer || layer.sector !== QHC25_GT_SECTOR || layer.kind !== 'quy-hoach') return '';
  if (layer.scheme && layer.scheme !== QHC25_SCHEME) return '';
  const name = String(layer.name || '');
  if (/đường bộ/i.test(name)) return 'roads';
  if (/đường sắt/i.test(name)) return 'rails';
  return '';
}

function isMapLibreEngine() {
  return typeof window !== 'undefined'
    && (window.__qhMapEngine === 'maplibre'
      || document.documentElement?.dataset?.engine === 'maplibre'
      || !!window.__maplibreProto?.map);
}

async function setGt25GisOnMapLibre(layer, on) {
  try {
    const mod = await import('./maplibre/gt25GisGl.js');
    if (!mod.gt25GisKind(layer)) return false;
    await mod.setGt25GisLayer(layer, on);
    return true;
  } catch (err) {
    console.warn('[chuyenNganh] gt25GisGl', err);
    return false;
  }
}

/** Catalog HTKT (QHPK/QHCT/QHC Giao thông, cấp nước…) trên MapLibre — parity showFile. */
async function setHtktGisOnMapLibre(layer, on, { frame = false } = {}) {
  try {
    const mod = await import('./maplibre/htktGisGl.js');
    // Tắt: luôn gỡ GeoJSON đã vẽ (kể cả khi đang ở trục C).
    if (!on) {
      if (!mod.htktGisEligible(layer)) return false;
      await mod.setHtktGisLayer(layer, false);
      return true;
    }
    // Trục C: ngành dùng PMTiles CN (axisLayers.syncCn) — không vẽ thêm GeoJSON chồng.
    if (browseState()?.axis === 'hatang') return false;
    if (!mod.htktGisEligible(layer)) return false;
    const res = await mod.setHtktGisLayer(layer, true, { frame });
    return !!res?.ok;
  } catch (err) {
    console.warn('[chuyenNganh] htktGisGl', err);
    return false;
  }
}

async function setLayerOn(layer, on, { frame = false } = {}) {
  setLayerFlag(layer.id, on);
  if (layer.bind) reflectBind(layer.bind, on);
  const canvasKind = gt25CanvasKind(layer);
  if (canvasKind) {
    // Bộ / sắt: chỉ cờ + canvas giaothong25 — không vẽ raw GIS chồng nguồn.
    clearDrawn(layer.id);
    if (!gt25HeadApplying) await refreshGt25Roads();
  } else if (!layer.bind) {
    if (!on) clearDrawn(layer.id);
    if (isMapLibreEngine()) {
      // Cầu / đầu mối / thủy GT25 trước; còn lại catalog HTKT GeoJSON (QHPK Giao thông GCS…).
      const handled = await setGt25GisOnMapLibre(layer, on);
      if (!handled) {
        const painted = await setHtktGisOnMapLibre(layer, on, { frame });
        if (on && !painted) {
          // Giữ cờ; PMTiles CN ngành (trục C) vẫn qua axisLayers.syncCn.
          console.warn('[chuyenNganh] MapLibre chưa vẽ được lớp', layer.id, layer.file);
        }
      }
    } else if (on) {
      try { await showFile(layer, frame); }
      catch (err) {
        setLayerFlag(layer.id, false);
        showToast('Không tải được lớp.', 'error');
        console.warn('Lớp', layer.file, err);
      }
    }
  }
  // Cascade group GT25: không paint giữa chừng (paintGt25Children hủy DOM con còn lại).
  if (!gt25HeadApplying) {
    paint();
    scheduleSave();
  }
}

function seedFromDom() {
  getLayers().forEach(l => { if (l.bind) setLayerFlag(l.id, !!document.getElementById(l.bind)?.checked); });
}

function scheduleSave() {
  // Không ghi trạng thái lớp / trục lên máy — mỗi lần mở trang về mặc định.
}

function searchParams() {
  if (typeof location === 'undefined') return new URLSearchParams();
  return new URLSearchParams(location.search);
}

function legendHtml(sector) {
  const dash = '<span><i></i>Hiện trạng khi lập đồ án</span><span><i class="is-dash"></i>Quy hoạch</span>';
  if (sector === 'giao-thong') {
    const roads = ['ct', 'ql', 'dt', 'dothi', 'kv'].map(id => {
      const c = ROAD_CLASSES[id];
      return `<span><i style="background:${c.color}"></i>${escapeHtml(c.short || c.label)}</span>`;
    });
    const rails = Object.values(RAIL_KINDS).map(k => `<span><i style="background:${k.color}"></i>${escapeHtml(k.short || k.label)}</span>`);
    const stages = ROAD_STAGES.map(s => `<span><i class="${s.dash ? 'is-dash' : ''}"></i>${escapeHtml(s.label)}</span>`);
    let extras = [
      `<span><i style="background:#f97316"></i>Cầu giao thông</span>`,
      `<span><i style="background:#0f766e"></i>Đường thủy</span>`,
      `<span><i style="background:#334155"></i>Nút giao / đầu mối</span>`,
      `<span><i style="background:#1d4ed8"></i>Bến · cảng · ga (TT16)</span>`
    ].join('');
    // MapLibre: chú giải TT16 theo loại (gt25GisGl).
    try {
      const fn = typeof window !== 'undefined' && window.__maplibreGt25Gis?.legendHtml;
      if (typeof fn === 'function') extras = fn();
    } catch { /* */ }
    return `<div class="cn-legend" aria-label="Chú giải giao thông">${roads.join('')}${rails.join('')}${stages.join('')}${extras}${dash}</div>`;
  }
  const color = SECTOR_COLOR[sector] || '#94a3b8';
  const label = SECTORS.find(s => s.id === sector)?.label || '';
  const drop = htktDropSvg(htktSectorLook(sector), 'htkt-drop htkt-legend-drop');
  // Cùng lớp QHC cấp nước trên trục B và trục C — chú giải không phụ thuộc trục đang mở.
  const water = sector === 'cap-nuoc' && !pipeOn ? capNuocLegendHtml() : '';
  return `<div class="cn-legend" aria-label="Chú giải ${escapeHtml(label)}"><span><i style="background:${color}"></i>Tuyến ${escapeHtml(label)}</span><span class="cn-legend-drop">${drop}Điểm công trình</span>${dash}</div>${water}`;
}

function areaOptions() {
  const current = getAreaFilter() || AREA_TP;
  const rows = [];
  const push = (area) => {
    if (!area) return;
    const key = formatKv(area);
    if (!key || rows.some(row => formatKv(row) === key)) return;
    rows.push(area.name ? area : { ...area, name: areaLabel(area) });
  };
  push(listAreas('tp')[0] || { ...AREA_TP, name: 'Toàn thành phố' });
  listAreas('dothi').forEach(push);
  listAreas('xa').forEach(push);
  push(current);
  const now = formatKv(current);
  return rows.map(area => {
    const key = formatKv(area);
    return `<option value="${escapeHtml(key)}"${key === now ? ' selected' : ''}>${escapeHtml(area.name || areaLabel(area))}</option>`;
  }).join('');
}

/** Ba droplist HTKT — gắn vào #htktToolPicks trên #layerTools. */
function pickRow(group, level) {
  const opt = (value, label, on) => `<option value="${escapeHtml(value)}"${on ? ' selected' : ''}>${escapeHtml(label)}</option>`;
  return `<label><span>Loại hạ tầng</span><select data-cn-sector-pick aria-label="Loại hạ tầng">${HTKT_GROUPS.map(s => opt(s.id, s.label, s.id === group)).join('')}</select></label>
    <label><span>Cấp QH</span><select data-cn-level-pick aria-label="Cấp quy hoạch">${FACET_LEVELS.map(l => opt(l.id, l.label, l.id === level)).join('')}</select></label>
    <label><span>Phạm vi</span><select data-cn-area-pick aria-label="Phạm vi">${areaOptions()}</select></label>`;
}

function syncGeomChecks() {
  document.querySelectorAll('#legendHtkt [data-cn-form]').forEach(el => {
    const id = el.dataset.cnForm;
    el.checked = pipeOn ? id === 'line' : !!geomOn[id];
    el.disabled = pipeOn && id !== 'line';
  });
  const note = document.getElementById('legendHtktNote');
  if (note) note.hidden = !pipeOn;
}

let synthDoc = {
  synth: [],
  gcs: [],
  qhpkHook: { id: 'qhpk-htkt', status: 'pending', layers: [], parents: [], note: 'Chưa có lớp HTKT cấp QHPK.' }
};
let pipeOn = false;
let geomOn = { point: true, line: true, polygon: true };

function rawSectorLayers(sector, level, slug) {
  if (pipeOn) {
    return PIPE_SECTORS.flatMap(sec => layersFor(sec, level, slug, { filter: false }));
  }
  return layersFor(sector, level, slug, { filter: false });
}

function synthRowsFor(sector, level, slug) {
  return (synthDoc.synth || []).filter(row => {
    if (row.level !== level) return false;
    const hit = row.scheme === slug || (row.aliases || []).includes(slug);
    if (!hit) return false;
    if (pipeOn) return !!row.pipe;
    return row.sector === sector;
  });
}

function layersByFiles(files) {
  const want = new Set(files || []);
  return getLayers().filter(layer => want.has(layer.file) || want.has(layer.id));
}

function shownSynthLayers(rows) {
  return layersByFiles([].concat(...(rows || []).map(row => row.files || [])))
    .filter(layerPassesFilter)
    .filter(layer => formAllows(layer, geomOn, pipeOn));
}

function listedForScheme(sector, level, slug) {
  const shown = rawSectorLayers(sector, level, slug).filter(layerPassesFilter).filter(layer => formAllows(layer, geomOn, pipeOn));
  const extra = shownSynthLayers(synthRowsFor(sector, level, slug));
  const seen = new Set();
  return [...shown, ...extra].filter(layer => {
    if (!layer || seen.has(layer.id)) return false;
    seen.add(layer.id);
    return true;
  });
}

function hatangSchemes(sector, level) {
  const catalog = state.projectCatalog || [];
  if (!pipeOn) return schemesForSector(sector, level, catalog);
  const seen = new Set();
  const rows = [];
  PIPE_SECTORS.forEach(sec => {
    schemesForSector(sec, level, catalog).forEach(scheme => {
      const key = `${scheme.level}|${scheme.slug}`;
      if (seen.has(key)) return;
      seen.add(key);
      rows.push(scheme);
    });
  });
  return rows;
}

function hatangLayers(sector, level) {
  const seen = new Set();
  return hatangSchemes(sector, level).flatMap(scheme => listedForScheme(sector, scheme.level, scheme.slug)).filter(layer => {
    if (seen.has(layer.id)) return false;
    seen.add(layer.id);
    return true;
  });
}

function layerRow(layer, synth) {
  const bits = [];
  if (layer.featureCount != null) bits.push(`<small>${layer.featureCount}</small>`);
  if (gcsObjectPath(layer.file)) bits.push('<small>GCS</small>');
  if (synth) bits.push(`<small>${escapeHtml(SYNTH_LABEL)}</small>`);
  return `<label class="cn-layer"><input type="checkbox" data-cn-layer="${escapeHtml(layer.id)}"${isLayerOn(layer.id) ? ' checked' : ''}><span>${escapeHtml(layer.name)}</span>${bits.join('')}</label>`;
}

function qhc25PhaseKind() {
  return columnMode() === 'HT' ? 'hien-trang' : 'quy-hoach';
}

function qhc25SectorLayers(sector, kind) {
  return layersFor(sector, QHC25_LEVEL, QHC25_SCHEME, { filter: false })
    .filter(layer => layer.kind === kind)
    .filter(layer => !isCotDenLayer(layer))
    .filter(layer => formAllows(layer, geomOn, false));
}

/** Lớp GIS giao thông qhc-hue-2045 theo phase; chỉ tải khi tick riêng. */
function qhc25GtChildLayers(kind) {
  return qhc25SectorLayers(QHC25_GT_SECTOR, kind);
}

function qhc25PhaseLayers(kind = qhc25PhaseKind()) {
  const seen = new Set();
  return QHC25_SECTORS.flatMap(sec => qhc25SectorLayers(sec.id, kind)).filter(layer => {
    if (seen.has(layer.id)) return false;
    seen.add(layer.id);
    return true;
  });
}

function qhc25RasterPhase(kind) {
  return kind === 'hien-trang' ? 'HT' : 'QH';
}

function parkGt25Block() {
  const park = document.getElementById('gt25Park');
  const block = document.querySelector('.project-gt25');
  if (park && block && block.parentElement !== park) park.appendChild(block);
}

function remountGt25Block() {
  const park = document.getElementById('gt25Park');
  const block = document.querySelector('.project-gt25');
  const mount = document.querySelector('#qhc25HtktQh [data-gt25-mount]');
  if (!block) return;
  if (mount) mount.appendChild(block);
  else if (park) park.appendChild(block);
}

function parkSpaceLabel() {
  const park = document.getElementById('qhc25SpacePark');
  const label = document.querySelector('.qhc25-space-label');
  if (park && label && label.parentElement !== park) park.appendChild(label);
}

function remountSpaceLabel() {
  const park = document.getElementById('qhc25SpacePark');
  const label = document.querySelector('.qhc25-space-label');
  const mount = document.querySelector('#qhc25HtktQh [data-qhc25-space-mount], #qhc25HtktHt [data-qhc25-space-mount]');
  if (!label) return;
  if (mount) mount.appendChild(label);
  else if (park) park.appendChild(label);
}

/** Hàng đầu cùng cấp ngành: sơ đồ không gian (QH, mặc định bật) hoặc hiện trạng không gian (HT, chỉ raster). */
function qhc25SpaceBlock(kind) {
  const phase = qhc25RasterPhase(kind);
  const rasters = rasterRowsHtml('qhc25', phase, '');
  const isQh = kind === 'quy-hoach';
  if (!isQh && !rasters) return '';
  const open = qhc25OpenSectors.has(QHC25_SPACE);
  const label = isQh ? 'Sơ đồ phát triển không gian TP' : 'Hiện trạng không gian';
  const head = isQh
    ? `<div data-qhc25-space-mount class="qhc25-space-mount"></div>`
    : `<label><input type="checkbox" data-qhc25-sector="${QHC25_SPACE}"><span>${icon(QHC25_SPACE)}${escapeHtml(label)}</span></label>`;
  // QH: ô chk_qhc25 nằm trong label mount (cùng cấp ngành, mặc định bật); nút xổ mới hiện raster thành phần.
  const body = open ? `<div class="cn-groups">${rasters || '<p class="cn-empty">Chưa có raster không gian.</p>'}</div>` : '';
  return `<div class="cn-scheme qhc25-sector qhc25-space" data-qhc25-sector-row="${QHC25_SPACE}">
    <div class="cn-scheme-row">
      ${head}
      <button type="button" class="cn-fold" data-qhc25-fold="${QHC25_SPACE}" aria-expanded="${open}">${ico(open ? 'chev-down' : 'chev-right')}</button>
    </div>
    ${body}
  </div>`;
}

function qhc25SectorBlock(sec, kind, labelOverride) {
  const rows = qhc25SectorLayers(sec.id, kind);
  const rasters = rasterRowsHtml('qhc25', qhc25RasterPhase(kind), sec.id);
  const hasRaster = rasterSectorHas('qhc25', qhc25RasterPhase(kind), sec.id);
  const isGtQh = kind === 'quy-hoach' && sec.id === QHC25_GT_SECTOR;
  // QH giao thông luôn hiện (group chk_gt25 + lớp con); ngành khác cần GIS hoặc raster.
  if (!rows.length && !hasRaster && !isGtQh) return '';
  const layersOn = rows.length ? rows.every(layer => isLayerOn(layer.id)) : true;
  const layersSome = rows.some(layer => isLayerOn(layer.id));
  const on = layersOn;
  const some = layersSome;
  const open = qhc25OpenSectors.has(sec.id);
  const label = labelOverride
    || (kind === 'hien-trang' && sec.id === QHC25_GT_SECTOR ? 'Hiện trạng giao thông' : sec.label);
  const gis = isGtQh ? '' : rows.map(layer => layerRow(layer, false)).join('');
  const body = open
    ? `<div class="cn-groups">${rasters}${isGtQh ? '<div data-gt25-mount></div>' : ''}${gis}</div>`
    : '';
  return `<div class="cn-scheme qhc25-sector" data-qhc25-sector-row="${escapeHtml(sec.id)}">
    <div class="cn-scheme-row">
      <label><input type="checkbox" data-qhc25-sector="${escapeHtml(sec.id)}"${on ? ' checked' : ''}${some && !on ? ' data-mixed="1"' : ''}><span>${icon(sec.id)}${escapeHtml(label)}</span></label>
      <button type="button" class="cn-fold" data-qhc25-fold="${escapeHtml(sec.id)}" aria-expanded="${open}">${ico(open ? 'chev-down' : 'chev-right')}</button>
    </div>
    ${body}
  </div>`;
}

function paintQhc25HtktBox(boxId, kind) {
  const box = document.getElementById(boxId);
  if (!box) return;
  if (kind === 'quy-hoach') {
    parkGt25Block();
    parkSpaceLabel();
  } else {
    parkSpaceLabel();
  }
  if (!ready) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  // Không gian đứng đầu, rồi đủ ngành HTKT cùng cấp.
  const space = qhc25SpaceBlock(kind);
  const sectors = QHC25_SECTORS.map(sec => qhc25SectorBlock(sec, kind)).filter(Boolean).join('');
  const body = `${space}${sectors}`;
  box.hidden = false;
  box.innerHTML = body || `<p class="cn-empty">Chưa có lớp hạ tầng (${escapeHtml(QHC25_PHASE_TITLE[kind] || kind)}).</p>`;
  box.querySelectorAll('[data-mixed="1"]').forEach(el => { el.indeterminate = true; });
  remountSpaceLabel();
  if (kind === 'quy-hoach') remountGt25Block();
}

function gt25ChildLayerRow(layer) {
  const kind = gt25CanvasKind(layer);
  const html = layerRow(layer, false);
  if (!kind) return html;
  return html.replace('<input type="checkbox"', `<input type="checkbox" data-gt25-canvas="${kind}"`);
}

function syncGt25Head() {
  const head = document.getElementById('chk_gt25');
  const box = document.getElementById('gt25Children');
  if (!head || !box) return;
  const kids = [...box.querySelectorAll('[data-cn-layer]')];
  if (!kids.length) {
    head.checked = false;
    head.indeterminate = false;
    head.closest('.project-layer')?.classList.toggle('is-off', true);
    return;
  }
  const on = kids.filter(k => k.checked).length;
  if (gt25HeadApplying) return;
  head.checked = on === kids.length;
  head.indeterminate = on > 0 && on < kids.length;
  head.closest('.project-layer')?.classList.toggle('is-off', on === 0);
}

function setGt25Head(on) {
  const head = document.getElementById('chk_gt25');
  const box = document.getElementById('gt25Children');
  if (!head || !box) return;
  gt25HeadApplying = true;
  head.checked = on;
  head.indeterminate = false;
  const kids = [...box.querySelectorAll('[data-cn-layer]')];
  kids.forEach((el) => {
    if (el.checked === on) return;
    el.checked = on;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  gt25HeadApplying = false;
  syncGt25Head();
  void refreshGt25Roads();
  paint();
  scheduleSave();
}

function paintGt25Children() {
  const box = document.getElementById('gt25Children');
  const btn = document.querySelector('[data-gt25-fold]');
  if (!box) return;
  if (!ready) {
    box.hidden = true;
    box.innerHTML = '';
    if (btn) {
      btn.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
    }
    return;
  }
  // Đủ lớp con QH; bộ/sắt gắn data-gt25-canvas → canvas ký hiệu, không raw GIS.
  const rows = qhc25GtChildLayers('quy-hoach');
  box.innerHTML = rows.length
    ? rows.map(layer => gt25ChildLayerRow(layer)).join('')
    : '<p class="cn-empty">Chưa có lớp quy hoạch thành phần.</p>';
  box.hidden = !gt25ChildrenOpen;
  if (btn) {
    btn.classList.toggle('open', gt25ChildrenOpen);
    btn.setAttribute('aria-expanded', String(gt25ChildrenOpen));
    btn.title = gt25ChildrenOpen ? 'Ẩn các lớp thành phần' : 'Xem các lớp thành phần';
  }
  // Head đã bật (cả cấp / URL) trước khi có DOM con → gắn lại đủ lớp con.
  const head = document.getElementById('chk_gt25');
  const kids = [...box.querySelectorAll('[data-cn-layer]')];
  if (head?.checked && kids.length && kids.every((k) => !k.checked)) {
    setGt25Head(true);
    return;
  }
  syncGt25Head();
}

function paintQhc25Htkt() {
  // Cây a/b: không gian + ngành HTKT cùng cấp; raster chuyên ngành trong từng ngành; QH giao thông gắn chk_gt25.
  paintQhc25HtktBox('qhc25HtktHt', 'hien-trang');
  paintQhc25HtktBox('qhc25HtktQh', 'quy-hoach');
  paintGt25Children();
  remountSpaceLabel();
  remountGt25Block();
  // Host cũ (nếu còn trong DOM / test) — không dùng cho UI mới.
  const legacy = document.getElementById('qhc25Htkt');
  if (legacy) {
    legacy.hidden = true;
    legacy.innerHTML = '';
  }
  // Raster độc lập tick ngành: khôi phục ô đã chọn sau khi sơn lại DOM.
  refreshQhcRasterPaint();
}

/** Lớp HTKT một đồ án (catalog), một phase; không cột đèn. */
function schemeSectorLayers(sector, level, slug, kind) {
  if (!sector || !level || !slug) return [];
  return layersFor(sector, level, slug, { filter: false })
    .filter((layer) => layer.kind === kind)
    .filter((layer) => !isCotDenLayer(layer))
    .filter((layer) => formAllows(layer, geomOn, false));
}

function projectHtktKey(slug, kind, sector) {
  return `${slug}|${kind}|${sector}`;
}

/** Accordion ngành cho đồ án nhập trên trục B (cùng markup QHC 1/25.000, không raster/chk_gt25). */
function schemeHtktSectorBlock(sec, kind, level, slug, { admin = false } = {}) {
  const rows = schemeSectorLayers(sec.id, level, slug, kind);
  if (!rows.length) return '';
  const key = projectHtktKey(slug, kind, sec.id);
  const open = projectHtktOpen.has(key);
  const on = rows.every((layer) => isLayerOn(layer.id));
  const some = rows.some((layer) => isLayerOn(layer.id));
  const label = kind === 'hien-trang' && sec.id === QHC25_GT_SECTOR ? 'Hiện trạng giao thông' : sec.label;
  const body = open
    ? `<div class="cn-groups">${rows.map((layer) => layerRow(layer, false)).join('')}</div>`
    : '';
  // Admin: bút chì sửa / thay bản vẽ net theo ngành (không hiện với user thường).
  const editBtn = admin
    ? `<button type="button" class="project-btn" data-htkt-net-edit="${escapeHtml(sec.id)}" title="Sửa / thay bản vẽ GeoJSON ngành này" aria-label="Sửa bản vẽ ${escapeHtml(label)}">${ico('pen')}</button>`
    : '';
  return `<div class="cn-scheme qhc25-sector" data-htkt-sector-row="${escapeHtml(sec.id)}">
    <div class="cn-scheme-row">
      <label><input type="checkbox" data-htkt-sector="${escapeHtml(sec.id)}"${on ? ' checked' : ''}${some && !on ? ' data-mixed="1"' : ''}><span>${icon(sec.id)}${escapeHtml(label)}</span></label>
      ${editBtn}
      <button type="button" class="cn-fold" data-htkt-fold="${escapeHtml(sec.id)}" aria-expanded="${open}">${ico(open ? 'chev-down' : 'chev-right')}</button>
    </div>
    ${body}
  </div>`;
}

/**
 * Sơn một host `.project-htkt[data-scheme-htkt]` — slug/level/kind lấy từ data-*.
 * Chỉ ngành có lớp; trống thì ẩn host (không «Chưa có» nếu đồ án đã có dòng SDD).
 */
export function paintSchemeHtkt(host) {
  if (!host) return;
  const slug = String(host.dataset.slug || '').trim();
  const level = String(host.dataset.level || '').trim();
  const kind = host.dataset.kind === 'hien-trang' ? 'hien-trang' : 'quy-hoach';
  const admin = state.currentUserRole === 'ADMIN' && !!state.authToken;
  if (!ready || !slug || !level) {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }
  const sectors = QHC25_SECTORS
    .map((sec) => schemeHtktSectorBlock(sec, kind, level, slug, { admin }))
    .filter(Boolean)
    .join('');
  if (!sectors) {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }
  host.hidden = false;
  host.innerHTML = sectors;
  host.querySelectorAll('[data-mixed="1"]').forEach((el) => { el.indeterminate = true; });
}

/** Mọi host HTKT trong danh sách đồ án trục B (sau renderList / loadLayers). */
export function paintProjectHtktHosts(root = document) {
  const scope = root && root.querySelectorAll ? root : document;
  scope.querySelectorAll('[data-scheme-htkt]').forEach((host) => paintSchemeHtkt(host));
}

function synthBlock(rows) {
  if (!rows.length) return '';
  const byDonor = new Map();
  rows.forEach(row => {
    if (!byDonor.has(row.donorScheme)) byDonor.set(row.donorScheme, { name: row.donorName, files: [] });
    byDonor.get(row.donorScheme).files.push(...(row.files || []));
  });
  return [...byDonor.values()].map(donor => {
    const layers = shownSynthLayers([{ files: [...new Set(donor.files)] }]);
    const lines = layers.length ? layers.map(layer => layerRow(layer, true)).join('') : '<p class="cn-empty">Chưa có lớp nguồn.</p>';
    return `<div class="cn-synth"><b>${escapeHtml(SYNTH_LABEL)}</b><small>Theo ${escapeHtml(donor.name || 'đồ án cùng cấp')}</small>${lines}</div>`;
  }).join('');
}

function schemeBlock(sector, levelId, scheme) {
  const all = rawSectorLayers(sector, levelId, scheme.slug);
  const poles = all.filter(isCotDenLayer);
  const shown = all.filter(layerPassesFilter).filter(layer => formAllows(layer, geomOn, pipeOn));
  const synth = synthRowsFor(sector, levelId, scheme.slug);
  const has = shown.length > 0;
  const hasSynth = synth.length > 0;
  const listed = listedForScheme(sector, levelId, scheme.slug);
  const on = listed.length > 0 && listed.every(layer => isLayerOn(layer.id));
  const some = listed.some(layer => isLayerOn(layer.id));
  const open = (has || hasSynth || poles.length > 0) && openSchemes.has(scheme.slug);
  const groups = ['hien-trang', 'quy-hoach'].map(kind => {
    const rows = shown.filter(layer => layer.kind === kind);
    if (!rows.length && !open) return '';
    const body = rows.length ? rows.map(layer => layerRow(layer, false)).join('') : '<p class="cn-empty">Chưa có lớp</p>';
    return `<div class="cn-status"><b>${KIND_LABEL[kind]}</b>${body}</div>`;
  }).join('');
  const poleNote = !shown.length && poles.length ? '<p class="cn-empty">Đã gỡ lớp cột đèn.</p>' : '';
  const badge = has ? 'Có dữ liệu' : hasSynth ? SYNTH_LABEL : 'Chưa có';
  const canOpen = has || hasSynth || poles.length > 0;
  const capHtml = (open || capOpen.has(scheme.slug)) ? capacityPanelHtml({
    schemeId: scheme.slug,
    schemeName: scheme.name,
    cap: scheme.level || levelId,
    sector,
    pipe: pipeOn
  }) : '';
  return `<div class="cn-scheme${canOpen ? '' : ' is-missing'}">
    <div class="cn-scheme-row">
      <label><input type="checkbox" data-cn-scheme="${escapeHtml(scheme.slug)}" data-cn-level="${escapeHtml(levelId)}"${on ? ' checked' : ''}${canOpen ? '' : ' disabled'}${some && !on ? ' data-mixed="1"' : ''}><span>${escapeHtml(scheme.name)}</span></label>
      <b class="cn-badge ${has || hasSynth ? 'is-on' : 'is-off'}">${escapeHtml(badge)}</b>
      ${canOpen ? `<button type="button" class="cn-fold" data-cn-fold="${escapeHtml(scheme.slug)}" aria-expanded="${open}">${ico(open ? 'chev-down' : 'chev-right')}</button>` : `<button type="button" class="cn-cap-btn" data-cs-open="${escapeHtml(scheme.slug)}" aria-expanded="${capOpen.has(scheme.slug)}">Quy mô</button>`}
    </div>
    ${open ? `<div class="cn-groups">${groups}${synthBlock(synth)}${poleNote}${capHtml}</div>` : capHtml}
  </div>`;
}


function qhpkHasCatalogLayers() {
  const { sector, level } = browseState();
  if (level !== 'QHPK') return false;
  return hatangSchemes(sector, 'QHPK').some((scheme) => listedForScheme(sector, scheme.level || 'QHPK', scheme.slug).length > 0);
}

function qhpkHookHtml() {
  if (browseState().level !== 'QHPK') return '';
  // Đã có lớp HTKT trong catalog: không hiện note «Chưa có» (xem hồ sơ đủ ngành trên trục B).
  if (qhpkHasCatalogLayers()) return '';
  const hook = synthDoc.qhpkHook || {};
  const extra = qhpkLayersFromHook(hook).map(layer => {
    const known = getLayers().find(row => row.file === layer.file || row.id === layer.id);
    return known ? layerRow(known, false) : `<p class="cn-layer"><span>${escapeHtml(layer.name || 'Lớp')}</span><small>Chưa gắn</small></p>`;
  }).join('');
  if (!extra && !(hook.note || '').trim()) return '';
  return `<div id="qhpkHtktHook" data-htkt-hook="${escapeHtml(hook.id || 'qhpk-htkt')}"><p class="cn-empty">${escapeHtml(hook.note || 'Chưa có lớp HTKT cấp QHPK.')}</p>${extra}</div>`;
}

function paintHaTang() {
  const box = document.getElementById('browseNganh');
  if (!box || browseState().axis !== 'hatang') {
    syncCapNuoc(false);
    return;
  }
  const { sector, level } = browseState();
  const scroller = box.querySelector('.cn-body');
  const top = scroller ? scroller.scrollTop : 0;
  const group = pipeOn ? 'tong-hop-duong-ong' : sector;
  const schemes = hatangSchemes(sector, level);
  const picksHost = document.getElementById('htktToolPicks');
  if (picksHost) picksHost.innerHTML = pickRow(group, level);
  box.innerHTML = `${qhpkHookHtml()}
    <div class="cn-body">
      ${sector === 'cap-nuoc' && !pipeOn ? capNuocDossierHtml() : ''}
      <div class="cn-schemes">${schemes.length ? schemes.map(s => schemeBlock(sector, s.level, s)).join('') : '<p class="cn-empty">Chưa có đồ án ở cấp này.</p>'}</div>
    </div>`;
  box.querySelectorAll('[data-mixed="1"]').forEach(el => { el.indeterminate = true; });
  const next = box.querySelector('.cn-body');
  if (next) next.scrollTop = top;
  syncGeomChecks();
  syncCapNuoc(sector === 'cap-nuoc' && !pipeOn);
}

function paintBase(axisId, hostId, sector) {
  const host = document.getElementById(hostId);
  if (!host) return;
  const rows = baseLayers({ axis: axisId, sector, filter: true });
  if (!rows.length) { host.innerHTML = ''; return; }
  host.innerHTML = `<h3 class="axis-base-title">Dữ liệu hiện trạng</h3>${rows.map(l => `<label class="cn-layer"${l.hint ? ` title="${escapeHtml(l.hint)}"` : ''}><input type="checkbox" data-cn-layer="${escapeHtml(l.id)}"${isLayerOn(l.id) ? ' checked' : ''}><span>${escapeHtml(l.name)}</span></label>`).join('')}`;
}

function paintAdmin() {
  const scope = document.getElementById('axisScopeAdmin');
  if (scope) scope.textContent = `Phạm vi: ${areaLabel(getAreaFilter() || AREA_TP)}`;
  paintAdminList();
}

const POP_FMT = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const KM_FMT = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DVHC_TIP_OPTS = { sticky: true, direction: 'top', offset: [0, -8], className: 'ua-tip', opacity: 1 };

function statText(value, fmt) {
  return value == null || !Number.isFinite(Number(value)) ? '—' : fmt.format(Number(value));
}

function adminTabId() {
  return document.querySelector('[data-admin-tab].active')?.dataset.adminTab
    || document.querySelector('[data-admin-tab][aria-selected="true"]')?.dataset.adminTab
    || 'dvhc';
}

let adminScoreOn = false;

export function isAdminScoreOn() {
  return adminScoreOn;
}

function adminScoreScope() {
  return adminTabId() === 'dothi' ? 'urban' : 'xa';
}

function syncAdminPanes() {
  const tab = adminTabId() === 'dothi' ? 'dothi' : 'dvhc';
  const score = adminScoreOn;
  document.querySelectorAll('[data-admin-pane]').forEach((pane) => {
    const id = pane.dataset.adminPane;
    if (score) pane.hidden = id !== 'chamdiem';
    else pane.hidden = id !== tab;
  });
  const btn = document.getElementById('btnAdminChamDiem');
  if (btn) {
    const onAxis = browseState().axis === 'hanhchinh';
    btn.hidden = !onAxis;
    btn.setAttribute('aria-pressed', String(!!(onAxis && adminScoreOn)));
    btn.classList.toggle('active', !!(onAxis && adminScoreOn));
  }
}

/** Bật/tắt chức năng Chấm điểm trong tab ĐVHC hoặc Hệ thống đô thị đang mở. */
export function setAdminScoreOn(on) {
  adminScoreOn = !!on && browseState().axis === 'hanhchinh';
  if (adminScoreOn) setChamDiemOpen(true, { scope: adminScoreScope() });
  else setChamDiemOpen(false);
  syncAdminPanes();
  syncAdminBrowseClass();
  syncAdminClassMaps();
  paintForeignAxes();
}

/** Tab Đơn vị hành chính đang mở trên trục A — bấm bản đồ chọn xã, không sang B. */
export function isDvhcBrowse() {
  return browseState().axis === 'hanhchinh' && adminTabId() === 'dvhc' && !adminScoreOn;
}

/** Tab Hệ thống đô thị trên trục A — bấm bản đồ chọn theo ranh đô thị. */
export function isDothiBrowse() {
  return browseState().axis === 'hanhchinh' && adminTabId() === 'dothi' && !adminScoreOn;
}

function syncAdminBrowseClass() {
  document.body.classList.toggle('dvhc-browse', isDvhcBrowse());
  document.body.classList.toggle('dothi-browse', isDothiBrowse());
  if (!isDvhcBrowse()) hideDvhcTip();
}

function dvhcTipHtml(name) {
  const stats = name === DVHC_CITY.name ? DVHC_CITY : dvhcOf(name);
  const pop = statText(stats && stats.pop, POP_FMT);
  const km = statText(stats && stats.km2, KM_FMT);
  return `<b class="ua-tip-name">${escapeHtml(name)}</b><br>Dân số: ${escapeHtml(pop)} · ${escapeHtml(km)} km²`;
}

let dvhcTip = null;

function showDvhcTip(latlng, name) {
  if (!map || !latlng || !name || typeof L === 'undefined') return;
  if (!dvhcTip) dvhcTip = L.tooltip(DVHC_TIP_OPTS);
  dvhcTip.setContent(dvhcTipHtml(name));
  dvhcTip.setLatLng(latlng);
  if (!map.hasLayer(dvhcTip)) map.openTooltip(dvhcTip);
}

function hideDvhcTip() {
  if (dvhcTip && map?.hasLayer(dvhcTip)) map.closeTooltip(dvhcTip);
}

/** Tên phường/xã đang chọn trên tab ĐVHC (không gồm Thành phố Huế). Shift+click thêm/bớt. */
let selectedDvhcNames = [];

/** Cột sắp xếp danh sách ĐVHC (không gồm hàng TP Huế). */
let dvhcSortKey = 'name';
let dvhcSortDir = 1;

const LOAI_SORT_RANK = { I: 1, II: 2, III: 3, 'PĐ III': 4 };

export function getSelectedDvhcNames() {
  return selectedDvhcNames.slice();
}

export function clearDvhcMulti({ paint = true } = {}) {
  if (!selectedDvhcNames.length) return;
  selectedDvhcNames = [];
  if (paint) paintAdminList();
  document.dispatchEvent(new CustomEvent('qh:dvhc-multi', { detail: [] }));
}

/**
 * Chọn đơn vị hành chính. shift=true: thêm/bớt phường/xã (giống chọn nhiều lô QH).
 * ≥ 2 đơn vị: tô nhiều ranh, phạm vi lọc về toàn TP, phát sự kiện qh:dvhc-multi.
 */
export function selectDvhcName(name, { tipAt, zoom = true, shift = false } = {}) {
  if (!name) return false;

  if (name === DVHC_CITY.name) {
    selectedDvhcNames = [];
    setAreaFilter({ ...AREA_TP }, 'user');
    if (zoom) focusWard(DVHC_CITY.name);
    if (tipAt) showDvhcTip(tipAt, name);
    paintAdminList();
    document.dispatchEvent(new CustomEvent('qh:dvhc-multi', { detail: [] }));
    requestAnimationFrame(() => {
      document.querySelector('#axisWardList .axis-area.active')?.scrollIntoView({ block: 'nearest' });
    });
    return true;
  }

  if (shift) {
    const i = selectedDvhcNames.indexOf(name);
    if (i >= 0) selectedDvhcNames.splice(i, 1);
    else selectedDvhcNames.push(name);
    if (!selectedDvhcNames.length) {
      return selectDvhcName(DVHC_CITY.name, { tipAt, zoom, shift: false });
    }
  } else {
    selectedDvhcNames = [name];
  }

  if (selectedDvhcNames.length === 1) {
    const only = selectedDvhcNames[0];
    setAreaFilter({ type: 'xa', code: areaCodeFromName(only), parent: 'TP' }, 'user');
    if (zoom) focusWard(only);
    if (tipAt) showDvhcTip(tipAt, only);
  } else {
    hideDvhcTip();
    setAreaFilter({ ...AREA_TP }, 'user');
    state.selectedWard = DVHC_CITY.name;
    const wardSelector = document.getElementById('wardSelector');
    if (wardSelector) wardSelector.value = DVHC_CITY.name;
    const axisASelector = document.getElementById('axisAWardSelector');
    if (axisASelector) axisASelector.value = DVHC_CITY.name;
    highlightWardNames(selectedDvhcNames, { fitView: zoom });
    renderGroupedPoints();
    void refreshHeatmapOnly();
  }

  paintAdminList();
  document.dispatchEvent(new CustomEvent('qh:dvhc-multi', { detail: selectedDvhcNames.slice() }));
  requestAnimationFrame(() => {
    const tip = selectedDvhcNames[selectedDvhcNames.length - 1];
    [...document.querySelectorAll('#axisWardList .axis-area[data-name]')]
      .find(el => el.dataset.name === tip)
      ?.scrollIntoView({ block: 'nearest' });
  });
  return true;
}

/** Đổi tab Đơn vị hành chính / Hệ thống đô thị trên trục A (đồng bộ class browse). */
export function ensureAdminTab(id) {
  if (!id || id === 'chamdiem') return;
  if (adminTabId() === id) {
    syncAdminBrowseClass();
    syncAdminPanes();
    return;
  }
  document.querySelector(`[data-admin-tab="${id}"]`)?.click();
}

/** Bấm nền khi đang tab ĐVHC: chọn đơn vị tại điểm, phóng tới, hiện dân số / diện tích. */
export function consumeDvhcMapClick(latlng, ev) {
  if (!isDvhcBrowse() || !latlng) return false;
  const name = wardNameAt(latlng.lat, latlng.lng);
  const shift = isShiftClick(ev);
  if (!name) {
    selectDvhcName(DVHC_CITY.name, { tipAt: latlng, shift: false });
    return true;
  }
  selectDvhcName(name, { tipAt: latlng, shift });
  return true;
}

function onDvhcMouseMove(e) {
  if (!isDvhcBrowse()) { hideDvhcTip(); return; }
  if (e?.originalEvent?.target?.closest?.('.leaflet-interactive')) { hideDvhcTip(); return; }
  const name = e?.latlng ? wardNameAt(e.latlng.lat, e.latlng.lng) : null;
  if (!name) { hideDvhcTip(); return; }
  showDvhcTip(e.latlng, name);
}

function dvhcLoaiRank(label, htMode) {
  const marks = wardMarks(label);
  const v = htMode ? marks.ht : marks.plan;
  return LOAI_SORT_RANK[v] ?? 99;
}

function sortDvhcWards(wards, htMode) {
  const dir = dvhcSortDir;
  const key = dvhcSortKey;
  return wards.slice().sort((a, b) => {
    let cmp = 0;
    if (key === 'pop') {
      cmp = (Number(dvhcOf(a.name)?.pop) || 0) - (Number(dvhcOf(b.name)?.pop) || 0);
    } else if (key === 'km') {
      cmp = (Number(dvhcOf(a.name)?.km2) || 0) - (Number(dvhcOf(b.name)?.km2) || 0);
    } else if (key === 'loai') {
      cmp = dvhcLoaiRank(a.name, htMode) - dvhcLoaiRank(b.name, htMode);
      if (!cmp) cmp = a.name.localeCompare(b.name, 'vi');
    } else {
      cmp = shortPlaceName(a.name).localeCompare(shortPlaceName(b.name), 'vi')
        || a.name.localeCompare(b.name, 'vi');
    }
    return cmp * dir;
  });
}

function paintAdminList() {
  const wardsHost = document.getElementById('axisWardList');
  const tools = document.getElementById('axisAreaTools');
  if (!wardsHost) return;
  const top = wardsHost.scrollTop;
  const current = formatKv(getAreaFilter() || AREA_TP);
  const q = foldQuery(layerQuery);
  const hit = (...parts) => !q || parts.some(p => foldQuery(p).includes(q));
  const htMode = columnMode() === 'HT';
  const lvCell = (text, title) => {
    const muted = text === '—';
    const tip = title ? ` title="${escapeHtml(title)}"` : '';
    return `<span class="axis-lv${muted ? ' is-muted' : ''}"${tip}>${escapeHtml(text)}</span>`;
  };
  const button = (area, label, num) => {
    const kv = formatKv(area);
    const multi = selectedDvhcNames.length > 0;
    const on = area.type === 'tp'
      ? (!multi && kv === current)
      : (multi ? selectedDvhcNames.includes(label) : kv === current);
    const stats = area.type === 'tp' ? DVHC_CITY : dvhcOf(label);
    const pop = statText(stats && stats.pop, POP_FMT);
    const km = statText(stats && stats.km2, KM_FMT);
    const marks = wardMarks(label);
    const shown = shortPlaceName(label);
    const nameHtml = num ? `${num}. ${escapeHtml(shown)}` : escapeHtml(shown);
    const bits = [`${label}: dân số ${pop}, diện tích ${km} km²`];
    if (marks.ht !== '—') bits.push(`HT ${marks.ht}${marks.htTitle ? ` (${marks.htTitle})` : ''}`);
    if (marks.plan !== '—') bits.push(`2030 ${marks.plan}${marks.planTitle ? ` (${marks.planTitle})` : ''}`);
    if (marks.note) bits.push(`Ghi chú: ${marks.note}`);
    const loai = htMode ? lvCell(marks.ht, marks.htTitle) : lvCell(marks.plan, marks.planTitle);
    return `<button type="button" class="axis-area axis-dvhc${area.type === 'tp' ? ' axis-area-city' : ''}${on ? ' active' : ''}" data-kv="${escapeHtml(kv)}" data-name="${escapeHtml(label)}" aria-pressed="${on}" title="${escapeHtml(bits.join('. '))}"><span class="axis-area-name">${nameHtml}</span><span class="axis-area-pop">${escapeHtml(pop)}</span><span class="axis-area-km">${escapeHtml(km)}</span>${loai}</button>`;
  };
  const sortBtn = (key, cls, label, title) => {
    const on = dvhcSortKey === key;
    const tip = title ? ` title="${escapeHtml(title)}"` : '';
    const pressed = on ? 'true' : 'false';
    return `<button type="button" class="axis-sort ${cls}${on ? ' is-on' : ''}" data-dvhc-sort="${key}" aria-pressed="${pressed}"${tip}>${escapeHtml(label)}</button>`;
  };
  const wards = sortDvhcWards(listAreas('xa'), htMode);
  const tp = listAreas('tp')[0] || { ...AREA_TP, name: DVHC_CITY.name };
  const loaiTip = htMode
    ? 'Loại HT — trình độ phát triển đô thị hiện trạng theo QĐ 614'
    : 'Loại 2030 — trình độ định hướng đến 2030 theo QĐ 756';
  const head = `<div class="axis-area-head axis-dvhc">${
    sortBtn('name', 'axis-area-name', 'Đơn vị hành chính', 'Sắp xếp theo tên')
  }${
    sortBtn('pop', 'axis-area-pop', 'Dân số (ng)', 'Sắp xếp theo dân số')
  }${
    sortBtn('km', 'axis-area-km', 'DT (km2)', 'Sắp xếp theo diện tích')
  }${
    sortBtn('loai', 'axis-lv', 'Loại', loaiTip)
  }</div>`;
  const rows = [head];
  if (hit(DVHC_CITY.name, shortPlaceName(DVHC_CITY.name), tp.name, 'TP')) {
    rows.push(button({ ...tp, type: 'tp' }, DVHC_CITY.name, null));
  }
  let n = 0;
  wards.forEach((area) => {
    if (!hit(area.name, shortPlaceName(area.name), area.code)) return;
    rows.push(button(area, area.name, ++n));
  });
  const onlyHead = rows.length === 1;
  const footNote = htMode ? 'Theo QĐ 614; loại trước chuyển tiếp' : PLAN_FOOT;
  const foot = `<p class="axis-qd-foot">${escapeHtml(footNote)}</p>`;
  wardsHost.innerHTML = (onlyHead ? (q ? '<p class="cn-empty">Không khớp</p>' : rows[0]) : rows.join('')) + foot;
  wardsHost.scrollTop = top;
  if (tools) tools.innerHTML = '';
  filterGp();
}

function archItems() {
  return kienTruc?.congTrinh?.items || [];
}

function archDecision() {
  return kienTruc?.congTrinh?.quyetDinh || null;
}

function archCite() {
  const qd = archDecision();
  if (!qd?.so) return '';
  return `QĐ ${qd.so}${qd.ngay ? ` ngày ${qd.ngay}` : ''}${qd.coQuan ? ` · ${qd.coQuan}` : ''}`;
}

function archByKey(id) {
  return archItems().find(it => it.id === id) || null;
}

function clearArchLayers() {
  archGroups.forEach(g => g.remove());
  archGroups = [];
  archById.clear();
}

function archAdmin() {
  return state.currentUserRole === 'ADMIN' && !!state.authToken;
}

function ensureArchTep() {
  if (archTep || archTepTask) return;
  archTepTask = fetch('/gcs/kien-truc/ct-phap/tep.json', { cache: 'no-store' })
    .then(res => (res.ok ? res.json() : null))
    .catch(() => null)
    .then(doc => {
      archTep = doc && typeof doc === 'object' && !Array.isArray(doc) ? doc : { v: 1, anh: {} };
      if (!archTep.anh || typeof archTep.anh !== 'object') archTep.anh = {};
      if (browseState().axis === 'kientruc') paintKienTruc();
    });
}

function archPhotos(id) {
  const list = archTep?.anh?.[id];
  return Array.isArray(list) ? list.filter(p => p && p.n >= 1 && p.n <= 3 && p.ext) : [];
}

function archPhotoUrl(id, photo) {
  const at = photo.at ? `?v=${encodeURIComponent(photo.at)}` : '';
  return `/gcs/kien-truc/ct-phap/anh/${id}-${photo.n}.${photo.ext}${at}`;
}

function archPdfUrl() {
  if (!archTep?.quyetDinh) return '';
  const at = archTep.quyetDinh.at ? `?v=${encodeURIComponent(archTep.quyetDinh.at)}` : '';
  return `/gcs/kien-truc/ct-phap/qd-1152.pdf${at}`;
}

function restyleArchMarkers() {
  archById.forEach((list, id) => {
    const picked = id === archPicked;
    list.forEach(marker => {
      marker.getElement()?.classList.toggle('is-picked', picked);
      marker.setZIndexOffset(picked ? 500 : 0);
    });
  });
}

function watchArchZoom(m) {
  if (m._archZoom) return;
  m._archZoom = true;
  const paint = () => m.getContainer().classList.toggle('arch-pins-far', m.getZoom() < 16);
  m.on('zoomend', paint);
  paint();
}

function syncArchMarkersGl() {
  const mlMap = typeof window !== 'undefined' && window.__maplibreProto?.map;
  try {
    if (!mlMap?.getLayer?.('axis-arch-circle')) return;
  } catch {
    return;
  }
  const onAxis = browseState().axis === 'kientruc';
  const items = archItems().filter((it) => !archHidden.has(it.id));
  const ids = items.map((it) => it.id);
  try {
    mlMap.setFilter('axis-arch-circle', ids.length
      ? ['in', ['get', 'id'], ['literal', ids]]
      : ['==', ['get', 'id'], '__none__']);
    mlMap.setLayoutProperty(
      'axis-arch-circle',
      'visibility',
      onAxis && ids.length ? 'visible' : 'none'
    );
  } catch { /* */ }
}

export function syncArchMarkers() {
  clearArchLayers();
  syncArchMarkersGl();
  if (browseState().axis !== 'kientruc' || typeof L === 'undefined' || !map) return;
  const items = archItems().filter(it => !archHidden.has(it.id));
  hosts().forEach(m => {
    watchArchZoom(m);
    const group = L.layerGroup();
    items.forEach(item => {
      const lat = Number(item.lat);
      const lng = Number(item.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      const picked = item.id === archPicked;
      const marker = L.marker([lat, lng], {
        icon: L.divIcon({
          className: `arch-pin${picked ? ' is-picked' : ''}`,
          html: `<div class="arch-pin-wrap">${ARCH_DROP}<span class="arch-pin-name">${escapeHtml(item.ten || '')}</span></div>`,
          iconSize: [160, 88],
          iconAnchor: [80, 30]
        }),
        zIndexOffset: picked ? 500 : 0
      });
      marker.on('click', () => { if (!isMapDragClick()) revealArch(item.id); });
      const list = archById.get(item.id) || [];
      list.push(marker);
      archById.set(item.id, list);
      group.addLayer(marker);
    });
    group.addTo(m);
    archGroups.push(group);
  });
}

function archPhotoStrip(item) {
  const photos = archPhotos(item.id);
  if (!photos.length) return '';
  const cells = photos.map(photo => {
    const url = archPhotoUrl(item.id, photo);
    const del = archAdmin()
      ? `<button type="button" class="arch-photo-del" data-arch-photo-del="${escapeHtml(item.id)}:${photo.n}" title="Gỡ ảnh" aria-label="Gỡ ảnh">${ico('close')}</button>`
      : '';
    return `<span class="arch-photo"><button type="button" class="arch-photo-open" data-arch-photo-open="${escapeHtml(url)}" data-arch-photo-title="${escapeHtml(item.ten || '')}" title="Xem ảnh"><img src="${escapeHtml(url)}" alt="${escapeHtml(item.ten || '')}"></button>${del}</span>`;
  }).join('');
  return `<div class="arch-photos">${cells}</div>`;
}

function archWard(name) {
  const s = String(name || '').trim();
  if (s.startsWith('Phường ')) return `phường ${s.slice(7)}`;
  if (s.startsWith('Xã ')) return `xã ${s.slice(3)}`;
  return s;
}

function archPlace(item) {
  const ward = archWard(item.phuong);
  const street = String(item.diaChi || '').trim();
  if (!ward) return street;
  if (street.toLowerCase().includes(ward.toLowerCase())) return street;
  return street ? `${street}, ${ward}` : ward;
}

function archDossier(item) {
  const rows = [
    ['Địa điểm', archPlace(item)],
    ['Cơ quan quản lý', item.coQuan],
    ['Quy mô', item.quyMo],
    ['Năm xây dựng', item.namXayDung],
    ['Chất lượng', item.chatLuong],
    ['Xếp hạng di tích', item.xepHang],
    ['Ghi chú', item.ghiChu]
  ].filter(([, value]) => value);
  const body = rows.map(([label, value]) => `<div class="project-dossier-row"><span class="project-dossier-label">${escapeHtml(label)}</span><span class="project-dossier-meta">${escapeHtml(value)}</span></div>`).join('');
  return `<div class="project-dossier">${body}</div>`;
}

function archRow(item) {
  const on = !archHidden.has(item.id);
  const open = archOpen.has(item.id);
  const picked = item.id === archPicked;
  const blob = [item.ten, archPlace(item), item.coQuan, item.xepHang, item.namXayDung, item.chatLuong, archCite()].filter(Boolean).join(' ');
  const photoBtn = archAdmin()
    ? `<label class="project-btn" data-arch-pick="anh" title="Tải ảnh công trình, tối đa 3 ảnh, mỗi ảnh 2 MB">${ico('camera')}<input class="arch-file" type="file" accept="image/jpeg,image/png,image/webp" multiple data-arch-photo="${escapeHtml(item.id)}" tabindex="-1"></label>`
    : '';
  return `<div class="project-row${on ? '' : ' is-off'}${picked ? ' is-picked' : ''}" data-arch-text="${escapeHtml(blob)}">
      <label class="project-name" title="${escapeHtml([item.ten, archPlace(item)].filter(Boolean).join(' — '))}">
        <input type="checkbox" data-arch="${escapeHtml(item.id)}"${on ? ' checked' : ''} title="Hiện công trình trên bản đồ"><span data-arch-focus="${escapeHtml(item.id)}">${item.stt}. ${escapeHtml(item.ten || item.id)}</span></label>
      <span class="project-tools">
        ${photoBtn}
        <button type="button" class="project-btn project-expand${open ? ' open' : ''}" data-arch-expand="${escapeHtml(item.id)}" title="${open ? 'Ẩn' : 'Xem'} thông tin công trình" aria-label="Thông tin công trình" aria-expanded="${open}">${ico('chev-down')}</button>
      </span>
    </div>${archPhotoStrip(item)}${open ? archDossier(item) : ''}`;
}

// Không dùng scrollIntoView: nó cuộn cả khung cha overflow:hidden và dễ kéo lệch xuống dock Lớp nền.
let archFileScrollHold = null;

function archScrollSnap() {
  return {
    list: document.getElementById('axisKienTruc')?.scrollTop || 0,
    pane: document.getElementById('layerPaneKienTruc')?.scrollTop || 0,
    base: document.getElementById('layerPaneBase')?.scrollTop || 0,
    env: document.getElementById('layerPaneEnv')?.scrollTop || 0
  };
}

function restoreArchScroll(snap) {
  if (!snap) return;
  const list = document.getElementById('axisKienTruc');
  const pane = document.getElementById('layerPaneKienTruc');
  const base = document.getElementById('layerPaneBase');
  const env = document.getElementById('layerPaneEnv');
  if (list) list.scrollTop = snap.list;
  if (pane) pane.scrollTop = snap.pane;
  if (base) base.scrollTop = snap.base;
  if (env) env.scrollTop = snap.env;
}

function holdArchFileScroll() {
  archFileScrollHold = archScrollSnap();
}

function applyArchFileScrollHold() {
  if (!archFileScrollHold) return;
  restoreArchScroll(archFileScrollHold);
  requestAnimationFrame(() => restoreArchScroll(archFileScrollHold));
}

function takeArchFileScrollHold() {
  const snap = archFileScrollHold || archScrollSnap();
  archFileScrollHold = null;
  return snap;
}

function isArchFilePick(el) {
  return !!el?.closest?.('[data-arch-pick], [data-arch-photo], [data-arch-pdf-file], .arch-file');
}

function scrollArchNearest(el) {
  if (!el) return;
  let box = el.parentElement;
  while (box && box !== document.body) {
    if (box.id === 'rpDock' || box.classList?.contains('rp-dock')) return;
    if (box.id === 'rightPanel' || box.classList?.contains('right-panel') || box.classList?.contains('rp-body')) {
      box = box.parentElement;
      continue;
    }
    const oy = getComputedStyle(box).overflowY;
    if (box.scrollHeight > box.clientHeight + 1 && /(auto|scroll)/.test(oy)) break;
    box = box.parentElement;
  }
  if (!box || box === document.body) return;
  const b = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  if (r.top < b.top) box.scrollTop += r.top - b.top - 4;
  else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom + 4;
}

export function revealArch(id) {
  const item = archByKey(id);
  if (!item) return;
  archPicked = id;
  archTab = 'congtrinh';
  archOpen.add(id);
  if (item.nhom) archClosed.delete(item.nhom);
  document.body.classList.remove('right-collapsed');
  paintKienTruc();
  const showInfo = () => {
    const row = document.querySelector(`#axisKienTruc [data-arch-focus="${CSS.escape(id)}"]`)?.closest('.project-row');
    const next = row?.nextElementSibling;
    const target = next && (next.classList.contains('arch-photos') || next.classList.contains('project-dossier')) ? next : row;
    scrollArchNearest(target);
  };
  showInfo();
  requestAnimationFrame(showInfo);
  restyleArchMarkers();
}

export function focusArch(id) {
  const item = archByKey(id);
  if (!item) return;
  const wasHidden = archHidden.has(id);
  archHidden.delete(id);
  archPicked = id;
  archTab = 'congtrinh';
  if (item.nhom) archClosed.delete(item.nhom);
  paintKienTruc();
  if (wasHidden) syncArchMarkers();
  else restyleArchMarkers();
  const lat = Number(item.lat);
  const lng = Number(item.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    try {
      // MapLibre-aware (flyToVisibleGl); Leaflet dùng cùng API khi có map.
      flyToVisible([lat, lng], 17, { animate: true, duration: 0.8 });
    } catch (err) {
      console.warn('Không phóng tới công trình', err);
    }
  }
  const row = document.querySelector(`#axisKienTruc [data-arch-focus="${CSS.escape(id)}"]`)?.closest('.project-row');
  scrollArchNearest(row);
}

async function loadQcData() {
  const pull = async (file) => {
    try {
      const res = await fetch(new URL(file, document.baseURI).href);
      if (!res.ok) return null;
      return await res.json();
    } catch { return null; }
  };
  const [pv, lc] = await Promise.all([
    qcPhamVi ? Promise.resolve(qcPhamVi) : pull('data/kien-truc/quy-che-pham-vi.json'),
    qcLoaiCt ? Promise.resolve(qcLoaiCt) : pull('data/kien-truc/quy-che-loai-ct.json')
  ]);
  if (pv) qcPhamVi = pv;
  if (lc) qcLoaiCt = lc;
}

function qcGetFirstPage(str) {
  if (!str) return 5;
  const m = String(str).match(/\d+/);
  return m ? parseInt(m[0], 10) : 5;
}

function buildNhaORienLeQuickTable(chiTieu) {
  const rows = (chiTieu || []).filter(ct => ct.maLoai === 'L01' && ct.nhom === 'Khoảng lùi / tầng cao');
  if (!rows.length) return '';
  return `<div class="qc-ct-sec">
    <strong>Bảng tra nhanh — Nhà ở riêng lẻ theo lộ giới (Bảng 2 Phụ lục 4)</strong>
    <p class="qc-note-label">Tóm tắt tham khảo — xem Phụ lục 4 để tra cứu chính xác</p>
    <div class="qc-scroll-x"><table class="qc-chi-tieu-table qc-table-quick">
      <colgroup><col class="qc-col-duong"><col class="qc-col-tang"><col class="qc-col-lui"><col class="qc-col-trang"></colgroup>
      <thead><tr><th>Bề rộng đường</th><th>Chiều cao</th><th>Khoảng lùi</th><th>Trang</th></tr></thead>
      <tbody>${rows.map(ct => {
        const v = ct.giaTri || '';
        const tangCao = (() => { const m = v.match(/≤(\d+)\s*tầng/); return m ? `≤${m[1]} tầng` : v.split(';')[0].replace(/Lùi.*/, '').trim(); })();
        const lui = v.includes('Lùi') ? v.replace(/.*?(Lùi)/, '$1').split(';')[0].trim() : '—';
        return `<tr>
          <td>${escapeHtml(ct.chiTieu.replace('Bảng 2 PL4 — ', ''))}</td>
          <td>${escapeHtml(tangCao)}</td>
          <td>${escapeHtml(lui)}</td>
          <td><button type="button" class="qc-link" data-qc-printed-page="${ct.trangPDF}">tr.${ct.trangPDF}</button></td>
        </tr>`;
      }).join('')}
      </tbody>
    </table></div>
  </div>`;
}

function buildQcLoaiCtPane() {
  if (!qcLoaiCt) return '<p class="cn-empty">Đang tải dữ liệu…</p>';
  const q = qcSearch.trim().toLowerCase();
  const items = qcLoaiCt.items || [];
  const nhomList = qcLoaiCt.nhom || [];
  const chiTieu = qcLoaiCt.chiTieu || [];

  if (qcSelLoai) {
    const loai = items.find(it => it.id === qcSelLoai);
    if (!loai) return '<p class="cn-empty">Không tìm thấy loại công trình.</p>';
    const myChiTieu = chiTieu.filter(ct => ct.maLoai === loai.id);
    const chiTieuHtml = myChiTieu.length
      ? `<div class="qc-ct-sec"><strong>Chỉ tiêu định lượng</strong>
          <div class="qc-scroll-x"><table class="qc-chi-tieu-table qc-table-chitieu">
            <colgroup><col class="qc-col-nhom"><col class="qc-col-giatri"><col class="qc-col-dk"><col class="qc-col-trang"></colgroup>
            <thead><tr><th>Nhóm / Chỉ tiêu</th><th>Giá trị</th><th>Điều kiện</th><th>Trang</th></tr></thead>
            <tbody>${myChiTieu.map(ct => `<tr>
              <td><strong>${escapeHtml(ct.nhom)}</strong>: ${escapeHtml(ct.chiTieu)}</td>
              <td>${escapeHtml(ct.giaTri)}</td>
              <td>${escapeHtml(ct.dieuKien || '—')}</td>
              <td><button type="button" class="qc-link" data-qc-printed-page="${ct.trangPDF}">tr.${ct.trangPDF}</button></td>
            </tr>`).join('')}
            </tbody>
          </table></div>
        </div>`
      : '';
    const nhomLabel = nhomList.find(n => n.id === loai.nhom)?.ten || loai.nhom || '';
    const pvRefs = (loai.phamViZ || []).slice(0, 5).map(z => `<code class="qc-pv-tag">${escapeHtml(z)}</code>`).join(' ');
    const quickTable = loai.id === 'L01' ? buildNhaORienLeQuickTable(chiTieu) : '';
    return `<div class="qc-lct-detail">
      <button type="button" class="qc-lct-back" data-qc-sel-loai="">← Quay lại danh sách</button>
      <div class="qc-lct-header">
        <span class="qc-lct-id">${escapeHtml(loai.id)}</span>
        <h4 class="qc-lct-name">${escapeHtml(loai.ten)}</h4>
        <span class="qc-lct-nhom">${escapeHtml(nhomLabel)}</span>
      </div>
      <div class="qc-lct-ref">
        <code>${escapeHtml(loai.dieuKhoan)}</code>
        · <button type="button" class="qc-link" data-qc-printed-page="${qcGetFirstPage(loai.trangPDF)}">tr.${escapeHtml(loai.trangPDF)}</button>
      </div>
      ${loai.chiTieuText ? `<div class="qc-ct-sec"><strong>Chỉ tiêu chính:</strong> <span>${escapeHtml(loai.chiTieuText)}</span></div>` : ''}
      <div class="qc-lct-tomtat">${escapeHtml(loai.tomTat)}</div>
      ${pvRefs ? `<div class="qc-lct-pvref">Vùng liên quan: ${pvRefs}</div>` : ''}
      ${chiTieuHtml}
      ${quickTable}
    </div>`;
  }

  const filteredItems = q
    ? items.filter(it =>
        (it.ten || '').toLowerCase().includes(q) ||
        (it.nhom || '').toLowerCase().includes(q) ||
        (it.dieuKhoan || '').toLowerCase().includes(q) ||
        (it.tomTat || '').toLowerCase().includes(q) ||
        (it.chiTieuText || '').toLowerCase().includes(q)
      )
    : items;
  if (!filteredItems.length) return '<p class="cn-empty">Không tìm thấy kết quả.</p>';

  return nhomList.map(nhom => {
    const nhomItems = filteredItems.filter(it => it.nhom === nhom.id);
    if (!nhomItems.length) return '';
    return `<div class="qc-lct-group">
      <div class="qc-lct-group-title">${escapeHtml(nhom.ten)}</div>
      <div class="qc-lct-grid">${nhomItems.map(it => `<button type="button" class="qc-lct-btn" data-qc-sel-loai="${escapeHtml(it.id)}" title="${escapeHtml(it.dieuKhoan)}">
          <span class="qc-lct-btn-id">${escapeHtml(it.id)}</span>
          <span class="qc-lct-btn-name">${escapeHtml(it.ten)}</span>
        </button>`).join('')}
      </div>
    </div>`;
  }).join('');
}

function buildQcPhamViPane() {
  if (!qcPhamVi) return '<p class="cn-empty">Đang tải dữ liệu…</p>';
  const q = qcSearch.trim().toLowerCase();
  const items = qcPhamVi.items || [];
  const filtered = q
    ? items.filter(it =>
        (it.ten || '').toLowerCase().includes(q) ||
        (it.dieuKhoan || '').toLowerCase().includes(q) ||
        (it.phamVi || '').toLowerCase().includes(q) ||
        (it.tomTat || '').toLowerCase().includes(q)
      )
    : items;
  if (!filtered.length) return '<p class="cn-empty">Không tìm thấy kết quả.</p>';
  return `<ul class="qc-pv-list">${filtered.map(it => {
    const num = it.id.replace('PV', '');
    const pages = it.trangDieuKhoan || [];
    const soDoList = Array.isArray(it.trangSoDo) ? it.trangSoDo : (it.trangSoDo ? [it.trangSoDo] : []);
    const thumbHtml = it.thumb
      ? `<img class="qc-thumb" src="data/kien-truc/thumbs/${escapeHtml(it.thumb)}" alt="Sơ đồ ${escapeHtml(it.ten)}" loading="lazy">`
      : '';
    const pagesBtns = pages.map(p => `<button type="button" class="qc-link" data-qc-page="${p}">tr.${p}</button>`).join(' ');
    const soDoStr = soDoList.map(p => `tr.${p}`).join(', ');
    const soDoSpan = soDoStr ? `<span class="qc-pv-sodo">Sơ đồ: ${escapeHtml(soDoStr)}</span>` : '';
    return `<li class="qc-pv-item" data-pv-id="${escapeHtml(it.id)}">
      <div class="qc-pv-row">
        <span class="qc-pv-num">${escapeHtml(num)}</span>
        <div class="qc-pv-main">
          <div class="qc-pv-name">${escapeHtml(it.ten)}</div>
          <div class="qc-pv-ref"><code>${escapeHtml(it.dieuKhoan)}</code></div>
          <details class="qc-pv-details">
            <summary>Phạm vi &amp; tóm tắt</summary>
            <p class="qc-pv-phamvi">${escapeHtml(it.phamVi)}</p>
            <p class="qc-pv-tomtat">${escapeHtml(it.tomTat)}</p>
            ${thumbHtml}
            <div class="qc-pv-pages">${soDoSpan} ${pagesBtns}</div>
            ${it.ghiChu ? `<details class="qc-pv-ghichu"><summary>Ghi chú đối chiếu</summary><p>${escapeHtml(it.ghiChu)}</p></details>` : ''}
          </details>
        </div>
      </div>
    </li>`;
  }).join('')}</ul>`;
}

function buildQuyChePanel() {
  if (!qcPhamVi || !qcLoaiCt) {
    loadQcData().then(() => {
      if (browseState().axis === 'kientruc' && archTab === 'quyche') paintKienTruc();
    });
  }
  const pdfUrl = QUYCHE_PDF_URL;
  const pdfTitle = 'Quy chế QLKT TP Huế (QĐ 131/2026/QĐ-UBND)';
  const mucLucItems = qcPhamVi?.mucLuc || [];
  const headerHtml = `<div class="qc-header-card">
    <div class="qc-title">Quy chế quản lý kiến trúc thành phố Huế</div>
    <div class="qc-meta">
      <span class="qc-badge">Hiệu lực từ 18/12/2026</span>
      <span class="qc-qdno">QĐ số 131/2026/QĐ-UBND ngày 08/12/2026</span>
    </div>
    <div class="qc-actions">
      <button type="button" class="project-btn has-decision" data-arch-doc-open="${escapeHtml(pdfUrl)}" data-arch-doc-title="${escapeHtml(pdfTitle)}">${ico('file')} Mở PDF</button>
      <a class="project-btn qc-btn-dl" href="${escapeHtml(pdfUrl)}" download="quy-che-qlkt-hue-2026.pdf">⬇ Tải về</a>
    </div>
  </div>`;
  const mucLucHtml = mucLucItems.length
    ? `<details class="qc-details">
        <summary>Mục lục (Điều 1–13 + Phụ lục)</summary>
        <ul class="qc-mucluc-list">${mucLucItems.map(m =>
          `<li><button type="button" class="qc-link" data-qc-page="${m.trang}">${escapeHtml(m.ten)}</button></li>`
        ).join('')}</ul>
      </details>`
    : '';
  const toolbarHtml = `<div class="qc-toolbar">
    <input class="qc-search" type="search" placeholder="Tìm điều khoản, vùng, loại công trình…" value="${escapeHtml(qcSearch)}" data-qc-search aria-label="Tìm kiếm quy chế">
    <div class="qc-tabs" role="tablist">
      <button type="button" class="qc-tab${qcTab === 'phamvi' ? ' is-on' : ''}" data-qc-tab="phamvi" role="tab" aria-selected="${qcTab === 'phamvi'}">Theo phạm vi</button>
      <button type="button" class="qc-tab${qcTab === 'loaict' ? ' is-on' : ''}" data-qc-tab="loaict" role="tab" aria-selected="${qcTab === 'loaict'}">Theo loại công trình</button>
    </div>
  </div>`;
  const phamViHtml = buildQcPhamViPane();
  const loaiCtHtml = buildQcLoaiCtPane();
  return `<section class="axis-arch quyche-panel">
    ${headerHtml}
    ${mucLucHtml}
    <p class="qc-note-label">Tóm tắt tham khảo — xem nguyên văn PDF để tra cứu chính xác</p>
    ${toolbarHtml}
    <div class="qc-pane" data-qc-pane="phamvi" role="tabpanel"${qcTab !== 'phamvi' ? ' hidden' : ''}>${phamViHtml}</div>
    <div class="qc-pane" data-qc-pane="loaict" role="tabpanel"${qcTab !== 'loaict' ? ' hidden' : ''}>${loaiCtHtml}</div>
  </section>`;
}

function paintKienTruc() {
  const box = document.getElementById('axisKienTruc');
  if (!box || browseState().axis !== 'kientruc') return;
  ensureArchTep();
  const snap = archScrollSnap();
  const quy = kienTruc?.quyChe?.items || [];
  const ct = archItems();
  const list = (items, render) => items.length ? `<ul class="axis-arch-list">${items.map(render).join('')}</ul>` : '<p class="cn-empty">Chưa có dữ liệu</p>';
  const docHref = (url) => {
    const href = typeof url === 'string' ? url.trim() : '';
    if ((href.startsWith('/') && !href.startsWith('//')) || /^https?:\/\//i.test(href)) return href;
    return '';
  };
  const archSel = document.getElementById('archTabSelect');
  if (archSel && archSel.value !== archTab) archSel.value = archTab === 'quyche' ? 'quyche' : 'congtrinh';
  const quyHtml = buildQuyChePanel();
  const groups = kienTruc?.congTrinh?.nhom || [];
  const pdfUrl = archPdfUrl();
  const pdfBtn = pdfUrl
    ? `<button type="button" class="project-btn has-decision" data-arch-pdf-open title="Mở PDF quyết định" aria-label="Mở PDF quyết định">${ico('file')}</button>`
    : `<span class="project-btn is-empty" title="Chưa có file PDF" aria-label="Chưa có file PDF">${ico('file')}</span>`;
  const uploadBtn = archAdmin()
    ? `<label class="project-btn" data-arch-pick="pdf" title="Quản trị tải PDF quyết định, tối đa 10 MB">${ico('save')}<input class="arch-file" type="file" accept="application/pdf,.pdf" data-arch-pdf-file tabindex="-1"></label>`
    : '';
  const groupHtml = groups.map(group => {
    const items = ct.filter(it => it.nhom === group.id);
    if (!items.length) return '';
    const open = !archClosed.has(group.id);
    return `<div class="pl-group${open ? ' open' : ''}" data-arch-group="${escapeHtml(group.id)}">
      <div class="pl-hrow">
        <button type="button" class="pl-head" data-arch-group-toggle="${escapeHtml(group.id)}" aria-expanded="${open}" title="${open ? 'Thu gọn' : 'Xem'} ${escapeHtml(group.ten || '')}">
          ${ico('chev-right')}<span>${escapeHtml(group.ten || group.id)}</span><small>${items.length}</small></button>
      </div>
      <div class="pl-body"${open ? '' : ' hidden'}>${items.map(archRow).join('')}</div>
    </div>`;
  }).join('');
  const loose = ct.filter(it => !groups.some(group => group.id === it.nhom));
  const catalog = `<section class="axis-arch"><div class="arch-catalog-head"><h3>Danh mục công trình kiến trúc Pháp (Quyết định số 1152/QĐ-UBND)</h3><span class="project-tools">${pdfBtn}${uploadBtn}</span></div><div class="project-list">${groupHtml || (ct.length ? ct.map(archRow).join('') : '<p class="cn-empty">Chưa có dữ liệu</p>')}${loose.map(archRow).join('')}</div></section>`;
  // Tab thành phần nằm #archTabSelect trên #layerTools (Công trình trước Quy chế).
  box.innerHTML = archTab === 'quyche' ? quyHtml : catalog;
  restoreArchScroll(snap);
}

function fileBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
    reader.onerror = () => reject(new Error('Không đọc được file'));
    reader.readAsDataURL(file);
  });
}

async function postArch(body) {
  const res = await fetch(geeApi(`action=${encodeURIComponent(body.action || '')}`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.authToken}` },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.message || 'Không lưu được');
  if (body.action === 'putCtPhapTep' && !data.tep) throw new Error('Máy chủ chưa ghi được tệp.');
  return data;
}

async function uploadArchPdf(file) {
  if (!file || !archAdmin()) return;
  if ((file.name.split('.').pop() || '').toLowerCase() !== 'pdf' || file.size > PDF_ADMIN_MAX_BYTES) {
    showToast('Chỉ nhận PDF không quá 10 MB.');
    return;
  }
  const snap = takeArchFileScrollHold();
  try {
    const saved = await postArch({
      action: 'putCtPhapTep',
      kind: 'pdf',
      name: file.name,
      pdf: await fileBase64(file)
    });
    if (saved.tep) archTep = saved.tep;
    paintKienTruc();
    restoreArchScroll(snap);
    requestAnimationFrame(() => restoreArchScroll(snap));
    showToast('Đã ghi PDF quyết định.');
  } catch (err) {
    restoreArchScroll(snap);
    showToast(err.message || 'Không ghi được PDF');
  }
}

async function uploadArchPhotos(id, files) {
  if (!archAdmin() || !id) return;
  const list = [...(files || [])];
  if (!list.length) return;
  const used = new Set(archPhotos(id).map(p => p.n));
  const free = [1, 2, 3].filter(n => !used.has(n));
  if (!free.length) {
    showToast('Mỗi công trình tối đa 3 ảnh.');
    return;
  }
  const snap = takeArchFileScrollHold();
  let savedCount = 0;
  for (const file of list) {
    if (savedCount >= free.length) {
      showToast('Mỗi công trình tối đa 3 ảnh.');
      break;
    }
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > ARCH_IMG_MAX) {
      showToast(`${file.name}: chỉ nhận JPEG, PNG hoặc WebP, mỗi ảnh tối đa 2 MB.`);
      continue;
    }
    try {
      const saved = await postArch({
        action: 'putCtPhapTep',
        kind: 'anh',
        id,
        slot: free[savedCount],
        name: file.name,
        image: await fileBase64(file)
      });
      if (saved.tep) archTep = saved.tep;
      savedCount += 1;
    } catch (err) {
      showToast(err.message || 'Không tải được ảnh');
      break;
    }
  }
  if (savedCount) {
    archOpen.add(id);
    paintKienTruc();
    restoreArchScroll(snap);
    requestAnimationFrame(() => restoreArchScroll(snap));
    showToast(savedCount === 1 ? 'Đã lưu ảnh công trình.' : `Đã lưu ${savedCount} ảnh.`);
  } else {
    restoreArchScroll(snap);
  }
}

async function removeArchPhoto(id, slot) {
  if (!archAdmin()) return;
  const snap = archScrollSnap();
  try {
    const saved = await postArch({ action: 'putCtPhapTep', kind: 'xoa', id, slot });
    if (saved.tep) archTep = saved.tep;
    paintKienTruc();
    restoreArchScroll(snap);
  } catch (err) {
    restoreArchScroll(snap);
    showToast(err.message || 'Không gỡ được ảnh');
  }
}

function paintScopes() {
  const q = document.getElementById('axisScopeQuyHoach');
  if (!q) return;
  const count = document.getElementById('planTabCount');
  q.textContent = `Phạm vi: ${areaLabel(getAreaFilter() || AREA_TP)} `;
  if (count) q.append(count);
}

function paintDock() {
  const axis = browseState().axis;
  document.querySelectorAll('[data-axis], [data-axis-dock]').forEach(btn => {
    const id = btn.dataset.axis || btn.dataset.axisDock;
    const on = id === axis;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
  });
  paintMag();
}

const MAG_ORDER = ['hanhchinh', 'quyhoach', 'hatang', 'xahoi', 'kientruc', 'dautu'];

function paintMag() {
  const track = document.getElementById('layerMagTrack');
  if (!track) return;
  const id = browseState().axis || 'quyhoach';
  const cur = Math.max(0, MAG_ORDER.indexOf(id));
  const items = [...track.querySelectorAll('[data-main-tab]')];
  items.forEach((btn, i) => {
    const dist = Math.abs(i - cur);
    const on = i === cur;
    btn.classList.toggle('is-current', on);
    btn.classList.toggle('is-before', i < cur);
    btn.classList.toggle('is-after', i > cur);
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
    if (dist) btn.dataset.dist = String(dist);
    else delete btn.dataset.dist;
    const label = btn.querySelector('.layer-main-label');
    if (label) label.style.fontSize = '';
  });
  const prev = document.querySelector('[data-mag-step="-1"]');
  const next = document.querySelector('[data-mag-step="1"]');
  if (prev) prev.disabled = cur <= 0;
  if (next) next.disabled = cur >= MAG_ORDER.length - 1;
  const menu = document.getElementById('layerMagMenu');
  if (menu && !menu.hidden) placeMagMenu();
}

function placeMagMenu() {
  const menu = document.getElementById('layerMagMenu');
  const cur = document.querySelector('#layerMagTrack .is-current');
  const host = document.getElementById('layerMag');
  if (!menu || !cur || !host) return;
  const r = cur.getBoundingClientRect();
  const h = host.getBoundingClientRect();
  const width = Math.round(Math.max(220, Math.min(r.width, h.width - 8)));
  const left = Math.round(r.left - h.left);
  menu.style.top = `${Math.round(r.bottom - h.top + 4)}px`;
  menu.style.left = `${Math.max(0, Math.min(left, h.width - width))}px`;
  menu.style.width = `${width}px`;
}

function fillMagMenu() {
  const menu = document.getElementById('layerMagMenu');
  const track = document.getElementById('layerMagTrack');
  if (!menu || !track) return;
  menu.dataset.ready = '1';
  menu.innerHTML = [...track.querySelectorAll('[data-main-tab]')].map(btn => {
    const id = btn.dataset.mainTab;
    const name = btn.title || btn.querySelector('.layer-main-label')?.textContent || btn.textContent;
    return `<button type="button" role="option" data-mag-go="${escapeHtml(id)}">${escapeHtml(name.trim())}</button>`;
  }).join('');
}

function setMagMenu(open) {
  const menu = document.getElementById('layerMagMenu');
  if (!menu) return;
  fillMagMenu();
  const id = browseState().axis;
  menu.querySelectorAll('[data-mag-go]').forEach(btn => btn.setAttribute('aria-selected', String(btn.dataset.magGo === id)));
  menu.hidden = !open;
  if (open) placeMagMenu();
}

/** Đổi pane trục trong #layerMain, không .click() tiêu đề mag (click khi đúng trục sẽ xổ droplist A–F). */
function syncMainPane(id) {
  const root = document.getElementById('layerMain');
  if (!root || !id) return;
  root.querySelectorAll('[data-main-tab]').forEach(btn => {
    const on = btn.dataset.mainTab === id;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
  });
  root.querySelectorAll('[data-main-pane]').forEach(pane => {
    pane.hidden = pane.dataset.mainPane !== id;
  });
  root.dataset.active = id;
}

function stepMag(dir) {
  const cur = Math.max(0, MAG_ORDER.indexOf(browseState().axis || 'quyhoach'));
  goMag(MAG_ORDER[cur + dir]);
}

function goMag(id) {
  if (!id) return;
  setMagMenu(false);
  showAxis(id, { openPanel: true });
}

let sectorHold = false;
function publishSectorLegend(open, sectorId) {
  if (pipeOn && browseState().axis === 'hatang') {
    const html = PIPE_SECTORS.map(id => {
      const label = HTKT_GROUPS.find(row => row.id === id)?.label || id;
      return `<span><i style="background:${SECTOR_COLOR[id] || '#94a3b8'}"></i>${escapeHtml(label)}</span>`;
    }).join('');
    document.dispatchEvent(new CustomEvent('qh:sector-legend', {
      detail: { on: true, open: !!open, label: 'Tổng hợp đường ống', html: `<div class="cn-legend" aria-label="Chú giải tổng hợp đường ống">${html}</div>` }
    }));
    return;
  }
  const b = browseState();
  const sector = sectorId || b.sector;
  const listed = schemesForSector(sector, b.level, state.projectCatalog || []).flatMap(s => layersFor(sector, s.level, s.slug));
  const layersOn = listed.some(l => isLayerOn(l.id));
  if (open) sectorHold = true;
  if (!open && !layersOn && b.axis !== 'hatang') sectorHold = false;
  const show = layersOn || sectorHold || b.axis === 'hatang';
  document.dispatchEvent(new CustomEvent('qh:sector-legend', {
    detail: {
      on: show,
      open: !!open && show,
      label: SECTORS.find(s => s.id === sector)?.label || 'Hạ tầng',
      html: legendHtml(sector)
    }
  }));
  document.querySelectorAll('#legendSector [data-cnu-partial]').forEach(el => { el.indeterminate = true; });
}

function paintXaHoi() {
  const scope = document.getElementById('axisScopeXaHoi');
  if (scope) scope.textContent = `Phạm vi: ${areaLabel(getAreaFilter() || AREA_TP)}`;
}

function adminClassChk() {
  const tab = adminTabId();
  if (tab === 'dothi') return document.getElementById('chk_urban');
  if (tab === 'dvhc') return document.getElementById('chk_dvhc');
  return null;
}

function paintAxisAll() {
  const btn = document.getElementById('btnAxisAll');
  if (!btn) return;
  if (browseState().axis === 'quyhoach') {
    const on = planLevelAllOn();
    btn.setAttribute('aria-pressed', String(on));
    btn.title = planLevelAllTip();
    btn.setAttribute('aria-label', planLevelAllTip());
    return;
  }
  if (browseState().axis === 'dautu') {
    const on = investAxisAllOn();
    const tip = investAxisAllTip();
    btn.setAttribute('aria-pressed', String(on));
    btn.title = tip;
    btn.setAttribute('aria-label', tip);
    return;
  }
  if (browseState().axis === 'hanhchinh') {
    const el = adminClassChk();
    const on = !!el?.checked;
    const tip = on ? 'Tắt lớp phân loại đang xem' : 'Bật lớp phân loại đang xem';
    btn.setAttribute('aria-pressed', String(on));
    btn.title = tip;
    btn.setAttribute('aria-label', tip);
    return;
  }
  const pane = document.querySelector(`#layerMain [data-main-pane="${browseState().axis}"]`);
  if (!pane) return;
  const boxes = [...pane.querySelectorAll('input[type="checkbox"]')].filter(el => {
    if (el.id === 'chk_parcel') return false;
    if (el.closest('#xahoiHeat')) return false;
    if (el.closest('#projectList') || el.closest('[hidden]') || el.closest('.is-filter-hide')) return false;
    return true;
  });
  const allOn = boxes.length > 0 && boxes.every(el => el.checked);
  btn.setAttribute('aria-pressed', String(allOn));
  btn.title = allOn ? 'Tắt các lớp đang hiện trong nhóm này' : 'Bật các lớp đang hiện trong nhóm này';
}

const foldQuery = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

function filterGp() {
  const box = document.getElementById('gpList');
  if (!box) return;
  const q = foldQuery(layerQuery);
  const rows = [...box.children];
  rows.forEach(el => {
    if (!el.classList.contains('gp-row')) return;
    const name = el.querySelector('.axis-area-name, .gp-name')?.textContent || '';
    const full = el.getAttribute('data-name') || '';
    el.classList.toggle('is-filter-hide', !!q && !foldQuery(`${name} ${full}`).includes(q));
  });
  rows.forEach(el => {
    if (!el.classList.contains('gp-grp')) return;
    let n = el.nextElementSibling;
    let any = !q;
    while (n && !n.classList.contains('gp-grp')) {
      if (n.classList.contains('gp-row') && !n.classList.contains('is-filter-hide')) any = true;
      n = n.nextElementSibling;
    }
    el.classList.toggle('is-filter-hide', !any);
  });
}

function applyLayerQuery() {
  const q = foldQuery(layerQuery);
  ['#layerPaneHaTang', '#layerPaneXaHoi', '#layerPaneKienTruc', '#layerPaneDauTu'].forEach(sel => {
    document.querySelectorAll(`${sel} .cn-scheme, ${sel} .layer-row, ${sel} .axis-arch li, ${sel} .cn-layer`).forEach(el => {
      el.classList.toggle('is-filter-hide', !!q && !foldQuery(el.textContent).includes(q));
    });
  });
  // #chuongTrinhPane tự lọc qua chuongTrinh.paint(); #projectList qua applyProjectListQuery.
  document.querySelectorAll('#axisQuyHoach .project-row, #axisQuyHoach .project-layer, #axisQuyHoach .layer-row').forEach(el => {
    if (el.closest('#projectList') || el.closest('#chuongTrinhPane')) return;
    el.classList.toggle('is-filter-hide', !!q && !foldQuery(el.textContent).includes(q));
  });
  document.querySelectorAll('#qhc25HtktHt .cn-scheme, #qhc25HtktHt .cn-layer, #qhc25HtktQh .cn-scheme, #qhc25HtktQh .cn-layer, #gt25Children .cn-layer, #gt25Children .cn-status, [data-scheme-htkt] .cn-scheme, [data-scheme-htkt] .cn-layer').forEach(el => {
    el.classList.toggle('is-filter-hide', !!q && !foldQuery(el.textContent).includes(q));
  });
  document.querySelectorAll('#qhc25HtktHt .cn-scheme, #qhc25HtktQh .cn-scheme, [data-scheme-htkt] .cn-scheme').forEach(scheme => {
    const layers = [...scheme.querySelectorAll('.cn-layer')];
    if (!layers.length) return;
    const any = layers.some(row => !row.classList.contains('is-filter-hide'));
    scheme.classList.toggle('is-filter-hide', !!q && !any);
  });
  const gtKids = document.getElementById('gt25Children');
  if (gtKids && q) {
    const any = [...gtKids.querySelectorAll('.cn-layer')].some(row => !row.classList.contains('is-filter-hide'));
    gtKids.classList.toggle('is-filter-hide', !any);
  } else if (gtKids) {
    gtKids.classList.remove('is-filter-hide');
  }
  document.querySelectorAll('#dtList .project-row').forEach(el => {
    const blob = el.getAttribute('data-dt-text') || el.textContent;
    const hide = !!q && !foldQuery(blob).includes(q);
    el.classList.toggle('is-filter-hide', hide);
    const next = el.nextElementSibling;
    if (next?.classList.contains('project-dossier')) next.classList.toggle('is-filter-hide', hide);
  });
  if (q && browseState().axis === 'dautu') {
    const hit = [...document.querySelectorAll('#axisDauTu [data-dt-pane]')].find(pane => {
      const blob = [...pane.querySelectorAll('.layer-row, .project-row')]
        .map(el => el.getAttribute('data-dt-text') || el.textContent).join(' ');
      return foldQuery(blob).includes(q);
    });
    if (hit) showDauTuTab(hit.dataset.dtPane);
  }
  if (q && browseState().axis === 'kientruc' && archTab !== 'congtrinh') {
    const hit = archItems().some(it => foldQuery([it.ten, it.diaChi, it.coQuan, it.phuong, it.chatLuong].filter(Boolean).join(' ')).includes(q));
    if (hit) {
      archTab = 'congtrinh';
      paintKienTruc();
    }
  }
  document.querySelectorAll('#layerPaneKienTruc .project-row').forEach(el => {
    const blob = el.getAttribute('data-arch-text') || el.textContent;
    const hide = !!q && !foldQuery(blob).includes(q);
    el.classList.toggle('is-filter-hide', hide);
    let next = el.nextElementSibling;
    while (next && (next.classList.contains('arch-photos') || next.classList.contains('project-dossier'))) {
      next.classList.toggle('is-filter-hide', hide);
      next = next.nextElementSibling;
    }
  });
  document.querySelectorAll('#layerPaneKienTruc .pl-group').forEach(group => {
    const rows = [...group.querySelectorAll('.project-row')];
    const any = rows.some(row => !row.classList.contains('is-filter-hide'));
    group.classList.toggle('is-filter-hide', !!q && !any);
    const body = group.querySelector('.pl-body');
    if (!body) return;
    if (q && any) body.hidden = false;
    else if (!q) body.hidden = archClosed.has(group.dataset.archGroup || '');
  });
  filterGp();
  const ps = document.getElementById('projectSearch');
  if (!ps || ps.value !== layerQuery) applyProjectListQuery(layerQuery);
}

function syncViewSwitchVisibility() {
  const axis = browseState().axis;
  const sw = document.querySelector('#layerTools .view-switch');
  // A–F: droplist panel con trên #layerTools; B/E không HT/QH.
  if (sw) sw.hidden = axis === 'kientruc' || axis === 'quyhoach' || axis === 'dautu';
  const adminSel = document.getElementById('adminTabSelect');
  if (adminSel) {
    adminSel.hidden = axis !== 'hanhchinh';
    if (axis === 'hanhchinh' && adminSel.value !== adminTabId()) adminSel.value = adminTabId();
  }
  const scoreBtn = document.getElementById('btnAdminChamDiem');
  if (scoreBtn) {
    scoreBtn.hidden = axis !== 'hanhchinh';
    scoreBtn.setAttribute('aria-pressed', String(axis === 'hanhchinh' && adminScoreOn));
    scoreBtn.classList.toggle('active', axis === 'hanhchinh' && adminScoreOn);
  }
  const levelSel = document.getElementById('qhLevelSelect');
  if (levelSel) levelSel.hidden = axis !== 'quyhoach';
  const archSel = document.getElementById('archTabSelect');
  if (archSel) {
    archSel.hidden = axis !== 'kientruc';
    if (axis === 'kientruc') archSel.value = archTab === 'quyche' ? 'quyche' : 'congtrinh';
  }
  const dtSel = document.getElementById('dtGroupPick');
  if (dtSel) dtSel.hidden = axis !== 'dautu';
  const htktPicks = document.getElementById('htktToolPicks');
  if (htktPicks) htktPicks.hidden = axis !== 'hatang';
  const xhPicks = document.getElementById('xahoiToolPicks');
  if (xhPicks) xhPicks.hidden = axis !== 'xahoi';
}

function paintViewSwitch() {
  syncViewSwitchVisibility();
  const mode = columnMode();
  document.querySelectorAll('#layerTools [data-view-mode]').forEach(btn => {
    const on = btn.dataset.viewMode === mode;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  paintAdminList();
  if (adminMapOn) {
    const titleEl = document.getElementById('mapTitleText');
    const title = mode === 'QH' ? 'BẢN ĐỒ QUY HOẠCH THÀNH PHỐ HUẾ' : 'BẢN ĐỒ HIỆN TRẠNG THÀNH PHỐ HUẾ';
    if (titleEl) {
      titleEl.textContent = title;
      titleEl.title = title;
    }
  }
  document.dispatchEvent(new CustomEvent('qh:view-column', { detail: { mode } }));
  paintQhc25Htkt();
  applyLayerQuery();
}

const AXIS_LETTER = {
  hanhchinh: 'A', quyhoach: 'B', hatang: 'C', xahoi: 'D', kientruc: 'E', dautu: 'F'
};
/** Tab con theo trục → chip A.1 / B.2… trên #axisForeignStrip (tắt nhanh lớp tab khác đang mở). */
const AXIS_SUBTABS = {
  hanhchinh: [
    { id: 'dvhc', n: 1, label: 'Đơn vị hành chính' },
    { id: 'dothi', n: 2, label: 'Hệ thống đô thị' }
  ],
  quyhoach: [
    { id: 'qh756', n: 1, label: '1. QH thành phố Huế (756)', planKey: 'QH756' },
    { id: 'qhc25', n: 2, label: '2. QHC đô thị TT-Huế (108)', planKey: 'QHC25' },
    { id: 'qhc10', n: 3, label: '3. QHC 1/10.000', planKey: 'QHC' },
    { id: 'qhpk', n: 4, label: '4. Quy hoạch phân khu', planKey: 'QHPK' },
    { id: 'qhct', n: 5, label: '5. Quy hoạch chi tiết', planKey: 'QHCT' }
  ],
  hatang: FACET_LEVELS.map((lv, i) => ({
    id: lv.id, n: i + 1, label: lv.label, facetLevel: lv.id
  })),
  kientruc: [
    { id: 'congtrinh', n: 1, label: 'Công trình giá trị' },
    { id: 'quyche', n: 2, label: 'Quy chế kiến trúc' }
  ]
};
const XAHOI_LAYER_CHKS = [
  'chk_c1', 'chk_c2', 'chk_c3', 'chk_c4', 'chk_c5', 'chk_c6', 'chk_c7', 'chk_c8', 'chk_c9',
  'chk_c10', 'chk_c11', 'chk_c12', 'chk_c13', 'chk_nt_funeral', 'chk_nt_grave', 'chk_edu', 'chk_heat'
];

function chkOn(id) {
  return !!document.getElementById(id)?.checked;
}

function setChk(id, on) {
  const el = document.getElementById(id);
  if (!el || el.checked === on) return;
  el.checked = on;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function paneLayerBoxes(axisId) {
  const pane = document.querySelector(`#layerMain [data-main-pane="${axisId}"]`);
  if (!pane) return [];
  return [...pane.querySelectorAll('input[type="checkbox"]')].filter(el => {
    if (el.id === 'chk_parcel') return false;
    if (el.closest('#xahoiHeat')) return false;
    if (el.closest('#projectList')) return false;
    if (el.closest('.is-filter-hide')) return false;
    // Nguồn lớp XH ẩn vẫn tính; bỏ khối hidden khác (eduLegacy…).
    if (el.closest('[hidden]') && !el.closest('#xahoiLayerSource')) return false;
    return true;
  });
}

function xahoiBuffersOn() {
  return !!document.querySelector('.btn-dot-buffer[aria-pressed="true"]');
}

/** Đã gắn GeoJSON lên bản đồ (showFile → drawn), không chỉ cờ visible / JSON đang fetch. */
function isLayerDrawn(id) {
  const groups = drawn.get(id);
  return !!(groups && groups.length);
}

/**
 * Lớp trục C (HTKT) đang hiện thật trên bản đồ.
 * Bỏ: SDD/QHC không gian (trục B), mọi lớp bind (điều khiển bởi ô QHC/GT/lớp nền),
 * lớp base, và cờ visible khi chưa addTo(map) — tránh chip C ảo lúc mở QHC 1/25.000.
 */
function isHatangLayerOn(l) {
  if (!l || l.base || l.bind) return false;
  if (l.sector === 'sdd') return false;
  if (Array.isArray(l.axes) && l.axes.length && !l.axes.includes('hatang')) return false;
  return isLayerDrawn(l.id);
}

function axisHasOpenLayers(axisId) {
  if (axisId === 'hanhchinh') return chkOn('chk_urban') || chkOn('chk_dvhc');
  if (axisId === 'quyhoach') return anyPlanLayerOn() || qhc25GisLayersOn();
  if (axisId === 'hatang') return getLayers().some(isHatangLayerOn);
  if (axisId === 'xahoi') {
    if (XAHOI_LAYER_CHKS.some(chkOn)) return true;
    return xahoiBuffersOn();
  }
  if (axisId === 'kientruc') {
    // Marker chỉ vẽ khi đang ở trục E; rời E thì clearArchLayers. Chip E gần như không hiện.
    return browseState().axis === 'kientruc' && archById.size > 0;
  }
  if (axisId === 'dautu') return chkOn('chk_invest') || chkOn('chk_c14');
  return false;
}

function qhc25GisLayersOn() {
  return [...qhc25PhaseLayers('hien-trang'), ...qhc25PhaseLayers('quy-hoach')]
    .some(l => isLayerDrawn(l.id) || isLayerOn(l.id));
}

function clearQhc25GisLayers() {
  [...qhc25PhaseLayers('hien-trang'), ...qhc25PhaseLayers('quy-hoach')]
    .forEach(l => setLayerOn(l, false));
}

/** Tab đang xem trên một trục (để không hiện chip của chính tab đó). */
function currentSubTabId(axisId) {
  if (browseState().axis !== axisId) return '';
  if (axisId === 'hanhchinh') return adminTabId();
  if (axisId === 'quyhoach') {
    const lv = getLevel();
    return ['qhc25', 'qhc10', 'qhpk', 'qhct'].includes(lv) ? lv : '';
  }
  if (axisId === 'hatang') return browseState().level || '';
  if (axisId === 'kientruc') return archTab || '';
  return '';
}

function subTabHasLayers(axisId, tab) {
  if (!tab) return false;
  if (axisId === 'hanhchinh') {
    if (tab.id === 'dvhc') return chkOn('chk_dvhc');
    if (tab.id === 'dothi') return chkOn('chk_urban');
    return false;
  }
  if (axisId === 'quyhoach') {
    if (tab.planKey === 'QHC25') return planLevelHasLayers('QHC25') || qhc25GisLayersOn();
    return planLevelHasLayers(tab.planKey);
  }
  if (axisId === 'hatang') {
    return getLayers().some(l => l.level === tab.facetLevel && isHatangLayerOn(l));
  }
  if (axisId === 'kientruc') {
    if (tab.id === 'congtrinh') {
      return browseState().axis === 'kientruc' && archItems().some(it => !archHidden.has(it.id));
    }
    return false;
  }
  return false;
}

function clearAxisSubTab(axisId, tabId) {
  const tab = (AXIS_SUBTABS[axisId] || []).find(t => t.id === tabId);
  if (!tab) return;
  if (axisId === 'hanhchinh') {
    if (tab.id === 'dvhc') setChk('chk_dvhc', false);
    if (tab.id === 'dothi') setChk('chk_urban', false);
    return;
  }
  if (axisId === 'quyhoach') {
    if (tab.planKey) clearPlanLevelLayers(tab.planKey);
    if (tab.planKey === 'QHC25') clearQhc25GisLayers();
    return;
  }
  if (axisId === 'hatang') {
    getLayers()
      .filter(l => !l.base && !l.bind && l.sector !== 'sdd' && l.level === tab.facetLevel
        && (isLayerDrawn(l.id) || isLayerOn(l.id)))
      .forEach(l => setLayerOn(l, false));
    publishSectorLegend(false);
    return;
  }
  if (axisId === 'kientruc' && tab.id === 'congtrinh') {
    archHidden.clear();
    archItems().forEach(it => archHidden.add(it.id));
    clearArchLayers();
    if (browseState().axis === 'kientruc') paintKienTruc();
  }
}

/** Tắt hết lớp của một trục trên bản đồ. Không đổi browseState().axis / droplist. */
function clearAxisLayers(axisId) {
  if (axisId === 'hanhchinh') {
    setChk('chk_urban', false);
    setChk('chk_dvhc', false);
    clearChamDiemMap();
    return;
  }
  if (axisId === 'quyhoach') {
    clearAllPlanLayers();
    clearQhc25GisLayers();
    return;
  }
  if (axisId === 'hatang') {
    // Tắt cả lớp đang vẽ và cờ visible còn sót (chưa kịp addTo).
    getLayers().filter(l => !l.base && !l.bind && l.sector !== 'sdd' && (isLayerDrawn(l.id) || isLayerOn(l.id)))
      .forEach(l => setLayerOn(l, false));
    publishSectorLegend(false);
    return;
  }
  if (axisId === 'xahoi') {
    XAHOI_LAYER_CHKS.forEach(id => setChk(id, false));
    // Bấm lại nút ● đang bật để tắt vùng phủ (handler ủy quyền trên document).
    document.querySelectorAll('.btn-dot-buffer[aria-pressed="true"]').forEach(btn => {
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    return;
  }
  if (axisId === 'kientruc') {
    archHidden.clear();
    archItems().forEach(it => archHidden.add(it.id));
    clearArchLayers();
    if (browseState().axis === 'kientruc') paintKienTruc();
    return;
  }
  if (axisId === 'dautu') {
    setChk('chk_invest', false);
    setChk('chk_c14', false);
  }
}

/** Chip tắt nhanh: tab con A.1/B.2… (kể cả trên trục đang xem) hoặc chữ cái trục khác. */
function collectForeignChips() {
  const current = browseState().axis;
  const chips = [];
  MAG_ORDER.forEach(axisId => {
    const letter = AXIS_LETTER[axisId] || '?';
    const axis = AXES.find(a => a.id === axisId);
    const axisName = axis?.label || letter;
    const tabs = AXIS_SUBTABS[axisId];
    if (tabs?.length) {
      const viewing = currentSubTabId(axisId);
      let any = false;
      tabs.forEach(tab => {
        if (axisId === current && tab.id === viewing) return;
        if (!subTabHasLayers(axisId, tab)) return;
        any = true;
        chips.push({
          axisId,
          tabId: tab.id,
          text: `${letter}.${tab.n}`,
          title: `Tắt lớp đang mở · ${axisName} · ${tab.label}`,
          aria: `Tắt lớp ${axisName}, ${tab.label}`
        });
      });
      // Trục khác còn lớp nhưng không khớp tab con → chip chữ cái (D/F hoặc fallback).
      if (!any && axisId !== current && axisHasOpenLayers(axisId)) {
        chips.push({
          axisId,
          tabId: '',
          text: letter,
          title: `Tắt lớp đang mở · ${axisName}`,
          aria: `Tắt lớp ${axisName}`
        });
      }
      return;
    }
    if (axisId !== current && axisHasOpenLayers(axisId)) {
      chips.push({
        axisId,
        tabId: '',
        text: letter,
        title: `Tắt lớp đang mở · ${axisName}`,
        aria: `Tắt lớp ${axisName}`
      });
    }
  });
  return chips;
}

function paintForeignAxes() {
  const strip = document.getElementById('axisForeignStrip');
  if (!strip) return;
  const chips = collectForeignChips();
  if (!chips.length) {
    strip.hidden = true;
    strip.replaceChildren();
    return;
  }
  strip.hidden = false;
  const next = chips.map(chip => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'axis-foreign-chip';
    btn.dataset.axisForeign = chip.axisId;
    if (chip.tabId) btn.dataset.axisForeignTab = chip.tabId;
    btn.textContent = chip.text;
    btn.title = chip.title;
    btn.setAttribute('aria-label', chip.aria);
    return btn;
  });
  strip.replaceChildren(...next);
}

function toggleAxisAll() {
  if (browseState().axis === 'hatang') {
    const { sector, level } = browseState();
    const listed = hatangLayers(sector, level);
    if (!listed.length) return;
    const turnOn = listed.some(l => !isLayerOn(l.id));
    listed.forEach(l => setLayerOn(l, turnOn));
    publishSectorLegend(turnOn);
    paintForeignAxes();
    return;
  }
  // Quy hoạch: bật/tắt cả lớp + đồ án cấp đang xem; không đổi khung nhìn (setLevelShown + keepView).
  if (browseState().axis === 'quyhoach') {
    const wasOn = planLevelAllOn();
    toggleActivePlanLevel();
    if (getLevel() === 'qhc25') {
      const listed = qhc25PhaseLayers();
      listed.forEach(l => setLayerOn(l, !wasOn));
    }
    paintAxisAll();
    paintForeignAxes();
    return;
  }
  // F: mọi dự án tab đang chọn (DVTM gồm đủ 5 nhóm con), không chỉ checkbox trong khối đang mở.
  if (browseState().axis === 'dautu') {
    toggleInvestAxisAll();
    paintAxisAll();
    paintForeignAxes();
    return;
  }
  if (browseState().axis === 'hanhchinh') {
    const el = adminClassChk();
    if (!el) return;
    el.checked = !el.checked;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    paintAxisAll();
    paintForeignAxes();
    return;
  }
  const boxes = paneLayerBoxes(browseState().axis);
  if (!boxes.length) return;
  const turnOn = boxes.some(el => !el.checked);
  boxes.forEach(el => {
    if (el.checked === turnOn) return;
    el.checked = turnOn;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  paintForeignAxes();
}

function paint() {
  paintDock();
  paintScopes();
  const axis = browseState().axis;
  paintAdmin();
  if (axis === 'hatang') paintHaTang();
  else syncCapNuoc(false);
  if (axis === 'kientruc') paintKienTruc();
  syncArchMarkers();
  // Quy hoạch và Kiến trúc không gắn mục «Dữ liệu hiện trạng». GBA và công trình vi phạm chỉ ở Lớp nền.
  paintBase('hatang', 'baseHaTang', pipeOn ? null : browseState().sector);
  paintXaHoi();
  paintXahoiList();
  paintQhc25Htkt();
  paintProjectHtktHosts();
  paintAxisAll();
  paintForeignAxes();
  syncViewSwitchVisibility();
  applyLayerQuery();
  publishSectorLegend(false);
  document.dispatchEvent(new CustomEvent('qh:legend-sync'));
}

function showPlanPane() {
  const id = browseState().axis || 'quyhoach';
  setMagMenu(false);
  syncMainPane(id);
}

function openQhc25Layers() {
  const box = document.getElementById('qhc25Layers');
  const btn = document.querySelector('[data-qhc-expand="25"]');
  if (box) box.hidden = false;
  if (btn) {
    btn.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    btn.title = 'Ẩn các lớp dữ liệu';
  }
}

let openingAxis = false;
let listenLevel = false;
let levelTab = false;
let axisBeforeUrban = null;
let adminViewHold = null;
let adminUrbanHeld = null;
let adminColumn = 'HT';
let adminMapOn = false;

export function columnMode() {
  if (adminMapOn) return adminColumn === 'QH' ? 'QH' : 'HT';
  return getViewMode() === 'HT' ? 'HT' : 'QH';
}

function setUrbanLayer(on) {
  const urban = document.getElementById('chk_urban');
  if (!urban || urban.checked === on) return;
  urban.checked = on;
  urban.dispatchEvent(new Event('change', { bubbles: true }));
}

function setDvhcLayer(on) {
  const el = document.getElementById('chk_dvhc');
  if (!el || el.checked === on) return;
  el.checked = on;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Đồng bộ lớp bản đồ trục A theo tab Đơn vị hành chính / Hệ thống đô thị (hoặc chế độ Chấm điểm). */
function syncAdminClassMaps() {
  if (!adminMapOn) {
    setDvhcClassVisible(false);
    return;
  }
  const tab = adminTabId();
  setDvhcClassMode(adminColumn === 'QH' ? 'QH' : 'HT');
  if (adminScoreOn) {
    // Chấm điểm: không chồng lớp phân loại; tô điểm do chamDiemMap.
    setUrbanLayer(false);
    setDvhcLayer(false);
    showUrbanPlanOnBase(false);
    setDvhcClassVisible(false);
    return;
  }
  if (tab === 'dvhc') {
    // Tab Đơn vị hành chính: bản đồ phân loại phường/xã; tắt lớp đô thị.
    setUrbanLayer(false);
    showUrbanPlanOnBase(false);
    if (!document.getElementById('chk_dvhc')?.checked) setDvhcLayer(true);
    else setDvhcClassVisible(true);
    document.dispatchEvent(new CustomEvent('qh:legend-open', { detail: { set: 'DVHC' } }));
    return;
  }
  if (tab === 'dothi') {
    setDvhcLayer(false);
    setDvhcClassVisible(false);
    if (isSplitOn()) {
      applyAdminUrbanSplit(true);
    } else {
      if (!document.getElementById('chk_urban')?.checked) setUrbanLayer(true);
      showUrbanPlanOnBase(adminColumn === 'QH');
    }
    document.dispatchEvent(new CustomEvent('qh:legend-open', { detail: { set: 'URBAN' } }));
  }
}

/**
 * Chia đôi mặc định: hệ thống đô thị HT (trái, QĐ 614) | QH (phải, QĐ 756), tắt nền QHC.
 * Chỉ áp khi vừa bật chia đôi — không khóa droplist; không ghi đè cặp đã chọn khi đổi view/trục.
 */
function applyAdminUrbanSplit(on) {
  if (on) {
    setLevel('urban', { keepView: true });
    showUrbanPlanOnBase(false);
    setClassicSplitSides();
    return;
  }
  if (adminMapOn && adminTabId() === 'dothi') showUrbanPlanOnBase(adminColumn === 'QH');
}

function enterAdminMap() {
  if (adminViewHold == null) adminViewHold = getViewMode();
  adminMapOn = true;
  adminColumn = 'HT';
  if (getViewMode() !== 'HT') setViewMode('HT');
  const urban = document.getElementById('chk_urban');
  if (urban && adminUrbanHeld == null) adminUrbanHeld = urban.checked;
  // setLevel('urban') tắt QHC 1/25.000 (và các cấp QH khác) đang bị giữ từ trục B.
  setLevel('urban', { keepView: true });
  if (isSplitOn() && adminTabId() === 'dothi') applyAdminUrbanSplit(true);
  else syncAdminClassMaps();
  refreshSplitPair();
}

function leaveAdminMap() {
  adminMapOn = false;
  adminColumn = 'HT';
  if (adminScoreOn) {
    adminScoreOn = false;
    setChamDiemOpen(false);
    syncAdminPanes();
  }
  setDvhcLayer(false);
  setDvhcClassVisible(false);
  if (adminUrbanHeld === false) setUrbanLayer(false);
  else showUrbanPlanOnBase(false);
  adminUrbanHeld = null;
  const back = adminViewHold;
  adminViewHold = null;
  if (back && back !== getViewMode()) setViewMode(back);
  else paintViewSwitch();
  refreshSplitPair();
}

function placeIsoRadius() {
  // Ô giả lập bán kính nằm cố định trong Chú giải HTXH (#legendXh), ngay trên bản đồ nhiệt.
  const field = document.getElementById('isoRadiusField');
  const legend = document.getElementById('legendXh');
  const heat = document.getElementById('xahoiHeat');
  if (field && legend && heat && field.parentElement !== legend) legend.insertBefore(field, heat);
}

function releaseAdminAnchor() {
  clearDvhcMulti({ paint: false });
  const area = getAreaFilter();
  if (!area || area.type !== 'tp') setAreaFilter({ ...AREA_TP }, 'axis');
  clearWardHighlight();
  if (state.selectedWard && state.selectedWard !== DVHC_CITY.name) focusWard(DVHC_CITY.name);
  document.dispatchEvent(new CustomEvent('qh:admin-release'));
}

export function showAxis(id, { openPanel = false, url = true, keepCamera = false } = {}) {
  if (!AXES.some(a => a.id === id)) return;
  const prevAxis = browseState().axis;
  if (id === 'dautu' && prevAxis !== 'dautu') resetInvestPins();
  if (id !== 'hanhchinh') {
    leaveAdminMap();
    releaseAdminAnchor();
  } else {
    enterAdminMap();
    // Mặc định tắt tem tên phường/xã khi mới vào A (nút Aa Lớp nền); bật lại thì pane 650 nằm trên lớp A.
    // Không import basemap (tránh cache module cũ / vòng import làm đen trang).
    if (prevAxis !== 'hanhchinh') {
      document.body.classList.add('ward-names-off');
      const btn = document.getElementById('btnWardNames');
      if (btn) {
        btn.classList.remove('active');
        btn.setAttribute('aria-pressed', 'false');
      }
    }
  }
  if (id === 'quyhoach') ensurePlanTab('qhc25');
  placeIsoRadius();
  setBrowseState({ axis: id }, { url });
  // Khóa/mở droplist so sánh theo trục hiện tại (A khóa cặp đô thị; B–F chọn được cấp).
  // Phải gọi sau setBrowseState — leave/enterAdminMap refresh lúc axis cũ còn khiến is-fixed kẹt.
  refreshSplitPair();
  setMagMenu(false);
  openingAxis = true;
  syncMainPane(id);
  openingAxis = false;
  if (openPanel) document.dispatchEvent(new CustomEvent(RIGHT_TAB_EVENT, { detail: { tab: 'tabLayers', open: true } }));
  paint();
  // Mag menu / vuốt track / dock gọi showAxis trực tiếp, không luôn có qh:axis-tab — vẫn nạp sheet+ranh F.
  if (id === 'dautu') ensureDauTuAxis();
  scheduleSave();
  syncAdminBrowseClass();
  if (id === 'hanhchinh' && !keepCamera) requestAnimationFrame(() => centerOnCity({ animate: false }));
  // Luôn phát (kể cả deep link ?truc= khi axis đã setBrowseState trước) — dock dưới / chú giải cần đồng bộ.
  document.dispatchEvent(new CustomEvent('qh:axis-shown', { detail: { id, prev: prevAxis, changed: prevAxis !== id } }));
}

function paintMatrix() {
  const box = document.getElementById('cnMatrixBody');
  if (!box) return;
  const catalog = state.projectCatalog || [];
  const schemes = FACET_LEVELS.flatMap(l => schemesAt(l.id, catalog).map(s => ({ ...s, levelLabel: l.label })));
  const head = SECTORS.map(s => `<th title="${escapeHtml(s.label)}">${escapeHtml(s.label)}</th>`).join('');
  const body = schemes.map(s => {
    const cells = SECTORS.map(sec => {
      const has = layersFor(sec.id, s.level, s.slug, { filter: false }).length > 0;
      return `<td class="${has ? 'is-on' : ''}">${has ? 'Có' : '—'}</td>`;
    }).join('');
    return `<tr><th>${escapeHtml(s.levelLabel)}</th><th>${escapeHtml(s.name)}</th>${cells}</tr>`;
  }).join('');
  box.innerHTML = `<div class="cn-matrix-wrap"><table class="cn-matrix"><thead><tr><th>Cấp</th><th>Đồ án</th>${head}</tr></thead><tbody>${body || '<tr><td colspan="9">Chưa có đồ án</td></tr>'}</tbody></table></div>`;
}

async function loadSynth() {
  try {
    const res = await fetch(withAssetVersion('data/htkt/synth.json'));
    if (!res.ok) return;
    const doc = await res.json();
    if (doc && typeof doc === 'object') synthDoc = doc;
  } catch (err) { /* không tổng hợp */ }
}

async function loadKienTruc() {
  const pull = async (file) => {
    try {
      const res = await fetch(new URL(file, document.baseURI).href);
      if (!res.ok) return { items: [] };
      const doc = await res.json();
      return doc && Array.isArray(doc.items) ? doc : { items: [] };
    } catch (e) {
      return { items: [] };
    }
  };
  const [quyChe, congTrinh] = await Promise.all([
    pull('data/kien-truc/quy-che.json'),
    pull('data/kien-truc/cong-trinh.json')
  ]);
  kienTruc = { quyChe, congTrinh };
  state.kienTruc = kienTruc;
  if (browseState().axis === 'kientruc') {
    paintKienTruc();
    syncArchMarkers();
  }
}

function showDauTuTab(id) {
  if (!id) return;
  const sel = document.getElementById('dtGroupPick');
  const cur = document.querySelector('#axisDauTu [data-dt-pane]:not([hidden])')?.dataset?.dtPane
    || sel?.value
    || '';
  if (sel && sel.value !== id) sel.value = id;
  if (cur === id) return;
  document.querySelectorAll('#axisDauTu [data-dt-pane]').forEach(pane => {
    pane.hidden = pane.dataset.dtPane !== id;
  });
  paintAxisAll();
  document.dispatchEvent(new CustomEvent('qh:dt-tab', { detail: { id } }));
}

function initDauTuTabs() {
  // Mặc định «Toàn bộ dự án» (value=all); sync từ #dtGroupPick trên #layerTools.
  const start = document.getElementById('dtGroupPick')?.value || 'all';
  document.querySelectorAll('#axisDauTu [data-dt-pane]').forEach(pane => {
    pane.hidden = pane.dataset.dtPane !== start;
  });
  document.getElementById('dtGroupPick')?.addEventListener('change', (e) => {
    showDauTuTab(e.target.value);
  });
}

export function initChuyenNganh() {
  if (booted || !document.getElementById('axisHanhChinh')) return;
  booted = true;
  document.addEventListener('qh:qhc-raster-ready', () => paintQhc25Htkt());
  document.addEventListener('qh:project-list-painted', () => paintProjectHtktHosts());
  document.addEventListener('qh:axis-all-paint', () => {
    paintAxisAll();
    paintForeignAxes();
  });
  document.getElementById('axisForeignStrip')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-axis-foreign]');
    if (!btn) return;
    const id = btn.dataset.axisForeign;
    const tabId = btn.dataset.axisForeignTab || '';
    if (!AXIS_LETTER[id]) return;
    if (tabId) clearAxisSubTab(id, tabId);
    else {
      // Chip cả trục chỉ tắt trục khác; tab con mới được tắt trên trục đang xem.
      if (id === browseState().axis) return;
      clearAxisLayers(id);
    }
    paintForeignAxes();
    paintAxisAll();
  });
  initDauTuTabs();
  map?.on('mousemove', onDvhcMouseMove);
  map?.on('mouseout', hideDvhcTip);
  document.addEventListener('qh:dvhc-at', (e) => { if (e.detail) consumeDvhcMapClick(e.detail); });
  const q = searchParams();
  const shareView = SHARE_KEYS.some(k => q.has(k));
  const openDeep = q.has('nganh') || q.has('truc');
  const deep = readFacetUrl();

  // Không có link chia sẻ hay link sâu: trục Quy hoạch, QHC 1/25.000, phạm vi cả thành phố.
  // Không khôi phục lớp / ảnh nền từ lần trước — HTML mặc định (chk_bound + QHC 1/25.000).
  if (!shareView && !openDeep) {
    setAreaFilter({ ...AREA_TP }, 'startup', { url: false });
    setBrowseState({ axis: 'quyhoach', sector: browseState().sector, level: 'QHC25' }, { url: false });
    setLevel('qhc25', { keepView: true });
    showPlanPane();
    openQhc25Layers();
  } else if (deep.axis || deep.nganh) {
    setBrowseState({ axis: deep.axis || (deep.nganh ? 'hatang' : 'quyhoach'), sector: deep.nganh || undefined }, { url: false });
  }

  document.getElementById('layerMain')?.addEventListener('click', (e) => {
    const viewBtn = e.target.closest('[data-view-mode]');
    if (viewBtn) {
      if (browseState().axis === 'kientruc') return;
      const mode = viewBtn.dataset.viewMode === 'HT' ? 'HT' : 'QH';
      if (browseState().axis === 'hanhchinh') {
        adminColumn = mode;
        if (getViewMode() !== 'HT') setViewMode('HT');
        setDvhcClassMode(mode === 'QH' ? 'QH' : 'HT');
        // Đang chia đôi + tab Đô thị: giữ cặp đô thị HT|QH; cột HT/QH đổi danh sách + lớp ĐVHC.
        if (adminTabId() === 'dothi' && !isSplitOn()) {
          showUrbanPlanOnBase(mode === 'QH');
        } else if (adminTabId() === 'dothi' && isSplitOn()) {
          showUrbanPlanOnBase(false);
        } else {
          showUrbanPlanOnBase(false);
        }
        paintAdminList();
        paintViewSwitch();
        document.dispatchEvent(new CustomEvent('qh:legend-sync'));
        return;
      }
      setViewMode(mode);
      paintViewSwitch();
      return;
    }
    if (e.target.closest('#btnAxisAll')) {
      toggleAxisAll();
      return;
    }
    const archTabBtn = e.target.closest('[data-arch-tab]');
    if (archTabBtn) {
      const next = archTabBtn.dataset.archTab === 'quyche' ? 'quyche' : 'congtrinh';
      if (next !== archTab) {
        archTab = next;
        paintKienTruc();
        paintForeignAxes();
      }
      return;
    }
    if (isArchFilePick(e.target)) return;
    const photoOpen = e.target.closest('[data-arch-photo-open]');
    if (photoOpen) {
      openMedia(photoOpen.dataset.archPhotoOpen, photoOpen.dataset.archPhotoTitle || '');
      return;
    }
    const photoDel = e.target.closest('[data-arch-photo-del]');
    if (photoDel) {
      const [id, slot] = String(photoDel.dataset.archPhotoDel || '').split(':');
      removeArchPhoto(id, Number(slot));
      return;
    }
    const pdfOpen = e.target.closest('[data-arch-pdf-open]');
    if (pdfOpen) {
      const url = archPdfUrl();
      if (url) openInlinePdf(url, 'Quyết định 1152/QĐ-UBND', 'qd-1152.pdf');
      return;
    }
    const docOpen = e.target.closest('[data-arch-doc-open]');
    if (docOpen) {
      openInlinePdf(docOpen.dataset.archDocOpen, docOpen.dataset.archDocTitle || 'Quy chế kiến trúc');
      return;
    }
    const archFocus = e.target.closest('[data-arch-focus]');
    if (archFocus) {
      e.preventDefault();
      focusArch(archFocus.dataset.archFocus);
      return;
    }
    const archExpand = e.target.closest('[data-arch-expand]');
    if (archExpand) {
      const id = archExpand.dataset.archExpand;
      if (archOpen.has(id)) archOpen.delete(id);
      else archOpen.add(id);
      paintKienTruc();
      return;
    }
    const archGroup = e.target.closest('[data-arch-group-toggle]');
    if (archGroup) {
      const id = archGroup.dataset.archGroupToggle;
      if (archClosed.has(id)) archClosed.delete(id);
      else archClosed.add(id);
      paintKienTruc();
      return;
    }
    const qcTabBtn = e.target.closest('[data-qc-tab]');
    if (qcTabBtn) {
      qcTab = qcTabBtn.dataset.qcTab;
      qcSelLoai = '';
      paintKienTruc();
      return;
    }
    const qcPrinted = e.target.closest('[data-qc-printed-page]');
    if (qcPrinted) {
      openInlinePdf(quyChePdfHrefFromPrinted(qcPrinted.dataset.qcPrintedPage), 'Quy chế QLKT TP Huế (QĐ 131/2026)');
      return;
    }
    const qcPage = e.target.closest('[data-qc-page]');
    if (qcPage) {
      const p = parseInt(qcPage.dataset.qcPage, 10);
      if (p > 0) openInlinePdf(`${QUYCHE_PDF_URL}#page=${p}`, 'Quy chế QLKT TP Huế (QĐ 131/2026)');
      return;
    }
    const qcSelBtn = e.target.closest('[data-qc-sel-loai]');
    if (qcSelBtn) {
      qcSelLoai = qcSelBtn.dataset.qcSelLoai || '';
      paintKienTruc();
      return;
    }
    const adminTab = e.target.closest('[data-admin-tab]');
    if (adminTab) {
      const id = adminTab.dataset.adminTab === 'dothi' ? 'dothi' : 'dvhc';
      document.querySelectorAll('[data-admin-tab]').forEach(btn => {
        const on = btn.dataset.adminTab === id;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-selected', String(on));
      });
      const adminSel = document.getElementById('adminTabSelect');
      if (adminSel && adminSel.value !== id) adminSel.value = id;
      if (id !== 'dvhc') clearDvhcMulti({ paint: true });
      if (adminScoreOn) setChamDiemOpen(true, { scope: id === 'dothi' ? 'urban' : 'xa' });
      syncAdminPanes();
      syncAdminBrowseClass();
      syncAdminClassMaps();
      paintForeignAxes();
      return;
    }
    const waterPlant = e.target.closest('[data-cnu-plant]');
    if (waterPlant) {
      pickCapNuocPlant(waterPlant.dataset.cnuPlant);
      const layer = capNuocPlantLayer(getLayers());
      if (layer && !isLayerOn(layer.id)) setLayerOn(layer, true, { frame: false });
      paint();
      return;
    }
    const sectorBtn = e.target.closest('[data-cn-sector]');
    if (sectorBtn) {
      const id = sectorBtn.dataset.cnSector;
      if (id === 'tong-hop-duong-ong') pipeOn = true;
      else {
        pipeOn = false;
        setBrowseState({ sector: id, axis: 'hatang' });
      }
      paint();
      publishSectorLegend(true);
      scheduleSave();
      return;
    }
    // Checkbox đồ án [data-cn-scheme] cũng mang data-cn-level nên không coi là nút đổi cấp,
    // nếu không paint() dựng lại DOM giữa click làm mất sự kiện change (không bật được đồ án).
    const levelBtn = e.target.closest('[data-cn-level]:not([data-cn-scheme])');
    if (levelBtn) {
      setBrowseState({ level: levelBtn.dataset.cnLevel });
      paint();
      scheduleSave();
      return;
    }
    const fold = e.target.closest('[data-cn-fold]');
    if (fold) {
      const slug = fold.dataset.cnFold;
      if (openSchemes.has(slug)) openSchemes.delete(slug); else openSchemes.add(slug);
      paint();
      return;
    }
    const gt25Fold = e.target.closest('[data-gt25-fold]');
    if (gt25Fold) {
      gt25ChildrenOpen = !gt25ChildrenOpen;
      paintGt25Children();
      applyLayerQuery();
      return;
    }
    const qhc25Fold = e.target.closest('[data-qhc25-fold]');
    if (qhc25Fold) {
      const id = qhc25Fold.dataset.qhc25Fold;
      if (qhc25OpenSectors.has(id)) qhc25OpenSectors.delete(id); else qhc25OpenSectors.add(id);
      paintQhc25Htkt();
      applyLayerQuery();
      return;
    }
    const htktNetEdit = e.target.closest('[data-htkt-net-edit]');
    if (htktNetEdit) {
      const host = htktNetEdit.closest('[data-scheme-htkt]');
      const sector = htktNetEdit.dataset.htktNetEdit;
      const tenQH = host?.dataset.tenQh || '';
      const phase = host?.dataset.phase === 'HT' ? 'HT' : 'QH';
      if (tenQH && sector) editProjectNetForSector(tenQH, sector, phase);
      return;
    }
    const htktFold = e.target.closest('[data-htkt-fold]');
    if (htktFold) {
      const host = htktFold.closest('[data-scheme-htkt]');
      const sector = htktFold.dataset.htktFold;
      const slug = host?.dataset.slug || '';
      const kind = host?.dataset.kind === 'hien-trang' ? 'hien-trang' : 'quy-hoach';
      if (slug && sector) {
        const key = projectHtktKey(slug, kind, sector);
        if (projectHtktOpen.has(key)) projectHtktOpen.delete(key); else projectHtktOpen.add(key);
        paintSchemeHtkt(host);
        applyLayerQuery();
      }
      return;
    }
    const capBtn = e.target.closest('[data-cs-open]');
    if (capBtn) {
      const slug = capBtn.dataset.csOpen;
      if (capOpen.has(slug)) capOpen.delete(slug); else capOpen.add(slug);
      paint();
      return;
    }
    const sortBtn = e.target.closest('[data-dvhc-sort]');
    if (sortBtn) {
      const key = sortBtn.dataset.dvhcSort;
      if (key === dvhcSortKey) dvhcSortDir *= -1;
      else {
        dvhcSortKey = key;
        // Tên A→Z; dân số / diện tích / loại: lớn → nhỏ lần bấm đầu.
        dvhcSortDir = key === 'name' ? 1 : -1;
      }
      paintAdminList();
      return;
    }
    const kvBtn = e.target.closest('[data-kv]');
    if (kvBtn) {
      const area = parseKv(kvBtn.dataset.kv) || { ...AREA_TP };
      const name = area.type === 'tp' ? DVHC_CITY.name : areaLabel(area);
      // Tab ĐVHC: Shift+click thêm/bớt như chọn nhiều lô; tab khác giữ chọn một.
      if (isDvhcBrowse()) {
        selectDvhcName(name, { zoom: true, shift: isShiftClick(e) });
      } else {
        setAreaFilter(area, 'user');
        if (area.type === 'xa') focusWard(name);
        else if (area.type === 'tp') focusWard(DVHC_CITY.name);
      }
      return;
    }
  });
  const layerMain = document.getElementById('layerMain');
  // Giữ cuộn trước khi hộp thoại file mở / focus input: lúc này panel dễ bị trình duyệt kéo thành nền đen.
  layerMain?.addEventListener('pointerdown', (e) => {
    if (!isArchFilePick(e.target)) return;
    holdArchFileScroll();
  }, true);
  layerMain?.addEventListener('focusin', (e) => {
    if (!e.target?.classList?.contains('arch-file')) return;
    applyArchFileScrollHold();
  });
  window.addEventListener('focus', () => {
    if (!archFileScrollHold || browseState().axis !== 'kientruc') return;
    const snap = archFileScrollHold;
    restoreArchScroll(snap);
    requestAnimationFrame(() => restoreArchScroll(snap));
    // Hủy hộp thoại thì không có change: bỏ hold sau một nhịp. Đang upload thì takeArchFileScrollHold đã lấy.
    setTimeout(() => {
      if (archFileScrollHold === snap) archFileScrollHold = null;
    }, 300);
  });
  layerMain?.addEventListener('change', (e) => {
    const pdfInput = e.target.closest('[data-arch-pdf-file]');
    if (pdfInput) {
      const file = pdfInput.files && pdfInput.files[0];
      pdfInput.blur();
      pdfInput.value = '';
      uploadArchPdf(file);
      return;
    }
    const photoInput = e.target.closest('[data-arch-photo]');
    if (photoInput) {
      const files = [...(photoInput.files || [])];
      const id = photoInput.dataset.archPhoto;
      photoInput.blur();
      photoInput.value = '';
      uploadArchPhotos(id, files);
      return;
    }
    const archBox = e.target.closest('[data-arch]');
    if (archBox) {
      const id = archBox.dataset.arch;
      if (archBox.checked) archHidden.delete(id);
      else archHidden.add(id);
      archBox.closest('.project-row')?.classList.toggle('is-off', !archBox.checked);
      syncArchMarkers();
      paintAxisAll();
      return;
    }
    if (e.target.id === 'chk_gt25' || e.target.hasAttribute?.('data-gt25-head')) {
      if (!gt25HeadApplying) setGt25Head(!!e.target.checked);
      if (e.target.checked) {
        gt25ChildrenOpen = true;
        paintGt25Children();
        publishSectorLegend(true, QHC25_GT_SECTOR);
      }
      return;
    }
    const layerId = e.target.closest('[data-cn-layer]')?.dataset.cnLayer;
    if (layerId) {
      const layer = getLayers().find(l => l.id === layerId);
      // Lớp GIS giao thông QHC 1/25.000 phủ cả TP: tick con không fitBounds (giữ khung đang xem).
      const gtQhc25Child = layer?.sector === QHC25_GT_SECTOR
        && !!e.target.closest('#gt25Children, #qhc25HtktHt, #qhc25HtktQh');
      if (layer) setLayerOn(layer, e.target.checked, {
        frame: e.target.checked && !layer.bind && !gtQhc25Child && !gt25CanvasKind(layer)
      });
      if (e.target.closest('#gt25Children')) syncGt25Head();
      if (e.target.checked && layer) publishSectorLegend(true, layer.sector);
      return;
    }
    const htktSector = e.target.closest('[data-htkt-sector]');
    if (htktSector) {
      const id = htktSector.dataset.htktSector;
      const host = htktSector.closest('[data-scheme-htkt]');
      const slug = host?.dataset.slug || '';
      const level = host?.dataset.level || '';
      const kind = host?.dataset.kind === 'hien-trang' ? 'hien-trang' : 'quy-hoach';
      const rows = schemeSectorLayers(id, level, slug, kind);
      const turnOn = e.target.checked;
      if (turnOn && slug) projectHtktOpen.add(projectHtktKey(slug, kind, id));
      rows.forEach((l) => setLayerOn(l, turnOn));
      if (host) paintSchemeHtkt(host);
      if (turnOn) publishSectorLegend(true, rows[0]?.sector || id);
      return;
    }
    const qhc25Sector = e.target.closest('[data-qhc25-sector]');
    if (qhc25Sector) {
      const id = qhc25Sector.dataset.qhc25Sector;
      const host = qhc25Sector.closest('#qhc25HtktHt, #qhc25HtktQh');
      const kind = host?.id === 'qhc25HtktHt' ? 'hien-trang'
        : host?.id === 'qhc25HtktQh' ? 'quy-hoach'
          : qhc25PhaseKind();
      const rows = qhc25SectorLayers(id, kind);
      const turnOn = e.target.checked;
      if (turnOn) qhc25OpenSectors.add(id);
      // Tick ngành chỉ bật/tắt vector. QH giao thông: cascade qua group #chk_gt25. Raster độc lập.
      if (id === QHC25_GT_SECTOR && kind === 'quy-hoach') {
        if (turnOn) {
          gt25ChildrenOpen = true;
          qhc25OpenSectors.add(id);
          paintQhc25Htkt();
        }
        setGt25Head(turnOn);
        paintQhc25Htkt();
        if (turnOn) publishSectorLegend(true, QHC25_GT_SECTOR);
        return;
      }
      rows.forEach(l => setLayerOn(l, turnOn));
      paintQhc25Htkt();
      if (turnOn) publishSectorLegend(true, rows[0]?.sector || id);
      return;
    }
    const schemeEl = e.target.closest('[data-cn-scheme]');
    const slug = schemeEl?.dataset.cnScheme;
    if (!slug) return;
    const { sector, level } = browseState();
    const rows = listedForScheme(sector, schemeEl.dataset.cnLevel || level, slug);
    if (e.target.checked) openSchemes.add(slug);
    rows.forEach(l => setLayerOn(l, e.target.checked));
    // Tắt cả đồ án QHC 1/25.000: nếu không còn lớp con QH giao thông nào bật thì hạ #chk_gt25,
    // nếu không paintGt25Children() thấy head còn bật + con đều tắt sẽ bật lại 5 lớp quy hoạch.
    if (!e.target.checked) {
      const head = document.getElementById('chk_gt25');
      if (head?.checked) {
        const kids = qhc25GtChildLayers('quy-hoach');
        if (kids.length && kids.every((l) => !isLayerOn(l.id))) {
          head.checked = false;
          head.indeterminate = false;
        }
      }
    }
    if (e.target.checked) publishSectorLegend(true);
  });
  document.addEventListener('qh:axis-tab', (e) => {
    const id = e.detail?.id;
    if (!id || openingAxis) return;
    levelTab = false;
    axisBeforeUrban = null;
    const openPanel = !!e.detail?.openPanel;
    const keepCamera = e.detail?.keepCamera !== false;
    // Đổi trục / giữ trục từ menu chuột phải: không bao giờ xổ droplist A–F.
    setMagMenu(false);
    // Đã đúng trục: vẫn mở panel lớp nếu menu chuột phải yêu cầu; vẫn báo dock dưới.
    if (browseState().axis === id) {
      syncMainPane(id);
      if (openPanel) {
        document.dispatchEvent(new CustomEvent(RIGHT_TAB_EVENT, { detail: { tab: 'tabLayers', open: true } }));
      }
      document.dispatchEvent(new CustomEvent('qh:axis-shown', { detail: { id, prev: id, changed: false } }));
      return;
    }
    showAxis(id, { openPanel, url: true, keepCamera });
  });
  document.addEventListener(LEVEL_EVENT, (e) => {
    paintForeignAxes();
    // QHC 1/25.000 chỉ một đồ án: luôn xổ cây a/b; fold Không gian / ngành (lớp thành phần) vẫn mặc định thu.
    if (e.detail?.level === 'qhc25') openQhc25Layers();
    if (!listenLevel) return;
    const { level, prev } = e.detail || {};
    if (!level || level === prev) return;
    if (level === 'urban') {
      if (browseState().axis !== 'hanhchinh') axisBeforeUrban = browseState().axis;
      levelTab = true;
      // keepView: bỏ chọn đồ án quay về đô thị — không centerOnCity.
      showAxis('hanhchinh', { url: false, keepCamera: !!e.detail?.keepView });
      document.querySelector('[data-admin-tab="dothi"]')?.click();
      return;
    }
    if (!levelTab || !axisBeforeUrban) return;
    const back = axisBeforeUrban;
    axisBeforeUrban = null;
    levelTab = false;
    showAxis(back, { url: false });
  });
  document.getElementById('axisDock')?.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-axis-dock]');
    if (tab) showAxis(tab.dataset.axisDock, { openPanel: true });
  });
  document.addEventListener('change', (e) => {
    if (applying) return;
    const id = e.target?.id;
    if (!id) return;
    const hits = getLayers().filter(l => l.bind === id);
    if (hits.length) {
      hits.forEach(l => setLayerFlag(l.id, !!e.target.checked));
      paint();
    }
    if (EXTRA_CHECKS.includes(id) || hits.length) scheduleSave();
    if (id.startsWith('chk_') || e.target.type === 'checkbox') paintForeignAxes();
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('.btn-dot-buffer')) queueMicrotask(() => paintForeignAxes());
  });
  document.addEventListener(URBAN_FOCUS_EVENT, (e) => {
    const key = e.detail || null;
    noteUrbanFocus(key, key === 'u:hue' || key === 'gp:hue');
  });
  document.addEventListener(GP_SCOPE_EVENT, (e) => {
    if (getLevel() === 'urban') return;
    const d = e.detail;
    if (!d) noteUrbanFocus(null, false);
    else noteUrbanFocus(`gp:${d.id}`, !!d.city || d.id === 'hue');
  });
  document.addEventListener('cadparcels:loaded', () => { paint(); paintMatrix(); });
  document.addEventListener('sotay:validity', () => { paint(); });
  onFacet(() => paint());
  document.getElementById('cnMatrix')?.addEventListener('toggle', (e) => { if (e.target.open) paintMatrix(); });

  const track = document.getElementById('layerMagTrack');
  let swipeX = null;
  let swiped = false;
  track?.addEventListener('pointerdown', (e) => {
    swipeX = e.clientX;
    if (e.pointerType === 'touch') track.setPointerCapture?.(e.pointerId);
  });
  track?.addEventListener('pointerup', (e) => {
    if (swipeX == null) return;
    const dx = e.clientX - swipeX;
    swipeX = null;
    if (Math.abs(dx) < 42) return;
    stepMag(dx < 0 ? 1 : -1);
    swiped = true;
    setTimeout(() => { swiped = false; }, 0);
  });
  track?.addEventListener('click', (e) => {
    if (openingAxis) {
      setMagMenu(false);
      return;
    }
    if (swiped) { swiped = false; e.stopPropagation(); e.preventDefault(); return; }
    const tab = e.target.closest('[data-main-tab]');
    if (!tab) return;
    if (tab.dataset.mainTab !== browseState().axis) { setMagMenu(false); return; }
    e.stopPropagation();
    e.preventDefault();
    const menu = document.getElementById('layerMagMenu');
    setMagMenu(!!menu?.hidden);
  }, true);
  document.getElementById('layerMag')?.addEventListener('click', (e) => {
    const step = e.target.closest('[data-mag-step]');
    if (step) { stepMag(Number(step.dataset.magStep)); return; }
    const go = e.target.closest('[data-mag-go]');
    if (!go) return;
    goMag(go.dataset.magGo);
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#layerMag')) setMagMenu(false);
  });
  window.addEventListener('resize', () => { if (!document.getElementById('layerMagMenu')?.hidden) placeMagMenu(); });
  if (openDeep) showAxis(browseState().axis, { url: false, keepCamera: searchParams().has('ll') });
  else if (!shareView) showAxis('quyhoach', { url: false });
  else showAxis(getLevel() === 'urban' ? 'hanhchinh' : (browseState().axis || 'quyhoach'), { url: false });
  listenLevel = true;
  document.getElementById('layerMain')?.addEventListener('change', (e) => {
    const sectorPick = e.target.closest('[data-cn-sector-pick]');
    if (sectorPick) {
      const id = sectorPick.value;
      if (id === 'tong-hop-duong-ong') pipeOn = true;
      else {
        pipeOn = false;
        setBrowseState({ sector: id, axis: 'hatang' });
      }
      paint();
      publishSectorLegend(true);
      scheduleSave();
      return;
    }
    const levelPick = e.target.closest('[data-cn-level-pick]');
    if (levelPick) {
      setBrowseState({ level: levelPick.value });
      paint();
      scheduleSave();
      return;
    }
    const areaPick = e.target.closest('[data-cn-area-pick]');
    if (areaPick) {
      setAreaFilter(parseKv(areaPick.value) || { ...AREA_TP }, 'user');
      scheduleSave();
    }
  });
  document.getElementById('rpDock')?.addEventListener('click', (e) => {
    const waterZone = e.target.closest('[data-cnu-zone]');
    if (!waterZone || waterZone.matches('input')) return;
    pickCapNuocZone(waterZone.dataset.cnuZone);
    paint();
  });
  document.getElementById('rpDock')?.addEventListener('change', (e) => {
    const master = e.target.closest('[data-cnu-zones]');
    if (master) {
      setCapNuocZones(master.checked);
      paint();
      return;
    }
    const one = e.target.closest('[data-cnu-zone-on]');
    if (one) {
      setCapNuocZoneOn(one.dataset.cnuZoneOn, one.checked);
      paint();
      return;
    }
    const box = e.target.closest('#legendHtkt [data-cn-form]');
    if (!box) return;
    const id = box.dataset.cnForm;
    if (box.disabled || pipeOn) {
      box.checked = pipeOn ? id === 'line' : !!geomOn[id];
      return;
    }
    if (!box.checked && !['point', 'line', 'polygon'].some(key => key !== id && geomOn[key])) {
      box.checked = true;
      return;
    }
    geomOn[id] = box.checked;
    paint();
  });
  bindCommitSearch(document.getElementById('layerSearch'), (v) => {
    layerQuery = v;
    paintAdminList();
    paintXahoiList();
    applyLayerQuery();
    document.dispatchEvent(new CustomEvent(LAYER_SEARCH_EVENT, { detail: { query: v } }));
  });
  // Vào CTKH: xóa từ khóa đồ án còn lại — nếu giữ thì paint() / is-filter-hide làm mất cả 3 mục.
  document.addEventListener('qh:program-tab', () => {
    const el = document.getElementById('layerSearch');
    const had = !!(layerQuery || (el && (el.value || committedSearchOf(el))));
    if (el) {
      el.value = '';
      setCommittedSearch(el, '');
    }
    layerQuery = '';
    applyLayerQuery();
    if (had) document.dispatchEvent(new CustomEvent(LAYER_SEARCH_EVENT, { detail: { query: '' } }));
  });
  // Droplist A → click nút ẩn để tái dùng listener (ensureAdminTab…).
  document.getElementById('adminTabSelect')?.addEventListener('change', (e) => {
    const id = e.target?.value === 'dothi' ? 'dothi' : 'dvhc';
    if (adminTabId() === id) return;
    document.querySelector(`[data-admin-tab="${id}"]`)?.click();
  });
  document.getElementById('btnAdminChamDiem')?.addEventListener('click', () => {
    setAdminScoreOn(!adminScoreOn);
  });
  document.getElementById('archTabSelect')?.addEventListener('change', (e) => {
    const next = e.target?.value === 'quyche' ? 'quyche' : 'congtrinh';
    if (next === archTab) return;
    archTab = next;
    qcSearch = '';
    qcSelLoai = '';
    paintKienTruc();
    paintForeignAxes();
  });
  document.getElementById('axisKienTruc')?.addEventListener('input', (e) => {
    if (!e.target.matches('[data-qc-search]')) return;
    qcSearch = e.target.value;
    qcSelLoai = '';
    paintKienTruc();
  });
  let splitWasOn = false;
  onViewChange(({ view, split }) => {
    const justOn = !!split && !splitWasOn;
    splitWasOn = !!split;
    // Chỉ khi vừa bật chia đôi: mặc định cặp đô thị HT|QH + droplist mở.
    // Không gọi lại khi đổi đồng tâm/lệch tâm hay đổi view — tránh reset QH756→QHC25.
    if (justOn) {
      applyAdminUrbanSplit(true);
      paintViewSwitch();
      return;
    }
    if (adminMapOn && !split) {
      applyAdminUrbanSplit(false);
    }
    if (adminMapOn && view === 'QH') {
      adminColumn = 'QH';
      setViewMode('HT');
      showUrbanPlanOnBase(!isSplitOn());
      paintViewSwitch();
      return;
    }
    paintViewSwitch();
  });
  paintViewSwitch();
  initXahoiList();
  const gp = document.getElementById('gpList');
  if (gp) new MutationObserver(() => filterGp()).observe(gp, { childList: true });

  loadKienTruc();
  initCapacityEditor();
  initCapNuocMap();
  Promise.all([loadFacetCatalog(), loadSynth(), loadPlanRadii(), loadCongSuat(), loadCapNuocDoc()]).then(() => {
    seedFromDom();
    // Đồng bộ ô lớp theo cấp đang giữ (init / viewLink / droplist). Không ép lại qhc25 —
    // ép sau catalog (~vài giây) đè QHPK từ link chia sẻ hoặc droplist đã chọn.
    setLevel(getLevel(), { keepView: true });
    ready = true;
    mountCapacityHosts();
    paint();
  }).catch(err => {
    ready = true;
    console.warn('Sáu trục', err);
  });
}
