/**
 * Sinh copiedTextExamples từ lô thật (PMTiles / GeoJSON) + buildLotCiteText.
 * Chạy: node scripts/gen-lot-copy-meta-examples.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { PMTiles } from 'pmtiles';
import {
  buildLotCiteText,
  projectCiteDisplayName,
  resolveLotCiteMeta,
  resolveCiteApprover,
  QHC25_CITE
} from '../public/js/lotCiteCore.js';
import { lotBannerLandUse } from '../public/js/lotPopup.js';
import { planMetricsFromProps } from '../public/js/maplibre/lots/area.js';
import { classifyVisionParcel } from '../public/js/qhc2045.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { VectorTile } = require('@mapbox/vector-tile');
const pbfMod = require('pbf');
const Pbf = pbfMod.default || pbfMod;

const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

function openArchive(file) {
  const fd = fs.openSync(file, 'r');
  const source = {
    getKey: () => file,
    getBytes: async (offset, length) => {
      const buf = Buffer.alloc(length);
      fs.readSync(fd, buf, 0, length, Number(offset));
      return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + length) };
    }
  };
  return { fd, archive: new PMTiles(source) };
}

async function scanPmtiles(file, { wantCode = '', needMetrics = false } = {}) {
  const { fd, archive } = openArchive(file);
  try {
    const h = await archive.getHeader();
    const z = h.maxZoom;
    const x0 = lon2x(h.minLon, z);
    const x1 = lon2x(h.maxLon, z);
    const y0 = lat2y(h.maxLat, z);
    const y1 = lat2y(h.minLat, z);
    const code = String(wantCode || '').trim();
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) {
        const t = await archive.getZxy(z, x, y);
        if (!t?.data) continue;
        const layers = new VectorTile(new Pbf(new Uint8Array(t.data))).layers;
        const layer = layers.lots || layers[Object.keys(layers)[0]];
        if (!layer) continue;
        for (let i = 0; i < layer.length; i += 1) {
          const feat = layer.feature(i);
          const p = { ...feat.properties };
          const n = String(p.n ?? '').trim();
          if (code && n !== code) continue;
          if (!code && /^đất\s+/i.test(n) && /\s/.test(n.slice(4))) continue;
          if (!code && n.length > 24 && /\s/.test(n)) continue;
          const plan = planMetricsFromProps(p) || {};
          if (needMetrics && !plan.coverage && !plan.floors && !plan.far) continue;
          if (!code && needMetrics && !(plan.coverage && (plan.floors || plan.far))) continue;
          return { props: p, plan, lotCode: n, slug: String(p.s ?? '') };
        }
      }
    }
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

function loadMetaCatalog() {
  const schemes = JSON.parse(fs.readFileSync(path.join(root, 'public/data/chuyen-nganh/schemes.json'), 'utf8'));
  const list = Array.isArray(schemes) ? schemes : (schemes.schemes || []);
  const soTay = JSON.parse(fs.readFileSync(path.join(root, 'public/data/qh-so-tay.json'), 'utf8'));
  const soRows = Array.isArray(soTay) ? soTay : (soTay.items || []);
  const bySlug = new Map(list.filter(Boolean).map((r) => [String(r.slug), r]));
  const qhcXa = JSON.parse(fs.readFileSync(path.join(root, 'public/data/qhc-xa/catalog.json'), 'utf8'));
  const wardsBySlug = new Map(
    (Array.isArray(qhcXa.projects) ? qhcXa.projects : [])
      .filter((p) => p?.slug)
      .map((p) => [String(p.slug), Array.isArray(p.wards) ? p.wards : []])
  );
  return { schemes: list, soTay: soRows, bySlug, wardsBySlug };
}

function citeTextFromHit({ tenQH, pickLevel, hit, meta }) {
  const pseudo = {
    pickLevel,
    file: tenQH,
    layer: String(hit.props.l || ''),
    name: hit.lotCode,
    lotCode: hit.lotCode,
    plan: hit.plan
  };
  const landUse = lotBannerLandUse(pseudo);
  const slug = hit.slug || '';
  const agencyMeta = resolveLotCiteMeta({
    tenQH,
    slug,
    catalogScheme: slug,
    pickLevel,
    catalogWards: meta.wardsBySlug?.get(slug) || []
  }, meta);
  let agency = agencyMeta.agency;
  if (!agency || agency === 'UBND ...') {
    agency = resolveCiteApprover({
      ...agencyMeta,
      decision: agencyMeta.decision,
      decisionDate: agencyMeta.decisionDate
    });
  }
  return buildLotCiteText({
    pickLevel,
    projectFullName: agencyMeta.planFullName || projectCiteDisplayName(tenQH, pickLevel),
    agency,
    coQuan: agencyMeta.coQuan,
    authority: agencyMeta.authority,
    decision: agencyMeta.decision,
    decisionDate: agencyMeta.decisionDate,
    dvhc: agencyMeta.dvhc,
    lotCode: hit.lotCode,
    landUse,
    coverage: hit.plan?.coverage,
    floors: hit.plan?.floors,
    far: hit.plan?.far
  });
}

function qhc25VisionCite(meta) {
  const file = path.join(root, 'public/data/qhc2045/dinhhuong.json');
  const gj = JSON.parse(fs.readFileSync(file, 'utf8'));
  const cats = gj.cats || {};
  const feats = gj.features || [];
  const pick = feats.find((f) => {
    if (f.properties?.L !== 'v') return false;
    const info = classifyVisionParcel(f, cats);
    const zone = String(info.name || info.label || '');
    return /phát triển đô thị/i.test(zone) && !/kiểm soát/i.test(zone) && String(info.desc || '').trim().length > 20;
  }) || feats.find((f) => f.properties?.L === 'v');
  if (!pick) throw new Error('không có feature trong dinhhuong.json');
  const info = classifyVisionParcel(pick, cats);
  const agencyMeta = resolveLotCiteMeta({
    tenQH: QHC25_CITE.planName,
    slug: 'qhc-hue-2045',
    catalogScheme: 'qhc-hue-2045',
    pickLevel: 'qhc25'
  }, meta);
  let agency = agencyMeta.agency;
  if (!agency || agency === 'UBND ...') {
    agency = resolveCiteApprover(agencyMeta) || QHC25_CITE.agency;
  }
  return buildLotCiteText({
    pickLevel: 'qhc25',
    agency,
    decision: agencyMeta.decision || QHC25_CITE.decision,
    decisionDate: agencyMeta.decisionDate || QHC25_CITE.decisionDate,
    zoneName: info.name || info.label,
    zoneDesc: info.desc || ''
  });
}

async function main() {
  const meta = loadMetaCatalog();
  const picks = {
    qhpk: {
      file: path.join(root, 'public/data/qhpk-pilot/qhpk-kinh-thanh-hue-ed57054e.pmtiles'),
      tenQH: 'QHPK Kinh thành Huế',
      pickLevel: 'qhpk',
      wantCode: '5-OCT1',
      needMetrics: false
    },
    qhct: {
      file: path.join(root, 'public/data/qhct-tiles/qhct-dan-nam-giao-va-vung-phu-can-a07164ce.pmtiles'),
      tenQH: 'QHCT Dân Nam Giao và vùng phụ cận',
      pickLevel: 'qhct',
      wantCode: '',
      needMetrics: false
    },
    qhc10: {
      file: path.join(root, 'public/data/qhc10-tiles/qhc-xa-huong-huu-cb7f4149.pmtiles'),
      tenQH: 'QHC xã Hương Hữu',
      pickLevel: 'qhc10',
      wantCode: '',
      needMetrics: false
    }
  };

  const out = {};
  for (const [level, spec] of Object.entries(picks)) {
    let hit = await scanPmtiles(spec.file, {
      wantCode: spec.wantCode,
      needMetrics: spec.needMetrics
    });
    if (!hit && spec.wantCode) {
      hit = await scanPmtiles(spec.file, { needMetrics: spec.needMetrics });
    }
    if (!hit) throw new Error(`không tìm thấy lô phù hợp: ${level} ${spec.file}`);
    out[level] = {
      tenQH: spec.tenQH,
      lotCode: hit.lotCode,
      slug: hit.slug,
      text: citeTextFromHit({ tenQH: spec.tenQH, pickLevel: spec.pickLevel, hit, meta })
    };
  }
  out.qhc25 = { source: 'public/data/qhc2045/dinhhuong.json', text: qhc25VisionCite(meta) };

  const ttNamFile = path.join(root, 'public/data/qhpk-pilot/qhpk-tt-phia-nam-0f29aa49.pmtiles');
  const ttHit = await scanPmtiles(ttNamFile, { wantCode: 'P.A-07', needMetrics: false })
    || await scanPmtiles(ttNamFile, { needMetrics: false });
  let copiedTextAfter = out.qhpk.text;
  if (ttHit) {
    copiedTextAfter = citeTextFromHit({
      tenQH: 'QHPK TT phía Nam',
      pickLevel: 'qhpk',
      hit: ttHit,
      meta
    });
    out.ttPhiaNam = { tenQH: 'QHPK TT phía Nam', lotCode: ttHit.lotCode, slug: ttHit.slug };
  }

  const copiedTextExamples = {
    qhpk: out.qhpk.text,
    qhct: out.qhct.text,
    qhc10: out.qhc10.text,
    qhc25: out.qhc25.text
  };
  const payload = { copiedTextExamples, copiedTextAfter, _lots: out };
  if (process.argv.includes('--write-meta')) {
    const metaPath = path.join(root, 'docs/screenshots/lot-copy-tooltip/meta.json');
    const doc = {
      copiedTextExamples,
      copiedTextAfter,
      copiedTextBeforeNote:
        'Trước fix (vd TT phía Nam): mất tiền tố «Quy hoạch phân khu» vì tenDayDu không mang loại quy hoạch.',
      realLots: {
        qhpk: { ...out.qhpk, pmtiles: 'public/data/qhpk-pilot/qhpk-kinh-thanh-hue-ed57054e.pmtiles' },
        qhct: { ...out.qhct, pmtiles: 'public/data/qhct-tiles/qhct-dan-nam-giao-va-vung-phu-can-a07164ce.pmtiles' },
        qhc10: { ...out.qhc10, pmtiles: 'public/data/qhc10-tiles/qhc-xa-huong-huu-cb7f4149.pmtiles' },
        qhc25: { source: 'public/data/qhc2045/dinhhuong.json' },
        ttPhiaNam: out.ttPhiaNam
          ? { ...out.ttPhiaNam, pmtiles: 'public/data/qhpk-pilot/qhpk-tt-phia-nam-0f29aa49.pmtiles' }
          : null
      },
      shots: ['lot-copy-tooltip-desktop.png', 'lot-copy-tooltip-phone.png']
    };
    fs.writeFileSync(metaPath, `${JSON.stringify(doc, null, 2)}\n`);
    console.log('wrote', metaPath);
    return;
  }
  console.log(JSON.stringify(payload, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});