/* Phase 11 — «من حفص إلى ورش»: فروق ورش على صفحة المصحف المدني نفسها.
   • حفص هو الأساس. الميزة اختيارية ومقفولة افتراضيًا (زرار «فروق ورش» في أزرار الصفحة).
   • البيانات: data/warsh-diff-v1.json (بتتبني بـ tools/build-warsh-data.mjs من نص ورش الرسمي ونص حفص الرسمي —
     مصحفين مجمع الملك فهد عن «الموسوعة القرآنية» Quranpedia). الربط بموضع الكلمة (s:a:w في حفص)، مش برقم الآية.
   • كل فرق هنا نتيجة مقارنة نصوص آلية ولسه محتاج مراجعة شيخ مُجاز في ورش، والشارة دي ثابتة.
   • شرح القواعد: مفيش نص منقول مرخّص لسه → بيظهر اسم القاعدة + المرجع + «الشرح مش متاح لسه». ممنوع نألّف شرح.
   • التخزين: localStorage['rafiq-warsh-v1'] = {on, filter} (بيدخل في النسخة الاحتياطية تلقائيًا، كل مفاتيح rafiq-).
     الملف والخط (assets/fonts/UthmanicWarsh-v3.0.woff2) في CORE بتاع sw.js، فالميزة شغالة من غير نت. */
(function () {
  'use strict';
  const KEY = 'rafiq-warsh-v1';
  const DATA_URL = './data/warsh-diff-v1.json';
  const NOTICE = 'دي أداة توضيح، والقراءة بورش بتتاخد بالتلقي من شيخ';
  const BADGE = 'لسه محتاج مراجعة شيخ مُجاز في ورش';
  const NO_EXPLAIN = 'الشرح مش متاح لسه';
  const EXPLAIN_REF = 'مرجع الشرح: «البدور الزاهرة» (عبد الفتاح القاضي)، و«غيث النفع» (الصفاقسي) للتأكيد — نقل نصهم بالحرف محتاج إذن الناشر، فلسه مش موجود.';
  const MECH = 'نتيجة مقارنة آلية بين نص ورش ونص حفص الرسميين (حسب موضع الكلمة) — لسه ماراجعهاش شيخ.';
  const SCOPE_TXT = 'جزء عمّ (صفحة 582–604) وأول ربع البقرة (2:1–2:25)';
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = m => window.rafiqToast?.(m);

  const prefs = (() => { try { const p = JSON.parse(localStorage.getItem(KEY) || '{}'); return { on: p.on === true, filter: ['farsh', 'usul', 'both'].includes(p.filter) ? p.filter : 'both' }; } catch { return { on: false, filter: 'both' }; } })();
  const savePrefs = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch {} };
  let view = 'hafs'; // 'hafs' | 'warsh' — not persisted: every app start shows Hafs
  let data = null, dataPromise = null, dataError = false;

  function loadData() {
    if (data) return Promise.resolve(data);
    if (dataPromise) return dataPromise;
    dataPromise = fetch(DATA_URL, { cache: 'force-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(d => { data = d; dataError = false; return d; })
      .catch(() => { dataError = true; dataPromise = null; return null; });
    return dataPromise;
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
      <p class="warsh-legend"><span class="warsh-legend-farsh">كلمة ملوّنة</span> = كلمة معيّنة ورش بيقرأها مختلف (دوس عليها تشوف قراءة ورش) · <span class="warsh-legend-usul">●</span> في الهامش = قاعدة عامة في السطر ده (زي المد أو الإمالة)</p>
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
      status.textContent = dataError ? 'البيانات مش متاحة لسه (ملف فروق ورش ماتحمّلش).' : 'بيتحمّل…';
      return;
    }
    const st = pageStats();
    const has = st.covered > 0;
    flip.disabled = !has || st.covered < st.total;
    flip.textContent = view === 'warsh' ? 'ارجع لحفص' : 'اقلب الصفحة لورش';
    flip.setAttribute('aria-pressed', String(view === 'warsh'));
    if (!has) status.textContent = `البيانات مش متاحة لسه للصفحة دي. المتاح دلوقتي: ${SCOPE_TXT}.`;
    else if (st.covered < st.total) status.textContent = `جزء من الصفحة بس فيه بيانات (المتاح: ${SCOPE_TXT}). في الجزء ده: ${st.farsh} كلمة مختلفة · ${st.usul} كلمة فيها قاعدة عامة. القلب لورش متاح للصفحات الكاملة بس.`;
    else status.textContent = `في الصفحة دي: ${st.farsh} كلمة مختلفة · ${st.usul} كلمة فيها قاعدة عامة${view === 'warsh' ? ' · معروض دلوقتي: نص ورش' : ''}.`;
  }

  /* ── decorations ── */
  function clearDecorations() {
    const b = box();
    if (!b) return;
    b.querySelectorAll('.warsh-farsh').forEach(el => el.classList.remove('warsh-farsh'));
    b.querySelectorAll('.warsh-usul-word').forEach(el => el.classList.remove('warsh-usul-word', 'warsh-usul-focus'));
    b.querySelectorAll('.warsh-usul-mark').forEach(el => el.remove());
    b.querySelectorAll('.has-warsh-usul').forEach(el => el.classList.remove('has-warsh-usul'));
    b.classList.remove('warsh-on');
    closePopover();
  }

  function decorate() {
    const b = box();
    if (!b || !data) return;
    b.classList.add('warsh-on');
    const showFarsh = prefs.filter !== 'usul', showUsul = prefs.filter !== 'farsh';
    const lines = new Map();
    for (const el of pageWords()) {
      const r = recFor(el);
      if (!r) continue;
      if (showFarsh && r.f) el.classList.add('warsh-farsh');
      if (showUsul && r.u?.length) {
        el.classList.add('warsh-usul-word');
        const line = el.closest('.mushaf-line');
        if (line) { if (!lines.has(line)) lines.set(line, []); lines.get(line).push(el.dataset.loc); }
      }
    }
    for (const [line, locs] of lines) {
      line.classList.add('has-warsh-usul');
      const mk = document.createElement('button');
      mk.type = 'button';
      mk.className = 'warsh-usul-mark';
      mk.dataset.locs = locs.join(',');
      const names = [...new Set(locs.flatMap(l => data.words[l].u))].map(ruleName);
      mk.setAttribute('aria-label', `قواعد ورش العامة في السطر ده: ${names.join('، ')}`);
      mk.textContent = String(locs.length);
      line.appendChild(mk);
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
  function closePopover() { document.getElementById('warshPopover')?.remove(); }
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
  }
  function wordRow(loc) {
    const r = data.words[loc];
    const [s] = loc.split(':');
    return `<div class="warsh-pop-row">
      <div class="warsh-pop-pair"><span class="warsh-pop-lbl">حفص</span><span class="warsh-hafs-text">${esc(r.h || '')}</span></div>
      <div class="warsh-pop-pair"><span class="warsh-pop-lbl">ورش</span><span class="warsh-warsh-text">${esc(r.w)}</span></div>
      <div class="warsh-pop-meta">الآية ${esc(r.wa)} في عدّ ورش (سورة ${esc(s)})</div>
    </div>`;
  }
  function showFarsh(el) {
    const loc = el.dataset.loc, r = data.words[loc];
    const usul = (r.u || []).map(ruleName);
    showPopover(el, `<p class="warsh-pop-title">كلمة ورش بيقرأها مختلف</p>${wordRow(loc)}
      ${usul.length ? `<p class="warsh-pop-meta">وكمان فيها قاعدة عامة: ${esc(usul.join('، '))}</p>` : ''}
      <p class="warsh-pop-mech">${esc(MECH)}</p>`);
  }
  function showUsul(mark) {
    const locs = mark.dataset.locs.split(',').filter(l => data.words[l]);
    const b = box();
    b?.querySelectorAll('.warsh-usul-focus').forEach(x => x.classList.remove('warsh-usul-focus'));
    locs.forEach(l => b?.querySelector(`.mushaf-word[data-loc="${l}"]`)?.classList.add('warsh-usul-focus'));
    const rules = [...new Set(locs.flatMap(l => data.words[l].u))];
    const rows = locs.map(l => `${wordRow(l)}<p class="warsh-pop-rule">${esc(data.words[l].u.map(ruleName).join('، '))}</p>`).join('');
    showPopover(mark, `<p class="warsh-pop-title">قواعد ورش العامة في السطر ده</p>${rows}
      <div class="warsh-pop-explain">${rules.map(id => `<p><b>${esc(ruleName(id))}:</b> ${esc(NO_EXPLAIN)}</p>`).join('')}<p class="warsh-pop-meta">${esc(EXPLAIN_REF)}</p></div>
      <p class="warsh-pop-mech">${esc(MECH)}</p>`);
  }

  function onPageClick(e) {
    if (!prefs.on || !data) return;
    const mark = e.target.closest?.('.warsh-usul-mark');
    if (mark) { e.preventDefault(); e.stopPropagation(); showUsul(mark); return; }
    const w = e.target.closest?.('.mushaf-word.warsh-farsh');
    if (w) { e.preventDefault(); e.stopPropagation(); showFarsh(w); }
  }

  /* ── main ── */
  async function apply() {
    clearDecorations();
    // a re-render of the page brings back Hafs text; the chosen view is re-applied below (no animation)
    if (prefs.on && !data) { renderPanel(); await loadData(); }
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
    b?.addEventListener('touchend', e => { if (e.target.closest?.('.warsh-usul-mark,.mushaf-word.warsh-farsh') && prefs.on) e.stopPropagation(); }, true);
    window.addEventListener('rafiq-mushaf-page-rendered', () => apply());
    window.addEventListener('rafiq-view-change', closePopover);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closePopover(); });
    document.addEventListener('click', e => { if (!e.target.closest?.('#warshPopover,.warsh-usul-mark,.warsh-farsh')) closePopover(); });
    if (prefs.on) apply(); else renderPanel();
  }

  window.RAFIQ_WARSH = {
    toggle, setView,
    isOn: () => prefs.on,
    view: () => view,
    filter: () => prefs.filter,
    setFilter: f => { if (['farsh', 'usul', 'both'].includes(f)) { prefs.filter = f; savePrefs(); apply(); } },
    loadData,
    pageStats: () => (data ? pageStats() : null),
    _apply: apply,
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
