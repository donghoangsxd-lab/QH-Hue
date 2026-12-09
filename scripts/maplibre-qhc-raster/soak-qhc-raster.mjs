#!/usr/bin/env node
/**
 * Soak 5 phút pan/zoom với 1 bản raster QHC bật (click thật panel B) — heap phút 2→5 ≤ 20%.
 *
 *   node scripts/maplibre-qhc-raster/soak-qhc-raster.mjs --base=http://127.0.0.1:8787
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || process.env.SHOT_BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-qhc-raster');
const SOAK_MS = Number(process.env.SOAK_MS || 300000);
const LAYER_ID = arg('layer') || 'bando_dh_ptkh_kvtdt_1_25n';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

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

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    channel: process.env.CHROME_CHANNEL || 'chrome',
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--js-flags=--expose-gc', '--enable-precise-memory-info']
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  const page = await context.newPage();
  await page.goto(`${BASE}/?engine=maplibre&ll=16.4637,107.5905,12`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await closeIntro(page);
  await page.waitForFunction(() => !!window.__maplibreQhcRaster, null, { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(1500);

  // Panel B — click thật droplist / mục Quy hoạch.
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.evaluate(() => {
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
  });
  await page.waitForTimeout(500);

  await page.evaluate(() => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhc25';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await page.waitForTimeout(1200);

  // Mở fold catalog để hiện dòng bản 06.
  await page.evaluate(() => {
    document.querySelectorAll('[data-qhc25-fold], .cn-fold, [data-qhc10-fold], button.cn-fold').forEach((b) => {
      try {
        if (b.getAttribute('aria-expanded') !== 'true') b.click();
      } catch { /* */ }
    });
  });
  await page.waitForTimeout(800);

  const chkSel = `#chk_qhcRaster_${LAYER_ID}`;
  await page.waitForSelector(chkSel, { timeout: 25000 }).catch(() => {});
  const chk = page.locator(chkSel);
  const found = (await chk.count()) > 0;
  let enabled = { ok: false, reason: 'checkbox-missing' };
  if (found) {
    await page.evaluate((sel) => {
      document.querySelector(sel)?.scrollIntoView?.({ block: 'center' });
    }, chkSel).catch(() => {});
    const already = await chk.isChecked().catch(() => false);
    if (!already) {
      // Click thật vào checkbox panel B.
      await chk.click({ force: true });
    }
    await page.waitForTimeout(800);
    try { await page.evaluate(() => window.__maplibreQhcRaster?.syncFromPanel?.()); } catch { /* */ }
    enabled = await page.evaluate((id) => {
      const el = document.getElementById(`chk_qhcRaster_${id}`);
      return {
        ok: !!(el && el.checked),
        checked: !!el?.checked,
        active: window.__maplibreQhcRaster?.isActive?.() ?? null,
        imgs: window.__maplibreQhcRaster?.imgCount?.() ?? null,
        click: 'real'
      };
    }, LAYER_ID);
  }
  await page.waitForTimeout(2500);

  if (!enabled.ok) {
    const report = {
      base: BASE,
      soakMs: SOAK_MS,
      layerId: LAYER_ID,
      enabled,
      growthPct: null,
      m2: null,
      m5: null,
      samples: [],
      at: new Date().toISOString(),
      error: 'failed-to-enable-raster-via-real-click'
    };
    await writeFile(path.join(OUT, 'soak-report.json'), JSON.stringify(report, null, 2));
    console.error(JSON.stringify(report, null, 2));
    await browser.close();
    process.exit(1);
  }

  await page.waitForFunction(() => (window.__maplibreQhcRaster?.imgCount?.() || 0) > 0, null, {
    timeout: 30000
  }).catch(() => {});

  const samples = await page.evaluate(async ({ soakMs }) => {
    const map = window.__maplibreProto?.map;
    if (!map) return { error: 'no-map' };
    const out = [];
    const t0 = performance.now();
    const snap = () => {
      const heap = performance.memory?.usedJSHeapSize ?? null;
      const imgs = window.__maplibreQhcRaster?.imgCount?.() ?? null;
      const domImgs = document.querySelectorAll('#qhcDomSat img, #qhcDomRaster img').length;
      out.push({
        t: performance.now() - t0,
        heap,
        imgs,
        domImgs,
        zoom: map.getZoom()
      });
    };
    snap();
    const center = map.getCenter();
    while (performance.now() - t0 < soakMs) {
      const t = (performance.now() - t0) / 1000;
      const z = 11 + (Math.sin(t / 18) + 1) * 2.5;
      const lng = center.lng + Math.sin(t / 12) * 0.04;
      const lat = center.lat + Math.cos(t / 15) * 0.03;
      map.jumpTo({ center: [lng, lat], zoom: z, bearing: 0, pitch: 0 });
      try { window.__maplibreQhcRaster?.syncFromPanel?.(); } catch { /* */ }
      await new Promise((r) => setTimeout(r, 400));
      if (out.length === 0 || performance.now() - t0 - out[out.length - 1].t > 15000) {
        if (typeof gc === 'function') try { gc(); } catch { /* */ }
        snap();
      }
    }
    if (typeof gc === 'function') try { gc(); } catch { /* */ }
    snap();
    return {
      samples: out,
      finalImgs: window.__maplibreQhcRaster?.imgCount?.()
    };
  }, { soakMs: SOAK_MS });

  await browser.close();

  const list = samples.samples || [];
  const near = (sec) => list.reduce((best, s) => {
    const d = Math.abs((s.t / 1000) - sec);
    if (!best || d < best.d) return { ...s, d };
    return best;
  }, null);
  const m2 = near(120);
  const m5 = near(Math.min(SOAK_MS / 1000, 300));
  let growthPct = null;
  if (m2?.heap && m5?.heap && m2.heap > 0) {
    growthPct = Math.round(((m5.heap - m2.heap) / m2.heap) * 1000) / 10;
  }
  const report = {
    base: BASE,
    soakMs: SOAK_MS,
    layerId: LAYER_ID,
    enabled,
    growthPct,
    m2,
    m5,
    samples: list,
    finalImgs: samples.finalImgs ?? null,
    at: new Date().toISOString()
  };
  await writeFile(path.join(OUT, 'soak-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    growthPct,
    m2HeapMB: m2?.heap ? Math.round(m2.heap / 1048576) : null,
    m5HeapMB: m5?.heap ? Math.round(m5.heap / 1048576) : null,
    finalImgs: samples.finalImgs,
    enabled
  }, null, 2));
  if (growthPct == null) {
    console.error('FAIL: khong do duoc heap (performance.memory)');
    process.exit(3);
  }
  if (growthPct > 20) {
    console.error('FAIL heap growth > 20%');
    process.exit(2);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
