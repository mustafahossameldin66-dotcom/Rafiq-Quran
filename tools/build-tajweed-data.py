#!/usr/bin/env python3
"""يبني بيانات «اسمع الحكم» + فهرس أحكام التجويد لكل آية (حفص بس).

المدخلات (مش جوه الريبو، بتتحمّل مرة):
  --cpfair  tajweed.hafs.uthmani-pause-sajdah.json  (https://github.com/cpfair/quran-tajweed — CC BY 4.0)
  --tanzil  quran-uthmani.txt (النص اللي الأوفستات مبنية عليه، Tanzil)
  --husary  فولدر فيه s1.json…s114.json من https://qul.tarteel.ai/api/v1/audio/ayah_segments/20?surah=N
            (الحصري مرتّل = everyayah Husary_128kbps، نفس الملفات)
  --content فولدر content-research (tajweed-summaries.json)
المخرجات: data/tajweed/rules.json + data/tajweed/ayah-juz-NN.json

مفيش حكم من عندنا: كل وسم من بيانات cpfair (مولّدة آليًا من مصاحف التجويد ومش متراجعة من شيخ — مكتوب في الواجهة)،
وكل تعريف/بيت من tajweed-summaries.json بمصدره.
"""
import hashlib, argparse, json, os, hashlib, unicodedata, collections

ap = argparse.ArgumentParser()
ap.add_argument('--cpfair'); ap.add_argument('--tanzil'); ap.add_argument('--husary'); ap.add_argument('--content')
args = ap.parse_args()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# cpfair rule → app rule id (tajweed-summaries ids). Rules without a clean tag get NO audio examples.
MAP = {
    'idghaam_ghunnah': 'nun-idgham-ghunna', 'idghaam_no_ghunnah': 'nun-idgham-no-ghunna', 'iqlab': 'nun-iqlab',
    'ikhfa': 'nun-ikhfa', 'ghunnah': 'ghunna-mushaddad', 'ikhfa_shafawi': 'mim-ikhfa', 'idghaam_shafawi': 'mim-idgham',
    'lam_shamsiyyah': 'lam-shamsiyya', 'madd_2': 'madd-tabii', 'madd_muttasil': 'madd-muttasil',
    'madd_munfasil': 'madd-munfasil', 'madd_6': 'madd-lazim', 'qalqalah': 'qalqala',
    'idghaam_mutajanisayn': 'mithlan-etc', 'idghaam_mutaqaribayn': 'mithlan-etc',
}
# ممنوع في فهرس الآية (كتير جدًا/مش حكم بيتشرح في التحفة): همزة الوصل، الحروف الساكنة، madd_246 (عارض/لين مع بعض — مش متفرّق)
CROSS = {'idghaam_ghunnah', 'idghaam_no_ghunnah', 'iqlab', 'ikhfa', 'ikhfa_shafawi', 'idghaam_shafawi', 'idghaam_mutajanisayn', 'idghaam_mutaqaribayn'}

def ismark(t): return all(unicodedata.category(c) in ('Mn', 'Mc', 'Me', 'Cf', 'So', 'Po') for c in t)

# app word counts per ayah (QPC glyphs minus the ayah-end glyph)
madani = json.load(open(os.path.join(ROOT, 'data', 'qul-madani-v2.json')))
cnt = collections.Counter()
page_of = {}
for pi, pg in enumerate(madani['pages'], start=1):
    for ln in pg:
        if isinstance(ln[0], int):
            for s, a, w0, gl in ln[1]:
                cnt[(s, a)] += len(gl); page_of.setdefault((s, a), pi)

text = {}
for line in open(args.tanzil, encoding='utf-8'):
    p = line.rstrip('\n').split('|')
    if len(p) == 3: text[(int(p[0]), int(p[1]))] = p[2]

def words_with_offsets(s, a):
    t = text[(s, a)]; out = []; i = 0
    for tok in t.split(' '):
        st = i; i += len(tok) + 1
        if tok and not ismark(tok): out.append((st, st + len(tok), tok))
    if a == 1 and s not in (1, 9): out = out[4:]  # Tanzil prefixes the basmala on ayah 1
    return out

hus = {}
for s in range(1, 115):
    hus.update(json.load(open(os.path.join(args.husary, f's{s}.json')))['segments'])
def seg(s, a, w):
    for x in hus.get(f'{s}:{a}', {}).get('segments', []):
        if x[1] == w: return x[2], x[3]
    return None

ann = json.load(open(args.cpfair))
per_ayah = {}; skipped = []
cands = collections.defaultdict(list)
for row in ann:
    s, a = row['surah'], row['ayah']
    ws = words_with_offsets(s, a)
    if len(ws) != cnt[(s, a)] - 1: skipped.append(f'{s}:{a}'); continue
    seen = set(); lst = []
    for an in row['annotations']:
        rid = MAP.get(an['rule'])
        if not rid: continue
        w = next((k + 1 for k, (st, en, _) in enumerate(ws) if st <= an['start'] < en), None)
        if not w: continue
        key = (rid, w)
        if key in seen: continue
        seen.add(key); lst.append([rid, w])
        w2 = w + 1 if an['rule'] in CROSS and an['end'] > ws[w - 1][1] and w < len(ws) else w
        cands[rid].append((s, a, w, w2, ' '.join(t for _, _, t in ws[w - 1:w2])))
    if lst: per_ayah[f'{s}:{a}'] = lst

summ = json.load(open(os.path.join(args.content, 'tajweed-summaries.json')))
rules = []
for r in summ['rules']:
    ex = []
    pool = cands.get(r['id'], [])
    # 29/11: التطبيق عام → الأمثلة موزّعة على القرآن كله: مثال من كل ربع (صفحات 1–151، 152–302، 303–453، 454–604)
    by_s = collections.defaultdict(list)
    for c in pool: by_s[(min(3, ((page_of.get((c[0], c[1])) or 1) - 1) // 151), c[0])].append(c)
    quarters = collections.defaultdict(list)
    for (q, s_), lst in sorted(by_s.items()): quarters[q].append(lst)
    order = []
    for q in range(4):
        grp = quarters.get(q, [])
        k = (int(hashlib.md5(r['id'].encode()).hexdigest(), 16) % len(grp)) if grp else 0
        grp = grp[k:] + grp[:k]  # بداية مختلفة لكل حكم جوه الربع (ثابتة بين البنايات)
        order.append([c for lst in grp for c in lst])
    for cand_list in order:
        for (s_, a, w, w2, word) in cand_list:
            a1, b1 = seg(s_, a, w) or (None, None); a2, b2 = seg(s_, a, w2) or (None, None)
            if a1 is None or b2 is None or a1 == 0 or b2 - a1 < 300 or b1 - a1 < 150 or b2 - a2 < 150: continue
            ex.append({'s': s_, 'a': a, 'w': w, 'w2': w2, 'text': word, 'clip': [a1, b2], 'page': page_of.get((s_, a))})
            break
        if len(ex) >= 4: break
    out = {k: r[k] for k in ('id', 'group', 'name', 'summary', 'letters', 'mnemonic', 'tuhfa', 'jazariyya', 'source', 'caveat', 'covered_by_tuhfa') if k in r}
    out['examples'] = ex
    out['tagged'] = r['id'] in set(MAP.values())
    rules.append(out)

os.makedirs(os.path.join(ROOT, 'data', 'tajweed'), exist_ok=True)
wmeta = json.load(open(os.path.join(ROOT, 'data', 'warsh', 'meta.json')))['meta']
starts = sorted(((int(j), tuple(v)) for j, v in wmeta['juzOfAyahFirst'].items()), key=lambda x: x[0])
def juz(s, a):
    best = 1
    for j, (ss, aa) in starts:
        if (s, a) >= (ss, aa): best = max(best, j)
    return best
chunks = collections.defaultdict(dict)
for k, v in per_ayah.items():
    s, a = map(int, k.split(':')); chunks[juz(s, a)][k] = v
files = {}
for j, body in sorted(chunks.items()):
    b = json.dumps(body, ensure_ascii=False, separators=(',', ':'))
    fn = f'ayah-juz-{j:02d}.json'
    open(os.path.join(ROOT, 'data', 'tajweed', fn), 'w', encoding='utf-8').write(b)
    files[str(j)] = {'file': fn, 'v': hashlib.sha1(b.encode()).hexdigest()[:10], 'bytes': len(b.encode())}
meta = {
    'version': 1, 'riwaya': 'حفص عن عاصم (بس)',
    'tags': {'name': 'cpfair/quran-tajweed', 'url': 'https://github.com/cpfair/quran-tajweed', 'license': 'CC BY 4.0',
             'note': 'وسوم مولّدة آليًا (decision trees) على مصاحف التجويد (ReciteQuran.com ودار المعرفة) — مش متراجعة من شيخ. هي نفس وسوم Al Quran Cloud اللي التطبيق بيلوّن بيها.'},
    'definitions': {'name': summ['sources'][0]['name'], 'url': summ['sources'][0]['url']},
    'audio': {'name': 'محمود خليل الحصري — مرتّل (حفص)', 'segments': 'https://qul.tarteel.ai/resources/recitation/112 (api id 20)',
              'url': 'https://everyayah.com/data/Husary_128kbps/SSSAAA.mp3', 'padMs': 150},
    'juzOfAyahFirst': wmeta['juzOfAyahFirst'], 'files': files, 'skippedAyahs': skipped,
    'counts': {'ayahs': len(per_ayah), 'tags': sum(len(v) for v in per_ayah.values())},
    'rules': rules,
}
open(os.path.join(ROOT, 'data', 'tajweed', 'rules.json'), 'w', encoding='utf-8').write(json.dumps(meta, ensure_ascii=False, indent=0))
print(meta['counts'], 'skipped', skipped, {r['id']: len(r['examples']) for r in rules})
print('rules.json', os.path.getsize(os.path.join(ROOT, 'data', 'tajweed', 'rules.json')), 'max chunk', max(f['bytes'] for f in files.values()))
