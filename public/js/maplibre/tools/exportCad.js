/**
 * Xuất KML (WGS84) + DXF (VN-2000 107° qua geo.cadExport / sketchItemsToVn2000).
 * Không tải file tự động trừ khi caller gọi downloadBlob — smoke chỉ lấy chuỗi.
 */

const ACI = {
  '#f43f5e': 1, '#fb923c': 30, '#facc15': 2, '#a3e635': 3,
  '#22c55e': 3, '#14b8a6': 4, '#22d3ee': 4, '#38bdf8': 5,
  '#fbbf24': 2, '#ffffff': 7
};

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function xml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function kmlColor(hex, aa = 'ff') {
  const h = String(hex || '#22d3ee').replace('#', '');
  if (h.length !== 6) return `${aa}d3d322`;
  return `${aa}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`;
}

function coordsKml(pts) {
  return pts.map((p) => `${+p.lng},${+p.lat},0`).join(' ');
}

function asLatLngPts(it) {
  return (it.pts || []).map((p) => ({
    lat: p.lat != null ? +p.lat : +p[1],
    lng: p.lng != null ? +p.lng : +p[0]
  }));
}

function kmlPlacemark(it) {
  const pts = asLatLngPts(it);
  const name = it.name || (it.tool === 'text' ? (it.text || 'Chữ') : (it.tool || 'shape'));
  const style = `#c${String(it.color || '#22d3ee').slice(1)}_w${Number(it.weight) > 0 ? Number(it.weight) : 3}`;
  let geom = '';
  if (it.tool === 'text') {
    const p = pts[0] || { lng: 0, lat: 0 };
    geom = `<Point><coordinates>${p.lng},${p.lat},0</coordinates></Point>`
      + `<ExtendedData><Data name="sketch-text"><value>${xml(it.text || '')}</value></Data>`
      + `<Data name="sizePx"><value>${Number(it.sizePx) || 16}</value></Data></ExtendedData>`;
  } else if (it.tool === 'point' || pts.length === 1) {
    geom = `<Point><coordinates>${pts[0].lng},${pts[0].lat},0</coordinates></Point>`;
  } else if (it.tool === 'polygon' || it.tool === 'house' || it.tool === 'circle') {
    const ring = it.tool === 'circle' && it.ring
      ? it.ring.map(([lng, lat]) => ({ lng, lat }))
      : [...pts, pts[0]];
    geom = `<Polygon><outerBoundaryIs><LinearRing><coordinates>${coordsKml(ring)}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
  } else {
    geom = `<LineString><coordinates>${coordsKml(pts)}</coordinates></LineString>`;
  }
  return `<Placemark><name>${xml(name)}</name><styleUrl>${style}</styleUrl>${geom}</Placemark>`;
}

/** @param {object[]} items — { tool, pts:[{lat,lng}], color?, weight? } */
export function buildKml(items) {
  const list = items || [];
  const styleKey = (it) => `${it.color || '#22d3ee'}|${Number(it.weight) > 0 ? Number(it.weight) : 3}`;
  const keys = [...new Set(list.map(styleKey))];
  const styles = keys.map((key) => {
    const [c, w] = key.split('|');
    return `<Style id="c${c.slice(1)}_w${w}">`
      + `<LineStyle><color>${kmlColor(c, 'ff')}</color><width>${w}</width></LineStyle>`
      + `<PolyStyle><color>${kmlColor(c, '40')}</color></PolyStyle>`
      + `</Style>`;
  }).join('');
  const name = `Phác thảo TP. Huế ${stamp()}`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document>`
    + `<name>${xml(name)}</name>${styles}${list.map(kmlPlacemark).join('')}</Document></kml>\n`;
}

/**
 * Ghép header DXF R12 từ entities geo.cadExport / sketchItemsToVn2000.
 * @param {{ layers: string[], entities: object[], crs?: object }} packed
 */
export function buildDxfFromVn2000(packed) {
  const layerNames = packed.layers?.length ? packed.layers : ['PHAC_THAO_DUONG', 'PHAC_THAO_VUNG', 'PHAC_THAO_CHU'];
  const t = [];
  const tag = (code, value) => t.push(String(code), String(value));
  const num = (v) => (Math.round(Number(v) * 1000) / 1000).toFixed(3);

  tag(0, 'SECTION'); tag(2, 'HEADER');
  tag(0, 'ENDSEC'); // lon0 ghi chú ở PARTNER — giữ header tối thiểu AC1009
  // Ghi lại HEADER chuẩn như sketchExport
  t.length = 0;
  tag(0, 'SECTION'); tag(2, 'HEADER');
  tag(9, '$ACADVER'); tag(1, 'AC1009');
  tag(9, '$DWGCODEPAGE'); tag(3, 'ANSI_1258');
  if (packed.crs?.lon0 != null) {
    tag(9, '$USERI1'); tag(70, Math.round(packed.crs.lon0 * 100)); // 10700 = 107°
  }
  tag(0, 'ENDSEC');
  tag(0, 'SECTION'); tag(2, 'TABLES');
  tag(0, 'TABLE'); tag(2, 'LTYPE'); tag(70, 2);
  tag(0, 'LTYPE'); tag(2, 'CONTINUOUS'); tag(70, 0); tag(3, 'Solid line'); tag(72, 65); tag(73, 0); tag(40, '0.0');
  tag(0, 'LTYPE'); tag(2, 'DASHED'); tag(70, 0); tag(3, 'Dashed'); tag(72, 65); tag(73, 2); tag(40, '23.0'); tag(49, '15.0'); tag(49, '-8.0');
  tag(0, 'ENDTAB');
  tag(0, 'TABLE'); tag(2, 'LAYER'); tag(70, layerNames.length);
  layerNames.forEach((n) => {
    tag(0, 'LAYER'); tag(2, n); tag(70, 0); tag(62, 7); tag(6, 'CONTINUOUS');
  });
  tag(0, 'ENDTAB');
  tag(0, 'ENDSEC');
  tag(0, 'SECTION'); tag(2, 'ENTITIES');

  for (const ent of packed.entities || []) {
    const layer = ent.layer || '0';
    const aci = ent.aci || ACI[ent.color] || 7;
    if (ent.type === 'TEXT') {
      tag(0, 'TEXT'); tag(8, layer); tag(62, aci);
      tag(10, num(ent.x)); tag(20, num(ent.y)); tag(30, '0.0');
      tag(40, num(ent.heightM || 16)); tag(1, String(ent.text || ''));
    } else if (ent.type === 'CIRCLE') {
      tag(0, 'CIRCLE'); tag(8, layer); tag(62, aci);
      if (ent.dash) tag(6, 'DASHED');
      tag(10, num(ent.x)); tag(20, num(ent.y)); tag(30, '0.0'); tag(40, num(ent.r));
    } else if (ent.type === 'POLYLINE') {
      const pts = ent.pts || [];
      tag(0, 'POLYLINE'); tag(8, layer); tag(62, aci);
      if (ent.dash) tag(6, 'DASHED');
      tag(66, 1); tag(10, '0.0'); tag(20, '0.0'); tag(30, '0.0');
      tag(70, ent.closed ? 1 : 0);
      for (const [x, y] of pts) {
        tag(0, 'VERTEX'); tag(8, layer); tag(10, num(x)); tag(20, num(y)); tag(30, '0.0');
      }
      tag(0, 'SEQEND'); tag(8, layer);
    }
  }

  tag(0, 'ENDSEC');
  tag(0, 'EOF');
  return `${t.join('\n')}\n`;
}

/**
 * Chuẩn hóa item nội bộ tools → shape sketchExport / geo Worker.
 * house → polygon (cùng layer vùng).
 */
export function toSketchItems(items) {
  return (items || []).map((it) => {
    const pts = asLatLngPts(it);
    if (it.tool === 'text') {
      const scale = !!(it.scaleWithMap || it.mapLock);
      return {
        tool: 'text',
        color: it.color,
        pts,
        text: it.text || '',
        sizePx: it.sizePx || 16,
        heightM: it.heightM,
        mapLock: scale,
        scaleWithMap: scale,
        baseZoom: it.baseZoom,
        boxStyle: it.boxStyle || 'none',
        pointerLngLat: it.pointerLngLat
          ? { lng: +it.pointerLngLat.lng, lat: +it.pointerLngLat.lat }
          : undefined,
        bold: it.bold,
        italic: it.italic,
        underline: it.underline,
        name: it.name || it.text
      };
    }
    const tool = it.tool === 'house' ? 'polygon' : (it.tool === 'point' ? 'polyline' : it.tool);
    // point đơn: Worker polyline cần ≥2 — nhân đôi đỉnh
    if (it.tool === 'point' && pts.length === 1) {
      return { tool: 'polyline', color: it.color, pts: [pts[0], pts[0]], weight: it.weight, dash: it.dash };
    }
    if (tool === 'polyline' && pts.length === 1) {
      return { ...it, tool: 'polyline', pts: [pts[0], pts[0]] };
    }
    return {
      tool: tool === 'measure-distance' ? 'polyline'
        : tool === 'measure-area' ? 'polygon'
          : tool,
      color: it.color,
      weight: it.weight,
      dash: it.dash,
      pts,
      ring: it.ring,
      text: it.text,
      heightM: it.heightM,
      name: it.name
    };
  }).filter((it) => (it.pts || []).length >= 1);
}

export function suggestedFilenames() {
  const s = stamp();
  return {
    kml: `Phac-thao-${s}.kml`,
    kmz: `Phac-thao-${s}.kmz`,
    dxf: `Phac-thao-${s}.dxf`
  };
}
