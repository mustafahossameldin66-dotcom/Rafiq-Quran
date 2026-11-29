// Phase 12 — «اتعلّم العربي من اللي إنت حافظه»: builds data/i3rab-qac-v1.json
//   node tools/build-i3rab-data.mjs
// Inputs (kept in tools/data-src so the build is reproducible offline):
//   • quranic-corpus-morphology-0.4.txt.gz — Quranic Arabic Corpus morphology v0.4 (Kais Dukes, GNU GPL),
//     verbatim copy (gzipped) of the official download, fetched 2026-11-28 from the mirror
//     http://textminingthequran.com/data/quranic-corpus-morphology-0.4.txt (official: http://corpus.quran.com/download).
//   • i3rab-syntax-overlay.json.gz — sentence roles (مبتدأ، حال، تمييز، بدل…) built by tools/build-i3rab-syntax-overlay.py
//     from «The Quranic Treebank» (NoorBayan, MIT; built on the Quranic Arabic Corpus; via the Quranpedia dump),
//     each word cross-checked with MASAQ (Sawalha et al., CC BY 3.0) and «التبيان في إعراب القرآن» للعكبري (أوجه check).
//   • ajrumiyya-wikisource.txt — متن الآجرومية from Arabic Wikisource (only CSS + zero-width spaces stripped).
// RULE: every label is assembled mechanically from the corpus tags through the FIXED term table below
// (terms copied from corpus.quran.com tagset.jsp / morphologicalfeatures.jsp and the corpus' own Arabic
// word pages). No sentence is written by hand or by AI. Matn text is copied verbatim.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'tools', 'data-src');
const OUT = path.join(ROOT, 'data', 'i3rab-qac-v1.json');

const raw = zlib.gunzipSync(fs.readFileSync(path.join(SRC, 'quranic-corpus-morphology-0.4.txt.gz'))).toString('utf8').replace(/\r/g, '');
const header = raw.split('\n').filter(l => l.startsWith('#')).join('\n');
const qacNotice = header.split('# PLEASE DO NOT REMOVE OR CHANGE THIS COPYRIGHT BLOCK')[1].trim();
const tanzilNotice = header.split('# PLEASE DO NOT REMOVE OR CHANGE THIS COPYRIGHT BLOCK')[2].trim();

// Ayahs whose word split differs between the corpus and the app's Madani page / text → data not available.
const EXCLUDED = ['2:181', '7:47', '8:6', '13:37', '53:26'];

/* ── fixed term table (documented in PHASE12-NOTES.md) ── */
const POS_TERM = { N: 'اسم', PN: 'اسم علم', ADJ: 'صفة', IMPN: 'اسم فعل أمر', PRON: 'ضمير منفصل', DEM: 'اسم اشارة', REL: 'اسم موصول', T: 'ظرف زمان', LOC: 'ظرف مكان',
  P: 'حرف جر', EMPH: 'لام التوكيد', IMPV: 'لام الامر', PRP: 'لام التعليل', CONJ: 'حرف عطف', SUB: 'حرف مصدري', ACC: 'حرف نصب', AMD: 'حرف استدراك', ANS: 'حرف جواب',
  AVR: 'حرف ردع', CAUS: 'حرف سببية', CERT: 'حرف تحقيق', CIRC: 'حرف حال', COM: 'واو المعية', COND: 'أداة شرط', EQ: 'حرف تسوية', EXH: 'حرف تحضيض', EXL: 'حرف تفصيل',
  EXP: 'أداة استثناء', FUT: 'حرف استقبال', INC: 'حرف ابتداء', INT: 'حرف تفسير', INTG: 'أداة استفهام', NEG: 'حرف نفي', PREV: 'حرف كاف', PRO: 'حرف نهي', REM: 'حرف استئنافية',
  RES: 'أداة حصر', RET: 'حرف اضراب', RSLT: 'حرف واقع في جواب الشرط', SUP: 'حرف زائد', SUR: 'حرف فجاءة', VOC: 'حرف نداء', INL: 'حروف مقطعة' };
// Prefix phrases exactly as the corpus' Arabic word pages print them (validated on 2:102, 3:41–43).
const PREFIX_PHRASE = { 'w:CONJ': 'الواو عاطفة', 'f:CONJ': 'الفاء عاطفة', 'w:REM': 'الواو استئنافية', 'f:REM': 'الفاء استئنافية', 'l:EMPH': 'اللام لام التوكيد', 'ya': 'أداة نداء' };
const CASE = { NOM: 'مرفوع', ACC: 'منصوب', GEN: 'مجرور' };
const CASE_F = { NOM: 'مرفوعة', ACC: 'منصوبة', GEN: 'مجرورة' };
const MOOD = { SUBJ: 'منصوب', JUS: 'مجزوم' };
const ROLE = {
  subj: 'ضمير متصل في محل رفع فاعل',
  naib: 'ضمير متصل في محل رفع نائب فاعل',
  kaan: 'ضمير متصل في محل رفع اسم «كان»',
  obj: 'ضمير متصل في محل نصب مفعول به',
  idafa: 'ضمير متصل في محل جر بالاضافة',
  inna: 'ضمير متصل في محل نصب اسم «ان»',
  plain: 'ضمير متصل',
};
const JARR = 'جار ومجرور';
const AMB_NOTE = 'فيه أوجه تانية';

// Subject-type suffix forms (Buckwalter, after dropping the corpus' orthographic marks ^ , ` @ ~ .).
const SUBJ_FORMS = new Set(['w', 'wA', 'wo', 'woA', 'wuA', 'wna', 'wona', 'A', 'Ani', 'ta', 'tu', 'ti', 'tum', 'tumo', 'tumu', 'tumuw', 'tumaA', 'tun', 'tuna', 'na', 'Y', 'iY', 'yna', 'iyna', 'taA', 'wuna', 'wn']);
const WE_FORMS = new Set(['naA', 'na', 'nA']);
const OBJ_ONLY = /^(hu|hi|haA|hum|humo|humu|him|himo|himu|humaA|himaA|hun|huna|hin|hina|kum|kumo|kumu|kumaA|kun|kuna|ka|ki|niY|niYa|ni|nY|ho)$/;
const norm = f => String(f).replace(/[\^,`@~.]/g, '');
const pgnOf = feats => feats.find(x => /^[123][MF]?[SDP]$/.test(x)) || '';

/* ── parse ── */
const words = new Map(); // "s:a:w" -> [{form, tag, feats[]}]
const ayahLen = new Map();
for (const line of raw.split('\n')) {
  const m = /^\((\d+):(\d+):(\d+):(\d+)\)\t([^\t]*)\t([^\t]*)\t(.*)$/.exec(line);
  if (!m) continue;
  const [, s, a, w] = m;
  const key = `${s}:${a}:${w}`;
  if (!words.has(key)) words.set(key, []);
  words.get(key).push({ form: m[5], tag: m[6], feats: m[7].split('|') });
  const ak = `${s}:${a}`;
  ayahLen.set(ak, Math.max(ayahLen.get(ak) || 0, Number(w)));
}

const stats = { subj: 0, naib: 0, kaan: 0, obj: 0, amb: 0 };
function analyse(segs) {
  const parts = [];
  const f = { verb: false, impf: false, gen: false, subj: false, pass: false, kaan: false, inna: false, adj: false, conj: false, obj: false, zarf: false, exp: false, voc: false, jarr: false };
  let amb = false;
  const stemIdx = segs.findIndex(x => x.feats[0] === 'STEM');
  const stem = segs[stemIdx];
  const sf = stem ? stem.feats : [];
  const pos = stem ? stem.tag : '';
  const has = x => sf.includes(x);
  const caseOf = () => sf.find(x => CASE[x]);
  const prefixes = segs.slice(0, Math.max(0, stemIdx));
  let hasP = false;
  for (const p of prefixes) {
    if (p.tag === 'DET') continue;
    const id = p.feats[1].replace(/\+$/, '');
    if (p.tag === 'P') { hasP = true; continue; }
    if (p.tag === 'CONJ') f.conj = true;
    if (p.tag === 'VOC') f.voc = true;
    parts.push(PREFIX_PHRASE[id] || POS_TERM[p.tag] || p.tag);
  }
  // stem
  let stemLabel = '';
  if (pos === 'V') {
    f.verb = true;
    stemLabel = has('PERF') ? 'فعل ماض' : has('IMPV') ? 'فعل أمر' : 'فعل مضارع';
    if (has('IMPF')) f.impf = true;
    const mood = sf.find(x => x.startsWith('MOOD:'));
    if (mood && MOOD[mood.slice(5)]) stemLabel += ' ' + MOOD[mood.slice(5)];
    if (has('PASS')) { stemLabel += ' مبني للمجهول'; f.pass = true; }
    if (has('SP:kaAn')) f.kaan = true;
  } else if (pos === 'N' || pos === 'PN' || pos === 'ADJ') {
    const c = caseOf();
    if (c === 'GEN') f.gen = true;
    if (pos === 'ADJ') { f.adj = true; stemLabel = 'صفة' + (c ? ' ' + CASE_F[c] : ''); }
    else if (pos === 'PN' && sf.includes('LEM:{ll~ah')) stemLabel = 'لفظ الجلالة' + (c ? ' ' + CASE[c] : '');
    else stemLabel = POS_TERM[pos] + (c ? ' ' + CASE[c] : '');
  } else if (pos === 'T' || pos === 'LOC') {
    const c = caseOf();
    stemLabel = POS_TERM[pos] + (c ? ' ' + CASE[c] : '');
    if (c === 'ACC') f.zarf = true;
  } else if (pos === 'ACC') {
    stemLabel = 'حرف نصب';
    if (has('SP:<in~')) { f.inna = true; stemLabel = 'حرف نصب من اخوات «ان»'; }
  } else if (pos) {
    stemLabel = POS_TERM[pos] || pos;
    if (pos === 'EXP') f.exp = true;
    if (pos === 'CONJ') f.conj = true;
    if (pos === 'VOC') f.voc = true;
  }
  if (hasP && stem && ['N', 'PN', 'ADJ', 'PRON', 'DEM', 'REL', 'T', 'LOC'].includes(pos)) { parts.push(JARR); f.jarr = true; }
  else if (hasP) parts.push(POS_TERM.P);
  if (pos === 'P' && segs.slice(stemIdx + 1).some(x => x.tag === 'PRON')) { f.jarr = true; parts.push(JARR); stemLabel = ''; }
  // like the corpus' Arabic pages: prefixed preposition + noun is printed as «جار ومجرور» only
  if (stemLabel && !f.jarr) parts.push(stemLabel);

  // suffixes
  const sufs = segs.slice(stemIdx + 1);
  let firstPron = true;
  for (const x of sufs) {
    if (x.tag === 'EMPH') { parts.push('نون التوكيد'); continue; }
    if (x.tag !== 'PRON') { if (POS_TERM[x.tag]) parts.push(POS_TERM[x.tag]); continue; }
    const ppgn = (x.feats[1] || '').split(':')[1] || '';
    let role = 'plain';
    if (pos === 'V') {
      const form = norm(x.form);
      const vpgn = pgnOf(sf);
      if (firstPron) {
        let subj = null;
        if (OBJ_ONLY.test(form)) subj = false;
        else if (WE_FORMS.has(form) && ppgn === '1P') subj = has('PERF') && vpgn === '1P' ? true : (vpgn === '1P' ? null : false);
        else if (SUBJ_FORMS.has(form)) subj = ppgn === vpgn ? true : null;
        if (subj === null) { amb = true; role = 'plain'; stats.amb++; }
        else if (subj) {
          if (has('SP:kaAn')) { role = 'kaan'; stats.kaan++; }
          else if (has('SP:kaAd')) { role = 'plain'; }
          else if (has('PASS')) { role = 'naib'; stats.naib++; f.pass = true; }
          else { role = 'subj'; stats.subj++; f.subj = true; }
        } else { role = 'obj'; stats.obj++; f.obj = true; }
      } else { role = 'obj'; stats.obj++; f.obj = true; }
      firstPron = false;
    } else if (['N', 'PN', 'ADJ', 'T', 'LOC'].includes(pos)) role = 'idafa';
    else if (pos === 'ACC' && has('SP:<in~')) role = 'inna';
    else if (pos === 'P') role = null;
    if (role) parts.push(ROLE[role]);
  }
  if (amb) parts.push(AMB_NOTE);
  return { label: parts.filter(Boolean).join(' · '), f, amb };
}

/* ── lessons (order = متن الآجرومية) ── */
const ajr = fs.readFileSync(path.join(SRC, 'ajrumiyya-wikisource.txt'), 'utf8');
const sections = {};
{
  const lines = ajr.split('\n');
  const kalamLine = lines.find(l => l.includes('الكـلام هو اللفظ المركب'));
  sections['باب الكلام'] = kalamLine.slice(kalamLine.indexOf('الكـلام هو اللفظ'));
  for (let i = 0; i < lines.length; i++) {
    const m = /^### (.+)$/.exec(lines[i]);
    if (m) sections[m[1].trim()] = (lines[i + 1] || '').trim();
  }
}
/* ── sentence-role overlay (Treebank + MASAQ + العكبري) ── */
const OV = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(SRC, 'i3rab-syntax-overlay.json.gz'))).toString('utf8'));
// overlay flag → app flag (explicit noun فاعل/مفعول به extend the existing pronoun flags)
const OV_FLAG = { subjN: 'subj', objN: 'obj' };
const ov = new Map(); // "s:a:w" -> [{flag, term, st}]  st: 0 confirmed, 1 Treebank-only / أوجه, 2 MASAQ-only
for (const [f, d] of Object.entries(OV.flags)) for (const [s, a, w, st] of d.rows) {
  const k = `${s}:${a}:${w}`; if (!ov.has(k)) ov.set(k, []);
  ov.get(k).push({ flag: OV_FLAG[f] || f, term: d.term, st });
}
const SYN_SRC = 'المصدر: The Quranic Treebank (NoorBayan، مبني على Quranic Arabic Corpus) · متراجع مع MASAQ';
const sec = name => { if (!sections[name]) throw new Error('missing matn section ' + name); return sections[name].trim(); };
// bit = which flag marks a target word for the exercise / colouring. null → data not available yet.
const LESSONS = [
  { id: 'kalam', title: 'الاسم والفعل والحرف', bab: 'باب الكلام', flag: 'verb', target: 'الفعل', prompt: 'دوس على الفعل في الآية دي' },
  { id: 'i3rab', title: 'الإعراب', bab: 'باب الإعراب', flag: 'gen', target: 'اسم مجرور', prompt: 'دوس على كلمة فيها اسم مجرور' },
  { id: 'af3al', title: 'الأفعال', bab: 'باب الأَفعال', flag: 'impf', target: 'الفعل المضارع', prompt: 'دوس على الفعل المضارع' },
  { id: 'fa3il', title: 'الفاعل', bab: 'باب الفاعل', flag: 'subj', target: 'الفاعل', prompt: 'دوس على الكلمة اللي فيها الفاعل', scope: 'الفاعل المضمر (الضمير المتصل بالفعل) من وسوم Quranic Arabic Corpus، والفاعل الظاهر (اسم بعد الفعل) من The Quranic Treebank بعد مراجعته مع MASAQ.', syn: true },
  { id: 'naib', title: 'نائب الفاعل', bab: 'باب المفعول الذي لم يسم فاعله', flag: 'pass', target: 'الفعل المبني للمجهول', prompt: 'دوس على الفعل المبني للمجهول' },
  { id: 'mubtada', title: 'المبتدأ والخبر', bab: 'باب المبتدإ والخبر', flag: 'mubtada', target: 'المبتدأ', prompt: 'دوس على المبتدأ', syn: true },
  { id: 'kaan', title: 'كان وأخواتها', bab: 'باب العوامل الداخلة على المبتدإ والخبر', flag: 'kaan', target: '«كان» أو أخت من أخواتها', prompt: 'دوس على «كان» أو أختها' },
  { id: 'inna', title: 'إن وأخواتها', bab: 'باب العوامل الداخلة على المبتدإ والخبر', flag: 'inna', target: '«إنّ» أو أخت من أخواتها', prompt: 'دوس على «إنّ» أو أختها' },
  { id: 'zanna', title: 'ظننت وأخواتها', bab: 'باب ظننت وأخواتها', flag: 'zanna', target: '«ظنّ» أو أخت من أخواتها', prompt: 'دوس على الفعل اللي من «ظننت وأخواتها»', syn: true },
  { id: 'na3t', title: 'النعت', bab: 'باب النعت', flag: 'adj', target: 'الصفة', prompt: 'دوس على الصفة (النعت)' },
  { id: 'atf', title: 'العطف', bab: 'باب العطف', flag: 'conj', target: 'حرف العطف', prompt: 'دوس على الكلمة اللي فيها حرف عطف' },
  { id: 'tawkid', title: 'التوكيد', bab: 'باب التوكيد', flag: 'tawkid', target: 'التوكيد (نفس، عين، كل، أجمع)', prompt: 'دوس على كلمة التوكيد', syn: true },
  { id: 'badal', title: 'البدل', bab: 'باب البدل', flag: 'badal', target: 'البدل', prompt: 'دوس على البدل', syn: true },
  { id: 'maf3ul', title: 'المفعول به', bab: 'باب المفعول به', flag: 'obj', target: 'المفعول به', prompt: 'دوس على الكلمة اللي فيها مفعول به', scope: 'المفعول به الضمير المتصل بالفعل من وسوم Quranic Arabic Corpus، والمفعول به الظاهر (اسم منصوب) من The Quranic Treebank بعد مراجعته مع MASAQ.', syn: true },
  { id: 'masdar', title: 'المصدر (المفعول المطلق)', bab: 'باب المصدر', flag: 'masdar', target: 'المفعول المطلق', prompt: 'دوس على المفعول المطلق', syn: true },
  { id: 'zarf', title: 'ظرف الزمان وظرف المكان', bab: 'باب ظرف الزمان وظرف المكان', flag: 'zarf', target: 'الظرف', prompt: 'دوس على ظرف الزمان أو المكان' },
  { id: 'hal', title: 'الحال', bab: 'باب الحال', flag: 'hal', target: 'الحال', prompt: 'دوس على الحال', syn: true },
  { id: 'tamyiz', title: 'التمييز', bab: 'باب التمييز', flag: 'tamyiz', target: 'التمييز', prompt: 'دوس على التمييز', syn: true },
  { id: 'istithna', title: 'الاستثناء', bab: 'باب الاستثناء', flag: 'exp', target: 'أداة الاستثناء', prompt: 'دوس على أداة الاستثناء' },
  { id: 'la', title: 'لا النافية للجنس', bab: 'باب لا', flag: 'la', target: '«لا» النافية للجنس', prompt: 'دوس على «لا» النافية للجنس', syn: true },
  { id: 'munada', title: 'المنادى', bab: 'باب المنادى', flag: 'voc', target: 'حرف النداء', prompt: 'دوس على الكلمة اللي فيها حرف النداء' },
  { id: 'ajlih', title: 'المفعول لأجله', bab: 'باب المفعول لأجله', flag: 'ajlih', target: 'المفعول لأجله', prompt: 'دوس على المفعول لأجله', syn: true },
  { id: 'ma3ah', title: 'المفعول معه', bab: 'باب المفعول معه', flag: 'ma3ah', target: 'المفعول معه', prompt: 'دوس على المفعول معه', syn: true },
  { id: 'makhfud', title: 'مخفوضات الأسماء', bab: 'باب مخفوضات الأسماء', flag: 'jarr', target: 'الجار والمجرور', prompt: 'دوس على الجار والمجرور' },
];
const FLAG_ORDER = [...new Set(LESSONS.map(l => l.flag).filter(Boolean))];

/* ── encode ── */
const labels = [], labelIdx = new Map();
const combos = [], comboIdx = new Map();
const surahs = {};
const counts = Object.fromEntries(FLAG_ORDER.map(k => [k, 0]));
const ambCounts = Object.fromEntries(FLAG_ORDER.map(k => [k, 0]));
if (FLAG_ORDER.length > 30) throw new Error('too many flags for 32-bit masks');
for (let s = 1; s <= 114; s++) {
  const arr = [];
  for (let a = 1; ayahLen.has(`${s}:${a}`); a++) {
    if (EXCLUDED.includes(`${s}:${a}`)) { arr.push(0); continue; }
    const n = ayahLen.get(`${s}:${a}`);
    const row = [];
    for (let w = 1; w <= n; w++) {
      const r = analyse(words.get(`${s}:${a}:${w}`) || []);
      const { f, amb } = r;
      let label = r.label;
      const ambF = new Set();
      for (const o of ov.get(`${s}:${a}:${w}`) || []) {
        if (f[o.flag] && (o.flag === 'subj' || o.flag === 'obj')) { if (o.st === 0) label += ' · ' + o.term; continue; } // already a pronoun target from QAC
        if (o.st === 2) { ambF.add(o.flag); continue; }                                // MASAQ-only: never a 'wrong' answer
        label += ' · ' + o.term + (o.st === 1 ? ' (' + AMB_NOTE + ')' : '');
        f[o.flag] = true; if (o.st === 1) ambF.add(o.flag);
      }
      if (!labelIdx.has(label)) { labelIdx.set(label, labels.length); labels.push(label); }
      let bits = 0;
      let ambBits = 0;
      FLAG_ORDER.forEach((k, i) => { if (f[k] && !ambF.has(k)) { bits |= (1 << i); counts[k]++; } if (ambF.has(k)) { ambBits |= (1 << i); ambCounts[k]++; if (f[k]) bits |= (1 << i); } });
      const ck = `${labelIdx.get(label)}|${bits}|${amb ? 1 : 0}|${ambBits}`;
      // combo = [label, bits, amb(1 = whole word «فيه أوجه تانية»), ambBits (per-lesson «فيه أوجه تانية»)]
      if (!comboIdx.has(ck)) { comboIdx.set(ck, combos.length); combos.push(ambBits ? [labelIdx.get(label), bits, amb ? 1 : 0, ambBits] : amb ? [labelIdx.get(label), bits, 1] : [labelIdx.get(label), bits]); }
      row.push(comboIdx.get(ck));
    }
    arr.push(row);
  }
  surahs[s] = arr;
}

const out = {
  meta: {
    version: 2,
    built: new Date().toISOString().slice(0, 10),
    source: 'Quranic Arabic Corpus',
    sourceUrl: 'http://corpus.quran.com',
    wordUrl: 'https://corpus.quran.com/wordmorphology.jsp?location=',
    corpusVersion: 'morphology 0.4',
    corpusNotice: qacNotice,
    tanzilNotice,
    license: 'GNU GPL (Quranic Arabic Corpus) — النص القرآني نفسه من التطبيق، مش من الملف ده.',
    method: 'كل وصف اتجمّع آليًا من وسوم المدونة الصرفية (Quranic Arabic Corpus) عن طريق جدول مصطلحات ثابت مأخوذ من صفحات المدونة نفسها. مفيش جملة إعراب مكتوبة بإيد حد أو بالذكاء الاصطناعي.',
    roleRule: 'أول ضمير متصل بعد الفعل يبقى فاعل (أو نائب فاعل لو الفعل مبني للمجهول، أو اسم «كان») لو شكله من ضمائر الرفع (و، ا، ت، ن النسوة، ي المخاطبة، «نا» مع الماضي للمتكلمين) وكان شخصه وعدده ونوعه زي الفعل. غير كده يبقى مفعول به. أي حالة مش واضحة: «فيه أوجه تانية» وما تدخلش الاختبار.',
    syntax: {
      source: 'The Quranic Treebank', author: 'NoorBayan، مبني على Quranic Arabic Corpus (د. Kais Dukes)', url: 'https://github.com/NoorBayan/Quranic', license: 'MIT',
      via: 'Quranpedia dumps (مركز أصول)', viaUrl: 'https://api.quranpedia.net/dumps', viaVersion: OV.meta.quranpedia.license_version,
      check: OV.meta.masaq, akbari: OV.meta.akbari,
      method: 'الدور النحوي (مبتدأ، حال، تمييز، بدل…) منقول من وسم الكلمة في The Quranic Treebank زي ما هو. الكلمة بتدخل التمرين بس لو MASAQ (إعراب مستقل راجعه متخصصين) قال نفس الدور، ولو العكبري في «التبيان» ما ذكرش فيها أكتر من وجه. غير كده: «فيه أوجه تانية» وما تدخلش التمرين.',
      line: SYN_SRC,
      terms: [...new Set(Object.values(OV.flags).map(d => d.term))],
    },
    excludedAyahs: EXCLUDED,
    excludedNote: 'الآيات دي تقسيم كلماتها في المدونة مختلف عن صفحة المصحف المدني، فبياناتها مش متاحة لسه.',
    flags: FLAG_ORDER,
    terms: { pos: POS_TERM, prefix: PREFIX_PHRASE, case: CASE, caseFem: CASE_F, mood: MOOD, roles: ROLE, jarr: JARR, amb: AMB_NOTE },
    matnSource: {
      name: 'متن الآجرومية — محمد بن داود الصنهاجي (ابن آجروم، ت 723هـ)',
      edition: 'نسخ ويكي مصدر لـ«كتاب الآجرومية في النحو (مخطوطة 1592)»',
      url: 'https://ar.wikisource.org/wiki/الآجرومية_في_النحو',
      note: 'النص منقول بالحرف من النسخة دي (حتى لو فيها غلطات نسخ صغيرة)، ومفيش شرح مكتوب من عندنا.',
    },
  },
  lessons: LESSONS.map((l, i) => ({ id: l.id, n: i + 1, title: l.title, bab: l.bab, matn: sec(l.bab), flag: l.flag, target: l.target || null, prompt: l.prompt || null, scope: l.scope || null,
    source: l.syn ? SYN_SRC : null, quizable: l.flag ? counts[l.flag] > 0 : false })),
  labels,
  combos,
  surahs,
};
fs.writeFileSync(OUT, JSON.stringify(out));
console.log('wrote', path.relative(ROOT, OUT), fs.statSync(OUT).size, 'bytes; labels', labels.length, 'combos', combos.length);
console.log('roles', JSON.stringify(stats));
console.log('flag counts', JSON.stringify(counts));
console.log('amb counts', JSON.stringify(ambCounts));
