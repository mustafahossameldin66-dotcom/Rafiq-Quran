/* =====================================================
   رفيق القرآن — المرحلة 10: «وضع القراءة المريحة»
   طريقة عرض أريح للقراءة (آية واحدة واضحة، خط أكبر، مسافات أوسع بين الكلمات والسطور).
   - النص = نفس كلمات صفحة المصحف المدني بالظبط (RAFIQ_MUSHAF.ayahWords) — ممنوع أي تعديل في الحروف/التشكيل.
   - ممنوع letter-spacing على نص القرآن (الحروف العربية متصلة).
   - توقيت الكلمات وصوت الكلمة: Quran.com API v4 (segments + wbw audio_url) — بيتحفظ في IndexedDB/Cache Storage بعد أول استخدام.
   التخزين:
     • localStorage['rafiq-comfort-reader-v1']: إعدادات الوضع (بيدخل في النسخة الاحتياطية تلقائيًا، كل مفاتيح rafiq-).
     • IndexedDB (RAFIQ_CONTENT cache): cr-timing:v1:<rec>:<surah>، cr-wbw:v1:<page> — على الجهاز بس (بيتجاب تاني من النت لو اتمسح).
     • Cache Storage 'rafiq-audio-v1': ملفات الصوت (آية/كلمة) بعد أول تشغيل.
   ===================================================== */
(function () {
  'use strict';
  const KEY = 'rafiq-comfort-reader-v1';
  const API = 'https://api.quran.com/api/v4';
  const WBW_BASE = 'https://audio.qurancdn.com/';
  const VERSE_AUDIO_BASE = 'https://verses.quran.com/';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = v => { const d = document.createElement('div'); d.textContent = String(v ?? ''); return d.innerHTML; };
  const toast = m => window.rafiqToast?.(m);
  const CONTENT = () => window.RAFIQ_CONTENT;

  // Quran.com recitations that have word timings (segments). Names as listed by Quran.com (Arabic).
  const RECITATIONS = [
    { id: 7, name: 'مشاري راشد العفاسي' },
    { id: 6, name: 'محمود خليل الحصري' },
    { id: 12, name: 'محمود خليل الحصري (المعلّم)' },
    { id: 9, name: 'محمد صديق المنشاوي (مرتل)' },
    { id: 2, name: 'عبد الباسط عبد الصمد (مرتل)' },
    { id: 4, name: 'أبو بكر الشاطري' },
    { id: 5, name: 'هاني الرفاعي' },
    { id: 10, name: 'سعود الشريم' },
    { id: 3, name: 'عبدالرحمن السديس' }
  ];
  const FONTS = { hafs: { label: 'عثماني (مجمع الملك فهد)', css: "'UthmanicHafs', 'AmiriQuran', serif" }, amiri: { label: 'أميري قرآن', css: "'AmiriQuran', 'UthmanicHafs', serif" } };
  const BGS = { cream: 'كريمي', sand: 'رملي', green: 'أخضر هادي', dim: 'ليلي هادي' };
  const GAPS = ['عادية', 'أوسع', 'أوسع كمان'];
  const REPEATS = [1, 3, 5, 7, 10, 20];
  const DEFAULTS = { fontSize: 36, font: 'hafs', bg: 'cream', wordGap: 1, lineGap: 1, recitation: 0, repeat: 1, autoNext: false };

  function loadSettings() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { s = {}; }
    const out = { ...DEFAULTS, ...s };
    out.fontSize = Math.max(24, Math.min(60, Number(out.fontSize) || DEFAULTS.fontSize));
    if (!FONTS[out.font]) out.font = DEFAULTS.font;
    if (!BGS[out.bg]) out.bg = DEFAULTS.bg;
    out.wordGap = [0, 1, 2].includes(Number(out.wordGap)) ? Number(out.wordGap) : 1;
    out.lineGap = [0, 1, 2].includes(Number(out.lineGap)) ? Number(out.lineGap) : 1;
    out.repeat = REPEATS.includes(Number(out.repeat)) ? Number(out.repeat) : 1;
    out.autoNext = Boolean(out.autoNext);
    out.recitation = Number(out.recitation) || 0;
    return out;
  }
  let settings = loadSettings();
  const saveSettings = () => { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {} };

  /* Default timing reciter: follow the app's chosen reciter when Quran.com has the same one, else Alafasy. */
  function recitationId() {
    if (settings.recitation && RECITATIONS.some(r => r.id === settings.recitation)) return settings.recitation;
    const pref = String(window.RAFIQ_API?.state?.prefs?.reciter || '');
    const map = [[/Husary_?Mu/i, 12], [/Husary/i, 6], [/Minshawy_Murattal|Minshawi.*Murattal/i, 9], [/Abdul_?Basit_Murattal/i, 2], [/Alafasy/i, 7], [/Shatri/i, 4], [/Rifai/i, 5], [/Shuraym|Shuraim/i, 10], [/Sudais/i, 3]];
    for (const [re, id] of map) if (re.test(pref)) return id;
    return 7;
  }

  /* ── Quran text (exactly the Madani page tokens) ── */
  const surahList = () => window.RAFIQ_API?.quran || window.RAFIQ_QURAN || [];
  const surahOf = s => surahList().find(x => Number(x.s) === Number(s));
  const ayahCount = s => Number(surahOf(s)?.count || surahOf(s)?.verses?.length || 0);
  function words(s, a) {
    const w = window.RAFIQ_MUSHAF?.ayahWords?.(s, a);
    return Array.isArray(w) ? w : [];
  }
  const pageOf = (s, a) => window.RAFIQ_QURAN_INDEX?.pageForAyah?.(s, a) || 1;
  const cmp = (x, y) => (x.s - y.s) || (x.a - y.a);
  function step(p, dir) {
    let { s, a } = p;
    a += dir;
    if (a < 1) { if (s <= 1) return null; s -= 1; a = ayahCount(s); }
    else if (a > ayahCount(s)) { if (s >= 114) return null; s += 1; a = 1; }
    return { s, a };
  }

  /* ── Pure: which words are being recited at `ms` (Quran.com segments = [fromIdx0, toIdxExclusive, startMs, endMs]) ── */
  function wordsAtTime(segments, ms) {
    if (!Array.isArray(segments)) return null;
    let last = null;
    for (const sg of segments) {
      if (!Array.isArray(sg) || sg.length < 3) continue;
      let from, to, st, en;
      if (sg.length >= 4) { from = Number(sg[0]) + 1; to = Math.max(from, Number(sg[1])); st = Number(sg[2]); en = Number(sg[3]); }
      else { from = to = Number(sg[0]); st = Number(sg[1]); en = Number(sg[2]); }
      if (!Number.isFinite(st) || !Number.isFinite(en)) continue;
      if (ms >= st && ms < en) return { from, to };
      if (ms >= st) last = { from, to }; // in a pause between words keep the last recited word
    }
    return last;
  }

  /* ── Data from Quran.com (cached after first use) ── */
  const absVerseUrl = u => !u ? '' : /^https?:/i.test(u) ? u : u.startsWith('//') ? `https:${u}` : VERSE_AUDIO_BASE + u.replace(/^\/+/, '');
  async function fetchJson(url, ms = 12000) {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
    try { const r = await fetch(url, { signal: c.signal, cache: 'no-store' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); }
    finally { clearTimeout(t); }
  }
  const memTiming = new Map(), memWbw = new Map();
  async function getTimings(rec, s) {
    const k = `cr-timing:v1:${rec}:${s}`;
    if (memTiming.has(k)) return memTiming.get(k);
    let v = null;
    try { v = await CONTENT()?.getCacheValue?.(k); } catch {}
    if (!v) {
      try {
        const j = await fetchJson(`${API}/recitations/${rec}/by_chapter/${s}?fields=segments&per_page=300`);
        const ayahs = {};
        for (const f of j?.audio_files || []) {
          const a = Number(String(f.verse_key || '').split(':')[1]);
          if (a) ayahs[a] = { url: absVerseUrl(f.url), seg: Array.isArray(f.segments) ? f.segments.map(x => x.map(Number)) : [] };
        }
        if (Object.keys(ayahs).length) { v = { rec, s, ayahs, source: 'Quran.com API v4', fetchedAt: new Date().toISOString() }; try { await CONTENT()?.putCacheValue?.(k, v); } catch {} }
      } catch { v = null; }
    }
    if (v) memTiming.set(k, v);
    return v;
  }
  async function getWordAudioMap(page) {
    const k = `cr-wbw:v1:${page}`;
    if (memWbw.has(k)) return memWbw.get(k);
    let v = null;
    try { v = await CONTENT()?.getCacheValue?.(k); } catch {}
    if (!v) {
      try {
        const ayahs = {};
        for (let pg = 1, guard = 0; pg && guard < 5; guard++) {
          const j = await fetchJson(`${API}/verses/by_page/${page}?words=true&word_fields=audio_url&per_page=50&page=${pg}`);
          for (const verse of j?.verses || []) {
            ayahs[verse.verse_key] = (verse.words || []).filter(w => w.char_type_name === 'word').map(w => w.audio_url || '');
          }
          pg = j?.pagination?.next_page || 0;
        }
        if (Object.keys(ayahs).length) { v = { page, ayahs }; try { await CONTENT()?.putCacheValue?.(k, v); } catch {} }
      } catch { v = null; }
    }
    if (v) memWbw.set(k, v);
    return v;
  }
  async function wordAudioUrl(s, a, pos) {
    const map = await getWordAudioMap(pageOf(s, a));
    const rel = map?.ayahs?.[`${s}:${a}`]?.[pos - 1];
    return rel ? (/^https?:/i.test(rel) ? rel : WBW_BASE + rel.replace(/^\/+/, '')) : '';
  }
  async function playable(url) {
    const C = CONTENT();
    if (!C) return url;
    if (navigator.onLine) { try { await C.saveAudio(url); } catch {} }
    return (await C.getPlayableAudio(url)) || url;
  }
  function appReciterAyahUrl(s, a) {
    const list = window.RAFIQ_RECITERS || [];
    const pref = window.RAFIQ_API?.state?.prefs?.reciter;
    const r = list.find(x => x.folder === pref && x.source !== 'mp3quran') || list.find(x => x.source !== 'mp3quran');
    return r ? `https://everyayah.com/data/${r.folder}/${String(s).padStart(3, '0')}${String(a).padStart(3, '0')}.mp3` : '';
  }

  /* ── State ── */
  let root = null, cur = null, range = null, origin = null, pointer = { from: 0, to: 0 };
  let audio = null, audioMode = '', segs = null, rafId = 0, pass = 0, clickTimer = 0, lastWordUrl = '';

  function el() {
    if (root) return root;
    root = document.createElement('div');
    root.id = 'comfortReader';
    root.className = 'cr-overlay';
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'وضع القراءة المريحة');
    root.innerHTML = `
      <header class="cr-head">
        <button type="button" class="cr-btn cr-back" id="crBackMushaf">↩ المصحف المدني</button>
        <div class="cr-where"><b id="crWhere"></b><span id="crPageInfo"></span></div>
        <button type="button" class="cr-btn" id="crSettingsBtn" aria-expanded="false" aria-controls="crSettings">إعدادات العرض</button>
        <button type="button" class="cr-btn cr-close" id="crClose" aria-label="قفل وضع القراءة المريحة">✕</button>
      </header>
      <section class="cr-settings" id="crSettings" hidden>
        <label class="cr-field"><span>حجم الخط <b id="crFontSizeLabel"></b></span><input type="range" class="cr-range" id="crFontSize" min="24" max="60" step="2"></label>
        <div class="cr-field"><span>الخط</span><div class="cr-pills" id="crFontPills">${Object.entries(FONTS).map(([k, f]) => `<button type="button" class="cr-pill" data-cr-font="${k}">${esc(f.label)}</button>`).join('')}</div></div>
        <div class="cr-field"><span>الخلفية</span><div class="cr-pills" id="crBgPills">${Object.entries(BGS).map(([k, n]) => `<button type="button" class="cr-pill cr-swatch" data-cr-bg="${k}"><i class="cr-swatch-dot cr-bg-${k}" aria-hidden="true"></i>${esc(n)}</button>`).join('')}</div></div>
        <div class="cr-field"><span>المسافة بين الكلمات</span><div class="cr-pills" id="crWordGapPills">${GAPS.map((g, i) => `<button type="button" class="cr-pill" data-cr-wordgap="${i}">${g}</button>`).join('')}</div></div>
        <div class="cr-field"><span>المسافة بين السطور</span><div class="cr-pills" id="crLineGapPills">${GAPS.map((g, i) => `<button type="button" class="cr-pill" data-cr-linegap="${i}">${g}</button>`).join('')}</div></div>
        <label class="cr-field"><span>القارئ (لمتابعة الكلمة)</span><select class="cr-select" id="crRecitation">${RECITATIONS.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select></label>
        <label class="cr-check"><input type="checkbox" id="crAutoNext"> بعد ما التكرار يخلص كمّل على الآية اللي بعدها</label>
        <p class="cr-source">توقيت الكلمات وصوت الكلمة الواحدة من Quran.com (بيتحفظوا على جهازك بعد أول مرة). النص نفس نص المصحف المدني من غير أي تغيير.</p>
      </section>
      <main class="cr-stage" id="crStage">
        <p class="cr-ayah cr-prev" id="crPrevAyah" aria-hidden="true"></p>
        <p class="cr-ayah cr-current" id="crCurrent" lang="ar" dir="rtl"></p>
        <p class="cr-ayah cr-next" id="crNextAyah" aria-hidden="true"></p>
      </main>
      <p class="cr-status" id="crStatus" role="status" aria-live="polite"></p>
      <footer class="cr-controls">
        <div class="cr-nav">
          <button type="button" class="cr-big" id="crPrev">→ اللي قبلها</button>
          <button type="button" class="cr-big" id="crNext">اللي بعدها ←</button>
        </div>
        <div class="cr-audio-row">
          <button type="button" class="cr-btn cr-play" id="crPlay">▶ اسمع الآية</button>
          <label class="cr-repeat">كرر<select class="cr-select" id="crRepeat">${REPEATS.map(n => `<option value="${n}">${n === 1 ? 'مرة' : `${n} مرات`}</option>`).join('')}</select></label>
          <button type="button" class="cr-btn" id="crStepWord">الكلمة اللي بعدها</button>
        </div>
        <p class="cr-pass" id="crPass" hidden></p>
        <p class="cr-hint">دوس على الكلمة تسمعها لوحدها · دوس مرتين تسمع الآية كلها</p>
      </footer>`;
    document.body.appendChild(root);
    wire();
    applySettings();
    return root;
  }

  function applySettings() {
    if (!root) return;
    root.dataset.bg = settings.bg;
    root.style.setProperty('--cr-font-size', `${settings.fontSize}px`);
    root.style.setProperty('--cr-font', FONTS[settings.font].css);
    root.style.setProperty('--cr-word-gap', ['0.12em', '0.32em', '0.55em'][settings.wordGap]);
    root.style.setProperty('--cr-line-height', ['2.1', '2.5', '2.9'][settings.lineGap]);
    $('#crFontSize', root).value = String(settings.fontSize);
    $('#crFontSizeLabel', root).textContent = String(settings.fontSize);
    root.querySelectorAll('[data-cr-font]').forEach(b => b.classList.toggle('active', b.dataset.crFont === settings.font));
    root.querySelectorAll('[data-cr-bg]').forEach(b => b.classList.toggle('active', b.dataset.crBg === settings.bg));
    root.querySelectorAll('[data-cr-wordgap]').forEach(b => b.classList.toggle('active', Number(b.dataset.crWordgap) === settings.wordGap));
    root.querySelectorAll('[data-cr-linegap]').forEach(b => b.classList.toggle('active', Number(b.dataset.crLinegap) === settings.lineGap));
    $('#crRecitation', root).value = String(recitationId());
    $('#crRepeat', root).value = String(settings.repeat);
    $('#crAutoNext', root).checked = settings.autoNext;
  }
  function setSetting(k, v) { settings[k] = v; saveSettings(); applySettings(); }

  function status(msg) { const s = $('#crStatus', root); if (s) s.textContent = msg || ''; }

  function ayahHtml(p, interactive) {
    const w = words(p.s, p.a);
    if (!interactive) return w.map(esc).join(' ');
    return `${w.map((t, i) => `<span class="cr-word" data-pos="${i + 1}" data-loc="${p.s}:${p.a}:${i + 1}">${esc(t)}</span>`).join(' ')} <span class="cr-ayah-no" aria-label="آية ${p.a}">${p.a}</span>`;
  }

  function inRange(p) { return !range || (cmp(p, range.start) >= 0 && cmp(p, range.end) <= 0); }
  function neighbor(dir) { const n = cur && step(cur, dir); return n && inRange(n) ? n : null; }

  function render() {
    if (!root || !cur) return;
    const su = surahOf(cur.s);
    $('#crWhere', root).textContent = `${su?.name || `سورة ${cur.s}`} · الآية ${cur.a}`;
    const pg = pageOf(cur.s, cur.a);
    let rangeInfo = '';
    if (range) {
      let idx = 0, total = 0, p = { ...range.start };
      for (let g = 0; p && cmp(p, range.end) <= 0 && g < 7000; g++) { total++; if (cmp(p, cur) === 0) idx = total; p = step(p, 1); }
      rangeInfo = ` · ${idx} من ${total} في المقطع`;
    }
    $('#crPageInfo', root).textContent = `صفحة ${pg} في المصحف المدني${rangeInfo}`;
    const prev = neighbor(-1), next = neighbor(1);
    $('#crPrevAyah', root).innerHTML = prev ? ayahHtml(prev, false) : '';
    $('#crNextAyah', root).innerHTML = next ? ayahHtml(next, false) : '';
    $('#crCurrent', root).innerHTML = ayahHtml(cur, true);
    $('#crCurrent', root).dataset.s = String(cur.s);
    $('#crCurrent', root).dataset.a = String(cur.a);
    $('#crPrev', root).disabled = !prev;
    $('#crNext', root).disabled = !next;
    pointer = { from: 0, to: 0 };
    paintPointer();
    const stage = $('#crStage', root), c = $('#crCurrent', root);
    if (stage && c) stage.scrollTop = Math.max(0, c.offsetTop - stage.offsetTop - 12);
    settings.last = { s: cur.s, a: cur.a }; saveSettings();
  }

  function paintPointer() {
    if (!root) return;
    root.querySelectorAll('#crCurrent .cr-word').forEach(w => {
      const pos = Number(w.dataset.pos);
      w.classList.toggle('is-pointer', pointer.from > 0 && pos >= pointer.from && pos <= pointer.to);
    });
    const first = root.querySelector('#crCurrent .cr-word.is-pointer');
    const stage = $('#crStage', root);
    if (first && stage) {
      const wb = first.getBoundingClientRect(), sb = stage.getBoundingClientRect();
      if (wb.top < sb.top || wb.bottom > sb.bottom) stage.scrollTop += (wb.top - sb.top) - sb.height / 3;
    }
  }
  function setPointer(from, to = from) { pointer = { from, to }; paintPointer(); }
  /** Apply a playback time (ms) to the pointer using the current ayah's segments. Exposed for tests. */
  function applyTimeMs(ms, segments = segs) {
    const hit = wordsAtTime(segments, ms);
    if (hit && (hit.from !== pointer.from || hit.to !== pointer.to)) setPointer(hit.from, hit.to);
    return hit;
  }

  function stopAudio() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (audio) { audio.onended = null; audio.onerror = null; audio.ontimeupdate = null; try { audio.pause(); } catch {} }
    audioMode = ''; root && ($('#crPlay', root).textContent = '▶ اسمع الآية');
  }
  function ensureAudio() { if (!audio) { audio = new Audio(); audio.preload = 'auto'; } return audio; }
  function tick() {
    if (!audio || audioMode !== 'ayah') return;
    if (segs) applyTimeMs(audio.currentTime * 1000);
    rafId = requestAnimationFrame(tick);
  }
  function showPass() {
    const el = $('#crPass', root);
    const n = settings.repeat;
    el.hidden = n <= 1;
    el.textContent = n > 1 ? `التكرار ${Math.min(pass + 1, n)} من ${n}` : '';
  }

  async function playAyah({ fromStart = true } = {}) {
    if (!cur) return;
    stopAudio();
    const a = ensureAudio();
    const target = { ...cur };
    const rec = recitationId();
    const t = await getTimings(rec, target.s);
    if (!cur || cmp(cur, target) !== 0) return;
    const info = t?.ayahs?.[target.a];
    let url = '';
    if (info?.url) { url = info.url; segs = info.seg?.length ? info.seg : null; }
    else { segs = null; url = appReciterAyahUrl(target.s, target.a); }
    if (!url) { status('الصوت وتوقيت الكلمات محتاجين نت أول مرة — المؤشر بيمشي لما تدوس «الكلمة اللي بعدها».'); return; }
    status(segs ? 'المؤشر ماشي مع صوت القارئ.' : 'توقيت الكلمات مش متاح دلوقتي (محتاج نت أول مرة) — المؤشر بيمشي لما تدوس «الكلمة اللي بعدها».');
    const src = await playable(url);
    if (!cur || cmp(cur, target) !== 0) return;
    a.src = src;
    a.currentTime = 0;
    audioMode = 'ayah';
    if (fromStart && segs) setPointer(0);
    showPass();
    a.onended = () => {
      if (audioMode !== 'ayah') return;
      pass += 1;
      if (pass < settings.repeat) { showPass(); a.currentTime = 0; a.play().catch(() => {}); return; }
      pass = 0; stopAudio(); $('#crPass', root).hidden = true;
      if (settings.repeat > 1 && settings.autoNext) {
        const n = neighbor(1);
        if (n) { cur = n; render(); playAyah(); return; }
      }
      status(settings.repeat > 1 ? `خلّصت ${settings.repeat} مرات ✓` : '');
    };
    const fail = () => { stopAudio(); status(segs ? 'الصوت مش متاح دلوقتي (محتاج نت أول مرة).' : 'الصوت وتوقيت الكلمات محتاجين نت أول مرة — المؤشر بيمشي لما تدوس «الكلمة اللي بعدها».'); };
    a.onerror = fail;
    $('#crPlay', root).textContent = '⏸ وقّف';
    try { await a.play(); rafId = requestAnimationFrame(tick); }
    catch { fail(); }
  }

  async function playWord(pos) {
    if (!cur) return;
    stopAudio();
    setPointer(pos);
    const target = { ...cur };
    const url = await wordAudioUrl(target.s, target.a, pos);
    lastWordUrl = url;
    if (!url) { status('صوت الكلمة محتاج نت أول مرة.'); return; }
    const src = await playable(url);
    if (!cur || cmp(cur, target) !== 0) return;
    const a = ensureAudio();
    audioMode = 'word';
    a.src = src; a.currentTime = 0;
    a.onended = () => { audioMode = ''; };
    a.onerror = () => { audioMode = ''; status('صوت الكلمة مش متاح دلوقتي (محتاج نت أول مرة).'); };
    a.play().then(() => status('')).catch(() => status('صوت الكلمة مش متاح دلوقتي (محتاج نت أول مرة).'));
  }

  function stepWord() {
    if (!cur) return;
    const total = words(cur.s, cur.a).length;
    if (pointer.to >= total) {
      const n = neighbor(1);
      if (n) { stopAudio(); pass = 0; cur = n; render(); setPointer(1); }
      return;
    }
    setPointer(pointer.to + 1);
  }

  function go(dir) {
    const n = neighbor(dir);
    if (!n) return;
    stopAudio(); pass = 0; $('#crPass', root).hidden = true; status('');
    cur = n; render();
  }

  function wire() {
    $('#crPrev', root).onclick = () => go(-1);
    $('#crNext', root).onclick = () => go(1);
    $('#crClose', root).onclick = () => close();
    $('#crBackMushaf', root).onclick = () => backToMushaf();
    $('#crSettingsBtn', root).onclick = () => { const s = $('#crSettings', root); s.hidden = !s.hidden; $('#crSettingsBtn', root).setAttribute('aria-expanded', String(!s.hidden)); };
    $('#crFontSize', root).oninput = e => setSetting('fontSize', Math.max(24, Math.min(60, Number(e.target.value) || 36)));
    root.querySelectorAll('[data-cr-font]').forEach(b => b.onclick = () => setSetting('font', b.dataset.crFont));
    root.querySelectorAll('[data-cr-bg]').forEach(b => b.onclick = () => setSetting('bg', b.dataset.crBg));
    root.querySelectorAll('[data-cr-wordgap]').forEach(b => b.onclick = () => setSetting('wordGap', Number(b.dataset.crWordgap)));
    root.querySelectorAll('[data-cr-linegap]').forEach(b => b.onclick = () => setSetting('lineGap', Number(b.dataset.crLinegap)));
    $('#crRecitation', root).onchange = e => { stopAudio(); setSetting('recitation', Number(e.target.value)); };
    $('#crRepeat', root).onchange = e => { pass = 0; setSetting('repeat', Number(e.target.value) || 1); showPass(); };
    $('#crAutoNext', root).onchange = e => setSetting('autoNext', e.target.checked);
    $('#crPlay', root).onclick = () => { if (audioMode === 'ayah') { stopAudio(); status(''); } else { pass = 0; playAyah(); } };
    $('#crStepWord', root).onclick = () => { if (audioMode === 'ayah' && segs) return; stepWord(); };
    const box = $('#crCurrent', root);
    box.addEventListener('click', e => {
      const w = e.target.closest('.cr-word');
      if (!w) return;
      clearTimeout(clickTimer);
      clickTimer = setTimeout(() => { clickTimer = 0; playWord(Number(w.dataset.pos)); }, 280);
    });
    box.addEventListener('dblclick', e => {
      if (!e.target.closest('.cr-word')) return;
      e.preventDefault();
      clearTimeout(clickTimer); clickTimer = 0;
      pass = 0; playAyah();
    });
    root.addEventListener('keydown', e => {
      if (e.target.closest('input,select')) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); go(-1); }
    });
  }

  /**
   * Open the mode. Options: { s, a } start ayah; { range: {start,end} } keeps prev/next inside a memorization/review segment;
   * { from: 'mushaf'|'modal' } just for "back" behaviour. Without s/a it opens at the mushaf's selected ayah (or the page start).
   */
  function open(opts = {}) {
    el();
    settings = loadSettings();
    applySettings();
    range = opts.range?.start && opts.range?.end ? { start: { s: Number(opts.range.start.s), a: Number(opts.range.start.a) }, end: { s: Number(opts.range.end.s), a: Number(opts.range.end.a) } } : null;
    let p = opts.s && opts.a ? { s: Number(opts.s), a: Number(opts.a) } : null;
    if (!p) {
      const m = window.RAFIQ_MUSHAF?.currentPage?.();
      p = m?.selected || m?.start || { s: 1, a: 1 };
    }
    if (range && !inRange(p)) p = { ...range.start };
    if (!words(p.s, p.a).length) { toast('النص لسه بيتجهّز… جرّب تاني بعد ثانية.'); return false; }
    origin = { from: opts.from || 'mushaf', view: document.body.dataset.view || '', mushaf: window.RAFIQ_MUSHAF?.currentPage?.() || null };
    cur = p; pass = 0;
    root.hidden = false;
    document.body.classList.add('comfort-reader-open');
    // زرار الرجوع في الموبايل/المتصفح يرجّع للمصحف بدل ما يقفل التطبيق (QA 29 نوفمبر)
    if (crPendingBack) crWantHist = true; else pushCrHist();
    render();
    status('');
    $('#crSettings', root).hidden = true;
    setTimeout(() => $('#crNext', root)?.focus?.({ preventScroll: true }), 30);
    return true;
  }
  let crHist = false, crPendingBack = false, crWantHist = false;
  function pushCrHist() { if (crHist) return; try { history.pushState({ rafiqComfort: 1 }, ''); crHist = true; window.addEventListener('popstate', onCrBack, { once: true }); } catch {} }
  function onCrBack() { crHist = false; if (root && !root.hidden) backToMushaf({ fromBack: true }); }
  function close(o = {}) {
    if (!root || root.hidden) return;
    crWantHist = false;
    if (crHist && !o.fromBack) {
      crHist = false; window.removeEventListener('popstate', onCrBack);
      try {
        if (history.state && history.state.rafiqComfort) {
          // history.back() بيوصل متأخر: لو اتفتح تاني قبل ما يوصل نستنى الـpopstate ده الأول
          crPendingBack = true;
          window.addEventListener('popstate', () => { crPendingBack = false; if (crWantHist && root && !root.hidden) { crWantHist = false; pushCrHist(); } }, { once: true });
          history.back();
        }
      } catch { crPendingBack = false; }
    }
    stopAudio(); clearTimeout(clickTimer);
    root.hidden = true;
    document.body.classList.remove('comfort-reader-open');
  }
  /* Back to the Madani mushaf at the same place: the page of the ayah being read, with that ayah selected. */
  function backToMushaf(o = {}) {
    const p = cur ? { ...cur } : null;
    close(o);
    if (!p) return;
    if (document.body.dataset.view !== 'quran') {
      document.querySelectorAll('.mem-modal').forEach(m => m.remove());
      window.RAFIQ_APP?.go?.('quran');
    }
    window.RAFIQ_MUSHAF?.goToAyah?.(p.s, p.a, { select: true, scroll: true });
  }

  window.RAFIQ_COMFORT = {
    open, close, backToMushaf,
    isOpen: () => Boolean(root && !root.hidden),
    current: () => (cur ? { ...cur } : null),
    pointer: () => ({ ...pointer }),
    settings: () => ({ ...settings }),
    wordsAtTime, applyTimeMs, wordAudioUrl,
    lastWordUrl: () => lastWordUrl,
    RECITATIONS: RECITATIONS.map(r => ({ ...r }))
  };

  // Entry button on the Madani mushaf page actions.
  document.addEventListener('click', e => {
    const b = e.target.closest('#mushafComfortBtn');
    if (b) { e.preventDefault(); open({ from: 'mushaf' }); }
  });
})();
