/**
 * Parity runner Leaflet ↔ MapLibre.
 *
 *   node tests/parity/runner.mjs --base=https://qh-hue.donghoangsxd.workers.dev
 *   node tests/parity/runner.mjs --base=http://127.0.0.1:8787 --engines=leaflet,maplibre
 *
 * Exit: 1 chỉ khi Leaflet có fail. MapLibre not-yet-implemented / fail chưa GATE.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './lib/browser.mjs';
import { gotoApp, detectActiveEngine, closeIntro } from './lib/page.mjs';
import { summarize, exitCodeForReports } from './lib/result.mjs';
import { loadChecklist, runAllChecks } from './checks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_BASE = process.env.PARITY_BASE_URL || 'https://qh-hue.donghoangsxd.workers.dev';

function parseArgs(argv) {
  const out = {
    base: DEFAULT_BASE,
    engines: ['leaflet', 'maplibre'],
    outDir: path.join(root, 'artifacts', 'parity'),
    ids: null
  };
  for (const a of argv) {
    if (a.startsWith('--base=')) out.base = a.slice(7);
    else if (a.startsWith('--engines=')) out.engines = a.slice(10).split(',').map((s) => s.trim()).filter(Boolean);
    else if (a.startsWith('--out=')) out.outDir = path.resolve(a.slice(6));
    else if (a.startsWith('--ids=')) out.ids = a.slice(6).split(',').map((s) => s.trim()).filter(Boolean);
  }
  return out;
}

function printTable(report) {
  console.log(`\n=== engine=${report.engine} active=${report.activeEngine} maplibreReady=${report.maplibreReady} ===`);
  console.log(`pass=${report.counts.pass || 0}  fail=${report.counts.fail || 0}  nyi=${report.counts['not-yet-implemented'] || 0}  / ${report.total}`);
  for (const r of report.results) {
    const mark = r.status === 'pass' ? 'PASS' : r.status === 'fail' ? 'FAIL' : 'NYI ';
    console.log(`  [${mark}] ${r.id}${r.detail ? ' — ' + r.detail : ''}`);
  }
}

async function runEngine(browser, base, engine, ids) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    const url = await gotoApp(page, base, engine);
    await closeIntro(page);
    const engineMeta = await detectActiveEngine(page);
    console.log(`URL ${url}`);
    console.log(`detect ${JSON.stringify(engineMeta)}`);
    const ctx = { requested: engine, engineMeta, baseUrl: base, root };
    const results = await runAllChecks(page, ctx, ids);
    return summarize(results, { engine: engineMeta, requested: engine });
  } finally {
    await page.close().catch(() => {});
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const checklist = loadChecklist(root);
  const ids = args.ids || checklist.ids.map((x) => x.id);
  fs.mkdirSync(args.outDir, { recursive: true });

  console.log(`Parity harness · base=${args.base} · engines=${args.engines.join(',')} · ${ids.length} IDs`);
  const browser = await launchBrowser();
  const reports = [];
  try {
    for (const engine of args.engines) {
      const rep = await runEngine(browser, args.base, engine, ids);
      reports.push(rep);
      printTable(rep);
    }
  } finally {
    await browser.close().catch(() => {});
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    baseUrl: args.base,
    checklistSource: checklist.source,
    idCount: ids.length,
    reports
  };
  const jsonPath = path.join(args.outDir, 'parity-report.json');
  fs.writeFileSync(jsonPath, JSON.stringify(payload, null, 2));
  console.log(`\nWrote ${jsonPath}`);

  const code = exitCodeForReports(reports);
  if (code) {
    console.error('Leaflet regression: có check FAIL — exit 1');
  } else {
    console.log('OK: không có Leaflet FAIL (MapLibre NYI/fail chưa chặn CI)');
  }
  process.exit(code);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
