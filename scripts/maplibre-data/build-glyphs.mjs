#!/usr/bin/env node
/**
 * Sinh glyph PBF Roboto (tiếng Việt) — ranges §6.
 *
 *   node scripts/maplibre-data/build-glyphs.mjs --dry-run
 *   node scripts/maplibre-data/build-glyphs.mjs --font /usr/share/fonts/truetype/roboto/Roboto-Regular.ttf --out .cache/maplibre-data/glyphs
 *
 * Cần `fontnik` (native) trên Linux. Windows dry-run chỉ kiểm tra ranges + lệnh.
 * Không upload GCS trong script này.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { GLYPH_RANGES } from './lib/schema.mjs';
import { OUT_DEFAULT, ensureDir, parseArgs, relPosix } from './lib/paths.mjs';

const STACK = 'Roboto Regular';

function rangeName([a, b]) {
  return `${a}-${b}.pbf`;
}

function vietnameseSample() {
  return 'áàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵđ'
    + 'ÁÀẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬÉÈẺẼẸÊẾỀỂỄỆÍÌỈĨỊÓÒỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÚÙỦŨỤƯỨỪỬỮỰÝỲỶỸỴĐ';
}

function codepointsInRanges(sample, ranges) {
  const missing = [];
  for (const ch of sample) {
    const cp = ch.codePointAt(0);
    const ok = ranges.some(([a, b]) => cp >= a && cp <= b);
    if (!ok) missing.push({ ch, cp });
  }
  return missing;
}

async function tryFontnik(fontPath, outDir) {
  let fontnik;
  try {
    const mod = await import('fontnik');
    fontnik = mod.default || mod; // CJS interop: namespace không có .range
  } catch {
    return { ok: false, reason: 'fontnik chưa cài (npm i fontnik) — chạy trên Linux' };
  }
  const buf = fs.readFileSync(fontPath);
  ensureDir(outDir);
  const stackDir = path.join(outDir, STACK);
  ensureDir(stackDir);
  const written = [];
  for (const [start, end] of GLYPH_RANGES) {
    const pbf = await new Promise((resolve, reject) => {
      fontnik.range({ font: buf, start, end }, (err, res) => {
        if (err) reject(err);
        else resolve(res);
      });
    });
    const dest = path.join(stackDir, rangeName([start, end]));
    fs.writeFileSync(dest, pbf);
    written.push(relPosix(dest));
  }
  return { ok: true, written };
}

async function main() {
  const args = parseArgs();
  const dry = Boolean(args['dry-run'] || args.dry);
  const font = args.font ? String(args.font) : null;
  const outDir = path.resolve(String(args.out || path.join(OUT_DEFAULT, 'glyphs')));

  const missingCp = codepointsInRanges(vietnameseSample(), GLYPH_RANGES);
  const report = {
    generatedAt: new Date().toISOString(),
    dryRun: dry,
    stack: STACK,
    ranges: GLYPH_RANGES.map((r) => ({ start: r[0], end: r[1], file: rangeName(r) })),
    vietnameseCoverage: {
      sampleChars: vietnameseSample().length,
      missingOutsideRanges: missingCp.length,
      missingSample: missingCp.slice(0, 10)
    },
    fontPath: font,
    fontExists: font ? fs.existsSync(font) : false,
    linuxCommands: [
      '# Cài font + fontnik (Linux)',
      'sudo apt-get install -y fonts-roboto  # hoặc tải Roboto-Regular.ttf',
      'npm i fontnik --no-save',
      `node scripts/maplibre-data/build-glyphs.mjs --font /usr/share/fonts/truetype/roboto/Roboto-Regular.ttf --out .cache/maplibre-data/glyphs`,
      '# URL style: glyphs: "https://…/glyphs/{fontstack}/{range}.pbf"'
    ],
    written: []
  };

  if (!dry && font && fs.existsSync(font)) {
    const res = await tryFontnik(font, outDir);
    report.fontnik = res;
    report.written = res.written || [];
  } else if (!dry) {
    report.fontnik = { ok: false, reason: 'Cần --font đường dẫn TTF Roboto' };
  }

  // Thử binary build-glyphs nếu có trên PATH
  if (!dry && font && report.written.length === 0) {
    const r = spawnSync('build-glyphs', [font, outDir], { encoding: 'utf8' });
    if (r.status === 0) {
      report.written = ['(build-glyphs CLI)'];
      report.cli = 'build-glyphs';
    }
  }

  ensureDir(OUT_DEFAULT);
  const reportPath = path.join(OUT_DEFAULT, 'glyphs-report.json');
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({
    ok: true,
    report: relPosix(reportPath),
    ranges: report.ranges,
    missingOutsideRanges: report.vietnameseCoverage.missingOutsideRanges,
    dryRun: dry
  }, null, 2)}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
