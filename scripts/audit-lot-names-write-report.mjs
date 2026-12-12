import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(root, 'docs/screenshots/lot-name-audit');
const doc = JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'audit-pmtiles.json'), 'utf8'));

const top = doc.perScheme
  .filter((r) => r.lotsBadBefore > 0 || r.lotsBadAfter > 0)
  .sort((a, b) => b.lotsBadBefore - a.lotsBadBefore)
  .slice(0, 30);

const lines = [
  '# Báo cáo kiểm thử tên lô đất (lot-name-audit)',
  '',
  'Nhánh: `cursor/lot-name-alias-fix-1539` · SHELL_V: `20261213c`',
  '',
  '## Tóm tắt',
  '',
  '| Hạng mục | Trước | Sau |',
  '|---|---|---|',
  '| Alias copy QHPK/QHCT (tileSlug→schemeSlug) | 0 | 24 |',
  `| Lô lỗi tiêu đề/chức năng (PMTiles z14–15, có # đuôi) | **${doc.lotsBadBefore}** | **${doc.lotsBadAfter}** |`,
  `| Tổng tên lô khác nhau quét được | ${doc.uniqueNameRows} | — |`,
  '',
  '## AUDIT PMTiles (tên lô thật)',
  '',
  `Nguồn: \`${doc.gcsBase}\` · zoom ${doc.zooms.join(', ')} · đọc \`ten_lo\`/` + '`ma_do_an` · ' + `${doc.generatedAt.slice(0, 10)}`,
  '',
  '| Đồ án | Tên khác nhau | Lỗi trước | Lỗi sau | Ví dụ trước |',
  '|---|---:|---:|---:|---|'
];

for (const row of top) {
  const ex = row.examplesBefore[0];
  const sample = ex
    ? `${ex.name.slice(0, 55)}… (eyebrow: ${String(ex.eyebrow).slice(0, 36)}…)`
    : '—';
  lines.push(`| ${row.name.replace(/\|/g, '\\|').slice(0, 48)} | ${row.uniqueNames} | ${row.lotsBadBefore} | ${row.lotsBadAfter} | ${sample.replace(/\|/g, '\\|')} |`);
}

if (doc.lotsBadAfter === 0 && top.length) {
  lines.push('', '### Ví dụ sau sửa', '');
  for (const row of top.slice(0, 5)) {
    const exB = row.examplesBefore[0];
    const name = exB?.name;
    if (!name) continue;
    lines.push(`- **${row.name.slice(0, 40)}…**: «${String(exB.eyebrow).slice(0, 50)}…» → ký hiệu \`${doc.lotsBadAfter === 0 ? 'đúng' : '?'}\` (xem thẻ lô trên preview).`);
  }
}

lines.push('', '---', '', '## LỖI 1 — Copy thiếu quyết định', '', 'Xem `lotSchemeAliasMap.js` (24 alias).', '', '## LỖI 2 — Regex ten_lo', '', 'Sửa `lotPopup.js` + không fallback `code = name` trong `card.js`.', '');

fs.writeFileSync(path.join(OUT_DIR, 'report.md'), `${lines.join('\n')}\n`);
console.log('wrote report.md');