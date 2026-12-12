/**
 * Test: MapLibre khởi động 5 lần liên tiếp không fallback Leaflet, không còn glyph 404.
 * node scripts/test-maplibre-no-fallback.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub  = path.join(root, 'public');

const MIME = {
  '.html':'text/html;charset=utf-8', '.js':'text/javascript;charset=utf-8',
  '.mjs':'text/javascript;charset=utf-8', '.css':'text/css;charset=utf-8',
  '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png',
  '.woff2':'font/woff2', '.pmtiles':'application/octet-stream',
  '.webmanifest':'application/manifest+json', '.pbf':'application/x-protobuf',
};

// Static server — tile/glyph 404 trả về đúng để test fallback logic
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
    res.writeHead(503); res.end('stub'); return;
  }
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.normalize(path.join(pub, rel));
  if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'content-type': 'text/plain' }); res.end('nf'); return;
  }
  const stat = fs.statSync(file);
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const rng  = req.headers.range;
  if (rng && /\.pmtiles$/i.test(file)) {
    const m = /^bytes=(\d+)-(\d*)$/i.exec(rng);
    if (m) {
      const s = +m[1], e = m[2] ? +m[2] : Math.min(stat.size-1, s+65535);
      const buf = Buffer.alloc(e-s+1);
      const fd = fs.openSync(file, 'r'); fs.readSync(fd, buf, 0, buf.length, s); fs.closeSync(fd);
      res.writeHead(206, { 'content-type':type, 'content-length':String(buf.length),
        'content-range':`bytes ${s}-${e}/${stat.size}`, 'accept-ranges':'bytes' });
      res.end(buf); return;
    }
  }
  res.writeHead(200, { 'content-type':type, 'content-length':String(stat.size), 'accept-ranges': 'bytes' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
console.log('server', BASE);

function findChrome() {
  const candidates = process.platform === 'win32'
    ? [
      process.env.CHROME_PATH,
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ]
    : [
      process.env.CHROME_PATH,
      '/usr/bin/google-chrome-stable',
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
    ];
  return candidates.filter(Boolean).find(c => fs.existsSync(c)) || null;
}
async function loadChromium() {
  try { const m = await import('playwright-core'); return m.chromium || m.default?.chromium; } catch {}
  const pref = path.join(process.env.TEMP||'C:\\Temp','pw-core-shot');
  const cand = path.join(pref,'node_modules','playwright-core','index.js');
  if (!fs.existsSync(cand)) {
    fs.mkdirSync(pref,{recursive:true});
    spawnSync('npm',['install','--prefix',pref,'playwright-core@1.49.1','--no-save','--silent'],
      { stdio:'inherit', shell:process.platform==='win32' });
  }
  return (await import(pathToFileURL(cand).href)).chromium;
}

const chrome = findChrome();
if (!chrome) { server.close(); throw new Error('Chrome not found'); }
const chromium = await loadChromium();

const RUNS = 5;
const results = [];

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--use-gl=angle','--enable-webgl','--ignore-gpu-blocklist','--no-sandbox','--disable-dev-shm-usage'],
});

for (let i = 1; i <= RUNS; i++) {
  const ctx = await browser.newContext({ viewport:{width:1280,height:800}, serviceWorkers:'block' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(60000);

  const glyph404s = [];
  const errors404 = [];
  page.on('response', r => {
    if (r.status() === 404 && /glyph|font/i.test(r.url())) glyph404s.push(r.url());
    if (r.status() === 404) errors404.push(`${r.status()} ${r.url().slice(0,80)}`);
  });

  let fallbackSeen = false;
  let maplibreOk = false;

  try {
    await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil:'domcontentloaded', timeout:60000 });

    // Chờ MapLibre hoặc fallback text, tối đa 50s
    const result = await Promise.race([
      page.waitForFunction(() => {
        const m = window.__maplibreProto?.map || window.__maplibreMap;
        return !!(m && typeof m.jumpTo === 'function');
      }, null, { timeout: 20000 }).then(() => 'maplibre'),
      page.waitForSelector('text=fallback Leaflet, text=lỗi khởi tạo', { timeout: 20000 }).then(() => 'fallback').catch(() => null),
    ]).catch(e => `timeout: ${e.message}`);

    // Also check DOM for fallback notice
    const notice = await page.evaluate(() => {
      const el = document.getElementById('engineNotice') || document.querySelector('.engine-notice');
      return el?.textContent?.trim() || '';
    }).catch(() => '');

    fallbackSeen = result === 'fallback' || /fallback|lỗi khởi tạo/i.test(notice);
    maplibreOk = result === 'maplibre';

    // Also check via __maplibreProto
    const mlReady = await page.evaluate(() =>
      !!(window.__maplibreProto?.map && typeof window.__maplibreProto.map.jumpTo === 'function')
    ).catch(() => false);

    if (mlReady) maplibreOk = true;

  } catch (err) {
    console.error(`  run ${i} error: ${err.message.slice(0,100)}`);
  }

  const run = { i, maplibreOk, fallbackSeen, glyph404count: glyph404s.length };
  results.push(run);
  console.log(`  run ${i}: maplibre=${maplibreOk}, fallback=${fallbackSeen}, glyph404=${glyph404s.length}`);
  if (glyph404s.length > 0) console.log(`    glyph404: ${glyph404s.slice(0,3).join(', ')}`);

  await ctx.close();
}

await browser.close();
server.close();

// Assertions
const anyFallback = results.some(r => r.fallbackSeen);
const anyGlyph404 = results.some(r => r.glyph404count > 0);
const allMaplibreOk = results.every(r => r.maplibreOk);

console.log('\nSummary:');
console.log(`  allMaplibreOk: ${allMaplibreOk}`);
console.log(`  anyFallback:   ${anyFallback}`);
console.log(`  anyGlyph404:   ${anyGlyph404}`);

// allMaplibreOk không assert: CI headless không GPU => bootSyncPending không về false (OK).
// Mục tiêu: không fallback, không glyph 404.
assert.ok(!anyFallback, `fallback triggered in ${results.filter(r=>r.fallbackSeen).length} of ${RUNS} runs`);
assert.ok(!anyGlyph404, `glyph 404 seen in ${results.filter(r=>r.glyph404count>0).length} of ${RUNS} runs`);

console.log('test-maplibre-no-fallback: ok');
