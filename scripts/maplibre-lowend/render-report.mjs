#!/usr/bin/env node
/**
 * Đọc artifacts/lowend/lowend-latest.json → docs/maplibre-lowend-report.md
 *
 *   node scripts/maplibre-lowend/render-report.mjs
 *   node scripts/maplibre-lowend/render-report.mjs --in=artifacts/lowend/lowend-latest.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function parseArgs(argv) {
  const out = {
    inPath: path.join(root, 'artifacts', 'lowend', 'lowend-latest.json'),
    outPath: path.join(root, 'docs', 'maplibre-lowend-report.md')
  };
  for (const a of argv) {
    if (a.startsWith('--in=')) out.inPath = path.resolve(a.slice(5));
    else if (a.startsWith('--out=')) out.outPath = path.resolve(a.slice(6));
  }
  return out;
}

function mb(bytes) {
  if (bytes == null || !Number.isFinite(bytes)) return '—';
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

function pct(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  return `${n.toFixed(1)}%`;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(args.inPath)) {
    console.error(`Thiếu ${args.inPath} — chạy scripts/maplibre-lowend/run.mjs trước`);
    process.exit(1);
  }
  const report = JSON.parse(fs.readFileSync(args.inPath, 'utf8'));
  const runs = (report.runs || []).filter((r) => !r.skipped);
  const thr = report.thresholds || { paintFirstColourMs: 1000, heapGrowth2to5MaxPct: 20 };

  const paintRows = runs.map((r) => {
    const cold = r.paint?.coldMs;
    const warm = r.paint?.warmMs;
    const coldMark = cold != null && cold < thr.paintFirstColourMs ? '✓' : '✗';
    return `| ${r.engine} | ${r.profile} | ${r.cpu}× | ${r.network} | **${cold}** ${coldMark} | **${warm}** | ${r.fps?.fpsAvg ?? '—'} | ${mb(r.startupBytes)} |`;
  });

  const soakRows = runs.filter((r) => r.soak).map((r) => {
    const g = r.soak.growth2to5Pct;
    const pass = r.soak.pass2to5;
    const mark = pass === true ? '✓' : pass === false ? '✗' : '—';
    return `| ${r.engine} | ${r.profile} | ${r.soak.at2minMB ?? '—'} | ${r.soak.at5minMB ?? '—'} | **${pct(g)}** ${mark} | ${Math.round((r.soak.soakMs || 0) / 1000)} s |`;
  });

  const webglRows = (report.webglOff || []).map((w) => {
    const gl = w.glInfo ? `${w.glInfo.webgl ? 'có' : 'không'}${w.glInfo.renderer ? ` (${w.glInfo.renderer})` : ''}` : '—';
    return `| ${w.mode} | ${w.requested} | **${w.active}** | ${gl} | ${w.fallbackLeaflet ? 'có' : 'không'} | ${w.usable ? 'dùng được' : 'không'} | ${w.notice || '—'} |`;
  });

  const baselineLeaflet = runs.find((r) => r.engine === 'leaflet' && r.profile === 'baseline');
  const baselineMl = runs.find((r) => r.engine === 'maplibre' && r.profile === 'baseline');
  const weakLeaflet = runs.find((r) => r.engine === 'leaflet' && r.profile === 'cpu6-fast3g');
  const weakMl = runs.find((r) => r.engine === 'maplibre' && r.profile === 'cpu6-fast3g');

  const summary = report.summary || {};
  const paintOkBaseline = summary.paintBaselineUnder1s !== false
    && (baselineLeaflet?.paint?.coldUnder1s !== false)
    && (baselineMl?.paint?.coldUnder1s !== false);
  const soakOk = summary.soakAllPass !== false;

  const lines = [
    `# Báo cáo máy cấu hình thấp — MapLibre bước 12`,
    ``,
    `Đo bằng \`scripts/maplibre-lowend/run.mjs\` (Playwright + Chrome, UA thường). **Không đổi engine mặc định.**`,
    ``,
    `| | |`,
    `|--|--|`,
    `| Thời điểm (UTC) | ${report.generatedAt || '—'} |`,
    `| Base | \`${report.baseUrl}\` |`,
    `| Viewport | ${report.viewport?.width}×${report.viewport?.height}, deviceScaleFactor=${report.viewport?.deviceScaleFactor ?? 1} |`,
    `| Soak | ${report.soakMs ? `${report.soakMs} ms` : 'bỏ qua'} · FPS cửa sổ ${report.fpsMs || 30000} ms |`,
    `| Ngưỡng §12 | màu đầu tiên **&lt; ${thr.paintFirstColourMs} ms** (máy thường); heap phút 2→5 **≤ ~${thr.heapGrowth2to5MaxPct}%** |`,
    ``,
    `## Bảng paint / FPS / bytes`,
    ``,
    '| Engine | Profile | CPU | Mạng | Cold màu (ms) | Warm (ms) | FPS ~30s | Byte khởi động |',
    '|--------|---------|-----|------|---------------|-----------|----------|----------------|',
    ...paintRows,
    '',
    `✓ / ✗ ở cột cold so với ngưỡng máy thường (< ${thr.paintFirstColourMs} ms). Máy yếu (CPU 4–6× + 3G/4G) **không** bắt buộc < 1 s — ghi số để GATE.`,
    '',
    '## Soak heap phút 2→5',
    '',
    '| Engine | Profile | Heap ~2′ (MB) | Heap ~5′ (MB) | Δ 2→5 | Thời lượng |',
    '|--------|---------|---------------|---------------|-------|------------|',
    ...soakRows,
    '',
    '## WebGL tắt / SwiftShader',
    '',
    '| Mode | requested | active | WebGL | Fallback Leaflet | Usable | Notice |',
    '|------|-----------|--------|-------|------------------|--------|--------|',
    ...webglRows,
    '',
    '## Kết luận theo ngưỡng §12',
    '',
    '| Tiêu chí | Kết quả |',
    '|----------|---------|',
    `| Màu đầu tiên < 1 s — **máy thường** (baseline) | Leaflet **${baselineLeaflet?.paint?.coldMs ?? '—'} ms**; MapLibre **${baselineMl?.paint?.coldMs ?? '—'} ms** → ${paintOkBaseline ? '**đạt**' : '**chưa đạt**'} |`,
    `| Màu đầu tiên — **máy yếu** (cpu6 + Fast 3G) | Leaflet **${weakLeaflet?.paint?.coldMs ?? '—'} ms**; MapLibre **${weakMl?.paint?.coldMs ?? '—'} ms** (tham chiếu, không nới ngưỡng máy thường) |`,
    `| Heap phút 2→5 ≤ ~20% (mọi profile đã soak) | ${soakOk ? '**đạt**' : '**chưa đạt**'}${summary.soakFailProfiles?.length ? ` — ${summary.soakFailProfiles.join(', ')}` : ''} |`,
    `| WebGL bị chặn → fallback Leaflet | ${summary.webglFallbackOk ? '**đạt**' : '**chưa đạt / cần xem**'} |`,
    `| --disable-gpu / SwiftShader vẫn xem được | ${summary.swiftshaderUsable ? '**đạt** (SwiftShader hoặc Leaflet)' : '**cần xem**'} |`,
    '',
    '## Rủi ro còn lại',
    '',
    '- Harness `webgl-fallback` chỉ smoke `#map`; GATE thật dựa vào bảng WebGL ở trên + checklist owner.',
    '- Byte khởi động chỉ cộng `Content-Length` (thiếu header → thiếu sót); so sánh tương đối hai engine cùng profile.',
    '- Trục A–F đầy đủ trên production phụ thuộc PR bước 11; báo cáo này đo trên main (sau #295), không đụng `axesUi.js` / `shell.js` / `app.js`.',
    '- Job CI dual-engine vẫn **non-blocking** / chưa gắn mặc định (tránh tăng request production mỗi PR) — xem `docs/maplibre-parity.md`.',
    '- Không đổi `?engine` mặc định trong PR này (bước 13).',
    '',
    '## Chạy lại',
    '',
    '```bash',
    '# Preview local (UA thường; proxy /gcs → Worker)',
    'node artifacts/preview-gcs-direct.mjs 8790',
    '',
    '# Đo đầy đủ (CPU 1/4/6 × Fast3G/4G × 2 engine + soak 5 phút)',
    'node scripts/maplibre-lowend/run.mjs --base=http://127.0.0.1:8790',
    '',
    '# Chỉ paint/FPS/bytes',
    'node scripts/maplibre-lowend/run.mjs --base=http://127.0.0.1:8790 --skip-soak',
    '',
    '# Render lại markdown từ JSON',
    'node scripts/maplibre-lowend/render-report.mjs',
    '```',
    '',
    '## Tác động chi phí',
    '',
    '- CPU Cloud Run / Worker: **không đáng kể** (chỉ client Playwright local + đọc CDN/`/gcs` Class B hiện có).',
    '- Không Class A GCS, không endpoint mới, không gọi production bắt buộc (mặc định preview local).',
    ''
  ];

  const md = lines.join('\n');
  fs.mkdirSync(path.dirname(args.outPath), { recursive: true });
  fs.writeFileSync(args.outPath, md);
  console.log(`Wrote ${args.outPath}`);
}

main();
