/* ═══════════════════════════════════════════════════════════════════════════════
   NEBULA-GL — Phase 1 Lightweight Background Controller
   • يستخدم طبقة الـ Aurora الثابتة في CSS (صورة/gradient + حركة transform/opacity بطيئة)
   • بدون حلقة WebGL مستمرة لتوفير المعالج والبطارية
   • يوقف الحركة تلقائيًا عند إخفاء التاب (visibilitychange) أو تفعيل prefers-reduced-motion
   ═══════════════════════════════════════════════════════════════════════════════ */
(() => {
  'use strict';

  const body = document.body;
  if (!body) return;

  const mq = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');

  const syncBgState = () => {
    const reduced = !!(mq && mq.matches);
    const motionOff = body.dataset.motion === 'off' || body.dataset.mode === 'simple';
    body.classList.toggle('is-bg-paused', document.hidden || reduced || motionOff);
  };

  document.addEventListener('visibilitychange', syncBgState);
  document.addEventListener('rafiq-motion', syncBgState);
  if (mq && mq.addEventListener) mq.addEventListener('change', syncBgState);
  new MutationObserver(syncBgState).observe(body, {
    attributes: true,
    attributeFilter: ['data-motion', 'data-mode']
  });

  syncBgState();
})();
