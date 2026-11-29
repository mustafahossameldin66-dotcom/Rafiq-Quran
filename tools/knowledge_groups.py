"""تنظيم ضوابط المتشابهات في «مجموعات» للحافظ (29 نوفمبر — التصميم اللي وافق عليه المستخدم).

بيتنادى من tools/build-knowledge-data.py بعد ما البنود تتبني. مفيش أي نص من عندنا:
  - المجموعة = الآيات المتشابهة (البنود اللي بتوصف نفس الآيات بتتجمع؛ السلاسل الكبيرة بتتقسم).
  - «الشهرة» = عدد المصادر المستقلة (مصحف التبيان بيظهر كمصدر لكن مابيتحسبش).
  - المستوى: «أساسي» لو مصدرين مستقلين أو أكتر، وإلا «تفاصيل».
  - نوع الاختلاف محسوب من نص المصحف بس (كلمة بكلمة)؛ لو مش متأكدين: «كلمة مختلفة».
  - سطر الضابط الواحد: تذكرة/نظم/نص منقول من مصدر مسمّى، أو فكرة من دروس أ. أمل ثابت — ولو مفيش: مفيش سطر.
"""
import collections, difflib, re

DIAC = re.compile('[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]')
LET = re.compile('[\u0621-\u064A\u0671]')

def loose(t):
    t = DIAC.sub('', t)
    for a, b in (('ٱ', 'ا'), ('أ', 'ا'), ('إ', 'ا'), ('آ', 'ا'), ('ى', 'ي'), ('ة', 'ه'), ('ؤ', 'و'), ('ئ', 'ي')):
        t = t.replace(a, b)
    return t.replace('ا', '').replace('ء', '').strip()

def strict(t):
    t = DIAC.sub('', t)
    for a, b in (('ٱ', 'ا'), ('أ', 'ا'), ('إ', 'ا'), ('آ', 'ا'), ('ى', 'ي'), ('ة', 'ه'), ('ؤ', 'و'), ('ئ', 'ي'), ('ء', '')):
        t = t.replace(a, b)
    return t.strip()

TIBYAN = 'tibyan'
KEYS = [('التبيان المفصل', TIBYAN), ('أحمد أصيل', 'hs'), ('الكرماني', 'karmani'), ('كنز الحفاظ', 'kanz'), ('إغاثة اللهفان', 'ighatha'),
        ('الكسائي', 'kisai'), ('الموصلي', 'mawsili'), ('الإسكافي', 'iskafi'), ('السخاوي', 'sakhawi'), ('أمل ثابت', 'amal'), ('النميري', 'numayri'),
        ('القصير', 'qusayr'), ('الدنفاسي', 'danfasi'), ('الإيقاظ', 'iqaz'), ('فارح', 'f70'), ('نشأت الأزهري', 'nashat'), ('الزواوي', 'zawawi'),
        ('محمد بلال', 'bilal'), ('سعيد حمزة', 'hamza'), ('الجوهري', 'jawhari'), ('رشدي', 'rushdi'), ('85 فائدة', 'f85'), ('الزركشي', 'zarkashi'),
        ('السيوطي', 'suyuti'), ('مصحف زاد', 'zad'), ('الفوائد', 'fawayed'), ('infoawadh', 'awadh'), ('الجعبري', 'jabari'), ('غير منسوب', 'unattributed')]
TYPES = {'add': 'زيادة/نقص كلمة', 'letter': 'حرف مختلف', 'order': 'تقديم وتأخير', 'end': 'آخر الآية', 'word': 'كلمة مختلفة', 'same': 'نفس اللفظ', 'single': 'لفظ في موضع واحد'}

def src_key(s):
    n = s.get('name') or ''
    return next((v for kw, v in KEYS if kw in n), n[:40] or 'unattributed')

def build_groups(items, page_of, names, words_of, juz_of_page, amal_audio=(), amal_notes_for_groups=()):
    """items: {id: app record}; words_of[(s,a)] -> list of words (same split as WORDS in v2lib / the app).
    amal_audio: [{id, refs:[...], key, idea, review}] ideas with related ayahs (تفريق/ضبط متشابه) to attach to groups."""
    def rk(ref): s, a = ref.split(':'); return (int(s), int(a))
    # 1) ayah-set + word windows per item
    rows = []
    for iid, it in items.items():
        refs, win = [], {}
        for v in it.get('variants', []):
            for p in v.get('positions', []):
                r = p['ref']
                if r not in page_of: continue
                if r not in win: refs.append(r); win[r] = None
                w = p.get('words')
                if w and len(w) == 2:
                    win[r] = [min(w[0], win[r][0]), max(w[1], win[r][1])] if win[r] else list(w)
        if refs: rows.append((iid, frozenset(refs), win))
    for a in amal_audio:
        refs = [r for r in a['refs'] if r in page_of]
        if len(set(refs)) >= 2: rows.append(('amal:' + a['id'], frozenset(refs), {r: None for r in refs}))
    exact = collections.defaultdict(list)
    for iid, rs, win in rows: exact[rs].append((iid, win))
    sets = list(exact)

    def cluster(idxs, thr, cap):
        par = {i: i for i in idxs}
        def f(x):
            while par[x] != x: par[x] = par[par[x]]; x = par[x]
            return x
        by = collections.defaultdict(list)
        for i in idxs:
            if len(sets[i]) <= cap:
                for r in sets[i]: by[r].append(i)
        for i in idxs:
            if len(sets[i]) > cap: continue
            cand = collections.Counter(j for r in sets[i] for j in by[r] if j > i)
            for j, sh in cand.items():
                if sh >= 2 and sh / len(sets[i] | sets[j]) >= thr: par[f(i)] = f(j)
        g = collections.defaultdict(list)
        for i in idxs: g[f(i)].append(i)
        return list(g.values())

    # دمج جشع ضد التسلسل: كل مجموعة آيات (من الأكتر دعمًا للأقل) بتنضم لأقرب مجموعة موجودة لو التشابه مع
    # آيات المجموعة كلها (مش مع عضو واحد) ≥ 0.5 وفيه آيتين مشتركتين على الأقل — كده مفيش سلاسل بتكبر بالتدريج.
    order = sorted(range(len(sets)), key=lambda i: (-len(exact[sets[i]]), len(sets[i]), sorted(sets[i], key=lambda r: tuple(map(int, r.split(':'))))))
    groups, grefs, by = [], [], collections.defaultdict(set)
    big_chain_guard = 0
    for i in order:
        si = sets[i]
        best = None
        if len(si) <= 25:
            cand = collections.Counter(g for r in si for g in by[r])
            for g, sh in sorted(cand.items()):
                if sh < 2 or len(grefs[g]) > 25: continue
                u = len(si | grefs[g]); jac = sh / u
                if jac >= 0.5 and u <= 25 and (best is None or jac > best[0]): best = (jac, g)
                elif jac >= 0.5 and u > 25: big_chain_guard += 1
        if best:
            g = best[1]; groups[g].append(i); grefs[g] = grefs[g] | si
        else:
            g = len(groups); groups.append([i]); grefs.append(si)
        for r in si: by[r].add(g)
    final = groups
    split_log = [big_chain_guard]

    # 3) per group
    def toks(ref):
        return words_of.get(rk(ref), [])
    def window(ref, wins, pad=0):
        ws = toks(ref); n = len(ws)
        spans = [w for w in wins if w]
        if not spans: return 1, n
        a = min(x[0] for x in spans); b = max(x[1] for x in spans)
        return max(1, a - pad), min(n, b + pad)
    def lw(ref, a, b): return [loose(w) for w in toks(ref)[a - 1:b]]

    def diff_pair(r1, w1, r2, w2):
        A, B = lw(r1, *w1), lw(r2, *w2)
        sm = difflib.SequenceMatcher(None, A, B, autojunk=False)
        da = set(range(len(A))); db = set(range(len(B)))
        for bl in sm.get_matching_blocks():
            for k in range(bl.size): da.discard(bl.a + k); db.discard(bl.b + k)
        return A, B, sm, sorted(i + w1[0] for i in da), sorted(i + w2[0] for i in db)

    def classify(r1, w1, r2, w2):
        A, B, sm, _, _ = diff_pair(r1, w1, r2, w2)
        if not A or not B: return 'word'
        if A == B: return 'same'
        if sorted(A) == sorted(B): return 'order'
        ops = [o for o in sm.get_opcodes() if o[0] != 'equal']
        n1, n2 = len(toks(r1)), len(toks(r2))
        if w1[1] == n1 and w2[1] == n2 and all(o[1] >= len(A) - 2 and o[3] >= len(B) - 2 for o in ops) and len(A) > 2:
            return 'end'
        if all(o[0] in ('insert', 'delete') for o in ops): return 'add'
        if all(o[0] == 'replace' and o[2] - o[1] == o[4] - o[3] for o in ops):
            pairs = [(x, y) for o in ops for x, y in zip(A[o[1]:o[2]], B[o[3]:o[4]])]
            close = all(_edit(strict_of(x), strict_of(y)) <= 2 and difflib.SequenceMatcher(None, x, y).ratio() >= 0.6 for x, y in pairs)
            if close: return 'letter'
        return 'word'

    out = []
    for gi, h in enumerate(final):
        members = [m for i in h for m in exact[sets[i]]]
        refs = sorted(frozenset().union(*[sets[i] for i in h]), key=rk)
        iids = [m[0] for m in members if not m[0].startswith('amal:')]
        amal_ids = [m[0][5:] for m in members if m[0].startswith('amal:')]
        wins = {r: window(r, [m[1].get(r) for m in members if r in m[1]]) for r in refs}
        # support of each ayah (عدد البنود اللي ذكرته) → الآيتين الأساسيتين
        sup = collections.Counter(r for m in members for r in m[1])
        core = sorted(refs, key=lambda r: (-sup[r], rk(r)))[:2]
        keys = set()
        for iid in iids:
            for s in items[iid].get('sources', []): keys.add(src_key(s))
        if amal_ids: keys.add('amal')
        n = len(keys - {TIBYAN})
        if len(refs) == 1:
            typ = 'single'; diffs = {}; shown = refs
        else:
            spans, diffs, shown = {}, {}, []
            def align(r, o):
                ew_r = window(r, [wins[r]], 4); ew_o = window(o, [wins[o]], 4)
                A, B = lw(r, *ew_r), lw(o, *ew_o)
                sm = difflib.SequenceMatcher(None, A, B, autojunk=False)
                bl = [x for x in sm.get_matching_blocks() if x.size]
                # بلوك المطابقة اللي بيغطي الجزء المعلّم (أو الأطول)
                return ew_r, ew_o, A, B, bl
            def core_span(r, o):
                ew_r, ew_o, A, B, bl = align(r, o)
                if not bl: return None
                m = sum(x.size for x in bl)
                # نحتفظ بالبلوكات القريبة من بعض (فجوة ≤ 3 كلمات) حوالين أطول بلوك
                lb = max(bl, key=lambda x: x.size)
                keep = [lb]
                for x in sorted(bl, key=lambda x: abs(x.a - lb.a)):
                    if x is lb: continue
                    lo = min(k.a for k in keep); hi = max(k.a + k.size for k in keep)
                    lob = min(k.b for k in keep); hib = max(k.b + k.size for k in keep)
                    if (x.a >= hi and x.a - hi <= 3 and x.b >= hib and x.b - hib <= 3) or (x.a + x.size <= lo and lo - x.a - x.size <= 3 and x.b + x.size <= lob and lob - x.b - x.size <= 3):
                        keep.append(x)
                a0 = min(k.a for k in keep); a1 = max(k.a + k.size for k in keep)
                b0 = min(k.b for k in keep); b1 = max(k.b + k.size for k in keep)
                matched = sum(k.size for k in keep)
                mA = set(k.a + t for k in keep for t in range(k.size))
                mB = set(k.b + t for k in keep for t in range(k.size))
                inA = [t for t in range(a0, a1) if t not in mA]; inB = [t for t in range(b0, b1) if t not in mB]
                # نقطة الافتراق: لو الجزء المشترك من جوه متطابق، بنلوّن الكلمة اللي بعده (ولو الآيتين خلصوا: اللي قبله)
                nA = a1 < len(A); nB = b1 < len(B)
                endA = ew_r[0] + a1 - 1 == len(toks(r)); endB = ew_o[0] + b1 - 1 == len(toks(o))
                tail = (nA or nB) and not (nA and nB and A[a1] == B[b1])
                lead = not inA and not inB and not tail and a0 > 0 and b0 > 0
                sa0 = a0 - (1 if lead else 0); sa1 = a1 + (1 if tail and nA else 0)
                sb0 = b0 - (1 if lead else 0); sb1 = b1 + (1 if tail and nB else 0)
                dA = inA + ([a1] if tail and nA else []) + ([a0 - 1] if lead else [])
                return {'matched': matched, 'spanA': (ew_r[0] + sa0, ew_r[0] + sa1 - 1), 'spanB': (ew_o[0] + sb0, ew_o[0] + sb1 - 1),
                        'dA': sorted(ew_r[0] + t for t in dA), 'A': A, 'B': B, 'core': (a0, a1, b0, b1), 'inA': inA, 'inB': inB,
                        'tail': tail, 'nA': nA, 'nB': nB, 'lead': lead, 'eA': ew_r[1] == len(toks(r)), 'eB': ew_o[1] == len(toks(o))}
            r1, r2 = core
            c = core_span(r1, r2)
            pool = refs if len(refs) <= 14 else core + [r for r in refs if r not in core][:12]
            for r in refs[:40]:
                best = None
                for o in pool:
                    if o == r: continue
                    cs = core_span(r, o)
                    if cs and (best is None or cs['matched'] > best['matched']): best = cs
                if not best: continue
                wl = wins[r][1] - wins[r][0] + 1
                if best['matched'] >= (1 if wl <= 1 else 2):
                    spans[r] = list(best['spanA']); shown.append(r)
                    if best['dA']: diffs[r] = best['dA']
            typ = classify_core(c, len(toks(r1)), len(toks(r2))) if c else 'word'
            if typ == 'same' and len(refs) > 2:   # الآيتين الأساسيتين متطابقتين: ندوّر على أقرب آية مختلفة عشان النوع
                for o in refs:
                    if o in core: continue
                    c2 = core_span(r1, o)
                    if c2 and c2['matched'] >= 2:
                        t2 = classify_core(c2, len(toks(r1)), len(toks(o)))
                        if t2 != 'same': typ = t2; break
            for r in refs:
                if r in spans: wins[r] = spans[r]
            if not shown: shown = core
        out.append({'refs': refs, 'shown': shown, 'win': wins, 'diff': diffs, 'type': typ, 'n': n, 'keys': sorted(keys), 'items': iids, 'amal': amal_ids, 'core': core})
    return out, split_log

def classify_core(c, n1, n2):
    """النوع من نص المصحف بس: الاختلاف جوه الجزء المشترك، أو أول كلمة بعده."""
    A, B = c['A'], c['B']; a0, a1, b0, b1 = c['core']
    CA, CB = A[a0:a1], B[b0:b1]
    if CA != CB:
        if sorted(CA) == sorted(CB): return 'order'
        sm = difflib.SequenceMatcher(None, CA, CB, autojunk=False)
        ops = [o for o in sm.get_opcodes() if o[0] != 'equal']
        if all(o[0] in ('insert', 'delete') for o in ops): return 'add'
        if all(o[0] == 'replace' and o[2] - o[1] == o[4] - o[3] for o in ops):
            pairs = [(x, y) for o in ops for x, y in zip(CA[o[1]:o[2]], CB[o[3]:o[4]])]
            if all(_close(x, y) for x, y in pairs): return 'letter'
        return 'word'
    if c['tail']:
        if c['nA'] != c['nB']:
            return 'add' if (c['eA'] if not c['nA'] else c['eB']) else 'word'   # آية خلصت والتانية كمّلت
        x, y = A[a1], B[b1]
        if _close(x, y): return 'letter'
        if a1 == len(A) - 1 and b1 == len(B) - 1 and c['eA'] and c['eB']: return 'end'
        return 'word'
    if c['lead']:
        x, y = A[a0 - 1], B[b0 - 1]
        if _close(x, y): return 'letter'
        return 'word'
    return 'same'

def _close(x, y):
    return _edit(strict_of(x), strict_of(y)) <= 2 and difflib.SequenceMatcher(None, x, y).ratio() >= 0.6

def classify_spans(A, B, endA, endB):
    if not A or not B: return 'word'
    if A == B: return 'same'
    if sorted(A) == sorted(B): return 'order'
    sm = difflib.SequenceMatcher(None, A, B, autojunk=False)
    ops = [o for o in sm.get_opcodes() if o[0] != 'equal']
    if endA and endB and all(o[1] >= len(A) - 1 and o[3] >= len(B) - 1 for o in ops): return 'end'
    if all(o[0] in ('insert', 'delete') for o in ops): return 'add'
    if all(o[0] == 'replace' and o[2] - o[1] == o[4] - o[3] for o in ops):
        pairs = [(x, y) for o in ops for x, y in zip(A[o[1]:o[2]], B[o[3]:o[4]])]
        if all(_edit(strict_of(x), strict_of(y)) <= 2 and difflib.SequenceMatcher(None, x, y).ratio() >= 0.6 for x, y in pairs): return 'letter'
    # كلمة زيادة في أول/آخر الجزء + الباقي متطابق
    return 'word'

def strict_of(w): return strict(w).replace('ا', '')
def _edit(a, b):
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1): cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1]

# ── سطر الضابط الواحد + قايمة المصادر ──
POEM_KEYS = ('sakhawi', 'danfasi', 'numayri', 'jabari')
def best_line(items, iids, amal_notes):
    """أولوية: تذكرة قصيرة منقولة → بيت من نظم تراثي → نص الكسائي/الزركشي/السيوطي (قصير) → فكرة من دروس أ. أمل ثابت. مفيش توليد."""
    cands = []
    for iid in iids:
        it = items[iid]
        if it.get('refOnly'): continue
        rev = 1 if it.get('review') else 0
        for s in it.get('sources', []):
            k = src_key(s); nm = s.get('name') or ''
            if k == TIBYAN: continue
            label = srclabel(s, it)
            m = it.get('mnemonic')
            if m and len(m) <= 70:
                cands.append((0 + rev, len(m), {'x': m, 'k': 'تذكرة', 's': label, 'r': rev}))
            vs = s.get('verses')
            if vs and k in POEM_KEYS:
                t = ' ✽ '.join(v['text'] for v in vs[:2])
                cands.append((1 + rev, len(t), {'x': t, 'k': 'نظم', 's': label, 'r': rev}))
            q = s.get('quote')
            if q and k in POEM_KEYS and len(q) <= 260:
                cands.append((1 + rev, len(q), {'x': q, 'k': 'نظم', 's': label, 'r': rev}))
            if q and k in ('kisai', 'zarkashi', 'suyuti') and len(q) <= 220:
                cands.append((2 + rev, len(q), {'x': q, 'k': 'نص', 's': label, 'r': rev}))
            if m and 70 < len(m) <= 220 and k in ('kisai', 'zarkashi', 'suyuti'):
                cands.append((2 + rev, len(m), {'x': m, 'k': 'نص', 's': label, 'r': rev}))
    for n in amal_notes:
        if n.get('key'):
            cands.append((3 + (1 if n.get('review') else 0), len(n['key']), {'x': n['key'], 'k': 'ربط', 's': 'من دروس أ. أمل ثابت', 'r': 1 if n.get('review') else 0}))
    if not cands: return None
    cands.sort(key=lambda c: (c[0], c[1]))
    return cands[0][2]

def srclabel(s, it):
    nm = str(s.get('name') or '')
    fb = 'facebook' in str(s.get('url') or '') or 'secondhand' in str(s.get('type') or '')
    if fb: return 'منقول عن ' + (re.sub(r'^منقول\s*(عن)?\s*', '', nm) or 'منشور')
    if src_key(s) == 'amal': return 'من دروس أ. أمل ثابت'
    return nm + (('، ' + s['locator']) if s.get('locator') and len(s['locator']) < 60 else '')

def sources_list(items, iids, amal_notes):
    """سطر لكل مصدر مستقل: («انظر: … ص n»، «منقول عن …»، «من دروس أ. أمل ثابت»، «قيد المراجعة»). التبيان آخر حاجة."""
    by = collections.OrderedDict()
    for iid in iids:
        it = items[iid]
        for s in it.get('sources', []):
            k = src_key(s)
            if k in by: by[k]['c'] += 1; continue
            if it.get('refOnly'):
                same = [x for x in it.get('sources', []) if src_key(x) == k]
                lab = it.get('see') if len(it.get('sources', [])) == 1 else ('انظر: ' + short_name(s) + (('، ' + loc_short(s)) if loc_short(s) else ''))
            else:
                lab = srclabel(s, it)
            if k == TIBYAN: lab = 'انظر: مصحف التبيان المفصل' + (('، ' + loc_short(s)) if loc_short(s) else '')
            e = {'l': lab, 'c': 1}
            if s.get('url'): e['u'] = s['url']
            if it.get('review') or 'facebook' in str(s.get('url') or ''): e['r'] = 1
            if k == TIBYAN: e['t'] = 1
            by[k] = e
    if amal_notes and 'amal' not in by:
        e = {'l': 'من دروس أ. أمل ثابت', 'c': len(amal_notes)}
        if any(n.get('review') for n in amal_notes): e['r'] = 1
        by['amal'] = e
    lst = [v for k, v in by.items() if k != TIBYAN] + ([by[TIBYAN]] if TIBYAN in by else [])
    for v in lst:
        if v['c'] == 1: del v['c']
    return lst

def short_name(s):
    nm = str(s.get('name') or '')
    m = re.search(r'«([^»]+)»', nm)
    return m.group(1) if m else nm[:50]
def loc_short(s):
    loc = str(s.get('locator') or '')
    m = re.search(r'ص\s*\d+', loc)
    return m.group(0) if m else (loc if len(loc) < 30 else '')
