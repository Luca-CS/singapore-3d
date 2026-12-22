"""Photos libres de référence (Wikimedia Commons) : python tools/refs.py. Images dans data/web/refs (jamais versionnées), crédits dans docs/REFERENCES.md.
Elles servent à regarder un bâtiment avant de le modéliser ; aucune n'est utilisée comme texture."""
import json, os, re, sys, time, urllib.error, urllib.parse, urllib.request, zlib
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..')); OUT = os.path.join(ROOT, 'data', 'web', 'refs'); os.makedirs(OUT, exist_ok=True)
UA = {'User-Agent': 'reference-photo-lookup/1.0 (personal, low volume)'}
T = [l.strip().split('|') for l in open(os.path.join(os.path.dirname(__file__), 'refs.txt'), encoding='utf8') if l.strip() and l[0] != '#']
last = [0.0]
def get(u, tries=6):
    """une requête à la fois, 5 s d'écart, et on attend ce que le serveur demande quand il dit stop"""
    for i in range(tries):
        time.sleep(max(0, last[0] + 5 - time.time())); last[0] = time.time()
        try: return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=40).read()
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503): print('  échec', e.code); return None
            w = min(600, int(e.headers.get('Retry-After') or 0) or 30 * (i + 1)); print('  pause demandée', w, 's', flush=True); time.sleep(w)
        except Exception as e: print('  échec', str(e)[:80]); time.sleep(10)
    return None
def api(**k):
    """le moteur de recherche répond parfois « trop occupé » sans code d'erreur : on patiente au lieu de conclure qu'il n'y a rien"""
    k.update(format='json', action='query')
    for i in range(6):
        r = get('https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode(k)); r = json.loads(r) if r else {}
        if 'error' not in r: return r.get('query', {})
        print('  ', r['error'].get('code'), flush=True); time.sleep(20 * (i + 1))
    return {}
db = os.path.join(OUT, 'credits.json'); C = json.load(open(db, encoding='utf8')) if os.path.exists(db) else {}
strip = lambda s: re.sub(r'<[^>]+>', '', s or '').strip()[:80]
BAD = re.compile(r'\b(map|logo|floor plan|interior|inside|lobby|menu|food|dish|train|bus |mrt|portrait|plaque|19[0-7]\d|flag|bird|18\d\d|model|aircraft|coin)\b', re.I)
for slug, n, cats in T:
    n = int(n); have = [k for k in C if k.startswith(slug + '_')]; k = len(have); seen = {C[h]['titre'] for h in have}
    for cat in cats.split(';'):
        if k >= n: break
        pages = api(generator='categorymembers', gcmtitle='Category:' + cat, gcmtype='file', gcmlimit=40, prop='imageinfo', iiprop='url|size|extmetadata', iiextmetadatafilter='LicenseShortName|Artist', iiurlwidth=500).get('pages', {}); L = [p for p in pages.values() if not BAD.search(p['title']) and p['title'][5:] not in seen]; L.sort(key=lambda p: zlib.crc32(p['title'].encode()))
        for p in L:
            if k >= n: break
            i = (p.get('imageinfo') or [{}])[0]; m = i.get('extmetadata', {}); lic = strip(m.get('LicenseShortName', {}).get('value')); title = p['title'][5:]
            if not re.search(r'CC|Public domain|PD|GODL|FAL', lic, re.I) or not i.get('thumburl') or i.get('width', 0) < 700 or not re.search(r'\.(jpe?g|png)$', title, re.I): continue
            d = get(i['thumburl'])
            if not d or d[:2] not in (b'\xff\xd8', b'\x89P'): continue
            f = f'{slug}_{k}.jpg'; open(os.path.join(OUT, f), 'wb').write(d); C[f] = {'titre': title, 'auteur': strip(m.get('Artist', {}).get('value')), 'licence': lic, 'page': i.get('descriptionurl', '')}; k += 1
    print(slug, k, flush=True); json.dump(C, open(db, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
