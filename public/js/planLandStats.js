// Phân tích sử dụng đất quy hoạch trong vùng đo diện tích. Lấy mẫu lưới đều trong polygon đo (≈ SAMPLE_MAX điểm),
// mỗi điểm mẫu nhận loại đất của lô QH chứa nó; diện tích loại = tỷ lệ điểm mẫu × diện tích đo.
// Các đồ án chồng nhau (quy hoạch phân khu chứa quy hoạch chi tiết, bản điều chỉnh…): ưu tiên đồ án có ranh tổng nhỏ hơn
// (chi tiết hơn), lô QH theo phường xếp cuối. Phần không rơi vào lô nào ghi "Chưa có lô quy hoạch".
// Điểm trong lô tính theo hàng (scanline, chẵn-lẻ): lô hàng nghìn đỉnh chỉ cắt mỗi hàng mẫu 1 lần.
// Một thửa địa chính (analyzeParcelPlan) ít lô nên cắt hình học chính xác thay cho lấy mẫu, cùng thứ tự ưu tiên.
import { state, infraLabels, BUFFER_COLORS, layerType, getPlanScenarioList } from './state.js';
import { planLotsIn } from './projectFiles.js';
import { landColor, landPatternKey, infraStyleKey, tt16SwatchCss, TT16_STYLES } from './tt16Symbols.js';
import { escapeHtml, fmtNum, formatPlanArea, planItems } from './utils.js';
import { landCode } from './mapEngine.js';
import { namesOfProject } from './projectNames.js';
import { planLevelOf } from './generalPlan.js';
import { parcelMixSlices, landUseHint, shownNoneArea } from './planMix.js';
import { clipPriority, subtractMasks } from './planClip.js';
import { loadQhpkOverlaps } from './qhpkOverlapIndex.js';
import { landStatLabel, PENDING_LAND_STAT_LABEL } from './lotPopup.js';
import { geodesicAreaM2 } from './workers/lib/measure.js';


const SAMPLE_MAX = 40000;
// Lưới phủ cả khung bao: vùng đo mảnh, chéo thì khung lớn hơn nhiều polygon, giới hạn số ô để không tràn bộ nhớ
const GRID_MAX = SAMPLE_MAX * 6;
const M_PER_DEG = 111320;
const NONE_COLOR = '#475569';

function polysOf(g) {
  if (!g) return [];
  if (g.type === 'Polygon') return [g.coordinates];
  if (g.type === 'MultiPolygon') return g.coordinates;
  if (g.type === 'GeometryCollection') return (g.geometries || []).flatMap(polysOf);
  return [];
}

// Gọi visit(chỉ số ô) cho các điểm mẫu nằm trong polys (luật chẵn-lẻ trên mọi vòng: lỗ thủng tự trừ ra)
function scanPolys(polys, b, grid, visit) {
  const { x0, y0, dx, dy, nx, ny } = grid;
  const r0 = Math.max(0, Math.ceil((b[1] - y0) / dy - 0.5));
  const r1 = Math.min(ny - 1, Math.floor((b[3] - y0) / dy - 0.5));
  const xs = [];
  for (let r = r0; r <= r1; r++) {
    const y = y0 + (r + 0.5) * dy;
    xs.length = 0;
    polys.forEach(p => p.forEach(ring => {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const yi = ring[i][1];
        const yj = ring[j][1];
        if ((yi > y) !== (yj > y)) xs.push(ring[i][0] + ((ring[j][0] - ring[i][0]) * (y - yi)) / (yj - yi));
      }
    }));
    if (xs.length < 2) continue;
    xs.sort((a, c) => a - c);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - x0) / dx - 0.5));
      const c1 = Math.min(nx - 1, Math.ceil((xs[k + 1] - x0) / dx - 0.5) - 1);
      for (let c = c0; c <= c1; c++) visit(r * nx + c);
    }
  }
}

function boxOf(polys) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  polys.forEach(p => (p[0] || []).forEach(([x, y]) => {
    if (x < b[0]) b[0] = x;
    if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x;
    if (y > b[3]) b[3] = y;
  }));
  return b;
}

const boxArea = (b) => (Array.isArray(b) ? Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]) : Infinity);

// Loại đất thống kê: landStatLabel (tách pending khỏi Đất khác); màu pie / bảng = hatch TT16 khi có khóa.
const PENDING_STAT_COLOR = '#b45309';
function lotClass(lot, byId) {
  if (lot.kind !== 'DXF') {
    const item = byId.get(lot.id);
    const code = item ? layerType(item) : '';
    const key = code ? infraStyleKey(code, lot.layer, item.name) : landPatternKey(lot.layer, lot.name);
    const s = key && TT16_STYLES[key];
    if (s || code) {
      const label = landStatLabel({ ...lot, name: lot.name || item?.name || '' });
      if (label === PENDING_LAND_STAT_LABEL) {
        return { label, color: PENDING_STAT_COLOR, key: '' };
      }
      const shown = label && label !== 'Đất khác'
        ? label
        : (s ? s.label : infraLabels[code] || code);
      return { label: shown, color: s ? s.color : BUFFER_COLORS[code] || '#94a3b8', key: s ? key : '' };
    }
  }
  const key = landPatternKey(lot.layer, lot.name);
  const style = key ? TT16_STYLES[key] : null;
  const label = landStatLabel(lot);
  return {
    label,
    color: label === PENDING_LAND_STAT_LABEL
      ? PENDING_STAT_COLOR
      : ((style && style.color) || landColor(lot.layer) || '#94a3b8'),
    key: key || ''
  };
}

// Lô QH giao khung box, xếp theo thứ tự ưu tiên (lô đứng trước giữ phần chồng lấn).
// opts.level khác QHPK: không cộng lô phường (lô không gắn đồ án, không thuộc cấp đó)
async function lotsInBox(box, opts = {}) {
  const { projects, wardLots } = await planLotsIn(box, opts);
  projects.sort((a, b) => boxArea(a.bbox) - boxArea(b.bbox));
  const byId = new Map([...state.rawDataList, ...state.planDataList, ...getPlanScenarioList()].map(it => [it.id, it]));
  const seenIds = new Set();
  const lots = [];
  const push = (lot) => {
    const polys = polysOf(lot.geometry);
    if (!polys.length) return;
    const b = boxOf(polys);
    if (b[0] > box[2] || b[2] < box[0] || b[1] > box[3] || b[3] < box[1]) return;
    lots.push({ lot, polys, b });
  };
  projects.forEach(p => p.lots.forEach(lot => {
    if (lot.kind !== 'DXF') seenIds.add(lot.id);
    push(lot);
  }));
  if (!opts.level || opts.level === 'QHPK') {
    wardLots.forEach(lot => { if (lot.kind === 'DXF' || !seenIds.has(lot.id)) push(lot); });
  }
  return { projects, lots, byId };
}

/**
 * ring: vòng polygon đo [[lng, lat], …] (đã khép). → { area, rows: [{ label, color, key, area, pct, lots }], none,
 * lotCount, projects: [tên đồ án có lô trong vùng], step (m) }
 */
export async function analyzePlanLand(ring) {
  const area = geodesicAreaM2(turf.polygon([ring]));
  const box = boxOf([[ring]]);
  const { projects, lots, byId } = await lotsInBox(box);

  const midLat = (box[1] + box[3]) / 2;
  const mx = M_PER_DEG * Math.cos(midLat * Math.PI / 180);
  const boxM2 = (box[2] - box[0]) * mx * (box[3] - box[1]) * M_PER_DEG;
  const step = Math.max(0.5, Math.sqrt(area / SAMPLE_MAX), Math.sqrt(boxM2 / GRID_MAX));
  const dy = step / M_PER_DEG;
  const dx = step / mx;
  const grid = { x0: box[0], y0: box[1], dx, dy, nx: Math.max(1, Math.ceil((box[2] - box[0]) / dx)), ny: Math.max(1, Math.ceil((box[3] - box[1]) / dy)) };

  // owner: -2 ngoài vùng đo, -1 trong vùng đo chưa có lô, ≥ 0 chỉ số lô (lô ưu tiên cao quét trước, giữ ô)
  const owner = new Int32Array(grid.nx * grid.ny).fill(-2);
  let total = 0;
  scanPolys([[ring]], box, grid, (i) => { owner[i] = -1; total++; });
  if (!total) {
    const [x, y] = turf.pointOnFeature(turf.polygon([ring])).geometry.coordinates;
    const c = Math.min(grid.nx - 1, Math.max(0, Math.floor((x - box[0]) / dx)));
    const r = Math.min(grid.ny - 1, Math.max(0, Math.floor((y - box[1]) / dy)));
    owner[r * grid.nx + c] = -1;
    total = 1;
  }
  lots.forEach((l, idx) => scanPolys(l.polys, l.b, grid, (i) => { if (owner[i] === -1) owner[i] = idx; }));

  const hits = new Map();
  let none = 0;
  owner.forEach(v => {
    if (v === -1) none++;
    else if (v >= 0) hits.set(v, (hits.get(v) || 0) + 1);
  });

  const per = area / total;
  const rows = new Map();
  const files = new Set();
  hits.forEach((n, idx) => {
    const { lot } = lots[idx];
    const c = lotClass(lot, byId);
    const row = rows.get(c.label) || rows.set(c.label, { ...c, n: 0, lots: 0 }).get(c.label);
    row.n += n;
    row.lots++;
    if (lot.file) files.add(lot.file);
  });
  const list = [...rows.values()]
    .map(r => ({ label: r.label, color: r.color, key: r.key, lots: r.lots, area: r.n * per, pct: (r.n / total) * 100 }))
    .sort((a, b) => b.area - a.area);
  return {
    area,
    rows: list,
    none: { area: none * per, pct: (none / total) * 100 },
    lotCount: hits.size,
    projects: projects.map(p => p.tenQH).filter(n => files.has(n)),
    step
  };
}

// Mảnh giao nhỏ hơn ngưỡng là vệt lệch ranh giữa thửa địa chính và lô CAD, không tính thành loại đất
const SLIVER_M2 = 0.5;

function geomPieces(feature) {
  if (!feature) return [];
  const g = feature.type === 'Feature' ? feature.geometry : feature;
  if (!g?.type) return [];
  if (g.type === 'GeometryCollection') return (g.geometries || []).flatMap(geomPieces);
  if (g.type === 'FeatureCollection') return (g.features || []).flatMap(geomPieces);
  return [g];
}

function pushGeom(bucket, key, feature) {
  const bits = geomPieces(feature);
  if (!bits.length || !key) return;
  if (!bucket[key]) bucket[key] = [];
  bucket[key].push(...bits);
}

function nonePieces(rest) {
  if (!rest) return [];
  try {
    return geodesicAreaM2(rest) >= SLIVER_M2 ? geomPieces(rest) : [];
  } catch {
    return [];
  }
}

/** Gắn pickKey. byLot / byFull dùng geom (phần giao clipPriority), cùng hình với diện tích. */
function attachLotPicks(res) {
  if (!res) return res;
  const byLot = {};
  const byFull = {};
  const seen = new Map();
  (res.parts || []).forEach((p, i) => {
    const id = `lot:${i}`;
    p.pickKey = id;
    const clip = p.geom;
    if (clip) pushGeom(byLot, id, clip);
    const label = p.label;
    if (!label || !clip) return;
    let bag = seen.get(label);
    if (!bag) {
      bag = new Set();
      seen.set(label, bag);
    }
    if (bag.has(clip)) return;
    bag.add(clip);
    pushGeom(byFull, label, clip);
  });
  res.shapes = res.shapes || { byLabel: {}, none: [] };
  res.shapes.byLot = byLot;
  res.shapes.byFull = byFull;
  return res;
}

/** Lấy hình học tô bản đồ theo khóa dòng (lô riêng) hoặc loại đất / phần trống. */
export function landGeomsOf(shapes, key) {
  if (!shapes || !key) return [];
  if (key === '__none') return shapes.none || [];
  return shapes.byLot?.[key] || shapes.byFull?.[key] || shapes.byLabel?.[key] || [];
}

function boxesHit(a, b) {
  return a && b && a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

let overlapTask = null;

/** Cặp thắng/thua trong public/data/qhpk-overlaps.json, cùng loader với lớp bản đồ. Thiếu file thì mảng rỗng. */
function loadOverlapPairs() {
  if (overlapTask) return overlapTask;
  overlapTask = loadQhpkOverlaps();
  return overlapTask;
}

function sideNames(side) {
  const out = [];
  if (!side) return out;
  if (side.name) out.push(String(side.name));
  if (side.label && side.label !== side.name) out.push(String(side.label));
  return out;
}

/**
 * QHPK/QHCT: trong vùng chồng cùng cấp, bỏ phần lô của đồ án thua (file overlaps đã chọn bên thắng).
 * Chỉ cắt lô có bbox chạm vùng chồng và vùng chồng chạm vùng đo.
 */
async function excludeSuperseded(lots, extras, sketch, level) {
  const same = { lots, extras, superseded: 0 };
  if (level !== 'QHPK' && level !== 'QHCT') return same;
  const pairs = await loadOverlapPairs();
  if (!pairs.length || !sketch) return same;
  const sketchBox = boxOf(polysOf(sketch));
  const masksByName = new Map();
  for (const pair of pairs) {
    if (!pair?.geom || !pair.loser) continue;
    const box = Array.isArray(pair.bbox) ? pair.bbox : boxOf(polysOf(pair.geom));
    if (!boxesHit(sketchBox, box)) continue;
    for (const name of sideNames(pair.loser)) {
      if (!masksByName.has(name)) masksByName.set(name, []);
      masksByName.get(name).push(pair.geom);
    }
  }
  if (!masksByName.size) return same;
  const removed = [];
  const trim = async (geom, file) => {
    const masks = file && masksByName.get(file);
    if (!masks || !geom) return geom;
    const cut = await subtractMasks(geom, masks);
    if (cut.removed.length) removed.push(...cut.removed);
    return cut.geom;
  };
  const nextLots = [];
  for (const item of lots) {
    const geom = await trim(item.lot?.geometry, item.lot?.file);
    if (!geom) continue;
    nextLots.push(geom === item.lot.geometry ? item : { ...item, lot: { ...item.lot, geometry: geom } });
  }
  const nextExtras = [];
  for (const item of extras) {
    const geom = await trim(item.extra?.geometry, item.extra?.file);
    if (!geom) continue;
    nextExtras.push(geom === item.extra.geometry ? item : { ...item, extra: { ...item.extra, geometry: geom } });
  }
  let superseded = 0;
  if (removed.length) {
    const inside = await clipPriority(sketch, removed, { minArea: 0 });
    superseded = inside.parts.reduce((sum, part) => sum + part.area, 0);
  }
  return { lots: nextLots, extras: nextExtras, superseded };
}

function measuredArea(geometry) {
  try { return geodesicAreaM2(geometry) || 0; }
  catch { return geodesicAreaM2({ type: 'Feature', properties: {}, geometry }) || 0; }
}

/**
 * Loại đất QH trên 1 thửa, cắt hình học chính xác: phần thửa còn lại lần lượt giao với lô theo thứ tự ưu tiên.
 * geometry: Polygon | MultiPolygon (WGS84). opts.level / includeHidden truyền cho planLotsIn.
 * opts.extras: lô tĩnh cắt sau đồ án nhập [{ geometry, label, color, key, name, sub, file }].
 * → như analyzePlanLand, thêm exact: true và parts từng lô. Cắt theo cấp thì không lấy mẫu lưới (tránh lẫn cấp khác).
 * Lô ranh hỏng bị bỏ qua (res.skipped), không làm hỏng cả bảng.
 */
export async function analyzeParcelPlan(geometry, opts = {}) {
  const polys = polysOf(geometry);
  if (!polys.length) throw new Error('thửa không có hình');
  const area = measuredArea(geometry);
  const box = boxOf(polys);
  const { projects, lots, byId } = await lotsInBox(box, opts);
  const extras = (opts.extras || []).flatMap(extra => {
    const ep = polysOf(extra.geometry);
    if (!ep.length) return [];
    const b = boxOf(ep);
    if (b[0] > box[2] || b[2] < box[0] || b[1] > box[3] || b[3] < box[1]) return [];
    return [{ extra }];
  });

  const shapes = [];
  const tags = [];
  const addShape = (geom, tag) => {
    if (!geom) return;
    shapes.push(geom);
    tags.push(tag);
  };
  const trimmed = await excludeSuperseded(lots, extras, geometry, opts.level);
  for (const { lot } of trimmed.lots) addShape(lot.geometry, { lot });
  for (const { extra } of trimmed.extras) addShape(extra.geometry, { extra });
  const clipped = await clipPriority(geometry, shapes, { minArea: SLIVER_M2 });
  if (clipped.skipped) console.warn(`Cắt quy hoạch bỏ qua ${clipped.skipped} lô do ranh không hợp lệ`);
  const parts = clipped.parts.map((hit) => ({ ...tags[hit.index], area: hit.area, geom: hit.geom }));
  const rest = clipped.rest;

  const files = new Set();
  const rows = new Map();
  const byLabel = {};
  const detail = parts.map((part) => {
    const a = part.area;
    if (part.extra) {
      const c = part.extra;
      const row = rows.get(c.label) || rows.set(c.label, { label: c.label, color: c.color, key: c.key || '', area: 0, lots: 0 }).get(c.label);
      row.area += a;
      row.lots++;
      if (c.file) files.add(c.file);
      pushGeom(byLabel, c.label, part.geom);
      return {
        lot: { file: c.file || '', plan: null, layer: c.label || '', name: c.name || '' },
        name: c.name || c.label, label: c.label,
        color: c.color, key: c.key || '', sub: c.sub || '', desc: c.desc || '', area: a, pct: (a / area) * 100,
        geom: part.geom, sourceGeom: c.geometry || null
      };
    }
    const { lot } = part;
    const c = lotClass(lot, byId);
    const row = rows.get(c.label) || rows.set(c.label, { ...c, area: 0, lots: 0 }).get(c.label);
    row.area += a;
    row.lots++;
    pushGeom(byLabel, c.label, part.geom);
    if (lot.file) files.add(lot.file);
    const item = lot.kind !== 'DXF' ? byId.get(lot.id) : null;
    return {
      lot, name: item ? item.name : landCode(lot), ...c, sub: '', area: a, pct: (a / area) * 100,
      geom: part.geom, sourceGeom: lot.geometry || null
    };
  });
  const covered = parts.reduce((s, p) => s + p.area, 0);
  const none = Math.max(0, area - covered);
  return attachLotPicks({
    area,
    rows: [...rows.values()].map(r => ({ ...r, pct: (r.area / area) * 100 })).sort((a, b) => b.area - a.area),
    none: { area: none, pct: (none / area) * 100 },
    lotCount: parts.length,
    projects: projects.map(p => p.tenQH).filter(n => files.has(n)),
    exact: true,
    skipped: clipped.skipped,
    superseded: trimmed.superseded,
    parts: detail.sort((a, b) => b.area - a.area),
    shapes: { byLabel, none: nonePieces(rest) }
  });
}

/**
 * Thửa cắt với lớp vùng QHC (lô 1/10.000, vùng 1/25.000). features theo thứ tự vẽ: vùng vẽ sau nằm trên giữ phần
 * chồng lấn, như khi bấm lô trên bản đồ. classify(f) → { label, color, key, name, sub, desc }.
 * → { area, rows: [{ label, color, key, area, pct, lots }], none, parts: [{ …classify, area, pct }] }
 */
export async function analyzeParcelZones(geometry, features, classify) {
  const polys = polysOf(geometry);
  if (!polys.length) throw new Error('thửa không có hình');
  const area = measuredArea(geometry);
  const box = boxOf(polys);
  const ordered = [];
  for (let i = features.length - 1; i >= 0; i--) {
    const fp = polysOf(features[i].geometry);
    if (!fp.length) continue;
    const b = boxOf(fp);
    if (b[0] > box[2] || b[2] < box[0] || b[1] > box[3] || b[3] < box[1]) continue;
    ordered.push(features[i]);
  }
  const clipped = await clipPriority(geometry, ordered.map((f) => f.geometry), { minArea: SLIVER_M2 });
  if (clipped.skipped) console.warn(`Cắt vùng quy hoạch bỏ qua ${clipped.skipped} mảnh do ranh không hợp lệ`);
  const byLabel = {};
  const parts = clipped.parts.map((hit) => {
    const info = classify(ordered[hit.index]);
    pushGeom(byLabel, info.label, hit.geom);
    return { ...info, area: hit.area, pct: (hit.area / area) * 100, geom: hit.geom };
  });
  const rest = clipped.rest;
  const rows = new Map();
  parts.forEach(p => {
    const row = rows.get(p.label) || rows.set(p.label, { label: p.label, color: p.color, key: p.key, area: 0, lots: 0 }).get(p.label);
    row.area += p.area;
    row.lots++;
  });
  const none = Math.max(0, area - parts.reduce((s, p) => s + p.area, 0));
  return attachLotPicks({
    area,
    rows: [...rows.values()].map(r => ({ ...r, pct: (r.area / area) * 100 })).sort((a, b) => b.area - a.area),
    none: { area: none, pct: (none / area) * 100 },
    skipped: clipped.skipped,
    parts: parts.sort((a, b) => b.area - a.area),
    shapes: { byLabel, none: nonePieces(rest) }
  });
}

const fmtArea = (m2) => (m2 >= 10000 ? `${fmtNum(m2 / 10000)} ha` : `${fmtNum(Math.round(m2))} m²`);
const fmtM2 = (m2) => `${fmtNum(Math.round(m2))} m²`;
const fmtPct = (p) => (p > 0 && p < 0.05 ? `<${fmtNum(0.1)}%` : `${fmtNum(Math.round(p * 10) / 10)}%`);

/** place 'measure': câu chữ bảng vùng đo; 'point': điểm bấm không có thửa; mặc định bảng thửa */
export function planPlace(place) {
  if (place === 'measure') {
    return { on: 'trong vùng đo', it: 'Vùng đo', cut: 'vùng đo', shape: 'Vùng đo', pie: 'trong vùng đo' };
  }
  if (place === 'invest') {
    return { on: 'trong ranh dự án', it: 'Ranh dự án', cut: 'ranh dự án', shape: 'Ranh dự án', pie: 'trong ranh dự án' };
  }
  if (place === 'point') {
    return { on: 'tại vị trí', it: 'Vị trí', cut: 'vị trí', shape: 'Vị trí', pie: 'tại vị trí' };
  }
  if (place === 'lot') {
    return {
      on: 'trên lô đất quy hoạch',
      it: 'Lô đất quy hoạch',
      cut: 'lô đất quy hoạch',
      shape: 'Lô đất quy hoạch',
      pie: 'trên lô đất quy hoạch'
    };
  }
  return { on: 'trên thửa đất', it: 'Thửa', cut: 'thửa', shape: 'Hình thửa', pie: 'trên thửa' };
}

function rowHtml(label, color, key, area, pct, sub = '', fmt = fmtArea) {
  return `<div class="pls-row" title="${escapeHtml(label)}">
    ${landMarksHtml(color, key)}
    <span class="pls-label">${escapeHtml(label)}${sub ? `<small>${sub}</small>` : ''}</span>
    <b>${fmt(area)}</b><em>${fmtPct(pct)}</em>
    <span class="pls-bar"><span style="width:${Math.min(100, pct)}%;background:${color};"></span></span>
  </div>`;
}

export function planLandHtml(res) {
  const covered = res.area - res.none.area;
  const head = `<div class="pls-head">Sử dụng đất quy hoạch trong vùng đo</div>
    <div class="pp-row"><span>Diện tích vùng đo</span><b>${fmtArea(res.area)}</b></div>
    <div class="pp-row"><span>Có lô quy hoạch</span><b>${fmtArea(covered)} (${fmtPct(100 - res.none.pct)}) · ${fmtNum(res.lotCount)} lô</b></div>`;
  if (!res.rows.length) {
    return `<div class="plan-land-stats">${head}<div class="sug-card ineligible">Vùng đo chưa có lô quy hoạch của đồ án nào đã nhập (hoặc đồ án đang bị ẩn).</div></div>`;
  }
  const rows = mixEntries(res, 'Chưa có lô quy hoạch', 'đường, mặt nước… chưa vẽ lô')
    .map(s => rowHtml(s.label, s.color, s.pattern, s.area, s.pct, s.lots != null ? `${fmtNum(s.lots)} lô` : (s.sub || ''))).join('');
  const shown = res.projects.slice(0, 3).map(escapeHtml).join('; ');
  const more = res.projects.length > 3 ? ` và ${res.projects.length - 3} đồ án khác` : '';
  return `<div class="plan-land-stats">${head}<div class="pls-list">${rows}</div>
    ${shown ? `<div class="pp-sub">Đồ án: ${shown}${more}</div>` : ''}
    <div class="pp-sub">≈ Lấy mẫu lưới ${fmtNum(Math.round(res.step * 10) / 10)} m; đồ án chồng nhau ưu tiên đồ án phạm vi nhỏ hơn (chi tiết hơn). Đồ án đang ẩn không tính.</div>
  </div>`;
}

// Biểu đồ tròn loại đất trên thửa. mountParcelPies đọc .pls-pie-data sau khi gắn HTML
const pieCharts = new Set();

function mixEntries(res, noneLabel, opts) {
  const parts = res?.parts?.length
    ? res.parts
    : (res?.rows || []).map(r => ({ label: r.label, area: r.area, color: r.color, key: r.key }));
  const flags = opts && typeof opts === 'object' ? opts : undefined;
  return parcelMixSlices(parts, res?.area, res?.none?.area || 0, noneLabel, NONE_COLOR, flags);
}

function landMarksHtml(color, pattern) {
  const fill = `background:${color || '#94a3b8'};`;
  const hatch = (pattern && tt16SwatchCss(pattern, 0.55)) || '';
  return `<span class="pls-marks"><i class="pls-mark pls-mark-fill" style="${fill}" title="Màu"></i>${
    hatch ? `<i class="pls-mark pls-mark-hatch" style="${hatch}" title="Ký hiệu hatch"></i>` : ''
  }</span>`;
}

function sliceAreaText(s, areaQhc) {
  return areaQhc ? (formatPlanArea(s.area, true) || '—') : fmtM2(s.area);
}

function sliceHint(s, parts) {
  const names = [];
  for (const p of parts || []) {
    if ((p.label || '') !== s.label) continue;
    if (p.name) names.push(p.name);
  }
  return landUseHint(s.label, names);
}

function pieHtml(res, noneLabel, where = 'trên thửa', areaQhc = false, slices) {
  const list = slices || mixEntries(res, noneLabel);
  if (!list.length) return '';
  const legend = list.map(s => {
    const hint = `${sliceHint(s, res.parts)} · ${sliceAreaText(s, areaQhc)} (${fmtPct(s.pct)})`;
    return `<li><button type="button" class="pls-pie-item" data-land="${escapeHtml(s.key)}" data-color="${escapeHtml(s.color)}" title="${escapeHtml(hint)} · bấm để tô vùng trên bản đồ">
    ${landMarksHtml(s.color, s.pattern)}<span>${escapeHtml(s.label)}</span><em>${escapeHtml(fmtPct(s.pct))}</em>
  </button></li>`;
  }).join('');
  return `<div class="pls-pie-host"${areaQhc ? ' data-area-qhc="1"' : ''}>
    <div class="pls-pie-box"><canvas aria-label="Tỷ lệ các loại đất ${escapeHtml(where)}"></canvas></div>
    <ul class="pls-pie-legend">${legend}</ul>
    <div class="pls-pie-data" hidden>${escapeHtml(JSON.stringify(list))}</div>
  </div>`;
}

function pieTipEl() {
  let el = document.getElementById('plsPieTip');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'plsPieTip';
  el.className = 'pls-pie-tip';
  el.hidden = true;
  document.body.appendChild(el);
  return el;
}

/** Tooltip pie gắn body (fixed) để khung cuộn panel không cắt «Khu vực p…». */
function renderPieTip(context, slices, areaQhc) {
  const tip = pieTipEl();
  const { chart, tooltip } = context;
  if (!tooltip || tooltip.opacity === 0) {
    tip.hidden = true;
    return;
  }
  const s = slices[tooltip.dataPoints?.[0]?.dataIndex];
  if (!s) { tip.hidden = true; return; }
  const share = s.rawPct != null ? s.rawPct : s.pct;
  tip.textContent = `${s.label}: ${sliceAreaText(s, areaQhc)} (${fmtPct(share)})`;
  tip.hidden = false;
  const rect = chart.canvas.getBoundingClientRect();
  const caretX = rect.left + (tooltip.caretX || 0);
  const caretY = rect.top + (tooltip.caretY || 0);
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  const x = Math.min(Math.max(8, caretX - w / 2), window.innerWidth - w - 8);
  const y = Math.max(8, caretY - h - 10);
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}

export function clearParcelPies() {
  pieCharts.forEach(c => { try { c.destroy(); } catch { /* canvas đã gỡ */ } });
  pieCharts.clear();
  const tip = document.getElementById('plsPieTip');
  if (tip) tip.hidden = true;
}

export function mountParcelPies(root) {
  clearParcelPies();
  if (!root || typeof Chart === 'undefined') return;
  root.querySelectorAll('.pls-pie-host').forEach(host => {
    const canvas = host.querySelector('canvas');
    let slices = [];
    try { slices = JSON.parse(host.querySelector('.pls-pie-data')?.textContent || '[]'); } catch { slices = []; }
    if (!canvas || !slices.length) return;
    const areaQhc = host.dataset.areaQhc === '1';
    const chart = new Chart(canvas.getContext('2d'), {
      type: 'pie',
      data: {
        labels: slices.map(s => s.label),
        datasets: [{
          data: slices.map(s => s.area),
          backgroundColor: slices.map(s => s.color),
          borderColor: '#0f172a',
          borderWidth: 1,
          hoverOffset: 6,
          offset: slices.map(() => 0)
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { animateRotate: true, duration: 500 },
        onHover: (evt, els) => { if (evt.native?.target) evt.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
        onClick: (_evt, els) => {
          const s = slices[els?.[0]?.index];
          if (!s) return;
          host.dispatchEvent(new CustomEvent('pls-pick', { bubbles: true, detail: { key: s.key, color: s.color } }));
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: false,
            external: (ctx) => renderPieTip(ctx, slices, areaQhc)
          }
        }
      }
    });
    chart.$keys = slices.map(s => s.key);
    pieCharts.add(chart);
  });
}

const parcelHead = (title, res, recorded, coverLabel, count, unit, shape = 'Hình thửa', areaQhc = false, slices = null) => {
  const noneArea = slices ? shownNoneArea(slices) : res.none.area;
  const covered = res.area - noneArea;
  const nonePct = res.area > 0 ? (noneArea / res.area) * 100 : 0;
  const amt = (m2) => (areaQhc ? (formatPlanArea(m2, true) || '—') : fmtM2(m2));
  const sheet = recorded > 0 ? ` <small>(hồ sơ ${fmtNum(recorded)} m²)</small>` : '';
  return `<div class="pls-head">${escapeHtml(title)}</div>
    <div class="pp-row pls-sheet"><span>${escapeHtml(shape)}</span><b>${amt(res.area)}${sheet}</b></div>
    <div class="pp-row"><span>${escapeHtml(coverLabel)}</span><b>${amt(covered)} (${escapeHtml(fmtPct(100 - nonePct))}) · ${fmtNum(count)} ${unit}</b></div>`;
};

function schemeLabel(file) {
  if (!file) return '';
  const entry = (state.projectCatalog || []).find(p => p && p.tenQH === file);
  if (!entry) return file;
  const names = namesOfProject(entry);
  return `${planLevelOf(file)} ${names.tenRutGon || file}`;
}

function schemeGroups(parts) {
  const groups = new Map();
  parts.forEach(p => {
    const file = (p.lot && p.lot.file) || p.file || '';
    if (!groups.has(file)) groups.set(file, []);
    groups.get(file).push(p);
  });
  return [...groups.entries()]
    .map(([file, list]) => ({ file, label: schemeLabel(file), list, area: list.reduce((s, p) => s + p.area, 0) }))
    .sort((a, b) => b.area - a.area);
}

function schemeSummary(groups, area) {
  const named = groups.filter(g => g.label);
  if (named.length < 2 || !(area > 0)) return '';
  return `<div class="pls-scheme-sum">${named.map(g => `<div><b>${escapeHtml(g.label)}</b><span>${fmtArea(g.area)} · ${fmtPct(g.area / area * 100)}</span></div>`).join('')}</div>`;
}

function planFieldText(plan, key) {
  const icon = key === 'far' ? 'layers' : key;
  const hit = planItems(plan).find(s => s.icon === icon);
  if (!hit) return '—';
  return String(hit.text || '—').replace(/\s+/g, ' ').trim();
}

/** Một dòng lô trong bảng thành phần đất. */
function planLotRowHtml(p, totalArea, areaQhc = false) {
  const plan = p.lot && p.lot.plan;
  const pct = totalArea > 0 ? (p.area / totalArea) * 100 : Number(p.pct) || 0;
  const pick = p.pickKey || p.label;
  const name = p.name && p.name !== p.label ? p.name : p.label;
  const area = areaQhc ? (formatPlanArea(p.area, true) || '—') : fmtM2(p.area);
  return `<tr class="pls-tr" data-land="${escapeHtml(pick)}" data-color="${escapeHtml(p.color || '')}" title="${escapeHtml(name)} · ${escapeHtml(area)} · ${escapeHtml(fmtPct(pct))} · bấm để tô sáng ranh lô">
      <td class="pls-type">${landMarksHtml(p.color, p.key)}<span class="pls-lot-name">${escapeHtml(name)}</span>${p.complianceHtml || ''}</td>
      <td class="pls-num">${escapeHtml(area)}</td>
      <td class="pls-num">${escapeHtml(planFieldText(plan, 'coverage'))}</td>
      <td class="pls-num">${escapeHtml(planFieldText(plan, 'floors'))}</td>
      <td class="pls-num">${escapeHtml(planFieldText(plan, 'far'))}</td>
    </tr>`;
}

/** Danh sách loại đất dùng chung: thẻ thửa, ranh dự án đầu tư, vùng đo. Cùng lát với chú giải. */
function landUseGroupsHtml(slices, totalArea, areaQhc) {
  if (!slices?.length) return '';
  const blocks = slices.map((s) => {
    const area = areaQhc ? (formatPlanArea(s.area, true) || '—') : fmtM2(s.area);
    const pct = totalArea > 0 ? (s.area / totalArea) * 100 : Number(s.pct) || 0;
    const lots = s.lots || [];
    const n = lots.length;
    const lotWord = n === 1 ? '1 lô' : (n ? `${fmtNum(n)} lô` : '');
    const hint = `${landUseHint(s.label, lots.map(p => p.name))} · ${area} · ${fmtPct(pct)}`;
    const meta = `<span class="pls-type-meta"><b>${escapeHtml(area)}</b> · ${escapeHtml(fmtPct(pct))}${lotWord ? ` · ${escapeHtml(lotWord)}` : ''}</span>`;
    const marks = landMarksHtml(s.color, s.pattern || '');
    if (s.key === '__none' || !n) {
      return `<div class="pls-type-group">
        <div class="pls-type-sum" data-land="${escapeHtml(s.key)}" data-color="${escapeHtml(s.color || '')}" title="${escapeHtml(hint)}">
          ${marks}<span class="pls-type-label">${escapeHtml(s.label)}</span>${meta}
        </div>
      </div>`;
    }
    const body = lots.slice().sort((a, b) => b.area - a.area).map(p => planLotRowHtml(p, totalArea, areaQhc)).join('');
    return `<details class="pls-type-group pls-measure-group">
      <summary class="pls-type-sum" data-land="${escapeHtml(s.key)}" data-color="${escapeHtml(s.color || '')}" title="${escapeHtml(hint)} — bấm để tô các lô, xổ để xem từng lô">
        <button type="button" class="pls-type-pick" data-land="${escapeHtml(s.key)}" data-color="${escapeHtml(s.color || '')}" title="${escapeHtml(hint)}" aria-label="Tô ${escapeHtml(s.label)}">${marks}</button>
        <span class="pls-type-label">${escapeHtml(s.label)}</span>${meta}
      </summary>
      <div class="pls-table-wrap"><table class="pls-table">
        <thead><tr>
          <th>Lô chi tiết</th><th>Diện tích</th><th>MĐXD</th><th>Tầng cao</th><th>HSSDĐ</th>
        </tr></thead>
        <tbody>${body}</tbody>
      </table></div>
    </details>`;
  }).join('');
  return `<div class="pls-type-groups" role="list">${blocks}</div>`;
}

function skippedHtml(n) {
  const count = Number(n) || 0;
  if (count < 1) return '';
  return `<p class="pls-skip">Bỏ qua ${fmtNum(count)} lô vì ranh không cắt được.</p>`;
}

function supersededHtml(m2) {
  const n = Number(m2) || 0;
  if (n < 1) return '';
  return `<p class="pls-skip">Đã loại ${fmtArea(n)} vì đồ án cũ bị thay thế trong vùng chồng.</p>`;
}

/** Kết quả analyzeParcelPlan. recorded: diện tích hồ sơ địa chính (m²), 0 nếu là vùng đo. opts: title, noneLabel, empty, note, place, extra, compact */
export function parcelPlanHtml(res, recorded, opts = {}) {
  if (!res.exact) return planLandHtml(res).replace('trong vùng đo', 'trên thửa đất');
  const w = planPlace(opts.place);
  // compact: thửa và ranh dự án. Vùng đo (không compact) gộp theo loại đất.
  const compact = opts.compact === true
    || (opts.compact !== false && opts.place !== 'measure');
  const title = opts.title || (compact ? 'Thông tin quy hoạch:' : `Quy hoạch ${w.on}`);
  const noneLabel = opts.noneLabel || 'Chưa có lô quy hoạch';
  const empty = opts.empty || `${w.it} chưa nằm trong lô quy hoạch của đồ án nào đã nhập.`;
  const extra = (opts.extra || []).map(([k, v]) => `<div class="pp-row"><span>${escapeHtml(k)}</span><b>${escapeHtml(v)}</b></div>`).join('');
  const skip = skippedHtml(res.skipped) + supersededHtml(res.superseded);
  const mixOpts = opts.place === 'measure' ? { absorbSmall: true } : undefined;
  if (compact) {
    // Tiêu đề «Thông tin quy hoạch:» + 4 tab nằm ngoài .cad-page; bảng thành phần đất trước, pie sau.
    const head = extra;
    if (!res.parts?.length && !res.rows.length) {
      return `<div class="plan-land-stats">${head}<div class="sug-card ineligible">${escapeHtml(empty)}</div>${skip}</div>`;
    }
    const slices = mixEntries(res, noneLabel, mixOpts);
    const table = landUseGroupsHtml(slices, res.area, !!opts.areaQhc);
    return `<div class="plan-land-stats">${head}${table}${pieHtml(res, noneLabel, w.pie, !!opts.areaQhc, slices)}${skip}</div>`;
  }
  const slices = mixEntries(res, noneLabel, mixOpts);
  const head = parcelHead(title, res, recorded, 'Có lô quy hoạch', res.lotCount, 'lô', w.shape, !!opts.areaQhc, opts.place === 'measure' ? slices : null) + extra;
  if (!res.rows.length) return `<div class="plan-land-stats">${head}<div class="sug-card ineligible">${escapeHtml(empty)}</div>${skip}</div>`;
  const groups = schemeGroups(res.parts);
  return `<div class="plan-land-stats">${head}${schemeSummary(groups, res.area)}
    <div class="pls-sub-head">Lô quy hoạch và chỉ tiêu</div>
    ${landUseGroupsHtml(slices, res.area, !!opts.areaQhc)}${pieHtml(res, noneLabel, w.pie, !!opts.areaQhc, slices)}${skip}
  </div>`;
}

/**
 * Kết quả analyzeParcelZones trong popup thửa.
 * opts: { title, unit ('lô' | 'vùng'), cover, none, empty, partsHead, extra: [[nhãn, giá trị]], note, place }
 */
export function parcelZonesHtml(res, recorded, opts) {
  const w = planPlace(opts.place);
  const compact = opts.compact === true
    || (opts.compact !== false && opts.place !== 'measure');
  const title = opts.title || (compact ? 'Thông tin quy hoạch:' : `Quy hoạch ${w.on}`);
  const mixOpts = opts.place === 'measure' ? { absorbSmall: true } : undefined;
  const slicesHead = mixEntries(res, opts.none, mixOpts);
  const noneArea = opts.place === 'measure' ? shownNoneArea(slicesHead) : res.none.area;
  const nonePct = res.area > 0 ? (noneArea / res.area) * 100 : 0;
  const covered = res.area - noneArea;
  const extra = (opts.extra || []).map(([k, v]) => `<div class="pp-row"><span>${escapeHtml(k)}</span><b>${escapeHtml(v)}</b></div>`).join('');
  const skip = skippedHtml(res.skipped) + supersededHtml(res.superseded);
  if (compact) {
    const head = extra;
    if (!res.parts.length) {
      return `<div class="plan-land-stats">${head}<div class="sug-card ineligible">${escapeHtml(opts.empty)}</div>${skip}</div>`;
    }
    const slices = slicesHead;
    const table = landUseGroupsHtml(slices, res.area, !!opts.areaQhc);
    return `<div class="plan-land-stats">${head}${table}${pieHtml(res, opts.none, w.pie, !!opts.areaQhc, slices)}${skip}</div>`;
  }
  const qhc = !!opts.areaQhc;
  const amt = (m2) => (qhc ? (formatPlanArea(m2, true) || '—') : fmtM2(m2));
  const head = `<div class="pls-head">${escapeHtml(title)}</div>
    <div class="pp-row pls-sheet"><span>${escapeHtml(w.shape)}</span><b>${amt(res.area)}${recorded > 0 ? ` <small>(hồ sơ ${fmtNum(recorded)} m²)</small>` : ''}</b></div>
    <div class="pp-row"><span>${escapeHtml(opts.cover)}</span><b>${amt(covered)} (${escapeHtml(fmtPct(100 - nonePct))}) · ${fmtNum(res.parts.length)} ${opts.unit}</b></div>${extra}`;
  if (!res.parts.length) return `<div class="plan-land-stats">${head}<div class="sug-card ineligible">${escapeHtml(opts.empty)}</div>${skip}</div>`;
  const groups = schemeGroups(res.parts);
  const slices = slicesHead;
  return `<div class="plan-land-stats">${head}${schemeSummary(groups, res.area)}
    <div class="pls-sub-head">${escapeHtml(opts.partsHead)}</div>
    ${landUseGroupsHtml(slices, res.area, qhc)}${pieHtml(res, opts.none, w.pie, qhc, slices)}${skip}
  </div>`;
}
