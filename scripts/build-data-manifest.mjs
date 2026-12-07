#!/usr/bin/env node
// Sinh hash nội dung (sha1, 12 hex) cho PMTiles + JSON dữ liệu trong public/data.
// Chạy sau mỗi lần rebuild tile/JSON: node scripts/build-data-manifest.mjs
// Ghi: public/data/data-manifest.json + public/js/dataManifest.js
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataRoot = path.join(root, 'public', 'data');
const HASH_LEN = 12;
const CHUNK = 1024 * 1024;

/** JSON cố định cần ?v= theo nội dung (không gắn SHELL_V/GBA_V). */
const EXTRA_JSON = [
  'whats-new.json',
  'qhpk-overlaps.json',
  'chuyen-nganh/index.json',
  'chuyen-nganh/schemes.json'
];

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

function hashFile(abs) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    const stream = fs.createReadStream(abs, { highWaterMark: CHUNK });
    stream.on('data', (buf) => h.update(buf));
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

  const doc = {
    algo: 'sha1',
    hexLen: HASH_LEN,
    note: 'Hash toàn bộ nội dung file (stream). Đổi nội dung → đổi ?v=. Không dùng size+mtime.',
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

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
