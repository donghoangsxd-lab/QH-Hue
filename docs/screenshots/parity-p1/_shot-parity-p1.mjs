#!/usr/bin/env node
/**
 * Parity P1 re-shot: F list 346 + bottom charts, A51 card/bound, bigLot z10/12/14/16.
 * node artifacts/preview-gcs-direct.mjs 8792
 * node docs/screenshots/parity-p1/_shot-parity-p1.mjs --base=http://127.0.0.1:8792
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../..');
const require = createRequire(import.meta.url);
const OUT = path.join(__dirname);
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const A51_LL = { lat: 16.14725, lng: 107.69601 };
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7)
  .split(',').map((s) => s.trim()).filter(Boolean);

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || 'http://127.0.0.1:8792').replace(/\/$/, '');
const FRAME = { lat: 16.4637, lng: 107.5905, leafletZ: 12, maplibreZ: 11 };

async function loadPw() {
  try {
    return require(path.join(root, 'node_modules/playwright-core'));
  } catch {
    return require('playwright-core');
  }
}

async function withTimeout(promise, ms, label) {
  let t;
  try {
    return await Promise.race([
      promise,
      new Promise((_, rej) => {
        t = setTimeout(() => rej(new Error(`timeout ${ms}ms: ${label}`)), ms);
      })
    ]);
  } finally {
    clearTimeout(t);
  }
}

async function closeIntro(page) {
  await page.evaluate(() => {
    try {
      localStorage.setItem('qhhue_intro_off', '1');
      localStorage.setItem('qhhue_whats_new_seen', String(Date.now()));
    } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.getElementById('whatsNewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('dataLoadNotice')?.setAttribute('hidden', '');
  });
}

async function openAxisF(page) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed', 'bottom-collapsed');
  });
  for (let i = 0; i < 8; i++) {
    const on = await page.evaluate(
      () => document.getElementById('layerMain')?.dataset?.active === 'dautu'
    );
    if (on) break;
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.waitForTimeout(150);
    await page.locator('#layerMagMenu [data-mag-go="dautu"]').click({ force: true }).catch(() => {});
    await page.waitForTimeout(250);
    await page.evaluate(() => {
      document.dispatchEvent(new CustomEvent('qh:axis-tab', {
        detail: { id: 'dautu', openPanel: true, keepCamera: true }
      }));
    });
    await page.waitForTimeout(350);
  }
  await page.evaluate(async () => {
    document.body.classList.remove('bottom-collapsed');
    try {
      const ui = await import('/js/uiComponents.js');
      ui.setBottomPanelCollapsed?.(false);
    } catch { /* */ }
    try {
      const inv = await import('/js/investLayer.js');
      inv.ensureDauTuAxis?.();
    } catch { /* */ }
    document.dispatchEvent(new CustomEvent('qh:axis-shown', {
      detail: { id: 'dautu', prev: 'quyhoach', changed: true }
    }));
  });
  await page.waitForTimeout(600);
}

async function waitEngine(page, engine, ms = 45000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const ok = await page.evaluate((eng) => {
      if (eng === 'maplibre') {
        return !!(window.__maplibreProto?.map || document.querySelector('canvas.maplibregl-canvas'));
      }
      return !!document.querySelector('#map.leaflet-container');
    }, engine);
    if (ok) return true;
    await page.waitForTimeout(300);
  }
  return false;
}

async function waitInvestReady(page, ms = 45000) {
  const start = Date.now();
  let last = null;
  while (Date.now() - start < ms) {
    last = await page.evaluate(() => {
      const title = document.getElementById('dtMagLabel')?.textContent || '';
      const m = title.match(/\((\d+)/);
      const total = m ? Number(m[1]) : 0;
      const rows = document.querySelectorAll('#dtList .dt-name-btn, #dtList [data-invest-focus]').length;
      const bottom = !document.body.classList.contains('bottom-collapsed');
      const axis = document.body.dataset.bottomAxis || '';
      const charts = !!document.querySelector(
        '.bp-axis-host[data-axis="dautu"] canvas, #bottomAxisHosts [data-axis="dautu"] canvas'
      );
      return { title, total, rows, bottom, axis, charts };
    });
    if (last.total >= 340 && last.rows >= 20 && last.bottom) {
      if (last.charts || Date.now() - start > 12000) return last;
    }
    await page.waitForTimeout(300);
  }
  return last;
}

async function setFrame(page, engine, { lat, lng, z }) {
  if (engine === 'maplibre') {
    await page.evaluate(({ lat, lng, z }) => {
      try {
        window.__maplibreProto?.map?.jumpTo?.({ center: [lng, lat], zoom: z });
      } catch { /* */ }
    }, { lat, lng, z });
    return;
  }
  await page.evaluate(async ({ lat, lng, z }) => {
    try {
      const me = await import('/js/mapEngine.js');
      me.map?.setView?.([lat, lng], z, { animate: false });
    } catch { /* */ }
  }, { lat, lng, z });
}

async function focusA51(page) {
  return page.evaluate(async () => {
    const btns = [...document.querySelectorAll('#dtList .dt-name-btn[data-invest-focus], #dtList [data-invest-focus]')];
    const btn = btns.find((b) => (b.textContent || '').includes('A51') && (b.textContent || '').includes('La Vân'))
      || btns.find((b) => (b.getAttribute('data-invest-focus') || '').includes('A51'));
    if (btn) {
      btn.scrollIntoView({ block: 'center' });
      btn.click();
      return { ok: true, via: 'click', id: btn.getAttribute('data-invest-focus') || '', name: (btn.textContent || '').trim() };
    }
    try {
      const { focusInvest, listInvestCatalogItems } = await import('/js/investLayer.js');
      const items = listInvestCatalogItems() || [];
      const hit = items.find((it) => String(it.title || '').includes('A51') && String(it.title || '').includes('La Vân'));
      if (!hit) return { ok: false, err: 'a51 missing', n: items.length };
      // Không await fly dài — fire-and-forget rồi đọc card
      void focusInvest(hit.id);
      return { ok: true, via: 'focusInvest', id: hit.id, name: hit.title };
    } catch (e) {
      return { ok: false, err: String(e?.message || e) };
    }
  });
}

async function cardState(page) {
  return page.evaluate(() => {
    const el = document.getElementById('investCard');
    const slot = document.getElementById('investInfoSlot');
    return {
      open: !!(el && !el.hidden),
      inSlot: !!(el && slot && slot.contains(el)),
      dock: document.body.classList.contains('invest-info-open'),
      title: el?.querySelector('.cad-card-title, .lp-title, h2, .invest-title')?.textContent?.trim() || '',
      bottom: !document.body.classList.contains('bottom-collapsed'),
      bottomAxis: document.body.dataset.bottomAxis || ''
    };
  });
}

const SCENES = [
  {
    id: 'f-list',
    label: 'F list 346 + bottom charts',
    async run(page) {
      await openAxisF(page);
      const meta = await waitInvestReady(page);
      return { meta };
    }
  },
  {
    id: 'f-card-list',
    label: 'F A51 list click → card + fly',
    async run(page) {
      await openAxisF(page);
      await waitInvestReady(page);
      const hit = await focusA51(page);
      await page.waitForTimeout(1800);
      const card = await cardState(page);
      return { hit, card };
    }
  },
  {
    id: 'f-card-bound',
    label: 'F A51 same project bound/card both engines',
    async run(page, engine) {
      await openAxisF(page);
      await waitInvestReady(page);
      await setFrame(page, engine, {
        lat: A51_LL.lat,
        lng: A51_LL.lng,
        z: engine === 'maplibre' ? 12 : 13
      });
      await page.waitForTimeout(500);
      const hit = await focusA51(page);
      await page.waitForTimeout(1800);
      const card = await cardState(page);
      return { hit, card };
    }
  },
  {
    id: 'f-biglot-z10',
    label: 'A51 bigLot highlight z10',
    leafletZ: 11,
    maplibreZ: 10,
    async run(page, engine) {
      await openAxisF(page);
      await waitInvestReady(page, 35000);
      await focusA51(page);
      await page.waitForTimeout(900);
      const z = engine === 'maplibre' ? 10 : 11;
      await setFrame(page, engine, { lat: A51_LL.lat, lng: A51_LL.lng, z });
      await page.waitForTimeout(700);
      return { z };
    }
  },
  {
    id: 'f-biglot-z12',
    label: 'A51 bigLot highlight z12',
    leafletZ: 13,
    maplibreZ: 12,
    async run(page, engine) {
      await openAxisF(page);
      await waitInvestReady(page, 35000);
      await focusA51(page);
      await page.waitForTimeout(900);
      const z = engine === 'maplibre' ? 12 : 13;
      await setFrame(page, engine, { lat: A51_LL.lat, lng: A51_LL.lng, z });
      await page.waitForTimeout(700);
      return { z };
    }
  },
  {
    id: 'f-biglot-z14',
    label: 'A51 bigLot highlight z14',
    leafletZ: 15,
    maplibreZ: 14,
    async run(page, engine) {
      await openAxisF(page);
      await waitInvestReady(page, 35000);
      await focusA51(page);
      await page.waitForTimeout(900);
      const z = engine === 'maplibre' ? 14 : 15;
      await setFrame(page, engine, { lat: A51_LL.lat, lng: A51_LL.lng, z });
      await page.waitForTimeout(700);
      return { z };
    }
  },
  {
    id: 'f-biglot-z16',
    label: 'A51 bigLot highlight z16',
    leafletZ: 17,
    maplibreZ: 16,
    async run(page, engine) {
      await openAxisF(page);
      await waitInvestReady(page, 35000);
      await focusA51(page);
      await page.waitForTimeout(900);
      const z = engine === 'maplibre' ? 16 : 17;
      await setFrame(page, engine, { lat: A51_LL.lat, lng: A51_LL.lng, z });
      await page.waitForTimeout(700);
      return { z };
    }
  },
  {
    id: 'f-bottom-chart',
    label: 'F bottom charts with list (no card)',
    async run(page) {
      await openAxisF(page);
      const meta = await waitInvestReady(page);
      await page.evaluate(() => {
        document.getElementById('investCard')?.querySelector('.cad-close, .lp-close, [data-close]')?.click();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      await page.waitForTimeout(500);
      const dock = await page.evaluate(() => ({
        axis: document.body.dataset.bottomAxis || '',
        investOpen: document.body.classList.contains('invest-info-open'),
        bottom: !document.body.classList.contains('bottom-collapsed'),
        hasChart: !!document.querySelector('.bp-axis-host[data-axis="dautu"] canvas')
      }));
      return { meta, dock };
    }
  },
  {
    id: 'street-view',
    label: 'Street View embed + marker',
    async run(page, engine) {
      await page.evaluate(async ({ engine, lat, lng }) => {
        const { openStreetView } = await import('/js/streetView.js');
        let host = null;
        if (engine === 'maplibre') host = { _maplibre: window.__maplibreProto?.map };
        else {
          try {
            const me = await import('/js/mapEngine.js');
            host = me.map;
          } catch { /* */ }
        }
        openStreetView({ lat, lng }, host);
      }, { engine, lat: FRAME.lat, lng: FRAME.lng });
      await page.waitForTimeout(1000);
      const sv = await page.evaluate(() => {
        const panel = document.querySelector('.sv-panel');
        const iframe = panel?.querySelector('iframe.sv-frame');
        return {
          open: !!panel,
          src: iframe?.getAttribute('src') || '',
          title: panel?.querySelector('.sv-title')?.textContent || ''
        };
      });
      return { sv };
    }
  }
];

async function shotEngine(browser, engine, scene) {
  const z =
    engine === 'maplibre'
      ? scene.maplibreZ ?? FRAME.maplibreZ
      : scene.leafletZ ?? FRAME.leafletZ;
  const url = `${BASE}/?engine=${engine}&intro=0&ll=${FRAME.lat},${FRAME.lng},${z}&_=${Date.now()}`;
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    userAgent: UA
  });
  page.setDefaultTimeout(25000);
  const note = { engine, scene: scene.id, url, ok: false, err: '', detail: null };
  try {
    await withTimeout(page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }), 70000, 'goto');
    await closeIntro(page);
    const ready = await waitEngine(page, engine, 45000);
    if (!ready) throw new Error('engine not ready');
    if (engine === 'maplibre') {
      await page.waitForFunction(() => !!window.__maplibreAxes, null, { timeout: 60000 }).catch(() => {});
    }
    await page.waitForTimeout(engine === 'maplibre' ? 2200 : 1200);
    await setFrame(page, engine, { lat: FRAME.lat, lng: FRAME.lng, z });
    note.detail = await withTimeout(scene.run(page, engine), 90000, `run ${scene.id}`);
    note.active = await page.evaluate(() => document.getElementById('layerMain')?.dataset?.active || '');
    await page.waitForTimeout(300);
    const file = path.join(OUT, `${scene.id}-${engine}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 74, fullPage: false });
    note.ok = true;
    note.file = path.basename(file);
  } catch (e) {
    note.err = String(e?.message || e);
    try {
      await page.screenshot({
        path: path.join(OUT, `${scene.id}-${engine}-ERR.jpg`),
        type: 'jpeg',
        quality: 60
      });
    } catch { /* */ }
  } finally {
    await page.close().catch(() => {});
  }
  return note;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const { chromium } = await loadPw();
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-dev-shm-usage']
  });
  const report = { base: BASE, at: new Date().toISOString(), scenes: [] };
  const scenes = ONLY.length ? SCENES.filter((s) => ONLY.includes(s.id)) : SCENES;
  try {
    for (const scene of scenes) {
      console.log('scene', scene.id);
      const lf = await shotEngine(browser, 'leaflet', scene);
      console.log('  LF', lf.ok, lf.detail?.meta?.total || lf.detail?.hit?.name?.slice?.(0, 28) || lf.detail?.z || '', lf.err || '');
      const ml = await shotEngine(browser, 'maplibre', scene);
      console.log('  ML', ml.ok, ml.detail?.meta?.total || ml.detail?.hit?.name?.slice?.(0, 28) || ml.detail?.z || '', ml.err || '');
      report.scenes.push({ id: scene.id, label: scene.label, leaflet: lf, maplibre: ml });
    }
  } finally {
    await browser.close();
  }
  await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  const failed = report.scenes.filter((s) => !s.leaflet.ok || !s.maplibre.ok);
  if (failed.length) process.exitCode = 2;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
