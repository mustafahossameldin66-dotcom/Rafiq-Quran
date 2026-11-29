import fs from 'node:fs';
import path from 'node:path';
import { ROOT, freshPage, finishOnboarding, goto, installClock } from './lib.mjs';
export const name = 'stage 9: voice tasmee\' (9أ record & self-mark, 9ب on-device auto tasmee\' with a mock model, levels, overrides, offline)';

// The real model (23 MB, Hugging Face) can't load in this offline runner, so the worker gets a tiny mock model
// ("RAFIQMOCK" + JSON) that returns a fixed phonetic script. Everything else is real: fake microphone (Chromium
// flags in lib.mjs), MediaRecorder, IndexedDB, the Web Worker, alignment and judging (js/tasmee-engine.js).
// Optional: TASMEE_MODEL_PATH=/path/model-int8.onnx TASMEE_CLIP=/path/002004.wav runs the REAL model in Chromium.

const openRecite = async page => {
  await goto(page, 'home');
  await page.click('#todayFocusStart');
  await page.waitForTimeout(400);
  await page.click('.mem-session-task [data-action="recite"]');
  await page.waitForTimeout(500);
};
const closeRecite = async page => {
  await page.click('.mem-recite-card .mem-modal-close').catch(() => {});
  await page.click('.mem-session-card .mem-modal-close').catch(() => {});
  await page.waitForTimeout(200);
};
const mistakes = page => page.$eval('#reciteMistakesInput', el => Number(el.value)).catch(() => -1);

export async function run({ browser, url, check }) {
  // ── static: no browser speech recognition anywhere in the app ──
  const jsDir = path.join(ROOT, 'js');
  const offenders = fs.readdirSync(jsDir).filter(f => f.endsWith('.js')).filter(f => /(?:new\s+|window\.|self\.)\s*(?:webkit)?SpeechRecognition\b/.test(fs.readFileSync(path.join(jsDir, f), 'utf8')));
  check('No SpeechRecognition / webkitSpeechRecognition usage in js/', offenders.length === 0, offenders.join(','));
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  check('sw.js precaches tasmee scripts and serves vendor/ort + reference data cache-first',
    ['./js/tasmee-engine.js', './js/tasmee.js', './js/tasmee-worker.js'].every(f => sw.includes(`'${f}'`)) && sw.includes("'rafiq-tasmee-v1'") && sw.includes('/vendor/ort/'));
  check('onnxruntime-web wasm files are vendored locally (no CDN)', ['ort.wasm.min.js', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'].every(f => fs.existsSync(path.join(ROOT, 'vendor/ort', f))));

  const page = await freshPage(browser, url, { acceptDownloads: true });
  await page.context().addInitScript(() => {
    window.__speechUsed = 0;
    const Trap = function () { window.__speechUsed++; return {}; };
    window.SpeechRecognition = Trap; window.webkitSpeechRecognition = Trap;
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await finishOnboarding(page);
  const clock = await installClock(page);
  await clock.set(0);
  await page.evaluate(() => { window.RAFIQ_MEM.addPrior(1, 1, 1, 7); });
  await page.waitForTimeout(300);

  // ── settings card ──
  await goto(page, 'settings');
  await page.waitForTimeout(400);
  const settingsTxt = await page.textContent('#tasmeeSettings').catch(() => '');
  check('Settings has the tasmee\' card with both fixed disclaimers',
    settingsTxt.includes('التسميع التلقائي أداة مساعدة، وممكن يغلط، ومش بديل عن الشيخ.') && settingsTxt.includes('ما ينفعش يتاخد كإجازة أو تقييم رسمي للتلاوة.'));
  check('Help lists the 3 model limits and the attributions (HisnLabs, Tarteel, obadx/muaalem, quran-transcript)',
    /رجالة كبار/.test(settingsTxt) && /المد 4 من المد 6/.test(settingsTxt) && /التقليل والإمالة/.test(settingsTxt)
    && ['HisnLabs', 'Tarteel', 'obadx/muaalem', 'quran-transcript'].every(s => settingsTxt.includes(s)));
  const lv = await page.evaluate(() => ({ checked: document.querySelector('input[name="tasmeeLevel"]:checked')?.value, cExp: /تجريبي/.test(document.querySelector('input[name="tasmeeLevel"][value="c"]')?.closest('label')?.textContent || ''), when: document.querySelector('input[name="tasmeeWhen"]:checked')?.value, hint: document.querySelector('#tasmeeHintToggle')?.checked }));
  check('Defaults: level أ, results ayah by ayah while reciting (since 29 Nov), hint toggle on; level ج labelled «تجريبي»', lv.checked === 'a' && lv.when === 'ayah' && lv.hint === true && lv.cExp, JSON.stringify(lv));
  check('Model not downloaded yet → download button shown (no auto download)', Boolean(await page.$('#tasmeeDownload')));
  check('Recordings are documented as device-only (not in backup)', /على الجهاز ده بس، ومش بتدخل في النسخة الاحتياطية/.test(settingsTxt));

  // ── 9أ: record with hidden text, play back with the text, self-mark a word ──
  const requests = [];
  const origin = new URL(url).origin;
  page.on('request', r => { if (!r.url().startsWith(origin) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) requests.push(r.url()); });
  await openRecite(page);
  const hasBtn = await page.$('.mem-recite-card .tasmee-panel [data-tasmee-start]');
  check('Recitation modal shows «سمّع وسجّل»', Boolean(hasBtn) && /سمّع وسجّل/.test(await hasBtn.textContent()));
  const autoHidden = await page.$eval('.tasmee-auto-toggle', el => el.hidden);
  check('Without the model, auto-correction toggle is hidden (record & self-mark only)', autoHidden === true);
  const dlRow = await page.evaluate(() => { const r = document.querySelector('.tasmee-panel .tasmee-dl-row'); return { shown: r && !r.hidden, t: r?.querySelector('[data-tasmee-dl]')?.textContent || '' }; });
  check('Without the model, the tasmee panel itself offers «حمّل التصحيح التلقائي (23 ميجا، مرة واحدة)»', dlRow.shown && /حمّل التصحيح التلقائي/.test(dlRow.t) && /23 ميجا/.test(dlRow.t), JSON.stringify(dlRow));
  await page.click('[data-tasmee-start]');
  await page.waitForTimeout(2200);
  const live = await page.evaluate(() => ({ live: !document.querySelector('.tasmee-live').hidden, textHidden: document.querySelector('#reciteText')?.hidden !== false, rec: document.querySelector('.mem-recite-card').classList.contains('is-recording'), hint: document.querySelector('[data-tasmee-hint]').hidden }));
  check('While recording: timer shown, text hidden, no hint/interruption', live.live && live.textHidden && live.rec && live.hint, JSON.stringify(live));
  await page.click('[data-tasmee-stop]');
  await page.waitForTimeout(1200);
  const review = await page.evaluate(() => ({ audio: Boolean(document.querySelector('.tasmee-review audio')?.src), words: document.querySelectorAll('.tasmee-review .tasmee-word').length, summary: Boolean(document.querySelector('.tasmee-summary')) }));
  check('After recording: playback + full correct text with tappable words (no auto remarks without model)', review.audio && review.words > 20 && !review.summary, JSON.stringify(review));
  const m0 = await mistakes(page);
  await page.click('.tasmee-review .tasmee-word[data-key="1:3"][data-ew="0"]');
  await page.waitForTimeout(250);
  const self = await page.evaluate(() => ({ red: (window.RAFIQ_MEM.getData().redWords || []).some(r => r.s === 1 && r.a === 3 && r.wordIdx === 1), cls: document.querySelector('.tasmee-word[data-key="1:3"][data-ew="0"]').classList.contains('is-red') }));
  check('Tapping a word marks it red (red-word system) and counts a mistake', self.red && self.cls && (await mistakes(page)) === m0 + 1, JSON.stringify({ ...self, m0, m1: await mistakes(page) }));
  await page.click('.tasmee-review .tasmee-word[data-key="1:3"][data-ew="0"]');
  await page.waitForTimeout(250);
  const unself = await page.evaluate(() => (window.RAFIQ_MEM.getData().redWords || []).some(r => r.s === 1 && r.a === 3 && r.wordIdx === 1));
  check('Tapping it again unmarks it and gives the mistake back', !unself && (await mistakes(page)) === m0);
  await page.waitForTimeout(500);
  const usage = await page.evaluate(() => window.RAFIQ_TASMEE.recordingsUsage());
  check('Recording saved on the device (IndexedDB rafiq-recordings) with its size', usage.count === 1 && usage.bytes > 0, JSON.stringify(usage));
  await closeRecite(page);

  // ── 9ب with the mock model ──
  // Expected phonetic script of the session's segment with one word dropped (2nd word of the 2nd ayah).
  const setMock = async ({ drop = null, sub = null, prob = 0.99 } = {}) => page.evaluate(async ({ drop, sub, prob }) => {
    const E = window.RAFIQ_TASMEE_ENGINE;
    window.__refs = window.__refs || (await (await fetch('data/tasmee-ref-hafs.json')).json()).ayat;
    const keys = (window.__mockKeys || ['1:1', '1:2', '1:3', '1:4', '1:5', '1:6', '1:7']);
    let script = '';
    for (const k of keys) {
      const ref = E.refFromEntry(window.__refs[k]); const ph = ref.phonemes.slice();
      if (drop && drop[0] === k) { const [s, e] = ref.spans[drop[1]]; ph.splice(s, e - s); }
      script += ph.join('');
    }
    window.RAFIQ_TASMEE._resetWorker();
    window.__RAFIQ_TASMEE_MODEL_BYTES = new TextEncoder().encode('RAFIQMOCK' + JSON.stringify({ script, rest: '', prob })).buffer;
  }, { drop, sub, prob });

  await openRecite(page);
  const keys = await page.$eval('.tasmee-panel', el => el.dataset.keys.split(','));
  await closeRecite(page);
  await page.evaluate(k => { window.__mockKeys = k; }, keys);
  const dropKey = keys[1] || keys[0];
  await setMock({ drop: [dropKey, 1] });
  await page.evaluate(() => window.RAFIQ_TASMEE.setSettings({ when: 'segment' })); // الفلو ده بيختبر «بعد المقطع كله»
  await openRecite(page);
  const autoOn = await page.evaluate(() => !document.querySelector('.tasmee-auto-toggle').hidden && document.querySelector('[data-tasmee-auto]').checked);
  check('With the model ready, auto-correction is on by default', autoOn);
  requests.length = 0;
  const mBefore = await mistakes(page);
  await page.click('[data-tasmee-start]');
  await page.waitForTimeout(2500);
  // quiet hint after silence (simulated) — never reveals anything until tapped
  await page.evaluate(() => document.querySelector('.tasmee-panel').__tasmeeSession.onSilence());
  const hintState = await page.evaluate(() => ({ shown: !document.querySelector('[data-tasmee-hint]').hidden, word: document.querySelector('.tasmee-hint-word').textContent }));
  check('After 5s silence only a quiet «محتاج تلميح؟» appears, revealing nothing', hintState.shown && hintState.word === '', JSON.stringify(hintState));
  await page.click('[data-tasmee-hint]');
  await page.waitForTimeout(1500);
  const hintWord = await page.textContent('.tasmee-hint-word');
  check('Tapping the hint reveals the next expected word', /الكلمة الجاية:|خلصت المقطع/.test(hintWord || ''), hintWord);
  const doneP = page.evaluate(() => new Promise(r => document.addEventListener('tasmee-done', e => r(e.detail), { once: true })));
  await page.click('[data-tasmee-stop]');
  const done = await Promise.race([doneP, page.waitForTimeout(15000).then(() => null)]);
  await page.waitForTimeout(300);
  const auto = await page.evaluate(k => ({
    remarks: [...document.querySelectorAll('.tasmee-remarks li')].map(li => li.textContent),
    red: (window.RAFIQ_MEM.getData().redWords || []).filter(r => `${r.s}:${r.a}` === k).map(r => r.wordIdx),
    disc: document.querySelector('.tasmee-review .tasmee-disclaimer')?.textContent || ''
  }), dropKey);
  const expectApp = await page.evaluate(k => { const [s, a] = k.split(':').map(Number); return window.RAFIQ_TASMEE_ENGINE.appWordIndex(window.RAFIQ_QURAN[s - 1].verses[a - 1].text, 1); }, dropKey);
  check('Results appear only after the whole segment, with the missing word remark', Boolean(done && done.results) && auto.remarks.length === 1 && /نسيت الكلمة دي/.test(auto.remarks[0]), JSON.stringify(auto.remarks));
  check('Missing word goes to the red-word system and the mistake counter', auto.red.includes(expectApp) && (await mistakes(page)) === mBefore + 1, JSON.stringify({ red: auto.red, expectApp, m: await mistakes(page) }));
  check('Review shows both fixed disclaimers', auto.disc.includes('ومش بديل عن الشيخ') && auto.disc.includes('إجازة أو تقييم رسمي'));
  // api.quranpedia.net = the existing page-meanings layer (stage 5) prefetching for the open session; not tasmee'.
  const tasmeeReqs = requests.filter(u => !u.startsWith('https://api.quranpedia.net/'));
  check('No network request leaves the device during recitation & judging', tasmeeReqs.length === 0, tasmeeReqs.slice(0, 3).join(' '));
  check('Browser SpeechRecognition never constructed', (await page.evaluate(() => window.__speechUsed)) === 0);

  await page.click('.tasmee-override');
  await page.waitForTimeout(300);
  const ov = await page.evaluate(k => ({ red: (window.RAFIQ_MEM.getData().redWords || []).filter(r => `${r.s}:${r.a}` === k).length, o: window.RAFIQ_TASMEE.getSettings().overrides, li: document.querySelector('.tasmee-remarks li').classList.contains('is-overridden') }), dropKey);
  check('«أنا قلتها صح» removes the red word, gives the mistake back and stores the override on the device', ov.red === 0 && ov.li && ov.o[`${dropKey}:1`] === 1 && (await mistakes(page)) === mBefore, JSON.stringify(ov));
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('rafiq-tasmee-v1') || '{}'));
  check('Overrides persist in localStorage rafiq-tasmee-v1', stored.overrides?.[`${dropKey}:1`] === 1);
  await closeRecite(page);

  // ── engine checks (levels, threshold raise, skipped ayah, per-ayah mode) on the real reference data ──
  const eng = await page.evaluate(async () => {
    const E = window.RAFIQ_TASMEE_ENGINE;
    const refs = window.__refs;
    const ref = E.refFromEntry(refs['1:2']);
    const ph = ref.phonemes.slice(); const [s0, e0] = ref.spans[0];
    const hi = ph.findIndex((c, i) => i >= s0 && i < e0 && c === 'ح'); ph[hi] = 'ه';
    const heard = ph.join(''), n = ph.length;
    const part = { heard, probs: Array(n).fill(0.9), times: Array.from({ length: n + 1 }, (_, i) => i * 0.06) };
    const a = E.judgeAyah('1:2', ref, part, { level: 'a' }).remarks.length;
    const b = E.judgeAyah('1:2', ref, part, { level: 'b' }).remarks.filter(r => r.word === 0 && r.severity === 'jali').length;
    const bOv = E.judgeAyah('1:2', ref, part, { level: 'b', overrides: { '1:2:0': 2 } }).remarks.filter(r => r.word === 0).length;
    const lowConf = E.judgeAyah('1:2', ref, { ...part, probs: Array(n).fill(0.6) }, { level: 'b' }).remarks.filter(r => r.word === 0).length;
    const ayat = ['1:1', '1:2', '1:3', '1:4', '1:5', '1:6', '1:7'].map(k => ({ key: k, ref: E.refFromEntry(refs[k]) }));
    const full = ayat.filter(x => x.key !== '1:4').map(x => x.ref.phonemes.join('')).join('');
    const mk = str => { const L = Array.from(str).length; return [{ heard: str, probs: Array(L).fill(0.99), times: Array.from({ length: L + 1 }, (_, i) => i * 0.06), offset: 0 }]; };
    const seg = E.judgeSegment(ayat, mk(full), { level: 'a' });
    const skipped = seg.find(r => r.key === '1:4');
    const others = seg.filter(r => r.key !== '1:4').reduce((s, r) => s + r.remarks.length, 0);
    const first3 = ayat.slice(0, 3).map(x => x.ref.phonemes.join('')).join('');
    const tail = E.judgeSegment(ayat, mk(first3), { level: 'a', freeTail: true });
    const clean = E.judgeSegment(ayat, mk(ayat.map(x => x.ref.phonemes.join('')).join('')), { level: 'c' }).reduce((s, r) => s + r.remarks.length, 0);
    return { a, b, bOv, lowConf, skipped: skipped?.skipped && skipped.remarks[0]?.type, others, pending: tail.filter(r => r.pending).length, firstOk: tail.slice(0, 3).every(r => !r.pending && !r.remarks.length), clean };
  });
  check('Level أ ignores a pronunciation slip; level ب reports it (لحن جلي)', eng.a === 0 && eng.b >= 1, JSON.stringify(eng));
  check('Strict confidence: a low-confidence slip is dropped', eng.lowConf === 0, JSON.stringify(eng));
  check('Repeated «أنا قلتها صح» raises that word\'s threshold (remark no longer shown)', eng.bOv === 0, JSON.stringify(eng));
  check('A skipped ayah is reported as «الآية دي اتقفزت», the rest stays clean', eng.skipped === 'ayah_skipped' && eng.others === 0, JSON.stringify(eng));
  check('Per-ayah mode: ayat not reached yet stay pending (judged only when finished)', eng.pending === 4 && eng.firstOk, JSON.stringify(eng));
  check('Exact recitation gives zero remarks even at level ج', eng.clean === 0, JSON.stringify(eng));

  // ── slow device → level ج auto-disabled ──
  await page.evaluate(() => window.RAFIQ_TASMEE.setSettings({ level: 'c', slowDevice: true }));
  await goto(page, 'settings');
  await page.waitForTimeout(500);
  const slow = await page.evaluate(() => ({ eff: window.RAFIQ_TASMEE.effectiveLevel(), dis: document.querySelector('input[name="tasmeeLevel"][value="c"]').disabled, note: document.querySelector('#tasmeeLevelCNote').textContent }));
  check('On a slow device level ج is disabled automatically with an explanation (runs as ب)', slow.eff === 'b' && slow.dis && /اتقفل تلقائيًا/.test(slow.note), JSON.stringify(slow));
  await page.evaluate(() => window.RAFIQ_TASMEE.setSettings({ level: 'a', slowDevice: false }));

  // ── storage shown + clear all in one tap ──
  await page.waitForTimeout(400);
  const usageTxt = await page.textContent('#tasmeeRecUsage');
  check('Settings shows recordings count and storage used', /تسجيل · [0-9.]+ ميجا/.test(usageTxt || ''), usageTxt);
  await page.click('#tasmeeClearRecs');
  await page.waitForTimeout(600);
  const after = await page.evaluate(() => window.RAFIQ_TASMEE.recordingsUsage());
  check('«امسح كل التسجيلات» deletes every recording in one tap', after.count === 0 && /مفيش تسجيلات/.test(await page.textContent('#tasmeeRecUsage')), JSON.stringify(after));

  // ── backup includes settings/overrides ──
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.querySelector('#exportData').click())]);
  const backup = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  check('Backup export includes tasmee\' settings and overrides', backup.localStorage?.['rafiq-tasmee-v1']?.overrides?.[`${dropKey}:1`] === 1);

  // ── Western digits in the new UI ──
  const easternDigits = await page.evaluate(() => /[٠-٩]/.test(document.querySelector('#tasmeeSettings').textContent));
  check('Tasmee\' UI uses Western digits only', !easternDigits);
  check('No uncaught JS errors', page.jsErrors.length === 0, page.jsErrors.slice(0, 3).join(' | '));
  await page.context().close();

  // ── optional: the REAL model in Chromium (vendored onnxruntime-web, Web Worker) ──
  const MP = process.env.TASMEE_MODEL_PATH, CLIP = process.env.TASMEE_CLIP;
  if (MP && fs.existsSync(MP) && CLIP && fs.existsSync(CLIP)) {
    const p2 = await freshPage(browser, url);
    await finishOnboarding(p2);
    const modelUrl = await p2.evaluate(() => window.RAFIQ_TASMEE.MODEL_URL);
    await p2.route(modelUrl, r => r.fulfill({ status: 200, body: fs.readFileSync(MP), headers: { 'content-type': 'application/octet-stream', 'access-control-allow-origin': '*' } }));
    const okDl = await p2.evaluate(() => window.RAFIQ_TASMEE.downloadModel());
    const st = await p2.evaluate(() => window.RAFIQ_TASMEE.modelState());
    check('[real model] download → cached in Cache Storage → ready', okDl === true && st.ready, JSON.stringify(st));
    const buf = fs.readFileSync(CLIP); const dataOff = buf.indexOf('data') + 8;
    const pcm = []; for (let i = dataOff; i + 1 < buf.length; i += 2) pcm.push(buf.readInt16LE(i) / 32768);
    const keyM = path.basename(CLIP).match(/(\d{3})(\d{3})\.wav$/); const s = Number(keyM[1]), a = Number(keyM[2]);
    const reqs = []; p2.on('request', r => { if (!r.url().startsWith(new URL(url).origin)) reqs.push(r.url()); });
    const t0 = Date.now();
    const res = await p2.evaluate(async ({ pcm, s, a }) => { const r = await window.RAFIQ_TASMEE.analyzePcm(Float32Array.from(pcm), { start: { s, a }, end: { s, a } }, { level: 'a' }); return r; }, { pcm, s, a });
    const ms = Date.now() - t0;
    check('[real model] correct recitation of ' + `${s}:${a}` + ' → 0 level-أ remarks, offline', res.length === 1 && res[0].remarks.length === 0 && reqs.length === 0, `${ms}ms ${JSON.stringify(res)}`);
    console.log(`    [real model] ${(pcm.length / 16000).toFixed(1)}s audio judged in ${ms} ms (incl. model init)`);
    await p2.context().close();
  }
}
