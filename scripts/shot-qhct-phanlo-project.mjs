/**
 * Chụp docs/screenshots/qhct-phanlo/: Lớp nền không còn ô; panel đồ án có/không có
 * «Bản đồ phân lô»; bật z17 thấy lô+mã. Cùng fitBounds bbox+padding MapLibre & Leaflet.
 *   node scripts/shot-qhct-phanlo-project.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'qhct-phanlo');
fs.mkdirSync(OUT, { recursive: true });

const WITH = {
  slug: 'qhct-khu-nha-o-xa-hoi-xa-phong-hien-52254bb4',
  name: 'QHCT Khu nhà ở xã hội xã Phong Hiền',
  bbox: [107.3945, 16.58463, 107.40035, 16.5929]
};
const WITHOUT = {
  slug: 'qhct-diem-dich-vu-thon-tan-thanh-xa-quang-cong-3fa26a86',
  name: 'QHCT Điểm dịch vụ thôn Tân Thành, xã Quảng Công',
  bbox: [107.54804, 16.61822, 107.54887, 16.61891]
};
const PAD = 48;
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
      res.end(JSON.stringify({ projects: [], schemes: [] }));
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

async function loadChromium() {
  const candidate = path.join(root, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    spawnSync('npm', ['i', '--no-save', 'playwright-core@1.49.1'], { cwd: root, stdio: 'inherit', shell: true });
  }
  const mod = await import(pathToFileURL(path.join(root, 'node_modules', 'playwright-core', 'index.js')).href);
  return mod.chromium || mod.default.chromium;
}

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.getElementById('btnOverviewClose')?.click();
    document.getElementById('overviewPanel') && (document.getElementById('overviewPanel').hidden = true);
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('whatsNewPanel')?.setAttribute('hidden', '');
    document.querySelectorAll('.toast, .sw-update, .install-app').forEach((el) => {
      el.style.display = 'none';
      el.hidden = true;
    });
  });
}

async function openQhct(page, engine) {
  await page.evaluate(async (engineName) => {
    document.body.classList.remove('right-collapsed');
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
    try { window.showAxis?.('quyhoach'); } catch { /* */ }
    document.querySelector('#axisDock [data-axis-dock="quyhoach"]')?.click();
    const main = document.getElementById('layerMain');
    if (main) main.dataset.active = 'quyhoach';
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhct';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    try { window.setLevel?.('qhct'); } catch { /* */ }
    if (engineName === 'maplibre') {
      try { window.__maplibreAxes?.applyLevelToGl?.('qhct'); } catch { /* */ }
      try { window.__maplibreAxes?.paintMergedSchemeList?.('qhct'); } catch { /* */ }
    }
  }, engine);
  await page.waitForTimeout(engine === 'maplibre' ? 3500 : 1200);
  if (engine === 'maplibre') {
    await page.evaluate(() => {
      try { window.__maplibreAxes?.paintMergedSchemeList?.('qhct'); } catch { /* */ }
    });
    await page.waitForTimeout(800);
  }
}

async function fitProject(page, engine, bbox) {
  const [w, s, e, n] = bbox;
  if (engine === 'maplibre') {
    await page.evaluate(({ west, south, east, north, pad }) => {
      const map = window.__maplibreProto?.map || window.__qhMapLibre?.map;
      if (!map) throw new Error('no maplibre map');
      map.fitBounds([[west, south], [east, north]], { padding: pad, animate: false, duration: 0 });
    }, { west: w, south: s, east: e, north: n, pad: PAD });
    await page.evaluate(async () => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      await new Promise((resolve) => {
        map.once('idle', resolve);
        setTimeout(resolve, 8000);
      });
    });
  } else {
    await page.evaluate(async ({ west, south, east, north, pad }) => {
      const { map } = await import('./js/mapEngine.js');
      window.__qhMap = map;
      map.fitBounds([[south, west], [north, east]], { padding: [pad, pad], animate: false });
    }, { west: w, south: s, east: e, north: n, pad: PAD });
    await page.waitForTimeout(2000);
  }
}

async function expandProjectByName(page, name) {
  return page.evaluate((ten) => {
    const needle = ten.replace(/^QHCT\s+/i, '');
    const rows = [...document.querySelectorAll('#projectList .project-row')];
    const hit = rows.find((el) => {
      const t = el.textContent || '';
      return t.includes(ten) || t.includes(needle);
    });
    if (!hit) return { ok: false, reason: 'row-missing', count: rows.length };
    const expand = hit.querySelector('[data-expand]');
    if (expand && expand.getAttribute('aria-expanded') !== 'true') expand.click();
    else if (expand) expand.click();
    return { ok: !!expand, text: (hit.textContent || '').slice(0, 120), idx: expand?.dataset?.expand || null };
  }, name);
}

async function enablePhanLo(page) {
  return page.evaluate(() => {
    const box = document.querySelector('[data-phanlo-layer]');
    if (!box) return { ok: false };
    if (!box.checked) {
      box.click();
      box.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return { ok: true, checked: box.checked };
  });
}

async function hasPhanLoRow(page) {
  return page.evaluate(() => !!document.querySelector('[data-phanlo-layer]'));
}

async function openBaseTab(page) {
  await page.evaluate(() => {
    document.getElementById('btnDockBase')?.click();
  });
  await page.waitForTimeout(400);
}

async function cdpPng(page, clip) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const params = { format: 'png', fromSurface: true };
    if (clip) {
      params.clip = {
        x: clip.x, y: clip.y, width: clip.width, height: clip.height, scale: 1
      };
    }
    const { data } = await cdp.send('Page.captureScreenshot', params);
    return Buffer.from(data, 'base64');
  } finally {
    await cdp.detach().catch(() => {});
  }
}

async function saveShot(page, name, clipSel) {
  const full = path.join(OUT, `${name}.png`);
  fs.writeFileSync(full, await cdpPng(page));
  let crop = null;
  if (clipSel) {
    const box = await page.evaluate((sel) => {
      const el = typeof sel === 'string' ? document.querySelector(sel) : null;
      const mapEl = document.getElementById('map') || document.querySelector('.maplibregl-canvas, .leaflet-container');
      const target = el || mapEl;
      if (!target) return null;
      const r = target.getBoundingClientRect();
      // crop giữa khung bản đồ (phóng to chỗ lô)
      const w = Math.min(520, r.width * 0.55);
      const h = Math.min(420, r.height * 0.55);
      return {
        x: Math.floor(r.left + (r.width - w) / 2),
        y: Math.floor(r.top + (r.height - h) / 2),
        width: Math.ceil(w),
        height: Math.ceil(h)
      };
    }, clipSel);
    if (box && box.width > 40) {
      crop = path.join(OUT, `${name}-crop.png`);
      fs.writeFileSync(crop, await cdpPng(page, box));
    }
  }
  return { full, crop };
}

async function runEngine(browser, base, engine) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    try { sessionStorage.setItem('qh_mobile_fs_dismiss', '1'); } catch { /* */ }
  });
  const q = engine === 'leaflet' ? 'engine=leaflet' : 'engine=maplibre';
  await page.goto(`${base}?${q}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('#map, #mapArea', { timeout: 60000 });
  await page.waitForTimeout(engine === 'maplibre' ? 5000 : 3000);
  await closeIntro(page);
  await openQhct(page, engine);
  await closeIntro(page);

  // 1) Lớp nền không còn ô QH phân lô
  await openBaseTab(page);
  const baseText = await page.evaluate(() => document.getElementById('layerPaneBase')?.innerText || '');
  const baseOk = !/QH phân lô|chk_qh_phanlo/.test(baseText);
  const baseShot = await saveShot(page, `${engine}-lop-nen-no-phanlo`);

  // 2) Đồ án có phân lô — hiện mục
  await page.evaluate(() => document.getElementById('btnDockLegend')?.click());
  await fitProject(page, engine, WITH.bbox);
  if (engine === 'maplibre') {
    await page.evaluate((slug) => {
      try { window.__maplibreAxes?.paintMergedSchemeList?.('qhct'); } catch { /* */ }
      const row = document.querySelector(`[data-ml-wrap="${slug}"], [data-ml-row="${slug}"]`);
      row?.scrollIntoView?.({ block: 'center' });
    }, WITH.slug);
  } else {
    let expand = await expandProjectByName(page, WITH.name);
    if (!expand.ok) expand = await expandProjectByName(page, 'Phong Hiền');
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      document.querySelectorAll('#projectList .project-map-group.is-collapsed [data-map-group-toggle]').forEach((btn) => {
        if ((btn.textContent || '').includes('quy hoạch')) btn.click();
      });
    });
  }
  await page.waitForTimeout(800);
  const withRow = await hasPhanLoRow(page);
  // cuộn tới ô phân lô nếu có
  await page.evaluate((slug) => {
    const el = document.querySelector(`[data-phanlo-slug="${slug}"], [data-phanlo-layer]`);
    el?.scrollIntoView?.({ block: 'center' });
  }, WITH.slug);
  const panelShot = await saveShot(page, `${engine}-panel-co-phanlo`);

  // 3) Bật phân lô + zoom cao
  const en = await page.evaluate((slug) => {
    const box = document.querySelector(`[data-phanlo-slug="${slug}"]`)
      || document.querySelector('[data-phanlo-layer]');
    if (!box) return { ok: false };
    if (!box.checked) {
      box.click();
      box.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return { ok: true, checked: !!box.checked };
  }, WITH.slug);
  await fitProject(page, engine, WITH.bbox);
  // ép zoom ~17 tương đương bằng cách fit rồi jump nếu cần
  if (engine === 'maplibre') {
    await page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      const z = map.getZoom();
      if (z < 17) map.jumpTo({ zoom: 17.2, center: map.getCenter() });
    });
    await page.evaluate(async () => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      await new Promise((r) => { map.once('idle', r); setTimeout(r, 8000); });
    });
  } else {
    await page.evaluate(async () => {
      const { map } = await import('./js/mapEngine.js');
      if (map.getZoom() < 17) map.setZoom(17, { animate: false });
    });
    await page.waitForTimeout(4000);
  }
  await closeIntro(page);
  const onShot = await saveShot(page, `${engine}-phanlo-z17`, '#map');

  // 4) Đồ án không có phân lô
  await fitProject(page, engine, WITHOUT.bbox);
  if (engine === 'maplibre') {
    await page.evaluate((slug) => {
      try { window.__maplibreAxes?.paintMergedSchemeList?.('qhct'); } catch { /* */ }
      document.querySelector(`[data-ml-wrap="${slug}"]`)?.scrollIntoView?.({ block: 'center' });
    }, WITHOUT.slug);
  } else {
    await expandProjectByName(page, WITHOUT.name).catch(() => ({ ok: false }));
    await expandProjectByName(page, 'Tân Thành').catch(() => ({ ok: false }));
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      document.querySelectorAll('#projectList .project-map-group.is-collapsed [data-map-group-toggle]').forEach((btn) => {
        if ((btn.textContent || '').includes('quy hoạch')) btn.click();
      });
    });
  }
  await page.waitForTimeout(600);
  const withoutHas = await page.evaluate(({ ten, slug }) => {
    if (slug) {
      const wrap = document.querySelector(`[data-ml-wrap="${slug}"]`);
      if (wrap) {
        return { foundRow: true, hasPhanLo: !!wrap.querySelector('[data-phanlo-layer]') };
      }
    }
    const rows = [...document.querySelectorAll('#projectList .project-row')];
    const hit = rows.find((el) => (el.textContent || '').includes(ten) || (el.textContent || '').includes('Tân Thành'));
    if (!hit) return { foundRow: false, hasPhanLo: null };
    const wrap = hit.closest('.project-row-wrap') || hit;
    return { foundRow: true, hasPhanLo: !!wrap.querySelector('[data-phanlo-layer]') };
  }, { ten: WITHOUT.name, slug: WITHOUT.slug });
  const withoutShot = await saveShot(page, `${engine}-panel-khong-phanlo`);

  await context.close();
  return {
    engine,
    baseOk,
    withRow,
    enable: en,
    withoutHas,
    shots: [baseShot, panelShot, onShot, withoutShot]
  };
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

const results = [];
try {
  for (const engine of ['maplibre', 'leaflet']) {
    console.log(JSON.stringify({ phase: 'start', engine }));
    results.push(await runEngine(browser, base, engine));
  }
} finally {
  await browser.close();
  server.close();
}

console.log(JSON.stringify({ ok: true, out: OUT, results }, null, 2));
