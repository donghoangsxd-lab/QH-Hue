import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const core = require('../services/usageStatsCore.js');
const store = require('../services/usageStatsStore.js');

assert.equal(core.foldKeyword('  Huế  '), 'hue');
assert.equal(core.keywordOf('a'), null);
assert.equal(core.keywordOf('mail@hue.vn'), null);
assert.equal(core.keywordOf('https://hue.vn'), null);
assert.equal(core.keywordOf('  Phường Thuận Hóa ').key, 'phuong thuan hoa');

const bad = core.normalizeDelta({
  opens: 9,
  features: { measure: 3, hack: 4, lot: 0 },
  keywords: ['ok', 'x', 'Hue', 'a'.repeat(50)]
});
assert.equal(bad.opens, 0);
assert.deepEqual(bad.features, { measure: 3 });
assert.deepEqual(bad.keywords.map((k) => k.key), ['ok', 'hue']);

let stats = core.emptyStats();
stats = core.applyDelta(stats, core.normalizeDelta({ opens: 1, features: { measure: 2, lot: 1 }, keywords: ['Huế'] }), '2026-12-26T03:00:00Z');
stats = core.applyDelta(stats, core.normalizeDelta({ opens: 1, features: { lot: 4 }, keywords: ['hue', 'sông'] }), '2026-12-26T04:00:00Z');
assert.equal(stats.opens, 2);
assert.equal(stats.days['2026-12-26'], 2);
assert.equal(stats.features.lot, 5);
assert.equal(stats.keywords.hue.n, 2);

const sum = core.summarize(stats, '2026-12-26T05:00:00Z');
assert.equal(sum.today, 2);
assert.equal(sum.month, 2);
assert.equal(sum.features[0].id, 'lot');
assert.equal(sum.keywords[0].label, 'Huế');
assert.ok(sum.features.length <= 10);
assert.ok(sum.keywords.length <= 10);

const secret = '{"private_key":"test-key"}';
const sealed = store.seal(stats, secret);
assert.equal(sealed.enc, 'A256GCM');
assert.equal(JSON.stringify(sealed).includes('Huế'), false);
assert.deepEqual(store.open(sealed, secret).keywords.hue.n, 2);
assert.throws(() => store.open(sealed, 'other-key'));

const worker = fs.readFileSync(new URL('../worker/index.js', import.meta.url), 'utf8');
assert.match(worker, /usage-stats/);
const gee = fs.readFileSync(new URL('../api/gee.js', import.meta.url), 'utf8');
assert.match(gee, /action === 'recordUsage'/);
assert.match(gee, /action === 'getUsageStats'/);
assert.match(gee, /requireAdmin\(req\)/);

const { unitsFromApproved } = await import('../public/js/usageUnits.js');
assert.deepEqual(unitsFromApproved([
  { senderUnit: '  Phòng QHKT ' },
  { senderUnit: 'phong qhkt' },
  { senderUnit: 'UBND phường Thuận Hóa' },
  { senderUnit: '' }
]).map((row) => [row.label, row.n]), [
  ['Phòng QHKT', 2],
  ['UBND phường Thuận Hóa', 1]
]);
console.log('usage stats ok');
