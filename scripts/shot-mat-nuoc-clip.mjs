// Chụp trước/sau cắt mặt nước + Rú Chá màu công viên. Đóng Giới thiệu.
// --tag before|after  (before: pmtiles từ origin/main qua git show; throw nếu lỗi)
// Ảnh → docs/screenshots/mat-nuoc-*.png (+ copy artifacts nếu có)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const tag = (() => {
  const i = process.argv.indexOf('--tag');
  return i >= 0 && process.argv[i + 1] ? String(process.argv[i + 1]) : 'after';
})();

const SHOT_DIR = path.join(root, 'docs', 'screenshots');
const ART_DIR = fs.existsSync('/opt/cursor/artifacts')
  ? '/opt/cursor/artifacts'
  : path.join(root, 'artifacts');
fs.mkdirSync(SHOT_DIR, { recursive: true });
fs.mkdirSync(ART_DIR, { recursive: true });

const SITES = [
  {
    id: 'vy-da-song-huong',
    level: 'qhpk',
    slug: 'qhpk-vy-da-1b5f0ef9',
    // Bờ đông Vỹ Dạ / sông Hương — thấy nước tràn ranh trước cắt
    lat: 16.4795,
    lng: 107.6038,
    z: 15,
    tile: 'public/data/qhpk-pilot/qhpk-vy-da-1b5f0ef9.pmtiles',
    needPair: true
  },
  {
    id: 'huong-long-lots',
    level: 'qhpk',
    slug: 'qhpk-khu-do-thi-phia-bac-phuong-huong-long-phuong-an-hoa-phu-e3db3e41',
    // Vùng có lô (không phải mặt nước trống)
    lat: 16.4825,
    lng: 107.554,
    z: 15,
    tile: 'public/data/qhpk-pilot/qhpk-khu-do-thi-phia-bac-phuong-huong-long-phuong-an-hoa-phu-e3db3e41.pmtiles',
    // Chỉ cần chứng minh sau cắt còn lô; tile không đổi so với main
    onlyAfter: true
  },
  {
    id: 'ru-cha',
    level: 'qhct',
    slug: 'qhct-trong-rung-ngap-man-ru-cha-c09cda81',
    lat: 16.5567,
    lng: 107.6072,
    z: 17,
    tile: 'public/data/qhct-tiles/qhct-trong-rung-ngap-man-ru-cha-c09cda81.pmtiles',
    needPair: true,
    legend: true
  }
];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json'
};

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ projects: [] }));
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('nf'); return;
    }
    const stat = fs.statSync(file);
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    const range = req.headers.range;
    if (range && /\.pmtiles$/i.test(file)) {
      const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 16383);
        res.writeHead(206, {
          'content-type': type,
          'content-length': String(end - start + 1),
          'content-range': `bytes ${start}-${end}/${stat.size}`,
          'accept-ranges': 'bytes'
        });
        fs.createReadStream(file, { start, end }).pipe(res);
        return;
      }
    }
    res.writeHead(200, {
      'content-type': type,
      'content-length': String(stat.size),
      'accept-ranges': 'bytes',
      'cache-control': 'no-store'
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
  return process.platform === 'win32' ? `file:///${abs.replace(/\\/g, '/')}` : `file://${abs}`;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* */ }
  const candidate = path.join(root, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['i', '--no-save', 'playwright-core@1.49.1'], { cwd: root, stdio: 'inherit', shell: true });
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

function shortSha1(buf) {
  return crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
}

function manifestKeyFromTile(tileRel) {
  // public/data/qhpk-pilot/x.pmtiles → qhpk-pilot/x.pmtiles
  return tileRel.replace(/^public\/data\//, '').replace(/\\/g, '/');
}

function patchManifestHashes(tileBufByRel) {
  const manPath = path.join(root, 'public/data/data-manifest.json');
  const jsPath = path.join(root, 'public/js/dataManifest.js');
  const man = JSON.parse(fs.readFileSync(manPath, 'utf8'));
  const target = man.files && typeof man.files === 'object' ? man.files : man;
  for (const [rel, buf] of Object.entries(tileBufByRel)) {
    const key = manifestKeyFromTile(rel);
    if (key in target) target[key] = shortSha1(buf);
    else if (man[key] != null) man[key] = shortSha1(buf);
  }
  fs.writeFileSync(manPath, `${JSON.stringify(man, null, 2)}\n`);
  // dataManifest.js: thay hash trong object export
  let js = fs.readFileSync(jsPath, 'utf8');
  for (const [rel, buf] of Object.entries(tileBufByRel)) {
    const key = manifestKeyFromTile(rel);
    const hash = shortSha1(buf);
    const re = new RegExp(`(['"\`]${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]\\s*:\\s*['"\`])[0-9a-f]{8,64}(['"\`])`, 'i');
    if (re.test(js)) js = js.replace(re, `$1${hash}$2`);
  }
  fs.writeFileSync(jsPath, js);
}

function swapTilesFromMain() {
  const bak = {};
  const swapped = {};
  for (const s of SITES) {
    const abs = path.join(root, s.tile);
    if (!fs.existsSync(abs)) throw new Error('missing tile ' + s.tile);
    bak[s.tile] = fs.readFileSync(abs);
    const r = spawnSync('git', ['show', `origin/main:${s.tile}`], {
      cwd: root, encoding: 'buffer', maxBuffer: 40e6
    });
    if ((r.status || 0) !== 0 || !r.stdout?.length) {
      throw new Error(`git show origin/main:${s.tile} failed status=${r.status}`);
    }
    fs.writeFileSync(abs, r.stdout);
    swapped[s.tile] = r.stdout;
    console.log(JSON.stringify({ swapped: s.tile, bytes: r.stdout.length, sha1: shortSha1(r.stdout) }));
  }
  bak.__manifestJson = fs.readFileSync(path.join(root, 'public/data/data-manifest.json'));
  bak.__manifestJs = fs.readFileSync(path.join(root, 'public/js/dataManifest.js'));
  patchManifestHashes(swapped);
  return bak;
}

function restore(bak) {
  for (const [rel, buf] of Object.entries(bak)) {
    if (rel === '__manifestJson') {
      fs.writeFileSync(path.join(root, 'public/data/data-manifest.json'), buf);
      continue;
    }
    if (rel === '__manifestJs') {
      fs.writeFileSync(path.join(root, 'public/js/dataManifest.js'), buf);
      continue;
    }
    fs.writeFileSync(path.join(root, rel), buf);
  }
}

function md5File(p) {
  return crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex');
}

/** Đếm pixel bão hòa trên ảnh chụp (tránh canvas tile không getImageData được). */
async function pngLotSignal(page, file) {
  const b64 = fs.readFileSync(file).toString('base64');
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    const left = 380;
    const top = 40;
    const w = Math.max(200, img.width - left - 80);
    const h = Math.max(200, img.height - top - 80);
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, left, top, w, h, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    let vivid = 0;
    let total = 0;
    for (let i = 0; i < data.length; i += 32) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a < 40) continue;
      total += 1;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max - min > 28 && (g > 80 || b > 100 || r > 130)) vivid += 1;
    }
    return { vivid, total, ratio: total ? vivid / total : 0, w, h };
  }, b64);
}

const bak = tag === 'before' ? swapTilesFromMain() : null;
const server = await startServer();
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
const chromium = await loadChromium();
const browser = await chromium.launch({
  headless: true,
  executablePath: chromePath() || undefined,
  args: ['--hide-scrollbars', '--no-sandbox', '--disable-dev-shm-usage']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const shots = [];

try {
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(`${base}?shot=${tag}&nocache=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000
  });
  await page.evaluate(async () => {
    if (navigator.serviceWorker) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.getElementById('overviewPanel')?.classList.add('hidden');
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('intro-open', 'overview-open');
    const btn = document.getElementById('btnIntro');
    if (btn && btn.getAttribute('aria-pressed') === 'true') btn.click();
    document.getElementById('mapTitle')?.classList.add('is-dismissed');
    document.getElementById('btnTitleDismiss')?.click();
  });
  await page.waitForTimeout(1000);

  if (await page.evaluate(() => document.body.classList.contains('right-collapsed'))) {
    await page.click('#axisDock [data-axis-dock="quyhoach"]');
    await page.waitForFunction(() => !document.body.classList.contains('right-collapsed'));
  }
  const onAxis = await page.evaluate(
    () => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === 'quyhoach'
  );
  if (!onAxis) {
    await page.locator('#layerMagTrack .is-current').click({ force: true });
    await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="quyhoach"]').click();
  }

  await page.evaluate(async () => {
    const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
    const { setLotOpacity } = await import('./js/tt16Symbols.js');
    window.__qhMap = map;
    window.__qhRefresh = refreshQhpkTiles;
    setLotOpacity(1);
  });

  for (const site of SITES) {
    if (site.onlyAfter && tag === 'before') {
      console.log(JSON.stringify({ skip: site.id, tag }));
      continue;
    }
    const level = site.level === 'qhct' ? 'qhct' : 'qhpk';
    await page.locator('#qhLevelSelect').selectOption(level);
    await page.waitForFunction((lv) => document.body.dataset.level === lv, level);
    await page.evaluate((lv) => {
      const id = lv === 'qhct' ? 'chk_qhct' : 'chk_qhpk';
      const box = document.getElementById(id);
      if (box && !box.checked) box.click();
    }, level);

    // QHPK: không focus — lazy hiện lô trong khung (thấy nước ngoài ranh). QHCT: tick lotProjects, không mask.
    const schemeName = await page.evaluate(async ({ lat, lng, z, level, slug }) => {
      const { state } = await import('./js/state.js');
      const { QHCT_TILE_INDEX } = await import('./js/qhctTileIndex.js');
      const { QHPK_TILE_INDEX } = await import('./js/qhpkTileIndex.js');
      state.lotProjects.clear();
      state.focusedProject = null;
      state.showProjects = true;
      const row = [...(QHCT_TILE_INDEX || []), ...(QHPK_TILE_INDEX || [])].find((r) => r.slug === slug);
      if (row?.name) state.lotProjects.add(row.name);
      window.__qhMap.setView([lat, lng], z, { animate: false });
      window.__qhMap.fire('moveend');
      window.__qhRefresh?.();
      return row?.name || null;
    }, { lat: site.lat, lng: site.lng, z: site.z, level, slug: site.slug });

    // Tick đúng dòng catalog nếu có
    if (schemeName) {
      await page.evaluate((name) => {
        const rows = [...document.querySelectorAll('#projectList .project-row, #projectList label, #projectList [data-tenqh]')];
        const hit = rows.find((el) => (el.textContent || '').includes(name) || el.getAttribute('data-tenqh') === name);
        if (!hit) return;
        const chk = hit.querySelector('input[type=checkbox]')
          || hit.closest('.project-row')?.querySelector('input[type=checkbox]');
        if (chk && !chk.checked) chk.click();
      }, schemeName);
    }

    if (site.legend) {
      await page.evaluate(() => {
        document.getElementById('btnDockLegend')?.click();
        const fold = document.getElementById('legendFold');
        if (fold) fold.hidden = false;
        document.body.classList.remove('legend-collapsed');
      });
    }

    // Chờ hết «Đang tải…» rồi có canvas lô đã tô (không chỉ node trống)
    await page.waitForFunction(() => {
      const n = document.getElementById('dataLoadNotice');
      if (n && n.offsetParent && getComputedStyle(n).opacity !== '0' && !n.hidden) return false;
      const fills = [...document.querySelectorAll('.qhpk-tile-fill')];
      if (fills.length < 4) return false;
      // Ít nhất một canvas có pixel alpha
      for (const c of fills.slice(0, 12)) {
        try {
          const ctx = c.getContext('2d', { willReadFrequently: true });
          if (!ctx || !c.width) continue;
          const d = ctx.getImageData(0, 0, Math.min(64, c.width), Math.min(64, c.height)).data;
          for (let i = 3; i < d.length; i += 16) if (d[i] > 40) return true;
        } catch { /* */ }
      }
      return false;
    }, { timeout: 180000 });
    await page.waitForTimeout(2500);
    await page.evaluate(() => window.__qhRefresh?.());
    await page.waitForTimeout(2000);
    // Banner còn thì đợi thêm
    await page.waitForFunction(() => {
      const n = document.getElementById('dataLoadNotice');
      return !n || n.hidden || !n.offsetParent || getComputedStyle(n).opacity === '0';
    }, { timeout: 60000 }).catch(() => {});

    const name = `mat-nuoc-${site.id}-${tag}.png`;
    const file = path.join(SHOT_DIR, name);
    await page.screenshot({ path: file, fullPage: false });
    const fills = await page.evaluate(() => document.querySelectorAll('.qhpk-tile-fill').length);
    const signal = await pngLotSignal(page, file);
    signal.fills = fills;
    console.log(JSON.stringify({ site: site.id, tag, schemeName, signal }));
    if (fills < 1) {
      throw new Error(`shot ${site.id}-${tag}: chưa có .qhpk-tile-fill (lô chưa vẽ)`);
    }
    fs.copyFileSync(file, path.join(ART_DIR, name));
    const hash = md5File(file);
    shots.push({ file, site: site.id, tag, bytes: fs.statSync(file).size, md5: hash, signal, schemeName });
    console.log(JSON.stringify(shots[shots.length - 1]));
  }
} finally {
  await browser.close();
  server.close();
  if (bak) restore(bak);
}

console.log(JSON.stringify({ ok: true, tag, shots }, null, 2));
