/* ═══════════════════════════════════════════════════════════════════════════════
   محرك التسميع التلقائي (المرحلة 9ب) — حسابات بس، من غير واجهة.
   بيشتغل في الـ Web Worker (js/tasmee-worker.js) وفي الصفحة وفي Node (اختبارات الدقة).

   • logMel(): نقل حرفي لـ FeatureExtractor بتاع faster-whisper (اللي موديل HisnLabs اتدرّب عليه):
     n_fft 400، hop 160، شباك hann، 80 mel (Slaney)، log10، قص عند (max − 8)، (x + 4) / 4، من غير padding لـ 30 ثانية.
   • ctcDecode(): نقل حرفي لـ hear() في inference.py (best path، 0.4 ثانية سكوت قبل وبعد، الوقت والاحتمال لكل رمز).
   • listen(): نقل لـ imam.listen() من محرك القواعد بتاع HisnLabs (imam.py, Apache-2.0)، بالعربي بس.
     المرجع المتوقع (expected) محسوب مسبقًا بـ imam.expected() + quran-transcript لكل آية في
     data/tasmee-ref-hafs.json، لأن الـ phonetizer بتاعهم Python ومينفعش يشتغل في المتصفح.
   • اللي مش منقول: recited() (تقسيم الآية لو وقفت في نصها ورجعت كلمتين) و صفات الحروف (محتاجة أوزان PyTorch).
   • الحاجات اللي بتاعتنا إحنا (مش من HisnLabs): alignSegment() (محاذاة المقطع كله آية آية)، تقسيم الصوت
     على السكتات، كشف "الكلمة اتبدّلت" و"الآية اتقفزت" للمستوى أ، وتعلية السقف للكلمات اللي اتلغت كتير.
   ═══════════════════════════════════════════════════════════════════════════════ */
(function (root) {
  'use strict';
  const SR = 16000, NFFT = 400, HOP = 160, NMEL = 80, LEAD = Math.round(SR * 0.4);
  const VOCAB = ['ء','ب','ت','ث','ج','ح','خ','د','ذ','ر','ز','س','ش','ص','ض','ط','ظ','ع','غ','ف','ق','ك','ل','م','ن','ه','و','ي','ا','ۦ','ۥ','َ','ُ','ِ','۪','ـ','ٲ','ڇ','ں','۾','ۜ','ؙ'];
  const KINDS = ['madd','qalqalah','ikhfa','iqlab','ghunnah','idgham_ghunnah','shadda','idgham'];
  const RULES = ['','NormalMaddRule','MonfaselMaddRule','MottaselMaddRule','MottaselMaddPauseRule','LazemMaddRule','AaredMaddRule','LeenMaddRule','BadalMadd','LeenHamzaMadd'];

  // ── FFT مركّب (400 = 2^4 · 5^2) ──
  function factorize(n) { const f = []; for (const p of [4, 2, 3, 5]) while (n % p === 0) { f.push(p); n /= p; } let p = 7; while (n > 1) { while (n % p === 0) { f.push(p); n /= p; } p += 2; } return f; }
  function makeFFT(n) {
    const fac = factorize(n);
    const cos = new Float64Array(n), sin = new Float64Array(n);
    for (let k = 0; k < n; k++) { cos[k] = Math.cos(-2 * Math.PI * k / n); sin[k] = Math.sin(-2 * Math.PI * k / n); }
    function rec(re, im, off, stride, len, outRe, outIm, outOff, fi) {
      if (len === 1) { outRe[outOff] = re[off]; outIm[outOff] = im[off]; return; }
      const p = fac[fi], m = len / p;
      for (let q = 0; q < p; q++) rec(re, im, off + q * stride, stride * p, m, outRe, outIm, outOff + q * m, fi + 1);
      const tr = new Float64Array(p), ti = new Float64Array(p);
      const step = n / len;
      for (let k = 0; k < m; k++) {
        for (let q = 0; q < p; q++) {
          const idx = outOff + q * m + k, tw = (q * k * step) % n;
          const a = outRe[idx], b = outIm[idx];
          tr[q] = a * cos[tw] - b * sin[tw]; ti[q] = a * sin[tw] + b * cos[tw];
        }
        for (let r = 0; r < p; r++) {
          let sr = 0, si = 0;
          for (let q = 0; q < p; q++) { const tw = (q * r * m * step) % n; sr += tr[q] * cos[tw] - ti[q] * sin[tw]; si += tr[q] * sin[tw] + ti[q] * cos[tw]; }
          outRe[outOff + r * m + k] = sr; outIm[outOff + r * m + k] = si;
        }
      }
    }
    return (re, im, outRe, outIm) => rec(re, im, 0, 1, n, outRe, outIm, 0, 0);
  }
  let fft400 = null, melFilters = null, hann = null;
  function melBank() {
    // faster_whisper FeatureExtractor.get_mel_filters(16000, 400, 80) — نفس المعادلات بالظبط
    const nb = NFFT / 2 + 1, fftf = new Float64Array(nb);
    for (let i = 0; i < nb; i++) fftf[i] = i * SR / NFFT;
    const maxMel = 45.245640471924965, mels = new Float64Array(NMEL + 2);
    for (let i = 0; i < NMEL + 2; i++) mels[i] = maxMel * i / (NMEL + 1);
    const fsp = 200 / 3, minLogHz = 1000, minLogMel = minLogHz / fsp, logstep = Math.log(6.4) / 27;
    const freqs = mels.map(m => m >= minLogMel ? minLogHz * Math.exp(logstep * (m - minLogMel)) : fsp * m);
    const W = new Float32Array(NMEL * nb);
    for (let m = 0; m < NMEL; m++) {
      const enorm = 2 / (freqs[m + 2] - freqs[m]);
      for (let k = 0; k < nb; k++) {
        const lower = -(freqs[m] - fftf[k]) / (freqs[m + 1] - freqs[m]);
        const upper = (freqs[m + 2] - fftf[k]) / (freqs[m + 2] - freqs[m + 1]);
        W[m * nb + k] = Math.max(0, Math.min(lower, upper)) * enorm;
      }
    }
    return W;
  }
  /** audio: Float32Array 16 kHz mono (already with LEAD silence). → {data: Float32Array [80 × frames], frames} */
  function logMel(audio) {
    if (!fft400) { fft400 = makeFFT(NFFT); melFilters = melBank(); hann = new Float64Array(NFFT); for (let i = 0; i < NFFT; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / NFFT); }
    const n = audio.length, pad = NFFT / 2;
    const at = i => { // numpy 'reflect' padding
      if (i < 0) i = -i; if (i >= n) i = 2 * (n - 1) - i; return audio[Math.max(0, Math.min(n - 1, i))];
    };
    const frames = Math.floor(n / HOP); // 1 + n/HOP frames، والأخير بيتشال (stft[..., :-1])
    const nb = NFFT / 2 + 1, out = new Float32Array(NMEL * frames);
    const re = new Float64Array(NFFT), im = new Float64Array(NFFT), oR = new Float64Array(NFFT), oI = new Float64Array(NFFT), pw = new Float64Array(nb);
    let mx = -Infinity;
    for (let t = 0; t < frames; t++) {
      const s0 = t * HOP - pad;
      for (let i = 0; i < NFFT; i++) { re[i] = at(s0 + i) * hann[i]; im[i] = 0; }
      fft400(re, im, oR, oI);
      for (let k = 0; k < nb; k++) pw[k] = oR[k] * oR[k] + oI[k] * oI[k];
      for (let m = 0; m < NMEL; m++) {
        let s = 0; const base = m * nb;
        for (let k = 0; k < nb; k++) { const w = melFilters[base + k]; if (w) s += w * pw[k]; }
        const v = Math.log10(Math.max(s, 1e-10));
        out[m * frames + t] = v; if (v > mx) mx = v;
      }
    }
    for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], mx - 8) + 4) / 4;
    return { data: out, frames };
  }
  /** نفس hear(): يضيف 0.4 ثانية سكوت، يحسب الـ mel، ويقص لعدد زوجي ≤ 3000 فريم. */
  function prepareInput(audio) {
    const padded = new Float32Array(audio.length + 2 * LEAD); padded.set(audio, LEAD);
    const { data, frames } = logMel(padded);
    const T = Math.min(3000, Math.floor(frames / 2) * 2);
    let mel = data;
    if (T !== frames) { mel = new Float32Array(NMEL * T); for (let m = 0; m < NMEL; m++) mel.set(data.subarray(m * frames, m * frames + T), m * T); }
    return { mel, frames: T, seconds: padded.length / SR };
  }
  /** logprobs: Float32Array [frames × 43]. → {heard, probs, times} مع time[] فيها نهاية آخر رمز كمان */
  function ctcDecode(lp, frames, seconds, vocab = VOCAB) {
    const C = vocab.length + 1, step = seconds / frames, lead = LEAD / SR;
    const out = [], probs = [], times = []; let prev = 0, last = -1;
    for (let t = 0; t < frames; t++) {
      let bi = 0, bv = -Infinity; const o = t * C;
      for (let c = 0; c < C; c++) if (lp[o + c] > bv) { bv = lp[o + c]; bi = c; }
      if (bi !== 0) last = t;
      if (bi !== prev && bi !== 0) { out.push(vocab[bi - 1]); probs.push(Math.exp(bv)); times.push((t + 0.5) * step - lead); }
      prev = bi;
    }
    times.push(last >= 0 ? (last + 1) * step - lead : 0);
    return { heard: out.join(''), probs, times };
  }

  // ── Levenshtein + opcodes (بديل python-Levenshtein) ──
  /** يرجّع opcodes بنفس شكل Levenshtein.opcodes: [tag, i1, i2, j1, j2].
   *  زي rapidfuzz: البادئة والنهاية المشتركة بتتشال الأول، وفي التعادل بيفضّل الحذف ثم القطري ثم الإضافة
   *  (اتقاس على 3000 حالة عشوائية: نفس opcodes بتاعة python-Levenshtein في ~90%، والباقي محاذاة بنفس التكلفة). */
  function opcodes(a, b) {
    const A = Array.from(a), B = Array.from(b);
    let p = 0; while (p < A.length && p < B.length && A[p] === B[p]) p++;
    let s = 0; while (s < A.length - p && s < B.length - p && A[A.length - 1 - s] === B[B.length - 1 - s]) s++;
    const a2 = A.slice(p, A.length - s), b2 = B.slice(p, B.length - s), n = a2.length, m = b2.length, W = m + 1;
    const D = (n < 65000 && m < 65000) ? new Uint16Array((n + 1) * W) : new Int32Array((n + 1) * W);
    for (let j = 0; j <= m; j++) D[j] = j;
    for (let i = 1; i <= n; i++) {
      const o = i * W, po = o - W, ai = a2[i - 1]; D[o] = i;
      for (let j = 1; j <= m; j++) {
        const d = D[po + j - 1] + (ai === b2[j - 1] ? 0 : 1), del = D[po + j] + 1, ins = D[o + j - 1] + 1;
        D[o + j] = d < del ? (d < ins ? d : ins) : (del < ins ? del : ins);
      }
    }
    const raw = []; let i = n, j = m;
    while (i > 0 || j > 0) {
      const v = D[i * W + j];
      if (i > 0 && v === D[(i - 1) * W + j] + 1) { raw.push(['delete', i - 1, j]); i--; }
      else if (i > 0 && j > 0 && v === D[(i - 1) * W + j - 1] + (a2[i - 1] === b2[j - 1] ? 0 : 1)) { raw.push([a2[i - 1] === b2[j - 1] ? 'equal' : 'replace', i - 1, j - 1]); i--; j--; }
      else { raw.push(['insert', i, j - 1]); j--; }
    }
    raw.reverse();
    const res = [];
    const push = (tag, i1, i2, j1, j2) => { const l = res[res.length - 1]; if (l && l[0] === tag && l[2] === i1 && l[4] === j1) { l[2] = i2; l[4] = j2; } else res.push([tag, i1, i2, j1, j2]); };
    if (p) push('equal', 0, p, 0, p);
    for (const [tag, x, y] of raw) push(tag, x + p, x + p + (tag === 'insert' ? 0 : 1), y + p, y + p + (tag === 'delete' ? 0 : 1));
    if (s) push('equal', A.length - s, A.length, B.length - s, B.length);
    return { ops: res, distance: D[n * W + m] };
  }
  function boundaries(refPh, heard, ops) {
    const b = new Array(refPh.length + 1).fill(0);
    for (const [tag, i1, i2, j1, j2] of ops) for (let k = i1; k <= i2; k++) b[k] = j1 + (i2 > i1 ? Math.round((k - i1) * (j2 - j1) / (i2 - i1)) : 0);
    b[refPh.length] = heard.length;
    return b;
  }

  // ── المرجع المتوقع لآية (من data/tasmee-ref-hafs.json) ──
  function refFromEntry(entry) {
    const [ph, sp, us] = entry;
    const spans = []; for (let i = 0; i < sp.length; i += 2) spans.push([sp[i], sp[i + 1]]);
    const units = us.map(u => ({ s: u[0], e: u[1], kind: KINDS[u[2]], word: u[3], golden: u[4], allowed: new Set([0, 1, 2, 3, 4, 5, 6, 7].filter(x => u[5] & (1 << x))), rule: RULES[u[6]], char: u[7] }));
    const nW = spans.length;
    return { phonemes: Array.from(ph), spans, units, nWords: nW, ends: [nW - 1], riwaya: 'hafs' };
  }

  const LONG = new Set(['ا', 'ۥ', 'ۦ']), HARAKAT = new Set(['َ', 'ُ', 'ِ']), NASAL = new Set(['ن', 'م']);
  const ONSET = 3, TIME_SIX = 8.3, TIME_FIVE = 7.0;
  const MADD = { NormalMaddRule: 'المد الطبيعي', MonfaselMaddRule: 'المد المنفصل', MottaselMaddRule: 'المد المتصل', MottaselMaddPauseRule: 'المد المتصل وقفا', LazemMaddRule: 'المد اللازم', AaredMaddRule: 'المد العارض للسكون', LeenMaddRule: 'مد اللين', BadalMadd: 'مد البدل', LeenHamzaMadd: 'مد اللين المهموز' };
  const COUNTS = { 2: 'حركتان', 3: 'ثلاث حركات', 4: 'أربع حركات', 5: 'خمس حركات', 6: 'ست حركات' };
  const counts = n => n ? (COUNTS[n] || `${n} حركات`) : 'بلا مد';
  const VOWEL_NAME = { 'َ': 'فتحة', 'ُ': 'ضمة', 'ِ': 'كسرة' };
  const MSG = {
    madd_short: k => `${k.name}: ${k.heard} بدل ${k.want}`, madd_long: k => `${k.name}: ${k.heard} بدل ${k.want}`,
    madd_missing: k => `${k.name}: المد محذوف`, madd_added: () => 'مد زائد في غير موضعه', madd_uneven: k => `${k.name}: سوِّ بين المدود (${k.lens})`,
    ghunnah_short: () => 'الغنة ناقصة: أطِل الغنة حركتين', ikhfa_izhar: () => 'إخفاء: أظهرتَ النون، والصواب إخفاؤها مع الغنة', ikhfa_short: () => 'إخفاء: الغنة قصيرة',
    iqlab_missed: () => 'إقلاب: تُقلب النون ميمًا مخفاة مع الغنة', idgham_missed: k => `إدغام: أظهرتَ النون، والصواب إدغامها في ${k.letter}`,
    idgham_ghunnah_short: () => 'إدغام بغنة: الغنة ناقصة', shadda_missing: k => `الشدة على ${k.letter} غير ظاهرة`, qalqalah_missing: k => `القلقلة غير ظاهرة على ${k.letter}`,
    letter: k => `نطقتَ ${k.heard} بدل ${k.want}`, vowel: k => `الحركة: ${k.heard} بدل ${k.want}`, dropped: k => `سقط حرف: ${k.want}`, added: k => `زيادة: ${k.heard}`,
    word_missing: () => 'لم تُقرأ هذه الكلمة'
  };
  function stripLen(arr) {
    const out = []; for (const c of arr) { if (out.length && out[out.length - 1] === c) continue; out.push(c); }
    return out.filter(c => !LONG.has(c) && c !== 'ں' && c !== 'ڇ' && c !== '۾').join('');
  }
  function run(heard, a, b, c) {
    let k = -1; for (let x = a; x < b; x++) if (heard[x] === c) { k = x; break; }
    if (k < 0) return [0, a, a];
    let s = k, e = k; while (s > 0 && heard[s - 1] === c) s--; while (e < heard.length && heard[e] === c) e++;
    return [e - s, s, e];
  }
  function dur(heard, times, s, e) { const a = s && HARAKAT.has(heard[s - 1]) ? times[s - 1] : times[s]; return Math.max(0, times[Math.min(e, times.length - 1)] - a); }
  function tempoOf(ref, heard, b, times, tempo) {
    if (!times || times.length !== heard.length + 1) return null;
    const ends = new Set(ref.ends || [ref.nWords - 1]); let nat = [];
    for (const u of ref.units) if (u.kind === 'madd' && u.rule === 'NormalMaddRule' && !ends.has(u.word)) {
      const [n, s, e] = run(heard, Math.max(0, b[u.s] - 1), Math.min(heard.length, b[u.e] + 1), u.char);
      if (n >= 1 && n <= 3) nat.push(dur(heard, times, s, e));
    }
    nat = nat.filter(d => d > 0.08 && d < 2.0);
    if (tempo) { tempo.push(...nat); if (tempo.length > 40) tempo.splice(0, tempo.length - 40); }
    const src = nat.length >= 2 ? nat : (tempo && tempo.length >= 3 ? tempo : []);
    if (!src.length) return null;
    const srt = [...src].sort((x, y) => x - y); return srt[Math.floor(srt.length / 2)] / 2;
  }

  /** نقل imam.listen(). heardStr: نص الأصوات اللي الموديل سمعها لآية واحدة. → كلمة كلمة {index, ok, notes[]} */
  function listen(ref, heardStr, { probs = null, times = null, minProb = 0.7, minProbJali = null, tempo = null, wordMinProb = null } = {}) {
    const heard = Array.from(heardStr), R = ref.phonemes;
    const { ops } = opcodes(R, heard);
    const b = boundaries(R, heard, ops);
    const notes = ref.spans.map(() => []);
    const covered = new Array(R.length).fill(false);
    let pos = null, span = [0, 0];
    const jaliThr = minProbJali != null ? minProbJali : minProb;
    const thrFor = (w, base) => Math.max(base, wordMinProb?.(w) || 0);
    const unsure = (hs, he, thr) => {
      if (!probs) return false;
      const seg = probs.slice(Math.max(0, hs - 1), Math.min(probs.length, he + 1));
      return seg.length > 0 && Math.min(...seg) < thr;
    };
    const add = (w, rule, sev, exp, got, kind, k = {}, thr = minProb) => {
      if (unsure(span[0], span[1], thrFor(w, thr))) return;
      notes[w].push({ rule, severity: sev, expected: exp, heard: got, pos, msg: MSG[kind](k) });
    };
    const moreNun = (u, hs, he) => heard.slice(Math.max(0, hs - 2), he).filter(c => c === 'ن').length > R.slice(Math.max(0, u.s - 2), u.e).filter(c => c === 'ن').length;
    const maddSeen = {};
    const unit = tempoOf(ref, heard, b, times, tempo);
    for (const u of ref.units) {
      for (let x = u.s; x < u.e; x++) covered[x] = true;
      const hs = b[u.s], he = b[u.e];
      pos = u.s; span = [hs, he];
      if (u.kind === 'madd') {
        let [n, rs, re_] = run(heard, Math.max(0, hs - 1), Math.min(heard.length, he + 1), u.char);
        if (u.rule.startsWith('Leen') && n > 0) n += 1;
        const sym = n; const allowed = u.allowed;
        if (unit && (n === 4 || n === 5)) { const tc = dur(heard, times, rs, re_) / unit; n = tc >= TIME_SIX ? 6 : tc >= TIME_FIVE ? 5 : 4; }
        const name = MADD[u.rule];
        const al = [...allowed]; const near = al.reduce((best, a) => Math.abs(a - n) < Math.abs(best - n) ? a : best, al[0]);
        (maddSeen[u.rule] = maddSeen[u.rule] || []).push([u.word, sym]);
        if (n === 0 && !u.rule.startsWith('Leen')) add(u.word, u.rule, 'jali', u.golden, 0, 'madd_missing', { name });
        else if (Math.abs(n - near) > 1 && !unsure(hs, he, thrFor(u.word, minProb))) {
          const want = counts(allowed.has(u.golden) ? u.golden : near);
          notes[u.word].push({ rule: u.rule, severity: 'khafi', expected: al.sort(), heard: n, pos: u.s, msg: MSG[n > near ? 'madd_long' : 'madd_short']({ name, heard: counts(n), want }) });
        }
      } else if (u.kind === 'qalqalah') {
        if (!heard.slice(Math.max(0, hs - 1), he + 1).includes('ڇ')) add(u.word, 'qalqalah', 'khafi', 'ڇ', '', 'qalqalah_missing', { letter: u.s ? R[u.s - 1] : '' });
      } else if (u.kind === 'ikhfa') {
        const [n] = run(heard, hs, Math.max(he, hs + 1), 'ں');
        if (n === 0 && heard.slice(hs, he + 1).includes('ن')) add(u.word, 'ikhfa', 'khafi', u.golden, 0, 'ikhfa_izhar');
        else if (n && n < u.golden - 1) add(u.word, 'ikhfa', 'khafi', u.golden, n, 'ikhfa_short');
      } else if (u.kind === 'iqlab') {
        if (!heard.slice(Math.max(0, hs - 1), he + 1).includes('۾')) add(u.word, 'iqlab', 'khafi', u.golden, 0, 'iqlab_missed');
      } else if (u.kind === 'ghunnah' || u.kind === 'idgham_ghunnah') {
        const [n] = run(heard, Math.max(0, hs - 1), Math.min(heard.length, he + 1), u.char);
        if (u.kind === 'idgham_ghunnah' && u.char !== 'ن' && moreNun(u, hs, he)) add(u.word, 'idgham', 'khafi', u.golden, n, 'idgham_missed', { letter: u.char });
        else if (n < u.golden) add(u.word, u.kind, 'khafi', u.golden, n, u.kind === 'ghunnah' ? 'ghunnah_short' : 'idgham_ghunnah_short');
      } else if (u.kind === 'shadda' || u.kind === 'idgham') {
        const [n] = run(heard, Math.max(0, hs - 1), Math.min(heard.length, he + 1), u.char);
        if (u.kind === 'idgham' && moreNun(u, hs, he)) add(u.word, 'idgham', 'khafi', 2, n, 'idgham_missed', { letter: u.char });
        else if (n === 1) add(u.word, 'shadda', 'jali', 2, 1, 'shadda_missing', { letter: u.char });
      }
    }
    const wordAt = i => { const k = ref.spans.findIndex(([a, z]) => a <= i && i < z); return k < 0 ? ref.nWords - 1 : k; };
    const okSet = new Set([...LONG, 'ڇ', 'ں', '۾', 'ن', 'م']);
    for (const [tag, i1, i2, j1, j2] of ops) {
      if (tag === 'equal') continue;
      const exp = R.slice(i1, i2), got = heard.slice(j1, j2);
      if (i2 > i1 && covered.slice(i1, i2).every(Boolean) && (!got.length || got.every(c => exp.includes(c) || okSet.has(c)))) continue;
      if (tag === 'insert' && ref.units.some(u => u.kind === 'madd' && u.s <= i1 && i1 <= u.e && got.every(c => c === u.char))) continue;
      const w = wordAt(i1);
      pos = i1; span = [j1, j2];
      if (i1 < ONSET) continue;
      const eC = stripLen(exp), gC = stripLen(got);
      if (eC === gC) continue;
      if (unsure(j1, j2, thrFor(w, jaliThr))) continue;
      if (tag === 'replace' && eC.length === 1 && gC.length === 1 && HARAKAT.has(eC) && HARAKAT.has(gC)) {
        notes[w].push({ rule: 'vowel', severity: 'jali', expected: exp.join(''), heard: got.join(''), pos: i1, msg: MSG.vowel({ want: VOWEL_NAME[eC], heard: VOWEL_NAME[gC] }) });
      } else if (tag === 'replace') add(w, 'letter', 'jali', exp.join(''), got.join(''), 'letter', { want: exp.join(''), heard: got.join('') }, jaliThr);
      else if (tag === 'delete') {
        if (exp.length === 1 && (LONG.has(exp[0]) || HARAKAT.has(exp[0]))) continue;
        add(w, 'dropped', 'jali', exp.join(''), '', 'dropped', { want: exp.join('') }, jaliThr);
      } else if (tag === 'insert') {
        if (i1 === 0 || i1 === R.length) continue;
        if (got.every(c => LONG.has(c))) { if (got.length >= 2) add(w, 'madd_added', 'khafi', '', got.join(''), 'madd_added'); continue; }
        if (got.length === 1 && HARAKAT.has(got[0])) continue;
        add(w, 'added', 'jali', '', got.join(''), 'added', { heard: got.join('') }, jaliThr);
      }
    }
    ref.spans.forEach(([a, z], k) => {
      if (z > a && b[z] - b[a] <= Math.max(0, Math.floor((z - a) / 4)))
        notes[k] = [{ rule: 'word', severity: 'jali', expected: R.slice(a, z).join(''), heard: heard.slice(b[a], b[z]).join(''), pos: a, msg: MSG.word_missing() }];
    });
    for (const [rule, seen] of Object.entries(maddSeen)) {
      if (['MonfaselMaddRule', 'MottaselMaddRule', 'AaredMaddRule', 'BadalMadd'].includes(rule) && seen.length >= 2) {
        const lens = seen.map(x => x[1]).filter(Boolean);
        if (lens.length && Math.max(...lens) - Math.min(...lens) >= 2) {
          const avg = Math.round(lens.reduce((s, x) => s + x, 0) / lens.length);
          const w = seen.reduce((best, x) => Math.abs(x[1] - avg) > Math.abs(best[1] - avg) ? x : best, seen[0])[0];
          notes[w].push({ rule: rule + ':uneven', severity: 'khafi', expected: 'same', heard: lens, pos: null, msg: MSG.madd_uneven({ name: MADD[rule], lens: lens.join(' / ') }) });
        }
      }
    }
    return { words: ref.spans.map((sp, k) => ({ index: k, ok: !notes[k].length, notes: notes[k], heardCore: stripLen(heard.slice(b[sp[0]], b[sp[1]])), expCore: stripLen(R.slice(sp[0], sp[1])), heardProbMin: probs ? Math.min(1, ...probs.slice(b[sp[0]], Math.max(b[sp[0]] + 1, b[sp[1]]))) : 1 })), boundaries: b };
  }

  function editDistance(a, b) { return opcodes(a, b).distance; }

  /** محاذاة مجموعة آيات مع جزء من اللي اتسمع. → لكل آية [hs, he) جوه heard ومعاها complete */
  function alignBlock(block, heard, freeTail) {
    const all = [], starts = [];
    for (const a of block) { starts.push(all.length); all.push(...a.ref.phonemes); }
    starts.push(all.length);
    let endExp = all.length;
    if (freeTail && heard.length) {
      // أحسن بادئة من المتوقع تشرح كل اللي اتسمع (semi-global)
      const n = all.length, m = heard.length; let prev = new Int32Array(m + 1), row = new Int32Array(m + 1);
      for (let j = 0; j <= m; j++) prev[j] = j;
      let best = prev[m], bestI = 0;
      for (let i = 1; i <= n; i++) {
        row[0] = i;
        for (let j = 1; j <= m; j++) { const d = prev[j - 1] + (all[i - 1] === heard[j - 1] ? 0 : 1), x = prev[j] + 1, y = row[j - 1] + 1; row[j] = d < x ? (d < y ? d : y) : (x < y ? x : y); }
        if (row[m] < best) { best = row[m]; bestI = i; }
        [prev, row] = [row, prev];
      }
      endExp = bestI;
    } else if (!heard.length) endExp = 0;
    const { ops } = opcodes(all.slice(0, endExp), heard);
    const b = boundaries(all.slice(0, endExp), heard, ops);
    return block.map((a, k) => {
      const A = starts[k], B = starts[k + 1];
      if (A >= endExp && !(A === 0 && endExp === 0 && !freeTail)) return { pending: true, hs: heard.length, he: heard.length };
      return { complete: B <= endExp, hs: b[Math.min(A, endExp)], he: b[Math.min(B, endExp)] };
    });
  }

  /**
   * المقطع كله: يحاذي الأصوات اللي اتسمعت (كل الأجزاء ورا بعض) مع الأصوات المتوقعة للآيات ورا بعض،
   * وبعدين يقطّع اللي اتسمع آية آية عشان listen() يشتغل على كل آية لوحدها (زي ما محرك HisnLabs بيشتغل على آية).
   * المقاطع الطويلة بتتحاذى على نوافذ (~2500 صوت) عشان الذاكرة تفضل صغيرة على الموبايل.
   * ayat: [{key, ref}], h: {heard, probs, times}. freeTail: التسميع لسه شغال (آخر المقطع لسه ما اتقالش).
   */
  function alignSegment(ayat, h, { freeTail = false, windowSize = 2500 } = {}) {
    const heard = Array.from(h.heard), out = new Array(ayat.length);
    let ai = 0, ho = 0;
    while (ai < ayat.length) {
      let aj = ai, len = 0;
      while (aj < ayat.length && (aj === ai || len + ayat[aj].ref.phonemes.length <= windowSize)) { len += ayat[aj].ref.phonemes.length; aj++; }
      const last = aj >= ayat.length;
      const winLen = last ? heard.length - ho : Math.min(heard.length - ho, Math.round(len * 1.3) + 40);
      const hw = heard.slice(ho, ho + winLen);
      const lastWindow = last || ho + winLen >= heard.length;
      const res = alignBlock(ayat.slice(ai, aj), hw, last ? freeTail : true);
      let commit = res.length;
      if (!last) {
        commit = 0;
        for (let k = 0; k < res.length; k++) { if (!res[k].pending && res[k].complete && res[k].he < 0.75 * hw.length) commit = k + 1; else break; }
        if (!commit) commit = lastWindow ? res.length : 1;
      }
      for (let k = 0; k < commit; k++) {
        const r = res[k], key = ayat[ai + k].key;
        if (r.pending) { out[ai + k] = { key, pending: true }; continue; }
        const hs = ho + r.hs, he = ho + r.he;
        out[ai + k] = { key, complete: r.complete, heard: heard.slice(hs, he).join(''), probs: h.probs ? h.probs.slice(hs, he) : null, times: h.times ? h.times.slice(hs, he + 1) : null };
      }
      const lastC = res[commit - 1];
      if (!lastC || lastC.pending) { for (let k = ai + commit; k < ayat.length; k++) out[k] = { key: ayat[k].key, pending: true }; break; }
      ho += lastC.he; ai += commit;
      if (lastWindow && !last && ho >= heard.length) { for (let k = ai; k < ayat.length; k++) out[k] = freeTail ? { key: ayat[k].key, pending: true } : { key: ayat[k].key, complete: true, heard: '', probs: [], times: [h.times?.[h.times.length - 1] || 0] }; break; }
    }
    return out;
  }

  /**
   * المستويات: أ = الحفظ بس (كلمة ساقطة / متبدّلة / آية متقفزة)، ب = + اللحن الجلي، ج = + اللحن الخفي (تجريبي).
   * overrides: {'s:a:w': عدد مرات "أنا قلتها صح"} → كل مرة بتعلّي سقف الثقة للكلمة دي.
   */
  const DEFAULTS = { minProb: 0.5, minProbJali: 0.8 };
  function judgeAyah(key, ref, part, { level = 'a', minProb = DEFAULTS.minProb, minProbJali = DEFAULTS.minProbJali, overrides = {}, tempo = null } = {}) {
    const ov = w => Number(overrides[`${key}:${w}`] || 0);
    const wordMinProb = w => ov(w) ? Math.min(0.99, minProbJali + 0.07 * ov(w)) : 0;
    const res = listen(ref, part.heard || '', { probs: part.probs, times: part.times, minProb, minProbJali, tempo, wordMinProb });
    const remarks = [];
    const missing = res.words.filter(w => w.notes.some(n => n.rule === 'word'));
    if (ref.nWords >= 2 && missing.length >= Math.max(2, Math.ceil(ref.nWords * 0.8))) {
      return { key, skipped: true, remarks: [{ key, word: 0, type: 'ayah_skipped', severity: 'hifz', msg: 'الآية دي اتقفزت (ماسمعتهاش)' }] };
    }
    for (const w of res.words) {
      const o = ov(w.index);
      const wm = w.notes.find(n => n.rule === 'word');
      if (wm) {
        // الكلمة اللي اتلغت ملاحظتها قبل كده: لازم ما يتسمعش منها ولا صوت عشان تتعلّم تاني
        if (o >= 1 && w.heardCore.length > 0) continue;
        remarks.push({ key, word: w.index, type: 'word_missing', severity: 'hifz', msg: 'نسيت الكلمة دي (ماسمعتهاش)' });
        continue;
      }
      // "الكلمة اتبدّلت": أغلب حروفها الأساسية مختلفة، والموديل واثق من اللي سمعه (heuristic بتاعنا، مش من imam.py)
      const e = w.expCore, g = w.heardCore;
      if (e.length >= 3 && g.length >= 2) {
        const d = editDistance(Array.from(e), Array.from(g)) / Math.max(e.length, g.length);
        if (d >= 0.6 && w.heardProbMin >= Math.max(minProbJali, wordMinProb(w.index)) && w.notes.some(n => n.severity === 'jali')) {
          remarks.push({ key, word: w.index, type: 'word_changed', severity: 'hifz', msg: 'الكلمة دي اتبدّلت بكلمة تانية', heard: g });
          continue;
        }
      }
      if (level === 'b' || level === 'c') for (const n of w.notes) if (n.severity === 'jali') remarks.push({ key, word: w.index, type: n.rule, severity: 'jali', msg: n.msg });
      if (level === 'c') for (const n of w.notes) if (n.severity === 'khafi') remarks.push({ key, word: w.index, type: n.rule, severity: 'khafi', msg: n.msg });
    }
    return { key, skipped: false, remarks };
  }

  // ── تقسيم الصوت على السكتات (≤ 30 ثانية لكل جزء) ──
  function frameEnergy(pcm, win = 320) { const n = Math.floor(pcm.length / win), e = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < win; k++) { const v = pcm[i * win + k]; s += v * v; } e[i] = Math.sqrt(s / win); } return e; }
  /** يرجّع [[start, end]] بالعينات. يقطع عند السكتات ≥ 0.35 ثانية، ويجمع الأجزاء الصغيرة لحد ~20 ثانية، وما يعدّيش 28 ثانية. */
  function chunkPcm(pcm, { maxSec = 28, targetSec = 20, minSilenceSec = 0.35 } = {}) {
    const win = 320, e = frameEnergy(pcm, win), fps = SR / win;
    if (!e.length) return [];
    const sorted = Array.from(e).sort((a, b) => a - b);
    const floor = sorted[Math.floor(sorted.length * 0.1)] || 0, peak = sorted[Math.floor(sorted.length * 0.95)] || 0;
    const thr = Math.max(0.004, floor + (peak - floor) * 0.12);
    const silentRuns = []; let i = 0;
    while (i < e.length) { if (e[i] < thr) { let j = i; while (j < e.length && e[j] < thr) j++; if ((j - i) / fps >= minSilenceSec) silentRuns.push([i, j]); i = j; } else i++; }
    const cuts = silentRuns.map(([a, z]) => Math.floor((a + z) / 2));
    const out = []; let start = 0;
    const maxF = Math.floor(maxSec * fps), tgtF = Math.floor(targetSec * fps);
    const pushTo = endF => { if (endF - start > fps * 0.3) out.push([start * win, Math.min(pcm.length, endF * win)]); start = endF; };
    for (let c = 0; c < cuts.length; c++) {
      const cut = cuts[c], next = cuts[c + 1] ?? e.length;
      if (cut - start >= tgtF || next - start > maxF) pushTo(cut);
      while (e.length - start > maxF && next - start > maxF && cut - start > maxF) { // جزء طويل من غير سكتة: اقطع عند أوطى طاقة
        let mi = start + Math.floor(maxF * 0.6), mv = Infinity; for (let k = mi; k < start + maxF; k++) if (e[k] < mv) { mv = e[k]; mi = k; }
        pushTo(mi);
      }
    }
    while (e.length - start > maxF) { let mi = start + Math.floor(maxF * 0.6), mv = Infinity; for (let k = mi; k < start + maxF; k++) if (e[k] < mv) { mv = e[k]; mi = k; } pushTo(mi); }
    pushTo(e.length);
    return out;
  }
  /** تحويل PCM لأي معدل → 16 kHz (متوسط بسيط/خطي، كفاية للكلام) */
  function resample(pcm, fromRate) {
    if (fromRate === SR) return pcm;
    const ratio = fromRate / SR, n = Math.floor(pcm.length / ratio), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = i * ratio, b = a + ratio; let s = 0, c = 0;
      for (let k = Math.floor(a); k < Math.min(pcm.length, Math.ceil(b)); k++) { s += pcm[k]; c++; }
      out[i] = c ? s / c : 0;
    }
    return out;
  }
  /** كلمات الآية في نص التطبيق (علامات الوقف كلمات لوحدها هناك) → رقم الكلمة (1-based) زي ما المصحف والتسميع بيعدّوا */
  function appWordIndex(appText, engineWord) {
    const toks = String(appText || '').trim().split(/\s+/).filter(Boolean); let k = -1;
    for (let i = 0; i < toks.length; i++) if (/[\u0621-\u064A\u0671]/.test(toks[i])) { k++; if (k === engineWord) return i + 1; }
    return Math.min(toks.length, engineWord + 1);
  }

  /** يجمع نتايج الأجزاء ورا بعض: parts = [{heard, probs, times, offset}] (times فيها نهاية آخر رمز) */
  function mergeHeard(parts) {
    let heard = '', probs = [], times = [], endT = 0;
    for (const p of parts) {
      if (!p || !p.heard) continue;
      heard += p.heard; probs = probs.concat(p.probs || []);
      const t = (p.times || []).map(x => x + (p.offset || 0));
      times = times.concat(t.slice(0, Array.from(p.heard).length)); endT = t[t.length - 1] || endT;
    }
    times.push(endT);
    return { heard, probs, times };
  }
  /** المقطع كله (بعد ما التسميع يخلص): ayat = [{key, ref}], parts = نتايج الموديل لكل جزء. */
  function judgeSegment(ayat, parts, opts = {}) {
    const h = mergeHeard(parts), tempo = [];
    const aligned = alignSegment(ayat, h, { freeTail: !!opts.freeTail });
    return aligned.map((part, k) => part.pending ? { key: part.key, pending: true, remarks: [] }
      : { ...judgeAyah(part.key, ayat[k].ref, part, { ...opts, tempo }), complete: part.complete });
  }
  /** نفس الخطوات اللي الـ Worker بيعملها، للاختبارات في Node: pcm 16 kHz → أجزاء → infer → حكم. */
  async function analyzePcm(pcm, ayat, infer, opts = {}) {
    const parts = [];
    for (const [a, z] of chunkPcm(pcm)) { const r = await infer(pcm.subarray(a, z)); parts.push({ ...r, offset: a / SR }); }
    return { parts, results: judgeSegment(ayat, parts, opts) };
  }

  const API = { SR, LEAD, VOCAB, KINDS, RULES, DEFAULTS, logMel, prepareInput, ctcDecode, opcodes, refFromEntry, listen, alignSegment, judgeAyah, chunkPcm, frameEnergy, mergeHeard, judgeSegment, analyzePcm, resample, appWordIndex, stripLen };
  root.RAFIQ_TASMEE_ENGINE = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : globalThis);
