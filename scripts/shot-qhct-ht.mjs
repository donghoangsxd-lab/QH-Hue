// Chụp lớp hiện trạng SDĐ của đồ án QHCT (không trộn vào tile QH).
//   node scripts/shot-qhct-ht.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = fs.existsSync('C:/opt/cursor/artifacts')
  ? 'C:/opt/cursor/artifacts'
  : (fs.existsSync('/opt/cursor/artifacts') ? '/opt/cursor/artifacts' : path.join(root, 'artifacts'));
fs.mkdirSync(SHOT_DIR, { recursive: true });

const TARGET = {
  slug: 'qhct-khu-dan-cu-ha-cang-thi-tran-phong-dien-8383a718',
  tag: 'ht-ha-cang',
  z: 15
};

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

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      // Phục vụ pack HT local từ data/qhct-src khi GCS mock
      const m = /^\/gcs\/projects\/([^/]+)\/(hien-trang|su-dung-dat|ranh-gioi)\.json$/.exec(url.pathname);
      if (m) {
        const file = path.join(root, 'data/qhct-src', decodeURIComponent(m[1]), `${m[2]}.json`);
        if (fs.existsSync(file)) {
          const body = fs.readFileSync(file);
          res.writeHead(200, { 'content-type': 'application/json', 'content-length': body.length });
          res.end(body);
          return;
        }
      }
      if (url.pathname.includes('projects/index')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ v: 1, projects: [] }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ projects: [] }));
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      // Fallback data/chuyen-nganh từ repo (symlink có thể gãy trên Windows)
      const dataRel = rel.replace(/^\//, '');
      const alt = path.normalize(path.join(root, dataRel));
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
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, 'content-length': String(stat.size), 'accept-ranges': 'bytes' });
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
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome'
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

function readIndex() {
  const text = fs.readFileSync(path.join(root, 'public/js/qhctTileIndex.js'), 'utf8');
  const m = text.match(/export const QHCT_TILE_INDEX = (\[[\s\S]*?\n\]);/);
  return m ? JSON.parse(m[1]) : [];
}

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
  await page.evaluate(() => {
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    const btn = document.getElementById('btnIntro');
    if (btn && btn.getAttribute('aria-pressed') === 'true') btn.click();
  });
  await page.waitForTimeout(800);
  if (await page.evaluate(() => document.body.classList.contains('right-collapsed'))) {
    await page.click('#axisDock [data-axis-dock="quyhoach"]');
  }
  await page.locator('#qhLevelSelect').selectOption('qhct');
  await page.waitForFunction(() => document.body.dataset.level === 'qhct');

  const row = readIndex().find((s) => s.slug === TARGET.slug);
  if (!row) throw new Error(`thiếu ${TARGET.slug} trong tile index`);

  await page.evaluate(async ({ name, slug, bbox, z }) => {
    const { setViewMode } = await import('./js/planMap.js');
    setViewMode('HT');
    const { state } = await import('./js/state.js');
    state.lotProjects.clear();
    state.lotProjects.add(name);
    state.hiddenProjectLayers.delete(`${name}|hien-trang`);
    state.showLand = true;
    const { map, refreshQhpkTiles, syncLots } = await import('./js/mapEngine.js');
    const [w, s, e, n] = bbox;
    map.fitBounds([[s, w], [n, e]], { animate: false, padding: [40, 40] });
    if (z) map.setZoom(z, { animate: false });
    // Ép nạp HT qua catalog giả nếu API trống
    const cat = state.projectCatalog || [];
    if (!cat.some((p) => p && p.slug === slug)) {
      state.projectCatalog.push({
        tenQH: name,
        slug,
        dir: true,
        saved: Date.now(),
        bbox,
        wards: []
      });
    }
    if (typeof syncLots === 'function') await syncLots({ force: true });
    refreshQhpkTiles();
  }, { name: row.name, slug: TARGET.slug, bbox: row.bbox, z: TARGET.z });

  await page.waitForTimeout(4000);
  const out = path.join(SHOT_DIR, `qhct-${TARGET.tag}.png`);
  await page.screenshot({ path: out, fullPage: false });
  const local = path.join(root, 'artifacts', `qhct-${TARGET.tag}.png`);
  fs.copyFileSync(out, local);
  console.log(JSON.stringify({ shot: out, local, slug: TARGET.slug, name: row.name }));
} finally {
  await browser.close();
  server.close();
}
