#!/usr/bin/env node
/** Tách NDJSON Feature theo Bắc/Nam sông Hương. */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, ensureDir } from './lib/paths.mjs';
import { regionOfFeature, SONG_HUONG_DIVIDER_LAT } from './lib/region-split.mjs';

function main() {
  const args = parseArgs();
  const input = String(args.in || '');
  const outDir = path.resolve(String(args['out-dir'] || args.out || ''));
  if (!input || !outDir) {
    console.error('Usage: node split-region-geojson.mjs --in file.ndjson --out-dir dir');
    process.exit(2);
  }
  ensureDir(outDir);
  const bac = path.join(outDir, 'bac_song_huong.ndjson');
  const nam = path.join(outDir, 'nam_song_huong.ndjson');
  const unk = path.join(outDir, 'unknown.ndjson');
  const fb = fs.openSync(bac, 'w');
  const fn = fs.openSync(nam, 'w');
  const fu = fs.openSync(unk, 'w');
  const counts = { bac: 0, nam: 0, unknown: 0, dividerLat: SONG_HUONG_DIVIDER_LAT };
  const text = fs.readFileSync(input, 'utf8');
  for (const line of text.split(/\n/)) {
    if (!line.trim()) continue;
    const feat = JSON.parse(line);
    const r = regionOfFeature(feat);
    if (r === 'bac_song_huong') {
      fs.writeSync(fb, `${line}\n`);
      counts.bac += 1;
    } else if (r === 'nam_song_huong') {
      fs.writeSync(fn, `${line}\n`);
      counts.nam += 1;
    } else {
      fs.writeSync(fu, `${line}\n`);
      counts.unknown += 1;
    }
  }
  fs.closeSync(fb);
  fs.closeSync(fn);
  fs.closeSync(fu);
  fs.writeFileSync(path.join(outDir, 'split-report.json'), `${JSON.stringify(counts, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(counts)}\n`);
}

main();
