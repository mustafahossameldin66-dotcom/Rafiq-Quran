/* ═══════════════════════════════════════════════════════════════════════════════
   التسميع بالصوت — المرحلة 9
   9أ: «سمّع وسجّل»: النص مخفي، الصوت بيتسجّل (MediaRecorder) ويتحفظ على الجهاز بس (IndexedDB)،
       وبعدها تسمع نفسك والنص قدامك وتدوس على الكلمة اللي غلطت فيها → أحمر على المصحف + بتتعدّ في الغلطات.
   9ب: التسميع التلقائي على الجهاز: موديل HisnLabs tajweed-v2 (ONNX) في Web Worker، بيقارن صوتك
       بالنص المعروف للمقطع اللي اخترته (مفيش تفريغ حر)، ومن غير ما يقاطعك وانت بتسمّع.
   ممنوع هنا (وفي التطبيق كله) SpeechRecognition بتاع المتصفح.
   التخزين:
     • localStorage['rafiq-tasmee-v1']: الإعدادات + "أنا قلتها صح" → بيدخل في النسخة الاحتياطية تلقائيًا (كل مفاتيح rafiq-).
     • IndexedDB 'rafiq-recordings': التسجيلات الصوتية → على الجهاز ده بس، ومش بتدخل في النسخة الاحتياطية (مكتوبة في الإعدادات).
     • Cache Storage 'rafiq-tasmee-v1': الموديل + onnxruntime-web + مرجع الأصوات (بعد أول تحميل، شغال من غير نت).
   ═══════════════════════════════════════════════════════════════════════════════ */
(() => {
  'use strict';
  const KEY = 'rafiq-tasmee-v1';
  const CACHE = 'rafiq-tasmee-v1';
  const MODEL_REV = 'b3b0503d32b4d9a8a0447880b4564fd3e9d69c15';
  const MODEL_URL = `https://huggingface.co/Hisnlabs/tajweed-v2/resolve/${MODEL_REV}/onnx/model-int8.onnx`;
  const MODEL_MB = 23;
  const base = new URL('./', location.href).href;
  const ORT_BASE = base + 'vendor/ort/';
  const REF_URL = base + 'data/tasmee-ref-hafs.json';
  const LOCAL_ASSETS = [ORT_BASE + 'ort.wasm.min.js', ORT_BASE + 'ort-wasm-simd-threaded.mjs', ORT_BASE + 'ort-wasm-simd-threaded.wasm', REF_URL, base + 'js/tasmee-worker.js', base + 'js/tasmee-engine.js'];
  const DISCLAIMER_1 = 'التسميع التلقائي أداة مساعدة، وممكن يغلط، ومش بديل عن الشيخ.';
  const DISCLAIMER_2 = 'ما ينفعش يتاخد كإجازة أو تقييم رسمي للتلاوة.';
  const MAX_SEGMENT_AYAT = 400;
  const E = () => window.RAFIQ_TASMEE_ENGINE;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = m => (window.rafiqToast ? window.rafiqToast(m) : console.log(m));
  const mmss = sec => { sec = Math.max(0, Math.round(sec)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
  const mb = bytes => (bytes / 1048576).toFixed(1);

  // ── الإعدادات ──
  const DEFAULTS = { level: 'a', when: 'ayah', liveV1: true, hint: true, auto: true, overrides: {}, slowDevice: false, msPerSec: null };
  function load() { try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) || '{}') || {}) }; } catch { return { ...DEFAULTS }; } }
  let S = load();
  // 29 نوفمبر: «آية آية وانت بتسمّع» بقى الافتراضي (مصطفى كان متوقع النص يظهر ويتصحح وهو بيسمّع). مرة واحدة بس، وبعدها اختيار المستخدم بيتحترم.
  if (!S.liveV1) { S.when = 'ayah'; S.liveV1 = true; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* storage full: settings stay in memory */ } }
  function weakDevice() {
    const tier = document.body?.dataset?.perfTier;
    return !!(S.slowDevice || tier === 'lite' || (window.RAFIQ_PERF && window.RAFIQ_PERF.level >= 2));
  }
  const effectiveLevel = () => (S.level === 'c' && weakDevice() ? 'b' : S.level);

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

  // ── الموديل والكاش ──
  async function modelState() {
    try {
      if (window.__RAFIQ_TASMEE_MODEL_BYTES) return { ready: true };
      const c = await caches.open(CACHE);
      const m = await c.match(MODEL_URL);
      if (!m) return { ready: false };
      for (const u of LOCAL_ASSETS) if (!(await caches.match(u, { ignoreSearch: true }))) return { ready: false, partial: true };
      return { ready: true, bytes: Number(m.headers.get('content-length')) || null };
    } catch { return { ready: false }; }
  }
  let downloading = false;
  async function downloadModel(onProgress) {
    if (downloading) return;
    if (!navigator.onLine) { toast('محتاج نت مرة واحدة بس عشان تحمّل موديل التسميع.'); return false; }
    downloading = true;
    try {
      const c = await caches.open(CACHE);
      for (const u of LOCAL_ASSETS) { const r = await fetch(u, { cache: 'reload' }); if (!r.ok) throw new Error(u); await c.put(u, r); }
      const res = await fetch(MODEL_URL, { mode: 'cors' });
      if (!res.ok) throw new Error('model ' + res.status);
      const total = Number(res.headers.get('content-length')) || MODEL_MB * 1048576;
      const reader = res.body.getReader(); const parts = []; let got = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onProgress?.(Math.min(1, got / total)); }
      const blob = new Blob(parts, { type: 'application/octet-stream' });
      await c.put(MODEL_URL, new Response(blob, { headers: { 'content-length': String(blob.size), 'content-type': 'application/octet-stream' } }));
      return true;
    } catch (e) {
      toast('التحميل ما كملش. جرّب تاني لما النت يبقى أحسن.');
      return false;
    } finally { downloading = false; }
  }
  async function deleteModel() { await caches.delete(CACHE); worker?.terminate(); worker = null; workerReady = null; }

  // ── الـ Worker ──
  let worker = null, workerReady = null, seq = 0; const pending = new Map();
  function call(type, payload, transfer) {
    return new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); worker.postMessage({ id, type, payload }, transfer || []); });
  }
  async function ensureWorker() {
    if (workerReady) return workerReady;
    workerReady = (async () => {
      let bytes = window.__RAFIQ_TASMEE_MODEL_BYTES;
      if (!bytes) { const r = await (await caches.open(CACHE)).match(MODEL_URL); if (!r) throw new Error('no-model'); bytes = await r.arrayBuffer(); }
      else bytes = bytes.slice(0);
      worker = new Worker(base + 'js/tasmee-worker.js');
      worker.onmessage = ev => { const p = pending.get(ev.data.id); if (!p) return; pending.delete(ev.data.id); ev.data.ok ? p.res(ev.data.result) : p.rej(new Error(ev.data.error)); };
      worker.onerror = e => { for (const p of pending.values()) p.rej(new Error(e.message || 'worker')); pending.clear(); };
      return call('init', { modelBytes: bytes, ortBase: ORT_BASE, refUrl: REF_URL }, [bytes]);
    })();
    workerReady.catch(() => { workerReady = null; });
    return workerReady;
  }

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
  const engineWords = text => String(text || '').trim().split(/\s+/).filter(t => /[\u0621-\u064A\u0671]/.test(t));

  // ── التسجيل ──
  class Session {
    constructor({ auto, onLevel, onSilence, onVoice, onBusy }) { Object.assign(this, { auto, onLevel, onSilence, onVoice, onBusy }); this.parts = []; this.queue = Promise.resolve(); this.pcm = new Float32Array(16000 * 60); this.len = 0; }
    async start() {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      this.chunks = [];
      try { this.rec = new MediaRecorder(this.stream); } catch { this.rec = null; }
      if (this.rec) { this.rec.ondataavailable = e => e.data && e.data.size && this.chunks.push(e.data); this.rec.start(1000); }
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.proc = this.ctx.createScriptProcessor(4096, 1, 1);
      const mute = this.ctx.createGain(); mute.gain.value = 0;
      src.connect(this.proc); this.proc.connect(mute); mute.connect(this.ctx.destination);
      this.rms = []; this.floor = 0.02; this.voiced = false; this.lastVoice = performance.now(); this.started = performance.now();
      this.chunkStart = 0; this.silFrames = 0; this.voiceFrames = 0;
      this.proc.onaudioprocess = ev => this.feed(ev.inputBuffer.getChannelData(0), this.ctx.sampleRate);
    }
    feed(input, rate) {
      const x = E().resample(input, rate);
      if (this.len + x.length > this.pcm.length) { const n = new Float32Array(Math.max(this.pcm.length * 2, this.len + x.length)); n.set(this.pcm.subarray(0, this.len)); this.pcm = n; }
      this.pcm.set(x, this.len); this.len += x.length;
      this.framePos = this.framePos || 0;
      while (this.framePos + 320 <= this.len) { // فريم 20ms: rms[k] = العينات [k·320, (k+1)·320)
        let s = 0; for (let k = 0; k < 320; k++) { const v = this.pcm[this.framePos + k]; s += v * v; }
        this.framePos += 320;
        const r = Math.sqrt(s / 320); this.rms.push(r);
        this.floor = Math.min(this.floor * 1.002 + 1e-5, Math.max(r, 1e-4));
        if (r > Math.max(0.008, this.floor * 3)) { this.voiceFrames++; this.silFrames = 0; this.lastVoice = performance.now(); this.voiced = true; this.onVoice?.(); }
        else this.silFrames++;
        if (!this.auto) continue;
        const pos = this.framePos, chunkSec = (pos - this.chunkStart) / 16000;
        if (this.silFrames >= 30 && this.voiceFrames >= 50) { this.flush(pos - Math.floor(this.silFrames / 2) * 320); this.voiceFrames = 0; }
        else if (chunkSec >= 25) { // جزء طويل من غير سكتة: اقطع عند أوطى طاقة في آخر 8 ثواني (والجزء ما يعدّيش 30 ثانية)
          const f0 = Math.max(Math.ceil(this.chunkStart / 320) + 50, this.rms.length - 400); let mi = this.rms.length - 1, mv = Infinity;
          for (let k = f0; k < this.rms.length; k++) if (this.rms[k] < mv) { mv = this.rms[k]; mi = k; }
          this.flush((mi + 1) * 320); this.voiceFrames = 0;
        }
      }
      if (this.voiced && performance.now() - this.lastVoice > 5000) this.onSilence?.();
    }
    flush(end = this.len) {
      if (!this.auto) return this.queue;
      const a = this.chunkStart, z = Math.min(end, this.len);
      if (z - a < 16000 * 0.3) return this.queue;
      this.chunkStart = z;
      const pcm = this.pcm.slice(a, z);
      this.busy = (this.busy || 0) + 1; this.onBusy?.(this.busy);
      this.queue = this.queue.then(() => call('infer', { pcm, offset: a / 16000 }, [pcm.buffer])).then(r => { this.parts.push(r); this.onPart?.(r); return r; }).catch(e => { this.error = e; })
        .finally(() => { this.busy--; this.onBusy?.(this.busy); });
      return this.queue;
    }
    async stop() {
      try { this.proc && (this.proc.onaudioprocess = null); } catch { }
      const blob = await new Promise(res => { if (!this.rec || this.rec.state === 'inactive') return res(null); this.rec.onstop = () => res(new Blob(this.chunks, { type: this.rec.mimeType || 'audio/webm' })); this.rec.stop(); });
      this.stream?.getTracks().forEach(t => t.stop());
      try { await this.ctx?.close(); } catch { }
      this.blob = blob; this.duration = this.len / 16000;
      await this.flush(this.len);
      return blob;
    }
    noisy() {
      if (this.rms.length < 50) return false;
      const sorted = [...this.rms].sort((a, b) => a - b);
      return sorted[Math.floor(sorted.length * 0.15)] > 0.02; // أرضية الدوشة أعلى من حوالي −34 dBFS
    }
  }

  // ── لوحة التسميع جوه مودال التسميع ──
  function attach(card, { range, onMistakes = null, onChange = null } = {}) {
    if (!card || card.querySelector('.tasmee-panel')) return;
    const verses = versesOf(range);
    if (!verses.length) return;
    const panel = document.createElement('div');
    panel.className = 'tasmee-panel';
    panel.innerHTML = `<div class="tasmee-row"><button type="button" class="btn tasmee-rec-btn" data-tasmee-start>🎙 سمّع وسجّل</button><label class="tasmee-auto-toggle" hidden><input type="checkbox" data-tasmee-auto> التصحيح التلقائي</label><span class="tasmee-status" aria-live="polite"></span></div><div class="tasmee-dl-row" hidden><button type="button" class="btn primary tasmee-dl-btn" data-tasmee-dl>حمّل التصحيح التلقائي (${MODEL_MB} ميجا، مرة واحدة)</button><span class="tasmee-dl-progress" aria-live="polite"></span><small class="muted tasmee-dl-note">من غير التحميل ده، «سمّع وسجّل» بيسجّل صوتك بس وإنت تراجع بنفسك. بعده التصحيح بيشتغل على موبايلك من غير نت.</small></div><p class="muted tasmee-how" hidden>التصحيح بيظهر آية آية مش كلمة كلمة: اسكت ثانية بعد كل آية، وهتلاقيها ظهرت قدامك والكلمة اللي غلطت فيها بالأحمر.</p><div class="tasmee-live" hidden><span class="tasmee-dot" aria-hidden="true"></span><span class="tasmee-time">0:00</span><button type="button" class="btn primary" data-tasmee-stop>خلصت ✓</button><button type="button" class="btn tasmee-hint-btn" data-tasmee-hint hidden>محتاج تلميح؟</button><span class="tasmee-hint-word"></span></div><div class="tasmee-ayah-notes" hidden></div><div class="tasmee-checking" hidden aria-live="polite">بيراجع الآية…</div><div class="tasmee-review" hidden></div>`;
    const hints = card.querySelector('.mem-recite-hints');
    (hints ? hints.after(panel) : card.appendChild(panel));
    const $ = s => panel.querySelector(s);
    const autoToggle = $('[data-tasmee-auto]'), status = $('.tasmee-status');
    const syncModelUi = st => {
      $('.tasmee-dl-row').hidden = !!st.ready;
      $('.tasmee-auto-toggle').hidden = !st.ready;
      $('.tasmee-how').hidden = S.when !== 'ayah';
      if (st.ready) autoToggle.checked = S.auto !== false;
    };
    modelState().then(syncModelUi);
    $('[data-tasmee-dl]').onclick = async () => {
      const btn = $('[data-tasmee-dl]'), prog = $('.tasmee-dl-progress');
      btn.disabled = true; prog.textContent = '0%';
      const ok = await downloadModel(x => { prog.textContent = `${Math.round(x * 100)}%`; });
      btn.disabled = false; prog.textContent = '';
      if (ok) { S.auto = true; save(); toast('التصحيح التلقائي اتحمّل ✓ وبقى شغال من غير نت.'); renderSettings(); }
      syncModelUi(await modelState());
    };
    autoToggle.onchange = () => { S.auto = autoToggle.checked; save(); };
    let sess = null, timer = null, hintShown = false, shownAyat = new Set(), applied = [];
    const reciteText = card.querySelector('#reciteText');
    const keys = verses.map(v => v.key);
    panel.dataset.keys = keys.join(',');

    $('[data-tasmee-start]').onclick = async () => {
      if (!navigator.mediaDevices?.getUserMedia) { toast('الجهاز ده مش بيسمح بالتسجيل من المتصفح.'); return; }
      const auto = !$('.tasmee-auto-toggle').hidden && autoToggle.checked;
      if (reciteText) { reciteText.hidden = true; reciteText.innerHTML = ''; }
      $('.tasmee-review').hidden = true; $('.tasmee-review').innerHTML = '';
      $('.tasmee-ayah-notes').hidden = true; $('.tasmee-ayah-notes').innerHTML = ''; $('.tasmee-checking').hidden = true;
      shownAyat = new Set(); applied = []; hintShown = false;
      if (auto) { status.textContent = 'بنجهّز الموديل…'; try { await ensureWorker(); } catch { status.textContent = 'الموديل مش جاهز؛ هنسجّل بس وتراجع بنفسك.'; } }
      const useAuto = auto && !!workerReady;
      sess = new Session({
        auto: useAuto,
        onBusy: n => { if (useAuto && S.when === 'ayah') $('.tasmee-checking').hidden = n <= 0; },
        onVoice: () => { if (hintShown) { hintShown = false; $('[data-tasmee-hint]').hidden = true; } },
        onSilence: () => { if (useAuto && S.hint !== false && !hintShown) { hintShown = true; $('[data-tasmee-hint]').hidden = false; $('.tasmee-hint-word').textContent = ''; } }
      });
      panel.__tasmeeSession = sess; // للاختبارات
      if (useAuto && S.when === 'ayah') sess.onPart = () => showCompletedAyat();
      try { await sess.start(); }
      catch { toast('محتاجين إذن الميكروفون عشان نسجّل.'); sess = null; return; }
      card.classList.add('is-recording');
      $('[data-tasmee-start]').hidden = true; $('.tasmee-auto-toggle').hidden = true; $('.tasmee-dl-row').hidden = true; status.textContent = '';
      $('.tasmee-live').hidden = false;
      const t0 = performance.now();
      timer = setInterval(() => { $('.tasmee-time').textContent = mmss((performance.now() - t0) / 1000); }, 500);
    };

    async function showCompletedAyat() {
      if (!sess) return;
      try {
        revealLive(await call('judge', { keys, parts: sess.parts, opts: judgeOpts({ freeTail: true }) }));
      } catch { }
    }
    function revealLive(r) {
      {
        const box = $('.tasmee-ayah-notes'); let html = '';
        r.results.forEach((x, i) => {
          const next = r.results[i + 1];
          if (x.pending || !x.complete || shownAyat.has(x.key) || !next || next.pending) return; // الآية اللي لسه بتتقري ما تتحكمش
          shownAyat.add(x.key);
          html += liveAyahHtml(x);
        });
        if (html) { box.hidden = false; box.insertAdjacentHTML('beforeend', html); }
      }
    }
    panel.__tasmeeRevealLive = r => { revealLive(r); }; // للاختبارات

    // الآية بتظهر بنصها بعد ما تخلصها: الكلمات الصح عادي، واللي فيها ملاحظة (نسيتها/بدّلتها) بالأحمر. من غير صوت ولا popup.
    function liveAyahHtml(x) {
      const v = verses.find(y => y.key === x.key); if (!v) return '';
      const bad = new Set(x.remarks.filter(m => (m.key === x.key || !m.key) && m.severity !== 'khafi').map(m => m.word));
      let ew = -1;
      const body = String(v.text || '').trim().split(/\s+/).filter(Boolean).map(t => {
        if (!/[\u0621-\u064A\u0671]/.test(t)) return `<span class="tasmee-mark">${esc(t)}</span>`;
        ew++; return `<span class="tasmee-live-word${bad.has(ew) ? ' is-wrong' : ''}">${esc(t)}</span>`;
      }).join(' ');
      return `<p class="tasmee-ayah-note${x.skipped ? ' tasmee-ayah-skipped' : ''}" data-key="${x.key}"><span class="recite-ayah-num">${esc(x.key.split(':')[1])}</span> ${body} <small class="tasmee-live-sum">${x.skipped ? 'الآية دي اتقفزت' : x.remarks.length ? `${x.remarks.length} ملاحظة` : '✓'}</small></p>`;
    }

    $('[data-tasmee-hint]').onclick = async () => {
      if (!sess) return;
      $('.tasmee-hint-word').textContent = '…';
      await sess.flush();
      try {
        const p = await call('position', { keys, parts: sess.parts });
        const v = verses.find(x => x.key === p.key);
        const w = v ? engineWords(v.text)[p.word] : null;
        $('.tasmee-hint-word').textContent = p.done || !w ? 'خلصت المقطع ✓' : `الكلمة الجاية: ${w}`;
      } catch { $('.tasmee-hint-word').textContent = ''; }
    };

    $('[data-tasmee-stop]').onclick = async () => {
      if (!sess) return;
      clearInterval(timer); card.classList.remove('is-recording');
      $('.tasmee-live').hidden = true; $('.tasmee-checking').hidden = true; status.textContent = sess.auto ? 'بنراجع التسميع…' : '';
      const t0 = performance.now();
      const blob = await sess.stop();
      let results = null;
      if (sess.auto && !sess.error) {
        try {
          results = (await call('judge', { keys, parts: sess.parts, opts: judgeOpts() })).results;
          const audioSec = sess.parts.reduce((s, p) => s + (p.seconds || 0), 0), infMs = sess.parts.reduce((s, p) => s + (p.ms || 0), 0);
          if (audioSec > 2) { S.msPerSec = Math.round(infMs / audioSec); if (S.msPerSec > 350) S.slowDevice = true; save(); }
        } catch { results = null; }
      }
      const waitMs = Math.round(performance.now() - t0);
      if (blob && blob.size) saveRecording({ id: 'rec-' + Date.now(), createdAt: Date.now(), label: `${keys[0]}–${keys[keys.length - 1]}`, mime: blob.type, size: blob.size, blob }).catch(() => {});
      status.textContent = '';
      renderReview({ blob, results, noisy: sess.noisy(), waitMs, failed: sess.auto && !results });
      $('[data-tasmee-start]').hidden = false; $('[data-tasmee-start]').textContent = '🎙 سمّع تاني';
      modelState().then(syncModelUi);
      panel.dispatchEvent(new CustomEvent('tasmee-done', { bubbles: true, detail: { results, waitMs } }));
      sess = null;
    };

    function judgeOpts(extra = {}) { return { level: effectiveLevel(), overrides: S.overrides || {}, ...extra }; }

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

    function renderReview({ blob, results, noisy, waitMs, failed }) {
      const box = $('.tasmee-review'); counted = new Set();
      const url = blob ? URL.createObjectURL(blob) : null;
      const byKey = new Map((results || []).map(r => [r.key, r]));
      const remarkAt = new Map();
      (results || []).forEach(r => r.remarks.forEach(m => remarkAt.set(`${m.key}:${m.word}`, m)));
      const countsAsMistake = m => m.severity === 'hifz' || m.severity === 'jali';
      const lvl = effectiveLevel();
      const allRemarks = (results || []).flatMap(r => r.remarks);
      box.innerHTML = `${url ? `<audio class="tasmee-audio" controls src="${url}"></audio>` : '<p class="muted">التسجيل الصوتي مش متاح على المتصفح ده، بس تقدر تعلّم غلطاتك.</p>'}
        ${results ? `<div class="tasmee-summary">${allRemarks.length ? `التسميع التلقائي لقى ${allRemarks.length} ملاحظة${lvl === 'c' ? ' (فيها تجويد تجريبي)' : ''}. لو حاجة منهم غلط دوس «أنا قلتها صح».` : 'التسميع التلقائي ما لقاش ملاحظات ✓'}</div><p class="tasmee-disclaimer">${DISCLAIMER_1}<br>${DISCLAIMER_2}</p>` : ''}
        ${failed ? '<p class="muted">التصحيح التلقائي ما اشتغلش المرة دي، فراجع بنفسك.</p>' : ''}
        ${noisy ? '<p class="tasmee-noise">المكان شكله فيه دوشة شوية، فالتصحيح التلقائي ممكن يغلط أكتر. لو تقدر، جرّب مكان أهدى المرة الجاية.</p>' : ''}
        <p class="muted tasmee-self-help">اسمع تسجيلك والنص قدامك، ودوس على أي كلمة غلطت فيها عشان تتعلّم بالأحمر على المصحف وتتعدّ في الغلطات.</p>
        <div class="tasmee-text">${verses.map(v => {
          const toks = String(v.text || '').trim().split(/\s+/).filter(Boolean); let ew = -1;
          const r = byKey.get(v.key);
          return `<p class="${r?.skipped ? 'tasmee-ayah-skipped' : ''}"><span class="recite-ayah-num">${v.a}</span> ${toks.map((t, i) => {
            const isWord = /[\u0621-\u064A\u0671]/.test(t); if (isWord) ew++;
            const m = isWord ? remarkAt.get(`${v.key}:${ew}`) : null;
            const red = redWords().some(x => Number(x.s) === v.s && Number(x.a) === v.a && Number(x.wordIdx) === i + 1);
            return isWord ? `<span class="tasmee-word ${m ? 'has-remark sev-' + m.severity : ''} ${red ? 'is-red' : ''}" data-key="${v.key}" data-app="${i + 1}" data-ew="${ew}">${esc(t)}</span>` : `<span class="tasmee-mark">${esc(t)}</span>`;
          }).join(' ')}</p>`;
        }).join('')}</div>
        ${allRemarks.length ? `<ul class="tasmee-remarks">${allRemarks.map((m, i) => {
          const v = verses.find(x => x.key === m.key); const w = v ? engineWords(v.text)[m.word] : '';
          return `<li class="sev-${m.severity}" data-i="${i}"><span><b>آية ${esc(m.key.split(':')[1])}</b> · ﴿${esc(w || '')}﴾ — ${esc(m.msg)}${m.severity === 'khafi' ? ' <small class="exp-tag">تجريبي</small>' : ''}</span><button type="button" class="btn tasmee-override" data-i="${i}">أنا قلتها صح</button></li>`;
        }).join('')}</ul>` : ''}`;
      box.hidden = false;
      // الملاحظات اللي بتتحسب (الحفظ + اللحن الجلي) بتتعلّم بالأحمر وتتعدّ في الغلطات زي ما تكون علّمتها بنفسك
      const marks = new Map();
      allRemarks.forEach((m, i) => {
        if (!countsAsMistake(m)) return;
        const v = verses.find(x => x.key === m.key); if (!v) return;
        const appIdx = E().appWordIndex(v.text, m.word);
        const mk = markWord(v, appIdx, engineWords(v.text)[m.word] || ''); if (mk) marks.set(i, mk);
        box.querySelector(`.tasmee-word[data-key="${m.key}"][data-ew="${m.word}"]`)?.classList.add('is-red');
      });
      box.querySelectorAll('.tasmee-override').forEach(btn => btn.onclick = () => {
        const i = Number(btn.dataset.i), m = allRemarks[i];
        const k = `${m.key}:${m.word}`; S.overrides = S.overrides || {}; S.overrides[k] = (S.overrides[k] || 0) + 1; save();
        if (marks.has(i)) { const v = verses.find(x => x.key === m.key); unmarkWord(marks.get(i), `${m.key}:${E().appWordIndex(v.text, m.word)}`); marks.delete(i); box.querySelector(`.tasmee-word[data-key="${m.key}"][data-ew="${m.word}"]`)?.classList.remove('is-red'); }
        const li = btn.closest('li'); li.classList.add('is-overridden'); btn.replaceWith(Object.assign(document.createElement('small'), { textContent: 'اتلغت ✓' }));
      });
      box.querySelectorAll('.tasmee-word').forEach(el => el.onclick = () => {
        const v = verses.find(x => x.key === el.dataset.key); const appIdx = Number(el.dataset.app);
        const ex = redWords().find(r => Number(r.s) === v.s && Number(r.a) === v.a && Number(r.wordIdx) === appIdx);
        if (ex) { window.RAFIQ_MEM?.removeRedWord?.(ex.id); el.classList.remove('is-red'); if (counted.delete(`${v.key}:${appIdx}`)) onMistakes?.(-1); onChange?.(); }
        else { markWord(v, appIdx, el.textContent); el.classList.add('is-red'); }
      });
    }
  }

  // ── كارت الإعدادات ──
  async function renderSettings() {
    const card = document.getElementById('tasmeeSettings'); if (!card) return;
    const st = await modelState(); const use = await recordingsUsage();
    const weak = weakDevice();
    const lv = S.level;
    card.querySelector('#tasmeeModelState').innerHTML = st.ready
      ? `<span class="offline-status-pill ok">✓ الموديل جاهز وشغال من غير نت</span> <button type="button" class="btn" id="tasmeeDeleteModel">امسح الموديل</button>`
      : `<button type="button" class="btn primary" id="tasmeeDownload">حمّل موديل التسميع (حوالي ${MODEL_MB + 11} ميجا، مرة واحدة)</button><span class="tasmee-progress" id="tasmeeProgress"></span>`;
    card.querySelectorAll('input[name="tasmeeLevel"]').forEach(r => { r.checked = r.value === lv; });
    const c = card.querySelector('input[name="tasmeeLevel"][value="c"]');
    if (c) { c.disabled = weak; card.querySelector('#tasmeeLevelCNote').textContent = weak ? 'اتقفل تلقائيًا لأن الجهاز ده بطيء شوية على التجويد؛ هيشتغل بالمستوى ب.' : ''; }
    card.querySelectorAll('input[name="tasmeeWhen"]').forEach(r => { r.checked = r.value === S.when; });
    card.querySelector('#tasmeeHintToggle').checked = S.hint !== false;
    const ov = Object.keys(S.overrides || {}).length;
    card.querySelector('#tasmeeOverrides').textContent = ov ? `${ov} كلمة اتلغت ملاحظاتها («أنا قلتها صح»)` : 'مفيش كلمات ملغية';
    card.querySelector('#tasmeeRecUsage').textContent = use.count ? `${use.count} تسجيل · ${mb(use.bytes)} ميجا` : 'مفيش تسجيلات';
    card.querySelector('#tasmeeDownload')?.addEventListener('click', async () => {
      const prog = card.querySelector('#tasmeeProgress');
      const ok = await downloadModel(p => { prog.textContent = `${Math.round(p * 100)}%`; });
      if (ok) toast('موديل التسميع اتحمّل ✓ وبقى شغال من غير نت.');
      renderSettings();
    });
    card.querySelector('#tasmeeDeleteModel')?.addEventListener('click', async () => { await deleteModel(); toast('اتمسح موديل التسميع.'); renderSettings(); });
  }
  function bindSettings() {
    const card = document.getElementById('tasmeeSettings'); if (!card) return;
    card.querySelectorAll('input[name="tasmeeLevel"]').forEach(r => r.onchange = () => { S.level = r.value; save(); });
    card.querySelectorAll('input[name="tasmeeWhen"]').forEach(r => r.onchange = () => { S.when = r.value; save(); });
    card.querySelector('#tasmeeHintToggle').onchange = e => { S.hint = e.target.checked; save(); };
    card.querySelector('#tasmeeClearRecs').onclick = async () => { await clearRecordings().catch(() => {}); toast('اتمسحت كل التسجيلات.'); renderSettings(); };
    card.querySelector('#tasmeeClearOverrides').onclick = () => { S.overrides = {}; save(); renderSettings(); };
    renderSettings();
  }
  window.addEventListener('rafiq-view-change', e => { if (e.detail?.view === 'settings') renderSettings(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindSettings, { once: true }); else bindSettings();
  addEventListener('storage', e => { if (e.key === KEY) S = load(); });

  window.RAFIQ_TASMEE = {
    attach, modelState, downloadModel, deleteModel, recordingsUsage, clearRecordings,
    getSettings: () => JSON.parse(JSON.stringify(S)),
    setSettings: (patch = {}) => { S = { ...S, ...patch }; save(); renderSettings(); },
    effectiveLevel, MODEL_URL, DISCLAIMERS: [DISCLAIMER_1, DISCLAIMER_2],
    // للاختبارات: نفس مسار الـ Worker على PCM جاهز (16 kHz) من غير ميكروفون
    async analyzePcm(pcm, range, opts = {}) {
      await ensureWorker();
      const keys = versesOf(range).map(v => v.key), parts = [];
      for (const [a, z] of E().chunkPcm(pcm)) { const c = pcm.slice(a, z); parts.push(await call('infer', { pcm: c, offset: a / 16000 }, [c.buffer])); }
      return (await call('judge', { keys, parts, opts: { level: effectiveLevel(), overrides: S.overrides || {}, ...opts } })).results;
    },
    _resetWorker: () => { worker?.terminate(); worker = null; workerReady = null; }
  };
})();
