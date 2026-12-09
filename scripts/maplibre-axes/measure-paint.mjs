#!/usr/bin/env node
/** Đo __maplibreMetrics.afterLoad.ms trên vài URL (cùng Chrome). */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const URLS = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const targets = URLS.length ? URLS : [
  'https://qh-hue.donghoangsxd.workers.dev/?engine=maplibre&intro=0',
  'https://cursor-maplibre-axes-panels-188c-qh-hue.donghoangsxd.workers.dev/?engine=maplibre&intro=0'
];

async function measure(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, userAgent: UA });
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => !!window.__maplibreMetrics?.afterLoad?.ms, null, { timeout: 180000 });
  const wall = Date.now() - t0;
  const metrics = await page.evaluate(() => ({
    afterLoad: window.__maplibreMetrics?.afterLoad || null,
    axes: !!window.__maplibreAxes,
    planOn: document.body.classList.contains('plan-on'),
    compareOn: document.body.classList.contains('compare-on')
  }));
  await page.close();
  return { url, wallMs: wall, ...metrics };
}

async function main() {
  let pw;
  try { pw = require(path.join(root, 'node_modules/playwright-core')); }
  catch { pw = require('playwright-core'); }
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined
  });
  const rows = [];
  try {
    for (const url of targets) {
      rows.push(await measure(browser, url));
    }
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify({ at: new Date().toISOString(), rows }, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
