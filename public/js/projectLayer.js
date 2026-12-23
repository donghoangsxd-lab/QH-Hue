// Mục Quy hoạch (tab Lớp dữ liệu): 4 nhóm cấp theo droplist (QHC 1/25.000, QHC 1/10.000, QHPK 1/2.000,
// QHCT 1/500) gồm dòng lớp riêng của cấp (#planStaticRows) và đồ án nhập. Toàn thành phố: QHPK và QHCT
// liệt kê phẳng, mỗi đồ án một dòng, xếp theo tên. Chỉ gom theo phường khi đang chọn phường hoặc phạm vi
// đô thị / xã / tổ dân phố. QHC liệt kê thẳng.
// Hai luồng: (1) Info — bấm tên / ranh → focusedProject + mask + #projectBrief giữa màn; bấm ranh / nền
// đồ án khác → trySwitchProjectAt (vẫn info; LOT_CLICK_EVENT ưu tiên switch trước khi mở lô); bấm lô trong
// đồ án đang xem → PROJECT_TO_LOTS_EVENT / exitProjectInfo (lô phẳng, bỏ mask); × / Esc / bấm ngoài ranh →
// exitProjectToBoundary (bỏ mask; QHPK lazy về mọi lô tile đang bật, QHCT và ?lotTiles=0 về chỉ ranh).
// (2) Lô phẳng — QHPK lazy tick sẵn mọi đồ án có tile; QHC/QHCT và ?lotTiles=0 tick mới mở.
// không mask/brief; bấm ranh đồ án ngoài → tryOpenFlatLotsAt (cộng lô, giữ khung); chồng ranh = lô đang mở;
// quay info chỉ bấm tên list. Đã mở lô (info hoặc phẳng): tắt PE cả pane ranh + interactive false
// trên ranh đã mở — tránh canvas ranh nuốt click lô; mở đồ án khác qua map → tryOpenFlatLotsAt.
import { state } from './state.js';
import {
  map, PARCEL_MIN_ZOOM, refreshProjectLots, focusProjectLots, loadCadParcels, setProjectInfraVisible, showProjectLot, landCode,
  ensureProjectLotPointer
} from './mapEngine.js';
import { planMap, isCompareOn, onCompareChange, passToolClick } from './planMap.js';
import {
  projectLayersOf, removeCachedLayer, layerKey, isLayerHidden, cachedLots, PROJECT_INFO_EVENT, byProjectAreaDesc, focusedProjectName, ensureQhcHtLots,
  wardScopeName, projectShown, kindOn, kindChkOf, qhpkBoundaryOnly, schemeInteriorOn, PLACE_DETAIL_ZOOM, ensureProjectNet, noteNetSaved, netFeaturesFromText, loadCatalog,
  PROJECT_LAYERS, PROJECT_TO_LOTS_EVENT, LOT_CLICK_EVENT
} from './projectFiles.js';
import { planKeyOf, canonicalTenQH } from './planKey.js';
import { lotTypeLabel } from './lotPopup.js';
import { qhc10SchemeListLabel } from './qhc10ListLabels.js';
import { PLAN_LEVELS, planLevelOf, OPEN_PROJECT_EVENT } from './generalPlan.js';
import { isCoreWard } from './qhc2045.js';
import { refreshQhct } from './qhctLayer.js';
import { getLevel, setLevel, levelScope, LEVEL_EVENT, listedLevels } from './mapLevel.js';
import { isLevelPair, sideOf, onSplitPair } from './splitPair.js';
import { geeApi, markDataWritten } from './api.js';
import { signOutAdmin } from './uiComponents.js';
import { PROJECT_VIEW_EXIT_EVENT } from './projectReview.js';
import { escapeHtml, fmtNum, formatPlanArea, ico, showToast, RIGHT_TAB_EVENT, bindCommitSearch, setCommittedSearch } from './utils.js';
import { openOrAssign, openAssign, openDecision, openPropose, openProposalReview } from './decisionViewer.js';
import { openLayerPick, paintLayerDecisions, layerIdOfName } from './layerDecisions.js';
import { dossierAdjustments, adjustmentSiteCount, refreshAdjustLayer, ADJUST_LAYER_KEY, ADJUST_CHANGE_EVENT } from './adjustLayer.js';
import { pickDecisionCite } from './decisionCite.js';
import { namesOfProject, withLevelPrefix } from './projectNames.js';
import { consumeCatalogLinkPick } from './catalogLinkPick.js';
import { displayNameForTenQH, displayNameOfProject, tomTatNameOfProject, decisionYearForTenQH, SOTAY_DISPLAY_EVENT } from './soTayDisplay.js';
import { PHANLO_LAYER_KEY, qhctPhanLoForEntry } from './qhctPhanLoCore.js';
import { setQhctPhanLoSlugs } from './qhctPhanLoLayer.js';
import { isSchemeArchived, SOTAY_VALIDITY_EVENT } from './schemeValidity.js';
import {
  dossierMenuHtml, closeAllDossierMenus, toggleDossierMenu, latestDocOf
} from './dossierAttach.js';
import { enabledSchemes, schemeDetailOpen, schemeHomeWard, NO_SCHEME_WARD, groupSchemesByWard } from './schemeVisibility.js';
import { clearQhpkTileLotsOff, isQhpkTileFile, registerQhpkTileAlias, isQhcTileFile, qhpkTilesOn, qhpkTilesLazy, qhcTilesLazy, qhcTilesOn, setQhpkTileLots, setQhcTileLots } from './qhpkTiles.js';
import { getAreaFilter, onFacet, schemeRecords as catalogSchemeRecords, layersFor } from './facetStore.js';
import { isCotDenLayer } from './htktModel.js';
import {
  STORAGE_VERSION, STORAGE_VERSION_KEY, HIDDEN_KIND_FIX_KEY, HIDDEN_PROJECTS_KEY,
  parseNameList, durableLayerKeys, isBoundaryLayerKey
} from './storageSchema.js';
import { kmlTextFromFile, boundaryPolygonsFromKml } from './kmlLoad.js';
import { pointInGeom } from './qhpkOverlap.js';
import {
  coarsePointer, onOverlapReveal, qhpkOverlapTipAllowed, revealRows, revealTip,
  setOverlapHover, toggleOverlapPin
} from './qhpkOverlapIndex.js';
import { clearProjectCover } from './projectCover.js';
import { bindQhpkBoundary } from './qhpkTileLayer.js';
import { geodesicAreaM2 } from './workers/lib/measure.js';


/** group NET_LAYERS → sector catalog HTKT (facetStore). */
const NET_GROUP_SECTOR = {
  'giao-thong': 'giao-thong',
  'cap-nuoc': 'cap-nuoc',
  'cap-dien': 'cap-dien',
  'thoat-nuoc': 'san-nen-thoat-mua',
  'san-nen': 'san-nen-thoat-mua',
  'thoat-thai': 'thoat-nuoc-thai',
  'chat-thai': 'chat-thai-ran-nghia-trang',
  'vien-thong': 'thong-tin-lien-lac'
};
/** sector catalog → group NET (một ngành catalog ↔ một slot net). */
const SECTOR_TO_NET_GROUP = {
  'giao-thong': 'giao-thong',
  'cap-nuoc': 'cap-nuoc',
  'cap-dien': 'cap-dien',
  'san-nen-thoat-mua': 'san-nen',
  'thoat-nuoc-thai': 'thoat-thai',
  'chat-thai-ran-nghia-trang': 'chat-thai',
  'thong-tin-lien-lac': 'vien-thong'
};

const HIDDEN_KEY = HIDDEN_PROJECTS_KEY;
const HIDDEN_LAYERS_KEY = 'qh_hidden_layers';
const SHOWN_NETS_KEY = 'qh_shown_nets';
// Ranh tổng = hợp các lô nới GAP_M rồi co lại GAP_M: lấp đường / khe giữa các lô rộng ≤ 2·GAP_M
const GAP_M = 15;
// Khớp CAD_GEOJSON_MAX_CHARS (api/gee.js) và giới hạn ô Sheet
const BOUNDARY_MAX_CHARS = 45000;
// Quá số lô này thì hợp ranh quá chậm trên trình duyệt → dùng bao lồi
const EXACT_MAX_LOTS = 4000;
// Màu viền do assignColors. Nền mờ OUTLINE_FILL (khớp wash trung tâm ~0.2) khi chỉ hiện ranh; đang mở lô thì 0.
// nonzero: ranh có mảnh trùng nhau vẫn là một vùng (evenodd mặc định khoét thành lỗ, rê / bấm bên trong không trúng)
const OUTLINE_STYLE = { weight: 1.6, opacity: 0.9, dashArray: '6 4', fillOpacity: 0, fillRule: 'nonzero' };
const OUTLINE_GIS = { ...OUTLINE_STYLE, weight: 1.8, dashArray: null };
const OUTLINE_HULL = { ...OUTLINE_STYLE, dashArray: '2 5' };
// Đồ án QHC phạm vi rộng, xem ở mức thu nhỏ: viền liền, đậm (cùng kiểu CORE_WASH vùng trung tâm)
const OUTLINE_QHC = { weight: 2.8, opacity: 1, dashArray: null, fillOpacity: 0 };
// QHPK 1/2.000: chấm-gạch đỏ #ef4444, dày 3 px. Mẫu gấp đôi 4 2 0.5 2 vì đầu nét tròn nuốt khoảng hở ngắn. Vùng bấm vẫn QHPK_LINE_PX.
const OUTLINE_QHPK = { weight: 3, opacity: 0.95, color: '#ef4444', dashArray: '8 4 1 4', lineCap: 'round', lineJoin: 'round', fillOpacity: 0 };
// Nền mờ theo cấp: QHC bằng wash trung tâm; QHPK / QHCT nhẹ hơn để phân biệt trên ảnh vệ tinh
const OUTLINE_FILL = { QHC: 0.2, QHPK: 0.14, QHCT: 0.14 };
// Họ màu theo cấp, đọc rõ trên ảnh vệ tinh. Không vàng / hổ phách: trùng nét ranh phường xã (#fde68a) và đô thị loại I (#facc15).
// QHC lạnh rộng: xanh da trời → cyan → teal → xanh lá. QHPK ấm (cam / hồng), QHCT tím. Cùng cấp kề nhau không trùng màu.
const PALETTES = {
  QHC: [
    '#38bdf8', '#0ea5e9', '#0284c7', '#22d3ee', '#06b6d4', '#67e8f9',
    '#2dd4bf', '#14b8a6', '#0d9488', '#34d399', '#10b981', '#22c55e', '#4ade80', '#86efac'
  ],
  QHPK: ['#fb923c', '#f97316', '#ea580c', '#c2410c', '#f43f5e', '#e11d48', '#fb7185', '#be123c'],
  QHCT: ['#c084fc', '#a855f7', '#8b5cf6', '#d946ef', '#e879f9', '#a78bfa', '#f0abfc', '#7c3aed', '#c026d3']
};
const NEIGHBOR_PAD_DEG = 0.003;

const CITY_NAME = 'Thành phố Huế';
const NO_WARD = NO_SCHEME_WARD;

const $ = (id) => document.getElementById(id);
const isAdmin = () => state.currentUserRole === 'ADMIN' && !!state.authToken;

let projects = [];
// Nhóm phường đang mở trong danh sách; currentWard = phường đang chọn (nhóm đánh dấu, luôn mở). Nhóm cấp mặc định mở
const openGroups = new Set();
const closedLevels = new Set();
let currentWard = null;
let onDeleted = null;
let busy = null;
let belowZoom = null;
let query = '';
const outlineGroups = new Map();
const fallbackCache = new Map();
// Danh sách lớp đang mở: Ten_QH → { loading, error, list: projectLayersOf() }
const expanded = new Set();
const layerInfo = new Map();
let layerBusy = null;
// ============================ RANH TỔNG ĐỒ ÁN ============================

const round6 = (c) => (typeof c[0] === 'number' ? [Math.round(c[0] * 1e6) / 1e6, Math.round(c[1] * 1e6) / 1e6] : c.map(round6));

function exteriorOnly(g) {
  if (!g) return null;
  if (g.type === 'Polygon') return { type: 'Polygon', coordinates: [g.coordinates[0]] };
  if (g.type === 'MultiPolygon') return { type: 'MultiPolygon', coordinates: g.coordinates.map(p => [p[0]]) };
  return null;
}

// turf 6.5 (polygon-clipping) hay lỗi "Unable to complete output ring" do sai số dấu phẩy động; làm tròn tọa độ rồi thử lại,
// không thì cả ranh rơi về bao lồi (phình hàng trăm ha với đồ án ranh lõm)
const UNION_PRECISIONS = [7, 6, 5];

function safeUnion(a, b) {
  try { return turf.union(a, b) || a; } catch (e) { /* thử lại với tọa độ làm tròn */ }
  for (const precision of UNION_PRECISIONS) {
    try {
      return turf.union(turf.truncate(a, { precision }), turf.truncate(b, { precision })) || a;
    } catch (e) { /* giảm độ chính xác */ }
  }
  throw new Error('Không hợp được 2 mảnh ranh lô');
}

function mergedOutline(list) {
  let parts = list.map(g => {
    const lot = turf.simplify(turf.feature(g), { tolerance: 0.00001 });
    return turf.buffer(lot, GAP_M, { units: 'meters', steps: 2 });
  }).filter(f => f && f.geometry);
  while (parts.length > 1) {
    const next = [];
    for (let i = 0; i < parts.length; i += 2) {
      next.push(parts[i + 1] ? safeUnion(parts[i], parts[i + 1]) : parts[i]);
    }
    parts = next;
  }
  if (!parts.length) return null;
  const shrunk = turf.buffer(parts[0], -GAP_M, { units: 'meters', steps: 2 });
  return exteriorOnly((shrunk && shrunk.geometry) || parts[0].geometry);
}

function hullOf(features) {
  const hull = features.length ? turf.convex(turf.featureCollection(features)) : null;
  return hull ? hull.geometry : null;
}

// Đơn giản hóa dần tới khi vừa 1 ô Sheet; vẫn quá thì lấy bao lồi
function fitSize(geom) {
  for (const tol of [0, 0.00002, 0.00005, 0.0001, 0.0002, 0.0005, 0.001]) {
    const g = tol ? turf.simplify(turf.feature(geom), { tolerance: tol }).geometry : geom;
    const out = { type: g.type, coordinates: round6(g.coordinates) };
    if (JSON.stringify(out).length <= BOUNDARY_MAX_CHARS) return out;
  }
  const hull = hullOf([turf.feature(geom)]);
  return hull ? { type: hull.type, coordinates: round6(hull.coordinates) } : null;
}

// File GIS có đối tượng ranh lặp / chồng nhau → hợp thành 1 vùng (mảnh trùng làm sai diện tích và hướng tô nền)
function dissolveParts(g) {
  if (!g || g.type !== 'MultiPolygon' || g.coordinates.length < 2) return g;
  try {
    const merged = g.coordinates.map(c => turf.polygon(c)).reduce((a, b) => safeUnion(a, b));
    return exteriorOnly(merged.geometry) || g;
  } catch (e) {
    return g;
  }
}

/** Rút gọn ranh vừa 45.000 ký tự (ô danh mục). Dùng cho ranh file GIS và ranh tự dựng. */
export function fitBoundary(geom) {
  if (!geom || typeof turf === 'undefined') return null;
  try {
    const bare = dissolveParts(exteriorOnly(geom) || geom);
    return fitSize(bare);
  } catch (e) {
    console.warn('Không rút gọn được ranh đồ án:', e);
    return null;
  }
}

/** Ranh tổng đồ án từ ranh các lô (GeoJSON Polygon / MultiPolygon); không dựng được → null */
export function projectBoundary(geometries) {
  if (typeof turf === 'undefined') return null;
  const list = (geometries || []).filter(g => g && (g.type === 'Polygon' || g.type === 'MultiPolygon'));
  if (!list.length) return null;
  let shape = null;
  if (list.length <= EXACT_MAX_LOTS) {
    try { shape = mergedOutline(list); } catch (e) { console.warn('Không hợp được ranh lô đồ án, dùng bao lồi:', e); }
  }
  try {
    if (!shape) shape = hullOf(list.map(g => turf.feature(g)));
    return shape ? fitSize(shape) : null;
  } catch (e) {
    console.warn('Không dựng được ranh tổng đồ án:', e);
    return null;
  }
}

// ============================ DANH SÁCH ĐỒ ÁN ============================

function loadHidden() {
  try {
    // Không khôi phục đồ án ẩn từ phiên trước. Ranh-gioi: applyDefaultRanhOff (mặc định tắt).
    localStorage.removeItem(HIDDEN_KEY);
    localStorage.removeItem(HIDDEN_KIND_FIX_KEY);
    localStorage.setItem(STORAGE_VERSION_KEY, String(STORAGE_VERSION));
    const rawLayers = localStorage.getItem(HIDDEN_LAYERS_KEY);
    const layers = durableLayerKeys(rawLayers);
    const prev = parseNameList(rawLayers);
    if (!layers.ok || layers.list.length !== prev.list.length) {
      localStorage.setItem(HIDDEN_LAYERS_KEY, JSON.stringify(layers.list));
    }
    state.hiddenProjects = new Set();
    state.hiddenProjectLayers = new Set(layers.list);
    applyDefaultHtOff();
    // SDĐ mặc định BẬT mỗi lần mở (khớp PMTiles MapLibre cold open + checkbox cây đồ án).
    applyDefaultSddOn();
    // Ranh giới quy hoạch mặc định TẮT (khớp chú giải ranh MapLibre tắt khi cold open).
    applyDefaultRanhOff();
    state.shownProjectNets = new Set(parseNameList(localStorage.getItem(SHOWN_NETS_KEY)).list);
    // Nội đồ án không có khóa lưu. Xóa để phiên trước không tô lại sau F5.
    state.lotProjects.clear();
  } catch (e) { /* chế độ riêng tư */ }
}

// Ẩn đồ án chỉ trong phiên hiện tại; không ghi máy để F5 / mở lại luôn đủ ranh.
function saveHidden() {
  try { localStorage.removeItem(HIDDEN_KEY); } catch (e) { /* chế độ riêng tư */ }
}

function saveHiddenLayers() {
  try {
    const keys = [...state.hiddenProjectLayers].filter(k => !isBoundaryLayerKey(k));
    localStorage.setItem(HIDDEN_LAYERS_KEY, JSON.stringify(keys));
  } catch (e) { /* chế độ riêng tư */ }
}

function saveShownNets() {
  try { localStorage.setItem(SHOWN_NETS_KEY, JSON.stringify([...state.shownProjectNets])); } catch (e) { /* chế độ riêng tư */ }
}

// Danh mục lấy từ index (không cần đã tải ranh từng lô). infra/lands là số đếm { size }.
// Đồ án chưa có ranh tổng: ranh tạm dựng từ điểm công trình Ten_QH (đã có trong rawDataList)
/** Khớp schemes.json theo slug/mapid (cùng quy tắc axisBrowseLevel). */
function schemeCatalogRowFor(p) {
  const slug = String(p?.slug || '').trim();
  const mapid = p?.mapid != null ? Number(p.mapid) : NaN;
  const rows = catalogSchemeRecords() || [];
  return rows.find((r) => r && (
    (slug && (r.slug === slug || r.catalogScheme === slug))
    || (Number.isFinite(mapid) && Number(r.mapid) === mapid)
  )) || null;
}

const AXIS_SCALE_2000_RE = /1\s*\/\s*2\.?000\b/;

/**
 * Cấp trục B: tên (hoặc tên schemes) có 1/2000 → luôn QHPK (planLevelOf thắng);
 * schemes chỉ nâng QHPK→QHCT khi scale catalog thật sự 500
 * (tránh 20606/20635/19168 nhảy sang QHCT vì schemes.level sai).
 */
function projectLevelFromCatalog(p, tenQH) {
  const row = schemeCatalogRowFor(p);
  const name = String(tenQH || '');
  const sName = String(row?.name || '');
  const scale = Number(row?.scale);
  if (planLevelOf(name) === 'QHC') return 'QHC';
  if (AXIS_SCALE_2000_RE.test(name) || AXIS_SCALE_2000_RE.test(sName)) return 'QHPK';
  if (scale === 500 && String(row?.level || '').toUpperCase() === 'QHCT') return 'QHCT';
  return planLevelOf(name);
}

function collectProjects() {
  const pointsOf = new Map();
  [...state.rawDataList, ...state.planDataList].forEach(it => {
    const name = String(it.tenQH || '').trim();
    const lat = Number(it.lat), lng = Number(it.lng);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    if (!pointsOf.has(name)) pointsOf.set(name, []);
    pointsOf.get(name).push([lng, lat]);
  });
  return assignColors(state.projectCatalog.map(p => {
    const names = namesOfProject(p);
    const schemeRow = schemeCatalogRowFor(p);
    const level = projectLevelFromCatalog(p, names.tenQH);
    if (p.slug) { registerQhpkTileAlias(names.tenQH, p.slug); registerQhpkTileAlias(p.tenQH, p.slug); }
    // Đổi tiền tố tên khi schemes đã sửa cấp (QHPK… → QHCT…) mà projects/index còn tên cũ.
    const schemeName = schemeRow && String(schemeRow.name || '').trim();
    const labeled = schemeName && level && planLevelOf(schemeName) === level
      ? namesOfProject({ ...p, tenQH: schemeName })
      : names;
    if (p.slug) registerQhpkTileAlias(labeled.tenQH, p.slug);
    return {
    name: labeled.tenQH,
    short: labeled.tenRutGon,
    full: labeled.tenDayDu,
    level,
    mapid: p.mapid != null ? Number(p.mapid) : null,
    wards: Array.isArray(p.wards) ? p.wards : [],
    slug: p.slug || '',
    legacy: !!p.legacy,
    infra: { size: Number(p.infra) || 0 },
    lands: { size: Number(p.lands) || 0 },
    shapes: [],
    source: p.boundarySource === 'gis' ? 'gis' : (p.boundary ? 'auto' : null),
    points: p.boundary ? [] : (pointsOf.get(p.tenQH) || []),
    bbox: Array.isArray(p.bbox) && p.bbox.length === 4 ? p.bbox.map(Number) : null,
    pointsOnly: !!p.pointsOnly,
    area: p.boundary ? {
      id: p.tenQH,
      geometry: p.boundary,
      ward: Array.isArray(p.wards) ? p.wards.join(', ') : '',
      time: p.time || '',
      infraCount: Number(p.infra) || 0,
      landCount: Number(p.lands) || 0
    } : null,
    decision: p.decision && p.decision.slug ? {
      slug: p.decision.slug,
      kind: p.decision.kind === 'link' ? 'link' : 'pdf',
      url: p.decision.kind === 'link' ? String(p.decision.url || '') : '',
      name: p.decision.name || 'Quyết định phê duyệt',
      bytes: Number(p.decision.bytes) || 0,
      at: Number(p.decision.at) || 0,
      embed: p.decision.kind === 'link' ? p.decision.embed === true : true
    } : null,
    proposal: p.proposal && p.proposal.at ? {
      name: p.proposal.name || 'Quyết định phê duyệt',
      bytes: Number(p.proposal.bytes) || 0,
      at: Number(p.proposal.at) || 0,
      docs: p.proposal.docs && typeof p.proposal.docs === 'object' ? {
        ...(p.proposal.docs['quy-dinh'] ? {
          'quy-dinh': {
            name: p.proposal.docs['quy-dinh'].name || 'Quy định quản lý',
            bytes: Number(p.proposal.docs['quy-dinh'].bytes) || 0,
            at: Number(p.proposal.docs['quy-dinh'].at) || 0
          }
        } : {}),
        ...(p.proposal.docs['thuyet-minh'] ? {
          'thuyet-minh': {
            name: p.proposal.docs['thuyet-minh'].name || 'Thuyết minh',
            bytes: Number(p.proposal.docs['thuyet-minh'].bytes) || 0,
            at: Number(p.proposal.docs['thuyet-minh'].at) || 0
          }
        } : {})
      } : undefined
    } : null,
    docs: Array.isArray(p.docs) ? p.docs.filter(d => d && d.id && d.at).map(d => ({
      id: String(d.id),
      role: d.role,
      slug: d.slug || p.slug || '',
      kind: d.kind === 'link' ? 'link' : 'pdf',
      url: d.kind === 'link' ? String(d.url || '') : '',
      name: d.name || 'Văn bản',
      bytes: Number(d.bytes) || 0,
      at: Number(d.at) || 0,
      embed: d.kind === 'link' ? d.embed === true : true
    })) : []
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'vi')));
}

// Tô màu tham lam theo thứ tự danh sách, trong cùng một cấp: lấy màu đầu bảng chưa có ở đồ án kề; kề hết màu thì lấy màu ít dùng nhất quanh nó
function assignColors(list) {
  const boxes = list.map(p => {
    const geom = outlineOf(p);
    try { return geom ? turf.bbox(turf.feature(geom)) : null; } catch (e) { return null; }
  });
  const near = (a, b) => a && b && a[0] - NEIGHBOR_PAD_DEG <= b[2] && b[0] - NEIGHBOR_PAD_DEG <= a[2]
    && a[1] - NEIGHBOR_PAD_DEG <= b[3] && b[1] - NEIGHBOR_PAD_DEG <= a[3];
  list.forEach((p, i) => {
    const palette = PALETTES[p.level] || PALETTES.QHPK;
    const used = new Map();
    for (let j = 0; j < i; j++) {
      if (list[j].level !== p.level) continue;
      if (near(boxes[i], boxes[j])) used.set(list[j].color, (used.get(list[j].color) || 0) + 1);
    }
    p.color = palette.find(c => !used.has(c))
      || palette.reduce((best, c) => (used.get(c) < used.get(best) ? c : best), palette[i % palette.length]);
  });
  return list;
}

// Đồ án nhập trước khi có tab DS_DoAn: ranh tạm = bao lồi các lô / điểm (nhanh), nhập lại file để có ranh đúng
function outlineOf(p) {
  if (p.area) return p.area.geometry;
  if (typeof turf === 'undefined') return null;
  const key = `${p.name}|${p.shapes.length}|${p.points.length}`;
  if (fallbackCache.has(key)) return fallbackCache.get(key);
  let geom = null;
  try {
    geom = hullOf([...p.shapes.map(g => turf.feature(g)), ...p.points.map(c => turf.point(c))]);
  } catch (e) { geom = null; }
  fallbackCache.set(key, geom);
  return geom;
}

/** Ranh đồ án đang focus: nguồn nhân bản phác thảo. */
export function focusedProjectSketchSource() {
  const name = state.focusedProject || focusName;
  if (!name) return null;
  const p = projects.find(x => x.name === name);
  if (!p) return null;
  const geometry = outlineOf(p);
  if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) return null;
  return {
    geometry,
    label: p.short || p.name || 'Đồ án quy hoạch',
    kind: 'project',
    map: shownMaps()[0] || null
  };
}

function projectBbox(p) {
  if (Array.isArray(p?.bbox) && p.bbox.length === 4 && p.bbox.every(Number.isFinite)) return p.bbox;
  const geom = outlineOf(p);
  if (!geom || typeof turf === 'undefined') return null;
  try {
    const box = turf.bbox(turf.feature(geom));
    if (Array.isArray(box) && box.length === 4) {
      p.bbox = box;
      return box;
    }
  } catch (e) { /* ranh lỗi */ }
  return null;
}

function boundsOf(p) {
  const box = projectBbox(p);
  if (box) return L.latLngBounds([box[1], box[0]], [box[3], box[2]]);
  const geom = outlineOf(p);
  if (geom) return L.geoJSON(geom).getBounds();
  if (p.points.length) return L.latLngBounds(p.points.map(([lng, lat]) => [lat, lng]));
  return null;
}

function setMaster(on) {
  const master = $('chk_projects');
  if (master) master.checked = on;
  state.showProjects = on;
}

// Bật lớp QHPK mà không ẩn các đồ án còn lại. Ẩn cả nhóm là lỗi cũ (storageSchema phiên 0).
function enableMaster() {
  setMaster(true);
}

// Cấp của đồ án đang tắt: QHC / QHCT bật ô lớp cấp đó (so sánh, lớp droplist giữ nguyên), QHPK gọi master
function turnKindOn(p, master) {
  const chk = $(kindChkOf(p.name));
  if (!chk) { master(); return; }
  chk.checked = true;
  chk.dispatchEvent(new Event('change', { bubbles: true }));
}

function ensureFullLots() {
  state.showProjectInfra = true;
  const infraChk = $('chk_projectInfra');
  if (infraChk) infraChk.checked = true;
}

function zoomTo(p) {
  const b = boundsOf(p);
  if (!b || !b.isValid()) return;
  // MapLibre: map Leaflet = null — vẫn neo focusedProject / lotProjects cho brief + đóng ×.
  if (!map) {
    if (state.focusedProject !== p.name) state.focusedProject = p.name;
    if (p.level === 'QHPK' || p.level === 'QHCT') {
      if (!state.lotProjects.has(p.name)) state.lotProjects.add(p.name);
    }
    return;
  }
  let changed = false;
  if (state.focusedProject !== p.name) { state.focusedProject = p.name; changed = true; }
  if (!kindOn(p.name)) { turnKindOn(p, () => setMaster(true)); changed = true; }
  if (!state.showProjectInfra) { ensureFullLots(); changed = true; }
  if (state.hiddenProjects.delete(p.name)) { saveHidden(); changed = true; }
  if (p.level === 'QHPK' && !state.lotProjects.has(p.name)) { state.lotProjects.add(p.name); changed = true; }
  const view = planMap?.getContainer()?.offsetParent ? planMap : map;
  view.fitBounds(b.pad(0.1), { maxZoom: 18 });
  if (changed) refreshAll();
  focusProjectLots(p.name);
}

// Chế độ xem thông tin đồ án (tên trong list hoặc ranh trên bản đồ): phóng tới, mask, brief giữa màn hình.
// QHPK/QHCT info: chỉ lô của đồ án đang xem (tránh chồng lô đồ án trước khi switch ranh).
function openProject(p) {
  inspectSnap = null;
  viewStash = null;
  focusExtra = null;
  levelPeers = [];
  inspectHostM2 = 0;
  if (p.level === 'QHPK' || p.level === 'QHCT') {
    projects.forEach(x => {
      if (x.level === p.level && x.name !== p.name) state.lotProjects.delete(x.name);
    });
  }
  if (!state.lotProjects.has(p.name)) state.lotProjects.add(p.name);
  if (p.level === 'QHC') {
    if (state.hiddenProjects.delete(p.name)) saveHidden();
  }
  zoomTo(p);
  focusName = p.name;
  drawFocus();
  pinGlow(p);
  markPicked(p.name);
  document.dispatchEvent(new CustomEvent(PROJECT_INFO_EVENT, { detail: p.name }));
}

/** Bảng danh mục: phóng tới ranh đồ án theo tên (tenQH). */
export function openProjectByName(name) {
  let wanted = String(name || '').trim();
  if (!wanted) return false;
  if (!projects.length && state.projectCatalog?.length) projects = collectProjects();
  // Khóa ổn định: slug / tên sổ tay / tên schemes → đúng dòng đồ án (theo slug), không so tên hiển thị.
  const key = planKeyOf(wanted);
  if (key && projects.length) {
    const hits = projects.filter(x => x.slug === key);
    const hit = hits.find(x => !x.legacy) || hits[0];
    if (hit) { openProject(hit); return true; }
  }
  if (key) wanted = canonicalTenQH(key) || wanted;
  if (!wanted) return false;
  if (!projects.length && state.projectCatalog?.length) projects = collectProjects();
  const p = projects.find(x => x.name === wanted || x.slug === wanted || x.short === wanted);
  if (!p) return false;
  openProject(p);
  return true;
}

/**
 * Chỉ phóng + làm sáng ranh — không mở panel đồ án, không bật lô/HTKT (tránh lag từ bảng danh mục).
 */
export function zoomToProjectBoundary(name) {
  const wanted = String(name || '').trim();
  if (!wanted) return false;
  if (!projects.length && state.projectCatalog?.length) projects = collectProjects();
  const p = projects.find(x => x.name === wanted || x.slug === wanted || x.short === wanted);
  if (!p) return false;
  const b = boundsOf(p);
  if (!b || !b.isValid() || !map) return false;

  let needRedraw = false;
  if (!kindOn(p.name)) {
    turnKindOn(p, () => setMaster(true));
    needRedraw = true;
  }
  if (state.hiddenProjects.delete(p.name)) {
    saveHidden();
    needRedraw = true;
  }
  if (needRedraw) redrawOutlines();

  const view = planMap?.getContainer()?.offsetParent ? planMap : map;
  view.fitBounds(b.pad(0.1), { maxZoom: 18 });
  focusName = p.name;
  drawFocus();
  pinGlow(p);
  return true;
}

export function listPlanCatalogProjects() {
  if (!projects.length && state.projectCatalog?.length) projects = collectProjects();
  return projects.slice();
}

// Link chia sẻ: mở đúng đồ án (bỏ ẩn, hiện lô, viền đậm, panel dưới) nhưng giữ nguyên khung nhìn URL
export function shareOpenProject(name, opts = {}) {
  const wanted = String(name || '').trim();
  if (!wanted) return false;
  focusExtra = null;
  if (!holdPeers) {
    levelPeers = [];
    inspectHostM2 = 0;
  }
  const p = projects.find(x => x.name === wanted);
  state.focusedProject = wanted;
  if (state.hiddenProjects.delete(wanted)) saveHidden();
  if (p?.level === 'QHC') soleQhcLots(wanted);
  else state.lotProjects.add(wanted);
  if (!p) return false;
  if (!kindOn(p.name)) turnKindOn(p, () => setMaster(true));
  if (!state.showProjectInfra) ensureFullLots();
  focusName = p.name;
  refreshAll();
  drawFocus();
  pinGlow(p);
  markPicked(p.name);
  focusProjectLots(p.name);
  revealInList(p);
  // fromContextMenu: menu chuột phải → chọn cấp QH → chỉ mở thẻ lô + brief; không mở bảng Thông tin đồ án.
  const ev = new CustomEvent(PROJECT_INFO_EVENT, { detail: p.name });
  if (opts?.fromContextMenu) ev.fromLot = true;
  document.dispatchEvent(ev);
  return true;
}

function outlineSize(p) {
  const b = boundsOf(p);
  if (!b || !b.isValid()) return Infinity;
  return (b.getEast() - b.getWest()) * (b.getNorth() - b.getSouth());
}

function geomsMeet(a, b) {
  try {
    const fa = turf.feature(a);
    const fb = turf.feature(b);
    if (typeof turf.booleanIntersects === 'function') return turf.booleanIntersects(fa, fb);
    return !!turf.intersect(fa, fb);
  } catch (e) { return false; }
}

/** Đồ án cấp kind có ranh giao hình đang tra cứu */
function projectsCovering(kind, geom) {
  if (!geom || typeof turf === 'undefined') return [];
  let box = null;
  try { box = turf.bbox(turf.feature(geom)); } catch (e) { box = null; }
  const hits = [];
  projects.forEach(p => {
    if (p.level !== kind) return;
    const outline = outlineOf(p);
    const b = outline && boundsOf(p);
    if (!b || !b.isValid()) return;
    if (box && (b.getEast() < box[0] || b.getWest() > box[2] || b.getNorth() < box[1] || b.getSouth() > box[3])) return;
    if (geomsMeet(geom, outline)) hits.push(p);
  });
  return hits;
}

// Hợp ranh ngoài của các đồ án giao vùng tra cứu. Union lỗi thì bỏ phủ tối (hai lỗ chồng nhau bị evenodd tô lại).
function unionPair(a, b) {
  const once = (x, y) => {
    const u = turf.union(x, y);
    return u ? flattenPoly(u.geometry || u) : null;
  };
  const fa = turf.feature(a);
  const fb = turf.feature(b);
  try {
    const u = once(fa, fb);
    if (u) return u;
  } catch (e) { /* làm tròn rồi thử lại */ }
  for (const precision of UNION_PRECISIONS) {
    try {
      const u = once(turf.truncate(fa, { precision }), turf.truncate(fb, { precision }));
      if (u) return u;
    } catch (e) { /* giảm độ chính xác */ }
  }
  return null;
}

function flattenPoly(g) {
  if (!g) return null;
  if (g.type === 'Feature') return flattenPoly(g.geometry);
  if (g.type === 'Polygon' || g.type === 'MultiPolygon') return exteriorOnly(g);
  const parts = g.type === 'FeatureCollection' ? (g.features || []).map(f => f.geometry)
    : g.type === 'GeometryCollection' ? (g.geometries || []) : null;
  if (!parts) return null;
  let acc = null;
  for (const part of parts) {
    const flat = flattenPoly(part);
    if (!flat) continue;
    if (!acc) { acc = flat; continue; }
    acc = unionPair(acc, flat);
    if (!acc) return null;
  }
  return acc;
}

function focusCover(hits) {
  const parts = [];
  hits.forEach(p => {
    const g = exteriorOnly(outlineOf(p));
    if (g) parts.push(g);
  });
  if (!parts.length) return { skipMask: true, lines: [] };
  let acc = parts[0];
  for (let i = 1; i < parts.length; i++) {
    const next = unionPair(acc, parts[i]);
    if (!next) return { skipMask: true, lines: parts };
    acc = next;
  }
  return { skipMask: false, geom: acc, lines: [acc] };
}

function overlapM2(outline, geom) {
  if (!outline || !geom || typeof turf === 'undefined') return 0;
  try {
    const hit = turf.intersect(turf.feature(outline), turf.feature(geom));
    return hit ? geodesicAreaM2(hit) : 0;
  } catch (e) { return 0; }
}

// Cùng cấp: diện giao với vùng tra cứu lớn hơn đứng trước; hòa thì ranh rộng hơn
function byOverlap(list, geom) {
  return list.map(p => ({ p, m2: overlapM2(outlineOf(p), geom), size: outlineSize(p) }))
    .sort((a, b) => (b.m2 - a.m2) || (b.size - a.size))
    .map(row => row.p);
}

function geomArea(geom) {
  if (!geom || typeof turf === 'undefined') return 0;
  try { return geodesicAreaM2(turf.feature(geom)); } catch (e) { return 0; }
}

function rememberPeers(list, geom) {
  levelPeers = list.map(p => ({
    name: p.name,
    short: p.short || p.name,
    level: p.level,
    overlapM2: geom ? overlapM2(outlineOf(p), geom) : 0,
    decision: p.decision?.name || ''
  }));
}

/** Đồ án đúng cấp đang tra cứu, xếp theo diện giao giảm dần. */
export function inspectPeers() {
  return levelPeers.map(p => ({ ...p }));
}

/** Diện tích hình đang tra cứu (dự án, thửa, vùng đo), để tính phần nằm trong từng đồ án. */
export function inspectHostArea() {
  return inspectHostM2;
}

/** Mở quyết định phê duyệt của một đồ án trong thẻ tra cứu. */
export function openInspectDecision(name) {
  const p = projects.find(x => x.name === name);
  if (!p?.decision) return;
  openOrAssign(decisionTarget(p));
}

function openMany(hits, kind, geom, opts = {}) {
  const same = byOverlap(hits.filter(p => p.level === kind), geom);
  const primary = same[0];
  if (!primary) {
    rememberPeers([], null);
    focusExtra = null;
    let hiddenChanged = false;
    hits.forEach(p => {
      if (state.hiddenProjects.delete(p.name)) hiddenChanged = true;
      state.lotProjects.add(p.name);
    });
    if (hiddenChanged) saveHidden();
    const focused = projects.find(x => x.name === state.focusedProject);
    if (!focused || focused.level !== kind) {
      state.focusedProject = null;
      focusName = null;
      markPicked(null);
      document.dispatchEvent(new Event(PROJECT_UNFOCUS_EVENT));
    }
    refreshAll();
    drawFocus();
    return null;
  }
  // Lỗ phủ tối theo cấp đang chọn. Lô vẫn lấy mọi đồ án giao vùng (kể cả cấp kia) để không cụt lô.
  focusExtra = focusCover(same);
  if (focusExtra) focusExtra.names = same.map(p => p.name);
  const prevPeers = levelPeers.map(p => p.name).join('\0');
  rememberPeers(same, geom);
  const peersChanged = prevPeers !== levelPeers.map(p => p.name).join('\0');
  const ready = state.focusedProject === primary.name && focusName === primary.name
    && hits.every(p => state.lotProjects.has(p.name) && kindOn(p.name));
  if (ready) {
    drawFocus();
    if (peersChanged) {
      const ev = new CustomEvent(PROJECT_INFO_EVENT, { detail: primary.name });
      if (opts?.fromContextMenu) ev.fromLot = true;
      document.dispatchEvent(ev);
    }
    return primary.name;
  }
  state.lotProjects.clear();
  let hiddenChanged = false;
  hits.forEach(p => {
    if (state.hiddenProjects.delete(p.name)) hiddenChanged = true;
    state.lotProjects.add(p.name);
  });
  if (hiddenChanged) saveHidden();
  hits.forEach(p => { if (!kindOn(p.name)) turnKindOn(p, () => setMaster(true)); });
  if (!state.showProjectInfra) ensureFullLots();
  state.focusedProject = primary.name;
  focusName = primary.name;
  refreshAll();
  drawFocus();
  pinGlow(primary);
  markPicked(primary.name);
  focusProjectLots(primary.name);
  revealInList(primary);
  const evMany = new CustomEvent(PROJECT_INFO_EVENT, { detail: primary.name });
  if (opts?.fromContextMenu) evMany.fromLot = true;
  document.dispatchEvent(evMany);
  return primary.name;
}

let mlHostZoomWired = false;
function wireMapLibreHostZoom(handler, tries = 0) {
  if (mlHostZoomWired) return;
  const gl = window.__maplibreProto?.map;
  if (gl?.on) {
    mlHostZoomWired = true;
    gl.on('zoomend', handler);
    return;
  }
  // Map GL có thể gắn vào __maplibreProto sau initProjectLayer: thử lại ngắn.
  if (tries < 80) setTimeout(() => wireMapLibreHostZoom(handler, tries + 1), 250);
}

function viewHost() {
  if (planMap?.getContainer()?.offsetParent) return planMap;
  if (map) return map;
  // MapLibre: không có map Leaflet — dùng map GL (getZoom / getCenter {lng, lat}) cho openLotsAtView.
  if (isMapLibreEngine()) return window.__maplibreProto?.map || null;
  return map;
}

/** Đang phóng gần (≥ PLACE_DETAIL_ZOOM): bỏ bước chỉ xem ranh / fitBounds toàn đồ án. */
function atPlaceDetail(m = viewHost()) {
  return !!m && m.getZoom() >= PLACE_DETAIL_ZOOM;
}

/**
 * Mở lô phẳng đồ án nhỏ nhất cấp kind tại tâm khung (tick tương đương) — không info/brief.
 * Gọi từ QHC (tab / zoom). QHPK/QHCT không gọi theo tab hay zoom.
 */
export function openLotsAtView(kind) {
  const m = viewHost();
  if (!m || !kind || !atPlaceDetail(m)) return null;
  const best = smallestProjectAt(m.getCenter(), kind);
  if (!best) return null;
  if (state.lotProjects.has(best.name) && !state.hiddenProjects.has(best.name)) return best.name;
  openSchemeDetail(best);
  return best.name;
}

/**
 * Bấm ranh trên bản đồ.
 * Lô phẳng: ranh chưa mở → cộng lô (openSchemeDetail), giữ khung, không info.
 * Chưa có lô / đang info: vào info (brief + mask). Đang info đúng đồ án + phóng gần → làm mới brief.
 * Admin gán ranh từ danh mục → consumeCatalogLinkPick.
 */
function qhpkLineMode() {
  return qhpkTilesOn() && getLevel() === 'qhpk';
}

function openOutlineProject(p, m) {
  if (consumeCatalogLinkPick(p.name, p)) return;
  // QHPK + PMTiles: bấm đúng nét ranh mở info đồ án (không còn bước tô vùng rồi mới có lô).
  if (p.level === 'QHPK' && qhpkTilesOn()) {
    openProject(p);
    return;
  }
  // Đang phẳng: chỉ cộng lô — info chỉ từ tên trong list (ranh đã mở = interactive false).
  if (!state.focusedProject && state.lotProjects.size) {
    if (state.lotProjects.has(p.name)) return;
    openSchemeDetail(p);
    focusProjectLots(p.name);
    revealInList(p);
    return;
  }
  if (state.focusedProject === p.name && atPlaceDetail(m)) {
    focusName = p.name;
    drawFocus();
    pinGlow(p);
    markPicked(p.name);
    document.dispatchEvent(new CustomEvent(PROJECT_INFO_EVENT, { detail: p.name }));
    return;
  }
  openProject(p);
}

/** Đồ án nhỏ nhất cấp kind chứa điểm latlng (trong ranh), hoặc null. */
function smallestProjectAt(latlng, kind) {
  if (!latlng || !kind || typeof turf === 'undefined') return null;
  const pt = [latlng.lng, latlng.lat];
  let best = null;
  let bestSize = Infinity;
  projects.forEach(p => {
    if (p.level !== kind) return;
    const geom = outlineOf(p);
    const b = geom && boundsOf(p);
    if (!b || !b.isValid() || !b.contains(latlng)) return;
    const size = (b.getEast() - b.getWest()) * (b.getNorth() - b.getSouth());
    if (size >= bestSize) return;
    try {
      if (turf.booleanPointInPolygon(pt, turf.feature(geom))) { best = p; bestSize = size; }
    } catch (e) { /* ranh lỗi */ }
  });
  return best;
}

/**
 * Đang chọn đồ án A (info), bấm điểm thuộc đồ án B cùng cấp → chuyển info sang B.
 * Không có B tại điểm → false (người gọi thoát info).
 */
export function trySwitchProjectAt(latlng) {
  if (qhpkLineMode()) return false;
  if (!latlng || !state.focusedProject) return false;
  const kind = levelScope();
  if (!kind) return false;
  const best = smallestProjectAt(latlng, kind);
  if (!best || best.name === state.focusedProject) return false;
  openProject(best);
  revealInList(best);
  return true;
}

/**
 * Chế độ lô phẳng (PE ranh tắt): bấm nền tại đồ án cùng cấp → vào info đồ án đó.
 * Chỉ-ranh (chưa tick / chưa focus): không gọi — bấm ranh vẫn qua openOutlineProject.
 * leaveScopeFocus không gọi — quay info chỉ bằng tên trong list.
 */
export function tryEnterProjectInfoAt(latlng) {
  if (!latlng || state.focusedProject) return false;
  if (!state.lotProjects.size) return false;
  const kind = levelScope();
  if (!kind) return false;
  const best = smallestProjectAt(latlng, kind);
  if (!best) return false;
  openProject(best);
  revealInList(best);
  return true;
}

/**
 * Đang phẳng: bấm nền/ranh tại đồ án chưa mở lô → tải hết lô (tick), giữ khung, không info.
 * Cùng lần click không mở thẻ lô — thấy lô rồi mới bấm chọn.
 * Lấy đồ án nhỏ nhất tại điểm (cho phép mở đồ án lồng trong đồ án đã mở).
 * Đã mở rồi → false (click xuống lô, không nuốt).
 */
export function tryOpenFlatLotsAt(latlng) {
  if (qhpkLineMode()) return false;
  if (!latlng || state.focusedProject || !state.lotProjects.size) return false;
  const kind = levelScope();
  if (!kind) return false;
  const best = smallestProjectAt(latlng, kind);
  if (!best || state.lotProjects.has(best.name)) return false;
  openSchemeDetail(best);
  focusProjectLots(best.name);
  revealInList(best);
  return true;
}

/**
 * Đồ án nhỏ nhất cấp kind (QHPK / QHCT / QHC) chứa điểm: bật lô và viền, giữ nguyên khung nhìn.
 * Không có đồ án tại điểm → null.
 */
export function openProjectAt(latlng, kind, opts = {}) {
  const best = smallestProjectAt(latlng, kind);
  if (!best) return null;
  const lotsOn = best.level !== 'QHPK' || state.lotProjects.has(best.name);
  if (state.focusedProject === best.name && focusName === best.name && lotsOn) return best.name;
  shareOpenProject(best.name, opts);
  return best.name;
}

// QHPK giao QHCT (hoặc hai đồ án cùng cấp) đều tính là tra cứu nhiều đồ án
function schemesCovering(kind, geom) {
  const hits = projectsCovering(kind, geom);
  const other = kind === 'QHPK' ? 'QHCT' : kind === 'QHCT' ? 'QHPK' : null;
  if (!other) return hits;
  const seen = new Set(hits.map(p => p.name));
  projectsCovering(other, geom).forEach(p => { if (!seen.has(p.name)) hits.push(p); });
  return hits;
}

/**
 * Tra cứu theo hình: lô của mọi đồ án giao vùng (QHPK và QHCT, hoặc QHC khi đang ở lớp đó).
 * Thẻ liệt kê mọi đồ án đúng cấp đang chọn. Lỗ phủ tối là hợp ranh các đồ án đó.
 */
export function openInspectProjects(latlng, kind, geom, opts = {}) {
  const hostM2 = geomArea(geom);
  const hits = schemesCovering(kind, geom);
  const same = byOverlap(hits.filter(p => p.level === kind), geom);
  if (hits.length >= 2) {
    if (!inspectSnap && viewStash) inspectSnap = viewStash;
    viewStash = null;
    inspectHostM2 = hostM2;
    return openMany(hits, kind, geom, opts);
  }
  viewStash = null;
  const hadExtra = !!focusExtra || levelPeers.length > 0;
  const already = state.focusedProject;
  focusExtra = null;
  inspectHostM2 = hostM2;
  rememberPeers(same, geom);
  holdPeers = true;
  let name = null;
  try {
    name = same.length ? openProjectAt(latlng, kind, opts) : null;
    if (!name && same[0]) {
      shareOpenProject(same[0].name, opts);
      name = same[0].name;
    }
  } finally {
    holdPeers = false;
  }
  if (!name) {
    inspectHostM2 = 0;
    rememberPeers([], null);
    const focused = projects.find(x => x.name === state.focusedProject);
    if (focused && focused.level !== kind) {
      state.focusedProject = null;
      focusName = null;
      markPicked(null);
      document.dispatchEvent(new Event(PROJECT_UNFOCUS_EVENT));
    }
    if (hadExtra) drawFocus();
    return null;
  }
  if (hadExtra) drawFocus();
  if (name === already) {
    const ev = new CustomEvent(PROJECT_INFO_EVENT, { detail: name });
    if (opts?.fromContextMenu) ev.fromLot = true;
    document.dispatchEvent(ev);
  }
  return name;
}

/** Điểm latlng nằm trong ranh tổng của đồ án name */
export function projectContains(name, latlng) {
  const p = projects.find(x => x.name === name);
  const geom = p && outlineOf(p);
  if (!geom || !latlng || typeof turf === 'undefined') return false;
  try { return turf.booleanPointInPolygon([latlng.lng, latlng.lat], turf.feature(geom)); } catch (e) { return false; }
}

// Brief giữa màn hình (projectBrief.js) ẩn theo sự kiện này
export const PROJECT_UNFOCUS_EVENT = 'qh:project-unfocus';

function closeDockedPopups() {
  try { map?.closePopup(); } catch (e) { /* map chưa sẵn */ }
  try { planMap?.closePopup(); } catch (e) { /* planMap chưa sẵn */ }
  document.getElementById('cadParcelCard')?.querySelector('.cad-card-x')?.click();
}

/**
 * Thoát info → chế độ xem lô phẳng: bỏ highlight/mask/brief, giữ lotProjects.
 * Dùng khi bấm lô quy hoạch trong lúc đang xem thông tin đồ án.
 */
export function exitProjectInfo() {
  const was = state.focusedProject || focusName;
  state.focusedProject = null;
  focusName = null;
  focusGeomOverride = null;
  focusExtra = null;
  levelPeers = [];
  inspectHostM2 = 0;
  outsideMask = null;
  clearPinnedGlow();
  drawFocus();
  markPicked(null);
  clearProjectCover();
  document.dispatchEvent(new Event(PROJECT_UNFOCUS_EVENT));
  renderList();
  if (was) refreshAll();
}

/**
 * Thoát info → bỏ mask/brief. keepLayers: không gỡ lô/lớp quy hoạch đang bật (Esc, nút X).
 * × trên brief giữ hành vi cũ (bỏ lô riêng của đồ án đang xem).
 */
export function exitProjectToBoundary(opts = {}) {
  const keepPopups = !!opts.keepPopups;
  const was = state.focusedProject || focusName;
  state.focusedProject = null;
  focusName = null;
  focusGeomOverride = null;
  focusExtra = null;
  levelPeers = [];
  inspectHostM2 = 0;
  outsideMask = null;
  if (was && !opts.keepLayers) state.lotProjects.delete(was);
  if (!keepPopups) closeDockedPopups();
  clearPinnedGlow();
  drawFocus();
  markPicked(null);
  clearProjectCover();
  document.dispatchEvent(new Event(PROJECT_UNFOCUS_EVENT));
  renderList();
  refreshAll();
}

/** Bỏ focus info; QHC còn xóa lô đã mở. Dùng khi đổi cấp / thoát hẳn — không dùng cho đóng brief. */
export function clearProjectFocus() {
  const was = state.focusedProject;
  const wasQhc = !!(was && projects.some(p => p.name === was && p.level === 'QHC'));
  state.focusedProject = null;
  focusName = null;
  focusGeomOverride = null;
  focusExtra = null;
  levelPeers = [];
  inspectHostM2 = 0;
  clearPinnedGlow();
  if (getLevel() === 'qhc10' || wasQhc) {
    projects.forEach(p => { if (p.level === 'QHC') state.lotProjects.delete(p.name); });
  }
  outsideMask = null;
  drawFocus();
  markPicked(null);
  document.dispatchEvent(new Event(PROJECT_UNFOCUS_EVENT));
  // Esc / bỏ chọn: trả danh sách đủ đồ án cấp đang bật (không còn lọc theo khung nhìn).
  renderList();
  if (getLevel() === 'qhc10' || wasQhc) refreshProjectLots();
}

/**
 * Bảng thửa / vùng đo: hiện lô mọi đồ án cấp kind giao hình, không mở brief.
 * Bỏ qua bước chỉ xem ranh toàn đồ án (tick từng dòng).
 */
export function revealLotsCovering(kind, geom) {
  if (!kind || !geom || typeof turf === 'undefined') return;
  const same = byOverlap(projectsCovering(kind, geom), geom);
  if (!same.length) return;
  const was = state.focusedProject;
  state.focusedProject = null;
  focusName = null;
  focusExtra = null;
  markPicked(null);
  if (was) document.dispatchEvent(new Event(PROJECT_UNFOCUS_EVENT));
  rememberPeers(same, geom);
  inspectHostM2 = geomArea(geom);
  let hiddenChanged = false;
  projects.forEach(p => { if (p.level === kind) state.lotProjects.delete(p.name); });
  same.forEach(p => {
    if (state.hiddenProjects.delete(p.name)) hiddenChanged = true;
    state.lotProjects.add(p.name);
    if (p.level === 'QHPK') {
      if (!state.showProjects) setMaster(true);
    } else if (!kindOn(p.name)) turnKindOn(p, () => setMaster(true));
  });
  if (hiddenChanged) saveHidden();
  if (!state.showProjectInfra) ensureFullLots();
  refreshAll();
  focusProjectLots(same[0].name);
}

/**
 * Chọn phường: hiện lại các đồ án của phường đang bị ẩn, bật lớp Quy hoạch, mở và cuộn tới nhóm phường trong danh sách
 * (panel phải giữ nguyên trạng thái ẩn / hiện). Toàn TP: bỏ đánh dấu nhóm.
 * opts.show = false: đang xem lớp quy hoạch khác (mapLevel.js) — chỉ đánh dấu, cuộn danh sách, không bật lớp Quy hoạch.
 */
export function revealWardProjects(wardName, { show = true } = {}) {
  const next = wardName && wardName !== CITY_NAME ? wardName : null;
  if (next !== currentWard) openGroups.clear();
  currentWard = next;
  if (currentWard && show) {
    let changed = false;
    projects.forEach(p => { if (p.wards.includes(currentWard) && state.hiddenProjects.delete(p.name)) changed = true; });
    if (changed) saveHidden();
    if (!state.showProjects) setMaster(true);
    ensureFullLots();
  }
  if (currentWard) {
    openGroups.add(currentWard);
    const active = activeGroup();
    projects.forEach(p => { if (p.wards.includes(currentWard) && (!active || p.level === active)) closedLevels.delete(p.level); });
    if (query) {
      query = '';
      const search = $('projectSearch');
      if (search) search.value = '';
    }
  }
  refreshAll();
  if (!currentWard) return;
  const group = $('projectList')?.querySelector(`[data-ward-group="${CSS.escape(currentWard)}"]`);
  if (group) requestAnimationFrame(() => scrollWithin(group));
}

// Cuộn khung chứa (kể cả khi panel phải đang ẩn: vẫn giữ bố cục, chỉ trong suốt + thu nhỏ) để el nằm đầu khung
function scrollWithin(el) {
  let box = el.parentElement;
  while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
  if (!box) return;
  // Chừa chỗ cho tiêu đề nhóm phường đang dính đầu khung phía trên el
  let pad = 4;
  for (let g = el.parentElement; g && g !== box; g = g.parentElement) {
    const head = g.querySelector(':scope > .pg-head');
    if (head && g.classList.contains('pg-group')) pad += head.offsetHeight;
  }
  const scale = box.getBoundingClientRect().height / (box.offsetHeight || 1) || 1;
  const dy = (el.getBoundingClientRect().top - box.getBoundingClientRect().top) / scale;
  box.scrollTo({ top: Math.max(0, box.scrollTop + dy - pad), behavior: 'smooth' });
}

const foldText = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

function schemeCatalogHit(p) {
  const rows = catalogSchemeRecords();
  return rows.find(r => r && (
    r.slug === p.slug || r.catalogScheme === p.slug || r.name === p.name || r.name === p.short || r.name === p.full
  )) || null;
}

/** Năm từ chuỗi ngày quyết định (ISO / dd-mm-yyyy / YYYY-DD-MM lệch trong schemes.json). */
function yearFromDecisionDate(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/(19\d{2}|20\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  return (y >= 1990 && y <= 2035) ? y : null;
}

/** Ưu tiên năm bảng tổng hợp (sổ tay); thiếu thì schemes.json.decisionDate. */
function decisionYearOfProject(p) {
  if (!p) return null;
  const fromSheet = decisionYearForTenQH(p.name)
    || decisionYearForTenQH(p.full)
    || decisionYearForTenQH(p.short)
    || decisionYearForTenQH(p.slug);
  if (fromSheet) return fromSheet;
  const hit = schemeCatalogHit(p);
  return yearFromDecisionDate(hit && hit.decisionDate);
}

function decisionLine(p) {
  const hit = schemeCatalogHit(p);
  return pickDecisionCite({
    fileName: (p.decision && p.decision.name) || '',
    schemeDecision: (hit && hit.decision) || '',
    schemeDate: (hit && hit.decisionDate) || ''
  });
}

function dossierSearchText(p) {
  const docs = (p.docs || []).map(d => `${d.name || ''} ${d.role || ''}`).join(' ');
  const adj = dossierAdjustments(p.name, isAdmin()).map(it => `${it.title || ''} ${it.summary || ''} ${it.note || ''}`).join(' ');
  return foldText(`${p.name} ${p.short} ${p.full} ${decisionLine(p)} ${docs} ${adj}`);
}

function renderHead() {
  const shownN = projects.filter(p => projectShown(p.name)).length;
  const count = $('planTabCount');
  if (count) count.textContent = `(${shownN}/${projects.length})`;
  const search = $('projectSearch');
  if (search) search.hidden = true;
  paintLevelCounts();
}

/** Số đồ án trên droplist / tab ẩn: «4. Quy hoạch phân khu (78)». QH756/QHC108 đã có số QĐ trong nhãn — không gắn thêm. */
function paintLevelCounts() {
  const counts = { qh756: 0, qhc25: 0, qhc10: 0, qhpk: 0, qhct: 0 };
  const skipCount = new Set(['qh756', 'qhc25']);
  projects.forEach(p => {
    const id = GROUP_LEVEL[p.level];
    if (id in counts) counts[id] += 1;
  });
  const labelOf = (id) => {
    const base = LIST_LEVELS.find(l => GROUP_LEVEL[l.key] === id)?.label;
    if (!base) return '';
    const n = counts[id] || 0;
    return (!skipCount.has(id) && n > 0) ? `${base} (${n})` : base;
  };
  document.querySelectorAll('#levelPickQh [data-level]').forEach(btn => {
    const span = btn.querySelector('span');
    const text = labelOf(btn.dataset.level);
    if (span && text) span.textContent = text;
  });
  document.querySelectorAll('#qhLevelSelect option').forEach(opt => {
    const text = labelOf(opt.value);
    if (text) opt.textContent = text;
  });
}

// Nhóm cấp trong mục Quy hoạch, cùng thứ tự droplist (mapLevel.js); Hệ thống đô thị nằm ở mục Đô thị riêng
const LIST_LEVELS = [
  { key: 'QH756', label: '1. QH thành phố Huế (756)', title: 'hệ thống đô thị theo Quyết định 756/QĐ-UBND' },
  { key: 'QHC25', label: '2. QHC đô thị TT-Huế (108)', title: 'quy hoạch chung theo QĐ 108 (tỷ lệ 1/25.000)' },
  { key: 'QHC', label: '3. QHC 1/10.000', title: 'Quy hoạch chung đô thị tỷ lệ 1/10.000' },
  { key: 'QHPK', label: '4. Quy hoạch phân khu', title: 'Quy hoạch phân khu tỷ lệ 1/2.000' },
  { key: 'QHCT', label: '5. Quy hoạch chi tiết', title: 'Quy hoạch chi tiết tỷ lệ 1/500' }
];
const levelLabel = (key) => LIST_LEVELS.find(l => l.key === key)?.label || key;
// Lớp droplist (mapLevel.js) → nhóm cấp trong danh sách; Hệ thống đô thị (trục A) không ứng nhóm nào
const LEVEL_GROUP = { qh756: 'QH756', qhc25: 'QHC25', qhc10: 'QHC', qhpk: 'QHPK', qhct: 'QHCT' };
const GROUP_LEVEL = { QH756: 'qh756', QHC25: 'qhc25', QHC: 'qhc10', QHPK: 'qhpk', QHCT: 'qhct' };
const activeGroup = () => LEVEL_GROUP[getLevel()] || null;

// Khi mở một cấp: bỏ ẩn đồ án (cha) của cấp đó. Không đụng tick «Ranh giới quy hoạch»
// (mặc định tắt — applyDefaultRanhOff).
function revealLevelOutlines(key) {
  if (!key) return false;
  let changed = false;
  projects.filter(p => p.level === key).forEach(p => {
    if (state.hiddenProjects.delete(p.name)) changed = true;
  });
  return changed;
}

// Tab cấp đang bật thì mở nhóm danh sách của tab đó. Tab tắt thì không gắn nhóm.
function focusLevelGroup() {
  const open = listedLevels();
  LIST_LEVELS.forEach(l => {
    if (open.has(GROUP_LEVEL[l.key])) closedLevels.delete(l.key);
    else closedLevels.add(l.key);
  });
  const group = activeGroup();
  const revealed = revealLevelOutlines(group);
  if (revealed) saveHiddenLayers();
  renderList();
  if (revealed) redrawOutlines();
}

// Ô lớp riêng của cấp (#planStaticRows) bật / tắt cùng nút mắt của nhóm
const LEVEL_CHK = { QH756: 'chk_qh756', QHC25: 'chk_qhc25', QHC: 'chk_qhc10', QHCT: 'chk_qhct' };
// Lớp giao thông QHC 2045 (qhc2045Layer.js) cùng nhóm cấp: nút mắt bật / tắt kèm
const LEVEL_EXTRA_CHK = { QHC25: 'chk_gt25', QHC: 'chk_gt10' };

// Trạng thái «cả cấp» (nút #btnAxisAll trên trục Quy hoạch): còn lớp / đồ án đang hiện → tắt hết; đang tắt hết → bật cả cấp
function eyeState(key) {
  const list = projects.filter(p => p.level === key);
  const chk = $(LEVEL_CHK[key]);
  const on = list.some(p => projectShown(p.name)) || !!chk?.checked || !!$(LEVEL_EXTRA_CHK[key])?.checked;
  const tip = `${on ? 'Tắt' : 'Bật'} tất cả lớp và đồ án ${levelLabel(key)}`;
  return { on, tip, empty: !list.length && !chk };
}

export function planLevelAllOn() {
  const key = activeGroup();
  return key ? eyeState(key).on : false;
}

export function planLevelAllTip() {
  const key = activeGroup();
  return key ? eyeState(key).tip : 'Bật hoặc tắt các lớp đang hiện trong nhóm này';
}

/** Còn lớp / đồ án / GT của trục Quy hoạch đang hiện trên bản đồ (mọi cấp).
 *  Không tính riêng ô đường sắt GT10 (chk_gt10rail): tùy chọn kèm GT, không phải lớp đang mở. */
export function anyPlanLayerOn() {
  return LIST_LEVELS.some(l => eyeState(l.key).on);
}

/** Cấp quy hoạch (QHC25 | QHC | QHPK | QHCT) còn lớp / đồ án / GT trên bản đồ. */
export function planLevelHasLayers(key) {
  return !!(key && eyeState(key).on);
}

/** Tắt lớp + đồ án + GT một cấp; không đổi tab / trục đang chọn. */
export function clearPlanLevelLayers(key) {
  if (!key || !LIST_LEVELS.some(l => l.key === key)) return;
  setLevelShown(key, false);
  if (key === 'QHC') {
    const rail = document.getElementById('chk_gt10rail');
    if (rail?.checked) {
      rail.checked = false;
      rail.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
}

/** Tắt hết lớp và đồ án mọi cấp quy hoạch (kèm GT; GT10 kèm đường sắt). Không đổi trục đang chọn. */
export function clearAllPlanLayers() {
  LIST_LEVELS.forEach(l => setLevelShown(l.key, false));
  const rail = document.getElementById('chk_gt10rail');
  if (rail?.checked) {
    rail.checked = false;
    rail.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

/** Bật / tắt cả lớp và đồ án của cấp đang xem. Không đổi cấp, không phóng khung nhìn. */
export function toggleActivePlanLevel() {
  const key = activeGroup();
  if (!key) return;
  const { on, empty } = eyeState(key);
  if (empty) return;
  setLevelShown(key, !on);
}

// Ô lớp riêng đổi trạng thái: cập nhật nút #btnAxisAll (chuyenNganh lắng nghe)
function paintEyes() {
  document.dispatchEvent(new Event('qh:axis-all-paint'));
}

function setLevelShown(key, on) {
  const list = projects.filter(p => p.level === key);
  if (on) {
    if (key === 'QHPK' || key === 'QHC') clearQhpkTileLotsOff();
    if (key === 'QHPK' && list.length && !state.showProjects) setMaster(true);
    list.forEach(p => {
      state.hiddenProjects.delete(p.name);
      state.lotProjects.delete(p.name);
    });
  } else {
    list.forEach(p => {
      state.hiddenProjects.add(p.name);
      state.lotProjects.delete(p.name);
    });
    if (state.showProjects && projects.every(p => state.hiddenProjects.has(p.name))) setMaster(false);
  }
  saveHidden();
  [LEVEL_CHK[key], LEVEL_EXTRA_CHK[key]].map(id => $(id)).forEach(chk => {
    if (chk && chk.checked !== on) {
      chk.checked = on;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  const focus = state.focusedProject;
  if (!on && focus && list.some(p => p.name === focus)) {
    document.dispatchEvent(new CustomEvent(PROJECT_VIEW_EXIT_EVENT, { detail: { hidden: focus } }));
  }
  refreshAll();
}

// Cấp QHC ít đồ án: liệt kê thẳng dưới nhóm cấp, không gom theo phường, xã
const FLAT_LEVELS = new Set(['QH756', 'QHC25', 'QHC']);

const staticOf = (key) => document.querySelector(`[data-plan-static="${key}"]`);

// Dựng lại danh sách (innerHTML) sẽ hủy các ô lớp tĩnh đang gắn bên trong: trả về khung chứa trước, gắn lại sau.
// Ô lớp phải luôn nằm trong document (các module tra theo id)
function parkStatic() {
  $('planStaticRows')?.append(...document.querySelectorAll('[data-plan-static]'));
}

function mountStatic(box) {
  box.querySelectorAll('[data-static-slot]').forEach(slot => {
    const el = staticOf(slot.dataset.staticSlot);
    if (el) slot.replaceWith(el);
  });
}

/** Ranh đồ án giao khung nhìn bản đồ đang hiện (hoặc chưa có ranh → vẫn giữ trong list). */
function projectInView(p, view) {
  if (!view) return true;
  const b = boundsOf(p);
  if (!b || !b.isValid()) return true;
  return view.intersects(b);
}

function keepInFocusList(p) {
  if (p.name === state.focusedProject) return true;
  if (focusExtra?.names?.includes(p.name)) return true;
  if (levelPeers.some(x => x.name === p.name)) return true;
  return false;
}

/**
 * Đang chọn đồ án và không gõ tìm: chỉ đồ án giao khung nhìn (+ đồ án đang focus / peers).
 * Esc bỏ chọn → state.focusedProject null → đủ danh sách cấp đang bật. Ô tìm quét cả danh mục.
 */
function isArchivedProject(p) {
  return isSchemeArchived(p?.name) || isSchemeArchived(p?.slug);
}

/** Danh sách cấp thường — bỏ đồ án hết hiệu lực (nhóm Lưu trữ riêng). */
function listedProjects(q, { includeArchived = false } = {}) {
  let items = projects.map((p, idx) => ({ p, idx })).filter(({ p }) => {
    if (!includeArchived && isArchivedProject(p)) return false;
    return !q || dossierSearchText(p).includes(q);
  });
  if (!state.focusedProject || q) return items;
  const view = viewHost()?.getBounds?.();
  const bounds = view && view.isValid?.() ? view : null;
  return items.filter(({ p }) => keepInFocusList(p) || projectInView(p, bounds));
}

function archivedListed(q) {
  return projects.map((p, idx) => ({ p, idx })).filter(({ p }) => {
    if (!isArchivedProject(p)) return false;
    return !q || dossierSearchText(p).includes(q);
  });
}

let listViewTimer = 0;
let lastViewListSig = '';
function scheduleListForView() {
  if (!state.focusedProject) return;
  clearTimeout(listViewTimer);
  listViewTimer = setTimeout(() => {
    listViewTimer = 0;
    if (!state.focusedProject) return;
    const sig = listedProjects('').map(({ p }) => p.name).join('\0');
    if (sig === lastViewListSig) return;
    renderList();
  }, 120);
}

let outlineViewTimer = 0;
const LABEL_LAYOUT_MS = 120;
const labelLayoutTimers = new WeakMap();
/** Pan/zoom: một pipeline — cull ranh + xếp nhãn (không gọi layoutLabels sync trên mỗi zoomend). */
function scheduleOutlineForView() {
  clearTimeout(outlineViewTimer);
  outlineViewTimer = setTimeout(() => {
    outlineViewTimer = 0;
    redrawOutlines();
  }, 120);
}

function renderList() {
  renderHead();
  const box = $('projectList');
  if (!box) return;
  parkStatic();
  const q = foldText(query.trim());
  const visible = listedProjects(q);
  if (!q) lastViewListSig = state.focusedProject ? visible.map(({ p }) => p.name).join('\0') : '';
  const admin = isAdmin();
  const legacyN = projects.filter(p => p.legacy).length;
  const migrating = busy === '__migrate__';
  const migrateBtn = admin && legacyN
    ? `<button type="button" class="project-migrate" data-migrate ${migrating || busy ? ' disabled' : ''}>${migrating ? 'Đang chuyển…' : `Chuyển ${legacyN} đồ án cũ lên bucket`}</button>`
    : '';
  const rows = (items, numbered = false) => items.map(({ p, idx }, i) => rowHtml(p, idx, admin, numbered ? i + 1 : null)).join('');
  const wardHtml = ([ward, items]) => {
    const cur = ward === currentWard;
    const open = cur || openGroups.has(ward);
    return `<div class="pg-group${open ? ' open' : ''}${cur ? ' is-current' : ''}" data-ward-group="${escapeHtml(ward)}">
      <button type="button" class="pg-head" data-group-toggle="${escapeHtml(ward)}" aria-expanded="${open}" title="${open ? 'Thu gọn' : 'Xem'} các đồ án của ${escapeHtml(ward)}">
        ${ico('chev-right')}<span>${escapeHtml(ward)}</span><small>${items.length}</small></button>
      ${open ? `<div class="pg-body">${rows(items)}</div>` : ''}
    </div>`;
  };
  // Đang tìm: danh sách phẳng; không tìm: nội dung cấp đang bật (lớp tĩnh + đồ án). Không hàng tiêu đề trùng tên tab.
  // Ô lớp tĩnh luôn nằm trong thân nhóm để không rời document khi dựng lại danh sách.
  if (q) {
    const archivedQ = archivedListed(q);
    const none = (visible.length || archivedQ.length) ? '' : '<div class="project-empty">Không có đồ án khớp từ khóa.</div>';
    const archiveQHtml = archivedQ.length
      ? `<div class="project-archive-label">Lưu trữ (${archivedQ.length})</div>${rows(archivedQ)}`
      : '';
    box.innerHTML = migrateBtn + none + rows(visible) + archiveQHtml;
    paintLevelCounts();
    // Host QHC tĩnh đang nằm ở #planStaticRows khi đang tìm — vẫn sơn lại menu hồ sơ.
    paintLayerDecisions();
    document.dispatchEvent(new CustomEvent('qh:project-list-painted'));
    return;
  }
  // Đang xem QHC 1/10.000: nhóm QHPK chỉ giữ đồ án và nhóm phường trong vùng lõi.
  // Toàn thành phố: QHPK / QHCT một danh sách phẳng. Phường hoặc phạm vi đô thị / xã thì gom theo phường.
  const coreOnly = getLevel() === 'qhc10';
  const byWard = groupSchemesByWard({ ward: currentWard, areaType: getAreaFilter()?.type || null });
  const bySchemeName = (a, b) => (a.p.short || a.p.name).localeCompare(b.p.short || b.p.name, 'vi')
    || a.p.name.localeCompare(b.p.name, 'vi');
  const flatOnce = (items) => {
    const seen = new Set();
    return items.filter(({ p }) => (seen.has(p.name) ? false : seen.add(p.name))).sort(bySchemeName);
  };
  const openTabs = listedLevels();
  const viewNote = state.focusedProject
    ? `<div class="project-scope" title="Đang xem đồ án: danh sách chỉ còn đồ án giao khung nhìn. Bấm Esc để hiện đủ danh sách.">${ico('coverage')}<span>Trong khung nhìn · Esc hiện đủ</span></div>`
    : '';
  const levelBlocks = LIST_LEVELS.filter(level => openTabs.has(GROUP_LEVEL[level.key])).map(level => {
    const scoped = coreOnly && level.key === 'QHPK';
    const all = visible.filter(({ p }) => p.level === level.key);
    const items = scoped ? all.filter(({ p }) => p.wards.some(isCoreWard)) : all;
    const fixed = !!staticOf(level.key);
    if (!fixed && !items.length && level.key !== 'QHPK') return '';
    const empty = level.key === 'QHPK' && !projects.filter(p => !isArchivedProject(p)).length
      ? '<div class="project-empty">Chưa có đồ án. Admin nhập file ở tab Đề xuất › Nhập hàng loạt.</div>' : '';
    const scopeNote = scoped && all.length
      ? `<div class="project-scope" title="Đồ án có phường, xã thuộc vùng lõi (phạm vi QHC 1/10.000 mở rộng theo QĐ 756). Chọn lớp khác để xem toàn bộ">${ico('coverage')}<span>Trong phạm vi QHC 1/10.000: <b>${items.length}</b>/${all.length} đồ án</span></div>` : '';
    const list = FLAT_LEVELS.has(level.key) ? rows(items)
      : !byWard ? rows(flatOnce(items), true)
        : wardGroups(items).filter(([w]) => !scoped || isCoreWard(w)).map(wardHtml).join('');
    const body = (fixed ? `<div data-static-slot="${level.key}"></div>` : '') + empty + scopeNote + list;
    return `<div class="pl-group open" data-level-group="${level.key}"><div class="pl-body">${body}</div></div>`;
  }).join('');
  const archived = archivedListed(q)
    .sort((a, b) => (a.p.short || a.p.name).localeCompare(b.p.short || b.p.name, 'vi'));
  const archiveOpen = openGroups.has('__archive__');
  const archiveRows = (items) => items.map(({ p, idx }, i) => {
    const base = rowHtml(p, idx, admin, i + 1);
    const tag = p.level ? `<small class="layer-hint project-archive-level"> · ${escapeHtml(p.level)}</small>` : '';
    return tag ? base.replace('</span></label>', `${tag}</span></label>`) : base;
  }).join('');
  const archiveHtml = archived.length
    ? `<div class="pg-group project-archive${archiveOpen ? ' open' : ''}" data-ward-group="__archive__">
      <button type="button" class="pg-head" data-group-toggle="__archive__" aria-expanded="${archiveOpen}" title="${archiveOpen ? 'Thu gọn' : 'Xem'} đồ án hết hiệu lực">
        ${ico('chev-right')}<span>Lưu trữ</span><small>${archived.length}</small></button>
      ${archiveOpen ? `<div class="pg-body">${archiveRows(archived)}</div>` : ''}
    </div>`
    : '';
  box.innerHTML = migrateBtn + viewNote + levelBlocks + archiveHtml;
  mountStatic(box);
  // Gắn lại menu hồ sơ lớp tĩnh (QHC 1/25.000 + 1/10.000) sau khi chuyển DOM.
  paintLayerDecisions(box);
  refreshQhct();
  paintEyes();
  document.dispatchEvent(new CustomEvent('qh:project-list-painted'));
}

function wardGroups(items) {
  const groups = new Map();
  items.forEach(item => {
    const home = schemeHomeWard(item.p.wards, currentWard);
    if (!groups.has(home)) groups.set(home, []);
    groups.get(home).push(item);
  });
  return [...groups.entries()].sort(([a], [b]) => (a === NO_WARD) - (b === NO_WARD) || a.localeCompare(b, 'vi'));
}

function rowHtml(p, idx, admin, labelNo = null) {
  const on = schemeRowOn(p);
  const qhcPick = p.level === 'QHC' && qhcSelectMode();
  const detailPick = qhcPick || p.level === 'QHPK' || p.level === 'QHCT';
  const dim = detailPick ? state.hiddenProjects.has(p.name) : !on;
  const deleting = busy === p.name;
  const open = expanded.has(p.name);
  const decisionBtn = dossierMenuHtml({
    // tenQH gắn trên nút: sau renderList chỉ số idx có thể lệch; QHC/QHPK/QHCT đều tra theo tên.
    attrs: `data-dossier-menu="${idx}" data-dossier-tenqh="${escapeHtml(p.name)}"`,
    decision: p.decision,
    docs: p.docs,
    admin,
    busy: !!busy,
    ico
  });
  const waiting = !!p.proposal;
  const proposeTitle = waiting
    ? (admin
      ? `Duyệt hồ sơ PDF đang chờ: ${p.proposal.name}`
      : `Đang chờ admin duyệt: ${p.proposal.name}`)
    : 'Gửi hồ sơ PDF (Quyết định, Quy định quản lý, Thuyết minh; mỗi file ≤ 2 MB, Thuyết minh ≤ 5 MB) để admin duyệt';
  const proposeBtn = (!admin || waiting)
    ? `<button type="button" class="project-btn${waiting ? ' has-proposal' : ''}" data-propose="${idx}" title="${escapeHtml(proposeTitle)}" aria-label="${escapeHtml(proposeTitle)}"${busy ? ' disabled' : ''}>${ico(waiting ? 'clock' : 'save')}</button>`
    : '';
  const boxTitle = detailPick
    ? (qhcPick
      ? 'Xem lô và phủ tối ngoài ranh. Bỏ chọn: chỉ còn đường ranh.'
      : 'Hiện lô trong ranh. Bỏ chọn: chỉ còn đường ranh.')
    : 'Hiện ranh, tên và lô của đồ án';
  const n = labelNo == null ? idx + 1 : labelNo;
  const listName = listLabelOf(p);
  return `<div class="project-row${dim ? ' is-off' : ''}${p.name === pickedName ? ' is-picked' : ''}">
      <label class="project-name" title="${escapeHtml(p.full || p.name)} — bấm để mở đồ án">
        <input type="checkbox" data-project="${idx}" data-scheme-slug="${escapeHtml(p.slug || '')}"${on ? ' checked' : ''} title="${boxTitle}"><span data-focus="${idx}">${p.pointsOnly ? `<span class="project-name-text">${n}. ${escapeHtml(listName)}</span><small class="layer-hint"> · chỉ có điểm</small>` : `${n}. ${escapeHtml(listName)}${p.wards.length > 1 ? `<small class="layer-hint"> · ${p.wards.length} phường, xã</small>` : ''}`}</span></label>
      <span class="project-tools">
        <button type="button" class="project-btn project-expand${open ? ' open' : ''}" data-expand="${idx}" title="${open ? 'Ẩn' : 'Xem'} các lớp dữ liệu của đồ án" aria-label="Các lớp dữ liệu của đồ án" aria-expanded="${open}">${ico('chev-down')}</button>
        <button type="button" class="project-btn" data-info="${idx}" title="Thông tin đồ án ở panel dưới: cơ cấu sử dụng đất, bảng tổng hợp sử dụng đất và đánh giá chỉ tiêu QCVN 01:2026" aria-label="Thông tin đồ án">${ico('table')}</button>
        ${decisionBtn}
        ${proposeBtn}
        ${admin ? `<button type="button" class="project-btn" data-rename="${idx}" title="Đổi tên đồ án (Sheet + danh mục bucket)" aria-label="Đổi tên đồ án"${busy ? ' disabled' : ''}>${ico('pen')}</button>` : ''}
        ${admin ? `<button type="button" class="project-btn danger" data-del="${idx}" title="Xóa toàn bộ đồ án" aria-label="Xóa đồ án"${busy ? ' disabled' : ''}>${deleting ? '…' : ico('trash')}</button>` : ''}
      </span>
    </div>${open ? layersHtml(p, idx, on, admin) : ''}`;
}

// Đồ án đang chọn (bấm ranh trên bản đồ hoặc bấm tên): dòng trong danh sách giữ nền sáng đến khi chọn đồ án khác
let pickedName = null;

// Đồ án liên phường có nhiều dòng: ưu tiên dòng trong nhóm phường đang chọn
function rowOf(name) {
  const idx = projects.findIndex(x => x.name === name);
  const box = $('projectList');
  if (idx < 0 || !box) return null;
  const spans = [...box.querySelectorAll(`[data-focus="${idx}"]`)];
  const hit = spans.find(s => s.closest('.pg-group.is-current')) || spans[0];
  return hit ? hit.closest('.project-row') : null;
}

function markPicked(name) {
  pickedName = name;
  const box = $('projectList');
  box?.querySelectorAll('.project-row.is-picked').forEach(r => r.classList.remove('is-picked'));
  const idx = name ? projects.findIndex(x => x.name === name) : -1;
  if (idx >= 0) box?.querySelectorAll(`[data-focus="${idx}"]`).forEach(s => s.closest('.project-row')?.classList.add('is-picked'));
}

// Bấm ranh đồ án trên bản đồ: chuyển panel Lớp dữ liệu › Quy hoạch (không tự mở panel đang ẩn), mở nhóm phường,
// cuộn tới và làm nổi tên đồ án; từ khóa tìm đang lọc mất đồ án thì xóa từ khóa.
function revealInList(p) {
  document.dispatchEvent(new CustomEvent(RIGHT_TAB_EVENT, { detail: { tab: 'tabLayers', open: false } }));
  // Đang kiểm tra QH theo ranh dự án (F, mọi cấp QHCT/QHPK/QHC): không bấm sang B.
  const invest = document.getElementById('investCard');
  const holdAxis = !!(invest && !invest.hidden && invest.querySelector('.invest-plan:not([hidden])'));
  // Không .click() tiêu đề mag — đang đúng trục B sẽ xổ droplist A–F.
  if (!holdAxis) {
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'quyhoach', keepCamera: true }
    }));
  }
  const q = foldText(query.trim());
  if (q && !dossierSearchText(p).includes(q)) {
    query = '';
    const search = $('projectSearch');
    if (search) search.value = '';
  }
  if (!query.trim() && !(currentWard && p.wards.includes(currentWard))) openGroups.add(schemeHomeWard(p.wards, currentWard));
  closedLevels.delete(p.level);
  renderList();
  markPicked(p.name);
  const row = rowOf(p.name);
  if (!row) return;
  scrollWithin(row);
  row.classList.remove('is-flash');
  void row.offsetWidth;
  row.classList.add('is-flash');
}

// quy-dinh = quy định quản lý theo đồ án (mã cũ «Quy chế» vẫn mở được). Kind ChoDuyet quy-che là quy chế kiến trúc theo đơn vị.
const DOC_ROLE = {
  'phe-duyet': { short: 'PD', label: 'Quyết định phê duyệt' },
  'dinh-chinh': { short: 'ĐC', label: 'Quyết định đính chính' },
  'quy-dinh': { short: 'QĐ', label: 'Quy định quản lý' },
  'thuyet-minh': { short: 'TM', label: 'Thuyết minh' }
};

function latestDoc(p, role) {
  return (p.docs || []).filter(d => d && d.role === role && d.id).sort((a, b) => (b.at || 0) - (a.at || 0))[0] || null;
}

function dossierBtn(label, attrs, on, title) {
  return `<button type="button" class="project-dossier-btn" ${attrs}${on ? '' : ' disabled'} title="${escapeHtml(title || label)}">${escapeHtml(label)}</button>`;
}

function extraRoleButtons(p, idx, role) {
  return (p.docs || []).map((d, i) => {
    if (!d || d.role !== role) return '';
    const meta = DOC_ROLE[role] || { short: 'VB' };
    return dossierBtn(meta.short, `data-doc="${idx}:${i}"`, true, d.name || meta.label);
  }).join('');
}

/** Tóm tắt hồ sơ đồ án cho brief chi tiết (không còn trong danh sách). */
export function projectDossierSummaryHtmlByName(name) {
  const idx = projects.findIndex(x => x && x.name === name);
  if (idx < 0) return '';
  return projectDossierSummaryHtml(projects[idx], idx, isAdmin());
}

function projectDossierSummaryHtml(p, idx, admin) {
  if (!p) return '';
  const cite = decisionLine(p);
  const reg = latestDoc(p, 'quy-dinh');
  const adjusts = dossierAdjustments(p.name, admin);
  const sites = adjustmentSiteCount(adjusts.filter(it => it.status !== 'pending'));
  const wait = p.proposal
    ? dossierBtn('Chờ duyệt', `data-propose="${idx}"`, true, p.proposal.name || 'Quyết định đang chờ')
    : '';
  const add = admin && !p.legacy ? `<div class="project-doc-add">
      <select data-doc-role="${idx}" aria-label="Loại văn bản kèm theo">
        <optgroup label="Quyết định">
          <option value="dinh-chinh">Quyết định đính chính</option>
          <option value="phe-duyet">Quyết định phê duyệt</option>
        </optgroup>
        <option value="quy-dinh">Quy định quản lý</option>
        <option value="thuyet-minh">Thuyết minh</option>
      </select>
      <button type="button" data-doc-add="${idx}"${busy ? ' disabled' : ''}>Thêm PDF</button>
    </div>` : '';
  const on = !isLayerHidden(p.name, ADJUST_LAYER_KEY);
  const anyBound = adjusts.some(it => it.boundary);
  const adjRows = adjusts.map((it, i) => {
    const title = it.title || it.summary || 'Điều chỉnh cục bộ';
    const pending = it.status === 'pending' ? ' (chờ duyệt)' : '';
    const label = `${i + 1}. ${title}${pending}`;
    const name = it.boundary
      ? `<button type="button" class="project-lot-hit" data-adj-act="locate" data-adj-id="${escapeHtml(it.id)}" data-adj-project="${idx}" title="Phóng tới ranh điều chỉnh"><span>${escapeHtml(label)}</span></button>`
      : `<span class="project-dossier-item">${escapeHtml(label)}</span>`;
    return `<div class="project-adj-item">${name}
      ${dossierBtn('Xem QĐ', `data-adj-act="pdf" data-adj-id="${escapeHtml(it.id)}"`, !!it.pdf, it.pdf ? 'Xem quyết định điều chỉnh' : 'Chưa có PDF')}
      ${dossierBtn('Bản vẽ scan', `data-adj-act="scan" data-adj-id="${escapeHtml(it.id)}"`, !!it.scan, it.scan ? 'Hiện bản vẽ scan' : 'Chưa có bản vẽ scan')}
    </div>`;
  }).join('');
  return `<div class="project-brief-dossier">
    <div class="project-dossier-row">
      <span class="project-dossier-label">Quyết định phê duyệt</span>
      <span class="project-dossier-meta">${escapeHtml(cite || 'chưa gắn')}</span>
      ${extraRoleButtons(p, idx, 'phe-duyet')}
      ${extraRoleButtons(p, idx, 'dinh-chinh')}
      ${wait}
      ${dossierBtn('Xem PDF', `data-decision="${idx}"`, !!p.decision, p.decision ? 'Xem quyết định phê duyệt' : 'Chưa có PDF')}
    </div>
    <div class="project-dossier-row">
      <span class="project-dossier-label">Quy định quản lý</span>
      <span class="project-dossier-meta">${reg ? '' : 'chưa gắn'}</span>
      ${extraRoleButtons(p, idx, 'thuyet-minh')}
      ${dossierBtn('Xem PDF', `data-dossier-doc="quy-dinh" data-dossier-idx="${idx}"`, !!reg, reg ? (reg.name || 'Xem quy định quản lý') : 'Chưa có PDF')}
    </div>
    <div class="project-dossier-row">
      <span class="project-dossier-label">Điều chỉnh cục bộ</span>
      <span class="project-dossier-meta">${fmtNum(sites)} vị trí</span>
    </div>
    <label class="project-dossier-check" title="Hiện ranh điều chỉnh cục bộ trên bản đồ">
      <input type="checkbox" data-adj-layer="${idx}"${on ? ' checked' : ''}${anyBound ? '' : ' disabled'}>Hiện ranh trên bản đồ</label>
    ${adjRows || '<div class="project-empty">Chưa có vị trí điều chỉnh cục bộ.</div>'}
    ${add}
  </div>`;
}

// ============================ LỚP DỮ LIỆU TRONG ĐỒ ÁN ============================

// Số trên dòng lớp (ngắn) và chú thích khi rê chuột (đủ)
function layerCount(g, projectName) {
  if (g.kind === 'boundary') {
    if (!g.present) return { short: 'chưa có', full: 'Chưa có ranh — đang dùng ranh tạm (bao lồi). Nhập file ranh giới để có ranh đúng.' };
    return g.source === 'gis' ? { short: 'GIS', full: 'Ranh từ file GIS' } : { short: 'tự dựng', full: 'Ranh tự dựng từ các lô' };
  }
  if (g.kind === 'phanlo') {
    return {
      short: '',
      full: 'Cơ cấu phân lô QHCT — viền từ mức phóng 16, mã lô từ mức 17; bấm lô xem mã và diện tích'
    };
  }
  if (g.kind === 'net') {
    if (!g.present) return { short: 'trống', full: 'Chưa có bản vẽ. Admin thêm GeoJSON đường hoặc vùng (kinh độ, vĩ độ). Lớp này bổ trợ sử dụng đất, lưu riêng đồ án.' };
    return { short: fmtNum(g.count), full: `${fmtNum(g.count)} đối tượng — bật để xem cùng lớp sử dụng đất` };
  }
  if (!g.present) return { short: 'trống', full: 'Chưa có lô' };
  const parts = [g.lands ? `${fmtNum(g.lands)} lô đất` : '', g.infra ? `${fmtNum(g.infra)} ranh lô công trình` : ''].filter(Boolean);
  if (g.area) parts.push(planLevelOf(projectName) === 'QHC' ? (formatPlanArea(g.area, true) || '') : `${fmtNum(Math.round(g.area / 100) / 100)} ha`);
  return { short: fmtNum(g.count), full: parts.join(' · ') };
}

function layerOptIn(g) {
  return g.kind === 'net' || g.kind === 'phanlo';
}

function syncPhanLoLayers() {
  const slugs = [];
  for (const key of state.shownProjectNets) {
    if (!String(key).endsWith(`|${PHANLO_LAYER_KEY}`)) continue;
    const tenQH = String(key).slice(0, -(PHANLO_LAYER_KEY.length + 1));
    const p = projects.find((row) => row && row.name === tenQH);
    const hit = qhctPhanLoForEntry(p || { tenQH, name: tenQH });
    if (hit?.slug) slugs.push(hit.slug);
  }
  setQhctPhanLoSlugs(slugs);
}

function layerRowHtml(p, idx, projectOn, admin, g, li, { note = false } = {}) {
  if (g.kind === 'net' && !g.present && !admin) return '';
  if (g.kind === 'phanlo' && !g.present) return '';
  const key = layerKey(p.name, g.key);
  const on = layerOptIn(g) ? state.shownProjectNets.has(key) : !state.hiddenProjectLayers.has(key);
  const toggleable = g.present || g.kind === 'boundary';
  const count = layerCount(g, p.name);
  const deleting = layerBusy === key;
  const tip = g.phase === 'QH' ? 'quy hoạch' : 'hiện trạng';
  const noteHtml = note
    ? '<div class="project-net-note">Bản vẽ hạ tầng theo đồ án — bật để xem cùng lớp sử dụng đất</div>'
    : '';
  const netEdit = g.kind === 'net' && (g.present || catalogCoversNet(p, g));
  const addNet = admin && g.kind === 'net' && !p.legacy
    ? `<button type="button" class="project-btn" data-net-add="${idx}:${li}" title="${netEdit ? 'Sửa / thay bản vẽ GeoJSON' : 'Thêm bản vẽ GeoJSON (kinh độ, vĩ độ)'}" aria-label="${netEdit ? 'Sửa bản vẽ' : 'Thêm bản vẽ'}"${layerBusy || busy ? ' disabled' : ''}>${ico(netEdit ? 'pen' : 'save')}</button>`
    : '';
  const kmlBtn = admin && g.kind === 'boundary' && !p.legacy
    ? `<button type="button" class="project-kml-btn" data-kml-boundary="${idx}" title="Nhập file KML hoặc KMZ (WGS84) làm ranh đồ án. Không ghi lại các lô."${layerBusy || busy ? ' disabled' : ''}>Nhập KML/KMZ</button>`
    : '';
  const phanloAttr = g.kind === 'phanlo' ? ' data-phanlo-layer' : '';
  return `${noteHtml}<div class="project-layer${on && projectOn && g.present ? '' : ' is-off'}">
    <label class="project-layer-name" title="${escapeHtml(g.label)} (${tip}) — ${escapeHtml(count.full)}">
      <input type="checkbox" data-layer="${idx}:${li}"${phanloAttr}${on ? ' checked' : ''}${toggleable ? '' : ' disabled'}>
      <i class="project-layer-dot ${g.kind}" style="--dot:${g.kind === 'boundary' ? p.color : g.color}"></i>
      <span>${escapeHtml(g.label)}</span><small>${escapeHtml(count.short)}</small></label>
    ${addNet}
    ${admin && g.present && g.kind !== 'phanlo' && !p.legacy ? `<button type="button" class="project-btn danger" data-layer-del="${idx}:${li}" title="Xóa lớp ${escapeHtml(g.label)} khỏi đồ án" aria-label="Xóa lớp"${layerBusy || busy ? ' disabled' : ''}>${deleting ? '…' : ico('trash')}</button>` : ''}
  </div>${kmlBtn}`;
}

/** Nhóm a/b: HT mặc định thu; QH mặc định mở (trục B). */
function mapGroupHtml(phase, title, inner, open) {
  const tip = open ? `Ẩn ${title}` : `Hiện ${title}`;
  return `<div class="project-map-group${open ? '' : ' is-collapsed'}" data-map-phase="${phase}">
    <button type="button" class="project-map-group-head" data-map-group-toggle aria-expanded="${open ? 'true' : 'false'}" title="${escapeHtml(tip)}">
      <span class="project-map-group-title">${escapeHtml(title)}</span>
      <span class="project-expand${open ? ' open' : ''}" aria-hidden="true">${ico('chev-down')}</span>
    </button>
    <div class="project-map-group-body"${open ? '' : ' hidden'}>${inner}</div>
  </div>`;
}

/** Cấp catalog facet (QHC25/QHC10/QHPK/QHCT) từ đồ án projects + schemes.json. */
function catalogLevelOfProject(p) {
  const hit = catalogSchemeRecords().find((r) => r && (
    r.slug === p.slug || r.catalogScheme === p.slug || r.name === p.name || r.name === p.short || r.name === p.full
  ));
  if (hit) {
    const lv = String(hit.level || '').toUpperCase();
    if (lv === 'QHPK') return 'QHPK';
    if (lv === 'QHCT') return 'QHCT';
    if (lv === 'QHC') {
      if (hit.homeLevel === 'QHC25' || Number(hit.scale) === 25000) return 'QHC25';
      if (hit.homeLevel === 'QHC10') return 'QHC10';
      return 'QHC10';
    }
  }
  if (p.level === 'QHPK') return 'QHPK';
  if (p.level === 'QHCT') return 'QHCT';
  if (p.level === 'QHC') return 'QHC10';
  return '';
}

/** Slug lớp chuyên ngành: ưu tiên slug có trong schemes; fallback catalogScheme. */
function catalogSlugOfProject(p) {
  const hit = catalogSchemeRecords().find((r) => r && (
    r.slug === p.slug || r.catalogScheme === p.slug || r.name === p.name || r.name === p.short || r.name === p.full
  ));
  if (hit?.slug) return hit.slug;
  return String(p.slug || '').trim();
}

function htktHostHtml(p, phase) {
  const slug = catalogSlugOfProject(p);
  const level = catalogLevelOfProject(p);
  if (!slug || !level) return '';
  const kind = phase === 'HT' ? 'hien-trang' : 'quy-hoach';
  return `<div class="project-htkt qhc25-htkt" data-scheme-htkt data-slug="${escapeHtml(slug)}" data-level="${escapeHtml(level)}" data-kind="${kind}" data-ten-qh="${escapeHtml(p.name)}" data-phase="${phase}" hidden></div>`;
}

/**
 * Admin: mở chọn GeoJSON để ghi / thay bản vẽ net theo ngành catalog (cùng putProjectNet).
 * Gọi từ dòng HTKT đã có lớp (nút bút chì).
 */
export function editProjectNetForSector(tenQH, sector, phase) {
  if (!isAdmin() || busy || layerBusy) return;
  const p = projects.find((row) => row && row.name === tenQH);
  if (!p || p.legacy) return;
  const group = SECTOR_TO_NET_GROUP[sector];
  if (!group) return;
  const key = `${phase === 'HT' ? 'ht' : 'qh'}-${group}`;
  const listed = layerInfo.get(p.name)?.list;
  const hit = Array.isArray(listed) ? listed.find((row) => row && row.key === key) : null;
  const base = PROJECT_LAYERS.find((row) => row.key === key);
  const g = hit || (base ? { ...base, present: false, count: 0 } : null);
  if (!g) return;
  pickNetFile(p, g);
}

/** Đã có lớp catalog HTKT cùng ngành + phase → không hiện slot nhập bản vẽ net trống. */
function catalogCoversNet(p, g) {
  if (!g || g.kind !== 'net') return false;
  const sector = NET_GROUP_SECTOR[g.group];
  const slug = catalogSlugOfProject(p);
  const level = catalogLevelOfProject(p);
  if (!sector || !slug || !level) return false;
  const kind = g.phase === 'HT' ? 'hien-trang' : 'quy-hoach';
  return layersFor(sector, level, slug, { filter: false })
    .some((layer) => layer && layer.kind === kind && !isCotDenLayer(layer));
}

function layersHtml(p, idx, projectOn, admin) {
  const info = layerInfo.get(p.name);
  if (!info || info.loading) return '<div class="project-layers"><div class="project-empty">Đang tải các lớp…</div></div>';
  if (info.error) return `<div class="project-layers"><div class="project-empty">Không tải được lớp: ${escapeHtml(info.error)}</div></div>`;
  const list = Array.isArray(info.list) ? info.list : [];
  const groups = [
    { phase: 'HT', title: 'a. Các bản đồ hiện trạng', open: false },
    { phase: 'QH', title: 'b. Các bản đồ quy hoạch', open: true }
  ];
  let netNoted = false;
  const body = groups.map(({ phase, title, open }) => {
    const rows = list.map((g, li) => {
      if (g.phase !== phase) return '';
      // Catalog đã có ngành → bỏ slot net trống (Admin không nhập trùng).
      if (g.kind === 'net' && !g.present && catalogCoversNet(p, g)) return '';
      const html = layerRowHtml(p, idx, projectOn, admin, g, li, {
        note: g.kind === 'net' && !netNoted
      });
      if (html && g.kind === 'net') netNoted = true;
      return html;
    }).filter(Boolean).join('');
    const htkt = htktHostHtml(p, phase);
    if (!rows && !htkt && !admin) return '';
    const inner = `${rows || (admin && !htkt ? '<div class="project-empty">Chưa có lớp ở nhóm này.</div>' : '')}${htkt}`;
    return mapGroupHtml(phase, title, inner || '<div class="project-empty">Chưa có lớp ở nhóm này.</div>', open);
  }).join('');
  if (!body) return '<div class="project-layers"><div class="project-empty">Đồ án chưa có file lớp dữ liệu.</div></div>';
  const lotsN = list.filter(g => g.kind === 'lots').reduce((s, g) => s + g.count, 0);
  const search = lotsN ? `<div class="project-lot-search">
      <input type="search" class="project-search" data-lot-search="${idx}" value="${escapeHtml(lotQuery.get(p.name) || '')}"
        placeholder="Tìm trong ${fmtNum(lotsN)} lô — Enter" aria-label="Tìm lô trong đồ án ${escapeHtml(p.name)}, bấm Enter">
      <div class="project-lot-results" data-lot-results="${idx}">${lotResultsHtml(p, idx)}</div>
    </div>` : '';
  return `<div class="project-layers">${body}${search}</div>`;
}

/** Tên dòng danh sách panel trái: tên tóm tắt (TenTomTat) khi đã pair; không thêm tiền tố cấp. */
function listLabelOf(p) {
  const tomTat = tomTatNameOfProject(p);
  if (tomTat) return tomTat;
  const alias = displayNameOfProject(p);
  if (alias) return alias;
  const raw = String(p?.short || p?.name || '').trim();
  if (p?.level === 'QHC' && getLevel() === 'qhc10') {
    return qhc10SchemeListLabel(raw, p?.slug || '');
  }
  return withLevelPrefix(p?.level, raw);
}

function isMapLibreEngine() {
  return window.__qhMapEngine === 'maplibre' || document.documentElement.dataset.engine === 'maplibre';
}

function mlSchemeVisible(slug) {
  const s = String(slug || '').trim();
  if (!s) return undefined;
  const info = window.__maplibreProto?.paintInfo;
  return info?.isSchemeVisible?.(s);
}

/** Tooltip / nhãn ranh: tên sổ tay nếu đã pair. */
function outlineLabelOf(p) {
  return displayNameOfProject(p) || String(p?.full || p?.name || '').trim();
}

/** Làm mới nhãn list + tooltip ranh sau khi Admin sửa/gán sổ tay (không tải lại GeoJSON). */
export function refreshProjectLabels() {
  renderList();
  redrawOutlines();
}

function setAdjustOn(p, on) {
  const key = layerKey(p.name, ADJUST_LAYER_KEY);
  if (on) state.hiddenProjectLayers.delete(key);
  else state.hiddenProjectLayers.add(key);
  saveHiddenLayers();
  if (on && !projectShown(p.name)) {
    showProject(p);
    return;
  }
  refreshAll();
}

// ============================ TÌM LÔ TRONG ĐỒ ÁN ============================
// So khớp bỏ dấu, bỏ khoảng trắng / dấu câu ("cxhca02" khớp "CXHC.A-02"); hoặc lô chứa đủ mọi từ đã gõ ("di tich a02")

const LOT_HIT_MAX = 40;
const lotQuery = new Map();
const lotHits = new Map();
const lotIndex = new WeakMap();
const flat = (s) => foldText(s).replace(/[^a-z0-9]+/g, '');

function lotEntry(tenQH, lot) {
  let e = lotIndex.get(lot);
  if (e) return e;
  const code = landCode({ ...lot, file: tenQH });
  const type = lotTypeLabel(lot);
  const text = foldText([code, lot.name, lot.id, lot.layer, type].join(' '));
  e = { lot, code, type, text, flat: text.replace(/[^a-z0-9]+/g, ''), codeFlat: flat(code) };
  lotIndex.set(lot, e);
  return e;
}

function findLots(tenQH, query) {
  const words = foldText(query).split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return [];
  const q = words.join('');
  const rank = (e) => (e.codeFlat === q ? 0 : e.codeFlat.startsWith(q) ? 1 : e.codeFlat.includes(q) ? 2 : 3);
  return cachedLots(tenQH).map(lot => lotEntry(tenQH, lot))
    .filter(e => e.flat.includes(q) || words.every(w => e.text.includes(w)))
    .sort((a, b) => rank(a) - rank(b) || a.code.localeCompare(b.code, 'vi', { numeric: true }));
}

function lotResultsHtml(p, idx) {
  const query = lotQuery.get(p.name) || '';
  if (!query.trim()) {
    lotHits.delete(p.name);
    return '';
  }
  const all = findLots(p.name, query);
  const hits = all.slice(0, LOT_HIT_MAX);
  lotHits.set(p.name, hits);
  if (!hits.length) return '<div class="project-empty">Không có lô khớp.</div>';
  const more = all.length > hits.length ? `<div class="project-empty">… còn ${fmtNum(all.length - hits.length)} lô, gõ thêm để lọc</div>` : '';
  return hits.map((e, i) => {
    const qh = e.lot.phase === 'QH';
    const area = e.lot.area
      ? ` · ${planLevelOf(p.name) === 'QHC' ? formatPlanArea(e.lot.area, true) : `${fmtNum(Math.round(e.lot.area))} m²`}`
      : '';
    return `<button type="button" class="project-lot-hit" data-lot="${idx}:${i}" title="${escapeHtml(e.lot.name || e.type)} — bấm để phóng tới lô">
      <b class="project-phase ${qh ? 'qh' : 'ht'}">${qh ? 'QH' : 'HT'}</b><span>${escapeHtml(e.code || e.lot.id)}</span><small>${escapeHtml(e.type)}${area}</small></button>`;
  }).join('') + more;
}

// Lô thuộc lớp / đồ án đang ẩn thì bật lên trước khi phóng tới
function openLot(p, lot) {
  const phase = lot.phase === 'QH' ? 'QH' : 'HT';
  if (phase !== 'QH') htUserOn.add(p.name);
  if (phase !== 'QH' && p.slug) {
    const catHt = (state.projectCatalog || []).find((c) => c && c.slug === p.slug);
    if (catHt && catHt.tenQH) { htUserOn.add(catHt.tenQH); state.hiddenProjectLayers.delete(layerKey(catHt.tenQH, 'hien-trang')); }
  }
  if (state.hiddenProjectLayers.delete(layerKey(p.name, phase === 'QH' ? 'su-dung-dat' : 'hien-trang'))) saveHiddenLayers();
  if (lot.kind !== 'DXF' && !state.showProjectInfra) ensureFullLots();
  if (!projectShown(p.name)) showProject(p);
  showProjectLot({ ...lot, file: p.name, phase });
  refreshAll();
  focusProjectLots(p.name);
}

async function loadLayers(p, force = false) {
  const prev = layerInfo.get(p.name);
  if (prev && !force && (prev.loading || prev.list)) return;
  layerInfo.set(p.name, { loading: true });
  renderList();
  try {
    layerInfo.set(p.name, { list: await projectLayersOf(p.name, p) });
  } catch (err) {
    layerInfo.set(p.name, { error: err.message || 'lỗi tải file đồ án' });
  }
  renderList();
}

function toggleExpand(p) {
  if (expanded.has(p.name)) {
    expanded.delete(p.name);
    renderList();
    return;
  }
  expanded.add(p.name);
  loadLayers(p);
}

// «Hiện trạng sử dụng đất» mặc định TẮT khi mở trang / đổi cấp: người dùng tự bật.
// Không lưu trạng thái bật HT qua lần tải trang (khóa HT từng lưu bị bỏ khi khôi phục).
const htUserOn = new Set();
function applyDefaultHtOff() {
  (projects || []).forEach((p) => {
    if (!p || !p.name || htUserOn.has(p.name)) return;
    state.hiddenProjectLayers.add(layerKey(p.name, 'hien-trang'));
    const cat = p.slug ? (state.projectCatalog || []).find((c) => c && c.slug === p.slug) : null;
    if (cat && cat.tenQH && !htUserOn.has(cat.tenQH)) state.hiddenProjectLayers.add(layerKey(cat.tenQH, 'hien-trang'));
  });
}

/** «Quy hoạch sử dụng đất» mặc định BẬT mỗi lần mở — bỏ khóa |su-dung-dat đã lưu (cold open khớp bản đồ). */
function applyDefaultSddOn() {
  let changed = false;
  for (const k of [...state.hiddenProjectLayers]) {
    if (String(k).endsWith('|su-dung-dat')) {
      state.hiddenProjectLayers.delete(k);
      changed = true;
    }
  }
  if (changed) saveHiddenLayers();
}

/**
 * «Ranh giới quy hoạch» mặc định TẮT mỗi lần mở — khớp chú giải ranh MapLibre tắt.
 * Khóa |ranh-gioi không ghi máy (isBoundaryLayerKey); chỉ phiên hiện tại.
 * ranhUserOn: người dùng đã tick trong phiên → rebuild không ép tắt lại.
 */
const ranhUserOn = new Set();
function applyDefaultRanhOff() {
  (projects || []).forEach((p) => {
    if (!p || !p.name || ranhUserOn.has(p.name)) return;
    state.hiddenProjectLayers.add(layerKey(p.name, 'ranh-gioi'));
    const cat = p.slug ? (state.projectCatalog || []).find((c) => c && c.slug === p.slug) : null;
    if (cat && cat.tenQH && !ranhUserOn.has(cat.tenQH)) {
      state.hiddenProjectLayers.add(layerKey(cat.tenQH, 'ranh-gioi'));
    }
  });
}

/** MapLibre: đồng bộ lọc lô PMTiles theo tick «Quy hoạch sử dụng đất» (không đụng ranh / HTKT). */
function syncMlSchemeLots(p) {
  if (!isMapLibreEngine() || !p) return;
  const slug = String(p.slug || catalogSlugOfProject(p) || '').trim();
  const key = slug || p.name;
  if (!key) return;
  const projectOn = projectShown(p.name);
  try {
    const bridge = window.__maplibreSchemeBridge;
    if (bridge?.syncSchemeLotsVisibility) {
      // syncSchemeLotsVisibility tự đọc isLayerHidden(su-dung-dat).
      bridge.syncSchemeLotsVisibility(key, projectOn, { exclusive: false, zoom: false, level: getLevel() });
      return;
    }
    const info = window.__maplibreProto?.paintInfo;
    if (!info?.setSchemeVisible) return;
    const lotsOn = projectOn && !isLayerHidden(p.name, 'su-dung-dat');
    info.setSchemeVisible(key, lotsOn);
  } catch (err) {
    console.warn('[projectLayer] syncMlSchemeLots', err);
  }
}

/** MapLibre: tick «Ranh giới quy hoạch» → lọc slug + bật nhóm chú giải khi hiện. */
function syncMlRanhLayer(p, on) {
  if (!isMapLibreEngine()) return;
  import('./maplibre/ranhLayer.js').then((mod) => {
    const level = getLevel();
    const cap = mod.ranhCapOfLevel?.(level);
    if (on && cap) {
      try { mod.setRanhGroup?.(cap, true); } catch { /* */ }
    }
    try { mod.queueRanhApply?.(); } catch { /* */ }
  }).catch((err) => console.warn('[projectLayer] syncMlRanhLayer', err));
}

function setLayerOn(p, g, on) {
  const key = layerKey(p.name, g.key);
  if (layerOptIn(g)) {
    if (on) state.shownProjectNets.add(key);
    else state.shownProjectNets.delete(key);
    saveShownNets();
  } else if (on) state.hiddenProjectLayers.delete(key);
  else state.hiddenProjectLayers.add(key);
  if (g.key === 'hien-trang') { if (on) htUserOn.add(p.name); else htUserOn.delete(p.name); }
  if (g.key === 'ranh-gioi') { if (on) ranhUserOn.add(p.name); else ranhUserOn.delete(p.name); }
  if (g.key === 'hien-trang' && p.slug) {
    const cat = (state.projectCatalog || []).find((c) => c && c.slug === p.slug);
    if (cat && cat.tenQH && cat.tenQH !== p.name) {
      const ck = layerKey(cat.tenQH, 'hien-trang');
      if (on) { state.hiddenProjectLayers.delete(ck); htUserOn.add(cat.tenQH); }
      else { state.hiddenProjectLayers.add(ck); htUserOn.delete(cat.tenQH); }
    }
  }
  if (g.key === 'ranh-gioi' && p.slug) {
    const cat = (state.projectCatalog || []).find((c) => c && c.slug === p.slug);
    if (cat && cat.tenQH && cat.tenQH !== p.name) {
      const ck = layerKey(cat.tenQH, 'ranh-gioi');
      if (on) { state.hiddenProjectLayers.delete(ck); ranhUserOn.add(cat.tenQH); }
      else { state.hiddenProjectLayers.add(ck); ranhUserOn.delete(cat.tenQH); }
    }
  }
  if (!layerOptIn(g)) saveHiddenLayers();
  const after = () => {
    if (g.kind === 'phanlo') syncPhanLoLayers();
    // QH SDĐ: cập nhật filter ma_do_an trên lớp plan-* MapLibre ngay khi tick/bỏ tick.
    if (g.key === 'su-dung-dat') syncMlSchemeLots(p);
    // Ranh giới quy hoạch: lọc slug trên lớp catalog ranh MapLibre (+ bật nhóm chú giải khi tick).
    if (g.key === 'ranh-gioi') syncMlRanhLayer(p, on);
    if (on && !projectShown(p.name)) { showProject(p); return; }
    refreshAll();
  };
  if (on && g.kind === 'net') {
    ensureProjectNet(p.name, g.key).catch(err => console.warn('Tải bản vẽ:', err)).finally(after);
    return;
  }
  // QHC PMTiles chỉ có QH: bật «Hiện trạng sử dụng đất» thì nạp GeoJSON HT.
  if (on && g.key === 'hien-trang' && p.level === 'QHC' && qhcTilesLazy() && isQhcTileFile(p.name)) {
    ensureQhcHtLots(p.name).catch((err) => console.warn('Tải hiện trạng:', err)).finally(after);
    return;
  }
  after();
}

function deleteNote(g) {
  if (g.kind === 'net') return '• File bản vẽ của lớp này bị xóa. Các đồ án khác không đổi.\n';
  if (g.kind === 'boundary') {
    return '• File ranh giới và ranh tổng trong danh mục bị xóa; đồ án hiện ranh tạm (bao lồi) đến khi nhập lại file ranh\n';
  }
  const parts = [g.lands ? `${g.lands} lô đất` : '', g.infra ? `${g.infra} ranh lô công trình hạ tầng` : ''].filter(Boolean).join(' và ');
  return `• ${parts} của lớp bị xóa khỏi file đồ án trên bucket\n`
    + '• Điểm công trình hạ tầng trên Sheet giữ nguyên (xóa riêng từng công trình trên popup nếu cần)\n';
}

let netInput = null;
let netPick = null;

let kmlInput = null;
let kmlPick = null;

function geometryFromPolygons(polygons) {
  const features = polygons.map(g => turf.feature(g));
  if (features.length === 1) return features[0].geometry;
  try {
    let acc = features[0];
    for (let i = 1; i < features.length; i++) acc = safeUnion(acc, features[i]);
    return acc.geometry;
  } catch (e) {
    return { type: 'MultiPolygon', coordinates: polygons.map(g => g.coordinates) };
  }
}

function ringTooLong(geom) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  return polys.some(poly => (poly || []).some(ring => ring.length > 20000));
}

function pickBoundaryKml(p) {
  if (!isAdmin() || busy || layerBusy || p.legacy) return;
  kmlPick = p;
  if (!kmlInput) {
    kmlInput = document.createElement('input');
    kmlInput.type = 'file';
    kmlInput.accept = '.kml,.kmz,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz';
    kmlInput.hidden = true;
    kmlInput.addEventListener('change', () => {
      const file = kmlInput.files && kmlInput.files[0];
      const hit = kmlPick;
      kmlInput.value = '';
      kmlPick = null;
      if (file && hit) uploadBoundaryKml(hit, file);
    });
    document.body.appendChild(kmlInput);
  }
  kmlInput.click();
}

async function uploadBoundaryKml(p, file) {
  if (!isAdmin() || busy || layerBusy || p.legacy) return;
  let polygons;
  try { polygons = boundaryPolygonsFromKml(await kmlTextFromFile(file)); }
  catch (err) { alert(err.message || 'Không đọc được file KML/KMZ.'); return; }
  let fitted = null;
  try { fitted = fitBoundary(geometryFromPolygons(polygons)); }
  catch (e) { fitted = null; }
  if (!fitted || ringTooLong(fitted)) {
    alert('Không rút gọn được ranh vừa 45.000 ký tự. Đơn giản hóa file rồi nhập lại.');
    return;
  }
  if (!confirm(`Cập nhật ranh từ file KML/KMZ cho đồ án «${p.name}»?\n${polygons.length} vùng gộp thành 1 ranh GIS. Không ghi lại các lô.`)) return;
  layerBusy = layerKey(p.name, 'ranh-gioi');
  renderList();
  try {
    markDataWritten();
    const res = await fetch(geeApi('action=importCadBatch'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.authToken}` },
      body: JSON.stringify({
        boundaryOnly: true,
        tenQH: p.name,
        fileName: file.name,
        registry: { boundary: fitted, boundarySource: 'gis', wards: [], infra: 0, lands: 0 }
      })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) signOutAdmin();
    if (!res.ok || !data.success) throw new Error(data.message || `Lỗi máy chủ (${res.status})`);
    await loadCatalog();
    rebuild();
    showToast(`✓ Đã cập nhật ranh GIS cho đồ án «${p.name}».`, 'success');
  } catch (err) {
    alert(err.message || 'Không lưu được ranh.');
  } finally {
    layerBusy = null;
    renderList();
  }
}

function pickNetFile(p, g) {
  if (!isAdmin() || busy || layerBusy || p.legacy) return;
  netPick = { p, g };
  if (!netInput) {
    netInput = document.createElement('input');
    netInput.type = 'file';
    netInput.accept = '.geojson,.json,application/geo+json,application/json';
    netInput.hidden = true;
    netInput.addEventListener('change', () => {
      const file = netInput.files && netInput.files[0];
      const hit = netPick;
      netInput.value = '';
      netPick = null;
      if (file && hit) uploadNet(hit.p, hit.g, file);
    });
    document.body.appendChild(netInput);
  }
  netInput.click();
}

async function uploadNet(p, g, file) {
  if (!isAdmin() || busy || layerBusy) return;
  let text;
  try { text = await file.text(); }
  catch (e) { alert('Không đọc được file.'); return; }
  let features;
  try { features = netFeaturesFromText(text); }
  catch (e) { alert(e.message || 'File không phải GeoJSON.'); return; }
  if (g.present && !confirm(`Thay bản vẽ «${g.label}» (${g.phase}) của đồ án «${p.name}»?\nFile mới có ${features.length} đối tượng.`)) return;
  const payload = JSON.stringify({ tenQH: p.name, role: g.key, features });
  if (payload.length > 1500000) { alert('Bản vẽ lớn hơn 1,5 MB. Tách bớt đối tượng.'); return; }
  const key = layerKey(p.name, g.key);
  layerBusy = key;
  renderList();
  try {
    markDataWritten();
    const res = await fetch(geeApi('action=putProjectNet'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.authToken}` },
      body: payload
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) signOutAdmin();
    if (!res.ok || !data.success) throw new Error(data.message || `Lỗi máy chủ (${res.status})`);
    noteNetSaved(p.name, g.key, data.saved, data.count);
    state.shownProjectNets.add(key);
    saveShownNets();
    await ensureProjectNet(p.name, g.key);
    layerBusy = null;
    await loadLayers(p, true);
    refreshAll();
    showToast(`Đã ghi bản vẽ ${g.label} (${g.phase}): ${data.count} đối tượng.`, 'success');
  } catch (err) {
    alert(`Không ghi được bản vẽ: ${err.message}`);
  } finally {
    layerBusy = null;
    renderList();
  }
}

async function deleteLayer(p, g) {
  if (!isAdmin() || busy || layerBusy) return;
  if (!confirm(`XÓA LỚP «${g.label}» khỏi đồ án «${p.name}»?\n\n${deleteNote(g)}\nKhông hoàn tác được.`)) return;
  const key = layerKey(p.name, g.key);
  layerBusy = key;
  renderList();
  try {
    markDataWritten();
    const res = await fetch(geeApi('action=deleteProjectLayer'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.authToken}` },
      body: JSON.stringify({ tenQH: p.name, layer: g.key })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) signOutAdmin();
    if (!res.ok || !data.success) throw new Error(data.message || `Lỗi máy chủ (${res.status})`);
    removeCachedLayer(p.name, g.key, data.saved, data.counts);
    state.hiddenProjectLayers.delete(key);
    saveHiddenLayers();
    if (g.kind === 'net') {
      state.shownProjectNets.delete(key);
      saveShownNets();
    }
    layerBusy = null;
    projects = collectProjects();
    await loadLayers(p, true);
    refreshAll();
    const what = g.kind === 'boundary' ? 'ranh giới' : g.kind === 'net' ? `${data.removed} đối tượng` : `${data.removed} lô`;
    alert(`Đã xóa lớp «${g.label}» (${what}) khỏi đồ án «${p.name}».`);
  } catch (err) {
    alert(`Không xóa được lớp: ${err.message}`);
  } finally {
    layerBusy = null;
    renderList();
  }
}

// ============================ VẼ RANH TỔNG ============================

// Nhãn tên đặt tại tâm hình; tâm rơi ra ngoài ranh (ranh lõm, nhiều mảnh) thì lấy 1 điểm nằm trong ranh
const labelPoints = new Map();
function labelPointOf(p, geom) {
  const hit = labelPoints.get(p.name);
  if (hit && hit.geom === geom) return hit.at;
  let at = null;
  try {
    const f = turf.feature(geom);
    let c = turf.centroid(f).geometry.coordinates;
    if (!turf.booleanPointInPolygon(c, f)) c = turf.pointOnFeature(f).geometry.coordinates;
    at = L.latLng(c[1], c[0]);
  } catch (e) { at = null; }
  labelPoints.set(p.name, { geom, at });
  return at;
}

function projectLabel(p, at, lines) {
  // Tên tóm tắt dài hơn khung ranh: xuống dòng theo từ (không cắt chữ, không ẩn nhãn).
  const multi = Array.isArray(lines) && lines.length > 1;
  const text = multi ? lines.map(escapeHtml).join('<br>') : escapeHtml(p.short);
  const icon = L.divIcon({
    className: 'project-label', iconSize: null,
    html: `<span${multi ? ' class="is-wrapped"' : ''}><i style="background:${p.color}"></i>${multi ? `<span class="project-label-text">${text}</span>` : text}</span>`
  });
  return L.marker(at, { icon, interactive: false, keyboard: false, zIndexOffset: -1000 });
}

// Kích thước thẻ nhãn (khớp .project-label span trong style.css): chữ 600 11px, chấm màu + đệm ~22px, cao 18px
const LABEL_FONT = '600 11px';
const LABEL_PAD_X = 27;
const LABEL_H = 18;
const LABEL_GAP = 4;
let measureCtx = null;
function labelWidth(text) {
  if (!measureCtx) {
    measureCtx = document.createElement('canvas').getContext('2d');
    measureCtx.font = `${LABEL_FONT} ${getComputedStyle(document.body).fontFamily || 'sans-serif'}`;
  }
  return measureCtx.measureText(text).width + LABEL_PAD_X;
}
const LABEL_LINE_H = 13;
const LABEL_WRAP_MAX_LINES = 3;
const wrapMemo = new Map();
// Chia tên thành đúng n dòng cân bằng bề rộng (ngắt theo khoảng trắng, giữ nguyên chữ).
function splitLabelLines(text, n) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  if (n <= 1 || words.length <= 1) return [words.join(" ")];
  n = Math.min(n, words.length);
  const key = n + "\u0000" + text;
  const hit = wrapMemo.get(key);
  if (hit) return hit;
  const textW = (s) => labelWidth(s) - LABEL_PAD_X;
  let best = null;
  const pick = (cuts) => {
    const lines = [];
    let prev = 0;
    for (const c of [...cuts, words.length]) { lines.push(words.slice(prev, c).join(" ")); prev = c; }
    const widest = Math.max(...lines.map(textW));
    if (!best || widest < best.widest) best = { lines, widest };
  };
  if (n === 2) {
    for (let i = 1; i < words.length; i++) pick([i]);
  } else {
    for (let i = 1; i < words.length - 1; i++) for (let j = i + 1; j < words.length; j++) pick([i, j]);
  }
  wrapMemo.set(key, best.lines);
  return best.lines;
}
function labelBoxOf(lines) {
  const w = Math.max(...lines.map(labelWidth));
  const h = lines.length > 1 ? LABEL_H + (lines.length - 1) * LABEL_LINE_H : LABEL_H;
  return { w, h };
}
// Nhãn một dòng nếu khung ranh đủ rộng; nếu không, thử 2–3 dòng. Trả null khi vẫn không vừa.
function fitLabelLines(text, bw, bh) {
  for (let n = 1; n <= LABEL_WRAP_MAX_LINES; n++) {
    const lines = splitLabelLines(text, n);
    if (n > 1 && lines.length < n) break;
    const { w, h } = labelBoxOf(lines);
    if (bw >= w * 0.75 && bh >= h * 1.5) return lines;
  }
  return null;
}

const labelGroups = new Map();
const labelLists = new Map();
const boundsMemo = new WeakMap();
const zoomHooked = new WeakSet();

function geomBounds(geom) {
  let b = boundsMemo.get(geom);
  if (!b) {
    if (typeof turf !== 'undefined') {
      try {
        const box = turf.bbox(turf.feature(geom));
        b = L.latLngBounds([box[1], box[0]], [box[3], box[2]]);
      } catch (e) { b = null; }
    }
    if (!b) b = L.geoJSON(geom).getBounds();
    boundsMemo.set(geom, b);
  }
  return b;
}

const labelMarkerMaps = new WeakMap();

// Nhãn chỉ hiện khi khung ranh trên màn hình đủ chứa thẻ; chồng nhau thì giữ đồ án lớn hơn.
// Cùng cấp droplist được ưu tiên sort — vẫn lọc theo kích thước pixel (không force bỏ lọc mỗi zoom).
// Tái sử dụng marker theo tên đồ án để tránh xóa/tạo lại toàn bộ DOM khi pan/zoom.
function layoutLabels(m) {
  const list = labelLists.get(m) || [];
  if (!list.length || typeof turf === 'undefined') {
    const old = labelGroups.get(m);
    if (old) {
      old.clearLayers();
      m.removeLayer(old);
      labelGroups.delete(m);
    }
    labelMarkerMaps.delete(m);
    return;
  }
  const cands = [];
  const scope = levelScope();
  let size;
  try { size = m.getSize(); } catch { size = null; }
  const pad = 40;
  try {
    list.forEach(p => {
      const geom = shownOutline(p);
      const at = geom ? labelPointOf(p, geom) : null;
      if (!at) return;
      const b = geomBounds(geom);
      const nw = m.latLngToContainerPoint(b.getNorthWest());
      const se = m.latLngToContainerPoint(b.getSouthEast());
      const bw = se.x - nw.x;
      const bh = se.y - nw.y;
      const lines = fitLabelLines(p.short, bw, bh);
      // Ưu tiên cấp đang xem khi xếp chồng — vẫn ẩn khi khung ranh quá nhỏ kể cả khi đã xuống dòng.
      const prefer = !!scope && p.level === scope;
      if (!lines) return;
      const { w, h } = labelBoxOf(lines);
      const c = m.latLngToContainerPoint(at);
      if (size && (c.x < -pad || c.y < -pad || c.x > size.x + pad || c.y > size.y + pad)) return;
      cands.push({
        p, at, size: bw * bh, force: prefer,
        lines,
        box: [c.x - w / 2 - LABEL_GAP, c.y - h / 2 - LABEL_GAP, c.x + w / 2 + LABEL_GAP, c.y + h / 2 + LABEL_GAP]
      });
    });
  } catch (e) { return; }
  cands.sort((a, b) => (b.force - a.force) || (b.size - a.size));
  const placed = [];
  const chosen = [];
  cands.forEach(({ p, at, box, lines }) => {
    const [x0, y0, x1, y1] = box;
    if (placed.some(([a0, b0, a1, b1]) => x0 < a1 && a0 < x1 && y0 < b1 && b0 < y1)) return;
    placed.push(box);
    chosen.push({ p, at, lines });
  });
  let group = labelGroups.get(m);
  if (!group) {
    group = L.layerGroup().addTo(m);
    labelGroups.set(m, group);
  }
  let byName = labelMarkerMaps.get(m);
  if (!byName) {
    byName = new Map();
    labelMarkerMaps.set(m, byName);
  }
  const want = new Set();
  chosen.forEach(({ p, at, lines }) => {
    want.add(p.name);
    const prev = byName.get(p.name);
    const lineKey = lines.join("\n");
    if (prev && prev.lat === at[0] && prev.lng === at[1] && prev.short === p.short && prev.lineKey === lineKey) return;
    if (prev) group.removeLayer(prev.marker);
    const marker = projectLabel(p, at, lines);
    group.addLayer(marker);
    byName.set(p.name, { marker, lat: at[0], lng: at[1], short: p.short, lineKey });
  });
  [...byName.keys()].forEach(name => {
    if (want.has(name)) return;
    group.removeLayer(byName.get(name).marker);
    byName.delete(name);
  });
}

/** Coalesce xếp nhãn sau pan/zoom — tránh chặn nấc bánh xe. */
function scheduleLayoutLabels(m) {
  if (!m) return;
  const prev = labelLayoutTimers.get(m);
  if (prev) clearTimeout(prev);
  labelLayoutTimers.set(m, setTimeout(() => {
    labelLayoutTimers.delete(m);
    layoutLabels(m);
  }, LABEL_LAYOUT_MS));
}

// ============================ VIỀN SÁNG KHI RÊ / BẤM TÊN ============================

// Ranh z 405; lô projectLotPane z 440. Đã mở lô (info/phẳng): tắt PE pane+canvas ranh
// (canvas ranh dễ nuốt click lô/map nếu giữ PE). Mở đồ án khác: map → tryOpenFlatLotsAt / trySwitch.
const OUTLINE_PANE = 'projectOutlinePane';
const OUTLINE_Z = 405;
// Trên qhpkTilePane (439), dưới glow (445): nét ranh và không che quầng.
const OUTLINE_OVER_TILES_Z = 442;

// Pane riêng trên lô (pane lô ~400–440), dưới khung tìm lô (450); không bắt chuột
const GLOW_PANE = 'projectGlowPane';
const GLOW_Z = 445;
const GLOW_PIN_MS = 3000;
// Viền sáng nhẹ khi rê / ghim tên — quầng trắng mỏng, không nét đen kẹp
const GLOW_STYLES = [
  { color: '#ffffff', weight: 5, opacity: 0.2 },
  { color: '#ffffff', weight: 1.5, opacity: 0.85 }
];
const glows = new Map();
const hovered = new Map();
let pinnedName = null;
let pinTimer = null;

const shownMaps = () => [map, planMap].filter(Boolean);

function clearGlow(m) {
  const cur = glows.get(m);
  if (!cur) return;
  m.removeLayer(cur.layer);
  glows.delete(m);
}

function updateGlow(m) {
  const name = hovered.get(m) || pinnedName;
  const p = name ? (labelLists.get(m) || []).find(x => x.name === name) : null;
  const cur = glows.get(m);
  if (cur && p && cur.name === p.name) return;
  clearGlow(m);
  const geom = p && outlineOf(p);
  if (!geom) return;
  if (!m.getPane(GLOW_PANE)) {
    const pane = m.createPane(GLOW_PANE);
    pane.style.zIndex = GLOW_Z;
    pane.style.pointerEvents = 'none';
  }
  let renderer = glowRenderers.get(m);
  if (!renderer) {
    renderer = L.canvas({ pane: GLOW_PANE, padding: 0.5 });
    glowRenderers.set(m, renderer);
  }
  const layer = L.featureGroup(GLOW_STYLES.map(s => L.geoJSON(geom, {
    style: { ...s, fill: false, dashArray: null, lineJoin: 'round' }, interactive: false, pane: GLOW_PANE, renderer
  }))).addTo(m);
  if (renderer._container) renderer._container.style.pointerEvents = 'none';
  glows.set(m, { name: p.name, layer });
}

function setHover(m, name) {
  if ((hovered.get(m) || null) === (name || null)) return;
  if (name) hovered.set(m, name); else hovered.delete(m);
  updateGlow(m);
  applyOverlapHatch(m);
}

function pinGlow(p) {
  pinnedName = p.name;
  clearTimeout(pinTimer);
  pinTimer = setTimeout(() => {
    pinnedName = null;
    shownMaps().forEach(updateGlow);
  }, GLOW_PIN_MS);
  shownMaps().forEach(updateGlow);
}

function clearPinnedGlow() {
  pinnedName = null;
  clearTimeout(pinTimer);
  pinTimer = null;
  shownMaps().forEach(m => {
    hovered.delete(m);
    updateGlow(m);
  });
}

// ============================ ĐỒ ÁN ĐANG MỞ: VIỀN ĐẬM + PHỦ TỐI NGOÀI RANH ============================

// Pane trên điểm công trình (markerPane 600) để phủ tối cả icon ngoài ranh, dưới tooltip (650) / popup (700); không bắt chuột
const FOCUS_PANE = 'projectFocusPane';
const FOCUS_Z = 620;
const FOCUS_MASK = { stroke: false, fill: true, fillColor: '#020617', fillOpacity: 0.275, interactive: false };
// Đồ án đang mở: quầng sáng mỏng (không nét đen ngoài + trắng trong)
const FOCUS_LINES = [
  { color: '#ffffff', weight: 5, opacity: 0.22 },
  { color: '#ffffff', weight: 1.6, opacity: 0.9 }
];
const WORLD_RING = [[85, -180], [85, 180], [-85, 180], [-85, -180]];
const focusLayers = new Map();
const glowRenderers = new WeakMap();
const focusRenderers = new WeakMap();
let focusName = null;
// Ranh tĩnh (QHC đô thị) không nằm trong catalog: vẽ viền sáng theo hình này.
let focusGeomOverride = null;
// Phủ tối ngoài ranh khi không mở một đồ án nhập (ranh trung tâm QHC 1/10.000). Polygon hoặc MultiPolygon.
let outsideMask = null;

/** Gắn hoặc gỡ phủ tối ngoài ranh. Cùng độ đục với đồ án QHC đang mở. */
export function setOutsideMask(geom) {
  const next = geom || null;
  if (outsideMask === next) return;
  outsideMask = next;
  drawFocus();
}
// Tra cứu giao nhiều đồ án: lỗ phủ tối là hợp ranh các đồ án đúng cấp đang chọn.
let focusExtra = null;
// Cùng cấp với thẻ, xếp theo diện giao với vùng tra cứu. Thẻ hiện cả danh sách; lỗ phủ tối là hợp ranh.
let levelPeers = [];
let inspectHostM2 = 0;
// Đang mở đồ án từ tra cứu: shareOpenProject không xóa danh sách đồ án cùng cấp vừa ghi.
let holdPeers = false;
// Ảnh trạng thái trước lần tra cứu nhiều đồ án đầu tiên; đóng bảng thì trả lại. Một đồ án không ghi.
let inspectSnap = null;
let viewStash = null;
// Bảng dự án kêu gọi đầu tư đang mở: bỏ viền đồ án (hay thành khung chữ nhật) để còn thấy lô bên trong.
let quietOutline = false;

const INSPECT_BOXES = ['chk_urban', 'chk_qh756', 'chk_qhc25', 'chk_qhc10', 'chk_projects', 'chk_qhct', 'chk_projectInfra'];

function takeInspectSnap() {
  const boxes = {};
  INSPECT_BOXES.forEach(id => { boxes[id] = !!$(id)?.checked; });
  return {
    focused: state.focusedProject,
    name: focusName,
    lots: [...state.lotProjects],
    hidden: [...state.hiddenProjects],
    level: getLevel(),
    boxes
  };
}

/** Gọi trước setLevel: giữ ảnh màn hình, chỉ chốt khi vùng tra cứu giao từ 2 đồ án. */
export function stashInspectView() {
  if (inspectSnap) return;
  viewStash = takeInspectSnap();
}

function applyInspectBoxes(boxes) {
  Object.entries(boxes || {}).forEach(([id, on]) => {
    const el = $(id);
    if (!el || el.checked === on) return;
    el.checked = on;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** Đóng bảng thửa / vùng đo / dự án: trả lớp, lô và phủ tối về trước lần tra cứu nhiều đồ án. */
export function restoreInspectFocus() {
  viewStash = null;
  const snap = inspectSnap;
  if (!snap) return;
  inspectSnap = null;
  focusExtra = null;
  levelPeers = [];
  inspectHostM2 = 0;
  if (getLevel() !== snap.level) setLevel(snap.level, { keepView: true });
  state.focusedProject = snap.focused || null;
  focusName = snap.name || null;
  state.lotProjects.clear();
  snap.lots.forEach(n => state.lotProjects.add(n));
  const want = new Set(snap.hidden);
  let hiddenChanged = state.hiddenProjects.size !== want.size;
  if (!hiddenChanged) {
    for (const n of state.hiddenProjects) {
      if (!want.has(n)) { hiddenChanged = true; break; }
    }
  }
  state.hiddenProjects.clear();
  snap.hidden.forEach(n => state.hiddenProjects.add(n));
  if (hiddenChanged) saveHidden();
  applyInspectBoxes(snap.boxes);
  refreshAll();
  drawFocus();
  markPicked(snap.focused || null);
  if (snap.focused) document.dispatchEvent(new CustomEvent(PROJECT_INFO_EVENT, { detail: snap.focused }));
  else document.dispatchEvent(new Event(PROJECT_UNFOCUS_EVENT));
}

const outerRings = (geom) => (geom.type === 'Polygon' ? [geom.coordinates[0]]
  : geom.type === 'MultiPolygon' ? geom.coordinates.map(c => c[0]) : []);

function clearFocusOn(m) {
  const old = focusLayers.get(m);
  if (!old) return;
  old.clearLayers();
  m.removeLayer(old);
  focusLayers.delete(m);
}

export function setQuietProjectOutline(on) {
  on = !!on;
  if (quietOutline === on) return;
  quietOutline = on;
  redrawOutlines();
  drawFocus();
}

function drawFocus() {
  const extra = !quietOutline ? focusExtra : null;
  const p = !extra && !quietOutline && focusName ? projects.find(x => x.name === focusName) : null;
  const override = !extra && !quietOutline ? focusGeomOverride : null;
  const projectGeom = extra ? (extra.skipMask ? null : extra.geom) : (override || (p && outlineOf(p)));
  const maskGeom = projectGeom || (!extra && !quietOutline && !p ? outsideMask : null);
  const lines = extra ? extra.lines : (projectGeom ? [projectGeom] : (maskGeom ? [maskGeom] : []));
  shownMaps().forEach(m => {
    clearFocusOn(m);
    if (!maskGeom && !lines.length) return;
    if (!m.getPane(FOCUS_PANE)) {
      const pane = m.createPane(FOCUS_PANE);
      pane.style.zIndex = FOCUS_Z;
      pane.style.pointerEvents = 'none';
    }
    let renderer = focusRenderers.get(m);
    if (!renderer) {
      renderer = L.canvas({ pane: FOCUS_PANE, padding: 0.5 });
      focusRenderers.set(m, renderer);
    }
    const group = L.featureGroup();
    if (maskGeom) {
      const holes = outerRings(maskGeom).map(r => r.map(([lng, lat]) => [lat, lng]));
      if (holes.length) group.addLayer(L.polygon([WORLD_RING, ...holes], { ...FOCUS_MASK, pane: FOCUS_PANE, renderer }));
    }
    lines.forEach(g => {
      FOCUS_LINES.forEach(s => group.addLayer(L.geoJSON(g, {
        style: { ...s, fill: false, dashArray: null, lineJoin: 'round' }, interactive: false, pane: FOCUS_PANE, renderer
      })));
    });
    group.addTo(m);
    if (renderer._container) renderer._container.style.pointerEvents = 'none';
    focusLayers.set(m, group);
  });
  document.dispatchEvent(new Event('qh:project-focus-paint'));
}

/** Đang highlight ranh hoặc đang giữ đồ án trong danh sách. */
export function projectHighlightOn() {
  return !!(state.focusedProject || focusName || focusGeomOverride);
}

/**
 * Chọn đồ án theo ranh có sẵn (lớp tĩnh QHC đô thị). Không bật/tắt lớp quy hoạch.
 * brief false: người gọi đã mở thẻ (nút thông tin).
 */
export function focusBoundary(name, geom, { brief = true } = {}) {
  const n = String(name || '').trim();
  if (!n) return;
  focusExtra = null;
  levelPeers = [];
  inspectHostM2 = 0;
  focusGeomOverride = geom || null;
  focusName = n;
  state.focusedProject = n;
  clearPinnedGlow();
  drawFocus();
  markPicked(n);
  if (brief) document.dispatchEvent(new CustomEvent(PROJECT_INFO_EVENT, { detail: n }));
}

// Đồ án nhỏ nhất chứa điểm (đồ án lồng nhau thì sáng đồ án trong)
function projectAt(m, latlng) {
  let best = null;
  let bestSize = Infinity;
  const pt = [latlng.lng, latlng.lat];
  (labelLists.get(m) || []).forEach(p => {
    const geom = outlineOf(p);
    const b = geom && geomBounds(geom);
    if (!b || !b.isValid() || !b.contains(latlng)) return;
    const size = (b.getEast() - b.getWest()) * (b.getNorth() - b.getSouth());
    if (size >= bestSize) return;
    try {
      if (turf.booleanPointInPolygon(pt, turf.feature(geom))) { best = p; bestSize = size; }
    } catch (e) { /* ranh lỗi: bỏ qua */ }
  });
  return best ? best.name : null;
}

const QHPK_LINE_PX = 8;

function segDistPx(px, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 0) return Math.hypot(px.x - a.x, px.y - a.y);
  let t = ((px.x - a.x) * dx + (px.y - a.y) * dy) / len2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return Math.hypot(px.x - (a.x + t * dx), px.y - (a.y + t * dy));
}

function outlineRings(geom) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return geom.coordinates || [];
  if (geom.type === 'MultiPolygon') return (geom.coordinates || []).flat();
  return [];
}

function outlineDegDist(geom, lng, lat, cos) {
  const px = { x: lng * cos, y: lat };
  let best = Infinity;
  outlineRings(geom).forEach((ring) => {
    if (!ring || ring.length < 2) return;
    for (let i = 1; i < ring.length; i += 1) {
      const a = { x: ring[i - 1][0] * cos, y: ring[i - 1][1] };
      const b = { x: ring[i][0] * cos, y: ring[i][1] };
      const d = segDistPx(px, a, b);
      if (d < best) best = d;
    }
  });
  return best;
}

/** Điểm cách nét ranh QHPK không quá vài pixel → đồ án đó. Null nếu bấm trong lòng vùng. */
export function planningLineNear(m, latlng, geom) {
  if (!m || !latlng || !geom) return false;
  const tol = (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) ? 14 : QHPK_LINE_PX;
  let pxPerDeg = 1;
  try {
    const a = m.latLngToContainerPoint(latlng);
    const b = m.latLngToContainerPoint(L.latLng(latlng.lat, latlng.lng + 0.001));
    pxPerDeg = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y) / 0.001);
  } catch (e) { return false; }
  const tolDeg = tol / pxPerDeg;
  const cos = Math.cos((latlng.lat * Math.PI) / 180) || 1;
  return outlineDegDist(geom, latlng.lng, latlng.lat, cos) <= tolDeg;
}

function interiorQhpk(m, latlng) {
  if (!m || !latlng) return null;
  const x = latlng.lng;
  const y = latlng.lat;
  let best = null;
  let bestSize = Infinity;
  (labelLists.get(m) || []).forEach((p) => {
    if (!p || p.level !== 'QHPK') return;
    const box = p.bbox;
    if (box && (x < box[0] || x > box[2] || y < box[1] || y > box[3])) return;
    const geom = outlineOf(p);
    if (!geom || !pointInGeom(x, y, geom)) return;
    const size = box ? Math.max(0, box[2] - box[0]) * Math.max(0, box[3] - box[1]) : Infinity;
    if (size < bestSize) { best = p; bestSize = size; }
  });
  return best;
}

function qhpkBoundaryAt(m, latlng) {
  if (!m || !latlng || !qhpkTilesOn()) return null;
  const level = levelKeyOf(sideOf(m)) || levelKeyOf(getLevel());
  const want = level === 'QHPK' ? 'QHPK' : (level === 'QHC' && qhcTilesOn() ? 'QHC' : '');
  if (!want) return null;
  const tol = (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) ? 14 : QHPK_LINE_PX;
  let pxPerDeg = 1;
  try {
    const a = m.latLngToContainerPoint(latlng);
    const b = m.latLngToContainerPoint(L.latLng(latlng.lat, latlng.lng + 0.001));
    pxPerDeg = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y) / 0.001);
  } catch (e) { return null; }
  const tolDeg = tol / pxPerDeg;
  const cos = Math.cos((latlng.lat * Math.PI) / 180) || 1;
  const pad = tolDeg / cos + 1e-5;
  let best = null;
  let bestD = tolDeg;
  let bestSize = Infinity;
  (labelLists.get(m) || []).forEach((p) => {
    if (!p || p.level !== want) return;
    const box = p.bbox;
    if (box && (latlng.lng < box[0] - pad || latlng.lng > box[2] + pad || latlng.lat < box[1] - pad || latlng.lat > box[3] + pad)) return;
    const d = outlineDegDist(shownOutline(p), latlng.lng, latlng.lat, cos);
    if (d > tolDeg) return;
    const size = box ? Math.max(0, box[2] - box[0]) * Math.max(0, box[3] - box[1]) : Infinity;
    if (!best || d < bestD - tolDeg * 0.05 || (Math.abs(d - bestD) <= tolDeg * 0.05 && size < bestSize)) {
      best = p;
      bestD = d;
      bestSize = size;
    }
  });
  if (!best) {
    setHover(m, null);
    overlapLine.delete(m);
    return null;
  }
  setHover(m, best.name);
  if (best.level === 'QHPK') overlapLine.set(m, best);
  else overlapLine.delete(m);
  return { name: best.name, label: escapeHtml(outlineLabelOf(best)), project: best };
}

function qhpkBoundaryOpen(hit) {
  const p = hit && hit.project;
  if (!p) return;
  if (coarsePointer() && p.level === 'QHPK') {
    if (hit.latlng) overlapPointer = hit.latlng;
    toggleOverlapPin(p);
    const host = viewHost();
    if (host && overlapPointer) syncOverlapTip(host, overlapPointer);
  }
  openOutlineProject(p, viewHost());
  revealInList(p);
}

function overlapTipCtx(m) {
  const levelId = sideOf(m) || getLevel();
  const levelKey = levelKeyOf(levelId);
  return {
    levelId,
    levelKey,
    scope: levelKey,
    qhpkLayerOn: !!(qhpkTilesOn() && levelKey === 'QHPK')
  };
}

function clearQhpkOverlapUi(m) {
  if (!coarsePointer()) setOverlapHover(null);
  overlapPointer = null;
  overlapLine.delete(m);
  hatchLayers.get(m)?.setRows([]);
  if (overlapTipMap === m) clearOverlapTip();
}

// Từ ngưỡng lô ranh tổng không bắt chuột (lô nằm trên) → dò điểm theo mousemove, gộp 1 lần / khung hình
function hookHover(m) {
  let raf = 0;
  let last = null;
  m.on('mousemove', (e) => {
    last = e.latlng;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!last) return;
      // QHPK + PMTiles: quầng ranh chỉ khi rê đúng nét (qhpkBoundaryAt), không tô cả vùng.
      const lineLevel = levelKeyOf(sideOf(m)) || levelKeyOf(getLevel());
      if (!(qhpkTilesOn() && (lineLevel === 'QHPK' || lineLevel === 'QHC'))) {
        if (m.getZoom() >= PARCEL_MIN_ZOOM) setHover(m, projectAt(m, last));
      }
      // Tooltip / hatch chồng lấn QHPK chỉ khi đang cấp QHPK — không để sót khi sang QHC.
      if (qhpkOverlapTipAllowed(overlapTipCtx(m))) {
        const line = overlapLine.get(m) || null;
        const proj = line || interiorQhpk(m, last);
        overlapPointer = last;
        setOverlapHover(proj);
        syncOverlapTip(m, last);
      } else {
        clearQhpkOverlapUi(m);
      }
    });
  });
  m.getContainer().addEventListener('mouseleave', () => {
    setHover(m, null);
    overlapLine.delete(m);
    if (!coarsePointer()) {
      overlapPointer = null;
      setOverlapHover(null);
    }
    if (overlapTipMap === m) clearOverlapTip();
  });
}

// Đang chọn phường: ranh đồ án vắt sang phường bên cạnh chỉ vẽ phần trong phường (cắt 1 lần, nhớ theo hình ranh)
const wardClipMemo = new WeakMap();
function outlineInWard(geom, wardName) {
  let byWard = wardClipMemo.get(geom);
  if (!byWard) { byWard = new Map(); wardClipMemo.set(geom, byWard); }
  if (byWard.has(wardName)) return byWard.get(wardName);
  const ward = state.wardLabelsList.find(w => w.name === wardName);
  let out = geom;
  try {
    const hit = ward && ward.geometry && turf.intersect(turf.feature(geom), turf.feature(ward.geometry));
    if (hit) out = hit.geometry;
  } catch (e) { /* ranh lỗi hoặc ranh phường dạng GeometryCollection: giữ nguyên */ }
  byWard.set(wardName, out);
  return out;
}

function shownOutline(p) {
  const full = outlineOf(p);
  // QHC 1/10.000: giữ nguyên ranh, không cắt theo phường đang chọn
  if (full && p.level === 'QHC' && !isLevelPair() && getLevel() === 'qhc10') return full;
  const ward = full && wardScopeName();
  return ward && p.name !== state.focusedProject ? outlineInWard(full, ward) : full;
}

// Sọc 45° vẽ trên canvas theo pixel màn hình. Pattern SVG bị kéo theo hệ tọa độ lớp nên không còn sọc đều.
// Chỉ sọc của đồ án đang rê ranh hoặc đồ án đang chọn; không tô mọi giao trong khung nhìn.
const OVERLAP_PANE = 'qhpkOverlapPane';
const HATCH_STEP = 8;
const hatchLayers = new Map();
let overlapTip = null;
let overlapTipMap = null;

const HatchCanvas = L.Layer.extend({
  initialize() { this._rows = []; },
  setRows(rows) {
    this._rows = rows || [];
    this._paint();
  },
  _ensurePattern(ctx) {
    if (this._pattern) return this._pattern;
    const tile = document.createElement('canvas');
    tile.width = HATCH_STEP;
    tile.height = HATCH_STEP;
    const tc = tile.getContext('2d');
    tc.strokeStyle = '#ef4444';
    tc.lineWidth = 1.75;
    tc.lineCap = 'square';
    tc.beginPath();
    tc.moveTo(0, HATCH_STEP);
    tc.lineTo(HATCH_STEP, 0);
    tc.moveTo(-HATCH_STEP, HATCH_STEP);
    tc.lineTo(HATCH_STEP, -HATCH_STEP);
    tc.moveTo(0, HATCH_STEP * 2);
    tc.lineTo(HATCH_STEP * 2, 0);
    tc.stroke();
    this._pattern = ctx.createPattern(tile, 'repeat');
    return this._pattern;
  },
  onAdd(map) {
    if (!map.getPane(OVERLAP_PANE)) {
      const pane = map.createPane(OVERLAP_PANE);
      pane.style.zIndex = '441';
      pane.style.pointerEvents = 'none';
    }
    this._canvas = document.createElement('canvas');
    this._canvas.className = 'qhpk-hatch-canvas';
    this._canvas.style.pointerEvents = 'none';
    map.getPane(OVERLAP_PANE).appendChild(this._canvas);
    this._ctx = this._canvas.getContext('2d');
    map.on('move viewreset resize zoomend moveend', this._paint, this);
    this._paint();
  },
  onRemove(map) {
    map.off('move viewreset resize zoomend moveend', this._paint, this);
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
    this._canvas?.remove();
    this._canvas = null;
    this._ctx = null;
    this._pattern = null;
  },
  _paint() {
    if (!this._map || !this._canvas) return;
    if (!(this._rows || []).length) {
      if (this._blank) return;
      if (this._raf) cancelAnimationFrame(this._raf);
      this._raf = 0;
      const ctx = this._ctx;
      if (ctx) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this._canvas.width, this._canvas.height);
      }
      this._blank = true;
      return;
    }
    this._blank = false;
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      this._draw();
    });
  },
  _draw() {
    const map = this._map;
    const canvas = this._canvas;
    if (!map || !canvas) return;
    const rows = this._rows || [];
    if (!rows.length) {
      this._blank = true;
      return;
    }
    const size = map.getSize();
    const origin = map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(canvas, origin);
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(size.x));
    const h = Math.max(1, Math.round(size.y));
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    const ctx = this._ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const pat = this._ensurePattern(ctx);
    ctx.fillStyle = pat || 'rgba(239,68,68,0.22)';
    rows.forEach(row => {
      const polys = row.geom?.type === 'Polygon' ? [row.geom.coordinates]
        : row.geom?.type === 'MultiPolygon' ? row.geom.coordinates : [];
      if (!polys.length) return;
      ctx.beginPath();
      polys.forEach(poly => {
        poly.forEach(ring => {
          ring.forEach((coord, i) => {
            const p = map.latLngToLayerPoint([coord[1], coord[0]]);
            const px = p.x - origin.x;
            const py = p.y - origin.y;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.closePath();
        });
      });
      ctx.fill('evenodd');
    });
  }
});

function clearOverlapTip() {
  if (overlapTipMap && overlapTip) {
    overlapTipMap.removeLayer(overlapTip);
  }
  overlapTip = null;
  overlapTipMap = null;
}

const overlapLine = new Map();
let overlapPointer = null;

function clearOverlaps(m) {
  hatchLayers.get(m)?.setRows([]);
  if (overlapTipMap === m) clearOverlapTip();
}

function applyOverlapHatch(m) {
  const shown = revealRows();
  if (!shown.length) {
    hatchLayers.get(m)?.setRows([]);
    return;
  }
  ensureHatch(m).setRows(shown);
}

function ensureHatch(m) {
  let hatch = hatchLayers.get(m);
  if (hatch) return hatch;
  hatch = new HatchCanvas();
  hatch.addTo(m);
  hatchLayers.set(m, hatch);
  return hatch;
}

function overlapTipHtml(text) {
  return String(text || '').split('\n').filter(Boolean)
    .map((line) => `<span class="ov-tip-line">${escapeHtml(line)}</span>`)
    .join('');
}

function overlapTipDirection(m, latlng) {
  const size = m.getSize();
  const pt = m.latLngToContainerPoint(latlng);
  const nearTop = pt.y < 96;
  const nearBottom = size.y - pt.y < 96;
  const nearLeft = pt.x < 220;
  const nearRight = size.x - pt.x < 220;
  if (nearLeft && !nearRight) return 'right';
  if (nearRight && !nearLeft) return 'left';
  if (nearTop && !nearBottom) return 'bottom';
  return 'top';
}

function clampOverlapTip(m, tip) {
  const el = tip && tip.getElement && tip.getElement();
  if (!el) return;
  const pad = 8;
  const mapRect = m.getContainer().getBoundingClientRect();
  const box = el.getBoundingClientRect();
  let dx = 0;
  let dy = 0;
  if (box.left < mapRect.left + pad) dx = mapRect.left + pad - box.left;
  else if (box.right > mapRect.right - pad) dx = mapRect.right - pad - box.right;
  if (box.top < mapRect.top + pad) dy = mapRect.top + pad - box.top;
  else if (box.bottom > mapRect.bottom - pad) dy = mapRect.bottom - pad - box.bottom;
  if (!dx && !dy) return;
  const pos = L.DomUtil.getPosition(el);
  L.DomUtil.setPosition(el, pos.add(L.point(dx, dy)));
}

function syncOverlapTip(m, latlng) {
  const ctx = overlapTipCtx(m);
  if (!qhpkOverlapTipAllowed(ctx)) {
    if (overlapTipMap === m) clearOverlapTip();
    return;
  }
  const text = latlng ? revealTip(latlng.lng, latlng.lat, ctx) : '';
  if (!text) {
    if (overlapTipMap === m) clearOverlapTip();
    return;
  }
  const html = overlapTipHtml(text);
  const direction = overlapTipDirection(m, latlng);
  if (!overlapTip || overlapTipMap !== m) {
    clearOverlapTip();
    overlapTip = L.tooltip({ className: 'qhpk-overlap-tip', opacity: 1, sticky: true, direction })
      .setLatLng(latlng)
      .setContent(html)
      .addTo(m);
    overlapTipMap = m;
    clampOverlapTip(m, overlapTip);
    return;
  }
  overlapTip.options.direction = direction;
  overlapTip.setLatLng(latlng);
  if (overlapTip.getContent() !== html) overlapTip.setContent(html);
  clampOverlapTip(m, overlapTip);
}

function paintQhpkOverlaps(m) {
  applyOverlapHatch(m);
}

function outlinePaneZ() {
  const level = getLevel();
  if (!isLevelPair() && qhpkTilesLazy() && (level === 'qhpk' || level === 'qhc10')) return OUTLINE_OVER_TILES_Z;
  return OUTLINE_Z;
}

function ensureOutlinePane(m) {
  const pane = m.getPane(OUTLINE_PANE) || m.createPane(OUTLINE_PANE);
  pane.style.zIndex = String(outlinePaneZ());
  return pane;
}

const outlineRenderers = new WeakMap();
const outlineShapeMaps = new Map();
const outlineDrawSig = new Map();
const OUTLINE_VIEW_PAD = 0.15;

function outlineRenderer(m) {
  ensureOutlinePane(m);
  let r = outlineRenderers.get(m);
  if (!r) {
    r = L.canvas({ pane: OUTLINE_PANE, padding: 0.5 });
    outlineRenderers.set(m, r);
  }
  return r;
}

/**
 * Tắt PE pane+canvas ranh khi đã mở lô (info hoặc phẳng). Giữ PE khi chỉ còn ranh.
 * Canvas con có thể pointer-events:auto dù pane none → tắt cả hai. Đồng thời ép pane lô nhận click.
 */
function syncOutlinePointer(m, lotsDrawn, liftLines) {
  const pane = ensureOutlinePane(m);
  pane.style.zIndex = liftLines ? '442' : String(OUTLINE_Z);
  const pe = lotsDrawn ? 'none' : '';
  pane.style.pointerEvents = pe;
  pane.classList.toggle('outline-lots-open', !!lotsDrawn);
  const canvas = outlineRenderers.get(m)?._container;
  if (canvas) canvas.style.pointerEvents = pe;
  if (lotsDrawn) ensureProjectLotPointer(m);
}

function lotsOpenOf(p) {
  if (p.level === 'QHPK') return schemeInteriorOn(p.name);
  if (p.level === 'QHCT') {
    return schemeDetailOpen(p.name, state.focusedProject, state.lotProjects, state.hiddenProjects);
  }
  if (p.level === 'QHC') {
    if (state.hiddenProjects.has(p.name)) return false;
    return p.name === state.focusedProject || state.lotProjects.has(p.name);
  }
  return false;
}

/** Giữ đồ án đang mở / focus / hover dù ngoài khung; còn lại chỉ ranh giao viewport. */
function cullOutlinesForView(list, m) {
  if (!m || !list.length) return list;
  let bounds;
  try { bounds = m.getBounds().pad(OUTLINE_VIEW_PAD); } catch (e) { return list; }
  if (!bounds || !bounds.isValid?.()) return list;
  return list.filter(p => {
    if (p.name === state.focusedProject) return true;
    if (state.lotProjects.has(p.name)) return true;
    if (hovered.get(m) === p.name) return true;
    return projectInView(p, bounds);
  });
}

function outlineEntrySig(p, open) {
  const geom = shownOutline(p);
  return [
    p.name,
    open ? 1 : 0,
    p.color || '',
    quietOutline ? 1 : 0,
    p.level || '',
    p.source || '',
    p.area ? 1 : 0,
    geom ? 1 : 0
  ].join(':');
}

function outlineStyleOf(p, open) {
  const base = !p.area ? OUTLINE_HULL : p.source === 'gis' ? OUTLINE_GIS : OUTLINE_STYLE;
  const fillOp = open ? 0 : (OUTLINE_FILL[p.level] ?? 0.14);
  const style = {
    ...base,
    ...(p.level === 'QHC' ? OUTLINE_QHC : p.level === 'QHPK' ? OUTLINE_QHPK : null),
    color: p.color,
    fillColor: p.color,
    fillOpacity: fillOp
  };
  if (p.level === 'QHPK' || (p.level === 'QHC' && qhcTilesOn())) {
    style.color = OUTLINE_QHPK.color;
    style.weight = OUTLINE_QHPK.weight;
    style.dashArray = OUTLINE_QHPK.dashArray;
    style.lineCap = OUTLINE_QHPK.lineCap;
    style.lineJoin = OUTLINE_QHPK.lineJoin;
  }
  if ((p.level === 'QHPK' || p.level === 'QHC') && qhpkTilesOn()) {
    style.fill = false;
    style.fillOpacity = 0;
  }
  return open && quietOutline ? { ...style, opacity: 0, fillOpacity: 0 } : style;
}

function clearOutlineShapes(m) {
  const old = outlineGroups.get(m);
  if (old) {
    old.clearLayers();
    m.removeLayer(old);
    outlineGroups.delete(m);
  }
  outlineShapeMaps.delete(m);
  outlineDrawSig.delete(m);
}

function drawOutlinesOn(m, rawList, below) {
  performance.mark?.('qhpk-outlines-start');
  const list = cullOutlinesForView(rawList || [], m);
  const lotsOpen = lotsOpenOf;
  // Info hoặc lô đã mở: tắt PE ranh (trySwitch / tryOpenFlatLotsAt qua map). Chỉ-ranh: giữ PE.
  // QHPK + PMTiles: nét nằm trên lô nhưng không bắt chuột — hit-test nét riêng, click lô đi thẳng.
  const liftLines = qhpkOutlinePass(list);
  const lotsDrawn = !!state.focusedProject || list.some(lotsOpen) || liftLines;
  // Tạo renderer sớm; sync lại cuối hàm sau khi Leaflet gắn _container canvas.
  outlineRenderer(m);
  syncOutlinePointer(m, lotsDrawn, liftLines);

  if (!zoomHooked.has(m)) {
    zoomHooked.add(m);
    // Nhãn xếp qua scheduleOutlineForView / scheduleLayoutLabels — không sync trên mỗi zoomend.
    hookHover(m);
  }
  labelLists.set(m, list);

  const sig = list.map(p => outlineEntrySig(p, lotsOpen(p))).join('|')
    + `|b${below ? 1 : 0}|q${quietOutline ? 1 : 0}|s${state.showProjects ? 1 : 0}`;
  if (outlineDrawSig.get(m) === sig && outlineGroups.has(m)) {
    // Pan/zoom không đổi tập ranh: chỉ xếp lại nhãn (debounce), không đụng GeoJSON / overlap.
    syncOutlinePointer(m, lotsDrawn, liftLines);
    scheduleLayoutLabels(m);
    performance.mark?.('qhpk-outlines-end');
    performance.measure?.('qhpk-outlines', 'qhpk-outlines-start', 'qhpk-outlines-end');
    return;
  }
  outlineDrawSig.set(m, sig);
  scheduleLayoutLabels(m);

  let group = outlineGroups.get(m);
  let byName = outlineShapeMaps.get(m);
  if (!group) {
    group = L.featureGroup();
    group.addTo(m);
    outlineGroups.set(m, group);
  }
  if (!byName) {
    byName = new Map();
    outlineShapeMaps.set(m, byName);
  }

  const want = new Set();
  const backShapes = [];
  // Đồ án lớn vẽ trước (nằm dưới): đồ án nhỏ lồng trong QHPK phường nằm trên nên rê / bấm được
  list.slice().sort((a, b) => byProjectAreaDesc(a.name, b.name)).forEach(p => {
    const geom = shownOutline(p);
    if (!geom) return;
    want.add(p.name);
    const open = lotsOpen(p);
    const entrySig = outlineEntrySig(p, open);
    const prev = byName.get(p.name);
    if (prev && prev.sig === entrySig && prev.geom === geom) {
      if (prev.back) backShapes.push(prev.shape);
      return;
    }
    if (prev) {
      group.removeLayer(prev.shape);
      byName.delete(p.name);
    }
    const made = makeOutlineShape(m, p, geom, open, below);
    byName.set(p.name, { shape: made.shape, sig: entrySig, geom, back: made.back, open: made.open });
    group.addLayer(made.shape);
    if (made.back) backShapes.push(made.shape);
  });

  [...byName.keys()].forEach(name => {
    if (want.has(name)) return;
    const prev = byName.get(name);
    if (prev) group.removeLayer(prev.shape);
    byName.delete(name);
  });

  // Ranh đang mở lô không bắt chuột và nằm dưới lô để không che ký hiệu TT16.
  // Đưa xuống từ nhỏ tới lớn để giữ thứ tự lớn dưới.
  backShapes.reverse().forEach(s => s.bringToBack());
  updateGlow(m);
  // Chỉ đăng ký geom + hatch theo focus (O(n)); không còn pairwise O(n²) mỗi lần vẽ.
  paintQhpkOverlaps(m, list);
  // Sau addLayer: canvas đã có _container — bắt buộc sync lại (lần đầu dễ sót).
  syncOutlinePointer(m, lotsDrawn, liftLines);
  performance.mark?.('qhpk-outlines-end');
  performance.measure?.('qhpk-outlines', 'qhpk-outlines-start', 'qhpk-outlines-end');
}

function qhpkOutlinePass(list) {
  return qhpkTilesOn() && (list || []).some(p => p && (p.level === 'QHPK' || p.level === 'QHC'));
}

function makeOutlineShape(m, p, geom, open, below) {
  const style = outlineStyleOf(p, open);
  const renderer = outlineRenderer(m);
  const paneOpt = { pane: OUTLINE_PANE, renderer };
  const focused = below && (!!focusedProjectName() || !!wardScopeName() || state.lotProjects.size > 0);
  // QHPK + PMTiles: polygon không bắt chuột (kể cả lòng vùng). Nét đứt chỉ để nhìn; click nét qua bindQhpkBoundary.
  if ((p.level === 'QHPK' || p.level === 'QHC') && qhpkTilesOn()) {
    const shape = L.geoJSON(geom, { style, interactive: false, ...paneOpt });
    return { shape, open, back: true };
  }
  // Đã mở lô / info (lớp QHPK tắt): không bắt chuột — click xuống lô hoặc map (trySwitch / tryOpenFlatLotsAt).
  if (open || (!state.showProjects && p.name === state.focusedProject)) {
    const shape = L.geoJSON(geom, { style, interactive: false, ...paneOpt });
    return { shape, open, back: true };
  }
  const shape = L.geoJSON(geom, { style, bubblingMouseEvents: false, ...paneOpt });
  shape.bindTooltip(escapeHtml(outlineLabelOf(p)), { sticky: true, direction: 'top', className: 'dot-tip' });
  shape.on('mouseover', () => setHover(m, p.name));
  shape.on('mouseout', () => setHover(m, null));
  shape.on('click', (e) => {
    if (passToolClick(m, e)) return;
    openOutlineProject(p, m);
    revealInList(p);
  });
  return { shape, open, back: open || focused };
}

// Chỉ-ranh: shape click vào info. Đã mở lô: PE ranh tắt → map tryOpenFlatLotsAt / trySwitch; lô z 440.
// So sánh cấp độ: mỗi bản đồ chỉ ranh đúng cấp được chọn ở droplist.
const LEVEL_KEY = { qhc10: 'QHC', qhpk: 'QHPK', qhct: 'QHCT' };
const levelKeyOf = (id) => LEVEL_KEY[id] || null;

function schemeRecords() {
  return projects.map(p => ({ name: p.name, level: p.level, boundary: !!outlineOf(p) }));
}

function layerOffNames() {
  return new Set(projects.filter(p => isLayerHidden(p.name, 'ranh-gioi')).map(p => p.name));
}

function schemesOnLevel(levelKey) {
  const names = new Set(enabledSchemes(schemeRecords(), levelKey, state.hiddenProjects, layerOffNames()).map(p => p.name));
  return projects.filter(p => names.has(p.name) && !isArchivedProject(p));
}

/** Tên đồ án cấp levelKey đang được vẽ ranh. Test hồi quy và droplist dùng cùng danh sách. */
export function visibleOutlineNames(levelKey) {
  return schemesOnLevel(levelKey).map(p => ({ name: p.name, full: p.full || p.name }));
}

/** Tên ranh đang có shape trên một bản đồ (kể cả khi tooltip đổi theo sổ tay hoặc tắt vì đang mở lô). */
export function drawnOutlineNames(m) {
  const byName = m ? outlineShapeMaps.get(m) : null;
  return byName ? [...byName.keys()] : [];
}

function qhcSelectMode() {
  return !isLevelPair() && getLevel() === 'qhc10';
}

// Ô tick của QHC / QHPK / QHCT = đang xem lô, không phải «ranh đang bật». Ranh bật khi tên không nằm trong hiddenProjects.
// Tra cứu nhiều đồ án QHC thì các đồ án cùng lỗ cũng bật.
function schemeRowOn(p) {
  if (p.level === 'QHC' && qhcSelectMode() && isMapLibreEngine() && p.slug) {
    const vis = mlSchemeVisible(p.slug);
    if (vis !== undefined) return vis !== false;
  }
  if (p.level === 'QHC' && qhcSelectMode() && qhcTilesLazy() && isQhcTileFile(p.name) && !wardScopeName()) {
    return schemeInteriorOn(p.name);
  }
  if (p.level === 'QHC' && qhcSelectMode()) {
    if (state.hiddenProjects.has(p.name)) return false;
    if (state.focusedProject === p.name) return true;
    if (state.lotProjects.size > 1 && state.lotProjects.has(p.name) && state.lotProjects.has(state.focusedProject)) {
      const focus = projects.find(x => x.name === state.focusedProject);
      if (focus?.level === 'QHC') return true;
    }
    return false;
  }
  if (p.level === 'QHPK' && !wardScopeName()) return schemeInteriorOn(p.name);
  if (p.level === 'QHPK' || p.level === 'QHCT') {
    return schemeDetailOpen(p.name, state.focusedProject, state.lotProjects, state.hiddenProjects);
  }
  return projectShown(p.name);
}

function outlinesFor(m) {
  const level = levelKeyOf(sideOf(m));
  if (!level) return [];
  return schemesOnLevel(level);
}

function outlineList() {
  const selected = levelKeyOf(getLevel());
  const boundary = qhpkBoundaryOnly();
  const below = !!map && (boundary || map.getZoom() < PARCEL_MIN_ZOOM || !state.showProjects);
  const ward = wardScopeName();
  const selectedNames = new Set(schemesOnLevel(selected).map(p => p.name));
  return projects.filter(p => {
    // Hết hiệu lực: chỉ vẽ ranh khi đang mở từ nhóm Lưu trữ.
    if (isArchivedProject(p) && p.name !== state.focusedProject) return false;
    if (isLayerHidden(p.name, 'ranh-gioi')) return false;
    if (selected && p.level === selected && selectedNames.has(p.name)) {
      // Cấp đang chọn: mọi đồ án enabledSchemes. QHC / QHCT không cắt theo phường.
      if (p.level === 'QHC' || p.level === 'QHCT') return true;
      if (ward && !p.wards.includes(ward) && p.name !== state.focusedProject) return false;
      return true;
    }
    if (state.hiddenProjects.has(p.name)) return false;
    if (ward && !p.wards.includes(ward) && p.name !== state.focusedProject) return false;
    if (boundary && p.level === 'QHPK') return !!outlineOf(p);
    return projectShown(p.name) && (below || p.area);
  });
}

function redrawOutlines() {
  if (isLevelPair()) {
    const below = !!map && map.getZoom() < PARCEL_MIN_ZOOM;
    if (map) drawOutlinesOn(map, outlinesFor(map), below);
    if (planMap) drawOutlinesOn(planMap, outlinesFor(planMap), below);
    return;
  }
  const boundary = qhpkBoundaryOnly();
  const below = !!map && (boundary || map.getZoom() < PARCEL_MIN_ZOOM || !state.showProjects);
  const list = outlineList();
  if (map) drawOutlinesOn(map, list, below);
  if (planMap && isCompareOn()) drawOutlinesOn(planMap, list, below);
}

function refreshAll() {
  redrawOutlines();
  refreshProjectLots();
  refreshAdjustLayer();
  renderList();
}

function rebuild() {
  projects = collectProjects();
  // MapLibre (schemeBridgeGl) tra slug của dòng theo data-project khi checkbox thiếu data-scheme-slug.
  if (typeof window !== 'undefined') window.__qhProjectRows = projects;
  applyDefaultHtOff();
  applyDefaultRanhOff();
  const names = new Set(projects.map(p => p.name));
  [...fallbackCache.keys()].forEach(k => { if (!names.has(k.split('|')[0])) fallbackCache.delete(k); });
  [...labelPoints.keys()].forEach(k => { if (!names.has(k)) labelPoints.delete(k); });
  // Danh mục vừa tải lại (nhập / xóa đồ án): đọc lại lớp của các đồ án đang mở
  layerInfo.clear();
  [...expanded].forEach(name => { if (!names.has(name)) expanded.delete(name); });
  shownMaps().forEach(m => {
    clearOverlaps(m);
    clearOutlineShapes(m);
  });
  redrawOutlines();
  renderList();
  projects.filter(p => expanded.has(p.name)).forEach(p => loadLayers(p));
}

function showProject(p) {
  if (!kindOn(p.name)) turnKindOn(p, enableMaster);
  state.hiddenProjects.delete(p.name);
  if (p.level !== 'QHC') state.lotProjects.add(p.name);
  ensureFullLots();
  saveHidden();
  refreshAll();
}

// QHC 1/10.000: chỉ đồ án đang mở giữ lô. Các đồ án QHC khác rời khỏi danh sách lô.
function soleQhcLots(name) {
  projects.forEach(p => { if (p.level === 'QHC' && p.name !== name) state.lotProjects.delete(p.name); });
  state.lotProjects.add(name);
  outsideMask = null;
}

function selectQhcScheme(p) {
  inspectSnap = null;
  viewStash = null;
  focusExtra = null;
  levelPeers = [];
  inspectHostM2 = 0;
  if (state.hiddenProjects.delete(p.name)) saveHidden();
  soleQhcLots(p.name);
  if (!kindOn(p.name)) turnKindOn(p, enableMaster);
  if (!state.showProjectInfra) ensureFullLots();
  state.focusedProject = p.name;
  focusName = p.name;
  refreshAll();
  drawFocus();
  pinGlow(p);
  markPicked(p.name);
  focusProjectLots(p.name);
  document.dispatchEvent(new CustomEvent(PROJECT_INFO_EVENT, { detail: p.name }));
}

function unselectQhcScheme(p) {
  state.lotProjects.delete(p.name);
  if (p.name === focusName || p.name === state.focusedProject) {
    document.dispatchEvent(new CustomEvent(PROJECT_VIEW_EXIT_EVENT, { detail: { hidden: true } }));
    return;
  }
  dropSchemeFromFocus(p.name);
  refreshAll();
  drawFocus();
}

// Bỏ một đồ án khỏi hợp ranh tra cứu nhiều đồ án; đồ án còn lại giữ lô
function dropSchemeFromFocus(name) {
  state.lotProjects.delete(name);
  const wasPeer = levelPeers.some(p => p.name === name);
  levelPeers = levelPeers.filter(p => p.name !== name);
  const still = state.focusedProject && state.focusedProject !== name;
  if (!focusExtra?.names?.includes(name)) {
    if (wasPeer && still) document.dispatchEvent(new CustomEvent(PROJECT_INFO_EVENT, { detail: state.focusedProject }));
    return;
  }
  const rest = focusExtra.names.filter(n => n !== name).map(n => projects.find(p => p.name === n)).filter(Boolean);
  if (rest.length >= 2) {
    focusExtra = focusCover(rest);
    if (focusExtra) focusExtra.names = rest.map(p => p.name);
  } else focusExtra = null;
  if (wasPeer && still) document.dispatchEvent(new CustomEvent(PROJECT_INFO_EVENT, { detail: state.focusedProject }));
}

// Tick danh sách (QHC 1/10.000 · QHPK · QHCT): chỉ mở lô phẳng cùng cấp — không mask, không brief, không focus.
function openSchemeDetail(p) {
  if (state.hiddenProjects.delete(p.name)) saveHidden();
  state.lotProjects.add(p.name);
  if (p.level === 'QHPK') {
    if (!state.showProjects) setMaster(true);
  } else if (!kindOn(p.name)) turnKindOn(p, () => setMaster(true));
  ensureFullLots();
  // Không đụng focusedProject / focusName — tránh xung đột canvas ranh với chế độ info.
  refreshAll();
  if (!state.focusedProject) {
    outsideMask = null;
    drawFocus();
  }
}

// Bỏ tick: tắt lô, giữ đường ranh. Không ghi qh_hidden_projects.
function closeSchemeDetail(p) {
  const focused = p.name === focusName || p.name === state.focusedProject;
  state.lotProjects.delete(p.name);
  dropSchemeFromFocus(p.name);
  if (focused) exitProjectInfo();
  refreshAll();
  if (!state.focusedProject) drawFocus();
}

// ============================ XÓA ĐỒ ÁN ============================

async function deleteProject(p) {
  if (!isAdmin() || busy) return;
  const typed = prompt(`XÓA TOÀN BỘ ĐỒ ÁN «${p.name}»:\n`
    + `• ${p.infra.size} công trình hạ tầng có Ten_QH = đồ án: dòng do đồ án tạo bị xóa; dòng có sẵn trên Sheet mà đồ án đã ghi đè`
    + ' được khôi phục giá trị cũ (nếu có sao lưu — đồ án nhập trước khi có sao lưu thì vẫn bị xóa)\n'
    + `• ${p.lands.size} lô đất của đồ án (file trên bucket${p.legacy ? ' / tab DXF cũ' : ''})\n`
    + '• ranh lô trên CAD_Polygon, dòng danh mục DS_DoAn và file projects của đồ án\n\n'
    + 'Không hoàn tác được. Gõ đúng tên đồ án để xác nhận:');
  if (typed === null) return;
  if (typed.trim() !== p.name) { alert('Tên đồ án không khớp, chưa xóa.'); return; }
  busy = p.name;
  renderList();
  try {
    markDataWritten();
    const res = await fetch(geeApi('action=deleteProject'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.authToken}` },
      body: JSON.stringify({ project: p.name })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) signOutAdmin();
    if (!res.ok || !data.success) throw new Error(data.message || `Lỗi máy chủ (${res.status})`);
    state.hiddenProjects.delete(p.name);
    saveHidden();
    const restoredText = data.restored ? `, khôi phục ${data.restored} dòng có sẵn về giá trị trước khi nhập` : '';
    alert(`Đã xóa đồ án «${p.name}»: ${data.infra} dòng hạ tầng${restoredText}, ${data.lands} lô đất, ${data.polygons} ranh CAD_Polygon.`);
    busy = null;
    if (onDeleted) await onDeleted();
  } catch (err) {
    alert(`Không xóa được đồ án: ${err.message}`);
  } finally {
    busy = null;
    renderList();
  }
}

// ============================ ĐỔI TÊN ĐỒ ÁN ============================

async function renameProject(p) {
  if (!isAdmin() || busy) return;
  if (p.legacy) { alert('Đồ án còn ở file cũ (cad_parcels.json): bấm «Chuyển đồ án cũ lên bucket» trước khi đổi tên.'); return; }
  const typed = prompt(`Đổi tên khóa đồ án «${p.name}» thành:\nTên đầy đủ: ${p.full || p.name}\nTên rút gọn: ${p.short || p.name}\n(Không bắt đầu bằng HT- / QH-, tối đa 120 ký tự. Hai tên hiển thị cập nhật theo tên khóa mới.)`, p.name);
  if (typed === null) return;
  const newName = typed.replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!newName || newName === p.name) return;
  if (/^(HT|QH)[-_\s]/i.test(newName)) { alert('Tên đồ án không bắt đầu bằng HT- / QH- (tiền tố này dành cho tên file).'); return; }
  if (projects.some(x => x !== p && x.name === newName)) { alert(`Đã có đồ án «${newName}», chọn tên khác.`); return; }
  busy = p.name;
  renderList();
  try {
    markDataWritten();
    const res = await fetch(geeApi('action=renameProject'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.authToken}` },
      body: JSON.stringify({ project: p.name, newName })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) signOutAdmin();
    if (!res.ok || !data.success) throw new Error(data.message || `Lỗi máy chủ (${res.status})`);
    if (state.hiddenProjects.delete(p.name)) state.hiddenProjects.add(newName);
    saveHidden();
    const prefix = `${p.name}|`;
    [...state.hiddenProjectLayers].filter(k => k.startsWith(prefix)).forEach(k => {
      state.hiddenProjectLayers.delete(k);
      state.hiddenProjectLayers.add(`${newName}|${k.slice(prefix.length)}`);
    });
    saveHiddenLayers();
    expanded.delete(p.name);
    busy = null;
    showToast(`Đã đổi tên «${p.name}» → «${newName}» (${data.infra} công trình, ${data.lands} lô tab DXF cũ trên Sheet).`, 'success');
    if (onDeleted) await onDeleted();
  } catch (err) {
    alert(`Không đổi được tên đồ án: ${err.message}\nBấm đổi tên lại với cùng tên mới để ghi tiếp phần còn lại.`);
  } finally {
    busy = null;
    renderList();
  }
}

async function migrateLegacy() {
  if (!isAdmin() || busy) return;
  const n = projects.filter(p => p.legacy).length;
  if (!n) return;
  if (!confirm(`Chuyển ${n} đồ án còn trong cad_parcels.json sang file riêng trên bucket?\n\nNên bật Object versioning của bucket trước. Trong lúc chuyển, bản đồ vẫn đọc dữ liệu cũ.`)) return;
  busy = '__migrate__';
  renderList();
  try {
    let cursor = 0;
    let total = 1;
    let last = {};
    while (cursor < total) {
      const prev = cursor;
      const res = await fetch(geeApi('action=migrateProjects'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.authToken}` },
        body: JSON.stringify({ cursor })
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) signOutAdmin();
      if (!res.ok || !data.success) throw new Error(data.message || `Lỗi máy chủ (${res.status})`);
      cursor = Number(data.cursor) || 0;
      total = Number(data.total) || 0;
      last = data;
      if (data.done) break;
      if (cursor <= prev) throw new Error('Máy chủ không chuyển tiếp được');
    }
    alert(`Đã chuyển ${last.projects != null ? last.projects : n} đồ án lên bucket${last.wardParcels != null ? `. Ranh lô theo phường còn ${last.wardParcels}` : ''}.`);
    await loadCadParcels();
    rebuild();
  } catch (err) {
    alert(`Chưa chuyển xong: ${err.message}. Bấm lại để chuyển tiếp.`);
  } finally {
    busy = null;
    renderList();
  }
}

// ============================ QUYẾT ĐỊNH PHÊ DUYỆT ============================

function applyDecision(name, decision) {
  const entry = state.projectCatalog.find(x => x && x.tenQH === name);
  if (entry) {
    if (decision) entry.decision = decision;
    else delete entry.decision;
  }
  rebuild();
  return projects.find(p => p.name === name) || null;
}

function sheetNote(data) {
  if (data.sheet) return '';
  return `\n\nQuyết định đã lưu trên ứng dụng. Cột đường dẫn quyết định trên bảng danh sách đồ án chưa ghi được. ${data.sheetMessage || 'Vui lòng liên hệ quản trị hệ thống.'}`;
}

function applyProposal(name, proposal) {
  const entry = state.projectCatalog.find(x => x && x.tenQH === name);
  if (entry) {
    if (proposal) entry.proposal = proposal;
    else delete entry.proposal;
  }
  rebuild();
}

function proposalTarget(p) {
  const base = decisionTarget(p);
  return {
    ...base,
    proposal: p.proposal || null,
    onProposed: (proposal) => { applyProposal(p.name, proposal); },
    onResolved: (decision, data) => {
      applyProposal(p.name, null);
      if (!decision) return null;
      let next = applyDecision(p.name, decision);
      if (data && Array.isArray(data.docs)) next = applyDocs(p.name, data.docs) || next;
      if (data && !data.sheet) alert(`Đã ghi PDF lên bucket.${sheetNote(data)}`);
      return next ? decisionTarget(next) : null;
    }
  };
}

function applyDocs(name, docs) {
  const entry = state.projectCatalog.find(x => x && x.tenQH === name);
  if (entry) entry.docs = Array.isArray(docs) ? docs : [];
  rebuild();
  return projects.find(p => p.name === name) || null;
}

function docTarget(p, doc, role) {
  const meta = DOC_ROLE[role] || DOC_ROLE[doc && doc.role] || { label: 'Văn bản' };
  const id = doc && doc.id ? doc.id : '';
  return {
    key: `doc:${p.name}:${id || 'new'}:${role || (doc && doc.role) || ''}`,
    title: p.name,
    noun: meta.label,
    decision: doc || null,
    slug: p.slug,
    body: { tenQH: p.name, docRole: role || (doc && doc.role) || '', docId: id },
    isBusy: () => !!busy,
    setBusy: (on) => { busy = on ? p.name : null; renderList(); },
    onSaved: (saved, data) => {
      if (!data || !Array.isArray(data.docs)) return null;
      const next = applyDocs(p.name, data.docs);
      if (!saved || !next) return null;
      const fresh = (next.docs || []).find(d => d.id === saved.id);
      return fresh ? docTarget(next, fresh, fresh.role) : null;
    }
  };
}

function decisionTarget(p) {
  return {
    key: `project:${p.name}`,
    title: p.name,
    noun: 'đồ án',
    decision: p.decision || null,
    slug: p.slug,
    body: { tenQH: p.name },
    isBusy: () => !!busy,
    setBusy: (on) => { busy = on ? p.name : null; renderList(); },
    onSaved: (decision, data) => {
      const next = applyDecision(p.name, decision);
      if (decision && data && !data.sheet) alert(`${decision.kind === 'link' ? 'Đã gán link.' : 'Đã ghi PDF lên bucket.'}${sheetNote(data)}`);
      return decision && next ? decisionTarget(next) : null;
    }
  };
}

function openDossierPick(p, pick) {
  if (!p || !String(p.name || '').trim()) {
    showToast('Thiếu tên đồ án để gắn hồ sơ.', 'error');
    return;
  }
  if (pick === 'phe-duyet') {
    if (p.decision) openOrAssign(decisionTarget(p));
    else openAssign(decisionTarget(p));
    return;
  }
  if (pick !== 'quy-dinh' && pick !== 'thuyet-minh') return;
  const doc = latestDocOf(p.docs, pick);
  if (doc) openOrAssign(docTarget(p, doc, pick));
  else openAssign(docTarget(p, null, pick));
}

/**
 * Bảng danh mục: phóng ranh rồi mở hồ sơ PDF (QĐ / TM / QL).
 * role: phe-duyet | thuyet-minh | quy-dinh
 */
export function openProjectDocByName(name, role) {
  const wanted = String(name || '').trim();
  const pick = String(role || '').trim();
  if (!wanted || !pick) return false;
  // Lớp tĩnh (QHC 2045 dùng chung 1/25.000 và 1/10.000; Phân loại đô thị QĐ 614/756).
  const layerId = layerIdOfName(wanted);
  if (layerId) {
    openLayerPick(layerId, pick);
    return true;
  }
  if (!projects.length && state.projectCatalog?.length) projects = collectProjects();
  const p = projects.find(x => x.name === wanted || x.slug === wanted || x.short === wanted);
  if (!p) return false;
  zoomToProjectBoundary(wanted);
  openDossierPick(p, pick);
  return true;
}

// ============================ KHỞI TẠO ============================

/** opts.onDeleted: gọi sau khi xóa đồ án để tải lại dữ liệu bản đồ */
/** Đồng bộ ô tìm đồ án ẩn với ô tìm trục (chỉ sau Enter). */
export function applyProjectListQuery(text) {
  query = String(text || '');
  const el = $('projectSearch');
  if (el) {
    if (el.value !== query) el.value = query;
    setCommittedSearch(el, query);
  }
  renderList();
}

export function initProjectLayer(opts = {}) {
  bindQhpkBoundary({ at: qhpkBoundaryAt, open: qhpkBoundaryOpen });
  // Khôi phục lớp phân lô đã bật (shownProjectNets) sau khi tải localStorage.
  queueMicrotask(() => { try { syncPhanLoLayers(); } catch (err) { console.warn('[phanlo]', err); } });
  onOverlapReveal(() => {
    shownMaps().forEach((m) => {
      if (!qhpkOverlapTipAllowed(overlapTipCtx(m))) {
        clearQhpkOverlapUi(m);
        return;
      }
      applyOverlapHatch(m);
      if (overlapPointer) syncOverlapTip(m, overlapPointer);
    });
  });
  onDeleted = opts.onDeleted || null;
  loadHidden();
  document.addEventListener(SOTAY_DISPLAY_EVENT, () => {
    refreshProjectLabels();
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.dossier-menu-wrap')) closeAllDossierMenus();
  });
  // Droplist nhóm a/b trong cây bản đồ (QHC tĩnh + đồ án nhập).
  document.getElementById('layerPaneQuyHoach')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-map-group-toggle]');
    if (!btn) return;
    const group = btn.closest('.project-map-group');
    const body = group?.querySelector('.project-map-group-body');
    const chev = btn.querySelector('.project-expand');
    if (!group || !body) return;
    const open = group.classList.contains('is-collapsed');
    group.classList.toggle('is-collapsed', !open);
    body.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    const title = group.querySelector('.project-map-group-title')?.textContent || 'nhóm';
    btn.title = open ? `Ẩn ${title}` : `Hiện ${title}`;
    chev?.classList.toggle('open', open);
  });
  const master = $('chk_projects');
  if (master) {
    state.showProjects = master.checked;
    master.addEventListener('change', () => {
      state.showProjects = master.checked;
      refreshAll();
    });
  }
  const infraChk = $('chk_projectInfra');
  if (infraChk) {
    state.showProjectInfra = infraChk.checked;
    infraChk.addEventListener('change', () => setProjectInfraVisible(infraChk.checked));
  }
  // Ô lớp QHC 1/10.000 / QHCT 1/500 quyết định đồ án cấp đó có hiện: vẽ lại 1 lần sau loạt đổi ô (đổi lớp droplist)
  let redrawQueued = false;
  document.addEventListener('change', (e) => {
    const id = e.target?.id;
    if (Object.values(LEVEL_EXTRA_CHK).includes(id)) { paintEyes(); return; }
    if (!Object.values(LEVEL_CHK).includes(id)) return;
    paintEyes();
    if (id === LEVEL_CHK.QHC25 || redrawQueued) return;
    redrawQueued = true;
    requestAnimationFrame(() => { redrawQueued = false; refreshAll(); });
  });
  onSplitPair(() => refreshAll());
  bindCommitSearch($('projectSearch'), (v) => {
    query = v;
    renderList();
  });
  // data-layer / data-layer-del = "<chỉ số đồ án>:<chỉ số lớp>"
  const layerOf = (ref) => {
    const [pi, li] = String(ref || '').split(':').map(Number);
    const p = projects[pi];
    const g = p && layerInfo.get(p.name)?.list?.[li];
    return g ? { p, g } : null;
  };
  // Cùng pane với #planBriefSlot để hồ sơ trong brief (?) vẫn bấm được (PDF, điều chỉnh…).
  $('axisQuyHoach')?.addEventListener('change', (e) => {
    const layerBox = e.target.closest('[data-layer]');
    if (layerBox) {
      const hit = layerOf(layerBox.dataset.layer);
      if (hit) setLayerOn(hit.p, hit.g, layerBox.checked);
      return;
    }
    const adjBox = e.target.closest('[data-adj-layer]');
    if (adjBox) {
      const p = projects[Number(adjBox.dataset.adjLayer)];
      if (p) setAdjustOn(p, adjBox.checked);
      return;
    }
    const box = e.target.closest('[data-project]');
    const p = box && projects[Number(box.dataset.project)];
    if (!p) return;
    if (box.checked) {
      // Tick = chế độ xem lô phẳng (mọi cấp QHC/QHPK/QHCT). Info chỉ qua tên / ranh.
      if (p.level === 'QHC' && qhcTilesLazy() && isQhcTileFile(p.name)) {
        setQhcTileLots(p.name, true);
        if (state.hiddenProjects.delete(p.name)) saveHidden();
        refreshAll();
        if (!state.focusedProject) {
          outsideMask = null;
          drawFocus();
        }
        return;
      }
      if (qhcSelectMode() && p.level === 'QHC') { openSchemeDetail(p); return; }
      if (p.level === 'QHPK' && qhpkTilesLazy() && isQhpkTileFile(p.name)) {
        setQhpkTileLots(p.name, true);
        if (state.hiddenProjects.delete(p.name)) saveHidden();
        if (!state.showProjects) setMaster(true);
        refreshAll();
        if (!state.focusedProject) {
          outsideMask = null;
          drawFocus();
        }
        return;
      }
      if (p.level === 'QHPK' || p.level === 'QHCT') { openSchemeDetail(p); return; }
      showProject(p);
      return;
    }
    // QHC 1/10.000, QHPK, QHCT: bỏ tick chỉ tắt lô. Đường ranh giữ nguyên, không ghi danh sách ẩn.
    if (p.level === 'QHC' && qhcTilesLazy() && isQhcTileFile(p.name)) {
      setQhcTileLots(p.name, false);
      closeSchemeDetail(p);
      return;
    }
    if (qhcSelectMode() && p.level === 'QHC') { closeSchemeDetail(p); return; }
    if (p.level === 'QHPK' && qhpkTilesLazy() && isQhpkTileFile(p.name)) {
      setQhpkTileLots(p.name, false);
      closeSchemeDetail(p);
      return;
    }
    if (p.level === 'QHPK' || p.level === 'QHCT') { closeSchemeDetail(p); return; }
    // Bỏ chọn: ẩn ranh, nhãn, lô đất và lô công trình của đúng đồ án. Đồ án kia trong tra cứu nhiều đồ án giữ nguyên.
    state.hiddenProjects.add(p.name);
    dropSchemeFromFocus(p.name);
    if (!qhpkBoundaryOnly() && !projects.some(x => !state.hiddenProjects.has(x.name))) setMaster(false);
    saveHidden();
    if (p.name === focusName || p.name === state.focusedProject) {
      document.dispatchEvent(new CustomEvent(PROJECT_VIEW_EXIT_EVENT, { detail: { hidden: p.name } }));
    }
    refreshAll();
  });
  const applyLotSearchBox = (box) => {
    const idx = box ? Number(box.dataset.lotSearch) : -1;
    const p = projects[idx];
    if (!p) return;
    lotQuery.set(p.name, box.value);
    const out = $('projectList').querySelector(`[data-lot-results="${idx}"]`);
    if (out) out.innerHTML = lotResultsHtml(p, idx);
  };
  $('axisQuyHoach')?.addEventListener('keydown', (e) => {
    const box = e.target.closest('[data-lot-search]');
    if (!box || e.key !== 'Enter') return;
    e.preventDefault();
    applyLotSearchBox(box);
  });
  $('axisQuyHoach')?.addEventListener('search', (e) => {
    const box = e.target.closest('[data-lot-search]');
    if (box) applyLotSearchBox(box);
  });
  $('axisQuyHoach')?.addEventListener('click', (e) => {
    if (e.target.closest('[data-migrate]')) { migrateLegacy(); return; }
    const group = e.target.closest('[data-group-toggle]');
    if (group) {
      const ward = group.dataset.groupToggle;
      if (ward === currentWard) return;
      if (openGroups.has(ward)) openGroups.delete(ward); else openGroups.add(ward);
      renderList();
      return;
    }
    // Chặn label bật/tắt checkbox: bấm tên là mở đồ án
    const focus = e.target.closest('[data-focus]');
    if (focus) {
      e.preventDefault();
      const p = projects[Number(focus.dataset.focus)];
      if (p) openProject(p);
      return;
    }
    const lotBtn = e.target.closest('[data-lot]');
    if (lotBtn) {
      const [pi, li] = lotBtn.dataset.lot.split(':').map(Number);
      const p = projects[pi];
      const hit = p && lotHits.get(p.name)?.[li];
      if (hit) openLot(p, hit.lot);
      return;
    }
    const dossierMenuBtn = e.target.closest('[data-dossier-menu]');
    if (dossierMenuBtn) {
      e.preventDefault();
      e.stopPropagation();
      toggleDossierMenu(dossierMenuBtn);
      return;
    }
    const dossierPick = e.target.closest('[data-dossier-pick]');
    if (dossierPick) {
      // Lớp tĩnh QHC 1/25.000 + 1/10.000 (data-dossier-layer-host): không có data-dossier-menu.
      const layerHost = dossierPick.closest('[data-dossier-layer-host]');
      if (layerHost) {
        e.preventDefault();
        e.stopPropagation();
        const wrap = dossierPick.closest('.dossier-menu-wrap');
        const layerBtn = wrap && wrap.querySelector('[data-dossier-layer]');
        const id = (layerBtn && layerBtn.dataset.dossierLayer) || layerHost.dataset.dossierLayerHost || '';
        closeAllDossierMenus();
        if (id) openLayerPick(id, dossierPick.dataset.dossierPick);
        return;
      }
      // Đồ án nhập mọi cấp (QHC / QHPK / QHCT): ưu tiên tenQH trên nút, idx chỉ là phụ.
      const wrap = dossierPick.closest('.dossier-menu-wrap');
      const btn = wrap && wrap.querySelector('[data-dossier-menu]');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      const tenQH = String(btn.dataset.dossierTenqh || '').trim();
      const p = (tenQH && projects.find(x => x.name === tenQH))
        || projects[Number(btn.dataset.dossierMenu)];
      closeAllDossierMenus();
      if (!p || !p.name) {
        showToast('Không xác định được đồ án để gắn hồ sơ.', 'error');
        return;
      }
      openDossierPick(p, dossierPick.dataset.dossierPick);
      return;
    }
    const docBtn = e.target.closest('[data-doc]');
    if (docBtn) {
      const [pi, di] = docBtn.dataset.doc.split(':').map(Number);
      const p = projects[pi];
      const doc = p && (p.docs || [])[di];
      if (p && doc) openDecision(docTarget(p, doc, doc.role));
      return;
    }
    const docAdd = e.target.closest('[data-doc-add]');
    if (docAdd) {
      const p = projects[Number(docAdd.dataset.docAdd)];
      if (!p || !isAdmin()) return;
      const role = $('projectList')?.querySelector(`[data-doc-role="${docAdd.dataset.docAdd}"]`)?.value || 'dinh-chinh';
      if (role === 'phe-duyet' && !p.decision) { openOrAssign(decisionTarget(p)); return; }
      openAssign(docTarget(p, null, role));
      return;
    }
    const kmlBoundary = e.target.closest('[data-kml-boundary]');
    if (kmlBoundary) {
      const p = projects[Number(kmlBoundary.dataset.kmlBoundary)];
      if (p) pickBoundaryKml(p);
      return;
    }
    const netAdd = e.target.closest('[data-net-add]');
    if (netAdd) {
      const hit = layerOf(netAdd.dataset.netAdd);
      if (hit) pickNetFile(hit.p, hit.g);
      return;
    }
    const propose = e.target.closest('[data-propose]');
    if (propose) {
      const p = projects[Number(propose.dataset.propose)];
      if (!p) return;
      if (isAdmin()) openProposalReview(proposalTarget(p));
      else openPropose(proposalTarget(p));
      return;
    }
    const expand = e.target.closest('[data-expand]');
    if (expand) { const p = projects[Number(expand.dataset.expand)]; if (p) toggleExpand(p); return; }
    const dossierDoc = e.target.closest('[data-dossier-doc]');
    if (dossierDoc) {
      const p = projects[Number(dossierDoc.dataset.dossierIdx)];
      const doc = p && latestDoc(p, dossierDoc.dataset.dossierDoc);
      if (p && doc) openDecision(docTarget(p, doc, doc.role));
      return;
    }
    // Phóng tới hồ sơ do adjustLayer.js xử lý (bắt ở document); ở đây chỉ bật lại đồ án / lớp đang ẩn để ranh hiện
    const adjGo = e.target.closest('[data-adj-project]');
    if (adjGo) {
      const p = projects[Number(adjGo.dataset.adjProject)];
      if (p && (isLayerHidden(p.name, ADJUST_LAYER_KEY) || !projectShown(p.name))) setAdjustOn(p, true);
      return;
    }
    const layerDel = e.target.closest('[data-layer-del]');
    if (layerDel) { const hit = layerOf(layerDel.dataset.layerDel); if (hit) deleteLayer(hit.p, hit.g); return; }
    const info = e.target.closest('[data-info]');
    if (info) { const p = projects[Number(info.dataset.info)]; if (p) openProject(p); return; }
    const ren = e.target.closest('[data-rename]');
    if (ren) { const p = projects[Number(ren.dataset.rename)]; if (p) renameProject(p); return; }
    const del = e.target.closest('[data-del]');
    if (del) { const p = projects[Number(del.dataset.del)]; if (p) deleteProject(p); }
  });
  document.addEventListener('cadparcels:loaded', rebuild);
  document.addEventListener(OPEN_PROJECT_EVENT, (e) => {
    const raw = e.detail;
    const name = typeof raw === 'string' ? raw : raw && raw.name;
    const keepView = !!(raw && typeof raw === 'object' && raw.keepView);
    const p = projects.find(x => x.name === name);
    if (!p) return;
    // keepView: mở info tại chỗ (không fitBounds lại cả ranh).
    if (keepView) shareOpenProject(p.name);
    else openProject(p);
    revealInList(p);
  });
  // Đang info: bấm điểm thuộc đồ án khác (kể cả đè lên lô đồ án đang xem) → switch, không sang phẳng.
  document.addEventListener(LOT_CLICK_EVENT, (e) => {
    if (qhpkLineMode()) return;
    if (!state.focusedProject || !e.detail?.latlng) return;
    if (trySwitchProjectAt(e.detail.latlng)) e.preventDefault();
  });
  // Bấm lô khi đang info → chế độ lô phẳng (giữ lotProjects, bỏ mask/brief).
  document.addEventListener(PROJECT_TO_LOTS_EVENT, (e) => {
    const name = String(e.detail || '').trim();
    if (!state.focusedProject) return;
    if (name) {
      // Lô thuộc đồ án khác: chuyển lotProjects sang đồ án đó trước khi thoát info.
      if (name !== state.focusedProject) {
        state.lotProjects.delete(state.focusedProject);
        state.lotProjects.add(name);
      } else if (!state.lotProjects.has(name)) {
        state.lotProjects.add(name);
      }
    }
    exitProjectInfo();
  });
  document.addEventListener('auth:change', renderList);
  document.addEventListener(ADJUST_CHANGE_EVENT, renderList);
  document.addEventListener(SOTAY_VALIDITY_EVENT, () => { refreshAll(); });
  document.addEventListener(LEVEL_EVENT, () => {
    focusLevelGroup();
    // Đổi sang QHC / cấp khác: gỡ tip + hatch + hover QHPK còn sót từ lần rê trước.
    if (levelKeyOf(getLevel()) !== 'QHPK') {
      shownMaps().forEach((m) => clearQhpkOverlapUi(m));
    }
  });
  let placeZoom = (() => {
    const host = viewHost();
    return host ? host.getZoom() >= PLACE_DETAIL_ZOOM : null;
  })();
  let openLotsTimer = 0;
  const onHostZoom = () => {
    const host = viewHost();
    if (!host) return;
    const below = host.getZoom() < PARCEL_MIN_ZOOM;
    const place = host.getZoom() >= PLACE_DETAIL_ZOOM;
    const crossedParcel = below !== belowZoom;
    const crossedPlace = place !== placeZoom;
    if (!crossedParcel && !crossedPlace) return;
    belowZoom = below;
    placeZoom = place;
    // Chỉ QHC 1/10.000: zoom lớn mở lô tại tâm. QHPK/QHCT giữ chỉ-ranh đến khi tick / bấm ranh·tên.
    if (place && crossedPlace && levelKeyOf(getLevel()) === 'QHC') {
      clearTimeout(openLotsTimer);
      openLotsTimer = setTimeout(() => {
        openLotsTimer = 0;
        openLotsAtView('QHC');
      }, 150);
    }
    // QHC / QHCT tắt lớp QHPK (showProjects = false) nhưng ranh cấp đang chọn vẫn phải vẽ lại khi qua ngưỡng lô
    redrawOutlines();
    if (state.showProjects) refreshProjectLots();
  };
  map?.on('zoomend', onHostZoom);
  planMap?.on('zoomend', onHostZoom);
  // MapLibre: map Leaflet = null nên zoomend ở trên không gắn — nghe zoomend của map GL (QHC 1/10.000 z ≥ 14 mở lô tại tâm).
  if (!map && isMapLibreEngine()) wireMapLibreHostZoom(onHostZoom);
  [map, planMap].filter(Boolean).forEach(m => {
    m.on('moveend zoomend', scheduleListForView);
    m.on('moveend zoomend', scheduleOutlineForView);
  });
  onCompareChange(redrawOutlines);
  onFacet((kind) => {
    if (kind === 'area') renderList();
    // schemes.json tải xong (hoặc đổi): gán lại cấp theo catalog, không chỉ theo tiền tố tenQH.
    if (kind === 'schemes' && state.projectCatalog?.length) rebuild();
  });
  belowZoom = (() => {
    const host = viewHost();
    return host ? host.getZoom() < PARCEL_MIN_ZOOM : null;
  })();
  rebuild();
}
