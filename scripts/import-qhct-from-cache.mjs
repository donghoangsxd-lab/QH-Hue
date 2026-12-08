// Nhập QHCT 1/500 từ .cache/gishue/<mapid>/ — không tải lại gisHue.
// QH: ưu tiên chức năng sử dụng đất (không trộn HT vào tile QH). HT SDĐ → nhóm Bản đồ hiện trạng (hien-trang).
// Catalog local: chỉ GHI MỚI đồ án chưa có lớp trong index.json; đồ án đã có thì giữ nguyên layers/gaps/file
// (không filter(scheme) rồi thay 2–3 lớp SDD — tránh mất giao thông/cấp nước/…). GCS projects/ vẫn upsert được.
//   node scripts/import-qhct-from-cache.mjs --mapid 20600 [--mapid …] [--cache-dir <path>] [--dry-run] [--no-gcs]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as turf from '@turf/turf';

const require = createRequire(import.meta.url);
const { parseWkt, detectCrs, writeLayer } = require('./gserver-to-shp.js');
const { classifySector, slug, landUseName, SECTORS, loadGeeKey } = require('./build-chuyen-nganh.js');
const { projectSlug, splitProjectName } = require('../services/projectStore');

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MB5 = 5 * 1024 * 1024;
globalThis.turf = turf;

const { vn2000ToWgs84 } = await import('../public/js/cadImport.js');
const { clipSchemeLots, schemeBoundaryOf, SCHEME_EDGE_M } = await import('../public/js/schemeLotClip.js');
const { outerOutline } = await import('../public/js/schemeOutlineSanitize.js');
const { CANBO_UNITS } = await import('../public/js/canBoUnits.js');
const { buildProjectEntry, upsertProjectsCatalog } = await import('./upsert-project-catalog.mjs');

/** Tên dự phòng khi ranh thiếu tendoan (khớp bbox / tên đã có trên GCS nếu có). */
const NAME_FALLBACK = {
  20638: 'QHCT Khai triển khu vực Quảng trường trung tâm - Quảng trường biển và khu vực bến thuyền',
  20645: 'QHCT Khu đô thị mới An Cựu',
  20701: 'QHCT Khu du lịch sinh thái Bãi Chuối',
  20720: 'QHCT Khu dân cư – dịch vụ Khu công nghiệp Phong Điền',
  20723: 'QHCT Khu đô thị thị trấn Phong Điền',
  22891: 'QHCT Điều chỉnh cục bộ khu văn hóa thể thao huyện Phong Điền',
  22893: 'QHCT Điều chỉnh cục bộ khu nhà ở xã hội xã Phong Hiền'
};

/** Slug đã có trên GCS/repo — cập nhật, không nhân đôi. */
const SLUG_BY_MAPID = {
  20638: 'qhpk-khai-trien-khu-vuc-quang-truong-trung-tam-quang-truong-424d2f3f',
  20645: 'qhct-khu-do-thi-moi-an-cuu-ed8ebfb2',
  20701: 'qhct-khu-du-lich-sinh-thai-bai-chuoi-8eac5e9e'
};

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

function parseArgs(argv) {
  const mapids = [];
  let dry = false;
  let noGcs = false;
  let cacheDir = path.join(repo, '.cache', 'gishue');
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') dry = true;
    else if (a === '--no-gcs') noGcs = true;
    else if (a === '--cache-dir') cacheDir = path.resolve(argv[++i]);
    else if (a === '--mapid') {
      const n = Number(argv[++i]);
      if (!n) throw new Error('--mapid cần số');
      mapids.push(n);
    } else throw new Error(`Không hiểu ${a}`);
  }
  return { mapids, dry, noGcs, cacheDir };
}

function isoDate(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return '';
}

function scaleFrom(text) {
  const compact = String(text || '').replace(/\s/g, '');
  const m = compact.match(/1[/:](\d{1,3}(?:\.\d{3})+|\d{3,6})/i);
  if (!m) return null;
  const n = Number(m[1].replace(/\./g, ''));
  if (!Number.isFinite(n) || n < 500 || n > 100000) return null;
  return n;
}

function placePhrase(tendoan) {
  let s = String(tendoan || '').replace(/\s+/g, ' ').trim();
  s = s.replace(/\([^)]*tỷ lệ[^)]*\)/gi, ' ');
  s = s.replace(/,?\s*tỷ lệ\s*1\s*\/\s*[\d.]+/gi, ' ');
  s = s.replace(/[\s,–\-]+(?:đến năm|tầm nhìn|định hướng)(?=\s|,|$).*/i, '');
  s = s.split(/,\s*(?:huyện|quận|thành phố|thị xã|tỉnh)(?=\s|,|$)/i)[0];
  s = s.replace(/^(?:bản đồ\s+)/i, '');
  s = s.replace(/^(?:điều chỉnh(?:\s+(?:tổng thể|cục bộ))?[\s,–\-]*)/i, '');
  s = s.replace(/^(?:quy hoạch|qh)\s+(?:chung|phân khu|chi tiết|tổng mặt bằng)(?:\s+xây dựng)?[\s,–\-]*/i, '');
  s = s.replace(/^(?:xây dựng\s+)/i, '');
  s = s.replace(/^[,–\-\s]+|[,–\-\s]+$/g, '').trim();
  if (!s) return '';
  return s.charAt(0).toLocaleUpperCase('vi') + s.slice(1);
}

function attr(row, key) {
  if (!row) return '';
  const hit = Object.keys(row).find((k) => k.toLowerCase() === key);
  return hit ? String(row[hit] ?? '').trim() : '';
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writePretty(file, data) {
  const prev = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const nl = prev.includes('\r\n') ? '\r\n' : '\n';
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2).replace(/\n/g, nl)}${nl}`);
}

function round6(n) {
  return Math.round(n * 1e6) / 1e6;
}

function isHtBang(name) {
  return /hien[\s_-]*trang/.test(strip(name));
}

function isSddQhBang(name) {
  const t = strip(name);
  if (isHtBang(t)) return false;
  if (/diem[\s_-]*chuc[\s_-]*nang|phan[\s_-]*khu[\s_-]*chuc[\s_-]*nang/.test(t)) return false;
  return /chuc[\s_-]*nang[\s_-]*su[\s_-]*dung[\s_-]*dat|co[\s_-]*cau[\s_-]*phan[\s_-]*lo/.test(t);
}

function isRanhABang(name) {
  const t = strip(name);
  return /ranh[\s_-]*gioi[\s_-]*quy[\s_-]*hoach[\s_-]*a/.test(t) && !/ranh[\s_-]*gioi[\s_-]*quy[\s_-]*hoach[\s_-]*l/.test(t);
}

function isRanhLBang(name) {
  return /ranh[\s_-]*gioi[\s_-]*quy[\s_-]*hoach[\s_-]*l/.test(strip(name));
}

/** Ranh polygon không hậu tố A/L (vd. qh_bs1_ranhgioiquyhoach.json). */
function isRanhPlainBang(name) {
  const t = strip(name);
  if (!/ranh[\s_-]*gioi[\s_-]*quy[\s_-]*hoach/.test(t)) return false;
  if (isRanhABang(t) || isRanhLBang(t)) return false;
  if (/dinh[\s_-]*vi/.test(t)) return false;
  return true;
}

function pickRanhFile(files, dir) {
  const ranked = [
    ...files.filter(isRanhABang),
    ...files.filter(isRanhPlainBang),
    ...files.filter(isRanhLBang)
  ];
  const withRows = ranked.find((f) => {
    try {
      const doc = readJson(path.join(dir, f));
      return Array.isArray(doc.rows) && doc.rows.length > 0;
    } catch {
      return false;
    }
  });
  return withRows || ranked[0] || null;
}

function isCocauBang(name) {
  return /co[\s_-]*cau[\s_-]*phan[\s_-]*lo/.test(strip(name));
}

function pickSddFile(files) {
  const qh = files.filter(isSddQhBang);
  if (!qh.length) return null;
  const cocau = qh.filter(isCocauBang);
  const chuc = qh.filter((f) => !isCocauBang(f) && /chuc[\s_-]*nang[\s_-]*su[\s_-]*dung[\s_-]*dat/.test(strip(f)));
  // Ưu tiên chức năng SĐĐ (tô màu / chú giải). Cơ cấu phân lô chỉ khi không có chức năng
  // (vd. NOXH 20727: cocau 4k lô mã OXH → một ô tile z14, tô gần như trống).
  if (chuc.length) return chuc[0];
  return cocau[0] || qh[0];
}

function walkParsed(parsed, fn) {
  if (!parsed) return;
  if (parsed.type === 'POINT') fn(parsed.xy);
  else if (parsed.type === 'MULTIPOINT') parsed.points.forEach(fn);
  else if (parsed.parts) parsed.parts.forEach((part) => part.forEach(fn));
  else if (parsed.polygons) parsed.polygons.forEach((rings) => rings.forEach((ring) => ring.forEach(fn)));
  else if (parsed.members) parsed.members.forEach((member) => walkParsed(member, fn));
}

function mapParsed(parsed, fn) {
  if (!parsed) return null;
  const xy = (p) => fn(p);
  if (parsed.type === 'POINT') return { ...parsed, xy: xy(parsed.xy) };
  if (parsed.type === 'MULTIPOINT') return { ...parsed, points: parsed.points.map(xy) };
  if (parsed.parts) return { ...parsed, parts: parsed.parts.map((part) => part.map(xy)) };
  if (parsed.polygons) {
    return { ...parsed, polygons: parsed.polygons.map((rings) => rings.map((ring) => ring.map(xy))) };
  }
  if (parsed.members) return { ...parsed, members: parsed.members.map((member) => mapParsed(member, fn)) };
  return parsed;
}

function boxOf(parsed) {
  const box = { minx: Infinity, miny: Infinity, maxx: -Infinity, maxy: -Infinity };
  walkParsed(parsed, (p) => {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return;
    if (p[0] < box.minx) box.minx = p[0];
    if (p[1] < box.miny) box.miny = p[1];
    if (p[0] > box.maxx) box.maxx = p[0];
    if (p[1] > box.maxy) box.maxy = p[1];
  });
  return Number.isFinite(box.minx) ? box : null;
}

function toGeometry(parsed) {
  if (!parsed) return null;
  if (parsed.type === 'POINT') return { type: 'Point', coordinates: parsed.xy };
  if (parsed.type === 'MULTIPOINT') return { type: 'MultiPoint', coordinates: parsed.points };
  if (parsed.type === 'LINESTRING') return { type: 'LineString', coordinates: parsed.parts[0] || [] };
  if (parsed.type === 'MULTILINESTRING') return { type: 'MultiLineString', coordinates: parsed.parts };
  if (parsed.type === 'POLYGON') return { type: 'Polygon', coordinates: parsed.polygons[0] || [] };
  if (parsed.type === 'MULTIPOLYGON') return { type: 'MultiPolygon', coordinates: parsed.polygons };
  return null;
}

function featuresFrom(rows) {
  const features = [];
  let invalid = 0;
  let projected = false;
  let swapped = false;
  let crs = 'WGS84';
  rows.forEach((row) => {
    const raw = row.geom || row.s_geo;
    if (!raw) {
      invalid += 1;
      return;
    }
    let parsed;
    try {
      parsed = parseWkt(String(raw));
    } catch {
      invalid += 1;
      return;
    }
    if (!parsed) {
      invalid += 1;
      return;
    }
    const box = boxOf(parsed);
    if (!box) {
      invalid += 1;
      return;
    }
    const detected = detectCrs(box);
    if (detected === 'VN2000') {
      projected = true;
      crs = 'WGS84';
      parsed = mapParsed(parsed, (p) => {
        const [lon, lat] = vn2000ToWgs84(p[0], p[1]);
        return [round6(lon), round6(lat)];
      });
    } else if (detected === 'WGS84_SWAP') {
      swapped = true;
      parsed = mapParsed(parsed, (p) => [round6(p[1]), round6(p[0])]);
    } else {
      parsed = mapParsed(parsed, (p) => [round6(p[0]), round6(p[1])]);
    }
    const geometry = toGeometry(parsed);
    if (!geometry || !/(Polygon|LineString)/.test(geometry.type)) {
      invalid += 1;
      return;
    }
    const props = { ...row };
    delete props.geom;
    delete props.s_geo;
    delete props.resultnumber;
    features.push({ type: 'Feature', properties: props, geometry });
  });
  return { features, invalid, projected, swapped, crs };
}

function lotLayer(props, fallback) {
  const numeric = /^\d+(\.\d+)?$/;
  const candidates = [
    attr(props, 'chucnangsudungdat'),
    attr(props, 'chucnangsu'),
    attr(props, 'tendoituong'),
    attr(props, 'ghichu'),
    fallback
  ];
  for (const raw of candidates) {
    const text = String(raw || '').trim();
    if (!text || numeric.test(text)) continue;
    return text.slice(0, 120);
  }
  return 'Khác';
}

function featureArea(f) {
  try {
    return turf.area(f);
  } catch {
    return 0;
  }
}

function parcelsFromFeatures(features, phase) {
  const parcels = [];
  let n = 0;
  features.forEach((f) => {
    const area = featureArea(f);
    if (!(area > 0)) return;
    n += 1;
    const layer = lotLayer(f.properties, phase === 'HT' ? 'Đất hiện trạng' : 'Đất quy hoạch');
    const code = attr(f.properties, 'kyhieulodat') || attr(f.properties, 'kyhieukhuquyhoach');
    const dens = Number(attr(f.properties, 'matdoxaydung'));
    const floors = Number(attr(f.properties, 'tangcao'));
    const far = Number(attr(f.properties, 'hesosudungdat'));
    // Tên hiển thị / màu: ưu tiên chức năng SĐĐ (layer), ký hiệu lô chỉ lưu lotCode.
    const parcel = {
      kind: 'DXF',
      id: `DXF-${n < 1000 ? String(n).padStart(3, '0') : String(n)}`,
      phase,
      layer,
      name: layer,
      lotCode: code || '',
      area: Math.round(area * 10) / 10,
      geometry: f.geometry
    };
    if (Number.isFinite(dens) && dens > 0) parcel.density = dens;
    if (Number.isFinite(floors) && floors > 0) parcel.floors = floors;
    if (Number.isFinite(far) && far > 0) parcel.far = far;
    parcels.push(parcel);
  });
  return parcels;
}

function combinePolygons(features) {
  const polys = features.filter((f) => featureArea(f) > 0);
  if (!polys.length) return null;
  // Union + vòng ngoài; không nối MultiPolygon thô từ nhiều vùng / ô phố.
  const united = schemeBoundaryOf(polys) || polys[0].geometry;
  return outerOutline(united) || united;
}

function bboxOfGeom(geometry) {
  const b = turf.bbox(turf.feature(geometry));
  return b.map((n) => Math.round(n * 1e6) / 1e6);
}

function wardOf(boundary) {
  if (!boundary) return null;
  const file = path.join(repo, 'public', 'data', 'ward-boundary.json');
  if (!fs.existsSync(file)) return null;
  const doc = readJson(file);
  const feature = { type: 'Feature', properties: {}, geometry: boundary };
  const point = turf.centroid(feature);
  const wards = doc.features || [];
  let hit = wards.find((ward) => {
    try {
      return turf.booleanPointInPolygon(point, ward);
    } catch {
      return false;
    }
  });
  if (!hit) {
    let best = 0;
    wards.forEach((ward) => {
      try {
        const cut = turf.intersect(turf.featureCollection([feature, ward]));
        const area = cut ? turf.area(cut) : 0;
        if (area > best) {
          best = area;
          hit = ward;
        }
      } catch { /* skip */ }
    });
  }
  if (!hit) return null;
  const tenXa = hit.properties && hit.properties.tenXa;
  const unit = CANBO_UNITS.find((item) => strip(item.name) === strip(tenXa));
  if (!unit) return { name: tenXa || '', type: '', code: '' };
  const [type, code] = unit.key.split(':');
  return { name: unit.name, type, code };
}

function titleCaseVi(s) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  // Chuỗi gisHue toàn hoa → viết hoa chữ cái đầu mỗi cụm ngắn.
  if (t === t.toLocaleUpperCase('vi') && t.length > 12) {
    return t.toLocaleLowerCase('vi').replace(/(^|[\s\-–,])([\p{L}])/gu, (_, a, b) => a + b.toLocaleUpperCase('vi'));
  }
  return t;
}

function schemeNameFromCatalog(mapid) {
  const files = [
    path.join(repo, 'public', 'data', 'chuyen-nganh', 'schemes.json'),
    path.join(repo, '..', 'QH-Hue', 'public', 'data', 'chuyen-nganh', 'schemes.json')
  ];
  for (const file of files) {
    try {
      if (!fs.existsSync(file)) continue;
      const schemes = readJson(file);
      const hit = (schemes.schemes || []).find((row) => Number(row.mapid) === Number(mapid));
      if (hit && hit.name) {
        const n = String(hit.name).replace(/\s+/g, ' ').trim();
        if (/^\s*QHPK\b/i.test(n) && Number(mapid) === 20638) {
          return n.replace(/^\s*QHPK\b/i, 'QHCT');
        }
        return n;
      }
    } catch { /* thử file sau */ }
  }
  return '';
}

function schemeNameOf(rawName, mapid, diadiem = '') {
  const fallback = NAME_FALLBACK[mapid] || schemeNameFromCatalog(mapid) || '';
  let src = String(rawName || '').replace(/\s+/g, ' ').trim();
  if (!src || /^quy hoạch chi tiết xây dựng khu đô thị$/i.test(src)) {
    src = fallback || src;
  }
  if (src && diadiem && /^qhct khu đô thị$/i.test(`QHCT ${placePhrase(src)}`.replace(/\s+/g, ' '))) {
    src = `${src} ${diadiem}`;
  }
  if (!src) src = fallback;
  src = titleCaseVi(src);
  if (!src) throw new Error(`mapid ${mapid}: thiếu tên đồ án`);
  if (/^\s*QHCT\b/i.test(src)) return src.replace(/\s+/g, ' ').trim();
  const place = placePhrase(src) || src;
  if (/^\s*QHCT\b/i.test(place)) return place;
  let out = `QHCT ${place}`;
  if (/^QHCT Khu đô thị$/i.test(out) && diadiem) out = `QHCT Khu đô thị ${diadiem}`;
  if (/^QHCT Khu đô thị$/i.test(out) && fallback) return fallback;
  if (NAME_FALLBACK[mapid] && (/điều chỉnh cục bộ/i.test(NAME_FALLBACK[mapid]) || mapid === 22891 || mapid === 22893)) {
    return NAME_FALLBACK[mapid];
  }
  return out;
}

function fieldOrder(features) {
  const fields = [];
  features.forEach((feature) => {
    Object.keys(feature.properties || {}).forEach((key) => {
      if (!fields.includes(key)) fields.push(key);
    });
  });
  return fields;
}

function bboxOfFeatures(features) {
  let minx = Infinity;
  let miny = Infinity;
  let maxx = -Infinity;
  let maxy = -Infinity;
  const walk = (c) => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number') {
      minx = Math.min(minx, c[0]);
      maxx = Math.max(maxx, c[0]);
      miny = Math.min(miny, c[1]);
      maxy = Math.max(maxy, c[1]);
      return;
    }
    c.forEach(walk);
  };
  features.forEach((feature) => walk(feature.geometry && feature.geometry.coordinates));
  if (!Number.isFinite(minx)) return null;
  return [minx, miny, maxx, maxy].map(round6);
}

function geomToWkt(geometry) {
  const xy = (c) => `${c[0]} ${c[1]}`;
  const ring = (r) => `(${r.map(xy).join(',')})`;
  if (!geometry) return '';
  if (geometry.type === 'Polygon') return `POLYGON (${geometry.coordinates.map(ring).join(',')})`;
  if (geometry.type === 'MultiPolygon') {
    return `MULTIPOLYGON (${geometry.coordinates.map((poly) => `(${poly.map(ring).join(',')})`).join(',')})`;
  }
  return '';
}

function resolveSlug(mapid, name, schemes) {
  const byMap = (schemes.schemes || []).find((row) => Number(row.mapid) === Number(mapid));
  if (byMap) return byMap.slug;
  if (SLUG_BY_MAPID[mapid]) return SLUG_BY_MAPID[mapid];
  const byName = (schemes.schemes || []).find((row) => strip(row.name) === strip(name));
  if (byName) return byName.slug;
  return projectSlug(name);
}

async function importOne(mapid, cacheDir, dry, noGcs) {
  const dir = path.join(cacheDir, String(mapid));
  if (!fs.existsSync(dir)) throw new Error(`thiếu cache ${dir}`);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  const htFiles = files.filter(isHtBang).filter((f) => /su[\s_-]*dung[\s_-]*dat/.test(strip(f)));
  const sddFile = pickSddFile(files);
  const ranhFile = pickRanhFile(files, dir);
  if (!sddFile) throw new Error(`mapid ${mapid}: không có lớp chức năng/cơ cấu phân lô`);

  const sddDoc = readJson(path.join(dir, sddFile));
  const ranhDoc = ranhFile ? readJson(path.join(dir, ranhFile)) : { rows: [] };
  const htFile = htFiles[0] || null;
  const htDoc = htFile ? readJson(path.join(dir, htFile)) : null;
  const htListed = htFiles.map((f) => {
    const doc = f === htFile ? htDoc : readJson(path.join(dir, f));
    return { file: f, n: Number(doc.total) || (doc.rows || []).length };
  });

  const ranhMade = featuresFrom(ranhDoc.rows || []);
  const sddMade = featuresFrom(sddDoc.rows || []);
  const htMade = htDoc ? featuresFrom(htDoc.rows || []) : { features: [], invalid: 0 };
  // Ưu tiên ranh A/plain/L (line → boundaryFromLines trong schemeBoundaryOf); thiếu thì union lô SDD.
  let boundary = schemeBoundaryOf(ranhMade.features) || combinePolygons(ranhMade.features);
  let boundarySource = ranhFile ? 'gis' : 'sdd-union';
  if (!boundary) {
    boundary = combinePolygons(sddMade.features.filter((f) => /Polygon/.test(f.geometry && f.geometry.type)));
    boundarySource = 'sdd-union';
  }
  if (!boundary) throw new Error(`mapid ${mapid}: không khép được ranh`);
  if (!ranhFile) console.log(`! mapid ${mapid}: không có lớp ranh — dùng union SDD`);
  else if (boundarySource === 'sdd-union') console.log(`! mapid ${mapid}: ranh ${ranhFile} không khép — dùng union SDD`);

  let sddFeatures = sddMade.features;
  let clip = { bo: 0, cat: 0, giu: sddFeatures.length };
  if (boundary) {
    const cut = clipSchemeLots(sddFeatures, boundary);
    sddFeatures = cut.features;
    clip = cut.counts || clip;
  }
  let htFeatures = htMade.features;
  let htClip = { bo: 0, cat: 0, giu: htFeatures.length };
  if (htFeatures.length && boundary) {
    const cutHt = clipSchemeLots(htFeatures, boundary);
    htFeatures = cutHt.features;
    htClip = cutHt.counts || htClip;
  }

  const meta = (ranhDoc.rows && ranhDoc.rows[0]) || {};
  const rawName = attr(meta, 'tendoan')
    || attr(meta, 'cancuphaply')
    || NAME_FALLBACK[mapid]
    || '';
  const diadiem = attr(meta, 'diadiemkhuquyhoach');
  const name = schemeNameOf(rawName, mapid, diadiem);
  const scale = scaleFrom(attr(meta, 'tyle')) || scaleFrom(rawName) || 500;
  const decision = attr(meta, 'soquyetdinhpheduyetquyhoach');
  const decisionDate = isoDate(attr(meta, 'ngayquyetdinhpheduyetquyhoach'));
  const taskDecision = attr(meta, 'soquyetdinhpheduyetnhiemvu');
  const taskDecisionDate = isoDate(attr(meta, 'ngayquyetdinhpheduyetnhiemvu'));
  const authority = attr(meta, 'coquanquyetdinh');
  const area = wardOf(boundary);
  const parcels = parcelsFromFeatures(sddFeatures, 'QH');
  const htParcels = parcelsFromFeatures(htFeatures, 'HT');
  const layerLabel = isCocauBang(sddFile) ? 'Cơ cấu phân lô' : 'Chức năng sử dụng đất';

  const summary = {
    mapid,
    name,
    sddFile,
    layerLabel,
    nQh: parcels.length,
    nHt: htParcels.length,
    nRaw: sddMade.features.length,
    clip,
    htFile,
    htListed,
    ranhFile,
    scale,
    decision,
    decisionDate
  };

  console.log(JSON.stringify({
    mapid,
    name,
    lopLay: layerLabel,
    fileLay: sddFile,
    soLoQh: parcels.length,
    soLoHt: htParcels.length,
    lopHtNhap: htFile ? `${htFile}(${htParcels.length})` : null,
    lopHtKhac: htListed.filter((x) => x.file !== htFile).map((x) => `${x.file}(${x.n})`),
    ranh: ranhFile,
    clip,
    htClip
  }));

  if (dry) return { ...summary, slug: null, dry: true };

  const schemesFile = path.join(repo, 'public', 'data', 'chuyen-nganh', 'schemes.json');
  const indexFile = path.join(repo, 'public', 'data', 'chuyen-nganh', 'index.json');
  const landIndexFile = path.join(repo, 'public', 'data', 'su-dung-dat-index.json');
  const schemes = readJson(schemesFile);
  const index = readJson(indexFile);
  const landIndex = readJson(landIndexFile);
  const slugName = resolveSlug(mapid, name, schemes);

  const schemeRow = {
    slug: slugName,
    name,
    level: 'QHCT',
    mapid,
    scale,
    parent: null,
    overrides: [],
    overrideArea: 'ranh QHCT',
    priority: 3,
    gcs: 'lots',
    fresh: true
  };
  if (area && area.code) schemeRow.area = { type: area.type, code: area.code };
  if (decision) schemeRow.decision = decision;
  if (decisionDate) schemeRow.decisionDate = decisionDate;
  if (taskDecision) schemeRow.taskDecision = taskDecision;
  if (taskDecisionDate) schemeRow.taskDecisionDate = taskDecisionDate;
  if (authority) schemeRow.authority = authority;

  const existing = (schemes.schemes || []).find((row) => row.slug === slugName || Number(row.mapid) === Number(mapid));
  if (existing) {
    Object.assign(existing, schemeRow, {
      slug: existing.slug || slugName,
      parent: existing.parent || null,
      overrides: existing.overrides || []
    });
  } else {
    schemes.schemes.push(schemeRow);
  }
  // Mỗi mapid chỉ một dòng catalog
  schemes.schemes = (schemes.schemes || []).filter((row) => {
    if (Number(row.mapid) !== Number(mapid)) return true;
    return row.slug === (existing?.slug || slugName);
  });

  const priorLayers = (index.layers || []).filter((row) => row && row.scheme === slugName);
  // Đồ án đã có lớp trong catalog: không ghi đè data/chuyen-nganh hay cắt layers/gaps.
  const preserveLocalCatalog = priorLayers.length > 0;

  const sddStem = slug(layerLabel) || 'chuc-nang-su-dung-dat';
  const ranhStem = 'ranh-gioi-quy-hoach-a';
  const sddFc = { type: 'FeatureCollection', features: sddFeatures };
  const ranhFc = { type: 'FeatureCollection', features: ranhMade.features };
  const sddBody = JSON.stringify(sddFc);
  const ranhBody = JSON.stringify(ranhFc);
  const sddBytes = Buffer.byteLength(sddBody);
  const ranhBytes = Buffer.byteLength(ranhBody);

  const writeGeo = (folder, stem, body, features) => {
    const status = /hien-trang/i.test(folder) ? 'hien-trang' : 'quy-hoach';
    const work = Buffer.byteLength(body) > MB5
      ? path.join(repo, '.cache', 'gishue', 'out', String(mapid), stem)
      : folder;
    fs.mkdirSync(work, { recursive: true });
    fs.mkdirSync(folder, { recursive: true });
    const rows = features.map((feature) => ({ ...feature.properties, geom: geomToWkt(feature.geometry) }));
    writeLayer(work, stem, { shape: 'Polygon', shapeType: 5 }, rows, 'WGS84');
    fs.writeFileSync(path.join(work, `${stem}.geojson`), body);
    fs.writeFileSync(path.join(folder, `${stem}-ten-truong.txt`), `${stem}\n`);
    if (work !== folder && Buffer.byteLength(body) <= MB5) {
      fs.copyFileSync(path.join(work, `${stem}.geojson`), path.join(folder, `${stem}.geojson`));
      const zipSrc = path.join(work, `${stem}.zip`);
      if (fs.existsSync(zipSrc)) fs.copyFileSync(zipSrc, path.join(folder, `${stem}.zip`));
    }
    return {
      local: path.join(work, `${stem}.geojson`),
      rel: path.posix.join('data/chuyen-nganh', slugName, 'sdd', status, `${stem}.geojson`),
      heavy: Buffer.byteLength(body) > MB5,
      bytes: Buffer.byteLength(body)
    };
  };

  let sddWritten = null;
  let ranhWritten = null;
  let htWritten = null;
  if (!preserveLocalCatalog) {
    const sddFolder = path.join(repo, 'data', 'chuyen-nganh', slugName, 'sdd', 'quy-hoach');
    fs.mkdirSync(sddFolder, { recursive: true });
    sddWritten = writeGeo(sddFolder, sddStem, sddBody, sddFeatures);
    ranhWritten = writeGeo(sddFolder, ranhStem, ranhBody, ranhMade.features);
    if (htFeatures.length) {
      const htFolder = path.join(repo, 'data', 'chuyen-nganh', slugName, 'sdd', 'hien-trang');
      fs.mkdirSync(htFolder, { recursive: true });
      const htStem = 'hien-trang-su-dung-dat';
      const htBody = JSON.stringify({ type: 'FeatureCollection', features: htFeatures });
      htWritten = writeGeo(htFolder, htStem, htBody, htFeatures);
    }
  } else {
    console.log(`! giữ catalog local mapid ${mapid} slug ${slugName}: ${priorLayers.length} lớp sẵn có`);
  }

  // Pack lô kiểu projects/ — nguồn build PMTiles (chỉ QH). HT riêng, không vào tile.
  const packDir = path.join(repo, 'data', 'qhct-src', slugName);
  fs.mkdirSync(packDir, { recursive: true });
  const savedAt = Date.now();
  const qhDoc = {
    v: 2,
    role: 'su-dung-dat',
    tenQH: name,
    slug: slugName,
    saved: savedAt,
    parcels
  };
  fs.writeFileSync(path.join(packDir, 'su-dung-dat.json'), JSON.stringify(qhDoc));
  fs.writeFileSync(path.join(packDir, 'ranh-gioi.json'), JSON.stringify({
    v: 2,
    role: 'ranh-gioi',
    tenQH: name,
    slug: slugName,
    saved: savedAt,
    boundary,
    boundarySource: 'gis'
  }));
  const htDocOut = {
    v: 2,
    role: 'hien-trang',
    tenQH: name,
    slug: slugName,
    saved: savedAt,
    parcels: htParcels
  };
  if (htParcels.length) {
    fs.writeFileSync(path.join(packDir, 'hien-trang.json'), JSON.stringify(htDocOut));
  }

  if (!preserveLocalCatalog && sddWritten && ranhWritten) {
    const sddPath = sddWritten.heavy
      ? `projects/${slugName}/su-dung-dat.json`
      : sddWritten.rel;
    const entries = [
      {
        sector: 'sdd',
        scale,
        status: 'quy-hoach',
        scheme: slugName,
        level: 'QHCT',
        name: layerLabel,
        geomType: 'Polygon',
        featureCount: sddFeatures.length,
        fields: fieldOrder(sddFeatures),
        file: sddPath,
        bbox: bboxOfFeatures(sddFeatures),
        ref: sddPath.startsWith('projects/') ? sddPath : undefined
      },
      {
        sector: 'sdd',
        scale,
        status: 'quy-hoach',
        scheme: slugName,
        level: 'QHCT',
        name: 'Ranh giới quy hoạch',
        geomType: 'Polygon',
        featureCount: ranhMade.features.length,
        fields: fieldOrder(ranhMade.features),
        file: ranhWritten.heavy ? ranhWritten.local.replace(/\\/g, '/') : ranhWritten.rel,
        bbox: bboxOfFeatures(ranhMade.features)
      }
    ];
    if (htWritten && htFeatures.length) {
      const htPath = htWritten.heavy
        ? `projects/${slugName}/hien-trang.json`
        : htWritten.rel;
      entries.push({
        sector: 'sdd',
        scale,
        status: 'hien-trang',
        scheme: slugName,
        level: 'QHCT',
        name: 'Hiện trạng sử dụng đất',
        geomType: 'Polygon',
        featureCount: htFeatures.length,
        fields: fieldOrder(htFeatures),
        file: htPath,
        bbox: bboxOfFeatures(htFeatures),
        ref: htPath.startsWith('projects/') ? htPath : undefined
      });
    }
    // Chỉ thêm lớp SDD của đồ án mới — không xóa layers/gaps của scheme khác hay scheme đã có.
    const entryKey = (row) => [row.scheme, row.sector, row.status, row.name].join('\0');
    const incoming = new Set(entries.map(entryKey));
    index.layers = (index.layers || [])
      .filter((row) => !(row.scheme === slugName && incoming.has(entryKey(row))))
      .concat(entries);
    index.gaps = (index.gaps || []).filter((gap) => {
      if (gap.scheme !== slugName) return true;
      return !entries.some((e) => e.sector === gap.sector && e.status === gap.status
        && (!gap.name || gap.name === e.name));
    });

    // su-dung-dat-index: QH (+ HT riêng, không vào PMTiles)
    landIndex.layers = (landIndex.layers || []).filter((row) => row.scheme !== slugName);
    landIndex.layers.push({
      scheme: slugName,
      name,
      mapid,
      layer: 'su-dung-dat',
      role: 'quy-hoach',
      path: `projects/${slugName}/su-dung-dat.json`,
      lands: parcels.length,
      source: 'qhct-cache'
    });
    if (htParcels.length) {
      landIndex.layers.push({
        scheme: slugName,
        name: 'Hiện trạng sử dụng đất',
        mapid,
        layer: 'hien-trang',
        role: 'hien-trang',
        path: `projects/${slugName}/hien-trang.json`,
        lands: htParcels.length,
        source: 'qhct-cache'
      });
    }
    landIndex.count = landIndex.layers.length;
    landIndex.built = new Date().toISOString().slice(0, 10);
  }

  writePretty(schemesFile, schemes);
  writePretty(indexFile, index);
  writePretty(landIndexFile, landIndex);

  // scripts/qhct-500-schemes.json
  const qhctSchemesFile = path.join(repo, 'scripts', 'qhct-500-schemes.json');
  const qhctSchemes = fs.existsSync(qhctSchemesFile) ? readJson(qhctSchemesFile) : [];
  const qRow = {
    slug: slugName,
    name,
    level: 'QHCT',
    mapid,
    scale,
    parent: existing?.parent || null,
    overrides: existing?.overrides || [],
    overrideArea: 'ranh QHCT',
    priority: 3,
    gcs: 'lots',
    fresh: true
  };
  if (decision) qRow.decision = decision;
  if (decisionDate) qRow.decisionDate = decisionDate;
  if (authority) qRow.authority = authority;
  const qi = qhctSchemes.findIndex((r) => r.slug === slugName || Number(r.mapid) === Number(mapid));
  if (qi >= 0) qhctSchemes[qi] = { ...qhctSchemes[qi], ...qRow, slug: qhctSchemes[qi].slug };
  else qhctSchemes.push(qRow);
  writePretty(qhctSchemesFile, qhctSchemes);

  // Symlink public/data/chuyen-nganh/<slug>
  const link = path.join(repo, 'public', 'data', 'chuyen-nganh', slugName);
  const target = path.join(repo, 'data', 'chuyen-nganh', slugName);
  if (!fs.existsSync(link) && fs.existsSync(target)) {
    try {
      fs.symlinkSync(path.relative(path.dirname(link), target), link, 'dir');
    } catch {
      if (process.platform === 'win32') fs.symlinkSync(target, link, 'junction');
    }
  }

  // public/data/qhct/index.json — FeatureCollection rỗng (lô qua PMTiles / projects)
  const qhctIndex = path.join(repo, 'public', 'data', 'qhct', 'index.json');
  if (!fs.existsSync(qhctIndex)) {
    fs.mkdirSync(path.dirname(qhctIndex), { recursive: true });
    writePretty(qhctIndex, { type: 'FeatureCollection', features: [] });
  }

  let gcsOk = false;
  let catalogEntry = null;
  if (!noGcs) {
    try {
      loadGeeKey(repo);
      const gcs = require('../services/gcsWrite');
      await gcs.putJson(`projects/${slugName}/su-dung-dat.json`, JSON.stringify(qhDoc));
      await gcs.putJson(`projects/${slugName}/ranh-gioi.json`, JSON.stringify({
        v: 2, role: 'ranh-gioi', tenQH: name, slug: slugName, saved: savedAt, boundary, boundarySource
      }));
      if (htParcels.length) {
        await gcs.putJson(`projects/${slugName}/hien-trang.json`, JSON.stringify(htDocOut));
      }
      const pair = await splitProjectName(name);
      catalogEntry = buildProjectEntry({
        tenQH: name,
        slug: slugName,
        tenDayDu: pair.tenDayDu,
        tenRutGon: pair.tenRutGon,
        mapid,
        wards: area && area.code ? [`${area.type}:${area.code}`] : [],
        lands: parcels.length + htParcels.length,
        time: decisionDate || '',
        boundary,
        bbox: bboxOfGeom(boundary),
        saved: savedAt,
        boundarySource
      });
      gcsOk = true;
    } catch (err) {
      console.log(`! GCS mapid ${mapid}: ${err.message || err}`);
    }
  }

  return {
    ...summary,
    slug: slugName,
    bytes: {
      sdd: sddBytes,
      ranh: ranhBytes,
      pack: Buffer.byteLength(JSON.stringify(qhDoc)),
      ht: htParcels.length ? Buffer.byteLength(JSON.stringify(htDocOut)) : 0
    },
    gcsOk,
    catalogEntry
  };
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.mapids.length) {
    console.error('Dùng: node scripts/import-qhct-from-cache.mjs --mapid <id> […] [--cache-dir …] [--dry-run] [--no-gcs]');
    process.exit(1);
  }
  const out = [];
  let failed = false;
  for (const mapid of args.mapids) {
    try {
      out.push(await importOne(mapid, args.cacheDir, args.dry, args.noGcs));
    } catch (err) {
      failed = true;
      console.log(`! mapid ${mapid}: ${err.message || err}`);
    }
  }
  let catalogWrite = null;
  const catalogEntries = out.map((r) => r.catalogEntry).filter(Boolean);
  if (catalogEntries.length && !args.dry && !args.noGcs) {
    try {
      catalogWrite = await upsertProjectsCatalog(catalogEntries, { dry: false, repoRoot: repo });
      console.log(`catalog projects/index.json: ghi 1 lần, ${catalogWrite.count} dòng`);
    } catch (err) {
      failed = true;
      console.log(`! GCS projects/index.json: ${err.message || err}`);
    }
  }
  console.log(JSON.stringify({ ok: out.length, failed, catalogWrite, rows: out.map((r) => ({
    mapid: r.mapid,
    slug: r.slug,
    name: r.name,
    nQh: r.nQh,
    nHt: r.nHt,
    lopLay: r.layerLabel,
    htFile: r.htFile || null,
    gcsOk: r.gcsOk,
    bytes: r.bytes || null
  })) }, null, 2));
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
