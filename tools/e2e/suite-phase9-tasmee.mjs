import fs from 'node:fs';
import path from 'node:path';
import { ROOT, freshPage, finishOnboarding, goto, installClock } from './lib.mjs';
export const name = 'stage 9أ: voice tasmee\' = record & self-mark only (9ب auto tasmee\' removed 29 Nov): no model/onnxruntime request, guidance links to مسبار القرآن / ترتيل, legacy cleanup keeps recordings';

// 29 نوفمبر (قرار مصطفى): التسميع الآلي على الجهاز (9ب) اتشال. اللي فاضل: «سمّع وسجّل» (ميكروفون وهمي من flags بتاعة
// Chromium في lib.mjs + MediaRecorder + IndexedDB حقيقيين) وتعليم الغلطات بالإيد.

const MISBAR = 'https://misbarquran.com/';
const TARTEEL = 'https://play.google.com/store/apps/details?id=com.mmmoussa.iqra';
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
const MODEL_RE = /huggingface|onnx|\/vendor\/ort\/|tasmee-ref-hafs|tasmee-worker|tasmee-engine/i;

export async function run({ browser, url, check }) {
  // ── static ──
  const jsDir = path.join(ROOT, 'js');
  const jsFiles = fs.readdirSync(jsDir).filter(f => f.endsWith('.js'));
  const offenders = jsFiles.filter(f => /(?:new\s+|window\.|self\.)\s*(?:webkit)?SpeechRecognition\b/.test(fs.readFileSync(path.join(jsDir, f), 'utf8')));
  check('No SpeechRecognition / webkitSpeechRecognition usage in js/', offenders.length === 0, offenders.join(','));
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const tas = fs.readFileSync(path.join(jsDir, 'tasmee.js'), 'utf8');
  check('sw.js no longer precaches/serves the model, onnxruntime or tasmee-engine/worker; old cache rafiq-tasmee-v1 is deleted on activate',
    !/tasmee-engine|tasmee-worker|vendor\/ort|tasmee-ref/.test(sw) && sw.includes("'./js/tasmee.js'") && /k==='rafiq-tasmee-v1'/.test(sw));
  check('index.html loads no tasmee-engine and has no model/level settings', !/tasmee-engine|tasmeeLevel|tasmeeModelState|huggingface/.test(html));
  const live = jsFiles.filter(f => !['tasmee-engine.js', 'tasmee-worker.js'].includes(f)).filter(f => /huggingface\.co|vendor\/ort|onnxruntime|RAFIQ_TASMEE_ENGINE/.test(fs.readFileSync(path.join(jsDir, f), 'utf8')));
  check('No live script references the model / onnxruntime', live.length === 0, live.join(','));
  check('tasmee.js has the official recommended-app links', tas.includes(MISBAR) && tas.includes(TARTEEL));

  // ── legacy user: had auto mode + cached model ──
  const page = await freshPage(browser, url, { acceptDownloads: true });
  const origin = new URL(url).origin;
  const modelReqs = [], extReqs = [];
  page.on('request', r => { const u = r.url(); if (MODEL_RE.test(u)) modelReqs.push(u); if (!u.startsWith(origin) && !u.startsWith('blob:') && !u.startsWith('data:') && r.method() !== 'GET') extReqs.push(r.method() + ' ' + u); /* التطبيق نفسه بيجيب خطوط/قايمة قراء (GET) — المهم إن التسجيل مايترفعش لأي مكان */ });
  await page.context().addInitScript(() => {
    window.__speechUsed = 0;
    const Trap = function () { window.__speechUsed++; return {}; };
    window.SpeechRecognition = Trap; window.webkitSpeechRecognition = Trap;
  });
  // حالة مستخدم قديم: إعدادات 9ب + كاش الموديل + تسجيل قديم
  await page.evaluate(async () => {
    localStorage.setItem('rafiq-tasmee-v1', JSON.stringify({ level: 'c', when: 'ayah', auto: true, overrides: { '1:1:1': 2 }, slowDevice: true, msPerSec: 400, liveV1: true }));
    const c = await caches.open('rafiq-tasmee-v1');
    await c.put('https://huggingface.co/Hisnlabs/tajweed-v2/resolve/x/onnx/model-int8.onnx', new Response(new Blob([new Uint8Array(1024)])));
    await new Promise((res, rej) => { const r = indexedDB.open('rafiq-recordings', 1); r.onupgradeneeded = () => r.result.createObjectStore('recs', { keyPath: 'id' }); r.onsuccess = () => { const d = r.result; const t = d.transaction('recs', 'readwrite'); t.objectStore('recs').put({ id: 'rec-old', createdAt: 1, label: 'old', mime: 'audio/webm', size: 4, blob: new Blob([new Uint8Array(4)]) }); t.oncomplete = () => { d.close(); res(); }; t.onerror = () => rej(t.error); }; r.onerror = () => rej(r.error); });
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await finishOnboarding(page);
  const mig = await page.evaluate(async () => {
    await window.RAFIQ_TASMEE.cleanupDone;
    const s = JSON.parse(localStorage.getItem('rafiq-tasmee-v1') || '{}');
    return { cache: await caches.has('rafiq-tasmee-v1'), keys: Object.keys(s), usage: await window.RAFIQ_TASMEE.recordingsUsage() };
  });
  check('Migration: old model cache deleted, old 9ب settings dropped, old recordings kept (no errors)', !mig.cache && !mig.keys.some(k => ['level', 'auto', 'overrides', 'when', 'slowDevice'].includes(k)) && mig.usage.count === 1 && page.jsErrors.length === 0, JSON.stringify(mig));
  const clock = await installClock(page);
  await clock.set(0);
  await page.evaluate(() => { window.RAFIQ_MEM.addPrior(1, 1, 1, 7); });
  await page.waitForTimeout(300);

  // ── settings card ──
  await goto(page, 'settings');
  await page.waitForTimeout(400);
  const st = await page.evaluate(() => {
    const c = document.getElementById('tasmeeSettings');
    const a = [...c.querySelectorAll('.tasmee-recommend a')].map(x => ({ h: x.href, t: x.textContent.trim(), tgt: x.target, rel: x.rel }));
    return { txt: c.textContent, a, dl: !!c.querySelector('#tasmeeDownload, [data-tasmee-dl], input[name="tasmeeLevel"]') };
  });
  check('Settings card: no model download / levels; guidance line with مسبار القرآن + ترتيل (new tab, noopener)',
    !st.dl && /للتسميع الآلي بالذكاء الاصطناعي ننصح بـ/.test(st.txt) && st.a.length === 2 && st.a[0].h === MISBAR && st.a[1].h === TARTEEL && st.a.every(x => x.tgt === '_blank' && /noopener/.test(x.rel)), JSON.stringify(st.a));
  check('Recordings are documented as device-only (not in backup)', /على الجهاز ده بس، ومش بتدخل في النسخة الاحتياطية/.test(st.txt));

  // ── 9أ: record with hidden text, play back with the text, self-mark a word ──
  await openRecite(page);
  const panel = await page.evaluate(() => {
    const p = document.querySelector('.mem-recite-card .tasmee-panel');
    return { btn: p?.querySelector('[data-tasmee-start]')?.textContent || '', rec: p?.querySelector('.tasmee-recommend')?.textContent || '', links: [...(p?.querySelectorAll('.tasmee-recommend a') || [])].map(a => a.href), auto: !!p?.querySelector('[data-tasmee-auto], [data-tasmee-dl], .tasmee-checking, [data-tasmee-hint]') };
  });
  check('Recitation modal: «سمّع وسجّل» + the calm guidance line with both links; no auto-mode / download / «بيراجع الآية…» UI',
    /سمّع وسجّل/.test(panel.btn) && /مسبار القرآن/.test(panel.rec) && /ترتيل/.test(panel.rec) && panel.links[0] === MISBAR && panel.links[1] === TARTEEL && !panel.auto, JSON.stringify(panel));
  await page.click('[data-tasmee-start]');
  await page.waitForTimeout(2200);
  const lv = await page.evaluate(() => ({ live: !document.querySelector('.tasmee-live').hidden, textHidden: document.querySelector('#reciteText')?.hidden !== false, rec: document.querySelector('.mem-recite-card').classList.contains('is-recording') }));
  check('While recording: timer shown, text hidden', lv.live && lv.textHidden && lv.rec, JSON.stringify(lv));
  await page.click('[data-tasmee-stop]');
  await page.waitForTimeout(1200);
  const review = await page.evaluate(() => ({ audio: Boolean(document.querySelector('.tasmee-review audio')?.src), words: document.querySelectorAll('.tasmee-review .tasmee-word').length }));
  check('After recording: playback + full text with tappable words', review.audio && review.words > 20, JSON.stringify(review));
  const m0 = await mistakes(page);
  const W = '.tasmee-review .tasmee-word[data-key="1:3"][data-app="1"]';
  await page.click(W);
  await page.waitForTimeout(250);
  const self = await page.evaluate(w => ({ red: (window.RAFIQ_MEM.getData().redWords || []).some(r => r.s === 1 && r.a === 3 && r.wordIdx === 1), cls: document.querySelector(w).classList.contains('is-red') }), W);
  check('Tapping a word marks it red (red-word system) and counts a mistake', self.red && self.cls && (await mistakes(page)) === m0 + 1, JSON.stringify({ ...self, m0, m1: await mistakes(page) }));
  await page.click(W);
  await page.waitForTimeout(250);
  const unself = await page.evaluate(() => (window.RAFIQ_MEM.getData().redWords || []).some(r => r.s === 1 && r.a === 3 && r.wordIdx === 1));
  check('Tapping it again unmarks it and gives the mistake back', !unself && (await mistakes(page)) === m0);
  await page.waitForTimeout(500);
  const usage = await page.evaluate(() => window.RAFIQ_TASMEE.recordingsUsage());
  check('Recording saved on the device (old one kept + new one)', usage.count === 2 && usage.bytes > 4, JSON.stringify(usage));
  await closeRecite(page);

  check('No model / onnxruntime / reference-data request at any point', modelReqs.length === 0, modelReqs.slice(0, 3).join(' '));
  check('The recording never leaves the device: no upload (POST/PUT) to any server during record & self-mark', extReqs.length === 0, extReqs.slice(0, 3).join(' '));
  check('Browser SpeechRecognition never constructed', (await page.evaluate(() => window.__speechUsed)) === 0);

  // ── storage shown + clear all in one tap ──
  await goto(page, 'settings');
  await page.waitForTimeout(400);
  const usageTxt = await page.textContent('#tasmeeRecUsage');
  check('Settings shows recordings count and storage used', /تسجيل · [0-9.]+ ميجا/.test(usageTxt || ''), usageTxt);
  await page.click('#tasmeeClearRecs');
  await page.waitForTimeout(600);
  const after = await page.evaluate(() => window.RAFIQ_TASMEE.recordingsUsage());
  check('«امسح كل التسجيلات» deletes every recording in one tap', after.count === 0 && /مفيش تسجيلات/.test(await page.textContent('#tasmeeRecUsage')), JSON.stringify(after));

  // ── offline: guidance is just text, nothing breaks ──
  await page.context().setOffline(true);
  await openRecite(page);
  const off = await page.evaluate(() => /مسبار القرآن/.test(document.querySelector('.tasmee-panel .tasmee-recommend')?.textContent || '') && !!document.querySelector('.tasmee-panel [data-tasmee-start]'));
  check('Offline: recording panel + guidance line still render', off);
  await closeRecite(page);
  await page.context().setOffline(false);

  const easternDigits = await page.evaluate(() => /[٠-٩]/.test(document.querySelector('#tasmeeSettings').textContent));
  check('Tasmee\' UI uses Western digits only', !easternDigits);
  check('No uncaught JS errors', page.jsErrors.length === 0, page.jsErrors.slice(0, 3).join(' | '));
  await page.context().close();
}
