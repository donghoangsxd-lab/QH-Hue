import { REQUIRED_ATTRS, SOFT_ATTRS } from './schema.mjs';

export function validateFeatures(features) {
  const ids = new Map();
  const missingRequired = [];
  const missingSoft = [];
  const unknownCodes = new Map();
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
    if (p.bi_thay_the) biThayThe += 1;
  }

  const duplicates = [...ids.entries()].filter(([, n]) => n > 1).map(([id, n]) => ({ id, n }));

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
    // Không cắt ở 40: danh sách đầy đủ (bản cũ cắt top-40 mỗi lần gộp nên báo sai số mã chưa map)
    unknownCodes: [...unknownCodes.entries()]
      .sort((a, b) => b[1].n - a[1].n)
      .map(([code, row]) => ({ code, n: row.n, slugs: row.slugs })),
    biThayTheCount: biThayThe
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
    biThayTheCount: a.biThayTheCount + b.biThayTheCount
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
  return out;
}
