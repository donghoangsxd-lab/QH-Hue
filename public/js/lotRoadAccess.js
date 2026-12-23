/**
 * Tải lười dữ liệu giao thông sẵn có của webapp và nhận diện tuyến đường tiếp cận + lộ giới cho lô đất MapLibre.
 * - Tầng 1: lớp mang-luoi-giao-thong (chuyen-nganh/index.json qua /gcs/…) hoặc giaothong10.json (QHC 1/10.000)
 * - Tầng 2: bảng lộ giới pháp lý public/data/road-widths-qd.json + tim đường QHC 1/10.000 sẵn có
 * - Tầng 3: đo vuông góc sang mép lô đối diện từ các lô cùng đồ án đang có trong source MapLibre
 * Không tải thêm file OSM tĩnh riêng.
 */

import { gcsObjectPath } from './htktModel.js';
import { withAssetVersion } from './gbaVersion.js';
import { roadSectionOf } from './roadSections.js';
import { detectLotRoadAccess, geomCentroidLngLat, isRoadSurfaceLot, isWaterLot } from './lotRoadAccessCore.js';

let _cnIndexPromise = null;
let _qdWidthsPromise = null;
let _gt10Promise = null;
const _schemeRoadsCache = new Map();

function toAssetUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const gcs = gcsObjectPath(s);
  // /gcs/chuyen-nganh/… immutable 1 năm trên CF — bắt buộc ?v=SHELL_V.
  if (gcs) return withAssetVersion(`/gcs/${gcs}`);
  if (/^projects\//.test(s)) return withAssetVersion(`/gcs/${s}`);
  if (/^https?:\/\//.test(s)) return s;
  return withAssetVersion(s.replace(/^\//, ''));
}

async function fetchJsonSafe(url) {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function loadChuyenNganhIndex() {
  if (!_cnIndexPromise) {
    _cnIndexPromise = fetchJsonSafe(withAssetVersion('data/chuyen-nganh/index.json'))
      .then((d) => (d && Array.isArray(d.layers) ? d.layers : []));
  }
  return _cnIndexPromise;
}

function loadDecisionWidths() {
  if (!_qdWidthsPromise) {
    _qdWidthsPromise = fetchJsonSafe(withAssetVersion('data/road-widths-qd.json'))
      .then((d) => (d && d.roads && typeof d.roads === 'object' ? d.roads : {}));
  }
  return _qdWidthsPromise;
}

function loadQhc10Roads() {
  if (!_gt10Promise) {
    _gt10Promise = fetchJsonSafe(withAssetVersion('data/qhc2045/giaothong10.json'))
      .then((d) => (Array.isArray(d?.features) ? d.features.filter((f) => f?.properties?.L !== 's') : []));
  }
  return _gt10Promise;
}

async function loadTier1RoadsForScheme(slug) {
  const key = String(slug || '').trim();
  if (!key) return [];
  if (_schemeRoadsCache.has(key)) return _schemeRoadsCache.get(key);

  const task = (async () => {
    if (key === 'qhc-trung-tam' || key === 'qhc-hue-2045') {
      return await loadQhc10Roads();
    }
    const layers = await loadChuyenNganhIndex();
    const hit = layers.find((l) =>
      l &&
      l.scheme === key &&
      l.sector === 'giao-thong' &&
      l.status === 'quy-hoach' &&
      l.geomType === 'LineString' &&
      /mang-luoi-giao-thong/i.test(l.file || '') &&
      !/duong-sat|duong-thuy/i.test(l.file || '')
    );
    if (hit?.file) {
      const gj = await fetchJsonSafe(toAssetUrl(hit.file));
      if (Array.isArray(gj?.features) && gj.features.length) return gj.features;
    }
    return [];
  })();

  _schemeRoadsCache.set(key, task);
  return task;
}

function lotSlugOf(feat) {
  const p = feat?.properties || {};
  return String(p.ma_do_an || p.s || String(feat?.source || '').replace(/^plan-/, '')).trim();
}

function lotIdOf(feat) {
  const p = feat?.properties || {};
  const id = feat?.id ?? p.id ?? p.i ?? '';
  return String(id);
}

function geomBbox(geom) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (node) => {
    if (!Array.isArray(node)) return;
    if (typeof node[0] === 'number') {
      if (node[0] < w) w = node[0];
      if (node[0] > e) e = node[0];
      if (node[1] < s) s = node[1];
      if (node[1] > n) n = node[1];
      return;
    }
    for (const c of node) walk(c);
  };
  walk(geom?.coordinates);
  return [w, s, e, n];
}

function collectNearbySiblings(map, feat, { sourceLayer = 'lots' } = {}) {
  if (!map || !feat?.source || !feat?.geometry) return [];
  const selfId = lotIdOf(feat);
  const selfSlug = lotSlugOf(feat);
  const [w, s, e, n] = geomBbox(feat.geometry);
  if (!Number.isFinite(w)) return [];
  const PAD = 0.0014; // ~150 m
  let raw = [];
  try {
    raw = map.querySourceFeatures(feat.source, { sourceLayer }) || [];
  } catch {
    return [];
  }
  const byId = new Map();
  for (const f of raw) {
    if (!f?.geometry) continue;
    const id = lotIdOf(f);
    if (selfId && id === selfId) continue;
    const slug = lotSlugOf(f);
    if (selfSlug && slug && slug !== selfSlug) continue;
    const b = geomBbox(f.geometry);
    if (b[2] < w - PAD || b[0] > e + PAD || b[3] < s - PAD || b[1] > n + PAD) continue;
    const k = id || `anon-${byId.size}`;
    // Giữ mảnh có nhiều đỉnh hơn nếu trùng id giữa các tile
    const prev = byId.get(k);
    if (!prev || JSON.stringify(f.geometry.coordinates).length > JSON.stringify(prev.geometry.coordinates).length) {
      byId.set(k, f);
    }
  }
  return [...byId.values()];
}

/**
 * Nhận diện tuyến đường tiếp cận & lộ giới cho 1 lô đang chọn trên MapLibre.
 */
const _lotRoadAccessCache = new WeakMap();

/** Kết quả nhận diện theo từng feature lô (bảng thông tin + nút chép dùng chung, không tính lại). */
export function resolveLotRoadAccess(map, feat, opts = {}) {
  if (feat && typeof feat === 'object' && _lotRoadAccessCache.has(feat)) {
    return _lotRoadAccessCache.get(feat);
  }
  const task = computeLotRoadAccess(map, feat, opts).catch((err) => {
    if (feat && typeof feat === 'object') _lotRoadAccessCache.delete(feat);
    throw err;
  });
  if (feat && typeof feat === 'object') _lotRoadAccessCache.set(feat, task);
  return task;
}

async function computeLotRoadAccess(map, feat, { sourceLayer = 'lots' } = {}) {
  const empty = { frontages: [], stats: { candidateEdges: 0, tier1: 0, tier2: 0, tier3: 0, skipped: 0 } };
  if (!feat?.geometry) return empty;
  const props = feat.properties || {};
  if (isRoadSurfaceLot(props) || isWaterLot(props)) return empty;
  const center = geomCentroidLngLat(feat.geometry);
  if (!center) return empty;

  const slug = lotSlugOf(feat);
  const [tier1Roads, tier2Roads, decisionWidths] = await Promise.all([
    loadTier1RoadsForScheme(slug),
    loadQhc10Roads(),
    loadDecisionWidths()
  ]);
  const siblingLots = collectNearbySiblings(map, feat, { sourceLayer });

  return detectLotRoadAccess({
    lotGeom: feat.geometry,
    lotProps: props,
    siblingLots,
    tier1Roads,
    tier2Roads,
    decisionWidths,
    roadSectionOf
  });
}
