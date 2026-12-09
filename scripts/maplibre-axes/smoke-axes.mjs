#!/usr/bin/env node
/** Smoke nhanh: droplist + 6 trục sau click thật trên ?engine=maplibre */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)
  || 'http://127.0.0.1:8795').replace(/\/$/, '');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const pw = require(path.join(root, 'node_modules/playwright-core'));
const browser = await pw.chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, userAgent: UA });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message || e)));

await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
await page.waitForFunction(() => !!window.__maplibreAxes, null, { timeout: 60000 }).catch(() => {});
await page.evaluate(() => {
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
});
await page.waitForTimeout(1000);

const report = { base: BASE, axes: {}, droplist: {}, errors, paintMs: null };
report.paintMs = await page.evaluate(() => window.__maplibreMetrics?.afterLoad?.ms ?? null);

async function openAxis(axis) {
  await page.locator(`#axisDock [data-axis-dock="${axis}"]`).click({ force: true }).catch(() => {});
  await page.waitForTimeout(250);
  const on = await page.evaluate((a) => document.getElementById('layerMain')?.dataset?.active === a, axis);
  if (!on) {
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.waitForTimeout(100);
    await page.locator(`#layerMagMenu:not([hidden]) [data-mag-go="${axis}"]`).click({ force: true }).catch(() => {});
    await page.waitForTimeout(300);
  }
}

for (const axis of ['hanhchinh', 'quyhoach', 'hatang', 'xahoi', 'kientruc', 'dautu']) {
  await openAxis(axis);
  report.axes[axis] = await page.evaluate((a) => {
    const active = document.getElementById('layerMain')?.dataset?.active;
    const pane = document.querySelector(`#layerMain [data-main-pane="${a}"]`);
    const text = (pane?.innerText || '').replace(/\s+/g, ' ').trim();
    return { active, hidden: !!pane?.hidden, textLen: text.length, head: text.slice(0, 90) };
  }, axis);
}

await openAxis('quyhoach');
const before = await page.evaluate(() => ({
  v: document.getElementById('qhLevelSelect')?.value,
  head: (document.getElementById('qhc25Layers')?.innerText || document.getElementById('projectList')?.innerText || '').slice(0, 100)
}));
await page.locator('#qhLevelSelect').selectOption('qhpk');
await page.waitForTimeout(600);
const afterPk = await page.evaluate(() => ({
  v: document.getElementById('qhLevelSelect')?.value,
  head: (document.getElementById('projectList')?.innerText || '').slice(0, 100),
  gl: window.__maplibreProto?.paintInfo?.isPlanVisible?.('qhpk_2000')
}));
await page.locator('#qhLevelSelect').selectOption('qhc25');
await page.waitForTimeout(500);
const after25 = await page.evaluate(() => ({
  v: document.getElementById('qhLevelSelect')?.value,
  head: (document.getElementById('qhc25Layers')?.innerText || document.getElementById('projectList')?.innerText || '').slice(0, 100),
  glQhpk: window.__maplibreProto?.paintInfo?.isPlanVisible?.('qhpk_2000')
}));
report.droplist = { before, afterPk, after25 };

await browser.close();
const fails = [];
for (const [k, v] of Object.entries(report.axes)) {
  if (v.active !== k) fails.push(`${k}:active`);
  if (v.textLen < 8) fails.push(`${k}:empty`);
}
if (afterPk.v !== 'qhpk') fails.push('droplist-qhpk');
if (after25.v !== 'qhc25') fails.push('droplist-qhc25');
if (afterPk.gl !== true) fails.push('gl-qhpk-on');
if (after25.glQhpk === true) fails.push('gl-qhpk-still-on-at-qhc25');
if (before.head && afterPk.head && before.head === afterPk.head) fails.push('panel-unchanged');

console.log(JSON.stringify({ fails, report }, null, 2));
process.exit(fails.length ? 1 : 0);
