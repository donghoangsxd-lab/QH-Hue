// Bảng màu hoa văn TT16: nét đang vẽ phải khớp màu chuẩn (không tự làm sáng).
// Chạy: node scripts/test-hatch-contrast.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');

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
  rows = await page.evaluate(async () => {
    const { hatchColorAudit, TT16_STYLES } = await import('./js/tt16Symbols.js');
    const audit = hatchColorAudit();
    const religion = ['DT-TG', 'T-DTTG', 'C-DTTG'].map((k) => ({
      key: k,
      color: TT16_STYLES[k]?.color || null,
      hatchColor: TT16_STYLES[k]?.hatchColor || null
    }));
    return { audit, religion };
  });
} finally {
  await browser.close();
  server.close();
}

const bad = rows.audit.filter((r) => !r.ok);
console.log('ký hiệu | chuẩn TT16 | nét đang vẽ | nền');
for (const r of rows.audit) {
  console.log(`${r.key} | ${r.standard} | ${r.drawn} | ${r.fill}`);
}
assert.equal(bad.length, 0, `Màu nét lệch chuẩn: ${JSON.stringify(bad.slice(0, 8))}`);
for (const r of rows.religion) {
  assert.equal(String(r.color).toLowerCase(), '#7f0000', `${r.key} phải nâu ACI 16 #7f0000`);
}
// Không được còn API làm sáng tông.
const src = fs.readFileSync(path.join(root, 'public/js/tt16Symbols.js'), 'utf8');
assert.match(src, /tt16HatchColor/);
assert.match(src, /hatchColorAudit/);
assert.doesNotMatch(src, /255 - \(255 - c\) \* 0\.12/);
assert.doesNotMatch(src, /cssToUser\(2\)/);
assert.doesNotMatch(src, /cssToUser\(1\.8\)/);
assert.match(src, /cssToUser\(0\.35\)/);
console.log(JSON.stringify({ ok: true, symbols: rows.audit.length, religion: rows.religion }, null, 2));
