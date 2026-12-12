#!/usr/bin/env python3
"""
Build buildings-vt.pmtiles with fc (floor class 0-3) and f (floor count) properties.
Input:  C:/Users/User/AppData/Local/Temp/buildings-orig.pmtiles (z13-16, property c=percentile)
Output: public/data/gba/buildings-vt-{hash8}.pmtiles

Usage: C:/Users/User/miniconda3/python.exe scripts/build-gba-vt.py
"""

import gzip, io, json, math, os, struct, hashlib, sys, time

ROOT      = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORIG_PATH = r'C:\Users\User\AppData\Local\Temp\buildings-orig.pmtiles'
HF_PATH   = os.path.join(ROOT, 'public', 'data', 'gba', 'bldg-hf.bin')
OVR_PATH  = os.path.join(ROOT, 'public', 'data', 'gba', 'bldg-overrides.geojson')
OUT_DIR   = os.path.join(ROOT, 'public', 'data', 'gba')

FLOOR_HEIGHT_M = 4


# ── Protobuf varint helpers ──────────────────────────────────────────────────

def read_varint(buf, pos):
    result, shift = 0, 0
    while True:
        b = buf[pos]; pos += 1
        result |= (b & 0x7F) << shift
        if not (b & 0x80): break
        shift += 7
    return result, pos


def write_varint(v):
    out = []
    while v > 0x7F:
        out.append((v & 0x7F) | 0x80)
        v >>= 7
    out.append(v & 0x7F)
    return bytes(out)


def write_field_varint(fnum, v):
    return write_varint((fnum << 3) | 0) + write_varint(v)


def write_field_bytes(fnum, data):
    return write_varint((fnum << 3) | 2) + write_varint(len(data)) + data


def write_field_string(fnum, s):
    return write_field_bytes(fnum, s.encode('utf-8'))


# ── MVT low-level parser ─────────────────────────────────────────────────────

def parse_fields(buf):
    """Yield (field_num, wire_type, raw_value) for each field in a protobuf message."""
    pos, n = 0, len(buf)
    while pos < n:
        tag, pos = read_varint(buf, pos)
        fnum  = tag >> 3
        wtype = tag & 7
        if wtype == 0:
            val, pos = read_varint(buf, pos)
            yield fnum, 0, val
        elif wtype == 2:
            length, pos = read_varint(buf, pos)
            yield fnum, 2, buf[pos:pos + length]
            pos += length
        elif wtype == 1:
            yield fnum, 1, buf[pos:pos + 8]; pos += 8
        elif wtype == 5:
            yield fnum, 5, buf[pos:pos + 4]; pos += 4
        else:
            break


# ── Coordinate conversion ────────────────────────────────────────────────────

def tile_px_to_wgs84(px, py, tx, ty, tz, extent=4096):
    n = 2 ** tz
    lng = ((tx + px / extent) / n) * 360 - 180
    t = math.pi * (1 - 2 * (ty + py / extent) / n)
    lat = math.degrees(math.atan(math.sinh(t)))
    return lng, lat


# ── Height index ─────────────────────────────────────────────────────────────

def load_height_index(path):
    """Load GBH2 binary height index → closure lookup(lng, lat) → metres."""
    with open(path, 'rb') as f:
        buf = f.read()
    if buf[:4] != b'GBH2':
        raise ValueError('wrong magic in bldg-hf.bin')
    ntiles = struct.unpack_from('<I', buf, 4)[0]
    table = {}
    p = 12
    for _ in range(ntiles):
        key   = struct.unpack_from('<I', buf, p)[0]
        start = struct.unpack_from('<I', buf, p + 4)[0]
        count = struct.unpack_from('<I', buf, p + 8)[0]
        table[key] = (start, count)
        p += 12
    rec0  = 12 + ntiles * 12
    H2MAX = 160 * 160

    def lookup(lng, lat):
        n = 65536
        xf = ((lng + 180) / 360) * n
        s  = math.sin(lat * math.pi / 180)
        yf = (1 - math.log((1 + s) / (1 - s)) / (2 * math.pi)) * n / 2
        x, y   = int(xf), int(yf)
        cx, cy = int((xf - x) * 4096), int((yf - y) * 4096)
        gx, gy = x * 4096 + cx, y * 4096 + cy
        best_d, best_h = H2MAX, None
        for dx in range(-1, 2):
            for dy in range(-1, 2):
                tx2, ty2 = x + dx, y + dy
                k = tx2 * 65536 + ty2
                if k not in table: continue
                start, count = table[k]
                base = rec0 + start * 8
                for i in range(count):
                    o   = base + i * 8
                    rx  = struct.unpack_from('<H', buf, o)[0]
                    ry  = struct.unpack_from('<H', buf, o + 2)[0]
                    h2  = struct.unpack_from('<H', buf, o + 4)[0]
                    fdx = tx2 * 4096 + rx - gx
                    fdy = ty2 * 4096 + ry - gy
                    d   = fdx * fdx + fdy * fdy
                    if d < best_d:
                        best_d, best_h = d, h2 / 2
        return best_h

    return lookup


# ── Floor overrides ───────────────────────────────────────────────────────────

def load_overrides(path):
    with open(path, 'r', encoding='utf-8') as f:
        fc = json.load(f)
    zones = []
    for feat in fc.get('features', []):
        floors = float(feat.get('properties', {}).get('labelFloors', 0) or 0)
        if not (floors > 0): continue
        geom = feat.get('geometry')
        if not geom: continue
        min_area = float(feat.get('properties', {}).get('minArea', 0) or 0)
        t = geom.get('type')
        if t == 'Polygon':
            polys = [geom['coordinates']]
        elif t == 'MultiPolygon':
            polys = geom['coordinates']
        else:
            continue
        zones.append({'floors': floors, 'minArea': min_area, 'polys': polys})
    return zones


def point_in_ring(lng, lat, ring):
    inside = False
    n = len(ring)
    for i in range(n):
        j = (i - 1) % n
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > lat) != (yj > lat):
            if lng < ((xj - xi) * (lat - yi) / (yj - yi) + xi):
                inside = not inside
    return inside


def zone_floors(lng, lat, overrides):
    best = None
    for z in overrides:
        for poly in z['polys']:
            if poly and point_in_ring(lng, lat, poly[0]):
                if best is None or z['floors'] > best:
                    best = z['floors']
    return best


# ── Floor classification ──────────────────────────────────────────────────────

def floor_class_from_height(h, pub_floors=None):
    if pub_floors and pub_floors > 0:
        f = max(1, round(pub_floors))
    elif h and h > 0:
        f = max(1, round(h / FLOOR_HEIGHT_M))
    else:
        return 0, 1  # default: 1-2 floors
    if f <= 2:  return 0, f
    if f <= 5:  return 1, f
    if f <= 10: return 2, f
    return 3, f


# ── First polygon ring decoder ────────────────────────────────────────────────

def decode_geom_first_ring(geom_bytes):
    """Decode MVT geometry commands, return first polygon ring as [(px, py), ...]."""
    cmds = []
    pos, n = 0, len(geom_bytes)
    while pos < n:
        v, pos = read_varint(geom_bytes, pos)
        cmds.append(v)
    ring = []
    cx, cy = 0, 0
    i = 0
    first_ring_done = False
    while i < len(cmds) and not first_ring_done:
        cmd_int = cmds[i]; i += 1
        cmd_id  = cmd_int & 7
        count   = cmd_int >> 3
        if cmd_id == 1:  # MoveTo
            for _ in range(count):
                dx = (cmds[i] >> 1) ^ -(cmds[i] & 1); i += 1
                dy = (cmds[i] >> 1) ^ -(cmds[i] & 1); i += 1
                cx += dx; cy += dy
                ring = [(cx, cy)]
        elif cmd_id == 2:  # LineTo
            for _ in range(count):
                dx = (cmds[i] >> 1) ^ -(cmds[i] & 1); i += 1
                dy = (cmds[i] >> 1) ^ -(cmds[i] & 1); i += 1
                cx += dx; cy += dy
                ring.append((cx, cy))
        elif cmd_id == 7:  # ClosePath
            first_ring_done = True
    return ring or None


# ── Fast tile patch (z13-z15): rename c→fc, add estimated f ──────────────────

FC_TO_F_EST = {0: 1, 1: 3, 2: 7, 3: 12}  # fc → estimated floors


def fast_patch_layer(layer_buf):
    """
    For z13-z15: quickly rename 'c' → 'fc' in-place, add 'f' as estimated floors.
    Assumes 'c' is the only property (the standard GBA tippecanoe output).
    Returns modified layer bytes.
    """
    # Parse minimal layer fields
    extent = 4096
    keys_found = []
    values_raw = []
    features_raw = []
    other_fields = []

    for fnum, wtype, val in parse_fields(layer_buf):
        if   fnum == 1  and wtype == 2: other_fields.append((fnum, wtype, val))
        elif fnum == 15 and wtype == 0: other_fields.append((fnum, wtype, val))
        elif fnum == 5  and wtype == 0:
            extent = val; other_fields.append((fnum, wtype, val))
        elif fnum == 3  and wtype == 2: keys_found.append(val.decode('utf-8', errors='replace'))
        elif fnum == 4  and wtype == 2: values_raw.append(val)
        elif fnum == 2  and wtype == 2: features_raw.append(val)

    # Only supports single-key 'c' layers; fallback to full processing otherwise
    if len(keys_found) != 1 or keys_found[0] != 'c':
        return None  # signal caller to use full path

    # Build new keys: ['fc', 'f']
    fc_key_idx = 0  # 'fc'
    f_key_idx  = 1  # 'f'

    # Keep existing values (fc index = same old c value index), add f values
    new_values_raw = list(values_raw)
    val_index: dict = {v: i for i, v in enumerate(new_values_raw)}

    def get_or_add(v_bytes):
        idx = val_index.get(v_bytes)
        if idx is None:
            idx = len(new_values_raw)
            new_values_raw.append(v_bytes)
            val_index[v_bytes] = idx
        return idx

    def uint_v(v): return write_field_varint(5, max(0, v))

    # Decode the actual integer value for each existing value entry
    # (needed to look up estimated f from the actual fc integer 0-3)
    def decode_uint_value(v_bytes):
        for fnum, wtype, v in parse_fields(v_bytes):
            if fnum == 4: return v        # int_value (sint64)
            if fnum == 5: return v        # uint_value
            if fnum == 6: return (v >> 1) ^ -(v & 1)  # sint_value
        return 0

    actual_fc = [decode_uint_value(v) for v in new_values_raw]  # value_idx → actual int

    # Pre-cache f value indices for all fc classes (fc ∈ 0..3)
    f_vidx = {fc: get_or_add(uint_v(FC_TO_F_EST.get(fc, 1))) for fc in range(4)}

    # Process each feature: tags [0, c_val_idx] → [0, c_val_idx (=fc_val_idx), 1, f_val_idx]
    new_features_raw = []
    for feat_buf in features_raw:
        feat_id = feat_type = feat_geom = None
        feat_tags = []

        for ff, fw, fv in parse_fields(feat_buf):
            if   ff == 1 and fw == 0: feat_id   = fv
            elif ff == 3 and fw == 0: feat_type  = fv
            elif ff == 4 and fw == 2: feat_geom  = fv
            elif ff == 2 and fw == 2:
                tp = 0
                while tp < len(fv):
                    t, tp = read_varint(fv, tp)
                    feat_tags.append(t)
            elif ff == 2 and fw == 0: feat_tags.append(fv)

        # feat_tags = [0, c_val_idx] → map to [fc_key=0, same_val, f_key=1, f_val_idx]
        c_val_idx = feat_tags[1] if len(feat_tags) >= 2 else 0
        # Decode actual fc integer (0-3) so we pick the right estimated f
        fc_int = int(actual_fc[c_val_idx]) if c_val_idx < len(actual_fc) else 0
        fc_int = max(0, min(3, fc_int))
        new_tags = [fc_key_idx, c_val_idx, f_key_idx, f_vidx[fc_int]]

        parts = []
        if feat_id   is not None: parts.append(write_field_varint(1, feat_id))
        tags_bytes = b''.join(write_varint(t) for t in new_tags)
        parts.append(write_field_bytes(2, tags_bytes))
        if feat_type is not None: parts.append(write_field_varint(3, feat_type))
        if feat_geom is not None: parts.append(write_field_bytes(4, feat_geom))
        new_features_raw.append(b''.join(parts))

    out = io.BytesIO()
    for fnum, wtype, val in other_fields:
        if wtype == 0:
            out.write(write_varint((fnum << 3) | 0)); out.write(write_varint(val))
        else:
            out.write(write_field_bytes(fnum, val))
    for feat in new_features_raw:
        out.write(write_field_bytes(2, feat))
    for k in ('fc', 'f'):
        out.write(write_field_string(3, k))
    for v in new_values_raw:
        out.write(write_field_bytes(4, v))
    return out.getvalue()


def fast_patch_tile(tile_raw):
    """Patch a whole tile using fast_patch_layer for all 'gba' layers."""
    out_parts = []
    for fnum, wtype, val in parse_fields(tile_raw):
        if fnum == 3 and wtype == 2:
            layer_name = None
            for lf, lw, lv in parse_fields(val):
                if lf == 1 and lw == 2:
                    layer_name = lv.decode('utf-8', errors='replace'); break
            if layer_name == 'gba':
                patched = fast_patch_layer(val)
                if patched is not None:
                    val = patched
        if wtype == 0:
            out_parts.append(write_varint((fnum << 3) | 0) + write_varint(val))
        elif wtype == 2:
            out_parts.append(write_field_bytes(fnum, val))
        elif wtype == 1:
            out_parts.append(write_varint((fnum << 3) | 1) + val)
        elif wtype == 5:
            out_parts.append(write_varint((fnum << 3) | 5) + val)
    return b''.join(out_parts)


# ── MVT tile transform ────────────────────────────────────────────────────────

def process_tile_raw(tile_raw, tz, tx, ty, height_lookup, overrides, height_cache):
    """
    Patch raw (uncompressed) MVT bytes: add fc+f to each feature in 'gba' layer.
    height_cache: shared dict {(lng_r3, lat_r3): (fc, f)} for deduplication across tiles.
    Returns modified MVT bytes.
    """
    out_parts = []
    for fnum, wtype, val in parse_fields(tile_raw):
        if fnum == 3 and wtype == 2:
            # It's a Layer message
            layer_name = None
            for lf, lw, lv in parse_fields(val):
                if lf == 1 and lw == 2:
                    layer_name = lv.decode('utf-8', errors='replace')
                    break
            if layer_name == 'gba':
                val = process_gba_layer(val, tz, tx, ty, height_lookup, overrides, height_cache)
        if wtype == 0:
            out_parts.append(write_varint((fnum << 3) | 0) + write_varint(val))
        elif wtype == 2:
            out_parts.append(write_field_bytes(fnum, val))
        elif wtype == 1:
            out_parts.append(write_varint((fnum << 3) | 1) + val)
        elif wtype == 5:
            out_parts.append(write_varint((fnum << 3) | 5) + val)
    return b''.join(out_parts)


def process_gba_layer(layer_buf, tz, tx, ty, height_lookup, overrides, height_cache):
    """
    Parse 'gba' layer, add fc+f to each feature, remove old 'c'.
    Uses height_cache dict for dedup across tiles.
    """
    extent = 4096
    keys, values_raw, features_raw, other_fields = [], [], [], []

    for fnum, wtype, val in parse_fields(layer_buf):
        if   fnum == 1  and wtype == 2: other_fields.append((fnum, wtype, val))  # name
        elif fnum == 15 and wtype == 0: other_fields.append((fnum, wtype, val))  # version
        elif fnum == 5  and wtype == 0:
            extent = val
            other_fields.append((fnum, wtype, val))                              # extent
        elif fnum == 3  and wtype == 2: keys.append(val.decode('utf-8', errors='replace'))
        elif fnum == 4  and wtype == 2: values_raw.append(val)
        elif fnum == 2  and wtype == 2: features_raw.append(val)

    # Build new keys list: remove 'c', add 'fc' and 'f'
    c_key_idx  = next((i for i, k in enumerate(keys) if k == 'c'), -1)
    new_keys   = [k for k in keys if k != 'c']
    fc_key_idx = len(new_keys); new_keys.append('fc')
    f_key_idx  = len(new_keys); new_keys.append('f')

    # Keep existing values; add new ones via hash-dict (O(1) dedup)
    new_values_raw = list(values_raw)
    val_index: dict = {v: i for i, v in enumerate(new_values_raw)}

    def get_or_add_value(v_bytes):
        idx = val_index.get(v_bytes)
        if idx is None:
            idx = len(new_values_raw)
            new_values_raw.append(v_bytes)
            val_index[v_bytes] = idx
        return idx

    # Encode integer as uint_value (field 5) in an MVT Value message
    def uint_value(v): return write_field_varint(5, max(0, v))

    # Pre-build value indices for fc=0..3 and common f values
    fc_vidx = [get_or_add_value(uint_value(i)) for i in range(4)]
    f_vidx_cache: dict = {}

    def f_value_idx(f_int):
        if f_int not in f_vidx_cache:
            f_vidx_cache[f_int] = get_or_add_value(uint_value(f_int))
        return f_vidx_cache[f_int]

    # Build old-key → new-key-index remap (all keys except 'c')
    key_remap = {}
    for old_i, k in enumerate(keys):
        if k == 'c': continue
        new_i = new_keys.index(k)
        key_remap[old_i] = new_i

    # Process each feature
    new_features_raw = []
    for feat_buf in features_raw:
        feat_id = feat_type = feat_geom = None
        feat_tags = []

        for ff, fw, fv in parse_fields(feat_buf):
            if   ff == 1 and fw == 0: feat_id   = fv
            elif ff == 3 and fw == 0: feat_type  = fv
            elif ff == 4 and fw == 2: feat_geom  = fv
            elif ff == 2 and fw == 2:
                tp = 0
                while tp < len(fv):
                    t, tp = read_varint(fv, tp)
                    feat_tags.append(t)
            elif ff == 2 and fw == 0: feat_tags.append(fv)

        # Compute centroid → WGS84 → height lookup (cached)
        fc, f = 0, 1
        if feat_geom:
            ring = decode_geom_first_ring(feat_geom)
            if ring:
                n = len(ring)
                px = sum(p[0] for p in ring) / n
                py = sum(p[1] for p in ring) / n
                lng, lat = tile_px_to_wgs84(px, py, tx, ty, tz, extent)
                key = (round(lng, 3), round(lat, 3))
                cached = height_cache.get(key)
                if cached is None:
                    h_pub = zone_floors(lng, lat, overrides)
                    h_m   = height_lookup(lng, lat)
                    cached = floor_class_from_height(h_m, h_pub)
                    height_cache[key] = cached
                fc, f = cached

        # Remap old tags (skip c), then append fc + f
        new_tags = []
        i = 0
        while i < len(feat_tags) - 1:
            k_idx = feat_tags[i]; v_idx = feat_tags[i + 1]; i += 2
            new_k = key_remap.get(k_idx)
            if new_k is not None:
                new_tags.append(new_k)
                new_tags.append(v_idx)
        new_tags += [fc_key_idx, fc_vidx[fc], f_key_idx, f_value_idx(f)]

        # Re-encode feature
        parts = []
        if feat_id   is not None: parts.append(write_field_varint(1, feat_id))
        tags_bytes = b''.join(write_varint(t) for t in new_tags)
        parts.append(write_field_bytes(2, tags_bytes))
        if feat_type is not None: parts.append(write_field_varint(3, feat_type))
        if feat_geom is not None: parts.append(write_field_bytes(4, feat_geom))
        new_features_raw.append(b''.join(parts))

    # Reassemble layer
    out = io.BytesIO()
    for fnum, wtype, val in other_fields:
        if wtype == 0:
            out.write(write_varint((fnum << 3) | 0)); out.write(write_varint(val))
        else:
            out.write(write_field_bytes(fnum, val))
    for feat in new_features_raw:
        out.write(write_field_bytes(2, feat))
    for k in new_keys:
        out.write(write_field_string(3, k))
    for v in new_values_raw:
        out.write(write_field_bytes(4, v))
    return out.getvalue()


# ── PMTiles writer ────────────────────────────────────────────────────────────

def build_pmtiles(tiles_dict, min_zoom, max_zoom, center_lon, center_lat):
    from pmtiles.writer import Writer
    from pmtiles.tile import TileType, Compression
    out_buf = io.BytesIO()
    writer  = Writer(out_buf)
    for tid in sorted(tiles_dict.keys()):
        writer.write_tile(tid, tiles_dict[tid])
    metadata = json.dumps({
        "attribution": "Global Building Atlas (TUM 2025), footprints © Google/Microsoft/OSM — CC BY-NC 4.0, ODbL",
        "description": "GBA dấu chân công trình TP. Huế — fc=nhóm tầng (0=1-2F,1=3-5F,2=6-10F,3=11+F), f=số tầng",
        "type": "overlay",
        "format": "pbf",
        "minzoom": str(min_zoom),
        "maxzoom": str(max_zoom),
    }, ensure_ascii=False)
    header = {
        "tile_type":             TileType.MVT,
        "tile_compression":      Compression.GZIP,
        "internal_compression":  Compression.GZIP,
        "min_zoom": min_zoom, "max_zoom": max_zoom,
        "min_lon_e7": int(107.0 * 1e7), "min_lat_e7": int(16.0  * 1e7),
        "max_lon_e7": int(108.2 * 1e7), "max_lat_e7": int(16.8  * 1e7),
        "center_lon_e7": int(center_lon * 1e7), "center_lat_e7": int(center_lat * 1e7),
        "center_zoom": min(max_zoom, 15),
    }
    writer.finalize(header, metadata)
    return out_buf.getvalue()


# ── Main ──────────────────────────────────────────────────────────────────────

def main():
    t0 = time.time()

    print(f'[{time.strftime("%H:%M:%S")}] Loading height index...', flush=True)
    height_lookup = load_height_index(HF_PATH)

    print(f'[{time.strftime("%H:%M:%S")}] Loading floor overrides...', flush=True)
    overrides = load_overrides(OVR_PATH)
    print(f'  {len(overrides)} override zones', flush=True)

    print(f'[{time.strftime("%H:%M:%S")}] Reading {ORIG_PATH}...', flush=True)
    with open(ORIG_PATH, 'rb') as f:
        orig_data = f.read()
    print(f'  Input: {len(orig_data)/1e6:.1f} MB', flush=True)

    from pmtiles.reader import MemorySource, all_tiles, deserialize_header, zxy_to_tileid
    src    = MemorySource(orig_data)
    header = deserialize_header(src(0, 127))
    min_zoom = header.get('min_zoom', 13)
    max_zoom = header.get('max_zoom', 16)
    print(f'  Zoom range: z{min_zoom}-z{max_zoom}', flush=True)

    # Load all tiles first so we can sort z16-first for cache warmup
    print(f'[{time.strftime("%H:%M:%S")}] Reading all tiles...', flush=True)
    all_tile_list = [(z, x, y, td) for (z, x, y), td in all_tiles(src)]
    print(f'  {len(all_tile_list)} tiles', flush=True)
    # Sort: z16 first, then z15, z14, z13 — so height cache is warmed by fine tiles
    all_tile_list.sort(key=lambda t: -t[0])

    tiles_dict   = {}
    height_cache = {}  # {(lng_r3, lat_r3): (fc, f)} — shared across all tiles
    n_tiles      = 0
    n_cache_miss = 0

    print(f'[{time.strftime("%H:%M:%S")}] Processing tiles...', flush=True)
    print(f'  Strategy: z16=height-index, z13-z15=fast-patch(c→fc)', flush=True)
    for z, x, y, tile_data in all_tile_list:
        if len(tile_data) == 0:
            continue
        try:
            tile_raw = gzip.decompress(tile_data)
        except Exception:
            tile_raw = tile_data

        if z == max_zoom:
            # Accurate fc/f from height index for the finest zoom
            cache_before  = len(height_cache)
            modified_raw  = process_tile_raw(tile_raw, z, x, y, height_lookup, overrides, height_cache)
            n_cache_miss += len(height_cache) - cache_before
        else:
            # Fast patch: rename c→fc, estimate f (z13-z15 coarse zoom)
            modified_raw = fast_patch_tile(tile_raw)

        modified_gz   = gzip.compress(modified_raw, compresslevel=6)
        tid = zxy_to_tileid(z, x, y)
        tiles_dict[tid] = modified_gz
        n_tiles += 1

        if n_tiles % 500 == 0:
            elapsed = time.time() - t0
            print(f'  {n_tiles}/{len(all_tile_list)} tiles, '
                  f'cache={len(height_cache)} unique bldgs, '
                  f'{elapsed:.0f}s', flush=True)

    print(f'[{time.strftime("%H:%M:%S")}] Processed {n_tiles} tiles, '
          f'{len(height_cache)} unique buildings, '
          f'{time.time()-t0:.0f}s elapsed', flush=True)

    print(f'[{time.strftime("%H:%M:%S")}] Writing PMTiles...', flush=True)
    out_bytes = build_pmtiles(tiles_dict, min_zoom, max_zoom, 107.595, 16.464)
    print(f'  Output: {len(out_bytes)/1e6:.1f} MB', flush=True)

    h = hashlib.sha256(out_bytes).hexdigest()[:8]
    out_name = f'buildings-vt-{h}.pmtiles'
    out_path = os.path.join(OUT_DIR, out_name)
    with open(out_path, 'wb') as f:
        f.write(out_bytes)

    elapsed = time.time() - t0
    print(f'[{time.strftime("%H:%M:%S")}] Done! Wrote {out_path}', flush=True)
    print(f'  Elapsed: {elapsed:.0f}s', flush=True)
    print(f'  Hash: {h}', flush=True)
    print(f'', flush=True)
    print(f'  UPLOAD CMD:', flush=True)
    print(f'  gcloud storage cp "{out_path}" gs://hue-infra-data-us/gba/{out_name}', flush=True)
    return out_name, h


if __name__ == '__main__':
    out_name, h = main()
    with open(r'C:\Users\User\AppData\Local\Temp\gba-vt-result.json', 'w') as f:
        json.dump({'name': out_name, 'hash': h}, f)
