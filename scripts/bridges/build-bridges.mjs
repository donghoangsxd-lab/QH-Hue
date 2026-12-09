#!/usr/bin/env node
/**
 * Offline: gom lớp cầu chuyên ngành → GeoJSON một feature/cầu + file phụ vạch xòe + summary.
 * Không ghi GCS. Mặc định đọc data/chuyen-nganh local (repo gốc nếu worktree sparse thiếu).
 *
 *   node scripts/bridges/build-bridges.mjs
 *   node scripts/bridges/build-bridges.mjs --root "C:/path/to/QH-Hue"
 *
 * Ngưỡng: DEDUP_M (gộp trùng đồ án), POINT_SNAP_M (điểm→tim đường), MIN_SPAN_M.
 */
import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { fileURLToPath } from 'url';
import * as turf from '@turf/turf';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WT = path.resolve(__dirname, '../..');

const DEDUP_M = 55;
const POINT_SNAP_M = 45;
const MIN_SPAN_M = 8;
const FLARE_M = 10;
const FLARE_DEG = 45;
/** Bề rộng mặt cầu mặc định khi thiếu chieurong — đủ ôm lòng cầu đô thị trên vệ tinh. */
const DEFAULT_WIDTH_M = 12;
const GEOJSON_SOFT_MAX = 300 * 1024;

const SCHEME_RANK = {
  'qhc-trung-tam': 100,
  'qhc-hue-2045': 90
};

function argVal(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : null;
}

function hasLocalBridgeSample(root) {
  // File mẫu đã có trong repo (không chỉ index); tránh chọn worktree sparse thiếu data/.
  const sample = path.join(
    root,
    'data/chuyen-nganh/qhc-do-thi-trung-tam-thua-thien-hue-1-10-000-9406ec72/giao-thong/quy-hoach/cau-giao-thong-dang-duong.geojson'
  );
  return fs.existsSync(sample);
}

function pickDataRoot() {
  const fromArg = argVal('--root');
  if (fromArg && fs.existsSync(path.join(fromArg, 'public/data/chuyen-nganh/index.json'))) {
    return path.resolve(fromArg);
  }
  const sibling = path.resolve(WT, '..', 'QH-Hue');
  const candidates = [WT, sibling];
  for (const c of candidates) {
    if (hasLocalBridgeSample(c)) return c;
  }
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'public/data/chuyen-nganh/index.json'))) return c;
  }
  throw new Error('Không tìm thấy data cầu local — truyền --root tới repo đủ data/chuyen-nganh');
}

const DATA_ROOT = pickDataRoot();
const OUT_DIR = path.join(WT, 'public/data/bridges');

function isBridgeLayer(l) {
  const n = String(l.name || '').toLowerCase();
  const f = String(l.file || '').toLowerCase();
  return /cầu|cau\b|bridge/.test(n)
    || /\/cau[-_]|cau-giao|\/cau\.geojson|cau-giao-thong|hien-trang-cau/.test(f);
}

function isWaterPolyLayer(l) {
  const n = String(l.name || '').toLowerCase();
  const f = String(l.file || '').toLowerCase();
  if (/hướng dòng|huong-dong-chay/.test(n) || /huong-dong-chay/.test(f)) return false;
  return /mặt nước|mat nuoc|không gian mặt nước|khong gian mat nuoc/.test(n)
    || /mat-nuoc|khong-gian-mat-nuoc/.test(f);
}

function isDauMoiGt(l) {
  const n = String(l.name || '').toLowerCase();
  const f = String(l.file || '').toLowerCase();
  return /đầu mối giao thông|dau moi giao thong/.test(n)
    || /cong-trinh-dau-moi-giao-thong/.test(f);
}

function isRoadLineLayer(l) {
  const n = String(l.name || '').toLowerCase();
  const f = String(l.file || '').toLowerCase();
  if (isBridgeLayer(l)) return false;
  return (/mạng lưới giao thông|mang luoi giao thong|đường bộ|duong bo/.test(n)
    || /mang-luoi-giao-thong|duong-bo/.test(f))
    && l.sector === 'giao-thong';
}

function resolveLocal(file) {
  if (!file || !String(file).startsWith('data/')) return null;
  const p = path.join(DATA_ROOT, file);
  return fs.existsSync(p) ? p : null;
}

function readFc(fp) {
  return JSON.parse(fs.readFileSync(fp, 'utf8'));
}

function lineCoords(geom) {
  if (!geom) return null;
  if (geom.type === 'LineString') return geom.coordinates;
  if (geom.type === 'MultiLineString') {
    let best = null;
    let bestLen = -1;
    for (const part of geom.coordinates || []) {
      if (!part || part.length < 2) continue;
      const len = turf.length(turf.lineString(part), { units: 'meters' });
      if (len > bestLen) {
        bestLen = len;
        best = part;
      }
    }
    return best;
  }
  return null;
}

function flattenLines(fc) {
  const out = [];
  for (const f of fc.features || []) {
    const g = f.geometry;
    if (!g) continue;
    if (g.type === 'LineString' || g.type === 'MultiLineString') {
      const c = lineCoords(g);
      if (c && c.length >= 2) out.push(turf.lineString(c, { ...(f.properties || {}) }));
    } else if (g.type === 'GeometryCollection') {
      for (const gg of g.geometries || []) {
        const c = lineCoords(gg);
        if (c && c.length >= 2) out.push(turf.lineString(c, { ...(f.properties || {}) }));
      }
    }
  }
  return out;
}

function propTen(p) {
  const t = String(p.ten || p.tendoituong || p.nhanbando || p.name || '').trim();
  return t || null;
}

function propWidth(p) {
  const raw = p.chieurong ?? p.width;
  const n = Number(String(raw ?? '').replace(',', '.'));
  if (Number.isFinite(n) && n > 1 && n < 80) return n;
  return DEFAULT_WIDTH_M;
}

function schemeRank(scheme) {
  if (SCHEME_RANK[scheme] != null) return SCHEME_RANK[scheme];
  if (String(scheme).startsWith('qhc-')) return 70;
  if (String(scheme).startsWith('qhct-')) return 50;
  if (String(scheme).startsWith('qhpk-')) return 40;
  return 10;
}

function scoreCandidate(c) {
  let s = schemeRank(c.nguon_scheme) * 10;
  if (c.ten) s += 50;
  s += Math.min(c.dai_m || 0, 500) / 10;
  if (c.malienket) s += 5;
  return s;
}

function stableId(lat, lng) {
  const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
  return `cau_${createHash('sha1').update(key).digest('hex').slice(0, 16)}`;
}

function bearingOfLine(coords) {
  const a = coords[0];
  const b = coords[coords.length - 1];
  return turf.bearing(turf.point(a), turf.point(b));
}

/**
 * Dời LineString sang trái/phải tim đường theo mét (turf.lineOffset: dương = trái theo chiều vẽ).
 * Fallback từng đỉnh nếu lineOffset lỗi.
 */
function offsetLineCoords(coords, distM) {
  if (!coords || coords.length < 2 || !(Math.abs(distM) > 0)) return null;
  try {
    const shifted = turf.lineOffset(turf.lineString(coords), distM / 1000, { units: 'kilometers' });
    const c = shifted?.geometry?.coordinates;
    if (c && c.length >= 2) return c;
  } catch { /* fallback */ }
  const out = [];
  for (let i = 0; i < coords.length; i += 1) {
    const a = coords[Math.max(0, i - 1)];
    const b = coords[Math.min(coords.length - 1, i + 1)];
    const brg = turf.bearing(turf.point(a), turf.point(b));
    // Trái theo chiều vẽ = bearing − 90°; distM > 0 → trái, < 0 → phải.
    const sideBrg = brg + (distM >= 0 ? -90 : 90);
    const p = turf.destination(turf.point(coords[i]), Math.abs(distM) / 1000, sideBrg, { units: 'kilometers' });
    out.push(p.geometry.coordinates);
  }
  return out.length >= 2 ? out : null;
}

/** Loe 45° hướng RA NGOÀI tim cầu từ hai đầu mỗi nét biên. */
function flareOutward(sideCoords, side, bridgeId) {
  if (!sideCoords || sideCoords.length < 2) return [];
  const brg = bearingOfLine(sideCoords);
  // Nét trái (offset +): ra ngoài = trái = brg−90; nét phải (offset −): ra ngoài = phải = brg+90.
  const outward = side === 'left' ? brg - 90 : brg + 90;
  const outs = [];
  for (const pt of [sideCoords[0], sideCoords[sideCoords.length - 1]]) {
    for (const delta of [-FLARE_DEG, FLARE_DEG]) {
      const dest = turf.destination(
        turf.point(pt),
        FLARE_M / 1000,
        outward + delta,
        { units: 'kilometers' }
      );
      outs.push(turf.lineString([pt, dest.geometry.coordinates], {
        role: 'flare',
        side,
        bridge_id: bridgeId
      }));
    }
  }
  return outs;
}

function loadWards() {
  const fp = path.join(WT, 'public/data/ward-boundary.json');
  if (!fs.existsSync(fp)) return null;
  const fc = readFc(fp);
  return (fc.features || []).map((f) => ({
    name: String(
      f.properties?.tenXa
      || f.properties?.Ten
      || f.properties?.ten
      || f.properties?.NAME
      || f.properties?.name
      || ''
    ).trim(),
    feature: f
  })).filter((w) => w.name && w.feature.geometry);
}

function wardOf(pt, wards) {
  if (!wards) return null;
  for (const w of wards) {
    try {
      if (turf.booleanPointInPolygon(pt, w.feature)) return w.name;
    } catch { /* */ }
  }
  return null;
}

function haversineM(a, b) {
  return turf.distance(turf.point(a), turf.point(b), { units: 'meters' });
}

function clusterDedup(cands) {
  const used = new Array(cands.length).fill(false);
  const groups = [];
  for (let i = 0; i < cands.length; i += 1) {
    if (used[i]) continue;
    const g = [cands[i]];
    used[i] = true;
    for (let j = i + 1; j < cands.length; j += 1) {
      if (used[j]) continue;
      if (haversineM([cands[i].lng, cands[i].lat], [cands[j].lng, cands[j].lat]) <= DEDUP_M) {
        g.push(cands[j]);
        used[j] = true;
      }
    }
    groups.push(g);
  }
  return groups;
}

function mergeGroup(group) {
  const ranked = [...group].sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
  const best = ranked[0];
  const lat = ranked.reduce((s, c) => s + c.lat, 0) / ranked.length;
  const lng = ranked.reduce((s, c) => s + c.lng, 0) / ranked.length;
  const nguonList = [...new Set(ranked.map((c) => c.nguon))];
  return {
    ...best,
    lat,
    lng,
    bridge_id: stableId(lat, lng),
    nguon: nguonList[0],
    nguon_all: nguonList,
    dup_count: ranked.length
  };
}

function fromLineFeature(line, meta) {
  const coords = line.geometry.coordinates;
  const len = turf.length(line, { units: 'meters' });
  if (!(len >= MIN_SPAN_M)) return null;
  const mid = turf.along(line, len / 2, { units: 'meters' });
  const [lng, lat] = mid.geometry.coordinates;
  const p = line.properties || {};
  return {
    coords,
    lat,
    lng,
    ten: propTen(p),
    be_rong_m: propWidth(p),
    dai_m: Math.round(len * 10) / 10,
    malienket: p.malienket || p.manhandang || null,
    nguon: `${meta.scheme}/${meta.layerName}`,
    nguon_scheme: meta.scheme,
    cach_dung: 'doan_goc',
    raw_props: {
      chieudai: p.chieudai ?? null,
      chieurong: p.chieurong ?? null,
      loaicaugiaothong: p.loaicaugiaothong ?? null,
      chatlieucau: p.chatlieucau ?? null,
      vitri: p.vitri ?? null
    }
  };
}

function clipPointToRoadWater(ptFeat, roads, waters, meta) {
  const pt = turf.point(ptFeat.geometry.coordinates);
  let bestRoad = null;
  let bestDist = Infinity;
  for (const road of roads) {
    try {
      const snapped = turf.nearestPointOnLine(road, pt, { units: 'meters' });
      const d = snapped.properties.dist;
      if (d < bestDist) {
        bestDist = d;
        bestRoad = { road, snapped };
      }
    } catch { /* */ }
  }
  if (!bestRoad || bestDist > POINT_SNAP_M) {
    return { ok: false, reason: `tim_duong>${POINT_SNAP_M}m`, dist: bestDist };
  }
  const road = bestRoad.road;
  const roadLen = turf.length(road, { units: 'meters' });
  if (roadLen < MIN_SPAN_M) return { ok: false, reason: 'tim_qua_ngan' };

  let hitWater = null;
  for (const w of waters) {
    try {
      if (turf.booleanPointInPolygon(pt, w) || turf.booleanIntersects(road, w)) {
        hitWater = w;
        break;
      }
    } catch { /* */ }
  }
  if (!hitWater) return { ok: false, reason: 'khong_cat_mat_nuoc' };

  // Cắt đoạn quanh điểm snap trong mặt nước (ước lượng ±40 m, rồi lọc điểm trong polygon).
  let span = null;
  try {
    const loc = bestRoad.snapped.properties.location; // km along
    const half = 0.04;
    const start = Math.max(0, loc - half);
    const end = Math.min(roadLen / 1000, loc + half);
    span = turf.lineSliceAlong(road, start, end, { units: 'kilometers' });
  } catch {
    return { ok: false, reason: 'cat_that_bai' };
  }
  if (!span || !span.geometry || span.geometry.coordinates.length < 2) {
    return { ok: false, reason: 'span_rong' };
  }
  // Thu hẹp: chỉ giữ phần thực sự trong mặt nước nếu boolean có
  try {
    const coords = span.geometry.coordinates.filter((c) => {
      try { return turf.booleanPointInPolygon(turf.point(c), hitWater); } catch { return false; }
    });
    if (coords.length >= 2) span = turf.lineString(coords);
  } catch { /* giữ span ước lượng */ }

  const len = turf.length(span, { units: 'meters' });
  if (len < MIN_SPAN_M) return { ok: false, reason: `span<${MIN_SPAN_M}m`, len };
  const mid = turf.along(span, len / 2, { units: 'meters' });
  const [lng, lat] = mid.geometry.coordinates;
  const p = ptFeat.properties || {};
  return {
    ok: true,
    cand: {
      coords: span.geometry.coordinates,
      lat,
      lng,
      ten: propTen(p),
      be_rong_m: DEFAULT_WIDTH_M,
      dai_m: Math.round(len * 10) / 10,
      malienket: p.malienket || null,
      nguon: `${meta.scheme}/${meta.layerName}`,
      nguon_scheme: meta.scheme,
      cach_dung: 'cat_tim_duong_mat_nuoc',
      raw_props: {}
    }
  };
}

function main() {
  const idx = readFc(path.join(DATA_ROOT, 'public/data/chuyen-nganh/index.json'));
  const layers = idx.layers || [];
  const wards = loadWards();

  const bridgeLayers = layers.filter(isBridgeLayer);
  const waterLayers = layers.filter(isWaterPolyLayer);
  const dauMoiLayers = layers.filter(isDauMoiGt);
  const roadLayers = layers.filter(isRoadLineLayer);

  const skippedRemote = [];
  const cands = [];
  const failed = [];
  const sourceStats = {};

  for (const l of bridgeLayers) {
    const fp = resolveLocal(l.file);
    if (!fp) {
      skippedRemote.push({ scheme: l.scheme, name: l.name, file: String(l.file || '').slice(0, 120) });
      continue;
    }
    const fc = readFc(fp);
    const lines = flattenLines(fc);
    const key = `${l.scheme}::${l.name}`;
    sourceStats[key] = { scheme: l.scheme, name: l.name, raw: lines.length, kept: 0, kind: 'doan' };
    for (const line of lines) {
      const c = fromLineFeature(line, { scheme: l.scheme, layerName: l.name });
      if (!c) {
        failed.push({
          nguon: key,
          reason: `dai<${MIN_SPAN_M}m`,
          ten: propTen(line.properties || {})
        });
        continue;
      }
      cands.push(c);
      sourceStats[key].kept += 1;
    }
  }

  // Điểm đầu mối mang chữ «cầu» — chỉ khi chưa có đoạn gần; cần tim đường + mặt nước local cùng đồ án.
  const watersByScheme = new Map();
  for (const l of waterLayers) {
    const fp = resolveLocal(l.file);
    if (!fp) continue;
    const fc = readFc(fp);
    const polys = (fc.features || []).filter((f) => {
      const t = f.geometry?.type;
      return t === 'Polygon' || t === 'MultiPolygon';
    });
    if (!polys.length) continue;
    const arr = watersByScheme.get(l.scheme) || [];
    arr.push(...polys);
    watersByScheme.set(l.scheme, arr);
  }

  const roadsByScheme = new Map();
  for (const l of roadLayers) {
    const fp = resolveLocal(l.file);
    if (!fp) continue;
    const lines = flattenLines(readFc(fp));
    if (!lines.length) continue;
    const arr = roadsByScheme.get(l.scheme) || [];
    arr.push(...lines);
    roadsByScheme.set(l.scheme, arr);
  }

  let pointAttempts = 0;
  let pointOk = 0;
  for (const l of dauMoiLayers) {
    const fp = resolveLocal(l.file);
    if (!fp) continue;
    const fc = readFc(fp);
    const roads = roadsByScheme.get(l.scheme) || [];
    const waters = watersByScheme.get(l.scheme) || [];
    if (!roads.length || !waters.length) continue;
    for (const f of fc.features || []) {
      if (!f.geometry || !String(f.geometry.type).includes('Point')) continue;
      const blob = Object.values(f.properties || {}).join(' ').toLowerCase();
      if (!/cầu|cau\b|bridge/.test(blob)) continue;
      pointAttempts += 1;
      const [lng, lat] = f.geometry.coordinates;
      const nearExisting = cands.some((c) => haversineM([c.lng, c.lat], [lng, lat]) <= DEDUP_M);
      if (nearExisting) continue;
      const res = clipPointToRoadWater(f, roads, waters, { scheme: l.scheme, layerName: l.name });
      if (!res.ok) {
        failed.push({
          nguon: `${l.scheme}/${l.name}`,
          reason: res.reason,
          ten: propTen(f.properties || {})
        });
        continue;
      }
      cands.push(res.cand);
      pointOk += 1;
    }
  }

  const groups = clusterDedup(cands);
  const bridges = groups.map(mergeGroup);

  const bodyFeatures = [];
  const sideFeatures = [];
  const flareFeatures = [];
  const byWard = {};
  const bySource = {};
  const byCach = { doan_goc: 0, cat_tim_duong_mat_nuoc: 0 };
  let sideFail = 0;

  for (const b of bridges) {
    const xa = wardOf(turf.point([b.lng, b.lat]), wards);
    byWard[xa || '(chưa gắn)'] = (byWard[xa || '(chưa gắn)'] || 0) + 1;
    bySource[b.nguon] = (bySource[b.nguon] || 0) + 1;
    byCach[b.cach_dung] = (byCach[b.cach_dung] || 0) + 1;

    const half = Math.round((b.be_rong_m / 2) * 10) / 10;
    const props = {
      bridge_id: b.bridge_id,
      loai: 'cau',
      ten: b.ten,
      nguon: b.nguon,
      cach_dung: b.cach_dung,
      dai_m: b.dai_m,
      be_rong_m: b.be_rong_m,
      nua_be_rong_m: half,
      xa_phuong: xa,
      lat: Math.round(b.lat * 1e6) / 1e6,
      lng: Math.round(b.lng * 1e6) / 1e6
    };
    // Một feature/cầu (tim) — đếm/click; hai nét biên + loe là file phụ không đếm.
    bodyFeatures.push(turf.lineString(b.coords, props));

    const left = offsetLineCoords(b.coords, half);
    const right = offsetLineCoords(b.coords, -half);
    if (!left || !right) {
      sideFail += 1;
      continue;
    }
    sideFeatures.push(turf.lineString(left, { ...props, role: 'side', side: 'left' }));
    sideFeatures.push(turf.lineString(right, { ...props, role: 'side', side: 'right' }));
    flareFeatures.push(...flareOutward(left, 'left', b.bridge_id));
    flareFeatures.push(...flareOutward(right, 'right', b.bridge_id));
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const bodyFc = { type: 'FeatureCollection', features: bodyFeatures };
  const sideFc = { type: 'FeatureCollection', features: sideFeatures };
  const flareFc = { type: 'FeatureCollection', features: flareFeatures };
  const bodyPath = path.join(OUT_DIR, 'bridges.geojson');
  const sidePath = path.join(OUT_DIR, 'bridges-sides.geojson');
  const flarePath = path.join(OUT_DIR, 'bridges-flare.geojson');
  fs.writeFileSync(bodyPath, JSON.stringify(bodyFc));
  fs.writeFileSync(sidePath, JSON.stringify(sideFc));
  fs.writeFileSync(flarePath, JSON.stringify(flareFc));

  const bodyBytes = fs.statSync(bodyPath).size;
  const sideBytes = fs.statSync(sidePath).size;
  const flareBytes = fs.statSync(flarePath).size;
  const format = bodyBytes < GEOJSON_SOFT_MAX ? 'geojson' : 'geojson_over_300kb_keep_geojson';

  const summary = {
    built_at: new Date().toISOString(),
    data_root: DATA_ROOT,
    out_dir: 'public/data/bridges',
    format,
    thresholds: {
      dedup_m: DEDUP_M,
      point_snap_m: POINT_SNAP_M,
      min_span_m: MIN_SPAN_M,
      flare_m: FLARE_M,
      flare_deg: FLARE_DEG,
      default_width_m: DEFAULT_WIDTH_M
    },
    count_rules: {
      bridges_file: 'Mỗi cầu = 1 feature LineString (tim) trong bridges.geojson; đếm features.length.',
      sides_file: 'bridges-sides.geojson: hai nét ±nua_be_rong_m đối xứng qua tim (turf dương=trái); không đếm.',
      flares_file: 'bridges-flare.geojson: loe 45° ra ngoài từ đầu mỗi nét biên; không đếm.',
      dedup: `Gộp ứng viên có tâm cách nhau ≤ ${DEDUP_M} m; giữ thuộc tính bản điểm cao hơn (tên > chiều dài > hạng đồ án). bridge_id = sha1(lat5,lng5) của tâm cụm.`,
      remote_skipped: 'Lớp chỉ có URL GCS không tải trong bản build này.'
    },
    totals: {
      bridges: bodyFeatures.length,
      side_segments: sideFeatures.length,
      flares_segments: flareFeatures.length,
      side_build_fail: sideFail,
      raw_candidates: cands.length,
      clusters: groups.length,
      failed_build: failed.length,
      remote_layers_skipped: skippedRemote.length,
      point_attempts: pointAttempts,
      point_built: pointOk
    },
    by_cach_dung: byCach,
    by_xa_phuong: Object.fromEntries(Object.entries(byWard).sort((a, b) => b[1] - a[1])),
    by_nguon: Object.fromEntries(Object.entries(bySource).sort((a, b) => b[1] - a[1])),
    source_layers: sourceStats,
    remote_skipped: skippedRemote,
    failed_sample: failed.slice(0, 40),
    bytes: { bridges_geojson: bodyBytes, sides_geojson: sideBytes, flares_geojson: flareBytes },
    famous_sample: bodyFeatures
      .filter((f) => /trường tiền|phú xuân|dã viên|tràng tiền|bạch hổ/i.test(String(f.properties.ten || '')))
      .map((f) => ({
        bridge_id: f.properties.bridge_id,
        ten: f.properties.ten,
        dai_m: f.properties.dai_m,
        lat: f.properties.lat,
        lng: f.properties.lng
      }))
  };

  fs.writeFileSync(path.join(OUT_DIR, 'bridges-summary.json'), `${JSON.stringify(summary, null, 2)}\n`);

  console.log(JSON.stringify({
    ok: true,
    bridges: summary.totals.bridges,
    bytes: bodyBytes,
    format,
    famous: summary.famous_sample.length,
    failed: failed.length,
    remote_skipped: skippedRemote.length
  }));
}

const isDirect = process.argv[1]
  && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);
if (isDirect) main();
