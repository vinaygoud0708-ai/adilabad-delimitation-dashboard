"""Split multi-piece mandals into selectable map parts (map/selection only; mandal totals unchanged).

Usage: python scripts/parts.py   -> writes src/data/mandal-parts.json
"""
import json, os
from shapely.geometry import shape, Polygon, mapping

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, '..', 'src', 'data')
# mandal id -> labels for its polygon pieces, ordered west to east
SPLIT = {
    'nirmal-rural': ['Part A (West)', 'Part B (East)'],
    'khanapur': ['Part A (West)', 'Part B (East)'],
    'mavala': ['Part A (West)', 'Part B (East)'],
}

mandals = {f['properties']['id']: f for f in json.load(open(os.path.join(DATA, 'mandals.geojson')))['features']}
villages = json.load(open(os.path.join(DATA, 'villages.geojson')))['features']
vdata = {v['id']: v for v in json.load(open(os.path.join(DATA, 'data.json')))['villages']}

out = {}
for mid, labels in SPLIT.items():
    geom = mandals[mid]['geometry']
    assert geom['type'] == 'MultiPolygon' and len(geom['coordinates']) == len(labels), mid
    pieces = sorted((Polygon(p[0], p[1:]) for p in geom['coordinates']), key=lambda p: p.centroid.x)
    members = [[] for _ in pieces]
    for v in villages:
        if v['properties'].get('m') != mid:
            continue
        s = shape(v['geometry'])
        best = max(range(len(pieces)), key=lambda i: pieces[i].intersection(s).area)
        members[best].append(v['properties']['id'])
    want = {i for i, v in vdata.items() if v['mandalId'] == mid}
    got = {i for m in members for i in m}
    assert got == want, (mid, want ^ got)
    out[mid] = []
    for i, (p, label) in enumerate(zip(pieces, labels)):
        lp = p.representative_point()
        out[mid].append({
            'id': f'{mid}~{chr(65 + i)}',
            'mandalId': mid,
            'label': label,
            'villageIds': sorted(members[i]),
            'population': sum(vdata[x]['population'] for x in members[i]),
            'labelPoint': [round(lp.x, 5), round(lp.y, 5)],
            'bbox': [round(c, 5) for c in p.bounds],
            'geometry': mapping(p),
        })
        print(mid, label, len(members[i]), 'villages', out[mid][-1]['population'])
json.dump(out, open(os.path.join(DATA, 'mandal-parts.json'), 'w'), separators=(',', ':'))
