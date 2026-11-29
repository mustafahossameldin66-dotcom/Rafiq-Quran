/* Phase 13أ — «رفيقك»: كارت ملخص أسبوعي يتبعت لحد تعرفه (من غير سيرفر، من غير شات، من غير غرباء ولا ترتيب).
   • البيانات: RAFIQ_MEM.getWeeklySummary() — آخر 7 أيام من بيانات الحفظ والمراجعة الموجودة على الجهاز بس.
   • المستخدم بيتحكم في كل سطر: يشغّله/يقفله ويعدّل نصه قبل ما يبعت. تفاصيل الأيام مقفولة افتراضيًا في كل فتحة.
   • الكارت بيترسم محليًا على canvas من «نموذج نصي» (model.items) — نفس النصوص اللي بتترسم بالظبط، فالاختبارات تقدر تتأكد منها.
   • المشاركة: Web Share API بملف الصورة (navigator.canShare({files})) — ولو مش مدعوم الصورة بتتحمّل PNG.
     مفيش أي حاجة بتخرج من الجهاز غير لما المستخدم يدوس «شارك».
   • التخزين: localStorage['rafiq-companion-v1'] = {name, show, questionPick} (بيدخل في النسخة الاحتياطية تلقائيًا، كل مفاتيح rafiq-).
   • 13ب (دعوة الرفيق برابط + رد جاهز) محتاجة سيرفر (المرحلة 15) — مش معمولة هنا. */
(function () {
  'use strict';
  const KEY = 'rafiq-companion-v1';
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('ar-EG', { numberingSystem: 'latn', maximumFractionDigits: 1 });
  const num = n => nf.format(n);
  const toast = m => window.rafiqToast?.(m);
  // كلمات لوم ممنوعة في أي نص بيطلعه التطبيق للكارت (الاختبار بيتأكد منها)
  const BLAME_WORDS = ['فاتك', 'فاتت', 'فايت', 'متأخر', 'اتأخرت', 'تأخرت', 'مقصر', 'مقصّر', 'قصّرت', 'قصرت', 'فشلت', 'ضيعت', 'ضيّعت', 'للأسف', 'غبت', 'كسلت'];
  const LINE_IDS = ['brand', 'title', 'to', 'range', 'days', 'memorized', 'reviewed', 'dayDetails', 'question'];
  const DEFAULT_SHOW = { brand: true, title: true, to: true, range: true, days: true, memorized: true, reviewed: true, question: true };

  function readPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(KEY) || '{}');
      const show = { ...DEFAULT_SHOW };
      if (p.show && typeof p.show === 'object') for (const k of Object.keys(DEFAULT_SHOW)) if (typeof p.show[k] === 'boolean') show[k] = p.show[k];
      return { name: typeof p.name === 'string' ? p.name.slice(0, 40) : '', show, questionPick: typeof p.questionPick === 'string' ? p.questionPick.slice(0, 160) : '' };
    } catch { return { name: '', show: { ...DEFAULT_SHOW }, questionPick: '' }; }
  }
  let prefs = readPrefs();
  const savePrefs = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch {} };
  window.addEventListener('storage', e => { if (e.key === KEY) prefs = readPrefs(); });

  /* ── نصوص عربي بأرقام غربية ── */
  function daysText(n) {
    if (n === 1) return 'يوم واحد';
    if (n === 2) return 'يومين';
    if (n >= 3 && n <= 10) return `${num(n)} أيام`;
    return `${num(n)} يوم`;
  }
  function pagesText(n) {
    if (n === 0.5) return 'نص صفحة';
    if (n === 1) return 'صفحة واحدة';
    if (n === 2) return 'صفحتين';
    if (Number.isInteger(n) && n >= 3 && n <= 10) return `${num(n)} صفحات`;
    return `${num(n)} صفحة`;
  }

  /* ── الحالة الحالية للمحرر ── */
  let summary = null;
  let show = { ...DEFAULT_SHOW, dayDetails: false };
  let edits = {};        // نص معدّل يدويًا لكل سطر (بيتلغي مع كل فتحة)
  let questionText = '';
  let blob = null, blobToken = 0, renderTimer = 0;
  let lastDrawn = [];
  let lastShare = null;

  function defaults() {
    const s = summary;
    return {
      brand: 'رفيق القرآن',
      title: 'ملخصي الأسبوعي',
      to: prefs.name ? `لـ ${prefs.name}` : '',
      range: s ? s.rangeText : '',
      days: s ? `أيام الخطة: ${s.daysActive ? daysText(s.daysActive) : num(0)} من ${num(s.days)}` : '',
      memorized: s ? `حفظ جديد: ${s.pagesMemorized ? pagesText(s.pagesMemorized) : `${num(0)} صفحة`}` : '',
      reviewed: s ? `مراجعة وتثبيت: ${s.pagesReviewed ? pagesText(s.pagesReviewed) : `${num(0)} صفحة`}` : '',
      dayDetails: s ? s.perDay.map(d => `${d.weekday} ${d.active ? '✓' : '·'}`).join('  ') : '',
      question: questionText
    };
  }
  function lineText(id) { return Object.prototype.hasOwnProperty.call(edits, id) ? edits[id] : defaults()[id]; }

  /* النموذج النصي للكارت: هو اللي بيترسم بالظبط (ومنه بنقرا في الاختبارات) */
  function buildModel() {
    const items = [];
    for (const id of LINE_IDS) {
      if (!show[id]) continue;
      const text = String(lineText(id) || '').trim();
      if (!text) continue;
      items.push({ id, text });
    }
    return {
      items,
      perDay: show.dayDetails && summary ? summary.perDay.map(d => ({ weekday: d.weekday, active: d.active })) : null
    };
  }

  /* ── الرسم على canvas بنفس هوية التطبيق (المحراب + ألوان التطبيق) ── */
  function cssVar(name, fb) {
    try { const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); return v || fb; } catch { return fb; }
  }
  function wrap(ctx, text, maxW) {
    const words = String(text).split(/\s+/); const lines = []; let cur = '';
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    return lines;
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function drawMihrab(ctx, W, H, gold, jade) {
    // قوس المحراب: قوس مدبّب بيحضن محتوى الكارت + قنديل صغير في القمة
    const L = 96, R = W - 96, base = H - 70, spring = 430, apex = 92;
    const arch = (inset) => {
      const l = L + inset, r = R - inset, sp = spring + inset * 0.4, ap = apex + inset * 1.3, cx = W / 2;
      ctx.beginPath();
      ctx.moveTo(l, base - inset * 0.2);
      ctx.lineTo(l, sp);
      ctx.bezierCurveTo(l, sp - 190, cx - 150, ap + 70, cx, ap);
      ctx.bezierCurveTo(cx + 150, ap + 70, r, sp - 190, r, sp);
      ctx.lineTo(r, base - inset * 0.2);
    };
    const g = ctx.createLinearGradient(0, apex, 0, base);
    g.addColorStop(0, 'rgba(244,220,134,.10)'); g.addColorStop(1, 'rgba(104,208,154,.03)');
    arch(0); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = gold; ctx.globalAlpha = 0.75; arch(0); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = jade; ctx.globalAlpha = 0.35; arch(16); ctx.stroke();
    ctx.globalAlpha = 1;
    // القنديل
    const cx = W / 2, ly = apex + 46;
    ctx.strokeStyle = gold; ctx.globalAlpha = 0.6; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(cx, apex + 6); ctx.lineTo(cx, ly - 12); ctx.stroke(); ctx.globalAlpha = 1;
    const glow = ctx.createRadialGradient(cx, ly, 0, cx, ly, 60);
    glow.addColorStop(0, 'rgba(255,245,192,.55)'); glow.addColorStop(1, 'rgba(255,245,192,0)');
    ctx.fillStyle = glow; ctx.fillRect(cx - 60, ly - 60, 120, 120);
    ctx.fillStyle = gold; ctx.beginPath(); ctx.arc(cx, ly, 9, 0, Math.PI * 2); ctx.fill();
  }

  async function drawCard(canvas, model) {
    const W = 1080, H = 1350;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const drawn = [];
    const gold = cssVar('--mihrab-gold', '#d4af37'), goldHi = cssVar('--goldHi', '#f4dc86'), jade = cssVar('--mihrab-jade', '#75cf9c');
    const ink = cssVar('--ink', '#020b08'), bg2 = cssVar('--bg2', '#06261d'), muted = cssVar('--muted', '#93aaa0');
    try { await Promise.race([Promise.all(['700 60px Amiri', '600 40px Tajawal'].map(f => document.fonts?.load?.(f))), new Promise(r => setTimeout(r, 600))]); } catch {}
    const bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, ink); bg.addColorStop(0.5, bg2); bg.addColorStop(1, ink);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const g1 = ctx.createRadialGradient(W * 0.78, H * 0.1, 0, W * 0.78, H * 0.1, W * 0.55); g1.addColorStop(0, 'rgba(244,220,134,.14)'); g1.addColorStop(1, 'rgba(244,220,134,0)');
    ctx.fillStyle = g1; ctx.fillRect(0, 0, W, H);
    const g2 = ctx.createRadialGradient(W * 0.2, H * 0.9, 0, W * 0.2, H * 0.9, W * 0.5); g2.addColorStop(0, 'rgba(104,208,154,.12)'); g2.addColorStop(1, 'rgba(104,208,154,0)');
    ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(244,220,134,.30)'; ctx.lineWidth = 3; ctx.strokeRect(30, 30, W - 60, H - 60);
    drawMihrab(ctx, W, H, gold, jade);

    ctx.direction = 'rtl'; ctx.textBaseline = 'alphabetic';
    const endDry = layout(ctx, model, 236, true, [], { gold, goldHi, jade, ink, muted, W });
    const slack = Math.max(0, (H - 130) - endDry);
    layout(ctx, model, 236 + Math.min(150, slack / 2), false, drawn, { gold, goldHi, jade, ink, muted, W });
    lastDrawn = drawn;
    return new Promise(res => canvas.toBlob(res, 'image/png'));
  }

  // بيرسم محتوى الكارت من النموذج. dry = قياس بس (من غير رسم) عشان نوسّط المحتوى جوه المحراب.
  function layout(ctx, model, y, dry, drawn, { gold, goldHi, jade, ink, muted, W }) {
    const say = (t, x, yy) => { if (!dry) { ctx.fillText(t, x, yy); drawn.push(t); } };
    const fill = () => { if (!dry) ctx.fill(); };
    const stroke = () => { if (!dry) ctx.stroke(); };
    const get = id => model.items.find(i => i.id === id);
    const cx = W / 2, innerR = W - 150, innerW = W - 300;
    ctx.textAlign = 'center';
    const brand = get('brand');
    if (brand) { ctx.fillStyle = muted; ctx.font = '600 28px Tajawal, sans-serif'; say(brand.text, cx, y); y += 64; } else y += 30;
    const title = get('title');
    if (title) { ctx.fillStyle = goldHi; ctx.font = '700 62px Amiri, serif'; for (const l of wrap(ctx, title.text, innerW)) { say(l, cx, y); y += 74; } }
    const to = get('to');
    if (to) { ctx.fillStyle = jade; ctx.font = '600 34px Tajawal, sans-serif'; for (const l of wrap(ctx, to.text, innerW)) { say(l, cx, y); y += 46; } }
    const range = get('range');
    if (range) { ctx.fillStyle = muted; ctx.font = '500 28px Tajawal, sans-serif'; for (const l of wrap(ctx, range.text, innerW)) { say(l, cx, y); y += 40; } }
    y += 30;

    // الأرقام
    ctx.textAlign = 'right';
    for (const id of ['days', 'memorized', 'reviewed']) {
      const it = get(id); if (!it) continue;
      ctx.font = '700 38px Tajawal, sans-serif';
      const lines = wrap(ctx, it.text, innerW - 60);
      const h = 34 + lines.length * 50;
      roundRect(ctx, 150, y, innerW, h, 26);
      ctx.fillStyle = 'rgba(7,31,23,.78)'; fill();
      ctx.strokeStyle = 'rgba(233,205,112,.22)'; ctx.lineWidth = 2; stroke();
      ctx.fillStyle = jade; ctx.beginPath(); ctx.arc(innerR - 26, y + h / 2, 7, 0, Math.PI * 2); fill();
      ctx.fillStyle = '#f1f5ef';
      lines.forEach((l, i) => say(l, innerR - 50, y + 58 + i * 50));
      y += h + 22;
    }

    // تفاصيل الأيام (اختياري — مقفول افتراضيًا)
    const dd = get('dayDetails');
    if (dd && model.perDay) {
      const n = model.perDay.length, step = innerW / n;
      ctx.textAlign = 'center';
      model.perDay.forEach((d, i) => {
        const x = innerR - step / 2 - i * step, cy = y + 34;
        ctx.beginPath(); ctx.arc(x, cy, 22, 0, Math.PI * 2);
        if (d.active) { ctx.fillStyle = jade; fill(); } else { ctx.strokeStyle = 'rgba(244,220,134,.35)'; ctx.lineWidth = 2; stroke(); }
        ctx.fillStyle = d.active ? ink : muted; ctx.font = '700 24px Tajawal, sans-serif';
        if (d.active) say('✓', x, cy + 9);
        ctx.fillStyle = muted; ctx.font = '500 22px Tajawal, sans-serif'; say(d.weekday, x, cy + 58);
      });
      if (!dry) drawn.push(dd.text); // النص المكافئ للصف (نفس اللي في المعاينة)
      y += 110;
    }

    // سؤال الرفيق
    const q = get('question');
    if (q) {
      y += 10;
      ctx.font = '700 40px Amiri, serif';
      const lines = wrap(ctx, q.text, innerW - 70);
      const h = 44 + lines.length * 56;
      roundRect(ctx, 150, y, innerW, h, 28);
      ctx.fillStyle = 'rgba(212,175,55,.10)'; fill();
      ctx.strokeStyle = gold; ctx.lineWidth = 2.5; stroke();
      ctx.fillStyle = goldHi; ctx.textAlign = 'center';
      lines.forEach((l, i) => say(l, cx, y + 64 + i * 56));
      y += h;
    }
    return y;
  }

  /* ── المحرر ── */
  function ensureSheet() {
    let el = document.getElementById('companionSheet');
    if (el) return el;
    el = document.createElement('section');
    el.id = 'companionSheet';
    el.className = 'companion-sheet';
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'companionSheetTitle');
    el.innerHTML = `<div class="companion-sheet-card">
      <header class="companion-head"><h3 id="companionSheetTitle">ملخص أسبوعي لرفيقك</h3><button type="button" class="icon-btn" id="companionClose" aria-label="اقفل">✕</button></header>
      <div class="companion-body" id="companionBody"></div>
      <footer class="companion-foot">
        <p class="companion-privacy">الكارت بيترسم على جهازك، ومفيش حاجة بتتبعت غير لما تدوس «شارك» وتختار إنت هتبعته لمين.</p>
        <div class="companion-actions"><button type="button" class="btn primary" id="companionShareBtn">شارك الكارت</button><button type="button" class="btn" id="companionDownloadBtn">نزّله صورة</button></div>
      </footer></div>`;
    document.body.appendChild(el);
    el.querySelector('#companionClose').addEventListener('click', close);
    el.querySelector('#companionShareBtn').addEventListener('click', () => share());
    el.querySelector('#companionDownloadBtn').addEventListener('click', () => download());
    el.addEventListener('click', e => { if (e.target === el) close(); });
    el.addEventListener('input', onInput);
    el.addEventListener('change', onInput);
    el.addEventListener('click', onClick);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !el.hidden) close(); });
    return el;
  }

  const LABELS = {
    brand: 'اسم التطبيق', title: 'العنوان', to: 'اسم رفيقك', range: 'التاريخ',
    days: 'أيام الخطة (العدد بس)', memorized: 'الحفظ الجديد', reviewed: 'المراجعة والتثبيت',
    dayDetails: 'تفاصيل الأيام (يوم بيوم)', question: 'سؤال لرفيقك'
  };

  function renderEditor() {
    const body = $('#companionBody'); if (!body) return;
    const d = defaults();
    const sug = (summary?.suggestions || []);
    const row = (id, extra = '') => `<div class="companion-line${show[id] ? '' : ' is-off'}" data-line="${id}">
        <div class="companion-toggle"><span>${esc(LABELS[id])}</span><label class="toggle"><input type="checkbox" data-show="${id}" ${show[id] ? 'checked' : ''}/><span></span><span class="sr-only">${esc(LABELS[id])}</span></label></div>
        ${extra}</div>`;
    const textIn = id => `<input type="text" class="companion-text" data-edit="${id}" maxlength="120" value="${esc(lineText(id))}" ${show[id] ? '' : 'disabled'} aria-label="${esc(LABELS[id])}"/>${Object.prototype.hasOwnProperty.call(edits, id) && edits[id] !== d[id] ? `<button type="button" class="companion-reset" data-reset="${id}">رجّع النص الأصلي</button>` : ''}`;
    body.innerHTML = `
      <p class="companion-intro">اختار إنت كل سطر هيظهر في الكارت، وعدّل أي كلمة. الكارت لحد تعرفه بس — من غير شات ولا مقارنات.</p>
      <div class="companion-name"><label for="companionName">رفيقك مين؟ (اختياري — بيتحفظ على جهازك بس)</label><input id="companionName" type="text" maxlength="40" value="${esc(prefs.name)}" placeholder="مثلًا: أخويا عبدالله"/></div>
      <div class="companion-preview-wrap"><canvas id="companionCanvas" class="companion-canvas" aria-label="معاينة الكارت"></canvas></div>
      <div class="companion-lines">
        ${row('brand', textIn('brand'))}
        ${row('title', textIn('title'))}
        ${row('to', prefs.name ? textIn('to') : '<small class="muted">اكتب اسم رفيقك فوق عشان يظهر السطر ده.</small>')}
        ${row('range', textIn('range'))}
        ${row('days', textIn('days'))}
        ${row('memorized', textIn('memorized'))}
        ${row('reviewed', textIn('reviewed'))}
        ${row('dayDetails', `<small class="muted">مقفولة افتراضيًا. لو فتحتها الكارت هيبيّن كل يوم من الـ ${num(summary?.days || 7)} أيام.</small><div class="companion-daydots" id="companionDayDots">${(summary?.perDay || []).map(x => `<span class="${x.active ? 'on' : ''}">${esc(x.weekday)}</span>`).join('')}</div>`)}
        ${row('question', `<small class="muted">اقتراحات من حفظك ومراجعتك — أو اكتب سؤالك تحت:</small><select id="companionQuestionPick" class="companion-select" ${show.question ? '' : 'disabled'} aria-label="اقتراحات للسؤال">${sug.map(s => `<option value="${esc(s.text)}" ${s.text === questionText ? 'selected' : ''}>${esc(s.text)}</option>`).join('')}<option value="__custom" ${sug.some(s => s.text === questionText) ? '' : 'selected'}>سؤال من عندي…</option></select>
          <input type="text" class="companion-text" id="companionQuestion" data-edit="question" maxlength="120" value="${esc(questionText)}" ${show.question ? '' : 'disabled'} aria-label="السؤال"/>`)}
      </div>`;
    schedule(0);
  }

  function onInput(e) {
    const t = e.target;
    if (e.type === 'input' && (t.type === 'checkbox' || t.tagName === 'SELECT')) return;
    if (t.id === 'companionName') {
      prefs.name = t.value.slice(0, 40); savePrefs();
      delete edits.to;
      if (e.type === 'change') renderEditor(); else schedule();
      return;
    }
    if (t.dataset.show) {
      show[t.dataset.show] = t.checked;
      if (t.dataset.show !== 'dayDetails') { prefs.show[t.dataset.show] = t.checked; savePrefs(); }
      renderEditor();
      return;
    }
    if (t.id === 'companionQuestionPick') {
      if (t.value !== '__custom') { questionText = t.value; prefs.questionPick = t.value; savePrefs(); const qi = $('#companionQuestion'); if (qi) qi.value = t.value; }
      else { const qi = $('#companionQuestion'); qi?.focus(); }
      schedule();
      return;
    }
    if (t.id === 'companionQuestion') { questionText = t.value.slice(0, 120); schedule(); return; }
    if (t.dataset.edit) { edits[t.dataset.edit] = t.value.slice(0, 120); schedule(); }
  }
  function onClick(e) {
    const r = e.target.closest?.('[data-reset]');
    if (r) { delete edits[r.dataset.reset]; renderEditor(); }
  }

  /* المعاينة = نفس الصورة اللي هتتبعت (بتترسم من جديد مع كل تعديل) */
  function schedule(delay = 180) {
    clearTimeout(renderTimer);
    blob = null;
    const token = ++blobToken;
    renderTimer = setTimeout(async () => {
      const c = $('#companionCanvas'); if (!c) return;
      const b = await drawCard(c, buildModel());
      if (token === blobToken) blob = b;
    }, delay);
  }
  async function ensureBlob() {
    if (blob) return blob;
    clearTimeout(renderTimer);
    const c = $('#companionCanvas') || document.createElement('canvas');
    const token = ++blobToken;
    const b = await drawCard(c, buildModel());
    if (token === blobToken) blob = b;
    return b;
  }
  function fileName() { return `rafiq-weekly-${String(summary?.endKey || '').replace(/^rafiq-/, '') || 'card'}.png`; }

  async function share() {
    const b = await ensureBlob();
    if (!b) { toast('معرفناش نعمل الصورة، جرّب تاني'); return null; }
    const file = new File([b], fileName(), { type: 'image/png' });
    let can = false;
    try { can = !!(navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share); } catch { can = false; }
    if (can) {
      try { await navigator.share({ files: [file] }); lastShare = 'share'; return 'share'; }
      catch (err) {
        if (err && err.name === 'AbortError') { lastShare = 'cancelled'; return 'cancelled'; }
      }
    }
    return download(b);
  }
  async function download(b) {
    b = b || await ensureBlob();
    if (!b) return null;
    const url = URL.createObjectURL(b);
    const a = document.createElement('a'); a.href = url; a.download = fileName(); document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    lastShare = 'download';
    toast('الصورة اتنزّلت على جهازك — ابعتها لرفيقك من المعرض');
    return 'download';
  }

  function open() {
    if (!window.RAFIQ_MEM?.getWeeklySummary) { toast('لسه بيحمّل… جرّب كمان ثانية'); return; }
    summary = window.RAFIQ_MEM.getWeeklySummary(7);
    show = { ...prefs.show, dayDetails: false };
    edits = {};
    const sug = summary.suggestions || [];
    questionText = sug.some(s => s.text === prefs.questionPick) ? prefs.questionPick : (sug[0]?.text || '');
    const el = ensureSheet();
    el.hidden = false;
    document.body.classList.add('companion-open');
    renderEditor();
  }
  function close() {
    const el = document.getElementById('companionSheet'); if (el) el.hidden = true;
    document.body.classList.remove('companion-open');
  }

  function bind() {
    document.addEventListener('click', e => {
      const b = e.target.closest?.('[data-companion-open]');
      if (b) open();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once: true }); else bind();

  window.RAFIQ_COMPANION = {
    open, close, share, download,
    getModel: buildModel,
    getDrawnTexts: () => [...lastDrawn],
    getSummary: () => summary,
    getLastShare: () => lastShare,
    whenRendered: async () => { await ensureBlob(); return [...lastDrawn]; },
    BLAME_WORDS: [...BLAME_WORDS],
    KEY
  };
})();
