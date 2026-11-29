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
})();
