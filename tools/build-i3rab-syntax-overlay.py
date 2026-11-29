# Phase 12 add-on: builds tools/data-src/i3rab-syntax-overlay.json.gz
# Inputs (all in tools/data-src or phase12-irab/src):
#   syntax.json.gz           — Quranpedia dump of «The Quranic Treebank» (NoorBayan, MIT, built on the Quranic Arabic Corpus)
#   MASAQ.tsv                — MASAQ dataset v6 (Sawalha et al., Mendeley Data, CC BY 3.0), independent i'rab annotation
#   e3rab-book-309.json.gz   — Quranpedia: «التبيان في إعراب القرآن» لأبي البقاء العكبري (classical)
#   quranic-corpus-morphology-0.4.txt.gz — lemmas (QAC, GPL)
# RULE: every role comes from the Treebank label (rel_ar) or a mechanical reading of its arcs. A word is quiz-eligible
# for a role only if MASAQ independently gives the same role AND العكبري does not discuss that word with several
# أوجه. Otherwise it is marked «فيه أوجه تانية» for that role (shown, never quizzed). No AI judgement anywhere.
import gzip, json, csv, re, collections, sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.environ.get('I3RAB_SRC', os.path.join(HERE, '..', 'src'))  # big raw inputs (MASAQ.tsv 18 MB, Quranpedia dumps) are NOT committed; see header
OUT = os.path.join(HERE, 'data-src', 'i3rab-syntax-overlay.json.gz')
DIAC = re.compile(r'[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF\u0640]')
def norm(t):
    t = DIAC.sub('', t)
    t = re.sub('[ٱأإآ]', 'ا', t).replace('ى', 'ي').replace('ة', 'ه')
    return re.sub(r'[^\u0621-\u064A]', '', t)
def sk(t): return re.sub('[اءأإآؤئوي]', '', norm(t))

NOUNISH = {'اسم', 'صفة', 'اسم علم', 'لفظ الجلالة', 'ضمير', 'اسم موصول', 'اسم إشارة', 'ظرف زمان', 'ظرف مكان'}
NOUN_STRICT = {'اسم', 'صفة', 'اسم علم', 'لفظ الجلالة'}

# ---- QAC lemmas per word (verb lemma for ظننت, noun lemma for توكيد) ----
raw = gzip.open(os.path.join(SRC, 'qac', 'quranic-corpus-morphology-0.4.txt.gz'), 'rt', encoding='utf8').read()
LEM = collections.defaultdict(set)
for m in re.finditer(r'^\((\d+):(\d+):(\d+):\d+\)\t[^\t]*\t([A-Z]+)\t(.*)$', raw, re.M):
    l = re.search(r'LEM:([^|]+)', m[5])
    if l: LEM[(int(m[1]), int(m[2]), int(m[3]))].add((m[4], l[1]))
ZANNA = {'Zan~a', 'Hasiba', 'xaAla', 'zaEama', "ra'aA", 'Ealima', 'wajada', '{t~axa*a', 'jaEala', 'samiEa'}  # list from the matn itself
TAWKID = {'nafos', 'Eayon', 'kul~', '>ajomaEiyn', 'kilaA', 'kilotaA'}  # النفس والعين وكل وأجمع (+كلا/كلتا)

# ---- Treebank ----
tb = json.load(gzip.open(os.path.join(SRC, 'syntax.json.gz')))
W = {}
for a in tb['data']:
    for se in a['syntax']['sentences']:
        for w in se['words']:
            k = (a['surah'], a['ayah'], w['number'])
            d = W.setdefault(k, {'text': w['text'], 'tok': {}})
            for t in w['tokens']: d['tok'].setdefault(t['number'], t)
def toks(k): return list(W[k]['tok'].values()) if k in W else []
def headw(t):
    h = t.get('head');
    return (h['surah'], h['ayah'], h['word'], h['token']) if h else None

# ---- MASAQ ----
M = collections.defaultdict(lambda: {'text': '', 'roles': set()})
for r in csv.DictReader(open(os.path.join(SRC, 'MASAQ.tsv'), encoding='utf-8'), delimiter='\t'):
    k = (int(r['Sura_No']), int(r['Verse_No']), int(r['Word_No']))
    M[k]['text'] = r['Word']
    if r['Syntactic_Role']: M[k]['roles'].add(r['Syntactic_Role'])
def masaq_ok(k, roles):
    m = M.get(k)
    if not m or k not in W or sk(m['text']) != sk(W[k]['text']): return False  # misaligned → unconfirmed
    return bool(m['roles'] & roles)

# ---- العكبري: words he discusses with several أوجه ----
ak = json.load(gzip.open(os.path.join(SRC, 'e3rab-book-309.json.gz')))
AK = collections.defaultdict(list)
for e in ak['ayahs']:
    txt = ' '.join(c['text'] for c in e['content'])
    for p in re.split(r'<br\s*/?>|</?p[^>]*>', txt): AK[(e['surah'], e['ayah'])].append(p)
MULTI = re.compile(r'وجهان|وجهين|أوجه|اوجه|ويجوز|يجوز أن|يجوز ان|وقيل|أحدهما|احدهما|وقال قوم')
def akbari_multi(s, a, wtext):
    n = re.sub('^(و|ف)', '', norm(wtext))
    if len(n) < 3: return False
    prev = [x for x in range(a, 0, -1) if (s, x) in AK][:2]
    for x in prev:
        for p in AK[(s, x)]:
            head = norm(re.sub(r'^\s*(قوله تعالى|قَوْلُهُ تَعَالَى)\s*:?', '', DIAC.sub('', p)))[:25]
            parens = [norm(q) for q in re.findall(r'\(([^)]*)\)', p)]
            if (n in head or any(n == q or (' ' not in q and q.endswith(n) and len(q) - len(n) <= 2) for q in parens)) and MULTI.search(DIAC.sub('', p)):
                return True
    return False

LA_NOUN = {}
ROLE = {}  # flag -> {(s,a,w): term}
def add(flag, k, term): ROLE.setdefault(flag, {})[k] = term
masaq_need = {}
for k in W:
    for t in toks(k):
        ra, pos = t['rel_ar'], t['pos']
        if ra == 'خبر' and t['rel'] == 'Pred':
            h = headw(t)
            if h and h[:3] in W:
                ht = W[h[:3]]['tok'].get(h[3])
                if ht and ht['pos'] in NOUNISH: add('mubtada', h[:3], 'مبتدأ')
        if ra == 'حال' and pos in NOUN_STRICT: add('hal', k, 'حال')
        if ra == 'تمييز' and pos in NOUN_STRICT: add('tamyiz', k, 'تمييز')
        if ra == 'بدل' and pos in NOUNISH: add('badal', k, 'بدل')
        if ra == 'مفعول مطلق' and pos in NOUN_STRICT: add('masdar', k, 'مفعول مطلق')
        if ra == 'مفعول لأجله' and pos in NOUN_STRICT: add('ajlih', k, 'مفعول لأجله')
        if ra == 'توكيد' and pos in NOUN_STRICT and any(l[1] in TAWKID for l in LEM[k]): add('tawkid', k, 'توكيد')
        if ra == 'اسم لا':
            h = headw(t)
            if h and h[:3] in W: add('la', h[:3], '«لا» النافية للجنس'); LA_NOUN[h[:3]] = k
        if ra == 'فاعل' and pos in NOUN_STRICT: add('subjN', k, 'فاعل')
        if ra == 'مفعول به' and pos in NOUN_STRICT: add('objN', k, 'مفعول به')
# مفعول معه: MASAQ COMIT (the Treebank reads these as عطف) → shown as «فيه أوجه تانية», never quizzed
for k, v in M.items():
    if 'COMIT' in v['roles'] and k in W: add('ma3ah', k, 'مفعول معه')
# ظننت وأخواتها: verb with matn lemma + ≥2 objects in the Treebank
objs = collections.Counter()
for k in W:
    for t in toks(k):
        if t['rel_ar'] == 'مفعول به':
            h = headw(t)
            if h: objs[h[:3]] += 1
for k, n in objs.items():
    if n >= 2 and any(l[0] == 'V' and l[1] in ZANNA for l in LEM[k]): add('zanna', k, 'من «ظننت وأخواتها»')

CHECK = {'mubtada': {'SUBJ', 'SUBJ_DELA'}, 'hal': {'CIRCUM'}, 'tamyiz': {'ACC_SPECIF'}, 'badal': {'APPOS'}, 'masdar': {'COGN', 'SUBS_COG_ACC'},
         'ajlih': {'PURP'}, 'tawkid': {'INTENCIF'}, 'la': {'NEG_CAT'}, 'subjN': {'AGNT'}, 'objN': {'OBJ'}, 'ma3ah': 'never',
         'zanna': 'zanna'}
out = {'flags': {}, 'stats': {}}
for flag, d in ROLE.items():
    rows = []; ok = amb = 0
    for k, term in sorted(d.items()):
        conf = True if CHECK[flag] in (None, 'zanna') else (False if CHECK[flag] == 'never' else masaq_ok(k, CHECK[flag]))
        if flag == 'zanna':  # MASAQ confirmation: ≥2 OBJ entries on the verb word and the 8 words after it (same ayah)
            conf = sum(1 for w in range(k[2], k[2] + 9) if (k[0], k[1], w) in M and 'OBJ' in M[(k[0], k[1], w)]['roles']) >= 2
        if conf and akbari_multi(k[0], k[1], W[LA_NOUN.get(k, k)]['text'] if flag == 'la' else W[k]['text']): conf = False
        if conf and flag == 'mubtada' and M.get(k) and 'EXPLET' in M[k]['roles']: conf = False
        rows.append([k[0], k[1], k[2], 0 if conf else 1])
        ok += conf; amb += (not conf)
    # the other direction: MASAQ gives the role but the Treebank does not → never a 'wrong' answer, mark «فيه أوجه تانية»
    extra = 0
    if isinstance(CHECK[flag], set):
        for k, v in M.items():
            if k in W and k not in d and v['roles'] & CHECK[flag] and sk(v['text']) == sk(W[k]['text']):
                rows.append([k[0], k[1], k[2], 2]); extra += 1
        rows.sort()
    out['flags'][flag] = {'term': next(iter(d.values())), 'rows': rows}
    out['stats'][flag] = {'total': len(rows), 'confirmed': ok, 'amb': amb, 'masaqOnly': extra}
out['meta'] = {
    'treebank': tb['data'][0]['syntax']['source'],
    'masaq': {'name': 'MASAQ: Morphologically-Analyzed and Syntactically-Annotated Quran Dataset', 'version': 'v6 (2024-12-09)', 'doi': '10.17632/9yvrzxktmr.6', 'url': 'https://data.mendeley.com/datasets/9yvrzxktmr/6', 'license': 'CC BY 3.0', 'sha256_tsv': 'aac224f1b852a1a87e5a896b76c4b55df7c29369a7da836aea1b7286a9c3a931'},
    'akbari': {'name': 'التبيان في إعراب القرآن', 'author': 'أبو البقاء العكبري (ت 616هـ)', 'via': 'Quranpedia e3rab-book-309', 'url': 'https://quranpedia.net'},
    'quranpedia': {'license_version': tb['license'].get('version'), 'url': 'https://api.quranpedia.net/dumps'},
}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(out, gzip.open(OUT, 'wt', encoding='utf8'), ensure_ascii=False)
print(json.dumps(out['stats'], ensure_ascii=False))
