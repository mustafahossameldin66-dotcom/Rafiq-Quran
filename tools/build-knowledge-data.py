#!/usr/bin/env python3
"""يحوّل ملفات content-research (v1 + v2) لبيانات التطبيق data/knowledge/ — نقل بس، من غير أي حكم أو شرح من عندنا.

  python3 tools/build-knowledge-data.py --content <content-research dir>

المخرجات:
  data/knowledge/index.json        فهرس صغير لكل آية: ضوابط المتشابهات (رقم البند + الكلمات) — بيتحمّل مع التطبيق
  data/knowledge/mut-NN.json       البنود (v1 + v2/v3؛ v3 بيحل محل v2) متقسّمة ملفات صغيرة + mut-list.json للمكتبة
  (لما content-research/rebuild_v3.sh يطلّع ملفات جديدة: شغّل السكربت ده تاني + node tools/stamp.mjs — من غير تعديل يدوي)
  بنود الإحالة بس (كتب حديثة/OCR/دورات): «انظر: الكتاب، ص n» + المواضع المحسوبة، من غير أي نص منقول
  data/knowledge/tajweed.json      الجزرية (المخارج/الصفات/الراءات/الأبواب) + اللحن — من غير السلسبيل (OCR)
  data/knowledge/warsh-usul.json   «الدرر اللوامع» لابن بري: أبيات حرفية + مواضع الكلمات اللي سمّاها الناظم
  data/knowledge/quiz-<group>.json v1 (264) + v2 (800) + v3، ملف لكل نوع
العلامات: unsourced → «المصدر غير منسوب لمؤلف»؛ منقول عن فيسبوك/غير مباشر → «منقول عن …» + لينك + «قيد المراجعة»؛
تصنيف آلي/اقتباس من مقتطف → «قيد المراجعة».
"""
import argparse, json, os, collections, hashlib

ap = argparse.ArgumentParser(); ap.add_argument('--content', required=True); args = ap.parse_args()
C = args.content; ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'data', 'knowledge'); os.makedirs(OUT, exist_ok=True)
L = lambda f: json.load(open(os.path.join(C, f), encoding='utf-8'))
v1 = L('mutashabihat-rules.json'); v2 = L('mutashabihat-v2.json')
# v3 (لو نزل): نفس شكل v2؛ البنود بنفس الـ id بتستبدل القديمة، وبيتراعى excluded:true
V3 = os.path.join(C, 'mutashabihat-v3.json')
if os.path.exists(V3):
    v3 = json.load(open(V3, encoding='utf-8'))
    byid = {i['id']: i for i in v2['items']}
    for i in v3.get('items', []): byid[i['id']] = i
    v2['items'] = list(byid.values())
    for ref, lst in (v3.get('by_ayah') or {}).items():
        cur = v2['by_ayah'].setdefault(ref, [])
        for e in lst:
            if e not in cur: cur.append(e)
    if v3.get('v1_positions'): v2['v1_positions'] = v3['v1_positions']
# قاعدة (29 نوفمبر): مفيش بند مصدره الوحيد صور صفحات من كتاب «وعلامات» المدفوع (د. سعيد أبو العلا حمزة).
# صور الصفحات بتتشال من المصادر؛ البند اللي مايفضلّوش مصدر بيتخبّى. التذاكر النصية المجانية المنسوبة له بتفضل («منقول عن …» + لينك).
PAID_PAGE_IMAGES = {'https://www.facebook.com/groups/209158441370104/?multi_permalinks=927566952862579',
                    'https://www.facebook.com/groups/209158441370104/?multi_permalinks=1287146926904578'}
def is_paid_page_image(src):
    return src.get('url') in PAID_PAGE_IMAGES or src.get('page_images_of_paid_book') or str(src.get('name', '')).startswith('كتاب «وعلامات»')
excluded_ids = set()
# بنود متخبّية لحد ما سؤالها يتحل (fb-taba-nisa: لسه مش مؤكد إنه نص متداول مش صورة صفحة من «وعلامات»)
HIDE_PENDING = {'fb-taba-nisa'}
# مصادر «إحالة بس» (كتب حديثة / نص OCR / دورات): مفيش نص منقول — «انظر: الكتاب، ص n» + المواضع محسوبة من المصحف
REF_ONLY_TYPES = {'book_reference', 'course_reference'}
SKIP_AYAH = {'7:47', '37:130', '53:26'}  # تقسيم الكلمات مختلف بين النص والمصحف → من غير علامة على الكلمات

# page of each ayah (Madani) from the app's own page data
madani = json.load(open(os.path.join(ROOT, 'data', 'qul-madani-v2.json')))
page_of = {}
for pi, pg in enumerate(madani['pages'], start=1):
    for ln in pg:
        if isinstance(ln[0], int):
            for s, a, w0, gl in ln[1]: page_of.setdefault(f'{s}:{a}', pi)
names = {su['s']: su['name'] for su in json.load(open(os.path.join(ROOT, 'quran-uthmani.json')))}

def flag_from_sources(srcs, status):
    f = {}
    if status == 'unsourced': f['unsourced'] = True
    sec = [s for s in srcs if 'secondhand' in str(s.get('type', '')) or 'facebook' in str(s.get('url', ''))]
    if sec:
        f['via'] = [{'name': s.get('name', ''), 'url': s.get('url', '')} for s in sec]
        f['review'] = True
    if status == 'named_secondhand': f['review'] = True
    return f

def pos(ref, words=None, text=None):
    s, a = map(int, ref.split(':'))
    p = {'ref': ref, 'page': page_of.get(ref), 'surah': names.get(s, '')}
    if words: p['words'] = words
    if text: p['text'] = text
    return p

items = {}
# v1
v1pos = {x['id']: x for x in v2['v1_positions']}
for it in v1['items']:
    vp = v1pos.get(it['id'], {}).get('variants', [])
    variants = []
    for i, v in enumerate(it['variants']):
        ps = {}
        for r in v.get('refs', []): ps[r['ref']] = pos(r['ref'])
        if i < len(vp):
            for p in vp[i].get('positions', []): ps[p['ref']] = pos(p['ref'], p.get('words'), p.get('text'))
        variants.append({'label': v.get('label') or v.get('phrase'), 'count': v.get('count', len(ps)), 'positions': list(ps.values())})
    srcs = it.get('sources', [])
    for x in srcs:
        if 'غير مسمى' in str(x.get('quality', '')): x['unnamed'] = True
    unsourced = bool(srcs) and all(x.get('unnamed') for x in srcs)
    rec = {'id': 'v1:' + it['id'], 'title': it['title'], 'rule': it.get('rule'), 'mnemonic': it.get('quote'), 'note': it.get('note'),
           'sources': srcs, 'variants': variants}
    rec.update(flag_from_sources(srcs, 'unsourced' if unsourced else 'named'))
    items[rec['id']] = rec
# v2 (+v3)
for it in v2['items']:
    if it.get('excluded') or it['id'] in HIDE_PENDING: excluded_ids.add(it['id']); continue
    srcs0 = it.get('sources', [])
    kept = [x for x in srcs0 if not is_paid_page_image(x)]
    if srcs0 and not kept: excluded_ids.add(it['id']); continue
    it = dict(it, sources=kept)
    ref_only = bool(kept) and all(x.get('type') in REF_ONLY_TYPES for x in kept)
    variants = []
    for v in it.get('variants', []):
        ps = [pos(p['ref'], p.get('words'), p.get('text')) for p in v.get('positions', [])]
        label = v.get('label')
        if ref_only:  # العنوان من نص المصحف المحسوب، مش من الـ OCR
            label = next((p.get('text') for p in v.get('positions', []) if p.get('text')), None) or label
        variants.append({'label': label, 'count': v.get('count'), 'positions': ps})
    title = it['title']
    if ref_only and it.get('origin') == 'v3':
        title = ' / '.join(f'«{v["label"]}»' for v in variants if v['label']) or title
    srcs = [{k: x[k] for k in ('type', 'name', 'url', 'locator') if k in x} for x in kept] if ref_only else kept
    rec = {'id': it['id'], 'title': title, 'mnemonic': None if ref_only else it.get('mnemonic'), 'note': None if ref_only else it.get('note'),
           'sources': srcs, 'variants': variants, 'kind': it.get('kind')}
    if ref_only:
        rec['refOnly'] = True
        rec['see'] = it.get('ui_label') or ('انظر: ' + (kept[0].get('name') or '') + (('، ' + kept[0]['locator']) if kept[0].get('locator') else ''))
    if it.get('home_surah'): rec['home'] = it['home_surah']
    rec.update(flag_from_sources(it.get('sources', []), it.get('attribution_status')))
    if it.get('verification', {}).get('flags'): rec['review'] = True; rec['verifyFlags'] = it['verification']['flags']
    items[rec['id']] = rec

index = collections.defaultdict(list)
for ref, lst in v2['by_ayah'].items():
    for e in lst:
        if e['item'] not in items: continue
        index[ref].append([e['item'], e.get('variant', 0)] + ([] if ref in SKIP_AYAH else list(e.get('words') or [])))
missing = [r for r in index if r not in page_of]

# tajweed v2 (no salsabil OCR)
t = L('tajweed-v2.json')
ra = dict(t['ra']); ra.pop('salsabil', None)
lahn = dict(t['lahn']); lahn['secondary'] = [x for x in lahn.get('secondary', []) if 'السلسبيل' not in json.dumps(x, ensure_ascii=False)]
taj = {'title': t['title'], 'policy': t['policy'], 'makharij': t['makharij'], 'sifat': t['sifat'], 'ra': ra, 'lahn': lahn,
       'jazariyya_sections': t['jazariyya_sections'],
       'review': {'makharij': 'تقسيم المخارج إلى 17 مستفاد من ألفاظ الأبيات — قيد المراجعة',
                  'letter_sifat': t['sifat'].get('letter_sifat_status', 'قيد المراجعة'),
                  'ra_sharh': 'اقتباسات الشرح من مقتطفات البحث — قيد المراجعة'}}
for p in ra.get('examples', []):
    for x in p.get('positions', []): x['page'] = x.get('page') or page_of.get(x['ref'])

w = L('warsh-usul-v2.json')
for sec in w['sections']:
    for wd in sec.get('words_named_in_poem', []):
        for x in wd.get('positions', []): x['page'] = x.get('page') or page_of.get(x['ref'])

q1 = L('quizzes.json')['questions']; q2 = L('quizzes-v2.json')['questions']
Q3 = os.path.join(C, 'quizzes-v3.json')
if os.path.exists(Q3):
    byq = {q['id']: q for q in q2}
    for q in json.load(open(Q3, encoding='utf-8')).get('questions', []): byq[q['id']] = q
    q2 = list(byq.values())
qs = []
for q in q1 + q2:
    if q.get('excluded'): continue
    srcl = [x for x in (q.get('source') if isinstance(q.get('source'), list) else [q.get('source')]) if isinstance(x, dict)]
    if srcl and all(is_paid_page_image(x) for x in srcl): continue
    ref = q.get('ref') if isinstance(q.get('ref'), dict) else {}
    if ref.get('item') in excluded_ids: continue
    q = dict(q)
    if q.get('type') == 'complete_verse' and not str(q.get('id', '')).startswith('v2') and 'tuhfa_verse' not in json.dumps(q.get('ref'), ensure_ascii=False):
        q['type'] = 'complete_verse_ayah'
    src = json.dumps(q.get('source'), ensure_ascii=False)
    if q.get('type') == 'madd_type' or 'يراجع' in src or 'secondhand' in src: q['review'] = True
    qs.append(q)
TYPES = {  # تجميع أنواع الأسئلة في 6 أنواع المطلوبة
    'complete_ayah': ['complete_verse_ayah', 'fill_blank', 'starts_with', 'complete_plus_two', 'starts_with_list', 'ends_with_list'],
    'which_surah': ['which_surah', 'where', 'infirad', 'list_positions', 'count_where', 'count', 'ayah_count', 'order_surahs', 'spot_the_difference'],
    'true_false': ['true_false'],
    'complete_verse': ['complete_verse'],
    'ruling': ['tajweed_rule_of_word', 'tajweed_letters', 'rule', 'makhraj', 'ra_ruling', 'lahn_type', 'madd_type', 'warsh_asl'],
    'decode': ['mnemonic_decode'],
}
grp = {t: g for g, ts in TYPES.items() for t in ts}
for q in qs: q['group'] = grp.get(q['type'], 'which_surah')
# 29/11: الاختبار لكل القرآن والمستخدم يختار سورة/جزء → كل سؤال مربوط بآية بياخد s + j (الجزء من صفحة المصحف المدني)
def juz_of_page(p): return 1 if p < 22 else min(30, (p - 2) // 20 + 1)
def anchor(q):
    ref = q.get('ref') if isinstance(q.get('ref'), dict) else {}
    for p in q.get('positions') or ref.get('positions') or []:
        if isinstance(p, dict) and p.get('ref'): return p['ref']
    for k in ('ayah', 'ref'):
        v = ref.get(k)
        if isinstance(v, str) and ':' in v: return v
    for k in ('refs',):
        v = ref.get(k)
        if isinstance(v, list) and v:
            x = v[0]; x = x.get('ref') if isinstance(x, dict) else x
            if isinstance(x, str) and ':' in x: return x
    if isinstance(ref.get('a'), dict) and ref['a'].get('ref'): return ref['a']['ref']
    if ref.get('surah') and isinstance(ref.get('surah'), int):
        a = ref.get('ayah') or (ref.get('ayat') or ref.get('ayahs') or [1])[0]
        return f"{ref['surah']}:{a}"
    it = items.get(ref.get('item')) or items.get('v1:' + str(ref.get('item')))
    if it:
        for v in it['variants']:
            for p in v['positions']: return p['ref']
    return None
for q in qs:
    r = anchor(q)
    if r and r in page_of:
        q['s'] = int(r.split(':')[0]); q['j'] = juz_of_page(page_of[r])

import re
def scrub(o):  # الملفات منشورة على GitHub: من غير أسماء شخصية من ملاحظات البحث
    # بنشيل اسم المستخدم من ملاحظات البحث بس — مش من أسماء المؤلفين والمحققين (محمد مصطفى آيدين، أحمد مصطفى متولي…)
    if isinstance(o, str):
        o = re.sub(r'\s*\((?:طلب )?مصطفى[^)]*\)', '', o).replace('صيغة مصطفى', 'صيغة أخرى')
        return re.sub(r'(?<!محمد )(?<!أحمد )(?<!محمود )(?<!بن )(?<!ابن )مصطفى(?! (?:آيدين|متولي|صادق|الأعظمي|البغا|ديب))', 'المستخدم', o)
    if isinstance(o, list): return [scrub(x) for x in o]
    if isinstance(o, dict): return {k: scrub(v) for k, v in o.items()}
    return o
def dump(name, obj, indent=None):
    obj = scrub(obj)
    b = json.dumps(obj, ensure_ascii=False, separators=(',', ':') if indent is None else None, indent=indent)
    open(os.path.join(OUT, name), 'w', encoding='utf-8').write(b)
    return {'file': name, 'v': hashlib.sha1(b.encode()).hexdigest()[:10], 'bytes': len(b.encode())}

# البنود كتير (v3 ≈ 1000): بتتقسم لملفات صغيرة بتتحمّل على حسب الحاجة + قائمة خفيفة للمكتبة
for f in os.listdir(OUT):
    if f.startswith(('mut-', 'quiz-')) or f in ('mutashabihat.json', 'quizzes.json'): os.remove(os.path.join(OUT, f))
SHARD = 120
ids = list(items)
shard_of = {}
shards = []
for n in range(0, len(ids), SHARD):
    chunk = {i: items[i] for i in ids[n:n + SHARD]}
    k = len(shards)
    for i in chunk: shard_of[i] = k
    shards.append(dump(f'mut-{k:02d}.json', {'items': chunk}))
mut_list = [[i, items[i]['title']] for i in ids]
files = {
    'mutShards': shards,
    'mutList': dump('mut-list.json', {'items': mut_list}),
    'tajweed': dump('tajweed.json', taj),
    'warshUsul': dump('warsh-usul.json', {'title': w['title'], 'policy': w['policy'], 'sections': w['sections']}),
    'quizzes': {**{f'j{j:02d}': dump(f'quiz-j{j:02d}.json', {'questions': [q for q in qs if q.get('j') == j]}) for j in range(1, 31)},
                'general': dump('quiz-general.json', {'questions': [q for q in qs if not q.get('j')]})},
}
print('excluded items:', sorted(excluded_ids))
idx = {'version': 1, 'generated': '2026-11-29', 'counts': {'items': len(items), 'ayahs': len(index), 'quizzes': len(qs),
       'quizByGroup': dict(collections.Counter(q['group'] for q in qs)),
       'quizGeneral': dict(collections.Counter(q['group'] for q in qs if not q.get('j'))),
       'quizByJuz': {j: dict(collections.Counter(q['group'] for q in qs if q.get('j') == j)) for j in range(1, 31)},
       'surahJuz': {s_: sorted({juz_of_page(pg) for k, pg in page_of.items() if int(k.split(':')[0]) == s_}) for s_ in range(1, 115)},
       'quizBySurah': {s_: dict(collections.Counter(q['group'] for q in qs if q.get('s') == s_)) for s_ in range(1, 115)}}, 'files': files, 'shard': shard_of, 'mut': dict(index)}
# ملاحظات «تثبيت وتربيط» من دروس أ. أمل ثابت (ملخّصة بصياغتنا، مش كلامها) — بتظهر على الآية زي الضوابط.
# اللي وضوحه low بيتخبّى. بتتعلّق على أول آية في المدى (أو كل آية في قايمة بفواصل) عشان العلامات تفضل هادية.
NOTES_F = os.path.join(C, 'amal-thabet-notes-v1.json')
notes_idx = collections.defaultdict(list); notes_out = {}
if os.path.exists(NOTES_F):
    nd = json.load(open(NOTES_F, encoding='utf-8'))
    for n in nd['notes']:
        if n.get('confidence') == 'low': continue
        anchors = []
        for part in str(n['ref']).split(','):
            part = part.strip()
            if ':' not in part: part = f"{n['surah']}:{part}"
            su, ay = part.split(':'); anchors.append(f"{int(su)}:{int(ay.split('-')[0])}")
        anchors = [a for a in anchors if a in page_of]
        if not anchors: continue
        rec = {'ref': n['ref'], 'idea': n['idea'], 'key': n.get('key'), 'source': n.get('source') or 'من دروس أ. أمل ثابت',
               'lesson': n.get('lesson_url') or n.get('playlist_url') or n.get('channel_url')}
        if n.get('pair_refs'): rec['pairs'] = [pos(r) for r in n['pair_refs'] if r in page_of]
        if n.get('confidence') == 'medium': rec['review'] = True
        notes_out[n['id']] = rec
        for a in dict.fromkeys(anchors): notes_idx[a].append(n['id'])
    files['notes'] = dump('notes-amal.json', {'credit': 'من دروس أ. أمل ثابت', 'notes': notes_out})
# أفكار الربط من تسجيلات دروس أ. أمل ثابت (amal-thabet-audio-v1.json): ملخّصة بصياغتنا — مفيش صوت ولا نص من الدرس.
# key_phrase موجود في 80 فكرة بس؛ الـ 33 القديمة من غير مفتاح (مش بنألّف مفتاح من عندنا). «منخفضة» بتتخبّى، «متوسطة»/«قيد المراجعة» → قيد المراجعة.
AUDIO_F = os.path.join(C, 'amal-thabet-audio-v1.json')
audio_ideas = []
if os.path.exists(AUDIO_F):
    import re as _re
    for x in json.load(open(AUDIO_F, encoding='utf-8'))['items']:
        if x.get('confidence') == 'منخفضة' and 'قيد المراجعة' not in (x.get('flags') or []): continue  # amal-a-072: بيظهر «قيد المراجعة»
        s_ = int(x['surah']); a0, a1 = int(x['ayah_from']), int(x.get('ayah_to') or x['ayah_from'])
        anchor_ = f'{s_}:{a0}'
        if anchor_ not in page_of: continue
        rel = [r for r in (f'{int(z[0])}:{int(z[1])}' if isinstance(z, list) else str(z).strip() for z in x.get('related_ayahs') or []) if r in page_of]
        detail = _re.sub(r'،?\s*ملف\s+\S+', '', x.get('source_detail') or '').replace('( ', '(').strip()
        rec = {'ref': f'{s_}:{a0}' + (f'-{a1}' if a1 != a0 else ''), 'idea': x['idea_summary'], 'key': x.get('key_phrase'),
               'source': 'من دروس أ. أمل ثابت', 'detail': detail, 'lesson': 'https://www.youtube.com/@املثابت', 'audio': True}
        if rel: rec['pairs'] = [pos(r) for r in rel]
        if x.get('confidence') == 'متوسطة' or 'قيد المراجعة' in (x.get('flags') or []): rec['review'] = True
        notes_out[x['id']] = rec
        notes_idx[anchor_].append(x['id'])
        audio_ideas.append({'id': x['id'], 'refs': [f'{s_}:{a}' for a in range(a0, a1 + 1)] + rel, 'rel': rel, 'type': x.get('type', ''), 'rec': rec})
    files['notes'] = dump('notes-amal.json', {'credit': 'من دروس أ. أمل ثابت', 'notes': notes_out})
idx['notes'] = dict(notes_idx); idx['counts']['notes'] = len(notes_out); idx['counts']['notesAyahs'] = len(notes_idx)
idx['counts']['notesAudio'] = len(audio_ideas)

# ── مجموعات المتشابهات (الكارت الواحد لكل مجموعة) — tools/knowledge_groups.py ──
import sys as _sys; _sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import knowledge_groups as KG
Qd = json.load(open(os.path.join(ROOT, 'quran-uthmani.json'), encoding='utf-8'))
words_of = {(su['s'], v['a']): [w for w in v['text'].split(' ') if KG.LET.search(w)] for su in Qd for v in su['verses']}
grp_items = {k: v for k, v in items.items()}
G, split_log = KG.build_groups(grp_items, page_of, names, words_of, juz_of_page)
# ربط أفكار أ. أمل (اللي فيها آيات متشابهة) + ملاحظاتها اللي فيها pair_refs بالمجموعة اللي فيها نفس الآيات
by_ref = collections.defaultdict(set)
for gi, g in enumerate(G):
    for r in g['refs']: by_ref[r].add(gi)
def attach(note_id, own, rel):
    cand = collections.Counter()
    for r in own:
        for gi in by_ref.get(r, ()): cand[gi] += 1
    best = [(gi, sum(1 for r in rel if r in G[gi]['refs'])) for gi in cand]
    best = [b for b in best if b[1] >= 1]
    if not best: return False
    gi = sorted(best, key=lambda b: (-b[1], len(G[b[0]]['refs'])))[0][0]
    G[gi]['amal'].append(note_id); return True
unattached = []
for x in audio_ideas:
    if not x['rel']: continue
    if not attach(x['id'], x['refs'][:len(x['refs']) - len(x['rel'])], x['rel']):
        unattached.append(x)
for nid, n in notes_out.items():
    if n.get('audio') or not n.get('pairs'): continue
    s_ = n['ref'].split(':')[0] if ':' in n['ref'] else None
    try:
        own = []
        for part in str(n['ref']).split(','):
            part = part.strip(); part = part if ':' in part else f'{s_}:{part}'
            su, ay = part.split(':'); a0 = int(ay.split('-')[0]); a1 = int(ay.split('-')[-1]); own += [f'{int(su)}:{a}' for a in range(a0, a1 + 1)]
    except Exception: continue
    attach(nid, own, [p['ref'] for p in n['pairs']])
# أفكار «تفريق/ضبط متشابه» اللي مالقيناش لها مجموعة → مجموعة صغيرة لوحدها (الآيات من الفكرة نفسها)
SIM_TYPES = ('تفريق متشابه', 'ضابط متشابه', 'متشابه لفظي', 'ضبط لفظ', 'عدّ وتكرار')
syn = {}
for x in unattached:
    if x['type'] in SIM_TYPES and 2 <= len(set(x['refs'])) <= 8:
        syn['amal:' + x['id']] = {'variants': [{'positions': [{'ref': r} for r in dict.fromkeys(x['rel'] + x['refs'][:1])]}], 'sources': [{'name': 'أ. أمل ثابت', 'type': 'teacher_lessons'}]}
if syn:
    G2, _ = KG.build_groups(syn, page_of, names, words_of, juz_of_page)
    for g in G2:
        g['amal'] = [i[5:] for i in g['items']]; g['items'] = []; g['n'] = 1; g['keys'] = ['amal']
    G += G2
# ترتيب ثابت + ids + سطر الضابط + المصادر
def gkey(g): return tuple(map(int, g['refs'][0].split(':')))
G.sort(key=gkey)
grp_out = {}; pages_g = collections.defaultdict(list); type_ct = collections.Counter(); lvl_ct = collections.Counter(); line_ct = collections.Counter()
for n_, g in enumerate(G, start=1):
    gid = f'g{n_:04d}'
    am = [dict(notes_out[i], id=i) for i in dict.fromkeys(g['amal']) if i in notes_out]
    if am and 'amal' not in g['keys']: g['keys'].append('amal'); g['n'] = len(set(g['keys']) - {KG.TIBYAN})
    line = KG.best_line(items, g['items'], am)
    rec = {'r': g['refs'], 'sh': g.get('shown') or g['refs'], 't': g['type'], 'n': g['n'], 'b': 1 if g['n'] >= 2 else 0,
           'w': {r: g['win'][r] for r in (g.get('shown') or g['refs'])[:40]}, 'src': KG.sources_list(items, g['items'], am)}
    if g['diff']: rec['d'] = g['diff']
    if line: rec['ln'] = line
    if g['items']: rec['it'] = g['items'][:30]
    if am: rec['am'] = [a['id'] for a in am]
    grp_out[gid] = rec
    type_ct[g['type']] += 1; lvl_ct['أساسي' if rec['b'] else 'تفاصيل'] += 1; line_ct[line['k'] if line else 'بدون سطر'] += 1
    for p in sorted({page_of[r] for r in g['refs']}): pages_g[p].append(gid)
def rank(gid):
    g = grp_out[gid]; return (-g['n'], 0 if g.get('ln') else 1, len(g['r']) > 12, g['t'] == 'single', gid)
for p in pages_g: pages_g[p].sort(key=rank)
for f in os.listdir(OUT):
    if f.startswith('grp-'): os.remove(os.path.join(OUT, f))
grp_files = {}
for j in range(1, 31):
    pj = {p: pages_g[p] for p in sorted(pages_g) if juz_of_page(p) == j}
    gids = sorted({g for lst in pj.values() for g in lst})
    mj = {r: e for r, e in idx['mut'].items() if juz_of_page(page_of[r]) == j}
    grp_files[f'j{j:02d}'] = dump(f'grp-j{j:02d}.json', {'types': KG.TYPES, 'pages': pj, 'groups': {g: grp_out[g] for g in gids}, 'mut': mj})
files['groups'] = grp_files
files['groupList'] = dump('grp-list.json', {'items': [[gid, g['r'][:6], g['t'], g['n'], (items[g['it'][0]]['title'] if g.get('it') else (g.get('ln') or {}).get('x', ''))[:90]] for gid, g in grp_out.items()]})
idx['counts']['groups'] = len(grp_out); idx['counts']['groupLevels'] = dict(lvl_ct); idx['counts']['groupTypes'] = dict(type_ct); idx['counts']['groupLines'] = dict(line_ct)
idx['counts']['groupsSplitChains'] = len(split_log); idx['counts']['groupMax'] = max(len(g['r']) for g in grp_out.values())
idx['counts']['groupPagesMedian'] = sorted(len(pages_g.get(p, [])) for p in range(1, 605))[302]
idx['counts']['amalAttached'] = sum(len(g.get('am', [])) for g in grp_out.values())
idx['gp'] = {p: len(v) for p, v in pages_g.items()}
# index.json بيتحمّل مع التطبيق: العلامات التفصيلية (mut) اتنقلت لملفات الأجزاء؛ هنا بس قايمة الآيات اللي ليها معرفة
idx['ak'] = ','.join(sorted(set(idx['mut']) | set(idx['notes']), key=lambda r: tuple(map(int, r.split(':')))))
del idx['mut']
print('groups', len(grp_out), dict(lvl_ct), dict(type_ct), dict(line_ct), 'split chains', split_log, 'amal attached', idx['counts']['amalAttached'], 'unattached audio', len(unattached), 'synthetic', len(syn))
files['index'] = dump('index.json', idx)
print(idx['counts'], 'missing pages', missing[:5], {k: (v['bytes'] if 'bytes' in v else sum(x['bytes'] for x in (v if isinstance(v, list) else v.values()))) for k, v in files.items()})
