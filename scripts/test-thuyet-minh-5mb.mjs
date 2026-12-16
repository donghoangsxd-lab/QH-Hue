// Hạn mức PDF thuyết minh quy hoạch: cán bộ gửi chờ duyệt tối đa 5 MB; các PDF khác của người dùng vẫn 2 MB; admin 10 MB.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const limits = require('../services/pdfLimits.js');
const { stageSpec } = require('../services/reviewPublish.js');
const choDuyet = require('../services/choDuyetStore.js');
const MB = 1024 * 1024;
const pdf = (n) => { const b = Buffer.alloc(n, 0x20); b.write('%PDF', 0); return b.toString('base64'); };
const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

assert.equal(limits.PDF_TM_MAX_BYTES, 5 * MB);
assert.equal(limits.PDF_USER_MAX_BYTES, 2 * MB);
assert.equal(limits.userMaxBytesForRole('thuyet-minh'), 5 * MB);
assert.equal(limits.userMaxBytesForRole('quy-dinh'), 2 * MB);

// Máy chủ: thuyết minh 5 MB qua được, 5 MB + 1 bị từ chối với thông báo 5 MB.
assert.equal(limits.inlineBuffer(pdf(5 * MB), false, limits.PDF_TM_MAX_BYTES).length, 5 * MB);
assert.throws(() => limits.inlineBuffer(pdf(5 * MB + 1), false, limits.PDF_TM_MAX_BYTES), (e) => e.status === 413 && e.message === 'File PDF tối đa 5 MB.');
assert.equal(limits.inlineBuffer(pdf(4 * MB), false, limits.userMaxBytesForRole('thuyet-minh')).length, 4 * MB);
// Quy định / quyết định của người dùng vẫn 2 MB.
assert.throws(() => limits.inlineBuffer(pdf(2 * MB + 1), false, limits.userMaxBytesForRole('quy-dinh')), /2 MB/);
assert.throws(() => limits.inlineBuffer(pdf(2 * MB + 1), false), /2 MB/);
assert.throws(() => limits.inlineBuffer(pdf(2 * MB + 1), false, 0), /2 MB/);

// Hàng chờ: thuyết minh 4 MB được ghi vào đặc tả; quy định 4 MB vẫn bị chặn.
const object = 'cho-duyet/' + 'a'.repeat(32) + '.pdf';
const tm = stageSpec({ kind: 'van-ban', unit: 'xa:an-cuu', tenQH: 'Đồ án thử', pdf: { name: 'tm.pdf', bytes: 4 * MB, role: 'thuyet-minh', object } });
assert.equal(tm.pdf.bytes, 4 * MB);
assert.throws(() => stageSpec({ kind: 'van-ban', unit: 'xa:an-cuu', tenQH: 'Đồ án thử', pdf: { name: 'tm.pdf', bytes: 5 * MB + 1, role: 'thuyet-minh', object } }), /5 MB/);
assert.throws(() => stageSpec({ kind: 'van-ban', unit: 'xa:an-cuu', tenQH: 'Đồ án thử', pdf: { name: 'qd.pdf', bytes: 4 * MB, role: 'quy-dinh', object } }), /2 MB/);
assert.ok(choDuyet.MAX_PDF >= 5 * MB);

// Client khớp máy chủ.
const client = await import('../public/js/pdfLimits.js');
assert.equal(client.PDF_TM_MAX_BYTES, limits.PDF_TM_MAX_BYTES);
assert.equal(client.pdfMaxBytesForRole('thuyet-minh', false), 5 * MB);
assert.equal(client.pdfMaxBytesForRole('quy-dinh', false), 2 * MB);
assert.equal(client.pdfMaxBytesForRole('thuyet-minh', true), 10 * MB);
assert.equal(client.pdfRoleSizeError(4 * MB, 'thuyet-minh', false), '');
assert.equal(client.pdfRoleSizeError(5 * MB + 1, 'thuyet-minh', false), 'File PDF tối đa 5 MB.');
assert.equal(client.pdfRoleSizeError(3 * MB, 'quy-dinh', false), 'File PDF tối đa 2 MB.');

const gee = read('api/gee.js');
assert.match(gee, /inlineBuffer\(body\.pdf, false, kind === 'van-ban' \? pdfLimits\.userMaxBytesForRole\(role\) : 0\)/);
assert.match(gee, /inlineBuffer\(row\.pdf, false, pdfLimits\.userMaxBytesForRole\(role\)\)/);
assert.match(read('services/projectStore.js'), /const docMax = pdfLimits\.userMaxBytesForRole\(role\);/);
assert.match(read('public/js/entryFlows.js'), /step\.docRole === 'thuyet-minh' \? 5 \* MB : 2 \* MB/);
assert.match(read('public/js/decisionViewer.js'), /readPdfRoleError\(file, id\)/);
assert.match(read('public/js/decisionViewer.js'), /slot\.id === 'thuyet-minh' \? 5 : 2/);
// Giới hạn số lượt gửi giữ nguyên.
assert.match(gee, /checkPendingPdfRate\(req\)/);
assert.match(gee, /checkDecisionProposalRate\(req\)/);

console.log('thuyet minh 5 MB ok');
