#!/usr/bin/env node
/**
 * Chụp QHPK Thủy Thanh qua UI thật: tab QHPK → tìm → bật → mở lớp SĐĐ.
 *   node scripts/shot-qhpk-thuy-thanh.mjs
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { PNG } from 'pngjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'qhpk-zoom-lots');
fs.mkdirSync(OUT, { recursive: true });
const require = createRequire(import.meta.url);

const TARGET = {
  id: 'thuy-thanh',
  slug: 'qhpk-khu-vuc-thuy-thanh-54461ad5',
  search: 'Thủy Thanh',
  // Tâm trong vùng có lô fill (pat) — lưới 5×5, dày nhất z18/z19.
  center: [107.63909, 16.46691]
};
const ZOOMS = [14, 16, 18, 19];
const UPSTREAM = process.env.GCS_UPSTREAM || 'https://qh-hue.donghoangsxd.workers.dev';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

function pubFile(pathname) {
  let rel = decodeURIComponent(pathname || '/');
  if (rel.endsWith('/')) rel += 'index.html';
  rel = rel.replace(/^\/+/, '');
  return path.normalize(path.join(pub, rel));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  // 503 → loadCatalog fallback production getProjectIndex (stub {} sẽ nuốt fallback).
  if (url.pathname.startsWith('/api/')) {
    if (/getProjectIndex/i.test(url.search || '')) {
      try {
        const up = await fetch(`${UPSTREAM}${url.pathname}${url.search}`, {
          headers: { Origin: UPSTREAM }
        });
        res.writeHead(up.status, {
          'content-type': up.headers.get('content-type') || 'application/json',
          'cache-control': 'no-store'
        });
        res.end(Buffer.from(await up.arrayBuffer()));
      } catch (err) {
        res.writeHead(502);
        res.end(String(err));
      }
      return;
    }
    res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'stub' }));
    return;
  }
  if (url.pathname.startsWith('/gcs/')) {
    try {
      const headers = { Origin: UPSTREAM };
      if (req.headers.range) headers.Range = req.headers.range;
      const up = await fetch(`${UPSTREAM}${url.pathname}${url.search}`, { headers });
      const out = { 'cache-control': 'no-store' };
      const ct = up.headers.get('content-type');
      if (ct) out['content-type'] = ct;
      const cr = up.headers.get('content-range');
      if (cr) out['content-range'] = cr;
      const cl = up.headers.get('content-length');
      if (cl) out['content-length'] = cl;
      res.writeHead(up.status, out);
      res.end(Buffer.from(await up.arrayBuffer()));
    } catch (err) {
      res.writeHead(502);
      res.end(String(err));
    }
    return;
  }
  const file = pubFile(url.pathname);
  if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end('nf');
    return;
  }
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const stat = fs.statSync(file);
  const range = req.headers.range;
  if (range && /\.pmtiles$/i.test(file)) {
    const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 65535);
      const buf = Buffer.alloc(end - start + 1);
      const fd = fs.openSync(file, 'r');
      fs.readSync(fd, buf, 0, buf.length, start);
      fs.closeSync(fd);
      res.writeHead(206, {
        'content-type': type,
        'content-length': String(buf.length),
        'content-range': `bytes ${start}-${end}/${stat.size}`,
        'accept-ranges': 'bytes'
      });
      res.end(buf);
      return;
    }
  }
  res.writeHead(200, { 'content-type': type, 'content-length': String(stat.size) });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  for (const c of [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe')
  ].filter(Boolean)) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function cropCenter(pngBuf, outPath, size = 320) {
  const png = PNG.sync.read(pngBuf);
  const w = Math.min(size, png.width);
  const h = Math.min(size, png.height);
  const x0 = Math.floor((png.width - w) / 2);
  const y0 = Math.floor((png.height - h) / 2);
  const out = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = ((y0 + y) * png.width + (x0 + x)) << 2;
      const di = (y * w + x) << 2;
      out.data[di] = png.data[si];
      out.data[di + 1] = png.data[si + 1];
      out.data[di + 2] = png.data[si + 2];
      out.data[di + 3] = png.data[si + 3];
    }
  }
  fs.writeFileSync(outPath, PNG.sync.write(out));
}

const { chromium } = require('playwright-core');
const browser = await chromium.launch({
  headless: true,
  executablePath: findChrome() || undefined,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
});

async function prep(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.querySelectorAll(
      '.ov-root, #overviewPanel, #introOverlay, #whatsNewPanel, #faqPanel, .toast, #appToast'
    ).forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
  });
}

async function waitIdle(page, ms = 8000) {
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    await new Promise((resolve) => {
      map.once('idle', resolve);
      setTimeout(resolve, timeout);
    });
    const sid = 'plan-qhpk_2000';
    if (map.getSource(sid) && !map.isSourceLoaded?.(sid)) {
      await new Promise((resolve) => {
        const on = (e) => {
          if (e?.sourceId === sid && map.isSourceLoaded?.(sid)) {
            map.off('sourcedata', on);
            resolve();
          }
        };
        map.on('sourcedata', on);
        setTimeout(() => { map.off('sourcedata', on); resolve(); }, 10000);
      });
    }
  }, ms);
}

const report = {
  slug: TARGET.slug,
  center: TARGET.center,
  ui: {},
  after: { maplibre: {} }
};

const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  serviceWorkers: 'block'
});
const page = await context.newPage();
page.setDefaultTimeout(180000);
page.on('pageerror', (err) => console.error('pageerror', err?.message || err));
page.on('console', (msg) => {
  if (msg.type() === 'error') console.error('console', msg.text().slice(0, 180));
});
await page.goto(`${base}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 180000 });
await page.waitForFunction(() => !!window.__maplibreAxes?.applyLevelToGl, null, { timeout: 180000 });
await prep(page);

// 1) Tab QHPK (UI: droplist cấp)
await page.evaluate(async () => {
  window.__maplibreShowAxis?.('quyhoach');
  window.showAxis?.('quyhoach');
  const sel = document.getElementById('qhLevelSelect');
  if (sel) {
    sel.value = 'qhpk';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  try { window.setLevel?.('qhpk'); } catch { /* */ }
  window.__maplibreAxes?.applyLevelToGl?.('qhpk');
  await new Promise((r) => setTimeout(r, 4000));
  window.__maplibreAxes?.applyLevelToGl?.('qhpk');
  window.__maplibreAxes?.paintMergedSchemeList?.('qhpk');
});
await page.waitForFunction(() => {
  const box = document.getElementById('projectList');
  if (!box) return false;
  return box.querySelectorAll('[data-project]').length > 5
    || box.querySelectorAll('[data-ml-scheme]').length > 5;
}, null, { timeout: 180000 });

// 2) Tìm Thủy Thanh qua #projectSearch (UI thật)
await page.evaluate((q) => {
  const input = document.getElementById('projectSearch');
  if (!input) throw new Error('thiếu #projectSearch');
  input.hidden = false;
  input.style.display = '';
  input.focus();
  input.value = q;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  // Một số bind chỉ nghe Enter / commit
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
}, TARGET.search);
await page.waitForTimeout(1500);

// 3) Bật đúng QHPK Thủy Thanh (slug tile) — ưu tiên data-project, fallback data-ml-scheme
const ui = await page.evaluate(async (slug) => {
  const box = document.getElementById('projectList');
  const rows = [...box.querySelectorAll('.project-row, [data-ml-row], label.project-row')];
  const hit = rows.find((row) => {
    const s = row.querySelector('[data-scheme-slug], [data-ml-scheme]')
      ?.getAttribute('data-scheme-slug')
      || row.querySelector('[data-ml-scheme]')?.getAttribute('data-ml-scheme')
      || row.getAttribute('data-ml-row');
    if (s === slug) return true;
    const t = (row.textContent || '');
    return /Thủy Thanh|Thuy Thanh/i.test(t) && /QHPK/i.test(t) && !/QHCT/i.test(t);
  });
  if (!hit) {
    return {
      ok: false,
      reason: 'not-in-list',
      nProject: box.querySelectorAll('[data-project]').length,
      nMl: box.querySelectorAll('[data-ml-scheme]').length,
      labels: rows.slice(0, 40).map((r) => (r.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90))
    };
  }
  const chk = hit.querySelector('input[data-project], input[data-ml-scheme]');
  const idx = chk?.getAttribute('data-project');
  const slugAttr = chk?.getAttribute('data-scheme-slug')
    || chk?.getAttribute('data-ml-scheme')
    || hit.getAttribute('data-ml-row')
    || '';
  if (chk && !chk.checked) chk.click();
  else if (chk) chk.dispatchEvent(new Event('change', { bubbles: true }));
  try {
    window.__maplibreSchemeBridge?.setSchemeLotsGl?.(slug, true, {
      exclusive: true,
      zoom: false,
      level: 'qhpk'
    });
  } catch { /* */ }
  try {
    window.__maplibreProto?.paintInfo?.setSchemeVisible?.(slug, true);
  } catch { /* */ }
  if (idx != null) {
    const expand = box.querySelector(`[data-expand="${idx}"]`);
    if (expand && expand.getAttribute('aria-expanded') !== 'true') expand.click();
  }
  await new Promise((r) => setTimeout(r, 2500));
  const layersHost = hit.nextElementSibling?.classList?.contains('project-layers')
    ? hit.nextElementSibling
    : box.querySelector(`.project-layers, [data-layers="${idx}"]`);
  const layersText = (layersHost?.textContent || box.textContent || '');
  const sdd = /sử dụng đất|su dung dat|Quy hoạch sử dụng/i.test(layersText);
  hit.scrollIntoView({ block: 'center' });
  return {
    ok: true,
    idx,
    slugAttr,
    checked: !!chk?.checked,
    label: (hit.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120),
    layersHasSdd: sdd,
    layersSnippet: layersText.replace(/\s+/g, ' ').trim().slice(0, 280),
    schemeOn: window.__maplibreProto?.paintInfo?.isSchemeVisible?.(slug),
    picked: hit.classList.contains('is-picked'),
    mode: chk?.hasAttribute('data-project') ? 'project' : 'ml-scheme'
  };
}, TARGET.slug);

report.ui = ui;
console.log('UI', JSON.stringify(ui, null, 2));
if (!ui.ok) {
  console.error('FAIL: không tìm thấy QHPK Thủy Thanh trong danh sách');
  await browser.close();
  server.close();
  process.exit(1);
}

// Cuộn hàng Thủy Thanh vào khung panel (ảnh chứng minh)
await page.evaluate((idx) => {
  const el = document.querySelector(`[data-focus="${idx}"]`)?.closest('.project-row');
  el?.scrollIntoView({ block: 'center' });
}, ui.idx);

for (const z of ZOOMS) {
  await page.evaluate(({ center, zoom }) => {
    window.__maplibreProto?.map?.jumpTo({ center, zoom });
  }, { center: TARGET.center, zoom: z });
  await waitIdle(page);
  await prep(page);

  const counts = await page.evaluate(({ slug }) => {
    const map = window.__maplibreProto?.map;
    // Chỉ fill/hatch — không đếm line ranh.
    const layers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => /plan-qhpk_2000-(solid|white|pat-)/.test(id) && !/-line/.test(id));
    const feats = map.queryRenderedFeatures({ layers });
    const ids = new Set();
    for (const f of feats) {
      const ma = f.properties?.ma_do_an || f.properties?.s || '';
      if (ma !== slug) continue;
      ids.add(String(f.properties?.id || f.id || ids.size));
    }
    const c = map.getCenter();
    return {
      n: ids.size,
      zoom: map.getZoom(),
      center: { lng: c.lng, lat: c.lat },
      schemeOn: window.__maplibreProto?.paintInfo?.isSchemeVisible?.(slug),
      layers: layers.length
    };
  }, { slug: TARGET.slug });

  report.after.maplibre[`z${z}`] = counts;
  const buf = await page.screenshot({ type: 'png' });
  const name = `${TARGET.id}-maplibre-z${z}.png`;
  fs.writeFileSync(path.join(OUT, name), buf);
  cropCenter(buf, path.join(OUT, `${TARGET.id}-maplibre-z${z}-crop.png`));
  console.log('maplibre', 'z' + z, counts);
}

fs.writeFileSync(path.join(OUT, 'thuy-thanh-scan.json'), JSON.stringify(report, null, 2));
await browser.close();
server.close();
console.log('wrote', OUT);

let fail = false;
if (!ui.checked && ui.schemeOn === false) {
  console.error('FAIL: Thủy Thanh không được bật');
  fail = true;
}
for (const z of ZOOMS) {
  const n = report.after.maplibre[`z${z}`]?.n ?? 0;
  if (n <= 0) {
    console.error('FAIL MapLibre Thủy Thanh z' + z, 'n=', n);
    fail = true;
  }
}
if (fail) process.exit(1);
