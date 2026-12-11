#!/usr/bin/env node
/**
 * Parity P1: Trục F (#investCard) + Street View — Leaflet vs MapLibre.
 * node artifacts/preview-gcs-direct.mjs 8790
 * node docs/screenshots/parity-p1/_shot-parity-p1.mjs --base=http://127.0.0.1:8790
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

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || 'http://127.0.0.1:8790').replace(/\/$/, '');
const FRAME = { lat: 16.4637, lng: 107.5905, leafletZ: 12, maplibreZ: 11 };
/** Một ranh lớn gần trung tâm (big-lot highlight z10–17). */
const BIG = { lat: 16.455, lng: 107.585 };

async function loadPw() {
  try {
    return require(path.join(root, 'node_modules/playwright-core'));
  } catch {
    return require('playwright-core');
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

async function openAxis(page, axisId) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed', 'bottom-collapsed');
  });
  for (let i = 0; i < 5; i++) {
    const on = await page.evaluate(
      (want) => document.getElementById('layerMain')?.dataset?.active === want,
      axisId
    );
    if (on) break;
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.waitForTimeout(200);
    await page.locator(`#layerMagMenu [data-mag-go="${axisId}"]`).click({ force: true }).catch(() => {});
    await page.waitForTimeout(400);
    await page.evaluate((want) => {
      document.dispatchEvent(new CustomEvent('qh:axis-tab', {
        detail: { id: want, openPanel: true, keepCamera: true }
      }));
    }, axisId);
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(800);
}

async function waitEngine(page, engine, ms = 60000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const ok = await page.evaluate((eng) => {
      if (eng === 'maplibre') {
        return !!(window.__maplibreProto?.map || document.querySelector('canvas.maplibregl-canvas'));
      }
      return !!(document.querySelector('#map.leaflet-container'));
    }, engine);
    if (ok) return true;
    await page.waitForTimeout(400);
  }
  return false;
}

async function waitInvestList(page, ms = 45000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const n = await page.evaluate(() => {
      const rows = document.querySelectorAll('#dtList .dt-name-btn, #dtList [data-invest-focus]');
      const title = document.getElementById('dtMagLabel')?.textContent || '';
      const m = title.match(/\((\d+)/);
      return { rows: rows.length, title, total: m ? Number(m[1]) : 0 };
    });
    // Chờ đủ ~346 (sheet + NOXH/thương mại); tránh chụp sớm khi còn 325.
    if (n.total >= 340 || (n.rows >= 20 && n.total >= 320 && Date.now() - start > 12000)) return n;
    await page.waitForTimeout(500);
  }
  return page.evaluate(() => {
    const title = document.getElementById('dtMagLabel')?.textContent || '';
    const m = title.match(/\((\d+)/);
    return {
      rows: document.querySelectorAll('#dtList .dt-name-btn, #dtList [data-invest-focus]').length,
      title,
      total: m ? Number(m[1]) : 0
    };
  });
}

async function setFrame(page, engine, { lat, lng, z }) {
  await page.evaluate(
    ({ lat, lng, z, engine }) => {
      if (engine === 'maplibre') {
        try {
          window.__maplibreProto?.map?.jumpTo?.({ center: [lng, lat], zoom: z });
        } catch { /* */ }
        return;
      }
      try {
        const m = document.querySelector('#map')?.__leaflet_map
          || window.L?. DomUtil && null;
        // mapEngine export không global — dùng leaflet map từ container
        const el = document.getElementById('map');
        const leaf = el && el._leaflet_id != null
          ? Object.values(window).find?.(() => false)
          : null;
        void leaf;
        const maps = [];
        try {
          // Leaflet lưu map trên container
          for (const k of Object.keys(el || {})) {
            if (k.startsWith('_leaflet')) { /* */ }
          }
        } catch { /* */ }
        import('/js/mapEngine.js').then(() => {}).catch(() => {});
        if (window.L && el) {
          // fallback: tìm map qua L.Map instances không public — dùng setView nếu có __qh
        }
      } catch { /* */ }
      try {
        // Parity: dispatch via evaluate with dynamic import
      } catch { /* */ }
    },
    { lat, lng, z, engine }
  );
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

async function clickFirstInvestName(page) {
  return page.evaluate(() => {
    const btn = document.querySelector('#dtList .dt-name-btn[data-invest-focus], #dtList [data-invest-focus]');
    if (!btn) return { ok: false };
    btn.click();
    return { ok: true, id: btn.getAttribute('data-invest-focus') || '', name: btn.textContent || '' };
  });
}

async function clickInvestOnMap(page, engine) {
  if (engine === 'maplibre') {
    return page.evaluate(async () => {
      const map = window.__maplibreProto?.map;
      if (!map) return { ok: false, err: 'no map' };
      const layers = ['infra-invest-fill', 'infra-invest-line']
        .filter((id) => map.getLayer(id));
      if (!layers.length) return { ok: false, err: 'no layers' };
      const w = map.getCanvas().width;
      const h = map.getCanvas().height;
      // Quét lưới điểm tìm feature
      for (let y = Math.floor(h * 0.25); y < h * 0.75; y += 24) {
        for (let x = Math.floor(w * 0.25); x < w * 0.75; x += 24) {
          let feats = [];
          try { feats = map.queryRenderedFeatures([x, y], { layers }) || []; } catch { continue; }
          if (!feats.length) continue;
          const f = feats[0];
          const props = f.properties || {};
          const { openInvestFromMapHit } = await import('/js/investLayer.js');
          await openInvestFromMapHit(props);
          return { ok: true, name: props.name || '', x, y };
        }
      }
      return { ok: false, err: 'no hit' };
    });
  }
  // Leaflet: click first polygon via list focus (boundary click parity covered on ML + list)
  return clickFirstInvestName(page);
}

async function openStreetViewAt(page, engine) {
  await page.evaluate(async ({ engine, lat, lng }) => {
    const ll = { lat, lng };
    const { openStreetView } = await import('/js/streetView.js');
    let host = null;
    if (engine === 'maplibre') {
      host = { _maplibre: window.__maplibreProto?.map };
    } else {
      try {
        const me = await import('/js/mapEngine.js');
        host = me.map;
      } catch { /* */ }
    }
    openStreetView(ll, host);
  }, { engine, lat: FRAME.lat, lng: FRAME.lng });
  await page.waitForTimeout(1200);
}

const SCENES = [
  {
    id: 'f-list',
    label: 'F list + group counts',
    async run(page) {
      await openAxis(page, 'dautu');
      const meta = await waitInvestList(page);
      return { meta };
    }
  },
  {
    id: 'f-card-list',
    label: 'F list click → card + fly',
    async run(page, engine) {
      await openAxis(page, 'dautu');
      await waitInvestList(page);
      await setFrame(page, engine, {
        lat: FRAME.lat,
        lng: FRAME.lng,
        z: engine === 'maplibre' ? 11 : 12
      });
      const hit = await clickFirstInvestName(page);
      await page.waitForTimeout(1800);
      const card = await page.evaluate(() => {
        const el = document.getElementById('investCard');
        const slot = document.getElementById('investInfoSlot');
        return {
          open: !!(el && !el.hidden),
          inSlot: !!(el && slot && slot.contains(el)),
          dock: document.body.classList.contains('invest-info-open'),
          title: el?.querySelector('.cad-card-title, .lp-title, h2, .invest-title')?.textContent?.trim() || ''
        };
      });
      return { hit, card };
    }
  },
  {
    id: 'f-card-bound',
    label: 'F boundary click → card',
    async run(page, engine) {
      await openAxis(page, 'dautu');
      await waitInvestList(page);
      await setFrame(page, engine, {
        lat: BIG.lat,
        lng: BIG.lng,
        z: engine === 'maplibre' ? 12 : 13
      });
      await page.waitForTimeout(1500);
      const hit = await clickInvestOnMap(page, engine);
      await page.waitForTimeout(1800);
      const card = await page.evaluate(() => {
        const el = document.getElementById('investCard');
        const slot = document.getElementById('investInfoSlot');
        return {
          open: !!(el && !el.hidden),
          inSlot: !!(el && slot && slot.contains(el)),
          dock: document.body.classList.contains('invest-info-open')
        };
      });
      return { hit, card };
    }
  },
  {
    id: 'f-biglot-z13',
    label: 'F big-lot highlight continuous z13',
    leafletZ: 14,
    maplibreZ: 13,
    async run(page, engine) {
      await openAxis(page, 'dautu');
      await waitInvestList(page);
      await setFrame(page, engine, {
        lat: BIG.lat,
        lng: BIG.lng,
        z: engine === 'maplibre' ? 13 : 14
      });
      await page.waitForTimeout(1000);
      await clickInvestOnMap(page, engine);
      await page.waitForTimeout(1500);
      // Matrix z10–17: jump a few zooms keeping highlight
      const zooms = engine === 'maplibre' ? [10, 13, 17] : [11, 14, 17];
      for (const z of zooms) {
        await setFrame(page, engine, { lat: BIG.lat, lng: BIG.lng, z });
        await page.waitForTimeout(600);
      }
      return { zooms };
    }
  },
  {
    id: 'f-bottom-chart',
    label: 'F bottom panel chart overview (card closed)',
    async run(page) {
      await openAxis(page, 'dautu');
      await waitInvestList(page);
      await page.evaluate(() => {
        document.body.classList.remove('bottom-collapsed');
        document.getElementById('btnExpandBottomPanel')?.click();
      });
      await page.waitForTimeout(800);
      // Đóng card nếu mở
      await page.evaluate(() => {
        document.getElementById('investCard')?.querySelector('.cad-close, .lp-close, [data-close]')?.click();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      await page.waitForTimeout(600);
      const dock = await page.evaluate(() => ({
        axis: document.body.dataset.bottomAxis || '',
        investOpen: document.body.classList.contains('invest-info-open'),
        hasChart: !!document.querySelector('#bottomPanel canvas, #bpBody canvas')
      }));
      return { dock };
    }
  },
  {
    id: 'street-view',
    label: 'Street View embed + marker',
    async run(page, engine) {
      await openStreetViewAt(page, engine);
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
  const note = { engine, scene: scene.id, url, ok: false, err: '', detail: null };
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await closeIntro(page);
    const ready = await waitEngine(page, engine);
    if (!ready) throw new Error('engine not ready');
    if (engine === 'maplibre') {
      await page.waitForFunction(() => !!window.__maplibreAxes, null, { timeout: 90000 }).catch(() => {});
    }
    await page.waitForTimeout(engine === 'maplibre' ? 2800 : 1600);
    await setFrame(page, engine, { lat: FRAME.lat, lng: FRAME.lng, z });
    note.detail = await scene.run(page, engine);
    note.active = await page.evaluate(() => document.getElementById('layerMain')?.dataset?.active || '');
    await page.waitForTimeout(700);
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
  try {
    for (const scene of SCENES) {
      console.log('scene', scene.id);
      const lf = await shotEngine(browser, 'leaflet', scene);
      const ml = await shotEngine(browser, 'maplibre', scene);
      report.scenes.push({ id: scene.id, label: scene.label, leaflet: lf, maplibre: ml });
      console.log(' ', scene.id, 'LF', lf.ok, 'ML', ml.ok, ml.err || lf.err || '');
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
