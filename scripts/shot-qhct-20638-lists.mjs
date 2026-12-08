// Chụp danh sách QHCT (lọc/cuộn tới 20638) + QHPK (3 đồ án 1/2000). Đóng Giới thiệu trước.
//   node scripts/shot-qhct-20638-lists.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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

function schemeProjects() {
  const schemes = JSON.parse(fs.readFileSync(path.join(pub, 'data/chuyen-nganh/schemes.json'), 'utf8')).schemes || [];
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

function proxyLive(req, res, url) {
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
    for (const extra of schemeProjects()) {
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

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      proxyLive(req, res, url);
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
  const mod = await import(pathToFileUrl(path.join(root, 'node_modules', 'playwright-core', 'index.js')));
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

async function waitCatalog(page) {
  for (let i = 0; i < 80; i++) {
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
}

async function selectLevel(page, level) {
  await page.locator('#qhLevelSelect').selectOption(level);
  await page.waitForFunction((lv) => document.body.dataset.level === lv, level, { timeout: 30000 });
  await page.waitForFunction(() => {
    const box = document.getElementById('projectList');
    return box && box.querySelectorAll('.project-row').length >= 5;
  }, { timeout: 90000 });
  await page.waitForTimeout(800);
}

async function levelCount(page) {
  return page.evaluate(() => {
    const opt = document.querySelector('#qhLevelSelect option:checked')?.textContent?.trim() || '';
    const m = opt.match(/\((\d+)\)/);
    return { label: opt, count: m ? Number(m[1]) : document.querySelectorAll('#projectList .project-row').length };
  });
}

async function setSearch(page, q) {
  const sel = '#projectSearch';
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (el) {
      el.hidden = false;
      el.style.display = '';
    }
  }, sel);
  const input = page.locator(sel);
  if (await input.count()) {
    await input.fill('');
    await input.fill(q);
    await input.press('Enter');
    await page.waitForTimeout(600);
  }
}

async function clearSearch(page) {
  await setSearch(page, '');
}

async function focusRow(page, reSource) {
  const found = await page.evaluate((src) => {
    const re = new RegExp(src, 'i');
    const rows = [...document.querySelectorAll('#projectList .project-row')];
    const row = rows.find((r) => re.test(r.textContent || ''));
    if (!row) return false;
    row.scrollIntoView({ block: 'center' });
    row.classList.add('is-picked');
    return true;
  }, reSource);
  return found;
}

async function shotList(page, file) {
  const list = page.locator('#projectList');
  if (await list.count()) await list.screenshot({ path: file });
  else await page.screenshot({ path: file, fullPage: false });
}

const BEFORE = { qhct: 30, qhpk: 76 };
const report = { before: BEFORE, after: {} };

const server = await startServer();
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
const chromium = await loadChromium();
const browser = await chromium.launch({
  headless: true,
  executablePath: chromePath() || undefined,
  args: ['--hide-scrollbars']
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

try {
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await dismissIntro(page);
  await waitCatalog(page);
  await openQuyHoach(page);

  await selectLevel(page, 'qhct');
  const qhctFull = await levelCount(page);
  report.after.qhct = qhctFull.count;
  report.qhctLabel = qhctFull.label;

  // Ưu tiên tìm kiếm theo mã/tên 20638; fallback cuộn.
  await setSearch(page, '20638');
  let ok20638 = await focusRow(page, 'Quảng trường trung tâm|Trục trung tâm Khu du lịch|Khai triển khu vực Quảng trường');
  if (!ok20638) {
    await clearSearch(page);
    await setSearch(page, 'Quảng trường trung tâm');
    ok20638 = await focusRow(page, 'Quảng trường trung tâm|Khai triển|Trục trung tâm Khu du lịch');
  }
  if (!ok20638) {
    await clearSearch(page);
    ok20638 = await focusRow(page, 'Quảng trường trung tâm|Khai triển khu vực Quảng trường|Trục trung tâm Khu du lịch');
  }
  report.qhctHas20638 = ok20638;
  const qhctPath = path.join(OUT_DIR, 'qhct-20638-level.png');
  await page.waitForTimeout(300);
  await shotList(page, qhctPath);

  await clearSearch(page);
  await selectLevel(page, 'qhpk');
  const qhpkFull = await levelCount(page);
  report.after.qhpk = qhpkFull.count;
  report.qhpkLabel = qhpkFull.label;

  await setSearch(page, '1/2000');
  let hasThree = await page.evaluate(() => {
    const text = [...document.querySelectorAll('#projectList .project-row')].map((r) => r.textContent || '').join('\n');
    return {
      namGiao: /Đàn Nam Giao/i.test(text),
      vongCanh: /Vọng Cảnh/i.test(text),
      huongLong: /Hương Long/i.test(text)
    };
  });
  if (!(hasThree.namGiao && hasThree.vongCanh && hasThree.huongLong)) {
    await clearSearch(page);
    await setSearch(page, 'Nam Giao');
    await focusRow(page, 'Đàn Nam Giao');
    hasThree = await page.evaluate(() => {
      const text = [...document.querySelectorAll('#projectList .project-row')].map((r) => r.textContent || '').join('\n');
      return {
        namGiao: /Đàn Nam Giao/i.test(text),
        vongCanh: /Vọng Cảnh/i.test(text),
        huongLong: /Hương Long/i.test(text)
      };
    });
  }
  await focusRow(page, 'Đàn Nam Giao|Vọng Cảnh|Hương Long');
  report.qhpkHas2000 = hasThree;
  const qhpkPath = path.join(OUT_DIR, 'qhpk-20638-level.png');
  await page.waitForTimeout(300);
  await shotList(page, qhpkPath);

  report.delta = {
    qhct: report.after.qhct - report.before.qhct,
    qhpk: report.after.qhpk - report.before.qhpk
  };

  const mapCheck = await page.evaluate(async () => {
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
      return planLevelOf(name);
    }
    const hit = (state.projectCatalog || []).find((p) => Number(p.mapid) === 20638
      || p.slug === 'qhpk-khai-trien-khu-vuc-quang-truong-trung-tam-quang-truong-424d2f3f');
    const three = [20606, 20635, 19168].map((id) => {
      const p = (state.projectCatalog || []).find((x) => Number(x.mapid) === id);
      return { id, name: p?.tenQH || null, level: p ? levelOf(p) : null };
    });
    return {
      hit20638: hit ? { name: hit.tenQH, level: levelOf(hit) } : null,
      three
    };
  });
  report.mapCheck = mapCheck;
  fs.writeFileSync(path.join(OUT_DIR, 'qhct-20638-level-counts.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  console.log('wrote', qhctPath);
  console.log('wrote', qhpkPath);

  if (!report.qhctHas20638 && mapCheck.hit20638?.level !== 'QHCT') {
    throw new Error('không thấy/không xếp 20638 ở QHCT');
  }
  if (mapCheck.hit20638 && mapCheck.hit20638.level !== 'QHCT') {
    throw new Error(`20638 level=${mapCheck.hit20638.level}`);
  }
  if (mapCheck.three.some((t) => t.level && t.level !== 'QHPK')) {
    throw new Error(`3 mã 1/2000 chưa QHPK: ${JSON.stringify(mapCheck.three)}`);
  }
  if (!(hasThree.namGiao || hasThree.vongCanh || hasThree.huongLong)) {
    throw new Error('QHPK thiếu đồ án 1/2000 trên ảnh');
  }
  console.log('shot-qhct-20638-lists ok');
} finally {
  await browser.close();
  server.close();
}
