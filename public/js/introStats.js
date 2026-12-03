// Số liệu khối thống kê trên Giới thiệu tổng quan. Tính khi mở hộp, không ghi số cứng.
// Đồ án: sổ tay tĩnh + sửa admin (catalog/so-tay-edits.json) + tab SoTayQH (getSoTayCatalog).
// Hồ sơ: projects/decisions.json (quyết định / quy định / thuyết minh) và file QĐ lớp đã gắn sẵn.
// Lớp dữ liệu: catalog facet sau loadFacetCatalog. Ảnh nền: basemapIds().
import { state } from './state.js';
import { geeApi, gcsUrl } from './api.js';
import { SHELL_V } from './gbaVersion.js';
import {
  applySoTaySheetRows, mergeSoTayEdits, emptySoTayEdits, planRowsFromSoTay, countDecisionStore
} from './catalogTableCore.js';
import { enrichCatalogWithSchemes } from './soTayMatch.js';
import { getLayers, loadFacetCatalog, schemeRecords } from './facetStore.js';
import { basemapIds } from './basemap.js';
import { whenCatalogSettled } from './projectFiles.js';
import { bundledLayerDecisionIds } from './layerDecisions.js';

const SO_TAY_URL = `./data/qh-so-tay.json?v=${SHELL_V}`;
const EDITS_GCS = 'catalog/so-tay-edits.json';
const DECISIONS_GCS = 'projects/decisions.json';

const VN_DATE = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric'
});

let job = null;
let mergedItems = null;
let sheetLive = false;

function vnDate(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return VN_DATE.format(d);
}

async function readJson(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function publish(stats) {
  if (typeof document !== 'undefined') {
    document.dispatchEvent(new CustomEvent('qh:intro-stats', { detail: stats }));
  }
  return stats;
}

function planTotal() {
  const merged = mergedItems || [];
  const catalog = state.projectCatalog || [];
  if (!catalog.length) return merged.length;
  try {
    return planRowsFromSoTay(merged, enrichCatalogWithSchemes(catalog, schemeRecords())).length;
  } catch {
    return merged.length;
  }
}

function buildStats(partial) {
  const notes = [];
  if (!sheetLive) notes.push('chưa gồm tab SoTayQH');
  if (partial.docs == null) notes.push('chưa tải hồ sơ');
  const asOf = sheetLive ? vnDate(new Date()) : (partial.generatedAt ? vnDate(partial.generatedAt) : vnDate(new Date()));
  return {
    doAn: partial.haveSoTay || sheetLive ? planTotal() : null,
    qd: partial.docs ? partial.docs.qd : null,
    ql: partial.docs ? partial.docs.ql : null,
    tm: partial.docs ? partial.docs.tm : null,
    layers: partial.layers,
    basemaps: basemapIds().length,
    asOf,
    estimate: notes.length ? notes.join('; ') : ''
  };
}

async function compute() {
  const [soTay, edits, sheetPack, layerCount, decisionStore] = await Promise.all([
    readJson(SO_TAY_URL),
    readJson(gcsUrl(EDITS_GCS)),
    readJson(geeApi('action=getSoTayCatalog')),
    loadFacetCatalog().then(() => getLayers().length).catch(() => null),
    readJson(gcsUrl(DECISIONS_GCS))
  ]);
  const items = Array.isArray(soTay && soTay.items) ? soTay.items : [];
  const sheetRows = sheetPack && Array.isArray(sheetPack.rows) ? sheetPack.rows : null;
  sheetLive = sheetRows != null;
  const editPack = edits && typeof edits === 'object' ? edits : emptySoTayEdits();
  mergedItems = applySoTaySheetRows(mergeSoTayEdits(items, editPack), sheetRows || []);
  try { await whenCatalogSettled(); } catch { /* danh mục bản đồ chưa có */ }
  const partial = {
    haveSoTay: !!soTay || sheetLive,
    generatedAt: soTay && soTay.generatedAt,
    docs: countDecisionStore(decisionStore, bundledLayerDecisionIds()),
    layers: Number.isFinite(layerCount) ? layerCount : null
  };
  const stats = buildStats(partial);
  if (typeof document !== 'undefined' && !(state.projectCatalog || []).length) {
    document.addEventListener('cadparcels:loaded', () => {
      publish(buildStats(partial));
    }, { once: true });
  }
  return publish(stats);
}

/** Tải một lần mỗi phiên. Mở lại hộp không gọi thêm mạng. */
export function loadIntroStats() {
  if (!job) job = compute();
  return job;
}
