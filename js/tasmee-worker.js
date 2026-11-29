/* ═══════════════════════════════════════════════════════════════════════════════
   Web Worker بتاع التسميع التلقائي (المرحلة 9ب). الموديل بيشتغل هنا عشان الواجهة ما تتقلش.
   مفيش أي طلب شبكة لسيرفر خارجي من هنا: الموديل بيوصل كـ bytes من الصفحة (من الكاش)،
   وonnxruntime-web ومرجع الأصوات من ملفات التطبيق نفسه (vendor/ort و data/) واللي بيتحفظوا في الكاش.
   ═══════════════════════════════════════════════════════════════════════════════ */
/* global ort, RAFIQ_TASMEE_ENGINE */
'use strict';
importScripts('tasmee-engine.js');
const E = self.RAFIQ_TASMEE_ENGINE;
let session = null, mock = null, refs = null, vocab = E.VOCAB, riwaya = 0;

async function loadRefs(url) {
  if (refs) return refs;
  const res = await fetch(url);
  if (!res.ok) throw new Error('ref ' + res.status);
  refs = (await res.json()).ayat;
  return refs;
}

async function init({ modelBytes, ortBase, refUrl }) {
  const t0 = Date.now();
  await loadRefs(refUrl);
  const head = new TextDecoder().decode(new Uint8Array(modelBytes, 0, Math.min(16, modelBytes.byteLength)));
  if (head.startsWith('RAFIQMOCK')) { // للاختبارات بس (tools/e2e): موديل وهمي بيرجّع أصوات محددة مسبقًا
    mock = JSON.parse(new TextDecoder().decode(new Uint8Array(modelBytes).subarray(9)));
    mock.calls = 0;
    return { ready: true, mock: true, ms: Date.now() - t0 };
  }
  importScripts(ortBase + 'ort.wasm.min.js');
  ort.env.wasm.wasmPaths = ortBase;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  session = await ort.InferenceSession.create(new Uint8Array(modelBytes), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  return { ready: true, mock: false, ms: Date.now() - t0 };
}

async function infer({ pcm, offset }) {
  const t0 = Date.now();
  if (mock) {
    const script = mock.calls++ === 0 ? (mock.script || '') : (mock.rest || '');
    const n = Array.from(script).length, dur = pcm.length / E.SR;
    const times = Array.from({ length: n + 1 }, (_, i) => (i + 0.5) * dur / Math.max(1, n));
    return { heard: script, probs: Array(n).fill(mock.prob ?? 0.99), times, offset, ms: Date.now() - t0, seconds: dur };
  }
  const inp = E.prepareInput(pcm);
  const out = await session.run({
    mel: new ort.Tensor('float32', inp.mel, [1, 80, inp.frames]),
    riwaya: new ort.Tensor('int64', BigInt64Array.from([BigInt(riwaya)]), [1])
  });
  const lp = out.logprobs;
  const d = E.ctcDecode(lp.data, lp.dims[1], inp.seconds, vocab);
  return { ...d, offset, ms: Date.now() - t0, seconds: pcm.length / E.SR };
}

function ayatFor(keys) {
  return keys.filter(k => refs[k]).map(k => ({ key: k, ref: E.refFromEntry(refs[k]) }));
}

function position({ keys, parts }) {
  // فين المستخدم دلوقتي (للتلميح بس): أحسن بادئة من المتوقع تشرح اللي اتسمع
  const ayat = ayatFor(keys), h = E.mergeHeard(parts);
  const aligned = E.alignSegment(ayat, h, { freeTail: true });
  for (let k = 0; k < aligned.length; k++) {
    const a = aligned[k];
    if (a.pending || !a.complete) {
      if (a.pending) return { key: ayat[k].key, word: 0 };
      // جوه الآية: أول كلمة لسه ماتسمعتش
      const r = E.listen(ayat[k].ref, a.heard, {});
      const L = Array.from(a.heard).length;
      const w = ayat[k].ref.spans.findIndex(([s]) => r.boundaries[s] >= L);
      if (w >= 0) return { key: ayat[k].key, word: w };
      if (k + 1 < ayat.length) return { key: ayat[k + 1].key, word: 0 };
      return { key: ayat[k].key, word: -1, done: true };
    }
  }
  return { key: ayat.length ? ayat[ayat.length - 1].key : null, word: -1, done: true };
}

self.onmessage = async (ev) => {
  const { id, type, payload } = ev.data || {};
  try {
    let result;
    if (type === 'init') result = await init(payload);
    else if (type === 'infer') result = await infer(payload);
    else if (type === 'judge') {
      const ayat = ayatFor(payload.keys);
      result = { results: E.judgeSegment(ayat, payload.parts, payload.opts || {}), missingRefs: payload.keys.filter(k => !refs[k]) };
    } else if (type === 'position') result = position(payload);
    else if (type === 'expected') result = { has: payload.keys.map(k => !!refs[k]) };
    else throw new Error('unknown ' + type);
    self.postMessage({ id, ok: true, result });
  } catch (e) {
    self.postMessage({ id, ok: false, error: String(e && e.message || e) });
  }
};
