// CI: cắt mặt nước QHPK/Rú Chá theo ranh (dung sai 5 m).
// - Unit clipSddParcelsBy + isWaterLand
// - Báo cáo docs/qhpk-mat-nuoc-clip.json: không còn polygon mặt nước vượt mask > 1,5%
// - Số lô / diện tích trong ranh của lô không-mặt-nước trước = sau
// - Rú Chá: trồng ngập mặn → 1-CV chỉ theo scheme; mapping chung vẫn CX-HC
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as turf from '@turf/turf';

globalThis.turf = turf;
const { clipSddParcelsBy, schemeBoundaryOf, SCHEME_EDGE_M } = await import('../public/js/schemeLotClip.js');
const {
  isWaterLand,
  landPatternKey,
  landPatternKeyForScheme,
  isRuChaMangrovePlanting,
  RU_CHA_SLUG,
  TT16_STYLES
} = await import('../public/js/tt16Symbols.js');

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPORT = path.join(repo, 'docs/qhpk-mat-nuoc-clip.json');
const EDGE = SCHEME_EDGE_M;
const MAX_OUT_PCT = 1.5;
const HL = 'qhpk-khu-do-thi-phia-bac-phuong-huong-long-phuong-an-hoa-phu-e3db3e41';

function ring(x0, y0, x1, y1) {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// —— Unit: isWaterLand ——
assert.equal(isWaterLand('', 'Đất mặt nước', ''), true);
assert.equal(isWaterLand('', 'Sông suối', ''), true);
assert.equal(isWaterLand('', 'Hồ, ao, đầm', ''), true);
assert.equal(isWaterLand('HO', '', ''), true);
assert.equal(isWaterLand('SS', '', ''), true);
assert.equal(isWaterLand('', 'Đất giao thông', ''), false);
assert.equal(isWaterLand('', 'Rừng ngập mặn', ''), false);

// —— Unit: clipSddParcelsBy chỉ cắt lô nước, giữ lô trong ranh ——
{
  const m = 1 / 111320;
  const boundary = { type: 'Polygon', coordinates: [ring(107.58, 16.46, 107.59, 16.47)] };
  const insideHouse = {
    id: 'O-1', layer: 'Đất ở', name: 'O-1',
    geometry: { type: 'Polygon', coordinates: [ring(107.582, 16.462, 107.583, 16.463)] }
  };
  const waterOverflow = {
    id: 'MN-1', layer: 'Đất mặt nước', name: 'MN-1',
    geometry: {
      type: 'Polygon',
      coordinates: [ring(107.585, 16.465, 107.59 + 80 * m, 16.466)]
    }
  };
  const waterFar = {
    id: 'MN-2', layer: 'Sông suối', name: 'MN-2',
    geometry: { type: 'Polygon', coordinates: [ring(107.60, 16.465, 107.601, 16.466)] }
  };
  const doc = { parcels: [insideHouse, waterOverflow, waterFar] };
  const hit = clipSddParcelsBy(doc, boundary, (p) => isWaterLand('', p.layer || '', p.name || ''));
  assert.equal(hit.counts.cat >= 1, true, 'cắt lô nước tràn');
  assert.equal(hit.counts.bo >= 1, true, 'bỏ lô nước ngoài hẳn');
  const house = hit.doc.parcels.find((p) => p.id === 'O-1');
  assert.ok(house, 'không được xóa lô ở trong ranh');
  assert.deepEqual(house.geometry, insideHouse.geometry);
  assert.ok(!hit.doc.parcels.some((p) => p.id === 'MN-2'));
  const mn = hit.doc.parcels.find((p) => p.id === 'MN-1' || (p.layer || '').includes('mặt nước') || (p.layer || '').includes('Mặt nước'));
  assert.ok(mn, 'giữ phần nước trong ranh');
  const mid = turf.centroid(turf.feature(mn.geometry));
  assert.ok(turf.booleanPointInPolygon(mid, turf.feature(boundary)));
}

// —— Rú Chá: chỉ scheme đó đổi CX-HC trồng ngập mặn → 1-CV ——
assert.equal(landPatternKey('Đất trồng thuần cây giá(cây chá)'), 'CX-HC');
assert.equal(landPatternKey('Đất trồng thuần cây ngập mặn khác', 'CXNM-01'), 'CX-HC');
assert.equal(TT16_STYLES['CX-HC'].color, '#009900');
assert.equal(isRuChaMangrovePlanting('Đất trồng thuần cây giá(cây chá)', 'CXHC-19'), true);
assert.equal(landPatternKeyForScheme(RU_CHA_SLUG, 'Đất trồng thuần cây giá(cây chá)', 'CXHC-19'), '1-CV');
assert.equal(landPatternKeyForScheme('qhpk-vy-da-1b5f0ef9', 'Đất trồng thuần cây giá(cây chá)', 'CXHC-19'), 'CX-HC');
assert.equal(TT16_STYLES['1-CV'].color, '#66cc00');
assert.equal(TT16_STYLES['1-CV'].pattern, 'CayxanhCC');
assert.equal(landPatternKeyForScheme(RU_CHA_SLUG, 'Rừng ngập mặn', ''), 'RPH');
assert.equal(landPatternKeyForScheme(RU_CHA_SLUG, 'Đất mặt nước trong rừng ngập mặn', ''), 'HO');

// —— Báo cáo cắt ——
assert.ok(fs.existsSync(REPORT), 'thiếu docs/qhpk-mat-nuoc-clip.json — chạy scripts/clip-qhpk-all-water.mjs');
const report = readJson(REPORT);
assert.ok(Array.isArray(report.rows) && report.rows.length >= 20, 'báo cáo cắt quá ít đồ án');
assert.equal(report.edgeM, EDGE);

for (const row of report.rows) {
  assert.ok(row.after.polyPct <= MAX_OUT_PCT, `${row.name} poly sau cắt ${row.after.polyPct}%`);
  assert.ok(row.after.overflowN === 0 || row.after.polyPct <= MAX_OUT_PCT,
    `${row.name} còn ${row.after.overflowN} polygon nước vượt ranh`);
  assert.ok(row.safety && row.safety.nonWaterOk !== false,
    `${row.name}: số lô không-mặt-nước bị đổi (chỉ được cắt phần nước ngoài ranh)`);
  if (row.waterBefore > 0 && row.before.outHa > 0.01) {
    assert.ok(row.safety.waterInsideOk !== false, `${row.name}: diện tích nước trong mask lệch quá fringe 5 m`);
    // Sau cắt: diện tích trong mask không tăng (chỉ bỏ phần ngoài / fringe).
    assert.ok(row.after.waterInsideHa <= row.before.waterInsideHa + 0.05,
      `${row.name}: diện tích nước trong mask tăng sau cắt`);
  }
}

const ru = report.rows.find((r) => r.slug === RU_CHA_SLUG);
assert.ok(ru, 'thiếu Rú Chá trong báo cáo');
assert.ok(ru.mangroveToPark >= 1 || ru.cutHa > 0, 'Rú Chá phải cắt nước hoặc đổi màu trồng ngập mặn');

const hl = report.huongLong || report.rows.find((r) => r.slug === HL);
if (hl) {
  const before = hl.nonWaterLotsBefore ?? hl.before?.nonWaterLots;
  const after = hl.nonWaterLotsAfter ?? hl.after?.nonWaterLots;
  if (before != null && after != null) {
    assert.equal(after, before, 'Hương Long: mất lô không-mặt-nước trong ranh');
  }
}

console.log('test-qhpk-mat-nuoc-clip: ok');
