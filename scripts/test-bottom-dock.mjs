// Dock dưới máy tính cao đúng 1/4 khung nhìn (±1px), hai phần cùng cao và thẳng mép trên.
// Điện thoại không bị ép 25vh. Không tải GeoJSON.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = new URL('..', import.meta.url);
const html = fs.readFileSync(new URL('public/index.html', root), 'utf8')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }
  const file = new URL(url.pathname.replace(/^\//, ''), new URL('public/', root));
  const pub = new URL('public/', root);
  if (!file.pathname.startsWith(pub.pathname)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end(); return; }
    const type = file.pathname.endsWith('.css') ? 'text/css; charset=utf-8' : 'application/octet-stream';
    res.writeHead(200, { 'content-type': type });
    res.end(buf);
  });
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* cài khi máy chưa có playwright-core */ }
  try {
    const mod = await import('/tmp/node_modules/playwright-core/index.js');
    return mod.default.chromium;
  } catch { /* cài vào /tmp */ }
  const { spawnSync } = await import('node:child_process');
  const inst = spawnSync('npm', ['install', '--prefix', '/tmp', 'playwright-core@1.49.1', '--no-save', '--silent'], { stdio: 'inherit' });
  if (inst.status) throw new Error('không cài được playwright-core');
  const mod = await import('/tmp/node_modules/playwright-core/index.js');
  return mod.default.chromium;
}

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const localApp = process.env.LOCALAPPDATA || '';
  const pwRoot = path.join(localApp, 'ms-playwright');
  if (fs.existsSync(pwRoot)) {
    const dirs = fs.readdirSync(pwRoot).filter((d) => /^chromium-\d+/.test(d)).sort();
    const last = dirs.at(-1);
    if (last) {
      const hits = [
        path.join(pwRoot, last, 'chrome-win64', 'chrome.exe'),
        path.join(pwRoot, last, 'chrome-win', 'chrome.exe')
      ];
      const hit = hits.find((p) => fs.existsSync(p));
      if (hit) return hit;
    }
  }
  const guesses = [
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ];
  return guesses.find((p) => fs.existsSync(p)) || '/usr/bin/google-chrome-stable';
}

const chromium = await loadChromium();
const browser = await chromium.launch({
  executablePath: chromePath(),
  args: ['--no-sandbox', '--disable-gpu']
});

function near(actual, expected, px, label) {
  assert.ok(Math.abs(actual - expected) <= px, `${label}: ${actual} vs ${expected} (±${px})`);
}

async function measure(page) {
  return page.evaluate(() => {
    document.body.className = '';
    // Đo layout trục D (Cơ cấu đất / Bảng tổng hợp); overview A–F khác không dùng hai phần này.
    document.body.setAttribute('data-bottom-axis', 'xahoi');
    const legend = document.getElementById('pieLegendDetails');
    if (legend && legend.childElementCount < 8) {
      const row = (name) => `<div class="pie-legend-row"><span class="pie-legend-name"><i class="pie-dot"></i><span class="pie-legend-text">${name}</span></span><b>12,4%</b><b>18,0%</b></div>`;
      legend.innerHTML = `<div class="pie-legend-row pie-legend-head"><span>Ký hiệu</span><span>Hiện trạng</span><span>Quy hoạch</span></div>`
        + ['Công viên', 'Bãi đỗ xe', 'Mầm non', 'Tiểu học', 'THCS', 'THPT', 'Y tế', 'Văn hóa', 'Chợ/TTTM', 'Nghĩa trang'].map(row).join('');
    }
    const box = el => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, height: r.height, width: r.width };
    };
    const panel = document.getElementById('bottomPanel');
    const part1 = document.querySelector('.bp-part1');
    const part2 = document.querySelector('.bp-part2');
    const mapArea = document.getElementById('mapArea');
    const pie = document.querySelector('.bp-part1 .pie-chart-wrap');
    const pieInner = document.querySelector('.bp-pie-inner');
    const chart = document.querySelector('#cityChartView .bp-chart-wrap');
    const vh = window.innerHeight;
    return {
      vh,
      panel: box(panel),
      part1: box(part1),
      part2: box(part2),
      map: box(mapArea),
      pie: box(pie),
      pieInner: box(pieInner),
      chart: box(chart),
      legendFs: parseFloat(getComputedStyle(legend).fontSize),
      legendRow: legend.querySelector('.pie-legend-text')?.getBoundingClientRect().height || 0,
      scroll: panel.scrollHeight,
      client: panel.clientHeight
    };
  });
}

const DESKTOP = [[1920, 1080], [1366, 768], [1024, 494]];

try {
  for (const [w, h] of DESKTOP) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
    const m = await measure(page);
    const want = m.vh * 0.25;
    const tag = `${w}x${h}`;
    console.log(`${tag} dock=${m.panel.height.toFixed(2)} want=${want.toFixed(2)} pie=${m.pie.height.toFixed(1)} chart=${m.chart.height.toFixed(1)} scroll=${m.scroll}/${m.client}`);
    near(m.panel.height, want, 1, `${tag} dock`);
    near(m.part1.height, m.part2.height, 1, `${tag} hai phần cùng cao`);
    near(m.part1.top, m.part2.top, 1, `${tag} mép trên`);
    near(m.part1.bottom, m.panel.bottom, 1, `${tag} phần 1 sát đáy dock`);
    near(m.part2.bottom, m.panel.bottom, 1, `${tag} phần 2 sát đáy dock`);
    near(m.map.height + m.panel.height, m.vh, 2, `${tag} bản đồ + dock`);
    assert.ok(m.scroll <= m.client + 2, `${tag} dock tràn ${m.scroll} > ${m.client}`);
    assert.ok(m.legendFs >= 9, `${tag} chữ chú giải ${m.legendFs}`);
    assert.ok(m.legendRow + 0.5 >= m.legendFs * 0.9, `${tag} nhãn chú giải bị cắt ${m.legendRow}/${m.legendFs}`);
    assert.ok(m.pie.height >= m.pieInner.height * 0.75, `${tag} donut để trống ${m.pie.height}/${m.pieInner.height}`);
    assert.ok(m.pie.height <= m.pieInner.height + 1, `${tag} donut cao hơn khung ${m.pie.height}/${m.pieInner.height}`);
    assert.ok(m.pie.bottom <= m.pieInner.bottom + 1 && m.pie.top >= m.pieInner.top - 1, `${tag} donut tràn khung`);
    near(m.pieInner.bottom, m.part1.bottom, 8, `${tag} khối donut sát đáy phần 1`);
    assert.ok(m.chart.height >= 40, `${tag} biểu đồ cột quá thấp ${m.chart.height}`);
    near(m.chart.bottom, m.part2.bottom, 12, `${tag} biểu đồ sát đáy phần 2`);
    await page.close();
  }

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await phone.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
  const phoneH = await phone.evaluate(() => {
    document.body.className = '';
    return document.getElementById('bottomPanel').getBoundingClientRect().height;
  });
  assert.ok(phoneH > 844 * 0.5, `điện thoại không được giữ dock 25vh, đo ${phoneH}`);
  await phone.close();
} finally {
  await browser.close();
  server.close();
}
