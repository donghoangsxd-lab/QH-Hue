// Tab Quy hoạch › Điều chỉnh cục bộ (#adjImportBox): DXF (ranh + hatch đất), ảnh scan và PDF Quyết định.
// DXF đọc bằng adjustRecordFromDxf (không chấm QCVN); ảnh phải đặt vào ranh điều chỉnh (kéo, xoay trong scanGeoref.js) trước khi gửi.
// Admin ghi thẳng, người dùng vào hàng chờ (adjustLayer.js). Lô gốc của đồ án giữ nguyên, hồ sơ chỉ vẽ phủ trên bản đồ quy hoạch.
// Mỗi layer hatch trong DXF tự nhận loại đất theo tên (landPatternKey); layer chưa nhận hoặc nhận sai thì chọn tay,
// lựa chọn nhớ theo tên layer cho lần nhập sau.
import { state } from './state.js';
import { map } from './mapEngine.js';
import { CRS_PRESETS, detectAxes, vn2000ToWgs84 } from './cadImport.js';
import {
  parseLandStampDxf, projectStamps, matchStamps, stampAreaM2, stampLabel, STAMP_AREA_TOL,
  lotMissingStampAttrs, lotsSameLandType, stampAreaVsLots, stampPendingWhy
} from './landStamp.js';
import { stampPendingBoxHtml } from './stampUi.js';
import { adjustRecordFromDxf } from './localAdjust.js';
import { sendAdjustment, sendAdjustDraw, attachAdjustPdfFile, schemeAdjustments, putScan, pdfProblem, adjustLotStyle, setSatelliteClip } from './adjustLayer.js';
import { isMapDragClick } from './mapGesture.js';
import { ScanOverlay, cornersOf, openGeoref, prepareScan, scanProblem } from './scanGeoref.js';
import { TT16_LAND_KEYS, TT16_STYLES, TT16_PATTERN_ZOOM, tt16SwatchCss, landPatternKey } from './tt16Symbols.js';
import { escapeHtml, fmtNum, ico, showToast } from './utils.js';
import { ensureSoTayItems } from './catalogTable.js';
import { schemePickOptions } from './catalogTableCore.js';
import { projectAreaOf } from './projectFiles.js';
import {
  isMapLibreEngine,
  drawAdjustPreviewGl,
  clearAdjustPreviewGl
} from './maplibre/adjustGl.js';

const RANH = '#0052ff'; // ranh ĐCCB xanh dương đậm (đồng bộ adjustGl)
const SAT_PANE = 'adjImportSatPane';
const FILL_PANE = 'adjImportFillPane';
const SCAN_PANE = 'adjImportScanPane';
const LINE_PANE = 'adjImportLinePane';
const LAYER_MAP_KEY = 'qh_adjust_layer_map_v1';

const $ = (id) => document.getElementById(id);
const isAdmin = () => state.currentUserRole === 'ADMIN' && !!state.authToken;

// record: kết quả adjustRecordFromDxf; scan: { blob, w, h, url, name, georef } (georef null = chưa định vị)
let files = { dxf: null, kh: null, image: null, pdf: null };
let record = null;
let recordError = '';
let reading = false;
let readSeq = 0;
let scan = null;
let preparing = false;
let prepSeq = 0;
let submitting = false;
let transparency = 30;
let preview = null;
let scanLayer = null;
let lineRenderer = null;
let fillRenderer = null;
let previewDetailed = null;
// Layer DXF → khóa TT16 chọn tay cho file đang mở
let overrides = {};
let khParsed = null;
let stampAssign = {};
let stampSkip = [];
let stampDraft = {};
let stampPick = null;
let khMatch = null;
let stampLots = [];

const kindOn = () => {
  const box = $('adjImportBox');
  return !!(box && !box.hidden);
};

function sizeText(bytes) {
  if (bytes < 1024) return `${fmtNum(bytes)} B`;
  if (bytes < 1024 * 1024) return `${fmtNum(Math.round(bytes / 1024))} KB`;
  return `${fmtNum(Math.round(bytes / 1024 / 1024 * 10) / 10)} MB`;
}

function rememberedLayers() {
  try {
    const all = JSON.parse(localStorage.getItem(LAYER_MAP_KEY) || '{}');
    return all && typeof all === 'object' ? all : {};
  } catch (e) { return {}; }
}

function rememberLayer(layer, key) {
  const all = rememberedLayers();
  if (key) all[layer] = key;
  else delete all[layer];
  try { localStorage.setItem(LAYER_MAP_KEY, JSON.stringify(all)); } catch (e) { /* chế độ riêng tư */ }
}

function fileKind(f) {
  if (/\.dxf$/i.test(f.name)) return /^KH\s*[-_]/i.test(f.name) ? 'kh' : 'dxf';
  if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') return 'pdf';
  if (/\.(jpe?g|png|webp)$/i.test(f.name) || /^image\/(jpeg|png|webp)$/.test(f.type)) return 'image';
  return '';
}

// ============================ XEM TRƯỚC TRÊN BẢN ĐỒ ============================

function clearPreview(keepSat = false) {
  if (isMapLibreEngine()) {
    clearAdjustPreviewGl();
    preview = null;
    scanLayer = null;
    return;
  }
  if (preview) { preview.remove(); preview = null; }
  if (scanLayer) { scanLayer.remove(); scanLayer = null; }
  if (!keepSat && map) setSatelliteClip(map, SAT_PANE, 446, []);
}

// Nền vệ tinh cắt theo ranh (446, tạo trước) rồi lô mới, dưới ảnh scan (447) và ranh (449)
function ensurePanes() {
  if (!map.getPane(SAT_PANE)) {
    const pane = map.createPane(SAT_PANE);
    pane.style.zIndex = 446;
    pane.style.pointerEvents = 'none';
  }
  if (!map.getPane(FILL_PANE)) {
    map.createPane(FILL_PANE).style.zIndex = 446;
    map.getPane(FILL_PANE).style.pointerEvents = 'none';
  }
  if (!map.getPane(SCAN_PANE)) {
    map.createPane(SCAN_PANE).style.zIndex = 447;
    map.getPane(SCAN_PANE).style.pointerEvents = 'none';
  }
  if (!map.getPane(LINE_PANE)) map.createPane(LINE_PANE).style.zIndex = 449;
  if (!lineRenderer) lineRenderer = L.svg({ pane: LINE_PANE });
  if (!fillRenderer) fillRenderer = L.canvas({ pane: FILL_PANE });
}

function ringsOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

function stampProjector(stamps) {
  const crs = CRS_PRESETS[$('adjCrs')?.value] || CRS_PRESETS.HUE_3;
  const axes = detectAxes((stamps || []).map(s => ({ pt: [s.x, s.y] })));
  const f = axes.valid ? axes.f : (x, y) => [x, y];
  return (x, y) => {
    const [E, N] = f(x, y);
    if (!axes.valid && E > 100 && E < 120 && N > 8 && N < 24) return [N, E];
    return vn2000ToWgs84(E, N, crs);
  };
}

function clearLotStamps() {
  (record?.payload?.lots || []).forEach(l => {
    delete l.lotCode;
    delete l.plan;
    delete l.stampArea;
  });
}

function applyKhToRecord() {
  khMatch = null;
  if (!record) return;
  clearLotStamps();
  if (!khParsed || !khParsed.stamps.length) return;
  const projected = projectStamps(khParsed.stamps, stampProjector(khParsed.stamps));
  const lots = record.payload.lots.map((l, i) => ({
    key: String(i), phase: 'QH', area: l.area, rings: ringsOf(l.geometry)
  }));
  const match = matchStamps(projected, lots, { assign: stampAssign, skip: stampSkip });
  khMatch = { ...match, view: projected };
  stampLots = lots;
  Object.keys(stampDraft).forEach(id => {
    if (!match.pending.some(s => s.id === id)) delete stampDraft[id];
  });
  match.assigned.forEach(a => {
    const keys = a.keys || [a.key];
    keys.forEach(k => {
      const l = record.payload.lots[Number(k)];
      if (!l) return;
      const s = a.stamp;
      if (s.code) {
        l.lotCode = s.code;
        if (!l.name) l.name = s.code;
      }
      const plan = {};
      if (s.floors) plan.floors = String(s.floors);
      if (s.coverage) plan.coverage = String(s.coverage);
      if (s.far) plan.far = String(s.far);
      if (Object.keys(plan).length) l.plan = plan;
      const m2 = stampAreaM2(s.areaRaw, l.area);
      if (m2) l.stampArea = m2;
    });
  });
  if (!stampPick || !match.pending.some(s => s.id === stampPick)) stampPick = match.pending[0] ? match.pending[0].id : null;
}

function lotMetaAt(idx) {
  const l = record?.payload?.lots?.[idx];
  if (!l) return null;
  return { key: String(idx), area: l.area, layer: String(l.layer || ''), name: String(l.name || l.lotCode || '') };
}

function commitKhAssign(stampId, keys, { warn = true } = {}) {
  const stamp = khMatch?.view?.find(s => s.id === stampId);
  const metas = keys.map(k => lotMetaAt(Number(k))).filter(Boolean);
  const cmp = stamp ? stampAreaVsLots(stamp, metas, keys) : null;
  stampAssign[stampId] = keys.length === 1 ? keys[0] : keys;
  delete stampDraft[stampId];
  applyKhToRecord();
  if (warn && cmp && cmp.ratio != null && cmp.ratio > STAMP_AREA_TOL) {
    showToast(`Cảnh báo: diện tích lô lệch ${Math.round(cmp.ratio * 1000) / 10}% so với tem (≤ 1%).`);
  }
  render();
  drawPreview();
}

function assignKh(idx) {
  if (!stampPick || !record) return;
  const lot = record.payload.lots[idx];
  if (!lot) return;
  const props = {
    lotCode: lot.lotCode, kyHieu: lot.lotCode, name: lot.name,
    floors: lot.plan?.floors, TangCao: lot.plan?.floors,
    coverage: lot.plan?.coverage, MatDoXD: lot.plan?.coverage,
    far: lot.plan?.far, HeSoSDD: lot.plan?.far
  };
  if (!lotMissingStampAttrs(props)) {
    showToast('Lô đã có thuộc tính tem — chọn lô chấm đỏ.');
    return;
  }
  const stamp = khMatch?.view?.find(s => s.id === stampPick);
  if (!stamp) return;
  const key = String(idx);
  const draft = [...(stampDraft[stampPick] || [])];
  const at = draft.indexOf(key);
  if (at >= 0) draft.splice(at, 1);
  else {
    if (draft.length) {
      const first = lotMetaAt(Number(draft[0]));
      const next = lotMetaAt(idx);
      if (!lotsSameLandType(first, next)) {
        showToast('Chỉ chọn các lô cùng loại.');
        return;
      }
    }
    const trial = [...draft, key];
    const metas = trial.map(k => lotMetaAt(Number(k))).filter(Boolean);
    const cmp = stampAreaVsLots(stamp, metas, trial);
    if (draft.length >= 1 && cmp.stampM2 > 0 && cmp.lotM2 > cmp.stampM2 * (1 + STAMP_AREA_TOL)) {
      showToast('Tổng diện tích các lô vượt tem hơn 1%.');
      return;
    }
    draft.push(key);
  }
  stampDraft[stampPick] = draft;
  if (!draft.length) { render(); drawPreview(); return; }
  const metas = draft.map(k => lotMetaAt(Number(k))).filter(Boolean);
  const cmp = stampAreaVsLots(stamp, metas, draft);
  if (cmp.ok) {
    commitKhAssign(stampPick, draft, { warn: false });
    return;
  }
  if (draft.length === 1) showToast('Diện tích lệch > 1%. Bấm + (xanh) để gán, hoặc chọn thêm lô.');
  else showToast(`Đã chọn ${draft.length} lô — cần tổng khớp tem ± 1%.`);
  render();
  drawPreview();
}

function confirmKhPlus(stampId) {
  stampPick = stampId;
  const draft = stampDraft[stampId] || [];
  if (!draft.length) { render(); drawPreview(); return; }
  const stamp = khMatch?.view?.find(s => s.id === stampId);
  const metas = draft.map(k => lotMetaAt(Number(k))).filter(Boolean);
  const cmp = stamp ? stampAreaVsLots(stamp, metas, draft) : null;
  if (draft.length > 1 && !(cmp && cmp.ok)) {
    showToast('Nhiều lô: tổng diện tích phải khớp tem ± 1%.');
    render();
    drawPreview();
    return;
  }
  commitKhAssign(stampId, draft, { warn: true });
}

function drawPreview(fit = false) {
  clearPreview(true);
  if (!record || !kindOn()) {
    if (!isMapLibreEngine() && map) setSatelliteClip(map, SAT_PANE, 446, []);
    return;
  }

  if (isMapLibreEngine()) {
    const p = record.payload;
    const draftKeys = (stampPick && stampDraft[stampPick]) || [];
    preview = { _ml: true };
    drawAdjustPreviewGl({
      payload: p,
      fit,
      draftKeys,
      stampPick,
      stamps: khMatch?.view || [],
      pendingStamps: khMatch?.pending || [],
      scan: scan?.georef ? { url: scan.url, georef: cornersOf(scan.georef) } : null,
      transparency,
      styleOf: (lot, detailed) => {
        const base = adjustLotStyle(lot, detailed);
        return {
          ...base,
          patternKey: landPatternKey(lot.layer, lot.name || '') || lot.pattern || ''
        };
      },
      lotTip: (l) => `${l.name || l.lotCode || l.layer || 'Lô'} · ${fmtNum(l.area || 0)} m²`,
      stampTip: stampLabel,
      lotMissing: (l) => lotMissingStampAttrs({
        lotCode: l.lotCode, name: l.name,
        floors: l.plan?.floors, coverage: l.plan?.coverage, far: l.plan?.far
      }),
      handlers: {
        onLotClick: (idx) => { if (stampPick) assignKh(idx); },
        onStampClick: (id) => { stampPick = id; render(); drawPreview(); }
      }
    });
    return;
  }

  if (!map || typeof L === 'undefined') return;
  ensurePanes();
  const p = record.payload;
  previewDetailed = map.getZoom() >= TT16_PATTERN_ZOOM;
  preview = L.layerGroup().addTo(map);
  setSatelliteClip(map, SAT_PANE, 446, p.boundary ? [p.boundary] : []);
  const draftKeys = new Set((stampPick && stampDraft[stampPick]) || []);
  p.lots.forEach((l, idx) => {
    const layer = L.geoJSON(l.geometry, { interactive: !!stampPick, renderer: fillRenderer, style: adjustLotStyle(l, previewDetailed) });
    if (stampPick) layer.on('click', () => { if (!isMapDragClick()) assignKh(idx); });
    layer.addTo(preview);
    try {
      if (typeof turf !== 'undefined' && turf.centroid) {
        const c = turf.centroid({ type: 'Feature', properties: {}, geometry: l.geometry }).geometry.coordinates;
        const props = {
          lotCode: l.lotCode, name: l.name,
          floors: l.plan?.floors, coverage: l.plan?.coverage, far: l.plan?.far
        };
        const missing = lotMissingStampAttrs(props);
        const inDraft = draftKeys.has(String(idx));
        L.circleMarker([c[1], c[0]], {
          radius: inDraft ? 7 : 5, color: '#fff', weight: 1.5,
          fillColor: missing ? (inDraft ? '#fbbf24' : '#ef4444') : '#22c55e',
          fillOpacity: 0.95, interactive: false
        }).addTo(preview);
      }
    } catch (_) { /* bỏ qua tâm lô */ }
  });
  if (khMatch && khMatch.view) {
    const pending = new Set(khMatch.pending.map(s => s.id));
    khMatch.view.forEach(s => {
      const on = pending.has(s.id);
      if (!on) return;
      const cur = s.id === stampPick;
      const color = cur ? '#f472b6' : '#fb923c';
      if (cur) {
        L.marker([s.lat, s.lng], {
          interactive: false,
          icon: L.divIcon({
            className: 'stamp-pick-pulse',
            iconSize: [32, 32],
            iconAnchor: [16, 16],
            html: '<span class="stamp-pick-ring"></span>'
          })
        }).addTo(preview);
      }
      const mark = L.circleMarker([s.lat, s.lng], {
        radius: cur ? 9 : 6, color: '#fff', weight: 1.5, fillColor: color, fillOpacity: 0.95
      }).bindTooltip(stampLabel(s), { sticky: true });
      mark.on('click', () => {
        if (isMapDragClick()) return;
        stampPick = s.id; render(); drawPreview();
      });
      mark.addTo(preview);
    });
  }
  const ring = L.geoJSON(p.boundary, {
    interactive: false, renderer: lineRenderer, style: { color: RANH, weight: 2.2, dashArray: '4 2.5', dashOffset: '3', fill: false }
  }).addTo(preview);
  if (scan && scan.georef && ScanOverlay) {
    scanLayer = new ScanOverlay(scan.url, cornersOf(scan.georef), { pane: SCAN_PANE, opacity: 1 - transparency / 100 }).addTo(map);
  }
  if (fit) {
    const b = ring.getBounds();
    if (b.isValid()) map.fitBounds(b, { maxZoom: 18, padding: [40, 40] });
  }
}

// ============================ GIAO DIỆN ============================

const foldName = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

function nameHits(names, query) {
  const words = foldName(query).split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return names;
  return names.filter(n => {
    const parts = foldName(n).split(/[^a-z0-9]+/).filter(Boolean);
    return words.every(w => parts.some(p => p.startsWith(w)));
  });
}

let projectOptsCache = [];

function projectNames() {
  return projectOptsCache.map(o => o.value);
}

function projectOptHits(opts, query) {
  const words = foldName(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return opts;
  return opts.filter(o => {
    const parts = foldName(`${o.label} ${o.value}`).split(/[^a-z0-9]+/).filter(Boolean);
    return words.every(w => parts.some(p => p.startsWith(w)));
  });
}

async function refreshProjectOpts() {
  let sheet = [];
  try { sheet = (await ensureSoTayItems()) || []; } catch { sheet = []; }
  projectOptsCache = schemePickOptions(sheet, state.projectCatalog || [], {
    areaHaOf: (p) => {
      const m2 = projectAreaOf(p.tenQH);
      if (!Number.isFinite(m2) || m2 === Infinity || m2 <= 0) return null;
      return m2 / 10000;
    }
  });
  return projectOptsCache;
}

function fillProjects() {
  const sel = $('adjProject');
  if (!sel) return;
  const cur = sel.value || $('cadPair')?.value || '';
  const paint = (opts) => {
    const query = $('adjProjectSearch')?.value || '';
    const hits = projectOptHits(opts, query);
    const curOpt = cur && opts.find(o => o.value === cur);
    const shown = curOpt && !hits.some(o => o.value === cur) ? [curOpt, ...hits] : hits;
    sel.innerHTML = `<option value="">Chọn đồ án quy hoạch</option>${shown.map(o => {
      const text = o.note ? `${o.label} · ${o.note}` : o.label;
      return `<option value="${escapeHtml(o.value)}" title="${escapeHtml(text)}">${escapeHtml(text)}</option>`;
    }).join('')}`;
    if (cur && shown.some(o => o.value === cur)) sel.value = cur;
    sel.size = Math.min(6, Math.max(2, shown.length + 1));
    const count = $('adjProjectCount');
    if (count) count.textContent = opts.length ? (foldName(query).trim() ? `${hits.length}/${opts.length} đồ án` : `${opts.length} đồ án`) : '';
  };
  if (projectOptsCache.length) paint(projectOptsCache);
  void refreshProjectOpts().then(paint);
}

function row(kind, label, f, status, extra = '') {
  return `<div class="adj-file">
    <span class="adj-file-kind">${label}</span>
    <span class="adj-file-name" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</span>
    <button type="button" class="adj-file-del" data-adj-imp="del" data-kind="${kind}" title="Bỏ file">×</button>
    <span class="adj-file-status">${status}</span>
    ${extra}
  </div>`;
}

function dxfStatus() {
  if (!$('adjProject')?.value) return '<span class="adj-warn">Chọn đồ án được điều chỉnh</span>';
  if (reading) return 'Đang đọc ranh và lô đất…';
  if (recordError) return `<span class="adj-bad">${escapeHtml(recordError)}</span>`;
  if (!record) return '';
  const notes = [`Ranh ${fmtNum(Math.round(record.area / 100) / 100)} ha · ${fmtNum(record.payload.lots.length)} lô mới`];
  if (record.unknown) notes.push(`<span class="adj-warn">${record.unknown} lô chưa có loại đất — chọn ở bảng layer</span>`);
  if (record.loose) notes.push('<span class="adj-warn">đồ án chưa có ranh, kiểm tra theo khung bao lô</span>');
  return notes.join(' · ');
}

const LAND_OPTIONS = TT16_LAND_KEYS.map(k => [k, TT16_STYLES[k].label]);

// Mỗi layer hatch một dòng: ô mẫu ký hiệu đang dùng, số lô / diện tích, ô chọn loại đất (để trống = tự nhận theo tên)
function layerTableHtml() {
  if (!record || reading || !record.layers?.length) return '';
  const rows = record.layers.map((g, i) => {
    const picked = TT16_STYLES[overrides[g.layer]] ? overrides[g.layer] : '';
    const key = picked || g.auto;
    const sw = key ? tt16SwatchCss(key, 0.7) || `background:${TT16_STYLES[key].color};` : '';
    const autoText = g.auto ? `Tự nhận: ${TT16_STYLES[g.auto].label}` : '— Chọn loại đất —';
    const opts = LAND_OPTIONS.map(([k, label]) => `<option value="${k}"${k === picked ? ' selected' : ''}>${escapeHtml(label)}</option>`).join('');
    return `<div class="adj-layer${key ? '' : ' is-unknown'}">
      <i class="adj-layer-sw" style="${sw}"></i>
      <span class="adj-layer-name" title="${escapeHtml(g.layer)}">${escapeHtml(g.layer)}</span>
      <small>${fmtNum(g.count)} lô · ${fmtNum(Math.round(g.area))} m²</small>
      <select data-adj-layer="${i}" aria-label="Loại đất của layer ${escapeHtml(g.layer)}"${picked ? ' class="is-manual"' : ''}>
        <option value="">${escapeHtml(autoText)}</option>${opts}</select>
    </div>`;
  }).join('');
  const bad = record.layers.filter(g => !g.auto && !overrides[g.layer]).length;
  return `<div class="adj-layers">
    <div class="adj-layers-head">Layer DXF → loại đất${bad ? ` · <span class="adj-warn">${bad} layer chưa nhận</span>` : ''}</div>${rows}</div>`;
}

function setLayerKey(idx, key) {
  const g = record?.layers?.[idx];
  if (!g) return;
  if (key) overrides[g.layer] = key;
  else delete overrides[g.layer];
  rememberLayer(g.layer, key);
  const out = record.build(overrides);
  record.payload = out.payload;
  record.unknown = out.unknown;
  applyKhToRecord();
  render();
  drawPreview();
}

function imageStatus() {
  if (preparing) return 'Đang chuẩn bị ảnh…';
  if (!scan) return '';
  const size = `${fmtNum(scan.w)}×${fmtNum(scan.h)} px · ${sizeText(scan.blob.size)}`;
  if (!scan.georef) return `${size} · <span class="adj-warn">chưa định vị</span>`;
  const g = scan.georef;
  const how = g.mode === 'fit' ? 'kéo, xoay khớp ranh'
    : g.rms > 0 ? `RMS ${fmtNum(Math.round(g.rms * 10) / 10)} m` : `${g.gcps.length} điểm`;
  return `${size} · <span class="adj-ok">đã định vị (${how})</span>`;
}

function imageExtra() {
  if (!scan) return '';
  const btn = `<button type="button" class="bp-btn${scan.georef ? '' : ' adj-primary'}" data-adj-imp="georef" ${record ? '' : 'disabled title="Đọc DXF xong mới ghép ảnh vào ranh được"'}>${ico('pin')}${scan.georef ? 'Chỉnh lại vị trí ảnh' : 'Đặt ảnh vào ranh'}</button>`;
  const op = scan.georef
    ? `<label class="adj-file-op">Độ trong suốt <input type="range" min="0" max="100" step="5" value="${transparency}" data-adj-imp="op"><output>${transparency}%</output></label>`
    : '';
  return `<div class="adj-file-act">${btn}${op}</div>`;
}

function existingId() {
  const picked = $('adjExisting')?.value || '';
  const typed = ($('adjExistingId')?.value || '').trim().toLowerCase();
  if (/^[a-f0-9]{16}$/.test(picked)) return picked;
  if (/^[a-f0-9]{16}$/.test(typed)) return typed;
  return '';
}

function canSubmit() {
  if (reading || preparing || submitting) return false;
  const stampWait = (khMatch && khMatch.pending.length) || 0;
  if (stampWait) return false;
  if (files.image && !(scan && scan.georef)) return false;
  if (existingId()) return !!(record || (scan && scan.georef) || files.pdf);
  const project = $('adjProject')?.value || '';
  if (record && project) return true;
  return !!(files.pdf && project && $('adjTitle')?.value.trim());
}

function khExtra() {
  if (!files.kh) return '';
  if (!khParsed) return '';
  const n = khParsed.stamps.length;
  if (!n) return '<div class="adj-stamp adj-warn">Không đọc được tem đất trong file ký hiệu.</div>';
  const pend = (khMatch && khMatch.pending) || [];
  const done = (khMatch && khMatch.assigned.length) || 0;
  if (!record) return `<div class="adj-stamp">Đã đọc ${fmtNum(n)} tem. Thêm DXF ranh + hatch để gán vào lô.</div>`;
  const left = (khMatch && khMatch.unmatchedLots && khMatch.unmatchedLots.length) || 0;
  if (!pend.length) return `<div class="adj-stamp adj-ok">Đã gán ${fmtNum(done)}/${fmtNum(n)} tem vào lô.${left ? ` ${fmtNum(left)} lô chưa có tem.` : ''}</div>`;
  return stampPendingBoxHtml({
    pending: pend,
    pickId: stampPick,
    draft: stampDraft,
    lots: stampLots,
    extraClass: 'adj-stamp',
    pickAttr: 'data-adj-imp="stamp" data-stamp',
    skipAttr: 'data-stamp',
    skipExtra: 'data-adj-imp="stamp-skip"',
    whyAttr: 'data-stamp',
    whyExtra: 'data-adj-imp="stamp-why"',
    plusAttr: 'data-stamp',
    plusExtra: 'data-adj-imp="stamp-plus"'
  });
}

function render() {
  const box = $('adjFileList');
  if (box) {
    const rows = [];
    if (files.dxf) rows.push(row('dxf', 'DXF', files.dxf, dxfStatus(), layerTableHtml()));
    if (files.kh) rows.push(row('kh', 'KH', files.kh, `${fmtNum((khParsed && khParsed.stamps.length) || 0)} tem`, khExtra()));
    if (files.image) rows.push(row('image', 'Ảnh', files.image, imageStatus(), imageExtra()));
    if (files.pdf) rows.push(row('pdf', 'PDF', files.pdf, sizeText(files.pdf.size)));
    box.innerHTML = rows.join('');
  }
  const admin = isAdmin();
  const guest = $('adjGuest');
  if (guest) guest.hidden = admin;
  const btn = $('btnAdjSubmit');
  if (btn) {
    btn.disabled = !canSubmit();
    btn.innerHTML = submitting ? `${ico('send')}ĐANG GỬI…`
      : admin ? `${ico('save')}GHI HỒ SƠ ĐIỀU CHỈNH (ADMIN)` : `${ico('send')}GỬI HỒ SƠ CHỜ DUYỆT`;
  }
  const title = $('adjTitle');
  if (title && !title.value) title.placeholder = record ? record.payload.title : 'Tóm tắt nội dung điều chỉnh, dùng để tìm lại';
  const status = $('adjStatus');
  if (status && !submitting) {
    let msg = '';
    const id = existingId();
    if (id && !record && !files.pdf && !(scan && scan.georef)) msg = 'Chọn DXF, ảnh scan đã định vị hoặc PDF để gắn thêm vào hồ sơ.';
    else if (!id && !files.dxf && !files.pdf) msg = 'Chọn PDF quyết định và nhập tóm tắt, hoặc thêm DXF.';
    else if (!id && files.pdf && !$('adjTitle')?.value.trim()) msg = 'Nhập tóm tắt điều chỉnh cục bộ.';
    else if (!id && !$('adjProject')?.value) msg = 'Chọn đồ án được điều chỉnh.';
    else if (files.image && scan && !scan.georef && record) msg = 'Bấm «Đặt ảnh vào ranh» rồi kéo, xoay ảnh cho khung bản vẽ đã phê duyệt trùng ranh điều chỉnh, hoặc bỏ ảnh.';
    else if (khMatch && khMatch.pending.length) msg = `Còn ${fmtNum(khMatch.pending.length)} tem đất chưa gán. Chọn từng tem rồi bấm lô trên bản đồ.`;
    status.textContent = msg;
  }
}

let existingSeq = 0;

async function fillExisting(preferId = '') {
  const sel = $('adjExisting');
  if (!sel) return;
  const seq = ++existingSeq;
  const name = $('adjProject')?.value || '';
  const keep = preferId || sel.value || '';
  if (!name) {
    sel.innerHTML = '<option value="">Hồ sơ mới</option>';
    return;
  }
  let rows = [];
  try { rows = await schemeAdjustments(name); }
  catch (err) { rows = []; }
  if (seq !== existingSeq) return;
  const opts = ['<option value="">Hồ sơ mới</option>'].concat(rows.map(it => {
    const label = `${it.summary || it.title || 'Điều chỉnh cục bộ'}${it.status === 'pending' ? ' · chờ duyệt' : ''}`;
    return `<option value="${escapeHtml(it.id)}">${escapeHtml(label)}</option>`;
  }));
  sel.innerHTML = opts.join('');
  if (keep && [...sel.options].some(o => o.value === keep)) sel.value = keep;
}

// ============================ XỬ LÝ FILE ============================

async function readRecord() {
  const seq = ++readSeq;
  record = null;
  recordError = '';
  const name = $('adjProject')?.value || '';
  if (!files.dxf || !name) { reading = false; render(); drawPreview(); return; }
  reading = true;
  render();
  try {
    const crs = CRS_PRESETS[$('adjCrs')?.value] || CRS_PRESETS.HUE_3;
    const saved = rememberedLayers();
    const out = await adjustRecordFromDxf(files.dxf, { name, crs, overrides: saved });
    if (seq !== readSeq) return;
    overrides = Object.fromEntries(out.layers.filter(g => TT16_STYLES[saved[g.layer]]).map(g => [g.layer, saved[g.layer]]));
    record = out;
    applyKhToRecord();
  } catch (err) {
    if (seq !== readSeq) return;
    recordError = err.message || 'Không đọc được DXF';
  }
  reading = false;
  render();
  drawPreview(true);
}

function dropScan() {
  if (scan) URL.revokeObjectURL(scan.url);
  scan = null;
}

async function setImage(f) {
  const seq = ++prepSeq;
  dropScan();
  files.image = f;
  preparing = true;
  render();
  try {
    const prep = await prepareScan(f);
    if (seq !== prepSeq) return;
    scan = { ...prep, name: f.name, url: URL.createObjectURL(prep.blob), georef: null };
  } catch (err) {
    if (seq !== prepSeq) return;
    files.image = null;
    showToast(`Không đọc được ảnh scan: ${err.message}`, 'error');
  }
  preparing = false;
  render();
  drawPreview();
}

async function addFiles(list) {
  let dxfChanged = false;
  let khFile = null;
  [...(list || [])].forEach(f => {
    const kind = fileKind(f);
    if (kind === 'dxf') { files.dxf = f; dxfChanged = true; }
    else if (kind === 'kh') { files.kh = f; khFile = f; }
    else if (kind === 'pdf') {
      const bad = pdfProblem(f, isAdmin());
      if (bad) showToast(bad, 'error');
      else files.pdf = f;
    } else if (kind === 'image') {
      const bad = scanProblem(f);
      if (bad) showToast(bad, 'error');
      else setImage(f);
    } else showToast(`Bỏ qua ${f.name}: chỉ nhận DXF, ảnh JPG/PNG/WebP và PDF`, 'error');
  });
  if (khFile) {
    stampAssign = {};
    stampSkip = [];
    stampDraft = {};
    stampPick = null;
    try { khParsed = { name: khFile.name, stamps: parseLandStampDxf(await khFile.text()) }; }
    catch (err) { khParsed = { name: khFile.name, stamps: [] }; showToast(`Không đọc được file ký hiệu: ${err.message}`, 'error'); }
    if (record) applyKhToRecord();
  }
  if (dxfChanged) readRecord();
  else { render(); drawPreview(); }
}

function removeFile(kind) {
  files[kind] = null;
  if (kind === 'image') { prepSeq++; dropScan(); preparing = false; drawPreview(); }
  if (kind === 'dxf' || kind === 'kh') {
    readSeq++;
    if (kind === 'dxf') { record = null; overrides = {}; recordError = ''; }
    else { khParsed = null; stampAssign = {}; stampSkip = []; stampDraft = {}; stampPick = null; khMatch = null; stampLots = []; if (record) applyKhToRecord(); }
    reading = false;
    clearPreview();
  }
  render();
}

async function georef() {
  if (!scan || !record) return;
  const g = await openGeoref({
    url: scan.url, w: scan.w, h: scan.h, boundary: record.payload.boundary,
    title: $('adjTitle')?.value.trim() || record.payload.title, initial: scan.georef
  });
  if (g && scan) scan.georef = g;
  render();
  drawPreview();
}

function reset() {
  readSeq++;
  prepSeq++;
  dropScan();
  files = { dxf: null, kh: null, image: null, pdf: null };
  record = null;
  overrides = {};
  khParsed = null;
  stampAssign = {};
  stampSkip = [];
  stampDraft = {};
  stampPick = null;
  khMatch = null;
  stampLots = [];
  recordError = '';
  reading = preparing = false;
  ['adjTitle', 'adjNote'].forEach(id => { const el = $(id); if (el) el.value = ''; });
  clearPreview();
  render();
}

async function submit() {
  if (!canSubmit()) return;
  const admin = isAdmin();
  const sender = $('adjSender')?.value.trim() || '';
  if (!admin && !sender && !existingId()) { showToast('Nhập tên người gửi / đơn vị', 'error'); $('adjSender')?.focus(); return; }
  submitting = true;
  render();
  const id = existingId();
  const hadRecord = !!record;
  let doneNote = '';
  showToast(id ? '⏳ Đang gắn bản vẽ vào hồ sơ…' : (admin ? '⏳ Đang ghi hồ sơ điều chỉnh...' : '⏳ Đang gửi hồ sơ điều chỉnh...'));
  try {
    const scanPart = scan && scan.georef ? { blob: scan.blob, name: scan.name, georef: scan.georef } : null;
    if (id) {
      let scanError = '';
      if (record) {
        const out = await sendAdjustDraw(id, record.payload, scanPart);
        scanError = out.scanError || '';
      } else if (scanPart) await putScan(id, scanPart);
      if (files.pdf) {
        try { await attachAdjustPdfFile(id, files.pdf); }
        catch (err) { showToast(`Chưa gắn được PDF: ${err.message}`, 'error'); }
      }
      if (scanError) showToast(`Hồ sơ đã lưu nhưng chưa gắn được ảnh scan: ${scanError}`, 'error');
      showToast('✓ Đã bổ sung bản vẽ vào hồ sơ điều chỉnh', 'success');
      submitting = false;
      reset();
      fillExisting(id);
      return;
    }
    const title = $('adjTitle')?.value.trim();
    const note = $('adjNote')?.value.trim() || '';
    const name = $('adjProject')?.value || '';
    let out;
    let soTayMa = '';
    try {
      const { ensureSoTayItems } = await import('./catalogTable.js');
      const { soTayMaForTenQH } = await import('./catalogTableCore.js');
      const items = await ensureSoTayItems();
      soTayMa = soTayMaForTenQH(name, items);
    } catch (e) { /* sổ tay chưa tải */ }
    const link = soTayMa ? { soTayMa } : {};
    if (!record) {
      out = await sendAdjustment({ tenQH: name, title, note, sender, pdfOnly: true, ...link }, files.pdf, null);
    } else {
      const payload = { ...record.payload, ...(title ? { title } : {}), sender, note, ...link };
      out = await sendAdjustment(payload, files.pdf, scanPart);
    }
    const savedId = out.item && out.item.id;
    showToast(out.approved ? '✓ Đã ghi hồ sơ điều chỉnh' : '✓ Đã gửi hồ sơ, chờ Admin duyệt', 'success');
    if (out.pdfError) showToast(`Hồ sơ đã lưu nhưng chưa gắn được PDF: ${out.pdfError}`, 'error');
    if (out.scanError) showToast(`Hồ sơ đã lưu nhưng chưa gắn được ảnh scan: ${out.scanError}`, 'error');
    submitting = false;
    reset();
    if (savedId && $('adjExistingId')) $('adjExistingId').value = savedId;
    if (!hadRecord && savedId) doneNote = `Đã lưu quyết định. Mã ${savedId}. Thêm DXF hoặc ảnh scan rồi gửi lại để gắn bản vẽ.`;
    fillExisting(savedId);
  } catch (err) {
    showToast(`Không nhập được hồ sơ: ${err.message}`, 'error');
  } finally {
    submitting = false;
    render();
    if (doneNote && $('adjStatus')) $('adjStatus').textContent = doneNote;
  }
}

/** Gắn bản vẽ vào hồ sơ điều chỉnh đã có mã (panel #adjImportBox phải đang hiện). */
export function focusAdjustSupplement(tenQH, id) {
  const box = $('adjImportBox');
  if (box) box.hidden = false;
  const search = $('adjProjectSearch');
  if (search) search.value = '';
  fillProjects();
  const sel = $('adjProject');
  if (sel && tenQH) {
    const paint = () => {
      if (![...sel.options].some(o => o.value === tenQH)) {
        sel.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(tenQH)}">${escapeHtml(tenQH)}</option>`);
      }
      sel.value = tenQH;
    };
    paint();
    void refreshProjectOpts().then(() => { fillProjects(); paint(); });
  }
  if ($('adjExistingId') && id) $('adjExistingId').value = id;
  fillExisting(id);
  drawPreview();
  render();
  $('adjDrop')?.scrollIntoView({ block: 'nearest' });
}

/**
 * Prefill từ Thẩm định › Điều chỉnh (đã chấm QCVN): không bắt upload lại.
 * Caller mở tab Đề xuất › Điều chỉnh trước (openEntryFlow).
 */
export function prefillAdjustHandoff(opts = {}) {
  const tenQH = String(opts.tenQH || '').trim();
  const id = String(opts.id || '').trim();
  setAdjustPanelVisible(true);
  focusAdjustSupplement(tenQH, id);
  if (opts.title && $('adjTitle')) $('adjTitle').value = String(opts.title).slice(0, 300);
  if (opts.note != null && $('adjNote')) $('adjNote').value = String(opts.note).slice(0, 300);
  const list = [];
  if (opts.dxfFile) list.push(opts.dxfFile);
  if (opts.pdfFile) list.push(opts.pdfFile);
  if (opts.khFile) list.push(opts.khFile);
  if (opts.imageFile) list.push(opts.imageFile);
  if (list.length) addFiles(list);
  else { render(); drawPreview(); }
  showToast('Đã chuyển sang Đề xuất › Điều chỉnh — kiểm tra file rồi Gửi / Ghi hồ sơ.', 'info');
}

export function setAdjustPanelVisible(on) {
  const box = $('adjImportBox');
  if (box) box.hidden = !on;
  if (on) { fillProjects(); fillExisting(); drawPreview(); }
  else clearPreview();
  render();
}

export function initAdjustImport() {
  $('adjProject')?.addEventListener('focus', fillProjects);
  $('adjProject')?.addEventListener('change', () => { readRecord(); fillExisting(); });
  $('adjProjectSearch')?.addEventListener('input', fillProjects);
  $('adjProjectSearch')?.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown') return;
    const sel = $('adjProject');
    if (!sel?.options.length) return;
    e.preventDefault();
    sel.focus();
  });
  $('adjCrs')?.addEventListener('change', readRecord);
  $('adjFiles')?.addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
  const drop = $('adjDrop');
  if (drop) {
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => addFiles(e.dataTransfer.files));
  }
  const list = $('adjFileList');
  list?.addEventListener('click', (e) => {
    const el = e.target.closest('[data-adj-imp]');
    if (!el) return;
    if (el.dataset.adjImp === 'del') removeFile(el.dataset.kind);
    else if (el.dataset.adjImp === 'georef') georef();
    else if (el.dataset.adjImp === 'stamp') {
      if (e.target.closest('[data-adj-imp="stamp-why"],[data-adj-imp="stamp-skip"],[data-adj-imp="stamp-plus"]')) return;
      stampPick = el.dataset.stamp;
      render();
      drawPreview();
    }
    else if (el.dataset.adjImp === 'stamp-why') {
      const id = el.dataset.stamp;
      const stamp = khMatch?.view?.find(s => s.id === id) || khMatch?.pending?.find(s => s.id === id);
      showToast(stampPendingWhy(stamp, stampLots));
    }
    else if (el.dataset.adjImp === 'stamp-plus') {
      confirmKhPlus(el.dataset.stamp);
    }
    else if (el.dataset.adjImp === 'stamp-skip') {
      const id = el.dataset.stamp;
      if (id && !stampSkip.includes(id)) stampSkip.push(id);
      if (id) {
        delete stampAssign[id];
        delete stampDraft[id];
      }
      applyKhToRecord();
      render();
      drawPreview();
    }
  });
  list?.addEventListener('change', (e) => {
    const sel = e.target.closest('select[data-adj-layer]');
    if (sel) setLayerKey(Number(sel.dataset.adjLayer), sel.value);
  });
  map?.on('zoomend', () => {
    if (preview && (map.getZoom() >= TT16_PATTERN_ZOOM) !== previewDetailed) drawPreview();
  });
  list?.addEventListener('input', (e) => {
    const r = e.target.closest('[data-adj-imp="op"]');
    if (!r) return;
    transparency = Number(r.value) || 0;
    const out = r.parentElement.querySelector('output');
    if (out) out.textContent = `${transparency}%`;
    scanLayer?.setOpacity(1 - transparency / 100);
  });
  $('btnAdjSubmit')?.addEventListener('click', submit);
  document.addEventListener('auth:change', render);
  render();
}
