#!/usr/bin/env node
/**
 * Unit: đoạn thẳng nằm ngang → 4 móc đối xứng gương qua tim (y đối dấu).
 *   node scripts/bridges/test-flare-geometry.mjs
 */
import { horizontalBridgeFlares, flareHookLocal } from './flare-math.mjs';

const TOL = 1e-9;
const d = 9;
const L = 0.8 * d;
const f = horizontalBridgeFlares({ len: 100, d, L });

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
}

// Đầu x=0: t=(−1,0); trái n=(0,1) → hook = (0,d) + L/√2·(−1,1)
assert(Math.abs(f.startLeft.e - (-L / Math.SQRT2)) < TOL, `startLeft.e ${f.startLeft.e}`);
assert(Math.abs(f.startLeft.n - (d + L / Math.SQRT2)) < TOL, `startLeft.n ${f.startLeft.n}`);
// phải n=(0,−1) → hook = (0,−d) + L/√2·(−1,−1)
assert(Math.abs(f.startRight.e - (-L / Math.SQRT2)) < TOL, `startRight.e ${f.startRight.e}`);
assert(Math.abs(f.startRight.n - (-d - L / Math.SQRT2)) < TOL, `startRight.n ${f.startRight.n}`);
// y đối dấu (gương qua tim y=0)
assert(Math.abs(f.startLeft.n + f.startRight.n) < TOL, 'start y mirror');
assert(f.startLeft.n > 0 && f.startRight.n < 0, 'start open outward in y');

// Đầu x=len: t=(1,0)
assert(Math.abs(f.endLeft.e - (100 + L / Math.SQRT2)) < TOL, `endLeft.e ${f.endLeft.e}`);
assert(Math.abs(f.endLeft.n - (d + L / Math.SQRT2)) < TOL, `endLeft.n ${f.endLeft.n}`);
assert(Math.abs(f.endRight.e - (100 + L / Math.SQRT2)) < TOL, `endRight.e ${f.endRight.e}`);
assert(Math.abs(f.endRight.n - (-d - L / Math.SQRT2)) < TOL, `endRight.n ${f.endRight.n}`);
assert(Math.abs(f.endLeft.n + f.endRight.n) < TOL, 'end y mirror');
assert(f.endLeft.n > 0 && f.endRight.n < 0, 'end open outward in y');

// n_phải = −n_trái → đối xứng
const chk = flareHookLocal({ e: 0, n: 0 }, { e: 1, n: 0 }, { e: 0, n: 1 }, L);
const chkR = flareHookLocal({ e: 0, n: 0 }, { e: 1, n: 0 }, { e: 0, n: -1 }, L);
assert(Math.abs(chk.e - chkR.e) < TOL && Math.abs(chk.n + chkR.n) < TOL, 'n and -n mirror');

console.log(JSON.stringify({
  ok: true,
  d,
  L,
  startLeft: f.startLeft,
  startRight: f.startRight,
  endLeft: f.endLeft,
  endRight: f.endRight
}));
