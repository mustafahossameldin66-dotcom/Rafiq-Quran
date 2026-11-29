/* ═══════════════════════════════════════════════════════════════════════════════
   التسميع بالصوت — المرحلة 9أ بس: «سمّع وسجّل»
   النص مخفي، صوتك بيتسجّل (MediaRecorder) ويتحفظ على الجهاز بس (IndexedDB)، وبعدها تسمع نفسك والنص قدامك
   وتدوس على الكلمة اللي غلطت فيها → أحمر على المصحف + بتتعدّ في الغلطات. شغال من غير نت وخفيف.
   29 نوفمبر (قرار مصطفى): التسميع الآلي على الجهاز (9ب، موديل 23 ميجا + محرك ONNX) اتشال خالص — ما ينفعش
   ينافس مسبار القرآن/ترتيل في تطبيق ويب (17–20 ثانية لكل جزء على الموبايل). بدله سطر بينصح بالتطبيقين دول.
   ممنوع هنا (وفي التطبيق كله) SpeechRecognition بتاع المتصفح.
   التخزين:
     • localStorage['rafiq-tasmee-v1']: مفيش إعدادات للتسميع الآلي تاني؛ أي مفاتيح قديمة بتتمسح مرة واحدة.
     • IndexedDB 'rafiq-recordings': التسجيلات → على الجهاز ده بس، ومش بتدخل في النسخة الاحتياطية. (بتفضل زي ما هي)
   ═══════════════════════════════════════════════════════════════════════════════ */
(() => {
  'use strict';
  const KEY = 'rafiq-tasmee-v1';
  const OLD_CACHE = 'rafiq-tasmee-v1'; // كاش الموديل + محرك ONNX + مرجع الأصوات بتاع 9ب القديم
  const MAX_SEGMENT_AYAT = 400;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = m => (window.rafiqToast ? window.rafiqToast(m) : console.log(m));
  const mmss = sec => { sec = Math.max(0, Math.round(sec)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
  const mb = bytes => (bytes / 1048576).toFixed(1);
  const isWordTok = t => /[\u0621-\u064A\u0671]/.test(t);

  // ── التطبيقات اللي بننصح بيها للتسميع الآلي (لينكات رسمية اتأكدنا منها 29 نوفمبر) ──
  const RECOMMEND_HTML = '<p class="tasmee-recommend">للتسميع الآلي بالذكاء الاصطناعي ننصح بـ: <a href="https://misbarquran.com/" target="_blank" rel="noopener noreferrer">مسبار القرآن</a> (مجاني ويشتغل من غير نت) أو <a href="https://play.google.com/store/apps/details?id=com.mmmoussa.iqra" target="_blank" rel="noopener noreferrer">ترتيل</a></p>';

  // ── تنظيف 9ب القديم (مرة واحدة، من غير أخطاء): نمسح كاش الموديل، ونسيب التسجيلات والغلطات زي ما هي ──
  async function cleanupLegacy() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw !== null) {
        let o = {}; try { o = JSON.parse(raw) || {}; } catch { }
        if (o && typeof o === 'object' && !o.v9a) {
          ['level', 'when', 'liveV1', 'hint', 'auto', 'overrides', 'slowDevice', 'msPerSec'].forEach(k => delete o[k]);
          o.v9a = true; localStorage.setItem(KEY, JSON.stringify(o));
        }
      }
    } catch { }
    try { if (typeof caches !== 'undefined' && (await caches.has(OLD_CACHE))) await caches.delete(OLD_CACHE); } catch { }
    try { delete window.__RAFIQ_TASMEE_MODEL_BYTES; } catch { }
  }
  const cleanupDone = cleanupLegacy();

  // ── التسجيلات (IndexedDB، على الجهاز بس) ──
  const REC_DB = 'rafiq-recordings';
  function db() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(REC_DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('recs', { keyPath: 'id' });
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function recTx(mode, fn) { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('recs', mode); const st = t.objectStore('recs'); const out = fn(st); t.oncomplete = () => { d.close(); res(out?.result ?? out); }; t.onerror = () => { d.close(); rej(t.error); }; }); }
  const saveRecording = rec => recTx('readwrite', st => st.put(rec));
  async function recordingsUsage() {
    try { const all = await recTx('readonly', st => st.getAll()); return { count: all.length, bytes: all.reduce((s, r) => s + (r.size || 0), 0) }; }
    catch { return { count: 0, bytes: 0 }; }
  }
  const clearRecordings = () => recTx('readwrite', st => st.clear());

  // ── المقطع ──
  function quran() { return window.RAFIQ_QURAN || []; }
  function versesOf(range) {
    const q = quran(), out = [];
    if (!range?.start) return out;
    let s = Number(range.start.s), a = Number(range.start.a);
    const es = Number(range.end?.s || s), ea = Number(range.end?.a || a);
    while (out.length < MAX_SEGMENT_AYAT) {
      const sur = q[s - 1]; if (!sur) break;
      const v = sur.verses?.[a - 1]; if (!v) break;
      out.push({ s, a, key: `${s}:${a}`, text: v.text });
      if (s === es && a === ea) break;
      a++; if (a > (sur.verses?.length || 0)) { s++; a = 1; }
      if (s > es) break;
    }
    return out;
  }

  // ── التسجيل: MediaRecorder بس (مفيش تحليل صوت) ──
  class Session {
    async start() {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      this.chunks = []; this.started = performance.now();
      try { this.rec = new MediaRecorder(this.stream); } catch { this.rec = null; }
      if (this.rec) { this.rec.ondataavailable = e => e.data && e.data.size && this.chunks.push(e.data); this.rec.start(1000); }
    }
    async stop() {
      const blob = await new Promise(res => { if (!this.rec || this.rec.state === 'inactive') return res(null); this.rec.onstop = () => res(new Blob(this.chunks, { type: this.rec.mimeType || 'audio/webm' })); this.rec.stop(); });
      this.stream?.getTracks().forEach(t => t.stop());
      this.blob = blob; this.duration = (performance.now() - this.started) / 1000;
      return blob;
    }
  }

  // ── لوحة التسميع جوه مودال التسميع ──
  function attach(card, { range, onMistakes = null, onChange = null } = {}) {
    if (!card || card.querySelector('.tasmee-panel')) return;
    const verses = versesOf(range);
    if (!verses.length) return;
    const panel = document.createElement('div');
    panel.className = 'tasmee-panel';
    panel.innerHTML = `<div class="tasmee-row"><button type="button" class="btn tasmee-rec-btn" data-tasmee-start>🎙 سمّع وسجّل</button><span class="tasmee-status" aria-live="polite"></span></div><small class="muted tasmee-how">صوتك بيتسجّل على جهازك بس. بعد ما تخلص اسمع نفسك والنص قدامك، ودوس على الكلمة اللي غلطت فيها.</small>${RECOMMEND_HTML}<div class="tasmee-live" hidden><span class="tasmee-dot" aria-hidden="true"></span><span class="tasmee-time">0:00</span><button type="button" class="btn primary" data-tasmee-stop>خلصت ✓</button></div><div class="tasmee-review" hidden></div>`;
    const hints = card.querySelector('.mem-recite-hints');
    (hints ? hints.after(panel) : card.appendChild(panel));
    const $ = s => panel.querySelector(s);
    const status = $('.tasmee-status');
    let sess = null, timer = null;
    const reciteText = card.querySelector('#reciteText');
    const keys = verses.map(v => v.key);
    panel.dataset.keys = keys.join(',');

    $('[data-tasmee-start]').onclick = async () => {
      if (!navigator.mediaDevices?.getUserMedia) { toast('الجهاز ده مش بيسمح بالتسجيل من المتصفح.'); return; }
      if (reciteText) { reciteText.hidden = true; reciteText.innerHTML = ''; }
      $('.tasmee-review').hidden = true; $('.tasmee-review').innerHTML = '';
      sess = new Session();
      panel.__tasmeeSession = sess; // للاختبارات
      try { await sess.start(); }
      catch { toast('محتاجين إذن الميكروفون عشان نسجّل.'); sess = null; return; }
      card.classList.add('is-recording');
      $('[data-tasmee-start]').hidden = true; status.textContent = '';
      $('.tasmee-live').hidden = false;
      const t0 = performance.now();
      timer = setInterval(() => { $('.tasmee-time').textContent = mmss((performance.now() - t0) / 1000); }, 500);
    };

    $('[data-tasmee-stop]').onclick = async () => {
      if (!sess) return;
      clearInterval(timer); card.classList.remove('is-recording');
      $('.tasmee-live').hidden = true;
      const blob = await sess.stop();
      if (blob && blob.size) saveRecording({ id: 'rec-' + Date.now(), createdAt: Date.now(), label: `${keys[0]}–${keys[keys.length - 1]}`, mime: blob.type, size: blob.size, blob }).catch(() => {});
      renderReview({ blob });
      $('[data-tasmee-start]').hidden = false; $('[data-tasmee-start]').textContent = '🎙 سمّع تاني';
      panel.dispatchEvent(new CustomEvent('tasmee-done', { bubbles: true, detail: { recorded: !!(blob && blob.size) } }));
      sess = null;
    };

    function redWords() { return (window.RAFIQ_MEM?.getData?.().redWords) || []; }
    function markWord(v, appIdx, wordText) {
      if (counted.has(`${v.key}:${appIdx}`)) return null; // ملاحظتين على نفس الكلمة = غلطة واحدة
      const existed = redWords().some(r => Number(r.s) === v.s && Number(r.a) === v.a && Number(r.wordIdx) === appIdx);
      const entry = window.RAFIQ_MEM?.addRedWord?.({ s: v.s, a: v.a, wordIdx: appIdx, wordText });
      counted.add(`${v.key}:${appIdx}`);
      onMistakes?.(1); onChange?.();
      return { id: entry?.id, existed };
    }
    function unmarkWord(mark, key) { if (mark && !mark.existed && mark.id) window.RAFIQ_MEM?.removeRedWord?.(mark.id); if (counted.delete(key)) onMistakes?.(-1); onChange?.(); }
    let counted = new Set(); // الكلمات اللي اتعدّت غلطة في التسميع ده (عشان الإلغاء ينقص العداد مرة واحدة بس)

    function renderReview({ blob }) {
      const box = $('.tasmee-review'); counted = new Set();
      const url = blob ? URL.createObjectURL(blob) : null;
      box.innerHTML = `${url ? `<audio class="tasmee-audio" controls src="${url}"></audio>` : '<p class="muted">التسجيل الصوتي مش متاح على المتصفح ده، بس تقدر تعلّم غلطاتك.</p>'}
        <p class="muted tasmee-self-help">اسمع تسجيلك والنص قدامك، ودوس على أي كلمة غلطت فيها عشان تتعلّم بالأحمر على المصحف وتتعدّ في الغلطات.</p>
        <div class="tasmee-text">${verses.map(v => {
          const toks = String(v.text || '').trim().split(/\s+/).filter(Boolean);
          return `<p><span class="recite-ayah-num">${v.a}</span> ${toks.map((t, i) => {
            const red = redWords().some(x => Number(x.s) === v.s && Number(x.a) === v.a && Number(x.wordIdx) === i + 1);
            return isWordTok(t) ? `<span class="tasmee-word ${red ? 'is-red' : ''}" data-key="${v.key}" data-app="${i + 1}">${esc(t)}</span>` : `<span class="tasmee-mark">${esc(t)}</span>`;
          }).join(' ')}</p>`;
        }).join('')}</div>`;
      box.hidden = false;
      box.querySelectorAll('.tasmee-word').forEach(el => el.onclick = () => {
        const v = verses.find(x => x.key === el.dataset.key); const appIdx = Number(el.dataset.app);
        const ex = redWords().find(r => Number(r.s) === v.s && Number(r.a) === v.a && Number(r.wordIdx) === appIdx);
        if (ex) { window.RAFIQ_MEM?.removeRedWord?.(ex.id); el.classList.remove('is-red'); if (counted.delete(`${v.key}:${appIdx}`)) onMistakes?.(-1); onChange?.(); }
        else { markWord(v, appIdx, el.textContent); el.classList.add('is-red'); }
      });
    }
    panel.__tasmeeRenderReview = renderReview; // للاختبارات (من غير ميكروفون)
  }

  // ── كارت الإعدادات ──
  async function renderSettings() {
    const card = document.getElementById('tasmeeSettings'); if (!card) return;
    const use = await recordingsUsage();
    const u = card.querySelector('#tasmeeRecUsage'); if (u) u.textContent = use.count ? `${use.count} تسجيل · ${mb(use.bytes)} ميجا` : 'مفيش تسجيلات';
  }
  function bindSettings() {
    const card = document.getElementById('tasmeeSettings'); if (!card) return;
    const c = card.querySelector('#tasmeeClearRecs'); if (c) c.onclick = async () => { await clearRecordings().catch(() => {}); toast('اتمسحت كل التسجيلات.'); renderSettings(); };
    renderSettings();
  }
  window.addEventListener('rafiq-view-change', e => { if (e.detail?.view === 'settings') renderSettings(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindSettings, { once: true }); else bindSettings();

  window.RAFIQ_TASMEE = { attach, recordingsUsage, clearRecordings, cleanupDone, RECOMMEND_HTML };
})();
