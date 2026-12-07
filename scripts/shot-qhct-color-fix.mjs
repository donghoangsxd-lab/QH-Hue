// Chụp QHCT 1/500 trước/sau sửa màu. Desktop 1440×900, z17, đóng Giới thiệu.
//   node scripts/shot-qhct-color-fix.mjs [--tag before|after]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const tag = (() => {
  const i = process.argv.indexOf('--tag');
  return i >= 0 && process.argv[i + 1] ? String(process.argv[i + 1]) : 'shot';
})();
const SHOT_DIR = process.env.USERPROFILE
  ? path.join(process.env.USERPROFILE, 'cb55-shots')
  : path.join(root, 'artifacts', 'cb55-shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const TARGETS = [
  { slug: 'qhct-trong-rung-ngap-man-ru-cha-c09cda81', tag: 'ru-cha', z: 17 },
  { slug: 'qhct-khu-nha-o-an-dong-e03fe6e1', tag: 'an-dong', z: 17 },
  { slug: 'qhct-khu-do-thi-sinh-thai-thanh-thuy-93bfd064', tag: 'thanh-thuy', z: 17 }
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
      res.writeHead(404);
      res.end('not found');
      return;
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
    spawnSync('npm', ['i', '--no-save', 'playwright-core@1.49.1'], {
      cwd: root,
      stdio: 'inherit',
      shell: true
    });
  }
  const mod = await import(pathToFileUrl(path.join(root, 'node_modules', 'playwright-core', 'index.js')));
  return mod.chromium || mod.default.chromium;
}

function readIndex() {
  const text = fs.readFileSync(path.join(root, 'public/js/qhctTileIndex.js'), 'utf8');
  const m = text.match(/export const QHCT_TILE_INDEX = (\[[\s\S]*?\n\]);/);
  return m ? JSON.parse(m[1]) : [];
}

const userShot = path.join(process.env.USERPROFILE || '', 'dong-qhct500.png');
if (fs.existsSync(userShot)) {
  const dest = path.join(SHOT_DIR, `ru-cha-${tag}-user.png`);
  fs.copyFileSync(userShot, dest);
  console.log(JSON.stringify({ copiedUserShot: dest }));
}

const server = await startServer();
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
const chrome = chromePath();
const chromium = await loadChromium();
const browser = await chromium.launch({
  headless: true,
  executablePath: chrome || undefined,
  args: ['--hide-scrollbars']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const index = readIndex();
const shots = [];

try {
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.evaluate(async () => {
    if (navigator.serviceWorker) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch { /* ignore */ }
    document.getElementById('introOverlay')?.remove();
    document.getElementById('overviewPanel')?.classList.add('hidden');
    document.body.classList.remove('intro-open', 'overview-open');
    const btn = document.getElementById('btnIntro');
    if (btn && btn.getAttribute('aria-pressed') === 'true') btn.click();
    document.getElementById('mapTitle')?.classList.add('is-dismissed');
    document.getElementById('btnTitleDismiss')?.click();
  });
  await page.waitForTimeout(800);
  if (await page.evaluate(() => document.body.classList.contains('right-collapsed'))) {
    await page.click('#axisDock [data-axis-dock="quyhoach"]');
  }
  await page.locator('#qhLevelSelect').selectOption('qhct');
  await page.waitForFunction(() => document.body.dataset.level === 'qhct');
  await page.evaluate(() => {
    const box = document.getElementById('chk_qhct');
    if (box && !box.checked) box.click();
  });
  await page.evaluate(async () => {
    const { setLotOpacity } = await import('./js/tt16Symbols.js');
    setLotOpacity(1);
    const opac = document.getElementById('lotOpacity');
    if (opac) {
      opac.value = '100';
      opac.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });

  for (const t of TARGETS) {
    const row = index.find((s) => s.slug === t.slug);
    if (!row) {
      console.log(JSON.stringify({ skip: t.slug, reason: 'not in index' }));
      continue;
    }
    const prep = await page.evaluate(async ({ name, bbox, z }) => {
      const { state } = await import('./js/state.js');
      const { projectLotsDrawn } = await import('./js/projectFiles.js');
      const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
      state.lotProjects.clear();
      state.focusedProject = null;
      state.lotProjects.add(name);
      const [w, s, e, n] = bbox;
      map.fitBounds([[s, w], [n, e]], { animate: false, padding: [40, 40] });
      if (z) map.setZoom(z, { animate: false });
      refreshQhpkTiles();
      return {
        drawn: projectLotsDrawn(name),
        lots: state.lotProjects.has(name),
        z: map.getZoom()
      };
    }, { name: row.name, bbox: row.bbox, z: t.z });
    console.log(JSON.stringify({ prep: t.slug, ...prep }));
    await page.waitForTimeout(5500);
    const out = path.join(SHOT_DIR, `${t.tag}-${tag}-z17.png`);
    await page.screenshot({ path: out, fullPage: false });
    shots.push(out);
    console.log(JSON.stringify({ shot: out, slug: t.slug, name: row.name, tag }));
  }
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify({ ok: true, shotDir: SHOT_DIR, shots }));
