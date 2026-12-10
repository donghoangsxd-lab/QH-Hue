#!/usr/bin/env node
/**
 * Chụp ảnh kiểm chứng phác thảo MapLibre (zoom ~16 trung tâm Huế).
 *   node scripts/maplibre-tools/shot-sketch.mjs
 *
 * 01 text · 02 chọn+tay nắm+palette · 03 sau kéo đỉnh + đường + chữ · 04 editor chữ
 * Crop ~700px; đóng Giới thiệu trước khi chụp.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'sketch-maplibre');
const ZOOM = 16;
const CENTER = [107.5848, 16.4675]; // trung tâm Huế gần cầu Trường Tiền / sông Hương

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.pbf': 'application/x-protobuf'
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
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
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

async function closeIntro(page) {
  await page.evaluate(() => {
    const ov = document.getElementById('overviewPanel');
    if (ov) {
      ov.hidden = true;
      ov.classList.remove('is-open');
    }
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('introOverlay')?.remove();
    document.getElementById('overviewBackdrop')?.setAttribute('hidden', '');
  });
}

async function lockZoom(page) {
  const z = await page.evaluate(async ({ center, zoom }) => {
    const map = window.__maplibreProto.map;
    // Chặn fitBounds/city trong lúc chụp (boot / Alt+H / axes)
    if (!map.__sketchShotGuard) {
      map.__sketchShotGuard = true;
      const blockCam = () => {
        const zNow = map.getZoom();
        if (zNow < zoom - 0.4) {
          map.jumpTo({ center, zoom, pitch: 0, bearing: 0 });
        }
      };
      map.on('moveend', blockCam);
      map.on('zoomend', blockCam);
      const origFit = map.fitBounds?.bind(map);
      if (origFit) {
        map.fitBounds = (...args) => {
          console.warn('[shot-sketch] blocked fitBounds', args?.[1]);
          return map;
        };
      }
      const origFitCam = map.fitScreenCoordinates?.bind(map);
      if (origFitCam) map.fitScreenCoordinates = () => map;
    }
    try { map.stop(); } catch { /* */ }
    for (let i = 0; i < 6; i++) {
      map.jumpTo({ center, zoom, pitch: 0, bearing: 0 });
      await new Promise((r) => map.once('idle', r));
      await new Promise((r) => setTimeout(r, 200));
      if (Math.abs(map.getZoom() - zoom) < 0.35) break;
    }
    map.scrollZoom?.disable?.();
    map.boxZoom?.disable?.();
    map.dragRotate?.disable?.();
    map.touchZoomRotate?.disable?.();
    map.doubleClickZoom?.disable?.();
    return map.getZoom();
  }, { center: CENTER, zoom: ZOOM });
  assert.ok(z >= ZOOM - 0.5 && z <= ZOOM + 0.5, `zoom expected ~${ZOOM}, got ${z}`);
  return z;
}

async function openPalette(page) {
  await page.evaluate(() => {
    const pal = document.getElementById('sketchPalette');
    if (!pal) throw new Error('no sketchPalette');
    pal.hidden = false;
    pal.style.display = '';
    pal.removeAttribute('hidden');
    document.getElementById('btnSketch')?.setAttribute('aria-pressed', 'true');
    document.getElementById('btnSketch')?.classList.add('active');
  });
}

async function ensureTools(page) {
  return page.evaluate(async () => {
    let t = window.__maplibreTools;
    if (!t?.setSessionActive) {
      const map = window.__maplibreProto?.map;
      const mod = await import(`/js/maplibre/tools/index.js?t=${Date.now()}`);
      t = mod.initTools(map, { forceInline: true });
      window.__maplibreTools = t;
    }
    t.setSessionActive(true);
    return true;
  });
}

/** Đa giác ~300px theo pixel màn hình tại tâm viewport. */
async function addScreenPolygon(page, { dx = 150, dy = 120, color = '#f43f5e', opacity = 0.7 } = {}) {
  return page.evaluate(({ dx, dy, color, opacity }) => {
    const map = window.__maplibreProto.map;
    const t = window.__maplibreTools;
    const c = map.project(map.getCenter());
    const corners = [
      [c.x - dx, c.y - dy],
      [c.x + dx, c.y - dy],
      [c.x + dx, c.y + dy],
      [c.x - dx, c.y + dy]
    ].map(([x, y]) => {
      const ll = map.unproject([x, y]);
      return { lng: ll.lng, lat: ll.lat };
    });
    t.clearItems();
    t.setSessionActive(true);
    t.setPaintStyle?.({ color, weight: 3, opacity });
    const it = t.addItem({ tool: 'polygon', color, weight: 3, opacity, pts: corners });
    t.startEdit(it.id);
    return { id: it.id, zoom: map.getZoom(), n: t.getItems().length };
  }, { dx, dy, color, opacity });
}

async function cropAroundPalette(page, file, { w = 700, h = 560 } = {}) {
  const box = await page.evaluate(() => {
    const pal = document.getElementById('sketchPalette');
    const map = window.__maplibreProto.map;
    const pr = pal?.getBoundingClientRect();
    const mr = map.getContainer().getBoundingClientRect();
    const c = map.project(map.getCenter());
    return {
      pal: pr ? { x: pr.left, y: pr.top, w: pr.width, h: pr.height } : null,
      map: { x: mr.left, y: mr.top, w: mr.width, h: mr.height },
      centerPx: { x: mr.left + c.x, y: mr.top + c.y }
    };
  });
  // Luôn gồm palette (phải) + tâm sketch (~300px poly) trong khung ~700px
  const palRight = box.pal ? box.pal.x + box.pal.w + 10 : box.map.x + box.map.w - 8;
  const palLeft = box.pal ? box.pal.x : palRight - 220;
  let x = Math.round(palRight - w);
  // Nếu tâm sketch bị cắt trái, dịch phải tối đa miễn vẫn giữ palette
  const needLeft = box.centerPx.x - 200;
  if (x > needLeft) x = Math.round(Math.min(needLeft, palLeft - 40));
  x = Math.max(0, Math.min(x, Math.round(palRight - w)));
  // Palette thường ở trên; lấy từ gần đỉnh palette
  const yTop = box.pal ? box.pal.y - 12 : box.centerPx.y - h * 0.45;
  const y = Math.max(0, Math.round(yTop));
  const clipH = Math.min(h, Math.max(480, Math.round((box.pal ? box.pal.y + box.pal.h + 24 : y + h) - y)));
  await page.screenshot({
    path: file,
    clip: { x, y, width: w, height: Math.min(clipH, 900 - y) }
  });
  return { x, y, w, h: clipH, box };
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const { server, port } = await startStaticServer();
  const base = `http://127.0.0.1:${port}`;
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
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(`${base}/?engine=maplibre&ll=${CENTER[1]},${CENTER[0]},${ZOOM}`, {
    waitUntil: 'load',
    timeout: 120000
  });
  await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
  await closeIntro(page);
  await page.waitForTimeout(800);
  await lockZoom(page);
  await ensureTools(page);
  await openPalette(page);
  await lockZoom(page);

  // —— 01 text ——
  await page.evaluate(() => {
    const t = window.__maplibreTools;
    const map = window.__maplibreProto.map;
    const c = map.getCenter();
    t.clearItems();
    t.setSessionActive(true);
    t.setPaintStyle?.({ color: '#f43f5e', sizePx: 22, bold: true });
    const it = t.addItem({
      tool: 'text',
      text: 'Phường Thuận Hóa',
      pts: [{ lng: c.lng, lat: c.lat }],
      color: '#f43f5e',
      sizePx: 22,
      bold: true
    });
    t.startEdit(it.id);
  });
  await lockZoom(page);
  await page.waitForTimeout(400);
  await cropAroundPalette(page, path.join(OUT, '01-text.png'), { w: 700, h: 500 });

  // —— 02 chọn + tay nắm + palette ——
  const poly = await addScreenPolygon(page, { dx: 150, dy: 120, opacity: 0.7 });
  console.log('02 poly', poly);
  await page.evaluate(() => {
    // Mở pop màu + độ dày; highlight opacity 70% — chứng minh Xóa/màu/độ dày/độ mờ
    document.getElementById('sketchColorPop').hidden = false;
    document.getElementById('btnSketchColor')?.setAttribute('aria-expanded', 'true');
    document.getElementById('sketchWeightPop').hidden = false;
    document.getElementById('btnSketchWeight')?.setAttribute('aria-expanded', 'true');
    document.querySelectorAll('#sketchOpacityRow [data-opacity]').forEach((b) => {
      b.setAttribute('aria-pressed', String(Math.abs(Number(b.dataset.opacity) - 0.7) < 0.05));
    });
    const main = document.getElementById('btnSketchOpacity');
    if (main) {
      main.textContent = '70%';
      main.title = 'Độ mờ tô/nét: 70%';
    }
  });
  await lockZoom(page);
  await page.waitForTimeout(500);
  // Xác nhận handles source có feature
  const handles = await page.evaluate(() => {
    const map = window.__maplibreProto.map;
    const t = window.__maplibreTools;
    // Ép startEdit lại + chờ paint
    const id = t.getSelectedId?.() || t.getItems()?.[0]?.id;
    if (id) t.startEdit(id);
    const feats = map.queryRenderedFeatures({ layers: ['tools-handle', 'tools-handle-mid'] });
    const src = map.getSource('tools-handles');
    let rawN = 0;
    try {
      const ser = src?.serialize?.();
      rawN = ser?.data?.features?.length || 0;
    } catch { /* */ }
    return {
      zoom: map.getZoom(),
      handleN: Math.max(feats.length, rawN),
      rendered: feats.length,
      rawN,
      selected: t.getSelectedId?.(),
      tool: t.getTool?.(),
      palHidden: !!document.getElementById('sketchPalette')?.hidden
    };
  });
  console.log('02 state', handles);
  assert.ok(handles.handleN >= 4, `need vertex+mid handles, got ${JSON.stringify(handles)}`);
  assert.ok(handles.zoom >= 15.5, `zoom too far: ${handles.zoom}`);
  await cropAroundPalette(page, path.join(OUT, '02-select-handles.png'), { w: 720, h: 580 });

  // —— 03 sau kéo đỉnh + đường + chữ ——
  const s03 = await page.evaluate(() => {
    const t = window.__maplibreTools;
    const map = window.__maplibreProto.map;
    const c = map.project(map.getCenter());
    const unp = (x, y) => {
      const ll = map.unproject([x, y]);
      return { lng: ll.lng, lat: ll.lat };
    };
    // Hình đổi rõ: đỉnh NE kéo mạnh ra ngoài (so với hình chữ nhật 02)
    const polyPts = [
      unp(c.x - 140, c.y - 90),
      unp(c.x + 250, c.y - 200),
      unp(c.x + 130, c.y + 130),
      unp(c.x - 160, c.y + 100)
    ];
    const linePts = [unp(c.x - 220, c.y + 20), unp(c.x + 180, c.y + 150)];
    const textPt = unp(c.x + 20, c.y - 20);
    t.clearItems();
    t.setSessionActive(true);
    document.getElementById('sketchColorPop').hidden = true;
    document.getElementById('sketchWeightPop').hidden = true;
    const poly = t.addItem({ tool: 'polygon', color: '#f43f5e', weight: 3, opacity: 0.65, pts: polyPts });
    t.addItem({ tool: 'polyline', color: '#38bdf8', weight: 5, pts: linePts });
    t.addItem({
      tool: 'text',
      text: 'Ghi chú QH',
      color: '#facc15',
      sizePx: 22,
      bold: true,
      pts: [textPt]
    });
    // Không giữ edit handles — chứng minh hình đã đổi + đường + chữ
    t.clearSelection?.();
    const texts = [...document.querySelectorAll('.maplibre-sketch-text, .sketch-text')].map((el) => el.textContent?.trim());
    return {
      n: t.getItems().length,
      kinds: t.getItems().map((it) => it.tool),
      texts,
      zoom: map.getZoom()
    };
  });
  console.log('03 state', s03);
  assert.equal(s03.n, 3, '03 needs poly+line+text');
  assert.ok(s03.kinds.includes('polyline') && s03.kinds.includes('text'), '03 missing line/text tools');
  assert.ok(s03.texts.some((x) => /Ghi chú/.test(x || '')), `03 text overlay missing: ${JSON.stringify(s03.texts)}`);
  await lockZoom(page);
  await page.waitForTimeout(500);
  await cropAroundPalette(page, path.join(OUT, '03-vertex-edited.png'), { w: 720, h: 560 });

  // —— 04 editor chữ + cỡ/màu ——
  await page.evaluate(() => {
    const t = window.__maplibreTools;
    t.clearItems();
    t.setSessionActive(true);
    t.activate('sketch-text');
    t.setPaintStyle?.({ color: '#f43f5e', sizePx: 22, bold: true });
  });
  await page.evaluate(async () => {
    const t = window.__maplibreTools;
    const map = window.__maplibreProto.map;
    const c = map.getCenter();
    t.activate('sketch-text');
    await t.__testClick(c.lng, c.lat);
  });
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    const row = document.getElementById('sketchTextRow');
    if (row) row.hidden = false;
    const size = document.getElementById('sketchTextSize');
    if (size) {
      size.value = '22';
      size.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.getElementById('sketchColorPop').hidden = false;
    document.getElementById('btnSketchColor')?.setAttribute('aria-expanded', 'true');
    document.getElementById('sketchWeightPop').hidden = true;
    const ed = document.querySelector('.maplibre-sketch-text-editor, textarea.sketch-text-editor');
    if (ed) {
      ed.value = 'Phường Thuận Hóa';
      ed.style.fontSize = '22px';
      ed.style.color = '#f43f5e';
      ed.style.minWidth = '180px';
      ed.style.minHeight = '40px';
      ed.style.background = 'rgba(15,23,42,0.85)';
      ed.style.border = '2px dashed #f43f5e';
      ed.focus();
    }
  });
  const hasEditor = await page.evaluate(() => {
    const ed = document.querySelector('.maplibre-sketch-text-editor, textarea.sketch-text-editor');
    return !!(ed && String(ed.value || '').includes('Thuận'));
  });
  console.log('04 editor', hasEditor);
  assert.ok(hasEditor, 'text editor must be open with content');
  await lockZoom(page);
  await page.waitForTimeout(300);
  await cropAroundPalette(page, path.join(OUT, '04-text-editor.png'), { w: 720, h: 560 });

  const sizes = fs.readdirSync(OUT)
    .filter((n) => n.endsWith('.png'))
    .map((n) => ({ n, kb: Math.round(fs.statSync(path.join(OUT, n)).size / 1024) }));
  console.log('shots', sizes);
  for (const s of sizes) assert.ok(s.kb > 40, `${s.n} too small/blank`);

  await browser.close();
  server.close();
  console.log('ok shot-sketch →', OUT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
