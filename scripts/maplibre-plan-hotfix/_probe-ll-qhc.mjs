import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { launchBrowser } = await import(pathToFileURL(path.join(root, 'tests/parity/lib/browser.mjs')).href);
const browser = await launchBrowser({});

async function check(z) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  await page.goto('http://127.0.0.1:8791/?engine=leaflet', {
    waitUntil: 'domcontentloaded',
    timeout: 180000
  });
  await page.waitForTimeout(4000);
  const info = await page.evaluate(async (zoom) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    document.getElementById('layerPanel')?.removeAttribute('hidden');
    document.body.classList.remove('right-collapsed');
    document.querySelector('#layerMagTrack .is-current')?.click?.();
    await sleep(300);
    document.querySelector('#layerMagMenu [data-mag-go="quyhoach"]')?.click?.();
    await sleep(800);
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.hidden = false;
      sel.value = 'qhc10';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await sleep(5000);
    const mod = await import('/js/mapEngine.js');
    window.__qhMap = mod.map;
    mod.centerOnCity({ animate: false });
    await sleep(500);
    if (zoom) window.__qhMap.setView(window.__qhMap.getCenter(), zoom, { animate: false });
    await sleep(4000);
    const canvases = [...document.querySelectorAll('canvas')].map((c) => ({
      w: c.width,
      h: c.height,
      cls: c.className,
      parent: String(c.parentElement?.className || '').slice(0, 48)
    }));
    return {
      level: sel?.value,
      body: document.body.dataset.level,
      z: window.__qhMap.getZoom(),
      canvases,
      chk: document.getElementById('chk_qhc10')?.checked
    };
  }, z);
  console.log(JSON.stringify({ zArg: z, ...info }, null, 2));
  await page.close();
}

await check(null);
await check(10.2);
await browser.close();
