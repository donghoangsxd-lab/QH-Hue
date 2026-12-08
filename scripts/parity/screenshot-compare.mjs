/**
 * Chụp cùng khung nhìn / zoom trên Leaflet và MapLibre, ghép cạnh nhau (TT16 review).
 *
 *   node scripts/parity/screenshot-compare.mjs --base=https://qh-hue.donghoangsxd.workers.dev
 *
 * z14 và z17 tại 3 điểm cố định (Huế / Kim Long / Phú Bài).
 * Đóng panel Giới thiệu trước mỗi ảnh.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { launchBrowser } from '../../tests/parity/lib/browser.mjs';
import {
  gotoApp, closeIntro, bindLeafletMap, setView, openAxis, FIXED_SPOTS
} from '../../tests/parity/lib/page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_BASE = 'https://qh-hue.donghoangsxd.workers.dev';
const ZOOMS = [14, 17];

function parseArgs(argv) {
  const out = {
    base: process.env.PARITY_BASE_URL || DEFAULT_BASE,
    outDir: process.env.PARITY_SHOT_DIR
      || (fs.existsSync('/opt/cursor/artifacts')
        ? path.join('/opt/cursor/artifacts', 'parity-shots')
        : path.join(root, 'artifacts', 'parity-shots'))
  };
  for (const a of argv) {
    if (a.startsWith('--base=')) out.base = a.slice(7);
    else if (a.startsWith('--out=')) out.outDir = path.resolve(a.slice(6));
  }
  return out;
}

async function prepareQhpk(page) {
  await closeIntro(page);
  await openAxis(page, 'quyhoach');
  await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
  await bindLeafletMap(page);
  await page.waitForTimeout(600);
}

async function shoot(page, spot, z, file) {
  await closeIntro(page);
  await setView(page, { lat: spot.lat, lng: spot.lng, z });
  await page.waitForTimeout(z >= 17 ? 2800 : 1600);
  await closeIntro(page);
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('overview-open', 'intro-open');
    document.getElementById('dataLoadNotice')?.setAttribute('hidden', '');
  });
  await page.locator('#map').screenshot({ path: file });
}

/** Ghép ngang bằng magick nếu có; không thì giữ 2 file + HTML so sánh. */
function sideBySide(left, right, out) {
  const magick = spawnSync('magick', [left, right, '+append', out], { encoding: 'utf8' });
  if (magick.status === 0 && fs.existsSync(out)) return true;
  const convert = spawnSync('convert', [left, right, '+append', out], { encoding: 'utf8' });
  if (convert.status === 0 && fs.existsSync(out)) return true;
  return false;
}

function writeCompareHtml(outDir, rows) {
  const body = rows.map((r) => `
    <section>
      <h2>${r.title}</h2>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <figure><figcaption>Leaflet</figcaption><img src="${path.basename(r.leaflet)}" width="640"/></figure>
        <figure><figcaption>MapLibre</figcaption><img src="${path.basename(r.maplibre)}" width="640"/></figure>
        ${r.side ? `<figure><figcaption>Side-by-side</figcaption><img src="${path.basename(r.side)}" width="960"/></figure>` : ''}
      </div>
    </section>`).join('\n');
  fs.writeFileSync(path.join(outDir, 'index.html'), `<!doctype html><meta charset="utf-8"/>
<title>TT16 parity shots</title>
<style>body{font:14px/1.4 system-ui;background:#111;color:#eee;padding:16px} img{background:#222;border:1px solid #444}</style>
<h1>Leaflet vs MapLibre — z14 / z17</h1>
${body}
`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(args.outDir, { recursive: true });
  console.log(`Screenshot compare · ${args.base} · out=${args.outDir}`);

  const browser = await launchBrowser();
  const rows = [];
  try {
    for (const engine of ['leaflet', 'maplibre']) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await gotoApp(page, args.base, engine);
      await prepareQhpk(page);
      for (const spot of FIXED_SPOTS) {
        for (const z of ZOOMS) {
          const name = `${spot.id}-z${z}-${engine}.png`;
          const file = path.join(args.outDir, name);
          console.log(`  shot ${name}`);
          await shoot(page, spot, z, file);
        }
      }
      await page.close();
    }

    for (const spot of FIXED_SPOTS) {
      for (const z of ZOOMS) {
        const leaflet = path.join(args.outDir, `${spot.id}-z${z}-leaflet.png`);
        const maplibre = path.join(args.outDir, `${spot.id}-z${z}-maplibre.png`);
        const side = path.join(args.outDir, `${spot.id}-z${z}-side.png`);
        const ok = sideBySide(leaflet, maplibre, side);
        rows.push({
          title: `${spot.name} · z${z}`,
          leaflet,
          maplibre,
          side: ok ? side : null
        });
      }
    }
    writeCompareHtml(args.outDir, rows);
    console.log(`Wrote ${path.join(args.outDir, 'index.html')} (${rows.length} cặp)`);
  } finally {
    await browser.close().catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
