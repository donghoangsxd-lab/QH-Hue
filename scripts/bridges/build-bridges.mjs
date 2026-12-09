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
import { flareHookLocal, unit as unitVec } from './flare-math.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WT = path.resolve(__dirname, '../..');

const DEDUP_M = 55;
const POINT_SNAP_M = 45;
const MIN_SPAN_M = 8;
/** Hệ số độ dài loe so với nửa bề rộng d (= nua_be_rong_m). L ≈ 1,5·d. */
const FLARE_LEN_FACTOR = 1.5;
/** Buffer (m) quanh đường thủy khi thiếu polygon mặt nước. */
const WATERWAY_BUF_M = 100;
/** Thu hai đầu nhịp vào phía giữa (m) — nhịp chỉ trên mặt nước, tránh abutment/bờ. */
const SPAN_INSET_M = 28;
/** Cầu dài (≥220 m): inset thêm theo tỷ lệ để chắc chắn khỏi bờ khi thiếu polygon mặt nước. */
const SPAN_INSET_LONG_FRAC = 0.11;
const SPAN_INSET_LONG_MAX_M = 55;
/** Sai số tối đa (m) khi kiểm ±d hai nét tới tim. */
const SIDE_SYM_TOL_M = 1;
/**
 * Bề rộng mặt cầu mặc định (m) khi thiếu chieurong.
 * d = nửa bề rộng ≈ 8–10 m → full ≈ 16–20 m.
 */
const DEFAULT_WIDTH_M = 18;
const GEOJSON_SOFT_MAX = 300 * 1024;
/**
 * Điểm giữa nhịp trên ảnh vệ tinh (ước lượng tay gần mặt cầu nhìn thấy,
 * chỉ để báo lệch tim GIS — KHÔNG dịch dữ liệu).
 */
const SAT_MID_REF = {
  'Cầu Trường Tiền': [107.5890, 16.4686],
  'Cầu Phú Xuân': [107.5852, 16.4657],
  'Cầu Dã Viên (Bạch Hổ)': [107.5721, 16.4585]
};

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
  if (/hướng dòng|huong-dong|thoát nước|thoat nuoc|cấp nước|cap nuoc|nước thải|nuoc thai/.test(n + f)) {
    return false;
  }
  return /mặt nước|mat nuoc|không gian mặt nước|khong gian mat nuoc/.test(n)
    || /mat-nuoc|khong-gian-mat-nuoc/.test(f);
}

function isWaterwayLineLayer(l) {
  const n = String(l.name || '').toLowerCase();
  const f = String(l.file || '').toLowerCase();
  return /đường thủy|duong thuy/.test(n)
    || /duong-thuy|mang-luoi-giao-thong-duong-thuy/.test(f);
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

function densifyCoords(coords, stepM = 5) {
  if (!coords || coords.length < 2) return coords;
  try {
    const line = turf.lineString(coords);
    const len = turf.length(line, { units: 'meters' });
    if (!(len > stepM * 2)) return coords;
    const out = [];
    for (let d = 0; d <= len; d += stepM) {
      const p = turf.along(line, d, { units: 'meters' });
      out.push(p.geometry.coordinates);
    }
    const last = coords[coords.length - 1];
    const prev = out[out.length - 1];
    if (!prev || prev[0] !== last[0] || prev[1] !== last[1]) out.push(last);
    return out.length >= 2 ? out : coords;
  } catch {
    return coords;
  }
}

/** Dịch mọi đỉnh theo pháp tuyến trục start→end (song song tuyệt đối). */
function offsetByAxisNormal(dense, distM) {
  const brg = bearingOfLine(dense);
  const sideBrg = brg + (distM >= 0 ? -90 : 90);
  const absM = Math.abs(distM);
  return dense.map((c) => {
    const p = turf.destination(turf.point(c), absM / 1000, sideBrg, { units: 'kilometers' });
    return p.geometry.coordinates;
  });
}

/**
 * Dời LineString ±mét qua tim.
 * Ưu tiên turf.lineOffset (mét); fallback pháp tuyến trục.
 * distM > 0 → trái theo chiều vẽ; distM < 0 → phải.
 */
function offsetLineCoords(coords, distM) {
  if (!coords || coords.length < 2 || !(Math.abs(distM) > 0)) return null;
  const dense = densifyCoords(coords, 5);
  try {
    const shifted = turf.lineOffset(turf.lineString(dense), distM, { units: 'meters' });
    const c = shifted?.geometry?.coordinates;
    if (c && c.length >= 2) return c;
  } catch { /* fallback */ }
  return offsetByAxisNormal(dense, distM);
}

/**
 * Gán lại nhãn left/right theo khoảng cách có dấu tới tim
 * (+ = trái theo chiều vẽ). lineOffset đôi khi đảo phía so với bearing.
 */
function orientSides(centerCoords, leftCoords, rightCoords) {
  if (!leftCoords || !rightCoords) return { left: leftCoords, right: rightCoords, swapped: false };
  const sA = signedDistAxis(midCoord(leftCoords), centerCoords);
  const sB = signedDistAxis(midCoord(rightCoords), centerCoords);
  if (sA < sB) {
    return { left: rightCoords, right: leftCoords, swapped: true };
  }
  return { left: leftCoords, right: rightCoords, swapped: false };
}

/** Thử lineOffset rồi axis-normal; trả {left,right} đạt đối xứng hoặc null. */
function buildSymmetricSides(center, d) {
  const attempts = [];
  const dense = densifyCoords(center, 5);
  try {
    const L = turf.lineOffset(turf.lineString(dense), d, { units: 'meters' })?.geometry?.coordinates;
    const R = turf.lineOffset(turf.lineString(dense), -d, { units: 'meters' })?.geometry?.coordinates;
    if (L && R) attempts.push({ left: L, right: R, how: 'lineOffset' });
  } catch { /* */ }
  attempts.push({
    left: offsetByAxisNormal(dense, d),
    right: offsetByAxisNormal(dense, -d),
    how: 'axisNormal'
  });
  for (const a of attempts) {
    if (!a.left || !a.right) continue;
    const oriented = orientSides(dense, a.left, a.right);
    const sym = assertSideSymmetry(dense, oriented.left, oriented.right, d);
    if (sym.ok) {
      return {
        left: oriented.left,
        right: oriented.right,
        how: oriented.swapped ? `${a.how}+swap` : a.how,
        sym,
        center: dense
      };
    }
  }
  const last = attempts[attempts.length - 1];
  const oriented = last ? orientSides(dense, last.left, last.right) : null;
  return {
    left: null,
    right: null,
    how: 'fail',
    sym: oriented ? assertSideSymmetry(dense, oriented.left, oriented.right, d) : null,
    center: dense
  };
}

function midCoord(coords) {
  try {
    const line = turf.lineString(coords);
    const len = turf.length(line, { units: 'meters' });
    return turf.along(line, len / 2, { units: 'meters' }).geometry.coordinates;
  } catch {
    return coords[Math.floor(coords.length / 2)];
  }
}

/**
 * Khoảng cách có dấu (m) từ điểm tới điểm giữa tim, chiếu lên pháp tuyến trục
 * (cùng quy ước offset): + = trái (brg−90), − = phải.
 */
function signedDistAxis(ptCoord, centerCoords) {
  const cMid = midCoord(centerCoords);
  const brg = bearingOfLine(centerCoords);
  const leftN = brg - 90;
  const dist = turf.distance(turf.point(cMid), turf.point(ptCoord), { units: 'meters' });
  if (!(dist > 0)) return 0;
  const toPt = turf.bearing(turf.point(cMid), turf.point(ptCoord));
  const rad = ((toPt - leftN) * Math.PI) / 180;
  return dist * Math.cos(rad);
}

/**
 * Kiểm hai nét đối xứng qua tim: khoảng cách từ mid tim tới mỗi nét ≈ d,
 * và khoảng cách có dấu trái/phải ngược nhau (+d / −d), sai số ≤ SIDE_SYM_TOL_M.
 */
function assertSideSymmetry(centerCoords, leftCoords, rightCoords, d) {
  const cMid = midCoord(centerCoords);
  const cPt = turf.point(cMid);
  const lNear = turf.nearestPointOnLine(turf.lineString(leftCoords), cPt, { units: 'meters' });
  const rNear = turf.nearestPointOnLine(turf.lineString(rightCoords), cPt, { units: 'meters' });
  const distL = lNear.properties.dist;
  const distR = rNear.properties.dist;
  let sL = signedDistAxis(lNear.geometry.coordinates, centerCoords);
  let sR = signedDistAxis(rNear.geometry.coordinates, centerCoords);
  // Chuẩn hóa về ±dist (giữ dấu pháp tuyến trục).
  if (Math.abs(sL) > 1e-6) sL = Math.sign(sL) * distL;
  else sL = distL;
  if (Math.abs(sR) > 1e-6) sR = Math.sign(sR) * distR;
  else sR = -distR;
  // left phải ở phía + (trái), right ở phía −.
  const okSign = sL > 0 && sR < 0;
  const okAbsL = Math.abs(distL - d) <= SIDE_SYM_TOL_M;
  const okAbsR = Math.abs(distR - d) <= SIDE_SYM_TOL_M;
  const ok = okSign && okAbsL && okAbsR;
  return {
    ok,
    sL: Math.round(sL * 100) / 100,
    sR: Math.round(sR * 100) / 100,
    d,
    lMid: lNear.geometry.coordinates,
    rMid: rNear.geometry.coordinates,
    cMid
  };
}

/** Bearing → vector đơn vị local {e=đông, n=bắc}. */
function bearingToEN(brgDeg) {
  const r = (brgDeg * Math.PI) / 180;
  return { e: Math.sin(r), n: Math.cos(r) };
}

/** Vector mét (đông/bắc) từ a → b. */
function enFromTo(a, b) {
  const dist = turf.distance(turf.point(a), turf.point(b), { units: 'meters' });
  if (!(dist > 0)) return { e: 0, n: 0 };
  const brg = turf.bearing(turf.point(a), turf.point(b));
  const u = bearingToEN(brg);
  return { e: u.e * dist, n: u.n * dist };
}

/** Bỏ thành phần song song t (đơn vị) — giữ pháp tuyến ngang. */
function rejectAlong(v, tHat) {
  const dot = v.e * tHat.e + v.n * tHat.n;
  return { e: v.e - dot * tHat.e, n: v.n - dot * tHat.n };
}

/**
 * Dời điểm theo delta local mét — một destination theo bearing tổng.
 */
function displaceEN(coord, enM) {
  const len = Math.hypot(enM.e, enM.n);
  if (!(len > 1e-9)) return coord;
  const brg = (Math.atan2(enM.e, enM.n) * 180) / Math.PI;
  return turf.destination(turf.point(coord), len / 1000, brg, { units: 'kilometers' })
    .geometry.coordinates;
}

/**
 * Loe «] l [» cả hai nét tại một đầu: P_hook = P + L·(t + n)/√2
 * t ra ngoài cầu; n_trái từ hình học (bỏ thành phần dọc tim); n_phải = −n_trái.
 */
function flareBothSidesAtEnds(centerCoords, leftCoords, rightCoords, bridgeId, d) {
  if (!centerCoords || centerCoords.length < 2) return [];
  if (!leftCoords || leftCoords.length < 2 || !rightCoords || rightCoords.length < 2) return [];
  const brg = bearingOfLine(centerCoords);
  const L = FLARE_LEN_FACTOR * d;
  const leftFallback = unitVec(bearingToEN(brg - 90));
  const outs = [];
  const ends = [
    {
      label: 'start',
      tBrg: brg + 180,
      pTim: centerCoords[0],
      pL: leftCoords[0],
      pR: rightCoords[0]
    },
    {
      label: 'end',
      tBrg: brg,
      pTim: centerCoords[centerCoords.length - 1],
      pL: leftCoords[leftCoords.length - 1],
      pR: rightCoords[rightCoords.length - 1]
    }
  ];
  for (const { tBrg, pTim, pL, pR } of ends) {
    const t = unitVec(bearingToEN(tBrg));
    // n từ tim → nét trái, chỉ giữ thành phần vuông góc t.
    const latL = rejectAlong(enFromTo(pTim, pL), t);
    let nL = Math.hypot(latL.e, latL.n) > 0.2 ? unitVec(latL) : leftFallback;
    // Đảm bảo nL cùng phía trái (brg−90); nR = −nL → gương qua tim.
    if (nL.e * leftFallback.e + nL.n * leftFallback.n < 0) {
      nL = { e: -nL.e, n: -nL.n };
    }
    const nR = { e: -nL.e, n: -nL.n };
    for (const [side, pt, n] of [['left', pL, nL], ['right', pR, nR]]) {
      const delta = flareHookLocal({ e: 0, n: 0 }, t, n, L);
      const hook = displaceEN(pt, delta);
      outs.push(turf.lineString([pt, hook], {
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

function pointInAnyWater(coord, waters) {
  if (!waters?.length) return false;
  const pt = turf.point(coord);
  for (const w of waters) {
    try {
      if (turf.booleanPointInPolygon(pt, w)) return true;
    } catch { /* */ }
  }
  return false;
}

/** Cạnh dài nhất (bỏ đỉnh approach ngắn trên bờ). */
function longestEdgeSpan(coords) {
  if (!coords || coords.length < 2) return null;
  let best = null;
  let bestL = 0;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const L = turf.distance(turf.point(coords[i]), turf.point(coords[i + 1]), { units: 'meters' });
    if (L > bestL) {
      bestL = L;
      best = [coords[i], coords[i + 1]];
    }
  }
  return bestL >= MIN_SPAN_M ? { coords: best, dai_m: bestL } : null;
}

/**
 * Phạm vi mặt nước trên polyline densify.
 * mode=extent: đỉnh nước đầu–cuối (chấp nhận lỗ hổng nhỏ).
 * mode=run: run liên tục dài nhất.
 */
function waterSpanOnLine(coords, waters, { mode = 'extent', stepM = 5 } = {}) {
  if (!waters?.length || !coords || coords.length < 2) return null;
  const dense = densifyCoords(coords, stepM);
  const flags = dense.map((c) => pointInAnyWater(c, waters));
  const waterCount = flags.filter(Boolean).length;
  if (waterCount < 2) return null;

  let a = -1;
  let b = -1;
  if (mode === 'run') {
    let bestStart = -1;
    let bestLen = 0;
    let runStart = -1;
    let runLen = 0;
    for (let i = 0; i <= flags.length; i += 1) {
      if (i < flags.length && flags[i]) {
        if (runStart < 0) runStart = i;
        runLen += 1;
      } else if (runStart >= 0) {
        if (runLen > bestLen) {
          bestLen = runLen;
          bestStart = runStart;
        }
        runStart = -1;
        runLen = 0;
      }
    }
    if (bestStart < 0 || bestLen < 2) return null;
    a = bestStart;
    b = bestStart + bestLen - 1;
  } else {
    a = flags.indexOf(true);
    b = flags.lastIndexOf(true);
    if (a < 0 || b <= a) return null;
  }

  const straight = [dense[a], dense[b]];
  const dai = turf.distance(turf.point(straight[0]), turf.point(straight[1]), { units: 'meters' });
  if (dai < MIN_SPAN_M) return null;
  return {
    coords: straight,
    dai_m: Math.round(dai * 10) / 10,
    cover: waterCount / dense.length
  };
}

function candidateSpan(coords) {
  const edge = longestEdgeSpan(coords);
  if (edge) return edge;
  if (!coords || coords.length < 2) return null;
  const straight = [coords[0], coords[coords.length - 1]];
  const dai = turf.distance(turf.point(straight[0]), turf.point(straight[1]), { units: 'meters' });
  return dai >= MIN_SPAN_M ? { coords: straight, dai_m: dai } : null;
}

/**
 * Cắt nhịp vượt sông rồi làm thẳng (đúng 2 đỉnh).
 * 1) Polygon mặt nước (extent đầu–cuối trên nước).
 * 2) Buffer đường thủy chỉ khi phủ ≥ 55% chiều dài ứng viên (tránh cắt ngắn kênh hẹp).
 * 3) Fallback: cạnh dài nhất / chord — đoạn cầu GIS (bridge) đã là nhịp; inset bờ sau.
 */
function clipAndStraighten(coords, waterPolys, waterwayBufs) {
  if (!coords || coords.length < 2) {
    return { coords, how: 'empty', dai_m: 0 };
  }

  const base = candidateSpan(coords);
  if (!base) {
    return { coords, how: 'empty', dai_m: 0 };
  }

  const polyHit = waterSpanOnLine(base.coords, waterPolys, { mode: 'extent' })
    || waterSpanOnLine(coords, waterPolys, { mode: 'extent' });
  if (polyHit && polyHit.dai_m >= Math.min(base.dai_m * 0.45, base.dai_m - 5)) {
    return { coords: polyHit.coords, how: 'clip_water_poly', dai_m: polyHit.dai_m };
  }

  // Buffer đường thủy hẹp — chỉ dùng khi gần phủ cả nhịp (tránh cắt còn < nửa sông).
  const bufHit = waterSpanOnLine(base.coords, waterwayBufs, { mode: 'extent' });
  if (bufHit && bufHit.cover >= 0.7 && bufHit.dai_m >= base.dai_m * 0.7) {
    return { coords: bufHit.coords, how: 'clip_waterway_buf', dai_m: bufHit.dai_m };
  }

  return {
    coords: base.coords,
    how: base.coords === coords || (coords.length <= 8) ? 'longest_edge_straight' : 'chord_straight',
    dai_m: Math.round(base.dai_m * 10) / 10
  };
}

/** Thu hai đầu vào giữa — nhịp rõ trên mặt nước (cầu dài inset mạnh hơn). */
function insetSpanEnds(coords, insetM = SPAN_INSET_M) {
  if (!coords || coords.length < 2) return coords;
  const line = turf.lineString(coords);
  const len = turf.length(line, { units: 'meters' });
  let inset = insetM;
  if (len >= 220) {
    inset = Math.max(insetM, Math.min(SPAN_INSET_LONG_MAX_M, len * SPAN_INSET_LONG_FRAC));
  }
  if (!(len > inset * 2 + MIN_SPAN_M)) return coords;
  const a = turf.along(line, inset, { units: 'meters' }).geometry.coordinates;
  const b = turf.along(line, len - inset, { units: 'meters' }).geometry.coordinates;
  return [a, b];
}

/** Gom polygon mặt nước và buffer đường thủy (tách — poly ưu tiên khi cắt nhịp). */
function loadWaterMasks(layers) {
  const polys = [];
  const wayBufs = [];
  for (const l of layers.filter(isWaterPolyLayer)) {
    const fp = resolveLocal(l.file);
    if (!fp) continue;
    const fc = readFc(fp);
    for (const f of fc.features || []) {
      const t = f.geometry?.type;
      if (t === 'Polygon' || t === 'MultiPolygon') polys.push(f);
    }
  }
  for (const l of layers.filter(isWaterwayLineLayer)) {
    const fp = resolveLocal(l.file);
    if (!fp) continue;
    for (const line of flattenLines(readFc(fp))) {
      try {
        const buf = turf.buffer(line, WATERWAY_BUF_M / 1000, { units: 'kilometers' });
        if (buf) wayBufs.push(buf);
      } catch { /* */ }
    }
  }
  return { polys, wayBufs, polyN: polys.length, wayN: wayBufs.length };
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
  const waterMask = loadWaterMasks(layers);

  const skippedRemote = [];
  const cands = [];
  const failed = [];
  const sourceStats = {};
  const spanHow = {};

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
  // Bổ sung buffer đường thủy vào mask theo scheme (điểm đầu mối).
  for (const l of layers.filter(isWaterwayLineLayer)) {
    const fp = resolveLocal(l.file);
    if (!fp) continue;
    const arr = watersByScheme.get(l.scheme) || [];
    for (const line of flattenLines(readFc(fp))) {
      try {
        const buf = turf.buffer(line, WATERWAY_BUF_M / 1000, { units: 'kilometers' });
        if (buf) arr.push(buf);
      } catch { /* */ }
    }
    if (arr.length) watersByScheme.set(l.scheme, arr);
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
  const symFail = [];
  const gisSatNotes = [];

  for (const b of bridges) {
    const xa = wardOf(turf.point([b.lng, b.lat]), wards);
    byWard[xa || '(chưa gắn)'] = (byWard[xa || '(chưa gắn)'] || 0) + 1;
    bySource[b.nguon] = (bySource[b.nguon] || 0) + 1;
    byCach[b.cach_dung] = (byCach[b.cach_dung] || 0) + 1;

    // Chỉ nhịp vượt sông, thẳng — không kéo lên bờ / theo cua đường.
    const span = clipAndStraighten(b.coords, waterMask.polys, waterMask.wayBufs);
    spanHow[span.how] = (spanHow[span.how] || 0) + 1;
    const straight = insetSpanEnds(span.coords, SPAN_INSET_M);
    const daiFinal = turf.distance(turf.point(straight[0]), turf.point(straight[1]), { units: 'meters' });
    span.dai_m = Math.round(daiFinal * 10) / 10;
    const half = Math.round((b.be_rong_m / 2) * 10) / 10;
    const built = buildSymmetricSides(straight, half);
    const sideCenter = built.center || densifyCoords(straight, 5);
    const cMid = midCoord(straight);
    const props = {
      bridge_id: b.bridge_id,
      loai: 'cau',
      ten: b.ten,
      nguon: b.nguon,
      cach_dung: b.cach_dung,
      span_how: span.how,
      dai_m: span.dai_m || b.dai_m,
      be_rong_m: b.be_rong_m,
      nua_be_rong_m: half,
      xa_phuong: xa,
      lat: Math.round(cMid[1] * 1e6) / 1e6,
      lng: Math.round(cMid[0] * 1e6) / 1e6
    };
    // Tim thẳng 2 đỉnh (nhịp); sides/flare từ offset của tim đã densify.
    bodyFeatures.push(turf.lineString(straight, props));

    const famous = !!(b.ten && SAT_MID_REF[b.ten]);
    if (!built.left || !built.right || !built.sym?.ok) {
      sideFail += 1;
      symFail.push({
        bridge_id: b.bridge_id,
        ten: b.ten,
        sL: built.sym?.sL,
        sR: built.sym?.sR,
        d: half,
        how: built.how
      });
      if (famous) {
        throw new Error(`Side symmetry fail (cầu nổi tiếng): ${b.ten} sL=${built.sym?.sL} sR=${built.sym?.sR}`);
      }
    } else {
      sideFeatures.push(turf.lineString(built.left, { ...props, role: 'side', side: 'left' }));
      sideFeatures.push(turf.lineString(built.right, { ...props, role: 'side', side: 'right' }));
      flareFeatures.push(...flareBothSidesAtEnds(sideCenter, built.left, built.right, b.bridge_id, half));
    }

    const sat = b.ten && SAT_MID_REF[b.ten];
    if (sat) {
      const dist = turf.distance(turf.point(cMid), turf.point(sat), { units: 'meters' });
      const brg = turf.bearing(turf.point(sat), turf.point(cMid));
      gisSatNotes.push({
        ten: b.ten,
        bridge_id: b.bridge_id,
        gis_mid: [Math.round(cMid[0] * 1e6) / 1e6, Math.round(cMid[1] * 1e6) / 1e6],
        sat_mid_ref: sat,
        offset_m: Math.round(dist * 10) / 10,
        bearing_sat_to_gis_deg: Math.round(brg),
        span_how: span.how,
        dai_m: span.dai_m,
        side_signed_m: built.sym
          ? { left: built.sym.sL, right: built.sym.sR, d: half }
          : null,
        note: 'Tim GIS có thể lệch ảnh vệ tinh; KHÔNG tự dịch dữ liệu — chỉ báo.'
      });
    }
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
      flare_len_factor: FLARE_LEN_FACTOR,
      flare_formula: 'P + L*(t+n)/sqrt(2), L=1.5*d',
      side_sym_tol_m: SIDE_SYM_TOL_M,
      default_width_m: DEFAULT_WIDTH_M,
      waterway_buf_m: WATERWAY_BUF_M
    },
    count_rules: {
      bridges_file: 'Mỗi cầu = 1 feature LineString thẳng (nhịp vượt sông) trong bridges.geojson; đếm features.length.',
      sides_file: 'bridges-sides.geojson: hai nét ±d đối xứng qua tim; không đếm. Assert left≈+d, right≈−d (tol 1 m); cầu nổi tiếng fail → đỏ; đoạn dị dạng bỏ sides.',
      flares_file: 'bridges-flare.geojson: «] l [» — P_hook=P+L*(t+n)/√2, L=1.5·d; n_phải=−n_trái; không đếm.',
      span: 'clipAndStraighten: cắt theo mặt nước/buffer đường thủy rồi 2 đỉnh; fallback cạnh dài nhất (bỏ stub bờ).',
      dedup: `Gộp ứng viên có tâm cách nhau ≤ ${DEDUP_M} m; giữ thuộc tính bản điểm cao hơn (tên > chiều dài > hạng đồ án). bridge_id = sha1(lat5,lng5) của tâm cụm.`,
      remote_skipped: 'Lớp chỉ có URL GCS không tải trong bản build này.',
      gis_vs_sat: 'SAT_MID_REF chỉ để báo lệch tim GIS / ảnh; không dịch tọa độ.'
    },
    totals: {
      bridges: bodyFeatures.length,
      side_segments: sideFeatures.length,
      flares_segments: flareFeatures.length,
      side_build_fail: sideFail,
      side_symmetry_fail: symFail.length,
      raw_candidates: cands.length,
      clusters: groups.length,
      failed_build: failed.length,
      remote_layers_skipped: skippedRemote.length,
      point_attempts: pointAttempts,
      point_built: pointOk,
      water_polys: waterMask.polyN,
      waterway_bufs: waterMask.wayN,
      span_how: spanHow
    },
    gis_vs_sat_notes: gisSatNotes,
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
    remote_skipped: skippedRemote.length,
    gis_vs_sat: gisSatNotes
  }));
}

const isDirect = process.argv[1]
  && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);
if (isDirect) main();
