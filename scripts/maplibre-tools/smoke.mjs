#!/usr/bin/env node
/**
 * Smoke Playwright: measure-sketch + cad-vn2000 trên preview ?engine=maplibre.
 * Gắn module qua import động (chưa sửa boot.js — song song bước 5).
 *
 *   node scripts/maplibre-tools/smoke.mjs
 *
 * Biến môi trường:
 *   TOOLS_BASE_URL  — nếu đã có server (bỏ qua server tĩnh nội bộ)
 *   TOOLS_SHOT=0    — bỏ chụp ảnh
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'maplibre-step9');
const TAKE_SHOT = process.env.TOOLS_SHOT !== '0';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm'
};

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('nf');
      return;
    }
    const stat = fs.statSync(file);
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range;
    if (range && /\.pmtiles$/i.test(file)) {
      const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 65535);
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
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch {
    const mod = await import('playwright');
    return mod.chromium;
  }
}

function closeIntro(page) {
  return page.evaluate(() => {
    const ov = document.getElementById('overviewPanel');
    if (ov) {
      ov.hidden = true;
      ov.classList.remove('is-open');
    }
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
    document.querySelectorAll('.overview-open, .ov-open, #overviewBackdrop').forEach((el) => {
      el.classList?.remove?.('overview-open', 'ov-open');
      if (el.id === 'overviewBackdrop') el.hidden = true;
    });
  });
}

async function attachTools(page) {
  return page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    if (!map) throw new Error('no __maplibreProto.map');
    const mod = await import('/js/maplibre/tools/index.js');
    const tools = mod.initTools(map, {
      forceInline: true,
      snapTargets: {
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [[
              [107.585, 16.462],
              [107.588, 16.462],
              [107.588, 16.465],
              [107.585, 16.465],
              [107.585, 16.462]
            ]]
          }
        }]
      }
    });
    window.__maplibreTools = tools;
    return {
      ok: true,
      sources: Object.keys(tools.sources),
      layers: Object.keys(tools.layers)
    };
  });
}

async function runMeasureSketch(page) {
  // Đo dài
  await page.evaluate(async () => {
    const t = window.__maplibreTools;
    t.clearItems();
    t.activate('measure-distance');
    await t.__testClick(107.5860, 16.4630);
    await t.__testClick(107.5875, 16.4630);
    await t.__testFinish();
  });
  const dist = await page.evaluate(() => window.__maplibreTools.getLastMeasure());
  assert.ok(dist && dist.type === 'distance', 'measure distance');
  assert.ok(dist.meters > 100 && dist.meters < 300, `length meters=${dist.meters}`);
  assert.match(dist.label, /^Chiều dài:/);

  if (TAKE_SHOT) {
    await page.screenshot({
      path: path.join(OUT, 'measure-distance.png'),
      fullPage: false
    });
  }

  // Đo diện tích
  await page.evaluate(async () => {
    const t = window.__maplibreTools;
    t.clearItems();
    t.activate('measure-area');
    await t.__testClick(107.5860, 16.4630);
    await t.__testClick(107.5875, 16.4630);
    await t.__testClick(107.5875, 16.4642);
    await t.__testClick(107.5860, 16.4642);
    await t.__testFinish();
  });
  const area = await page.evaluate(() => window.__maplibreTools.getLastMeasure());
  assert.ok(area && area.type === 'area', 'measure area');
  assert.ok(area.m2 > 1000, `area m2=${area.m2}`);
  assert.match(area.label, /^Diện tích:/);

  if (TAKE_SHOT) {
    await page.screenshot({
      path: path.join(OUT, 'measure-area.png'),
      fullPage: false
    });
  }

  // Phác thảo vùng
  await page.evaluate(async () => {
    const t = window.__maplibreTools;
    t.clearItems();
    t.activate('sketch-polygon');
    await t.__testClick(107.5862, 16.4628);
    await t.__testClick(107.5878, 16.4628);
    await t.__testClick(107.5878, 16.4640);
    await t.__testClick(107.5862, 16.4640);
    await t.__testFinish();
  });
  const items = await page.evaluate(() => window.__maplibreTools.getItems());
  assert.equal(items.length, 1);
  assert.equal(items[0].tool, 'polygon');

  if (TAKE_SHOT) {
    await page.screenshot({
      path: path.join(OUT, 'sketch-polygon.png'),
      fullPage: false
    });
  }

  // Vẽ nhà + bắt dính gần đỉnh snap
  await page.evaluate(async () => {
    const t = window.__maplibreTools;
    t.activate('draw-house');
    await t.__testClick(107.58505, 16.46205); // gần đỉnh snap
    await t.__testClick(107.5865, 16.46205);
    await t.__testClick(107.5865, 16.4632);
    await t.__testFinish();
  });
  const afterHouse = await page.evaluate(() => window.__maplibreTools.getItems());
  assert.ok(afterHouse.some((it) => it.tool === 'house'));

  // Layers tồn tại trên style
  const layerOk = await page.evaluate(() => {
    const map = window.__maplibreProto.map;
    const ids = ['tools-fill', 'tools-line', 'tools-draft-line', 'tools-handle'];
    return ids.every((id) => !!map.getLayer(id));
  });
  assert.ok(layerOk, 'tool layers present before slot-tools');

  return { dist, area, items: afterHouse.length };
}

async function runCadVn2000(page) {
  const out = await page.evaluate(async () => {
    const t = window.__maplibreTools;
    t.clearItems();
    t.addItem({
      tool: 'polyline',
      pts: [
        { lat: 16.463, lng: 107.59 },
        { lat: 16.464, lng: 107.591 }
      ]
    });
    t.addItem({
      tool: 'house',
      pts: [
        { lat: 16.463, lng: 107.59 },
        { lat: 16.463, lng: 107.591 },
        { lat: 16.464, lng: 107.591 },
        { lat: 16.464, lng: 107.59 }
      ]
    });
    const dxf = await t.exportDxf('HUE_3');
    const kml = await t.exportKml();
    return {
      lon0: dxf.packed.crs?.lon0,
      dxfHas107: /10700/.test(dxf.text),
      dxfHasPolyline: /POLYLINE/.test(dxf.text),
      kmlHas: /<kml /.test(kml),
      entityCount: dxf.packed.entities?.length
    };
  });
  assert.equal(out.lon0, 107);
  assert.ok(out.dxfHas107);
  assert.ok(out.dxfHasPolyline);
  assert.ok(out.kmlHas);
  assert.ok(out.entityCount >= 2);
  return out;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });

  // Unit nhanh trước smoke browser
  for (const t of ['test-format.mjs', 'test-cad-vn2000.mjs', 'test-georef.mjs']) {
    await new Promise((resolve, reject) => {
      const p = spawn(process.execPath, [path.join(__dirname, t)], {
        stdio: 'inherit',
        cwd: root
      });
      p.on('exit', (code) => (code ? reject(new Error(t)) : resolve()));
    });
  }

  let server;
  let base = process.env.TOOLS_BASE_URL;
  if (!base) {
    const s = await startStaticServer();
    server = s.server;
    base = `http://127.0.0.1:${s.port}`;
  }

  const chromium = await loadChromium();
  const chromePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    || (process.platform === 'win32'
      ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
      : undefined);
  const browser = await chromium.launch({
    headless: true,
    executablePath: chromePath && fs.existsSync(chromePath) ? chromePath : undefined,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  const url = `${base}/?engine=maplibre&ll=16.4635,107.5865,17`;
  console.log('goto', url);
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
  await closeIntro(page);
  // Đợi idle một nhịp để lớp quy hoạch ổn định trước khi gắn tools / chụp
  await page.evaluate(async () => {
    const map = window.__maplibreProto.map;
    await new Promise((r) => map.once('idle', r));
  });
  await page.waitForTimeout(400);

  const attached = await attachTools(page);
  console.log('attached', attached);

  const measure = await runMeasureSketch(page);
  console.log('measure-sketch', {
    distM: measure.dist.meters,
    areaM2: measure.area.m2,
    items: measure.items
  });

  const cad = await runCadVn2000(page);
  console.log('cad-vn2000', cad);

  // Georef API smoke (không cần ảnh thật — chỉ corners)
  const georef = await page.evaluate(() => {
    const t = window.__maplibreTools;
    const c = t.cornersToMapLibre({
      tl: [107.58, 16.47],
      tr: [107.59, 16.47],
      bl: [107.58, 16.46]
    });
    return { n: c.length, br: c[2] };
  });
  assert.equal(georef.n, 4);

  await browser.close();
  server?.close();

  if (pageErrors.length) {
    console.warn('pageerrors', pageErrors.slice(0, 5));
  }

  console.log('ok smoke measure-sketch + cad-vn2000');
  console.log('shots', TAKE_SHOT ? OUT : '(skipped)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
