// Chụp panel B mục 5 QHCT: trước (stub catalog backup) / sau (GCS cache-bust) + zoom đồ án mới.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = process.env.SHOT_DIR || path.join(root, 'artifacts');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const require = createRequire(import.meta.url);
const { loadGeeKey } = require('./build-chuyen-nganh.js');
loadGeeKey(root);
const gcs = require('../services/gcsWrite');

function planLevelOf(name) {
  const s = String(name || '');
  if (/^\s*(QHC(?![A-Z])|quy hoạch chung(\s|$))/i.test(s)) return 'QHC';
  if (/^\s*(\d+[.)]?\s+)?(điều chỉnh\s+)?(cục bộ\s+)?(QHCT(?![A-Z])|quy hoạch chi tiết)/i.test(s)
    && !/1\s*\/\s*2\.?000\b/.test(s)) return 'QHCT';
  return 'QHPK';
}

function pathToFileUrl(p) {
  const abs = path.resolve(p);
  if (process.platform === 'win32') return `file:///${abs.replace(/\\/g, '/')}`;
  return `file://${abs}`;
}

function chromePath() {
  const candidates = [
    process.env.EDGE_PATH,
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* cài tạm */ }
  const reuse = path.join(root, '..', 'QH-Hue-wt-20638', 'node_modules', 'playwright-core', 'index.js');
  if (fs.existsSync(reuse)) {
    const mod = await import(pathToFileUrl(reuse));
    return mod.chromium || mod.default.chromium;
  }
  const prefix = process.platform === 'win32'
    ? path.join(process.env.TEMP || 'C:\\Temp', 'qh-pw-core')
    : '/tmp';
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const inst = spawnSync(
      npmCmd,
      ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'],
      { stdio: 'inherit' }
    );
    if (inst.status) throw new Error('không cài được playwright-core');
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.pmtiles': 'application/octet-stream'
};

function md5File(file) {
  return crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex');
}

async function closeIntro(page) {
  await page.evaluate(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    const ov = document.getElementById('overviewModal');
    if (ov && !ov.hidden) document.getElementById('btnOverviewClose')?.click();
    document.getElementById('btnWhatsNewClose')?.click();
  });
}

async function openQhctPanel(page) {
  await page.evaluate(() => {
    if (document.body.classList.contains('right-collapsed')) {
      document.querySelector('#axisDock [data-axis-dock="quyhoach"]')?.click();
    }
  });
  await page.waitForTimeout(400);
  const onAxis = await page.evaluate(
    () => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === 'quyhoach'
  );
  if (!onAxis) {
    await page.locator('#layerMagTrack .is-current').click({ force: true });
    await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="quyhoach"]').click();
  }
  await page.locator('#qhLevelSelect').selectOption('qhct');
  await page.waitForFunction(() => document.body.dataset.level === 'qhct', null, { timeout: 30000 });
}

function startServer(getIndexPayload) {
  return http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      if (/getProjectIndex/.test(url.search)) {
        const doc = getIndexPayload();
        const body = JSON.stringify({
          v: 1,
          base: doc.base || null,
          migrated: !!doc.migrated,
          projects: doc.projects || []
        });
        res.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store'
        });
        res.end(body);
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ projects: [], wards: [], items: [], features: [] }));
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.join(pub, rel.replace(/^\//, ''));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('missing');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
}

const backupMeta = JSON.parse(fs.readFileSync(path.join(root, 'artifacts/_gcs-index-meta.json'), 'utf8'));
const beforeDoc = JSON.parse(fs.readFileSync(path.join(root, backupMeta.backupPath), 'utf8'));
const afterCur = await gcs.readJson('projects/index.json');
const afterDoc = afterCur.data;

function qhctCount(doc) {
  return (doc.projects || []).filter((p) => p && !p.deleted && planLevelOf(p.tenQH) === 'QHCT').length;
}

const counts = { before: qhctCount(beforeDoc), after: qhctCount(afterDoc) };
fs.writeFileSync(path.join(SHOT_DIR, '_qhct-panel-counts.json'), JSON.stringify(counts, null, 2));

let mode = 'before';
const server = startServer(() => (mode === 'before' ? beforeDoc : afterDoc));
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
const chrome = chromePath();
if (!chrome) throw new Error('Thiếu Edge/Chrome');
const browser = await (await loadChromium()).launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});

async function shotPanel(tag) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(`${base}?fresh=1&v=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await closeIntro(page);
  await page.waitForTimeout(1200);
  await openQhctPanel(page);
  // chờ danh sách / đếm
  await page.waitForTimeout(2500);
  const label = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#planStaticRows .plan-group, #planStaticRows [data-level], #layerList .scheme-group, #schemeList .group-title, #layerMain .group-title')];
    const hit = rows.find((el) => /Quy hoạch chi tiết|QHCT/i.test(el.textContent || ''));
    return hit ? hit.textContent.trim().replace(/\s+/g, ' ').slice(0, 120) : '';
  });
  const panel = path.join(SHOT_DIR, `qhct-panel-${tag}.png`);
  await page.locator('#layerMain').screenshot({ path: panel }).catch(async () => {
    await page.screenshot({ path: panel, fullPage: false });
  });
  await context.close();
  return { file: panel, label, md5: md5File(panel) };
}

mode = 'before';
const beforeShot = await shotPanel('before');
mode = 'after';
const afterShot = await shotPanel('after');

// Zoom 1–2 đồ án mới
mode = 'after';
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(`${base}?fresh=1&lotTiles=1&v=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await closeIntro(page);
  await openQhctPanel(page);
  await page.waitForTimeout(1500);
  // Lộc Vĩnh + Quảng trường (20638) — bbox từ catalog after
  const targets = (afterDoc.projects || []).filter((p) => p && [20629, 20638].includes(Number(p.mapid)) && p.bbox);
  await page.evaluate(async (rows) => {
    const { map } = await import('./js/mapEngine.js');
    const b = rows[0]?.bbox;
    if (b && b.length === 4) {
      map.fitBounds([[b[1], b[0]], [b[3], b[2]]], { padding: [40, 40], animate: false, maxZoom: 15 });
    } else {
      map.setView([16.33, 108.015], 14, { animate: false });
    }
  }, targets);
  await page.waitForTimeout(4000);
  const mapShot = path.join(SHOT_DIR, 'qhct-map-new-projects.png');
  await page.locator('#mapArea').screenshot({ path: mapShot }).catch(async () => {
    await page.screenshot({ path: mapShot, fullPage: false });
  });
  await context.close();
  var mapInfo = { file: mapShot, md5: md5File(mapShot) };
}

await browser.close();
server.close();

const report = {
  counts,
  before: beforeShot,
  after: afterShot,
  map: mapInfo,
  md5Distinct: new Set([beforeShot.md5, afterShot.md5, mapInfo.md5]).size === 3
};
fs.writeFileSync(path.join(SHOT_DIR, '_qhct-shot-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (!report.md5Distinct) process.exit(1);
