/**
 * Parity runner Leaflet ↔ MapLibre.
 *
 *   node tests/parity/runner.mjs --base=https://qh-hue.donghoangsxd.workers.dev
 *   node tests/parity/runner.mjs --base=https://…workers.dev --engines=maplibre
 *   node tests/parity/runner.mjs --require-engine   # engine-not-active → FAIL (không NYI)
 *
 * Quy tắc: detect engine thật trước; requested ≠ active → mọi check NYI
 * (hoặc FAIL nếu --require-engine). Không bao giờ PASS trên engine giả.
 *
 * Exit: 1 khi Leaflet (active) có fail; MapLibre NYI/fail chưa GATE.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './lib/browser.mjs';
import { gotoApp, detectActiveEngine, closeIntro } from './lib/page.mjs';
import { summarize, exitCodeForReports, skippedEngineResults } from './lib/result.mjs';
import { loadChecklist, runAllChecks } from './checks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_BASE = process.env.PARITY_BASE_URL || 'https://qh-hue.donghoangsxd.workers.dev';

function parseArgs(argv) {
  const out = {
    base: DEFAULT_BASE,
    engines: ['leaflet', 'maplibre'],
    outDir: path.join(root, 'artifacts', 'parity'),
    ids: null,
    requireEngine: /^(1|true|yes)$/i.test(String(process.env.PARITY_REQUIRE_ENGINE || ''))
  };
  for (const a of argv) {
    if (a.startsWith('--base=')) out.base = a.slice(7);
    else if (a.startsWith('--engines=')) out.engines = a.slice(10).split(',').map((s) => s.trim()).filter(Boolean);
    else if (a.startsWith('--out=')) out.outDir = path.resolve(a.slice(6));
    else if (a.startsWith('--ids=')) out.ids = a.slice(6).split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--require-engine') out.requireEngine = true;
  }
  return out;
}

function printTable(report) {
  console.log(`\n=== requested=${report.engine} active=${report.activeEngine} activeOk=${report.engineActive} skipped=${!!report.engineSkipped} ===`);
  if (report.skipReason) console.log(`skip: ${report.skipReason}`);
  console.log(`pass=${report.counts.pass || 0}  fail=${report.counts.fail || 0}  nyi=${report.counts['not-yet-implemented'] || 0}  / ${report.total}`);
  for (const r of report.results) {
    const mark = r.status === 'pass' ? 'PASS' : r.status === 'fail' ? 'FAIL' : 'NYI ';
    console.log(`  [${mark}] ${r.id}${r.detail ? ' — ' + r.detail : ''}`);
  }
  if (report.symbology) {
    const s = report.symbology;
    console.log(`symbology: match=${s.matchExpectedPct}% fallbackPaint=${s.fallbackPaintPct}% unexpectedFallback=${s.unexpectedFallbackPct}% (n=${s.sampledCount})`);
  }
}

async function runEngine(browser, base, engine, ids, { requireEngine }) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    // Worker /gcs chặn HeadlessChrome khi thiếu Origin/Referer cùng host
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  });
  try {
    const url = await gotoApp(page, base, engine);
    await closeIntro(page);
    const engineMeta = await detectActiveEngine(page);
    // Chuẩn hoá: requested theo CLI, không chỉ theo URL param.
    engineMeta.requested = engine;
    engineMeta.engineActive = engineMeta.active === engine;

    console.log(`URL ${url}`);
    console.log(`detect ${JSON.stringify(engineMeta)}`);

    if (!engineMeta.engineActive) {
      const reason = `engine-not-active: requested=${engine} active=${engineMeta.active}`;
      console.warn(reason);
      const results = skippedEngineResults(ids, {
        requested: engine,
        active: engineMeta.active,
        requireEngine
      });
      const rep = summarize(results, {
        engineMeta,
        requested: engine,
        engineSkipped: true,
        skipReason: reason
      });
      return rep;
    }

    const ctx = { requested: engine, engineMeta, baseUrl: base, root };
    const results = await runAllChecks(page, ctx, ids);
    const rep = summarize(results, { engineMeta, requested: engine });
    if (ctx.symbologyReport) {
      rep.symbology = {
        matchExpectedPct: ctx.symbologyReport.matchExpectedPct,
        fallbackPaintPct: ctx.symbologyReport.fallbackPaintPct,
        featureStateFallbackPct: ctx.symbologyReport.featureStateFallbackPct,
        unexpectedFallbackPct: ctx.symbologyReport.unexpectedFallbackPct,
        sampledCount: ctx.symbologyReport.sampledCount,
        lotCount: ctx.symbologyReport.lotCount,
        fallbackColor: ctx.symbologyReport.fallbackColor
      };
    }
    return rep;
  } finally {
    await page.close().catch(() => {});
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const checklist = loadChecklist(root);
  const ids = args.ids || checklist.ids.map((x) => x.id);
  fs.mkdirSync(args.outDir, { recursive: true });

  console.log(`Parity harness · base=${args.base} · engines=${args.engines.join(',')} · ${ids.length} IDs · requireEngine=${args.requireEngine}`);
  const browser = await launchBrowser();
  const reports = [];
  try {
    for (const engine of args.engines) {
      const rep = await runEngine(browser, args.base, engine, ids, { requireEngine: args.requireEngine });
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
    requireEngine: args.requireEngine,
    reports
  };
  const jsonPath = path.join(args.outDir, 'parity-report.json');
  fs.writeFileSync(jsonPath, JSON.stringify(payload, null, 2));
  console.log(`\nWrote ${jsonPath}`);

  const code = exitCodeForReports(reports, { requireEngine: args.requireEngine });
  if (code) {
    console.error('Có FAIL chặn (Leaflet regression hoặc --require-engine) — exit 1');
  } else {
    console.log('OK: không có Leaflet FAIL; MapLibre NYI/engine-not-active không chặn CI');
  }
  process.exit(code);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
