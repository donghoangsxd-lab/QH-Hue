#!/usr/bin/env node
/**
 * Kiểm tra mã loai_dat chưa map: chạy từng lô qua ĐÚNG hàm Leaflet đang dùng
 * (public/js/tt16Symbols.js: landPatternKeyForScheme → landPatternKey; landRule/landColor cho màu nhóm)
 * và chỉ giữ mã mà app CŨNG không nhận ra. Không đoán mã TT16.
 *
 *   node scripts/maplibre-data/audit-unmapped.mjs --in <thư mục có qhc_10000.ndjson…> --out unmapped-after-app-resolver.csv
 *
 * Ghi chú: normalize.mjs đã gọi cùng hàm (lib/loai-dat.mjs → landPatternKey(layer, name)), nên đây là bước đối chiếu
 * độc lập. Nếu app nhận ra mã nào, mã đó sẽ in ra stderr (resolvedByApp) để thêm vào lib/loai-dat.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {
  landPatternKeyForScheme, landRule, landColor, landLabel
} from '../../public/js/tt16Symbols.js';
import { parseArgs } from './lib/paths.mjs';
import { discoverPlans } from './lib/sources.mjs';
import { readPmtilesAttrs } from './lib/read-pmtiles.mjs';

const FALLBACK_HEX = '#94a3b8'; // landPolylineStyle: landColor(layer) || '#94a3b8'

const args = parseArgs();
const inDir = path.resolve(String(args.in || '.cache/maplibre-data/normalized'));
const outFile = path.resolve(String(args.out || 'unmapped-after-app-resolver.csv'));

const codes = new Map();
const resolved = new Map();
const pending = []; // lô app không nhận ra: tra màu hex `c` trong PMTiles của chính đồ án (Leaflet dùng khi không có khóa TT16)
for (const cap of ['qhc_10000', 'qhpk_2000', 'qhct_500']) {
  const file = path.join(inDir, `${cap}.ndjson`);
  if (!fs.existsSync(file)) continue;
  const rl = readline.createInterface({ input: fs.createReadStream(file) });
  for await (const line of rl) {
    const f = JSON.parse(line);
    const p = f.properties || {};
    if (p.loai_dat_known !== false) continue;
    // Đúng lời gọi của qhpkTileLayer.styleOf / mapEngine: (slug, layer, name)
    const key = landPatternKeyForScheme(p.ma_do_an, p.layer_goc || '', p.ten_lo || '');
    const bucket = key ? resolved : codes;
    const row = bucket.get(p.loai_dat) || { n: 0, names: new Map(), slugs: new Map(), layers: new Set(), tones: new Set(), keys: new Set() };
    row.n += 1;
    row.names.set(p.ten_lo || '', (row.names.get(p.ten_lo || '') || 0) + 1);
    row.slugs.set(p.ma_do_an, (row.slugs.get(p.ma_do_an) || 0) + 1);
    row.layers.add(p.layer_goc || '');
    if (p.mau_goc) row.tones.add(p.mau_goc);
    if (key) row.keys.add(key);
    bucket.set(p.loai_dat, row);
    if (!key && !p.mau_goc) pending.push({ id: p.id, slug: p.ma_do_an, code: p.loai_dat });
  }
}

const plans = new Map(discoverPlans().plans.map((p) => [p.slug, p]));
const toneBySlug = new Map();
for (const slug of new Set(pending.map((x) => x.slug))) {
  const plan = plans.get(slug);
  if (!plan || !plan.pmtiles) continue;
  const dec = await readPmtilesAttrs(plan.pmtiles.path, { layerName: 'lots' });
  toneBySlug.set(slug, new Map(dec.features.filter((r) => r.tone).map((r) => [`${slug}_${r.rawId}`, r.tone])));
}
for (const x of pending) {
  const t = toneBySlug.get(x.slug)?.get(x.id);
  if (t && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(t)) codes.get(x.code).tones.add(t);
}

const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
const out = [['Mã/tên gốc', 'Tên mẫu', 'Số lô', 'Số đồ án', 'Đồ án tiêu biểu', 'Leaflet đang hiển thị']];
for (const [code, row] of [...codes].sort((a, b) => b[1].n - a[1].n)) {
  const names = [...row.names].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n]) => n.length > 90 ? `${n.slice(0, 87)}...` : n).filter(Boolean).join(' | ');
  const top = [...row.slugs].sort((a, b) => b[1] - a[1])[0];
  const layer = [...row.layers][0] || '';
  const rule = landRule(layer);
  const tone = [...row.tones][0];
  const shown = tone
    ? `Màu gốc của tile ${tone} (không có ký hiệu TT16)`
    : rule
      ? `Nhóm «${landLabel(layer)}» màu ${landColor(layer)} (không hoa văn)`
      : `«Đất khác» xám ${FALLBACK_HEX} (landPolylineStyle mặc định, không hoa văn)`;
  out.push([code, names, row.n, row.slugs.size, `${top[0]} (${top[1]})`, shown]);
}
fs.writeFileSync(outFile, `\ufeff${out.map((r) => r.map(q).join(',')).join('\n')}\n`);
const sum = (m) => [...m.values()].reduce((s, r) => s + r.n, 0);
process.stdout.write(`${JSON.stringify({
  remainingCodes: codes.size, remainingFeatures: sum(codes),
  resolvedByApp: { codes: resolved.size, features: sum(resolved), detail: [...resolved].map(([c, r]) => ({ code: c, n: r.n, keys: [...r.keys] })) },
  out: outFile
}, null, 2)}\n`);
