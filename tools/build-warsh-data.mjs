// Build data/warsh-diff-v1.json for phase 11 «من حفص إلى ورش».
//
// Sources (both from Quranpedia open-data dumps, version printed in output):
//   mushafs-4.json.gz  = «مصحف ورش» (KFGQPC Warsh text, "نسخة موافقة للمطبوع")
//   mushafs-1.json.gz  = «مصحف حفص» (KFGQPC Hafs text)
// Usage:
//   node tools/build-warsh-data.mjs <dir-with-mushafs-1-and-4.json.gz>          → data/warsh-diff-v1.json (old sample scope)
//   node tools/build-warsh-data.mjs <dir> --all                                  → the WHOLE Quran, split per juz:
//        data/warsh/meta.json + data/warsh/juz-01.json … juz-30.json (lazy-loaded by js/warsh-diff.js, precached by sw.js)
//   node tools/build-warsh-data.mjs <dir> --all --verify data/warsh-diff-v1.json  → also checks the old sample is reproduced
//
// What it does (mechanical, NO religious judgement):
//   1. Groups Warsh ayahs with the Hafs ayahs they cover (Warsh field number_in_hafs),
//      concatenates the words of each group and aligns them BY WORD POSITION
//      (Warsh 6214 ayahs vs Hafs 6236, so ayah numbers are never used for alignment).
//   2. For every word pair it compares the two official texts letter-by-letter
//      (after removing marks that are only print conventions: waqf signs, sukun shapes,
//      tatweel, open/closed tanween shapes, iqlab mini-meem, silent letters).
//   3. Each remaining difference is labelled by a fixed, documented text pattern
//      (see RULES below). Anything no pattern explains is labelled "farsh".
//   Every label is a mechanical text-diff result and MUST be reviewed by a sheikh
//   مُجاز في ورش before publishing. The app shows that badge permanently.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const root = process.cwd();
const srcDir = process.argv[2];
if (!srcDir) { console.error('usage: node tools/build-warsh-data.mjs <src-dir>'); process.exit(1); }
const readGz = f => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(srcDir, f))).toString('utf8'));
const W = readGz('mushafs-4.json.gz');
const H = readGz('mushafs-1.json.gz');
const appQuran = JSON.parse(fs.readFileSync(path.join(root, 'quran-uthmani.json'), 'utf8'));

// Scope: Juz 'Amma (surahs 78–114 = Madani pages 582–604) + first rub' of Al-Baqarah (2:1–2:25).
const ALL = process.argv.includes('--all');
const VERIFY = process.argv.includes('--verify') ? process.argv[process.argv.indexOf('--verify') + 1] : null;
const inScope = (s, a) => ALL || s >= 78 || (s === 2 && a <= 25);

const STANDALONE = /^[\u06D6-\u06ED\u08CC\u06DE\u06E9]+$/u;
const words = t => String(t || '').trim().split(/\s+/).filter(w => w && !STANDALONE.test(w));
// Warsh words keep every standalone sign (۞ ۩ …) glued to a neighbour word, so joining the words with one
// space gives back the source ayah text exactly (only whitespace normalised).
function wordsKeepSigns(t) {
  const out = []; let pending = '';
  for (const tok of String(t || '').trim().split(/\s+/).filter(Boolean)) {
    if (STANDALONE.test(tok)) { if (out.length) out[out.length - 1] += ' ' + tok; else pending += tok + ' '; }
    else { out.push(pending + tok); pending = ''; }
  }
  return out;
}
// App tokenization (same as js/mushaf-premium.js tokenizeAyah) to verify 1:1 word slots.
function appTokens(text) {
  const out = [];
  for (const tok of String(text || '').trim().split(/\s+/).filter(Boolean)) {
    if (/^[\u06D6-\u06ED\u06DE\u06E9]+$/u.test(tok) && out.length) out[out.length - 1] += tok; else out.push(tok);
  }
  return out;
}

// ── clusters: base letter + its combining marks ──
const isMark = c => /[\u064B-\u065F\u0670\u06D6-\u06ED\u08CA-\u08FF\u0898-\u089F\u0888]/u.test(c); // U+0887 (baseline dot) stands in a letter slot
function clusters(word) {
  const out = [];
  for (const c of word) {
    if (c === '\u0640') continue; // tatweel
    if (isMark(c) && out.length) out[out.length - 1].m.push(c); else out.push({ b: c, m: [] });
  }
  return out;
}
const WASL_FAMILY = new Set(['\u0870', '\u0871', '\u0872', '\u0873', '\u0874', '\u0875', '\u0876']); // Warsh-print alif forms
const HAMZA_BASES = new Set(['أ', 'إ', 'ؤ', 'ئ', 'ء', 'آ']);
const TASHEEL_MARKS = new Set(['\u0887', '\u0888']); // ࢇ ࢈ round dots used in the Warsh print
// marks dropped from both sides before comparing (print conventions only)
const DROP = new Set([
  '\u06D6', '\u06D7', '\u06D8', '\u06D9', '\u06DA', '\u06DB', '\u06DC', '\u06DE', '\u06E9', '\u08CC', // waqf/hizb/sajda
  '\u0652', '\u06E1', // sukun shapes
  '\u06E2', '\u06ED', // iqlab mini meem
]);
const TANWIN = { '\u08F0': '\u064B', '\u08F1': '\u064C', '\u08F2': '\u064D' };
// Hafs KFGQPC: U+0652 (round) and U+06DF mark a letter that is NOT pronounced.
const hafsSilent = cl => cl.m.includes('\u06DF') || (cl.m.includes('\u0652') && /[اويى]/u.test(cl.b));
// Warsh print: alif carrying sukun = silent alif.
const warshSilent = cl => cl.b === 'ا' && cl.m.includes('\u0652');

function canon(cl, side) {
  let b = cl.b;
  if (b === '\u06D2') b = 'ي'; // ے = ya shape of the Warsh print
  if (b === 'ٱ') b = 'ا';
  const m = cl.m.filter(x => !DROP.has(x)).map(x => TANWIN[x] || x);
  return { b, m };
}
const key = c => c.b + [...c.m].sort().join('');

// ── RULES: fixed text patterns, each label tied to a visible sign/letter in the official texts ──
export const RULES = {
  naql: 'النقل',
  ibdal: 'الإبدال',
  tasheel: 'التسهيل',
  taqlil: 'التقليل/الإمالة',
  mimSila: 'صلة ميم الجمع',
  yaZaida: 'الياءات الزوائد',
  yaIdafa: 'ياءات الإضافة',
  madd: 'علامة المد',
  idgham: 'الإدغام (شدّة على أول الكلمة في نص واحد بس)',
  other: 'ضبط مختلف (حروف مقطعة) — غير مصنّف',
  farsh: 'فرش',
};

const HARAKA_TO_TANWIN = { '\u064E': '\u064B', '\u064F': '\u064C', '\u0650': '\u064D' };
function prepare(word, side) {
  let cls = clusters(word);
  const silent = side === 'h' ? hafsSilent : warshSilent;
  cls = cls.filter(c => !silent(c));
  // print conventions handled identically on both sides:
  for (const c of cls) {
    c.m = c.m.filter(x => x !== '\u06E0'); // ۠ (alif dropped in wasl) — the alif itself stays on both sides
    c.m = c.m.filter(x => x !== '\u06E4'); // small high madda attached to the sajda sign (Hafs print)
    c.m = c.m.map(x => TANWIN[x] || x); // open tanween shapes → tanween
    c.m = c.m.map(x => x === '\u0655' ? '\u0654' : x); // hamza mark below/above on a kursi (ـِٔ / ـِٕ) = same hamza
  }
  // haraka + iqlab mini-meem (ۢ / ۭ) at the end of a word = tanween written for iqlab
  for (let k = 0; k < cls.length; k++) {
    const c = cls[k];
    const isEnd = k === cls.length - 1 || (k === cls.length - 2 && /[اى]/u.test(cls[k + 1].b) && !cls[k + 1].m.length);
    if (isEnd && (c.m.includes('\u06E2') || c.m.includes('\u06ED'))) {
      c.m = c.m.map(x => HARAKA_TO_TANWIN[x] || x).filter(x => x !== '\u06E2' && x !== '\u06ED');
    }
  }
  // small ya / small waw written inside a word (إِۦلَٰفِ) = a letter → its own cluster (final ones = sila, kept as marks)
  {
    const ex2 = [];
    cls.forEach((c, k) => {
      const smalls = c.m.filter(x => x === '\u06E6' || x === '\u06E5');
      if (k < cls.length - 1 && smalls.length) { ex2.push({ b: c.b, m: c.m.filter(x => !smalls.includes(x)) }); for (const x of smalls) ex2.push({ b: x === '\u06E6' ? 'ي' : 'و', m: [] }); }
      else ex2.push(c);
    });
    cls = ex2;
  }
  // superscript (dagger) alif → its own alif cluster (يَدَٰهُ ≡ يَدَاهُ)
  const ex = [];
  for (const c of cls) {
    if (c.m.includes('\u0670')) {
      const rest = c.m.filter(x => x !== '\u0670');
      const madd = rest.includes('\u0653');
      ex.push({ b: c.b, m: rest.filter(x => x !== '\u0653') });
      ex.push({ b: 'ا', m: madd ? ['\u0653'] : [], dagger: true });
    } else ex.push(c);
  }
  cls = ex;
  // a plain alif written right after a dagger alif (rare double writing) is ignored
  // fathatan written on the final alif/ya (Warsh print) ≡ on the letter before it (Hafs print)
  for (let k = 1; k < cls.length; k++) {
    const c = cls[k];
    if (/[اى]/u.test(c.b) && c.m.includes('\u064B')) { c.m = c.m.filter(x => x !== '\u064B'); cls[k - 1].m.push('\u064B'); }
  }
  return cls;
}

// Compare one aligned word pair. ctx = { prevH, nextW } (neighbouring words in reading order).
// Returns { usul:[ruleIds], farsh:boolean }
const VOWELS = /[\u064E\u064F\u0650]/u;
const hasVowel = c => c && c.m.some(x => VOWELS.test(x) || /[\u064B-\u064D]/u.test(x));
const isNaqlStart = w => { const c = clusters(w)[0]; return !!c && WASL_FAMILY.has(c.b) && !c.m.includes('\u06EC'); };
const endsSakinOrTanwin = w => {
  const cl = prepare(w, 'h'); const last = cl[cl.length - 1]; if (!last) return false;
  if (last.m.some(x => /[\u064B-\u064D]/u.test(x))) return true;
  const prev = cl[cl.length - 2];
  if (/[اى]/u.test(last.b) && !last.m.length && prev && prev.m.some(x => /[\u064B-\u064D]/u.test(x))) return true; // tanween before final alif
  return !hasVowel(last) && !/[اوىي]/u.test(last.b);
};
function comparePair(hw, ww, ctx = {}) {
  const hc = prepare(hw, 'h'), wc = prepare(ww, 'w');
  const usul = new Set();
  // Huruf muqatta'a (Hafs letters carry no vowels at all): Warsh print marks them differently → "other"
  if (hc.length && hc.every(c => !hasVowel(c)) && hc.some(c => c.m.includes('\u0653'))) {
    return hw === ww ? { usul: [], farsh: false } : { usul: ['other'], farsh: false };
  }
  const Hn = hc.map(c => { const k = canon(c, 'h'); return { b: k.b, m: k.m, hamza: HAMZA_BASES.has(c.b), wasl: c.b === 'ٱ' }; });
  const Wn = wc.map(c => {
    const k = canon(c, 'w');
    const sk = c.m.includes('\u0652');
    let b = k.b, m = k.m;
    if (m.includes('\u065C') && !WASL_FAMILY.has(b) && b !== 'ا') usul.add('taqlil');
    if (WASL_FAMILY.has(b)) {
      const kind = m.includes('\u06EC') ? 'wasl' : (b === '\u0876' || m.some(x => TASHEEL_MARKS.has(x)) ? 'tasheel' : 'alifForm');
      return { b: 'ا', m: [], kind };
    }
    if (m.includes('\u065C')) { m = m.filter(x => x !== '\u065C'); if (!m.some(x => VOWELS.test(x))) m = [...m, '\u064E']; } // the taqlil dot stands in place of the fatha
    if (b === '\u0887' || b === '\u0888' || m.some(x => TASHEEL_MARKS.has(x))) return { b: 'ء', m: m.filter(x => !TASHEEL_MARKS.has(x)), kind: 'tasheel' };
    return { b, m, sk };
  });
  const eqBase = (h, w) => h.b === w.b || (h.hamza && (w.kind || /[اوي]/u.test(w.b))) || (h.wasl && w.b === 'ا') || (h.b === 'ى' && w.b === 'ي') || (h.b === 'ي' && w.b === 'ى');
  const n = Hn.length, m = Wn.length;
  const dp = Array.from({ length: n + 1 }, () => new Int16Array(m + 1));
  for (let a = n - 1; a >= 0; a--) for (let b = m - 1; b >= 0; b--) dp[a][b] = eqBase(Hn[a], Wn[b]) ? dp[a + 1][b + 1] + 1 : Math.max(dp[a + 1][b], dp[a][b + 1]);
  const ops = [];
  let a = 0, b = 0;
  while (a < n || b < m) {
    if (a < n && b < m && eqBase(Hn[a], Wn[b]) && dp[a][b] === dp[a + 1][b + 1] + 1) { ops.push(['=', Hn[a], Wn[b], a]); a++; b++; }
    else if (b < m && (a >= n || dp[a][b + 1] >= dp[a + 1][b])) { ops.push(['+', null, Wn[b], a]); b++; }
    else { ops.push(['-', Hn[a], null, a]); a++; }
  }
  let farsh = false;
  const lastIdx = n - 1;
  const naqlNext = ctx.nextW && isNaqlStart(ctx.nextW);
  for (let k = 0; k < ops.length; k++) {
    const [op, h, w, ai] = ops[k];
    // a letter the Hafs print marks as not pronounced is written with plain sukun in the Warsh print (أُوْلَٰٓئِكَ)
    if (op === '+' && w.sk && /[اوي]/u.test(w.b) && !w.m.length) continue;
    if (op !== '=') { farsh = true; continue; }
    if (h.wasl) continue; // hamzat al-wasl in both (Warsh print shows it with its own alif forms)
    if (h.hamza && w.kind === 'tasheel') { usul.add('tasheel'); continue; }
    if (h.hamza && (w.kind === 'alifForm' || (ai === 0 && w.b === 'ا' && w.b !== h.b && ctx.prevH && endsSakinOrTanwin(ctx.prevH)))) { usul.add('naql'); continue; }
    if (h.hamza && /[اوي]/u.test(w.b) && w.m.includes('\u0654')) continue; // Warsh print draws the hamza after its seat (ےـُٔ) — still a hamza
    if (h.hamza && w.b !== h.b && /[اوي]/u.test(w.b)) {
      // Hafs "لۡأ" (lam without vowel) → Warsh "لَا": naql inside the word after al-
      const prevOp = ops[k - 1];
      if (prevOp && prevOp[0] === '=' && prevOp[1].b === 'ل' && !hasVowel(prevOp[1]) && hasVowel(prevOp[2])) { usul.add('naql'); continue; }
      usul.add('ibdal');
      continue;
    }
    if (key(h) === key(w)) continue;
    const hm = new Set(h.m), wm = new Set(w.m);
    const diffMarks = [...new Set([...hm, ...wm])].filter(x => hm.has(x) !== wm.has(x));
    const only = (...xs) => diffMarks.every(x => xs.includes(x));
    // the vowel the lam of al- gets in the naql (handled with the hamza that follows)
    if (h.b === 'ل' && !hasVowel(h) && hasVowel(w) && ops[k + 1]?.[1]?.hamza) continue;
    // last letter gets a vowel because the next word starts with naql
    if (ai === lastIdx && naqlNext && !hasVowel(h) && only('\u064E', '\u064F', '\u0650')) { usul.add('naql'); continue; }
    if (!diffMarks.length) continue; // ى / ي shape only
    if (only('\u0653')) { usul.add('madd'); continue; }
    if (h.b === 'م' && wm.has('\u064F') && wm.has('\u06E5') && !hm.has('\u064F')) { usul.add('mimSila'); continue; }
    if (ai === lastIdx && h.b !== 'ه' && wm.has('\u06E6') && !hm.has('\u06E6') && only('\u06E6', '\u0653')) { usul.add('yaZaida'); continue; }
    if (ai === lastIdx && h.b === 'ي' && wm.has('\u064E') && !hm.has('\u064E') && only('\u064E', '\u0653')) { usul.add('yaIdafa'); continue; }
    // doubled lam after hamzat al-wasl or lam (الَّذين، الَّيل، لِلَّه): its shadda/fatha are not written in the Warsh print
    if (h.b === 'ل' && ai >= 1 && (Hn[ai - 1].wasl || Hn[ai - 1].b === 'ل') && !w.m.length && only('\u0651', '\u064E')) continue;
    // shadda of idgham with ghunna on the first letter (ي ن م و) is written in the Warsh print only
    if (ai === 0 && /[ينمو]/u.test(h.b) && only('\u0651')) continue;
    // shadda on the first letter (ل ر) in one print only = sign of idgham vs. no idgham
    if (ai === 0 && only('\u0651')) { usul.add('idgham'); continue; }
    farsh = true;
  }
  return { usul: [...usul], farsh };
}


// ── v2 helpers: letter skeleton (no marks, unified alif/ya/hamza seats) for aligning groups whose word counts differ ──
function skeleton(w) {
  let o = '';
  for (const c of String(w).split(' ').filter(x => !STANDALONE.test(x)).join('')) {
    if (c === '\u0640' || isMark(c) || c === '\u0887' || c === '\u0888') continue;
    if (WASL_FAMILY.has(c) || 'ٱأإآ'.includes(c)) o += 'ا';
    else if ('ىےئ'.includes(c)) o += 'ي';
    else if (c === 'ؤ') o += 'و';
    else if (c === 'ء') continue;
    else o += c;
  }
  return o.replace(/ا/g, '');
}
function alignWords(H, Wd, sid) {
  const n = H.length, m = Wd.length, hk = H.map(x => skeleton(x.text)), wk = Wd.map(x => skeleton(x.text));
  const dp = Array.from({ length: n + 1 }, () => new Int16Array(m + 1));
  for (let a = n - 1; a >= 0; a--) for (let b = m - 1; b >= 0; b--) dp[a][b] = hk[a] === wk[b] ? dp[a + 1][b + 1] + 1 : Math.max(dp[a + 1][b], dp[a][b + 1]);
  const outS = []; let a = 0, b = 0, run = null;
  const flush = () => { if (run && (run.hs.length || run.ws.length)) outS.push(run); run = null; };
  while (a < n || b < m) {
    if (a < n && b < m && hk[a] === wk[b] && dp[a][b] === dp[a + 1][b + 1] + 1) { flush(); outS.push({ h: H[a], w: Wd[b] }); a++; b++; }
    else { run = run || { span: true, hs: [], ws: [] }; if (b < m && (a >= n || dp[a][b + 1] >= dp[a + 1][b])) { run.ws.push(Wd[b]); b++; } else { run.hs.push(H[a]); a++; } }
  }
  flush();
  // Al-Fatiha: the basmala is read but not counted as an ayah in Warsh → its 4 words are compared with the Warsh print's basmala
  return outS.flatMap(st => {
    if (st.span && sid === 1 && !st.ws.length && st.hs.every(x => x.loc.startsWith('1:1:'))) {
      const bw = wordsKeepSigns(W.data.bismillah);
      if (bw.length === st.hs.length) return st.hs.map((h, i) => ({ h, w: { text: bw[i], wa: 0, last: false }, basmala: true }));
    }
    return [st];
  });
}

// ── build groups ──
const hafsMap = new Map();
for (const s of H.data.surahs) for (const a of s.ayahs) hafsMap.set(`${Number(a.surah)}:${a.number}`, a);
const appMap = new Map();
for (const s of appQuran) for (const v of s.verses) appMap.set(`${s.s}:${v.a}`, v.text);

const out = { words: {}, warshAyahs: {} };
const stats = { pairs: 0, diff: 0, farsh: 0, usul: {}, groupsSkipped: [], groupsAligned: [], spans: [] };
const chunks = {}; const juzOfAyah = {};
const stream = []; // every aligned pair of the whole Quran in reading order (for neighbour context)
for (const s of W.data.surahs) {
  const sid = Number(s.id);
  const groups = [];
  for (const a of s.ayahs) {
    const hs = (a.number_in_hafs || []).map(Number);
    const last = groups[groups.length - 1];
    if (last && hs.some(x => last.h.includes(x))) { last.w.push(a); for (const x of hs) if (!last.h.includes(x)) last.h.push(x); }
    else groups.push({ w: [a], h: [...hs] });
  }
  for (const g of groups) {
    const scoped = g.h.some(x => inScope(sid, x));
    const hWords = [], wWords = [];
    for (const ha of g.h) {
      const hv = hafsMap.get(`${sid}:${ha}`);
      const ws = words(hv?.text);
      if (scoped) {
        const app = appTokens(appMap.get(`${sid}:${ha}`));
        if (ws.length !== app.length) stats.groupsSkipped.push(`${sid}:${ha} app/kfgqpc word count ${app.length}/${ws.length}`);
      }
      ws.forEach((w, i) => hWords.push({ loc: `${sid}:${ha}:${i + 1}`, text: w, juz: Number(hv?.juz) }));
    }
    for (const wa of g.w) {
      const ws = wordsKeepSigns(wa.text);
      ws.forEach((w, i) => wWords.push({ text: w, wa: wa.number, last: i === ws.length - 1 }));
      if (scoped) out.warshAyahs[`${sid}:${wa.number}`] = { text: wa.text.trim().split(/\s+/).join(' '), hafs: g.h, marker: wa.marker };
    }
    if (hWords.length !== wWords.length) {
      // v2: different word counts (Al-Fatiha basmala + 3 real farsh ayahs) → align by letter skeleton;
      // matched words are compared as usual, unmatched runs become ONE farsh span (no guessing inside it).
      if (scoped) stats.groupsAligned.push(`${sid}:${g.h.join(',')} word count H${hWords.length}/W${wWords.length}`);
      if (!ALL) { stream.push(null); continue; }
      for (const st of alignWords(hWords, wWords, sid)) stream.push({ ...st, scoped });
      continue;
    }
    hWords.forEach((hw, i) => stream.push({ h: hw, w: wWords[i], scoped }));
  }
}
const putRec = (loc, rec, juz, sid, wa) => {
  out.words[loc] = rec;
  if (!ALL) return;
  const c = chunks[juz] || (chunks[juz] = { words: {}, warshAyahs: {} });
  c.words[loc] = rec;
  const wk = `${sid}:${wa}`;
  if (wa && !c.warshAyahs[wk] && out.warshAyahs[wk]) c.warshAyahs[wk] = out.warshAyahs[wk];
  juzOfAyah[loc.split(':').slice(0, 2).join(':')] = juz;
};
stream.forEach((p, i) => {
  if (!p || !p.scoped) return;
  if (p.span) {
    // one farsh record on the first Hafs word holding the whole Warsh run; the other Hafs words of the run are empty slots
    const sid = Number((p.hs[0] || stream[i - 1]?.h || stream[i + 1]?.h).loc.split(':')[0]);
    const wText = p.ws.map(x => x.text).join(' ');
    const wa = (p.ws[0] || stream[i - 1]?.w || stream[i + 1]?.w)?.wa;
    stats.spans.push(`${(p.hs[0] || {}).loc || 'after ' + stream[i - 1]?.h.loc}: H «${p.hs.map(x => x.text).join(' ')}» / W «${wText}»`);
    if (!p.hs.length) { // Warsh has an extra word: append it to the previous Hafs word's record
      const prev = stream[i - 1]; const r = prev && out.words[prev.h.loc];
      if (r) { r.w = r.w + ' ' + wText; r.h = r.h || prev.h.text; if (!r.f) { r.f = 1; stats.farsh++; if (!r.u) stats.diff++; } if (p.ws.at(-1).last) r.end = 1; }
      return;
    }
    p.hs.forEach((hw, k) => {
      const rec = k === 0 ? { w: wText, wa, h: p.hs.map(x => x.text).join(' '), f: 1, sp: p.hs.length } : { w: '', wa, h: hw.text, f: 1, cont: 1 };
      if (k === p.hs.length - 1 && p.ws.length && p.ws.at(-1).last) rec.end = 1;
      stats.pairs++; stats.diff++; stats.farsh++;
      putRec(hw.loc, rec, hw.juz, sid, wa);
    });
    return;
  }
  const ctx = { prevH: stream[i - 1]?.h?.text, nextW: stream[i + 1]?.w?.text };
  const strip = w => w.split(' ').filter(x => !STANDALONE.test(x)).join('');
  const r = comparePair(p.h.text, strip(p.w.text), { prevH: ctx.prevH, nextW: ctx.nextW && strip(ctx.nextW) });
  stats.pairs++;
  const rec = { w: p.w.text, wa: p.w.wa };
  if (p.w.last) rec.end = 1; // a Warsh ayah ends after this word
  if (p.basmala) rec.b = 1; // Al-Fatiha basmala: read in Warsh but not counted as an ayah
  if (r.farsh || r.usul.length) {
    stats.diff++;
    rec.h = p.h.text;
    if (r.farsh) { rec.f = 1; stats.farsh++; }
    if (r.usul.length) { rec.u = r.usul; for (const u of r.usul) stats.usul[u] = (stats.usul[u] || 0) + 1; }
  }
  putRec(p.h.loc, rec, p.h.juz, Number(p.h.loc.split(':')[0]), p.w.wa);
});

// v2: the app's own Hafs text splits a few words differently from the KFGQPC Hafs text (15:7 «لَّوْ مَا» vs «لَّوۡمَا»).
// Data is keyed by the APP's word slots, so re-key those ayahs by letter skeleton (whole record on the first slot, empty rest).
if (ALL) {
  for (const [k, appText] of appMap) {
    const app = appTokens(appText), [sid, a] = k.split(':').map(Number);
    const kf = words(hafsMap.get(k)?.text);
    if (!kf.length || app.length === kf.length) continue;
    const old = kf.map((_, i) => out.words[`${k}:${i + 1}`]);
    if (old.some(r => !r)) continue;
    const nw = []; let i = 0, j = 0, ok = true;
    while (i < kf.length && j < app.length) {
      let ki = i + 1, aj = j + 1;
      while (skeleton(kf.slice(i, ki).join('')) !== skeleton(app.slice(j, aj).join(''))) {
        if (skeleton(kf.slice(i, ki).join('')).length < skeleton(app.slice(j, aj).join('')).length) ki++; else aj++;
        if (ki > kf.length || aj > app.length) { ok = false; break; }
      }
      if (!ok) break;
      const recs = old.slice(i, ki);
      const merged = recs.length === 1 ? { ...recs[0] } : { ...recs.at(-1), w: recs.map(r => r.w).filter(Boolean).join(' '), h: kf.slice(i, ki).join(' '), f: recs.some(r => r.f) ? 1 : undefined };
      nw.push(merged);
      for (let x = j + 1; x < aj; x++) nw.push({ w: '', wa: merged.wa, cont: 1, ...(merged.f ? { f: 1, h: app[x] } : {}) });
      if (aj - j > 1 && merged.end) { delete merged.end; nw.at(-1).end = 1; }
      i = ki; j = aj;
    }
    if (!ok || nw.length !== app.length) { stats.groupsSkipped.push(`${k} app re-key failed`); continue; }
    const juz = Number(hafsMap.get(k).juz);
    kf.forEach((_, x) => { delete out.words[`${k}:${x + 1}`]; delete chunks[juz]?.words[`${k}:${x + 1}`]; });
    nw.forEach((r, x) => { for (const f in r) if (r[f] === undefined) delete r[f]; out.words[`${k}:${x + 1}`] = r; if (chunks[juz]) chunks[juz].words[`${k}:${x + 1}`] = r; });
    stats.rekeyed = (stats.rekeyed || []).concat(`${k} kfgqpc ${kf.length} → app ${app.length}`);
  }
}

const meta = {
  version: 1,
  scope: 'جزء عمّ (السور 78–114، صفحات 582–604) + أول ربع البقرة (2:1–2:25)',
  scopeTest: { surahFrom: 78, baqarahTo: 25 },
  riwaya: 'ورش عن نافع',
  tariq: 'الأزرق — حسب وصف مصحف المدينة النبوية برواية ورش (مجمع الملك فهد)، والتقليل الظاهر في النص بيوافقه. لازم يتأكد من الشيخ.',
  warshSource: { name: W.data.name, description: W.data.description, publisher: 'مجمع الملك فهد لطباعة المصحف الشريف', via: 'Quranpedia open data (الموسوعة القرآنية)', file: 'mushafs-4.json.gz', version: W.license?.version, url: 'https://api.quranpedia.net/dumps' },
  hafsSource: { name: H.data.name, description: H.data.description, via: 'Quranpedia open data', file: 'mushafs-1.json.gz', version: H.license?.version },
  method: 'مقارنة آلية لنص ورش الرسمي بنص حفص الرسمي كلمة بكلمة حسب موضع الكلمة (مش رقم الآية)، والتصنيف بأنماط نصية ثابتة مكتوبة في tools/build-warsh-data.mjs. كل الفروق نتيجة مقارنة نصوص آلية ومحتاجة مراجعة شيخ مُجاز في ورش.',
  reviewed: false,
  rules: RULES,
  stats,
};
if (!ALL) {
  const file = { meta, words: out.words, warshAyahs: out.warshAyahs };
  fs.writeFileSync(path.join(root, 'data/warsh-diff-v1.json'), JSON.stringify(file));
  console.log(JSON.stringify(stats, null, 1));
  console.log('bytes', fs.statSync(path.join(root, 'data/warsh-diff-v1.json')).size);
} else {
  // per-surah: number of Hafs ayahs that have Warsh data (= all ayahs whose word counts align)
  const ayahsWithFarsh = new Set(), ayahsWithAny = new Set();
  let words = 0;
  for (const [loc, r] of Object.entries(out.words)) { words++; const k = loc.split(':').slice(0, 2).join(':'); if (r.f) ayahsWithFarsh.add(k); if (r.f || r.u) ayahsWithAny.add(k); }
  const covered = new Set(Object.keys(out.words).map(l => l.split(':').slice(0, 2).join(':')));
  const missingAyahs = [];
  for (const k of hafsMap.keys()) if (!covered.has(k)) missingAyahs.push(k);
  meta.version = 2;
  meta.scope = 'القرآن كله (604 صفحة)';
  meta.scopeTest = { all: true };
  meta.split = 'per-juz';
  meta.missingAyahs = missingAyahs; // Hafs ayahs with no aligned Warsh words (shown as «البيانات مش متاحة» for that part)
  meta.counts = { words, ayahs: covered.size, ayahsWithFarsh: ayahsWithFarsh.size, ayahsWithAnyDiff: ayahsWithAny.size, farshWords: stats.farsh, diffWords: stats.diff, warshAyahs: Object.keys(out.warshAyahs).length };
  meta.juzOfAyahFirst = {}; // first Hafs ayah of every juz (s:a) → juz, enough for the app to pick the files of a page
  for (const [k, j] of Object.entries(juzOfAyah)) { const cur = meta.juzOfAyahFirst[j]; const [s, a] = k.split(':').map(Number); if (!cur || s < cur[0] || (s === cur[0] && a < cur[1])) meta.juzOfAyahFirst[j] = [s, a]; }
  const dir = path.join(root, 'data/warsh');
  fs.mkdirSync(dir, { recursive: true });
  let total = 0;
  meta.files = {};
  for (const [j, c] of Object.entries(chunks)) {
    const name = `juz-${String(j).padStart(2, '0')}.json`, f = path.join(dir, name);
    const body = JSON.stringify({ juz: Number(j), words: c.words, warshAyahs: c.warshAyahs });
    fs.writeFileSync(f, body);
    meta.files[j] = { file: name, v: crypto.createHash('sha1').update(body).digest('hex').slice(0, 10), bytes: Buffer.byteLength(body) };
    total += Buffer.byteLength(body);
  }
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ meta }));
  console.log(JSON.stringify({ counts: meta.counts, usul: stats.usul, skipped: stats.groupsSkipped, aligned: stats.groupsAligned, spans: stats.spans, rekeyed: stats.rekeyed, missing: missingAyahs.length }, null, 1));
  console.log('juz files', Object.keys(chunks).length, 'total bytes', total, 'meta bytes', fs.statSync(path.join(dir, 'meta.json')).size);
  if (VERIFY) {
    const old = JSON.parse(fs.readFileSync(path.join(root, VERIFY), 'utf8'));
    const diffs = [];
    for (const [loc, r] of Object.entries(old.words)) { const n = out.words[loc]; if (JSON.stringify(n) !== JSON.stringify(r)) diffs.push({ loc, old: r, now: n }); }
    for (const [k, a] of Object.entries(old.warshAyahs)) { if (JSON.stringify(out.warshAyahs[k]) !== JSON.stringify(a)) diffs.push({ k, old: a, now: out.warshAyahs[k] }); }
    console.log('VERIFY old sample', Object.keys(old.words).length, 'words,', Object.keys(old.warshAyahs).length, 'Warsh ayahs → differences:', diffs.length);
    for (const d of diffs.slice(0, 10)) console.log(JSON.stringify(d));
  }
}
