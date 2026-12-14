// Dựng catalog hạ tầng chuyên ngành từ thư mục LOP-mapid* (gserver-to-shp.js).
//   node scripts/build-chuyen-nganh.js "<thư mục chứa LOP-mapid…>"
//   node scripts/build-chuyen-nganh.js --append --schemes scripts/qhct-500-schemes.json "<thư mục>" [--upload]
//   node scripts/build-chuyen-nganh.js --gcs
// Giữ nguyên GeoJSON và zip. EPSG:4326. Không in hình ra stdout.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { verifyOut } = require('./gserver-to-shp');

const MB5 = 5 * 1024 * 1024;
const GCS_PREFIX = 'chuyen-nganh/v1';
const GCS_PUBLIC = 'https://storage.googleapis.com/hue-infra-data-us/';
const PHONG_DIEN = 'qhc-do-thi-phong-dien-den-nam-2030-tam-nhin-den-nam-2045-5727c5b3';
const KCN = 'qhc-khu-cong-nghiep-phong-dien-f997bd2c';
const SECTORS = [
  ['giao-thong', 'Giao thông'],
  ['cap-nuoc', 'Cấp nước'],
  ['cap-dien', 'Cấp điện'],
  ['san-nen-thoat-mua', 'San nền và thoát nước mưa'],
  ['thoat-nuoc-thai', 'Thoát nước thải'],
  ['chat-thai-ran-nghia-trang', 'Chất thải rắn và nghĩa trang'],
  ['thong-tin-lien-lac', 'Thông tin liên lạc'],
  ['sdd', 'Sử dụng đất, ranh và lớp quy hoạch khác']
];
const SECTOR_LABEL = Object.fromEntries(SECTORS);

// Tách camelCase trước khi bỏ dấu: mangLuoiNghiaTrang → «nghia trang».
// sdd đứng trước hạ tầng để ranh / sử dụng đất không bị nuốt. Thải đứng trước «thoát nước» mưa.
const RULES = [
  // «Đáng giá» = lỗi chính tả WebGIS; nha / di tich = lớp hiện trạng đặt tên kỹ thuật.
  // «Công trình_A/L/P» đơn tên = khối kiến trúc/công trình tổng hợp → sdd (không nuốt «Công trình cấp điện…»).
  [/su dung dat|chuc nang|diem chuc nang|khong gian|ranh gioi|dinh vi ranh|chi gioi|dan[hg]? gia moi truong|danh gia tong hop|phan vung danh gia|lua chon dat|cong trinh ngam|xay dung ngam|xay dung|^nha$|khoi nha|di tich|ton giao|tin nguong|dinh huong phat trien|co cau phan lo|co cau quy hoach|phan o quy hoach|phan khu quy hoach|phan vung quy hoach|tieu khu quy hoach|moc gioi|hanh lang an toan|cay xanh|quan trac|^cong trinh(_[alp])?$|cong trinh hien trang|^mat nuoc(_[alp])?$/, 'sdd'],
  [/chat thai ran|nghia trang/, 'chat-thai-ran-nghia-trang'],
  // «thoát nữa thải» = lỗi chính tả WebGIS (nữa ← nước). «Hướng dốc nước thải» thiếu chữ «thoát».
  [/thoat nuoc thai|thoat muoc thai|thoat nua thai|xu ly nuoc thai|nuoc thai|vsmt/, 'thoat-nuoc-thai'],
  [/thong tin|tram thong tin|hao ky thuat|tuyen hao/, 'thong-tin-lien-lac'],
  [/cap nuoc|dau noi|hong cuu hoa|cuu hoa|phong chay|chua chay|\bpccc\b/, 'cap-nuoc'],
  // «thủy điện» / lỗi WebGIS «Công trỉnh thủy điện» → cấp điện (không khớp «thủy lợi»).
  [/cap dien|phan phoi dien|tram bien ap|bien ap|nang luong|thuy dien|chieu sang|den chieu sang|cot den|tu dien/, 'cap-dien'],
  [/giao thong|duong bo|duong sat|duong thuy|cau giao thong|\bcau\b|bo via|mat duong|mat cat|tim duong|\bhuong di(?![a-z])/, 'giao-thong'],
  [/thoat nuoc|thuy loi|luu vuc|phan luu|huong thoat|chieu cao|tieu thoat|do cao thoat|diem do cao|san nen|dap nen|dong muc|cao do nen|chuan bi ky thuat|do doc|phan lo san nen|phan o san nen|phan vung san nen|dong chay|cong qua duong|ho ga/, 'san-nen-thoat-mua']
];

// Slug trùng projects/index.json khi đồ án đã có. Đồ án mới dùng projectSlug(tên).
const SCHEMES = [
  { slug: 'qhc-do-thi-thua-thien-hue-1-25-000-99f3eaf1', catalogScheme: 'qhc-hue-2045', name: 'QHC đô thị Thừa Thiên Huế 1/25.000', level: 'QHC', mapid: 21817, scale: 25000, parent: null, overrides: [], priority: 1, gcs: 'add' },
  { slug: 'qhc-do-thi-trung-tam-thua-thien-hue-1-10-000-9406ec72', catalogScheme: 'qhc-trung-tam', name: 'QHC đô thị trung tâm Thừa Thiên Huế 1/10.000', level: 'QHC', mapid: 21817, scale: 10000, parent: null, overrides: [], priority: 1, gcs: 'add' },
  { slug: 'qhc-tt-phu-loc-19e96a86', name: 'QHC TT Phú Lộc', level: 'QHC', mapid: 20674, scale: null, parent: null, overrides: [], priority: 1, gcs: 'exists', catalogScheme: 'qhc-phu-loc', area: { type: 'xa', code: 'phu-loc' }, taskDecision: '3134/QĐ-UBND', taskDecisionDate: '2019-12-16', decision: '1101/QĐ-UBND', decisionDate: '2020-04-17', authority: 'UBND tỉnh' },
  { slug: 'qhc-khe-tre-4a4803cd', name: 'QHC Khe Tre', level: 'QHC', mapid: 20778, scale: 2000, parent: null, overrides: [], priority: 1, gcs: 'exists', catalogScheme: 'qhc-khe-tre', area: { type: 'dothi', code: 'khe-tre' }, taskDecision: '1022/QĐ-UBND', taskDecisionDate: '2016-05-16', decision: '688/QĐ-UBND', decisionDate: '2020-03-13' },
  { slug: 'qhc-do-thi-moi-vinh-hung-8899f27b', name: 'QHC Đô thị mới Vinh Hưng', level: 'QHC', mapid: 22906, scale: null, parent: null, overrides: [], priority: 1, gcs: 'exists', area: { type: 'xa', code: 'vinh-loc' }, decision: '193/QĐ-UBND', decisionDate: '2025-01-21', authority: 'UBND thành phố Huế' },
  { slug: KCN, name: 'QHC Khu công nghiệp Phong Điền', level: 'QHC', mapid: 22880, scale: null, parent: PHONG_DIEN, overrides: [PHONG_DIEN], overrideArea: 'ranh KCN', priority: 2, gcs: 'add', area: { type: 'dothi', code: 'phong-dien' }, boundaryFile: `data/chuyen-nganh/${KCN}/sdd/quy-hoach/ranh-gioi-quy-hoach-a.geojson` },
  { slug: PHONG_DIEN, name: 'QHC Đô thị Phong Điền đến năm 2030 tầm nhìn đến năm 2045', level: 'QHC', mapid: 20710, scale: null, parent: null, overrides: [], priority: 1, gcs: 'exists', catalogScheme: 'qhc-phong-dien', area: { type: 'dothi', code: 'phong-dien' } },
  { slug: 'qhc-chan-may-lang-co-a44cfad0', name: 'QHC Chân Mây - Lăng Cô', level: 'QHC', mapid: 23935, scale: null, parent: null, overrides: [], priority: 1, gcs: 'exists', catalogScheme: 'qhc-chan-may', area: { type: 'dothi', code: 'chan-may' } },
  { slug: 'qhc-xa-thuong-long-3f2c4da4', name: 'QHC xã Thượng Long', level: 'QHC', mapid: 20797, scale: 10000, sourceScale: 25000, homeLevel: 'QHC10', parent: null, overrides: [], priority: 1, gcs: 'exists', area: { type: 'xa', code: 'long-quang' }, authority: 'UBND huyện Nam Đông, tỉnh Thừa Thiên Huế' }
];

// Không có thư mục LOP. Bản vẽ mạng lưới đã nằm trên GCS (đồ án), chỉ ngành giao thông, quy hoạch.
// GT Chân Mây đã nằm trong catalog import (đường bộ / đường sắt). Bản gộp rút gọn phục vụ đồ án cũ:
const EXTERNAL_LAYERS = [
  {
    sector: 'giao-thong', scale: null, status: 'quy-hoach', scheme: 'qhc-chan-may-lang-co-a44cfad0', level: 'QHC',
    name: 'Quy hoạch giao thông', geomType: 'Mixed', featureCount: 173,
    fields: ['ten', 'loai', 'capDuong', 'loGioi', 'matCat'],
    file: 'data/qhc-chan-may/giaothong.json',
    bbox: [107.799193, 16.158494, 108.202886, 16.377232],
    area: { type: 'dothi', code: 'chan-may' }, mapid: 23935
  },
  {
    sector: 'giao-thong', scale: null, status: 'quy-hoach', scheme: 'qhc-tt-phu-loc-19e96a86', level: 'QHC',
    name: 'Quy hoạch giao thông', geomType: 'Mixed', featureCount: 204,
    fields: ['ten', 'loai', 'capDuong', 'loGioi', 'matCat'],
    file: 'data/qhc-phu-loc/giaothong.json',
    bbox: [107.82, 16.25, 107.92, 16.32],
    area: { type: 'xa', code: 'phu-loc' }, mapid: 20674
  }
];

// Nhóm quy hoạch 21817 chưa nằm trong thư mục LOP đã tải (chỉ có hạ tầng + hiện trạng sử dụng đất).
const MISSING_21817 = [
  { scale: 25000, sector: 'sdd', status: 'quy-hoach', name: 'Ranh giới quy hoạch dạng vùng / dạng đường' },
  { scale: 25000, sector: 'sdd', status: 'quy-hoach', name: 'Sơ đồ tổ chức không gian, kiến trúc cảnh quan' },
  { scale: 25000, sector: 'sdd', status: 'quy-hoach', name: 'Đánh giá tổng hợp lựa chọn đất xây dựng' },
  { scale: 10000, sector: 'sdd', status: 'quy-hoach', name: 'Ranh giới quy hoạch dạng vùng / dạng đường' },
  { scale: 10000, sector: 'sdd', status: 'quy-hoach', name: 'Chức năng sử dụng đất, phân khu, tiểu vùng, điểm chức năng' },
  { scale: 10000, sector: 'sdd', status: 'quy-hoach', name: 'Sơ đồ tổ chức không gian' },
  { scale: 10000, sector: 'sdd', status: 'quy-hoach', name: 'Công trình ngầm dạng vùng / đường / điểm' }
];

function strip(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function words(name) {
  return strip(String(name || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2'));
}

function slug(s) {
  return strip(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function classifySector(name) {
  const key = words(name);
  for (const [re, sector] of RULES) {
    if (re.test(key)) return sector;
  }
  return undefined;
}

function landUseName(name) {
  return /su dung dat/.test(words(name));
}

function aliasMap(indexDoc) {
  const map = {};
  SCHEMES.forEach((s) => { if (s.catalogScheme) map[s.slug] = s.catalogScheme; });
  (indexDoc && indexDoc.aliases || []).forEach((a) => {
    if (a && a.slug && a.scheme) map[a.slug] = a.scheme;
  });
  return map;
}

function loadLandIndex(repo) {
  const file = path.join(repo, 'public', 'data', 'su-dung-dat-index.json');
  if (!fs.existsSync(file)) return { layers: [], aliases: [] };
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// Lớp sử dụng đất đã có trong chỉ mục thì trỏ path cũ, không phát hành bản thô thứ hai.
// mapid 21817: bỏ lớp thô (kể cả hiện trạng); đồ án giữ data/qhc2045.
function retargetManifest(doc, indexDoc) {
  const alias = aliasMap(indexDoc || {});
  const rows = (indexDoc && indexDoc.layers) || [];
  const byRole = new Map(rows.map((l) => [`${l.scheme}|${l.role}`, l]));
  const byMap = new Map(rows.filter((l) => l.mapid != null).map((l) => [`${l.mapid}|${l.scheme}`, l]));
  const rawSlug = (layer) => Object.keys(alias).find((slug) => String(layer.file || '').includes(`/${slug}/`));
  const layers = [];
  (doc.layers || []).forEach((layer) => {
    const storage = layer.scheme;
    const catalog = alias[storage] || storage;
    const fromFile = rawSlug(layer);
    // Chỉ đồ án 21817 bỏ lớp sử dụng đất thô; catalogScheme của đồ án khác giữ lớp.
    const cityLand = catalog === 'qhc-hue-2045' || catalog === 'qhc-trung-tam';
    if (landUseName(layer.name) && cityLand && (alias[storage] || fromFile)) return;
    const next = { ...layer, scheme: catalog };
    const hit = byRole.get(`${catalog}|${layer.status}`);
    if (landUseName(layer.name) && layer.file && hit) {
      next.file = hit.path;
      next.ref = hit.path;
    }
    layers.push(next);
  });
  rows.filter((l) => l.source === 'static').forEach((row) => {
    if (layers.some((l) => l.scheme === row.scheme && l.ref === row.path)) return;
    layers.unshift({
      sector: 'sdd', scale: row.scale, status: row.role, scheme: row.scheme, level: 'QHC',
      name: row.name, geomType: 'Polygon', file: row.path, ref: row.path, mapid: row.mapid, bind: row.bind
    });
  });
  const gaps = (doc.gaps || []).map((g) => {
    const storage = g.scheme;
    const catalog = alias[storage] || storage;
    const next = { ...g, scheme: catalog };
    if (!alias[storage]) return next;
    const hit = byMap.get(`21817|${catalog}`);
    const covered = hit && (landUseName(g.name) || (g.sector === 'sdd' && g.status === 'quy-hoach' && !g.name));
    if (!covered) return next;
    next.ref = hit.path;
    next.reason = g.name
      ? `Phần sử dụng đất đã có tại ${hit.path}. Phần còn lại của nhóm chưa tải.`
      : `Đã có lớp sử dụng đất ${hit.path}`;
    if (!next.name) next.name = hit.name;
    return next;
  });
  return { ...doc, layers, gaps };
}

function markLandSkip(layers, indexDoc) {
  const alias = aliasMap(indexDoc || {});
  const byRole = new Map(((indexDoc && indexDoc.layers) || []).map((l) => [`${l.scheme}|${l.role}`, l]));
  layers.forEach((layer) => {
    const catalog = alias[layer.scheme] || layer.scheme;
    if (landUseName(layer.name) && (alias[layer.scheme] || byRole.get(`${catalog}|${layer.status}`))) {
      layer.skipPlace = true;
    }
  });
}

function scaleOf(dirName) {
  const s = strip(dirName);
  if (/1[:\- ]25/.test(s) || /25[.,]000/.test(s)) return 25000;
  if (/1[:\- ]10/.test(s) || /10[.,]000/.test(s)) return 10000;
  if (/1[:\- ]2/.test(s) || /2[.,]000/.test(s)) return 2000;
  return null;
}

function statusOf(dirName) {
  const s = strip(dirName);
  if (/(^|[^a-z])hien trang/.test(s)) return 'hien-trang';
  if (/(^|[^a-z])(quy hoach|ranh gioi|so do|danh gia|chi gioi|moc gioi)/.test(s)) return 'quy-hoach';
  return null;
}

function schemeFor(mapid, scale) {
  const hits = SCHEMES.filter((s) => s.mapid === mapid && !s.skipLayers);
  if (hits.length === 1) return hits[0];
  return hits.find((s) => s.scale === scale) || null;
}

function geomTypeOf(shpType) {
  if (shpType === 1 || shpType === 11 || shpType === 21) return 'Point';
  if (shpType === 3 || shpType === 13 || shpType === 23) return 'LineString';
  if (shpType === 5 || shpType === 15 || shpType === 25) return 'Polygon';
  return 'Unknown';
}

function fieldsOf(file) {
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => {
    const i = line.indexOf('\t');
    return (i === -1 ? line : line.slice(i + 1)).trim();
  });
}

function round6(n) {
  return Math.round(n * 1e6) / 1e6;
}

function hueBbox(bbox) {
  const [minx, miny, maxx, maxy] = bbox;
  return minx >= 106 && maxx <= 110 && miny >= 15 && maxy <= 18;
}

function coordsInHue(geometry) {
  let ok = true;
  const walk = (c) => {
    if (!ok || !Array.isArray(c)) return;
    if (typeof c[0] === 'number') {
      if (c[0] < 106 || c[0] > 110 || c[1] < 15 || c[1] > 18) ok = false;
      return;
    }
    c.forEach(walk);
  };
  if (!geometry || !geometry.coordinates) return false;
  walk(geometry.coordinates);
  return ok;
}

function bboxFromFeatures(features) {
  let minx = Infinity; let miny = Infinity; let maxx = -Infinity; let maxy = -Infinity;
  const walk = (c) => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number') {
      minx = Math.min(minx, c[0]); maxx = Math.max(maxx, c[0]);
      miny = Math.min(miny, c[1]); maxy = Math.max(maxy, c[1]);
      return;
    }
    c.forEach(walk);
  };
  features.forEach((f) => walk(f.geometry && f.geometry.coordinates));
  return [minx, miny, maxx, maxy].map(round6);
}

// Điểm lệch (null island, đỉnh hỏng) không được kéo bbox cả lớp. Giữ đối tượng nằm trong Huế.
function cleanHueFile(geojsonPath) {
  const doc = JSON.parse(fs.readFileSync(geojsonPath, 'utf8'));
  const kept = [];
  let dropped = 0;
  (doc.features || []).forEach((f) => {
    if (f && coordsInHue(f.geometry)) kept.push(f);
    else dropped += 1;
  });
  if (!kept.length) return { dropped, kept: 0, file: geojsonPath, bbox: null };
  const out = path.join(os.tmpdir(), 'qh-hue-clean', `${crypto.createHash('sha1').update(geojsonPath).digest('hex')}.geojson`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features: kept }));
  return { dropped, kept: kept.length, file: out, bbox: bboxFromFeatures(kept) };
}

function layerStem(zipName) {
  return zipName.replace(/\.zip$/i, '');
}

function lopDirs(root) {
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^LOP-mapid\d+/i.test(d.name))
    .map((d) => path.join(root, d.name));
}

function mapidOf(dirName) {
  const m = String(dirName).match(/mapid(\d+)/i);
  return m ? Number(m[1]) : null;
}

function collect(roots) {
  const layers = [];
  const gaps = [];
  const unclassified = [];
  for (const root of roots) {
    for (const lop of lopDirs(root)) {
      const mapid = mapidOf(path.basename(lop));
      for (const dirName of fs.readdirSync(lop)) {
        const dir = path.join(lop, dirName);
        if (!fs.statSync(dir).isDirectory()) continue;
        const scale = scaleOf(dirName);
        const status = statusOf(dirName);
        const scheme = schemeFor(mapid, scale);
        if (!scheme || !status) continue;
        for (const row of verifyOut(dir)) {
          const name = layerStem(row.zip);
          const sector = classifySector(name);
          if (!row.walked || row.records !== row.geojson || row.code !== 9994) {
            throw new Error(`${dirName}/${row.zip}: shapefile không khớp GeoJSON (${row.records} / ${row.geojson})`);
          }
          if (!row.geojson) {
            gaps.push({
              scheme: scheme.slug, sector: sector || null, scale: scheme.scale, status, level: scheme.level,
              name, featureCount: 0, reason: 'Mọi dòng không có hình hợp lệ, đã bỏ'
            });
            continue;
          }
          let bbox = row.bbox.map(round6);
          let featureCount = row.geojson;
          let geojson = path.join(dir, `${name}.geojson`);
          if (!hueBbox(bbox)) {
            const cleaned = cleanHueFile(geojson);
            gaps.push({
              scheme: scheme.slug, sector: sector || null, scale: scheme.scale, status, level: scheme.level,
              name, featureCount: cleaned.dropped,
              reason: `Bỏ ${cleaned.dropped} đối tượng có tọa độ ngoài vùng Huế`
            });
            if (!cleaned.kept || !hueBbox(cleaned.bbox)) {
              continue;
            }
            geojson = cleaned.file;
            featureCount = cleaned.kept;
            bbox = cleaned.bbox;
          }
          if (!sector) {
            unclassified.push({ mapid, name, group: dirName });
            continue;
          }
          const dict = path.join(dir, `${name}-ten-truong.txt`);
          if (!fs.existsSync(dict)) throw new Error(`Thiếu từ điển trường: ${dict}`);
          layers.push({
            scheme: scheme.slug,
            level: scheme.level,
            sector,
            scale: scheme.scale,
            status,
            name,
            geomType: geomTypeOf(row.type),
            featureCount,
            fields: fieldsOf(dict),
            bbox,
            geojson,
            zip: path.join(dir, row.zip),
            dict,
            bytes: { geojson: fs.statSync(geojson).size, zip: fs.statSync(path.join(dir, row.zip)).size }
          });
        }
      }
    }
  }
  return { layers, gaps, unclassified };
}

function place(layers, repo, options) {
  const keepOthers = !!(options && options.keepOthers);
  const root = path.join(repo, 'data', 'chuyen-nganh');
  fs.mkdirSync(root, { recursive: true });
  if (!keepOthers) {
    for (const old of ['10000', '25000']) {
      const p = path.join(root, old);
      if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
    }
  }
  const slugs = new Set(layers.map((l) => l.scheme));
  slugs.forEach((slugName) => {
    const p = path.join(root, slugName);
    if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
  });
  const used = new Set();
  const heavy = [];
  for (const layer of layers) {
    if (layer.skipPlace) continue;
    const base = slug(layer.name);
    let stem = base;
    let n = 2;
    const folder = path.join(root, layer.scheme, layer.sector, layer.status);
    while (used.has(path.join(folder, stem))) {
      stem = `${base}-${n}`;
      n += 1;
    }
    used.add(path.join(folder, stem));
    fs.mkdirSync(folder, { recursive: true });
    const relDir = path.posix.join(layer.scheme, layer.sector, layer.status);
    const geoRel = path.posix.join('data/chuyen-nganh', relDir, `${stem}.geojson`);
    const zipRel = geoRel.replace(/\.geojson$/, '.zip');
    fs.copyFileSync(layer.dict, path.join(repo, geoRel.replace(/\.geojson$/, '-ten-truong.txt')));
    const uploads = [];
    if (layer.bytes.geojson > MB5) {
      uploads.push({ local: layer.geojson, object: `${GCS_PREFIX}/${relDir}/${stem}.geojson`, type: 'application/geojson' });
    } else {
      fs.copyFileSync(layer.geojson, path.join(repo, geoRel));
    }
    if (layer.bytes.zip > MB5) {
      uploads.push({ local: layer.zip, object: `${GCS_PREFIX}/${relDir}/${stem}.zip`, type: 'application/zip' });
    } else {
      fs.copyFileSync(layer.zip, path.join(repo, zipRel));
    }
    layer.file = uploads.some((u) => u.type === 'application/geojson')
      ? GCS_PUBLIC + uploads.find((u) => u.type === 'application/geojson').object
      : geoRel;
    layer.heavy = uploads.length > 0;
    if (layer.heavy) heavy.push({ file: layer.file, geojson: layer.bytes.geojson, zip: layer.bytes.zip, uploads });
  }
  return heavy;
}

function emptyCells(layers, options) {
  const out = [];
  const onlyFresh = !!(options && options.onlyFresh);
  const present = options && options.present;
  SCHEMES.filter((s) => !s.skipLayers && (!onlyFresh || s.fresh) && (!present || present.has(s.slug))).forEach((scheme) => {
    SECTORS.forEach(([sector]) => {
      ['hien-trang', 'quy-hoach'].forEach((status) => {
        const hit = layers.some((l) => l.scheme === scheme.slug && l.sector === sector && l.status === status);
        if (!hit) {
          out.push({
            scheme: scheme.slug, sector, scale: scheme.scale, status, level: scheme.level,
            name: '', featureCount: 0, reason: 'Không có lớp'
          });
        }
      });
    });
  });
  return out;
}

function missing21817() {
  return MISSING_21817.map((g) => {
    const scheme = SCHEMES.find((s) => s.mapid === 21817 && s.scale === g.scale);
    return {
      scheme: scheme.slug, sector: g.sector, scale: g.scale, status: g.status, level: 'QHC',
      name: g.name, featureCount: null, reason: 'Nhóm có trên cây mapid 21817, lô này chưa tải'
    };
  });
}

function manifestOf(layers, gaps) {
  const items = layers.map((layer) => ({
    sector: layer.sector,
    scale: layer.scale,
    status: layer.status,
    scheme: layer.scheme,
    level: layer.level,
    name: layer.name,
    geomType: layer.geomType,
    featureCount: layer.featureCount,
    fields: layer.fields,
    file: layer.file,
    bbox: layer.bbox
  }));
  EXTERNAL_LAYERS.forEach((layer) => {
    if (!items.some((row) => row.file === layer.file)) items.push({ ...layer });
  });
  items.sort((a, b) => (
    SCHEMES.findIndex((s) => s.slug === a.scheme) - SCHEMES.findIndex((s) => s.slug === b.scheme)
    || SECTORS.findIndex((s) => s[0] === a.sector) - SECTORS.findIndex((s) => s[0] === b.sector)
    || String(a.status).localeCompare(String(b.status))
    || a.name.localeCompare(b.name, 'vi')
  ));
  return {
    source: 'https://gissonganh.hue.gov.vn/geditor.aspx',
    crs: 'EPSG:4326',
    sectors: SECTOR_LABEL,
    relations: relationsOf(),
    layers: items,
    gaps
  };
}

function relationsOf() {
  const rel = [{ scheme: KCN, overrides: [PHONG_DIEN], overrideArea: 'ranh KCN' }];
  SCHEMES.forEach((s) => {
    if (!s.overrides || !s.overrides.length || s.slug === KCN) return;
    rel.push({ scheme: s.slug, overrides: s.overrides, overrideArea: s.overrideArea || 'ranh QHCT' });
  });
  return rel;
}

function schemesDoc() {
  return {
    priority: 'Số lớn hơn được ưu tiên trong overrideArea. Không cắt hình.',
    schemes: SCHEMES.map((s) => ({
      slug: s.slug,
      name: s.name,
      level: s.level,
      mapid: s.mapid,
      parent: s.parent,
      overrides: s.overrides,
      priority: s.priority,
      ...(s.catalogScheme ? { catalogScheme: s.catalogScheme } : {}),
      ...(s.scale != null ? { scale: s.scale } : {}),
      ...(s.sourceScale != null ? { sourceScale: s.sourceScale } : {}),
      ...(s.homeLevel ? { homeLevel: s.homeLevel } : {}),
      ...(s.overrideArea ? { overrideArea: s.overrideArea } : {}),
      ...(s.area ? { area: s.area } : {}),
      ...(s.boundaryFile ? { boundaryFile: s.boundaryFile } : {}),
      ...(s.decision ? { decision: s.decision, decisionDate: s.decisionDate } : {}),
      ...(s.taskDecision ? { taskDecision: s.taskDecision, taskDecisionDate: s.taskDecisionDate } : {}),
      ...(s.authority ? { authority: s.authority } : {})
    }))
  };
}

function statusLabel(status) {
  return status === 'hien-trang' ? 'Hiện trạng' : 'Quy hoạch';
}

function docOf(manifest, heavy) {
  const lines = [];
  const nameOf = Object.fromEntries(SCHEMES.map((s) => [s.slug, s.name]));
  SCHEMES.forEach((s) => { if (s.catalogScheme) nameOf[s.catalogScheme] = s.name; });
  nameOf['qhc-hue-2045'] = 'QHC đô thị Huế 2045';
  nameOf['qhc-trung-tam'] = 'QHC đô thị TTHuế 2045 (Trung tâm)';
  lines.push('# Hạ tầng chuyên ngành');
  lines.push('');
  lines.push('Bộ dữ liệu hạ tầng chuyên ngành, gắn trục C (Hạ tầng kỹ thuật). Mô hình sáu trục: [docs/bon-truc.md](bon-truc.md). CRS **EPSG:4326**.');
  lines.push('');
  lines.push('Đường dẫn: `data/chuyen-nganh/<scheme>/<sector>/<hien-trang|quy-hoach>/` (GeoJSON đủ thuộc tính, zip shapefile UTF-8, `-ten-truong.txt`). Manifest: `public/data/chuyen-nganh/index.json`. Quan hệ đồ án: `public/data/chuyen-nganh/schemes.json`.');
  lines.push('');
  lines.push('## Đồ án');
  lines.push('');
  lines.push('| Slug | Tên | Cấp | mapid | Ưu tiên |');
  lines.push('|---|---|---|---:|---:|');
  SCHEMES.forEach((s) => {
    lines.push(`| ${s.slug} | ${s.name} | ${s.level} | ${s.mapid == null ? '—' : s.mapid} | ${s.priority} |`);
  });
  lines.push('');
  lines.push('QHC Khu công nghiệp Phong Điền nằm trong QHC đô thị Phong Điền. Trong ranh KCN, KCN ghi đè Phong Điền (`overrides`, `overrideArea: ranh KCN`, priority 2 > 1). Không cắt dữ liệu.');
  lines.push('');
  lines.push('Phạm vi Hành chính gắn trên đồ án (`area` trong `schemes.json`), không suy xã nằm trong đô thị. Phú Lộc: `xa:phu-loc`. Thượng Long: `xa:long-quang`. Khe Tre: `dothi:khe-tre` (`catalogScheme` `qhc-khe-tre`). Vinh Hưng: `xa:vinh-loc`. KCN Phong Điền: `dothi:phong-dien` (không gộp vào đồ án Phong Điền). Chân Mây – Lăng Cô: `dothi:chan-may` (`catalogScheme` `qhc-chan-may`). Hai đồ án mapid 21817 giữ phạm vi theo tỷ lệ (1/25.000 toàn thành phố, 1/10.000 đô thị trung tâm). Tab Hạ tầng nhóm lớp theo từng đồ án trong ngành; đồ án địa phương (Phú Lộc, Khe Tre, Vinh Hưng, KCN, Chân Mây) hiện ở cả hai tab QHC, rồi bị lọc theo phạm vi đang chọn. Bốn QHC xã (Thượng Long, Hương Hữu, Hương Lộc, Thượng Nhật) có `homeLevel: QHC10`: đồ án gốc ở Quy hoạch → QHC 1/10.000, trích ngành chỉ ở tab QHC 1/10.000.');
  lines.push('');
  lines.push('QHCT 1/500 nằm trong QHPK hoặc QHC cha khi xác định được (`parent`, `overrides`, `overrideArea: ranh QHCT`, priority 3). Trong ranh QHCT, QHCT được ưu tiên hơn đồ án cha. Không cắt hình cha.');
  lines.push('');
  lines.push('Lô đất hạ tầng (ghép danh sách hạ tầng trên Sheet): luôn ghi lô QHCT và ghép với dòng Sheet — sát ranh thửa thật hơn. Lô QHPK đã ghép trước đó chỉ gỡ ghép (đổi mã INFRA thành DXF, giữ polygon), không xóa và không từ chối lô QHCT. Mỗi lần gỡ ghi `docs/qhct-unpair.json` (mã lô QHPK, đồ án, mã lô QHCT, mã dòng hạ tầng). Chỉ mục ghép nằm ở khóa `pairings` của `public/data/su-dung-dat-index.json` (cùng file với chỉ mục lớp sử dụng đất, không ghi đè `layers`).');
  lines.push('');
  lines.push('Metadata bản đồ gServer không có số quyết định. Số dưới đây lấy từ thuộc tính lớp ranh (ngày dạng M/D/YYYY của shapefile, đã đổi sang ISO). QHC TT Phú Lộc: nhiệm vụ 3134/QĐ-UBND ngày 2019-12-16, phê duyệt 1101/QĐ-UBND ngày 2020-04-17 (UBND tỉnh; 1/5 vùng ranh có giá trị). QHC Khe Tre: nhiệm vụ 1022/QĐ-UBND ngày 2016-05-16, phê duyệt 688/QĐ-UBND ngày 2020-03-13. QHC Đô thị mới Vinh Hưng: phê duyệt 193/QĐ-UBND ngày 2025-01-21 (UBND thành phố Huế). QHC Khu công nghiệp Phong Điền: trường có trên lớp ranh nhưng để trống. QHC xã Thượng Long (mapid 20797): tờ gisHue ghi tỷ lệ 1/25.000, đồ án gốc đăng ký QHC 1/10.000 (`sourceScale` 25000, `scale` 10000, `homeLevel` QHC10); cơ quan UBND huyện Nam Đông, tỉnh Thừa Thiên Huế; số quyết định trên lớp ranh để trống. Hương Hữu (20800), Hương Lộc (20799), Thượng Nhật (20805) cùng cách gắn. Không có Thượng Quảng trong repo. Hai đồ án mapid 21817: lô này chưa có lớp ranh quy hoạch.');
  lines.push('');
  lines.push('## Catalog');
  lines.push('');
  lines.push('| Đồ án | Ngành | Trạng thái | Lớp | Kiểu | Số đối tượng |');
  lines.push('|---|---|---|---|---|---:|');
  manifest.layers.forEach((layer) => {
    lines.push(`| ${nameOf[layer.scheme]} | ${SECTOR_LABEL[layer.sector]} | ${statusLabel(layer.status)} | ${layer.name} | ${layer.geomType} | ${layer.featureCount} |`);
  });
  lines.push('');
  lines.push('## Khoảng trống');
  lines.push('');
  lines.push('- Bó vỉa QHC trung tâm 1/10.000: lần tải trước bỏ 8 dòng không có hình.');
  lines.push('- Bó vỉa QHC Khu công nghiệp Phong Điền: 668 dòng, 2 dòng không có hình, catalog giữ 666.');
  lines.push('- Hiện trạng công trình thủy lợi dạng đường, QHC 1/25.000: 28 dòng trên gServer, tất cả thiếu hình.');
  lines.push('- Chức năng sử dụng đất QHC xã Thượng Long: 1056 dòng trên gServer, 26 dòng không có hình hợp lệ, catalog giữ 1027 sau khi cắt ranh (bỏ 3, cắt 2). Hiện trạng sử dụng đất: 798 dòng, bỏ 5 lô ngoài ranh, catalog giữ 793.');
  const shown = manifest.gaps.filter((g) => g.reason !== 'Không có lớp' || g.name);
  const empty = manifest.gaps.filter((g) => g.reason === 'Không có lớp');
  shown.forEach((g) => {
    lines.push(`- ${nameOf[g.scheme] || g.scheme}, ${SECTOR_LABEL[g.sector] || g.sector || 'chưa xếp'}, ${statusLabel(g.status)}: ${g.name || '—'} — ${g.reason}.`);
  });
  if (empty.length) {
    lines.push('');
    lines.push('Ô không có lớp (ngành × hiện trạng/quy hoạch):');
    lines.push('');
    empty.forEach((g) => {
      lines.push(`- ${nameOf[g.scheme]} — ${SECTOR_LABEL[g.sector]} — ${statusLabel(g.status)}`);
    });
  }
  lines.push('');
  lines.push('## Hiện trạng tạm thời');
  lines.push('');
  lines.push('Ba file `public/data/hien-trang-tam/giao-thong.geojson`, `cap-dien.geojson`, `cap-nuoc.geojson` là lớp hiện trạng toàn thành phố, tạm thời. Nhãn trên tab Hạ tầng: «Hiện trạng (tạm thời, tổng hợp từ các đồ án)». Mỗi đối tượng giữ thuộc tính gốc và thêm `nguon_do_an`, `nguon_ten`, `nguon_mapid`, `nguon_nam`, `nguon_ty_le`, `nguon_lop`, `tam_thoi: true`. Sinh lại bằng `node scripts/build-hien-trang-tam.mjs`. Thay bằng dữ liệu chính thức: ghi đè đúng ba file đó.');
  lines.push('');
  lines.push('Quy tắc chồng lấn: ưu tiên đồ án chi tiết hơn (mẫu số nhỏ hơn; đồ án không ghi tỷ lệ xếp như 1/5.000, không ghi 5000 vào `nguon_ty_le`). Cùng tỷ lệ thì năm phê duyệt mới hơn, rồi `priority`, rồi slug. Điểm trùng trong 100 m cùng nhóm. Đường trùng khi ít nhất 60% điểm mẫu nằm trong 60 m đường đã giữ, cùng nhóm (đường bộ, đường sắt, đường thủy, mặt cắt, năng lượng không xóa lẫn nhau). Cùng một đồ án không tự loại. Vùng không khử trùng. Trong ranh KCN thì bỏ đối tượng của đồ án bị ghi đè, kể cả khi không trùng hình. Không đục cả lớp thô trong khung đồ án chi tiết.');
  lines.push('');
  lines.push('QHC Chân Mây – Lăng Cô (mapid 23935) chỉ có quy hoạch giao thông, file bản vẽ trên GCS `projects/qhc-chan-may-lang-co-a44cfad0/qh-giao-thong.json` (773 đối tượng), không đưa vào lớp tạm. Các ngành khác của đồ án này chưa có. Số liệu phủ: `public/data/hien-trang-tam/coverage.json`.');
  lines.push('');
  lines.push('## Lưu trữ');
  lines.push('');
  if (!heavy.length) {
    lines.push('Từng file GeoJSON và zip đều dưới 5 MB, nằm trong git. Không đẩy file lớp lên GCS, không dựng pmtiles. Đồ án chưa có trong `projects/index.json` được thêm dạng mục danh mục (không có ranh lô).');
    lines.push('Nơi lưu trữ: QHC → dữ liệu tĩnh (repo/Worker), tối đa ~40 đồ án; QHPK (~100) và QHCT (~400) → bucket GCS, không nhét geom đầy đủ vào `public/`.');
    lines.push('Rút gọn hình học (`turf.simplify`, script `build-qhc-*.mjs`): chỉ QHC ~1/10.000 trở lên thô hơn. QHPK 1/2.000 và QHCT 1/500 không simplify hàng loạt — giữ geom đầy đủ trên bucket. Cắt lô ranh (`SCHEME_EDGE_M` 5 m) không tính là simplify.');
  } else {
    lines.push('File trên 5 MB nằm trên GCS `hue-infra-data-us/chuyen-nganh/v1/`, `Cache-Control: public, max-age=31536000, immutable`. Không dựng pmtiles (chưa có tippecanoe; lớp lớn là polygon sử dụng đất).');
    heavy.forEach((h) => lines.push(`- ${h.file} (geojson ${h.geojson}, zip ${h.zip})`));
  }
  lines.push('');
  lines.push('Worker chỉ phục vụ `public/`. `scripts/stage-chuyen-nganh.mjs` symlink từng thư mục đồ án từ `data/chuyen-nganh/` sang `public/data/chuyen-nganh/` (không nhân bản trong git) và bung thành bản sao lúc deploy.');
  lines.push('');
  return lines.join('\n');
}

function writeOutputs(repo, layers, gaps, heavy, options) {
  const append = !!(options && options.append);
  const land = loadLandIndex(repo);
  let manifest = manifestOf(layers, gaps);
  if (append) {
    const outJson = path.join(repo, 'public', 'data', 'chuyen-nganh', 'index.json');
    const prev = fs.existsSync(outJson) ? JSON.parse(fs.readFileSync(outJson, 'utf8')) : { layers: [], gaps: [] };
    const fresh = new Set(layers.map((l) => l.scheme));
    const seen = new Set();
    const keptLayers = (prev.layers || []).filter((l) => {
      if (fresh.has(l.scheme)) return false;
      if (l.file && seen.has(l.file)) return false;
      if (l.file) seen.add(l.file);
      return true;
    });
    const keptGaps = (prev.gaps || []).filter((g) => !fresh.has(g.scheme));
    const added = manifest.layers.filter((l) => !(l.file && seen.has(l.file)));
    const freshDoc = retargetManifest({ ...manifest, layers: added, gaps }, land);
    const freshLayers = freshDoc.layers.filter((l) => !(l.file && seen.has(l.file)));
    // --schemes đánh fresh mọi QHCT đã có; chạy lại --append không được nhân ô trống.
    const gapSeen = new Set();
    const gapsOut = [];
    keptGaps.concat(freshDoc.gaps).forEach((g) => {
      const key = `${g.scheme}|${g.sector}|${g.status}|${g.name}|${g.reason}`;
      if (gapSeen.has(key)) return;
      gapSeen.add(key);
      gapsOut.push(g);
    });
    manifest = { ...freshDoc, layers: keptLayers.concat(freshLayers), gaps: gapsOut };
  } else {
    manifest = retargetManifest(manifest, land);
  }
  const outJson = path.join(repo, 'public', 'data', 'chuyen-nganh', 'index.json');
  fs.mkdirSync(path.dirname(outJson), { recursive: true });
  fs.writeFileSync(outJson, JSON.stringify(manifest, null, 2) + '\n');
  fs.writeFileSync(path.join(repo, 'public', 'data', 'chuyen-nganh', 'schemes.json'), JSON.stringify(schemesDoc(), null, 2) + '\n');
  fs.mkdirSync(path.join(repo, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'docs', 'chuyen-nganh.md'), docOf(manifest, heavy));
  return manifest;
}

function loadSchemes(file) {
  const extra = JSON.parse(fs.readFileSync(file, 'utf8'));
  const list = Array.isArray(extra) ? extra : extra.schemes;
  if (!Array.isArray(list)) throw new Error('File scheme không phải mảng');
  list.forEach((s) => {
    if (!s || !s.slug || s.mapid == null) throw new Error('scheme thiếu slug hoặc mapid');
    if (SCHEMES.some((x) => x.slug === s.slug)) return;
    SCHEMES.push({
      priority: 3,
      overrides: [],
      parent: null,
      gcs: 'lots',
      level: 'QHCT',
      fresh: true,
      ...s,
      fresh: s.fresh !== false
    });
  });
}

async function uploadHeavy(heavy) {
  const gcs = require('../services/gcsWrite');
  for (const item of heavy) {
    for (const up of item.uploads || []) {
      const body = fs.readFileSync(up.local);
      await gcs.putObject(up.object, body, up.type);
      console.log(JSON.stringify({ uploaded: up.object, bytes: body.length }));
    }
  }
}

function loadGeeKey(repo) {
  if (process.env.GEE_PRIVATE_KEY) return;
  const file = path.join(repo, '.env.local');
  const text = fs.readFileSync(file, 'utf8');
  const line = text.split(/\r?\n/).find((l) => l.startsWith('GEE_PRIVATE_KEY='));
  if (!line) throw new Error('Thiếu GEE_PRIVATE_KEY');
  let v = line.slice('GEE_PRIVATE_KEY='.length).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1).replace(/\\"/g, '"');
  }
  process.env.GEE_PRIVATE_KEY = v;
}

async function addMissingSchemes(repo) {
  loadGeeKey(repo);
  const gcs = require('../services/gcsWrite');
  const { splitProjectName } = require('../services/projectStore');
  const cur = await gcs.readJson('projects/index.json');
  if (!cur || !cur.data || !Array.isArray(cur.data.projects)) throw new Error('Không đọc được projects/index.json');
  const projects = cur.data.projects;
  const have = new Set(projects.map((p) => p && (p.slug || p.tenQH)));
  const added = [];
  for (const scheme of SCHEMES.filter((s) => s.gcs === 'add')) {
    if (have.has(scheme.slug) || projects.some((p) => p && p.tenQH === scheme.name)) continue;
    const pair = await splitProjectName(scheme.name);
    projects.push({
      tenQH: scheme.name,
      slug: scheme.slug,
      tenDayDu: pair.tenDayDu,
      tenRutGon: pair.tenRutGon,
      dir: false,
      file: scheme.name,
      wards: [],
      infra: 0,
      lands: 0,
      time: '',
      boundary: null,
      boundarySource: '',
      bbox: null,
      landArea: {},
      legacy: false,
      sheetOnly: true,
      saved: 0
    });
    added.push(scheme.slug);
  }
  if (!added.length) {
    console.log(JSON.stringify({ gcs: 'none' }));
    return;
  }
  const next = { ...cur.data, v: 1, saved: Date.now(), projects };
  await gcs.putJson('projects/index.json', JSON.stringify(next), cur.generation);
  try {
    await gcs.patchCacheControl('projects/index.json', 'public, max-age=3600');
  } catch (err) {
    console.warn('Cache-Control projects/index.json giữ bucket default public, max-age=3600:', err.message);
  }
  console.log(JSON.stringify({ gcs: 'added', added }));
}

function rootsOf(argv) {
  const roots = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--schemes') { i += 1; continue; }
    if (a.startsWith('--')) continue;
    roots.push(a);
  }
  return roots;
}

async function main() {
  const repo = path.resolve(path.join(__dirname, '..'));
  const args = process.argv.slice(2);
  const schemeIdx = args.indexOf('--schemes');
  if (schemeIdx >= 0) loadSchemes(path.resolve(args[schemeIdx + 1]));
  const append = args.includes('--append');
  if (args.includes('--gcs')) {
    await addMissingSchemes(repo);
    if (args.length === 1) return;
  }
  const roots = rootsOf(args);
  if (!roots.length) {
    console.error('Thiếu thư mục chứa LOP-mapid');
    process.exit(1);
  }
  const { layers, gaps, unclassified } = collect(roots);
  if (unclassified.length) {
    console.error(JSON.stringify({ unclassified }));
    process.exit(1);
  }
  markLandSkip(layers, loadLandIndex(repo));
  const heavy = place(layers, repo, { keepOthers: append });
  const collected = new Set(layers.map((l) => l.scheme));
  const allGaps = gaps.concat(emptyCells(layers, { onlyFresh: append, present: append ? collected : null }), append ? [] : missing21817());
  writeOutputs(repo, layers, allGaps, heavy, { append });
  if (args.includes('--upload') && heavy.length) {
    loadGeeKey(repo);
    await uploadHeavy(heavy);
  }
  const by = {};
  layers.forEach((l) => {
    const k = `${l.scheme}|${l.sector}|${l.status}`;
    by[k] = by[k] || { n: 0, features: 0 };
    by[k].n += 1;
    by[k].features += l.featureCount;
  });
  console.log(JSON.stringify({
    layers: layers.length,
    features: layers.reduce((s, l) => s + l.featureCount, 0),
    gaps: gaps.map((g) => g.name),
    heavy,
    cells: by
  }));
}

module.exports = {
  classifySector, scaleOf, statusOf, slug, words, landUseName, retargetManifest, SECTORS, RULES, SCHEMES,
  uploadHeavy, loadGeeKey
};

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
