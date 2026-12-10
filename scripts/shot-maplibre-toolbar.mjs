/**
 * Chụp kiểm chứng hotfix thanh công cụ MapLibre.
 * Đóng Giới thiệu/toast; vẽ 3 nét màu thật ở z∼14; in không bị palette che.
 *
 *   node scripts/shot-maplibre-toolbar.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'maplibre-toolbar');
fs.mkdirSync(OUT, { recursive: true });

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
    res.writeHead(404); res.end('nf'); return;
  }
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'content-type': type });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  for (const c of [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe')
  ].filter(Boolean)) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

const { chromium } = await import('playwright-core');
const browser = await chromium.launch({
  headless: true,
  executablePath: findChrome() || undefined,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
});

async function prep(page) {
  await page.evaluate(() => {
    document.querySelectorAll(
      '.ov-root, #whatsNewPanel, #faqPanel, #authModal, #maplibreProtoBar, .toast, .qh-toast, #appToast, [id*="toast"], .maplibre-tools-measure-label'
    ).forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
    const toast = document.getElementById('appToast');
    if (toast) {
      toast.hidden = true;
      toast.style.display = 'none';
      toast.classList.remove('show', 'on', 'open');
    }
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('introOverlay')?.remove();
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  await page.waitForTimeout(300);
}

async function waitMapIdle(page, ms = 1500) {
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    if (map.loaded() && !map.isMoving()) return;
    await new Promise((resolve) => {
      const t = setTimeout(resolve, timeout);
      map.once('idle', () => { clearTimeout(t); resolve(); });
    });
  }, ms);
}

async function shotEngine(engine) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const qs = engine === 'leaflet'
    ? 'engine=leaflet&ll=16.463,107.585,14'
    : 'engine=maplibre&ll=16.463,107.585,14';
  await page.goto(`${base}/?${qs}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => window.__maplibreProto?.map && window.__maplibreTools, null, { timeout: 90000 });
  } else {
    await page.waitForFunction(() => document.querySelector('.leaflet-container'), null, { timeout: 90000 });
  }
  await page.waitForTimeout(1200);
  await prep(page);

  await page.screenshot({ path: path.join(OUT, `${engine}-toolbar-full.png`), fullPage: false });

  if (engine === 'maplibre') {
    // —— 3 nét phác thảo (đỏ / xanh lá / xanh dương), tắt đo; tọa độ địa lý cố định @ z14 ——
    await page.evaluate(() => {
      const t = window.__maplibreTools;
      t.clearItems?.();
      t.deactivate?.();
      document.querySelectorAll('.maplibre-tools-measure-label,#appToast,.toast,.qh-toast').forEach((el) => {
        el.style.display = 'none';
        el.hidden = true;
        if ('textContent' in el && el.classList?.contains('maplibre-tools-measure-label')) el.textContent = '';
      });
    });
    // Chờ fitCity/axes xong, rồi khóa z14 (lặp vì load lớp có thể kéo lại toàn thành phố)
    await page.waitForTimeout(2500);
    const zoomCheck = await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      const target = { center: [107.590, 16.467], zoom: 14 };
      let last = { z: map.getZoom(), lng: map.getCenter().lng, lat: map.getCenter().lat };
      for (let i = 0; i < 8; i++) {
        map.stop();
        map.jumpTo(target);
        await new Promise((resolve) => {
          const t = setTimeout(resolve, 900);
          map.once('idle', () => { clearTimeout(t); resolve(); });
        });
        last = { z: map.getZoom(), lng: map.getCenter().lng, lat: map.getCenter().lat };
        if (Math.abs(last.z - 14) < 0.35) break;
      }
      return last;
    });
    console.log('view before draw', zoomCheck);
    if (Math.abs(zoomCheck.z - 14) > 0.6) {
      throw new Error(`cannot lock z14 (got ${zoomCheck.z})`);
    }
    await prep(page);

    await page.evaluate(() => document.getElementById('btnSketch')?.click());
    await page.waitForTimeout(200);

    // ~1,6 km ngang @ Huế — đủ dài rõ ở z14; lệch vĩ độ để 3 nét song song
    const strokes = [
      { color: '#f43f5e', weight: 10, dash: false, dLat: 0.0032 },
      { color: '#22c55e', weight: 7, dash: false, dLat: 0 },
      { color: '#3b82f6', weight: 10, dash: true, dLat: -0.0032 }
    ];
    const origin = { lng: 107.590, lat: 16.467 };
    for (const stroke of strokes) {
      const ok = await page.evaluate(async ([s, o]) => {
        const t = window.__maplibreTools;
        const map = window.__maplibreProto.map;
        // Giữ z14 nếu fitCity xen giữa các nét
        if (Math.abs(map.getZoom() - 14) > 0.5) {
          map.stop();
          map.jumpTo({ center: [o.lng, o.lat], zoom: 14 });
        }
        t.setPaintStyle({ color: s.color, weight: s.weight, dash: s.dash });
        t.activate('sketch-line');
        await t.__testClick(o.lng - 0.008, o.lat + s.dLat);
        await t.__testClick(o.lng + 0.008, o.lat + s.dLat);
        await t.__testFinish();
        const items = t.getItems().filter((it) => it.kind === 'sketch');
        const last = items[items.length - 1];
        return !!(last && last.color === s.color && last.pts?.length >= 2);
      }, [stroke, origin]);
      if (!ok) console.warn('stroke fail', stroke.color);
      await page.waitForTimeout(200);
    }

    const summary = await page.evaluate(() => {
      const items = window.__maplibreTools.getItems().filter((it) => it.kind === 'sketch');
      return items.map((it) => ({ color: it.color, weight: it.weight, dash: !!it.dash, n: it.pts?.length || 0 }));
    });
    console.log('sketch strokes', JSON.stringify(summary));
    if (summary.length < 3) throw new Error(`expected 3 sketch strokes, got ${summary.length}`);

    // Khung quanh 3 nét, khóa maxZoom 14.2
    await page.evaluate(async () => {
      const t = window.__maplibreTools;
      const map = window.__maplibreProto.map;
      const pts = t.getItems().filter((it) => it.kind === 'sketch').flatMap((it) => it.pts || []);
      map.stop();
      if (pts.length >= 2) {
        let west = pts[0].lng; let east = pts[0].lng;
        let south = pts[0].lat; let north = pts[0].lat;
        for (const p of pts) {
          west = Math.min(west, p.lng); east = Math.max(east, p.lng);
          south = Math.min(south, p.lat); north = Math.max(north, p.lat);
        }
        const pad = 0.0015;
        map.fitBounds([[west - pad, south - pad], [east + pad, north + pad]], {
          padding: 80,
          maxZoom: 14.2,
          duration: 0
        });
      } else {
        map.jumpTo({ center: [107.590, 16.467], zoom: 14 });
      }
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 1200);
        map.once('idle', () => { clearTimeout(timer); resolve(); });
      });
      // Nếu vẫn thấp hơn z13 — ép lại
      if (map.getZoom() < 13.5) {
        map.jumpTo({ center: [107.590, 16.467], zoom: 14 });
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 900);
          map.once('idle', () => { clearTimeout(timer); resolve(); });
        });
      }
    });

    // Ẩn palette + nhãn + toast khi chụp nét
    await page.evaluate(() => {
      const pal = document.getElementById('sketchPalette');
      if (pal) { pal.hidden = true; pal.setAttribute('hidden', ''); }
      document.getElementById('btnSketch')?.setAttribute('aria-pressed', 'false');
      window.__maplibreTools?.deactivate?.();
      document.querySelectorAll('.maplibre-tools-measure-label,#appToast,.toast,.qh-toast').forEach((el) => {
        el.style.display = 'none';
        el.hidden = true;
      });
    });
    await prep(page);
    await waitMapIdle(page);
    const viewAfter = await page.evaluate(() => ({
      z: window.__maplibreProto.map.getZoom(),
      layers: window.__maplibreProto.map.getStyle()?.layers?.some((l) => l.id === 'tools-line')
    }));
    console.log('view after fit', viewAfter);
    await page.screenshot({ path: path.join(OUT, 'maplibre-sketch-3colors.png') });

    // Crop giữa bản đồ (phóng vùng có 3 nét ngang)
    const box = await page.evaluate(() => {
      const map = document.getElementById('map');
      const r = map.getBoundingClientRect();
      return {
        x: r.x + r.width * 0.12,
        y: r.y + r.height * 0.30,
        width: r.width * 0.72,
        height: r.height * 0.40
      };
    });
    await page.screenshot({
      path: path.join(OUT, 'maplibre-sketch-3colors-crop.png'),
      clip: {
        x: Math.max(0, box.x),
        y: Math.max(0, box.y),
        width: Math.min(1000, box.width),
        height: Math.min(480, box.height)
      }
    });

    // Palette mở (để kiểm chứng UI)
    await page.evaluate(() => document.getElementById('btnSketch')?.click());
    await page.waitForTimeout(200);
    await page.locator('#sketchPalette').screenshot({ path: path.join(OUT, 'maplibre-sketch-palette.png') }).catch(() => {});

    // Measure — xóa nét sketch trước khi đo
    await page.evaluate(async () => {
      const t = window.__maplibreTools;
      t.clearItems();
      t.deactivate();
      const c = window.__maplibreProto.map.getCenter();
      t.activate('measure-distance');
      await t.__testClick(c.lng - 0.008, c.lat - 0.004);
      await t.__testClick(c.lng + 0.008, c.lat + 0.004);
      await t.__testFinish();
    });
    await prep(page);
    await page.screenshot({ path: path.join(OUT, 'maplibre-measure.png') });

    // Print: ép mở palette rồi bấm In → palette phải tự đóng; hộp «Xuất bản đồ» không bị che
    await page.evaluate(() => {
      const pal = document.getElementById('sketchPalette');
      if (pal) {
        pal.hidden = false;
        pal.removeAttribute('hidden');
        pal.style.display = '';
      }
      document.getElementById('btnSketch')?.setAttribute('aria-pressed', 'true');
      document.getElementById('btnSketch')?.classList.add('active');
    });
    await page.waitForTimeout(200);
    const openedPal = await page.evaluate(() => {
      const pal = document.getElementById('sketchPalette');
      return !!(pal && !pal.hidden && getComputedStyle(pal).display !== 'none');
    });
    console.log('palette before print', openedPal);
    if (!openedPal) throw new Error('failed to open palette before print proof');
    await page.evaluate(() => document.getElementById('btnPrintA3')?.click());
    await page.waitForTimeout(500);
    const printState = await page.evaluate(() => {
      const pal = document.getElementById('sketchPalette');
      const pin = document.getElementById('btnSketchPin');
      const preview = document.getElementById('printPreview');
      const dock = document.querySelector('.print-dock');
      return {
        paletteHidden: !pal || pal.hidden || getComputedStyle(pal).display === 'none',
        pinHidden: !pin || pin.hidden || getComputedStyle(pin).display === 'none',
        printOpen: preview && !preview.hidden,
        printOn: document.body.classList.contains('print-preview-on'),
        dockVisible: !!(dock && !dock.hidden && getComputedStyle(dock).display !== 'none'),
        previewZ: preview ? getComputedStyle(preview).zIndex : null,
        toolbarZ: getComputedStyle(document.querySelector('.map-toolbar')).zIndex
      };
    });
    console.log('print overlap check', printState);
    if (!printState.paletteHidden) throw new Error('palette still open over print dock');
    if (!printState.printOn) throw new Error('missing print-preview-on');
    await prep(page);
    await page.screenshot({ path: path.join(OUT, 'maplibre-print-preview.png') });
    await page.evaluate(() => {
      const p = document.getElementById('printPreview');
      if (p) p.hidden = true;
      document.body.classList.remove('print-preview-on');
    });

    // Share — chụp sau khi có ll trên URL (toast ẩn)
    await page.evaluate(() => document.getElementById('btnShareView')?.click());
    await page.waitForTimeout(200);
    await prep(page);
    await page.screenshot({ path: path.join(OUT, 'maplibre-share-url.png') });
  }

  await page.close();
}

try {
  await shotEngine('maplibre');
  await shotEngine('leaflet');
  console.log('shots →', OUT);
  console.log(fs.readdirSync(OUT).join('\n'));
} finally {
  await browser.close().catch(() => {});
  server.close();
}
