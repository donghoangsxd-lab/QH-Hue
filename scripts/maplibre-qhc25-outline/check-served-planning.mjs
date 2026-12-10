import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7) || 'http://127.0.0.1:8794').replace(/\/$/, '');
let pw;
try { pw = require(path.join(root, 'node_modules/playwright-core')); }
catch { pw = require('playwright'); }

const browser = await pw.chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined
});
const page = await browser.newPage({ serviceWorkers: 'block' });
const cdp = await page.context().newCDPSession(page);
await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
const url = `${BASE}/js/maplibre/planning.js?v=20261210ap&_=${Date.now()}`;
const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
const text = await res.text();
console.log(JSON.stringify({
  status: res.status(),
  outlineInk: text.includes('outlineInk'),
  loaiTransportZero: /LOAI_TRANSPORT,\s*0/.test(text),
  noFfffeeComment: text.includes('không #ffffee'),
  whiteReturnSolid: /function whiteFillOpacityExpr[\s\S]{0,240}return solidOp/.test(text),
  len: text.length
}, null, 2));
await browser.close();
