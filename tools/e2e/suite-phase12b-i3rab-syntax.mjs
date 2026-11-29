import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT, freshPage, finishOnboarding, goto, installClock } from './lib.mjs';
export const name = 'stage 12b: the 10 sentence-role lessons (المبتدأ، ظننت، التوكيد، البدل، المصدر، الحال، التمييز، لا، المفعول لأجله، المفعول معه) from «The Quranic Treebank» checked with MASAQ + العكبري: every lesson has data, ≥10 whole-Quran examples where the sources agree, per-lesson source line, «فيه أوجه تانية» never quizzed, quiz accepts right / rejects wrong, examples spread over the whole Quran, sources in the footer, offline';

const NEW = ['mubtada', 'zanna', 'tawkid', 'badal', 'masdar', 'hal', 'tamyiz', 'la', 'ajlih', 'ma3ah'];
// Well-known positions, checked against the overlay built from the sources (not written by hand into the app data).
const FIX = [
  ['hal', '19:12:7', 'حال'], ['tawkid', '2:31:4', 'توكيد'], ['ajlih', '2:207:6', 'مفعول لأجله'], ['la', '2:2:3', '«لا» النافية للجنس'],
  ['tamyiz', '54:12:3', 'تمييز'], ['badal', '1:7:1', 'بدل'], ['masdar', '37:180:1', 'مفعول مطلق'], ['mubtada', '112:1:2', 'مبتدأ'],
  ['zanna', '18:50:16', 'من «ظننت وأخواتها»'],
];

export async function run({ browser, url, check }) {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'i3rab-qac-v1.json'), 'utf8'));
  const ov = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'tools', 'data-src', 'i3rab-syntax-overlay.json.gz'))).toString('utf8'));
  const fl = data.meta.flags;
  const info = (s, a, w) => { const c = data.combos[data.surahs[s]?.[a - 1]?.[w - 1]]; return c && { label: data.labels[c[0]], bits: c[1], amb: c[2] === 1, ambBits: c[3] || 0 }; };
  const bit = f => 1 << fl.indexOf(f);
  check('No lesson is left without data (every lesson has a flag)', data.lessons.every(l => l.flag), data.lessons.filter(l => !l.flag).map(l => l.id).join(','));
  check('Flags fit a 32-bit mask', fl.length <= 30, String(fl.length));
  check('Data names the Treebank (NoorBayan, MIT), MASAQ (DOI, CC BY 3.0) and العكبري «التبيان»', data.meta.syntax?.license === 'MIT' && /NoorBayan/.test(data.meta.syntax.url) && data.meta.syntax.check?.doi === '10.17632/9yvrzxktmr.6' && /CC BY 3.0/.test(data.meta.syntax.check.license) && /التبيان/.test(data.meta.syntax.akbari?.name));
  // per lesson: whole-Quran counts
  const cnt = Object.fromEntries(NEW.map(f => [f, { ok: 0, amb: 0, surahs: new Set() }]));
  for (const [s, rows] of Object.entries(data.surahs)) rows.forEach((row, ai) => Array.isArray(row) && row.forEach((ci, wi) => {
    const c = data.combos[ci];
    for (const f of NEW) if (c[1] & bit(f)) { const amb = c[2] === 1 || ((c[3] || 0) & bit(f)); amb ? cnt[f].amb++ : (cnt[f].ok++, cnt[f].surahs.add(s)); }
  }));
  const quizable = NEW.filter(f => f !== 'ma3ah');
  check('Each new lesson (except المفعول معه) has ≥10 quiz-eligible examples, from ≥5 different surahs', quizable.every(f => cnt[f].ok >= 10 && cnt[f].surahs.size >= 5), JSON.stringify(Object.fromEntries(NEW.map(f => [f, [cnt[f].ok, cnt[f].amb, cnt[f].surahs.size]]))));
  check('«المفعول معه»: every example is «فيه أوجه تانية» (the Treebank reads them as عطف) → shown, quizable=false', cnt.ma3ah.ok === 0 && cnt.ma3ah.amb > 0 && data.lessons.find(l => l.id === 'ma3ah').quizable === false);
  // overlay ↔ app data agree: confirmed rows are targets without amb, other rows never quiz targets
  let mism = [];
  for (const f of NEW) for (const [s, a, w, st] of ov.flags[f].rows) {
    if (data.meta.excludedAyahs.includes(`${s}:${a}`)) continue;
    const i = info(s, a, w); if (!i) { mism.push([f, s, a, w, 'missing']); continue; }
    const target = !!(i.bits & bit(f)), amb = i.amb || !!(i.ambBits & bit(f));
    if (st === 0 && !(target && !amb)) mism.push([f, s, a, w, st]);
    if (st !== 0 && !amb) mism.push([f, s, a, w, st]);
  }
  check('Every word where the sources disagree (Treebank-only, MASAQ-only, or العكبري lists أوجه) is «فيه أوجه تانية» for that lesson; every agreed word is a target', mism.length === 0, JSON.stringify(mism.slice(0, 5)));
  const bad = FIX.filter(([f, loc, term]) => { const [s, a, w] = loc.split(':').map(Number); const i = info(s, a, w); return !(i && (i.bits & bit(f)) && !i.amb && !(i.ambBits & bit(f)) && i.label.includes('· ' + term)); });
  check('Fixtures: صبيًّا (19:12) حال، كلها (2:31) توكيد، ابتغاء (2:207) مفعول لأجله، لا ريب (2:2)، عيونا (54:12) تمييز، صراط (1:7) بدل، سبحان (37:180) مفعول مطلق، هو (112:1) مبتدأ، أفتتخذونه (18:50) من ظننت وأخواتها', bad.length === 0, JSON.stringify(bad));
  check('An «فيه أوجه تانية» role says so in its label (e.g. 2:255 «الله» مبتدأ)', /مبتدأ \(فيه أوجه تانية\)/.test(info(2, 255, 1)?.label || ''), info(2, 255, 1)?.label);

  const page = await freshPage(browser, url);
  const clock = await installClock(page);
  await clock.set(0);
  await finishOnboarding(page);
  await page.evaluate(() => window.RAFIQ_I3RAB.setOn(true));
  // nothing memorized: rare lessons fall back to the WHOLE Quran (spread), not only جزء عمّ
  await page.evaluate(() => window.RAFIQ_I3RAB.open('tawkid'));
  await page.waitForSelector('#i3rabMatn');
  const tw = await page.evaluate(() => ({ h: [...document.querySelectorAll('.i3rab-sub')].map(e => e.textContent).join('|'), s: [...document.querySelectorAll('.i3rab-examples.fallback .i3rab-ex')].map(e => Number(e.dataset.ayah.split(':')[0])), src: document.getElementById('i3rabLessonSrc')?.textContent, foot: document.getElementById('i3rabFoot')?.textContent }));
  check('«التوكيد» with nothing memorized: ≥10 examples «من القرآن كله» spread over ≥5 surahs, not only البقرة', /من القرآن كله/.test(tw.h) && tw.s.length >= 10 && new Set(tw.s).size >= 5, JSON.stringify(tw.s));
  check('Lesson shows its own source line and the footer credits Treebank + MASAQ + العكبري', /The Quranic Treebank/.test(tw.src) && /MASAQ/.test(tw.foot) && /التبيان/.test(tw.foot) && /Quranic Arabic Corpus/.test(tw.foot), tw.foot);
  // ma3ah: amb list, no exercise
  await page.evaluate(() => window.RAFIQ_I3RAB.open('ma3ah'));
  await page.waitForSelector('#i3rabMatn');
  const m3 = await page.evaluate(() => ({ noq: document.getElementById('i3rabNoQuiz')?.textContent, ex: !!document.getElementById('i3rabStartEx'), amb: document.querySelectorAll('.i3rab-examples.amb-list .i3rab-ex').length, pick: window.RAFIQ_I3RAB.pickExercise('ma3ah') }));
  check('«المفعول معه»: matn + «فيه أوجه تانية» examples listed, no exercise at all', /فيه أوجه تانية/.test(m3.noq || '') && !m3.ex && m3.amb > 0 && m3.pick === null, JSON.stringify(m3));

  // memorize Al-Baqarah → quiz for الحال accepts right, rejects wrong, never asks an «أوجه» word
  await page.evaluate(() => window.RAFIQ_MEM.addPrior(2, 1, 2, 286));
  await page.waitForTimeout(200);
  for (const id of ['hal', 'mubtada', 'badal']) {
    await page.evaluate(id => window.RAFIQ_I3RAB.open(id), id);
    await page.waitForSelector('#i3rabStartEx');
    await page.click('#i3rabStartEx');
    await page.waitForSelector('#i3rabQuiz');
    const q = await page.evaluate(({ id, b }) => {
      const btns = [...document.querySelectorAll('#i3rabQuiz [data-quiz-w]')];
      const [s, a] = btns[0].dataset.loc.split(':').map(Number);
      const inf = btns.map(x => window.RAFIQ_I3RAB.wordInfo(s, a, Number(x.dataset.quizW)));
      const amb = i => i.amb || (i.ambBits & b);
      return { s, a, right: inf.findIndex(i => i && (i.bits & b) && !amb(i)) + 1, wrong: inf.findIndex(i => i && !(i.bits & b) && !amb(i)) + 1, ambW: inf.findIndex(i => i && amb(i)) + 1 };
    }, { id, b: bit(id) });
    if (q.ambW) {
      await page.click(`#i3rabQuiz [data-quiz-w="${q.ambW}"]`); await page.waitForTimeout(100);
      const fb = await page.evaluate(() => ({ t: document.getElementById('i3rabFeedback').textContent, solved: !document.getElementById('i3rabNext').hidden }));
      check(`${id}: tapping a «فيه أوجه تانية» word neither counts right nor wrong`, /فيه أوجه تانية/.test(fb.t) && !fb.solved, JSON.stringify(fb));
    }
    await page.click(`#i3rabQuiz [data-quiz-w="${q.wrong}"]`); await page.waitForTimeout(100);
    const w = await page.evaluate(() => document.getElementById('i3rabFeedback').textContent);
    await page.click(`#i3rabQuiz [data-quiz-w="${q.right}"]`); await page.waitForTimeout(100);
    const r = await page.evaluate(() => document.getElementById('i3rabFeedback').textContent);
    check(`${id}: exercise from البقرة rejects a wrong word and accepts the right one, naming the Treebank source`, q.s === 2 && q.right > 0 && q.wrong > 0 && /لأ، دي مش هي/.test(w) && /صح/.test(r) && /The Quranic Treebank/.test(r), JSON.stringify({ q, w: w.slice(0, 60), r: r.slice(0, 120) }));
  }
  // colouring الحال on the mushaf lights only agreed words, popover names the Treebank
  await page.evaluate(() => { window.RAFIQ_I3RAB.open('hal'); });
  await page.waitForSelector('#i3rabColorBtn');
  await page.click('#i3rabColorBtn');
  await page.click('#i3rabClose');
  await goto(page, 'quran');
  await page.evaluate(() => window.RAFIQ_MUSHAF.goToPage(5));
  await page.waitForFunction(() => window.RAFIQ_MUSHAF.currentPage().page === 5 && document.querySelector('#mushafVerses .mushaf-word'), null, { timeout: 8000 });
  await page.waitForTimeout(400);
  const col = await page.evaluate(b => [...document.querySelectorAll('#mushafVerses .mushaf-word[data-loc]')].map(e => { const [s, a, w] = e.dataset.loc.split(':').map(Number); const i = window.RAFIQ_I3RAB.wordInfo(s, a, w); return { hl: e.classList.contains('i3rab-hl'), exp: !!(i && (i.bits & b) && !i.amb && !(i.ambBits & b)) }; }), bit('hal'));
  check('Colouring «الحال» lights exactly the agreed حال words on the page', col.length > 0 && col.every(x => x.hl === x.exp), `${col.filter(x => x.hl).length}/${col.filter(x => x.exp).length}`);
  const sheetDigits = await page.evaluate(() => /[\u0660-\u0669\u06F0-\u06F9]/.test(document.body.textContent.replace(document.getElementById('mushafVerses')?.textContent || '', '')));
  check('Western digits only outside the mushaf text', !sheetDigits);
  check('No JS errors on the page', page.jsErrors.length === 0, page.jsErrors.join(' | ').slice(0, 300));
  await page.context().close();
}
