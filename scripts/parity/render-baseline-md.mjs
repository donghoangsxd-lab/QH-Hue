import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const latest = path.join(root, 'docs', 'parity-baseline', 'leaflet-baseline-latest.json');
const report = JSON.parse(fs.readFileSync(latest, 'utf8'));
const g = report.heapGrowth || {};
const lines = [
  '# Baseline perf Leaflet',
  '',
  `- Thời điểm: \`${report.generatedAt}\``,
  `- Base: \`${report.baseUrl}\``,
  `- Engine: \`${report.engine}\``,
  report.fullColourNote ? `- Ghi chú: ${report.fullColourNote}` : null,
  '',
  '## Đủ màu sau load',
  '',
  `- **${report.fullColour.ms} ms** (firstFill=${report.fullColour.firstFillMs ?? '—'} ms, fills=${report.fullColour.fills ?? '—'}, timedOut=${!!report.fullColour.timedOut})`,
  '',
  `## Pan/zoom latency (${report.panZoom.samples} mẫu)`,
  '',
  '| avg | p50 | p95 |',
  '|-----|-----|-----|',
  `| ${report.panZoom.avgMs.toFixed(1)} ms | ${report.panZoom.p50Ms.toFixed(1)} ms | ${report.panZoom.p95Ms.toFixed(1)} ms |`,
  '',
  `## Soak ${Math.round(report.soak.soakMs / 1000)} s — heap mỗi 30 s`,
  '',
  '| mốc | used JS heap (MB) |',
  '|-----|-------------------|',
  ...report.soak.heaps.map((h) => {
    const mb = h.usedJSHeapBytes != null ? (h.usedJSHeapBytes / 1048576).toFixed(1) : '—';
    return `| ${h.label} | ${mb} |`;
  }),
  '',
  `- Tăng tổng: **${g.growthPct != null ? `${g.growthPct.toFixed(1)}%` : '—'}**`,
  `- Tăng phút 2→5: **${g.growth2to5Pct != null ? `${g.growth2to5Pct.toFixed(1)}%` : '—'}** (ngưỡng tham chiếu soak ≤ ~20%)`,
  '',
  '## Long tasks',
  '',
  `- Số long task (≥50 ms): **${report.soak.longTasks.longTasks}**`,
  `- Tổng thời lượng long task: **${(report.soak.longTasks.longTaskTotalMs || 0).toFixed(0)} ms**`,
  ''
].filter((l) => l != null);

const md = lines.join('\n');
fs.writeFileSync(path.join(root, 'docs', 'parity-baseline', 'leaflet-baseline-latest.md'), md);
console.log(md);
