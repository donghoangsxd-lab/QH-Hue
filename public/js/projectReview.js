// Thẩm định đồ án (nút cam trên thanh công cụ trái): nộp hồ sơ QHC 1/10.000 hoặc QHPK 1/2.000 gồm dân số HT / QH,
// file HT-<mã>.dxf và QH-<mã>.dxf → bảng cân đối sử dụng đất theo mẫu TT16 (Mục 2 / Mục 4) → bảng QCVN 01:2026
// (quy mô, độ phủ trên đất ở) → chuyển phê duyệt vào hàng chờ → Admin phê duyệt thì ghi Sheet qua khung Nhập hàng loạt
// (Ten_QH = <mã>, khớp / gộp công trình đã có). Bản đồ đẩy lớp hiện trạng lên trước rồi lớp quy hoạch; chia đôi màn hình
// thì hiện trạng bên trái, quy hoạch bên phải.
import { map, layers, setReviewScope, setLandVisible, clickLandLot, PROJECT_LOT_PANE, projectLotRenderer, bindLotHover, setReviewLotActive } from './mapEngine.js';
import { planMap, isCompareOn, isSplitOn, onCompareChange, toggleSplit, setSplit, setViewMode, passToolClick } from './planMap.js';
import { state, BUFFER_COLORS, BUFFER_KEYS, ICON_GROUP_KEYS, layerType } from './state.js';
import { planLevelOf } from './generalPlan.js';
import { geeApi } from './api.js';
import { parseDxf, buildParcels, CRS_PRESETS, layerToType } from './cadImport.js';
import { escapeHtml, fmtNum, ico, showToast, loadHtml2Pdf, isApproved, wardStatHtml, announceFloat, FLOAT_OPEN_EVENT } from './utils.js';
import { setBottomPanelMaximized, setBottomPanelCollapsed } from './uiComponents.js';
import { importReviewDossier, rejectPending, REVIEW_DOSSIER_EVENT } from './cadImportUi.js';
import { setLabelsOverlay, labelsOverlayOn, geeTileOpts, BASEMAP_EVENT } from './basemap.js';
import { tt16SymbolStyle, tt16SwatchCss, TT16_STYLES, TT16_PATTERN_ZOOM, landPatternKey, LOT_OPACITY_EVENT, TRAFFIC_WASH_EVENT, splitHatchStyle } from './tt16Symbols.js';
import {
  REVIEW_MAX_BYTES, LANDUSE_TABLES, classifyLand, landChoices, landRowByKey, landUseSummary, landSubKey, importLayerName, decisionKind,
  presetDecision, tagParcel, lotRadius, scoreRows, rowLabel, rowMinSize, newLandControl, residentialSubAreas, landSymbol, UNIT_POP, THPT_POP_MIN,
  projectOfFile, PENDING_TONE, UNDETERMINED_KEY, savedLandTag, savedLotType
} from './projectReviewCore.js';
import { projectLayersOf, cachedLots, parcelsOfScheme, PROJECT_INFO_EVENT, resolveProjectTenQH } from './projectFiles.js';
import { qhpkTilesOn, isQhpkTileFile, isPlanningTileFile, schemeByName, markQhpkScheme, QHPK_TILE_MIN_Z } from './qhpkTiles.js';
import { computeProjectCover } from './projectCover.js';
import { plannedPopForTenQH, SOTAY_DISPLAY_EVENT } from './soTayDisplay.js';
import { adjustmentPacks } from './adjustLayer.js';
import { initGisDossier, handleGisClick } from './gisDossierUi.js';
import { QHC2045, QHC_CENTER_INFO_EVENT, isQhcStaticName, landOf } from './qhc2045.js';
import { withAssetVersion } from './gbaVersion.js';
import { HT_SDD_STATS_URL, loadHtSddStats, htStatsForSlug, htStatsLots, hasHtLots } from './htSddStats.js';
import { watchTiles } from './loadProgress.js';
import { geeTileLayer } from './geeTiles.js';
import { clusterTouching, ringsFromPolygons, groupCentroid, joinLabels, compareIds } from './touchGroups.js';
import {
  isMapLibreEngine,
  drawReviewPhaseGl,
  clearReviewPhaseGl,
  clearReviewAllGl,
  setReviewFocusGl,
  flashReviewLotGl,
  fitReviewBoundsGl,
  setReviewHeatGl,
  clearReviewHeatGl
} from './maplibre/projectReviewGl.js';
import { bboxFromCoords, mapGl as mapLibreMap } from './maplibre/cadDxfShared.js';
import { geodesicAreaM2 } from './workers/lib/measure.js';


const STORE_KEY = 'qh_review_dossiers_v2';
const CITY_NAME = 'Thành phố Huế';
// Bấm nút thoát của thông tin đồ án (dạng gọn hoặc bảng đầy đủ): viewFlow.js đóng hồ sơ, giữ tâm và mức phóng
export const PROJECT_VIEW_EXIT_EVENT = 'qh:project-view-exit';
// Hàng chờ duyệt (submitCadPending) nhận tối đa 2 MB nội dung
const SEND_MAX_BYTES = 2 * 1024 * 1024;
const ASK_COLOR = '#fb923c';
const FOCUS_COLOR = '#facc15';
const QH_DELAY_MS = 900;
const SCHOOL_CHOICES = [['MN', 'Mầm non'], ['TH', 'Tiểu học'], ['THCS', 'THCS'], ['NO', 'Không phải trường']];
const MARKET_CHOICES = [['CHO', 'Chợ'], ['TTTM', 'Trung tâm thương mại'], ['NO', 'Không — dịch vụ khác']];
const DECISION_NAME = { MN: 'Trường Mầm non', TH: 'Trường Tiểu học', THCS: 'Trường THCS', CHO: 'Chợ', TTTM: 'Trung tâm thương mại' };
const DECISION_LABEL = { MN: 'Mầm non', TH: 'Tiểu học', THCS: 'THCS', CHO: 'Chợ', TTTM: 'Trung tâm thương mại', NO: 'Không thuộc nhóm' };
// Công trình đã có trong dữ liệu nằm trong lô → gợi ý cấp trường / chợ - TTTM
const SCHOOL_TYPES = { '3-MN': 'MN', '4-TH': 'TH', '5-THCS': 'THCS' };
const SRC_LABEL = { layer: 'theo hậu tố layer', data: 'theo công trình đã có trong dữ liệu', user: 'đã chọn' };
const $ = (id) => document.getElementById(id);
const isAdmin = () => state.currentUserRole === 'ADMIN' && !!state.authToken;

// session: { kind QHC/QHPK, project, popHT, popQH, files {HT, QH}, lots, byId, layerChoice Map layer → đầu mục | 'skip',
//   decisions Map lotId → MN/TH/THCS/CHO/TTTM/NO (người dùng chọn), queue (thứ tự duyệt theo vị trí), hitCache,
//   openRows (dòng thẩm định đang xổ danh sách), reviewId (lô đang hỏi), pendingId (Admin mở hồ sơ chờ), dossierText }
let session = null;
// heat theo ô "Bản đồ độ phủ hạ tầng" của panel Lớp dữ liệu; bán kính phục vụ theo nút vùng phủ từng nhóm (hoặc nhóm / lô đang chọn)
let show = { HT: true, QH: true, heat: true };
// Tem đường do thẩm định tự bật khi duyệt từng lô → đóng thẩm định thì tắt lại
let labelsAuto = false;
// Bản đồ nhiệt riêng của đồ án (cùng thang GEE với bản đồ độ phủ toàn TP, bán kính QCVN của lô hạ tầng); sig = nhóm điểm đã gửi
const heat = {
  HT: { sig: '', url: '', seq: 0, tile: null, tileUrl: '', tileMap: null },
  QH: { sig: '', url: '', seq: 0, tile: null, tileUrl: '', tileMap: null }
};
// Khung lọc lớp dữ liệu quanh đồ án (độ, ~300 m)
const SCOPE_PAD_DEG = 0.003;
const drawn = { HT: null, QH: null };
let lotLayers = [];
let focusKey = '';
let qhTimer = null;
let maxWasOn = false;
let sending = false;
// Lần mở thông tin đồ án mới nhất: bấm đồ án / phường khác khi đang tải thì bỏ kết quả cũ
let infoSeq = 0;

const isUnresolvedDecision = (lot) => !!lot.decisionKind && !lot.decision;
const usable = (lot) => lot.landKey && lot.landKey !== 'skip';

// ============================ PHÂN LOẠI LÔ ============================

/** Công trình đã có có tâm nằm trong lô: lô hiện trạng xét dữ liệu hiện trạng, lô quy hoạch xét cả hiện trạng + quy hoạch */
function pointsInLot(lot) {
  if (session.hitCache.has(lot.id)) return session.hitCache.get(lot.id);
  const f = featureOf(lot);
  let hits = [];
  if (f) {
    const [x0, y0, x1, y1] = turf.bbox(f);
    const pool = lot.phase === 'HT' ? (state.rawDataList || []) : [...(state.rawDataList || []), ...(state.planDataList || [])];
    hits = pool.filter(it => {
      const x = Number(it.lng), y = Number(it.lat);
      if (!(x >= x0 && x <= x1 && y >= y0 && y <= y1)) return false;
      try { return turf.booleanPointInPolygon([x, y], f); } catch (e) { return false; }
    });
  }
  session.hitCache.set(lot.id, hits);
  return hits;
}

/** Trường học / chợ - TTTM đã có trong lô (gợi ý cấp trường, chợ hay TTTM) */
function dataHits(lot) {
  return pointsInLot(lot).filter(it => SCHOOL_TYPES[it.type] || it.type === '9-TM');
}

/** Lô hạ tầng trùng công trình đã có cùng loại → tên công trình đó (ưu tiên công trình đã duyệt), '' nếu không có */
function existingName(lot) {
  if (!lot.type) return '';
  const same = pointsInLot(lot).filter(it => (it.type === lot.type || layerType(it) === lot.type) && String(it.name || '').trim());
  const pick = same.find(it => isApproved(it.status)) || same[0];
  return pick ? String(pick.name).trim() : '';
}

function suggestFromData(lot) {
  const hits = dataHits(lot);
  if (lot.decisionKind === 'school') {
    const schools = hits.filter(h => SCHOOL_TYPES[h.type] && !/THPT/i.test(`${h.id} ${h.name || ''}`));
    const levels = [...new Set(schools.map(h => SCHOOL_TYPES[h.type]))];
    return levels.length === 1 ? { value: levels[0], name: schools[0].name || schools[0].id } : null;
  }
  const market = hits.find(h => h.type === '9-TM');
  return market ? { value: /chợ|\bcho\b/i.test(market.name || '') ? 'CHO' : 'TTTM', name: market.name || market.id } : null;
}

// Thứ tự duyệt: trường học trước, chợ - TTTM sau; hiện trạng trước, quy hoạch sau; trong nhóm đi lô gần nhất kế tiếp
function orderQueue() {
  const lots = session.lots.filter(l => usable(l) && l.decisionKind);
  const ids = [];
  [['school', 'HT'], ['school', 'QH'], ['market', 'HT'], ['market', 'QH']].forEach(([k, ph]) => {
    const rest = lots.filter(l => l.decisionKind === k && l.phase === ph);
    let cur = rest.length ? rest.reduce((a, b) => (b.lat > a.lat ? b : a)) : null;
    while (cur) {
      ids.push(cur.id);
      rest.splice(rest.indexOf(cur), 1);
      let best = null, bestD = Infinity;
      rest.forEach(l => {
        const d = (l.lat - cur.lat) ** 2 + ((l.lng - cur.lng) * 0.96) ** 2;
        if (d < bestD) { bestD = d; best = l; }
      });
      cur = best;
    }
  });
  session.queue = ids;
}

// Lô đồ án đã lưu: không có bước xác nhận cấp trường / chợ - TTTM (đã chốt lúc nhập), tên theo dòng Sheet cùng ID
function tagSaved(lot, sheetRows) {
  const kind = session.kind;
  const chosen = session.layerChoice.get(lot.layer);
  const auto = savedLandTag(kind, lot.pattern, lot.infra);
  lot.landKey = chosen || auto.landKey;
  lot.ask = !lot.landKey;
  const row = chosen && landRowByKey(kind, chosen);
  Object.assign(lot, {
    prefix: null, type: null, nhom: '', role: 'other', scoreKey: null, radius: 0, decisionKind: '', decision: '', decisionSrc: '',
    hitName: '', importLayer: null, displayName: '', pointName: '',
    subKey: chosen ? (row && row.subs && !row.split ? 'other' : '') : auto.subKey
  });
  if (!usable(lot)) return;
  // Gán tay vào đầu mục gộp nhiều loại (giáo dục, dịch vụ) thì không rõ cấp trường / chợ → không chấm chỉ tiêu
  const t = !chosen ? savedLotType(lot.layer, lot.pattern, lot.infra)
    : row && !row.subs ? savedLotType('', landSymbol(kind, chosen).tt16, lot.infra) : null;
  if (t) { lot.prefix = t.prefix; lot.type = t.type; }
  const sheetRow = lot.infra && sheetRows.get(lot.sheetId);
  lot.pointName = (sheetRow && String(sheetRow.name || '').trim()) || existingName(lot);
  const tag = tagParcel(lot, kind, session.popQH);
  lot.role = tag.role;
  lot.scoreKey = tag.scoreKey;
  lot.radius = lot.role === 'score' ? lotRadius(lot) : 0;
}

function applyTags() {
  const kind = session.kind;
  if (session.saved) {
    const sheetRows = new Map([...(state.rawDataList || []), ...(state.planDataList || [])].map(it => [String(it.id), it]));
    session.lots.forEach(lot => tagSaved(lot, sheetRows));
    session.queue = [];
    collapseTouchScores();
    return;
  }
  session.lots.forEach(lot => {
    const chosen = session.layerChoice.get(lot.layer);
    const auto = classifyLand(lot.layer, kind);
    lot.landKey = chosen || (auto ? auto.key : null);
    if (!lot.landKey) {
      const tagged = savedLandTag(kind, landPatternKey(lot.layer, lot.name), false);
      if (tagged.landKey) lot.landKey = tagged.landKey;
    }
    lot.ask = !lot.landKey;
    lot.prefix = null; lot.type = null; lot.nhom = ''; lot.role = 'other'; lot.scoreKey = null; lot.radius = 0;
    lot.decisionKind = ''; lot.decision = ''; lot.decisionSrc = ''; lot.hitName = ''; lot.importLayer = null; lot.subKey = ''; lot.displayName = '';
    lot.pointName = '';
    if (!usable(lot)) return;
    const chosenKey = chosen && chosen !== 'skip' ? chosen : null;
    lot.decisionKind = decisionKind(importLayerName(lot, kind, chosenKey, null));
    if (lot.decisionKind) {
      const user = session.decisions.get(lot.id);
      const preset = !user && presetDecision(lot.layer);
      const hint = !user && !preset ? suggestFromData(lot) : null;
      lot.decision = user || preset || (hint ? hint.value : '');
      lot.decisionSrc = user ? 'user' : preset ? 'layer' : hint ? 'data' : '';
      lot.hitName = hint ? hint.name : '';
    }
    const dec = lot.decision;
    lot.importLayer = importLayerName(lot, kind, chosenKey, dec || undefined);
    const t = lot.decisionKind && !dec ? null : layerToType(lot.importLayer);
    if (t) { lot.prefix = t.prefix; lot.type = t.type; lot.nhom = t.nhom; }
    lot.pointName = existingName(lot);
    const tag = tagParcel(lot, kind, session.popQH);
    lot.role = tag.role;
    lot.scoreKey = tag.scoreKey;
    lot.radius = lot.role === 'score' ? lotRadius(lot) : 0;
    lot.subKey = landSubKey(lot, kind);
  });
  const ids = session.lots.filter(l => usable(l) && l.decisionKind).map(l => l.id);
  const queued = new Set(session.queue || []);
  if (!session.queue || ids.length !== queued.size || ids.some(id => !queued.has(id))) orderQueue();
  collapseTouchScores();
}

function askLayers() {
  const byLayer = new Map();
  session.lots.forEach(lot => {
    if (!lot.ask && !session.layerChoice.has(lot.layer)) return;
    const r = byLayer.get(lot.layer) || { layer: lot.layer, n: 0, area: 0, phases: new Set() };
    r.n++;
    r.area += lot.area;
    r.phases.add(lot.phase);
    byLayer.set(lot.layer, r);
  });
  return [...byLayer.values()].sort((a, b) => b.area - a.area);
}

const decisionQueue = () => (session.queue || []).map(id => session.byId.get(id)).filter(l => l && usable(l) && l.decisionKind);

function unresolved() {
  return {
    layers: session.lots.filter(l => l.ask).reduce((s, l) => s.add(l.layer), new Set()).size,
    lots: session.lots.filter(l => usable(l) && isUnresolvedDecision(l)).length
  };
}

// ============================ ĐỘ PHỦ ============================

function featureOf(lot) {
  const g = geometryOf(lot);
  if (!g || typeof turf === 'undefined') return null;
  try { return turf.feature(g); } catch (e) { return null; }
}

// Gộp theo cặp (cây nhị phân): gộp dồn vào 1 khối lớn dần tốn ~n² (800 lô đất ở ~30 s), theo cặp ~n·log n.
// Cặp gộp lỗi: giữ khối trái, khối phải thử gộp lại từng khối vào kết quả cuối
function unionAll(features) {
  let level = features.filter(Boolean);
  const failed = [];
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 >= level.length) { next.push(level[i]); continue; }
      let u = null;
      try { u = turf.union(level[i], level[i + 1]); } catch (e) { u = null; }
      if (u) next.push(u);
      else { next.push(level[i]); failed.push(level[i + 1]); }
    }
    level = next;
  }
  let acc = level[0] || null;
  failed.forEach(f => {
    if (!acc) { acc = f; return; }
    try { acc = turf.union(acc, f) || acc; } catch (e) { /* giữ khối đã gộp */ }
  });
  return acc;
}

/** Độ phủ = diện tích đất ở nằm trong bán kính tâm lô / tổng diện tích đất ở. */
function coverPct(members, housingFeature) {
  if (!housingFeature || typeof turf === 'undefined') return null;
  const base = geodesicAreaM2(housingFeature);
  if (!(base > 0)) return null;
  const buffers = members.map(p => {
    if (!(p.radius > 0) || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return null;
    try { return turf.buffer(turf.point([p.lng, p.lat]), p.radius, { units: 'meters' }); } catch (e) { return null; }
  }).filter(Boolean);
  const covered = unionAll(buffers);
  if (!covered) return 0;
  let hit = null;
  try { hit = turf.intersect(covered, housingFeature); } catch (e) { hit = null; }
  if (!hit) return 0;
  return Math.round(Math.min(100, geodesicAreaM2(hit) / base * 100) * 10) / 10;
}

function geometryOf(lot) {
  if (!lot.polygons || !lot.polygons.length) return null;
  return lot.polygons.length === 1
    ? { type: 'Polygon', coordinates: lot.polygons[0] }
    : { type: 'MultiPolygon', coordinates: lot.polygons };
}

// ============================ BẢN ĐỒ ============================

function clearPhase(phase) {
  if (isMapLibreEngine()) {
    clearReviewPhaseGl(phase);
    drawn[phase] = null;
    lotLayers = lotLayers.filter(x => x.lot.phase !== phase);
    return;
  }
  const g = drawn[phase];
  const prevMap = g?._map || null;
  if (g) { g.clearLayers(); g.remove(); }
  drawn[phase] = null;
  lotLayers = lotLayers.filter(x => x.lot.phase !== phase);
  if (prevMap) {
    const stillOn = (drawn.HT?._map === prevMap && drawn.HT.getLayers().length > 0)
      || (drawn.QH?._map === prevMap && drawn.QH.getLayers().length > 0);
    setReviewLotActive(prevMap, stillOn);
  }
}

function clearMap() {
  clearTimeout(qhTimer);
  if (isMapLibreEngine()) clearReviewAllGl();
  clearPhase('HT');
  clearPhase('QH');
  resetHeat();
  clearFlash();
  lotLayers = [];
}

const isDetailed = (m) => {
  if (isMapLibreEngine()) {
    const gl = mapLibreMap();
    return !!gl && gl.getZoom() >= TT16_PATTERN_ZOOM;
  }
  return !!m && m.getZoom() >= TT16_PATTERN_ZOOM;
};

// Cùng nguyên tắc chú giải ranh lô và bảng tổng hợp (cột Ký hiệu): thu nhỏ tô màu lớp, phóng to tô hoa văn TT16;
// viền theo giai đoạn của layer (HT mảnh, QHDD dải liền, QHDH dải nét đứt) — lớp hiện trạng và quy hoạch chung một bộ ký hiệu
function lotStyle(lot) {
  // Chờ xác nhận tô đen: layer sai quy định viền đen liền, lô chờ chọn cấp trường / chợ - TTTM viền cam nét đứt (bấm để chọn)
  if (lot.ask) {
    const key = landPatternKey(lot.layer, lot.name);
    const s = key && TT16_STYLES[key];
    if (s) return tt16SymbolStyle(key, s.color, lot.layer, { scenario: lot.phase, detailed: isDetailed(targetMap(lot.phase)), name: lot.name, geometry: lot.geometry });
    return { color: PENDING_TONE, weight: 2, opacity: 1, dashArray: null, fillColor: PENDING_TONE, fillOpacity: 0.6 };
  }
  if (isUnresolvedDecision(lot)) {
    return { color: ASK_COLOR, weight: 2.5, opacity: 1, dashArray: '6 4', fillColor: PENDING_TONE, fillOpacity: 0.6 };
  }
  const split = residentialSubAreas(lot, session.kind);
  const sym = landSymbol(session.kind, lot.landKey, split ? Object.keys(split)[0] : lot.subKey);
  const key = sym.tt16 || landPatternKey(lot.layer, lot.name);
  return tt16SymbolStyle(key, sym.tone, lot.layer, { scenario: lot.phase, detailed: isDetailed(targetMap(lot.phase)), name: lot.name, geometry: lot.geometry });
}

// Qua ngưỡng zoom hoa văn thì tô lại các lô của bản đồ đó
const zoomHooked = new WeakSet();
let mlZoomHooked = false;
function hookZoom(m) {
  if (isMapLibreEngine()) {
    const gl = mapLibreMap();
    if (!gl || mlZoomHooked) return;
    mlZoomHooked = true;
    let was = isDetailed(gl);
    gl.on('zoomend', () => {
      const now = isDetailed(gl);
      if (now === was) return;
      was = now;
      if (session) {
        drawPhase('HT');
        drawPhase('QH');
      }
    });
    return;
  }
  if (!m || zoomHooked.has(m)) return;
  zoomHooked.add(m);
  let was = isDetailed(m);
  m.on('zoomend', () => {
    const now = isDetailed(m);
    if (now === was) return;
    was = now;
    if (session && lotLayers.length) applyFocus(false);
  });
}

const targetMap = (phase) => (phase === 'QH' && isCompareOn() && planMap ? planMap : map);

function scoreArea(lot) {
  return Number(lot.touchScoreArea != null ? lot.touchScoreArea : lot.area) || 0;
}

function pinOf(lot) {
  const lat = Number.isFinite(lot.touchLat) ? lot.touchLat : lot.lat;
  const lng = Number.isFinite(lot.touchLng) ? lot.touchLng : lot.lng;
  return { lat, lng };
}

// Lô chấm điểm chạm ranh cùng loại, cùng giai đoạn: một ghim, một bán kính, một dòng điểm. Polygon từng mảnh giữ nguyên.
function collapseTouchScores() {
  if (!session) return;
  session.lots.forEach(lot => {
    lot.touchMember = false;
    delete lot.touchScoreArea;
    delete lot.touchLat;
    delete lot.touchLng;
  });
  ['HT', 'QH'].forEach(phase => {
    const score = session.lots.filter(lot => lot.phase === phase && lot.role === 'score' && usable(lot) && lot.polygons && lot.polygons.length);
    if (score.length < 2) return;
    const lots = score.map(lot => ({
      id: lot.id,
      type: lot.scoreKey || lot.type || '',
      phase,
      project: session.project || '',
      rings: ringsFromPolygons(lot.polygons)
    }));
    clusterTouching(lots).forEach(idxs => {
      const members = idxs.map(i => score[i]);
      const lead = members.slice().sort((a, b) => compareIds(a.id, b.id))[0];
      const area = Math.round(members.reduce((s, p) => s + (Number(p.area) || 0), 0) * 10) / 10;
      const center = groupCentroid(members.map(p => ({ rings: ringsFromPolygons(p.polygons), lat: p.lat, lng: p.lng, area: p.area })));
      const name = joinLabels(members.map(p => ({ lotCode: p.lotCode, name: p.pointName || p.displayName || p.name, id: p.id })));
      members.forEach(p => {
        if (p === lead) return;
        p.touchMember = true;
        p.radius = 0;
      });
      lead.touchScoreArea = area;
      if (center) {
        lead.touchLat = center.lat;
        lead.touchLng = center.lng;
      }
      if (name) lead.pointName = name;
      lead.radius = lotRadius({ ...lead, area });
    });
  });
}

function minSizeWarn(lot) {
  const min = lot.role === 'score' ? rowMinSize(lot.scoreKey) : 0;
  return min > 0 && scoreArea(lot) < min ? min : 0;
}

function lotTip(lot) {
  const what = lot.ask ? 'Layer chưa đúng quy định — chọn đầu mục ở bảng'
    : isUnresolvedDecision(lot) ? (lot.decisionKind === 'school' ? 'Bấm để chọn cấp trường' : 'Bấm để xác nhận chợ / TTTM')
      : lot.role === 'score' ? rowLabel(lot.scoreKey)
        : `${landRowByKey(session.kind, lot.landKey)?.label || 'Không tính'}${lot.decision ? ` · ${DECISION_LABEL[lot.decision]}` : ''}`;
  const min = minSizeWarn(lot);
  return `<b>${lot.phase}</b> · ${escapeHtml(lot.layer)} · ${fmtNum(Math.round(scoreArea(lot)))} m²`
    + `${lot.pointName ? `<br><b>${escapeHtml(lot.pointName)}</b> (công trình đã có)` : ''}`
    + `<br>${escapeHtml(what)}${lot.radius ? ` · R ${fmtNum(lot.radius)} m` : ''}`
    + `${min ? `<br><span class="c-orange">Nhỏ hơn quy mô tối thiểu ${fmtNum(min)} m²</span>` : ''}`;
}

// ---------- Bản đồ nhiệt HT / QH ----------

function heatGroups(phase) {
  const groups = {};
  session.lots.forEach(lot => {
    if (lot.phase !== phase || !usable(lot) || lot.role !== 'score' || lot.touchMember || !lot.type || !(lot.radius > 0)) return;
    if (!Number.isFinite(lot.lat) || !Number.isFinite(lot.lng)) return;
    const pin = pinOf(lot);
    if (!Number.isFinite(pin.lat) || !Number.isFinite(pin.lng)) return;
    (groups[lot.type] = groups[lot.type] || []).push([Number(pin.lat.toFixed(6)), Number(pin.lng.toFixed(6)), Math.round(lot.radius)]);
  });
  return groups;
}

function clearHeat(phase) {
  if (isMapLibreEngine()) {
    clearReviewHeatGl(phase);
    const h = heat[phase];
    h.tile = null;
    h.tileUrl = '';
    h.tileMap = null;
    return;
  }
  const h = heat[phase];
  if (h.tile) h.tile.remove();
  h.tile = null;
}

function resetHeat() {
  ['HT', 'QH'].forEach(ph => {
    clearHeat(ph);
    Object.assign(heat[ph], { sig: '', url: '', seq: heat[ph].seq + 1, tileUrl: '', tileMap: null });
  });
}

// Chia đôi màn hình: mỗi bên một lớp; bản đồ chung: chỉ lớp QH (HT khi đang ẩn QH) để hai lớp không chồng nhau
function heatVisible(phase) {
  if (!session || !show.heat || !show[phase]) return false;
  return isSplitOn() || phase === 'QH' || !show.QH;
}

function drawHeat(phase) {
  const h = heat[phase];
  const opacityEl = $('heatOpacity');
  const opacity = opacityEl ? opacityEl.value / 100 : 0.3;
  if (isMapLibreEngine()) {
    const want = heatVisible(phase) && h.url;
    if (!want) { clearReviewHeatGl(phase); h.tile = null; return; }
    if (h.tileUrl === h.url && h.tile) return;
    setReviewHeatGl(phase, h.url, opacity, isCompareOn());
    h.tile = { _ml: true };
    h.tileUrl = h.url;
    return;
  }
  const m = targetMap(phase);
  const want = heatVisible(phase) && h.url && m;
  if (want && h.tile && h.tileUrl === h.url && h.tileMap === m) return;
  clearHeat(phase);
  if (!want) return;
  h.tile = watchTiles(geeTileLayer(h.url, geeTileOpts({ opacity })), 'Độ phủ hạ tầng').addTo(m);
  h.tileUrl = h.url;
  h.tileMap = m;
}

async function updateHeat(phase) {
  if (!heatVisible(phase)) { clearHeat(phase); return; }
  const h = heat[phase];
  const groups = heatGroups(phase);
  const sig = JSON.stringify(groups);
  if (sig !== h.sig) {
    h.sig = sig;
    h.url = '';
    const seq = ++h.seq;
    clearHeat(phase);
    if (!Object.keys(groups).length) return;
    try {
      const res = await fetch(geeApi('action=getHeatmapTile'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groups })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const url = ((await res.json()) || {}).urlFormat || '';
      if (seq !== h.seq) return;
      h.url = url;
    } catch (err) {
      if (seq === h.seq) h.sig = '';
      console.warn(`Lỗi bản đồ nhiệt ${phase} của đồ án:`, err);
      return;
    }
  }
  drawHeat(phase);
}

// ---------- Kế thừa panel Lớp dữ liệu: lọc theo khung đồ án, bản đồ độ phủ, vùng phủ / ẩn hiện từng nhóm ----------

/** Khung đồ án cho mapEngine.setReviewScope: lớp công trình chỉ hiện trong khung, ô bản đồ độ phủ điều khiển bản đồ nhiệt HT / QH */
function reviewScopeOf() {
  const b = allBounds();
  if (!b.isValid()) return null;
  return {
    key: `${session.project}|${session.files.HT}|${session.files.QH}|${session.lots.length}`,
    bbox: [b.getWest() - SCOPE_PAD_DEG, b.getSouth() - SCOPE_PAD_DEG, b.getEast() + SCOPE_PAD_DEG, b.getNorth() + SCOPE_PAD_DEG],
    project: session.saved ? session.project : null,
    onHeat: (on) => {
      if (!session) return;
      show.heat = on;
      updateHeat('HT');
      updateHeat('QH');
    },
    onHeatOpacity: (v) => ['HT', 'QH'].forEach(ph => heat[ph].tile?.setOpacity(v))
  };
}

const groupShown = (type) => {
  const el = ICON_GROUP_KEYS[type] && $(`chk_${ICON_GROUP_KEYS[type]}`);
  return !el || el.checked;
};
const groupBufferOn = (type) => {
  const key = BUFFER_KEYS[type];
  return !!(key && map && layers[key] && map.hasLayer(layers[key]));
};

function openReviewLotFromProps(props, e) {
  const lot = session?.byId?.get(props.lotId)
    || session?.lots?.find((l) => String(l.id) === String(props.lotId));
  if (!lot) return;
  if (lot.decisionKind && !session.pendingId) { openDecision(lot.id); return; }
  if (session.view && lot.src) {
    const file = lot.src.file || session.project;
    const pickLevel = planLevelOf(file) === 'QHCT' ? 'qhct'
      : planLevelOf(file) === 'QHC' ? 'qhc10' : 'qhpk';
    const gl = mapLibreMap();
    clickLandLot({ ...lot.src, file, pickLevel }, gl || map, e);
    return;
  }
  focusRow(lot.ask ? `ask:${lot.layer}` : lot.role === 'score' && lot.phase === 'QH' ? `lot:${lot.id}` : `land:${lot.landKey}`, false);
}

function drawPhase(phase) {
  clearPhase(phase);
  updateHeat(phase);
  if (!session || !show[phase]) return;

  if (isMapLibreEngine()) {
    hookZoom(null);
    const tiled = qhpkTilesOn() && isPlanningTileFile(session.project);
    let drewScheme = false;
    drawReviewPhaseGl(phase, {
      show: true,
      compareOn: isCompareOn(),
      lots: session.lots,
      tileFilter: tiled ? tileOverlayLot : null,
      geometryOf,
      styleOf: (lot, detailed) => {
        const full = lotStyle(lot);
        const { base, hatchOpacity } = splitHatchStyle(full);
        const key = landPatternKey(lot.layer, lot.name);
        return {
          ...base,
          patternKey: detailed ? key : '',
          hatchOpacity
        };
      },
      tipOf: lotTip,
      pinOf,
      groupShown,
      bufferColor: (type) => BUFFER_COLORS[type] || '#38bdf8',
      ringOn: (lot) => (phase === 'QH'
        ? groupBufferOn(lot.type) || bufferFocused(lot)
        : isSplitOn() && groupBufferOn(lot.type)),
      focusMatch,
      handlers: { onLotClick: openReviewLotFromProps },
      onDrawn: (_ph, hasLayers) => {
        drawn[phase] = hasLayers ? { _ml: true, getLayers: () => [{}] } : null;
        if (isPlanningTileFile(session.project) && hasLayers) drewScheme = true;
        session.lots.forEach((lot) => {
          if (lot.phase === phase && lot.landKey !== 'skip') {
            if (tiled && !tileOverlayLot(lot)) return;
            lotLayers.push({ lot, shape: { _ml: true } });
          }
        });
        if (drewScheme) markQhpkScheme(schemeByName(session.project)?.slug);
        if (focusKey) applyFocus(false);
      }
    });
    return;
  }

  const m = targetMap(phase);
  if (!m) return;
  hookZoom(m);
  const g = L.featureGroup();
  // Đồ án có PMTiles: nền lô do tile; chỉ vẽ GeoJSON overlay cho focus / nháy / chờ sửa.
  const tiled = qhpkTilesOn() && isPlanningTileFile(session.project) && m.getZoom() >= QHPK_TILE_MIN_Z;
  let drewScheme = false;
  session.lots.forEach(lot => {
    if (lot.phase !== phase || lot.landKey === 'skip') return;
    if (tiled && !tileOverlayLot(lot)) return;
    const geom = geometryOf(lot);
    if (!geom) return;
    const openLot = (e) => {
      L.DomEvent.stopPropagation(e);
      if (passToolClick(m, e)) return;
      if (lot.decisionKind && !session.pendingId) { openDecision(lot.id); return; }
      // Xem đồ án đã lưu: bấm lô xem thông tin lô (lớp thửa đang bật thì thửa thay popup lô) thay vì chọn dòng bảng.
      // Lô thô trong cache file đồ án không có file: gắn tên đồ án để popup lô đất có nút sửa / xóa (ghi file đồ án)
      if (session.view && lot.src) {
        const file = lot.src.file || session.project;
        const pickLevel = planLevelOf(file) === 'QHCT' ? 'qhct'
          : planLevelOf(file) === 'QHC' ? 'qhc10' : 'qhpk';
        clickLandLot({ ...lot.src, file, pickLevel }, m, e);
        return;
      }
      focusRow(lot.ask ? `ask:${lot.layer}` : lot.role === 'score' && lot.phase === 'QH' ? `lot:${lot.id}` : `land:${lot.landKey}`, false);
    };
    const full = lotStyle(lot);
    const { base, hatchPattern, hatchOpacity } = splitHatchStyle(full);
    const shape = L.geoJSON(geom, {
      style: () => base,
      pane: PROJECT_LOT_PANE,
      renderer: projectLotRenderer(m),
      bubblingMouseEvents: false,
      // Canvas bắn click vào polygon con, không vào group. Gắn trên con thì không phụ thuộc event parent.
      onEachFeature: (_feature, layer) => layer.on('click', openLot)
    });
    if (hatchPattern) {
      g.addLayer(L.geoJSON(geom, {
        style: {
          stroke: false, fill: true, fillColor: hatchPattern,
          fillOpacity: hatchOpacity > 0 ? hatchOpacity : 1, interactive: false
        },
        pane: PROJECT_LOT_PANE,
        renderer: projectLotRenderer(m),
        bubblingMouseEvents: false
      }));
    }
    bindLotHover(shape);
    let tipBound = false;
    shape.on('mouseover', (e) => {
      if (!tipBound) {
        tipBound = true;
        shape.bindTooltip(lotTip(lot), { sticky: true });
        shape.openTooltip(e.latlng);
      }
    }).on('click', openLot);
    g.addLayer(shape);
    lotLayers.push({ lot, shape });
    if (isPlanningTileFile(session.project)) drewScheme = true;
    if (lot.role === 'score' && !lot.touchMember && groupShown(lot.type)) {
      const color = BUFFER_COLORS[lot.type] || '#38bdf8';
      const pin = pinOf(lot);
      g.addLayer(L.circleMarker([pin.lat, pin.lng], { radius: 4.5, color: '#fff', weight: 1.5, fillColor: color, fillOpacity: 1, interactive: false }));
      const ring = phase === 'QH' ? groupBufferOn(lot.type) || bufferFocused(lot) : isSplitOn() && groupBufferOn(lot.type);
      if (lot.radius > 0 && ring) {
        g.addLayer(L.circle([pin.lat, pin.lng], { radius: lot.radius, color, weight: 1.2, dashArray: '6 5', fillColor: color, fillOpacity: 0.05, interactive: false }));
      }
    }
  });
  g.addTo(m);
  drawn[phase] = g;
  setReviewLotActive(m, g.getLayers().length > 0);
  if (drewScheme) markQhpkScheme(schemeByName(session.project)?.slug);
  if (focusKey) applyFocus(false);
}

/** sequential: đẩy lớp hiện trạng lên trước, sau QH_DELAY_MS mới đến lớp quy hoạch */
function drawAll(sequential = false) {
  clearTimeout(qhTimer);
  drawPhase('HT');
  if (sequential && show.HT && session.lots.some(l => l.phase === 'HT')) {
    clearPhase('QH');
    qhTimer = setTimeout(() => drawPhase('QH'), QH_DELAY_MS);
  } else {
    drawPhase('QH');
  }
}

/** Khung bản đồ trừ phần panel phải đè lên */
function fitTo(bounds, maxZoom = 18) {
  if (isMapLibreEngine()) {
    if (!bounds) return;
    const box = bounds._mlBbox
      || (bounds.isValid?.()
        ? [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]
        : null);
    if (box) fitReviewBoundsGl(box, maxZoom);
    return;
  }
  if (!map || !bounds || !bounds.isValid()) return;
  const rp = document.querySelector('.right-panel');
  const open = rp && rp.offsetParent !== null && !document.body.classList.contains('right-collapsed');
  const right = open ? rp.offsetWidth + 24 : 24;
  map.fitBounds(bounds, { paddingTopLeft: [24, 24], paddingBottomRight: [right, 24], maxZoom });
}

function allBounds() {
  if (isMapLibreEngine()) {
    const acc = [Infinity, Infinity, -Infinity, -Infinity];
    session.lots.forEach((lot) => lot.polygons.forEach((poly) => bboxFromCoords(poly, acc)));
    const valid = Number.isFinite(acc[0]) && acc[0] !== Infinity;
    return {
      isValid: () => valid,
      getWest: () => acc[0],
      getSouth: () => acc[1],
      getEast: () => acc[2],
      getNorth: () => acc[3],
      _mlBbox: valid ? acc : null
    };
  }
  const b = L.latLngBounds([]);
  session.lots.forEach(lot => lot.polygons.forEach(poly => poly[0].forEach(([lng, lat]) => b.extend([lat, lng]))));
  return b;
}

const focusMatch = (lot) => {
  if (!focusKey) return false;
  const [k, v] = [focusKey.slice(0, focusKey.indexOf(':')), focusKey.slice(focusKey.indexOf(':') + 1)];
  if (k === 'lot') return lot.id === v;
  if (k === 'ask') return lot.layer === v;
  if (k === 'land') {
    if (v === UNDETERMINED_KEY) return !!lot.ask;
    const [row, sub] = v.split('/');
    if (sub) {
      if (lot.landKey !== row) return false;
      const split = residentialSubAreas(lot, session.kind);
      return split ? sub in split : lot.subKey === sub;
    }
    return lot.landKey === row || (landRowByKey(session.kind, row)?.sumOf || []).includes(lot.landKey);
  }
  if (k === 'score') return lot.phase === 'QH' && (lot.scoreKey === v || (REVIEW_SUM[v] || []).includes(lot.scoreKey));
  return false;
};
const REVIEW_SUM = { DVCC_TOTAL: ['YT_DV', 'VH_DV', 'TM_DV'], DVCC_ALL: ['3-MN', '4-TH', '5-THCS', 'YT_DV', 'VH_DV', 'TM_DV'] };
const focusDrawsBuffer = (key) => key.startsWith('score:') || key.startsWith('lot:');
/** Vòng bán kính của nhóm / lô đang chọn vẫn vẽ khi nút vùng phủ của nhóm đang tắt */
const bufferFocused = (lot) => !!focusKey && focusDrawsBuffer(focusKey) && focusMatch(lot);
/** Đồ án PMTiles: chỉ cần GeoJSON cho lô đang focus / đang nháy / chờ sửa — nền đã có tile. */
// Xem thong tin do an da luu (session.view, mo khi bam lo): khong phu lo cho xac nhan to den #111111
// len lop HT/QH dang hien - chi ve lo khi nguoi dung bam dong de focus. Tham dinh van to den nhu cu.
const tileOverlayLot = (lot) => !!(
  focusMatch(lot)
  || (!session?.view && lot.ask)
  || (!session?.view && isUnresolvedDecision(lot))
  || (session?.reviewId && lot.id === session.reviewId)
);

function applyFocus(fit) {
  if (isMapLibreEngine()) {
    setReviewFocusGl(focusMatch, {
      key: focusKey,
      fit,
      lotById: (id) => session?.byId?.get(id) || session?.lots?.find((l) => String(l.id) === String(id))
    });
    document.querySelectorAll('#projectReviewHost [data-focus]').forEach(el => el.classList.toggle('on', el.dataset.focus === focusKey));
    return;
  }
  const bounds = L.latLngBounds([]);
  lotLayers.forEach(({ lot, shape }) => {
    if (focusMatch(lot)) {
      shape.setStyle({ color: FOCUS_COLOR, weight: 3.5, dashArray: null, fillColor: FOCUS_COLOR, fillOpacity: 0.5 });
      shape.bringToFront();
      bounds.extend(shape.getBounds());
    } else {
      shape.setStyle(splitHatchStyle(lotStyle(lot)).base);
    }
  });
  document.querySelectorAll('#projectReviewHost [data-focus]').forEach(el => el.classList.toggle('on', el.dataset.focus === focusKey));
  if (fit) fitTo(bounds, 17);
}

// Viền đỏ nét đứt nhấp nháy tạm thời quanh lô vừa zoom tới (SVG riêng để chạy hiệu ứng CSS; bản đồ chính vẽ canvas)
const FLASH_MS = 4500;
const flashRenderers = new WeakMap();
let flash = null;

function clearFlash() {
  if (!flash) return;
  clearTimeout(flash.timer);
  if (flash.layer?.remove) flash.layer.remove();
  flash = null;
}

function flashLot(lot) {
  clearFlash();
  if (!lot) return;
  if (isMapLibreEngine()) {
    flashReviewLotGl(lot.id, lot.phase);
    flash = { layer: { remove: () => {} }, timer: setTimeout(clearFlash, FLASH_MS) };
    return;
  }
  const m = targetMap(lot.phase);
  const geom = geometryOf(lot);
  if (!m || !geom) return;
  if (!flashRenderers.has(m)) flashRenderers.set(m, L.svg({ padding: 0.3 }));
  const layer = L.geoJSON(geom, {
    renderer: flashRenderers.get(m),
    style: { className: 'review-flash', color: '#ff1f1f', weight: 3.5, opacity: 1, dashArray: '8 6', fill: false },
    interactive: false
  }).addTo(m);
  flash = { layer, timer: setTimeout(clearFlash, FLASH_MS) };
}

function focusRow(key, fit = true) {
  const prev = focusKey;
  focusKey = focusKey === key && !fit ? '' : key;
  // PMTiles: đổi focus thì vẽ lại overlay GeoJSON (highlight / zoom-to / bấm lô), không vẽ cả đồ án.
  const tiledProject = !!(session && qhpkTilesOn() && isPlanningTileFile(session.project));
  if (tiledProject) {
    drawPhase('HT');
    drawPhase('QH');
  } else if (focusDrawsBuffer(prev) || focusDrawsBuffer(focusKey)) {
    drawPhase('QH');
  }
  applyFocus(fit);
  if (fit && focusKey.startsWith('lot:')) flashLot(session.byId.get(focusKey.slice(4)));
  else clearFlash();
  // Xem gọn: cùng đầu mục có ở chú giải donut và trong bảng → cuộn cả hai khung
  if (focusKey) document.querySelectorAll(`#projectReviewHost [data-focus="${CSS.escape(focusKey)}"]`).forEach(scrollNearest);
  const coverKey = focusKey.startsWith('score:') ? focusKey.slice(6) : '';
  document.dispatchEvent(new CustomEvent('qh:cover-focus', { detail: coverKey }));
}

// Chỉ cuộn khung cuộn gần nhất: scrollIntoView cuộn cả khung cha overflow:hidden (host, panel dưới) làm lệch bố cục
function scrollNearest(el) {
  let box = el.parentElement;
  while (box && box !== document.body
    && !(box.scrollHeight > box.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  if (!box || box === document.body) return;
  const b = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const head = el.closest('tbody') ? (box.querySelector('thead')?.getBoundingClientRect().height || 0) : 0;
  if (r.top < b.top + head) box.scrollBy({ top: r.top - b.top - head - 4, behavior: 'smooth' });
  else if (r.bottom > b.bottom) box.scrollBy({ top: r.bottom - b.bottom + 4, behavior: 'smooth' });
}

// ============================ DUYỆT TỪNG ĐỐI TƯỢNG (TRƯỜNG HỌC / THƯƠNG MẠI) ============================

function openDecision(id) {
  session.reviewId = id;
  if (!labelsOverlayOn()) {
    setLabelsOverlay(true);
    labelsAuto = true;
  }
  renderHost();
  focusRow(`lot:${id}`, true);
}

function nextDecision(afterId) {
  const queue = decisionQueue();
  const at = queue.findIndex(l => l.id === afterId);
  const ordered = [...queue.slice(at + 1), ...queue.slice(0, at + 1)];
  return ordered.find(isUnresolvedDecision) || null;
}

function afterDecisions(fromId) {
  applyTags();
  const next = nextDecision(fromId);
  session.reviewId = next ? next.id : null;
  renderHost();
  drawAll(false);
  if (next) focusRow(`lot:${next.id}`, true);
  else { focusKey = ''; applyFocus(false); }
}

function decide(value) {
  const id = session.reviewId;
  if (!id) return;
  session.decisions.set(id, value);
  afterDecisions(id);
}

/** Gán 1 lựa chọn cho mọi lô cùng loại (trường học / dịch vụ) còn chưa xác nhận */
function decideAll(value) {
  const cur = session.byId.get(session.reviewId);
  if (!cur) return;
  const rest = decisionQueue().filter(l => l.decisionKind === cur.decisionKind && isUnresolvedDecision(l));
  if (!rest.length) return;
  const what = cur.decisionKind === 'school' ? 'lô trường học' : 'lô dịch vụ';
  if (!confirm(`Gán "${DECISION_LABEL[value]}" cho ${rest.length} ${what} còn chưa xác nhận?`)) return;
  rest.forEach(l => session.decisions.set(l.id, value));
  afterDecisions(cur.id);
}

function decisionStats(queue) {
  const by = { layer: 0, data: 0, user: 0 };
  queue.forEach(l => { if (l.decisionSrc) by[l.decisionSrc]++; });
  return Object.entries(by).filter(([, n]) => n).map(([k, n]) => `${n} ${SRC_LABEL[k]}`).join(' · ');
}

function decisionHtml() {
  const queue = decisionQueue();
  if (!queue.length) return '';
  const left = queue.filter(isUnresolvedDecision).length;
  const lot = queue.find(l => l.id === session.reviewId);
  const schools = queue.filter(l => l.decisionKind === 'school').length;
  const markets = queue.length - schools;
  const intro = `${schools ? `${schools} lô trường học chưa rõ cấp` : ''}${schools && markets ? ' · ' : ''}${markets ? `${markets} lô dịch vụ cần xác nhận chợ / TTTM` : ''}`;
  const stats = decisionStats(queue);
  if (!lot) {
    return `<div class="review-card review-decide${left ? '' : ' done'}">${ico(left ? 'alert' : 'check')}<span>${left ? `Còn <b>${left}</b>/${queue.length} lô cần xác nhận (${intro}).` : `Đã xác nhận đủ ${queue.length} lô (${intro}).`}${stats ? ` Đã nhận diện: ${stats}.` : ''}
      <small class="review-decide-tip">Đặt tên layer có hậu tố để nhận diện ngay: trường học _MN / _TH / _THCS; DAT_DICHVU_CHO, _TTTM hoặc _KHAC (dịch vụ khác).</small></span>
      <button type="button" class="bp-btn" data-decide-start>${left ? 'Duyệt từng lô' : 'Xem lại'}</button></div>`;
  }
  const at = queue.indexOf(lot);
  const choices = lot.decisionKind === 'school' ? SCHOOL_CHOICES : MARKET_CHOICES;
  const q = lot.decisionKind === 'school' ? 'Lô trường học chưa rõ cấp — chọn cấp trường' : 'Lô dịch vụ — đây có phải chợ hoặc trung tâm thương mại không? (cửa hàng, karaoke… chọn Không)';
  const hits = dataHits(lot);
  const hitTxt = hits.length ? `Công trình đã có trong lô: ${hits.slice(0, 3).map(h => `<b>${escapeHtml(h.name || h.id)}</b>`).join(', ')}${hits.length > 3 ? '…' : ''}` : '';
  const srcTxt = lot.decision && lot.decisionSrc !== 'user' ? ` · đang gán <b>${DECISION_LABEL[lot.decision]}</b> ${SRC_LABEL[lot.decisionSrc]}` : '';
  const restSame = queue.filter(l => l.decisionKind === lot.decisionKind && isUnresolvedDecision(l)).length;
  return `<div class="review-card review-decide active">
    <div class="review-decide-head review-card-title">${ico('alert')}<span>${q} <b>${at + 1}/${queue.length}</b> · còn ${left}</span></div>
    <div class="review-decide-info">${lot.phase === 'HT' ? 'Hiện trạng' : 'Quy hoạch'} · ${escapeHtml(lot.layer)} · ${fmtNum(Math.round(lot.area))} m²${srcTxt}${hitTxt ? `<br>${hitTxt}` : ''}</div>
    <div class="review-decide-btns">${choices.map(([v, label]) => `<button type="button" class="bp-btn${lot.decision === v ? ' on' : ''}${v === 'NO' ? ' rej' : ''}" data-decide="${v}">${label}</button>`).join('')}</div>
    ${restSame > 1 ? `<div class="review-decide-bulk">Gán cho ${restSame} lô cùng loại còn lại: ${choices.map(([v, label]) => `<button type="button" class="bp-btn" data-decide-all="${v}">${label}</button>`).join('')}</div>` : ''}
    <div class="review-decide-nav">
      <span class="c-muted">Bật "Tem đường" để xem tên đường, công trình quanh lô</span>
      <button type="button" class="bp-btn" data-decide-nav="-1">‹ Trước</button>
      <button type="button" class="bp-btn" data-decide-nav="1">Sau ›</button>
      <button type="button" class="bp-btn" data-decide-close>Đóng</button>
    </div>
  </div>`;
}

// ============================ BẢNG ============================

const HA_FORMAT = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const haCell = (v) => (v > 0 ? HA_FORMAT.format(v) : '');
const pctTxt = (v) => (v > 0 ? fmtNum(v) : '');

// Ô ký hiệu: nền hoa văn TT16 như chú giải (khi phóng to), viền = màu tô khi thu nhỏ; đất không có hoa văn TT16 tô đặc.
// Hoa văn ô lặp lớn (y tế, trường học) thu nửa cho vừa ô nhỏ
const SWATCH_HALF = new Set(['7-YT', '3-MN', '4-TH', '5-THCS', '6-THPT',
  'O-NO', 'O-HH', 'O-LX', 'CX-HC', 'CX-CD', 'SX-CN', 'SX-VL', 'DT-NC', 'CQ', 'DL', 'DT-TG', 'AN', 'QP', 'GT',
  'NTR', 'HTK', 'NN', 'RDD', 'RPH', 'RSX', 'TS', 'HO', 'SS', 'MNB']);
function swatchHtml(r) {
  const pat = tt16SwatchCss(r.tt16, SWATCH_HALF.has(r.tt16) ? 0.5 : 1);
  return `<i style="background-color:${r.tone};${pat}border-color:${r.tone}"></i>`;
}

function landRowTitle(r, sum) {
  if (sum.byBoundary && r.key === sum.gtKey) return 'Đất giao thông = diện tích ranh đồ án − tổng các loại đất còn lại';
  if (r.undetermined) {
    const gap = [r.gapHtHa > 0 ? `HT ${fmtNum(r.gapHtHa)} ha` : '', r.gapQhHa > 0 ? `QH ${fmtNum(r.gapQhHa)} ha` : ''].filter(Boolean).join(', ');
    return `Tạm thời: lô có layer chưa rõ đầu mục (tô đen trên bản đồ)${gap ? ` + phần chênh ${gap} để tổng hiện trạng = tổng quy hoạch` : ''}`;
  }
  return 'Bấm để xem các lô trên bản đồ';
}

// Ghi chú dưới bảng: nguồn tổng diện tích, hatch giao thông đo được để tự đối chiếu, các loại đất vượt ranh
function landNotesHtml(sum) {
  const notes = [];
  if (sum.byBoundary) {
    const both = (ht, qh) => [ht > 0 ? `hiện trạng ${haCell(ht)} ha` : '', qh > 0 ? `quy hoạch ${haCell(qh)} ha` : ''].filter(Boolean).join(', ');
    const src = session.boundarySource === 'gis' ? 'ranh file GIS' : 'ranh tự dựng từ các lô';
    notes.push(`Tổng cộng = diện tích ${src}${session.boundaryClosed ? ' (đã tự khép kín)' : ''}; đất giao thông = tổng − các loại đất còn lại.`);
    const hatch = both(sum.gtHatchHtHa, sum.gtHatchQhHa);
    if (hatch) notes.push(`<b>(Lưu ý: Đất giao thông theo hatch đo được là ${hatch})</b>`);
    const over = both(sum.overHtHa, sum.overQhHa);
    if (over) notes.push(`Các loại đất trong ranh cộng lại vượt diện tích ranh (${over}) do lô chồng nhau, đất giao thông tạm ghi 0.`);
  }
  notes.push(sum.dcCopied
    ? 'Chưa có hồ sơ điều chỉnh cục bộ đã duyệt: cột ĐC cục bộ bằng cột Quy hoạch, tăng/giảm = 0.'
    : `${fmtNum(session.adjustN || 0)} hồ sơ điều chỉnh cục bộ đã duyệt. Cột ĐC cục bộ là quy hoạch sau khi áp lần lượt các hồ sơ (cũ trước, mới sau). Tăng/giảm = ĐC cục bộ − Quy hoạch.`);
  return notes.map(t => `<div class="review-note">${t}</div>`).join('');
}

function deltaHtml(v) {
  const n = Number(v) || 0;
  if (Math.abs(n) < 0.05) return '<td class="c-muted lu-delta">0</td>';
  return `<td class="${n > 0 ? 'c-green' : 'c-red'} lu-delta">${n > 0 ? '+' : '−'}${haCell(Math.abs(n))}</td>`;
}

function landNums(r, viewDelta = false) {
  return `<td>${haCell(r.htHa)}</td><td>${pctTxt(r.htPct)}</td><td>${haCell(r.qhHa)}</td><td>${pctTxt(r.qhPct)}</td><td>${haCell(r.dcHa)}</td><td>${pctTxt(r.dcPct)}</td>${viewDelta ? deltaHtml(viewDeltaOf(r.qhHa, r.htHa)) : deltaHtml(r.deltaHa)}`;
}

const viewDeltaOf = (qh, ht) => Math.round(((Number(qh) || 0) - (Number(ht) || 0)) * 10) / 10;

function landPlanShort() {
  if (session.kind === 'QHC') return 'QHC';
  return /qhct|quy hoach chi tiet/.test(fold(session.project || '')) ? 'QHCT' : 'QHPK';
}

// Dạng gọn (thông tin đồ án): Tăng/giảm = Quy hoạch − Hiện trạng (ha). Bảng thẩm định đầy đủ giữ ĐC cục bộ − Quy hoạch.
function landTableHtml(viewDelta = false) {
  const table = LANDUSE_TABLES[session.kind];
  const sum = landUseSummary(session.lots, session.kind, { boundaryM2: session.boundaryM2, dcLots: session.dcLots || null, pad: session.pad !== false && !session.htStats, htHatch: !!session.htStats });
  const body = sum.rows.map(r => {
    if (r.kind === 'section') {
      return `<tr class="lu-section"><td>${r.section}</td><td colspan="2">${escapeHtml(r.label)}</td>${landNums(r, viewDelta)}</tr>`;
    }
    const key = `land:${r.key}`;
    return `<tr class="lu-row${r.sub ? ' lu-sub' : ''}${r.part ? ' lu-part' : ''}${r.undetermined ? ' lu-undet' : ''}${focusKey === key ? ' on' : ''}" data-focus="${key}" title="${escapeHtml(landRowTitle(r, sum))}">
      <td>${r.stt}</td><td>${escapeHtml(r.label)}</td>
      <td class="lu-code" title="${r.code ? `Tên phân lớp TT16: ${escapeHtml(r.code)}. ` : ''}Bản đồ: thu nhỏ tô màu viền ô, phóng to (zoom ≥ ${TT16_PATTERN_ZOOM}) tô hoa văn TT16">${swatchHtml(r)}${escapeHtml(r.sym || '')}</td>
      ${landNums(r, viewDelta)}</tr>`;
  }).join('');
  const totalLabel = sum.sections.length ? `TỔNG CỘNG (${sum.sections.join(' + ')})` : 'TỔNG CỘNG';
  const pct100 = (v) => (v > 0 ? '100' : '');
  return `<h4 title="${escapeHtml(table.title)}">Bảng tổng hợp sử dụng đất — ${escapeHtml(landPlanShort())}</h4>
    <div class="ward-table-scroll-container"><table class="ward-table review-landuse">
      <thead>
        <tr><th rowspan="2">TT</th><th rowspan="2">${session.kind === 'QHC' ? 'Loại chức năng sử dụng đất' : 'Chức năng ô phố / ô đất'}</th><th rowspan="2" class="lu-code">Ký hiệu</th><th colspan="2">Hiện trạng</th><th colspan="2">Quy hoạch</th><th colspan="2" title="Quy hoạch sau các hồ sơ điều chỉnh cục bộ đã duyệt. Chưa có hồ sơ thì bằng cột Quy hoạch.">ĐC cục bộ</th><th rowspan="2" class="lu-delta" title="${viewDelta ? 'Quy hoạch − Hiện trạng (ha)' : 'ĐC cục bộ − Quy hoạch (ha)'}">Tăng/giảm</th></tr>
        <tr><th>ha</th><th>%</th><th>ha</th><th>%</th><th>ha</th><th>%</th></tr>
      </thead>
      <tbody>${body}
        <tr class="lu-total"${sum.byBoundary ? ' title="Diện tích theo ranh đồ án"' : ''}><td></td><td colspan="2">${totalLabel}</td><td>${haCell(sum.totalHT)}</td><td>${pct100(sum.totalHT)}</td><td>${haCell(sum.totalQH)}</td><td>${pct100(sum.totalQH)}</td><td>${haCell(sum.totalDC)}</td><td>${pct100(sum.totalDC)}</td>${deltaHtml(viewDelta ? viewDeltaOf(sum.totalQH, sum.totalHT) : sum.totalDeltaHa)}</tr>
      </tbody>
    </table></div>${landNotesHtml(sum)}`;
}

function askHtml() {
  const asks = askLayers();
  if (!asks.length || session.pendingId) return '';
  const choices = landChoices(session.kind);
  const head = session.saved
    ? `Layer chưa nhận diện được (${asks.length}) — chọn đầu mục để tính (chỉ trong lần xem này)`
    : `Layer chưa đúng TT16 (${asks.length}) — chọn đầu mục`;
  return `<div class="review-card review-ask"><b class="review-card-title" title="Tô đen trên bản đồ, tạm tính vào dòng Chưa xác định — chọn đầu mục sử dụng đất cho từng layer">${ico('alert')}${head}</b><div class="review-ask-list">${asks.map(r => {
    const cur = session.layerChoice.get(r.layer) || '';
    const opts = [`<option value="">Chọn đầu mục…</option>`]
      .concat(choices.map(c => `<option value="${c.key}"${cur === c.key ? ' selected' : ''}>${escapeHtml(c.label)}</option>`))
      .concat(`<option value="skip"${cur === 'skip' ? ' selected' : ''}>Không tính (không phải đất quy hoạch)</option>`);
    const key = `ask:${r.layer}`;
    return `<div class="review-ask-item${focusKey === key ? ' on' : ''}" data-focus="${escapeHtml(key)}">
      <span class="review-ask-name">${ico('locate')}${escapeHtml(r.layer)} <small>(${[...r.phases].join(' + ')} · ${r.n} hatch · ${fmtNum(Math.round(r.area))} m²)</small></span>
      <select data-layer="${escapeHtml(r.layer)}">${opts.join('')}</select>
    </div>`;
  }).join('')}</div></div>`;
}

function pctCell(pct) {
  if (pct == null) return '<span class="c-muted">—</span>';
  return `<b class="${pct >= 100 ? 'c-green' : 'c-red'}">${fmtNum(pct)}%</b>`;
}

const QCVN_HEAD = `<thead><tr><th></th><th>Loại hạ tầng / Tên công trình</th><th>Diện tích (m²)</th><th>Chỉ tiêu (m²/người)</th>
  <th title="Dòng nhóm: chỉ tiêu × dân số quy hoạch. Dòng công trình: diện tích tối thiểu mỗi công trình">Tổng nhu cầu (m²)</th>
  <th>Số lượng (công trình)</th><th title="Dòng nhóm: diện tích / tổng nhu cầu. Dòng công trình: đạt / chưa đạt diện tích tối thiểu">Đánh giá quy mô (%)</th>
  <th>Đánh giá độ phủ (%)</th>
  <th title="Ước tính: mật độ bình quân (dân số quy hoạch / diện tích đất ở) × đất ở ngoài bán kính. Cộng với dân số được phục vụ bằng dân số quy hoạch.">Chưa tiếp cận</th></tr></thead>`;

// Tên công trình trong danh sách xổ xuống: tên theo quyết định (Chợ, Trường Mầm non…) hoặc tên dòng, đánh số theo thứ tự lô
function memberName(lot) {
  return lot.displayName || `${DECISION_NAME[lot.decision] || rowLabel(lot.scoreKey)}`;
}

const MIN_SIZE_TITLE = 'Quy mô tối thiểu mỗi công trình theo QCVN 01:2026/BXD (cùng ngưỡng bảng chi tiết phường)';

/** Đánh giá quy mô tối thiểu của 1 công trình (cột Đánh giá quy mô của dòng công trình) */
function minVerdictHtml(lot) {
  const min = rowMinSize(lot.scoreKey);
  if (!min) return '<span class="c-muted">—</span>';
  const pct = Math.round(scoreArea(lot) / min * 1000) / 10;
  const title = `${MIN_SIZE_TITLE}: ${fmtNum(min)} m² · đạt ${fmtNum(pct)}%`;
  return scoreArea(lot) >= min
    ? `<b class="c-green" title="${title}">Đạt QM tối thiểu</b>`
    : `<span class="min-size-warn" title="${title}">${ico('alert')}Chưa đạt (${fmtNum(pct)}%)</span>`;
}

/** Số công trình dưới quy mô tối thiểu / số công trình có ngưỡng của dòng (dòng cộng bỏ qua để khỏi đếm đôi) */
function minSizeSummary(row) {
  if (row.sumOf) return '';
  const checked = row.members.filter(p => rowMinSize(p.scoreKey) > 0);
  const below = checked.filter(p => minSizeWarn(p)).length;
  return below ? `<br><span class="min-size-warn" title="${MIN_SIZE_TITLE}">${ico('alert')}${below}/${checked.length} dưới QM tối thiểu</span>` : '';
}

function memberRowsHtml(row) {
  const open = session.openRows.has(row.key);
  return `</tbody><tbody data-members="${row.key}"${open ? '' : ' hidden'}>${row.members.map(p => {
    const min = rowMinSize(p.scoreKey);
    return `<tr class="wt-sub${focusKey === `lot:${p.id}` ? ' on' : ''}" data-focus="lot:${p.id}">
      <td>-</td>
      <td><button type="button" class="link-btn" data-zoom-lot="${p.id}" title="${p.pointName ? 'Tên theo công trình đã có trong dữ liệu nằm trong lô. ' : ''}Zoom tới công trình">${escapeHtml(memberName(p))}</button></td>
      <td>${fmtNum(Math.round(scoreArea(p)))}</td>
      <td>-</td>
      <td${min ? ` title="Diện tích tối thiểu mỗi công trình (${MIN_SIZE_TITLE})"` : ''}>${min ? `≥ ${fmtNum(min)}` : '-'}</td>
      <td>-</td>
      <td>${minVerdictHtml(p)}</td>
      <td>-</td>
      <td>-</td>
    </tr>`;
  }).join('')}</tbody><tbody>`;
}

const pad2 = (n) => String(n).padStart(2, '0');

function scoreTableTitle(scored) {
  const head = `Bảng thẩm định ${LANDUSE_TABLES[session.kind].short} theo QCVN 01:2026/BXD`;
  return session.kind === 'QHC'
    ? `${head} - Đánh giá hạ tầng cấp đô thị.`
    : `${head} - Đánh giá hạ tầng cấp đơn vị ở: ${pad2(scored.units)} đơn vị ở.`;
}

function scoreTableHtml(scored) {
  const body = [];
  scored.rows.forEach(row => {
    const count = row.perUnit && scored.units > 0 ? `${row.count} / ${scored.units}` : fmtNum(row.count);
    const key = `score:${row.key}`;
    const open = session.openRows.has(row.key);
    const toggle = row.members.length
      ? ` <button type="button" class="sub-toggle" data-members-toggle="${row.key}" aria-expanded="${open}" aria-label="Hiện/ẩn danh sách công trình">${open ? '▲' : '▼'}</button>`
      : '';
    body.push(`<tr class="wt-main${focusKey === key ? ' on' : ''}" data-focus="${key}" title="Bấm để xem các lô và bán kính phục vụ">
      <td></td><td>${escapeHtml(row.label)}${toggle}</td>
      <td>${fmtNum(row.area)}</td>
      <td>${row.quota > 0 ? fmtNum(row.quota) : '—'}</td>
      <td>${row.demand ? fmtNum(row.demand) : '—'}</td>
      <td>${count}</td>
      <td>${pctCell(row.scalePct)}${minSizeSummary(row)}</td>
      <td>${row.members.length ? pctCell(row.coverPct) : '<span class="c-muted">—</span>'}</td>
      <td>${row.peopleUnserved != null ? fmtNum(row.peopleUnserved) : '<span class="c-muted">—</span>'}</td>
    </tr>`);
    if (row.members.length) body.push(memberRowsHtml(row));
  });
  const thpt = session.kind === 'QHPK' && Number(session.popQH) > THPT_POP_MIN ? ` · gồm trường THPT (dân số trên ${fmtNum(THPT_POP_MIN)} người)` : '';
  return `<h4 title="Lớp quy hoạch${thpt}">${escapeHtml(scoreTableTitle(scored))}</h4>
    <div class="ward-table-scroll-container"><table class="ward-table review-score">${QCVN_HEAD}<tbody>${body.join('')}</tbody></table></div>`;
}

function computeScore() {
  const qhLots = session.lots.filter(l => l.phase === 'QH' && usable(l) && !l.ask);
  const scored = scoreRows(qhLots, session.popQH, session.kind);
  const seq = {};
  scored.planned.forEach(p => {
    if (p.pointName) { p.displayName = p.pointName; return; }
    const base = DECISION_NAME[p.decision] || rowLabel(p.scoreKey);
    seq[base] = (seq[base] || 0) + 1;
    p.displayName = `${base} ${seq[base]}`;
  });
  const housingFeature = unionAll(scored.housing.map(featureOf));
  const coverEntry = (state.projectCatalog || []).find(p => p && p.tenQH === session.project);
  const coverLots = cachedLots(session.project);
  const coverPop = { qh: session.popQH, ht: session.popHT };
  scored.rows.forEach(row => {
    row.coverPct = row.members.some(p => p.radius > 0) ? coverPct(row.members, housingFeature) : null;
    row.peopleServed = null;
    row.peopleUnserved = null;
    if (!coverEntry?.boundary || row.sumOf || !(Number(row.radius) > 0)) return;
    const stats = computeProjectCover({
      boundary: coverEntry.boundary,
      lots: coverLots,
      typeKey: row.key,
      pop: coverPop,
      label: row.label
    });
    if (!stats) return;
    row.peopleServed = stats.peopleServed;
    row.peopleUnserved = stats.peopleUnserved;
  });
  scored.control = newLandControl(session.lots, session.kind, session.popHT, session.popQH);
  session.scored = scored;
  return scored;
}

const haOf = (m2) => fmtNum(Math.round(m2 / 100) / 100);
const capFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function controlVerdict(ctl) {
  if (ctl.ratio == null) return '<span class="c-muted">—</span>';
  return ctl.pass == null
    ? '<span class="c-muted">Tham khảo</span>'
    : `<b class="${ctl.pass ? 'c-green' : 'c-red'}">${ctl.pass ? 'Đạt' : 'Vượt'} (≤ ${ctl.max} m²/người)</b>`;
}

/** Thẻ gọn trên hàng đầu của bảng thẩm định: đất ở HT / giữ lại / mới và chỉ tiêu bình quân */
function controlCardHtml(ctl) {
  const label = capFirst(ctl.landLabel);
  return `<div class="review-card review-ctl">
    <div class="review-card-title">${ico('chart')}Kiểm soát ${escapeHtml(ctl.landLabel)} mới</div>
    <div class="review-kv">
      <span title="File HT">${label} HT</span><span>${session.files.HT ? `<b>${haOf(ctl.currentArea)}</b> ha` : '—'}</span>
      <span title="File QH, layer HT_…">Giữ lại (OHT)</span><span><b>${haOf(ctl.existingArea)}</b> ha</span>
      <span title="File QH, layer QHDD_ / QHDH_ / QH_…">Đất ở mới (OQH)</span><span><b>${haOf(ctl.newArea)}</b> ha</span>
      <span title="Đất ở mới / dân số mới tăng thêm">Bình quân mới</span><span>${ctl.ratio != null ? `<b>${fmtNum(ctl.ratio)}</b> m²/người · ` : ''}${controlVerdict(ctl)}</span>
    </div>
  </div>`;
}

// Cỡ bảng thẩm định: 'min' chỉ còn thanh tiêu đề, 'normal' nửa dưới màn hình, 'max' phủ toàn màn hình
let hostSize = 'normal';

function sizeBtnsHtml() {
  const min = hostSize === 'min', max = hostSize === 'max';
  return `<button type="button" class="bp-btn bp-icon review-size-min${min ? ' up' : ''}" data-host-size="${min ? 'normal' : 'min'}" title="${min ? 'Mở lại bảng' : 'Thu nhỏ bảng (chỉ giữ thanh tiêu đề, bản đồ toàn màn hình)'}">${ico('chev-right')}</button>
    <button type="button" class="bp-btn bp-icon" data-host-size="${max ? 'normal' : 'max'}" title="${max ? 'Thu về nửa màn hình' : 'Phóng to bảng toàn màn hình'}">${ico(max ? 'minimize' : 'maximize')}</button>`;
}

function setHostSize(size) {
  hostSize = size;
  document.body.classList.toggle('review-min', size === 'min');
  document.body.classList.toggle('review-max', size === 'max');
  if (session?.view) renderHost();
  document.querySelectorAll('#projectReviewHost .review-head-btns').forEach(box => {
    box.querySelectorAll('[data-host-size]').forEach(b => b.remove());
    box.querySelector('#btnReviewClose')?.insertAdjacentHTML('beforebegin', sizeBtnsHtml());
  });
  map?.invalidateSize({ pan: false });
  planMap?.invalidateSize({ pan: false });
}

/** Bảng kiểm soát dân số mới và chỉ tiêu đất đơn vị ở mới bình quân (hồ sơ đã gửi, PDF) */
function controlTableHtml(ctl) {
  const label = capFirst(ctl.landLabel);
  const ha = haOf;
  const verdict = controlVerdict(ctl);
  const row = (name, value, note = '') => `<tr class="wt-main"><td></td><td>${name}</td><td>${value}</td><td>${note}</td></tr>`;
  return `<h4>Kiểm soát dân số mới và ${escapeHtml(ctl.landLabel)} mới</h4>
    <div class="ward-table-scroll-container"><table class="ward-table review-control">
      <thead><tr><th></th><th>Chỉ tiêu</th><th>Giá trị</th><th>Đánh giá</th></tr></thead>
      <tbody>
        ${row('Dân số hiện trạng', `${fmtNum(session.popHT)} người`)}
        ${row('Dân số quy hoạch', `${fmtNum(session.popQH)} người`)}
        ${row('Dân số mới tăng thêm', `<b>${fmtNum(ctl.newPop)} người</b>`, '= QH − HT')}
        ${row(`${label} hiện trạng`, session.files.HT ? `${ha(ctl.currentArea)} ha` : '—', 'File HT')}
        ${row(`${label} hiện trạng theo QH (OHT)`, `${ha(ctl.existingArea)} ha`, 'File QH, layer HT_…')}
        ${row(`${label} mới (OQH)`, `${ha(ctl.newArea)} ha`, 'File QH, layer QHDD_ / QHDH_ / QH_…')}
        ${row(`Chỉ tiêu ${escapeHtml(ctl.landLabel)} mới bình quân`, ctl.ratio != null ? `<b>${fmtNum(ctl.ratio)} m²/người</b>` : '—', verdict)}
      </tbody>
    </table></div>`;
}

function actionsHtml(open) {
  if (session.saved) {
    return `<div class="review-foot review-noprint">
      <span>Tính từ các lô đã lưu của đồ án (lớp sử dụng đất hiện trạng / quy hoạch). Chỉ xem — không ghi Sheet; dân số nhập ở đây lưu trên máy này.</span>
      <button type="button" class="bp-btn" id="btnReviewHosoAdd" title="Mở Đề xuất › Bổ sung checklist PDF/capacity (không thay dossier CAD)">${ico('plus')}Checklist Bổ sung</button>
    </div>`;
  }
  if (session.pendingId) {
    return `<div class="review-foot review-noprint">
      <span>Hồ sơ chờ duyệt${session.sender ? ` · người gửi: <b>${escapeHtml(session.sender)}</b>` : ''}. Phê duyệt: mở Batch TT16 để khớp công trình rồi ghi Sheet (Ten_QH = <b>${escapeHtml(session.project)}</b>). Checklist Bổ sung dùng khi chỉ cần PDF/capacity.</span>
      <button type="button" class="bp-btn" id="btnReviewHosoAdd" title="Mở Đề xuất › Bổ sung (checklist)">${ico('plus')}Checklist Bổ sung</button>
      <button type="button" class="bp-btn rej" id="btnReviewReject">${ico('close')}Từ chối</button>
      <button type="button" class="bp-btn review-approve" id="btnReviewApprove">${ico('check')}Phê duyệt & ghi Sheet</button>
    </div>`;
  }
  const blocked = open.layers || open.lots;
  return `<div class="review-foot review-noprint">
    ${blocked ? `<span class="c-orange">Còn ${open.layers ? `${open.layers} layer chưa rõ đầu mục` : ''}${open.layers && open.lots ? ' và ' : ''}${open.lots ? `${open.lots} lô chưa xác nhận` : ''} — xử lý trước khi chuyển phê duyệt.</span>` : '<span>Kết quả chưa cộng vào bảng phường xã. Chuyển phê duyệt: hồ sơ vào hàng chờ, Admin duyệt rồi mới ghi Sheet.</span>'}
    <input type="text" id="reviewSender" maxlength="80" placeholder="Người gửi / đơn vị (tùy chọn)" value="${escapeHtml(session.sender || '')}">
    <button type="button" class="bp-btn" id="btnReviewHosoAdd" title="Mở Đề xuất › Bổ sung checklist (không thay dossier CAD)">${ico('plus')}Checklist Bổ sung</button>
    <button type="button" class="bp-btn rej" id="btnReviewCancel">${ico('close')}Hủy bỏ</button>
    <button type="button" class="bp-btn review-approve" id="btnReviewSend"${blocked || sending ? ' disabled' : ''}>${ico('send')}Chuyển phê duyệt</button>
    ${isAdmin() ? `<button type="button" class="bp-btn" id="btnReviewApprove"${blocked ? ' disabled' : ''} title="Admin: ghi thẳng vào Sheet, không qua hàng chờ">${ico('check')}Phê duyệt ngay</button>` : ''}
  </div>`;
}

function renderHost() {
  const host = $('projectReviewHost');
  if (!host || !session) return;
  const scored = computeScore();
  document.body.classList.toggle('project-view', !!session.view);
  if (session.view) { renderView(host, scored); return; }
  destroyViewChart();
  const open = unresolved();
  const table = LANDUSE_TABLES[session.kind];
  const htN = session.lots.filter(l => l.phase === 'HT').length;
  const qhN = session.lots.filter(l => l.phase === 'QH').length;
  const housingNote = scored.housingArea > 0
    ? `Đất ở quy hoạch (${session.kind === 'QHC' ? 'đơn vị ở + hỗn hợp' : 'nhóm nhà ở + hỗn hợp'}) ${fmtNum(scored.housingArea)} m². Độ phủ = phần đất ở nằm trong bán kính phục vụ tính từ tâm lô.`
    : `Chưa có lô đất ở quy hoạch (${session.kind === 'QHC' ? 'DAT_DD_Donvio, DAT_DD_Honhop' : 'DAT_O_Nhomnhao, DAT_O_Honhop_Nhomo'}) — cột độ phủ để trống.`;
  const level = session.kind === 'QHC'
    ? 'Cấp đô thị (bảng A)'
    : `Cấp đơn vị ở (bảng B${Number(session.popQH) > THPT_POP_MIN ? ' + THPT' : ''}) · <b>${scored.units}</b> đơn vị ở`;
  const fileCell = (name, n) => (name ? `<b title="${escapeHtml(name)}">${escapeHtml(name)}</b><em>${n} lô</em>` : `<i class="c-muted">${session.saved ? 'chưa có lớp' : 'không có file'}</i>`);
  const popInput = (ph) => `<input type="number" class="review-pop" data-pop="${ph}" min="0" step="100" inputmode="numeric" placeholder="nhập" value="${session[`pop${ph}`] > 0 ? session[`pop${ph}`] : ''}" title="Dân số ${ph === 'HT' ? 'hiện trạng trong phạm vi đồ án' : 'quy hoạch dự báo của đồ án'} (người)">`;
  const popHtCell = session.saved
    ? popInput('HT')
    : `<b>${session.popHT > 0 ? fmtNum(session.popHT) : '—'}</b>`;
  const popQhExtra = session.popQH > 0 ? ` <b class="c-green" title="Dân số quy hoạch − hiện trạng">(+${fmtNum(scored.control.newPop)})</b>` : '';
  const popQhCell = session.saved
    ? `${popInput('QH')}${popQhExtra}`
    : `<b>${fmtNum(session.popQH)}</b>${popQhExtra}`;
  const popHint = session.saved && !(session.popQH > 0)
    ? '<small class="review-card-foot c-orange">Nhập dân số quy hoạch để tính tổng nhu cầu, số đơn vị ở và % đạt chỉ tiêu.</small>'
    : '';
  const scrollTop = host.scrollTop;
  host.innerHTML = `<div id="projectReviewSheet" class="review-sheet">
    <div class="bp-part-head review-head">
      <b class="bp-part-title">${session.saved ? 'THÔNG TIN' : 'THẨM ĐỊNH'} ${escapeHtml(table.short)} · ${escapeHtml(session.project)}</b>
      <div class="review-head-btns review-noprint">
        ${session.saved ? `<button type="button" class="bp-btn" data-pv-compact title="Về dạng gọn trong panel dưới: cơ cấu sử dụng đất và 2 bảng">${ico('minimize')}Dạng gọn</button>` : ''}
        <label class="review-toggle"><input type="checkbox" data-show="HT"${show.HT ? ' checked' : ''}>Hiện trạng</label>
        <label class="review-toggle"><input type="checkbox" data-show="QH"${show.QH ? ' checked' : ''}>Quy hoạch</label>
        <label class="review-toggle" title="Lô đất ngoài nhóm hạ tầng của đồ án đã lưu, giao với khung nhìn (file trên bucket; đồ án cũ vẫn đọc được tới khi chuyển xong)"><input type="checkbox" data-show-land${state.showLand ? ' checked' : ''}>Đồ án đã lưu</label>
        <button type="button" class="bp-btn${isSplitOn() ? ' on' : ''}" id="btnReviewCompare" title="Chia đôi màn hình: hiện trạng bên trái, quy hoạch bên phải">${ico('compare')}Chia đôi</button>
        <button type="button" class="bp-btn" id="btnReviewPrint" title="Lưu bảng thẩm định ra file PDF">${ico('printer')}In PDF</button>
        ${sizeBtnsHtml()}
        <button type="button" class="bp-btn" id="btnReviewClose">${ico('close')}Đóng</button>
      </div>
    </div>
    <div class="review-top">
      <div class="review-card review-info">
        <div class="review-card-title">${ico('info')}${escapeHtml(table.label)}</div>
        <div class="review-kv">
          <span>${session.saved ? 'Lớp HT' : 'File HT'}</span><span class="review-file-cell">${fileCell(session.files.HT, htN)}</span>
          <span>${session.saved ? 'Lớp QH' : 'File QH'}</span><span class="review-file-cell">${fileCell(session.files.QH, qhN)}</span>
          <span title="Dân số trong phạm vi đồ án ở thời điểm lập / điều chỉnh">Dân số hiện trạng</span><span>${popHtCell} <small>người</small></span>
          <span title="Dân số dự báo theo quy hoạch của đồ án; cơ sở tính nhu cầu hạ tầng">Dân số quy hoạch</span><span>${popQhCell} <small>người</small></span>
          <span>Thẩm định</span><span title="${fmtNum(UNIT_POP)} người / đơn vị ở, làm tròn lên">${level}</span>
        </div>
        ${popHint}<small class="review-card-foot">${housingNote}</small>
      </div>
      ${controlCardHtml(scored.control)}
      ${askHtml()}
      ${session.pendingId || session.saved ? '' : decisionHtml()}
    </div>
    <div class="review-cols">
      <div class="review-col review-col-land">${landTableHtml()}</div>
      <div class="review-col">${scoreTableHtml(scored)}</div>
    </div>
    ${actionsHtml(open)}
  </div>`;
  host.scrollTop = scrollTop;
}

// ============================ XEM GỌN ĐỒ ÁN ĐÃ LƯU (PANEL DƯỚI) ============================
// Cùng bố cục panel dưới của phường: trái donut cơ cấu sử dụng đất (vòng ngoài QH, trong HT), phải 2 bảng đồ án;
// nút cuối thanh tiêu đề thoát về xem theo đơn vị hành chính. Bảng đầy đủ (thẻ, chọn đầu mục layer…) vẫn mở được.

let viewChart = null;
function destroyViewChart() {
  if (viewChart) viewChart.destroy();
  viewChart = null;
}

function viewStatsHtml(sum, scored) {
  const ctl = scored.control;
  const col = (top, bottom) => `<div class="hs-col"><div class="hs-cell">${top}</div><div class="hs-cell hs-qh">${bottom}</div></div>`;
  const popInput = (ph) => `<input type="number" class="review-pop" data-pop="${ph}" min="0" step="100" inputmode="numeric" placeholder="nhập" value="${session[`pop${ph}`] > 0 ? session[`pop${ph}`] : ''}">`;
  const lots = (ph) => fmtNum(session.lots.filter(l => l.phase === ph).length);
  const area = (v) => (v > 0 ? haCell(v) : '—');
  const verdict = ctl.ratio == null || ctl.pass == null ? '' : ctl.pass ? 'c-green' : 'c-red';
  const unitCell = session.kind === 'QHC'
    ? wardStatHtml('Thẩm định', 'cấp đô thị', '', 'Bảng A: hạ tầng cấp đô thị')
    : wardStatHtml('Đơn vị ở', fmtNum(scored.units), '', `${fmtNum(UNIT_POP)} người / đơn vị ở, làm tròn lên`);
  return col(
    wardStatHtml('Dân số HT', popInput('HT'), 'người', 'Dân số hiện trạng — nhập để tính, lưu trên máy này'),
    wardStatHtml('Dân số QH', popInput('QH'), 'người', 'Dân số quy hoạch — nhập để tính tổng nhu cầu, số đơn vị ở và % đạt chỉ tiêu')
  ) + col(
    wardStatHtml('Diện tích HT', area(sum.totalHT), 'ha', sum.byBoundary ? 'Theo ranh đồ án' : 'Tổng các lô'),
    wardStatHtml('Diện tích QH', area(sum.totalQH), 'ha', sum.byBoundary ? 'Theo ranh đồ án' : 'Tổng các lô')
  ) + col(
    wardStatHtml('Lô HT', lots('HT'), 'lô', 'Lớp sử dụng đất hiện trạng'),
    wardStatHtml('Lô QH', lots('QH'), 'lô', 'Lớp sử dụng đất quy hoạch')
  ) + col(
    wardStatHtml('Dân số tăng', session.popQH > 0 ? `+${fmtNum(ctl.newPop)}` : '—', 'người', 'Dân số QH − dân số HT'),
    unitCell
  ) + col(
    wardStatHtml(`${capFirst(ctl.landLabel)} mới`, haOf(ctl.newArea), 'ha', 'File QH, layer QHDD_ / QHDH_ / QH_…'),
    wardStatHtml('Bình quân mới', ctl.ratio != null ? `<span class="${verdict}">${fmtNum(ctl.ratio)}</span>` : '—', 'm²/người',
      ctl.max ? `Đất ở mới / dân số mới tăng thêm, chỉ tiêu ≤ ${ctl.max} m²/người` : 'Đất ở mới / dân số mới tăng thêm')
  );
}

function viewLegendHtml(tops) {
  if (!tops.length) return '<div class="pv-empty">Chưa có lô sử dụng đất</div>';
  return `<div class="pie-legend-row pie-legend-head"><span>Loại đất</span><span>Hiện trạng</span><span>Quy hoạch</span></div>`
    + tops.slice().sort((a, b) => b.qhHa - a.qhHa || b.htHa - a.htHa).map(r => {
      const key = `land:${r.key}`;
      const d = r.qhPct - r.htPct;
      const qhCls = r.htHa > 0 && d >= 0.1 ? 'c-green' : (r.htHa > 0 && d <= -0.1 ? 'c-red' : 'c-cyan');
      return `<div class="pie-legend-row${focusKey === key ? ' on' : ''}" data-focus="${key}" title="${escapeHtml(r.label)}: HT ${haCell(r.htHa) || 0} ha → QH ${haCell(r.qhHa) || 0} ha. Bấm để xem các lô trên bản đồ">
        <span class="pie-legend-name"><i class="pie-dot" style="background:${r.tone};"></i><span class="pie-legend-text">${escapeHtml(r.label)}</span></span>
        <b class="c-cyan">${r.htHa > 0 ? `${fmtNum(r.htPct)}%` : '–'}</b><b class="${qhCls}">${r.qhHa > 0 ? `${fmtNum(r.qhPct)}%` : '–'}</b>
      </div>`;
    }).join('');
}

function drawViewChart(tops) {
  destroyViewChart();
  const canvas = $('pvLandChart');
  if (!canvas || typeof Chart === 'undefined' || !tops.length) return;
  const colors = tops.map(r => r.tone);
  const ring = (label, ha, pct) => ({ label, data: tops.map(ha), pct: tops.map(pct), backgroundColor: colors, borderWidth: 1, borderColor: 'rgba(15, 23, 42, 0.8)' });
  viewChart = new Chart(canvas.getContext('2d'), {
    type: 'doughnut',
    data: {
      labels: tops.map(r => r.label),
      datasets: [ring('Quy hoạch', r => r.qhHa, r => r.qhPct), ring('Hiện trạng', r => r.htHa, r => r.htPct)]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 300 },
      layout: { padding: 0 },
      cutout: '58%',
      onClick: (e, hits) => { if (hits[0]) focusRow(`land:${tops[hits[0].index].key}`, true); },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (c) => ` ${c.dataset.label} – ${c.label}: ${HA_FORMAT.format(c.raw)} ha (${fmtNum(c.dataset.pct[c.dataIndex] || 0)}%)` } }
      }
    }
  });
}

function renderView(host, scored) {
  const table = LANDUSE_TABLES[session.kind];
  const sum = landUseSummary(session.lots, session.kind, { boundaryM2: session.boundaryM2, pad: session.pad !== false && !session.htStats, htHatch: !!session.htStats });
  const tops = sum.rows.filter(r => r.kind === 'row' && !r.sub && (r.htHa > 0 || r.qhHa > 0));
  const ward = state.selectedWard && state.selectedWard !== CITY_NAME ? state.selectedWard : null;
  const max = hostSize === 'max';
  const asks = askLayers().length;
  const scroll = [...host.querySelectorAll('.pv-col')].map(el => el.scrollTop);
  host.innerHTML = `<div id="projectReviewSheet" class="review-sheet pv-sheet">
    <div class="bp-part pv-part1">
      <div class="bp-part-head">
        <div class="bp-title-wrap">
          <b class="bp-part-title">CƠ CẤU SỬ DỤNG ĐẤT</b>
          <span class="bp-part-note">HT ${sum.totalHT > 0 ? `${haCell(sum.totalHT)} ha` : '—'} → QH ${sum.totalQH > 0 ? `${haCell(sum.totalQH)} ha` : '—'}</span>
        </div>
      </div>
      <div class="bp-pie-inner">
        <div class="pie-chart-wrap"><canvas id="pvLandChart"></canvas></div>
        <div class="pv-legend">${viewLegendHtml(tops)}</div>
      </div>
    </div>
    <div class="bp-part pv-part2">
      <div class="bp-part-head">
        <div class="bp-title-wrap">
          <b class="bp-part-title">THÔNG TIN ĐỒ ÁN · ${escapeHtml(table.short)}</b>
          <span class="pv-name" title="${escapeHtml(session.project)}">${escapeHtml(session.project)}</span>
        </div>
        <div class="bp-head-stats hs-units pv-stats">${viewStatsHtml(sum, scored)}</div>
        <div class="bp-actions review-noprint">
          <button type="button" class="bp-btn bp-icon${isSplitOn() ? ' on' : ''}" id="btnReviewCompare" title="Chia đôi màn hình: hiện trạng bên trái, quy hoạch bên phải" aria-label="Chia đôi màn hình">${ico('compare')}</button>
          <button type="button" class="bp-btn bp-icon" data-pv-full title="Bảng đầy đủ: thông tin lớp, kiểm soát đất ở mới, chọn đầu mục layer chưa nhận diện" aria-label="Bảng đầy đủ">${ico('table')}</button>
          <button type="button" class="bp-btn bp-icon" id="btnReviewPrint" title="Lưu thông tin đồ án ra file PDF" aria-label="In PDF">${ico('printer')}</button>
          <button type="button" class="bp-btn bp-icon" data-host-size="${max ? 'normal' : 'max'}" title="${max ? 'Thu về panel dưới' : 'Phóng to toàn màn hình'}" aria-label="${max ? 'Thu về panel dưới' : 'Phóng to toàn màn hình'}">${ico(max ? 'minimize' : 'maximize')}</button>
          <button type="button" class="bp-btn bp-icon" data-pv-collapse title="Thu gọn bảng phía dưới" aria-label="Thu gọn bảng phía dưới">${ico('chevs-down')}</button>
          <button type="button" class="bp-btn pv-exit" data-pv-exit title="Thoát thông tin đồ án, về xem theo đơn vị hành chính">${ico('undo')}<span>${escapeHtml(ward || 'Toàn thành phố')}</span></button>
        </div>
      </div>
      <div class="bp-part-body pv-body">
        ${asks ? `<div class="pv-note c-orange">${ico('alert')}${asks} layer chưa nhận diện được, tạm tính vào «Chưa xác định» — mở Bảng đầy đủ để chọn đầu mục.</div>` : ''}
        <div class="review-cols pv-cols">
          <div class="review-col review-col-land pv-col">${landTableHtml(true)}</div>
          <div class="review-col pv-col">${scoreTableHtml(scored)}</div>
        </div>
      </div>
    </div>
  </div>`;
  host.querySelectorAll('.pv-col').forEach((el, i) => { el.scrollTop = scroll[i] || 0; });
  drawViewChart(tops);
}

// Panel dưới đang thu gọn: nhấp nháy nút mở lại để báo đã có thông tin mới
function hintCollapsedPanel() {
  if (!document.body.classList.contains('bottom-collapsed')) return;
  const btn = $('btnExpandBottomPanel');
  if (!btn) return;
  btn.classList.remove('has-news');
  void btn.offsetWidth;
  btn.classList.add('has-news');
}

/** Panel trục mặc định thu (right-collapsed). Thẩm định cần map rộng như LF — thu panel khi mở, khôi phục khi đóng. */
let panelCollapsedBeforeReview = null;

function openHost() {
  window.dispatchEvent(new Event('qh:review-host-clear'));
  document.body.classList.remove('la-page');
  if (!document.body.classList.contains('project-review')) {
    maxWasOn = document.body.classList.contains('bottom-max');
    if (maxWasOn) setBottomPanelMaximized(false);
    if (panelCollapsedBeforeReview == null) {
      panelCollapsedBeforeReview = document.body.classList.contains('right-collapsed');
    }
    // Giống LF: thu panel trục A–F khi bảng Thẩm định mở (tránh đè sheet / hẹp map).
    if (!document.body.classList.contains('right-collapsed')) {
      document.body.classList.add('right-collapsed');
      document.dispatchEvent(new CustomEvent('qh-title-sync'));
    }
  }
  document.body.classList.add('project-review');
  map?.invalidateSize({ pan: false });
  try { window.__maplibreProto?.map?.resize?.(); } catch { /* */ }
}

function closeReview() {
  window.dispatchEvent(new Event('qh:review-host-clear'));
  document.body.classList.remove('la-page');
  if (hostSize !== 'normal') setHostSize('normal');
  const wasOpen = document.body.classList.contains('project-review');
  const hadSession = !!session;
  infoSeq += 1;
  destroyViewChart();
  document.body.classList.remove('project-review', 'project-view');
  if (wasOpen && maxWasOn) setBottomPanelMaximized(true);
  maxWasOn = false;
  if (wasOpen && panelCollapsedBeforeReview === false) {
    document.body.classList.remove('right-collapsed');
    document.dispatchEvent(new CustomEvent('qh-title-sync'));
  }
  panelCollapsedBeforeReview = null;
  map?.invalidateSize({ pan: false });
  try { window.__maplibreProto?.map?.resize?.(); } catch { /* */ }
  clearMap();
  focusKey = '';
  if (labelsAuto && labelsOverlayOn()) setLabelsOverlay(false);
  labelsAuto = false;
  if (hadSession && state.showLand) setLandVisible(false);
  const host = $('projectReviewHost');
  if (host) host.innerHTML = '';
  session = null;
  setReviewScope(null);
}

/** Có đủ 2 file HT + QH: tự chia đôi màn hình (hiện trạng trái, quy hoạch phải); chỉ 1 file: lật sang bản đồ giai đoạn đó */
function autoCompare(lots) {
  const ht = lots.some(l => l.phase === 'HT');
  const qh = lots.some(l => l.phase === 'QH');
  if (ht && qh) setSplit(true);
  else if (!isSplitOn() && (ht || qh)) setViewMode(qh ? 'QH' : 'HT');
}

function newSession(fields) {
  clearMap();
  focusKey = '';
  show.heat = $('chk_heat')?.checked !== false;
  session = {
    layerChoice: new Map(), decisions: new Map(), reviewId: null, pendingId: null, sender: '', scored: null, dossierText: '',
    queue: null, hitCache: new Map(), openRows: new Set(),
    ...fields
  };
  session.byId = new Map(session.lots.map(l => [l.id, l]));
  applyTags();
  openHost();
  renderHost();
  setReviewScope(reviewScopeOf());
  // Lớp QHC trung tâm đã vẽ trên bản đồ: chỉ mở bảng chỉ tiêu, không vẽ lại vài nghìn lô
  if (session.keepMap) return;
  // Xem gọn: danh sách / ranh đồ án đã phóng tới trước khi tải xong
  if (!session.view) fitTo(allBounds(), 17);
  drawAll(!session.view);
}

// ============================ BƯỚC 1: ĐỌC HỒ SƠ ============================

function togglePanel(on) {
  const panel = $('reviewPanel');
  const btn = $('btnReviewOpen');
  if (!panel) return;
  const next = on == null ? panel.hidden : on;
  panel.hidden = !next;
  btn?.setAttribute('aria-pressed', String(next));
  btn?.classList.toggle('active', next);
  if (next) {
    announceFloat('review');
    renderDrafts();
  }
}

function fileLabel(slot) {
  const input = $(slot === 'HT' ? 'reviewFileHT' : 'reviewFileQH');
  const out = $(slot === 'HT' ? 'reviewFileHTName' : 'reviewFileQHName');
  const f = input?.files && input.files[0];
  if (out) out.textContent = f ? `${f.name} · ${fmtNum(Math.round(f.size / 1024))} KB` : (slot === 'HT' ? 'Chọn HT-<mã>.dxf' : 'Chọn QH-<mã>.dxf');
  if (f) detectKind(f.name);
}

/** Tên file có từ khóa QHPK → QHPK 1/2.000, QHC → QHC 1/10.000 (xét QHPK trước) */
function detectKind(fileName) {
  const name = String(fileName || '').toUpperCase();
  const kind = /QHPK/.test(name) ? 'QHPK' : /QHC/.test(name) ? 'QHC' : '';
  const radio = kind && document.querySelector(`input[name="reviewKind"][value="${kind}"]`);
  if (!radio || radio.checked) return;
  radio.checked = true;
  showToast(`Nhận diện theo tên file: ${LANDUSE_TABLES[kind].label}`, 'info');
}

async function readHatches(file, phase, crs) {
  if (!/\.dxf$/i.test(file.name)) throw new Error(`${file.name}: chỉ nhận file .dxf`);
  if (file.size > REVIEW_MAX_BYTES) throw new Error(`${file.name}: lớn hơn 5 MB`);
  const head = await file.slice(0, 22).text();
  if (head.startsWith('AutoCAD Binary DXF')) throw new Error(`${file.name}: DXF nhị phân chưa hỗ trợ — lưu dạng ASCII`);
  const parsed = parseDxf(await file.text());
  const hatches = parsed.entities.filter(e => e.kind === 'HATCH');
  if (!hatches.length) throw new Error(`${file.name}: không có hatch nào`);
  const built = buildParcels(hatches, { crs });
  if (!built.axes.valid) throw new Error(`${file.name}: tọa độ không nằm trong vùng VN-2000 của Huế — kiểm tra hệ tọa độ`);
  return built.parcels.filter(p => p.polygons && p.polygons.length).map((p, i) => ({
    id: `${phase}${i}`, phase, layer: p.layer, area: p.area, lat: p.lat, lng: p.lng, polygons: p.polygons
  }));
}

async function startReview() {
  const kind = document.querySelector('input[name="reviewKind"]:checked')?.value;
  const popHT = Number($('reviewPopHT')?.value) || 0;
  const popQH = Number($('reviewPopQH')?.value) || 0;
  const fHT = $('reviewFileHT')?.files?.[0] || null;
  const fQH = $('reviewFileQH')?.files?.[0] || null;
  if (!LANDUSE_TABLES[kind]) { showToast('Chọn loại hồ sơ QHC hoặc QHPK', 'error'); return; }
  if (!(popQH > 0)) { showToast('Nhập dân số quy hoạch', 'error'); $('reviewPopQH')?.focus(); return; }
  if (!fQH) { showToast('Thêm file quy hoạch QH-<mã>.dxf', 'error'); return; }
  if (!/^QH[-_\s]/i.test(fQH.name)) { showToast(`File quy hoạch phải đặt tên QH-<mã>.dxf (đang là ${fQH.name})`, 'error'); return; }
  if (fHT && !/^HT[-_\s]/i.test(fHT.name)) { showToast(`File hiện trạng phải đặt tên HT-<mã>.dxf (đang là ${fHT.name})`, 'error'); return; }
  const project = projectOfFile(fQH.name);
  if (fHT && projectOfFile(fHT.name).toLowerCase() !== project.toLowerCase()) {
    showToast(`Hai file khác mã đồ án: ${projectOfFile(fHT.name)} và ${project}`, 'error');
    return;
  }
  if (!project) { showToast('Tên file thiếu mã đồ án (VD QH-ABCD.dxf)', 'error'); return; }
  const btn = $('btnReviewStart');
  if (btn) btn.disabled = true;
  showToast('Đang đọc hatch…');
  await new Promise(r => setTimeout(r, 30));
  try {
    const crs = CRS_PRESETS[$('reviewCrs')?.value] || CRS_PRESETS.HUE_3;
    const lots = [...(fHT ? await readHatches(fHT, 'HT', crs) : []), ...await readHatches(fQH, 'QH', crs)];
    togglePanel(false);
    autoCompare(lots);
    newSession({ kind, project, popHT, popQH, files: { HT: fHT ? fHT.name : '', QH: fQH.name }, lots });
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ============================ BƯỚC 4: CHUYỂN PHÊ DUYỆT ============================

const round6 = (v) => (Array.isArray(v) ? v.map(round6) : Math.round(v * 1e6) / 1e6);

function lotName(lot, idx) {
  if (lot.pointName) return lot.pointName;
  return DECISION_NAME[lot.decision] ? `${DECISION_NAME[lot.decision]} ${session.project} ${idx + 1}` : '';
}

function dossierGeoJson() {
  const scored = session.scored;
  const land = landUseSummary(session.lots, session.kind, { pad: session.pad !== false });
  return {
    type: 'FeatureCollection',
    review: {
      v: 2, kind: session.kind, project: session.project, popHT: session.popHT, popQH: session.popQH, files: session.files,
      units: scored.units, housingArea: scored.housingArea, control: scored.control,
      landuse: land.rows.filter(r => r.kind === 'row').map(r => ({ key: r.key, htHa: r.htHa, qhHa: r.qhHa })),
      rows: scored.rows.map(r => ({ key: r.key, area: r.area, count: r.count, demand: r.demand, scalePct: r.scalePct, coverPct: r.coverPct, peopleUnserved: r.peopleUnserved }))
    },
    features: session.lots.filter(usable).map((lot, idx) => {
      const g = geometryOf(lot);
      const name = lotName(lot, idx);
      return g && {
        type: 'Feature',
        properties: {
          Layer: lot.importLayer,
          LayerGoc: lot.layer,
          GiaiDoan: lot.phase,
          DienTich: Math.round(lot.area * 10) / 10,
          Lat: round6(lot.lat),
          Lng: round6(lot.lng),
          Muc: lot.landKey,
          Chon: session.layerChoice.get(lot.layer) || '',
          QuyetDinh: lot.decision || '',
          ...(name ? { Ten: name } : {})
        },
        geometry: { type: g.type, coordinates: round6(g.coordinates) }
      };
    }).filter(Boolean)
  };
}

function resultSummary() {
  const rated = session.scored.rows.filter(r => r.scalePct != null);
  const passed = rated.filter(r => r.scalePct >= 100).length;
  const level = session.kind === 'QHC' ? 'cấp đô thị' : `${session.scored.units} đơn vị ở`;
  const ctl = session.scored.control;
  const ratio = ctl.ratio != null ? ` · đất ở mới ${fmtNum(ctl.ratio)} m²/người${ctl.pass === false ? ' (vượt)' : ''}` : '';
  const small = session.scored.planned.filter(p => minSizeWarn(p)).length;
  return `${LANDUSE_TABLES[session.kind].short} · ${fmtNum(session.popQH)} dân QH · ${level} · đạt quy mô ${passed}/${rated.length} chỉ tiêu${ratio}`
    + `${small ? ` · ${small} công trình dưới QM tối thiểu` : ''}`;
}

async function sendDossier() {
  if (sending || !session) return;
  const open = unresolved();
  if (open.layers || open.lots) { showToast('Còn layer / lô chưa xác nhận', 'error'); return; }
  session.sender = String($('reviewSender')?.value || '').trim();
  const content = JSON.stringify(dossierGeoJson());
  const bytes = new TextEncoder().encode(content).length;
  if (bytes > SEND_MAX_BYTES) {
    showToast(`Hồ sơ sau chuyển đổi ${fmtNum(Math.round(bytes / 104857.6) / 10)} MB, vượt 2 MB — tách đồ án thành nhiều phần`, 'error');
    return;
  }
  const kinds = resultSummary();
  if (!confirm(`Chuyển phê duyệt hồ sơ "${session.project}"?\n• ${kinds}\n• Hồ sơ ở trạng thái chờ; Admin kiểm tra rồi mới ghi Sheet (lưu tạm tối đa 30 ngày).`)) return;
  sending = true;
  renderHost();
  try {
    const res = await fetch(geeApi('action=submitCadPending'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: `${session.project}.geojson`, ext: 'geojson', content, phase: 'QH', crs: '',
        sender: session.sender,
        note: `Thẩm định ${LANDUSE_TABLES[session.kind].short}`,
        kind: 'review',
        summary: { parcels: session.lots.filter(usable).length, create: 0, update: 0, wards: [], kinds }
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.message || `Lỗi máy chủ (${res.status})`);
    rememberSent(data.id);
    showToast(`Đã chuyển phê duyệt hồ sơ "${session.project}" — chờ Admin duyệt`, 'success');
    closeReview();
  } catch (err) {
    showToast(`Chưa gửi được: ${err.message}`, 'error');
  } finally {
    sending = false;
    if (session) renderHost();
  }
}

// ============================ BƯỚC 5: ADMIN PHÊ DUYỆT ============================

async function openHosoSupplement() {
  if (!session?.project) return;
  const name = session.project;
  const { focusHoSoSupplement } = await import('./entryFlows.js');
  document.dispatchEvent(new CustomEvent(RIGHT_TAB_EVENT, { detail: { tab: 'tabAdd', open: true } }));
  focusHoSoSupplement(name, { qmode: 'add' });
  showToast(`Đã mở Đề xuất › Bổ sung cho «${name}». Dossier CAD vẫn dùng Batch TT16 khi cần báo cáo TT16.`, 'info');
}

async function approve() {
  if (!session || !isAdmin()) return;
  const text = session.dossierText || JSON.stringify(dossierGeoJson());
  const fileName = `${session.project}.geojson`;
  const pendingId = session.pendingId;
  closeReview();
  await importReviewDossier(text, fileName, pendingId);
  showToast('Kiểm tra khớp công trình trong Batch TT16, rồi bấm Ghi vào hệ thống.', 'info');
}

async function reject() {
  if (!session?.pendingId) return;
  if (await rejectPending(session.pendingId)) {
    showToast('Đã từ chối hồ sơ', 'success');
    closeReview();
  }
}

function polygonsOf(g) {
  if (!g) return [];
  if (g.type === 'Polygon') return [g.coordinates];
  if (g.type === 'MultiPolygon') return g.coordinates;
  return [];
}

function openDossier({ id, item, text }) {
  let data;
  try { data = JSON.parse(text); } catch (e) { showToast('Hồ sơ hỏng, không đọc được', 'error'); return; }
  const meta = data.review || {};
  if (meta.v !== 2 || !LANDUSE_TABLES[meta.kind]) {
    showToast('Hồ sơ thẩm định theo mẫu cũ — mở trong khung Nhập hàng loạt', 'info');
    importReviewDossier(text, item.fileName || 'tham-dinh.geojson', id);
    return;
  }
  const layerChoice = new Map();
  const decisions = new Map();
  const lots = (data.features || []).map((f, i) => {
    const p = f.properties || {};
    const lot = {
      id: `${p.GiaiDoan === 'HT' ? 'HT' : 'QH'}${i}`, phase: p.GiaiDoan === 'HT' ? 'HT' : 'QH', layer: String(p.LayerGoc || p.Layer || ''),
      area: Number(p.DienTich) || 0, lat: Number(p.Lat), lng: Number(p.Lng), polygons: polygonsOf(f.geometry)
    };
    if (p.Chon) layerChoice.set(lot.layer, String(p.Chon));
    if (p.QuyetDinh) decisions.set(lot.id, String(p.QuyetDinh));
    return lot;
  }).filter(l => l.polygons.length && Number.isFinite(l.lat) && Number.isFinite(l.lng));
  autoCompare(lots);
  newSession({
    kind: meta.kind, project: String(meta.project || projectOfFile(item.fileName)), popHT: Number(meta.popHT) || 0, popQH: Number(meta.popQH) || 0,
    files: meta.files || { HT: '', QH: item.fileName }, lots, layerChoice, decisions,
    pendingId: id, dossierText: text, sender: item.sender || ''
  });
}

// ============================ THÔNG TIN 1 ĐỒ ÁN ĐÃ LƯU ============================

// Dân số mặc định lấy từ danh mục (nhập lúc tạo đồ án); người xem sửa thì nhớ theo tên đồ án trên máy này, ưu tiên hơn danh mục
const POP_STORE_KEY = 'qh_project_pop_v1';
const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const EXISTING_RE = /hien ?tran|hien ?huu|chinh ?trang|cai ?tao|xen ?ghep|bao ?ton/;

function loadPops() {
  try { return JSON.parse(localStorage.getItem(POP_STORE_KEY) || '{}') || {}; } catch (e) { return {}; }
}

export const PROJECT_POP_EVENT = 'qh:project-pop';

function savePop(project, popHT, popQH) {
  const all = loadPops();
  all[project] = { ht: popHT, qh: popQH };
  try { localStorage.setItem(POP_STORE_KEY, JSON.stringify(all)); } catch (e) { /* đầy bộ nhớ */ }
  document.dispatchEvent(new CustomEvent(PROJECT_POP_EVENT, { detail: project }));
}

/** Dân số HT / QH: số sửa trên máy này, rồi danh mục, rồi cột Dân số sổ tay (quy hoạch) khi đã ghép ranh. */
export function projectPopulation(name) {
  const key = String(name || '').trim();
  const stored = loadPops()[key];
  const entry = (state.projectCatalog || []).find((p) => p && (p.tenQH === key || p.slug === key)) || {};
  const typed = (v) => v != null && v !== '';
  const ht = stored && typed(stored.ht) ? (Number(stored.ht) || 0) : (Number(entry.popHT) || 0);
  // Cùng nguồn Leaflet: sổ tay theo tenQH rồi slug (khi ghép ranh).
  const qh = stored && typed(stored.qh)
    ? (Number(stored.qh) || 0)
    : (Number(entry.popQH)
      || plannedPopForTenQH(key)
      || plannedPopForTenQH(entry.tenQH)
      || plannedPopForTenQH(entry.slug)
      || 0);
  return { ht, qh };
}

/** Đồ án quy hoạch chung → bảng QHC, còn lại (phân khu, chi tiết) → bảng QHPK */
function kindOfProject(name) {
  return /(^|[^a-z])qhc([^a-z]|$)|quy hoach chung/.test(fold(name)) ? 'QHC' : 'QHPK';
}

function savedLot(p, i) {
  const phase = p.phase === 'QH' ? 'QH' : 'HT';
  const polygons = polygonsOf(p.geometry);
  if (!polygons.length) return null;
  let lat = Number(p.lat), lng = Number(p.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    try { [lng, lat] = turf.pointOnFeature(p.geometry).geometry.coordinates; } catch (e) { return null; }
  }
  let area = Number(p.area);
  if (!(area > 0)) { try { area = geodesicAreaM2(p.geometry); } catch (e) { area = 0; } }
  const layer = String(p.layer || '');
  const name = String(p.name || '');
  return {
    id: `${phase}${i}`, phase, layer, name, area, lat, lng, polygons,
    infra: p.kind !== 'DXF', sheetId: String(p.id), pattern: landPatternKey(layer, name),
    existing: EXISTING_RE.test(fold(`${layer} ${name}`)), src: p
  };
}

// Vòng ranh chưa khép (điểm cuối ≠ điểm đầu) thì nối về điểm đầu; dưới 3 đỉnh → bỏ
function closeRing(ring) {
  const pts = (ring || []).filter(c => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]));
  if (pts.length < 3) return null;
  const a = pts[0], b = pts[pts.length - 1];
  if (a[0] === b[0] && a[1] === b[1]) return pts.length >= 4 ? { ring: pts, closed: false } : null;
  return { ring: [...pts, a], closed: true };
}

/** Ranh đồ án thành vùng khép kín: Polygon / MultiPolygon, hoặc ranh còn dạng đường (LineString) thì khép kín. Không dựng được → null */
function closedBoundary(geom) {
  if (!geom || typeof turf === 'undefined') return null;
  const shapes = geom.type === 'Polygon' ? [geom.coordinates]
    : geom.type === 'MultiPolygon' ? geom.coordinates
    : geom.type === 'LineString' ? [[geom.coordinates]]
    : geom.type === 'MultiLineString' ? geom.coordinates.map(line => [line]) : [];
  let closed = false;
  const polys = [];
  shapes.forEach(rings => {
    const fixed = (rings || []).map(closeRing);
    if (!fixed[0]) return;
    const holes = fixed.slice(1).filter(Boolean);
    const poly = [fixed[0].ring, ...holes.map(h => h.ring)];
    try {
      turf.polygon(poly);
      polys.push(poly);
      if (fixed[0].closed || holes.some(h => h.closed)) closed = true;
    } catch (e) { /* vòng ranh hỏng */ }
  });
  if (!polys.length) return null;
  const feature = polys.length === 1 ? turf.polygon(polys[0]) : turf.multiPolygon(polys);
  return { feature, m2: geodesicAreaM2(feature), closed, bbox: turf.bbox(feature) };
}

// Lưới chỉ mục cạnh ranh: khung lô không chạm khung cạnh nào thì lô nằm trọn trong hoặc trọn ngoài ranh
const EDGE_GRID = 64;
function edgeIndex(feature, [x0, y0, x1, y1]) {
  const cw = (x1 - x0) / EDGE_GRID || 1e-9;
  const ch = (y1 - y0) / EDGE_GRID || 1e-9;
  const col = (x) => Math.min(EDGE_GRID - 1, Math.max(0, Math.floor((x - x0) / cw)));
  const row = (y) => Math.min(EDGE_GRID - 1, Math.max(0, Math.floor((y - y0) / ch)));
  const cells = new Map();
  turf.segmentEach(feature, (seg) => {
    const [[ax, ay], [bx, by]] = seg.geometry.coordinates;
    const box = [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
    for (let i = col(box[0]); i <= col(box[2]); i++) {
      for (let j = row(box[1]); j <= row(box[3]); j++) {
        const k = i * EDGE_GRID + j;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(box);
      }
    }
  });
  return (b) => {
    for (let i = col(b[0]); i <= col(b[2]); i++) {
      for (let j = row(b[1]); j <= row(b[3]); j++) {
        const list = cells.get(i * EDGE_GRID + j);
        if (list && list.some(s => s[0] <= b[2] && s[2] >= b[0] && s[1] <= b[3] && s[3] >= b[1])) return true;
      }
    }
    return false;
  };
}

// Phần diện tích lô nằm trong ranh (m²): lô của file đồ án có thể chìa ra ngoài ranh (ao hồ, sông, lớp vùng lân cận).
// Chỉ lô vắt qua cạnh ranh mới cắt hình (turf.intersect ~1 ms/lô, đồ án 1.600 lô ~2 s)
function areaInside(bound, geometry, area) {
  if (!bound || !geometry) return area;
  try {
    const box = turf.bbox(geometry);
    const [x0, y0, x1, y1] = box;
    const [bx0, by0, bx1, by1] = bound.bbox;
    if (x1 < bx0 || x0 > bx1 || y1 < by0 || y0 > by1) return 0;
    if (!bound.nearEdge) bound.nearEdge = edgeIndex(bound.feature, bound.bbox);
    if (!bound.nearEdge(box)) {
      return turf.booleanPointInPolygon(turf.coordAll(geometry)[0], bound.feature) ? Math.min(area, geodesicAreaM2(geometry)) : 0;
    }
    const hit = turf.intersect(bound.feature, turf.feature(geometry));
    return hit ? Math.min(area, geodesicAreaM2(hit)) : 0;
  } catch (e) {
    try { return turf.booleanPointInPolygon(turf.pointOnFeature(geometry), bound.feature) ? area : 0; } catch (err) { return area; }
  }
}

const ADJUST_SLIVER = 5;

function asFeature(g) {
  if (!g) return null;
  try { return g.type === 'Feature' ? g : turf.feature(g); } catch (e) { return null; }
}

function dcLandOf(raw, kind) {
  if (raw.landKey && raw.landKey !== UNDETERMINED_KEY && raw.landKey !== 'skip' && landRowByKey(kind, raw.landKey)) {
    return { landKey: raw.landKey, subKey: raw.subKey || '' };
  }
  const pattern = raw.pattern || landPatternKey(raw.layer || raw.srcLayer || '', raw.name || '');
  return savedLandTag(kind, pattern, false);
}

// Lô quy hoạch sau các hồ sơ ĐC đã duyệt: cắt phần nằm trong ranh hồ sơ, thay bằng lô mới. Không sửa lô gốc.
function planAfterAdjust(qhLots, packs, bound, kind) {
  let lots = qhLots.map(lot => ({ ...lot }));
  packs.forEach(pack => {
    const mask = asFeature(pack.boundary);
    if (!mask || typeof turf === 'undefined') return;
    let maskBox;
    try { maskBox = turf.bbox(mask); } catch (e) { return; }
    const next = [];
    lots.forEach(lot => {
      const geom = geometryOf(lot);
      if (!geom) { next.push(lot); return; }
      let box;
      try { box = turf.bbox(geom); } catch (e) { next.push(lot); return; }
      if (box[2] < maskBox[0] || box[0] > maskBox[2] || box[3] < maskBox[1] || box[1] > maskBox[3]) { next.push(lot); return; }
      let inside = 0;
      try {
        const hit = turf.intersect(turf.feature(geom), mask);
        inside = hit ? geodesicAreaM2(hit) : 0;
      } catch (e) { next.push(lot); return; }
      if (inside < 1) { next.push(lot); return; }
      if (lot.area - inside <= Math.max(ADJUST_SLIVER, lot.area * 0.02)) return;
      let diff = null;
      try { diff = turf.difference(turf.feature(geom), mask); } catch (e) { diff = null; }
      if (!diff || !diff.geometry) { next.push(lot); return; }
      let area = 0;
      try { area = geodesicAreaM2(diff); } catch (e) { next.push(lot); return; }
      if (!(area > ADJUST_SLIVER)) return;
      const polygons = polygonsOf(diff.geometry);
      if (!polygons.length) { next.push(lot); return; }
      next.push({ ...lot, polygons, area, areaIn: bound ? areaInside(bound, diff.geometry, area) : area });
    });
    (pack.lots || []).forEach((raw, i) => {
      const polygons = polygonsOf(raw.geometry);
      if (!polygons.length) return;
      const geom = polygons.length === 1 ? { type: 'Polygon', coordinates: polygons[0] } : { type: 'MultiPolygon', coordinates: polygons };
      let area = Number(raw.area);
      if (!(area > 0)) { try { area = geodesicAreaM2(geom); } catch (e) { area = 0; } }
      const tag = dcLandOf(raw, kind);
      next.push({
        id: `dc${pack.at || 0}-${i}`, phase: 'QH', layer: String(raw.layer || ''), name: String(raw.name || ''),
        area, areaIn: bound ? areaInside(bound, geom, area) : area, polygons,
        landKey: tag.landKey, subKey: tag.subKey || '', pattern: raw.pattern || ''
      });
    });
    lots = next;
  });
  return lots;
}

// Mã 31 «Mặt nước ven biển»: một khối biển phủ kín góc bản đồ, không đưa vào bảng chỉ tiêu
const QHC_CENTER_NAME = 'QHC đô thị TTHuế 2045 (Trung tâm)';
const QHC_SEA_CODE = 31;

function qhcCenterLots(fc) {
  const zones = fc.zones || [];
  const lots = [];
  (fc.features || []).forEach((f, i) => {
    const p = f.properties || {};
    if (p.c === QHC_SEA_CODE) return;
    const polygons = polygonsOf(f.geometry);
    if (!polygons.length) return;
    const land = landOf(zones[p.z] || '', p.c);
    const phase = p.t === 0 ? 'HT' : 'QH';
    const ring = polygons[0][0] || [];
    let lng = 0, lat = 0;
    ring.forEach(c => { lng += c[0]; lat += c[1]; });
    const n = ring.length || 1;
    lots.push({
      id: `${phase}${i}`, phase, layer: land.label, name: land.label,
      area: (Number(p.a) || 0) * 10000, lat: lat / n, lng: lng / n, polygons,
      infra: false, sheetId: '', pattern: land.key || '', existing: false, src: f
    });
  });
  return lots;
}

// Nút bảng của dòng QHC trung tâm: cùng bảng cơ cấu đất và chỉ tiêu QCVN với các đồ án QHC, lấy lô 1/10.000
async function openQhcCenterInfo() {
  if (session && !session.saved && !session.pendingId && !confirm('Đóng hồ sơ thẩm định đang mở để xem thông tin đồ án?')) return;
  const seq = ++infoSeq;
  showToast('Đang tổng hợp chỉ tiêu QHC trung tâm…');
  let fc;
  try {
    const res = await fetch(withAssetVersion(QHC2045.urls.land));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    fc = await res.json();
  } catch (err) {
    showToast(`Không tải được lớp sử dụng đất: ${err.message}`, 'error');
    return;
  }
  if (seq !== infoSeq) return;
  const lots = qhcCenterLots(fc);
  if (!lots.length) { showToast('Chưa có lô sử dụng đất', 'error'); return; }
  const pop = loadPops()[QHC_CENTER_NAME] || {};
  const has = (ph) => lots.some(l => l.phase === ph);
  setBottomPanelCollapsed(false);
  newSession({
    kind: 'QHC', project: QHC_CENTER_NAME,
    popHT: Number(pop.ht) || 0, popQH: Number(pop.qh) || 0,
    files: { HT: has('HT') ? 'Hiện trạng' : '', QH: has('QH') ? 'Quy hoạch đến 2030 và 2045' : '' },
    boundaryM2: 0, boundaryClosed: false, boundarySource: 'auto',
    lots, saved: true, view: true, keepMap: true, pad: false
  });
}

// Thông tin đồ án đã lưu: mở dạng gọn trong panel dưới (giữ kiểu xem bản đồ đang dùng, không tự chia đôi)
export async function openProjectInfo(project) {
  if (!project) return;
  // Khóa ổn định: nhãn sổ tay / slug / tên schemes → tenQH catalog, nếu không tileLots sai và cache lô không thấy.
  project = resolveProjectTenQH(String(project).trim()) || project;
  // QHC đô thị tĩnh: lô ở sdd.json, mở qua QHC_CENTER_INFO_EVENT (nút bảng), không qua catalog.
  if (isQhcStaticName(project)) return;
  if (session && !session.saved && !session.pendingId && !confirm('Đóng hồ sơ thẩm định đang mở để xem thông tin đồ án?')) return;
  const seq = ++infoSeq;
  // PMTiles đã vẽ lô. File gốc chỉ tải khi bấm một lô. Không báo «chưa có lô» chỉ vì cache còn trống.
  const tileLots = qhpkTilesOn() && isPlanningTileFile(project);
  if (!tileLots && !cachedLots(project).length) showToast(`Đang tải lô đất «${project}»…`);
  try { await projectLayersOf(project); } catch (err) { showToast(`Không tải được đồ án: ${err.message}`, 'error'); return; }
  if (seq !== infoSeq) return;
  const entry = (state.projectCatalog || []).find(p => p && p.tenQH === project) || {};
  const bound = closedBoundary(entry.boundary);
  let parcels = cachedLots(project);
  // PMTiles chỉ vẽ lô QH; bộ nhớ đệm lazy chỉ giữ hiện trạng (htOnly) hoặc rỗng (deferred).
  // Bảng thông tin cần lô quy hoạch để tổng hợp cột Quy hoạch → tải file gốc một lần khi mở bảng.
  if (tileLots && !parcels.some(p => p && p.phase === 'QH')) {
    const full = (await parcelsOfScheme(project)).filter(p => p && p.geometry);
    if (seq !== infoSeq) return;
    if (full.some(p => p.phase === 'QH')) parcels = full;
  }
  const lots = parcels.map((p, i) => {
    const lot = savedLot(p, i);
    if (lot && bound) lot.areaIn = areaInside(bound, p.geometry, lot.area);
    return lot;
  }).filter(Boolean);
  if (!lots.length) {
    if (!tileLots) showToast('Đồ án chưa có lô sử dụng đất', 'error');
    return;
  }
  const pop = projectPopulation(project);
  const has = (ph) => lots.some(l => l.phase === ph);
  newSession({
    kind: kindOfProject(project), project,
    popHT: pop.ht,
    popQH: pop.qh,
    files: { HT: has('HT') ? 'Sử dụng đất hiện trạng' : '', QH: has('QH') ? 'Sử dụng đất quy hoạch' : '' },
    boundaryM2: bound ? bound.m2 : 0, boundaryClosed: !!bound?.closed, boundarySource: entry.boundarySource === 'gis' ? 'gis' : 'auto',
    lots, saved: true, view: true
  });
  hintCollapsedPanel();
  const kind = session.kind;
  // Cột «Hiện trạng» trống (lô đồ án không có HT) → lấy thống kê HT SDĐ dựng sẵn theo slug đồ án.
  // Có HT sẵn thì giữ nguyên, không ghi đè.
  if (!hasHtLots(lots)) {
    const schemes = await loadHtSddStats(() => fetch(withAssetVersion(HT_SDD_STATS_URL)).then(r => (r.ok ? r.json() : null)));
    if (seq !== infoSeq || !session || session.project !== project) return;
    const extra = htStatsLots(htStatsForSlug(schemes, entry.slug), kind);
    if (extra.length && !hasHtLots(session.lots)) {
      session.lots = [...session.lots, ...extra];
      extra.forEach(l => session.byId.set(l.id, l));
      session.htStats = true;
      session.files = { ...session.files, HT: 'Sử dụng đất hiện trạng (thống kê HT SDĐ)' };
      renderHost();
    }
  }
  adjustmentPacks(project).then(packs => {
    if (seq !== infoSeq || !session || session.project !== project || !packs.length) return;
    session.dcLots = planAfterAdjust(session.lots.filter(l => l.phase === 'QH'), packs, bound, kind);
    session.adjustN = packs.length;
    renderHost();
  }).catch(() => { /* chưa có hồ sơ ĐC: cột ĐC giữ bằng Quy hoạch */ });
}

/** Đang xem thông tin 1 đồ án đã lưu → đóng (chọn phường / toàn TP); hồ sơ thẩm định chưa gửi thì giữ nguyên */
export function closeProjectView() {
  infoSeq += 1;
  if (session && session.saved) closeReview();
}

// ============================ HỒ SƠ ĐÃ GỬI TỪ MÁY NÀY ============================

function loadStore() {
  try {
    const data = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
    return Array.isArray(data) ? data : [];
  } catch (e) { return []; }
}

function saveStore(list) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(0, 30))); } catch (e) { /* đầy bộ nhớ */ }
}

function rememberSent(sentId) {
  const land = landUseSummary(session.lots, session.kind, { boundaryM2: session.boundaryM2, pad: session.pad !== false });
  const list = loadStore();
  list.unshift({
    id: sentId || `${Date.now().toString(36)}${Math.random().toString(16).slice(2, 8)}`,
    kind: session.kind, name: session.project, at: new Date().toISOString(),
    popHT: session.popHT, popQH: session.popQH, units: session.scored.units, housingArea: session.scored.housingArea,
    landHtml: landTableHtml(), controlHtml: controlTableHtml(session.scored.control), totalQH: land.totalQH,
    rows: session.scored.rows.map(r => ({ section: r.section, label: r.label, area: r.area, count: r.count, demand: r.demand, scalePct: r.scalePct, coverPct: r.coverPct, peopleUnserved: r.peopleUnserved, quota: r.quota }))
  });
  saveStore(list);
}

function renderDrafts() {
  const box = $('reviewDrafts');
  if (!box) return;
  const list = loadStore();
  if (!list.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="review-drafts"><b>Hồ sơ đã gửi từ máy này</b>${list.map(d => `<div>
    <span>${escapeHtml(d.kind)} · ${escapeHtml(d.name)} · ${fmtNum(d.popQH)} dân</span>
    <button type="button" data-open-draft="${escapeHtml(d.id)}">Xem</button>
    <button type="button" data-del-draft="${escapeHtml(d.id)}">Xóa</button>
  </div>`).join('')}</div>`;
}

function showDraft(id) {
  const d = loadStore().find(x => x.id === id);
  const host = $('projectReviewHost');
  if (!d || !host) return;
  clearMap();
  session = null;
  setReviewScope(null);
  openHost();
  const body = d.rows.map(r => `<tr class="wt-main">
    <td></td><td>${escapeHtml(r.label)}</td><td>${fmtNum(r.area)}</td>
    <td>${r.quota > 0 ? fmtNum(r.quota) : '—'}</td>
    <td>${r.demand ? fmtNum(r.demand) : '—'}</td><td>${fmtNum(r.count)}</td>
    <td>${pctCell(r.scalePct)}</td><td>${pctCell(r.coverPct)}</td>
    <td>${r.peopleUnserved != null ? fmtNum(r.peopleUnserved) : '<span class="c-muted">—</span>'}</td></tr>`).join('');
  host.innerHTML = `<div id="projectReviewSheet" class="review-sheet">
    <div class="bp-part-head review-head"><b class="bp-part-title">HỒ SƠ ĐÃ GỬI · ${escapeHtml(d.kind)} · ${escapeHtml(d.name)}</b>
      <div class="review-head-btns review-noprint">
        <button type="button" class="bp-btn" id="btnReviewPrint">${ico('printer')}In PDF</button>
        ${sizeBtnsHtml()}
        <button type="button" class="bp-btn" id="btnReviewClose">${ico('close')}Đóng</button>
      </div></div>
    <div class="review-note">Dân số HT ${fmtNum(d.popHT || 0)} · QH ${fmtNum(d.popQH)} · ${d.units} đơn vị ở · đất ở ${fmtNum(d.housingArea)} m². Bản đồ chỉ hiện khi đang mở file.</div>
    <div class="review-cols">
      <div class="review-col">${d.landHtml || ''}</div>
      <div class="review-col">${d.controlHtml || ''}<h4>Bảng thẩm định ${escapeHtml(d.kind)} theo QCVN 01:2026/BXD${d.kind === 'QHC' ? ' - Đánh giá hạ tầng cấp đô thị.' : ` - Đánh giá hạ tầng cấp đơn vị ở: ${pad2(d.units)} đơn vị ở.`}</h4><div class="ward-table-scroll-container"><table class="ward-table">${QCVN_HEAD}<tbody>${body}</tbody></table></div></div>
    </div></div>`;
}

async function exportPdf() {
  const sheet = $('projectReviewSheet');
  if (!sheet) { showToast('Chưa có bảng thẩm định', 'error'); return; }
  if (session) {
    const open = unresolved();
    if (open.layers || open.lots) showToast('Còn layer / lô chưa xác nhận — kết quả trong PDF chưa đầy đủ', 'info');
  }
  if (hostSize === 'min') setHostSize('normal');
  try { await loadHtml2Pdf(); } catch (e) { showToast('Không tải được thư viện PDF', 'error'); return; }
  // Dạng gọn cuộn trong khung: in theo bảng đầy đủ rồi trả lại dạng gọn
  const compact = !!session?.view;
  if (compact) { session.view = false; renderHost(); }
  try {
    await window.html2pdf().from($('projectReviewSheet')).set({
      margin: 6,
      filename: `${($('projectReviewSheet')?.dataset.pdf) || `${session?.saved ? 'Thong-tin' : 'Tham-dinh'}-${session ? session.project : 'ho-so'}`}.pdf`,
      image: { type: 'jpeg', quality: 0.95 },
      html2canvas: {
        scale: 2, useCORS: true, scrollY: 0,
        ignoreElements: (el) => !!(el.classList && el.classList.contains('review-noprint'))
      },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'landscape' }
    }).save();
  } finally {
    if (compact && session) { session.view = true; renderHost(); }
  }
}

// ============================ KHỞI TẠO ============================

/** Hồ sơ cân đối đất đang mở, chưa chuyển phê duyệt */
export function reviewHostDirty() {
  return !!(session && !session.saved && !session.pendingId);
}

/** Đóng bảng thẩm định hoặc trang điều chỉnh cục bộ để trả nửa dưới màn hình */
export function dismissReviewHost() {
  closeReview();
}

export function initProjectReview() {
  if (window.__qhProjectReviewWired) return;
  window.__qhProjectReviewWired = true;
  document.addEventListener(QHC_CENTER_INFO_EVENT, () => openQhcCenterInfo());
  $('btnReviewOpen')?.addEventListener('click', () => togglePanel());
  document.addEventListener(FLOAT_OPEN_EVENT, (e) => {
    const panel = $('reviewPanel');
    if (e.detail !== 'review' && panel && !panel.hidden) togglePanel(false);
  });
  $('btnReviewPanelClose')?.addEventListener('click', () => togglePanel(false));
  ['HT', 'QH'].forEach(slot => $(slot === 'HT' ? 'reviewFileHT' : 'reviewFileQH')?.addEventListener('change', () => fileLabel(slot)));
  $('btnReviewStart')?.addEventListener('click', startReview);
  initGisDossier({
    hasSession: () => !!session,
    sizeHtml: () => sizeBtnsHtml(),
    closePanel: () => togglePanel(false),
    replaceSheet(html) {
      closeReview();
      openHost();
      const host = $('projectReviewHost');
      if (host) host.innerHTML = html;
    }
  });
  $('reviewDrafts')?.addEventListener('click', (e) => {
    const open = e.target.closest('[data-open-draft]');
    if (open) { showDraft(open.dataset.openDraft); return; }
    const del = e.target.closest('[data-del-draft]');
    if (!del) return;
    saveStore(loadStore().filter(d => d.id !== del.dataset.delDraft));
    renderDrafts();
  });

  const host = $('projectReviewHost');
  host?.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('#btnReviewClose, [data-pv-exit]')) {
      const saved = !!session?.saved;
      closeReview();
      if (saved) document.dispatchEvent(new Event(PROJECT_VIEW_EXIT_EVENT));
      return;
    }
    if (t.closest('#btnReviewPrint')) { exportPdf(); return; }
    if (t.closest('[data-pv-collapse]')) { setBottomPanelCollapsed(true); return; }
    const mode = t.closest('[data-pv-full], [data-pv-compact]');
    if (mode && session) {
      session.view = mode.hasAttribute('data-pv-compact');
      renderHost();
      return;
    }
    const size = t.closest('[data-host-size]');
    if (size) { setHostSize(size.dataset.hostSize); return; }
    if (handleGisClick(t)) return;
    if (!session) return;
    if (t.closest('#btnReviewCompare')) { toggleSplit(); return; }
    if (t.closest('#btnReviewCancel')) { if (confirm('Hủy bỏ hồ sơ thẩm định đang xem?')) closeReview(); return; }
    if (t.closest('#btnReviewSend')) { sendDossier(); return; }
    if (t.closest('#btnReviewApprove')) { approve(); return; }
    if (t.closest('#btnReviewReject')) { reject(); return; }
    if (t.closest('#btnReviewHosoAdd')) { openHosoSupplement(); return; }
    const dec = t.closest('[data-decide]');
    if (dec) { decide(dec.dataset.decide); return; }
    const all = t.closest('[data-decide-all]');
    if (all) { decideAll(all.dataset.decideAll); return; }
    if (t.closest('[data-decide-start]')) {
      const first = decisionQueue().find(isUnresolvedDecision) || decisionQueue()[0];
      if (first) openDecision(first.id);
      return;
    }
    const tog = t.closest('[data-members-toggle]');
    if (tog) {
      const key = tog.dataset.membersToggle;
      const open = !session.openRows.has(key);
      if (open) session.openRows.add(key); else session.openRows.delete(key);
      const list = host.querySelector(`tbody[data-members="${CSS.escape(key)}"]`);
      if (list) list.hidden = !open;
      tog.textContent = open ? '▲' : '▼';
      tog.setAttribute('aria-expanded', String(open));
      return;
    }
    const zoom = t.closest('[data-zoom-lot]');
    if (zoom) { focusRow(`lot:${zoom.dataset.zoomLot}`, true); return; }
    const nav = t.closest('[data-decide-nav]');
    if (nav) {
      const queue = decisionQueue();
      const at = queue.findIndex(l => l.id === session.reviewId);
      const next = queue[(at + Number(nav.dataset.decideNav) + queue.length) % queue.length];
      if (next) openDecision(next.id);
      return;
    }
    if (t.closest('[data-decide-close]')) { session.reviewId = null; focusKey = ''; renderHost(); drawPhase('QH'); applyFocus(false); return; }
    if (t.closest('select, input, label')) return;
    const row = t.closest('[data-focus]');
    if (row) focusRow(row.dataset.focus, true);
  });
  host?.addEventListener('change', (e) => {
    if (!session) return;
    if (e.target.matches('input[data-show-land]')) {
      setLandVisible(e.target.checked);
      return;
    }
    const pop = e.target.closest('input[data-pop]');
    if (pop) {
      session[`pop${pop.dataset.pop}`] = Math.max(0, Math.round(Number(pop.value) || 0));
      savePop(session.project, session.popHT, session.popQH);
      applyTags();
      renderHost();
      if (!session.keepMap) drawAll(false);
      return;
    }
    const toggle = e.target.closest('input[data-show]');
    if (toggle) {
      show[toggle.dataset.show] = toggle.checked;
      drawAll(false);
      return;
    }
    const sel = e.target.closest('select[data-layer]');
    if (!sel) return;
    if (sel.value) session.layerChoice.set(sel.dataset.layer, sel.value);
    else session.layerChoice.delete(sel.dataset.layer);
    applyTags();
    renderHost();
    drawAll(false);
  });
  host?.addEventListener('input', (e) => {
    if (session && e.target.id === 'reviewSender') session.sender = e.target.value;
  });

  // Nút vùng phủ / ô nhóm công trình trong panel Lớp dữ liệu (đã đổi trạng thái ở handler riêng) → vẽ lại chấm, bán kính lô đồ án
  const layerTab = $('tabLayers');
  layerTab?.addEventListener('click', (e) => {
    if (session && e.target.closest('.btn-dot-buffer, #btnToggleAllIcons')) drawAll(false);
  });
  layerTab?.addEventListener('change', (e) => {
    if (session && /^chk_c\d+$/.test(e.target.id || '')) drawAll(false);
  });

  window.addEventListener(LOT_OPACITY_EVENT, () => {
    if (session && lotLayers.length) applyFocus(false);
  });
  window.addEventListener(TRAFFIC_WASH_EVENT, () => {
    if (session && lotLayers.length) applyFocus(false);
  });
  window.addEventListener(BASEMAP_EVENT, () => {
    if (session && lotLayers.length) applyFocus(false);
  });

  onCompareChange(() => {
    if (!session) return;
    drawAll(false);
    $('btnReviewCompare')?.classList.toggle('on', isSplitOn());
  });
  document.addEventListener(REVIEW_DOSSIER_EVENT, (e) => openDossier(e.detail || {}));
  // Bam lo (lots/index.js openBriefAboveLot) chi hien the tom tat + the lo trong panel trai; khong mo bang Thong tin do an
  // (openHost thu panel trai). Bang do an chi mo tu nut bang thong tin / cac loi mo do an khac.
  document.addEventListener(PROJECT_INFO_EVENT, (e) => { if (e.fromLot) return; openProjectInfo(e.detail); });
  document.addEventListener(SOTAY_DISPLAY_EVENT, () => {
    if (!session?.saved || !session.project) return;
    const stored = loadPops()[session.project];
    if (stored && stored.qh != null && stored.qh !== '') return;
    const pop = projectPopulation(session.project);
    if (pop.qh === session.popQH && pop.ht === session.popHT) return;
    session.popHT = pop.ht;
    session.popQH = pop.qh;
    applyTags();
    renderHost();
    if (!session.keepMap) drawAll(false);
  });
  // Thoát info → lô phẳng: đóng session xem đồ án để mapEngine vẽ thống nhất tất cả đồ án trên cùng projectLotPane.
  document.addEventListener('qh:project-unfocus', () => {
    if (session && session.saved) closeProjectView();
  });
}
