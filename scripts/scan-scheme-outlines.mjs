#!/usr/bin/env node
/**
 * Rà TẤT CẢ đồ án (QHPK / QHCT / QHC): tên gần trùng chồng vị trí; ranh tổng quan có vòng con.
 * Mặc định đọc projects/index.json trên GCS (+ qhc10-ranh.json cục bộ).
 *   node scripts/scan-scheme-outlines.mjs
 *   node scripts/scan-scheme-outlines.mjs --file %TEMP%\qh-projects-index.json
 * Không in tọa độ / GeoJSON thô.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  findSchemeOutlineIssues,
  sanitizeProjectCatalog,
  outlinePartStats,
  outerOutline
} from '../public/js/schemeOutlineSanitize.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GCS = 'https://storage.googleapis.com/hue-infra-data-us/projects/index.json';

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  if (i < 0) return '';
  return process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : '';
}

async function loadIndex() {
  const file = argValue('--file');
  if (file) return JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  const res = await fetch(`${GCS}?v=${Date.now()}`);
  if (!res.ok) throw new Error(`projects/index.json HTTP ${res.status}`);
  return res.json();
}

function loadQhcRanh() {
  const file = path.join(repo, 'public', 'data', 'qhc10-ranh.json');
  if (!fs.existsSync(file)) return [];
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  return (doc.schemes || []).map((row) => ({
    tenQH: row.name,
    slug: row.slug,
    boundary: row.boundary,
    bbox: row.bbox || null,
    lands: 0,
    infra: 0
  }));
}

function ha(m2) {
  return Math.round((m2 / 10000) * 100) / 100;
}

async function main() {
  const index = await loadIndex();
  const projects = (index.projects || []).filter((p) => p && !p.deleted);
  const qhc = loadQhcRanh();
  const bySlug = new Set(projects.map((p) => p.slug).filter(Boolean));
  const merged = projects.concat(qhc.filter((p) => p.slug && !bySlug.has(p.slug) && p.boundary));

  const before = findSchemeOutlineIssues(merged);
  const cleaned = sanitizeProjectCatalog(merged);
  const after = findSchemeOutlineIssues(cleaned.projects);

  const report = {
    scanned: merged.length,
    interiorBefore: before.interior.map((row) => ({
      tenQH: row.tenQH,
      slug: row.slug,
      level: row.level,
      parts: row.before.parts,
      holes: row.before.holes,
      afterParts: row.after.parts,
      ha: ha(row.before.areaM2)
    })),
    twinsDropped: cleaned.dropped,
    uncertain: before.uncertain,
    interiorLeftAfterSanitize: after.interior,
    note: 'Client sanitizeProjectCatalog đã sửa ranh vòng ngoài + gộp twin rõ. Ca uncertain (điều chỉnh / chồng khác tên) giữ nguyên.'
  };
  console.log(JSON.stringify(report, null, 2));

  // Hồi quy: sau sanitize không còn vòng con kiểu Thanh Thủy / Nghĩa trang.
  if (after.interior.length) {
    console.error('Còn ranh nội sau sanitize:', after.interior.map((r) => r.tenQH).join(' | '));
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
