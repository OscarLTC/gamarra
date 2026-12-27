"""OpenStreetMap (Overpass JSON) -> public/city.json and data/gamarra.json (initial points).
Usage: python -I scripts/prepare_data.py download.json
Never touches data/gamarra.json if it exists: your points live there."""
import json, sys, math, re, os, unicodedata
els = json.load(open(sys.argv[1], encoding='utf8'))['elements']
S, N, W, E = -12.0716, -12.0610, -77.0184, -77.0084
LA0, LO0 = -12.0655, -77.0137
KX = 111320 * math.cos(math.radians(LA0))
xz = lambda a, o: (round((o - LO0) * KX, 1), round((LA0 - a) * 110600, 1))
inside = lambda a, o: S < a < N and W < o < E
FIX = {'Jirón Amèrica': 'Jirón América', 'Centro Comerical Aviacion': 'Centro Comercial Aviación',
       'Jirón Luís Giribaldi': 'Jirón Luis Giribaldi', 'Texitl San Ramon': 'Textil San Ramón', 'C.C: Rodríguez': 'C.C. Rodríguez'}
norm = lambda s: re.sub(r'[^a-z0-9]', '', unicodedata.normalize('NFD', s.lower()).encode('ascii', 'ignore').decode())
number = lambda s: float(m[0]) if (m := re.match(r'[\d.]+', s or '')) else None
GAL = re.compile(r'(galer|c\.\s?c|centro com|mega centro)', re.I)

def inside_polygon(p, r):
    c, j = False, len(r) - 1
    for i in range(len(r)):
        (x, z), (u, v) = r[i], r[j]
        if (z > p[1]) != (v > p[1]) and p[0] < (u - x) * (p[1] - z) / (v - z) + x: c = not c
        j = i
    return c
def edge_distance(p, r):
    b = (1e9, p)
    for i in range(len(r)):
        (x, z), (u, v) = r[i - 1], r[i]
        L = (u - x) ** 2 + (v - z) ** 2 or 1
        t = max(0, min(1, ((p[0] - x) * (u - x) + (p[1] - z) * (v - z)) / L))
        q = (x + t * (u - x), z + t * (v - z))
        b = min(b, (math.dist(p, q), q))
    return b

def categories_of(t):
    s, n = t.get('shop'), norm(t['name'])
    if s in ('fabric', 'sewing'): return ['telas']
    if s == 'shoes': return ['calzado']
    if s == 'baby_goods': return ['ninos']
    if s in ('clothes', 'fashion', 'sports'):
        r = []
        if 'polo' in n: r.append('polos')
        if re.search('deport|futbol|sport', n) or s == 'sports': r.append('deportivo')
        return r or ['ropa']

buildings, streets, parks, metro, store_nodes, galleries = [], [], [], [], [], []
for e in els:
    t = e.get('tags', {})
    if t.get('name') in FIX: t['name'] = FIX[t['name']]
    name = t.get('name', '')
    if e['type'] == 'node':
        if name and inside(e['lat'], e['lon']):
            if categories_of(t): store_nodes.append((e, xz(e['lat'], e['lon'])))
            elif t.get('shop') and (GAL.match(name) or t['shop'] == 'mall'): galleries.append((name, xz(e['lat'], e['lon'])))
        continue
    if e['type'] != 'way': continue
    g = [(p['lat'], p['lon']) for p in e.get('geometry', []) if p]
    if not any(inside(*p) for p in g): continue
    r = [xz(*p) for p in g]
    if 'building' in t:
        if r[0] == r[-1]: r = r[:-1]
        r = [p for i, p in enumerate(r) if p != r[i - 1]]
        if len(r) < 3: continue
        a, s = t.get('amenity'), t.get('shop')
        gal = bool(name) and t['building'] != 'house' and (a == 'marketplace' or s == 'mall' or bool(GAL.match(name)) or
              (not a and s in (None, 'convenience') and t['building'] in ('yes', 'commercial', 'retail') and not re.match(r'([A-Z]-?\d+|\d+)$', name)))
        levels = number(t.get('building:levels')) or ((h := number(t.get('height'))) and h / 3.2)
        estimated = 2 if a == 'marketplace' else 5 if gal else 2 + e['id'] % 3
        b = {'id': str(e['id']), 'p': max(1, round(levels or estimated)), 'g': r}
        if not levels: b['est'] = 1
        if gal: b['gal'] = 1
        if name and t['building'] != 'house' and not re.match(r'([A-Z]-?\d+|\d+)$', name): b['n'] = name
        buildings.append(b)
        if name and categories_of(t):
            c = [sum(p[i] for p in r) / len(r) for i in (0, 1)]
            store_nodes.append((e, tuple(c)))
    elif 'highway' in t and t['highway'] not in ('steps', 'platform', 'proposed', 'construction'):
        h = t['highway']
        streets.append({'n': name, 'k': 3 if h.split('_')[0] in ('trunk', 'primary', 'secondary') else 1 if h in ('footway', 'path', 'service', 'pedestrian') else 2, 'g': r})
    elif t.get('railway') == 'subway': metro.append(r)
    elif t.get('leisure') == 'park': parks.append(r)
for n, p in galleries:
    for b in buildings:
        if 'n' not in b and inside_polygon(p, b['g']): b.update(n=n, gal=1); b['p'] = 5 if b.get('est') else b['p']; break
for b in buildings:
    c = tuple(sum(p[i] for p in b['g']) / len(b['g']) for i in (0, 1))
    d, n = min((edge_distance(c, v['g'] if len(v['g']) > 2 else v['g'] * 2)[0], v['n']) for v in streets if v['n'] and not v['n'].startswith(('Estación', 'Parque')))
    if d < 60: b['d'] = re.sub('^Avenida', 'Av.', re.sub('^Jirón', 'Jr.', re.sub('^Pasaje', 'Psje.', n)))
pts, outside, seen = [], 0, []
for e, p in store_nodes:
    t = e['tags']
    b = next((b for b in buildings if inside_polygon(p, b['g'])), None)
    if not b:
        d, q, b = min(((*edge_distance(p, b['g']), b) for b in buildings), key=lambda k: k[0])
        if d > 15: outside += 1; continue
        p = q
    if any(v == (norm(t['name']), b['id']) for v in seen): continue
    seen.append((norm(t['name']), b['id']))
    pts.append({'id': 'osm' + str(e['id']), 'building': b['id'], 'name': t['name'], 'categories': categories_of(t), 'floor': None, 'stand': '', 'phone': '',
                'instagram': '', 'note': '', 'x': round(p[0], 1), 'z': round(p[1], 1), 'source': 'osm'})
json.dump({'buildings': buildings, 'streets': streets, 'parks': parks, 'metro': metro}, open('public/city.json', 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
if not os.path.exists('data/gamarra.json'):
    json.dump({'points': pts, 'buildings': {}}, open('data/gamarra.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print(len(buildings), 'edificios,', sum('gal' in b for b in buildings), 'galerias,', sum('est' in b for b in buildings), 'con pisos estimados,', len(pts), 'points,', outside, 'fuera')
