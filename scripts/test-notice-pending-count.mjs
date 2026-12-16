// Thông báo khởi động: thêm số file PDF hồ sơ đang chờ duyệt (từ proposal trong danh mục đồ án đã nạp).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { countPendingDecisionFiles } from '../public/js/catalogTableCore.js';
import { decisionNoticeText, DECISION_NOTICE_ASK } from '../public/js/decisionNotice.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const catalog = [
  { tenQH: 'A', proposal: { name: 'a.pdf', at: 1 } },
  { tenQH: 'B', proposal: { name: 'b.pdf', at: 2, docs: { 'quy-dinh': { at: 2 } } } },
  { tenQH: 'C', proposal: { name: 'c.pdf', at: 3, docs: { 'quy-dinh': { at: 3 }, 'thuyet-minh': { at: 3 } } } },
  { tenQH: 'D', proposal: null },
  { tenQH: 'E' },
  { tenQH: 'F', proposal: { name: 'f.pdf' } }, // thiếu at → không tính
  null
];
assert.equal(countPendingDecisionFiles(catalog), 6, '1 + 2 + 3 file');
assert.equal(countPendingDecisionFiles([]), 0, 'không có hồ sơ chờ → 0 thật');
assert.equal(countPendingDecisionFiles(null), null, 'chưa có danh mục → null');
assert.equal(countPendingDecisionFiles(undefined), null);

const base = { total: 608, qd: 8, ql: 1, tm: 0 };
const head = 'Hiện nay dữ liệu còn thiếu nhiều: 8/608 đồ án có gắn quyết định, 1/608 đồ án có gắn quy định quản lý, 0/608 đồ án có gắn thuyết minh';
assert.equal(decisionNoticeText({ ...base, pendingFiles: 11 }), head + '; 11 file đang chờ duyệt.\n' + DECISION_NOTICE_ASK);
assert.equal(decisionNoticeText({ ...base, pendingFiles: 0 }), head + '; 0 file đang chờ duyệt.\n' + DECISION_NOTICE_ASK);
assert.equal(decisionNoticeText(base), head + '.\n' + DECISION_NOTICE_ASK, 'không đếm được → không thêm');
assert.equal(decisionNoticeText({ ...base, pendingFiles: null }), head + '.\n' + DECISION_NOTICE_ASK);
assert.equal(decisionNoticeText({ ...base, pendingFiles: -1 }), head + '.\n' + DECISION_NOTICE_ASK);
assert.equal(decisionNoticeText({ ...base, pendingFiles: '3' }), head + '.\n' + DECISION_NOTICE_ASK);
assert.equal(decisionNoticeText(null), DECISION_NOTICE_ASK);

const table = read('public/js/catalogTable.js');
assert.match(table, /countPendingDecisionFiles\(state\.projectCatalog\)/, 'đếm trên danh mục đã nạp');
assert.match(table, /countPlanDocs, countPendingDecisionFiles,/);
const notice = read('public/js/decisionNotice.js');
assert.doesNotMatch(notice, /fetch\(|gcsUrl|geeApi/, 'không gọi thêm máy chủ');

const pkg = JSON.parse(read('package.json'));
assert.match(pkg.scripts.test, /test-notice-pending-count\.mjs/, 'có trong npm test');
console.log('test-notice-pending-count: ok');
