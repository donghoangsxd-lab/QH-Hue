import { REQUIRED_ATTRS, SOFT_ATTRS } from './schema.mjs';
import { QHC_FORBIDDEN_MUC04, isQhc10000Cap } from '../../../public/js/tt16Symbols.js';

export function validateFeatures(features) {
  const ids = new Map();
  const missingRequired = [];
  const missingSoft = [];
  const unknownCodes = new Map();
  const qhcMuc04Leak = new Map();
  const emptyId = [];
  let biThayThe = 0;

  for (const f of features) {
    const p = f.properties || {};
    const id = String(p.id || '');
    if (!id) emptyId.push(p.ma_do_an || '?');
    else {
      ids.set(id, (ids.get(id) || 0) + 1);
    }
    for (const key of REQUIRED_ATTRS) {
      if (p[key] === undefined || p[key] === null || p[key] === '') {
        missingRequired.push({ id, key });
      }
    }
    for (const key of SOFT_ATTRS) {
      if (p[key] === undefined || p[key] === null || p[key] === '') {
        missingSoft.push({ id, key });
      }
    }
    if (p.loai_dat_known === false) {
      const code = String(p.loai_dat || 'UNKNOWN');
      const row = unknownCodes.get(code) || { n: 0, slugs: {} };
      row.n += 1;
      const slug = String(p.ma_do_an || '?');
      row.slugs[slug] = (row.slugs[slug] || 0) + 1;
      unknownCodes.set(code, row);
    }
    // QHC 1/10.000: loai_dat không được còn mã Mục 04 (O-NO, NN…) — mọi đồ án (cũ và mới) cùng Mục 02.
    const capOrSlug = p.cap || p.ma_do_an || '';
    const code = String(p.loai_dat || '');
    if (isQhc10000Cap(capOrSlug) && QHC_FORBIDDEN_MUC04.has(code)) {
      const slug = String(p.ma_do_an || '?');
      const row = qhcMuc04Leak.get(code) || { n: 0, slugs: {} };
      row.n += 1;
      row.slugs[slug] = (row.slugs[slug] || 0) + 1;
      qhcMuc04Leak.set(code, row);
    }
    if (p.bi_thay_the) biThayThe += 1;
  }

  const duplicates = [...ids.entries()].filter(([, n]) => n > 1).map(([id, n]) => ({ id, n }));
  const qhcMuc04LeakList = [...qhcMuc04Leak.entries()]
    .sort((a, b) => b[1].n - a[1].n)
    .map(([code, row]) => ({ code, n: row.n, slugs: row.slugs }));

  return {
    featureCount: features.length,
    uniqueIds: ids.size,
    emptyIdCount: emptyId.length,
    duplicateIdCount: duplicates.length,
    duplicates: duplicates.slice(0, 50),
    missingRequiredCount: missingRequired.length,
    missingRequiredSample: missingRequired.slice(0, 30),
    missingSoftCount: missingSoft.length,
    missingSoftSample: missingSoft.slice(0, 20),
    unknownCodeCount: unknownCodes.size,
    unknownCodes: [...unknownCodes.entries()]
      .sort((a, b) => b[1].n - a[1].n)
      .map(([code, row]) => ({ code, n: row.n, slugs: row.slugs })),
    biThayTheCount: biThayThe,
    qhcMuc04LeakCount: qhcMuc04LeakList.reduce((n, r) => n + r.n, 0),
    qhcMuc04Leak: qhcMuc04LeakList
  };
}

export function mergeValidation(a, b) {
  const out = {
    featureCount: a.featureCount + b.featureCount,
    uniqueIds: a.uniqueIds + b.uniqueIds,
    emptyIdCount: a.emptyIdCount + b.emptyIdCount,
    duplicateIdCount: a.duplicateIdCount + b.duplicateIdCount,
    duplicates: [...(a.duplicates || []), ...(b.duplicates || [])].slice(0, 50),
    missingRequiredCount: a.missingRequiredCount + b.missingRequiredCount,
    missingRequiredSample: [...(a.missingRequiredSample || []), ...(b.missingRequiredSample || [])].slice(0, 30),
    missingSoftCount: (a.missingSoftCount || 0) + (b.missingSoftCount || 0),
    missingSoftSample: [...(a.missingSoftSample || []), ...(b.missingSoftSample || [])].slice(0, 20),
    unknownCodeCount: 0,
    unknownCodes: [],
    biThayTheCount: a.biThayTheCount + b.biThayTheCount,
    qhcMuc04LeakCount: 0,
    qhcMuc04Leak: []
  };
  const codeMap = new Map();
  for (const row of [...(a.unknownCodes || []), ...(b.unknownCodes || [])]) {
    const cur = codeMap.get(row.code) || { n: 0, slugs: {} };
    cur.n += row.n;
    for (const [slug, n] of Object.entries(row.slugs || {})) cur.slugs[slug] = (cur.slugs[slug] || 0) + n;
    codeMap.set(row.code, cur);
  }
  out.unknownCodes = [...codeMap.entries()]
    .sort((x, y) => y[1].n - x[1].n)
    .map(([code, row]) => ({ code, n: row.n, slugs: row.slugs }));
  out.unknownCodeCount = codeMap.size;

  const leakMap = new Map();
  for (const row of [...(a.qhcMuc04Leak || []), ...(b.qhcMuc04Leak || [])]) {
    const cur = leakMap.get(row.code) || { n: 0, slugs: {} };
    cur.n += row.n;
    for (const [slug, n] of Object.entries(row.slugs || {})) cur.slugs[slug] = (cur.slugs[slug] || 0) + n;
    leakMap.set(row.code, cur);
  }
  out.qhcMuc04Leak = [...leakMap.entries()]
    .sort((x, y) => y[1].n - x[1].n)
    .map(([code, row]) => ({ code, n: row.n, slugs: row.slugs }));
  out.qhcMuc04LeakCount = out.qhcMuc04Leak.reduce((n, r) => n + r.n, 0);
  return out;
}
