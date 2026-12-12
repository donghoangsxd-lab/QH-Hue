#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lotSymbol, lotBannerLandUse, landUseWithSymbol } from '../public/js/lotPopup.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

for (const row of [
  ['Đất cơ quan, trụ sở 1-CQ-10 – QHPK TT Phong Điền – Phong Thu #386', '1-CQ-10'],
  ['Đất sản xuất công nghiệp, kho bãi 6-CN-3 – QHPK Quy hoạch phân khu Khu vực Phong Hòa #157', '6-CN-3'],
  ['Đất công cộng CXD.A-21 – QHPK Phong An (Định hướng thành lập phường) #42', 'CXD.A-21']
]) {
  assert.equal(lotSymbol(row[0], row[0]), row[1], row[0]);
  const m = { name: row[0], layer: 'DAT', lotCode: row[0] };
  const ch = landUseWithSymbol(lotBannerLandUse(m), lotSymbol(row[0], row[0]));
  assert.ok(!ch.includes(' – ') && !/#\d+/.test(ch) && !/\bQHPK\b/.test(ch), ch);
}

const tenLo = 'Đất an ninh – QHPK Phong An (Định hướng thành lập phường) #494';
assert.equal(lotSymbol(tenLo, tenLo), '494');

if (process.env.RUN_PMTILES_AUDIT === '1') {
  const p = path.join(root, 'docs/screenshots/lot-name-audit/audit-pmtiles.json');
  if (fs.existsSync(p)) {
    const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
    assert.equal(doc.lotsBadAfter, 0, `audit PMTiles: ${doc.lotsBadAfter} lô lỗi`);
  }
}

console.log('test-lot-name-audit: ok');