#!/usr/bin/env python3
"""يحوّل ملفات content-research (v1 + v2) لبيانات التطبيق data/knowledge/ — نقل بس، من غير أي حكم أو شرح من عندنا.

  python3 tools/build-knowledge-data.py --content <content-research dir>

المخرجات:
  data/knowledge/index.json        فهرس صغير لكل آية: ضوابط المتشابهات (رقم البند + الكلمات) — بيتحمّل مع التطبيق
  data/knowledge/mutashabihat.json البنود (v1 38 + v2 102) بمصادرها وكل مواضعها وعلامات المراجعة
  data/knowledge/tajweed.json      الجزرية (المخارج/الصفات/الراءات/الأبواب) + اللحن — من غير السلسبيل (OCR)
  data/knowledge/warsh-usul.json   «الدرر اللوامع» لابن بري: أبيات حرفية + مواضع الكلمات اللي سمّاها الناظم
  data/knowledge/quizzes.json      v1 (264) + v2 (800)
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
    if it.get('excluded'): excluded_ids.add(it['id']); continue
    srcs0 = it.get('sources', [])
    kept = [x for x in srcs0 if not is_paid_page_image(x)]
    if srcs0 and not kept: excluded_ids.add(it['id']); continue
    it = dict(it, sources=kept)
    variants = [{'label': v.get('label'), 'count': v.get('count'), 'positions': [pos(p['ref'], p.get('words'), p.get('text')) for p in v.get('positions', [])]} for v in it.get('variants', [])]
    rec = {'id': it['id'], 'title': it['title'], 'mnemonic': it.get('mnemonic'), 'note': it.get('note'), 'sources': it.get('sources', []),
           'variants': variants, 'kind': it.get('kind')}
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
    'complete_ayah': ['complete_verse_ayah', 'fill_blank', 'starts_with'],
    'which_surah': ['which_surah', 'where', 'infirad', 'list_positions', 'count_where', 'count', 'ayah_count', 'order_surahs', 'spot_the_difference'],
    'true_false': ['true_false'],
    'complete_verse': ['complete_verse'],
    'ruling': ['tajweed_rule_of_word', 'tajweed_letters', 'rule', 'makhraj', 'ra_ruling', 'lahn_type', 'madd_type', 'warsh_asl'],
    'decode': ['mnemonic_decode'],
}
grp = {t: g for g, ts in TYPES.items() for t in ts}
for q in qs: q['group'] = grp.get(q['type'], 'which_surah')

import re
def scrub(o):  # الملفات منشورة على GitHub: من غير أسماء شخصية من ملاحظات البحث
    if isinstance(o, str): return re.sub(r'\s*\((?:طلب )?مصطفى[^)]*\)', '', o).replace('صيغة مصطفى', 'صيغة أخرى').replace('مصطفى', 'المستخدم')
    if isinstance(o, list): return [scrub(x) for x in o]
    if isinstance(o, dict): return {k: scrub(v) for k, v in o.items()}
    return o
def dump(name, obj, indent=None):
    obj = scrub(obj)
    b = json.dumps(obj, ensure_ascii=False, separators=(',', ':') if indent is None else None, indent=indent)
    open(os.path.join(OUT, name), 'w', encoding='utf-8').write(b)
    return {'file': name, 'v': hashlib.sha1(b.encode()).hexdigest()[:10], 'bytes': len(b.encode())}

files = {
    'mutashabihat': dump('mutashabihat.json', {'items': items}),
    'tajweed': dump('tajweed.json', taj),
    'warshUsul': dump('warsh-usul.json', {'title': w['title'], 'policy': w['policy'], 'sections': w['sections']}),
    'quizzes': dump('quizzes.json', {'groups': list(TYPES), 'questions': qs}),
}
print('excluded items:', sorted(excluded_ids))
idx = {'version': 1, 'generated': '2026-11-29', 'counts': {'items': len(items), 'ayahs': len(index), 'quizzes': len(qs),
       'quizByGroup': dict(collections.Counter(q['group'] for q in qs))}, 'files': files, 'mut': dict(index)}
files['index'] = dump('index.json', idx)
print(idx['counts'], 'missing pages', missing[:5], {k: v['bytes'] for k, v in files.items()})
