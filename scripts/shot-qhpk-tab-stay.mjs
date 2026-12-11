#!/usr/bin/env node
/**
 * Chụp droplist cấp B: t≈0s và t=15s cho deep link QHPK + các cấp khác.
 * SHOT_BASE=http://127.0.0.1:8797 OUT_TAG=after node scripts/shot-qhpk-tab-stay.mjs
 * SHOT_BASE=https://qh-hue.donghoangsxd.workers.dev OUT_TAG=before …
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(root, process.env.OUT || 'docs/screenshots/qhpk-tab-stay');
const BASE = (process.env.SHOT_BASE || 'http://127.0.0.1:8797').replace(/\/$/, '');
const TAG = process.env.OUT_TAG || 'shot';
const CHROME = process.env.CHROME_PATH
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');

fs.mkdirSync(OUT, { recursive: true });

const CASES = [
  { id: 'qhpk-deeplink', url: `${BASE}/?lv=qhpk&ly=bd,pk`, expect: 'qhpk' },
  { id: 'qhpk-lv-only', url: `${BASE}/?lv=qhpk`, expect: 'qhpk' },
  { id: 'qhc10-deeplink', url: `${BASE}/?lv=qhc10&ly=bd,10`, expect: 'qhc10' },
  { id: 'qhc25-deeplink', url: `${BASE}/?lv=qhc25&ly=bd,25`, expect: 'qhc25' },
  { id: 'qhct-deeplink', url: `${BASE}/?lv=qhct&ly=bd,ct`, expect: 'qhct' }
];

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  }).catch(() => {});
}

async function openPanel(page) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    const panel = document.getElementById('layerPanel') || document.getElementById('leftPanel');
    if (panel) {
      panel.hidden = false;
      panel.classList.remove('is-collapsed', 'collapsed');
    }
    const sel = document.getElementById('qhLevelSelect');
    if (sel) sel.hidden = false;
  }).catch(() => {});
}

async function readLevel(page) {
  return page.evaluate(async () => {
    let lvl = null;
    try { lvl = (await import('/js/mapLevel.js')).getLevel(); } catch { /* */ }
    return {
      sel: document.getElementById('qhLevelSelect')?.value || null,
      lvl,
      body: document.body?.dataset?.level || null
    };
  });
}

const browser = await chromium.launch({
  headless: true,
  executablePath: CHROME,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});

const report = [];
for (const c of CASES) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  console.log('goto', c.url);
  await page.goto(c.url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await page.waitForSelector('#qhLevelSelect', { timeout: 90000 });
  await openPanel(page);
  // Chờ viewLink / axes gắn cấp từ URL (MapLibre wireBoot có thể ~5–10s).
  await page.waitForFunction((want) => {
    const sel = document.getElementById('qhLevelSelect')?.value;
    return sel === want || document.body?.dataset?.level === want;
  }, c.expect, { timeout: 60000 }).catch(() => {});
  await openPanel(page);
  const t0 = await readLevel(page);
  const shot0 = path.join(OUT, `${TAG}-${c.id}-t0s.png`);
  await page.locator('#qhLevelSelect').screenshot({ path: shot0 }).catch(async () => {
    await page.screenshot({ path: shot0, clip: { x: 0, y: 0, width: 420, height: 160 } });
  });
  await page.waitForTimeout(15000);
  await openPanel(page);
  const t15 = await readLevel(page);
  const shot15 = path.join(OUT, `${TAG}-${c.id}-t15s.png`);
  await page.locator('#qhLevelSelect').screenshot({ path: shot15 }).catch(async () => {
    await page.screenshot({ path: shot15, clip: { x: 0, y: 0, width: 420, height: 160 } });
  });
  const ok = t15.lvl === c.expect && t15.sel === c.expect && t0.lvl === c.expect;
  report.push({ id: c.id, expect: c.expect, t0, t15, ok, shot0, shot15 });
  console.log(c.id, ok ? 'OK' : 'FAIL', 't0', t0, 't15', t15);
  await page.close();
}

fs.writeFileSync(path.join(OUT, `${TAG}-report.json`), JSON.stringify(report, null, 2));
await browser.close();
const failed = report.filter((r) => !r.ok);
if (failed.length) {
  console.error('failed', failed.map((f) => f.id));
  process.exit(1);
}
console.log('shot-qhpk-tab-stay ok', TAG, report.length);
