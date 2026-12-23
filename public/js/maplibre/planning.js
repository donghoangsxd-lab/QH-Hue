import { withDataVersion } from '../dataManifest.js';
import { QHPK_TILE_LAYER, QHPK_TILE_MIN_Z } from '../qhpkTiles.js';
import { TT16_PATTERN_ZOOM, loaiDatAliasesForTt16Key, TRAFFIC_WASH_EVENT } from '../tt16Symbols.js';
import { schemePatternFilter } from './symbology.js';
import { ANCHOR } from './style.js';
import { PROTO_PLANS } from './plans.js';
import { registerTt16Images, imageIdForKey } from './tt16Images.js';
import {
  syncFeatureSymbology,
  symbologyStatsReport,
  viewportSymbologyStats,
  lotFillOpacity,
  lotWhitePatternOpacity,
  loaiDatColorExpr,
  hasPatternLandExpr,
  transportLandExpr,
  clearSymbologyCache,
  resolveLotPaint
} from './symbology.js';
import {
  EMPTY_OUTLINE_FC,
  outlineFeaturesFromPolygon,
  ringLinesDropClipEdges,
  dropClipEdgeLines
} from './tileEdgeLine.js';
import { queueRanhApply } from './ranhLayer.js';

/** Hoa văn TT16 trên lớp QHC 1/10.000 — thấp hơn ngưỡng chung (QHPK/QHCT vẫn 16). */
export const QHC_10000_PATTERN_ZOOM = 15;

/**
 * line-width viền lô theo zoom. MapLibre từ chối cả lớp line nếu các mốc interpolate không tăng nghiêm ngặt:
 * QHC 1/10.000 có patZ=15 nên mốc 15.5 đứng sau patZ-0.01=14.99 → lớp plan-qhc_10000-line không được gắn (mất ranh lô).
 * Chỉ thêm mốc 15.5 khi nó nằm giữa mốc đầu và patZ-0.01; QHPK/QHCT (patZ=16) giữ nguyên biểu thức cũ.
 */
export function outlineLineWidthExpr(minz, patZ) {
  const z0 = Math.min(minz, 13);
  const expr = ['interpolate', ['linear'], ['zoom'], z0, 0.5];
  if (15.5 > z0 && 15.5 < patZ - 0.01) expr.push(15.5, 0.5);
  expr.push(patZ - 0.01, 0.6, patZ, 1.5, 17, 1.85, 18, 2);
  return expr;
}

function patternZoomForSlug(slug) {
  return slug === 'qhc_10000' ? QHC_10000_PATTERN_ZOOM : TT16_PATTERN_ZOOM;
}

/** Layer IDs của map chính (click/parity). Clone planMap không ghi đè. */
export const PLANNING_LAYER_IDS = [];

export const PATTERN_SOURCE_ID = null;
export const PATTERN_LAYER_ID = null;

const mapBindings = new WeakMap(); // map → { onSource, onIdle, timer, localIds }
const planningMaps = new Set();
let washWired = false;
function wireWash() {
  if (washWired || typeof window === 'undefined') return;
  washWired = true;
  window.addEventListener(TRAFFIC_WASH_EVENT, () => refreshPlanningWash());
}

/** Ẩn phần bi_thay_the (so sánh trước/sau: bật hide=false). */
let hideSuperseded = true;
/** slug/key nguồn gộp (qhc_10000…) → visible */
const planVisibility = new Map();
/** ma_do_an / slug đồ án → visible (mặc định true) */
const schemeVisibility = new Map();
/** Lọc ranh theo cấp (qhct/qhpk/qhc) — giữ khi applyAllFilters. */
let ranhCap = null;

function sourceId(slug) {
  return `plan-${slug}`;
}

/** GeoJSON viền đã lọc mép tile — không line trực tiếp trên source-layer polygon PMTiles. */
function outlineSourceId(slug) {
  return `plan-${slug}-outline`;
}

function layerIds(slug) {
  return {
    solid: `plan-${slug}-solid`,
    white: `plan-${slug}-white`,
    line: `plan-${slug}-line`,
    highlight: `plan-${slug}-highlight`,
    ranh: `plan-${slug}-ranh`
  };
}

function ensureOutlineSource(map, slug) {
  const oid = outlineSourceId(slug);
  if (!map.getSource(oid)) {
    map.addSource(oid, { type: 'geojson', data: EMPTY_OUTLINE_FC });
  }
  return oid;
}

function clipZoomForPlan(map, plan) {
  // Zoom ô thật bị kẹp theo sourceMaxZoom của nguồn (trên đó MapLibre overzoom ô cũ) — không phải plan.maxzoom.
  const maxz = Number.isFinite(plan.sourceMaxZoom) ? plan.sourceMaxZoom : (plan.maxzoom ?? 16);
  const z = Math.floor(Number(map.getZoom()) || 0);
  return Math.min(Math.max(0, z), maxz);
}

function patternLayerId(slug, key) {
  return `plan-${slug}-pat-${key}`;
}

/** fill-sort-key: thu_tu_uu_tien khi có; không thì scaleBase + rank k. */
function sortKeyExpr(scaleBase) {
  return [
    'to-number',
    [
      'coalesce',
      ['get', 'thu_tu_uu_tien'],
      [
        '+',
        scaleBase * 1e6,
        ['match', ['coalesce', ['get', 'k'], ''], 'I', 2, 'D', 1, 0]
      ]
    ]
  ];
}

function allowedSchemeSlugs() {
  const allowed = [];
  let anyOff = false;
  for (const [slug, on] of schemeVisibility) {
    if (on === false) anyOff = true;
    else allowed.push(slug);
  }
  if (!schemeVisibility.size || !anyOff) return null; // chưa lọc từng đồ án
  return allowed;
}

function baseFilter() {
  const parts = [];
  if (hideSuperseded) {
    // Tile STEP 1 không có attr → coalesce false; tile STEP 2+ ẩn bi_thay_the=true.
    parts.push(['!=', ['to-boolean', ['coalesce', ['get', 'bi_thay_the'], false]], true]);
  }
  const allowed = allowedSchemeSlugs();
  if (allowed) {
    if (!allowed.length) {
      parts.push(['==', ['get', 'ma_do_an'], '__none__']);
    } else {
      parts.push([
        'in',
        ['coalesce', ['get', 'ma_do_an'], ['get', 's'], ''],
        ['literal', allowed]
      ]);
    }
  }
  if (!parts.length) return null;
  if (parts.length === 1) return parts[0];
  return ['all', ...parts];
}

/** Lớp pat-* gắn filter loai_dat/l = khóa — applyAllFilters không được nuốt mất. */
function patternKeyFromLayerId(layerId) {
  const m = String(layerId || '').match(/-pat-(.+)$/);
  return m ? m[1] : null;
}

/** Khớp khóa TT16 hoặc alias lớp CAD trên tile (DAT_Cayxanhhanche ↔ CX-HC). */
function patternLoaiFilter(patKey) {
  const aliases = loaiDatAliasesForTt16Key(patKey);
  const lowered = [...new Set(aliases.map((v) => String(v).toLowerCase()))];
  if (!lowered.length) {
    return ['==', ['coalesce', ['get', 'loai_dat'], ['get', 'l'], ''], patKey];
  }
  const match = ['match', ['downcase', ['coalesce', ['get', 'loai_dat'], ['get', 'l'], '']]];
  for (const v of lowered) match.push(v, true);
  match.push(false);
  return match;
}

/** Lọc khung chữ nhật tạm từ export-ranh (bbox tile index), giữ ranh polygon thật. */
function ranhNoBboxFilter() {
  return ['all',
    ['!=', ['coalesce', ['get', 'loai_dat'], ''], 'RANH_BBOX'],
    ['!=', ['to-boolean', ['coalesce', ['get', 'approximate'], false]], true]
  ];
}

function applyFilter(map, layerId) {
  if (!map.getLayer(layerId)) return;
  let f = baseFilter();
  if (/plan-ranh_do_an-ranh/.test(layerId)) {
    // Nhãn (planLabelsB) và catalog QHCT đã bỏ RANH_BBOX; lớp fill/line trước đây vẫn vẽ → khung chữ nhật quanh QHC.
    const noBbox = ranhNoBboxFilter();
    f = f ? ['all', f, noBbox] : noBbox;
    if (ranhCap) {
      const capF = ['==', ['get', 'cap'], ranhCap];
      f = ['all', f, capF];
    }
  }
  const patKey = patternKeyFromLayerId(layerId);
  if (patKey) {
    const keyFilter = schemePatternFilter(patKey, patternLoaiFilter(patKey));
    f = f ? ['all', f, keyFilter] : keyFilter;
  }
  map.setFilter(layerId, f);
}

function applyAllFilters(map, localIds) {
  for (const id of localIds) applyFilter(map, id);
}

function pmtilesUrl(plan) {
  if (plan.url) return plan.url;
  const rel = `data/${plan.root}/${plan.slug}.pmtiles`;
  const abs = new URL(rel, document.baseURI).href;
  return `pmtiles://${withDataVersion(abs)}`;
}

const FS_FILL = loaiDatColorExpr();
const FS_HAS_PATTERN = ['==', ['feature-state', 'hp'], 1];
const LOAI_HAS_PATTERN = hasPatternLandExpr();
const FS_TRANSPORT = ['==', ['feature-state', 'tr'], 1];
const LOAI_TRANSPORT = transportLandExpr();
/**
 * Không bọc feature-state trong any() cùng match loai_dat — trên WebGL nhánh
 * feature-state chưa gán có thể làm cả any() thành false → tô nhầm màu đất thay vì trắng.
 */

const ROAD_PATTERN_KEYS = new Set(['GT', 'T-GT', 'C-GTDT', 'C-GTDN']);

function isPlanOn(slug) {
  if (!planVisibility.has(slug)) return true;
  return planVisibility.get(slug) !== false;
}

// Chia đôi so sánh cấp: mỗi bản đồ (nửa trái / nửa phải) chỉ hiện nguồn của cấp bên đó.
// null = không ép, theo planVisibility chung.
const mapPlanAllow = new WeakMap();
/** Chia đôi: nới minzoom lớp plan-* (và nhớ range cũ để restore). */
const splitLowZoom = new WeakMap();
const splitZoomSaved = new WeakMap();

export function setMapPlanAllow(map, slugs) {
  if (!map) return;
  if (!slugs) mapPlanAllow.delete(map);
  else mapPlanAllow.set(map, new Set(slugs));
}
export function getMapPlanAllow(map) {
  const s = map && mapPlanAllow.get(map);
  return s ? [...s] : null;
}
function isPlanOnFor(map, slug) {
  const allow = mapPlanAllow.get(map);
  if (allow && !allow.has(slug)) return false;
  return isPlanOn(slug);
}
function isSplitLowZoom(map) {
  return !!(map && splitLowZoom.get(map));
}

/**
 * Chia đôi: hạ minzoom lớp quy hoạch về 0 để thấy lô ở khung TP/tỉnh.
 * Nguồn vector vẫn overzoom từ tile thấp nhất có sẵn (PMTiles header).
 */
export function setSplitPlanLowZoom(map, on) {
  if (!map?.getStyle) return;
  if (on) {
    splitLowZoom.set(map, true);
    const saved = splitZoomSaved.get(map) || new Map();
    for (const layer of map.getStyle()?.layers || []) {
      const id = String(layer.id || '');
      if (!id.startsWith('plan-')) continue;
      if (!map.getLayer(id)) continue;
      if (!saved.has(id)) {
        saved.set(id, {
          min: Number.isFinite(layer.minzoom) ? layer.minzoom : 0,
          max: Number.isFinite(layer.maxzoom) ? layer.maxzoom : 24
        });
      }
      try { map.setLayerZoomRange(id, 0, saved.get(id).max || 24); } catch { /* */ }
    }
    splitZoomSaved.set(map, saved);
    return;
  }
  splitLowZoom.delete(map);
  const saved = splitZoomSaved.get(map);
  if (!saved) return;
  for (const [id, range] of saved) {
    if (!map.getLayer(id)) continue;
    try { map.setLayerZoomRange(id, range.min ?? 0, range.max ?? 24); } catch { /* */ }
  }
  splitZoomSaved.delete(map);
}

function setLayersVisibility(map, slug, visible) {
  const ids = layerIds(slug);
  const vis = visible ? 'visible' : 'none';
  for (const [key, id] of Object.entries(ids)) {
    if (!map.getLayer(id)) continue;
    // highlight: luôn visible khi plan bật — opacity theo feature-state (không GeoJSON clip).
    map.setLayoutProperty(id, 'visibility', vis);
  }
  const hiHalo = `${ids.highlight}-halo`;
  if (map.getLayer(hiHalo)) map.setLayoutProperty(hiHalo, 'visibility', vis);
  // Fill ranh (plan-ranh_do_an-ranh-fill) — không nằm trong layerIds().
  const ranhFill = `${ids.ranh}-fill`;
  if (map.getLayer(ranhFill)) map.setLayoutProperty(ranhFill, 'visibility', vis);
  const style = map.getStyle();
  for (const layer of style?.layers || []) {
    if (String(layer.id).startsWith(`plan-${slug}-pat-`) && map.getLayer(layer.id)) {
      map.setLayoutProperty(layer.id, 'visibility', vis);
    }
  }
}

/**
 * Style + lọc ranh đồ án theo cấp.
 * QHCT (CB-136): xanh #2563eb, chấm-đứt, dày ~80% ranh QHC (2.8/4/4.5 → 2.24/3.2/3.6).
 * QHPK/QHC: đỏ #ef4444. cap null → không đổi lọc cap.
 * @param {'qhct'|'qhpk'|'qhc'|null} cap
 */
export function applyRanhCapStyle(map, cap) {
  if (!map) return;
  ranhCap = cap || null;
  const fillId = 'plan-ranh_do_an-ranh-fill';
  applyFilter(map, fillId);
  // Chỉ còn lớp fill opacity 0 (bắt click). Ranh không có tô; nét vẽ từ GeoJSON LineString (ranhLayer.js).
  if (map.getLayer(fillId)) {
    try {
      map.setPaintProperty(fillId, 'fill-color', cap === 'qhct' ? '#2563eb' : '#ef4444');
      map.setPaintProperty(fillId, 'fill-opacity', 0);
    } catch { /* */ }
  }
}
/**
 * Thêm nguồn + lớp quy hoạch (merged hoặc per-plan proto).
 * opts.clone: map phụ (planMap) — không đè PLANNING_LAYER_IDS của map chính.
 */
export function addPlanningLayers(map, plans = PROTO_PLANS, opts = {}) {
  const isClone = !!opts.clone;
  // Ảnh pattern TT16 nặng — trì hoãn khi deferSync (màu đặc loai_dat đủ cho first paint).
  let { registered, missing } = opts.deferSync
    ? { registered: new Set(), missing: [] }
    : registerTt16Images(map);
  const localIds = [];
  if (!isClone && !opts.append) PLANNING_LAYER_IDS.length = 0;

  const ordered = [...plans].sort((a, b) => (a.scaleBase || 0) - (b.scaleBase || 0));
  // Ẩn nguồn trước khi addLayer — tránh fetch tile rồi mới set visibility.
  if (typeof opts.initialVisible === 'function') {
    for (const plan of ordered) {
      if (!opts.initialVisible(plan)) planVisibility.set(plan.slug, false);
    }
  }
  const counted = new Set();
  let lastReport = null;
  const imageSet = registered;
  const ensuredPat = new Set();
  const trackId = (id) => {
    localIds.push(id);
    if (!isClone) PLANNING_LAYER_IDS.push(id);
  };
  // Opacity lấy lúc gắn lớp (live) — tránh stale closure khi lazy mount QHPK.

  /** Viền GeoJSON: màu stroke Leaflet; gần trắng → slate (tránh dải sáng tuyệt đối khi sót mép tile). */
  function outlineInk(paint) {
    const raw = String(paint?.strokeColor || paint?.solidColor || paint?.ink || '#334155').trim();
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw);
    if (!m) return raw || '#334155';
    let hex = m[1];
    if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
    const n = parseInt(hex, 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    if (r >= 220 && g >= 220 && b >= 220) return '#334155';
    return `#${hex}`;
  }

  function solidFillOpacityExpr(solidOp) {
    // z<16: mọi lô kể cả GT tô solidOp (Leaflet roadLotStyle xám — không ép 0).
    return solidOp;
  }

  function whiteFillOpacityExpr(patOp, solidOp) {
    // z≥16 parity Leaflet: GT → solidOp xám; có pattern → patOp (mặc định 0 = nền trong suốt + hatch);
    // không pattern → solidOp. Lớp *-white không #ffffee (tránh seam trắng mép tile).
    const expr = ['case'];
    if (LOAI_TRANSPORT) expr.push(LOAI_TRANSPORT, solidOp);
    expr.push(FS_TRANSPORT, solidOp);
    if (LOAI_HAS_PATTERN) expr.push(LOAI_HAS_PATTERN, patOp);
    expr.push(FS_HAS_PATTERN, patOp, solidOp);
    return expr;
  }

  function whiteFillColorExpr() {
    // GT / lô thường: FS_FILL (GT = #5b5b5b). Pattern: màu không quan trọng khi patOp≈0.
    // không #ffffee — tránh seam tuyệt đối khi slider > 0 (không WHITE_LAYER_COLOR).
    return FS_FILL;
  }

  const ensurePatternLayers = (slug, sid, keys, sortKey, beforeLineId, sourceLayer, minz, maxz) => {
    // maxzoom lớp pat phải > TT16_PATTERN_ZOOM (exclusive). QHC từng maxzoom=16 → hatch chết.
    // Tôn trọng plan.maxzoom (bridge pilot = 14): không ép ≥18 kẻo hatch bridge đè qhct_500.
    const patZ = patternZoomForSlug(slug);
    const patMinZ = Math.max(patZ, minz || 0);
    const planMax = Number(maxz);
    if (Number.isFinite(planMax) && planMax <= patMinZ) return;
    const patMaxZ = Number.isFinite(planMax)
      ? planMax
      : Math.max(patZ + 2, 18);
    for (const key of keys) {
      if (ROAD_PATTERN_KEYS.has(key)) continue;
      const stamp = `${sid}:${key}`;
      if (ensuredPat.has(stamp)) continue;
      if (!imageSet.has(key) || !map.hasImage(imageIdForKey(key))) continue;
      const lid = patternLayerId(slug, key);
      if (map.getLayer(lid)) {
        // Chữa filter bị applyAllFilters nuốt key (trước khi có patternKeyFromLayerId).
        applyFilter(map, lid);
        try { map.setLayerZoomRange(lid, patMinZ, patMaxZ); } catch { /* */ }
        try {
          map.setPaintProperty(lid, 'fill-outline-color', 'rgba(0,0,0,0)');
          map.setPaintProperty(lid, 'fill-antialias', false);
        } catch { /* */ }
        ensuredPat.add(stamp);
        continue;
      }
      const before = map.getLayer(beforeLineId) ? beforeLineId : ANCHOR.admin;
      // Filter theo loai_dat/l — tránh nhiều lớp pat opacity 0 ghi stencil đục nền.
      // Alias CAD (DAT_*) + khóa TT16; filter không đọc feature-state.
      const keyFilter = schemePatternFilter(key, patternLoaiFilter(key));
      const layer = {
        id: lid,
        type: 'fill',
        source: sid,
        'source-layer': sourceLayer,
        minzoom: patMinZ,
        maxzoom: patMaxZ,
        layout: { 'fill-sort-key': sortKey },
        paint: {
          // Sprite combo (nền + nét TT16); không xoay thêm. Lớp *-white opacity 0 với pattern.
          'fill-pattern': imageIdForKey(key),
          'fill-opacity': 1,
          'fill-antialias': false,
          'fill-outline-color': 'rgba(0,0,0,0)'
        }
      };
      const f = baseFilter();
      layer.filter = f ? ['all', f, keyFilter] : keyFilter;
      map.addLayer(layer, before);
      trackId(lid);
      ensuredPat.add(stamp);
      if (!isPlanOnFor(map, slug)) map.setLayoutProperty(lid, 'visibility', 'none');
    }
  };

  let destroyed = false;
  let syncEnabled = !opts.deferSync;
  const OUTLINE_FEAT_CAP = 8000;

  function setOutlineData(slug, fc) {
    const src = map.getSource(outlineSourceId(slug));
    if (src && typeof src.setData === 'function') src.setData(fc || EMPTY_OUTLINE_FC);
  }

  function queryPlanFillLayers(plan) {
    const ids = layerIds(plan.slug);
    const layers = [];
    if (plan.kind === 'boundary' || plan.level === 'ranh') {
      const fillId = `${ids.ranh}-fill`;
      if (map.getLayer(fillId)) layers.push(fillId);
      return layers;
    }
    for (const id of [ids.solid, ids.white]) {
      if (map.getLayer(id)) layers.push(id);
    }
    const style = map.getStyle();
    const prefix = `plan-${plan.slug}-pat-`;
    for (const layer of style?.layers || []) {
      if (String(layer.id).startsWith(prefix) && map.getLayer(layer.id)) layers.push(layer.id);
    }
    return layers;
  }

  // Ranh đồ án (PMTiles ranh_do_an): KHÔNG dựng nét từ mảnh tile ở đây. Mảnh tile bị cắt theo lưới ô
  // (đổi theo zoom) nên stroke lộ đường thẳng dọc mép ô. Nét ranh vẽ từ GeoJSON LineString của polygon
  // đầy đủ (catalog) — xem ranhLayer.js / axisLayers.js / qhpkRanhGl.js.
  /** Dựng GeoJSON viền lô từ polygon đã render — bỏ cạnh clip tile (parity Leaflet realRuns). */
  function syncPlanOutlines(plan) {
    const ids = layerIds(plan.slug);
    const isRanh = plan.kind === 'boundary' || plan.level === 'ranh';
    const lineId = isRanh ? ids.ranh : ids.line;
    if (!map.getSource(outlineSourceId(plan.slug)) || !map.getLayer(lineId)) return;
    if (!isPlanOnFor(map, plan.slug)) {
      setOutlineData(plan.slug, EMPTY_OUTLINE_FC);
      return;
    }
    const minLineZ = plan.minzoom ?? 0;
    if (!isSplitLowZoom(map) && (map.getZoom() || 0) < minLineZ - 0.05) {
      setOutlineData(plan.slug, EMPTY_OUTLINE_FC);
      return;
    }
    if (isRanh) return;
    const fillLayers = queryPlanFillLayers(plan);
    if (!fillLayers.length) {
      setOutlineData(plan.slug, EMPTY_OUTLINE_FC);
      return;
    }
    let feats = [];
    try {
      feats = map.queryRenderedFeatures({ layers: fillLayers }) || [];
    } catch {
      setOutlineData(plan.slug, EMPTY_OUTLINE_FC);
      return;
    }
    const clipZ = clipZoomForPlan(map, plan);
    const out = [];
    const seen = new Set();
    for (const f of feats) {
      if (!f?.geometry) continue;
      const props = f.properties || {};
      const paint = resolveLotPaint(props, { images: imageSet });
      if (!paint.strokeOn) continue;
      const fid = f.id ?? props.id ?? props.i;
      const c0 = f.geometry.type === 'Polygon'
        ? f.geometry.coordinates?.[0]?.[0]
        : f.geometry.coordinates?.[0]?.[0]?.[0];
      const sig = `${f.source}:${fid}:${c0?.[0]}:${c0?.[1]}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      const ink = outlineInk(paint);
      // Lớp line dùng chung baseFilter (allowlist đồ án / bi_thay_the) → feature viền phải mang cùng thuộc tính,
      // nếu không filter 'in ma_do_an' loại hết viền khi lọc theo đồ án (mất ranh lô QHPK).
      const lineProps = { ink };
      const maDoAn = props.ma_do_an ?? props.s;
      if (maDoAn != null) lineProps.ma_do_an = maDoAn;
      if (props.bi_thay_the != null) lineProps.bi_thay_the = props.bi_thay_the;
      let lines = dropClipEdgeLines(outlineFeaturesFromPolygon(f, clipZ, lineProps), clipZ);
      // realRuns lọc cả vòng → ring mảnh nhưng BỎ cạnh trùng lưới/mép buffer ô (không stroke mép clip).
      if (!lines.length) {
        lines = ringLinesDropClipEdges(f.geometry, lineProps, clipZ);
      }
      out.push(...lines);
      if (out.length >= OUTLINE_FEAT_CAP) break;
    }
    setOutlineData(plan.slug, {
      type: 'FeatureCollection',
      features: out.length > OUTLINE_FEAT_CAP ? out.slice(0, OUTLINE_FEAT_CAP) : out
    });
  }

  /** Mẫu thời gian runSync (idle) — soak / __maplibrePlanSync. */
  const syncMsLog = [];

  const runSync = () => {
    if (destroyed || !syncEnabled) return;
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    try {
      // Đồng bộ visibility theo planVisibility chung (map chính + planMap) — gồm ranh_do_an.
      for (const plan of ordered) {
        setLayersVisibility(map, plan.slug, isPlanOnFor(map, plan.slug));
      }
      const activePlans = ordered.filter((p) => isPlanOnFor(map, p.slug));
      const { stats, patternKeys } = syncFeatureSymbology(map, {
        plans: activePlans,
        images: imageSet,
        counted
      });
      if (stats.total > 0) {
        lastReport = symbologyStatsReport(stats);
        if (!isClone) window.__maplibreSymbology = lastReport;
      }
      // Chỉ gắn fill-pattern cho khóa đang có trong tile (tránh hàng trăm layer treo GL).
      // Opacity: feature-state.sk hoặc loai_dat/l khớp khóa → hiện ngay khi lớp đã có.
      if (patternKeys?.size) {
        for (const plan of ordered) {
          if (plan.kind === 'boundary') continue;
          if (!isPlanOnFor(map, plan.slug)) continue;
          if (!isSplitLowZoom(map) && map.getZoom() < patternZoomForSlug(plan.slug) - 0.05) continue;
          const sid = sourceId(plan.slug);
          if (!map.getSource(sid)) continue;
          ensurePatternLayers(
            plan.slug,
            sid,
            patternKeys,
            sortKeyExpr(plan.scaleBase || 0),
            layerIds(plan.slug).line,
            plan.sourceLayer || QHPK_TILE_LAYER,
            plan.minzoom,
            plan.maxzoom
          );
        }
      }
      try { raisePlanLinesIfNeeded(); } catch { /* */ }
      for (const plan of ordered) {
        if (!isPlanOnFor(map, plan.slug)) continue;
        if (!map.getSource(sourceId(plan.slug))) continue;
        try { syncPlanOutlines(plan); } catch { /* */ }
      }
      // Viewport stats chỉ khi parity/probe yêu cầu — tránh queryRenderedFeatures mỗi idle
      if (!isClone && window.__maplibreNeedViewportStats) {
        try {
          const layers = PLANNING_LAYER_IDS.filter((id) => /-(solid|white)$/.test(id));
          window.__maplibreViewportSymbology = viewportSymbologyStats(map, layers, imageSet);
        } catch { /* */ }
      }
    } finally {
      const t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const ms = Math.round((t1 - t0) * 100) / 100;
      syncMsLog.push(ms);
      if (syncMsLog.length > 180) syncMsLog.shift();
      if (!isClone) {
        const sum = syncMsLog.reduce((a, b) => a + b, 0);
        window.__maplibrePlanSync = {
          lastMs: ms,
          n: syncMsLog.length,
          maxMs: Math.max(...syncMsLog),
          avgMs: Math.round((sum / syncMsLog.length) * 100) / 100,
          samples: syncMsLog.slice()
        };
      }
    }
  };

  function ensurePlanMounted(plan) {
    const sid = sourceId(plan.slug);
    const ids = layerIds(plan.slug);
    if (map.getSource(sid)) {
      // Chia đôi cần srcMinZ=0: source đã gắn với minzoom cao → gỡ để gắn lại bên dưới.
      let remount = false;
      if (isSplitLowZoom(map)) {
        try {
          const spec = map.getSource(sid).serialize?.() || {};
          if (Number.isFinite(spec.minzoom) && spec.minzoom > 0) remount = true;
        } catch { /* */ }
      }
      if (!remount) {
        setLayersVisibility(map, plan.slug, isPlanOnFor(map, plan.slug));
        return;
      }
      try {
        const style = map.getStyle();
        for (const layer of style?.layers || []) {
          const id = String(layer.id || '');
          if (id === ids.solid || id === ids.white || id === ids.line || id === ids.highlight
            || id === ids.ranh || id === `${ids.ranh}-fill`
            || id.startsWith(`plan-${plan.slug}-pat-`)) {
            try { map.removeLayer(id); } catch { /* */ }
          }
        }
        if (map.getSource(outlineSourceId(plan.slug))) {
          try { map.removeSource(outlineSourceId(plan.slug)); } catch { /* */ }
        }
        map.removeSource(sid);
      } catch (err) {
        console.warn('[planning] remount low-zoom', plan.slug, err);
        setLayersVisibility(map, plan.slug, isPlanOnFor(map, plan.slug));
        return;
      }
    }

    const promoteId = plan.promoteId || (plan.merged ? 'id' : 'i');
    const sourceLayer = plan.sourceLayer || QHPK_TILE_LAYER;
    const minz = plan.minzoom ?? QHPK_TILE_MIN_Z;
    const maxz = plan.maxzoom ?? 16;
    // Chia đôi: nguồn + lớp từ z0 (overzoom tile thấp nhất) để so sánh khung TP.
    const splitZ = isSplitLowZoom(map);

    const srcMinZ = splitZ
      ? 0
      : ((plan.level === 'qhc' || plan.slug === 'qhc_10000')
        ? Math.min(minz, 8)
        : minz);
    // sourceMaxZoom: khớp header PMTiles (bridge qhpk-pilot=16). Lớp có thể cao hơn để overzoom.
    // Gộp qhct_500/qhpk_2000: dùng maxz (20/18) — có tile gốc. Không kẹp 16 trên nguồn gộp.
    const srcMaxZ = Number.isFinite(plan.sourceMaxZoom)
      ? plan.sourceMaxZoom
      : maxz;
    map.addSource(sid, {
      type: 'vector',
      url: pmtilesUrl(plan),
      promoteId,
      minzoom: srcMinZ,
      maxzoom: srcMaxZ
    });

    const before = map.getLayer(ANCHOR.admin) ? ANCHOR.admin : undefined;
    const sortKey = sortKeyExpr(plan.scaleBase || 0);
    let filter = baseFilter();
    if (plan.pilotBridge) {
      const noEmptyPromoteId = ['!=', ['coalesce', ['get', 'i'], ''], ''];
      filter = filter ? ['all', filter, noEmptyPromoteId] : noEmptyPromoteId;
    }

    if (plan.kind === 'boundary' || plan.level === 'ranh') {
      // Fill PMTiles (opacity thấp) để syncPlanOutlines query được; viền GeoJSON
      // đã lọc mép tile (tileEdgeLine). Style OUTLINE_QHPK đỏ đứt; QHCT → styleRanhForCap.
      const fillId = `${ids.ranh}-fill`;
      const oid = ensureOutlineSource(map, plan.slug);
      map.addLayer({
        id: fillId,
        type: 'fill',
        source: sid,
        'source-layer': sourceLayer,
        minzoom: minz,
        maxzoom: maxz,
        paint: {
          'fill-color': '#ef4444',
          // 0 như Leaflet fillOpacity 0 — MapLibre queryRenderedFeatures không xét opacity, vẫn bắt click.
          'fill-opacity': 0,
          'fill-antialias': false,
          // Mặc định MapLibre = fill-color → stroke mép tile trắng/sáng.
          'fill-outline-color': 'rgba(0,0,0,0)'
        }
      }, before);
      // Không thêm lớp line trên nguồn polygon PMTiles (ranh vẽ ở ranhLayer, nguồn GeoJSON LineString).
      trackId(fillId);      return;
    }

    const fillOp = lotFillOpacity();
    const whitePatOp = lotWhitePatternOpacity();
    // QHC 1/10.000: hạ minzoom lớp tô (không dưới 8) để overview tỉnh thấy fill khi tick.
    // Chia đôi: fill từ z0.
    const fillMinZ = splitZ
      ? 0
      : (plan.level === 'qhc' || plan.slug === 'qhc_10000'
        ? Math.min(minz, 8)
        : minz);
    const patZ = patternZoomForSlug(plan.slug);
    const solid = {
      id: ids.solid,
      type: 'fill',
      source: sid,
      'source-layer': sourceLayer,
      minzoom: fillMinZ,
      maxzoom: Math.min(patZ, maxz),
      layout: { 'fill-sort-key': sortKey },
      paint: {
        'fill-color': FS_FILL,
        'fill-opacity': solidFillOpacityExpr(fillOp),
        'fill-antialias': false,
        'fill-outline-color': 'rgba(0,0,0,0)'
      }
    };
    if (filter) solid.filter = filter;
    map.addLayer(solid, before);

    const white = {
      id: ids.white,
      type: 'fill',
      source: sid,
      'source-layer': sourceLayer,
      minzoom: Math.max(patZ, minz),
      layout: { 'fill-sort-key': sortKey },
      paint: {
        // z≥patZ: nền gần trắng + pattern đè. Pure #ffffff fill-color không hiện trên
        // raster vệ tinh (WebGL); WHITE_LAYER_COLOR (#ffffee) vẫn ≥235 từng kênh khi opacity 1.
        'fill-color': whiteFillColorExpr(),
        'fill-opacity': whiteFillOpacityExpr(whitePatOp, fillOp),
        'fill-antialias': false,
        'fill-outline-color': 'rgba(0,0,0,0)'
      }
    };
    if (maxz > patZ) white.maxzoom = maxz;
    if (filter) white.filter = filter;
    map.addLayer(white, before);

    // Viền hiển thị: GeoJSON đã bỏ cạnh clip (Leaflet realRuns). Không line trên polygon PMTiles.
    const oid = ensureOutlineSource(map, plan.slug);
    const lineMinZ = splitZ ? 0 : minz;
    map.addLayer({
      id: ids.line,
      type: 'line',
      source: oid,
      minzoom: lineMinZ,
      layout: { 'line-sort-key': sortKey, 'line-cap': 'butt', 'line-join': 'round' },
      paint: {
        'line-color': ['coalesce', ['get', 'ink'], '#0f172a'],
        'line-opacity': 0.95,
        // Đủ dày từ zoom thấp; từ z16 ≈ FRAME_PX (Leaflet lotFrameWeight).
        'line-width': outlineLineWidthExpr(lineMinZ || minz, patZ)
      }
      // Không đặt maxzoom: GeoJSON outline source không bị giới hạn zoom; outline luôn hiện.
    }, before);

    // Viền chọn/hover: line trên CÙNG vector source + feature-state (promoteId).
    // Không vẽ từ geometry queryRenderedFeatures (đã clip 1 tile → viền cắt thẳng).
    // Hover = motif hệ thống (halo mềm + nét sáng mỏng); selected giữ trắng đậm hơn.
    const hiFilter = filter || null;
    const hiHaloId = `${ids.highlight}-halo`;
    map.addLayer({
      id: hiHaloId,
      type: 'line',
      source: sid,
      'source-layer': sourceLayer,
      minzoom: fillMinZ,
      ...(maxz > fillMinZ ? { maxzoom: maxz } : {}),
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
        visibility: isPlanOnFor(map, plan.slug) ? 'visible' : 'none'
      },
      paint: {
        'line-color': 'rgba(255,255,255,0.45)',
        'line-width': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          5,
          ['boolean', ['feature-state', 'hover'], false],
          4,
          0
        ],
        'line-opacity': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          0.55,
          ['boolean', ['feature-state', 'hover'], false],
          1,
          0
        ],
        'line-blur': 0.6
      },
      ...(hiFilter ? { filter: hiFilter } : {})
    }, before);
    map.addLayer({
      id: ids.highlight,
      type: 'line',
      source: sid,
      'source-layer': sourceLayer,
      minzoom: fillMinZ,
      ...(maxz > fillMinZ ? { maxzoom: maxz } : {}),
      layout: {
        'line-cap': 'butt',
        'line-join': 'round',
        visibility: isPlanOnFor(map, plan.slug) ? 'visible' : 'none'
      },
      paint: {
        'line-color': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          '#ffffff',
          ['boolean', ['feature-state', 'hover'], false],
          '#e0f2fe',
          '#ffffff'
        ],
        'line-width': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          2.5,
          ['boolean', ['feature-state', 'hover'], false],
          1.6,
          0
        ],
        'line-opacity': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          1,
          ['boolean', ['feature-state', 'hover'], false],
          1,
          0
        ]
      },
      ...(hiFilter ? { filter: hiFilter } : {})
    }, before);

    trackId(ids.solid);
    trackId(ids.white);
    trackId(ids.line);
    trackId(hiHaloId);
    trackId(ids.highlight);
    if (!isPlanOnFor(map, plan.slug)) setLayersVisibility(map, plan.slug, false);
  }

  for (const plan of ordered) {
    // Lazy: chưa bật thì chưa addSource (tránh Range header QHC/QHCT lúc boot).
    if (!isPlanOn(plan.slug)) continue;
    ensurePlanMounted(plan);
  }

  // Nâng toàn bộ lớp viền (GeoJSON line) lên trên mọi lớp tô/hatch của plans.
  // Thứ tự: scaleBase tăng dần → qhc_10000-line < qhpk_2000-line < qhct_500-line.
  // Giải quyết: qhct_500 white-fill đè lên qhpk_2000-line tại z17-18 vùng chồng lấn.
  function raisePlanLines() {
    for (const plan of ordered) {
      if (plan.kind === 'boundary') continue;
      const { line } = layerIds(plan.slug);
      if (map.getLayer(line)) {
        try { map.moveLayer(line, ANCHOR.admin); } catch { /* */ }
      }
    }
  }
  raisePlanLines();

  // Lớp pat-* / white gắn muộn (lazy theo khóa trong tile) nằm sau line → hatch che viền. Nâng lại khi cần.
  function raisePlanLinesIfNeeded() {
    const layers = map.getStyle()?.layers || [];
    let lastFill = -1;
    let firstLine = Infinity;
    const lineIds = new Set(ordered.filter((p) => p.kind !== 'boundary').map((p) => layerIds(p.slug).line));
    layers.forEach((l, i) => {
      if (lineIds.has(l.id)) firstLine = Math.min(firstLine, i);
      else if (/^plan-.+-(solid|white|pat-.+)$/.test(l.id)) lastFill = Math.max(lastFill, i);
    });
    if (firstLine < lastFill) raisePlanLines();
  }

  let syncTimer = 0;
  const scheduleSync = () => {
    if (destroyed || syncTimer) return;
    syncTimer = setTimeout(() => {
      syncTimer = 0;
      runSync();
    }, 400);
  };

  const onSource = (e) => {
    if (!e.isSourceLoaded) return;
    const sid = String(e.sourceId || '');
    if (!sid.startsWith('plan-')) return;
    scheduleSync();
  };
  const onIdle = () => scheduleSync();
  map.on('sourcedata', onSource);
  map.on('idle', onIdle);
  mapBindings.set(map, { onSource, onIdle, getTimer: () => syncTimer, restyleWash });
  planningMaps.add(map);
  wireWash();
  if (syncEnabled) queueMicrotask(runSync);

  // Pha trắng khi bật giao thông (trafficWash): màu lô nằm trong feature-state, cache bỏ qua lô đã gán.
  // Khi wash đổi (bật/tắt GT, hoặc tắt GT 1/25.000 bằng chip B.2 sau khi chuyển sang 1/10.000) phải xoá cache
  // rồi gán lại, nếu không lô 1/10.000 vẫn giữ màu pha trắng dù wash đã tắt.
  function restyleWash() {
    if (destroyed) return;
    clearSymbologyCache(map);
    counted.clear();
    runSync();
  }

  const api = {
    registered: [...registered],
    missingPatterns: missing,
    imageIds: [...registered].map(imageIdForKey),
    layerIds: [...localIds],
    plans: ordered,
    getSymbologyReport: () => lastReport,
    enableSync() {
      if (!registered.size) {
        const again = registerTt16Images(map);
        registered = again.registered;
        missing = again.missing;
        for (const k of registered) imageSet.add(k);
        api.registered = [...registered];
        api.missingPatterns = missing;
        api.imageIds = [...registered].map(imageIdForKey);
      }
      syncEnabled = true;
      scheduleSync();
    },
    resync: runSync,
    setOpacity(op) {
      const solidOp = Number.isFinite(op) ? op : lotFillOpacity();
      const patOp = lotWhitePatternOpacity();
      for (const id of localIds) {
        if (!map.getLayer(id)) continue;
        try {
          if (/-(solid)$/.test(id)) {
            map.setPaintProperty(id, 'fill-opacity', solidFillOpacityExpr(solidOp));
          } else if (/-(white)$/.test(id)) {
            map.setPaintProperty(id, 'fill-opacity', whiteFillOpacityExpr(patOp, solidOp));
          }
        } catch { /* */ }
      }
      runSync();
    },
    setPlanVisible(slug, visible) {
      planVisibility.set(slug, !!visible);
      if (visible) {
        const plan = ordered.find((p) => p.slug === slug);
        if (plan) {
          ensurePlanMounted(plan);
          raisePlanLines();
        }
      }
      setLayersVisibility(map, slug, !!visible);
      runSync();
    },
    styleRanhForCap(cap) {
      applyRanhCapStyle(map, cap);
    },
    setHideSuperseded(hide) {
      hideSuperseded = !!hide;
      applyAllFilters(map, localIds);
      runSync();
    },
    getHideSuperseded: () => hideSuperseded,
    isPlanVisible: isPlanOn,
    isSchemeVisible(slug) {
      if (!schemeVisibility.has(slug)) return true;
      return schemeVisibility.get(slug) !== false;
    },
    setSchemeVisible(slug, visible) {
      schemeVisibility.set(slug, !!visible);
      applyAllFilters(map, localIds);
      runSync();
      if (!isClone) queueRanhApply();
    },
    setSchemesVisible(slugs, visible) {
      for (const s of slugs || []) schemeVisibility.set(s, !!visible);
      applyAllFilters(map, localIds);
      runSync();
      if (!isClone) queueRanhApply();
    },
    /** Chỉ hiện các slug trong allow; known (toàn catalog) → false. Xóa lọc khi allow rỗng. */
    setSchemeAllowlist(allowedSlugs, knownSlugs) {
      const allow = new Set(allowedSlugs || []);
      if (!allow.size) {
        schemeVisibility.clear();
      } else {
        const known = knownSlugs?.length ? knownSlugs : [...schemeVisibility.keys()];
        for (const s of known) schemeVisibility.set(s, allow.has(s));
        for (const s of allow) schemeVisibility.set(s, true);
      }
      applyAllFilters(map, localIds);
      runSync();
      if (!isClone) queueRanhApply();
    },
    clearSchemeVisibility() {
      schemeVisibility.clear();
      applyAllFilters(map, localIds);
      runSync();
      if (!isClone) queueRanhApply();
    },
    cloneTo(otherMap) {
      return addPlanningLayers(otherMap, ordered, { clone: true });
    },
    destroy() {
      destroyed = true;
      if (syncTimer) {
        clearTimeout(syncTimer);
        syncTimer = 0;
      }
      try {
        map.off('sourcedata', onSource);
        map.off('idle', onIdle);
      } catch { /* */ }
      clearSymbologyCache(map);
      counted.clear();
      mapBindings.delete(map);
      planningMaps.delete(map);
    }
  };
  return api;
}

/** Lớp fill QHC 1/25.000 (vision GeoJSON) — click vùng tổ chức không gian như Leaflet. */
export const QHC25_PICK_LAYERS = [
  'axis-qhc25-vision-fill',
  'axis-qhc25-vision-water',
  'axis-qhc25-vision-green'
];

export function planningQueryLayers() {
  const plan = PLANNING_LAYER_IDS.filter((id) =>
    /-(solid|white)$/.test(id) || /-pat-/.test(id)
  );
  // QHC25 không nằm trong PLANNING_LAYER_IDS (axisLayers riêng); luôn nối id cố định.
  return plan.concat(QHC25_PICK_LAYERS);
}

export function featurePriority(feat, plans = PROTO_PLANS) {
  const props = feat?.properties || {};
  if (props.thu_tu_uu_tien != null && Number.isFinite(Number(props.thu_tu_uu_tien))) {
    return Number(props.thu_tu_uu_tien);
  }
  const src = String(feat?.source || '');
  const slug = src.replace(/^plan-/, '');
  const plan = plans.find((p) => p.slug === slug);
  const scale = plan?.scaleBase || 0;
  const k = props.k;
  const rank = k === 'I' ? 2 : k === 'D' ? 1 : 0;
  const patBonus = /-pat-/.test(String(feat?.layer?.id || feat?.layer || '')) ? 1 : 0;
  return scale * 10 + rank + patBonus;
}

export function setAllPlansVisible(map, paintInfo, visible) {
  const plans = paintInfo?.plans || [];
  for (const p of plans) {
    if (p.kind === 'boundary') continue;
    paintInfo.setPlanVisible?.(p.slug, visible);
  }
}

/** Làm mới màu lô quy hoạch MapLibre khi trạng thái pha trắng giao thông đổi. */
export function refreshPlanningWash() {
  for (const map of planningMaps) {
    try { mapBindings.get(map)?.restyleWash?.(); } catch { /* */ }
  }
}
