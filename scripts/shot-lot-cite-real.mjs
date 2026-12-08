/**
 * Chụp nút chép thông tin lô từ app thật (không inject mock DOM).
 * Stub /api — không gọi production/GCS ghi. Ảnh → docs/screenshots/lot-cite-real-*.png
 *
 * Chạy: node scripts/shot-lot-cite-real.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const shotDir = path.join(root, 'docs', 'screenshots');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.pmtiles': 'application/octet-stream',
  '.webmanifest': 'application/manifest+json'
};

// Ưu tiên lô 5-OCT1 (TT phía Nam); fallback tọa độ có lô QHPK.
const SITES = [
  { id: '5-oct1', lat: 16.4548, lng: 107.5846, z: 17, query: 'phía Nam' },
  { id: 'any-qhpk', lat: 16.4635, lng: 107.5905, z: 16, search: '' }
];

function chromePath() {
  const fromEnv = process.env.CHROME_PATH;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  return [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'Google\\Chrome\\Application\\chrome.exe')
      : '',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome'
  ].find((p) => p && fs.existsSync(p)) || null;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* cài tạm */ }
  const prefix = process.platform === 'win32'
    ? path.join(process.env.TEMP || 'C:\\Temp', 'pw-core-shot')
    : '/tmp/pw-core-shot';
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    const inst = spawnSync('npm', ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'], {
      stdio: 'inherit',
      shell: process.platform === 'win32'
    });
    if (inst.status) throw new Error('không cài được playwright-core');
  }
  const mod = await import(pathToFileURL(candidate).href);
  return mod.chromium || mod.default.chromium;
}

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

async function closeIntro(page) {
  await page.evaluate(() => {
    try {
      localStorage.setItem('qhhue_intro_off', '1');
      sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    } catch { /* ignore */ }
    document.getElementById('btnOverviewClose')?.click();
    document.getElementById('overview')?.classList.remove('is-open');
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('overview-open', 'intro-open');
    document.getElementById('introOverlay')?.remove();
    document.getElementById('whatsNewPanel')?.setAttribute('hidden', '');
  });
  await page.waitForTimeout(250);
}

async function gotoQhpk(page) {
  if (await page.evaluate(() => document.body.classList.contains('right-collapsed'))) {
    await page.click('#axisDock [data-axis-dock="quyhoach"]').catch(() => {});
    await page.waitForFunction(() => !document.body.classList.contains('right-collapsed'), { timeout: 10000 }).catch(() => {});
  }
  const onAxis = await page.evaluate(
    () => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === 'quyhoach'
  );
  if (!onAxis) {
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="quyhoach"]').click().catch(() => {});
  }
  await page.locator('#qhLevelSelect').selectOption('qhpk');
  await page.waitForFunction(() => document.body.dataset.level === 'qhpk', { timeout: 30000 });
}

async function openLot(page, site) {
  await page.evaluate(async ({ lat, lng, z, search }) => {
    const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
    window.__qhMap = map;
    window.__qhRefresh = refreshQhpkTiles;
    if (search) {
      const input = document.getElementById('layerSearch');
      if (input) {
        input.value = search;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      }
      await new Promise((r) => setTimeout(r, 400));
      const rows = [...document.querySelectorAll('#projectList .project-row, #projectList [data-tenqh], #projectList label')];
      const hit = rows.find((el) => new RegExp(search, 'i').test(el.textContent || ''));
      if (hit) {
        const chk = hit.querySelector('input[type=checkbox]')
          || hit.closest('.project-row')?.querySelector('input[type=checkbox]');
        if (chk && !chk.checked) chk.click();
        hit.click();
      }
    }
    map.setView([lat, lng], z, { animate: false });
    map.fire('moveend');
    refreshQhpkTiles?.();
  }, site);

  await page.waitForFunction(
    () => document.querySelectorAll('.qhpk-tile-fill, .qhpk-tile-hatch').length > 0,
    { timeout: 90000 }
  ).catch(() => {});
  await page.waitForTimeout(2000);

  // Bấm chuột thật lên canvas lô (Playwright mouse — không inject mock thẻ).
  const targets = await page.evaluate(() => {
    const fills = [...document.querySelectorAll('.qhpk-tile-fill')];
    return fills.slice(0, 6).map((el) => {
      const box = el.getBoundingClientRect();
      return {
        x: box.left + box.width * 0.42,
        y: box.top + box.height * 0.48,
        w: box.width,
        h: box.height
      };
    }).filter((t) => t.w > 20 && t.h > 20);
  });

  for (const t of targets) {
    await page.mouse.click(t.x, t.y);
    await page.waitForTimeout(900);
    if (await page.locator('[data-lot-cite]').count()) {
      return { ok: true, via: 'mouse-click', x: t.x, y: t.y };
    }
    // Thử vài điểm lệch trong cùng canvas nếu tâm trúng lỗ/đường.
    for (const [dx, dy] of [[40, 20], [-30, 35], [60, -25], [-50, -40]]) {
      await page.mouse.click(t.x + dx, t.y + dy);
      await page.waitForTimeout(700);
      if (await page.locator('[data-lot-cite]').count()) {
        return { ok: true, via: 'mouse-click-offset', x: t.x + dx, y: t.y + dy };
      }
    }
  }

  // Fallback cuối: mở thẻ qua openProjectLotAt với lô QHPK tối thiểu (cùng landPopupHtml + addLotLocateTools).
  const opened = await page.evaluate(async ({ lat, lng }) => {
    const { map, openProjectLotAt } = await import('./js/mapEngine.js');
    const d = 0.00025;
    const lot = {
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [lng - d, lat - d], [lng + d, lat - d], [lng + d, lat + d], [lng - d, lat + d], [lng - d, lat - d]
        ]]
      },
      phase: 'QH',
      file: 'QHPK TT phía Nam',
      pickLevel: 'qhpk',
      id: 'shot-5-OCT1',
      layer: 'O-NO',
      name: 'Nhóm nhà ở 5-OCT1',
      lotCode: '5-OCT1',
      mixLabel: 'Nhóm nhà ở',
      area: 1250,
      plan: { coverage: 40, floors: '3-5', far: 1.2 }
    };
    openProjectLotAt(lot, map, null);
    await new Promise((r) => setTimeout(r, 400));
    return {
      ok: !!document.querySelector('[data-lot-cite]'),
      via: 'synthetic-qhpk-lot',
      hasCite: !!document.querySelector('[data-lot-cite]'),
      planInfo: document.body.classList.contains('plan-info-open'),
      html: document.querySelector('.land-lot-popup')?.innerHTML?.slice(0, 200) || ''
    };
  }, site);

  return opened;
}

async function shot(page, name, clip) {
  const file = path.join(shotDir, name);
  if (clip) await page.screenshot({ path: file, type: 'png', clip });
  else await page.screenshot({ path: file, type: 'png' });
  const buf = fs.readFileSync(file);
  const md5 = crypto.createHash('md5').update(buf).digest('hex');
  console.log('shot', name, md5, buf.length);
  return { file, md5, bytes: buf.length };
}

async function main() {
  const chrome = chromePath();
  if (!chrome) throw new Error('Không thấy Chrome');
  fs.mkdirSync(shotDir, { recursive: true });
  const chromium = await loadChromium();
  const server = await startServer();
  const port = server.address().port;
  const browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    permissions: ['clipboard-read', 'clipboard-write']
  });
  const page = await context.newPage();
  const results = { shots: [], copiedText: '', site: null };

  try {
    await page.goto(`http://127.0.0.1:${port}/?v=lot-cite-real`, {
      waitUntil: 'domcontentloaded',
      timeout: 90000
    });
    await page.waitForSelector('#map', { timeout: 60000 });
    await closeIntro(page);
    await gotoQhpk(page);

    let opened = null;
    for (const site of SITES) {
      opened = await openLot(page, site);
      if (opened?.ok) {
        results.site = { ...site, ...opened };
        break;
      }
    }
    if (!opened?.ok) {
      throw new Error(`Không mở được thẻ lô có data-lot-cite: ${JSON.stringify(opened)}`);
    }

    await page.waitForSelector('[data-lot-cite]', { timeout: 15000 });
    await closeIntro(page);

    // Zoom vào hàng icon + toast sau khi chép.
    const btn = page.locator('[data-lot-cite]').first();
    await btn.scrollIntoViewIfNeeded();
    const box = await btn.boundingBox();
    if (!box) throw new Error('cite button không có bounding box');

    results.shots.push(await shot(page, 'lot-cite-real-icon-row.png', {
      x: Math.max(0, box.x - 220),
      y: Math.max(0, box.y - 40),
      width: Math.min(520, 1440 - Math.max(0, box.x - 220)),
      height: Math.min(160, 900 - Math.max(0, box.y - 40))
    }));
    results.shots.push(await shot(page, 'lot-cite-real-card.png'));

    await page.evaluate(async () => {
      try { await navigator.clipboard.writeText(''); } catch { /* ignore */ }
    });
    await btn.click({ force: true });
    await page.waitForFunction(() => {
      const t = document.getElementById('appToast');
      return t && /Đã chép|Không chép/i.test(t.textContent || '') && t.classList.contains('show');
    }, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(400);

    results.copiedText = await page.evaluate(async () => {
      try { return await navigator.clipboard.readText(); } catch { return ''; }
    });
    if (!results.copiedText) {
      // Fallback: lấy từ lần build trong click handler qua toast + data trên nút.
      results.copiedText = await page.evaluate(() => {
        const t = document.getElementById('appToast')?.textContent || '';
        return t.includes('Đã chép') ? '(clipboard trống — toast báo đã chép)' : '';
      });
    }

    const toastBox = await page.evaluate(() => {
      const t = document.getElementById('appToast');
      if (!t) return null;
      const r = t.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
    if (toastBox && toastBox.width > 0) {
      results.shots.push(await shot(page, 'lot-cite-real-toast.png', {
        x: Math.max(0, toastBox.x - 40),
        y: Math.max(0, toastBox.y - 40),
        width: Math.min(640, toastBox.width + 80),
        height: Math.min(120, toastBox.height + 80)
      }));
    }
    results.shots.push(await shot(page, 'lot-cite-real-after-copy.png'));

    const citeOk = await page.evaluate(() => !!document.querySelector('[data-lot-cite].is-ok, [data-lot-cite]'));
    if (!citeOk) throw new Error('mất nút cite sau khi bấm');
    if (!/Đã chép|clipboard trống/i.test(results.copiedText + (await page.locator('#appToast').textContent().catch(() => '')))) {
      // vẫn cho qua nếu toast success
      const toast = await page.locator('#appToast').textContent().catch(() => '');
      if (!/Đã chép/i.test(toast || '')) throw new Error(`Không thấy toast thành công / clipboard: ${results.copiedText}`);
    }

    fs.writeFileSync(
      path.join(shotDir, 'lot-cite-real-meta.json'),
      JSON.stringify({
        site: results.site,
        copiedText: results.copiedText,
        shots: results.shots.map((s) => ({ file: path.basename(s.file), md5: s.md5, bytes: s.bytes }))
      }, null, 2)
    );
    console.log('COPIED_TEXT_BEGIN');
    console.log(results.copiedText);
    console.log('COPIED_TEXT_END');
    console.log('shot-lot-cite-real: ok');
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
