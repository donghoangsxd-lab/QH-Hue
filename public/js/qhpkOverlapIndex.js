// Vùng chồng QHPK đã tính sẵn (public/data/qhpk-overlaps.json). Không giao ranh lúc rê chuột.
import { dataAssetVersion } from './dataManifest.js';
import { overlapHides, pointInGeom } from './qhpkOverlap.js';

let pairs = [];
let ready = null;
let revealSlug = '';
let hoverSlug = '';
let pinSlug = '';
const listeners = new Set();
const loserSlugs = new Set();
const involved = new Set();
const nameToSlug = new Map();

function slugOf(project) {
  if (!project) return '';
  const direct = String(project.slug || '');
  if (direct) return direct;
  return nameToSlug.get(String(project.name || '')) || '';
}

function recompute() {
  const slug = coarsePointer() ? pinSlug : hoverSlug;
  const next = slug && loserSlugs.has(slug) ? slug : '';
  if (next === revealSlug) return false;
  revealSlug = next;
  listeners.forEach((fn) => {
    try { fn(next); } catch { /* một listener lỗi không chặn các listener khác */ }
  });
  return true;
}

export function coarsePointer() {
  return typeof matchMedia === 'function'
    && matchMedia('(hover: none), (pointer: coarse)').matches;
}

export function loadQhpkOverlaps() {
  if (ready) return ready;
  if (typeof fetch !== 'function' || typeof document === 'undefined') {
    ready = Promise.resolve(pairs);
    return ready;
  }
  const url = new URL('data/qhpk-overlaps.json', document.baseURI);
  url.searchParams.set('v', dataAssetVersion(url.pathname));
  ready = fetch(url.href).then(async (res) => {
    if (!res.ok) throw new Error(String(res.status));
    const doc = await res.json();
    pairs = Array.isArray(doc.pairs) ? doc.pairs : [];
    loserSlugs.clear();
    involved.clear();
    nameToSlug.clear();
    pairs.forEach((p) => {
      const loser = p && p.loser;
      const winner = p && p.winner;
      if (loser && loser.slug) {
        loserSlugs.add(loser.slug);
        involved.add(loser.slug);
        if (loser.name) nameToSlug.set(loser.name, loser.slug);
      }
      if (winner && winner.slug) {
        involved.add(winner.slug);
        if (winner.name) nameToSlug.set(winner.name, winner.slug);
      }
    });
    recompute();
    return pairs;
  }).catch((err) => {
    console.warn('Không đọc được vùng chồng QHPK:', err);
    pairs = [];
    return pairs;
  });
  return ready;
}

export function overlapSchemeSlugs() {
  return involved;
}

export function overlapReveal() {
  return revealSlug;
}

export function onOverlapReveal(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Rê trong ranh (máy có hover). Slug rỗng = rời ranh. */
export function setOverlapHover(project) {
  const slug = slugOf(project);
  if (slug === hoverSlug) return false;
  hoverSlug = slug;
  if (coarsePointer()) return false;
  return recompute();
}

/** Chạm ranh trên máy không hover: bấm lại cùng đồ án thì bỏ. */
export function toggleOverlapPin(project) {
  const slug = slugOf(project);
  pinSlug = pinSlug && pinSlug === slug ? '' : slug;
  return recompute();
}

export function clearOverlapPin() {
  if (!pinSlug) return false;
  pinSlug = '';
  return recompute();
}

export function holesFor(slug) {
  const id = String(slug || '');
  if (!id || !pairs.length) return [];
  const out = [];
  for (let i = 0; i < pairs.length; i += 1) {
    const p = pairs[i];
    const loser = p.loser && p.loser.slug;
    const winner = p.winner && p.winner.slug;
    if (!p.geom || !overlapHides(loser, winner, id, revealSlug)) continue;
    out.push(p);
  }
  return out;
}

export function hiddenAt(slug, lng, lat) {
  const holes = holesFor(slug);
  for (let i = 0; i < holes.length; i += 1) {
    const b = holes[i].bbox;
    if (b && (lng < b[0] || lng > b[2] || lat < b[1] || lat > b[3])) continue;
    if (pointInGeom(lng, lat, holes[i].geom)) return true;
  }
  return false;
}

export function revealRows() {
  if (!revealSlug) return [];
  const out = [];
  for (let i = 0; i < pairs.length; i += 1) {
    const p = pairs[i];
    if (!p.loser || p.loser.slug !== revealSlug || !p.geom) continue;
    out.push({ geom: p.geom, m2: p.areaM2, tip: p.tip || '', bbox: p.bbox });
  }
  return out;
}

/**
 * Tooltip chồng lấn QHPK chỉ khi đang ngữ cảnh QHPK (cấp/panel QHPK + lớp đang hiện).
 * ctx.levelKey / scope: 'QHPK' | 'QHC' | …; ctx.levelId: 'qhpk' | 'qhc10' | …;
 * ctx.qhpkLayerOn: false thì tắt dù đang cấp QHPK.
 */
export function qhpkOverlapTipAllowed(ctx = {}) {
  const key = String(ctx.levelKey || ctx.scope || '').toUpperCase();
  const id = String(ctx.levelId || '').toLowerCase();
  const isQhpk = key === 'QHPK' || id === 'qhpk';
  if (!isQhpk) return false;
  if (ctx.qhpkLayerOn === false) return false;
  return true;
}

/**
 * Tooltip vùng chồng: chỉ khi điểm nằm trong geom giao đã cache (qhpk-overlaps.json).
 * Không fallback «gần nhất» — ngoài phần giao thì để tooltip đồ án/lô bình thường.
 * opts / ctx thứ 3: truyền vào qhpkOverlapTipAllowed; thiếu thì chỉ kiểm tra geom (test Node).
 */
export function revealTip(lng, lat, ctx) {
  if (ctx != null && !qhpkOverlapTipAllowed(ctx)) return '';
  if (!pairs.length || !Number.isFinite(lng) || !Number.isFinite(lat)) return '';
  for (let i = 0; i < pairs.length; i += 1) {
    const p = pairs[i];
    if (!p || !p.geom) continue;
    const b = p.bbox;
    if (b && (lng < b[0] || lng > b[2] || lat < b[1] || lat > b[3])) continue;
    if (pointInGeom(lng, lat, p.geom)) return p.tip || '';
  }
  return '';
}

/** Nạp pairs đã cache — dùng trong test Node (không fetch). */
export function installOverlapPairs(list) {
  pairs = Array.isArray(list) ? list : [];
  loserSlugs.clear();
  involved.clear();
  nameToSlug.clear();
  pairs.forEach((p) => {
    const loser = p && p.loser;
    const winner = p && p.winner;
    if (loser && loser.slug) {
      loserSlugs.add(loser.slug);
      involved.add(loser.slug);
      if (loser.name) nameToSlug.set(loser.name, loser.slug);
    }
    if (winner && winner.slug) {
      involved.add(winner.slug);
      if (winner.name) nameToSlug.set(winner.name, winner.slug);
    }
  });
  ready = Promise.resolve(pairs);
  revealSlug = '';
  hoverSlug = '';
  pinSlug = '';
  return pairs;
}
