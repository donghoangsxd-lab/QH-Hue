/**
 * Chụp so sánh icon mỏ neo cũ vs mới — docs/screenshots/anchor-icon/
 * Render trực tiếp Canvas API trong Chromium (không cần server/map).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'docs', 'screenshots', 'anchor-icon');
fs.mkdirSync(OUT, { recursive: true });

const HTML = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>
  body { margin:0; background:#1e293b; display:flex; gap:20px; padding:20px; align-items:flex-start; flex-wrap:wrap; }
  .cell { display:flex; flex-direction:column; align-items:center; gap:6px; }
  label { color:#94a3b8; font:11px/1 system-ui; }
  canvas { background:#334155; border-radius:4px; image-rendering:pixelated; }
</style>
</head><body>
<div class="cell"><label>Cũ (người)</label><canvas id="old" width="96" height="96"></canvas></div>
<div class="cell"><label>Mới (mỏ neo)</label><canvas id="new" width="96" height="96"></canvas></div>
<div class="cell"><label>Mới x1 (32px)</label><canvas id="new32" width="32" height="32"></canvas></div>
<div class="cell"><label>Cũ x1 (32px)</label><canvas id="old32" width="32" height="32"></canvas></div>
<script>
function drawOld(ctx, s, color) {
  ctx.save(); ctx.scale(s, s);
  ctx.strokeStyle = color; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(16, 10.2, 1.6, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(16, 11.8); ctx.lineTo(16, 21); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(16, 17.2); ctx.quadraticCurveTo(12.5, 17.2, 10.8, 21.4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(16, 17.2); ctx.quadraticCurveTo(19.5, 17.2, 21.2, 21.4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(12.2, 14.5); ctx.lineTo(19.8, 14.5); ctx.stroke();
  ctx.restore();
}
function drawNew(ctx, s, color) {
  ctx.save(); ctx.scale(s, s);
  ctx.strokeStyle = color; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(16, 10.2, 1.6, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(16, 11.8); ctx.lineTo(16, 21); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(12.2, 14.5); ctx.lineTo(19.8, 14.5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(9.5, 18); ctx.quadraticCurveTo(16, 25.5, 22.5, 18); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(9.5, 18); ctx.lineTo(11.2, 15.8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(22.5, 18); ctx.lineTo(20.8, 15.8); ctx.stroke();
  ctx.restore();
}
const C = '#38bdf8';
const c3 = document.getElementById('old'); drawOld(c3.getContext('2d'), 3, C);
const c4 = document.getElementById('new'); drawNew(c4.getContext('2d'), 3, C);
const c5 = document.getElementById('new32'); drawNew(c5.getContext('2d'), 1, C);
const c6 = document.getElementById('old32'); drawOld(c6.getContext('2d'), 1, C);
document.title = 'done';
</script></body></html>`;

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(HTML);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  const c = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    path.join(local, 'ms-playwright', 'chromium-1259', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  for (const p of c) if (p && fs.existsSync(p)) return p;
  return null;
}
async function loadPw() {
  const tries = [async () => import('playwright-core'), async () => import('playwright')];
  let last;
  for (const t of tries) { try { return await t(); } catch (e) { last = e; } }
  throw last;
}
const pw = await loadPw().catch((e) => { console.error('Playwright:', e.message); server.close(); process.exit(1); });
const chrome = findChrome();
if (!chrome) { console.error('No Chrome'); server.close(); process.exit(1); }

const browser = await pw.chromium.launch({ headless: true, executablePath: chrome, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 420, height: 160 } });
const pg = await ctx.newPage();
await pg.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });
await pg.waitForFunction(() => document.title === 'done');
await pg.screenshot({ path: path.join(OUT, 'compare.png') });
console.log('Saved', path.join(OUT, 'compare.png'));
await browser.close();
server.close();
