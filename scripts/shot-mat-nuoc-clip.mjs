// Chụp trước/sau cắt mặt nước + Rú Chá màu công viên. Đóng Giới thiệu.
// --tag before|after  (before: pmtiles từ origin/main qua git show)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const tag = (() => {
  const i = process.argv.indexOf('--tag');
  return i >= 0 && process.argv[i + 1] ? String(process.argv[i + 1]) : 'after';
})();
const SHOT_DIR = fs.existsSync('/opt/cursor/artifacts')
  ? '/opt/cursor/artifacts'
  : path.join(root, 'artifacts');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const SITES = [
  {
    id: 'ru-cha',
    level: 'qhct',
    slug: 'qhct-trong-rung-ngap-man-ru-cha-c09cda81',
    lat: 16.5567,
    lng: 107.6072,
    z: 16,
    tile: 'public/data/qhct-tiles/qhct-trong-rung-ngap-man-ru-cha-c09cda81.pmtiles'
  },
  {
    id: 'vy-da-song-huong',
    level: 'qhpk',
    slug: 'qhpk-vy-da-1b5f0ef9',
    lat: 16.48,
    lng: 107.5994,
    z: 14,
    tile: 'public/data/qhpk-pilot/qhpk-vy-da-1b5f0ef9.pmtiles'
  },
  {
    id: 'huong-long-lots',
    level: 'qhpk',
    slug: 'qhpk-khu-do-thi-phia-bac-phuong-huong-long-phuong-an-hoa-phu-e3db3e41',
    lat: 16.4745,
    lng: 107.5415,
    z: 16,
    tile: 'public/data/qhpk-pilot/qhpk-khu-do-thi-phia-bac-phuong-huong-long-phuong-an-hoa-phu-e3db3e41.pmtiles'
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
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ].find((p) => fs.existsSync(p)) || null;
}

function pathToFileUrl(p) {
  const abs = path.resolve(p);
  return process.platform === 'win32' ? `file:///${abs.replace(/\\/g, '/')}` : `file://${abs}`;
}

async function loadChromium() {
  const candidate = path.join(root, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['i', '--no-save', 'playwright-core@1.49.1'], { cwd: root, stdio: 'inherit', shell: true });
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

function swapTilesFromMain() {
  const bak = {};
  for (const s of SITES) {
    const abs = path.join(root, s.tile);
    if (!fs.existsSync(abs)) continue;
    bak[s.tile] = fs.readFileSync(abs);
    const r = spawnSync('git', ['show', `origin/main:${s.tile}`], {
      cwd: root, encoding: 'buffer', maxBuffer: 40e6
    });
    if ((r.status || 0) === 0 && r.stdout && r.stdout.length) {
      fs.writeFileSync(abs, r.stdout);
    }
  }
  return bak;
}

function restore(bak) {
  for (const [rel, buf] of Object.entries(bak)) {
    fs.writeFileSync(path.join(root, rel), buf);
  }
}

const bak = tag === 'before' ? swapTilesFromMain() : null;
const server = await startServer();
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
const chromium = await loadChromium();
const browser = await chromium.launch({
  headless: true,
  executablePath: chromePath() || undefined,
  args: ['--hide-scrollbars']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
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
    } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.getElementById('overviewPanel')?.classList.add('hidden');
    document.body.classList.remove('intro-open', 'overview-open');
    const btn = document.getElementById('btnIntro');
    if (btn && btn.getAttribute('aria-pressed') === 'true') btn.click();
    document.getElementById('mapTitle')?.classList.add('is-dismissed');
    document.getElementById('btnTitleDismiss')?.click();
  });
  await page.waitForTimeout(800);

  for (const site of SITES) {
    if (await page.evaluate(() => document.body.classList.contains('right-collapsed'))) {
      await page.click('#axisDock [data-axis-dock="quyhoach"]');
    }
    const level = site.level === 'qhct' ? 'qhct' : 'qhpk';
    await page.locator('#qhLevelSelect').selectOption(level);
    await page.waitForFunction((lv) => document.body.dataset.level === lv, level);
    await page.evaluate((lv) => {
      const id = lv === 'qhct' ? 'chk_qhct' : 'chk_qhpk';
      const box = document.getElementById(id);
      if (box && !box.checked) box.click();
    }, level);
    await page.evaluate(async ({ lat, lng, z, slug, nameHint, id }) => {
      const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
      const { state } = await import('./js/state.js');
      const { QHCT_TILE_INDEX } = await import('./js/qhctTileIndex.js');
      const { QHPK_TILE_INDEX } = await import('./js/qhpkTileIndex.js');
      const row = [...(QHCT_TILE_INDEX || []), ...(QHPK_TILE_INDEX || [])].find((r) => r.slug === slug);
      const name = row?.name || nameHint || slug;
      state.lotProjects.clear();
      state.focusedProject = null;
      // Vỹ Dạ: không focus đồ án kẻo mask ngoài ranh che phần nước tràn (cần thấy trước/sau cắt).
      if (id !== 'vy-da-song-huong') state.lotProjects.add(name);
      else if (row?.name) state.lotProjects.add(row.name); // vẫn tick để vẽ lô, nhưng bỏ mask focus
      map.setView([lat, lng], z, { animate: false });
      refreshQhpkTiles();
      const { setLotOpacity } = await import('./js/tt16Symbols.js');
      setLotOpacity(1);
    }, { lat: site.lat, lng: site.lng, z: site.z, slug: site.slug, nameHint: site.id, id: site.id });
    await page.waitForTimeout(5000);
    const file = path.join(SHOT_DIR, `mat-nuoc-${site.id}-${tag}.png`);
    await page.screenshot({ path: file, fullPage: false });
    shots.push({ file, site: site.id, tag, bytes: fs.statSync(file).size });
    console.log(JSON.stringify(shots[shots.length - 1]));
  }
} finally {
  await browser.close();
  server.close();
  if (bak) restore(bak);
}
console.log(JSON.stringify({ ok: true, tag, shots }));
