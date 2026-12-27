"""Adds to data/gamarra.json the stores read from todogamarra.com, placed in their gallery.
Safe to repeat: it never overwrites existing points or corrected buildings. Usage: python -I scripts/import_stores.py stores.json"""
import json, math, os, re, sys, shutil, unicodedata
from collections import defaultdict
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
LA0, LO0 = -12.0655, -77.0137
norm = lambda s: re.sub(r'[^a-z0-9 ]', '', unicodedata.normalize('NFD', (s or '').lower()).encode('ascii', 'ignore').decode())
ALIAS = {'galeria gama gamarra moda plaza': 'gamarra moda plaza'}
match_key = lambda s: ' '.join(w for w in norm(ALIAS.get(norm(s), s)).split() if w not in ('galeria', 'galerias', 'cc', 'de', 'gamarra', 'plaza', 'comercial', 'la', 'las', 'el', 'los')) or norm(s)

def inside_polygon(p, r):
    c, j = False, len(r) - 1
    for i in range(len(r)):
        (x, z), (u, v) = r[i], r[j]
        if (z > p[1]) != (v > p[1]) and p[0] < (u - x) * (p[1] - z) / (v - z) + x: c = not c
        j = i
    return c
def edge_distance(p, r):
    b = 1e9
    for i in range(len(r)):
        (x, z), (u, v) = r[i - 1], r[i]
        t = max(0, min(1, ((p[0] - x) * (u - x) + (p[1] - z) * (v - z)) / ((u - x) ** 2 + (v - z) ** 2 or 1)))
        b = min(b, math.dist(p, (x + t * (u - x), z + t * (v - z))))
    return b
def spread_spots(r, n):
    """n well spread spots inside the outline. Only indicative: the source does not say where each stand is."""
    xs, zs = [p[0] for p in r], [p[1] for p in r]
    for step in (4, 3, 2, 1.4, 1):
        c = [(x0, z0) for i in range(int((max(xs) - min(xs)) / step) + 1) for j in range(int((max(zs) - min(zs)) / step) + 1)
             if inside_polygon((x0 := min(xs) + (i + .5) * step, z0 := min(zs) + (j + .5) * step), r) and edge_distance((x0, z0), r) > min(1.2, step / 2)]
        if len(c) >= n: break
    if not c: c = [(sum(xs) / len(xs), sum(zs) / len(zs))]
    e = [min(c, key=lambda p: math.dist(p, (sum(xs) / len(xs), sum(zs) / len(zs))))]
    while len(e) < n: e.append(max(c, key=lambda p: min(math.dist(p, q) for q in e)))
    return e

CATEGORY_BY_TAG = {'Moda Femenina': 'mujer', 'Moda Masculina': 'hombre', 'Denim': 'jeans', 'Streetwear': 'streetwear', 'Urbana': 'streetwear', 'Deportes': 'deportivo', 'Old Money': 'oldmoney', 'Moda Infantil': 'ninos', 'Vintage': 'vintage'}
CATEGORY_BY_WORD = {'polos': 'polos', 'poleras': 'poleras', 'hoodies': 'poleras', 'casacas': 'casacas', 'jeans': 'jeans', 'gorras': 'gorras', 'vestidos': 'vestidos'}
def categories_of(l):
    w = set(norm(l['keywords']).split())
    return list(dict.fromkeys([CATEGORY_BY_TAG[r] for r in l['categories'] if r in CATEGORY_BY_TAG] + [v for k, v in CATEGORY_BY_WORD.items() if k in w])) or ['ropa']
def floor_of(d):
    """(floor, probable). When the source does not say it, the store number does: 548 -> floor 5 (right in 60 of 63 known cases)."""
    if m := re.search(r'Piso (\d+)', d): return int(m[1]), False
    if m := re.search(r'Sótano (\d+)', d): return (-int(m[1]) if int(m[1]) <= 3 else None), False  # the source has a 'Sótano 6' that is not believable
    if m := re.search(r'(?:Tienda|Stand|Puesto)s?\s+(?:[A-Z]{1,2}-?)?(\d{3,4})\b', d):
        if 1 <= int(m[1]) // 100 <= 15: return int(m[1]) // 100, True
    return None, False

L = [l for l in json.load(open(sys.argv[1], encoding='utf8')) if l['gallery']]
B = {b['id']: b for b in json.load(open(os.path.join(ROOT, 'public/city.json'), encoding='utf8'))['buildings']}
DATA_FILE = os.path.join(ROOT, 'data/gamarra.json')
D = json.load(open(DATA_FILE, encoding='utf8'))
G = {}
for l in L:
    g = G.setdefault(l['gallery'], {'n': 0, 'p': None, 'address': None, 'l': []})
    g['n'] += 1; g['l'].append(l); g['address'] = g['address'] or l['address']
    if l['geo'] and not g['p']: g['p'] = ((l['geo'][1] - LO0) * 111320 * math.cos(math.radians(LA0)), (LA0 - l['geo'][0]) * 110600)
D['buildings'] = {k: v for k, v in D['buildings'].items()}
used, chosen = set(), {}
def nearby(g): return sorted(((0 if inside_polygon(g['p'], b['g']) else edge_distance(g['p'], b['g']), i) for i, b in B.items()))
existing_galleries = {match_key(v['name']): k for k, v in D['buildings'].items() if v.get('source') == 'tg'}
located = [(k, g) for k, g in G.items() if g['p']]
for k, g in located:  # 1) same name on the map and nearby
    if match_key(k) in existing_galleries: chosen[k] = (existing_galleries[match_key(k)], 0); used.add(existing_galleries[match_key(k)]); continue
    for d, i in nearby(g):
        if d > 90: break
        if B[i].get('n') and B[i].get('gal') and match_key(B[i]['n']) == match_key(k) and i not in used: chosen[k] = (i, d if d > 40 else 0); used.add(i); break
for limit in (0.01, 20):  # 2) unnamed building containing the point; 3) the nearest one, preferring tall buildings
    for k, g in sorted(located, key=lambda t: -t[1]['n']):
        if k in chosen: continue
        c = [(d - min(B[i]['p'], 10) * .4, d, i) for d, i in nearby(g) if d <= limit and i not in used and not (B[i].get('n') and B[i].get('gal'))]
        if c: _, d, i = min(c); chosen[k] = (i, d); used.add(i)
added, known_ids = 0, {p['id'] for p in D['points']}
for k, g in G.items():
    if k not in chosen: print('SIN EDIFICIO', k, g['n'], g['address']); continue
    i, d = chosen[k]; b = B[i]
    rows = [(l, *floor_of(l['inside'] or '')) for l in g['l']]
    P = [p for _, p, _ in rows if p]
    if D['buildings'].get(i, {}).get('source', 'tg') == 'tg':
        D['buildings'][i] = {'name': k, 'floors': max([b['p']] + P), 'basements': max([0] + [-p for p in P]), 'address': g['address'] or '', 'source': 'tg', **({'approximate': True} if d > 6 else {})}
    by_floor = defaultdict(list)
    for f in rows: by_floor[f[1]].append(f)
    for p, fs in by_floor.items():
        for (l, _, probable), (x, z) in zip(fs, spread_spots(b['g'], len(fs))):
            id_ = ('tg-' + l['slug'])[:28] + '-' + i[-5:] + ('' if p is None else f'-{p}'.replace('--', '-s'))
            if id_ in known_ids: continue
            known_ids.add(id_); added += 1
            st = re.sub(r'^(Tienda|Stand|Puesto)\s+', '', ' · '.join(x for x in (l['inside'] or '').split(' · ') if not re.match('Piso|Sótano', x)))
            D['points'].append({'id': id_, 'name': l['name'], 'building': i, 'categories': categories_of(l), 'floor': p, 'stand': st[:30], 'phone': '', 'instagram': '', 'note': '',
                'x': round(x, 1), 'z': round(z, 1), 'source': 'tg', 'url': 'https://todogamarra.com/stores/' + l['slug'], 'approximate': True, **({'probable': True} if probable else {})})
shutil.copy(DATA_FILE, DATA_FILE + '.before')
json.dump(D, open(DATA_FILE, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print(added, 'tiendas nuevas en', len(chosen), 'galerias;', sum(1 for v in D['buildings'].values() if v.get('approximate')), 'galerias con ubicacion aproximada')
for k, (i, d) in sorted(chosen.items(), key=lambda t: -G[t[0]]['n']): print(f"{G[k]['n']:3} {k} -> {B[i].get('n','(sin nombre)')} #{i[-4:]} {d:.0f}m p{D['buildings'][i]['floors']} s{D['buildings'][i].get('basements')}")
