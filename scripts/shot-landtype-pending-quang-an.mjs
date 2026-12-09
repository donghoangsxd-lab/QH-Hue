/**
 * Chup bang % thua co nhom pending (QHC xa Quang An).
 * Dung landStatLabel that; HTML minh hoa.
 *   node scripts/shot-landtype-pending-quang-an.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { landStatLabel, PENDING_LAND_STAT_LABEL } from '../public/js/lotPopup.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs', 'screenshots', 'landtype-pending');
fs.mkdirSync(outDir, { recursive: true });

const pending = landStatLabel({ layer: 'Chưa xác định' });
const datKhac = landStatLabel({ layer: 'Đất khác' });
const gt = landStatLabel({ layer: 'Đất giao thông' });
if (pending !== PENDING_LAND_STAT_LABEL) throw new Error('landStatLabel lệch: ' + pending);
if (datKhac !== 'Đất khác') throw new Error('Đất khác lệch: ' + datKhac);

const rows = [
  { label: pending, color: '#b45309', pct: 68.3, area: '0,82 ha', lots: '42 lô' },
  { label: gt, color: '#808080', pct: 17.5, area: '2.100 m²', lots: '8 lô' },
  { label: datKhac, color: '#94a3b8', pct: 7.5, area: '900 m²', lots: '3 lô' },
  { label: 'Đất nông nghiệp', color: '#ffff99', pct: 6.7, area: '800 m²', lots: '2 lô' }
];

const html = `<!doctype html><html><head><meta charset="utf-8"/>
<title>QHC xã Quảng An · % thửa</title>
<style>
body{margin:0;background:linear-gradient(135deg,#cbd5e1,#94a3b8);font:14px/1.4 "Segoe UI",system-ui,sans-serif;min-height:100vh}
.card{position:absolute;right:28px;top:28px;width:400px;background:#fff;border-radius:14px;box-shadow:0 16px 48px rgba(15,23,42,.28);padding:14px 16px 18px}
h1{margin:0 0 4px;font-size:15px;color:#0f172a}
.sub{margin:0 0 12px;font-size:12px;color:#64748b}
.row{display:grid;grid-template-columns:18px 1fr auto auto;gap:8px;align-items:center;padding:7px 0;border-top:1px solid #e2e8f0}
.row:first-of-type{border-top:0}
.sw{width:14px;height:14px;border-radius:3px;border:1px solid rgba(15,23,42,.15)}
.lab{color:#0f172a;font-size:13px}
.lab small{display:block;color:#64748b;font-size:11px}
.area{font-weight:600;color:#0f172a;font-size:12px}
.pct{color:#475569;font-size:12px;min-width:3.2em;text-align:right}
.badge{position:absolute;left:20px;bottom:20px;max-width:460px;padding:10px 12px;border-radius:8px;background:rgba(15,23,42,.92);color:#f8fafc;font:12px/1.35 ui-sans-serif,system-ui,sans-serif}
.badge b{color:#fdba74}
</style></head><body>
<div class="card">
  <h1>Thống kê % thửa · QHC xã Quảng An</h1>
  <p class="sub">mapid 20788 · tách nhóm pending khỏi «Đất khác»</p>
  ${rows.map((r) => `<div class="row"><span class="sw" style="background:${r.color}"></span><span class="lab">${r.label}<small>${r.lots}</small></span><span class="area">${r.area}</span><span class="pct">${r.pct}%</span></div>`).join('')}
</div>
<div class="badge"><b>QHC xã Quảng An</b> · Thống kê % thửa<br>Nhóm mới: ${PENDING_LAND_STAT_LABEL} — tách khỏi Đất khác</div>
</body></html>`;

fs.writeFileSync(path.join(outDir, 'quang-an-pct-thua-pending.html'), html);

function pathToFileUrl(p) {
  const abs = path.resolve(p);
  return process.platform === 'win32' ? 'file:///' + abs.replace(/\\/g, '/') : 'file://' + abs;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch {}
  const prefix = path.join(process.env.TEMP || 'C:\\Temp', 'qh-pw-core');
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'],
      { stdio: 'inherit' });
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

const chrome = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
].find((p) => p && fs.existsSync(p));
if (!chrome) throw new Error('Không tìm thấy Chrome');

const chromium = await loadChromium();
const browser = await chromium.launch({ executablePath: chrome, headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 560 } });
await page.goto(pathToFileUrl(path.join(outDir, 'quang-an-pct-thua-pending.html')), { waitUntil: 'domcontentloaded' });
const png = path.join(outDir, 'quang-an-pct-thua-pending.png');
await page.screenshot({ path: png, fullPage: true });
await browser.close();
console.log('wrote', png, fs.statSync(png).size);
