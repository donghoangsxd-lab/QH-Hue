import fs from 'node:fs';

/**
 * Đọc nguồn GeoJSON / su-dung-dat.json (parcels) — không in geometry vào log.
 */
export function readPlanSource(file) {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (Array.isArray(doc.parcels)) {
    return {
      kind: 'parcels',
      features: doc.parcels.map((p, idx) => ({
        rawId: String(p.id || p.lotCode || idx),
        layer: String(p.layer || ''),
        name: String(p.name || p.lotCode || ''),
        kind: p.kind === 'INFRA' ? 'I' : 'D',
        phase: p.tilePhase || (p.phase === 'HT' ? 'HT' : 'QH'),
        tone: p.tone != null ? String(p.tone) : '',
        area_m2: Number(p.area || p.dienTich || (p.plan && p.plan.area) || 0) || null,
        floors: p.plan?.floors ?? p.tangcao ?? null,
        coverage: p.plan?.coverage ?? p.matdoxaydung ?? null,
        far: p.plan?.far ?? p.hesosudungdat ?? null,
        loaiDatRaw: p.loaiDat || p.loaidat || '',
        geometry: p.geometry || null
      })),
      meta: {
        tenQH: doc.tenQH || '',
        decision: doc.decision || '',
        decisionDate: doc.decisionDate || ''
      }
    };
  }

  if (Array.isArray(doc.features)) {
    return {
      kind: 'geojson',
      features: doc.features.map((f, idx) => {
        const p = f.properties || {};
        return {
          rawId: String(p.madoituong || p.objectid || p.id || p.i || idx),
          layer: String(p.loaidat || p.layer || p.kyhieulodat || ''),
          name: String(p.tendoituong || p.chucnangsudungdat || p.name || ''),
          kind: 'D',
          phase: String(p.trangthaiquyhoach || p.trangthai || 'QH'),
          tone: p.mau || p.c || '',
          area_m2: Number(p.dientich || p.area || p.dien_tich || 0) || null,
          floors: p.tangcao ?? null,
          coverage: p.matdoxaydung ?? null,
          far: p.hesosudungdat ?? null,
          loaiDatRaw: p.loaidat || p.loai_dat || '',
          geometry: f.geometry || null
        };
      }),
      meta: {}
    };
  }

  throw new Error(`Không nhận dạng nguồn: ${file}`);
}
