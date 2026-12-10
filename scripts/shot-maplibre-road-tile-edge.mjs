#!/usr/bin/env node
/**
 * Chụp viền lô MapLibre vs Leaflet — cùng fitBounds (Kinh thành), z~15–16 và pattern z~17–18.
 *   node scripts/shot-maplibre-road-tile-edge.mjs --base=http://127.0.0.1:8787
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile, copyFile } from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || process.env.SHOT_BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-road-tile-edge');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** Cùng bbox Kinh thành / trung tâm Huế — không dựa zoom số. */
const BBOX = {
  mid: [[107.5755, 16.4620], [107.5925, 16.4755]],
  pattern: [[107.5795, 16.4655], [107.5865, 16.4710]]
};
const PAD = { top: 48, bottom: 48, left: 48, right: 48 };

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch {
    try { return require('playwright-core'); }
    catch { return require('playwright'); }
  }
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
  });
}

async function openQuyHoachQhpk(page, engine) {
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(400);
  if (engine === 'maplibre') {
    // Không đổi #qhLevelSelect (tránh fitCityFrame + syncAxis tắt plan).
    await page.evaluate(() => {
      const info = window.__maplibreProto?.paintInfo;
      info?.clearSchemeVisibility?.();
      info?.setPlanVisible?.('qhpk_2000', true);
      info?.setPlanVisible?.('qhct_500', false);
      info?.setPlanVisible?.('qhc_10000', false);
      info?.setPlanVisible?.('ranh_do_an', false);
      info?.resync?.();
      try { window.__maplibreLots?.clear?.(); } catch { /* */ }
    });
    await page.waitForTimeout(600);
  } else {
    await page.evaluate(() => {
      const sel = document.getElementById('qhLevelSelect');
      if (sel && sel.value !== 'qhpk') {
        sel.value = 'qhpk';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await page.waitForTimeout(800);
  }
}

async function fitBounds(page, engine, bbox) {
  await page.evaluate(({ engine: eng, bbox: b, pad }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) throw new Error('no maplibre map');
      map.fitBounds(b, { padding: pad, duration: 0 });
      return;
    }
    const L = window.L;
    const map = window.__qhMap;
    if (!L || !map?.fitBounds) throw new Error('no leaflet map');
    map.fitBounds(L.latLngBounds([b[0][1], b[0][0]], [b[1][1], b[1][0]]), {
      padding: [pad.top, pad.right],
      animate: false
    });
  }, { engine, bbox, pad: PAD });
}

async function waitIdle(page, engine) {
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
    await page.evaluate(async () => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      await new Promise((resolve) => {
        const t = setTimeout(resolve, 8000);
        map.once('idle', () => { clearTimeout(t); resolve(); });
      });
      try { window.__maplibrePaint?.resync?.(); } catch { /* */ }
      try { window.__maplibreProto?.paint?.resync?.(); } catch { /* */ }
    });
    await page.waitForTimeout(1500);
    return;
  }
  await page.waitForFunction(() => !!window.L, { timeout: 120000 });
  await page.waitForTimeout(2000);
  await page.evaluate(async () => {
    const { map } = await import('./js/mapEngine.js');
    window.__qhMap = map;
  });
  await page.waitForFunction(() => typeof window.__qhMap?.fitBounds === 'function', { timeout: 60000 });
  await page.waitForTimeout(1500);
}

async function measureThuanHoa(page, engine) {
  return page.evaluate((eng) => {
    try {
      if (eng === 'maplibre') {
        const map = window.__maplibreProto?.map;
        const feats = map?.queryRenderedFeatures?.({
          layers: (map.getStyle()?.layers || [])
            .map((l) => l.id)
            .filter((id) => /admin|ward|overlay-admin/.test(id))
        }) || [];
        const hit = feats.find((f) => /Thu[aậ]n\s*H[oó]a/i.test(JSON.stringify(f.properties || {})));
        if (!hit?.geometry) return null;
        const g = hit.geometry;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        const walk = (c) => {
          if (!Array.isArray(c)) return;
          if (typeof c[0] === 'number') {
            const p = map.project(c);
            minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
            minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
            return;
          }
          c.forEach(walk);
        };
        walk(g.coordinates);
        return { w: maxX - minX, h: maxY - minY };
      }
      return null;
    } catch { return null; }
  }, engine);
}

async function shotEngine(browser, engine, tag, bbox) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  const url = `${BASE}/?engine=${engine}&_=${Date.now()}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await waitIdle(page, engine);
  await openQuyHoachQhpk(page, engine);
  await page.waitForTimeout(engine === 'maplibre' ? 2500 : 800);
  // Đổi trục/cấp hay gọi fitCityFrame — khóa khung sau khi city-fit xong.
  for (let i = 0; i < 5; i += 1) {
    await fitBounds(page, engine, bbox);
    await page.waitForTimeout(600);
  }
  await waitIdle(page, engine);
  await fitBounds(page, engine, bbox);
  await waitIdle(page, engine);
  if (engine === 'maplibre') {
    await page.evaluate(() => {
      const info = window.__maplibreProto?.paintInfo;
      info?.clearSchemeVisibility?.();
      info?.setPlanVisible?.('qhpk_2000', true);
      info?.resync?.();
      try { window.__maplibreLots?.clear?.(); } catch { /* */ }
    });
    await page.waitForTimeout(1200);
  }
  const mapEl = engine === 'maplibre'
    ? (await page.$('#map, .maplibregl-map, #maplibreMap'))
    : (await page.$('#map, .leaflet-container'));
  const target = mapEl || page;
  const fullPath = path.join(OUT, `${tag}-full.png`);
  await target.screenshot({ path: fullPath, type: 'png' });
  const box = await target.boundingBox();
  let cropPath = null;
  if (box) {
    cropPath = path.join(OUT, `${tag}-crop.png`);
    await page.screenshot({
      path: cropPath,
      type: 'png',
      clip: {
        x: Math.max(0, box.x + box.width * 0.28),
        y: Math.max(0, box.y + box.height * 0.28),
        width: Math.min(box.width * 0.44, 560),
        height: Math.min(box.height * 0.44, 420)
      }
    });
  }
  const measure = await measureThuanHoa(page, engine);
  await page.close();
  return { fullPath, cropPath, measure, engine, tag };
}

async function main() {
  await mkdir(OUT, { recursive: true });

  // Ảnh «trước» từ báo cáo người dùng (nếu có trong assets worker).
  const assetsDir = path.resolve(
    process.env.AGENT_ASSETS
    || path.join(
      process.env.USERPROFILE || '',
      'AppData/Roaming/Cursor/User/globalStorage/anysphere.cursor-agent-worker/worker-data',
      'cursor-agent-worker-81cf467fdc/projects',
      'C-Users-User-Desktop-DA-HTKT-Hue-T9-CloneGit-Cursor-QH-Hue/assets'
    )
  );
  const beforePairs = [
    ['57407b64f0b5b1a0602cc318c0f89037e71b3bc5ee20bf6a7d214509ac354930.png', 'before-maplibre-mid-full.png'],
    ['0ec568e8b19ac03738ec618473e2e90c74a9642f77898cf0351c8c10cc23a8d3.png', 'before-maplibre-pattern-full.png']
  ];
  for (const [srcName, destName] of beforePairs) {
    const src = path.join(assetsDir, srcName);
    if (fs.existsSync(src)) {
      await copyFile(src, path.join(OUT, destName));
    }
  }

  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--use-gl=angle']
  });

  const report = { base: BASE, bbox: BBOX, pad: PAD, shots: [] };
  try {
    for (const [key, bbox] of Object.entries(BBOX)) {
      for (const engine of ['maplibre', 'leaflet']) {
        const tag = `after-${engine}-${key}`;
        console.log('shot', tag);
        const row = await shotEngine(browser, engine, tag, bbox);
        report.shots.push(row);
      }
    }
  } finally {
    await browser.close();
  }

  const ml = report.shots.find((s) => s.tag === 'after-maplibre-mid')?.measure;
  const lf = report.shots.find((s) => s.tag === 'after-leaflet-mid')?.measure;
  if (ml?.w && lf?.w) {
    const dw = Math.abs(ml.w - lf.w) / lf.w;
    const dh = Math.abs(ml.h - lf.h) / lf.h;
    report.frameDelta = { dw, dh, ok: dw <= 0.05 && dh <= 0.05 };
  }

  await writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log('wrote', OUT);
  console.log(JSON.stringify(report.frameDelta || {}, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
