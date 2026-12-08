/**
 * Kiểm thử lưới stitch, seam/overlap, force A1/A0.
 * Chạy: node scripts/print-gl/test-tiling.mjs
 */

import { computeLayoutJob } from '../../public/js/maplibre/print/layout.js';
import {
  safeMaxEdgePx,
  needsStitch,
  splitAxis,
  buildTileGrid,
  planTiles,
  tileBbox
} from '../../public/js/maplibre/print/tiling.js';
import { PIXEL_RATIO, TILE_OVERLAP_CSS_PX } from '../../public/js/maplibre/print/constants.js';

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error('FAIL:', msg);
  } else {
    console.log('ok:', msg);
  }
}

const limits8k = { maxTextureSize: 8192, maxRenderbufferSize: 8192, maxCanvasSize: 8192 };
const edge = safeMaxEdgePx(limits8k);
assert(edge === Math.floor(8192 * 0.95), `safeMaxEdge=${edge}`);

// splitAxis
const one = splitAxis(1000, 2000, 64);
assert(one.length === 1 && one[0].coreStart === 0, 'một đoạn khi vừa');
const many = splitAxis(5000, 2000, 64);
assert(many.length >= 3, `nhiều đoạn (${many.length})`);
assert(many[0].start === 0, 'ô đầu start=0');
assert(many[many.length - 1].end === 5000, 'ô cuối chạm total');
for (let i = 1; i < many.length; i++) {
  assert(many[i].start < many[i - 1].end, `overlap trục ô ${i}`);
  assert(many[i].coreStart === many[i].start + 64 || many[i].start + 64 >= many[i].end, `core bỏ overlap ô ${i}`);
}

// A3 → single
const a3 = computeLayoutJob({ paperId: 'a3', scale: 2000, center: [107.59, 16.46] });
assert(!needsStitch('a3', a3.pixels, edge) || a3.pixels.deviceW <= edge, 'A3 không force stitch nếu vừa');
const planA3 = planTiles({ paperId: 'a3', pixels: a3.pixels, glLimits: limits8k });
assert(planA3.mode === 'single', `A3 mode single (got ${planA3.mode})`);
assert(planA3.grid.tileCount === 1, 'A3 1 ô');

// A4 single
const a4 = computeLayoutJob({ paperId: 'a4', scale: 1000, center: [107.59, 16.46] });
const planA4 = planTiles({ paperId: 'a4', pixels: a4.pixels, glLimits: limits8k });
assert(planA4.mode === 'single', 'A4 single');

// A0 force stitch
const a0 = computeLayoutJob({ paperId: 'a0', scale: 2000, center: [107.59, 16.46] });
assert(needsStitch('a0', a0.pixels, edge), 'A0 force stitch');
const planA0 = planTiles({ paperId: 'a0', pixels: a0.pixels, glLimits: limits8k });
assert(planA0.mode === 'stitch', `A0 mode stitch (got ${planA0.mode})`);
assert(planA0.reason === 'force-paper-a1-a0', `A0 reason ${planA0.reason}`);
assert(planA0.grid.tileCount >= 2, `A0 ≥2 ô (got ${planA0.grid.tileCount})`);
assert(planA0.grid.overlapCss.x === TILE_OVERLAP_CSS_PX || planA0.grid.overlapCss.x > 0, 'có overlap');

// Label guard: chỉ (0,0) full
const full = planA0.grid.tiles.filter((t) => t.labelMode === 'full');
assert(full.length === 1 && full[0].col === 0 && full[0].row === 0, 'chỉ ô 0,0 full labels');
assert(planA0.grid.tiles.some((t) => t.labelMode === 'seamGuard'), 'ô khác seamGuard');

// Mỗi ô device ≤ maxEdge
for (const t of planA0.grid.tiles) {
  assert(t.device.w <= edge + 1, `ô (${t.col},${t.row}) w ${t.device.w} ≤ ${edge}`);
  assert(t.device.h <= edge + 1, `ô (${t.col},${t.row}) h ${t.device.h} ≤ ${edge}`);
}

// Core disjoint + phủ đủ frame (diện tích)
const coreArea = planA0.grid.tiles.reduce((s, t) => s + t.core.w * t.core.h, 0);
const frameArea = a0.pixels.cssW * a0.pixels.cssH;
assert(coreArea === frameArea, `core tiles cover frame area (${coreArea} vs ${frameArea})`);
// Không chồng core: kiểm tra cặp ô cùng hàng/cột
for (let i = 0; i < planA0.grid.tiles.length; i++) {
  for (let j = i + 1; j < planA0.grid.tiles.length; j++) {
    const a = planA0.grid.tiles[i].core;
    const b = planA0.grid.tiles[j].core;
    const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
    const oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    assert(ox * oy === 0, `core (${planA0.grid.tiles[i].col},${planA0.grid.tiles[i].row}) ∩ (${planA0.grid.tiles[j].col},${planA0.grid.tiles[j].row}) rỗng`);
  }
}

// tileBbox
const tb = tileBbox(a0.bbox, a0.pixels, planA0.grid.tiles[0].css);
assert(tb.west >= a0.bbox.west - 1e-9 && tb.east <= a0.bbox.east + 1e-9, 'tile bbox trong frame');

// A1: được phép stitch; nếu vẫn vừa maxEdge thì single (migration: stitch khi vượt trần)
const a1 = computeLayoutJob({ paperId: 'a1', scale: 2000, center: [107.59, 16.46] });
assert(needsStitch('a1', a1.pixels, edge), 'A1 trong nhóm force-stitch (khi vượt limit)');
const planA1 = planTiles({ paperId: 'a1', pixels: a1.pixels, glLimits: limits8k });
assert(
  planA1.reason === 'force-paper-a1-a0' || planA1.mode === 'stitch',
  `A1 plan reason/mode (${planA1.mode}/${planA1.reason})`
);
// Ép limit nhỏ → A1 phải stitch nhiều ô
const planA1tiny = planTiles({
  paperId: 'a1',
  pixels: a1.pixels,
  glLimits: { maxTextureSize: 4096, maxRenderbufferSize: 4096, maxCanvasSize: 4096 }
});
assert(planA1tiny.mode === 'stitch' && planA1tiny.grid.tileCount >= 2, 'A1 stitch khi limit 4k');

// A2 conditional: với edge rất nhỏ → stitch
const tiny = { maxTextureSize: 2048, maxRenderbufferSize: 2048, maxCanvasSize: 2048 };
const a2 = computeLayoutJob({ paperId: 'a2', scale: 2000, center: [107.59, 16.46] });
const planA2tiny = planTiles({ paperId: 'a2', pixels: a2.pixels, glLimits: tiny });
assert(planA2tiny.mode === 'stitch' || a2.pixels.deviceW <= safeMaxEdgePx(tiny), 'A2 stitch khi limit nhỏ');

// buildTileGrid single when max lớn
const g1 = buildTileGrid(a3.pixels, 20000, 0);
assert(g1.single && g1.tileCount === 1, 'grid single khi max lớn');

console.log('\n--- A0 grid summary ---');
console.log(JSON.stringify({
  paper: 'a0',
  css: { w: a0.pixels.cssW, h: a0.pixels.cssH },
  device: { w: a0.pixels.deviceW, h: a0.pixels.deviceH },
  pixelRatio: PIXEL_RATIO,
  cols: planA0.grid.cols,
  rows: planA0.grid.rows,
  tileCount: planA0.grid.tileCount,
  overlapCss: planA0.grid.overlapCss,
  maxEdge: planA0.maxEdge,
  tiles: planA0.grid.tiles.map((t) => ({
    col: t.col,
    row: t.row,
    css: t.css,
    device: t.device,
    labelMode: t.labelMode
  }))
}, null, 2));

if (failed) {
  console.error(`\n${failed} assertion(s) failed`);
  process.exit(1);
}
console.log('\ntest-tiling: all passed');
