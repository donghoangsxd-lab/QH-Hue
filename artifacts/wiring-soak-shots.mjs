/**
 * Wiring boot: 5 panel + 5 tính năng + cold/warm paint + soak.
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

const AXIS_TITLE = {
  hanhchinh: /Hệ thống đô thị|nông thôn/i,
  quyhoach: /Hệ thống quy hoạch|quy hoạch/i,
  hatang: /Hạ tầng kỹ thuật|kỹ thuật/i,
  xahoi: /Hạ tầng xã hội|xã hội/i,
  kientruc: /kiến trúc/i,
  dautu: /đầu tư/i
};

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

async function closeOverlayCards(page) {
  await page.evaluate(() => {
    try { window.__maplibreLots?.api?.clear?.(); } catch { /* */ }
    try { window.__maplibreLots?.api?.hide?.(); } catch { /* */ }
    document.getElementById('maplibreLotsPanel')?.classList.remove('is-open');
    const lot = document.getElementById('maplibreLotsPanel');
    if (lot) {
      lot.style.display = 'none';
      lot.classList.remove('is-open');
    }
    document.querySelectorAll('.maplibre-bldg-card, .maplibre-bldg-popup, #maplibreBldgPopup').forEach((el) => {
      el.remove?.() || (el.style.display = 'none');
    });
    document.body.classList.remove('plan-info-open');
    const slot = document.getElementById('planInfoSlot');
    if (slot) slot.hidden = true;
    document.getElementById('printPreview')?.setAttribute('hidden', '');
    const pv = document.getElementById('printPreview');
    if (pv) { pv.hidden = true; pv.style.display = 'none'; }
  });
}

async function waitMap(page) {
  await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
  await closeIntro(page);
  await page.waitForTimeout(1000);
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
  const want = key === 'htkt' ? 'hatang' : key;
  await page.evaluate((id) => {
    document.body.classList.remove('right-collapsed');
    if (typeof window.__maplibreShowAxis === 'function') {
      window.__maplibreShowAxis(id);
      return;
    }
    document.querySelector(`#axisDock [data-axis-dock="${id}"]`)?.click();
    document.querySelector(`#layerMagMenu [data-mag-go="${id}"]`)?.click();
    document.querySelector(`#layerMagTrack [data-main-tab="${id}"]`)?.click();
  }, want);
  await page.waitForFunction((id) => {
    const cur = document.querySelector('#layerMagTrack .is-current');
    return cur?.dataset?.mainTab === id;
  }, want, { timeout: 8000 }).catch(() => {});
  const re = AXIS_TITLE[want];
  if (re) {
    await page.waitForFunction((pat) => {
      const t = document.querySelector('#layerMagTrack .is-current .layer-main-label')?.textContent || '';
      return new RegExp(pat, 'i').test(t);
    }, re.source, { timeout: 8000 }).catch(() => {});
  }
  // Panel B: chờ danh sách đồ án hiện (không bị plan-info-open ẩn)
  if (want === 'quyhoach') {
    await page.waitForFunction(() => {
      if (document.body.classList.contains('plan-info-open')) return false;
      const rows = document.querySelectorAll('#maplibrePlanFilterList .project-row');
      if (!rows.length) return false;
      const cs = getComputedStyle(rows[0]);
      return cs.visibility !== 'hidden' && rows[0].getBoundingClientRect().height > 0;
    }, null, { timeout: 10000 }).catch(() => {});
  }
  await page.waitForTimeout(400);
}

const browser = await chromium.launch(launchOpts());
const report = { paint: {}, soak: null, shots: [], apis: null };

{
  const page = await browser.newPage(pageOpts());

  await page.goto(`${base}/?engine=maplibre&parity=1&ll=${LL}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  const cold = await waitMap(page);
  report.paint.coldMs = cold.paintMs;
  report.apis = cold;
  console.log('cold', JSON.stringify(cold));
  await waitIdle(page, 6000);

  await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
  const warm = await waitMap(page);
  report.paint.warmMs = warm.paintMs;
  console.log('warm', JSON.stringify(warm));
  await waitIdle(page, 5000);

  await page.evaluate(async () => {
    await window.__maplibreProto?.ensureLots?.();
    await window.__maplibreProto?.ensureTools?.();
    await window.__maplibreProto?.ensureInfra?.();
    for (let i = 0; i < 30 && !window.__maplibreBuildings3d?.api; i += 1) {
      await new Promise((r) => setTimeout(r, 200));
    }
  });
  await closeOverlayCards(page);

  const panels = [
    { key: 'hanhchinh', file: 'panel-a-hanh-chinh.png' },
    { key: 'quyhoach', file: 'panel-b-quy-hoach.png' },
    { key: 'hatang', file: 'panel-c-htkt.png' },
    { key: 'xahoi', file: 'panel-d-htxh.png' },
    { key: 'kientruc', file: 'panel-e-kien-truc.png' }
  ];
  for (const p of panels) {
    await closeIntro(page);
    await closeOverlayCards(page);
    await openAxis(page, p.key);
    const title = await page.evaluate(() =>
      document.querySelector('#layerMagTrack .is-current .layer-main-label')?.textContent || '');
    console.log('axis', p.key, '→', title.trim());
    const fp = path.join(outDir, p.file);
    await page.screenshot({ path: fp, fullPage: false });
    report.shots.push(p.file);
    console.log('shot', p.file);
  }

  // Feature: hạ tầng
  await closeOverlayCards(page);
  await openAxis(page, 'hatang');
  await page.evaluate(async () => {
    const infra = await window.__maplibreProto.ensureInfra();
    await infra.showRadius([107.5865, 16.4625], 500);
    const map = window.__maplibreProto.map;
    map.jumpTo({ center: [107.5865, 16.4625], zoom: 15 });
  });
  await waitIdle(page, 4000);
  await page.screenshot({ path: path.join(outDir, 'feat-infra-radius.png'), fullPage: false });
  report.shots.push('feat-infra-radius.png');

  // Feature: lô đất — chỉ thẻ lô, không thẻ công trình
  await closeOverlayCards(page);
  await openAxis(page, 'quyhoach');
  await page.evaluate(async () => {
    await window.__maplibreProto.ensureLots();
    const map = window.__maplibreProto.map;
    map.jumpTo({ center: [107.5865, 16.4625], zoom: 17, pitch: 0, bearing: 0 });
    try { window.__maplibreBuildings3d?.api?.hide?.(); } catch { /* */ }
  });
  await waitIdle(page, 5000);
  const box = await page.locator('#map').boundingBox();
  if (box) await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.55);
  await page.waitForTimeout(900);
  await page.evaluate(() => {
    document.querySelectorAll('.maplibre-bldg-card, #maplibreBldgPopup').forEach((el) => {
      el.remove?.() || (el.style.display = 'none');
    });
  });
  await page.screenshot({ path: path.join(outDir, 'feat-lots-card.png'), fullPage: false });
  report.shots.push('feat-lots-card.png');

  // Feature: đo — đóng thẻ lô/3D, đường nhiều điểm + nút rõ trên cùng
  await closeOverlayCards(page);
  await page.evaluate(async () => {
    try { window.__maplibreLots?.api?.clear?.(); } catch { /* */ }
    try { window.__maplibreBuildings3d?.api?.hide?.(); } catch { /* */ }
    const map = window.__maplibreProto.map;
    map.jumpTo({ center: [107.5862, 16.4622], zoom: 16.2, pitch: 0, bearing: 0 });
    const t = await window.__maplibreProto.ensureTools();
    t.deactivate?.();
    t.activate('measure-distance');
    const pts = [
      [107.5835, 16.4610],
      [107.5855, 16.4625],
      [107.5875, 16.4618],
      [107.5890, 16.4635]
    ];
    for (const [lng, lat] of pts) {
      await t.__testClick(lng, lat);
    }
    await t.__testFinish();
  });
  await waitIdle(page, 4000);
  await page.waitForFunction(() => {
    const map = window.__maplibreProto?.map;
    if (!map?.getLayer?.('tools-line')) return false;
    const feats = map.queryRenderedFeatures({ layers: ['tools-line'] });
    return feats.length > 0;
  }, null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, 'feat-tools-measure.png'), fullPage: false });
  report.shots.push('feat-tools-measure.png');

  // Feature: in A3 preview
  await closeOverlayCards(page);
  await page.click('#btnPrintA3');
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(outDir, 'feat-print-a3.png'), fullPage: false });
  report.shots.push('feat-print-a3.png');
  await page.evaluate(() => {
    document.getElementById('btnPrintClose')?.click();
    const pv = document.getElementById('printPreview');
    if (pv && !pv.hidden) document.getElementById('btnPrintA3')?.click();
  });

  // Feature: 3D — chỉ nhà 3D, không thẻ lô / đường đo
  await closeOverlayCards(page);
  await page.evaluate(async () => {
    try { window.__maplibreLots?.api?.clear?.(); } catch { /* */ }
    try {
      const t = window.__maplibreTools;
      t?.deactivate?.();
      t?.clearItems?.();
      document.querySelectorAll('.maplibre-tools-measure-label').forEach((el) => {
        el.style.display = 'none';
        el.textContent = '';
      });
    } catch { /* */ }
    document.getElementById('maplibreLotsPanel')?.classList.remove('is-open');
    const lot = document.getElementById('maplibreLotsPanel');
    if (lot) lot.style.display = 'none';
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
