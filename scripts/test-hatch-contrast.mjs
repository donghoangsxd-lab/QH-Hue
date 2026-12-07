// Tương phản pixel nét hoa văn vs nền ở slider 100% (đỏ, vàng, xanh).
// Chạy: node scripts/test-hatch-contrast.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const KEYS = [
  ['9-TM', 'đỏ'],
  ['O-HH', 'đỏ'],
  ['O-NO', 'vàng'],
  ['1-CV', 'xanh'],
  ['NN', 'xanh']
];

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('nf');
      return;
    }
    const type = path.extname(file) === '.js' ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8';
    res.writeHead(200, { 'content-type': type });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function pathToFileUrl(p) {
  const abs = path.resolve(p);
  return process.platform === 'win32' ? `file:///${abs.replace(/\\/g, '/')}` : `file://${abs}`;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* cài tạm */ }
  const prefix = path.join(process.env.TEMP || 'C:\\Temp', 'qh-pw-core');
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'],
      { stdio: 'inherit' });
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

const chrome = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
].find((p) => p && fs.existsSync(p));
if (!chrome) throw new Error('Không tìm thấy Chrome');

const server = await startServer();
const port = server.address().port;
const chromium = await loadChromium();
const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
let rows;
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  rows = await page.evaluate(async (keys) => {
    const { measureHatchContrast } = await import('./js/tt16Symbols.js');
    return keys.map(([key]) => measureHatchContrast(key));
  }, KEYS);
} finally {
  await browser.close();
  server.close();
}

for (let i = 0; i < KEYS.length; i += 1) {
  const [key, tone] = KEYS[i];
  const row = rows[i];
  assert.ok(row && row.considered >= 40, `${key} (${tone}) thiếu pixel nét: ${JSON.stringify(row)}`);
  assert.ok(row.strong >= 40, `${key} (${tone}) thiếu pixel tương phản ≥ 3: ${JSON.stringify(row)}`);
  assert.ok(row.maxContrast >= 3, `${key} (${tone}) maxContrast < 3: ${JSON.stringify(row)}`);
}
console.log(JSON.stringify({ ok: true, rows }, null, 2));
