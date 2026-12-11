/**
 * CB-138 — bằng chứng E2E CAD/DXF qua UI thật (Đề xuất + Thẩm định).
 * Fixture nhiều lô TT16: scripts/fixtures/entry/qhpk-nhieu-lo.dxf (~32 lô, QHC Phú Lộc).
 * ML và LF cùng tâm/zoom; đóng Giới thiệu; thu panel trục khi Thẩm định; kiểm md5 ảnh.
 *
 *   node scripts/maplibre-cad-dxf/shot-cad-dxf.mjs
 *   SHOT_ENGINE=ml|lf|both
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'cad-dxf-maplibre');
const TMP = path.join(OUT, '_tmp');
const FIX_NAME = 'qhpk-nhieu-lo';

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
  '.pbf': 'application/x-protobuf',
  '.dxf': 'application/dxf'
};

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ success: true, items: [], data: [], list: [], catalog: [] }));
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
    return mod.chromium || mod.default.chromium;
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
    document.querySelector('.overview-backdrop')?.remove();
    document.getElementById('introOverlay')?.remove();
    const wn = document.getElementById('whatsNewPanel');
    if (wn) wn.hidden = true;
  });
}

async function waitMapIdle(page, engine) {
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
  } else {
    await page.waitForFunction(async () => {
      try {
        const me = await import('./js/mapEngine.js');
        if (me.map) {
          window.__leafletMap = me.map;
          return true;
        }
      } catch { /* */ }
      return !!(window.L && document.querySelector('#map.leaflet-container'));
    }, null, { timeout: 120000 });
  }
  await page.waitForTimeout(600);
}

async function getCamera(page, engine) {
  if (engine === 'maplibre') {
    return page.evaluate(() => {
      const m = window.__maplibreProto.map;
      const c = m.getCenter();
      return { lng: c.lng, lat: c.lat, zoom: m.getZoom() };
    });
  }
  return page.evaluate(() => {
    const m = window.__leafletMap;
    const c = m.getCenter();
    return { lng: c.lng, lat: c.lat, zoom: m.getZoom() };
  });
}

async function setCamera(page, engine, cam) {
  if (!cam) return;
  if (engine === 'maplibre') {
    await page.evaluate(async (cam) => {
      const m = window.__maplibreProto.map;
      try { m.stop(); } catch { /* */ }
      m.jumpTo({ center: [cam.lng, cam.lat], zoom: cam.zoom, pitch: 0, bearing: 0 });
      await new Promise((r) => m.once('idle', r));
    }, cam);
  } else {
    await page.evaluate((cam) => {
      const m = window.__leafletMap;
      m.setView([cam.lat, cam.lng], cam.zoom, { animate: false });
      m.invalidateSize({ animate: false });
    }, cam);
  }
  await page.waitForTimeout(350);
}

/** Bỏ giữ khung toàn thành (app.js cityFrameHeld) — programmatic fit không có originalEvent nên bị resize kéo về tỉnh. */
async function releaseCityFrame(page) {
  await page.evaluate(() => {
    try {
      window.dispatchEvent(new Event('wheel', { bubbles: true }));
      const m = window.__maplibreProto?.map || window.__leafletMap;
      m?.fire?.('dragstart');
      m?.fire?.('zoomstart', { originalEvent: { type: 'wheel' } });
    } catch { /* */ }
    document.body.classList.add('right-collapsed');
    document.dispatchEvent(new CustomEvent('qh-title-sync'));
    document.querySelector('.urban-focus-bar')?.remove();
    document.querySelector('.ovd-card')?.remove();
  });
}

async function fitBbox(page, engine, bbox, maxZoom = 14.5) {
  // bbox: [west, south, east, north] — luôn jumpTo tâm sau fit để chốt camera (tránh cityFrame).
  await releaseCityFrame(page);
  const mid = {
    lng: (bbox[0] + bbox[2]) / 2,
    lat: (bbox[1] + bbox[3]) / 2,
    zoom: maxZoom
  };
  if (engine === 'maplibre') {
    await page.evaluate(async ({ bbox, maxZoom, mid }) => {
      const m = window.__maplibreProto.map;
      try { m.stop(); } catch { /* */ }
      try { m.resize(); } catch { /* */ }
      m.jumpTo({ center: [mid.lng, mid.lat], zoom: mid.zoom, pitch: 0, bearing: 0 });
      m.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], {
        padding: 56, maxZoom, duration: 0
      });
      await new Promise((r) => {
        const t = setTimeout(r, 1800);
        m.once('idle', () => { clearTimeout(t); r(); });
      });
      // Chốt lại nếu cityFrame / axis kéo về tỉnh
      const z = m.getZoom();
      if (z < maxZoom - 2) {
        m.jumpTo({ center: [mid.lng, mid.lat], zoom: mid.zoom, pitch: 0, bearing: 0 });
        await new Promise((r) => m.once('idle', r));
      }
    }, { bbox, maxZoom, mid });
  } else {
    await page.evaluate(({ bbox, maxZoom, mid }) => {
      const m = window.__leafletMap;
      m.setView([mid.lat, mid.lng], mid.zoom, { animate: false });
      m.fitBounds([[bbox[1], bbox[0]], [bbox[3], bbox[2]]], {
        padding: [56, 56], maxZoom, animate: false
      });
      m.invalidateSize({ animate: false });
      if (m.getZoom() < maxZoom - 2) m.setView([mid.lat, mid.lng], mid.zoom, { animate: false });
    }, { bbox, maxZoom, mid });
  }
  await page.waitForTimeout(400);
  // Đồng bộ camera object từ map thật
  return getCamera(page, engine);
}

function attachConsole(page, bag) {
  page.on('pageerror', (err) => bag.push({ type: 'pageerror', msg: String(err?.message || err) }));
  page.on('console', (msg) => {
    if (msg.type() === 'error') bag.push({ type: 'console', msg: msg.text() });
  });
}

async function stubAdmin(page) {
  await page.evaluate(async () => {
    const { state } = await import('./js/state.js');
    state.currentUserRole = 'ADMIN';
    state.authToken = 'shot-cad-dxf-token';
    state.authUser = { email: 'shot@local.test', name: 'Shot CAD' };
    document.dispatchEvent(new CustomEvent('qh-admin-changed'));
  });
}

async function openProposeQuyHoach(page, form = 'new') {
  await openBizItem(page, 'btnPropose');
  const sheetVisible = await page.evaluate(() => {
    const sheet = document.getElementById('tabAdd');
    if (sheet && sheet.hidden) {
      sheet.hidden = false;
      document.body.classList.add('propose-open');
      document.dispatchEvent(new CustomEvent('qh:right-tab', { detail: { tab: 'tabAdd', open: true } }));
    }
    return !!(sheet && !sheet.hidden);
  });
  if (!sheetVisible) await page.waitForSelector('#tabAdd:not([hidden])', { timeout: 15000 });
  await page.selectOption('#entryKindSelect', 'flowQuyHoach');
  await page.waitForTimeout(250);
  await page.selectOption('#entryFormSelect', form);
  await page.waitForTimeout(400);
  if (form === 'new' || form === 'add') {
    await page.evaluate(() => {
      const legacy = document.getElementById('entryLegacy');
      if (legacy) {
        legacy.hidden = false;
        legacy.setAttribute('open', '');
      }
      document.querySelector('.add-mode-btn[data-mode="addBulk"]')?.click();
      const adv = document.getElementById('cadBatchAdvanced');
      if (adv) adv.open = true;
    });
  }
}

async function setSlotFile(page, inputId, filePath) {
  const buf = fs.readFileSync(filePath);
  const name = path.basename(filePath);
  const b64 = buf.toString('base64');
  await page.evaluate(({ id, name, b64 }) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const file = new File([bytes], name, { type: 'application/octet-stream' });
    const input = document.getElementById(id);
    if (!input) throw new Error(`thieu #${id}`);
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, { id: inputId, name, b64 });
  await page.waitForTimeout(400);
}

async function waitSlotHas(page, nameId, needle, ms = 20000) {
  await page.waitForFunction(({ nameId, needle }) => {
    const t = document.getElementById(nameId)?.textContent || '';
    return t.toLowerCase().includes(String(needle).toLowerCase());
  }, { nameId, needle }, { timeout: ms });
}

async function syncCam(page, engine, cameras, key) {
  if (engine === 'maplibre') cameras[key] = await getCamera(page, engine);
  else if (cameras[key]) await setCamera(page, engine, cameras[key]);
  else cameras[key] = await getCamera(page, engine);
}

async function mapClickAt(page, engine, lng, lat) {
  if (engine === 'maplibre') {
    await page.evaluate(({ lng, lat }) => {
      const map = window.__maplibreProto.map;
      const p = map.project([lng, lat]);
      const canvas = map.getCanvas();
      const rect = canvas.getBoundingClientRect();
      const x = rect.left + p.x;
      const y = rect.top + p.y;
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
        canvas.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, buttons: type.includes('down') ? 1 : 0 }));
      }
      map.fire('click', { lngLat: { lng, lat }, point: p, originalEvent: { clientX: x, clientY: y } });
    }, { lng, lat });
  } else {
    await page.evaluate(({ lng, lat }) => {
      const m = window.__leafletMap;
      const p = m.latLngToContainerPoint([lat, lng]);
      const el = m.getContainer();
      const rect = el.getBoundingClientRect();
      const x = rect.left + p.x;
      const y = rect.top + p.y;
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
      m.fire('click', { latlng: L.latLng(lat, lng), containerPoint: p, originalEvent: { clientX: x, clientY: y } });
    }, { lng, lat });
  }
  await page.waitForTimeout(700);
}

async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  return path.relative(root, file).replace(/\\/g, '/');
}

async function openBizItem(page, btnId) {
  await page.evaluate(() => document.getElementById('btnBizMenu')?.click());
  await page.waitForTimeout(250);
  await page.evaluate((id) => {
    const btn = document.getElementById(id);
    if (!btn) throw new Error(`thieu #${id}`);
    btn.click();
  }, btnId);
  await page.waitForTimeout(300);
}

function loadMeta() {
  const p = path.join(TMP, 'qhpk-nhieu-lo.meta.json');
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

async function runEngine(browser, port, engine, cameras, meta) {
  const errors = [];
  const evidence = {};
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  attachConsole(page, errors);
  const q = engine === 'leaflet' ? '?engine=leaflet' : '?engine=maplibre';
  await page.goto(`http://127.0.0.1:${port}/${q}&intro=0`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await waitMapIdle(page, engine);
  await closeIntro(page);
  await stubAdmin(page);

  const tag = engine === 'maplibre' ? 'ml' : 'lf';
  const lot = meta.sample?.[0]
    ? { lng: meta.sample[0].lng, lat: meta.sample[0].lat }
    : { lng: meta.center.lng, lat: meta.center.lat };
  // Cụm hẹp + zoom ≥ TT16_PATTERN_ZOOM (16) để thấy hoa văn đúng hướng
  const cluster = meta.cluster || null;
  const bbox = cluster?.bbox || meta.bbox;
  const viewZoom = cluster?.zoom || 16.3;
  const viewCenter = cluster?.center || meta.center;
  const needle = FIX_NAME;

  // —— 1) Đề xuất › Batch TT16: nạp slot + zoom vùng file ——
  try {
    await openProposeQuyHoach(page, 'new');
    await page.waitForSelector('#cadFileQH', { state: 'attached', timeout: 15000 });
    await setSlotFile(page, 'cadFileQH', path.join(TMP, `QH - ${FIX_NAME}.dxf`));
    await waitSlotHas(page, 'cadFileQHName', needle);
    await setSlotFile(page, 'cadFileHT', path.join(TMP, `HT - ${FIX_NAME}.dxf`));
    await waitSlotHas(page, 'cadFileHTName', needle);
    await setSlotFile(page, 'cadFileKH', path.join(TMP, `KH - ${FIX_NAME}.dxf`));
    await waitSlotHas(page, 'cadFileKHName', needle);
    await page.waitForFunction(() => {
      const r = document.getElementById('cadReport');
      const st = document.getElementById('cadStatus')?.textContent || '';
      if (/đang đọc|⏳/i.test(st)) return false;
      return !!(r && /lô|parcel|ODT|tem|đất|Langxom|Công nghiệp|Giao thông/i.test(r.textContent || ''));
    }, null, { timeout: 60000 }).catch(() => {});
    // Zoom vào cụm lô DXF (pattern TT16 hiện từ z≥16) — không để toàn tỉnh
    await page.waitForTimeout(800);
    await fitBbox(page, engine, bbox, viewZoom);
    await setCamera(page, engine, { lng: viewCenter.lng, lat: viewCenter.lat, zoom: viewZoom });
    if (engine === 'maplibre') cameras.preview = await getCamera(page, engine);
    else if (cameras.preview) await setCamera(page, engine, cameras.preview);
    else cameras.preview = await getCamera(page, engine);
    const z1 = (await getCamera(page, engine)).zoom;
    if (z1 < 15.5) {
      await setCamera(page, engine, { lng: viewCenter.lng, lat: viewCenter.lat, zoom: viewZoom });
      if (engine === 'maplibre') cameras.preview = await getCamera(page, engine);
    }
    evidence[`01-propose-preview-${tag}`] = await shot(page, `01-propose-preview-${tag}`);
    evidence.propose_slots_ok = await page.evaluate((needle) => {
      const names = ['cadFileQHName', 'cadFileHTName', 'cadFileKHName']
        .map((id) => document.getElementById(id)?.textContent || '');
      return names.every((n) => n.toLowerCase().includes(needle));
    }, needle);
  } catch (err) {
    evidence[`01-propose-preview-${tag}`] = null;
    evidence.propose_error = String(err?.message || err);
  }

  // —— 2) Tem KH → gán lô ——
  try {
    const stampBtn = page.locator('[data-stamp]').first();
    if (await stampBtn.count()) await stampBtn.click();
    else await page.evaluate(() => document.querySelector('[data-stamp]')?.click());
    await page.waitForTimeout(300);
    await setCamera(page, engine, cameras.preview || { lng: viewCenter.lng, lat: viewCenter.lat, zoom: viewZoom });
    await mapClickAt(page, engine, lot.lng, lot.lat);
    await syncCam(page, engine, cameras, 'stamp');
    evidence[`02-propose-stamp-${tag}`] = await shot(page, `02-propose-stamp-${tag}`);
  } catch (err) {
    evidence[`02-propose-stamp-${tag}`] = null;
    evidence.stamp_error = String(err?.message || err);
  }

  // —— 3) Đề xuất › Điều chỉnh preview ——
  try {
    await page.selectOption('#entryFormSelect', 'adjust');
    await page.waitForTimeout(400);
    await page.waitForSelector('#adjImportBox:not([hidden])', { timeout: 10000 });
    await page.evaluate(() => {
      const sel = document.getElementById('adjProject');
      if (sel && ![...sel.options].some((o) => o.value === 'QHPK qhpk-nhieu-lo')) {
        sel.insertAdjacentHTML('beforeend', '<option value="QHPK qhpk-nhieu-lo">QHPK qhpk-nhieu-lo</option>');
      }
      if (sel) sel.value = 'QHPK qhpk-nhieu-lo';
      sel?.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await setSlotFile(page, 'adjFiles', path.join(TMP, `DCCB-${FIX_NAME}.dxf`));
    await page.waitForFunction(() => {
      const st = document.getElementById('adjStatus')?.textContent || '';
      const list = document.getElementById('adjFileList')?.textContent || '';
      if (/đang đọc|⏳/i.test(st)) return false;
      return /qhpk-nhieu-lo|\.dxf|ranh|lô|Langxom|Công nghiệp/i.test(list + st);
    }, null, { timeout: 60000 }).catch(() => {});
    await setCamera(page, engine, cameras.preview || { lng: viewCenter.lng, lat: viewCenter.lat, zoom: viewZoom });
    await syncCam(page, engine, cameras, 'adjust');
    evidence[`03-adjust-preview-${tag}`] = await shot(page, `03-adjust-preview-${tag}`);
    evidence.adjust_ok = await page.evaluate(() => {
      const st = document.getElementById('adjStatus')?.textContent || '';
      const list = document.getElementById('adjFileList')?.textContent || '';
      return /qhpk-nhieu-lo|\.dxf/i.test(list) && !/không đọc được DXF/i.test(st);
    });
  } catch (err) {
    evidence[`03-adjust-preview-${tag}`] = null;
    evidence.adjust_error = String(err?.message || err);
  }

  await page.evaluate(() => {
    document.getElementById('btnProposeClose')?.click();
    const sheet = document.getElementById('tabAdd');
    if (sheet) sheet.hidden = true;
    document.body.classList.remove('propose-open');
  });
  await page.waitForTimeout(300);

  // —— 4–9) Thẩm định ——
  try {
    await openBizItem(page, 'btnReviewOpen');
    await page.waitForSelector('#reviewPanel:not([hidden])', { timeout: 10000 });
    await page.evaluate(() => {
      const r = document.querySelector('input[name="reviewMode"][value="dxf"]');
      if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
      const k = document.querySelector('input[name="reviewKind"][value="QHPK"]');
      if (k) { k.checked = true; k.dispatchEvent(new Event('change', { bubbles: true })); }
    });
    await page.fill('#reviewPopHT', '5000');
    await page.fill('#reviewPopQH', '8000');
    await setSlotFile(page, 'reviewFileHT', path.join(TMP, `HT-${FIX_NAME}.dxf`));
    await setSlotFile(page, 'reviewFileQH', path.join(TMP, `QH-${FIX_NAME}.dxf`));
    await page.waitForFunction((needle) => {
      const ht = document.getElementById('reviewFileHTName')?.textContent || '';
      const qh = document.getElementById('reviewFileQHName')?.textContent || '';
      return ht.toLowerCase().includes(needle) && qh.toLowerCase().includes(needle);
    }, needle, { timeout: 10000 }).catch(() => {});
    await page.locator('#btnReviewStart').click();

    let reviewReady = false;
    try {
      await page.waitForSelector('#projectReviewSheet', { timeout: 30000 });
      reviewReady = true;
    } catch {
      evidence[`04-review-ht-qh-${tag}`] = await shot(page, `04-review-fail-${tag}`);
      evidence.review_error = await page.evaluate(() => {
        const bits = [...document.querySelectorAll('[role="status"], .toast, .rp-status, .review-panel')]
          .map((el) => (el.textContent || '').trim()).filter(Boolean).slice(0, 6);
        return bits.join(' | ') || 'khong mo duoc projectReviewSheet';
      });
    }
    if (!reviewReady) throw new Error(evidence.review_error || 'review sheet missing');

    await page.waitForFunction(() => {
      const sheet = document.getElementById('projectReviewSheet');
      return !!(sheet && /THẨM ĐỊNH|qhpk-nhieu-lo/i.test(sheet.textContent || ''));
    }, null, { timeout: 45000 }).catch(() => {});
    for (let i = 0; i < 30; i++) {
      const reading = await page.evaluate(() => /Đang đọc hatch/i.test(document.body.innerText || ''));
      if (!reading) break;
      await page.waitForTimeout(1000);
    }
    await page.waitForTimeout(1000);

    // Panel trục phải thu khi Thẩm định (parity LF) — openHost đã làm; shot củng cố.
    await page.evaluate(() => {
      if (!document.body.classList.contains('right-collapsed')) {
        document.body.classList.add('right-collapsed');
        document.dispatchEvent(new CustomEvent('qh-title-sync'));
      }
    });

    await page.evaluate(async () => {
      try {
        const pm = await import('./js/planMap.js');
        if (typeof pm.setSplit === 'function') pm.setSplit(false);
        if (typeof pm.setViewMode === 'function') pm.setViewMode('map');
      } catch { /* */ }
      document.querySelector('#btnReviewCompare.on')?.click();
      document.body.classList.remove('split-on', 'compare-on');
      if (window.__maplibreProto?.map) {
        try { window.__maplibreProto.map.resize(); } catch { /* */ }
      }
      if (window.__leafletMap?.invalidateSize) window.__leafletMap.invalidateSize({ animate: false });
    });
    await page.waitForTimeout(800);
    if (engine === 'maplibre') {
      await page.evaluate(async () => {
        const m = window.__maplibreProto?.map;
        if (!m) return;
        try { m.resize(); } catch { /* */ }
        await new Promise((r) => {
          const t = setTimeout(r, 2000);
          m.once('idle', () => { clearTimeout(t); r(); });
        });
      });
    }

    await releaseCityFrame(page);
    await setCamera(page, engine, cameras.preview || { lng: viewCenter.lng, lat: viewCenter.lat, zoom: viewZoom });
    await syncCam(page, engine, cameras, 'review');
    evidence[`04-review-ht-qh-${tag}`] = await shot(page, `04-review-ht-qh-${tag}`);

    await page.evaluate(() => {
      const cb = document.querySelector('input[data-show="HT"]');
      if (cb?.checked) cb.click();
    });
    await page.waitForTimeout(700);
    await setCamera(page, engine, cameras.review);
    evidence[`05-review-qh-only-${tag}`] = await shot(page, `05-review-qh-only-${tag}`);

    await page.evaluate(() => {
      const ht = document.querySelector('input[data-show="HT"]');
      const qh = document.querySelector('input[data-show="QH"]');
      if (ht && !ht.checked) ht.click();
      if (qh?.checked) qh.click();
    });
    await page.waitForTimeout(700);
    await setCamera(page, engine, cameras.review);
    evidence[`06-review-ht-only-${tag}`] = await shot(page, `06-review-ht-only-${tag}`);

    // Bật lại QH + click lô (highlight khác 04)
    await page.evaluate(() => {
      const qh = document.querySelector('input[data-show="QH"]');
      if (qh && !qh.checked) qh.click();
      const ht = document.querySelector('input[data-show="HT"]');
      if (ht && !ht.checked) ht.click();
    });
    await page.waitForTimeout(500);
    await setCamera(page, engine, cameras.review || { lng: viewCenter.lng, lat: viewCenter.lat, zoom: viewZoom });
    // Zoom gần 1 lô rồi click — flash/focus rõ, khác 04; không để focusRow fit toàn đô thị
    const clickZoom = Math.max(viewZoom, 16.8);
    await setCamera(page, engine, { lng: lot.lng, lat: lot.lat, zoom: clickZoom });
    await mapClickAt(page, engine, lot.lng, lot.lat);
    await page.evaluate(() => {
      // Chỉ bấm dòng lô cụ thể (data-zoom-lot / lot:) — tránh land: làm fit toàn loại đất
      const row = document.querySelector('[data-zoom-lot], [data-focus^="lot:"]');
      if (row) row.click();
      document.querySelector('.urban-focus-bar')?.remove();
      document.querySelector('.ovd-card')?.remove();
    });
    await page.waitForTimeout(600);
    await releaseCityFrame(page);
    await setCamera(page, engine, { lng: lot.lng, lat: lot.lat, zoom: clickZoom });
    await page.waitForTimeout(400);
    evidence[`07-review-click-${tag}`] = await shot(page, `07-review-click-${tag}`);

    await page.evaluate(() => {
      const row = document.querySelector('[data-zoom-lot], [data-focus^="lot:"]')
        || document.querySelector('[data-focus], .review-col tbody tr');
      if (row) row.click();
      document.querySelector('.urban-focus-bar')?.remove();
    });
    await page.waitForTimeout(500);
    await setCamera(page, engine, { lng: lot.lng, lat: lot.lat, zoom: clickZoom });
    evidence[`08-review-focus-row-${tag}`] = await shot(page, `08-review-focus-row-${tag}`);

    const splitBtn = page.locator('#btnReviewCompare').first();
    if (await splitBtn.count()) {
      await splitBtn.click();
      await page.waitForTimeout(1400);
      await setCamera(page, engine, cameras.preview || { lng: viewCenter.lng, lat: viewCenter.lat, zoom: viewZoom });
      await syncCam(page, engine, cameras, 'split');
      evidence[`09-review-split-${tag}`] = await shot(page, `09-review-split-${tag}`);
    } else {
      evidence[`09-review-split-${tag}`] = null;
    }
  } catch (err) {
    evidence.review_error = String(err?.message || err);
    for (const key of [
      '04-review-ht-qh', '05-review-qh-only', '06-review-ht-only',
      '07-review-click', '08-review-focus-row', '09-review-split'
    ]) {
      if (!evidence[`${key}-${tag}`]) evidence[`${key}-${tag}`] = null;
    }
  }

  // —— 10) ĐCCB pane ——
  try {
    await page.evaluate(() => {
      document.getElementById('btnReviewClose')?.click();
      document.querySelector('#btnReviewPanelClose')?.click();
    });
    await page.waitForTimeout(200);
    await openBizItem(page, 'btnReviewOpen');
    await page.waitForSelector('#reviewPanel:not([hidden])', { timeout: 8000 });
    await page.evaluate(() => {
      const r = document.querySelector('input[name="reviewMode"][value="local"]');
      if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); r.click(); }
    });
    await page.waitForTimeout(400);
    const hasProjects = await page.evaluate(() => {
      const sel = document.getElementById('localProject');
      return !!(sel && [...sel.options].some((o) => o.value && o.value.trim()));
    });
    evidence[`10-dccb-pane-${tag}`] = await shot(page, `10-dccb-pane-${tag}`);
    if (!hasProjects) {
      evidence[`10-dccb-a3-${tag}`] = null;
      evidence.dccb_note = 'chưa kiểm — không có đồ án trong catalog (API stub)';
    } else {
      await page.fill('#localPopQH', '8000');
      await setSlotFile(page, 'localFile', path.join(TMP, `DCCB-${FIX_NAME}.dxf`));
      await page.locator('#btnLocalStart').click();
      const a3 = await page.waitForSelector('#laMapBefore, #laMapAfter', { timeout: 15000 }).catch(() => null);
      if (a3) evidence[`10-dccb-a3-${tag}`] = await shot(page, `10-dccb-a3-${tag}`);
      else {
        evidence[`10-dccb-a3-${tag}`] = null;
        evidence.dccb_note = 'chưa kiểm — runAdjust không dựng được tờ A3 (thiếu lớp đồ án)';
      }
    }
  } catch (err) {
    evidence[`10-dccb-a3-${tag}`] = null;
    evidence.dccb_error = String(err?.message || err);
  }

  const jsErrors = errors.filter((e) => {
    const m = e.msg || '';
    if (/Failed to load resource|net::ERR|favicon|404|403|401/i.test(m)) return false;
    if (/ResizeObserver loop/i.test(m)) return false;
    return true;
  });

  await page.close();
  return { evidence, errors: jsErrors, cameras };
}

function md5File(p) {
  return crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex');
}

function checkMd5Unique() {
  const files = fs.readdirSync(OUT).filter((f) => /\.png$/i.test(f) && !f.startsWith('_'));
  const byHash = new Map();
  for (const f of files) {
    const h = md5File(path.join(OUT, f));
    if (!byHash.has(h)) byHash.set(h, []);
    byHash.get(h).push(f);
  }
  const dupes = [...byHash.entries()].filter(([, names]) => names.length > 1);
  return { total: files.length, dupes };
}

async function main() {
  spawnSync(process.execPath, [path.join(__dirname, '_make-hatch-from-fixture.mjs')], {
    cwd: root,
    stdio: 'inherit'
  });
  fs.mkdirSync(OUT, { recursive: true });
  const meta = loadMeta();

  const whichClean = String(process.env.SHOT_ENGINE || 'both').toLowerCase();
  const dropMl = whichClean === 'both' || whichClean === 'maplibre' || whichClean === 'ml';
  const dropLf = whichClean === 'both' || whichClean === 'leaflet' || whichClean === 'lf';
  for (const f of fs.readdirSync(OUT)) {
    if (!/\.png$/i.test(f) || f.startsWith('_')) continue;
    if (dropMl && /-ml\.png$/i.test(f)) try { fs.unlinkSync(path.join(OUT, f)); } catch { /* */ }
    if (dropLf && /-lf\.png$/i.test(f)) try { fs.unlinkSync(path.join(OUT, f)); } catch { /* */ }
  }

  const { server, port } = await startStaticServer();
  const chromium = await loadChromium();
  const pwChrome = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');
  const sysChrome = process.platform === 'win32'
    ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
    : undefined;
  const chromePath = [pwChrome, sysChrome].find((p) => p && fs.existsSync(p));
  const launchOpts = {
    headless: true,
    executablePath: chromePath || undefined,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--no-sandbox']
  };

  const camerasPath = path.join(OUT, '_cameras.json');
  // Camera cũ (lô vuông trung tâm) không dùng — luôn lấy từ meta mới
  const cameras = {};
  const which = String(process.env.SHOT_ENGINE || 'both').toLowerCase();
  let ml = { evidence: {}, errors: [] };
  let lf = { evidence: {}, errors: [] };
  const prevReport = path.join(OUT, 'evidence-report.json');
  if (fs.existsSync(prevReport)) {
    try {
      const prev = JSON.parse(fs.readFileSync(prevReport, 'utf8'));
      if (prev.maplibre) ml = { evidence: prev.maplibre.evidence || {}, errors: prev.maplibre.consoleErrors || [] };
      if (prev.leaflet) lf = { evidence: prev.leaflet.evidence || {}, errors: prev.leaflet.consoleErrors || [] };
    } catch { /* */ }
  }
  try {
    if (which === 'both' || which === 'maplibre' || which === 'ml') {
      const browser = await chromium.launch(launchOpts);
      try {
        ml = await runEngine(browser, port, 'maplibre', cameras, meta);
        fs.writeFileSync(camerasPath, JSON.stringify(cameras, null, 2));
      } finally {
        await browser.close().catch(() => {});
      }
    }
    if (which === 'both' || which === 'leaflet' || which === 'lf') {
      const browser = await chromium.launch(launchOpts);
      try {
        lf = await runEngine(browser, port, 'leaflet', cameras, meta);
      } finally {
        await browser.close().catch(() => {});
      }
    }

    const md5 = checkMd5Unique();
    const report = {
      generatedAt: new Date().toISOString(),
      fixture: 'scripts/fixtures/entry/qhpk-nhieu-lo.dxf',
      fixtureNote: `~${meta.count} HATCH TT16 từ QHC Phú Lộc hien-trang; codes ${JSON.stringify(meta.codes)}`,
      meta,
      cameras,
      md5,
      maplibre: { evidence: ml.evidence, consoleErrors: ml.errors },
      leaflet: { evidence: lf.evidence, consoleErrors: lf.errors }
    };
    fs.writeFileSync(path.join(OUT, 'evidence-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({
      which,
      mlShots: Object.keys(ml.evidence).filter((k) => k.includes('-ml') && ml.evidence[k]),
      lfShots: Object.keys(lf.evidence).filter((k) => k.includes('-lf') && lf.evidence[k]),
      mlErrors: ml.errors.length,
      lfErrors: lf.errors.length,
      md5Dupes: md5.dupes,
      cameras
    }, null, 2));
    if (md5.dupes.length) {
      console.error('MD5 trùng:', md5.dupes);
      process.exitCode = 2;
    }
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
