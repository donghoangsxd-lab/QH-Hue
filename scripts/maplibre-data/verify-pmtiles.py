#!/usr/bin/env python3
"""
Kiểm PMTiles: header (zoom, bbox), số tile theo zoom, theo từng layer × zoom: số feature (mảnh) và số id duy nhất,
thuộc tính (key + mẫu kiểu), tile lớn nhất. Dùng để đối chiếu "vào/ra ở zoom tối đa".

  python3 scripts/maplibre-data/verify-pmtiles.py FILE.pmtiles [...] [--json out.json]
"""
import sys, gzip, json, collections
from multiprocessing import Pool
from pmtiles.reader import MmapSource, all_tiles, Reader
import mapbox_vector_tile as mvt

def work(item):
    (z, x, y), data = item
    raw = gzip.decompress(data) if data[:2] == b'\x1f\x8b' else data
    out = {}
    for ln, layer in mvt.decode(raw).items():
        ids = set(); keys = collections.Counter(); n = 0
        for ft in layer['features']:
            n += 1
            p = ft['properties']; ids.add(p.get('id'))
            for k, v in p.items(): keys[(k, type(v).__name__)] += 1
        out[ln] = (n, ids, keys)
    return z, len(data), out

def verify(path):
    f = open(path, 'rb'); src = MmapSource(f)
    h = Reader(src).header()
    tiles = collections.Counter(); mx = 0
    cnt = collections.defaultdict(int); ids = collections.defaultdict(set); keys = collections.defaultdict(collections.Counter)
    with Pool(8) as p:
        for z, nbytes, out in p.imap_unordered(work, ((k, bytes(v)) for k, v in all_tiles(src)), chunksize=32):
            tiles[z] += 1; mx = max(mx, nbytes)
            for ln, (n, i, k) in out.items():
                cnt[(ln, z)] += n; ids[(ln, z)] |= i; keys[ln].update(k)
    layers = sorted({ln for ln, _ in cnt})
    rep = {'file': path.split('/')[-1], 'zoom': [h['min_zoom'], h['max_zoom']], 'tilesByZoom': dict(sorted(tiles.items())), 'maxTileBytes': mx, 'layers': {}}
    for ln in layers:
        zs = sorted(z for l, z in cnt if l == ln)
        rep['layers'][ln] = {
            'byZoom': {z: {'features': cnt[(ln, z)], 'uniqueIds': len(ids[(ln, z)])} for z in zs},
            'attrs': sorted({f'{k}:{t}' for (k, t) in keys[ln]})}
    return rep

if __name__ == '__main__':
    files = [a for a in sys.argv[1:] if a.endswith('.pmtiles')]
    out = sys.argv[sys.argv.index('--json') + 1] if '--json' in sys.argv else None
    reps = [verify(f) for f in files]
    for r in reps:
        print(json.dumps(r, ensure_ascii=False))
    if out:
        json.dump(reps, open(out, 'w'), ensure_ascii=False, indent=1)
