"""Public page todogamarra.com/stores (saved to disk) -> list of stores as JSON.
Only location and category data, with a link to the original page. Usage: python -I read_todogamarra.py stores.html output.json"""
import json, re, sys
s = open(sys.argv[1], encoding='utf8').read()
chunks = re.findall(r'self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)', s)
t = ''.join(json.loads(x) for x in chunks)
dec, out = json.JSONDecoder(), {}
# The Spanish keys read below are the ones the site uses.
for m in re.finditer(r'\{"id":"[0-9a-f-]{36}","nombre":"', t):
    try: o, _ = dec.raw_decode(t, m.start())
    except ValueError: continue
    if 'dentro' not in o or 'galeria' not in o: continue
    for i, l in enumerate([o] + (o.get('otrosLocales') or [])):
        g = l.get('galeria') or {}
        geo = re.search(r'destination=(-?[\d.]+),(-?[\d.]+)', (l.get('comoLlegar') or {}).get('google', ''))
        out[(o['slug'], i)] = {'slug': o['slug'], 'name': o['nombre'], 'gallery': g.get('nombre'), 'gslug': g.get('slug'), 'address': l.get('direccion'), 'inside': l.get('dentro'),
            'categories': [r['nombre'] for r in o.get('rubros') or []], 'keywords': o.get('claves', ''), 'geo': [float(geo[1]), float(geo[2])] if geo else None}
json.dump(list(out.values()), open(sys.argv[2], 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print(len({k[0] for k in out}), 'tiendas,', len(out), 'locales')
