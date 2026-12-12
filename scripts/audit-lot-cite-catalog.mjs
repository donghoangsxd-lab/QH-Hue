/**
 * Rà soát tên chép catalog: báo đồ án không có tiền tố loại QH sau format.
 * Chạy: node scripts/audit-lot-cite-catalog.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  projectCiteDisplayName,
  citeNameHasPlanTypePrefix,
  projectOfficialCiteName
} from '../public/js/lotCiteCore.js';
import { planLevelOf } from '../public/js/generalPlan.js';
import { namesOfProject } from '../public/js/projectNames.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fold(s) {
  return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function pickLevelOfEntry(p) {
  const lv = String(p?.pickLevel || p?.cap || '').toLowerCase();
  if (lv === 'qhpk' || lv === 'qhct' || lv === 'qhc10' || lv === 'qhc25') return lv;
  const pl = planLevelOf(p?.tenQH || p?.file || '');
  if (pl === 'QHPK') return 'qhpk';
  if (pl === 'QHCT') return 'qhct';
  if (pl === 'QHC') return 'qhc10';
  return '';
}

function loadProjects() {
  const linked = JSON.parse(
    fs.readFileSync(path.join(root, 'public/data/qhc-xa/catalog.json'), 'utf8')
  );
  const linkedProjects = Array.isArray(linked.projects) ? linked.projects : [];
  const indexPath = path.join(root, '.cache/project-index.json');
  let remote = [];
  if (fs.existsSync(indexPath)) {
    const data = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    remote = Array.isArray(data.projects) ? data.projects : [];
  }
  const byKey = new Map();
  for (const p of [...remote, ...linkedProjects]) {
    if (!p?.tenQH) continue;
    byKey.set(p.tenQH, p);
  }
  const schemes = JSON.parse(
    fs.readFileSync(path.join(root, 'public/data/chuyen-nganh/schemes.json'), 'utf8')
  );
  const list = Array.isArray(schemes) ? schemes : (schemes.schemes || []);
  for (const s of list) {
    if (!s?.name) continue;
  }
  return [...byKey.values()];
}

async function fetchIndex() {
  const cacheDir = path.join(root, '.cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  const cachePath = path.join(cacheDir, 'project-index.json');
  try {
    const res = await fetch('https://qh-hue.donghoangsxd.workers.dev/api/gee?action=getProjectIndex');
    if (res.ok) {
      const data = await res.json();
      fs.writeFileSync(cachePath, JSON.stringify(data));
      return data;
    }
  } catch { /* */ }
  if (fs.existsSync(cachePath)) return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  return { projects: [] };
}

function looksWrong(tenQH, citeName, pickLevel) {
  const names = namesOfProject({ tenQH, ...{ tenDayDu: projectOfficialCiteName(tenQH) } });
  const reasons = [];
  if (!citeNameHasPlanTypePrefix(citeName)) reasons.push('thiếu tiền tố loại quy hoạch');
  if (fold(citeName) === fold(names.tenRutGon) && fold(citeName).length < 30) {
    reasons.push('trùng tên rút gọn');
  }
  if (/^[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(citeName)) reasons.push('giống slug');
  if (/^qhp[~ ]?1$/i.test(citeName.trim())) reasons.push('mã nội bộ');
  if (!pickLevel) reasons.push('không xác định cấp');
  return reasons;
}

async function main() {
  await fetchIndex();
  const projects = loadProjects();
  const suspicious = [];
  for (const p of projects) {
    const tenQH = p.tenQH;
    const pickLevel = pickLevelOfEntry(p);
    const citeName = projectCiteDisplayName(tenQH, pickLevel);
    const reasons = looksWrong(tenQH, citeName, pickLevel);
    if (reasons.length) {
      suspicious.push({ tenQH, pickLevel, citeName, reasons });
    }
  }
  suspicious.sort((a, b) => a.tenQH.localeCompare(b.tenQH, 'vi'));
  console.log(JSON.stringify({ total: projects.length, suspicious }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});