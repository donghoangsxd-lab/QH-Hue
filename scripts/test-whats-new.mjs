import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pickWhatsNew, hasUnread } from '../public/js/whatsNewCore.js';

const doc = JSON.parse(fs.readFileSync(new URL('../public/data/whats-new.json', import.meta.url), 'utf8'));
const items = doc.items;
assert.ok(items.length >= 6 && items.length <= 10, 'khoảng 6–10 nhóm');
const ids = new Set();
for (const it of items) {
  assert.equal(typeof it.id, 'string');
  assert.ok(!ids.has(it.id), it.id);
  ids.add(it.id);
  assert.equal(typeof it.title, 'string');
  assert.ok(it.title.length > 0 && it.title.length <= 48, it.title);
  assert.equal(typeof it.text, 'string');
  assert.ok(!it.text.includes('\n'), it.id);
  assert.ok(it.text.endsWith('.'), it.id);
  assert.equal(it.text.split(/[.!?](?:\s|$)/).filter(Boolean).length, 1, it.id);
  assert.ok(Number.isFinite(Date.parse(it.updated)), it.updated);
  assert.equal(typeof it.priority, 'number');
}
assert.ok(ids.has('propose-compact'));
assert.ok(ids.has('qhc10-pmtiles'));
assert.ok(ids.has('qhpk-overlap'));
assert.ok(ids.has('toolbar-merge'));

const missed = pickWhatsNew(items, Date.parse('2020-01-01T00:00:00Z'));
assert.equal(missed.mode, 'new');
assert.equal(missed.shown.length, 5);
assert.equal(missed.more, items.length - 5);
assert.deepEqual(missed.shown.map((it) => it.priority), [1, 2, 3, 4, 5]);

// Mốc «đã xem hết»: sau updated mới nhất trong dữ liệu (không gắn ngày cứng).
const newestMs = Math.max(...items.map((it) => Date.parse(it.updated)));
const seenAfterNewest = newestMs + 60_000;
const seenAll = pickWhatsNew(items, seenAfterNewest);
assert.equal(seenAll.mode, 'recent');
assert.equal(seenAll.more, 0);
assert.equal(seenAll.shown.length, 5);
assert.ok(seenAll.shown.some((it) => it.id === 'qhc10-pmtiles'));

const mid = pickWhatsNew(items, Date.parse('2026-12-03T00:00:00+07:00'));
assert.equal(mid.mode, 'new');
assert.deepEqual(mid.shown.map((it) => it.id), ['toolbar-merge', 'qhc10-pmtiles', 'plan-land-label', 'plan-dashboard-age', 'quick-search-lot-cite']);
assert.ok(ids.has('outline-outer'));
assert.ok(ids.has('qhpk-traffic-clip'));
assert.ok(ids.has('plan-dashboard-age'));
assert.ok(ids.has('plan-land-label'));
assert.ok(ids.has('qhpk-lots'));
assert.equal(mid.more, items.length - 5);

assert.equal(hasUnread(items, seenAfterNewest), false);
assert.equal(hasUnread(items, null), false);
assert.equal(hasUnread(items, Date.parse('2026-12-04T00:00:00+07:00')), true);
assert.equal(pickWhatsNew([{ id: 'a' }], 0).shown.length, 0);

const src = fs.readFileSync(new URL('../public/js/whatsNew.js', import.meta.url), 'utf8');
const init = src.slice(src.indexOf('export function initWhatsNew'));
assert.ok(init.includes("addEventListener('click'"));
assert.doesNotMatch(init.split("addEventListener")[0], /setOpen\(true\)|openPanel\(/);
assert.match(src, /qhhue_whats_new_seen/);
assert.match(src, /data\/whats-new\.json/);
assert.match(src, /dataAssetVersion/);
assert.doesNotMatch(src, /searchParams\.set\('v', SHELL_V\)/);

console.log('test-whats-new: ok');
