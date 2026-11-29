#!/usr/bin/env python3
"""يبني data/credits.json («المصادر والشكر») من ملفات البيانات اللي التطبيق بيشحنها فعلًا.

بيقرا: data/knowledge/*.json (الضوابط والأسئلة والتجويد وأصول ورش)، data/tajweed/rules.json،
data/isnad-v1.json، data/i3rab-qac-v1.json، data/warsh/meta.json — فأي مصدر يتشال من المحتوى
(زي «وعلامات») يختفي من الصفحة لوحده. مصادر البيانات/الصوت/الخطوط ثابتة تحت (DATA_SOURCES)
لأنها مش مكتوبة جوه ملفات المحتوى.
الاستخدام: python3 tools/build-credits.py   (بعد build-knowledge-data.py و build-tajweed-data.py)
"""
import json, os, re, glob, collections, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = lambda *p: os.path.join(ROOT, 'data', *p)
BANNED = ('وعلامات',)  # كتاب مدفوع — مايتعرضش (قاعدة مصطفى 29/11)

entries = collections.OrderedDict()


def host(u):
    try: return urllib.parse.urlparse(u).netloc.replace('www.', '')
    except Exception: return ''


def classify(name, typ, url):
    h = host(url or '')
    if typ in ('course_reference', 'teacher_lessons') or 'أمل ثابت' in name or 'دورة' in name or 't.me' in h and 'اختبار' not in name: return 'teachers'
    if 'facebook.com' in h or typ in ('secondhand_facebook', 'secondhand') or name.startswith(('منقول', 'ومنقول')): return 'mnqul'
    if 'محسوب' in name or name.startswith('Al Quran Cloud'): return None
    if name.startswith('المصدر غير منسوب'): return 'mnqul'
    if 't.me' in h or 'مدونة' in name or 'موقع' in name or 'مذكرة' in name: return 'sites'
    return 'books'


def key_of(name, cat):
    n = name
    if cat == 'teachers':
        if 'أمل ثابت' in n: return 'أ. أمل ثابت'
        n = re.sub(r'،?\s*الدرس\s*\d+.*$', '', n)
        return n.strip()
    if cat == 'mnqul':
        m = re.match(r'(?:و)?منقول(?: عن ([^:«(]+))?', n)
        who = (m.group(1) or '').strip(' :،') if m else ''
        return 'منقول عن ' + who if who else 'منقول (غير منسوب لمؤلف)'
    if 'الجزرية' in n or 'المقدمة فيما' in n: return 'الجزرية'
    if 'تحفة الأطفال' in n: return 'تحفة الأطفال'
    m = re.search(r'«([^»]+)»', n)
    if m: return ' '.join(m.group(1).split('(')[0].split()[:2])
    return re.split(r' — |: ', n)[0].strip()


def add(name, url=None, typ=None, extra_urls=()):
    if not name or not isinstance(name, str): return
    if any(b in name for b in BANNED): return
    cat = classify(name, typ, url)
    if not cat: return
    k = (cat, key_of(name, cat))
    e = entries.setdefault(k, {'cat': cat, 'names': collections.Counter(), 'urls': [], 'n': 0, 'ref': False})
    e['n'] += 1
    if typ == 'book_reference': e['ref'] = True
    clean = name
    if cat == 'teachers': clean = re.sub(r'،?\s*الدرس\s*\d+.*$', '', name).strip()
    if cat == 'mnqul': clean = k[1]
    if cat == 'books': clean = re.split(r' — (?:النوع|الباب|باب|منقول)| \(ط\d', name)[0].strip()
    e['names'][clean] += 1
    for u in [url, *extra_urls]:
        if u and isinstance(u, str) and u.startswith('http') and u not in e['urls']:
            if 'facebook.com' in u and any(b in u for b in ('927566952862579', '1287146926904578')): continue
            e['urls'].append(u)


def walk(o):
    if isinstance(o, dict):
        for kk in ('sources', 'source', 'definitions'):
            v = o.get(kk)
            if isinstance(v, dict): v = [v]
            if isinstance(v, list):
                for s in v:
                    if isinstance(s, dict):
                        nm = s.get('name') or (f"{s.get('author')} «{s.get('book')}»" if s.get('book') else None)
                        add(nm, s.get('url'), s.get('type'), [s.get('url2')] if s.get('url2') else s.get('alt_urls') or [])
                    elif isinstance(s, str): add(s)
        for v in o.values(): walk(v)
    elif isinstance(o, list):
        for v in o: walk(v)


files = sorted(glob.glob(D('knowledge', '*.json'))) + [D('tajweed', 'rules.json'), D('isnad-v1.json')]
for f in files:
    if os.path.exists(f) and os.path.basename(f) != 'index.json':
        walk(json.load(open(f, encoding='utf-8')))

CATS = [
    ('books', 'كتب ومتون ومنظومات (منقول منها نصًا، والمصدر والصفحة تحت كل بند)'),
    ('modern', 'كتب بنحيل ليها بالصفحة بس — «انظر: الكتاب، ص n» (من غير نقل نصها)'),
    ('teachers', 'مشايخ ومعلمون ودورات (روابط دروسهم بس — مفيش أي صوت لمعلم جوه التطبيق)'),
    ('sites', 'مواقع ومقالات وقنوات'),
    ('mnqul', 'منقول من مجموعات فيسبوك وتيليجرام (بننسبه لصاحبه لو معروف)'),
]

DATA_SOURCES = [
    {'name': 'QUL — Quranic Universal Library (Tarteel)', 'url': 'https://qul.tarteel.ai', 'use': 'تخطيط المصحف المدني (KFGQPC V2، 604 صفحة) وخطوط QPC V2، وتوقيتات الكلمات لتلاوة الحصري (أمثلة «اسمع الحكم») وعبد الباسط حفص («اسمع الفرق»)', 'credits': 'https://qul.tarteel.ai/credits'},
    {'name': 'مجمع الملك فهد لطباعة المصحف الشريف', 'url': 'https://qurancomplex.gov.sa', 'use': 'خطوط المصحف (QPC V2 وUthmanicHafs)، ونص مصحف المدينة برواية ورش'},
    {'name': 'Quranpedia (الموسوعة القرآنية)', 'url': 'https://quranpedia.net', 'use': 'التفسير الميسر، السراج في بيان غريب القرآن، أسباب النزول للواحدي، ونص ورش المفتوح'},
    {'name': 'Al Quran Cloud', 'url': 'https://alquran.cloud', 'use': 'النص التجويدي الملوّن'},
    {'name': 'cpfair/quran-tajweed', 'url': 'https://github.com/cpfair/quran-tajweed', 'use': 'وسوم أحكام التجويد (رخصة CC BY 4.0، مولّدة آليًا — لسه محتاجة مراجعة شيخ)'},
    {'name': 'Tanzil', 'url': 'https://tanzil.net', 'use': 'النص العثماني المرجعي اللي اتقابلت عليه وسوم التجويد'},
    {'name': 'Quranic Arabic Corpus — Kais Dukes', 'url': 'https://corpus.quran.com', 'use': 'الإعراب والصرف لكل كلمة (GNU GPL)'},
    {'name': 'EveryAyah', 'url': 'https://everyayah.com', 'use': 'التلاوات آية آية، ومنها عبد الباسط برواية ورش'},
    {'name': 'MP3Quran', 'url': 'https://www.mp3quran.net', 'use': 'تلاوات السور كاملة'},
    {'name': 'Quran.com (Quran Foundation)', 'url': 'https://quran.com', 'use': 'بيانات الآيات والصوت عبر واجهاتهم'},
    {'name': 'The Quranic Treebank — NoorBayan', 'url': 'https://github.com/NoorBayan/Quranic', 'use': 'إعراب الجمل في دروس النحو (المرحلة 12) (رخصة MIT)'},
    {'name': 'MASAQ v6 — Majdi Sawalha et al.', 'url': 'https://data.mendeley.com/datasets/9yvrzxktmr/6', 'use': 'مراجعة إعراب الكلمات ومقابلته (CC BY 3.0، doi 10.17632/9yvrzxktmr.6)'},
    {'name': 'Quranpedia dumps — مركز أصول (OsoulCenter)', 'url': 'https://api.quranpedia.net/dumps', 'use': 'ملفات بيانات مفتوحة اتقابل بيها الإعراب'},
    {'name': 'العكبري — «التبيان في إعراب القرآن»', 'url': 'https://shamela.ws', 'use': 'الأمثلة اللي فيها أكتر من وجه إعرابي بتتعلّم «فيه أوجه تانية» وما بتدخلش الأسئلة'},
    {'name': 'متن الآجرومية (ويكي مصدر)', 'url': 'https://ar.wikisource.org', 'use': 'نص دروس النحو'},
    {'name': 'المكتبة الشاملة', 'url': 'https://shamela.ws', 'use': 'نصوص كتب الأسانيد والطبقات'},
]
RECOMMENDED_APPS = [
    {'name': 'مسبار القرآن', 'url': 'https://misbarquran.com/', 'use': 'للتسميع الآلي بالذكاء الاصطناعي — مجاني ويشتغل من غير نت'},
    {'name': 'ترتيل (Tarteel)', 'url': 'https://play.google.com/store/apps/details?id=com.mmmoussa.iqra', 'use': 'للتسميع الآلي بالذكاء الاصطناعي'},
]
RECITERS = ['محمود خليل الحصري (مرتّل، حفص) — أمثلة «اسمع الحكم» وقارئ الحفظ الافتراضي',
            'عبد الباسط عبد الصمد (حفص مرتّل + ورش) — «اسمع الفرق»',
            'وكل القراء الموجودين في قائمة التلاوات — جزاهم الله خيرًا']

out = {'title': 'المصادر والشكر', 'intro': 'كل اللي في التطبيق ده منقول عن ناس تعبوا فيه — ده شكرنا ليهم ونسبة الفضل لأهله. كل ضابط أو سؤال مكتوب تحته مصدره.',
       'groups': [], 'data': DATA_SOURCES, 'reciters': RECITERS, 'apps': RECOMMENDED_APPS,
       'note': 'لو لاحظت مصدر ناقص أو منسوب غلط، بلّغنا ونصلحه.'}
for cat, label in CATS:
    items = []
    for (c, k), e in entries.items():
        c = 'modern' if c == 'books' and e['ref'] else c
        if c != cat: continue
        nm = max(e['names'].items(), key=lambda x: (x[1], -len(x[0])))[0]
        items.append({'name': nm, 'urls': e['urls'][:12], 'count': e['n']})
    items.sort(key=lambda x: -x['count'])
    if items: out['groups'].append({'id': cat, 'label': label, 'items': items})

json.dump(out, open(D('credits.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('credits.json', sum(len(g['items']) for g in out['groups']), 'entries', {g['id']: len(g['items']) for g in out['groups']}, os.path.getsize(D('credits.json')), 'bytes')
