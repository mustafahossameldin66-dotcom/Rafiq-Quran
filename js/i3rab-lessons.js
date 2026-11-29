/* Phase 12 — «اتعلّم العربي من اللي إنت حافظه»: نحو من الآيات اللي المستخدم حافظها.
   • طبقة اختيارية ومقفولة افتراضيًا (الإعدادات ← «اتعلّم العربي من اللي إنت حافظه»).
   • البيانات: data/i3rab-qac-v1.json (بتتبني بـ tools/build-i3rab-data.mjs من ملف Quranic Arabic Corpus الصرفي 0.4).
     كل وصف إعراب اتجمّع آليًا من وسوم المدونة بجدول مصطلحات ثابت — مفيش جملة إعراب مكتوبة بإيد حد أو بالذكاء الاصطناعي.
   • أدوار الجملة (مبتدأ، حال، تمييز، بدل، الفاعل/المفعول الظاهر…): من «The Quranic Treebank» (NoorBayan، MIT) ومتراجعة مع MASAQ
     والعكبري («التبيان»)؛ أي خلاف = «فيه أوجه تانية» للدرس ده بس (combo[3] = ambBits) وما تدخلش التمرين.
   • ترتيب الدروس ونص كل درس: متن الآجرومية بالحرف (ويكي مصدر). مفيش شرح من عندنا.
   • الأمثلة من حفظ المستخدم بس (RAFIQ_MEM)، ولو مش كفاية: «لسه مفيش أمثلة كفاية من حفظك» + الفاتحة وجزء عمّ.
   • أي كلمة عليها «فيه أوجه تانية» ما بتدخلش التمرين.
   • التخزين: localStorage['rafiq-i3rab-v1'] = {on, color, srs, practiced} (بيدخل في النسخة الاحتياطية تلقائيًا).
     السكربت والداتا في CORE بتاع sw.js، فالميزة شغالة من غير نت. */
(function () {
  'use strict';
  const KEY = 'rafiq-i3rab-v1';
  const DATA_URL = './data/i3rab-qac-v1.json';
  const SRC_LINE = 'المصدر: Quranic Arabic Corpus';
  const NO_DATA = 'البيانات مش متاحة لسه';
  const AMB = 'فيه أوجه تانية';
  const FEW = 'لسه مفيش أمثلة كفاية من حفظك';
  const MIN_EXAMPLES = 3;
  const RETRY_DAYS = 3;
  const GOOD_DAYS = 7;
  const ALL_SURAHS = Array.from({ length: 114 }, (_, i) => i + 1);
  const FALLBACK_SURAHS = [1, ...Array.from({ length: 37 }, (_, i) => 78 + i)]; // الفاتحة + جزء عمّ
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('ar-EG', { numberingSystem: 'latn' });
  const num = n => nf.format(n);
  const toast = m => window.rafiqToast?.(m);

  /* ── prefs + SRS ── */
  function readPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(KEY) || '{}');
      return { on: p.on === true, color: typeof p.color === 'string' ? p.color : null, srs: p.srs && typeof p.srs === 'object' ? p.srs : {}, practiced: p.practiced && typeof p.practiced === 'object' ? p.practiced : {} };
    } catch { return { on: false, color: null, srs: {}, practiced: {} }; }
  }
  let prefs = readPrefs();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch {} };
  window.addEventListener('storage', e => { if (e.key === KEY) { prefs = readPrefs(); syncUi(); } });

  function todayKey() {
    try { if (typeof window.RAFIQ_GET_RITUAL_KEY === 'function') return window.RAFIQ_GET_RITUAL_KEY(); } catch {}
    try { if (typeof window.ritualKey === 'function') return window.ritualKey(); } catch {}
    const d = new Date();
    return `rafiq-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  const keyDate = k => { const m = /^rafiq-(\d{4})-(\d{2})-(\d{2})$/.exec(String(k || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(); };
  const addDays = (k, n) => { const d = keyDate(k); d.setDate(d.getDate() + n); return `rafiq-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const diffDays = (a, b) => Math.round((keyDate(b) - keyDate(a)) / 86400000);
  const fmtDay = k => new Intl.DateTimeFormat('ar-EG', { numberingSystem: 'latn', weekday: 'short', day: 'numeric', month: 'short' }).format(keyDate(k));

  /* ── data ── */
  let data = null, dataPromise = null, quran = null, quranPromise = null;
  function loadData() {
    if (data) return Promise.resolve(data);
    if (dataPromise) return dataPromise;
    dataPromise = fetch(DATA_URL, { cache: 'force-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(d => { data = d; return d; }).catch(() => { dataPromise = null; return null; });
    return dataPromise;
  }
  function loadQuran() {
    if (quran) return Promise.resolve(quran);
    if (quranPromise) return quranPromise;
    quranPromise = fetch('./quran-uthmani.json', { cache: 'force-cache' }).then(r => r.json()).then(q => { quran = q; return q; }).catch(() => { quranPromise = null; return null; });
    return quranPromise;
  }
  const surahName = s => quran?.find(x => Number(x.s) === Number(s))?.name || `سورة ${num(s)}`;
  const ayahCount = s => data?.surahs?.[s]?.length || 0;
  // Same tokenisation as the Madani page (mushaf-premium.js tokenizeAyah) so word w = data-loc w = corpus word w.
  function ayahWords(s, a) {
    const fromMushaf = window.RAFIQ_MUSHAF?.ayahWords?.(s, a);
    if (fromMushaf && fromMushaf.length) return fromMushaf;
    const v = quran?.find(x => Number(x.s) === Number(s))?.verses?.find(x => Number(x.a) === Number(a));
    if (!v) return [];
    const raw = String(v.text || '').trim().split(/\s+/).filter(Boolean), out = [];
    for (let i = 0; i < raw.length; i++) {
      const t = raw[i];
      if (/^[\u06D6-\u06ED\u06DE\u06E9]+$/u.test(t) && out.length) out[out.length - 1] += t;
      else if (Number(s) === 37 && Number(a) === 130 && t === 'إِلْ' && raw[i + 1] === 'يَاسِينَ') { out.push('إِلْ يَاسِينَ'); i++; }
      else out.push(t);
    }
    return out;
  }
  const lessonById = id => data?.lessons?.find(l => l.id === id) || null;
  const flagBit = flag => { const i = data?.meta?.flags?.indexOf(flag); return i >= 0 ? (1 << i) : 0; };
  function wordInfo(s, a, w) {
    const row = data?.surahs?.[s]?.[a - 1];
    if (!Array.isArray(row)) return null;
    const c = data.combos[row[w - 1]];
    if (!c) return null;
    return { label: data.labels[c[0]], bits: c[1], amb: c[2] === 1, ambBits: c[3] || 0 };
  }
  const isTarget = (info, lesson) => !!(info && lesson?.flag && (info.bits & flagBit(lesson.flag)));
  // «فيه أوجه تانية» للدرس ده: الكلمة كلها (ضمير مش واضح) أو الدور ده بالذات (خلاف بين المصادر)
  const ambFor = (info, lesson) => !!(info && (info.amb || (lesson?.flag && (info.ambBits & flagBit(lesson.flag)))));
  const hasSynTerm = info => !!(info && data?.meta?.syntax?.terms?.some(t => info.label.includes('· ' + t)));
  const srcLine = (lesson, info) => lesson?.source || (hasSynTerm(info) ? `${SRC_LINE} · أدوار الجملة: The Quranic Treebank + MASAQ` : SRC_LINE);
  const corpusLink = (s, a, w) => `${data.meta.wordUrl}(${s}:${a}:${w})`;

  /* ── memorized ayahs (RAFIQ_MEM data only) ── */
  function memorizedPoints() {
    const d = window.RAFIQ_MEM?.getData?.();
    if (!d) return [];
    const list = [...(d.items || []), ...(d.priorRanges || []), ...(d.reviewQueue?.segments || [])];
    const seen = new Set(), out = [];
    for (const r of list) {
      if (!r?.start || !r?.end) continue;
      let a1 = { s: Number(r.start.s), a: Number(r.start.a) }, b1 = { s: Number(r.end.s), a: Number(r.end.a) };
      if (a1.s > b1.s || (a1.s === b1.s && a1.a > b1.a)) [a1, b1] = [b1, a1];
      for (let s = a1.s; s <= b1.s; s++) {
        const from = s === a1.s ? a1.a : 1, to = s === b1.s ? b1.a : ayahCount(s);
        for (let a = Math.max(1, from); a <= Math.min(to, ayahCount(s)); a++) {
          const k = `${s}:${a}`;
          if (!seen.has(k)) { seen.add(k); out.push({ s, a }); }
        }
      }
    }
    return out.sort((x, y) => x.s - y.s || x.a - y.a);
  }
  const memorizedSurahs = () => [...new Set(memorizedPoints().map(p => p.s))];
  function allPoints(surahs) { const out = []; for (const s of surahs) for (let a = 1; a <= ayahCount(s); a++) out.push({ s, a }); return out; }

  /* Every target word (non-ambiguous) in the given ayahs → one example. */
  function collectExamples(lesson, pts, limit = 400) {
    const out = [];
    if (!lesson?.flag) return out;
    for (const p of pts) {
      const row = data.surahs[p.s]?.[p.a - 1];
      if (!Array.isArray(row)) continue;
      for (let w = 1; w <= row.length; w++) {
        const info = wordInfo(p.s, p.a, w);
        if (isTarget(info, lesson) && !ambFor(info, lesson)) { out.push({ s: p.s, a: p.a, w, label: info.label }); if (out.length >= limit) return out; }
      }
    }
    return out;
  }
  function examplesFor(lessonId) {
    const lesson = lessonById(lessonId);
    if (!lesson || !lesson.flag) return { available: false, fromMemory: [], fallback: [] };
    const mine = collectExamples(lesson, memorizedPoints(), 100000);
    let fallback = [], wide = false;
    if (mine.length < MIN_EXAMPLES) {
      fallback = collectExamples(lesson, allPoints(FALLBACK_SURAHS), 30);
      if (fallback.length < MIN_EXAMPLES) { fallback = spread(collectExamples(lesson, allPoints(ALL_SURAHS), 100000), 30); wide = true; }
    }
    const ambList = lesson.quizable === false ? spread(collectAmb(lesson, allPoints(ALL_SURAHS)), 30) : [];
    return { available: true, fromMemory: mine, fallback, wide, ambList };
  }

  // أمثلة موزّعة على القرآن كله (مش أول السور بس)
  function spread(list, n) { if (list.length <= n) return list; const out = []; for (let i = 0; i < n; i++) out.push(list[Math.floor(i * list.length / n)]); return out; }
  function collectAmb(lesson, pts) {
    const out = [];
    for (const p of pts) { const row = data.surahs[p.s]?.[p.a - 1]; if (!Array.isArray(row)) continue;
      for (let w = 1; w <= row.length; w++) { const info = wordInfo(p.s, p.a, w); if (isTarget(info, lesson) && ambFor(info, lesson)) out.push({ s: p.s, a: p.a, w, label: info.label }); } }
    return out;
  }

  /* ── exercise pool + SRS ── */
  const srsKey = (lid, s, a) => `${lid}|${s}:${a}`;
  function exercisePool(lesson, pts) {
    const out = [];
    for (const p of pts) {
      const row = data.surahs[p.s]?.[p.a - 1];
      if (!Array.isArray(row) || row.length > 40) continue;
      const words = ayahWords(p.s, p.a);
      if (words.length !== row.length) continue;
      let t = 0, other = 0;
      for (let w = 1; w <= row.length; w++) { const i = wordInfo(p.s, p.a, w); if (ambFor(i, lesson)) continue; if (isTarget(i, lesson)) t++; else other++; }
      if (t && other) out.push(p);
    }
    return out;
  }
  function pickExercise(lessonId, { exclude = null } = {}) {
    const lesson = lessonById(lessonId);
    if (!lesson?.flag || lesson.quizable === false) return null;
    let pts = memorizedPoints(), fromMemory = true;
    let pool = exercisePool(lesson, pts);
    if (!pool.length) { pool = exercisePool(lesson, allPoints(FALLBACK_SURAHS)); fromMemory = false; }
    if (!pool.length) pool = spread(exercisePool(lesson, allPoints(ALL_SURAHS)), 60);
    if (!pool.length) return null;
    const k = todayKey();
    const st = p => prefs.srs[srsKey(lessonId, p.s, p.a)];
    const notEx = p => !exclude || `${p.s}:${p.a}` !== exclude;
    const due = pool.filter(p => notEx(p) && st(p)?.w > 0 && (!st(p).due || diffDays(st(p).due, k) >= 0));
    const fresh = pool.filter(p => notEx(p) && !st(p));
    const later = pool.filter(p => notEx(p) && st(p) && !due.includes(p)).sort((x, y) => String(st(x).due || '').localeCompare(String(st(y).due || '')));
    const choice = due[0] || fresh[Math.floor(Math.random() * Math.min(fresh.length, 12))] || later[0] || pool[0];
    return { ...choice, retry: due.includes(choice), fromMemory };
  }
  function record(lessonId, s, a, ok) {
    const k = todayKey(), id = srsKey(lessonId, s, a);
    const e = prefs.srs[id] || { r: 0, w: 0, due: k };
    if (ok) { e.r += 1; if (e.w > 0) { e.w = 0; } e.due = addDays(k, GOOD_DAYS); }
    else { e.w += 1; e.due = addDays(k, RETRY_DAYS); }
    e.last = k;
    prefs.srs[id] = e;
    const list = prefs.practiced[lessonId] = prefs.practiced[lessonId] || [];
    if (!list.includes(`${s}:${a}`)) list.push(`${s}:${a}`);
    save();
  }
  function dueCount(lessonId) {
    const k = todayKey();
    return Object.entries(prefs.srs).filter(([id, e]) => id.startsWith(lessonId + '|') && e.w > 0 && (!e.due || diffDays(e.due, k) >= 0)).length;
  }

  /* ── sheet UI ── */
  let route = { name: 'list' };
  let exState = null;
  function ensureSheet() {
    let el = document.getElementById('i3rabSheet');
    if (el) return el;
    el = document.createElement('section');
    el.id = 'i3rabSheet';
    el.className = 'i3rab-sheet';
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'i3rabSheetTitle');
    el.innerHTML = `<div class="i3rab-sheet-card">
      <header class="i3rab-head"><button type="button" class="icon-btn i3rab-back" id="i3rabBack" aria-label="رجوع">→</button><h3 id="i3rabSheetTitle">اتعلّم العربي من اللي إنت حافظه</h3><button type="button" class="icon-btn" id="i3rabClose" aria-label="اقفل">✕</button></header>
      <div class="i3rab-body" id="i3rabBody"></div>
      <footer class="i3rab-foot" id="i3rabFoot"></footer></div>`;
    document.body.appendChild(el);
    el.querySelector('#i3rabClose').addEventListener('click', close);
    el.querySelector('#i3rabBack').addEventListener('click', back);
    el.addEventListener('click', onSheetClick);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !el.hidden) close(); });
    return el;
  }
  function footHtml() {
    const m = data.meta;
    return `<p class="i3rab-src"><b>${esc(SRC_LINE)}</b> · <a href="${esc(m.sourceUrl)}" target="_blank" rel="noopener">corpus.quran.com</a> · ${esc(m.corpusVersion)}</p>
      ${m.syntax ? `<p class="i3rab-src">أدوار الجملة: <a href="${esc(m.syntax.url)}" target="_blank" rel="noopener">The Quranic Treebank</a> (NoorBayan) · متراجعة مع <a href="${esc(m.syntax.check.url)}" target="_blank" rel="noopener">MASAQ</a> و«${esc(m.syntax.akbari.name)}» للعكبري</p>` : ''}
      <p class="i3rab-src">ترتيب الدروس ونصها: ${esc(m.matnSource.name)} — <a href="${esc(m.matnSource.url)}" target="_blank" rel="noopener">ويكي مصدر</a></p>`;
  }
  async function open(arg) {
    if (!prefs.on) { toast('فعّل «اتعلّم العربي من اللي إنت حافظه» من الإعدادات الأول'); return; }
    const el = ensureSheet();
    el.hidden = false;
    document.body.classList.add('i3rab-open');
    $('#i3rabBody').innerHTML = '<p class="muted">بيحمّل…</p>';
    const [d] = await Promise.all([loadData(), loadQuran()]);
    if (!d) { $('#i3rabBody').innerHTML = `<p class="i3rab-nodata">${esc(NO_DATA)}</p>`; return; }
    if (typeof arg === 'string') route = arg === 'mine' ? { name: 'mine' } : { name: 'lesson', id: arg };
    else if (arg && arg.name) route = arg;
    else route = { name: 'list' };
    render();
  }
  function close() { const el = document.getElementById('i3rabSheet'); if (el) el.hidden = true; document.body.classList.remove('i3rab-open'); exState = null; }
  function back() {
    if (route.name === 'exercise') route = { name: 'lesson', id: route.id };
    else if (route.name === 'list') { close(); return; }
    else route = { name: 'list' };
    render();
  }
  function render() {
    const body = $('#i3rabBody');
    $('#i3rabFoot').innerHTML = footHtml();
    $('#i3rabBack').hidden = route.name === 'list';
    if (route.name === 'list') body.innerHTML = listHtml();
    else if (route.name === 'lesson') body.innerHTML = lessonHtml(route.id);
    else if (route.name === 'exercise') body.innerHTML = exerciseHtml();
    else if (route.name === 'mine') body.innerHTML = mineHtml();
    body.scrollTop = 0;
  }

  function listHtml() {
    const mem = memorizedSurahs();
    const rows = data.lessons.map(l => {
      const due = l.flag ? dueCount(l.id) : 0;
      const badge = !l.flag ? `<small class="i3rab-tag off">${esc(NO_DATA)}</small>` : due ? `<small class="i3rab-tag due">${num(due)} راجعة النهارده</small>` : '';
      return `<li><button type="button" class="i3rab-lesson-btn${l.flag ? '' : ' is-off'}" data-i3rab-lesson="${esc(l.id)}"><span class="i3rab-n">${num(l.n)}</span><span class="i3rab-t">${esc(l.title)}</span>${badge}</button></li>`;
    }).join('');
    return `<p class="i3rab-order" id="i3rabOrderNote">الترتيب على متن الآجرومية (ابن آجروم)، والنص اللي في كل درس منقول من المتن بالحرف.</p>
      <p class="muted i3rab-mem-note">${mem.length ? `الأمثلة بتطلع من حفظك: ${num(mem.length)} سورة.` : 'لسه ما سجّلتش حفظ، فالأمثلة هتبقى من الفاتحة وجزء عمّ.'}</p>
      <div class="i3rab-actions"><button type="button" class="action" data-i3rab-go="mine">إعرابي</button></div>
      <ol class="i3rab-lessons" id="i3rabLessonList">${rows}</ol>`;
  }

  function ayahHtml(s, a, marks, lesson) {
    const words = ayahWords(s, a);
    return words.map((t, i) => {
      const w = i + 1, info = wordInfo(s, a, w);
      const hit = marks.has(w);
      const amb = lesson && ambFor(info, lesson) && (info.bits & flagBit(lesson.flag));
      return `<span class="i3rab-w${hit ? ' is-target' : ''}${amb ? ' is-amb' : ''}" data-loc="${s}:${a}:${w}">${esc(t)}</span>`;
    }).join(' ');
  }
  function exampleListHtml(list, cls) {
    const byAyah = new Map();
    for (const e of list) { const k = `${e.s}:${e.a}`; if (!byAyah.has(k)) byAyah.set(k, []); byAyah.get(k).push(e); }
    const lesson = lessonById(route.id);
    return `<ul class="i3rab-examples ${cls}">${[...byAyah.values()].slice(0, 40).map(ex => {
      const { s, a } = ex[0];
      const words = ayahWords(s, a);
      const marks = new Set(ex.map(e => e.w));
      return `<li class="i3rab-ex" data-ayah="${s}:${a}"><div class="i3rab-ref">${esc(surahName(s))} · آية ${num(a)}</div>
        <div class="i3rab-ayah">${ayahHtml(s, a, marks, lesson)}</div>
        <ul class="i3rab-labels">${ex.map(e => `<li data-loc="${e.s}:${e.a}:${e.w}"><b>${esc(words[e.w - 1] || '')}</b>: <span class="i3rab-label">${esc(e.label)}</span> <a href="${esc(corpusLink(e.s, e.a, e.w))}" target="_blank" rel="noopener" class="i3rab-verify">شوفها في المدونة</a></li>`).join('')}</ul></li>`;
    }).join('')}</ul>`;
  }
  function lessonHtml(id) {
    const l = lessonById(id);
    if (!l) return `<p>${esc(NO_DATA)}</p>`;
    const matn = `<figure class="i3rab-matn"><figcaption>من متن الآجرومية — ${esc(l.bab)}</figcaption><blockquote id="i3rabMatn">${esc(l.matn)}</blockquote></figure>`;
    const head = `<h4 class="i3rab-lesson-title">${num(l.n)}. ${esc(l.title)}</h4>`;
    if (!l.flag) {
      return `${head}${matn}<p class="i3rab-nodata" id="i3rabNoData">الأمثلة والتمرين: ${esc(NO_DATA)}</p>
        <p class="muted">الدرس ده محتاج إعراب الجملة كلها (مين مبتدأ ومين خبر مثلًا)، والملف المتاح من المدونة فيه تحليل الكلمة بس.</p>`;
    }
    const ex = examplesFor(id);
    const n = ex.fromMemory.length;
    const coloured = prefs.color === id;
    const words = (data.meta.excludedAyahs || []).length;
    return `${head}${matn}
      ${l.scope ? `<p class="i3rab-scope">${esc(l.scope)}</p>` : ''}
      ${l.source ? `<p class="i3rab-src i3rab-lesson-src" id="i3rabLessonSrc">${esc(l.source)}</p>` : ''}
      <div class="i3rab-actions">
        ${l.quizable === false ? `<p class="i3rab-nodata" id="i3rabNoQuiz">التمرين: كل أمثلة الدرس ده ${esc(AMB)}، فمفيش تمرين.</p>` : `<button type="button" class="action primary" data-i3rab-ex="${esc(id)}" id="i3rabStartEx">لاقيه في حفظك</button>`}
        <button type="button" class="action" data-i3rab-color="${esc(id)}" aria-pressed="${coloured}" id="i3rabColorBtn">${coloured ? 'اقفل التلوين في المصحف' : 'لوّن الدرس ده في المصحف'}</button>
      </div>
      <h5 class="i3rab-sub">أمثلة من حفظك <span id="i3rabExCount">(${num(n)})</span></h5>${n > 0 ? `<p class="muted i3rab-small">أول ${num(Math.min(40, new Set(ex.fromMemory.map(e => e.s + ':' + e.a)).size))} آية بس معروضة هنا، والتمرين بيلف على كل حفظك.</p>` : ''}
      ${n ? exampleListHtml(ex.fromMemory, 'from-memory') : ''}
      ${n < MIN_EXAMPLES ? `<p class="i3rab-few" id="i3rabFew">${esc(FEW)}</p><h5 class="i3rab-sub">${ex.wide ? 'من القرآن كله' : 'من سور مشهورة (الفاتحة وجزء عمّ)'}</h5>${exampleListHtml(ex.fallback, 'fallback')}` : ''}
      ${ex.ambList.length ? `<h5 class="i3rab-sub">أمثلة ${esc(AMB)} (مش داخلة في التمرين)</h5>${exampleListHtml(ex.ambList, 'amb-list')}` : ''}
      <p class="muted i3rab-method">${esc(data.meta.method)}${l.source && data.meta.syntax ? ` ${esc(data.meta.syntax.method)}` : ''}${words ? ` ${esc(data.meta.excludedNote)}` : ''}</p>`;
  }

  function exerciseHtml() {
    const l = lessonById(route.id);
    if (!exState) {
      const pick = pickExercise(route.id);
      if (!pick) return `<p class="i3rab-nodata">${esc(NO_DATA)}</p>`;
      exState = { ...pick, solved: false, wrongTried: false };
    }
    const { s, a } = exState;
    return `<h4 class="i3rab-lesson-title">لاقيه في حفظك · ${esc(l.title)}</h4>
      <p class="i3rab-prompt" id="i3rabPrompt">${esc(l.prompt)}</p>
      ${exState.retry ? '<p class="i3rab-tag due">دي آية غلطت فيها قبل كده</p>' : ''}
      ${exState.fromMemory ? '' : `<p class="i3rab-few">${esc(FEW)} — التمرين من سور مشهورة.</p>`}
      <div class="i3rab-ref">${esc(surahName(s))} · آية ${num(a)}</div>
      <div class="i3rab-ayah i3rab-quiz" id="i3rabQuiz">${ayahWords(s, a).map((t, i) => `<button type="button" class="i3rab-w" data-quiz-w="${i + 1}" data-loc="${s}:${a}:${i + 1}">${esc(t)}</button>`).join(' ')}</div>
      <p class="i3rab-feedback" id="i3rabFeedback" role="status" aria-live="polite"></p>
      <div class="i3rab-actions"><button type="button" class="action" id="i3rabReveal">وريني</button><button type="button" class="action primary" id="i3rabNext" hidden>اللي بعدها</button></div>`;
  }
  function onQuizTap(btn) {
    if (!exState || exState.solved) return;
    const l = lessonById(route.id);
    const w = Number(btn.dataset.quizW), { s, a } = exState;
    const info = wordInfo(s, a, w);
    const fb = $('#i3rabFeedback');
    if (ambFor(info, l)) { fb.textContent = `${AMB} في الكلمة دي، فمش داخلة في التمرين. جرّب كلمة تانية.`; return; }
    if (isTarget(info, l)) {
      btn.classList.add('is-ok');
      exState.solved = true;
      if (!exState.wrongTried) record(l.id, s, a, true);
      fb.innerHTML = `<b>صح</b> — ${esc(info.label)}<br><small>${esc(srcLine(l, info))}</small>`;
      $('#i3rabNext').hidden = false; $('#i3rabReveal').hidden = true;
    } else {
      btn.classList.remove('is-no'); void btn.offsetWidth; btn.classList.add('is-no');
      if (!exState.wrongTried) { exState.wrongTried = true; record(l.id, s, a, false); }
      fb.innerHTML = `لأ، دي مش هي — ${esc(info?.label || '')}. الآية دي هترجعلك بعد ${num(RETRY_DAYS)} أيام.`;
    }
  }
  function reveal() {
    if (!exState) return;
    const l = lessonById(route.id), { s, a } = exState;
    if (!exState.wrongTried) { exState.wrongTried = true; record(l.id, s, a, false); }
    exState.solved = true;
    const labels = [];
    document.querySelectorAll('#i3rabQuiz [data-quiz-w]').forEach(b => { const i = wordInfo(s, a, Number(b.dataset.quizW)); if (isTarget(i, l) && !ambFor(i, l)) { b.classList.add('is-ok'); labels.push(i.label); } });
    $('#i3rabFeedback').innerHTML = `${labels.map(esc).join(' / ')} — هترجعلك بعد ${num(RETRY_DAYS)} أيام.<br><small>${esc(srcLine(l))}</small>`;
    $('#i3rabNext').hidden = false; $('#i3rabReveal').hidden = true;
  }

  function mineHtml() {
    const groups = data.lessons.filter(l => (prefs.practiced[l.id] || []).length);
    const k = todayKey();
    if (!groups.length) return `<h4 class="i3rab-lesson-title">إعرابي</h4><p class="muted" id="i3rabMineEmpty">لسه ما اتدربتش على أي آية. افتح درس واضغط «لاقيه في حفظك».</p>`;
    return `<h4 class="i3rab-lesson-title">إعرابي</h4><p class="muted">الآيات اللي اتدربت عليها، متقسمة بالدرس.</p>
      <div id="i3rabMine">${groups.map(l => {
        const items = (prefs.practiced[l.id] || []).map(ref => { const [s, a] = ref.split(':').map(Number); return { s, a, e: prefs.srs[srsKey(l.id, s, a)] || {} }; }).sort((x, y) => x.s - y.s || x.a - y.a);
        return `<section class="i3rab-mine-group" data-lesson="${esc(l.id)}"><h5>${num(l.n)}. ${esc(l.title)} <small>(${num(items.length)})</small></h5><ul>${items.map(({ s, a, e }) => {
          const st = e.w > 0 ? (diffDays(e.due, k) >= 0 ? 'راجعها النهارده' : `هترجعلك ${fmtDay(e.due)}`) : 'تمام';
          const marks = new Set(); const row = data.surahs[s]?.[a - 1] || [];
          for (let w = 1; w <= row.length; w++) { const i = wordInfo(s, a, w); if (isTarget(i, l) && !ambFor(i, l)) marks.add(w); }
          return `<li data-ayah="${s}:${a}" class="${e.w > 0 ? 'is-wrong' : 'is-right'}"><div class="i3rab-ref">${esc(surahName(s))} · آية ${num(a)} · <span class="i3rab-st">${esc(st)}</span></div><div class="i3rab-ayah">${ayahHtml(s, a, marks, l)}</div></li>`;
        }).join('')}</ul></section>`;
      }).join('')}</div>`;
  }

  function onSheetClick(e) {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.dataset.i3rabLesson) { route = { name: 'lesson', id: t.dataset.i3rabLesson }; render(); }
    else if (t.dataset.i3rabGo === 'mine') { route = { name: 'mine' }; render(); }
    else if (t.dataset.i3rabEx) { exState = null; route = { name: 'exercise', id: t.dataset.i3rabEx }; render(); }
    else if (t.dataset.i3rabColor) { setColor(prefs.color === t.dataset.i3rabColor ? null : t.dataset.i3rabColor); render(); }
    else if (t.dataset.quizW) onQuizTap(t);
    else if (t.id === 'i3rabReveal') reveal();
    else if (t.id === 'i3rabNext') { const prev = exState ? `${exState.s}:${exState.a}` : null; exState = null; const p = pickExercise(route.id, { exclude: prev }); if (p) exState = { ...p, solved: false, wrongTried: false }; render(); }
  }

  /* ── mushaf colouring (optional, easy off) ── */
  function setColor(id) {
    prefs.color = id && lessonById(id)?.flag ? id : null;
    save();
    paintMushaf();
    syncUi();
  }
  function paintMushaf() {
    const box = document.getElementById('mushafVerses');
    if (!box) return;
    const words = box.querySelectorAll('.mushaf-word[data-loc]');
    const lesson = prefs.on && prefs.color ? lessonById(prefs.color) : null;
    if (!lesson || !data) { box.querySelectorAll('.i3rab-hl').forEach(el => el.classList.remove('i3rab-hl')); box.classList.remove('i3rab-coloring'); return; }
    box.classList.add('i3rab-coloring');
    for (const el of words) {
      const [s, a, w] = el.dataset.loc.split(':').map(Number);
      const info = wordInfo(s, a, w);
      el.classList.toggle('i3rab-hl', isTarget(info, lesson) && !ambFor(info, lesson));
    }
  }
  function ensureColorBar() {
    let bar = document.getElementById('i3rabColorBar');
    if (bar) return bar;
    const anchor = document.getElementById('mushafPageActions');
    if (!anchor) return null;
    bar = document.createElement('div');
    bar.id = 'i3rabColorBar';
    bar.className = 'i3rab-colorbar';
    bar.hidden = true;
    bar.setAttribute('role', 'status');
    anchor.insertAdjacentElement('afterend', bar);
    bar.addEventListener('click', e => { if (e.target.closest('#i3rabColorOff')) setColor(null); });
    return bar;
  }
  let pop = null;
  function hidePop() { pop?.remove(); pop = null; }
  function onMushafTap(e) {
    const el = e.target.closest?.('.mushaf-word.i3rab-hl');
    if (!el || !prefs.on || !prefs.color || !data) return;
    e.preventDefault(); e.stopPropagation();
    const [s, a, w] = el.dataset.loc.split(':').map(Number);
    const info = wordInfo(s, a, w);
    hidePop();
    pop = document.createElement('div');
    pop.id = 'i3rabPopover';
    pop.className = 'i3rab-popover';
    pop.setAttribute('role', 'dialog');
    pop.innerHTML = `<p class="i3rab-label">${esc(info?.label || NO_DATA)}</p><p class="i3rab-src">${esc(srcLine(lessonById(prefs.color), info))} · <a href="${esc(corpusLink(s, a, w))}" target="_blank" rel="noopener">شوفها في المدونة</a></p>`;
    document.body.appendChild(pop);
    const r = el.getBoundingClientRect(), pw = Math.min(300, innerWidth - 16);
    pop.style.width = pw + 'px';
    pop.style.left = Math.max(8, Math.min(innerWidth - pw - 8, r.left + r.width / 2 - pw / 2)) + 'px';
    const top = r.bottom + 8;
    pop.style.top = (top + pop.offsetHeight > innerHeight - 8 ? Math.max(8, r.top - pop.offsetHeight - 8) : top) + 'px';
  }
  document.addEventListener('click', e => { if (pop && !e.target.closest('#i3rabPopover') && !e.target.closest('.mushaf-word.i3rab-hl')) hidePop(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hidePop(); });

  /* ── settings + mushaf button ── */
  function syncUi() {
    const tg = document.getElementById('i3rabToggle');
    if (tg) tg.checked = prefs.on;
    document.querySelectorAll('[data-i3rab-needs-on]').forEach(b => { b.disabled = !prefs.on; });
    const mb = document.getElementById('mushafI3rabBtn');
    if (mb) mb.hidden = !prefs.on;
    const bar = ensureColorBar();
    const l = prefs.on && prefs.color && data ? lessonById(prefs.color) : null;
    if (bar) {
      bar.hidden = !l;
      bar.innerHTML = l ? `<span>ملوّن في المصحف: <b>${esc(l.target || l.title)}</b> · <small>${esc(srcLine(l))}</small></span><button type="button" class="action" id="i3rabColorOff">اقفل التلوين</button>` : '';
    }
  }
  function setOn(on) {
    prefs.on = !!on;
    save();
    if (prefs.on && prefs.color) loadData().then(() => { paintMushaf(); syncUi(); });
    else { paintMushaf(); hidePop(); if (!prefs.on) close(); }
    syncUi();
  }
  function bind() {
    const tg = document.getElementById('i3rabToggle');
    tg?.addEventListener('change', () => { setOn(tg.checked); toast(tg.checked ? 'اتفعّلت دروس العربي' : 'اتقفلت دروس العربي'); });
    document.getElementById('i3rabOpenBtn')?.addEventListener('click', () => open());
    document.getElementById('i3rabMineBtn')?.addEventListener('click', () => open('mine'));
    document.getElementById('mushafI3rabBtn')?.addEventListener('click', () => open());
    document.getElementById('mushafVerses')?.addEventListener('click', onMushafTap, true);
    window.addEventListener('rafiq-mushaf-page-rendered', () => { if (prefs.on && prefs.color) loadData().then(paintMushaf); else paintMushaf(); });
    // Safety net: the page HTML is also rebuilt after the page font loads; repaint whenever the page content is replaced.
    const vb = document.getElementById('mushafVerses');
    if (vb) { let raf = 0; new MutationObserver(() => { if (!prefs.on || !prefs.color || !data || raf) return; raf = requestAnimationFrame(() => { raf = 0; paintMushaf(); }); }).observe(vb, { childList: true }); }
    syncUi();
    if (prefs.on && prefs.color) loadData().then(() => { paintMushaf(); syncUi(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();

  window.RAFIQ_I3RAB = {
    isOn: () => prefs.on, setOn, open, close, setColor,
    ready: () => Promise.all([loadData(), loadQuran()]).then(([d]) => !!d),
    examples: examplesFor, pickExercise, memorizedSurahs,
    wordInfo, prefs: () => JSON.parse(JSON.stringify(prefs)),
  };
})();
