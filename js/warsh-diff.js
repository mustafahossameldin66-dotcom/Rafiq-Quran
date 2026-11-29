/* Phase 11 — «من حفص إلى ورش»: فروق ورش على صفحة المصحف المدني نفسها.
   • حفص هو الأساس. الميزة اختيارية ومقفولة افتراضيًا (زرار «فروق ورش» في أزرار الصفحة).
   • البيانات (v2، القرآن كله): data/warsh/meta.json + data/warsh/juz-01…30.json — كل جزء بيتحمّل لما تفتح صفحة فيه،
     ولما الميزة تبقى شغالة الأجزاء كلها بتتحمّل في الخلفية وبتتحفظ في كاش 'rafiq-warsh-v2' (شغال من غير نت بعد كده).
     (بتتبني بـ tools/build-warsh-data.mjs من نص ورش الرسمي ونص حفص الرسمي —
     مصحفين مجمع الملك فهد عن «الموسوعة القرآنية» Quranpedia). الربط بموضع الكلمة (s:a:w في حفص)، مش برقم الآية.
   • كل فرق هنا نتيجة مقارنة نصوص آلية ولسه محتاج مراجعة شيخ مُجاز في ورش، والشارة دي ثابتة.
   • شرح القواعد: مفيش نص منقول مرخّص لسه → بيظهر اسم القاعدة + المرجع + «الشرح مش متاح لسه». ممنوع نألّف شرح.
   • التخزين: localStorage['rafiq-warsh-v1'] = {on, filter} (بيدخل في النسخة الاحتياطية تلقائيًا، كل مفاتيح rafiq-).
     الملف والخط (assets/fonts/UthmanicWarsh-v3.0.woff2) في CORE بتاع sw.js، فالميزة شغالة من غير نت. */
(function () {
  'use strict';
  const KEY = 'rafiq-warsh-v1';
  const META_URL = './data/warsh/meta.json';
  const chunkUrl = (m, j) => `./data/warsh/${m.files[j].file}?v=${m.files[j].v}`;
  const NOTICE = 'دي أداة توضيح، والقراءة بورش بتتاخد بالتلقي من شيخ';
  const BADGE = 'لسه محتاج مراجعة شيخ مُجاز في ورش';
  const NO_EXPLAIN = 'الشرح مش متاح لسه';
  const EXPLAIN_REF = 'مرجع الشرح: «البدور الزاهرة» (عبد الفتاح القاضي)، و«غيث النفع» (الصفاقسي) للتأكيد — نقل نصهم بالحرف محتاج إذن الناشر، فلسه مش موجود.';
  const MECH = 'نتيجة مقارنة آلية بين نص ورش ونص حفص الرسميين (حسب موضع الكلمة) — لسه ماراجعهاش شيخ.';
  const SCOPE_TXT = 'القرآن كله';
  const OFFLINE_TXT = 'بيانات ورش للجزء ده لسه ماتحمّلتش على الجهاز — افتح الميزة مرة وإنت متصل بالنت وهتتحفظ للاستخدام من غير نت.';
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = m => window.rafiqToast?.(m);

  const prefs = (() => { try { const p = JSON.parse(localStorage.getItem(KEY) || '{}'); return { on: p.on === true, filter: ['farsh', 'usul', 'both'].includes(p.filter) ? p.filter : 'both' }; } catch { return { on: false, filter: 'both' }; } })();
  const savePrefs = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch {} };
  let view = 'hafs'; // 'hafs' | 'warsh' — not persisted: every app start shows Hafs
  let data = null, dataPromise = null, dataError = false;
  const chunkState = {}; // juz → 'ok' | Promise | 'err'
  let chunkError = false, prefetchStarted = false;

  // meta فقط (صغير)؛ الكلمات بتيجي من ملفات الأجزاء
  function loadData() {
    if (data) return Promise.resolve(data);
    if (dataPromise) return dataPromise;
    dataPromise = fetch(META_URL, { cache: 'no-cache' }).catch(() => fetch(META_URL)).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(d => { data = { meta: d.meta, words: {}, warshAyahs: {} }; dataError = false; return data; })
      .catch(() => { dataError = true; dataPromise = null; return null; });
    return dataPromise;
  }
  function juzOf(s, a) {
    const starts = data?.meta?.juzOfAyahFirst || {};
    let best = 1;
    for (const [j, [ss, aa]] of Object.entries(starts)) if (s > ss || (s === ss && a >= aa)) best = Math.max(best, Number(j));
    return best;
  }
  function loadChunk(j) {
    if (!data?.meta?.files?.[j]) return Promise.resolve(false);
    const st = chunkState[j];
    if (st === 'ok') return Promise.resolve(true);
    if (st && st !== 'err') return st;
    const pr = fetch(chunkUrl(data.meta, j)).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(c => { Object.assign(data.words, c.words); Object.assign(data.warshAyahs, c.warshAyahs); chunkState[j] = 'ok'; return true; })
      .catch(() => { chunkState[j] = 'err'; return false; });
    chunkState[j] = pr;
    return pr;
  }
  async function ensurePageData() {
    if (!data) return;
    const need = new Set();
    for (const el of pageWords()) { const [s, a] = el.dataset.loc.split(':').map(Number); need.add(juzOf(s, a)); }
    const res = await Promise.all([...need].map(loadChunk));
    chunkError = res.some(x => !x);
  }
  // الأجزاء كلها في الخلفية (واحد ورا التاني) عشان الميزة تشتغل من غير نت بعد كده
  function prefetchAll() {
    if (prefetchStarted || !data?.meta?.files || navigator.onLine === false) return;
    prefetchStarted = true;
    const run = async () => { for (const j of Object.keys(data.meta.files)) { if (!prefs.on) break; await loadChunk(j); } };
    (window.requestIdleCallback || (f => setTimeout(f, 1500)))(() => run());
  }

  const box = () => document.getElementById('mushafVerses');
  const pageLines = () => box()?.querySelector('.mushaf-page-lines');
  const ruleName = id => data?.meta?.rules?.[id] || id;
  const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.body.dataset.perfTier === 'lite' || Number(document.body.dataset.fx || 0) >= 3;

  function pageWords() { return [...(box()?.querySelectorAll('.mushaf-word[data-loc]') || [])]; }
  function recFor(el) { return data?.words?.[el.dataset.loc] || null; }
  function pageStats() {
    let farsh = 0, usul = 0, covered = 0, total = 0;
    for (const el of pageWords()) {
      const [s, a, w] = el.dataset.loc.split(':').map(Number);
      if (isEndGlyph(s, a, w)) continue;
      total++;
      const r = recFor(el);
      if (!r) continue;
      covered++;
      if (r.f) farsh++;
      if (r.u?.length) usul++;
    }
    return { farsh, usul, covered, total };
  }
  function isEndGlyph(s, a, w) {
    const n = window.RAFIQ_MUSHAF?.ayahWords?.(s, a)?.length || 0;
    return n > 0 && w > n;
  }

  /* ── panel ── */
  function ensurePanel() {
    let p = document.getElementById('warshPanel');
    if (p) return p;
    const anchor = document.getElementById('mushafPageActions');
    if (!anchor) return null;
    p = document.createElement('section');
    p.id = 'warshPanel';
    p.className = 'warsh-panel';
    p.hidden = true;
    p.setAttribute('aria-label', 'فروق ورش');
    p.innerHTML = `
      <p class="warsh-notice" id="warshNotice">${esc(NOTICE)}</p>
      <p class="warsh-badge" id="warshBadge" role="note">⚠ ${esc(BADGE)}</p>
      <div class="warsh-controls">
        <div class="warsh-filter" role="group" aria-label="فلتر الفروق">
          <button type="button" class="action" data-warsh-filter="farsh" aria-pressed="false" title="فرش = كلمات معيّنة ورش بيقرأها بشكل مختلف">كلمات معيّنة</button>
          <button type="button" class="action" data-warsh-filter="usul" aria-pressed="false" title="أصول = قواعد عامة بتتكرر في القرآن كله (زي المد والإمالة)">قواعد عامة</button>
          <button type="button" class="action" data-warsh-filter="both" aria-pressed="false">الكل</button>
        </div>
        <button type="button" class="action primary" id="warshFlipBtn">اقلب الصفحة لورش</button>
      </div>
      <p class="warsh-status" id="warshStatus" role="status" aria-live="polite"></p>
      <p class="warsh-legend"><span class="warsh-legend-farsh">أزرق</span> = كلمة معيّنة ورش بيقرأها مختلف · <span class="warsh-legend-usul">أخضر</span> = كلمة نطقها بيختلف بسبب قاعدة عامة في ورش (زي النقل، صلة ميم الجمع، الإبدال، التقليل) · دوس على أي كلمة ملوّنة تشوفها بورش وتسمع الفرق</p>
      <details class="warsh-about"><summary>المصدر وإزاي اتعملت الفروق</summary><div id="warshAbout"></div></details>`;
    anchor.after(p);
    p.querySelectorAll('[data-warsh-filter]').forEach(b => b.addEventListener('click', () => { prefs.filter = b.dataset.warshFilter; savePrefs(); apply(); }));
    p.querySelector('#warshFlipBtn').addEventListener('click', () => setView(view === 'warsh' ? 'hafs' : 'warsh', true));
    return p;
  }

  function renderAbout() {
    const el = document.getElementById('warshAbout');
    if (!el || !data || el.dataset.done) return;
    const m = data.meta;
    el.dataset.done = '1';
    el.innerHTML = `
      <p><b>نص ورش:</b> ${esc(m.warshSource.name)} — ${esc(m.warshSource.description)}. عن ${esc(m.warshSource.via)}، نسخة ${esc(m.warshSource.version)}.</p>
      <p><b>نص حفص للمقارنة:</b> ${esc(m.hafsSource.name)} — ${esc(m.hafsSource.description)}.</p>
      <p><b>الرواية:</b> ${esc(m.riwaya)} · <b>الطريق:</b> ${esc(m.tariq)}</p>
      <p><b>النطاق:</b> ${esc(m.scope)}</p>
      <p><b>الطريقة:</b> ${esc(m.method)}</p>
      <p><b>الخط:</b> خط ورش بتاع مجمع الملك فهد (KFGQPC Warsh Uthmanic Script، نسخة 3.0) من غير أي تعديل.</p>
      <p><b>شرح القواعد:</b> ${esc(NO_EXPLAIN)}. ${esc(EXPLAIN_REF)}</p>
      <p class="warsh-badge-inline">⚠ ${esc(BADGE)}</p>`;
  }

  function renderPanel() {
    const btn = document.getElementById('mushafWarshBtn');
    if (btn) { btn.setAttribute('aria-pressed', String(prefs.on)); btn.classList.toggle('primary', prefs.on); }
    const p = ensurePanel();
    if (!p) return;
    p.hidden = !prefs.on;
    if (!prefs.on) return;
    p.querySelectorAll('[data-warsh-filter]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.warshFilter === prefs.filter)));
    const flip = p.querySelector('#warshFlipBtn');
    const status = p.querySelector('#warshStatus');
    renderAbout();
    if (!data) {
      flip.disabled = true;
      status.textContent = dataError ? 'البيانات مش متاحة دلوقتي (ملف فروق ورش ماتحمّلش — جرّب وإنت متصل بالنت).' : 'بيتحمّل…';
      return;
    }
    const st = pageStats();
    const has = st.covered > 0;
    flip.disabled = !has || st.covered < st.total;
    flip.textContent = view === 'warsh' ? 'ارجع لحفص' : 'اقلب الصفحة لورش';
    flip.setAttribute('aria-pressed', String(view === 'warsh'));
    if (!has) status.textContent = chunkError ? OFFLINE_TXT : 'بيتحمّل…';
    else if (st.covered < st.total) status.textContent = `${chunkError ? OFFLINE_TXT + ' ' : ''}جزء من الصفحة بس فيه بيانات. في الجزء ده: ${st.farsh} كلمة مختلفة · ${st.usul} كلمة فيها قاعدة عامة. القلب لورش متاح للصفحات الكاملة بس.`;
    else status.textContent = `في الصفحة دي: ${st.farsh} كلمة مختلفة · ${st.usul} كلمة فيها قاعدة عامة${view === 'warsh' ? ' · معروض دلوقتي: نص ورش' : ''}.`;
  }

  /* ── decorations ── */
  function clearDecorations() {
    const b = box();
    if (!b) return;
    b.querySelectorAll('.warsh-farsh').forEach(el => el.classList.remove('warsh-farsh'));
    b.querySelectorAll('.warsh-usul-word').forEach(el => el.classList.remove('warsh-usul-word', 'warsh-usul-focus'));
    b.querySelectorAll('.warsh-usul-mark').forEach(el => el.remove()); // (علامة الهامش القديمة — اتشالت، الكلمة نفسها بقت ملوّنة)
    b.querySelectorAll('.has-warsh-usul').forEach(el => el.classList.remove('has-warsh-usul'));
    b.classList.remove('warsh-on');
    closePopover();
  }

  function decorate() {
    const b = box();
    if (!b || !data) return;
    b.classList.add('warsh-on');
    const showFarsh = prefs.filter !== 'usul', showUsul = prefs.filter !== 'farsh';
    for (const el of pageWords()) {
      const r = recFor(el);
      if (!r) continue;
      if (showFarsh && r.f) { el.classList.add('warsh-farsh'); continue; } // الكلمة اللي فيها فرش + قاعدة: لون الفرش، والقاعدة بتظهر في نفس النافذة
      if (showUsul && r.u?.length) el.classList.add('warsh-usul-word'); // أخضر + بتتداس على طول
    }
  }

  /* ── Hafs ↔ Warsh flip (official Warsh text, nothing generated) ── */
  function flipToWarsh(animate) {
    const b = box(), lines = pageLines();
    if (!b || !data || !lines) return false;
    const st = pageStats();
    if (!st.covered || st.covered < st.total) return false;
    const changed = [];
    for (const el of pageWords()) {
      if (el.classList.contains('warsh-word')) continue;
      const [s, a, w] = el.dataset.loc.split(':').map(Number);
      if (isEndGlyph(s, a, w)) { el.classList.add('warsh-hidden-end'); continue; }
      const r = recFor(el);
      if (!r) continue;
      el.dataset.hafsHtml = el.innerHTML;
      el.textContent = r.w;
      el.classList.add('warsh-word');
      if (r.end) {
        const m = document.createElement('span');
        m.className = 'warsh-ayah-end';
        const wa = data.warshAyahs[`${s}:${r.wa}`];
        m.textContent = wa?.marker || '';
        m.setAttribute('aria-label', `نهاية الآية ${r.wa} في عدّ ورش`);
        m.dataset.warshAyah = `${s}:${r.wa}`;
        el.after(m);
      }
      changed.push(el);
    }
    lines.classList.add('is-warsh-view');
    if (animate && !reducedMotion()) runFlipAnimation(changed);
    window.dispatchEvent(new CustomEvent('rafiq-warsh-rendered')); // يعيد ضبط حجم خط الصفحة على السطور الجديدة
    return true;
  }
  function flipToHafs(animate) {
    const b = box(), lines = pageLines();
    if (!b) return;
    const changed = [];
    b.querySelectorAll('.warsh-ayah-end').forEach(el => el.remove());
    b.querySelectorAll('.warsh-hidden-end').forEach(el => el.classList.remove('warsh-hidden-end'));
    b.querySelectorAll('.mushaf-word.warsh-word').forEach(el => {
      el.innerHTML = el.dataset.hafsHtml ?? el.innerHTML;
      delete el.dataset.hafsHtml;
      el.classList.remove('warsh-word');
      changed.push(el);
    });
    lines?.classList.remove('is-warsh-view');
    if (animate && !reducedMotion()) runFlipAnimation(changed);
    window.dispatchEvent(new CustomEvent('rafiq-warsh-rendered'));
  }
  function runFlipAnimation(els) {
    els.forEach((el, i) => {
      el.classList.remove('warsh-flip');
      el.style.animationDelay = `${Math.min(i * 6, 240)}ms`;
      void el.offsetWidth;
      el.classList.add('warsh-flip');
      el.addEventListener('animationend', () => { el.classList.remove('warsh-flip'); el.style.animationDelay = ''; }, { once: true });
    });
  }
  function setView(v, animate) {
    if (!prefs.on || !data) return;
    closePopover();
    if (v === 'warsh') {
      if (!flipToWarsh(animate)) { toast('القلب لورش متاح بس للصفحات اللي بياناتها كاملة'); view = 'hafs'; }
      else view = 'warsh';
    } else { flipToHafs(animate); view = 'hafs'; }
    renderPanel();
  }

  /* ── popover ── */
  function closePopover() { stopListen(); document.getElementById('warshPopover')?.remove(); }
  function showPopover(anchor, html) {
    closePopover();
    const pop = document.createElement('div');
    pop.id = 'warshPopover';
    pop.className = 'warsh-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'فرق ورش');
    pop.innerHTML = `<button type="button" class="warsh-pop-close" aria-label="قفل">✕</button>${html}<p class="warsh-pop-badge">⚠ ${esc(BADGE)}</p>`;
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const w = Math.min(340, window.innerWidth - 16);
    pop.style.width = w + 'px';
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    pop.style.left = left + 'px';
    const below = r.bottom + 8, ph = pop.offsetHeight;
    pop.style.top = (below + ph > window.innerHeight - 8 ? Math.max(8, r.top - ph - 8) : below) + 'px';
    pop.querySelector('.warsh-pop-close').onclick = closePopover;
    pop.addEventListener('click', e => e.stopPropagation());
    wireListen(pop);
  }
  function wordRow(loc) {
    const r = data.words[loc];
    const [s] = loc.split(':');
    return `<div class="warsh-pop-row">
      <div class="warsh-pop-pair"><span class="warsh-pop-lbl">حفص</span><span class="warsh-hafs-text">${esc(r.h || '')}</span></div>
      <div class="warsh-pop-pair"><span class="warsh-pop-lbl">ورش</span>${r.w ? `<span class="warsh-warsh-text">${esc(r.w)}</span>` : '<span class="warsh-pop-meta">(الكلمة دي مش موجودة في نص ورش)</span>'}</div>
      ${r.cont ? '<div class="warsh-pop-meta">(الفرق ده مكتوب على الكلمة اللي قبلها)</div>' : ''}
      <div class="warsh-pop-meta">${r.b ? 'البسملة مش معدودة آية من الفاتحة في عدّ مصحف ورش ده' : `الآية ${esc(r.wa)} في عدّ ورش (سورة ${esc(s)})`}</div>
    </div>`;
  }

  /* ── «اسمع الفرق»: نفس الصوت (عبد الباسط عبد الصمد) — حفص مرتّل ثم ورش. الصوت أونلاين بس (مش متخزّن).
     كلمة بكلمة لحفص من توقيتات الكلمات المنشورة (QUL)، ولورش بالآية كلها إلا لو فيه توقيت متأكدين منه في data/warsh-audio. ── */
  const LISTEN = {
    hafs: { name: 'عبد الباسط عبد الصمد — حفص (مرتّل)', url: (s, a) => `https://everyayah.com/data/Abdul_Basit_Murattal_192kbps/${String(s).padStart(3, '0')}${String(a).padStart(3, '0')}.mp3` },
    warsh: { name: 'عبد الباسط عبد الصمد — ورش', url: (s, wa) => `https://everyayah.com/data/warsh/warsh_Abdul_Basit_128kbps/${String(s).padStart(3, '0')}${String(wa).padStart(3, '0')}.mp3` },
    pad: 150,
  };
  const SEG_URL = './data/warsh-audio/meta.json';
  let segMeta = null, segPromise = null; const segChunks = {};
  function loadSegMeta() {
    if (segMeta) return Promise.resolve(segMeta);
    if (!segPromise) segPromise = fetch(SEG_URL).then(r => r.ok ? r.json() : null).then(m => (segMeta = m)).catch(() => null);
    return segPromise;
  }
  async function wordTiming(side, loc) {
    const m = await loadSegMeta();
    if (!m?.files?.[side]) return null;
    const [s, a] = loc.split(':').map(Number);
    const j = String(juzOf(s, a));
    const f = m.files[side][j];
    if (!f) return null;
    const key = side + j;
    if (!segChunks[key]) segChunks[key] = fetch(`./data/warsh-audio/${f.file}?v=${f.v}`).then(r => r.ok ? r.json() : {}).catch(() => ({}));
    const c = await segChunks[key];
    return c?.[loc] || null; // [start_ms, end_ms]
  }
  const ayahDiffLocs = (s, a) => Object.keys(data?.words || {}).filter(l => l.startsWith(`${s}:${a}:`) && (data.words[l].f || data.words[l].u?.length));
  function ayahHasDiff(s, a) { return !!(prefs.on && data && ayahDiffLocs(s, a).length); }
  let listenAudio = null, stopTimer = null;
  function stopListen() {
    clearTimeout(stopTimer);
    if (listenAudio) { listenAudio.pause(); listenAudio.onended = listenAudio.ontimeupdate = listenAudio.onerror = null; }
    document.querySelectorAll('.warsh-listening').forEach(x => x.classList.remove('warsh-listening'));
    document.querySelectorAll('[data-wl].is-playing').forEach(x => x.classList.remove('is-playing'));
  }
  function listenBlock(loc) {
    const r = data.words[loc];
    const rule = (r.u || []).map(ruleName);
    return `<div class="warsh-listen" data-wl-loc="${esc(loc)}">
      <div class="warsh-listen-row">
        <span class="warsh-listen-title">اسمع الفرق</span>
      </div>
      <div class="warsh-listen-row" data-wl-side="hafs">
        <button type="button" class="action" data-wl="hafs" aria-label="اسمع حفص">▶ حفص</button>
        <span class="warsh-listen-scope" data-wl-scope="hafs" role="group" aria-label="حفص: الكلمة ولا الآية" hidden><button type="button" class="action" data-wl-mode="word" aria-pressed="true">الكلمة بس</button><button type="button" class="action" data-wl-mode="ayah" aria-pressed="false">الآية كلها</button></span>
        <span class="warsh-listen-hint" data-wl-hint="hafs">الآية كاملة</span>
      </div>
      <div class="warsh-listen-row" data-wl-side="warsh">
        <button type="button" class="action" data-wl="warsh" aria-label="اسمع ورش">▶ ورش</button>
        <span class="warsh-listen-scope" data-wl-scope="warsh" role="group" aria-label="ورش: الكلمة ولا الآية" hidden><button type="button" class="action" data-wl-mode="word" aria-pressed="true">الكلمة بس</button><button type="button" class="action" data-wl-mode="ayah" aria-pressed="false">الآية كلها</button></span>
        <span class="warsh-listen-hint" data-wl-hint="warsh">الآية كاملة بس (مفيش توقيت للكلمات في تسجيل ورش)</span>
      </div>
      <p class="warsh-listen-note">في حفص: «<span class="warsh-hafs-text">${esc(r.h || '')}</span>» / في ورش: «${r.w ? `<span class="warsh-warsh-text">${esc(r.w)}</span>` : 'مش موجودة'}»${rule.length ? ` · ${esc(rule.join('، '))}` : ''}</p>
      <p class="warsh-listen-src" data-wl-src>الصوت: عبد الباسط عبد الصمد (حفص مرتّل / ورش) · أونلاين</p>
      <p class="warsh-listen-msg" data-wl-msg role="status" aria-live="polite"></p>
    </div>`;
  }
  async function prepListen(root) {
    for (const blk of root.querySelectorAll('.warsh-listen')) {
      const loc = blk.dataset.wlLoc;
      const [th, tw] = await Promise.all([wordTiming('hafs', loc), wordTiming('warsh', loc)]);
      blk.dataset.th = th ? th.join(',') : ''; blk.dataset.tw = tw ? tw.join(',') : '';
      // اختيار «الكلمة بس / الآية كلها» بيظهر جنب الرواية اللي ليها توقيت كلمات بس (حفص دلوقتي)
      for (const [side, t] of [['hafs', th], ['warsh', tw]]) {
        blk.querySelector(`[data-wl-scope="${side}"]`).hidden = !t;
        blk.querySelector(`[data-wl-hint="${side}"]`).hidden = !!t;
      }
      blk.querySelector('[data-wl-src]').textContent = `الصوت: عبد الباسط عبد الصمد (حفص مرتّل / ورش) · ${th && tw ? 'كلمة بكلمة أو الآية كلها' : th ? 'حفص كلمة بكلمة · ورش بالآية كاملة' : 'بالآية كاملة (مفيش تسجيل للكلمة لوحدها)'} · أونلاين`;
    }
  }
  function playListen(blk, side) {
    stopListen();
    const loc = blk.dataset.wlLoc, r = data.words[loc];
    const [s, a] = loc.split(':').map(Number);
    const msg = blk.querySelector('[data-wl-msg]');
    msg.textContent = '';
    if (navigator.onLine === false) { msg.textContent = 'الصوت محتاج نت — التلاوة دي بتشتغل أونلاين بس.'; return; }
    const ayahN = side === 'hafs' ? a : r.wa;
    if (!ayahN) { msg.textContent = 'مفيش تسجيل للجزء ده.'; return; }
    const scope = blk.querySelector(`[data-wl-scope="${side}"]`);
    const mode = scope && !scope.hidden && scope.querySelector('[data-wl-mode="word"]')?.getAttribute('aria-pressed') === 'true' ? 'word' : 'ayah';
    const t = (side === 'hafs' ? blk.dataset.th : blk.dataset.tw) || '';
    const range = mode === 'word' && t ? t.split(',').map(Number) : null;
    listenAudio = listenAudio || new Audio();
    listenAudio.preload = 'auto';
    listenAudio.src = LISTEN[side].url(s, ayahN);
    const btn = blk.querySelector(`[data-wl="${side}"]`); btn?.classList.add('is-playing');
    box()?.querySelector(`.mushaf-word[data-loc="${loc}"]`)?.classList.add('warsh-listening');
    blk.querySelectorAll(side === 'hafs' ? '.warsh-hafs-text' : '.warsh-warsh-text').forEach(x => x.classList.add('warsh-listening'));
    listenAudio.onerror = () => { stopListen(); msg.textContent = navigator.onLine === false ? 'الصوت محتاج نت — التلاوة دي بتشتغل أونلاين بس.' : 'التسجيل ده مش متاح دلوقتي.'; };
    listenAudio.onended = () => stopListen();
    const start = () => {
      if (range) {
        listenAudio.currentTime = Math.max(0, (range[0] - LISTEN.pad) / 1000);
        const end = (range[1] + LISTEN.pad) / 1000;
        listenAudio.ontimeupdate = () => { if (listenAudio.currentTime >= end) stopListen(); };
      } else { try { listenAudio.currentTime = 0; } catch {} }
      listenAudio.play().catch(() => { stopListen(); msg.textContent = 'مقدرتش أشغّل الصوت — جرّب تاني.'; });
    };
    if (range && listenAudio.readyState < 1) listenAudio.addEventListener('loadedmetadata', start, { once: true }); else start();
  }
  function wireListen(root) {
    root.querySelectorAll('.warsh-listen').forEach(blk => {
      blk.querySelectorAll('[data-wl]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); playListen(blk, b.dataset.wl); }));
      // اختيار «الكلمة بس / الآية كلها» = يختار ويشغّل على طول (عشان الدوسة متبانش إنها مبتعملش حاجة)
      blk.querySelectorAll('[data-wl-mode]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); const sc = b.closest('[data-wl-scope]'); sc.querySelectorAll('[data-wl-mode]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); playListen(blk, sc.dataset.wlScope); }));
    });
    prepListen(root);
  }
  function showAyahDiff(s, a, anchor) {
    const locs = ayahDiffLocs(s, a);
    if (!locs.length) return;
    const rows = locs.map(l => listenBlock(l)).join('');
    showPopover(anchor || box(), `<p class="warsh-pop-title">فروق ورش في الآية ${esc(a)}</p>${rows}<p class="warsh-pop-mech">${esc(MECH)}</p>`);
  }

  function showFarsh(el) {
    const loc = el.dataset.loc, r = data.words[loc];
    const usul = (r.u || []).map(ruleName);
    showPopover(el, `<p class="warsh-pop-title">كلمة ورش بيقرأها مختلف</p>${wordRow(loc)}
      ${usul.length ? `<p class="warsh-pop-meta">وكمان فيها قاعدة عامة: ${esc(usul.join('، '))}</p>` : ''}
      ${listenBlock(loc)}
      <p class="warsh-pop-mech">${esc(MECH)}</p>`);
  }
  function showUsul(el) {
    const loc = el.dataset.loc, r = data.words[loc];
    const b = box();
    b?.querySelectorAll('.warsh-usul-focus').forEach(x => x.classList.remove('warsh-usul-focus'));
    el.classList.add('warsh-usul-focus');
    const rules = [...new Set(r.u || [])];
    showPopover(el, `<p class="warsh-pop-title">كلمة نطقها بيختلف في ورش (قاعدة عامة)</p>${wordRow(loc)}
      <p class="warsh-pop-rule">القاعدة: ${esc(rules.map(ruleName).join('، '))}</p>
      ${listenBlock(loc)}
      <div class="warsh-pop-explain">${rules.map(id => `<p><b>${esc(ruleName(id))}:</b> ${esc(NO_EXPLAIN)}</p>`).join('')}<p class="warsh-pop-meta">${esc(EXPLAIN_REF)}</p></div>
      <p class="warsh-pop-mech">${esc(MECH)}</p>`);
  }

  function onPageClick(e) {
    if (!prefs.on || !data) return;
    const w = e.target.closest?.('.mushaf-word.warsh-farsh');
    if (w) { e.preventDefault(); e.stopPropagation(); showFarsh(w); return; }
    const u = e.target.closest?.('.mushaf-word.warsh-usul-word');
    if (u) { e.preventDefault(); e.stopPropagation(); showUsul(u); }
  }

  /* ── main ── */
  async function apply() {
    clearDecorations();
    // a re-render of the page brings back Hafs text; the chosen view is re-applied below (no animation)
    if (prefs.on && !data) { renderPanel(); await loadData(); }
    if (prefs.on && data) { await ensurePageData(); prefetchAll(); clearDecorations(); }
    if (!prefs.on) { if (view === 'warsh') flipToHafs(false); view = 'hafs'; renderPanel(); return; }
    decorate();
    if (view === 'warsh' && !pageLines()?.classList.contains('is-warsh-view')) { if (!flipToWarsh(false)) view = 'hafs'; }
    renderPanel();
  }
  function toggle(on) {
    prefs.on = on == null ? !prefs.on : Boolean(on);
    savePrefs();
    if (!prefs.on && view === 'warsh') { flipToHafs(false); view = 'hafs'; }
    apply();
  }

  function init() {
    document.getElementById('mushafWarshBtn')?.addEventListener('click', () => toggle());
    ensurePanel();
    const b = box();
    b?.addEventListener('click', onPageClick, true);
    b?.addEventListener('touchend', e => { if (e.target.closest?.('.mushaf-word.warsh-usul-word,.mushaf-word.warsh-farsh') && prefs.on) e.stopPropagation(); }, true);
    window.addEventListener('rafiq-mushaf-page-rendered', () => apply());
    window.addEventListener('rafiq-view-change', closePopover);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closePopover(); });
    document.addEventListener('click', e => { if (!e.target.closest?.('#warshPopover,.warsh-usul-word,.warsh-farsh')) closePopover(); });
    if (prefs.on) apply(); else renderPanel();
  }

  window.RAFIQ_WARSH = {
    toggle, setView,
    isOn: () => prefs.on,
    view: () => view,
    filter: () => prefs.filter,
    setFilter: f => { if (['farsh', 'usul', 'both'].includes(f)) { prefs.filter = f; savePrefs(); apply(); } },
    loadData, ayahHasDiff, showAyahDiff, stopListen, wordData: l => data?.words?.[l] || null, _listen: LISTEN, _wordTiming: wordTiming,
    pageStats: () => (data ? pageStats() : null),
    _apply: apply,
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
