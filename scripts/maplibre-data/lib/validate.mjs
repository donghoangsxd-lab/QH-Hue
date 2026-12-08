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
      unknownCodes.set(code, (unknownCodes.get(code) || 0) + 1);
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
    unknownCodes: [...unknownCodes.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 40)
      .map(([code, n]) => ({ code, n })),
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
    codeMap.set(row.code, (codeMap.get(row.code) || 0) + row.n);
  }
  out.unknownCodes = [...codeMap.entries()]
    .sort((x, y) => y[1] - x[1])
    .slice(0, 40)
    .map(([code, n]) => ({ code, n }));
  out.unknownCodeCount = codeMap.size;
  return out;
}
