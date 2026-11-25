/* ═══════════════════════════════════════════════════════════════════════════════
   PERF GOVERNOR — حاكم الأداء
   • يعرف إن المستخدم بيعمل scroll فيخفّف الخلفية الحية مؤقتًا (بدون ما يوقفها) عشان السكرول يفضل أولوية
   • يقيس تقطيع الرسم الفعلي (فواصل الـrAF) ولو الجهاز مش لاحق ينزّل الجودة تدريجيًا:
       مستوى 1: دقة الخلفية الحية أقل   مستوى 2: يوقف blur الألواح   مستوى 3: يوقف أنيميشن الزينة
     ما بيرجّعش لوحده لفوق (عشان ما يتذبذبش). المظهر الافتراضي على الأجهزة القوية ما بيتغيّرش.
   • مفيش حلقة rAF خاصة بيه: بيتغذّى من حلقة الخلفية الحية (nebula-gl.js).
   • اختبارًا فقط: localStorage['rafiq-perf-governor']='off' بيعطّل الحاكم.
   ═══════════════════════════════════════════════════════════════════════════════ */
(() => {
  'use strict';
  const body = document.body;
  const P = (window.RAFIQ_PERF = {
    scrolling: false, hidden: document.hidden, level: 0, glScale: 1,
    // أقل فاصل (ms) بين رسمتين: بيطول أثناء السكرول وعلى المستوى 3
    minDt(base) {
      if (this.scrolling) return Math.max(base, 90);
      if (this.level >= 3) return Math.max(base, 50);
      return base;
    },
    tick() {}
  });
  const disabled = (() => { try { return localStorage.getItem('rafiq-perf-governor') === 'off'; } catch { return false; } })();
  const SCALE = [1, 0.85, 0.7, 0.55];
  const tier = () => body.dataset.perfTier || 'balanced';
  const floorLevel = () => {
    const t = tier();
    if (t === 'lite') return 2;                       // جهاز ضعيف: من غير blur
    if (t === 'high') return 0;
    return 0;                                         // مفيش تخمين مسبق: النزول بيحصل بس لو التقطيع اتقاس فعلًا
  };
  const setLevel = (l) => {
    l = Math.max(0, Math.min(3, l));
    if (l === P.level && body.dataset.fx === String(l)) return;
    P.level = l; P.glScale = SCALE[l]; body.dataset.fx = String(l);
  };
  setLevel(floorLevel());

  // إيقاف الخلفية بالكامل (مش بس تجميدها): بتستعمله «البساطة والتركيز» و«فضاء التلاوة».
  const reasons = new Set();
  P.suspended = false;
  P.suspend = (why, on) => {
    const was = reasons.size > 0;
    if (on) reasons.add(why); else reasons.delete(why);
    const now = reasons.size > 0;
    if (now === was) return;
    P.suspended = now;
    window.dispatchEvent(new Event(now ? 'rafiq-bg-suspend' : 'rafiq-bg-resume'));
  };
  const syncSimple = () => P.suspend('simple', body.dataset.mode === 'simple');
  syncSimple();
  new MutationObserver(syncSimple).observe(body, { attributes: true, attributeFilter: ['data-mode'] });

  let st = 0;
  addEventListener('scroll', () => {
    P.scrolling = true; clearTimeout(st);
    st = setTimeout(() => { P.scrolling = false; }, 140);
  }, { passive: true, capture: true });

  let last = 0, acc = 0, n = 0, bad = 0, born = performance.now(), changed = born;
  document.addEventListener('visibilitychange', () => { P.hidden = document.hidden; last = 0; });
  // نافذة قياس زمنية (≥1.5 ثانية و≥12 فريم) مش عدد فريمات ثابت: تشتغل على الأجهزة السريعة والبطيئة.
  // لازم نافذتين سيّئتين ورا بعض (متوسط فاصل > 40ms ≈ أقل من 25fps) قبل ما ننزّل مستوى، عشان لحظة تقطيع عابرة ما تأثّرش.
  P.tick = (now) => {
    if (disabled || tier() === 'high' || tier() === 'lite') return;
    if (document.hidden) { last = 0; return; }
    if (last) { const dt = now - last; if (dt < 1000) { acc += dt; n++; } }
    last = now;
    if (acc >= 1500 && n >= 12) {
      const avg = acc / n; acc = 0; n = 0;
      bad = avg > 40 ? bad + 1 : 0;
      if (bad >= 2 && now - born > 4000 && now - changed > 4000 && P.level < 3) { setLevel(P.level + 1); changed = now; bad = 0; }
    }
  };
  new MutationObserver(() => setLevel(floorLevel())).observe(body, { attributes: true, attributeFilter: ['data-perf-tier'] });
})();
