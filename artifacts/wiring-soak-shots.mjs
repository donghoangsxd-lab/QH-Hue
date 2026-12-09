/**
 * Wiring boot: 5 panel + 5 tính năng + cold/warm paint + soak 5 phút.
 * UA Chrome thường. Không gọi thẳng storage.googleapis.com.
 *
 *   node artifacts/preview-gcs-direct.mjs 8790
 *   node artifacts/wiring-soak-shots.mjs http://127.0.0.1:8790
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { launchOpts, pageOpts } from './chrome-ua.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8790';
const outDir = path.resolve('docs/screenshots/maplibre-wiring');
fs.mkdirSync(outDir, { recursive: true });

const SOAK_MS = Number(process.env.PARITY_SOAK_MS || process.env.SOAK_MS || 300000);
const LL = '16.4625,107.5865,15';

async function closeIntro(page) {
  await page.evaluate(() => {
    try {
      localStorage.setItem('qhhue_intro_off', '1');
      sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    const ov = document.getElementById('overviewPanel');
    if (ov) { ov.hidden = true; ov.setAttribute('hidden', ''); }
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
  });
}

async function waitMap(page) {
  await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
  await closeIntro(page);
  await page.waitForTimeout(1000);
  // Chờ lots/tools stub tối thiểu
  await page.waitForFunction(() => typeof window.printA3 === 'function' && !!window.__maplibreInfra, null, {
    timeout: 30000
  }).catch(() => {});
  return page.evaluate(() => ({
    mode: window.__maplibreProto?.mode,
    paintMs: window.__maplibreMetrics?.afterLoad?.ms,
    lots: !!window.__maplibreLots?.api,
    infra: !!(window.__maplibreInfra?.showRadius),
    tools: !!(window.__maplibreTools?.activate),
    printA3: typeof window.printA3 === 'function',
    b3d: !!window.__maplibreBuildings3d?.api
  }));
}

async function waitIdle(page, ms = 5000) {
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    await new Promise((r) => {
      map.once('idle', r);
      setTimeout(r, timeout);
    });
  }, ms);
}

async function openAxis(page, key) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
  });
  await page.evaluate((want) => {
    document.querySelector(`#axisDock [data-axis-dock="${want}"]`)?.click();
    document.querySelector(`#layerMagMenu [data-mag-go="${want}"]`)?.click();
    document.querySelector(`#layerMagTrack [data-main-tab="${want}"]`)?.click();
  }, key);
  await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
  await page.locator(`#layerMagMenu:not([hidden]) [data-mag-go="${key}"]`).click().catch(() => {});
  await page.waitForTimeout(600);
}

const browser = await chromium.launch(launchOpts());
const report = { paint: {}, soak: null, shots: [], apis: null };

{
  const page = await browser.newPage(pageOpts());

  // Cold load
  await page.goto(`${base}/?engine=maplibre&parity=1&ll=${LL}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  const cold = await waitMap(page);
  report.paint.coldMs = cold.paintMs;
  report.apis = cold;
  console.log('cold', JSON.stringify(cold));
  await waitIdle(page, 6000);

  // Warm
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
  const warm = await waitMap(page);
  report.paint.warmMs = warm.paintMs;
  console.log('warm', JSON.stringify(warm));
  await waitIdle(page, 5000);

  // Đợi modules lazy
  await page.evaluate(async () => {
    await window.__maplibreProto?.ensureLots?.();
    await window.__maplibreProto?.ensureTools?.();
    await window.__maplibreProto?.ensureInfra?.();
    for (let i = 0; i < 30 && !window.__maplibreBuildings3d?.api; i += 1) {
      await new Promise((r) => setTimeout(r, 200));
    }
  });

  // 5 panel (+ kiến trúc = đủ A–F trừ 1 nếu thiếu chỗ; chụp 5: A B C D E hoặc A B C D F)
  const panels = [
    { key: 'hanhchinh', file: 'panel-a-hanh-chinh.png' },
    { key: 'quyhoach', file: 'panel-b-quy-hoach.png' },
    { key: 'htkt', file: 'panel-c-htkt.png' },
    { key: 'xahoi', file: 'panel-d-htxh.png' },
    { key: 'kientruc', file: 'panel-e-kien-truc.png' }
  ];
  for (const p of panels) {
    await closeIntro(page);
    await openAxis(page, p.key);
    await page.waitForTimeout(500);
    const fp = path.join(outDir, p.file);
    await page.screenshot({ path: fp, fullPage: false });
    report.shots.push(p.file);
    console.log('shot', p.file);
  }

  // Feature: hạ tầng
  await openAxis(page, 'htkt');
  await page.evaluate(async () => {
    const infra = await window.__maplibreProto.ensureInfra();
    await infra.showRadius([107.5865, 16.4625], 500);
    const map = window.__maplibreProto.map;
    map.jumpTo({ center: [107.5865, 16.4625], zoom: 15 });
  });
  await waitIdle(page, 4000);
  await page.screenshot({ path: path.join(outDir, 'feat-infra-radius.png'), fullPage: false });
  report.shots.push('feat-infra-radius.png');

  // Feature: lô đất
  await openAxis(page, 'quyhoach');
  await page.evaluate(async () => {
    await window.__maplibreProto.ensureLots();
    const map = window.__maplibreProto.map;
    map.jumpTo({ center: [107.5865, 16.4625], zoom: 17 });
  });
  await waitIdle(page, 5000);
  const box = await page.locator('#map').boundingBox();
  if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(outDir, 'feat-lots-card.png'), fullPage: false });
  report.shots.push('feat-lots-card.png');

  // Feature: đo
  await page.evaluate(async () => {
    const t = await window.__maplibreProto.ensureTools();
    t.activate('measure-distance');
    await t.__testClick(107.585, 16.462);
    await t.__testClick(107.588, 16.464);
    await t.__testFinish();
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(outDir, 'feat-tools-measure.png'), fullPage: false });
  report.shots.push('feat-tools-measure.png');

  // Feature: in A3 preview
  await page.click('#btnPrintA3');
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(outDir, 'feat-print-a3.png'), fullPage: false });
  report.shots.push('feat-print-a3.png');
  await page.evaluate(() => {
    document.getElementById('btnPrintClose')?.click();
    const pv = document.getElementById('printPreview');
    if (pv && !pv.hidden) document.getElementById('btnPrintA3')?.click();
  });

  // Feature: 3D
  await page.evaluate(async () => {
    for (let i = 0; i < 40 && !window.__maplibreBuildings3d?.api; i += 1) {
      await new Promise((r) => setTimeout(r, 250));
    }
    const api = window.__maplibreBuildings3d?.api;
    const map = window.__maplibreProto.map;
    map.jumpTo({ center: [107.579, 16.4678], zoom: 16.2, pitch: 55, bearing: -28 });
    api?.show?.();
  });
  await waitIdle(page, 8000);
  await page.screenshot({ path: path.join(outDir, 'feat-buildings3d.png'), fullPage: false });
  report.shots.push('feat-buildings3d.png');

  // Soak 5 phút
  console.log('soak start', SOAK_MS);
  const soak = await page.evaluate(async (ms) => {
    const map = window.__maplibreProto.map;
    const samples = [];
    const t0 = performance.now();
    const heap = () => performance.memory?.usedJSHeapSize || 0;
    if (typeof gc === 'function') try { gc(); } catch { /* */ }
    samples.push({ t: 0, heap: heap() });
    const centers = [
      [107.5865, 16.4625],
      [107.60, 16.45],
      [107.57, 16.48],
      [107.59, 16.47]
    ];
    let i = 0;
    while (performance.now() - t0 < ms) {
      const c = centers[i % centers.length];
      const z = 13 + (i % 5);
      map.jumpTo({ center: c, zoom: z, pitch: i % 2 ? 40 : 0 });
      await new Promise((r) => {
        map.once('idle', r);
        setTimeout(r, 2000);
      });
      i += 1;
      const elapsed = performance.now() - t0;
      if (elapsed > samples[samples.length - 1].t + 28000) {
        if (typeof gc === 'function') try { gc(); } catch { /* */ }
        samples.push({ t: elapsed, heap: heap() });
      }
    }
    if (typeof gc === 'function') try { gc(); } catch { /* */ }
    samples.push({ t: performance.now() - t0, heap: heap() });
    const at = (min) => {
      const target = min * 60000;
      let best = samples[0];
      for (const s of samples) {
        if (Math.abs(s.t - target) < Math.abs(best.t - target)) best = s;
      }
      return best;
    };
    const m2 = at(2);
    const m5 = at(5);
    const growthPct = m2.heap ? ((m5.heap - m2.heap) / m2.heap) * 100 : null;
    return { samples, growthPct, m2, m5 };
  }, SOAK_MS);
  report.soak = soak;
  console.log('soak growth min2→5 %', soak.growthPct);

  fs.writeFileSync(path.join(outDir, 'wiring-report.json'), JSON.stringify(report, null, 2));
  await page.close();
}

await browser.close();
console.log('done', JSON.stringify(report.paint), 'shots', report.shots.length);
if (report.soak?.growthPct != null && report.soak.growthPct > 20) {
  console.error('FAIL soak growth', report.soak.growthPct);
  process.exit(1);
}
