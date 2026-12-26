#!/usr/bin/env node
// Sinh hash nội dung (sha1, 12 hex) cho PMTiles + JSON dữ liệu trong public/data.
// Chạy sau mỗi lần rebuild tile/JSON: node scripts/build-data-manifest.mjs
// Ghi: public/data/data-manifest.json + public/js/dataManifest.js
// Text JSON/geojson/csv/txt: chuẩn hóa CRLF→LF trước khi hash (khớp blob git / Cloudflare).
// PMTiles: hash nguyên byte trên đĩa (nhị phân).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataRoot = path.join(root, 'public', 'data');
const HASH_LEN = 12;
const CHUNK = 1024 * 1024;
const TEXT_DATA = /\.(json|geojson|csv|txt)$/i;

/** JSON cố định cần ?v= theo nội dung (không gắn SHELL_V/GBA_V). */
const EXTRA_JSON = [
  'whats-new.json',
  'qhpk-overlaps.json',
  'cad-layer-names.json',
  'chuyen-nganh/index.json',
  'chuyen-nganh/schemes.json',
  'bridges/bridges.geojson',
  'bridges/bridges-sides.geojson',
  'bridges/bridges-flare.geojson',
  'bridges/bridges-summary.json',
  'nguon-nuoc/hanh-lang-vung.geojson',
  'nguon-nuoc/bo-hanh-lang.geojson',
  'nguon-nuoc/bo-sat-lo.geojson',
  'nguon-nuoc/moc.geojson',
  'gba/nguon-nuoc-canh-bao.json'
];

/**
 * PMTiles trên GCS (không nằm trong public/data) — hash lấy từ tên file.
 * Worker phục vụ /gcs/<key>. Giữ khi rebuild để MapLibre đọc bộ gộp.
 */
export const EXTERNAL_GCS_FILES = {
  'maplibre/qhc_10000.cc2804143e4d.pmtiles': 'cc2804143e4d',
  'maplibre/qhpk_2000.67b0087c7425.pmtiles': '67b0087c7425',
  'maplibre/qhct_500.7aa5fc4935c6.pmtiles': '7aa5fc4935c6',
  'maplibre/ranh_do_an.3d9a431a2e61.pmtiles': '3d9a431a2e61',
  /** GBA footprints VT (fc+f); chỉ trên GCS gs://hue-infra-data-us/gba/ */
  'gba/buildings-vt-d75e395a.pmtiles': '8b5f03ab860b'
};

function relPosix(abs) {
  return path.relative(dataRoot, abs).split(path.sep).join('/');
}

function walkPmtiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const abs = path.join(dir, name);
    const st = fs.statSync(abs);
    if (st.isDirectory()) walkPmtiles(abs, out);
    else if (/\.pmtiles$/i.test(name)) out.push(abs);
  }
  return out;
}

/** CRLF/CR → LF (khớp nội dung trong git và bản Cloudflare phục vụ). */
export function normalizeNewlines(buf) {
  const src = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const out = Buffer.allocUnsafe(src.length);
  let j = 0;
  for (let i = 0; i < src.length; i += 1) {
    const b = src[i];
    if (b === 0x0d) {
      if (i + 1 < src.length && src[i + 1] === 0x0a) i += 1;
      out[j++] = 0x0a;
    } else {
      out[j++] = b;
    }
  }
  return out.subarray(0, j);
}

function hashBuffer(buf) {
  return crypto.createHash('sha1').update(buf).digest('hex').slice(0, HASH_LEN);
}

function hashFile(abs) {
  if (TEXT_DATA.test(abs)) {
    return Promise.resolve(hashBuffer(normalizeNewlines(fs.readFileSync(abs))));
  }
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    const stream = fs.createReadStream(abs, { highWaterMark: CHUNK });
    stream.on('data', (chunk) => h.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(h.digest('hex').slice(0, HASH_LEN)));
  });
}

async function main() {
  const files = walkPmtiles(dataRoot);
  for (const rel of EXTRA_JSON) {
    const abs = path.join(dataRoot, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) files.push(abs);
  }
  files.sort((a, b) => relPosix(a).localeCompare(relPosix(b)));

  const filesMap = {};
  for (const abs of files) {
    const key = relPosix(abs);
    filesMap[key] = await hashFile(abs);
  }
  Object.assign(filesMap, EXTERNAL_GCS_FILES);

  const doc = {
    algo: 'sha1',
    hexLen: HASH_LEN,
    note: 'Text (json/geojson/csv/txt): hash sau chuẩn hóa LF (khớp git/Cloudflare). PMTiles: hash nguyên byte. maplibre/* trên GCS (EXTERNAL_GCS_FILES). Không dùng size+mtime.',
    generatedAt: new Date().toISOString(),
    count: Object.keys(filesMap).length,
    files: filesMap
  };

  const jsonPath = path.join(dataRoot, 'data-manifest.json');
  fs.writeFileSync(jsonPath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');

  const jsPath = path.join(root, 'public', 'js', 'dataManifest.js');
  const mapLiteral = JSON.stringify(filesMap, null, 2);
  const jsLines = [
    '// Sinh bởi scripts/build-data-manifest.mjs — không sửa tay.',
    '// SW: network-first (không cache-first vỏ). Client gắn ?v= theo hash từng file.',
    "export const DATA_MANIFEST_ALGO = 'sha1';",
    `export const DATA_MANIFEST = ${mapLiteral};`,
    '',
    'function normKey(hrefOrPath) {',
    "  let s = String(hrefOrPath || '').replace(/\\\\/g, '/');",
    '  try {',
    "    if (/^https?:/i.test(s) || s.startsWith('/')) {",
    "      const u = new URL(s, 'https://qh-hue.local');",
    '      s = u.pathname || s;',
    '    }',
    '  } catch { /* giữ chuỗi */ }',
    '  const m = s.match(/\\/data\\/(.+)$/i) || s.match(/(?:^|\\/)data\\/(.+)$/i);',
    '  if (m) s = m[1];',
    '  else {',
    '    const g = s.match(/\\/gcs\\/(.+)$/i) || s.match(/(?:^|\\/)gcs\\/(.+)$/i);',
    '    if (g) s = g[1];',
    '  }',
    "  return s.replace(/^\\.\\//, '');",
    '}',
    '',
    '/** Hash ngắn cho đường dẫn dưới public/data (vd qhpk-pilot/a.pmtiles). */',
    'export function dataAssetVersion(hrefOrPath) {',
    '  const key = normKey(hrefOrPath);',
    "  return DATA_MANIFEST[key] || '0';",
    '}',
    '',
    '/** Gắn ?v=<hash> theo manifest. */',
    'export function withDataVersion(href, base) {',
    "  const rootUrl = base || (typeof document !== 'undefined' ? document.baseURI : 'https://local.invalid/');",
    '  const u = new URL(href, rootUrl);',
    '  u.searchParams.set(\'v\', dataAssetVersion(u.pathname || href));',
    '  return u.href;',
    '}',
    ''
  ];
  fs.writeFileSync(jsPath, jsLines.join('\n'), 'utf8');
  console.log(`data-manifest: ${doc.count} file → ${path.relative(root, jsonPath)} + ${path.relative(root, jsPath)}`);
}

function isMainModule() {
  if (!process.argv[1]) return false;
  const a = path.resolve(process.argv[1]);
  const b = fileURLToPath(import.meta.url);
  return process.platform === 'win32'
    ? a.toLowerCase() === b.toLowerCase()
    : a === b;
}

if (isMainModule()) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
