// CI: mọi PMTiles/JSON trong manifest phải khớp hash nội dung; file mới trên đĩa phải có trong manifest.
// Text: hash sau chuẩn hóa LF (khớp blob git / Cloudflare dù worktree Windows CRLF).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeNewlines, EXTERNAL_GCS_FILES } from './build-data-manifest.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataRoot = path.join(root, 'public', 'data');
const HASH_LEN = 12;
const TEXT_DATA = /\.(json|geojson|csv|txt)$/i;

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
  let buf = fs.readFileSync(abs);
  if (TEXT_DATA.test(abs)) buf = normalizeNewlines(buf);
  return crypto.createHash('sha1').update(buf).digest('hex').slice(0, HASH_LEN);
}

const doc = JSON.parse(fs.readFileSync(path.join(dataRoot, 'data-manifest.json'), 'utf8'));
assert.equal(doc.algo, 'sha1');
assert.equal(doc.hexLen, HASH_LEN);
assert.ok(doc.files && typeof doc.files === 'object');
assert.match(String(doc.note || ''), /LF|chuẩn hóa|chuan hoa/i);

const js = fs.readFileSync(path.join(root, 'public', 'js', 'dataManifest.js'), 'utf8');
assert.match(js, /export const DATA_MANIFEST/);
assert.match(js, /export function dataAssetVersion/);
assert.match(js, /export function withDataVersion/);

const onDisk = walkPmtiles(dataRoot).map(relPosix);
for (const rel of [
  'whats-new.json',
  'qhpk-overlaps.json',
  'chuyen-nganh/index.json',
  'chuyen-nganh/schemes.json'
]) {
  if (fs.existsSync(path.join(dataRoot, rel))) onDisk.push(rel);
}

const missing = onDisk.filter((rel) => !doc.files[rel]);
assert.equal(missing.length, 0, `Thiếu trong manifest (chạy node scripts/build-data-manifest.mjs): ${missing.slice(0, 8).join(', ')}`);

const stale = [];
const external = EXTERNAL_GCS_FILES || {};
for (const [rel, expect] of Object.entries(doc.files)) {
  if (Object.prototype.hasOwnProperty.call(external, rel)) {
    assert.equal(expect, external[rel], `GCS external hash lệch: ${rel}`);
    continue;
  }
  const abs = path.join(dataRoot, rel);
  assert.ok(fs.existsSync(abs), `manifest trỏ file không tồn tại: ${rel}`);
  const got = hashFile(abs);
  if (got !== expect) stale.push(`${rel}: manifest=${expect} disk=${got}`);
}
assert.equal(stale.length, 0, `Hash lệch (quên build-data-manifest sau rebuild):\n${stale.slice(0, 12).join('\n')}`);
for (const rel of Object.keys(external)) {
  assert.equal(doc.files[rel], external[rel], `Thiếu EXTERNAL_GCS trong manifest: ${rel}`);
}

// Đổi nội dung giả → hash khác (không ghi đĩa).
const sample = onDisk.find((r) => /\.pmtiles$/i.test(r)) || onDisk[0];
const sampleAbs = path.join(dataRoot, sample);
const real = hashFile(sampleAbs);
const twisted = crypto.createHash('sha1').update(Buffer.concat([fs.readFileSync(sampleAbs), Buffer.from('x')])).digest('hex').slice(0, HASH_LEN);
assert.notEqual(real, twisted);

// CRLF trên đĩa không được làm lệch hash text so với bản LF (git/CF).
const wn = onDisk.find((r) => /\.json$/i.test(r));
if (wn) {
  const raw = fs.readFileSync(path.join(dataRoot, wn));
  const lf = normalizeNewlines(raw);
  const crlf = Buffer.from(lf.toString('utf8').replace(/\n/g, '\r\n'), 'utf8');
  const hLf = crypto.createHash('sha1').update(normalizeNewlines(lf)).digest('hex').slice(0, HASH_LEN);
  const hCrlf = crypto.createHash('sha1').update(normalizeNewlines(crlf)).digest('hex').slice(0, HASH_LEN);
  assert.equal(hLf, hCrlf, 'hash text phải giống nhau sau chuẩn hóa LF dù input CRLF');
  assert.equal(doc.files[wn], hLf);
}

console.log(`test-data-manifest ok (${Object.keys(doc.files).length} file)`);
