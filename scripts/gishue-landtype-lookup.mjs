#!/usr/bin/env node
/**
 * Tra loại đất từ gisHue cho lô pending (landtype-pending.json).
 * Tuần tự từng đồ án; nghỉ giữa request; cache thô ngoài repo; không ghi GCS / không rebuild PMTiles.
 *
 * Transport thực tế trên máy này:
 * - Metadata map: Edge --dump-dom (Node/Python TLS lỗi trên /map/{id} lớn)
 * - Thuộc tính lô: python scripts/gishue-http.py → geodatas?fields=… (không geom)
 *
 *   node scripts/gishue-landtype-lookup.mjs
 *   node scripts/gishue-landtype-lookup.mjs --pending public/data/landtype-pending.json --limit 1
 *
 * Ưu tiên loại đất: chucnangsudungdat → loaidat (chữ) → kyhieulodat.
 * Khớp lô: id (malienket/objectid) → mã/ký hiệu (kyhieu/solo) → không gian
 * (điểm trong polygon local / tâm gần nhất). Id khớp nhưng loại đất trống thì rơi xuống bước sau.
 * Độ tin cậy: id | kyhieu | spatial-pip | spatial-near.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { landPatternKey, TT16_STYLES } from '../public/js/tt16Symbols.js';

const require = createRequire(import.meta.url);
const { landUseName } = require('./build-chuyen-nganh.js');

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = 'https://gissonganh.hue.gov.vn';
const LIMIT = 50; // 100+ làm TLS đứt; 50 ổn trên máy này
const GAP_MS = 900;
const NEAR_M = 80;
// Một số cột (madoituong/tendoituong/…) khiến gisHue trả resultCount nhưng 0 hàng.
const ATTR_FIELDS = [
  'objectid', 'malienket', 'kyhieulodat', 'solo', 'nhanbando', 'manhandang',
  'chucnangsudungdat', 'loaidat', 'xdaidien', 'ydaidien'
].join(',');
const NUM = /^\d+(\.\d+)?$/;
const POLY = new Set(['Polygon', 'MultiPolygon']);
const EDGE = process.env.EDGE_PATH
  || (fs.existsSync('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe')
    ? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
    : 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe');
const PY_HTTP = path.join(repo, 'scripts', 'gishue-http.py');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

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

function foldKey(key) {
  return String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function text(v) {
  return String(v ?? '').trim();
}

function prop(props, keys) {
  if (!props || typeof props !== 'object') return '';
  const map = new Map(Object.keys(props).map((k) => [foldKey(k), k]));
  for (const key of keys) {
    const hit = map.get(foldKey(key));
    if (hit == null) continue;
    const t = text(props[hit]);
    if (t) return t;
  }
  return '';
}

function parseArgs(argv) {
  let pending = path.join(repo, 'public', 'data', 'landtype-pending.json');
  let cacheDir = path.join(process.env.TEMP || '/tmp', 'gishue-landtype-lookup');
  let outJson = path.join(repo, 'public', 'data', 'landtype-gishue-fill.json');
  let outMd = path.join(repo, 'docs', 'landtype-gishue-lookup.md');
  let limit = 0;
  let only = [];
  let resume = true;
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--pending') pending = path.resolve(argv[++i] || pending);
    else if (a === '--cache-dir') cacheDir = path.resolve(argv[++i] || cacheDir);
    else if (a === '--out-json') outJson = path.resolve(argv[++i] || outJson);
    else if (a === '--out-md') outMd = path.resolve(argv[++i] || outMd);
    else if (a === '--limit') limit = Number(argv[++i]) || 0;
    else if (a === '--mapid') only.push(Number(argv[++i]));
    else if (a === '--no-resume') resume = false;
    else if (a === '--help' || a === '-h') {
      console.log('node scripts/gishue-landtype-lookup.mjs [--pending f] [--limit N] [--mapid id] [--no-resume]');
      process.exit(0);
    } else throw new Error(`Không hiểu ${a}`);
  }
  return { pending, cacheDir, outJson, outMd, limit, only: only.filter(Boolean), resume };
}

function kindOf(kieu) {
  const s = strip(kieu);
  if (/point|diem/.test(s)) return 'point';
  if (/line|duong/.test(s)) return 'line';
  if (/polygon|vung|area/.test(s)) return 'polygon';
  return '';
}

function listDataLayers(info) {
  const groups = new Map((info.cacLopBanDo || info.layers || []).map((layer) => [String(layer.maLopBanDo), layer.tenLopBanDo]));
  const seen = new Set();
  const layers = [];
  (info.cacLopBanDo || []).forEach((layer) => {
    if (!layer.lopDuLieu) return;
    const kind = kindOf(layer.kieuKhongGian);
    if (!kind) return;
    const id = `${layer.maDichVu}/${layer.lopDuLieu}`;
    if (seen.has(id)) return;
    seen.add(id);
    layers.push({
      ten: layer.tenLopBanDo,
      bang: layer.lopDuLieu,
      dv: layer.maDichVu || 'gsv_data',
      kind,
      nhom: layer.nhom ? (groups.get(String(layer.nhom)) || '') : ''
    });
  });
  return layers;
}

function parsePayload(rawText) {
  const raw = String(rawText || '').trim();
  if (raw.startsWith('{') || raw.startsWith('[')) return JSON.parse(raw);
  const pre = raw.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
  if (pre) {
    const inner = pre[1]
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .trim();
    return JSON.parse(inner);
  }
  const wrapped = raw.match(/^[\w$.]+\(([\s\S]*)\)\s*;?\s*$/);
  if (wrapped) return JSON.parse(wrapped[1]);
  throw new Error('Phản hồi không phải JSON');
}

function edgeDumpDom(url, timeoutMs = 90000) {
  if (!fs.existsSync(EDGE)) throw new Error('Không có Microsoft Edge (EDGE_PATH)');
  const tmp = path.join(process.env.TEMP || '/tmp', `gishue-dom-${process.pid}-${Date.now()}.html`);
  const errFile = `${tmp}.err`;
  const child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--dump-dom', url], {
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const chunks = [];
  const errs = [];
  child.stdout.on('data', (b) => chunks.push(b));
  child.stderr.on('data', (b) => errs.push(b));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* */ }
      reject(new Error(`Edge dump-dom quá hạn: ${url}`));
    }, timeoutMs);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const html = Buffer.concat(chunks).toString('utf8');
      fs.writeFileSync(tmp, html);
      if (errs.length) fs.writeFileSync(errFile, Buffer.concat(errs));
      if (!html.trim()) {
        reject(new Error(`Edge dump-dom rỗng (code ${code})`));
        return;
      }
      resolve(html);
    });
  });
}

function pythonGet(url) {
  const got = spawnSync('python', [PY_HTTP, url], {
    encoding: 'buffer',
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true
  });
  if (got.status !== 0) {
    const err = got.stderr?.toString('utf8') || got.error?.message || `exit ${got.status}`;
    throw new Error(err.slice(0, 300));
  }
  return got.stdout.toString('utf8');
}

async function fetchMapInfo(mapid, cacheDir) {
  const file = path.join(cacheDir, String(mapid), 'map.json');
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  await sleep(GAP_MS);
  const url = `${HOST}/gservices/rest/vectormaps/gsv_system/map/${mapid}`;
  const html = await edgeDumpDom(url);
  const info = parsePayload(html);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(info));
  return info;
}

function pageUrl(src, pageIndex, fields = ATTR_FIELDS) {
  const q = new URLSearchParams({
    outFormat: 'json',
    page: String(pageIndex + 1),
    start: String(pageIndex * LIMIT),
    limit: String(LIMIT),
    fields
  });
  return `${HOST}/gservices/rest/geodatas/${src.dv}/${src.bang}?${q}`;
}

const ATTR_FIELDS_MIN = 'chucnangsudungdat,kyhieulodat,loaidat,malienket,solo,objectid,xdaidien,ydaidien';

function stripGeom(row) {
  const out = { ...row };
  delete out.resultnumber;
  delete out.geom;
  delete out.s_geo;
  return out;
}

async function fetchLayerPages(mapid, layer, cacheDir) {
  const progFile = path.join(cacheDir, String(mapid), `pages-${layer.bang}.json`);
  let prog = { bang: layer.bang, total: 0, pages: 0, nextPage: 0, rows: [] };
  if (fs.existsSync(progFile)) {
    try {
      const prev = JSON.parse(fs.readFileSync(progFile, 'utf8'));
      if (prev && Array.isArray(prev.rows) && prev.limit === LIMIT) prog = prev;
    } catch { /* tải lại */ }
  }
  if (prog.pages > 0 && prog.nextPage >= prog.pages && prog.rows.length) {
    return prog.rows;
  }

  await sleep(GAP_MS);
  let fields = ATTR_FIELDS;
  let first;
  try {
    first = parsePayload(pythonGet(pageUrl(layer, 0, fields)));
  } catch (err) {
    throw new Error(`geodatas ${layer.bang}: ${err.message || err}`);
  }
  // Một số lớp trả resultCount nhưng 0 hàng với fields đầy đủ — thu gọn cột.
  if (Number(first.resultCount) > 0 && !(first.searchResult || []).length) {
    fields = ATTR_FIELDS_MIN;
    await sleep(GAP_MS);
    first = parsePayload(pythonGet(pageUrl(layer, 0, fields)));
    console.log(`  ! ${layer.ten}: fields rút gọn`);
  }
  const total = Number(first.resultCount) || 0;
  const pages = total > 0 ? Math.ceil(total / LIMIT) : 0;
  if (!prog.rows.length) {
    prog = {
      bang: layer.bang,
      limit: LIMIT,
      fields,
      total,
      pages,
      nextPage: 1,
      rows: (first.searchResult || []).map(stripGeom)
    };
  } else {
    prog.total = total;
    prog.pages = pages;
    prog.fields = fields;
  }
  fs.mkdirSync(path.dirname(progFile), { recursive: true });
  fs.writeFileSync(progFile, JSON.stringify(prog));

  for (let i = prog.nextPage; i < pages; i++) {
    await sleep(GAP_MS);
    const data = parsePayload(pythonGet(pageUrl(layer, i, prog.fields || fields)));
    (data.searchResult || []).forEach((row) => prog.rows.push(stripGeom(row)));
    prog.nextPage = i + 1;
    if (i % 5 === 0 || i + 1 === pages) {
      fs.writeFileSync(progFile, JSON.stringify(prog));
      console.log(`  … ${layer.ten}: trang ${i + 1}/${pages} (${prog.rows.length}/${total})`);
    }
  }
  if (pages && prog.rows.length === 0) {
    throw new Error(`${layer.ten}: resultCount=${total} nhưng 0 hàng (fields?)`);
  }
  fs.writeFileSync(progFile, JSON.stringify(prog));
  return prog.rows;
}

async function fetchSddAttrs(mapid, cacheDir) {
  const cacheFile = path.join(cacheDir, String(mapid), 'sdd-attrs.json');
  if (fs.existsSync(cacheFile)) {
    const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    if (Array.isArray(cached.rows) && cached.rows.length) return cached;
  }

  const info = await fetchMapInfo(mapid, cacheDir);
  const tenBanDo = info.tenBanDo || '';
  let listed = listDataLayers(info).filter((layer) => landUseName(layer.ten) && layer.kind === 'polygon');
  // Fallback: tên có «chức năng» / «sử dụng đất» + polygon.
  if (!listed.length) {
    listed = listDataLayers(info).filter((layer) => {
      const k = strip(layer.ten);
      return layer.kind === 'polygon' && /chuc nang|su dung dat/.test(k);
    });
  }
  // Chỉ lấy lớp quy hoạch chức năng — bỏ hiện trạng (tránh tải thêm hàng nghìn lô HT).
  const qhOnly = listed.filter((layer) => !/hien trang/.test(strip(layer.ten)));
  if (qhOnly.length) listed = qhOnly;
  listed.sort((a, b) => {
    const score = (layer) => {
      const k = strip(layer.ten);
      if (/chuc nang/.test(k)) return 0;
      if (/su dung dat/.test(k)) return 1;
      return 2;
    };
    return score(a) - score(b) || a.ten.localeCompare(b.ten, 'vi');
  });
  // Một lớp đủ để khớp loại đất (ưu tiên chức năng).
  if (listed.length > 1) listed = listed.slice(0, 1);

  if (!listed.length) {
    const empty = { mapid, tenBanDo, layers: [], rows: [], error: 'không thấy lớp SDD polygon' };
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, `${JSON.stringify(empty)}\n`);
    return empty;
  }

  const allRows = [];
  const layerMeta = [];
  for (const layer of listed) {
    const rows = await fetchLayerPages(mapid, layer, cacheDir);
    layerMeta.push({ ten: layer.ten, bang: layer.bang, total: rows.length });
    rows.forEach((row) => allRows.push({ ...row, _layer: layer.ten }));
    console.log(`  … ${layer.ten}: ${rows.length} hàng (xong)`);
  }

  const doc = { mapid, tenBanDo, layers: layerMeta, rows: allRows };
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(doc));
  return doc;
}

function landTypeOf(row) {
  const chu = prop(row, ['chucnangsudungdat', 'chucnangsu']);
  const loai = prop(row, ['loaidat']);
  const ky = prop(row, ['kyhieulodat']);
  const ten = prop(row, ['tendoituong']);
  const note = prop(row, ['ghichu']);
  if (chu && !NUM.test(chu)) return { loai: chu, ma: NUM.test(loai) ? loai : '' };
  if (loai && !NUM.test(loai)) return { loai, ma: '' };
  if (ten && !NUM.test(ten) && /đất|dat |nhóm|giao thông|cây xanh|cay xanh/i.test(ten)) {
    return { loai: ten, ma: NUM.test(loai) ? loai : '' };
  }
  if (note && !NUM.test(note) && /đất|dat |nhóm|giao thông|cây xanh|cay xanh/i.test(note)) {
    return { loai: note, ma: NUM.test(loai) ? loai : '' };
  }
  if (ky && !NUM.test(ky) && /đất|dat /i.test(ky)) return { loai: ky, ma: NUM.test(loai) ? loai : '' };
  if (loai && NUM.test(loai)) return { loai: `[loaidat=${loai}]`, ma: loai };
  if (ky) return { loai: ky, ma: NUM.test(loai) ? loai : '' };
  return { loai: '', ma: NUM.test(loai) ? loai : '' };
}

function usableLandType(loai) {
  const t = text(loai);
  if (!t) return false;
  if (/^chưa xác định$|^chua xac dinh$|^\(trống\)$|^\(trong\)$/i.test(t)) return false;
  if (/^\[loaidat=\d+\]$/i.test(t)) return false;
  return true;
}

function haversineM(lon1, lat1, lon2, lat2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function xyOf(row) {
  const x = Number(prop(row, ['xdaidien']));
  const y = Number(prop(row, ['ydaidien']));
  if (Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) <= 90) {
    return { lon: x, lat: y };
  }
  return null;
}

function centroidOfGeom(geometry) {
  if (!geometry || !POLY.has(geometry.type)) return null;
  try {
    const turf = require('@turf/turf');
    const c = turf.centroid({ type: 'Feature', properties: {}, geometry });
    const [lon, lat] = c.geometry.coordinates;
    if (Number.isFinite(lon) && Number.isFinite(lat)) return { lon, lat };
  } catch { /* */ }
  return null;
}

function layerFromProps(properties) {
  const chu = prop(properties, ['chucnangsudungdat', 'chucnangsu', 'tendoituong']);
  const loai = prop(properties, ['loaidat']);
  const cad = prop(properties, ['autocad_la', 'autocad_layer', 'layer']);
  const note = prop(properties, ['ghichu']);
  let layer = '';
  if (chu && !NUM.test(chu)) layer = chu;
  else if (loai && !NUM.test(loai)) layer = loai;
  else if (cad && !NUM.test(cad)) layer = cad;
  else if (note && !NUM.test(note) && /đất|dat |nhóm|cay xanh|cây xanh|giao thông/i.test(note)) layer = note;
  else if (loai && NUM.test(loai)) layer = `[loaidat=${loai}]`;
  else layer = '(trống)';
  return layer.slice(0, 120);
}

function isSchemeNameLayer(layer) {
  const t = text(layer);
  if (!t || t === '(trống)') return false;
  // Tên lớp = tên đồ án (QH-… / QHPK …) — vẫn coi là pending.
  if (/^QH[-_\s]/i.test(t)) return true;
  if (/^quy hoach|^qhpk |^qhc |^qhct /i.test(strip(t))) return true;
  return false;
}

function isPendingProps(props) {
  const layer = layerFromProps(props);
  const name = prop(props, ['kyhieulodat', 'solo', 'nhanbando']);
  if (isSchemeNameLayer(layer)) return true;
  if (!layer || layer === '(trống)') return true;
  if (/^chưa xác định$|^chua xac dinh$/i.test(text(layer))) return true;
  const key = landPatternKey(layer, name);
  if (key && TT16_STYLES[key]) return false;
  if (strip(layer) === 'dat khac' || layer === 'Đất khác') return false;
  // Đã có nhãn chức năng chữ (Bungalow, Đất ở, …) — không phải pending.
  if (usableLandType(layer)) return false;
  return true;
}

function walkFiles(root, pred, out = []) {
  if (!fs.existsSync(root)) return out;
  for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
    const p = path.join(root, ent.name);
    if (ent.isDirectory()) walkFiles(p, pred, out);
    else if (pred(p, ent.name)) out.push(p);
  }
  return out;
}

function readDbfRecords(buf) {
  if (!buf || buf.length < 32) return [];
  const n = buf.readUInt32LE(4);
  const headerLen = buf.readUInt16LE(8);
  const recLen = buf.readUInt16LE(10);
  const fields = [];
  for (let off = 32; off + 32 <= headerLen - 1; off += 32) {
    if (buf[off] === 0x0d) break;
    const name = buf.slice(off, off + 11).toString('ascii').replace(/\0.*$/, '').trim();
    const size = buf[off + 16];
    fields.push({ name, size });
  }
  let decode = (b) => b.toString('utf8');
  try {
    const iconv = require('iconv-lite');
    decode = (b) => iconv.decode(b, 'win1258');
  } catch { /* */ }
  const rows = [];
  let pos = headerLen;
  for (let i = 0; i < n && pos + recLen <= buf.length; i += 1, pos += recLen) {
    if (buf[pos] === 0x2a) continue;
    const row = {};
    let o = pos + 1;
    for (const f of fields) {
      const raw = buf.slice(o, o + f.size);
      o += f.size;
      row[f.name] = decode(raw).replace(/\0/g, '').trim();
    }
    rows.push(row);
  }
  return rows;
}

function dbfFromZip(zipPath) {
  const listed = spawnSync('tar', ['-tf', zipPath], { encoding: 'utf8' });
  if (listed.status !== 0) return null;
  const dbfName = String(listed.stdout || '').split(/\r?\n/).map((s) => s.trim()).find((s) => /\.dbf$/i.test(s));
  if (!dbfName) return null;
  const extracted = spawnSync('tar', ['-xOf', zipPath, dbfName], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
  if (extracted.status !== 0 || !extracted.stdout) return null;
  return readDbfRecords(Buffer.from(extracted.stdout));
}

function localKeyOf(props, fallback) {
  return prop(props, ['malienket', 'objectid', 'madoituong', 'kyhieulodat', 'solo', 'rawId', 'i'])
    || fallback
    || '';
}

async function loadLocalPendingLots(slug) {
  const out = [];
  const root = path.join(repo, 'data', 'chuyen-nganh', slug);
  const geos = walkFiles(root, (_p, name) => name === 'chuc-nang-su-dung-dat.geojson');
  for (const file of geos) {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    const features = doc?.type === 'FeatureCollection' ? doc.features : [];
    let i = 0;
    for (const f of features || []) {
      const g = f?.geometry;
      if (g && !POLY.has(g.type)) continue;
      const props = f?.properties || {};
      if (!isPendingProps(props)) continue;
      const xy = xyOf(props) || centroidOfGeom(g);
      out.push({
        key: localKeyOf(props, `geo-${i}`),
        localLayer: layerFromProps(props),
        objectid: prop(props, ['objectid', 'madoituong']),
        malienket: prop(props, ['malienket']),
        kyhieu: prop(props, ['kyhieulodat', 'solo', 'nhanbando', 'manhandang']),
        xy,
        geometry: g && POLY.has(g.type) ? g : null,
        source: 'geojson'
      });
      i += 1;
    }
    if (out.length) return out;
  }

  const zips = walkFiles(root, (_p, name) => name === 'chuc-nang-su-dung-dat.zip');
  for (const file of zips) {
    const rows = dbfFromZip(file) || [];
    let i = 0;
    for (const props of rows) {
      if (!isPendingProps(props)) continue;
      out.push({
        key: localKeyOf(props, `zip-${i}`),
        localLayer: layerFromProps(props),
        objectid: prop(props, ['objectid', 'madoituong']),
        malienket: prop(props, ['malienket']),
        kyhieu: prop(props, ['kyhieulodat', 'solo', 'nhanbando', 'manhandang']),
        xy: xyOf(props),
        geometry: null,
        source: 'dbf-zip'
      });
      i += 1;
    }
    if (out.length) return out;
  }

  const tileDirs = ['qhc10-tiles', 'qhpk-pilot', 'qhct-tiles'];
  let readPmtilesAttrs = null;
  for (const dir of tileDirs) {
    const file = path.join(repo, 'public', 'data', dir, `${slug}.pmtiles`);
    if (!fs.existsSync(file)) continue;
    if (!readPmtilesAttrs) {
      try {
        ({ readPmtilesAttrs } = await import('./maplibre-data/lib/read-pmtiles.mjs'));
      } catch (err) {
        console.log(`! pmtiles loader: ${err.message || err}`);
        break;
      }
    }
    let dec;
    try {
      dec = await readPmtilesAttrs(file, { layerName: 'lots', withGeometry: true });
    } catch (err) {
      console.log(`! pmtiles ${slug}: ${err.message || err}`);
      continue;
    }
    for (const row of dec.features || []) {
      const props = {
        chucnangsudungdat: row.layer || '',
        kyhieulodat: row.name || '',
        rawId: row.rawId || ''
      };
      if (!isPendingProps(props)) continue;
      out.push({
        key: row.rawId || row.name || '',
        localLayer: row.layer || '(trống)',
        objectid: '',
        malienket: '',
        kyhieu: row.name || '',
        xy: centroidOfGeom(row.geometry),
        geometry: row.geometry && POLY.has(row.geometry.type) ? row.geometry : null,
        source: 'pmtiles'
      });
    }
    if (out.length) return out;
  }
  return out;
}

function confidenceOf(way) {
  if (way === 'malienket' || way === 'objectid') return 'id';
  if (way === 'kyhieu') return 'kyhieu';
  if (way === 'spatial-pip') return 'spatial-pip';
  if (way === 'spatial-near' || way === 'near') return 'spatial-near';
  return way || '';
}

function pointInPoly(lon, lat, geometry) {
  if (!geometry || !POLY.has(geometry.type)) return false;
  try {
    const turf = require('@turf/turf');
    return turf.booleanPointInPolygon(
      turf.point([lon, lat]),
      { type: 'Feature', properties: {}, geometry }
    );
  } catch {
    return false;
  }
}

function matchLots(localLots, gisRows, need) {
  const byMalienket = new Map();
  const byObjectid = new Map();
  const byKyhieu = new Map();
  const withXy = [];

  for (const row of gisRows) {
    const typed = landTypeOf(row);
    const item = {
      row,
      loai: typed.loai,
      ma: typed.ma,
      objectid: prop(row, ['objectid', 'madoituong']),
      malienket: prop(row, ['malienket']),
      kyhieu: prop(row, ['kyhieulodat', 'solo', 'nhanbando', 'manhandang']),
      xy: xyOf(row)
    };
    if (item.malienket && !byMalienket.has(item.malienket)) byMalienket.set(item.malienket, item);
    if (item.objectid && !byObjectid.has(item.objectid)) byObjectid.set(item.objectid, item);
    if (item.kyhieu && !byKyhieu.has(strip(item.kyhieu))) byKyhieu.set(strip(item.kyhieu), item);
    if (item.xy && usableLandType(item.loai)) withXy.push(item);
  }

  const fills = [];
  const matchWays = {
    malienket: 0,
    objectid: 0,
    kyhieu: 0,
    'spatial-pip': 0,
    'spatial-near': 0
  };
  const byConfidence = { id: 0, kyhieu: 0, 'spatial-pip': 0, 'spatial-near': 0 };
  const seenKeys = new Set();

  for (const local of localLots) {
    let hit = null;
    let way = '';

    const tryId = () => {
      if (local.malienket && byMalienket.has(local.malienket)) {
        const cand = byMalienket.get(local.malienket);
        if (usableLandType(cand.loai)) {
          hit = cand;
          way = 'malienket';
          return true;
        }
      }
      if (local.objectid && byObjectid.has(local.objectid)) {
        const cand = byObjectid.get(local.objectid);
        if (usableLandType(cand.loai)) {
          hit = cand;
          way = 'objectid';
          return true;
        }
      }
      return false;
    };

    const tryKyhieu = () => {
      if (!local.kyhieu || /^chưa xác định$|^chua xac dinh$/i.test(local.kyhieu)) return false;
      const cand = byKyhieu.get(strip(local.kyhieu));
      if (cand && usableLandType(cand.loai)) {
        hit = cand;
        way = 'kyhieu';
        return true;
      }
      return false;
    };

    const tryPip = () => {
      if (!local.geometry || !withXy.length) return false;
      const inside = [];
      for (const item of withXy) {
        if (pointInPoly(item.xy.lon, item.xy.lat, local.geometry)) inside.push(item);
      }
      if (!inside.length) return false;
      if (inside.length === 1) {
        hit = inside[0];
        way = 'spatial-pip';
        return true;
      }
      if (!local.xy) {
        hit = inside[0];
        way = 'spatial-pip';
        return true;
      }
      let best = null;
      let bestD = Infinity;
      for (const item of inside) {
        const d = haversineM(local.xy.lon, local.xy.lat, item.xy.lon, item.xy.lat);
        if (d < bestD) {
          bestD = d;
          best = item;
        }
      }
      if (best) {
        hit = best;
        way = 'spatial-pip';
        return true;
      }
      return false;
    };

    const tryNear = () => {
      if (!local.xy || !withXy.length) return false;
      let best = null;
      let bestD = Infinity;
      for (const item of withXy) {
        const d = haversineM(local.xy.lon, local.xy.lat, item.xy.lon, item.xy.lat);
        if (d < bestD) {
          bestD = d;
          best = item;
        }
      }
      if (best && bestD <= NEAR_M) {
        hit = best;
        way = 'spatial-near';
        return true;
      }
      return false;
    };

    // Id trống loại đất → không khóa; rơi xuống ký hiệu / không gian.
    if (!tryId()) {
      if (!tryKyhieu()) {
        if (!tryPip()) tryNear();
      }
    }

    if (hit && usableLandType(hit.loai)) {
      const fillKey = local.key || hit.kyhieu || hit.objectid || hit.malienket || `i-${fills.length}`;
      if (seenKeys.has(fillKey)) continue;
      seenKeys.add(fillKey);
      const conf = confidenceOf(way);
      matchWays[way] = (matchWays[way] || 0) + 1;
      byConfidence[conf] = (byConfidence[conf] || 0) + 1;
      fills.push({
        key: fillKey,
        loai: hit.loai,
        ma: hit.ma || '',
        match: way,
        confidence: conf,
        localLayer: local.localLayer
      });
    }
  }

  // Neo theo need từ pending: không đếm vượt, missing = need - filled.
  const needN = Math.max(0, Number(need) || localLots.length);
  const capped = fills.slice(0, needN);
  const matched = capped.length;
  const missing = Math.max(0, needN - matched);

  const gisTypes = new Map();
  for (const row of gisRows) {
    const { loai } = landTypeOf(row);
    if (!usableLandType(loai)) continue;
    gisTypes.set(loai, (gisTypes.get(loai) || 0) + 1);
  }

  return {
    fills: capped,
    matched,
    missing,
    matchWays,
    byConfidence,
    gisTypes,
    localPending: localLots.length
  };
}

function writeOutputs(report, outJson, outMd) {
  fs.mkdirSync(path.dirname(outJson), { recursive: true });
  fs.mkdirSync(path.dirname(outMd), { recursive: true });

  const slim = {
    generatedAt: report.generatedAt,
    note: report.note,
    summary: report.summary,
    schemes: {}
  };
  for (const row of report.schemes) {
    slim.schemes[row.slug] = {
      mapid: row.mapid,
      linkGis: row.linkGis,
      need: row.need,
      filled: row.filled,
      missing: row.missing,
      error: row.error,
      matchWays: row.matchWays,
      byConfidence: row.byConfidence,
      gisTypes: row.gisTypes,
      lots: row.lots,
      done: !!row.done
    };
  }
  fs.writeFileSync(outJson, `${JSON.stringify(slim, null, 2)}\n`);

  const md = [];
  md.push('# Tra loại đất từ gisHue (lô chưa xác định)');
  md.push('');
  md.push(`Sinh: \`${report.generatedAt}\`. Đầu vào: \`landtype-pending.json\` (PR #312). Cache thô ngoài repo (không commit).`);
  md.push('');
  md.push('Transport: Edge `--dump-dom` (metadata); `python scripts/gishue-http.py` (geodatas fields).');
  md.push('Khớp: id → ký hiệu → không gian (pip / near ≤ 80 m). Id trống loại đất thì rơi xuống bước sau.');
  md.push('');
  md.push('## Tóm tắt');
  md.push('');
  md.push(`- Tổng pending: **${report.summary.needTotal}**`);
  md.push(`- Cần tra (có mapid): **${report.summary.needWithMapid}** lô / ${report.summary.schemesWithMapid} đồ án`);
  md.push(`- Tra được: **${report.summary.filled}** (= id ${report.summary.byConfidence?.id || 0} + ký hiệu ${report.summary.byConfidence?.kyhieu || 0} + pip ${report.summary.byConfidence?.['spatial-pip'] || 0} + near ${report.summary.byConfidence?.['spatial-near'] || 0})`);
  md.push(`- Vẫn thiếu: **${report.summary.missing}** (cần tra = tra được + thiếu)`);
  md.push(`- Không mapid: ${report.summary.schemesWithoutMapid} đồ án (${report.summary.needWithoutMapid} lô)`);
  md.push(`- Lỗi gisHue: ${report.summary.errorSchemes}`);
  md.push('');
  md.push('## Theo đồ án');
  md.push('');
  md.push('| Đồ án | mapid | Cần tra | Tra được | Thiếu | id/ký hiệu/pip/near | Lỗi | Loại đất gisHue (mẫu) |');
  md.push('|---|---:|---:|---:|---:|---|---|---|');
  for (const row of report.schemes) {
    const types = Object.entries(row.gisTypes || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([k, n]) => `${k} (${n})`)
      .join('; ')
      .replace(/\|/g, '/');
    const mw = row.matchWays || {};
    const ways = `${mw.malienket || 0}+${mw.objectid || 0}/${mw.kyhieu || 0}/${mw['spatial-pip'] || 0}/${mw['spatial-near'] || mw.near || 0}`;
    md.push(`| \`${row.slug}\` | ${row.mapid ?? '—'} | ${row.need} | ${row.filled} | ${row.missing} | ${ways} | ${row.error ? String(row.error).replace(/\|/g, '/') : ''} | ${types || '—'} |`);
  }
  md.push('');
  if (report.noMapid.length) {
    md.push('## Không có mapid');
    md.push('');
    for (const row of report.noMapid) {
      md.push(`- \`${row.slug}\` — ${row.lots} lô`);
    }
    md.push('');
  }
  fs.writeFileSync(outMd, `${md.join('\n')}\n`);
}

function loadPartialReport(outJson) {
  if (!fs.existsSync(outJson)) return new Map();
  try {
    const doc = JSON.parse(fs.readFileSync(outJson, 'utf8'));
    const map = new Map();
    for (const [slug, row] of Object.entries(doc.schemes || {})) {
      if (row && row.done) map.set(slug, row);
    }
    return map;
  } catch {
    return new Map();
  }
}

function buildReport(pendingSchemes, reportSchemes, workCount) {
  const withMapid = pendingSchemes.filter((s) => s.mapid != null);
  const noMapid = pendingSchemes.filter((s) => s.mapid == null);
  const filled = reportSchemes.reduce((n, r) => n + (Number(r.filled) || 0), 0);
  const missing = reportSchemes.reduce((n, r) => n + (Number(r.missing) || 0), 0);
  const errorSchemes = reportSchemes.filter((r) => r.error && r.mapid != null && r.done).length;
  const byConfidence = { id: 0, kyhieu: 0, 'spatial-pip': 0, 'spatial-near': 0 };
  for (const r of reportSchemes) {
    const bc = r.byConfidence || {};
    for (const k of Object.keys(byConfidence)) byConfidence[k] += Number(bc[k]) || 0;
  }
  const sorted = [...reportSchemes].sort((a, b) => (b.need - a.need) || String(a.slug).localeCompare(String(b.slug), 'vi'));
  return {
    generatedAt: new Date().toISOString(),
    note: 'Điền loại đất từ gisHue cho lô pending. Không sửa ánh xạ màu / không rebuild PMTiles. Cache thô ngoài repo.',
    summary: {
      needWithMapid: withMapid.reduce((n, s) => n + (s.lots || 0), 0),
      needWithoutMapid: noMapid.reduce((n, s) => n + (s.lots || 0), 0),
      needTotal: pendingSchemes.reduce((n, s) => n + (s.lots || 0), 0),
      schemesWithMapid: withMapid.length,
      schemesWithoutMapid: noMapid.length,
      filled,
      missing,
      byConfidence,
      errorSchemes,
      ran: workCount,
      doneSchemes: reportSchemes.filter((r) => r.done).length
    },
    noMapid: noMapid.map((s) => ({ slug: s.slug, lots: s.lots })),
    schemes: sorted
  };
}

async function main() {
  const args = parseArgs(process.argv);
  if (!fs.existsSync(args.pending)) {
    throw new Error(`Thiếu ${args.pending} — lấy từ origin/cursor/landtype-tt16-mapping-979d`);
  }
  const pending = JSON.parse(fs.readFileSync(args.pending, 'utf8'));
  let schemes = [...(pending.schemes || [])];
  if (args.only.length) schemes = schemes.filter((s) => args.only.includes(Number(s.mapid)));
  const withMapid = schemes.filter((s) => s.mapid != null);
  const noMapid = schemes.filter((s) => s.mapid == null);
  let work = args.limit > 0 ? withMapid.slice(0, args.limit) : withMapid;

  const doneMap = args.resume ? loadPartialReport(args.outJson) : new Map();
  if (doneMap.size) {
    const before = work.length;
    work = work.filter((s) => !doneMap.has(s.slug));
    console.log(`resume: bỏ qua ${before - work.length} đồ án đã xong; còn ${work.length}`);
  }

  fs.mkdirSync(args.cacheDir, { recursive: true });
  const reportSchemes = [...doneMap.values()];

  console.log(`pending schemes=${schemes.length}; withMapid=${withMapid.length}; chạy ${work.length}; cache=${args.cacheDir}`);

  for (const scheme of work) {
    const mapid = Number(scheme.mapid);
    const need = Number(scheme.lots) || 0;
    console.log(`\n# mapid ${mapid} | ${scheme.slug} | need ${need}`);
    const row = {
      slug: scheme.slug,
      mapid,
      linkGis: scheme.linkGis || `${HOST}/geditor.aspx?mapid=${mapid}`,
      need,
      filled: 0,
      missing: need,
      error: null,
      matchWays: {},
      byConfidence: {},
      gisTypes: {},
      lots: [],
      done: false
    };
    try {
      const localLots = await loadLocalPendingLots(scheme.slug);
      if (!localLots.length) console.log('  ! không đọc được lô pending local');
      else console.log(`  local pending ${localLots.length} (${localLots[0].source})`);

      const doc = await fetchSddAttrs(mapid, args.cacheDir);
      if (doc.error && !(doc.rows || []).length) {
        row.error = doc.error;
        console.log(`  ! ${doc.error}`);
      } else {
        let lots = localLots;
        let lotsSource = localLots.length ? localLots[0].source : '';
        // Không có bản local: lấy các hàng gisHue đang trống loại đất làm pending (cùng đồ án).
        if (!lots.length) {
          lots = [];
          for (const g of doc.rows || []) {
            const typed = landTypeOf(g);
            if (usableLandType(typed.loai)) continue;
            lots.push({
              key: prop(g, ['malienket', 'objectid', 'madoituong', 'kyhieulodat']) || `gis-${lots.length}`,
              localLayer: '(trống)',
              objectid: prop(g, ['objectid', 'madoituong']),
              malienket: prop(g, ['malienket']),
              kyhieu: prop(g, ['kyhieulodat', 'solo', 'nhanbando', 'manhandang']),
              xy: xyOf(g),
              geometry: null,
              source: 'gisHue-empty'
            });
          }
          lotsSource = 'gisHue-empty';
          console.log(`  pending từ gisHue trống loại đất: ${lots.length}`);
        }
        if (!lots.length) {
          row.filled = 0;
          row.missing = need;
          row.error = 'không có lô pending local/gisHue';
          row.lots = [];
        } else {
          // Khi nguồn là gisHue-empty, chỉ khớp không gian/ký hiệu tới hàng ĐÃ có loại đất
          // (tránh id tự khớp vào chính hàng trống).
          const gisForMatch = lotsSource === 'gisHue-empty'
            ? (doc.rows || []).filter((g) => usableLandType(landTypeOf(g).loai))
            : (doc.rows || []);
          const matched = matchLots(lots, gisForMatch, need);
          row.filled = matched.matched;
          row.missing = Math.max(0, need - row.filled);
          row.matchWays = matched.matchWays;
          row.byConfidence = matched.byConfidence;
          row.gisTypes = Object.fromEntries([...matched.gisTypes.entries()].sort((a, b) => b[1] - a[1]));
          row.lots = matched.fills;
        }
      }
      console.log(`  → filled ${row.filled}/${need}; missing ${row.missing}; conf ${JSON.stringify(row.byConfidence)}`);
    } catch (err) {
      row.error = err.message || String(err);
      console.log(`  ! dừng đồ án: ${row.error}`);
    }
    row.done = true;
    reportSchemes.push(row);

    // Ghi tạm sau mỗi đồ án (resume được nếu đứt).
    const partial = buildReport(schemes, [
      ...reportSchemes,
      ...withMapid.filter((s) => !reportSchemes.some((r) => r.slug === s.slug)).map((s) => ({
        slug: s.slug, mapid: s.mapid, linkGis: s.linkGis, need: s.lots, filled: 0, missing: s.lots,
        error: 'chưa chạy', matchWays: {}, gisTypes: {}, lots: [], done: false
      })),
      ...noMapid.map((s) => ({
        slug: s.slug, mapid: null, linkGis: null, need: s.lots, filled: 0, missing: s.lots,
        error: 'không có mapid trong catalog', matchWays: {}, gisTypes: {}, lots: [], done: true
      }))
    ], work.length);
    writeOutputs(partial, args.outJson, args.outMd);
  }

  for (const scheme of withMapid) {
    if (reportSchemes.some((r) => r.slug === scheme.slug)) continue;
    reportSchemes.push({
      slug: scheme.slug,
      mapid: scheme.mapid,
      linkGis: scheme.linkGis,
      need: scheme.lots,
      filled: 0,
      missing: scheme.lots,
      error: 'chưa chạy (giới hạn --limit)',
      matchWays: {},
      gisTypes: {},
      lots: [],
      done: false
    });
  }
  for (const scheme of noMapid) {
    if (reportSchemes.some((r) => r.slug === scheme.slug)) continue;
    reportSchemes.push({
      slug: scheme.slug,
      mapid: null,
      linkGis: null,
      need: scheme.lots,
      filled: 0,
      missing: scheme.lots,
      error: 'không có mapid trong catalog',
      matchWays: {},
      gisTypes: {},
      lots: [],
      done: true
    });
  }

  const report = buildReport(schemes, reportSchemes, work.length);
  writeOutputs(report, args.outJson, args.outMd);
  console.log(`\n${JSON.stringify({
    wrote: [path.relative(repo, args.outJson), path.relative(repo, args.outMd)],
    ...report.summary
  }, null, 2)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
