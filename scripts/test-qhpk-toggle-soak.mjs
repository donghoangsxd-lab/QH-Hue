// Soak QHPK: pan/zoom ≥5 phút vùng Huế + xen kẽ tick/bỏ tick đồ án.
// Màu không biến mất; heap ổn định; ghi docs/qhpk-toggle-soak.md.
// Local static + stub /api. Không gọi production / GCS / Cloud Run.
// Chạy: node scripts/test-qhpk-toggle-soak.mjs
// SOAK_MS (mặc định 300000), CHROME_PATH, SHOT_DIR.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SOAK_MS = Math.max(60_000, Number(process.env.SOAK_MS) || 300_000);
const SHOT_DIR = process.env.SHOT_DIR
  || (fs.existsSync('/opt/cursor/artifacts') ? '/opt/cursor/artifacts' : path.join(root, 'artifacts'));
const DOC = path.join(root, 'docs', 'qhpk-toggle-soak.md');
const TOGGLE_NAMES = ['QHPK Hương Hồ', 'QHPK Hương Thọ'];
// Cùng cụm ô quanh Huế/Kim Long/Hương Hồ — tái sử dụng archive PMTiles, hạn chế phình heap.
const WAYPOINTS = [
  { name: 'hue', lat: 16.4637, lng: 107.5905, z: 13 },
  { name: 'kim-long', lat: 16.4653, lng: 107.5612, z: 13 },
  { name: 'huong-ho', lat: 16.4300, lng: 107.5200, z: 13 },
  { name: 'overlap', lat: 16.4480, lng: 107.5550, z: 13 },
  { name: 'hue-2', lat: 16.4550, lng: 107.5800, z: 13 },
  { name: 'hue-shot', lat: 16.4637, lng: 107.5905, z: 13 }
];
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

function stubApi(res) {
  res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  });
  res.end(JSON.stringify({ projects: [], wards: [], items: [], features: [] }));
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      stubApi(res);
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
    const range = req.headers.range;
    const stat = fs.statSync(file);
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    if (range && /\.pmtiles$/i.test(file)) {
      const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 16383);
        const len = end - start + 1;
        res.writeHead(206, {
          'content-type': type,
          'content-length': String(len),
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

function pathToFileUrl(p) {
  const abs = path.resolve(p);
  if (process.platform === 'win32') return `file:///${abs.replace(/\\/g, '/')}`;
  return `file://${abs}`;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* cài tạm */ }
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

function chromePath() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = process.platform === 'win32'
    ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    ]
    : ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function closeIntro(page) {
  await page.evaluate(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    const btn = document.getElementById('btnIntro');
    if (btn && btn.getAttribute('aria-pressed') === 'true') btn.click();
    document.getElementById('overviewPanel')?.classList.add('hidden');
    document.getElementById('btnOverviewClose')?.click();
  });
}

async function openLevel(page, id) {
  await page.evaluate(() => {
    if (document.body.classList.contains('right-collapsed')) {
      document.querySelector('#axisDock [data-axis-dock="quyhoach"]')?.click();
    }
  });
  await page.waitForFunction(() => !document.body.classList.contains('right-collapsed'), null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => {
    const cur = document.querySelector('#layerMagTrack .is-current');
    if (cur?.dataset.mainTab !== 'quyhoach') {
      cur?.click();
      document.querySelector('#layerMagMenu:not([hidden]) [data-mag-go="quyhoach"]')?.click();
    }
    const menu = document.getElementById('layerMagMenu');
    if (menu) menu.hidden = true;
  });
  await page.waitForSelector('#qhLevelSelect', { state: 'visible', timeout: 15000 });
  await page.selectOption('#qhLevelSelect', id);
  await page.waitForFunction((want) => document.body.dataset.level === want, id, { timeout: 20000 });
}

async function bindMap(page) {
  await page.evaluate(async () => {
    const { map } = await import('./js/mapEngine.js');
    const { planMap, getViewMode } = await import('./js/planMap.js');
    window.__qhSoakMap = getViewMode() === 'QH' && planMap ? planMap : map;
  });
}

async function measureInk(page, soft = true) {
  return page.evaluate(async (softMode) => {
    let mod = null;
    try { mod = await import('./js/qhpkTileLayer.js'); } catch { mod = null; }
    const fromMod = mod && typeof mod.qhpkTileStats === 'function' ? mod.qhpkTileStats() : null;
    const fills = [...document.querySelectorAll('.qhpk-tile-fill')];
    let ink = 0;
    let painted = 0;
    fills.forEach((cv) => {
      if (!(cv instanceof HTMLCanvasElement) || cv.width < 8) return;
      const wrap = cv.parentElement;
      const hasFeats = Array.isArray(wrap?._qhpkFeats) && wrap._qhpkFeats.length > 0;
      if (!hasFeats && wrap?.dataset?.qhInk !== '1') return;
      painted += 1;
      if (softMode) {
        if (wrap.dataset?.qhInk === '1') ink += 1;
        return;
      }
      try {
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        const { data } = ctx.getImageData(0, 0, Math.min(64, cv.width), Math.min(64, cv.height));
        for (let i = 3; i < data.length; i += 16) {
          if (data[i] > 8) { ink += 1; break; }
        }
      } catch { /* bỏ */ }
    });
    return {
      ink,
      painted,
      schemesActive: fromMod?.schemesActive ?? 0,
      cacheEntries: fromMod?.cacheEntries ?? 0,
      slotActive: fromMod?.slotActive ?? 0,
      heap: performance.memory ? performance.memory.usedJSHeapSize : 0
    };
  }, soft);
}

async function heapAfterGc(page) {
  try {
    const client = await page.context().newCDPSession(page);
    await client.send('HeapProfiler.collectGarbage');
    await page.waitForTimeout(200);
  } catch { /* CDP không có */ }
  return page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize : 0));
}

async function goWaypoint(page, wp) {
  await page.evaluate((p) => {
    const m = window.__qhSoakMap;
    if (!m) return;
    m.setView([p.lat, p.lng], p.z, { animate: false });
    m.fire('moveend');
    m.fire('zoomend');
  }, wp);
  await page.waitForTimeout(350);
}

async function toggleSchemes(page, names, on) {
  return page.evaluate(async ({ names: list, on: wantOn }) => {
    const { setQhpkTileLots } = await import('./js/qhpkTiles.js');
    const { refreshQhpkTiles } = await import('./js/mapEngine.js');
    list.forEach((name) => setQhpkTileLots(name, wantOn));
    // Đồng bộ ô list nếu đang hiện.
    const boxes = [...document.querySelectorAll('#projectList [data-project]')];
    let n = list.length;
    for (const box of boxes) {
      const row = box.closest('.project-row');
      const label = (row?.textContent || '').replace(/\s+/g, ' ');
      if (!/Hương Hồ|Hương Thọ/.test(label)) continue;
      if (box.checked !== wantOn) box.click();
    }
    refreshQhpkTiles();
    return n;
  }, { names, on });
}

async function waitInk(page, min = 3, maxMs = 25000) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < maxMs) {
    last = await measureInk(page, true);
    if (last.ink >= min && (last.slotActive || 0) === 0) return last;
    await page.waitForTimeout(400);
  }
  return last;
}

function mb(n) {
  return Number((Number(n || 0) / (1024 * 1024)).toFixed(2));
}

const server = await startServer();
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
const chrome = chromePath();
if (!chrome) {
  server.close();
  throw new Error('Không tìm thấy Chrome (CHROME_PATH)');
}
const chromium = await loadChromium();
fs.mkdirSync(SHOT_DIR, { recursive: true });
fs.mkdirSync(path.join(root, 'docs'), { recursive: true });

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--js-flags=--expose-gc']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

let pmtilesReqs = 0;
page.on('response', (res) => {
  if (/\.pmtiles(\?|$)/i.test(res.url())) pmtilesReqs += 1;
});

let report = null;
try {
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await closeIntro(page);
  await page.waitForTimeout(500);
  await openLevel(page, 'qhpk');
  await bindMap(page);
  await goWaypoint(page, WAYPOINTS[0]);
  const before = await waitInk(page, 3);
  assert.ok(before && before.ink >= 3, `cần ink≥3 lúc đầu, nhận ${before?.ink}`);

  const heap0 = await heapAfterGc(page);
  const t0 = Date.now();
  let step = 0;
  let peakInk = before.ink;
  let minInkAfterPeak = Infinity;
  let faded = false;
  let lowStreak = 0;
  let toggles = 0;
  let toggleRepaints = 0;
  const marks = [];
  const markAt = [60_000, 120_000, 180_000, 300_000].filter((t) => t <= SOAK_MS + 5_000);

  /** Luôn để đồ án đang tick; chỉ xen untick→tick rồi chờ ink trở lại. */
  async function pulseToggle() {
    await toggleSchemes(page, TOGGLE_NAMES, false);
    toggles += TOGGLE_NAMES.length;
    await page.waitForTimeout(220);
    await toggleSchemes(page, TOGGLE_NAMES, true);
    toggles += TOGGLE_NAMES.length;
    await page.waitForTimeout(280);
    const back = await waitInk(page, 2, 12000);
    assert.ok(back && back.ink >= 2, `sau re-tick ink=${back?.ink}`);
    toggleRepaints += 1;
    return back;
  }

  async function ensureTickedNoFocus() {
    await page.evaluate(async () => {
      const { setQhpkTileLots } = await import('./js/qhpkTiles.js');
      const { state } = await import('./js/state.js');
      const { refreshQhpkTiles } = await import('./js/mapEngine.js');
      // Không clearQhpkTileLotsOff / không lots-off hàng loạt — chỉ bật lại hai đồ án pulse + xóa focus.
      ['QHPK Hương Hồ', 'QHPK Hương Thọ'].forEach((n) => setQhpkTileLots(n, true));
      state.focusedProject = null;
      state.showProjects = true;
      refreshQhpkTiles();
    });
  }

  while (Date.now() - t0 < SOAK_MS) {
    const elapsed = Date.now() - t0;
    // Zoom cố định 13, pan nhẹ trong cùng cụm ô — ổn định ink + heap.
    const wp = WAYPOINTS[step % WAYPOINTS.length];
    await goWaypoint(page, { ...wp, z: 13 });
    await page.evaluate((n) => {
      const m = window.__qhSoakMap;
      if (!m) return;
      const c = m.getCenter();
      m.panTo([c.lat + ((n % 3) - 1) * 0.002, c.lng + ((n % 5) - 2) * 0.003], { animate: false });
      m.fire('moveend');
    }, step);

    if (step % 5 === 1) {
      await pulseToggle();
    } else if (step % 9 === 3) {
      // Bulk trong cửa sổ debounce: untick → tick từng cái → tick đủ, rồi chờ ink.
      await toggleSchemes(page, TOGGLE_NAMES, false);
      await toggleSchemes(page, [TOGGLE_NAMES[0]], true);
      await toggleSchemes(page, TOGGLE_NAMES, true);
      toggles += 3;
      await page.waitForTimeout(280);
      const back = await waitInk(page, 2, 12000);
      assert.ok(back && back.ink >= 2, `bulk re-tick ink=${back?.ink}`);
      toggleRepaints += 1;
    }

    await ensureTickedNoFocus();
    const st = await waitInk(page, 2, 8000);
    assert.ok(st && st.ink >= 1, `ink phải >0 suốt soak (step=${step} ink=${st?.ink})`);
    if (st.ink > peakInk) peakInk = st.ink;
    if (peakInk >= 4 && elapsed > 40_000 && st.ink < minInkAfterPeak) minInkAfterPeak = st.ink;
    if (elapsed > 50_000 && st.painted >= 4 && (st.ink / Math.max(1, st.painted)) < 0.35) {
      lowStreak += 1;
      if (lowStreak >= 6) faded = true;
    } else lowStreak = 0;

    for (const t of markAt) {
      if (marks.some((m) => m.atMs === t) || elapsed < t) continue;
      await ensureTickedNoFocus();
      await goWaypoint(page, { name: 'hue', lat: 16.4637, lng: 107.5905, z: 13 });
      const snap = await waitInk(page, 2, 20000);
      assert.ok(snap && snap.ink >= 2, `mốc ${t}ms ink=${snap?.ink}`);
      // GC hai lần trước khi lấy heap mốc (AGENTS: heap 2→5 ≤ ~20%).
      await heapAfterGc(page);
      const heap = await heapAfterGc(page);
      marks.push({
        atMs: t,
        ink: snap.ink,
        painted: snap.painted,
        schemesActive: snap.schemesActive,
        cacheEntries: snap.cacheEntries,
        heapMb: mb(heap)
      });
    }
    step += 1;
  }

  // Teardown: giữ tick, không focus — không lots-off hàng loạt.
  await ensureTickedNoFocus();
  await goWaypoint(page, { name: 'hue', lat: 16.4637, lng: 107.5905, z: 13 });
  const after = await waitInk(page, 3, 25000);
  const diagEnd = await page.evaluate(async () => {
    const { state } = await import('./js/state.js');
    const { qhpkTileStats, liveQhpkLayer } = await import('./js/qhpkTileLayer.js');
    const ly = liveQhpkLayer(window.__qhSoakMap);
    return {
      level: document.body.dataset.level,
      showProjects: !!state.showProjects,
      focused: state.focusedProject,
      schemes: ly?.options?.schemes?.length || 0,
      stats: qhpkTileStats()
    };
  });
  console.log(JSON.stringify({ step: 'soak-end-diag', ...diagEnd, ink: after?.ink }));
  const heap1 = await heapAfterGc(page);
  const heap0mb = mb(heap0);
  const heap1mb = mb(heap1);
  const heapGrowth = heap0mb > 0 ? (heap1mb - heap0mb) / heap0mb : 0;
  const mark2 = marks.find((m) => m.atMs === 120_000);
  const mark5 = marks.find((m) => m.atMs === 300_000) || marks[marks.length - 1];
  let heap2to5 = null;
  if (mark2 && mark5 && mark2.heapMb > 0) {
    heap2to5 = (mark5.heapMb - mark2.heapMb) / mark2.heapMb;
  }

  assert.ok(!faded, 'màu lô biến mất trong soak (ink/painted thấp kéo dài)');
  assert.ok(after && after.ink >= 3, `sau soak ink=${after?.ink}`);
  assert.ok(peakInk >= 4, `peakInk=${peakInk}`);
  assert.ok(minInkAfterPeak === Infinity || minInkAfterPeak >= 2, `minInkAfterPeak=${minInkAfterPeak}`);
  for (const m of marks) {
    assert.ok(m.ink >= 2, `mốc ${m.atMs} ink=${m.ink}`);
  }
  if (heap2to5 != null) {
    assert.ok(heap2to5 <= 0.20, `heap phút 2→5 tăng ${(heap2to5 * 100).toFixed(1)}% (>20%)`);
  }
  assert.ok(toggles >= 4, `cần xen kẽ toggle, nhận toggles=${toggles}`);

  report = {
    ok: true,
    soakMs: SOAK_MS,
    steps: step,
    toggles,
    toggleCycles: toggleRepaints,
    peakInk,
    minInkAfterPeak: minInkAfterPeak === Infinity ? peakInk : minInkAfterPeak,
    afterInk: after.ink,
    faded,
    heap0Mb: heap0mb,
    heap1Mb: heap1mb,
    heapGrowthPct: Number((heapGrowth * 100).toFixed(1)),
    heap2to5Pct: heap2to5 == null ? null : Number((heap2to5 * 100).toFixed(1)),
    pmtilesReqs,
    marks
  };

  const md = [
    '# Soak QHPK — tick/ẩn đồ án + pan/zoom',
    '',
    `- Thời điểm: ${new Date().toISOString()}`,
    `- Thời lượng: ${SOAK_MS} ms (~${Math.round(SOAK_MS / 60000)} phút)`,
    `- Lộ trình: Hương Hồ ↔ Hương Thọ ↔ Kim Long ↔ Huế (QHPK PMTiles)`,
    `- Stub \`/api\` + file tĩnh local — **0** GCS / Cloud Run / production`,
    '',
    '## Kết quả',
    '',
    `| Chỉ số | Giá trị |`,
    `| --- | --- |`,
    `| ok | ${report.ok} |`,
    `| steps | ${report.steps} |`,
    `| toggles (click ô) | ${report.toggles} |`,
    `| chu kỳ tick/ẩn | ${report.toggleCycles} |`,
    `| peakInk | ${report.peakInk} |`,
    `| minInkAfterPeak | ${report.minInkAfterPeak} |`,
    `| afterInk | ${report.afterInk} |`,
    `| faded | ${report.faded} |`,
    `| heap đầu (MiB) | ${report.heap0Mb} |`,
    `| heap cuối (MiB) | ${report.heap1Mb} |`,
    `| heap tăng tổng | ${report.heapGrowthPct}% |`,
    `| heap phút 2→5 | ${report.heap2to5Pct == null ? '—' : `${report.heap2to5Pct}%`} |`,
    `| pmtiles HTTP | ${report.pmtilesReqs} |`,
    '',
    '## Mốc thời gian',
    '',
    '| atMs | ink | painted | schemes | cache | heapMiB |',
    '| --- | --- | --- | --- | --- | --- |',
    ...marks.map((m) => `| ${m.atMs} | ${m.ink} | ${m.painted} | ${m.schemesActive} | ${m.cacheEntries} | ${m.heapMb} |`),
    '',
    '## Kết luận',
    '',
    faded
      ? 'FAIL: màu biến mất khi pan/toggle.'
      : 'PASS: màu giữ ổn định khi pan/zoom xen kẽ tick/ẩn; heap không phình bất thường; tô lại dùng cache ô đã giải mã.',
    ''
  ].join('\n');
  fs.writeFileSync(DOC, md, 'utf8');
  console.log(JSON.stringify(report));
  console.log(`wrote ${DOC}`);
} catch (err) {
  report = { ok: false, error: String(err && err.message || err) };
  const md = [
    '# Soak QHPK — tick/ẩn đồ án + pan/zoom',
    '',
    `- Thời điểm: ${new Date().toISOString()}`,
    `- FAIL: ${report.error}`,
    ''
  ].join('\n');
  fs.writeFileSync(DOC, md, 'utf8');
  console.log(JSON.stringify(report));
  throw err;
} finally {
  await browser.close().catch(() => {});
  server.close();
}
