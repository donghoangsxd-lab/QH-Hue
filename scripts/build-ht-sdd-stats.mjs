
// Sinh public/data/ht-sdd-stats.json: diện tích HT SDĐ theo đầu mục bảng cân đối (projectReviewCore) cho từng đồ án.
// Nguồn: lớp HT SDĐ polygon trong public/data/chuyen-nganh/index.json (tải qua Worker, không tải lại gisHue).
//   node scripts/build-ht-sdd-stats.mjs [--base https://qh-hue.donghoangsxd.workers.dev]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as turf from '@turf/turf';
import { landPatternKey } from '../public/js/tt16Symbols.js';
import { classifyLand, savedLandTag, UNDETERMINED_KEY } from '../public/js/projectReviewCore.js';
import { LOT_SCHEME_ALIAS } from '../public/js/lotSchemeAliasMap.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baseArg = process.argv.indexOf('--base');
const BASE = (baseArg > 0 ? process.argv[baseArg + 1] : 'https://qh-hue.donghoangsxd.workers.dev').replace(/\/$/, '');

// Mã loại đất (ký hiệu bản đồ địa chính) → tên tiếng Việt để dùng chung bộ nhận diện tên → TT16.
const CODE_NAME = {
  ODT: 'Đất ở đô thị', ONT: 'Đất ở nông thôn', DGT: 'Đất giao thông', DTL: 'Đất thủy lợi', BCS: 'Đất chưa sử dụng',
  DCS: 'Đất chưa sử dụng', TIN: 'Đất tín ngưỡng', TON: 'Đất tôn giáo', BHK: 'Đất nông nghiệp khác', LUC: 'Đất trồng lúa',
  LUK: 'Đất trồng lúa', LUN: 'Đất trồng lúa', CLN: 'Đất trồng cây lâu năm', HNK: 'Đất trồng cây hàng năm khác',
  MNC: 'Đất mặt nước chuyên dùng', SON: 'Đất sông, suối', NTD: 'Đất nghĩa trang',
  DGD: 'Đất giáo dục', DVH: 'Đất văn hóa', DYT: 'Đất y tế', SKC: 'Đất sản xuất kinh doanh', SKK: 'Đất khu công nghiệp',
  SKN: 'Đất cụm công nghiệp', CAN: 'Đất an ninh', CQP: 'Đất quốc phòng', DTT: 'Đất thể dục thể thao', DCH: 'Đất chợ',
  TSC: 'Đất trụ sở cơ quan', DTS: 'Đất trụ sở cơ quan', DKV: 'Đất cây xanh công cộng',
  RSX: 'Đất rừng sản xuất', RPH: 'Đất rừng phòng hộ', RDD: 'Đất rừng đặc dụng',
  NTS: 'Đất nuôi trồng thủy sản', MVT: 'Đất mặt nước ven biển', DNL: 'Đất công trình năng lượng',
  RAC: 'Đất bãi thải, xử lý chất thải', TMD: 'Đất thương mại dịch vụ', SKS: 'Đất sản xuất vật liệu xây dựng',
  DSH: 'Đất sinh hoạt cộng đồng',
  // Mã TT 27/2018 / TT 08/2024 chưa có ở trên (tên chuẩn → bộ nhận diện tên hiện có)
  RST: 'Đất rừng sản xuất', RSN: 'Đất rừng sản xuất', RSK: 'Đất rừng sản xuất', RSM: 'Đất rừng sản xuất',
  RPN: 'Đất rừng phòng hộ', RPT: 'Đất rừng phòng hộ', RPK: 'Đất rừng phòng hộ', RPM: 'Đất rừng phòng hộ',
  RDN: 'Đất rừng đặc dụng', RDT: 'Đất rừng đặc dụng', RDK: 'Đất rừng đặc dụng', RDM: 'Đất rừng đặc dụng',
  TSL: 'Đất nuôi trồng thủy sản', TSN: 'Đất nuôi trồng thủy sản', LMU: 'Đất nông nghiệp khác', NKH: 'Đất nông nghiệp khác',
  LNK: 'Đất trồng cây lâu năm', LNC: 'Đất trồng cây lâu năm', LNQ: 'Đất trồng cây lâu năm', NHK: 'Đất trồng cây hàng năm khác', COC: 'Đất nông nghiệp khác',
  TSK: 'Đất trụ sở cơ quan', DDD: 'Đất di tích, tôn giáo', DDT: 'Đất di tích, tôn giáo', DDL: 'Đất di tích, tôn giáo',
  DBV: 'Đất công trình bưu chính viễn thông', SKX: 'Đất sản xuất vật liệu xây dựng', NCS: 'Đất chưa sử dụng'
};

const foldKey = (k) => String(k || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function prop(props, keys) {
  if (!props || typeof props !== 'object') return '';
  const map = new Map(Object.keys(props).map(k => [foldKey(k), k]));
  for (const key of keys) {
    const hit = map.get(key);
    if (hit == null) continue;
    const text = String(props[hit] ?? '').trim();
    if (text) return text;
  }
  return '';
}

// Cùng parcelsFromCollection (linkedLots.js): chucnangsudungdat / chucnangsu / tendoituong, rồi loaidat, phanloai, ghichu.
function layerOf(props) {
  const chu = prop(props, ['chucnangsudungdat', 'chucnangsu', 'tendoituong']);
  const loai = prop(props, ['loaidat']);
  const note = prop(props, ['ghichu']);
  const kind = prop(props, ['phanloai']);
  const numeric = /^\d+(\.\d+)?$/;
  let layer = '';
  if (chu && !numeric.test(chu)) layer = chu;
  else if (loai && !numeric.test(loai)) layer = loai;
  else if (kind && !numeric.test(kind)) layer = kind;
  else if (note && !numeric.test(note) && /đất|dat |nhóm|cay xanh|cây xanh|giao thông/i.test(note)) layer = note;
  else layer = 'Chưa xác định';
  layer = layer.slice(0, 120);
  const code = layer.trim().toUpperCase();
  if (/^[A-Z]{3}\d?$/.test(code) && CODE_NAME[code]) return { layer: CODE_NAME[code], code };
  return { layer, code: /^[A-Z]{3}\d?$/.test(code) ? code : '' };
}

// Tên gọi khác nhưng cùng loại đất; chỉ dùng khi tên gốc không nhận diện được.
const NAME_ALIAS = [
  [/^đất (cơ sở )?sản xuất,? kinh doanh$/i, 'Đất sản xuất kinh doanh'],
  [/^đất công trình năng lượng$/i, 'Đất năng lượng'],
  [/^(đất )?ao, hồ(, đầm)?$/i, 'Đất ao hồ'],
  [/^(đất )?đường (đất|nhựa|bê tông|bê tông nhựa|cấp phối)$/i, 'Đất giao thông'],
  [/^đất khu dân cư hiện (trạng|hữu)$/i, 'Đất nhóm nhà ở hiện trạng']
];

const landKeyMemo = new Map();
function landKeyOf(layer, kind) {
  const mk = kind + '|' + layer;
  if (landKeyMemo.has(mk)) return landKeyMemo.get(mk);
  const v = landKeyOfUncached(layer, kind);
  landKeyMemo.set(mk, v);
  return v;
}
function landKeyOfUncached(layer, kind) {
  const one = (name) => {
    const auto = classifyLand(name, kind);
    if (auto && auto.key) return auto.key;
    return savedLandTag(kind, landPatternKey(name, name), false).landKey || null;
  };
  const hit = one(layer);
  if (hit) return hit;
  const t = String(layer).normalize('NFC').trim();
  for (const [re, alias] of NAME_ALIAS) if (re.test(t)) { const k = one(alias); if (k) return k; }
  return UNDETERMINED_KEY;
}

function href(file) {
  let f = String(file || '');
  const m = f.match(/^https?:\/\/storage\.googleapis\.com\/hue-infra-data-us\/(.+)$/);
  if (m) f = m[1];
  if (/^https?:/.test(f)) return f;
  if (f.startsWith('data/')) return BASE + '/' + f;
  return BASE + '/gcs/' + f;
}

async function getJson(u) {
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(u, { signal: AbortSignal.timeout(120000) });
      if (!res.ok) return null;
      return await res.json();
    } catch (e) { if (i === 2) return null; }
  }
  return null;
}

function featsOf(doc) {
  if (!doc) return [];
  if (doc.type === 'FeatureCollection') return doc.features || [];
  if (Array.isArray(doc.parcels)) return doc.parcels.filter(p => p && p.phase !== 'QH').map(p => ({ geometry: p.geometry, properties: { chucnangsudungdat: p.layer } }));
  return [];
}

function kindOf(level, slug) {
  return level === 'QHC' || /^qhc-/.test(slug) ? 'QHC' : 'QHPK';
}

// Ranh đồ án (projects/index.json) để chỉ tính phần HT nằm trong ranh, giống areaIn của panel.
const projIndex = await getJson(BASE + '/gcs/projects/index.json');
// Khóa kết quả = slug đồ án trong projects/index.json (panel tra theo entry.slug).
// Slug tile khác slug chuyên ngành thì nối qua LOT_SCHEME_ALIAS. Một lớp HT chuyên ngành có thể thuộc nhiều đồ án
// (vd phi thuế quan) → mỗi đồ án một mục, cắt theo ranh của chính đồ án đó.
const targetsOf = new Map();
((projIndex && projIndex.projects) || []).forEach(e => {
  if (!e || !e.slug || e.deleted) return;
  const cn = LOT_SCHEME_ALIAS[e.slug] || e.slug;
  if (!targetsOf.has(cn)) targetsOf.set(cn, []);
  targetsOf.get(cn).push({ key: e.slug, tenQH: e.tenQH || '', boundary: e.boundary && /Polygon/.test(e.boundary.type) ? e.boundary : null });
});

const bboxCache = new WeakMap();
function bboxOf(g) { if (!bboxCache.has(g)) bboxCache.set(g, turf.bbox(g)); return bboxCache.get(g); }

function ringsOf(geom) { return geom.type === 'Polygon' ? geom.coordinates : geom.coordinates.flat(); }
function segsOf(geom) {
  const out = [];
  ringsOf(geom).forEach(r => { for (let i = 1; i < r.length; i++) { const a = r[i - 1], b = r[i]; out.push([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), a, b]); } });
  return out;
}
const segCache = new WeakMap();
function bsegs(boundary) { if (!segCache.has(boundary)) segCache.set(boundary, segsOf(boundary)); return segCache.get(boundary); }
function orient(p, q, r) { const v = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return v > 0 ? 1 : v < 0 ? -1 : 0; }
function onSeg(p, q, r) { return Math.min(p[0], r[0]) <= q[0] && q[0] <= Math.max(p[0], r[0]) && Math.min(p[1], r[1]) <= q[1] && q[1] <= Math.max(p[1], r[1]); }
function segsCross(a, b, c, d) {
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return false; // chạm nhau tại đỉnh: xử lý bằng kiểm tra đỉnh, không coi là cắt
}
function edgesCross(geom, boundary) {
  const A = segsOf(geom), Bs = bsegs(boundary);
  for (const s of A) for (const t of Bs) {
    if (s[2] < t[0] || s[0] > t[2] || s[3] < t[1] || s[1] > t[3]) continue;
    if (segsCross(s[4], s[5], t[4], t[5])) return true;
  }
  return false;
}
function ptIn(pt, poly) { try { return turf.booleanPointInPolygon(pt, poly, { ignoreBoundary: false }); } catch { return false; } }

// Phân loại nhanh: mọi đỉnh trong + cạnh không cắt ranh → nằm trong; mọi đỉnh ngoài + cạnh không cắt + ranh không nằm trong vùng → ngoài.
// Còn lại (vắt qua ranh) mới giao cắt bằng turf.
let statInside = 0, statOutside = 0, statClip = 0, statFallback = 0;
function clippedArea(geom, boundary) {
  if (!boundary) return turf.area(geom);
  const fb = bboxOf(geom), bb = bboxOf(boundary);
  if (fb[2] < bb[0] || fb[0] > bb[2] || fb[3] < bb[1] || fb[1] > bb[3]) { statOutside++; return 0; }
  const verts = [];
  ringsOf(geom).forEach(r => r.forEach(c => verts.push(c)));
  let inside = 0;
  for (const v of verts) if (ptIn(v, boundary)) inside++;
  const cross = edgesCross(geom, boundary);
  if (!cross && inside === verts.length) { statInside++; return turf.area(geom); }
  if (!cross && inside === 0) {
    const bv = ringsOf(boundary)[0][0];
    if (!ptIn(bv, geom)) { statOutside++; return 0; }
  }
  statClip++;
  let hit = null;
  try { hit = turf.intersect(turf.featureCollection([turf.feature(geom), turf.feature(boundary)])); } catch { statFallback++; return turf.area(geom); }
  return hit ? turf.area(hit) : 0;
}

const index = JSON.parse(fs.readFileSync(path.join(repo, 'public/data/chuyen-nganh/index.json'), 'utf8'));
const by = new Map();
(index.layers || []).forEach(l => {
  if (!l || !l.file || l.status !== 'hien-trang' || l.sector !== 'sdd') return;
  if (!/Polygon/.test(l.geomType || '')) return;
  const label = String(l.name || '').normalize('NFC').toLowerCase();
  if (!/sử dụng đất|sử dụng đât/.test(label)) return;
  if (!by.has(l.scheme)) by.set(l.scheme, []);
  by.get(l.scheme).push(l);
});
by.forEach(rows => rows.sort((a, b) => (Number(b.featureCount) || 0) - (Number(a.featureCount) || 0)));

const out = {};
const report = [];
for (const scheme of [...by.keys()].sort()) {
  const t0 = Date.now();
  fs.writeSync(1, 'START ' + scheme + '\n');
  const rows = by.get(scheme);
  let doc = null, used = null;
  for (const l of rows) {
    const d = await getJson(href(l.file));
    if (d && featsOf(d).some(f => f && f.geometry && /Polygon/.test(f.geometry.type))) { doc = d; used = l; break; }
  }
  if (!doc) { report.push(scheme + ' | KHONG TAI DUOC'); fs.writeSync(1, 'DONE ' + scheme + ' khong tai duoc ' + (Date.now() - t0) + ' ms\n'); continue; }
  const kind = kindOf(used.level, scheme);
  const feats = featsOf(doc);
  const targets = targetsOf.get(scheme) || [{ key: scheme, tenQH: '', boundary: null }];
  for (const target of targets) {
  const boundary = target.boundary;
  statInside = statOutside = statClip = statFallback = 0;
  const seenGeom = new Set();
  let dup = 0, outside = 0, clipMs = 0;
  const m2 = {};
  let n = 0, total = 0, bad = 0;
  const unknown = {};
  for (const f of feats) {
    if (!f || !f.geometry || !/Polygon/.test(f.geometry.type)) continue;
    const gk = JSON.stringify(f.geometry.coordinates);
    if (seenGeom.has(gk)) { dup++; continue; }
    seenGeom.add(gk);
    let a = 0;
    const tc = Date.now();
    try { a = clippedArea(f.geometry, boundary); } catch { a = 0; }
    clipMs += Date.now() - tc;
    if (!(a > 0)) { if (boundary) outside++; else bad++; continue; }
    const { layer, code } = layerOf(f.properties || {});
    const key = landKeyOf(layer, kind);
    if (key === UNDETERMINED_KEY) unknown[code || layer] = (unknown[code || layer] || 0) + a;
    m2[key] = (m2[key] || 0) + a;
    n++; total += a;
  }
  if (!n) { report.push(target.key + ' | 0 vung'); continue; }
  const rounded = {};
  Object.keys(m2).sort().forEach(k => { rounded[k] = Math.round(m2[k]); });
  out[target.key] = { kind, level: used.level || '', scheme, tenQH: target.tenQH, name: used.name, source: used.file, features: n, clipped: !!boundary, totalM2: Math.round(total), m2: rounded };
  const unk = Object.entries(unknown).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => k + ':' + (v / 1e4).toFixed(1) + 'ha').join(', ');
    fs.writeSync(1, 'DONE ' + scheme + ' ' + feats.length + ' feats ' + (Date.now() - t0) + ' ms clip ' + clipMs + ' ms in/out/cut ' + statInside + '/' + statOutside + '/' + statClip + '/' + statFallback + String.fromCharCode(10));
  report.push([target.key + (target.key !== scheme ? ' <- ' + scheme : ''), kind, n + ' vung', (total / 1e4).toFixed(1) + ' ha', 'chua xac dinh: ' + (unk || '-'), (boundary ? 'ranh' : 'KHONG RANH'), dup ? 'trung ' + dup : '', outside ? 'ngoai ranh ' + outside : '', bad ? 'hong ' + bad : ''].join(' | '));
  }
}
const dst = path.join(repo, 'public/data/ht-sdd-stats.json');
fs.writeFileSync(dst, JSON.stringify({ v: 1, note: 'Diện tích HT SDĐ (m², turf.area) trong ranh đồ án, bỏ vùng trùng hình, theo đầu mục bảng cân đối; sinh bởi scripts/build-ht-sdd-stats.mjs', schemes: out }, null, 1) + '\n');
console.log(report.join('\n'));
console.log('schemes', by.size, 'written', Object.keys(out).length, 'bytes', fs.statSync(dst).size);
