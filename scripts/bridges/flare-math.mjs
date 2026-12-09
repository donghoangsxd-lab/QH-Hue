/**
 * Hình học loe cầu «] l [»: P_hook = P + L·(t + n)/√2
 * t = hướng ra ngoài cầu (đơn vị), n = pháp tuyến từ tim → nét (đơn vị).
 * Vector local: { e, n } mét (đông, bắc).
 */

export function unit(v) {
  const len = Math.hypot(v.e, v.n);
  if (!(len > 1e-12)) return { e: 0, n: 0 };
  return { e: v.e / len, n: v.n / len };
}

/** P_hook = P + L·(t + n)/√2 */
export function flareHookLocal(P, t, n, L) {
  const s = L / Math.SQRT2;
  return {
    e: P.e + s * (t.e + n.e),
    n: P.n + s * (t.n + n.n)
  };
}

/**
 * 4 móc của đoạn thẳng nằm ngang (tim y=0, trái y=+d, phải y=−d, x∈[0,len]).
 * Trả { startLeft, startRight, endLeft, endRight } trong local mét.
 */
export function horizontalBridgeFlares({ len = 100, d = 9, L = 7.2 } = {}) {
  const tStart = { e: -1, n: 0 }; // ra ngoài đầu x=0
  const tEnd = { e: 1, n: 0 }; // ra ngoài đầu x=len
  const nLeft = { e: 0, n: 1 };
  const nRight = { e: 0, n: -1 };
  return {
    startLeft: flareHookLocal({ e: 0, n: d }, tStart, nLeft, L),
    startRight: flareHookLocal({ e: 0, n: -d }, tStart, nRight, L),
    endLeft: flareHookLocal({ e: len, n: d }, tEnd, nLeft, L),
    endRight: flareHookLocal({ e: len, n: -d }, tEnd, nRight, L),
    d,
    L
  };
}
