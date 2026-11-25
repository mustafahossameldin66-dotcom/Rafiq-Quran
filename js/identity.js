/* ═══════════════════════════════════════════════════════════════════════════════
   IDENTITY — شخصية رفيق القرآن
   1) وقت اليوم: body[data-daypart] (الذهبي فقط هو اللي بيتغيّر، الزمردي ثابت) + عبارة مركز اليوم
   2) المحراب الضوئي (تجريبي): مفتاح مستقل في الإعدادات
   3) لحظة إضاءة نجمة: لما سورة تتضاف لـ state.hifz فعلًا (بيانات المستخدم الحقيقية، مفيش بيانات مفبركة)
   ═══════════════════════════════════════════════════════════════════════════════ */
(() => {
  'use strict';
  const body = document.body;
  const $ = (s, r = document) => r.querySelector(s);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } }
  };

  /* ── 1) time of day ───────────────────────────────────────────────────────── */
  // الأوقات تقريبية بالساعة المحلية (التطبيق ما بيحسبش مواقيت الصلاة غير المغرب):
  // فجر 3:30–7:30 · نهار 7:30–16:00 · عصر/مساء 16:00–19:30 · ليل 19:30–3:30
  const mins = (d) => d.getHours() * 60 + d.getMinutes();
  const daypartOf = (d) => {
    const m = mins(d);
    return m >= 210 && m < 450 ? 'fajr' : m >= 450 && m < 960 ? 'day' : m >= 960 && m < 1170 ? 'evening' : 'night';
  };
  const PHRASES = {
    fajr: 'مع أول الضوء… آية واحدة تكفي لتبدأ يومك.',
    asr: 'بعد العصر، ساعة صافية لمراجعة ما حفظت.',
    isha: 'هدأ الليل… آيات قليلة تختم بها يومك.',
    calm: 'مكانك في المصحف محفوظ… عُد إليه متى شئت.'
  };
  const phraseOf = (d) => {
    const m = mins(d);
    if (m >= 210 && m < 480) return PHRASES.fajr;     // فجر وبداية الصباح
    if (m >= 900 && m < 1110) return PHRASES.asr;     // بعد العصر حتى قبيل المغرب
    if (m >= 1170 || m < 210) return PHRASES.isha;    // بعد العشاء
    return PHRASES.calm;                              // الضحى والظهر والمغرب
  };
  const applyTime = () => {
    const now = new Date();
    const dp = daypartOf(now);
    if (body.dataset.daypart !== dp) body.dataset.daypart = dp;
    const h = $('#heroPhrase');
    const txt = phraseOf(now);
    if (h && h.textContent !== txt) h.textContent = txt;
  };
  applyTime();
  setInterval(applyTime, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) applyTime(); });

  /* ── 2) experimental mihrab glow toggle ───────────────────────────────────── */
  const MKEY = 'rafiq-mihrab-glow';
  const mihrabOn = () => store.get(MKEY) !== 'off';
  body.classList.toggle('mihrab-glow-off', !mihrabOn());
  const tg = $('#mihrabGlowToggle');
  if (tg) {
    tg.checked = mihrabOn();
    tg.addEventListener('change', () => {
      store.set(MKEY, tg.checked ? 'on' : 'off');
      body.classList.toggle('mihrab-glow-off', !tg.checked);
    });
  }

  /* ── 3) star completion moment ────────────────────────────────────────────── */
  const SEEN = 'rafiq-sky-seen';           // آخر حالة معروفة لسماء المستخدم
  const DONE = 'rafiq-sky-celebrated';     // سور اتحتفل بيها قبل كده (مرة واحدة لكل سورة)
  const readList = (k) => { try { const v = JSON.parse(store.get(k)); return Array.isArray(v) ? v : null; } catch { return null; } };
  const quran = () => window.RAFIQ_API?.quran || window.RAFIQ_QURAN || [];
  // آيتان عن حفظ القرآن وتيسيره؛ النص بيتقرا من بيانات المصحف نفسها (مش مكتوب يدويًا)
  const MOMENT_VERSES = [[54, 17], [15, 9]];
  const verseOf = (s, a) => {
    const sur = quran()[s - 1];
    const v = sur?.verses?.find((x) => x.a === a);
    return v && v.text ? { text: v.text, ref: `${sur.name} · ${a}` } : null;
  };

  let el = null, timer = 0;
  const closeMoment = () => {
    clearTimeout(timer);
    if (!el) return;
    const node = el; el = null;
    node.classList.add('leaving');
    setTimeout(() => node.remove(), 450);
  };

  const celebrate = (n) => {
    closeMoment();
    const sur = quran()[n - 1];
    const name = sur?.name || `السورة ${n}`;
    const pick = MOMENT_VERSES[n % MOMENT_VERSES.length];
    const v = verseOf(pick[0], pick[1]);
    const node = document.createElement('div');
    node.className = 'star-moment';
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    node.innerHTML = `
      <div class="star-moment-card">
        <svg class="star-moment-star" viewBox="0 0 100 100" aria-hidden="true">
          <defs><radialGradient id="smG" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fffbe2"/><stop offset=".55" stop-color="#f6dc8a"/><stop offset="1" stop-color="#d9b24c"/></radialGradient></defs>
          <path fill="url(#smG)" d="M50 3C53 30 70 47 97 50C70 53 53 70 50 97C47 70 30 53 3 50C30 47 47 30 50 3Z"/>
        </svg>
        <p class="star-moment-title">أضاءت نجمة سورة <b></b></p>
        ${v
          ? `<p class="star-moment-verse">﴿ ${v.text} ﴾</p><small class="star-moment-ref">${v.ref}</small>`
          : `<p class="star-moment-verse plain">تقبّل الله منك، وجعل القرآن ربيع قلبك.</p>`}
        <button class="btn star-moment-close" type="button">الحمد لله</button>
      </div>`;
    node.querySelector('b').textContent = name;
    node.addEventListener('click', (e) => { if (e.target === node || e.target.closest('.star-moment-close')) closeMoment(); });
    document.body.appendChild(node);
    el = node;
    window.__rafiqMomentShown = true;
    setTimeout(() => { window.__rafiqMomentShown = false; }, 1500);
    timer = setTimeout(closeMoment, 11000);
    node.querySelector('.star-moment-close')?.focus({ preventScroll: true });
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el) closeMoment(); });

  const flare = (n) => {
    document.querySelectorAll(`.hifz-star[data-surah="${n}"]`).forEach((s) => {
      s.classList.add('just-lit');
      setTimeout(() => s.classList.remove('just-lit'), 4200);
    });
  };

  const sync = (list) => {
    const cur = [...new Set((list || []).map(Number))].filter((n) => n >= 1 && n <= 114).sort((a, b) => a - b);
    const seen = readList(SEEN);
    store.set(SEEN, JSON.stringify(cur));
    const done = readList(DONE);
    if (!seen) {                                   // أول مرة: نسجّل الوضع الحالي بصمت (مفيش احتفال بحفظ قديم)
      if (!done) store.set(DONE, JSON.stringify(cur));
      return;
    }
    const added = cur.filter((n) => !seen.includes(n));
    if (!added.length) return;
    const doneNow = done || [];
    if (added.length > 1) {                        // استيراد/إضافة جماعية: بدون احتفال
      store.set(DONE, JSON.stringify([...new Set([...doneNow, ...added])]));
      return;
    }
    const n = added[0];
    flare(n);
    if (doneNow.includes(n)) return;               // احتفلنا بيها قبل كده: وميض النجمة بس
    store.set(DONE, JSON.stringify([...doneNow, n]));
    celebrate(n);
  };

  // السماء بره الشاشة: نوقف أنيميشنها (CSS: .sky-paused) بدل ما يفضل شغّال وهو مش باين
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle('sky-paused', !e.isIntersecting)), { rootMargin: '80px' });
    document.querySelectorAll('.hifz-sky').forEach((el) => io.observe(el));
  }

  window.RAFIQ_SKY = {
    sync,
    willCelebrate: (n) => !(readList(DONE) || []).includes(Number(n))
  };
  if (typeof window.__rafiqHifz === 'function') sync(window.__rafiqHifz());
})();
