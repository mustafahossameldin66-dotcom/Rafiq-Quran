/* ═══════════════════════════════════════════════════════════════════════════════
   فضاء التلاوة — المُحمِّل الخفيف
   • ده كل اللي بيشتغل مع التطبيق (بضع أسطر): مستمع نقر بس.
   • أنماط المشهد وكوده (css/recital-space.css + js/recital-space-hq.js) بتتحمّل عند أول دخول بس،
     وروابطها متوسّمة في index.html كـ <link rel="lazy-asset"> (المتصفح مابيحمّلهاش لوحده، والـstamp بيضبط نسختها).
   ═══════════════════════════════════════════════════════════════════════════════ */
(() => {
  'use strict';
  const asset = (name) => { const l = document.querySelector('link[rel="lazy-asset"][href*="' + name + '"]'); return l && l.getAttribute('href'); };
  let loading = null;
  const load = () => loading || (loading = new Promise((resolve, reject) => {
    if (window.RAFIQ_HQ) return resolve(window.RAFIQ_HQ);
    const css = asset('recital-space.css'), js = asset('recital-space-hq.js');
    if (!css || !js) { loading = null; return reject(new Error('lazy assets missing')); }
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = css; document.head.appendChild(l);
    const s = document.createElement('script'); s.src = js;
    s.onload = () => resolve(window.RAFIQ_HQ);
    s.onerror = () => { loading = null; reject(new Error('load failed')); };
    document.head.appendChild(s);
  }));

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('#openRecitalSpace, [data-open-recital-space]');
    if (!btn) return;
    const label = btn.textContent;
    if (btn.dataset.busy) return;
    btn.dataset.busy = '1'; btn.textContent = 'جارٍ التحضير…';
    load().then((hq) => hq.open())
      .catch(() => { btn.textContent = 'تعذّر التحميل — حاول مرة أخرى'; setTimeout(() => { btn.textContent = label; }, 2600); return null; })
      .then(() => { delete btn.dataset.busy; if (btn.textContent === 'جارٍ التحضير…') btn.textContent = label; });
  });
})();
