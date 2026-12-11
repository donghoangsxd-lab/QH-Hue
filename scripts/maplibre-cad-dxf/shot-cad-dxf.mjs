/**
 * CB-138 — bằng chứng E2E CAD/DXF qua UI thật (Đề xuất + Thẩm định).
 * Fixture: scripts/fixtures/entry/dat-va-tuyen.dxf (đổi tên slot).
 * Thẩm định/ĐCCB cần HATCH → bản tạm từ cùng tọa độ (_make-hatch-from-fixture.mjs).
 * ML và LF cùng tâm/zoom; đóng Giới thiệu; ghi console errors.
 *
 *   node scripts/maplibre-cad-dxf/_make-hatch-from-fixture.mjs
 *   node scripts/maplibre-cad-dxf/shot-cad-dxf.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'cad-dxf-maplibre');
const TMP = path.join(OUT, '_tmp');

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
      // Cad pending / catalog stubs — tránh toast HTTP lỗi trên Batch TT16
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

async function zoomToLot(page, engine, lot, zoom = 15.5) {
  await setCamera(page, engine, { lng: lot.lng, lat: lot.lat, zoom });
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
  await page.waitForTimeout(500);
}

async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  return path.relative(root, file).replace(/\\/g, '/');
}

/** Tâm lô fixture (đã buildParcels HUE_3 từ _make-hatch-from-fixture). */
const LOT = { lng: 107.585939, lat: 16.463901 };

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

async function runEngine(browser, port, engine, cameras) {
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
  const lot = LOT;

  // —— 1) Đề xuất › Batch TT16: nạp slot ——
  try {
    await openProposeQuyHoach(page, 'new');
    await page.waitForSelector('#cadFileQH', { state: 'attached', timeout: 15000 });
    await setSlotFile(page, 'cadFileQH', path.join(TMP, 'QH - dat-va-tuyen.dxf'));
    await waitSlotHas(page, 'cadFileQHName', 'dat-va-tuyen');
    await setSlotFile(page, 'cadFileHT', path.join(TMP, 'HT - dat-va-tuyen.dxf'));
    await waitSlotHas(page, 'cadFileHTName', 'dat-va-tuyen');
    await setSlotFile(page, 'cadFileKH', path.join(TMP, 'KH - dat-va-tuyen.dxf'));
    await waitSlotHas(page, 'cadFileKHName', 'dat-va-tuyen');
    await page.waitForFunction(() => {
      const r = document.getElementById('cadReport');
      const st = document.getElementById('cadStatus')?.textContent || '';
      if (/đang đọc|⏳/i.test(st)) return false;
      return !!(r && /lô|parcel|ODT|tem|đất/i.test(r.textContent || ''));
    }, null, { timeout: 45000 }).catch(() => {});
    await zoomToLot(page, engine, lot, 15.2);
    if (engine === 'maplibre') cameras.preview = await getCamera(page, engine);
    else if (cameras.preview) await setCamera(page, engine, cameras.preview);
    else cameras.preview = await getCamera(page, engine);
    evidence[`01-propose-preview-${tag}`] = await shot(page, `01-propose-preview-${tag}`);
    evidence.propose_slots_ok = await page.evaluate(() => {
      const names = ['cadFileQHName', 'cadFileHTName', 'cadFileKHName']
        .map((id) => document.getElementById(id)?.textContent || '');
      return names.every((n) => /dat-va-tuyen/i.test(n));
    });
  } catch (err) {
    evidence[`01-propose-preview-${tag}`] = null;
    evidence.propose_error = String(err?.message || err);
  }

  // —— 2) Tem KH → gán lô ——
  try {
    const stampBtn = page.locator('[data-stamp]').first();
    if (await stampBtn.count()) {
      await stampBtn.click();
      await page.waitForTimeout(300);
    } else {
      await page.evaluate(() => {
        document.querySelector('[data-stamp]')?.click();
      });
    }
    await zoomToLot(page, engine, lot, 15.2);
    await mapClickAt(page, engine, lot.lng, lot.lat);
    if (engine === 'maplibre') cameras.stamp = await getCamera(page, engine);
    else if (cameras.stamp) await setCamera(page, engine, cameras.stamp);
    else cameras.stamp = await getCamera(page, engine);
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
      if (sel && ![...sel.options].some((o) => o.value === 'QHPK dat-va-tuyen')) {
        sel.insertAdjacentHTML('beforeend', '<option value="QHPK dat-va-tuyen">QHPK dat-va-tuyen</option>');
      }
      if (sel) sel.value = 'QHPK dat-va-tuyen';
      sel?.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await setSlotFile(page, 'adjFiles', path.join(TMP, 'DCCB-dat-va-tuyen.dxf'));
    await page.waitForFunction(() => {
      const st = document.getElementById('adjStatus')?.textContent || '';
      const list = document.getElementById('adjFileList')?.textContent || '';
      if (/đang đọc|⏳/i.test(st)) return false;
      return /dat-va-tuyen|\.dxf|ranh|lô|ODT/i.test(list + st);
    }, null, { timeout: 45000 }).catch(() => {});
    await zoomToLot(page, engine, lot, 15.2);
    if (engine === 'maplibre') cameras.adjust = await getCamera(page, engine);
    else if (cameras.adjust) await setCamera(page, engine, cameras.adjust);
    else cameras.adjust = await getCamera(page, engine);
    evidence[`03-adjust-preview-${tag}`] = await shot(page, `03-adjust-preview-${tag}`);
    evidence.adjust_ok = await page.evaluate(() => {
      const st = document.getElementById('adjStatus')?.textContent || '';
      const list = document.getElementById('adjFileList')?.textContent || '';
      return /dat-va-tuyen|\.dxf/i.test(list) && !/không đọc được DXF/i.test(st);
    });
  } catch (err) {
    evidence[`03-adjust-preview-${tag}`] = null;
    evidence.adjust_error = String(err?.message || err);
  }

  // Đóng đề xuất
  await page.evaluate(() => {
    document.getElementById('btnProposeClose')?.click();
    const sheet = document.getElementById('tabAdd');
    if (sheet) sheet.hidden = true;
    document.body.classList.remove('propose-open');
  });
  await page.waitForTimeout(300);

  // —— 4) Thẩm định cân đối đất ——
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
    await setSlotFile(page, 'reviewFileHT', path.join(TMP, 'HT-dat-va-tuyen.dxf'));
    await setSlotFile(page, 'reviewFileQH', path.join(TMP, 'QH-dat-va-tuyen.dxf'));
    await page.waitForFunction(() => {
      const ht = document.getElementById('reviewFileHTName')?.textContent || '';
      const qh = document.getElementById('reviewFileQHName')?.textContent || '';
      return /dat-va-tuyen/i.test(ht) && /dat-va-tuyen/i.test(qh);
    }, null, { timeout: 10000 }).catch(() => {});
    await page.locator('#btnReviewStart').click();
    // Sheet có thể mở chậm; nếu toast lỗi thì chụp trạng thái và dừng nhánh review
    let reviewReady = false;
    try {
      await page.waitForSelector('#projectReviewSheet', { timeout: 20000 });
      reviewReady = true;
    } catch {
      evidence[`04-review-ht-qh-${tag}`] = await shot(page, `04-review-fail-${tag}`);
      evidence.review_error = await page.evaluate(() => {
        const bits = [...document.querySelectorAll('[role="status"], .toast, .rp-status, .review-panel')]
          .map((el) => (el.textContent || '').trim()).filter(Boolean).slice(0, 6);
        return bits.join(' | ') || 'khong mo duoc projectReviewSheet';
      });
    }
    if (reviewReady) {
      await page.waitForFunction(() => {
        const sheet = document.getElementById('projectReviewSheet');
        if (!sheet) return false;
        const txt = sheet.textContent || '';
        return /dat-va-tuyen|THẨM ĐỊNH/i.test(txt);
      }, null, { timeout: 30000 }).catch(() => {});
      // Chờ đọc hatch tối đa 25s rồi chụp dù toast còn
      for (let i = 0; i < 25; i++) {
        const reading = await page.evaluate(() => /Đang đọc hatch/i.test(document.body.innerText || ''));
        if (!reading) break;
        await page.waitForTimeout(1000);
      }
      await page.waitForTimeout(800);
    }
    if (!reviewReady) throw new Error(evidence.review_error || 'review sheet missing');
    // Tắt so sánh đô thị / split nền — tránh canvas đen che lớp DXF thẩm định
    await page.evaluate(async () => {
      try {
        const pm = await import('./js/planMap.js');
        if (typeof pm.setSplit === 'function') pm.setSplit(false);
        if (typeof pm.setViewMode === 'function') pm.setViewMode('map');
        if (typeof pm.toggleSplit === 'function' && pm.isSplitOn?.()) pm.toggleSplit();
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
    await zoomToLot(page, engine, lot, 15.2);
    if (engine === 'maplibre') cameras.review = await getCamera(page, engine);
    else if (cameras.review) await setCamera(page, engine, cameras.review);
    else cameras.review = await getCamera(page, engine);
    evidence[`04-review-ht-qh-${tag}`] = await shot(page, `04-review-ht-qh-${tag}`);

    // Tắt HT
    await page.evaluate(() => {
      const cb = document.querySelector('input[data-show="HT"]');
      if (cb?.checked) cb.click();
    });
    await page.waitForTimeout(600);
    await zoomToLot(page, engine, lot, 15.2);
    evidence[`05-review-qh-only-${tag}`] = await shot(page, `05-review-qh-only-${tag}`);

    // Bật HT, tắt QH
    await page.evaluate(() => {
      const ht = document.querySelector('input[data-show="HT"]');
      const qh = document.querySelector('input[data-show="QH"]');
      if (ht && !ht.checked) ht.click();
      if (qh?.checked) qh.click();
    });
    await page.waitForTimeout(600);
    await zoomToLot(page, engine, lot, 15.2);
    evidence[`06-review-ht-only-${tag}`] = await shot(page, `06-review-ht-only-${tag}`);

    // Bật lại QH, click lô
    await page.evaluate(() => {
      const qh = document.querySelector('input[data-show="QH"]');
      if (qh && !qh.checked) qh.click();
    });
    await page.waitForTimeout(500);
    await zoomToLot(page, engine, lot, 15.2);
    await mapClickAt(page, engine, lot.lng, lot.lat);
    evidence[`07-review-click-${tag}`] = await shot(page, `07-review-click-${tag}`);

    // Focus dòng bảng
    await page.evaluate(() => {
      const row = document.querySelector('[data-focus], [data-zoom-lot], .review-col tr[data-focus]');
      if (row) row.click();
      else document.querySelector('.review-col tbody tr')?.click();
    });
    await page.waitForTimeout(700);
    await zoomToLot(page, engine, lot, 15.2);
    evidence[`08-review-focus-row-${tag}`] = await shot(page, `08-review-focus-row-${tag}`);

    // Split so sánh
    const splitBtn = page.locator('#btnReviewCompare').first();
    if (await splitBtn.count()) {
      await splitBtn.click();
      await page.waitForTimeout(1200);
      await zoomToLot(page, engine, lot, 15.2);
      evidence[`09-review-split-${tag}`] = await shot(page, `09-review-split-${tag}`);
    } else {
      evidence[`09-review-split-${tag}`] = null;
    }
  } catch (err) {
    evidence.review_error = String(err?.message || err);
    for (const i of [4, 5, 6, 7, 8, 9]) {
      const key = [
        '04-review-ht-qh', '05-review-qh-only', '06-review-ht-only',
        '07-review-click', '08-review-focus-row', '09-review-split'
      ][i - 4];
      if (!evidence[`${key}-${tag}`]) evidence[`${key}-${tag}`] = null;
    }
  }

  // —— 5) ĐCCB / A3 mini (cần đồ án catalog — thường chưa kiểm offline) ——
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
      await setSlotFile(page, 'localFile', path.join(TMP, 'DCCB-dat-va-tuyen.dxf'));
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
    // Bỏ 404 tile / favicon / network stub thường gặp
    if (/Failed to load resource|net::ERR|favicon|404|403|401/i.test(m)) return false;
    if (/ResizeObserver loop/i.test(m)) return false;
    return true;
  });

  await page.close();
  return { evidence, errors: jsErrors, cameras };
}

async function main() {
  spawnSync(process.execPath, [path.join(__dirname, '_make-hatch-from-fixture.mjs')], {
    cwd: root,
    stdio: 'inherit'
  });
  fs.mkdirSync(OUT, { recursive: true });

  // Chỉ xóa ảnh của engine đang chạy (giữ ảnh engine kia khi SHOT_ENGINE=ml|lf)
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
  const cameras = fs.existsSync(camerasPath)
    ? JSON.parse(fs.readFileSync(camerasPath, 'utf8'))
    : {};
  const which = String(process.env.SHOT_ENGINE || 'both').toLowerCase();
  let ml = { evidence: {}, errors: [] };
  let lf = { evidence: {}, errors: [] };
  // Giữ evidence cũ nếu chạy từng engine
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
        ml = await runEngine(browser, port, 'maplibre', cameras);
        fs.writeFileSync(camerasPath, JSON.stringify(cameras, null, 2));
      } finally {
        await browser.close().catch(() => {});
      }
    }
    if (which === 'both' || which === 'leaflet' || which === 'lf') {
      const browser = await chromium.launch(launchOpts);
      try {
        lf = await runEngine(browser, port, 'leaflet', cameras);
      } finally {
        await browser.close().catch(() => {});
      }
    }

    const report = {
      generatedAt: new Date().toISOString(),
      fixture: 'scripts/fixtures/entry/dat-va-tuyen.dxf',
      fixtureNote: 'Repo fixture: 1 LWPOLYLINE HT_DAT_ODT + 2 INSERT (ODT, TRAM). Thẩm định/ĐCCB dùng bản HATCH tạm cùng tọa độ (_tmp/).',
      cameras,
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
      cameras
    }, null, 2));
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
