#!/usr/bin/env node
/**
 * Soak pan/zoom MapLibre 4 phút — báo heap trước/sau.
 * SOAK_MS=240000 SHOT_BASE=… node scripts/soak-gt25-clip.mjs
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
function loadPw() {
  try { return require('playwright-core'); }
  catch { return require('playwright'); }
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = (process.env.SHOT_BASE || process.env.SOAK_BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');
const SOAK_MS = Math.max(60000, Number(process.env.SOAK_MS) || 240000);
const SAMPLE_MS = Math.max(3000, Number(process.env.SAMPLE_MS) || 6000);
const OUT = path.resolve(root, process.env.OUT || 'docs/screenshots/gt25-clip');
const CHROME = process.env.CHROME_PATH
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');

const ROUTE = [
  { lng: 107.57, lat: 16.495, z: 12, level: 'qhc25' },
  { lng: 107.57, lat: 16.495, z: 13, level: 'qhc25' },
  { lng: 107.57, lat: 16.495, z: 15, level: 'qhc25' },
  { lng: 107.590, lat: 16.468, z: 16, level: 'qhc10' },
  { lng: 107.590, lat: 16.468, z: 17, level: 'qhc10' },
  { lng: 107.578, lat: 16.469, z: 16, level: 'qhct' },
  { lng: 107.578, lat: 16.469, z: 17, level: 'qhct' },
  { lng: 107.58, lat: 16.45, z: 12, level: 'qhpk' },
  { lng: 107.57, lat: 16.495, z: 15, level: 'qhpk' },
  { lng: 107.70, lat: 16.42, z: 13, level: 'qhc25' }
];

async function heap(page) {
  return page.evaluate(() => {
    try { if (typeof gc === 'function') gc(); } catch { /* */ }
    const m = performance.memory;
    return m ? {
      usedMB: Math.round((m.usedJSHeapSize / 1048576) * 10) / 10,
      totalMB: Math.round((m.totalJSHeapSize / 1048576) * 10) / 10
    } : null;
  });
}

function launchBrowser(chromium) {
  return chromium.launch({
    headless: true,
    executablePath: fs.existsSync(CHROME) ? CHROME : undefined,
    args: [
      '--js-flags=--expose-gc',
      '--use-gl=angle',
      '--disable-dev-shm-usage',
      '--no-sandbox',
      '--disable-gpu-sandbox'
    ]
  });
}

async function bootSession(chromium) {
  const browser = await launchBrowser(chromium);
  browser.on('disconnected', () => console.warn('BROWSER DISCONNECTED'));
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(180000);
  page.on('crash', () => console.warn('PAGE CRASH'));
  await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await page.waitForFunction(
    () => !!(window.__maplibreProto?.map
      && window.__maplibreAxes?.applyLevelToGl
      && window.__maplibreAxes?.bootSyncPending === false),
    null,
    { timeout: 180000 }
  );
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
  });
  await page.waitForTimeout(1500);
  return { browser, page };
}

async function step(page, pt) {
  await page.evaluate(async (p) => {
    document.querySelector('[data-main-tab="quyhoach"]')?.click();
    try {
      const ml = await import('/js/mapLevel.js');
      ml.setLevel?.(p.level, { keepView: true });
    } catch {
      const sel = document.getElementById('qhLevelSelect');
      if (sel) {
        sel.value = p.level;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    try { window.__maplibreAxes?.applyLevelToGl?.(p.level); } catch { /* */ }
    if (p.level === 'qhc25') {
      const head = document.getElementById('chk_gt25');
      if (head && !head.checked) {
        head.checked = true;
        head.dispatchEvent(new Event('change', { bubbles: true }));
      }
      try { await window.__maplibreQhcRoads?.refreshGt25?.(); } catch { /* */ }
    }
    const map = window.__maplibreProto?.map;
    map?.jumpTo({ center: [p.lng, p.lat], zoom: p.z });
  }, pt);
  await page.waitForTimeout(SAMPLE_MS);
}

await mkdir(OUT, { recursive: true });
const { chromium } = loadPw();

let browser;
let page;
let lastErr;
for (let attempt = 1; attempt <= 4; attempt++) {
  try {
    ({ browser, page } = await bootSession(chromium));
    console.log('soak boot ok attempt', attempt);
    lastErr = null;
    break;
  } catch (e) {
    lastErr = e;
    console.warn('soak boot attempt', attempt, e.message || e);
    try { await browser?.close(); } catch { /* */ }
    browser = null;
    page = null;
    await new Promise((r) => setTimeout(r, 2500 * attempt));
  }
}
if (!page) throw lastErr || new Error('soak boot failed');

const heapStart = await heap(page);
const t0 = Date.now();
const samples = [];
let i = 0;
let crashes = 0;

while (Date.now() - t0 < SOAK_MS) {
  const pt = ROUTE[i % ROUTE.length];
  i += 1;
  try {
    await step(page, pt);
    const snap = await heap(page);
    const zoom = await page.evaluate(() => window.__maplibreProto?.map?.getZoom?.());
    samples.push({ t: Date.now() - t0, ...pt, zoom, heap: snap });
    console.log(`t=${Math.round((Date.now() - t0) / 1000)}s ${pt.level} z=${zoom?.toFixed?.(1)} heap=${snap?.usedMB}`);
  } catch (e) {
    crashes += 1;
    console.warn('soak step fail', crashes, e.message || e);
    try { await browser?.close(); } catch { /* */ }
    if (crashes > 6) break;
    try {
      ({ browser, page } = await bootSession(chromium));
      console.log('soak rebooted after crash');
    } catch (bootErr) {
      console.warn('soak reboot failed', bootErr.message || bootErr);
      break;
    }
  }
}

let heapEnd = null;
try { heapEnd = await heap(page); } catch { /* */ }
try { await browser?.close(); } catch { /* */ }

const startMB = heapStart?.usedMB;
const endMB = heapEnd?.usedMB;
const mid = samples.filter((s) => s.t >= 120000).map((s) => s.heap?.usedMB).filter((n) => n != null);
const late = samples.filter((s) => s.t >= Math.min(180000, SOAK_MS * 0.75)).map((s) => s.heap?.usedMB).filter((n) => n != null);
const midAvg = mid.length ? mid.reduce((a, b) => a + b, 0) / mid.length : null;
const lateAvg = late.length ? late.reduce((a, b) => a + b, 0) / late.length : null;
const growth = (startMB != null && endMB != null && startMB > 0)
  ? (endMB - startMB) / startMB
  : null;
// Ưu tiên so phút 2→ cuối (≤ ~20%); fallback start→end nếu đủ mẫu.
const windowGrowth = (midAvg != null && lateAvg != null && midAvg > 0)
  ? (lateAvg - midAvg) / midAvg
  : null;
const elapsed = Date.now() - t0;
const completed = elapsed >= SOAK_MS * 0.9 && samples.length >= 8 && heapEnd != null;
const growthOk = windowGrowth != null
  ? windowGrowth <= 0.20
  : (growth != null && growth <= 0.20);
const report = {
  at: new Date().toISOString(),
  base: BASE,
  soakMs: SOAK_MS,
  elapsedMs: elapsed,
  crashes,
  heapStart,
  heapEnd,
  growthPct: growth == null ? null : Math.round(growth * 1000) / 10,
  windowGrowthPct: windowGrowth == null ? null : Math.round(windowGrowth * 1000) / 10,
  midAvgMB: midAvg == null ? null : Math.round(midAvg * 10) / 10,
  lateAvgMB: lateAvg == null ? null : Math.round(lateAvg * 10) / 10,
  ok: completed && growthOk,
  completed,
  samples: samples.length,
  sampleTail: samples.slice(-5)
};
await writeFile(path.join(OUT, 'soak-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exitCode = 2;
