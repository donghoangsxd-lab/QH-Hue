// Bảng màu + hướng hoa văn TT16: nét đúng màu chuẩn; nền trắng khi có pattern; hướng khớp Mục 04.
// Chạy: node scripts/test-hatch-contrast.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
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

/** Giống test-bottom-dock / test-title-layout: ưu tiên import package, rồi /tmp (CI Linux). */
function playwrightPrefix() {
  if (process.env.PLAYWRIGHT_CORE_PREFIX) return process.env.PLAYWRIGHT_CORE_PREFIX;
  // CI outlines (ubuntu): /tmp; local Windows: os.tmpdir() + PLAYWRIGHT_CORE_PREFIX tuỳ chọn.
  return process.platform === 'win32' ? path.join(os.tmpdir(), 'qh-pw-core') : '/tmp';
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* chưa có trong node_modules (npm test chạy trước bước cài playwright) */ }
  const prefix = playwrightPrefix();
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  try {
    if (fs.existsSync(candidate)) {
      const mod = await import(pathToFileUrl(candidate));
      return mod.chromium || mod.default.chromium;
    }
  } catch { /* cài lại */ }
  fs.mkdirSync(prefix, { recursive: true });
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const inst = spawnSync(
    npmCmd,
    ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'],
    { stdio: 'inherit' }
  );
  if (inst.status) throw new Error('không cài được playwright-core');
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

function chromePath() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates = process.platform === 'win32'
    ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    ]
    : ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

const chrome = chromePath();
if (!chrome) throw new Error('Không tìm thấy Chrome (CHROME_PATH hoặc đường dẫn hệ thống)');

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
    const {
      hatchColorAudit,
      patternAxisAudit,
      TT16_STYLES,
      tt16SymbolStyle
    } = await import('./js/tt16Symbols.js');
    const audit = hatchColorAudit();
    const axis = patternAxisAudit();
    const religion = ['DT-TG', 'T-DTTG', 'C-DTTG'].map((k) => ({
      key: k,
      color: TT16_STYLES[k]?.color || null,
      hatchColor: TT16_STYLES[k]?.hatchColor || null
    }));
    const hhDetailed = tt16SymbolStyle('O-HH', null, 'DAT_O_Honhop_Nhomo', {
      scenario: 'QH', detailed: true, approved: true
    });
    const hhFlat = tt16SymbolStyle('O-HH', null, 'DAT_O_Honhop_Nhomo', {
      scenario: 'QH', detailed: false, approved: true
    });
    return { audit, axis, religion, hhDetailed, hhFlat };
  });
} finally {
  await browser.close();
  server.close();
}

const badColor = rows.audit.filter((r) => !r.ok);
console.log('ký hiệu | chuẩn TT16 | nét đang vẽ | nền');
for (const r of rows.audit) {
  console.log(`${r.key} | ${r.standard} | ${r.drawn} | ${r.fill}`);
}
assert.equal(badColor.length, 0, `Màu nét lệch chuẩn: ${JSON.stringify(badColor.slice(0, 8))}`);

const whiteFill = rows.audit.filter((r) => String(r.fill).toLowerCase() !== '#ffffff');
assert.equal(whiteFill.length, 0, `Nền hoa văn phải trắng: ${JSON.stringify(whiteFill.slice(0, 8))}`);

const badAxis = rows.axis.filter((r) => !r.ok);
console.log('pattern | expect | got | lengths');
for (const r of rows.axis) {
  console.log(`${r.patternKey} | ${r.expect} | ${r.got} | ${JSON.stringify(r.lengths)}`);
}
assert.equal(badAxis.length, 0, `Hướng pattern lệch mẫu: ${JSON.stringify(badAxis)}`);

for (const r of rows.religion) {
  assert.equal(String(r.color).toLowerCase(), '#7f0000', `${r.key} phải nâu ACI 16 #7f0000`);
}

assert.equal(String(rows.hhDetailed.fillColor).toLowerCase(), '#ffffff', 'O-HH phóng sát: nền trắng');
assert.equal(String(rows.hhDetailed.color).toLowerCase(), '#cc3200', 'O-HH phóng sát: viền ACI 22');
assert.ok(rows.hhDetailed.hatchPattern, 'O-HH phóng sát: có hatch');
assert.equal(String(rows.hhFlat.fillColor).toLowerCase(), '#cc3200', 'O-HH thu nhỏ: tô đặc màu ký hiệu');

const src = fs.readFileSync(path.join(root, 'public/js/tt16Symbols.js'), 'utf8');
assert.match(src, /tt16HatchColor/);
assert.match(src, /hatchColorAudit/);
assert.match(src, /patternAxisAudit/);
assert.match(src, /transposeTile/);
assert.match(src, /TT16_PATTERN_AXIS/);
assert.doesNotMatch(src, /255 - \(255 - c\) \* 0\.12/);
assert.doesNotMatch(src, /hatchHaloRgba/);
assert.doesNotMatch(src, /cssToUser\(0\.35\)/);
console.log(JSON.stringify({
  ok: true,
  symbols: rows.audit.length,
  axis: rows.axis.length,
  religion: rows.religion,
  rotated: ['C_HH']
}, null, 2));
