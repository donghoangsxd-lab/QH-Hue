import assert from 'node:assert/strict';
import { cssFromKmlColor } from '../public/js/kmlImport.js';
import { sketchShapesFromKml } from '../public/js/kmlLoad.js';
import { buildKml, toSketchItems } from '../public/js/maplibre/tools/exportCad.js';

class XmlNode {
  constructor(name) {
    this.localName = name;
    this.attributes = {};
    this.children = [];
    this.parentElement = null;
    this.text = '';
  }
  getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null; }
  get textContent() { return this.text + this.children.map(c => c.textContent).join(''); }
  getElementsByTagName(name) {
    const out = [];
    const walk = (n) => n.children.forEach(c => { if (c.localName === name) out.push(c); walk(c); });
    walk(this);
    return out;
  }
  getElementsByTagNameNS(_ns, name) { return this.getElementsByTagName(name); }
}

function parseXml(text) {
  const root = new XmlNode('#document');
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<\/([^>\s]+)>|<([^\s>/]+)([^>]*)>|([^<]+)/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[1]) { stack.pop(); continue; }
    if (m[2]) {
      const node = new XmlNode(m[2].includes(':') ? m[2].split(':').pop() : m[2]);
      const attrs = m[3] || '';
      const ar = /([\w:-]+)="([^"]*)"/g;
      let a;
      while ((a = ar.exec(attrs))) node.attributes[a[1]] = a[2];
      node.parentElement = stack[stack.length - 1];
      stack[stack.length - 1].children.push(node);
      if (!/\/>$/.test(m[0])) stack.push(node);
      continue;
    }
    if (m[4] && stack.length) stack[stack.length - 1].text += m[4];
  }
  return root;
}

globalThis.DOMParser = class {
  parseFromString(text) { return parseXml(text); }
};

assert.equal(cssFromKmlColor('ff3e43f4'), '#f4433e');
assert.equal(cssFromKmlColor('#40c0d322'), '#22d3c0');
assert.equal(cssFromKmlColor('a3e635'), '#a3e635');
assert.equal(cssFromKmlColor(''), null);

const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
  <Style id="cf43f5e">
    <LineStyle><color>ff5e3ff4</color><width>3</width></LineStyle>
    <PolyStyle><color>405e3ff4</color></PolyStyle>
  </Style>
  <Style id="cyellow">
    <LineStyle><color>ff15c0fa</color></LineStyle>
  </Style>
  <StyleMap id="mYellow">
    <Pair><key>normal</key><styleUrl>#cyellow</styleUrl></Pair>
    <Pair><key>highlight</key><styleUrl>#cyellow</styleUrl></Pair>
  </StyleMap>
  <Placemark>
    <name>Vung do</name>
    <styleUrl>#cf43f5e</styleUrl>
    <Polygon><outerBoundaryIs><LinearRing>
      <coordinates>107.58,16.46,0 107.581,16.46,0 107.581,16.461,0 107.58,16.46,0</coordinates>
    </LinearRing></outerBoundaryIs></Polygon>
  </Placemark>
  <Placemark>
    <name>Duong vang</name>
    <styleUrl>#mYellow</styleUrl>
    <LineString>
      <coordinates>107.582,16.462,0 107.583,16.463,0</coordinates>
    </LineString>
  </Placemark>
  <Placemark>
    <name>Chu xanh</name>
    <Style>
      <LabelStyle><color>ffe6a3a3</color></LabelStyle>
    </Style>
    <Point><coordinates>107.584,16.464,0</coordinates></Point>
  </Placemark>
</Document></kml>`;

const pack = sketchShapesFromKml(kml);
assert.equal(pack.shapes.length, 3);
assert.equal(pack.shapes[0].tool, 'polygon');
assert.equal(pack.shapes[0].color, '#f43f5e');
assert.equal(pack.shapes[1].tool, 'polyline');
assert.equal(pack.shapes[1].color, '#fac015');
assert.equal(pack.shapes[2].tool, 'text');
assert.equal(pack.shapes[2].text, 'Chu xanh');
assert.equal(pack.shapes[2].color, '#a3a3e6');

console.log('kml load color ok', pack.shapes.map(s => [s.tool, s.color]));

const redKml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
  <Style id="pureRed">
    <LineStyle><color>ff0000ff</color></LineStyle>
    <PolyStyle><color>ff0000ff</color></PolyStyle>
  </Style>
  <Placemark>
    <name>Do thuan</name>
    <styleUrl>#pureRed</styleUrl>
    <Polygon><outerBoundaryIs><LinearRing>
      <coordinates>107.59,16.47,0 107.591,16.47,0 107.591,16.471,0 107.59,16.47,0</coordinates>
    </LinearRing></outerBoundaryIs></Polygon>
  </Placemark>
</Document></kml>`;
const redPack = sketchShapesFromKml(redKml);
assert.equal(redPack.shapes[0].color, '#ff0000');
const importColor = redPack.shapes[0].color || '#f43f5e';
const importItem = { tool: 'polygon', color: importColor, pts: redPack.shapes[0].pts };
assert.equal(importItem.color, '#ff0000');
assert.equal(importColor, '#ff0000');
const featureColor = importItem.color || '#f43f5e';
assert.equal(featureColor, '#ff0000');

const roundItems = [
  {
    id: 'a',
    tool: 'polygon',
    kind: 'sketch',
    pts: [{ lat: 16.46, lng: 107.58 }, { lat: 16.461, lng: 107.581 }, { lat: 16.46, lng: 107.581 }],
    color: '#f43f5e',
    weight: 3
  },
  {
    id: 'b',
    tool: 'polyline',
    kind: 'sketch',
    pts: [{ lat: 16.462, lng: 107.582 }, { lat: 16.463, lng: 107.583 }],
    color: '#facc15',
    weight: 2
  },
  {
    id: 'c',
    tool: 'text',
    kind: 'sketch',
    pts: [{ lat: 16.464, lng: 107.584 }],
    text: 'Nhan',
    color: '#22d3ee',
    sizePx: 16
  },
  {
    id: 'd',
    tool: 'arrow',
    kind: 'sketch',
    pts: [{ lat: 16.465, lng: 107.585 }, { lat: 16.466, lng: 107.586 }],
    color: '#a3e635',
    weight: 3
  },
  {
    id: 'e',
    tool: 'circle',
    kind: 'sketch',
    pts: [{ lat: 16.467, lng: 107.587 }, { lat: 16.468, lng: 107.588 }],
    ring: [
      [107.587, 16.467],
      [107.588, 16.467],
      [107.588, 16.468],
      [107.587, 16.468],
      [107.587, 16.467]
    ],
    color: '#14b8a6',
    weight: 2
  }
];
const roundKml = buildKml(toSketchItems(roundItems));
const roundPack = sketchShapesFromKml(roundKml);
assert.equal(roundPack.shapes.length, roundItems.length, 'round-trip đủ số hình');
console.log('kml sketch round-trip ok', roundPack.shapes.length);
