// Chụp toàn màn hình trục B: (a) QHCT + tìm 20638; (b) QHPK + tìm 1/2000.
// Đóng Giới thiệu; hiện rõ #qhLevelSelect kèm số đếm. So với main hiện tại.
//   node scripts/shot-qhct-20638-lists.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { axisBrowseLevel, isScale2000Text } from './scheme-level.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const OUT_DIR = path.join(root, 'docs/screenshots');
fs.mkdirSync(OUT_DIR, { recursive: true });

const LIVE_ORIGIN = 'https://qh-hue.donghoangsxd.workers.dev';
const EXTRA_MAPIDS = new Set([20638, 20606, 20635, 19168]);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.geojson': 'application/geo+json',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json'
};

function schemeProjects(schemesPath) {
  const schemes = JSON.parse(fs.readFileSync(schemesPath, 'utf8')).schemes || [];
  return schemes.filter((s) => EXTRA_MAPIDS.has(Number(s.mapid))).map((s) => ({
    tenQH: s.name,
    slug: s.slug,
    mapid: Number(s.mapid),
    tenRutGon: s.name,
    lands: 1,
    infra: 0,
    dir: true,
    bbox: null,
    boundary: null
  }));
}

function proxyLive(req, res, url, schemesPath) {
  const target = new URL(url.pathname + url.search, LIVE_ORIGIN);
  const isIndex = /action=getProjectIndex\b/.test(url.search || '');
  fetch(target, { method: req.method, headers: { accept: req.headers.accept || '*/*' } }).then(async (up) => {
    const headers = { 'content-type': up.headers.get('content-type') || 'application/octet-stream' };
    if (!isIndex) {
      res.writeHead(up.status, headers);
      res.end(Buffer.from(await up.arrayBuffer()));
      return;
    }
    let data = { projects: [], base: '' };
    try { data = JSON.parse(Buffer.from(await up.arrayBuffer()).toString('utf8')); } catch { /* keep */ }
    const list = Array.isArray(data.projects) ? data.projects.slice() : [];
    const has = (slug, mapid) => list.some((p) =>
      (slug && p.slug === slug) || (mapid != null && Number(p.mapid) === Number(mapid))
    );
    for (const extra of schemeProjects(schemesPath)) {
      if (!has(extra.slug, extra.mapid)) list.push(extra);
    }
    const body = Buffer.from(JSON.stringify({ ...data, projects: list }), 'utf8');
    res.writeHead(200, { 'content-type': 'application/json', 'content-length': body.length });
    res.end(body);
  }).catch((err) => {
    res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(String(err && err.message || err));
  });
}

function startServer(schemesPath) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      proxyLive(req, res, url, schemesPath);
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      const alt = path.normalize(path.join(root, rel.replace(/^\//, '')));
      if (alt.startsWith(root) && fs.existsSync(alt) && fs.statSync(alt).isFile()) {
        const body = fs.readFileSync(alt);
        res.writeHead(200, {
          'content-type': TYPES[path.extname(alt)] || 'application/octet-stream',
          'content-length': body.length
        });
        res.end(body);
        return;
      }
      res.writeHead(404);
      res.end('not found');
      return;
    }
    const stat = fs.statSync(file);
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
      'content-length': String(stat.size),
      'accept-ranges': 'bytes'
    });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function chromePath() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  return [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ].find((p) => fs.existsSync(p)) || null;
}

function pathToFileUrl(p) {
  const abs = path.resolve(p);
  if (process.platform === 'win32') return `file:///${abs.replace(/\\/g, '/')}`;
  return `file://${abs}`;
}

async function loadChromium() {
  const candidate = path.join(root, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    spawnSync('npm', ['i', '--no-save', 'playwright-core@1.49.1'], { cwd: root, stdio: 'inherit', shell: true });
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

async function dismissIntro(page) {
  await page.evaluate(() => {
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    const btn = document.getElementById('btnIntro');
    if (btn && btn.getAttribute('aria-pressed') === 'true') btn.click();
  });
}

async function waitReady(page) {
  for (let i = 0; i < 90; i++) {
    const n = await page.evaluate(async () => {
      try {
        const { state } = await import('./js/state.js');
        const { schemeRecords } = await import('./js/facetStore.js');
        return {
          catalog: state.projectCatalog?.length || 0,
          schemes: (schemeRecords() || []).length
        };
      } catch {
        return { catalog: 0, schemes: 0 };
      }
    });
    if (n.catalog >= 80 && n.schemes >= 50) return n;
    await page.waitForTimeout(400);
  }
  throw new Error('catalog/schemes chưa đủ');
}

async function openQuyHoach(page) {
  if (await page.evaluate(() => document.body.classList.contains('right-collapsed'))) {
    await page.click('#axisDock [data-axis-dock="quyhoach"]');
  }
  await page.waitForSelector('#qhLevelSelect', { state: 'visible', timeout: 30000 });
  // Droplist cấp: mở rộng tạm để thấy đủ nhãn kèm (số đếm) trong ảnh.
  await page.evaluate(() => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.style.minWidth = '280px';
      sel.style.width = '280px';
      sel.style.fontSize = '13px';
    }
    const tools = document.getElementById('layerTools');
    if (tools) tools.style.minWidth = '320px';
  });
}

async function selectLevel(page, level) {
  await page.locator('#qhLevelSelect').selectOption(level);
  await page.waitForFunction((lv) => document.body.dataset.level === lv, level, { timeout: 30000 });
  await page.waitForTimeout(900);
}

async function levelLabel(page) {
  return page.evaluate(() => document.querySelector('#qhLevelSelect option:checked')?.textContent?.trim() || '');
}

async function setSearch(page, q) {
  // Ô tìm hiện trên #layerTools là #layerSearch (Enter mới lọc); #projectSearch ẩn.
  const input = page.locator('#layerSearch');
  await input.waitFor({ state: 'visible', timeout: 15000 });
  await input.fill('');
  await input.press('Enter');
  if (q) {
    await input.fill(q);
    await input.press('Enter');
  }
  await page.waitForTimeout(900);
}

async function rowTexts(page) {
  return page.evaluate(() => [...document.querySelectorAll('#projectList .project-row')]
    .map((r) => (r.textContent || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean));
}

async function axisCounts(page) {
  return page.evaluate(async () => {
    const { state } = await import('./js/state.js');
    const { planLevelOf } = await import('./js/generalPlan.js');
    const schemes = (await import('./js/facetStore.js')).schemeRecords?.() || [];
    const SCALE_2000 = /1\s*\/\s*2\.?000\b/;
    function levelOf(p) {
      const row = schemes.find((s) =>
        (p.slug && (s.slug === p.slug || s.catalogScheme === p.slug))
        || (p.mapid != null && Number(s.mapid) === Number(p.mapid))
      );
      const name = String(p.tenQH || '');
      const sName = String(row?.name || '');
      const scale = Number(row?.scale);
      if (planLevelOf(name) === 'QHC') return 'QHC';
      if (SCALE_2000.test(name) || SCALE_2000.test(sName)) return 'QHPK';
      if (scale === 500 && String(row?.level || '').toUpperCase() === 'QHCT') return 'QHCT';
      // Main (chưa có projectLevelFromCatalog schemes-win): chỉ planLevelOf + scale500 upgrade giống PR
      return planLevelOf(name);
    }
    const counts = { QHCT: 0, QHPK: 0, QHC: 0 };
    const names = { 20638: null, 20606: null, 20635: null, 19168: null };
    for (const p of state.projectCatalog || []) {
      const lv = levelOf(p);
      if (counts[lv] != null) counts[lv] += 1;
      const id = Number(p.mapid);
      if (names[id] !== undefined) names[id] = { tenQH: p.tenQH, level: lv, slug: p.slug };
      if (!names[20638] && /424d2f3f|Quảng trường trung tâm - Quảng trường biển/i.test(`${p.slug} ${p.tenQH}`)) {
        names[20638] = { tenQH: p.tenQH, level: lv, slug: p.slug };
      }
    }
    return { counts, names, catalog: (state.projectCatalog || []).length };
  });
}

/** Đếm main: planLevelOf + schemes.level thắng (không có quy tắc 1/2000 của PR). */
function countsLikeMain(schemesDoc, projects) {
  const schemes = schemesDoc.schemes || [];
  const bySlug = new Map(schemes.map((s) => [s.slug, s]));
  const byMap = new Map(schemes.map((s) => [Number(s.mapid), s]));
  const SCALE_2000 = /1\s*\/\s*2\.?000\b/;
  const QHC = /^\s*(QHC(?![A-Z])|quy hoạch chung(\s|$))/i;
  const QHCT = /^\s*(\d+[.)]?\s+)?(điều chỉnh\s+)?(cục bộ\s+)?(QHCT(?![A-Z])|quy hoạch chi tiết)/i;
  function planLevelOf(name) {
    const s = String(name || '');
    if (QHC.test(s)) return 'QHC';
    return QHCT.test(s) && !SCALE_2000.test(s) ? 'QHCT' : 'QHPK';
  }
  function levelMain(p) {
    const row = bySlug.get(p.slug) || byMap.get(Number(p.mapid));
    const lv = String(row?.level || '').toUpperCase();
    if (lv === 'QHCT' || lv === 'QHPK' || lv === 'QHC') return lv; // schemes thắng như PR cũ / main+schemes
    return planLevelOf(p.tenQH);
  }
  // Main thật: chưa có projectLevelFromCatalog schemes-win — chỉ planLevelOf
  function levelMainTrue(p) {
    return planLevelOf(p.tenQH);
  }
  const countsSchemesWin = { QHCT: 0, QHPK: 0, QHC: 0 };
  const countsPlanOnly = { QHCT: 0, QHPK: 0, QHC: 0 };
  for (const p of projects) {
    const a = levelMain(p);
    const b = levelMainTrue(p);
    if (countsSchemesWin[a] != null) countsSchemesWin[a] += 1;
    if (countsPlanOnly[b] != null) countsPlanOnly[b] += 1;
  }
  return { countsSchemesWin, countsPlanOnly };
}

const schemesOurs = JSON.parse(fs.readFileSync(path.join(pub, 'data/chuyen-nganh/schemes.json'), 'utf8'));
const schemesMain = JSON.parse(spawnSync('git', ['show', 'origin/main:public/data/chuyen-nganh/schemes.json'], {
  cwd: root, encoding: 'utf8'
}).stdout);

const fourNames = {};
for (const id of [20638, 20606, 20635, 19168]) {
  const s = schemesOurs.schemes.find((x) => Number(x.mapid) === id);
  fourNames[id] = s ? { name: s.name, level: s.level, scale: s.scale, slug: s.slug } : null;
}

const server = await startServer(path.join(pub, 'data/chuyen-nganh/schemes.json'));
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
const chromium = await loadChromium();
const browser = await chromium.launch({
  headless: true,
  executablePath: chromePath() || undefined,
  args: ['--hide-scrollbars']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

const report = {
  noteNumbering: 'Số trước tên (vd 31.) là idx+1 trong mảng projects toàn catalog, không phải thứ tự trong droplist cấp; số đếm droplist (vd QHCT (29)) mới là số đồ án cấp đó.',
  four: fourNames,
  before: null,
  after: null,
  shots: []
};

try {
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await dismissIntro(page);
  await waitReady(page);
  await openQuyHoach(page);

  // After counts from live catalog + our level rules
  const afterAxis = await axisCounts(page);
  report.after = {
    qhct: afterAxis.counts.QHCT,
    qhpk: afterAxis.counts.QHPK,
    labels: {},
    catalog: afterAxis.catalog,
    names: afterAxis.names
  };

  // Before = main schemes + planLevelOf (main chưa có schemes-win trong projectLayer)
  // Ước lượng: lấy catalog hiện tại + schemes main + planLevelOf
  const catalogProjects = await page.evaluate(async () => {
    const { state } = await import('./js/state.js');
    return (state.projectCatalog || []).map((p) => ({ tenQH: p.tenQH, slug: p.slug, mapid: p.mapid }));
  });
  // Trước (main): planLevelOf trên tên main (20638 = QHPK… → QHPK; 1/2000 → QHPK).
  const renamed = catalogProjects.map((p) => {
    const mid = Number(p.mapid);
    const mainRow = (schemesMain.schemes || []).find((s) => Number(s.mapid) === mid || s.slug === p.slug);
    if (!mainRow) return p;
    return { ...p, tenQH: mainRow.name, slug: mainRow.slug || p.slug, mapid: mainRow.mapid ?? p.mapid };
  });
  const mainEst = countsLikeMain(schemesMain, renamed);
  report.before = {
    qhct: mainEst.countsPlanOnly.QHCT,
    qhpk: mainEst.countsPlanOnly.QHPK,
    note: 'main hiện tại (planLevelOf + tên schemes main): 20638 QHPK; ba mã 1/2000 đã QHPK'
  };
  report.mainSchemesWinWouldBe = mainEst.countsSchemesWin;

  // (a) QHCT + #layerSearch theo tên (mapid không nằm trong textContent dòng)
  await selectLevel(page, 'qhct');
  report.after.labels.qhct = await levelLabel(page);
  let searchQhct = 'Quảng trường trung tâm';
  await setSearch(page, searchQhct);
  let rows = await rowTexts(page);
  if (!rows.some((t) => /Quảng trường|Khai triển/i.test(t))) {
    searchQhct = 'Khai triển';
    await setSearch(page, searchQhct);
    rows = await rowTexts(page);
  }
  // Chờ nhãn droplist đã paint (số đếm)
  await page.waitForFunction(() => /\(\d+\)/.test(document.querySelector('#qhLevelSelect option:checked')?.textContent || ''), { timeout: 10000 });
  const qhctPath = path.join(OUT_DIR, 'qhct-20638-level.png');
  await page.screenshot({ path: qhctPath, fullPage: false });
  report.shots.push({
    file: 'qhct-20638-level.png',
    level: await levelLabel(page),
    search: searchQhct,
    layerSearchValue: await page.inputValue('#layerSearch'),
    rows
  });
  const qhctMd5 = spawnSync('powershell', ['-NoProfile', '-Command', `(Get-FileHash '${qhctPath}' -Algorithm MD5).Hash`], { encoding: 'utf8' }).stdout.trim();

  // (b) QHPK + lọc 1/2000
  await setSearch(page, '');
  await selectLevel(page, 'qhpk');
  report.after.labels.qhpk = await levelLabel(page);
  await setSearch(page, '1/2000');
  rows = await rowTexts(page);
  const need = {
    namGiao: rows.some((t) => /Đàn Nam Giao/i.test(t)),
    vongCanh: rows.some((t) => /Vọng Cảnh/i.test(t)),
    huongLong: rows.some((t) => /Hương Long/i.test(t))
  };
  if (!(need.namGiao && need.vongCanh && need.huongLong)) {
    await setSearch(page, 'Nam Giao');
    rows = await rowTexts(page);
  }
  await page.waitForFunction(() => /\(\d+\)/.test(document.querySelector('#qhLevelSelect option:checked')?.textContent || ''), { timeout: 10000 });
  const qhpkPath = path.join(OUT_DIR, 'qhpk-20638-level.png');
  await page.screenshot({ path: qhpkPath, fullPage: false });
  report.shots.push({
    file: 'qhpk-20638-level.png',
    level: await levelLabel(page),
    search: '1/2000',
    layerSearchValue: await page.inputValue('#layerSearch'),
    rows: rows.slice(0, 12),
    has: need
  });
  const qhpkMd5 = spawnSync('powershell', ['-NoProfile', '-Command', `(Get-FileHash '${qhpkPath}' -Algorithm MD5).Hash`], { encoding: 'utf8' }).stdout.trim();

  report.hashes = { qhct: qhctMd5, qhpk: qhpkMd5 };
  report.delta = {
    qhct: report.after.qhct - report.before.qhct,
    qhpk: report.after.qhpk - report.before.qhpk
  };

  // axisBrowse check
  report.axisBrowse = {};
  for (const id of [20638, 20606, 20635, 19168]) {
    const s = fourNames[id];
    report.axisBrowse[id] = s
      ? axisBrowseLevel({ tenQH: s.name, schemeLevel: s.level, schemeScale: s.scale, schemeName: s.name })
      : null;
  }

  fs.writeFileSync(path.join(OUT_DIR, 'qhct-20638-level-counts.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));

  if (qhctMd5 && qhpkMd5 && qhctMd5 === qhpkMd5) throw new Error('hai ảnh trùng MD5');
  if (!report.shots[0].rows.some((t) => /Quảng trường|Khai triển/i.test(t))) {
    throw new Error('ảnh QHCT không thấy 20638');
  }
  if (!(need.namGiao || need.vongCanh || need.huongLong)) {
    throw new Error('ảnh QHPK thiếu 1/2000');
  }
  if (report.axisBrowse[20638] !== 'QHCT') throw new Error('20638 không QHCT');
  if ([20606, 20635, 19168].some((id) => report.axisBrowse[id] !== 'QHPK')) {
    throw new Error('3 mã 1/2000 không QHPK');
  }
  console.log('shot-qhct-20638-lists ok');
} finally {
  await browser.close();
  server.close();
}
