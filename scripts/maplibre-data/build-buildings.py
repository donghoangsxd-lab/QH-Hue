#!/usr/bin/env python3
"""
Tòa nhà GBA + chiều cao → PMTiles `buildings3d.<hash>.pmtiles` cho fill-extrusion (MapLibre).

  python3 scripts/maplibre-data/build-buildings.py --out /workspace/qh-build-out/layers [--limit-tiles 40]

Nguồn (chỉ đọc):
  .cache/layer-src/gba/buildings.pmtiles   (GCS gba/buildings.pmtiles — tải bằng fetch-layer-sources.mjs --only gba)
  public/data/gba/bldg-hf.bin (GBH2)       chiều cao mét, nhà gần nhất trong ~23 m — cùng quy tắc bldgHeight.js
  public/data/gba/bldg-overrides.geojson   (labelFloors/minArea → số tầng công bố; parts → khối đế/tháp)
  public/data/gba/bldg-missing.geojson     (96 dấu chân bổ sung)
  public/data/gba/cemetery-mask.geojson    (ẩn mộ: cờ mo=1, không xóa feature)

Các bước: giải mã mọi tile z16 → ghép các mảnh trùng ở rìa tile (buffer) thành 1 nhà → gắn chiều cao,
số tầng, nhóm tầng → NDJSON → tippecanoe (z13–16). Không đụng GCS ghi, không in GeoJSON thô.
Layer: bldg (đa giác), parts (khối đế/tháp từ overrides), thieu (dấu chân bổ sung).
Thuộc tính bldg: id (chuỗi, promoteId), c (nhóm cũ 0–3), h (m, bước 0,5; thiếu = không có điểm GBA ≤23 m → dùng 4 m),
  tang (số tầng: công bố thắng round(h/4)), fc (nhóm tầng 0–3 như floorClassIndex), dt (m²), zn=1 (tầng lấy từ vùng overrides),
  ov (id vùng overrides có parts), mo=1 (mộ cần ẩn theo cemetery-mask).
Chỉnh sửa số tầng của người dùng (Apps Script API) KHÔNG nằm trong tile — style áp dụng khi chạy.
"""
import gzip, argparse, glob, json, math, os, struct, subprocess, sys, time, hashlib
from multiprocessing import Pool
import numpy as np
import shapely
from shapely.geometry import Polygon, shape, mapping
from shapely.strtree import STRtree
from pmtiles.reader import all_tiles, MmapSource
import mapbox_vector_tile as mvt
from scipy.spatial import cKDTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
GBA = os.path.join(ROOT, 'public', 'data', 'gba')
SRC = os.path.join(ROOT, '.cache', 'layer-src', 'gba', 'buildings.pmtiles')
Z = 16
N = 1 << Z
EXT = 4096
UNITS = N * EXT           # số đơn vị toàn cầu ở z16
EDGE = 96                 # buffer tippecanoe (5/256*4096 = 80) + dự phòng
FLOOR_H = 4
HEIGHT_LIM = 160          # = bldgHeight.js

def g2lonlat(gx, gy):
    lon = gx / UNITS * 360.0 - 180.0
    n = math.pi - 2.0 * math.pi * gy / UNITS
    lat = np.degrees(np.arctan(np.sinh(n)))
    return lon, lat

def decode_tile(args):
    zxy, data = args
    tx, ty = zxy
    out = []
    if data[:2] == b"\x1f\x8b": data = gzip.decompress(data)
    t = mvt.decode(data, default_options={'y_coord_down': True})
    lay = t.get('gba')
    if not lay:
        return out
    for f in lay['features']:
        g = f['geometry']
        polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']] if g['type'] == 'Polygon' else []
        c = int(f['properties'].get('c', 0))
        for poly in polys:
            rings = [np.asarray(r, dtype=np.int64) + np.array([tx * EXT, ty * EXT]) for r in poly]
            if len(rings[0]) < 4:
                continue
            allp = rings[0]
            lx, ly = allp[:, 0] - tx * EXT, allp[:, 1] - ty * EXT
            edge = lx.min() <= EDGE or lx.max() >= EXT - EDGE or ly.min() <= EDGE or ly.max() >= EXT - EDGE
            try:
                p = Polygon(rings[0], rings[1:])
            except Exception:
                continue
            if not p.is_valid:
                p = shapely.make_valid(p)
            out.append((shapely.to_wkb(p), c, bool(edge), tx, ty))
    return out

def load_tiles(limit):
    f = open(SRC, 'rb')
    tiles = []
    for (z, x, y), data in all_tiles(MmapSource(f)):
        if z == Z:
            tiles.append(((x, y), data))
            if limit and len(tiles) >= limit:
                break
    return tiles

def merge_fragments(frags):
    """frags: [(geom, c, edge, tx, ty)] → danh sách (geom, c, tx, ty) đã ghép mảnh trùng ở rìa."""
    interior = [(shapely.from_wkb(w), c, tx, ty) for (w, c, e, tx, ty) in frags if not e]
    edge = [(shapely.from_wkb(w), c, tx, ty) for (w, c, e, tx, ty) in frags if e]
    geoms = [e[0] for e in edge]
    tree = STRtree(geoms)
    parent = list(range(len(edge)))
    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    li, ri = tree.query(geoms, predicate='intersects')
    BUF = 80  # buffer tippecanoe mặc định: 5 / 256 * 4096
    def tbox(tx, ty):
        return shapely.box(tx * EXT - BUF, ty * EXT - BUF, (tx + 1) * EXT + BUF, (ty + 1) * EXT + BUF)
    for a, b in zip(li, ri):
        ta, tb = (edge[a][2], edge[a][3]), (edge[b][2], edge[b][3])
        if a >= b or ta == tb or abs(ta[0] - tb[0]) > 1 or abs(ta[1] - tb[1]) > 1:
            continue
        # hai mảnh của CÙNG 1 nhà: phần mỗi mảnh nằm trong khung (tile + buffer) của tile kia phải trùng nhau
        a_in = geoms[a].intersection(tbox(*tb)); b_in = geoms[b].intersection(tbox(*ta))
        m = min(a_in.area, b_in.area)
        if m > 0 and a_in.intersection(b_in).area >= 0.7 * m:
            parent[find(a)] = find(b)
    groups = {}
    for i in range(len(edge)):
        groups.setdefault(find(i), []).append(i)
    merged = []
    for idxs in groups.values():
        if len(idxs) == 1:
            merged.append(edge[idxs[0]])
        else:
            u = shapely.union_all([geoms[i] for i in idxs])
            first = min(idxs, key=lambda i: (edge[i][2], edge[i][3]))
            merged.append((u, edge[first][1], edge[first][2], edge[first][3]))
    return interior + merged, {'fragments': len(frags), 'edgeFragments': len(edge), 'edgeClusters': len(groups), 'mergedAway': len(edge) - len(groups)}

def parse_hf():
    b = open(os.path.join(GBA, 'bldg-hf.bin'), 'rb').read()
    assert b[:4] == b'GBH2'
    tiles = struct.unpack_from('<I', b, 4)[0]
    rec0 = 12 + tiles * 12
    gx, gy, hh = [], [], []
    for i in range(tiles):
        key, start, count = struct.unpack_from('<III', b, 12 + i * 12)
        tx, ty = divmod(key, 65536)
        arr = np.frombuffer(b, dtype='<u2', count=count * 4, offset=rec0 + start * 8).reshape(count, 4)
        gx.append(tx * EXT + arr[:, 0].astype(np.int64)); gy.append(ty * EXT + arr[:, 1].astype(np.int64)); hh.append(arr[:, 2] / 2.0)
    return np.concatenate(gx), np.concatenate(gy), np.concatenate(hh), tiles

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--limit-tiles', type=int, default=0)
    ap.add_argument('--no-tippecanoe', action='store_true')
    a = ap.parse_args()
    t0 = time.time()
    os.makedirs(a.out, exist_ok=True)
    tmp = os.path.join(a.out, '.tmp'); os.makedirs(tmp, exist_ok=True)
    rep = {}

    tiles = load_tiles(a.limit_tiles)
    rep['tilesZ16'] = len(tiles)
    with Pool(8) as p:
        frags = [x for part in p.imap(decode_tile, tiles, chunksize=16) for x in part]
    rep['fragmentsDecoded'] = len(frags)
    bl, mrep = merge_fragments(frags)
    rep.update(mrep); rep['buildings'] = len(bl)
    del frags

    # toạ độ đỉnh trung bình (hệ toàn cầu) như gbaLayer.loadTile: trung bình các đỉnh vòng ngoài
    n = len(bl)
    mx = np.empty(n); my = np.empty(n)
    for i, (g, *_r) in enumerate(bl):
        pg = g if g.geom_type == 'Polygon' else max(g.geoms, key=lambda q: q.area)
        co = np.asarray(pg.exterior.coords)
        mx[i] = co[:, 0].mean(); my[i] = co[:, 1].mean()
    hx, hy, hh, hf_tiles = parse_hf()
    tree = cKDTree(np.c_[hx, hy])
    d, idx = tree.query(np.c_[mx, my], distance_upper_bound=HEIGHT_LIM)
    ok = np.isfinite(d)
    h = np.where(ok, hh[np.minimum(idx, len(hh) - 1)], np.nan)
    rep['heightRecords'] = int(len(hh)); rep['heightMatched'] = int(ok.sum()); rep['heightMissing'] = int((~ok).sum())
    lon, lat = g2lonlat(mx, my)

    # diện tích m² như footprintAreaM2 (vòng ngoài)
    area = np.empty(n)
    for i, (g, *_r) in enumerate(bl):
        pg = g if g.geom_type == 'Polygon' else max(g.geoms, key=lambda q: q.area)
        co = np.asarray(pg.exterior.coords)
        lo, la = g2lonlat(co[:, 0], co[:, 1])
        mlng = 111320 * math.cos(math.radians(la[0])); mlat = 110540
        X = lo * mlng; Y = la * mlat
        area[i] = abs(np.sum(X[:-1] * Y[1:] - X[1:] * Y[:-1])) / 2.0
    # vùng overrides
    ov = json.load(open(os.path.join(GBA, 'bldg-overrides.geojson')))
    published = np.full(n, np.nan); ovid = np.array([''] * n, dtype=object)
    for f in ov['features']:
        pr = f['properties']; geom = f.get('geometry')
        if not geom:
            continue
        polys = [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates'] if geom['type'] == 'MultiPolygon' else []
        floors = float(pr.get('labelFloors') or 0); mina = float(pr.get('minArea') or 0)
        for poly in polys:
            inside = shapely.contains_xy(Polygon(poly[0]), lon, lat)
            if floors > 0:
                m = inside & (area >= mina) if mina else inside
                published = np.where(m & (np.isnan(published) | (floors > published)), floors, published)
            if pr.get('parts'):
                ovid = np.where(inside & (ovid == ''), pr.get('id', ''), ovid)
    tang = np.full(n, 0, dtype=np.int64)
    zn = ~np.isnan(published)
    from_h = np.where(np.isnan(h), 0, np.maximum(1, np.round(np.nan_to_num(h) / FLOOR_H)))
    tang = np.where(zn, np.maximum(1, np.round(np.nan_to_num(published))), from_h).astype(int)
    fc = np.where(tang <= 2, 0, np.where(tang <= 5, 1, np.where(tang <= 10, 2, 3)))
    # mộ
    cem = json.load(open(os.path.join(GBA, 'cemetery-mask.geojson')))
    mo = np.zeros(n, dtype=bool)
    if cem.get('enabled') is not False:
        maxA = float(cem.get('maxAreaM2') or 60); maxH = float(cem.get('maxHeightM') or 3.5)
        lowH = float(cem.get('lowHeightM') or 2.5); slopeA = float(cem.get('slopeAreaM2') or 180)
        inz = np.zeros(n, dtype=bool); loose = np.zeros(n, dtype=bool)
        for f in cem['features']:
            geom = f.get('geometry')
            if not geom: continue
            polys = [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates'] if geom['type'] == 'MultiPolygon' else []
            for poly in polys:
                if not poly or len(poly[0]) < 3: continue
                m = shapely.contains_xy(Polygon(poly[0], [r for r in poly[1:] if len(r) >= 3]), lon, lat)
                inz |= m
                if (f.get('properties') or {}).get('src') == 'slope': loose |= m
        hv = np.nan_to_num(h, nan=1e9)
        cap = np.where(loose & (hv <= lowH), slopeA, maxA)
        mo = inz & ~np.isnan(h) & (hv <= maxH) & (area < cap)
    rep['grave_hidden_flag'] = int(mo.sum()); rep['zoneFloors'] = int(zn.sum())

    nd = os.path.join(tmp, 'buildings3d.ndjson')
    counter = {}
    cnt = {'bldg': 0, 'parts': 0, 'thieu': 0}
    with open(nd, 'w') as fo:
        for i, (g, c, tx, ty) in enumerate(bl):
            k = counter.get((tx, ty), 0); counter[(tx, ty)] = k + 1
            coords = None
            gg = [g] if g.geom_type == 'Polygon' else list(g.geoms)
            polys = []
            for pg in gg:
                if pg.is_empty or pg.geom_type != 'Polygon': continue
                rings = [pg.exterior] + list(pg.interiors)
                polys.append([[[round(v, 7) for v in pt] for pt in zip(*[arr.tolist() for arr in g2lonlat(np.asarray(r.coords)[:, 0], np.asarray(r.coords)[:, 1])])] for r in rings])
            if not polys: continue
            geom = {'type': 'Polygon', 'coordinates': polys[0]} if len(polys) == 1 else {'type': 'MultiPolygon', 'coordinates': polys}
            pr = {'id': f'b{tx}_{ty}_{k}', 'c': int(c), 'tang': int(tang[i]), 'fc': int(fc[i]), 'dt': int(round(area[i]))}
            if not np.isnan(h[i]): pr['h'] = float(h[i])
            if zn[i]: pr['zn'] = 1
            if ovid[i]: pr['ov'] = str(ovid[i])
            if mo[i]: pr['mo'] = 1
            fo.write(json.dumps({'type': 'Feature', 'tippecanoe': {'layer': 'bldg', 'minzoom': 13}, 'properties': pr, 'geometry': geom}, separators=(',', ':')) + '\n')
            cnt['bldg'] += 1
        for f in ov['features']:
            pr0 = f['properties']
            for j, part in enumerate(pr0.get('parts') or []):
                pr = {'id': f"ov_{pr0.get('id')}_{j}", 'ov': pr0.get('id'), 'role': part.get('role'), 'tang': part.get('floors'),
                      'h': part.get('height'), 'h0': part.get('min_height') or 0, 'ten': pr0.get('name')}
                pr = {k: v for k, v in pr.items() if v is not None}
                fo.write(json.dumps({'type': 'Feature', 'tippecanoe': {'layer': 'parts', 'minzoom': 13}, 'properties': pr, 'geometry': part['geometry']}, separators=(',', ':')) + '\n')
                cnt['parts'] += 1
        ms = json.load(open(os.path.join(GBA, 'bldg-missing.geojson')))
        for j, f in enumerate(ms['features']):
            p0 = f.get('properties') or {}
            pr = {'id': f'miss_{j}', 'src': p0.get('src'), 'dt': p0.get('areaM2'), 'phuong': p0.get('ward')}
            pr = {k: v for k, v in pr.items() if v is not None}
            fo.write(json.dumps({'type': 'Feature', 'tippecanoe': {'layer': 'thieu', 'minzoom': 13}, 'properties': pr, 'geometry': f['geometry']}, separators=(',', ':')) + '\n')
            cnt['thieu'] += 1
    rep['featuresIn'] = cnt
    rep['attrs'] = {'bldg': ['id', 'c', 'h', 'tang', 'fc', 'dt', 'zn', 'ov', 'mo'], 'parts': ['id', 'ov', 'role', 'tang', 'h', 'h0', 'ten'], 'thieu': ['id', 'src', 'dt', 'phuong']}
    rep['prepSeconds'] = round(time.time() - t0)
    if not a.no_tippecanoe:
        raw = os.path.join(a.out, 'buildings3d.raw.pmtiles')
        cmd = ['tippecanoe', '-o', raw, '--force', '--read-parallel', f'--temporary-directory={tmp}', '--minimum-zoom=13', '--maximum-zoom=16',
               '--drop-smallest-as-needed', '--extend-zooms-if-still-dropping', '--maximum-tile-bytes=2500000', '--no-feature-limit',
               '--simplify-only-low-zooms', '--no-tiny-polygon-reduction-at-maximum-zoom', '--attribute-type=c:int',
               '--attribution=Global Building Atlas, TUM; footprints Google, Microsoft, OpenStreetMap; CC BY-NC 4.0, ODbL',
               '--description=Tòa nhà TP. Huế: bldg (h, tang, fc), parts (đế/tháp), thieu; promoteId=id', nd]
        r = subprocess.run(cmd, capture_output=True, text=True)
        open(os.path.join(a.out, 'buildings3d.tippecanoe.log'), 'w').write(r.stdout + r.stderr)
        if r.returncode: sys.exit('tippecanoe failed: ' + (r.stdout + r.stderr)[-1500:])
        h1 = hashlib.sha1(open(raw, 'rb').read()).hexdigest()[:12]
        for old in glob.glob(os.path.join(a.out, 'buildings3d.*.pmtiles')):
            if old != raw: os.remove(old)
        dest = os.path.join(a.out, f'buildings3d.{h1}.pmtiles'); os.replace(raw, dest)
        rep['file'] = os.path.basename(dest); rep['bytes'] = os.path.getsize(dest); rep['mb'] = round(rep['bytes'] / 1048576, 1)
        os.remove(nd)
    rep['totalSeconds'] = round(time.time() - t0)
    json.dump(rep, open(os.path.join(a.out, 'buildings3d-build.json'), 'w'), indent=2, ensure_ascii=False)
    print(json.dumps(rep, indent=2, ensure_ascii=False))

if __name__ == '__main__':
    main()
