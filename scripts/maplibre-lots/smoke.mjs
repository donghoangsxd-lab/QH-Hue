/**
 * Smoke STEP 6: gắn initLotInteraction lên bản mẫu ?engine=maplibre (không sửa boot.js).
 * Chụp thẻ lô + chọn nhiều vào docs/screenshots/maplibre-step6/.
 *
 *   node scripts/maplibre-lots/unit.mjs
 *   node scripts/maplibre-lots/smoke.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'maplibre-step6');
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
    res.writeHead(404);
    res.end('nf');
    return;
  }
  const range = req.headers.range;
  const stat = fs.statSync(file);
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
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

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    'C:\\\\Program Files\\\\Google\\\\Chrome\\\\Application\\\\chrome.exe',
    'C:\\\\Program Files (x86)\\\\Microsoft\\\\Edge\\\\Application\\\\msedge.exe'
  ].filter(Boolean);
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

const { chromium } = await import('playwright-core');
const exe = findChrome();
const browser = await chromium.launch({
  headless: true,
  executablePath: exe || undefined,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${base}/?engine=maplibre&ll=16.4625,107.5865,17`, {
  waitUntil: 'load',
  timeout: 120000
});
await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
await page.waitForTimeout(1500);

// Đóng Giới thiệu trước khi chụp.
await page.evaluate(() => {
  document.getElementById('overviewModal')?.classList.add('hidden');
  document.getElementById('btnCloseOverview')?.click();
  document.querySelector('#overviewModal .ov-close')?.click();
  const ov = document.getElementById('overviewModal');
  if (ov) {
    ov.style.display = 'none';
    ov.setAttribute('hidden', '');
    ov.classList.remove('is-open', 'open');
  }
  document.body.classList.remove('overview-open');
});

const attach = await page.evaluate(async () => {
  const map = window.__maplibreProto?.map;
  if (!map) return { ok: false, err: 'no map' };
  // Ẩn thẻ prototype (#maplibreLotPopup); STEP 6 dùng #maplibreLotsPanel riêng.
  try {
    window.__maplibreProto.clickApi?.clear?.();
    const oldHost = document.getElementById('maplibreLotPopup');
    if (oldHost) {
      oldHost.style.display = 'none';
      oldHost.innerHTML = '';
      oldHost.setAttribute('hidden', '');
    }
  } catch { /* */ }
  const mod = await import('./js/maplibre/lots/index.js');
  const layerIds = window.__maplibreProto.paintInfo?.layerIds
    || map.getStyle().layers.map((l) => l.id).filter((id) => /-(solid|white)$/.test(id) || /-pat-/.test(id));
  mod.initLotInteraction(map, {
    layerIds,
    plans: window.__maplibreProto.plans,
    exposeGlobal: true
  });
  return {
    ok: true,
    layers: layerIds.length,
    hasApi: !!window.__maplibreLots?.api
  };
});
console.log('attach', JSON.stringify(attach));

await page.evaluate(async () => {
  const map = window.__maplibreProto.map;
  map.jumpTo({ center: [107.5865, 16.4625], zoom: 17 });
  await new Promise((r) => map.once('idle', r));
  window.__maplibreProto.paintInfo?.resync?.();
  await new Promise((r) => setTimeout(r, 600));
  await new Promise((r) => map.once('idle', r));
});

// Click trung tâm → thẻ một lô.
const box = await page.locator('#map').boundingBox();
const cx = box.x + box.width / 2;
const cy = box.y + box.height / 2;
await page.mouse.click(cx, cy);
await page.waitForTimeout(800);

const single = await page.evaluate(() => {
  // Ẩn mọi thẻ prototype còn sót giữa màn hình.
  const proto = document.getElementById('maplibreLotPopup');
  if (proto) { proto.style.display = 'none'; proto.innerHTML = ''; proto.hidden = true; }
  const host = document.getElementById('maplibreLotsPanel');
  const wrap = host?.querySelector('.leaflet-popup-content-wrapper');
  const visible = !!(host && host.classList.contains('is-open')
    && getComputedStyle(host).display !== 'none');
  const bg = wrap ? getComputedStyle(wrap).backgroundColor : '';
  const opaque = (() => {
    const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)$/.exec(bg || '');
    if (!m) return !!(bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)');
    const a = m[4] == null ? 1 : Number(m[4]);
    return a >= 0.95;
  })();
  const rect = host?.getBoundingClientRect?.();
  return {
    visible,
    opaque,
    bg,
    parent: host?.parentElement?.id || host?.parentElement?.className || '',
    inSlot: host?.parentElement?.id === 'planInfoSlot',
    hasWrapper: !!wrap,
    hasCard: !!host?.querySelector('.land-popup, .maplibre-lot-card, .lp-metrics'),
    hasCite: !!host?.querySelector('[data-lot-cite], .pp-cite-btn'),
    hasBuildup: !!host?.querySelector('[data-lot-buildup-run], .pp-buildup-btn'),
    selection: window.__maplibreLots?.api?.getSelection?.()?.length || 0,
    htmlLen: host?.querySelector('.leaflet-popup-content')?.innerHTML?.length || 0,
    box: rect ? { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) } : null,
    protoVisible: !!(proto && getComputedStyle(proto).display !== 'none' && !proto.hidden)
  };
});
console.log('single', JSON.stringify(single));
if (!single.opaque || !single.hasWrapper || single.protoVisible) {
  console.error('panel nền chưa đục / thiếu wrapper / prototype còn hiện', single);
}
await page.screenshot({ path: path.join(OUT, 'lot-card.png'), fullPage: false });

// Multi-pick: chọn programatically ≥2 lô khác id (tránh xung đột listener prototype cùng host).
const multi = await page.evaluate(() => {
  const map = window.__maplibreProto.map;
  const api = window.__maplibreLots?.api;
  if (!api) return { selection: 0, err: 'no api' };
  const layers = (api.layerIds?.() || window.__maplibreLots.layerIds?.() || [])
    .filter((id) => map.getLayer(id));
  // Fallback: lấy layerIds từ closure qua search + query.
  const ids = layers.length
    ? layers
    : map.getStyle().layers.map((l) => l.id).filter((id) => /-(solid|white)$/.test(id));
  let feats = [];
  try { feats = map.queryRenderedFeatures({ layers: ids }); } catch { feats = []; }
  const uniq = [];
  const seen = new Set();
  for (const f of feats) {
    const id = String(f.id ?? f.properties?.i ?? '');
    if (!id || seen.has(id)) continue;
    if (f.properties?.bi_thay_the === true) continue;
    seen.add(id);
    uniq.push(f);
    if (uniq.length >= 3) break;
  }
  api.clear();
  if (uniq[0]) api.selectFeature(uniq[0]);
  if (uniq[1]) api.selectFeature(uniq[1], { multi: true });
  if (uniq[2]) api.selectFeature(uniq[2], { multi: true });
  const proto = document.getElementById('maplibreLotPopup');
  if (proto) { proto.style.display = 'none'; proto.innerHTML = ''; proto.hidden = true; }
  const host = document.getElementById('maplibreLotsPanel');
  const wrap = host?.querySelector('.leaflet-popup-content-wrapper');
  const bg = wrap ? getComputedStyle(wrap).backgroundColor : '';
  const opaque = (() => {
    const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)$/.exec(bg || '');
    if (!m) return !!(bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)');
    const a = m[4] == null ? 1 : Number(m[4]);
    return a >= 0.95;
  })();
  const rect = host?.getBoundingClientRect?.();
  return {
    candidates: uniq.length,
    selection: api.getSelection()?.length || 0,
    isMulti: !!host?.querySelector('.land-popup-multi, .lp-mix'),
    hasPct: !!host?.querySelector('.lp-mix-pct'),
    opaque,
    bg,
    parent: host?.parentElement?.id || '',
    inSlot: host?.parentElement?.id === 'planInfoSlot',
    box: rect ? { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) } : null,
    outlineFeats: map.getSource('maplibre-lots-outline')
      ? (map.getSource('maplibre-lots-outline')._data?.features?.length
        || map.getSource('maplibre-lots-outline').serialize?.()?.data?.features?.length
        || null)
      : null,
    htmlLen: host?.querySelector('.leaflet-popup-content')?.innerHTML?.length || 0
  };
});
console.log('multi', JSON.stringify(multi));
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(OUT, 'multi-pick.png'), fullPage: false });

// Tìm kiếm qua API.
const search = await page.evaluate(() => {
  const r = window.__maplibreLots?.api?.search?.('dat') || { count: 0 };
  return { count: r.count, hasFirst: !!r.first };
});
console.log('search', JSON.stringify(search));

const report = {
  attach,
  single,
  multi,
  search,
  pageErrors: pageErrors.slice(0, 8),
  chrome: exe || 'bundled'
};
fs.writeFileSync(path.join(OUT, 'smoke-report.json'), JSON.stringify(report, null, 2));

const ok = attach.ok
  && single.visible
  && single.opaque
  && single.hasWrapper
  && !single.protoVisible
  && multi.selection >= 2
  && multi.isMulti
  && multi.opaque;
await browser.close();
server.close();

if (!ok) {
  console.error('maplibre-lots smoke FAILED', report);
  process.exit(1);
}
console.log('maplibre-lots smoke: OK →', OUT);
