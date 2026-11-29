import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT, freshPage, finishOnboarding, goto, installClock } from './lib.mjs';
export const name = 'stage 12: «اتعلّم العربي من اللي إنت حافظه» (off by default, Ajrumiyya order + verbatim matn, الفاعل ≥10 examples from البقرة+آل عمران that match the corpus file, source shown, exercise accepts right / rejects wrong, «فيه أوجه تانية» excluded, fallback when nothing memorized, wrong → back after 3 days, «إعرابي» grouped by lesson, mushaf colouring easy off, backup, offline)';

/* Independent re-read of the bundled corpus file (not the app's JSON) to check every label. */
function corpus() {
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'tools', 'data-src', 'quranic-corpus-morphology-0.4.txt.gz'))).toString('utf8').replace(/\r/g, '');
  const m = new Map();
  for (const l of raw.split('\n')) {
    const x = /^\((\d+):(\d+):(\d+):\d+\)\t([^\t]*)\t([^\t]*)\t(.*)$/.exec(l);
    if (!x) continue;
    const k = `${x[1]}:${x[2]}:${x[3]}`;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push({ form: x[4], tag: x[5], f: x[6].split('|') });
  }
  return m;
}

export async function run({ browser, url, check }) {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'i3rab-qac-v1.json'), 'utf8'));
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const ajr = fs.readFileSync(path.join(ROOT, 'tools', 'data-src', 'ajrumiyya-wikisource.txt'), 'utf8');
  const qac = corpus();
  check('sw.js precaches the i3rab script and data', ["'./js/i3rab-lessons.js'", "'./data/i3rab-qac-v1.json'"].every(x => sw.includes(x)));
  check('Data names the Quranic Arabic Corpus, links corpus.quran.com and carries its copyright notice + the Tanzil notice', data.meta.source === 'Quranic Arabic Corpus' && /corpus\.quran\.com/.test(data.meta.sourceUrl) && /Copyright \(C\) 2011 Kais Dukes/.test(data.meta.corpusNotice) && /Tanzil/.test(data.meta.tanzilNotice));
  const order = ['kalam', 'i3rab', 'af3al', 'fa3il', 'naib', 'mubtada', 'kaan', 'inna', 'zanna', 'na3t', 'atf', 'tawkid', 'badal', 'maf3ul', 'masdar', 'zarf', 'hal', 'tamyiz', 'istithna', 'la', 'munada', 'ajlih', 'ma3ah', 'makhfud'];
  check('Lessons follow the order of متن الآجرومية', JSON.stringify(data.lessons.map(l => l.id)) === JSON.stringify(order));
  check('Every lesson text is a verbatim span of the Wikisource matn (nothing self-written)', data.lessons.every(l => l.matn.length > 30 && ajr.includes(l.matn)), data.lessons.filter(l => !ajr.includes(l.matn)).map(l => l.id).join(','));

  const page = await freshPage(browser, url, { acceptDownloads: true });
  const clock = await installClock(page);
  await clock.set(0);
  await finishOnboarding(page);

  // ── off by default ──
  const def = await page.evaluate(() => ({ on: window.RAFIQ_I3RAB.isOn(), ls: localStorage.getItem('rafiq-i3rab-v1'), btnHidden: document.getElementById('mushafI3rabBtn')?.hidden, openDisabled: document.getElementById('i3rabOpenBtn')?.disabled, toggle: document.getElementById('i3rabToggle')?.checked }));
  check('Layer is OFF by default (setting unchecked, no «إعراب» button in the mushaf, lessons button disabled, nothing stored)', !def.on && !def.ls && def.btnHidden === true && def.openDisabled === true && def.toggle === false, JSON.stringify(def));

  // ── no memorized surahs → clear fallback ──
  await goto(page, 'settings');
  await page.click('label.toggle:has(#i3rabToggle)');
  await page.waitForTimeout(200);
  await page.click('#i3rabOpenBtn');
  await page.waitForSelector('#i3rabLessonList', { timeout: 8000 });
  const listUi = await page.evaluate(() => ({ order: document.getElementById('i3rabOrderNote')?.textContent, foot: document.getElementById('i3rabFoot')?.textContent, n: document.querySelectorAll('[data-i3rab-lesson]').length }));
  check('Lesson list says it follows متن الآجرومية and shows «المصدر: Quranic Arabic Corpus»', /متن الآجرومية/.test(listUi.order) && /المصدر: Quranic Arabic Corpus/.test(listUi.foot) && listUi.n === order.length, JSON.stringify(listUi));
  await page.click('[data-i3rab-lesson="fa3il"]');
  await page.waitForSelector('#i3rabMatn');
  const fb = await page.evaluate(() => ({ few: document.getElementById('i3rabFew')?.textContent, fall: [...document.querySelectorAll('.i3rab-examples.fallback .i3rab-ex')].map(e => Number(e.dataset.ayah.split(':')[0])) }));
  check('Nothing memorized → «لسه مفيش أمثلة كفاية من حفظك» + examples from الفاتحة / جزء عمّ only', /لسه مفيش أمثلة كفاية من حفظك/.test(fb.few || '') && fb.fall.length > 0 && fb.fall.every(s => s === 1 || s >= 78), JSON.stringify(fb));
  await page.click('#i3rabClose');

  // ── memorize Al-Baqarah + Aal-Imran ──
  await page.evaluate(() => { window.RAFIQ_MEM.addPrior(2, 1, 2, 286); window.RAFIQ_MEM.addPrior(3, 1, 3, 200); });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.RAFIQ_I3RAB.open('fa3il'));
  await page.waitForSelector('#i3rabMatn');
  const les = await page.evaluate(() => ({
    matn: document.getElementById('i3rabMatn')?.textContent,
    count: document.getElementById('i3rabExCount')?.textContent,
    few: !!document.getElementById('i3rabFew'),
    items: [...document.querySelectorAll('.i3rab-examples.from-memory .i3rab-labels li')].map(li => ({ loc: li.dataset.loc, label: li.querySelector('.i3rab-label').textContent, href: li.querySelector('a')?.href })),
    foot: document.getElementById('i3rabFoot')?.textContent,
  }));
  const fa3ilMatn = data.lessons.find(l => l.id === 'fa3il').matn;
  check('«الفاعل» shows باب الفاعل from the matn verbatim', les.matn === fa3ilMatn && /ضربوا/.test(les.matn));
  const surahsOk = les.items.every(i => ['2', '3'].includes(i.loc.split(':')[0]));
  check(`«الفاعل» for البقرة + آل عمران: ≥10 examples, all from those two surahs (${les.items.length} shown)`, les.items.length >= 10 && surahsOk && !les.few, les.count);
  // Every shown example = corpus: verb stem, active, not كان, first PRON suffix has the verb's person/gender/number; label says فاعل.
  const pgn = f => f.find(x => /^[123][MF]?[SDP]$/.test(x));
  const ov = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'tools', 'data-src', 'i3rab-syntax-overlay.json.gz'))).toString('utf8'));
  const ovOk = f => new Set(ov.flags[f].rows.filter(r => r[3] === 0).map(r => r.slice(0, 3).join(':')));
  const subjN = ovOk('subjN');
  const nounSubj = les.items.filter(i => /· فاعل$/.test(i.label) || / · فاعل( ·|$)/.test(i.label));
  check('«الفاعل» now also shows explicit noun subjects (الفاعل الظاهر), each one confirmed in the overlay (Treebank + MASAQ)', nounSubj.length > 0 && nounSubj.every(i => subjN.has(i.loc)), `${nounSubj.length} ${JSON.stringify(nounSubj.filter(i => !subjN.has(i.loc)).slice(0, 2))}`);
  const bad = les.items.filter(i => !subjN.has(i.loc)).filter(i => {
    const segs = qac.get(i.loc) || [];
    const st = segs.find(s => s.f[0] === 'STEM');
    const pr = segs.find(s => s.f[0] === 'SUFFIX' && s.tag === 'PRON');
    return !(st && st.tag === 'V' && !st.f.includes('PASS') && !st.f.includes('SP:kaAn') && pr && pr.f[1] === 'PRON:' + pgn(st.f) && /ضمير متصل في محل رفع فاعل/.test(i.label) && /فعل (ماض|مضارع|أمر)/.test(i.label));
  });
  check('Every pronoun-subject example label matches the corpus file (verb + subject pronoun of the same person/number/gender) and reads «ضمير متصل في محل رفع فاعل»', bad.length === 0, JSON.stringify(bad.slice(0, 3)));
  check('Each example links to its word page on corpus.quran.com and the source line is shown', les.items.every(i => /corpus\.quran\.com\/wordmorphology\.jsp\?location=\(\d+:\d+:\d+\)/.test(i.href)) && /المصدر: Quranic Arabic Corpus/.test(les.foot));
  // Known corpus fixtures (2:25 per corpus.quran.com: آمنوا / عملوا = فاعل, رُزقوا = نائب فاعل)
  const w2_25 = await page.evaluate(() => [3, 4, 14].map(w => window.RAFIQ_I3RAB.wordInfo(2, 25, w)?.label));
  check('Fixture 2:25 = corpus.quran.com: «آمنوا» فاعل, «وعملوا» فاعل, «رزقوا» نائب فاعل', /رفع فاعل/.test(w2_25[0]) && /رفع فاعل/.test(w2_25[1]) && /مبني للمجهول · ضمير متصل في محل رفع نائب فاعل/.test(w2_25[2]), JSON.stringify(w2_25));
  const fx = await page.evaluate(() => ({ kana: window.RAFIQ_I3RAB.wordInfo(2, 102, 73)?.label, obj: window.RAFIQ_I3RAB.wordInfo(2, 102, 54)?.label, inna: window.RAFIQ_I3RAB.wordInfo(2, 103, 2)?.label }));
  check('Fixture 2:102–103 = corpus.quran.com: «كانوا» اسم «كان» (not فاعل), «يضرهم» مفعول به, «أنهم» اسم «ان»', /اسم «كان»/.test(fx.kana) && !/فاعل/.test(fx.kana) && /نصب مفعول به/.test(fx.obj) && /نصب اسم «ان»/.test(fx.inna), JSON.stringify(fx));

  // ── «فيه أوجه تانية» is shown and never a quiz target ──
  const amb = await page.evaluate(() => window.RAFIQ_I3RAB.wordInfo(8, 44, 2));
  check('Ambiguous word (8:44:2) is labelled «فيه أوجه تانية»', amb?.amb === true && /فيه أوجه تانية/.test(amb.label), JSON.stringify(amb));

  // ── «لاقيه في حفظك»: accepts the right word, rejects a wrong one ──
  await page.click('#i3rabStartEx');
  await page.waitForSelector('#i3rabQuiz');
  const quiz = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('#i3rabQuiz [data-quiz-w]')];
    const [s, a] = btns[0].dataset.loc.split(':').map(Number);
    const info = btns.map(b => window.RAFIQ_I3RAB.wordInfo(s, a, Number(b.dataset.quizW)));
    return { s, a, n: btns.length, right: info.findIndex(i => i && !i.amb && /رفع فاعل/.test(i.label)) + 1, wrong: info.findIndex(i => i && !i.amb && !/رفع فاعل/.test(i.label)) + 1, prompt: document.getElementById('i3rabPrompt').textContent };
  });
  check('Exercise ayah is from the memorized surahs and has a فاعل + a non-target word', [2, 3].includes(quiz.s) && quiz.right > 0 && quiz.wrong > 0 && /الفاعل/.test(quiz.prompt), JSON.stringify(quiz));
  await page.click(`#i3rabQuiz [data-quiz-w="${quiz.wrong}"]`);
  await page.waitForTimeout(150);
  const afterWrong = await page.evaluate(w => ({ no: document.querySelector(`#i3rabQuiz [data-quiz-w="${w}"]`).classList.contains('is-no'), ok: document.querySelectorAll('#i3rabQuiz .is-ok').length, fb: document.getElementById('i3rabFeedback').textContent, next: document.getElementById('i3rabNext').hidden }), quiz.wrong);
  check('Wrong word is rejected (red, «لأ، دي مش هي», nothing lit, no «اللي بعدها» yet)', afterWrong.no && afterWrong.ok === 0 && /لأ، دي مش هي/.test(afterWrong.fb) && afterWrong.next, JSON.stringify(afterWrong));
  await page.click(`#i3rabQuiz [data-quiz-w="${quiz.right}"]`);
  await page.waitForTimeout(150);
  const afterRight = await page.evaluate(w => ({ ok: document.querySelector(`#i3rabQuiz [data-quiz-w="${w}"]`).classList.contains('is-ok'), fb: document.getElementById('i3rabFeedback').textContent, next: document.getElementById('i3rabNext').hidden }), quiz.right);
  check('Right word lights up and its corpus label + source are shown', afterRight.ok && /صح/.test(afterRight.fb) && /رفع فاعل/.test(afterRight.fb) && /Quranic Arabic Corpus/.test(afterRight.fb) && !afterRight.next, JSON.stringify(afterRight));

  // ── SRS: the wrong ayah comes back after 3 days, not before ──
  const st = await page.evaluate(() => window.RAFIQ_I3RAB.prefs());
  const ent = st.srs[`fa3il|${quiz.s}:${quiz.a}`];
  check('The miss is stored (rafiq-i3rab-v1) with a due date 3 days later', ent && ent.w === 1 && ent.due === await clock.key(3), JSON.stringify(ent));
  await clock.set(1);
  const d1 = await page.evaluate(() => window.RAFIQ_I3RAB.pickExercise('fa3il'));
  await clock.set(3);
  const d3 = await page.evaluate(() => window.RAFIQ_I3RAB.pickExercise('fa3il'));
  check('Day +1: not yet back; day +3: the missed ayah comes back first, marked as a retry', !(d1.s === quiz.s && d1.a === quiz.a && d1.retry) && d3.s === quiz.s && d3.a === quiz.a && d3.retry === true, JSON.stringify({ d1, d3 }));

  // ── «إعرابي» grouped by lesson ──
  await page.click('#i3rabBack'); await page.click('#i3rabBack');
  await page.click('[data-i3rab-go="mine"]');
  await page.waitForSelector('#i3rabMine');
  const mine = await page.evaluate(() => [...document.querySelectorAll('.i3rab-mine-group')].map(g => ({ id: g.dataset.lesson, ayahs: [...g.querySelectorAll('li[data-ayah]')].map(li => li.dataset.ayah), st: g.querySelector('.i3rab-st')?.textContent })));
  check('«إعرابي» lists the practised ayah under «الفاعل» with its review status', mine.length === 1 && mine[0].id === 'fa3il' && mine[0].ayahs.includes(`${quiz.s}:${quiz.a}`) && /راجعها النهارده/.test(mine[0].st), JSON.stringify(mine));

  // ── «المبتدأ والخبر» (was «البيانات مش متاحة لسه») now has Treebank data + its own source line ──
  await page.click('#i3rabBack');
  await page.click('[data-i3rab-lesson="mubtada"]');
  const un = await page.evaluate(() => ({ nd: !!document.getElementById('i3rabNoData'), matn: document.getElementById('i3rabMatn')?.textContent, ex: !!document.getElementById('i3rabStartEx'), src: document.getElementById('i3rabLessonSrc')?.textContent, n: document.querySelectorAll('.i3rab-examples.from-memory .i3rab-labels li').length }));
  check('«المبتدأ والخبر» shows its matn, ≥10 examples from حفظك, the exercise button and «The Quranic Treebank … MASAQ» as its source', !un.nd && un.matn.length > 30 && un.ex && un.n >= 10 && /The Quranic Treebank/.test(un.src || '') && /MASAQ/.test(un.src || ''), JSON.stringify(un));

  // ── Western digits in the whole sheet ──
  const digits = await page.evaluate(() => /[\u0660-\u0669\u06F0-\u06F9]/.test(document.getElementById('i3rabSheet').textContent));
  check('Sheet uses Western digits only', !digits);

  // ── mushaf colouring: on from the lesson, easy off ──
  await page.click('#i3rabBack');
  await page.click('[data-i3rab-lesson="kalam"]');
  await page.click('#i3rabColorBtn');
  await page.click('#i3rabClose');
  await goto(page, 'quran');
  await page.evaluate(() => window.RAFIQ_MUSHAF.goToPage(2));
  await page.waitForFunction(() => window.RAFIQ_MUSHAF.currentPage().page === 2 && document.querySelector('#mushafVerses .mushaf-word'), null, { timeout: 8000 });
  await page.waitForFunction(() => document.querySelector('#mushafVerses .mushaf-word.i3rab-hl'), null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(300);
  const col = await page.evaluate(() => {
    const hl = [...document.querySelectorAll('#mushafVerses .mushaf-word.i3rab-hl')].map(e => e.dataset.loc);
    const all = [...document.querySelectorAll('#mushafVerses .mushaf-word[data-loc]')].map(e => e.dataset.loc);
    return { hl, all, bar: !document.getElementById('i3rabColorBar').hidden, btn: !document.getElementById('mushafI3rabBtn').hidden, color: window.RAFIQ_I3RAB.prefs().color, cls: document.getElementById('mushafVerses').className };
  });
  const expHl = col.all.filter(l => { const [s, a, w] = l.split(':').map(Number); const segs = qac.get(l); return segs && segs.some(x => x.f[0] === 'STEM' && x.tag === 'V') && !data.meta.excludedAyahs.includes(`${s}:${a}`); });
  check(`Colouring «الاسم والفعل والحرف» on page 2 lights exactly the corpus verbs (${expHl.length}) and shows the «اقفل التلوين» bar + «إعراب» button`, JSON.stringify(col.hl.sort()) === JSON.stringify(expHl.sort()) && col.bar && col.btn && col.hl.length > 3, `${col.hl.length}/${expHl.length} ${col.color} ${col.cls} ${col.all.slice(0,3)}`);
  await page.click(`.mushaf-word[data-loc="${col.hl[0]}"]`);
  await page.waitForTimeout(200);
  const pop = await page.evaluate(() => { const p = document.getElementById('i3rabPopover'); return p && { t: p.textContent, inView: p.getBoundingClientRect().right <= innerWidth + 1 && p.getBoundingClientRect().left >= -1 }; });
  check('Tapping a coloured word shows its corpus label + source', pop && /فعل/.test(pop.t) && /المصدر: Quranic Arabic Corpus/.test(pop.t) && pop.inView, JSON.stringify(pop));
  await page.keyboard.press('Escape');
  await page.click('#i3rabColorOff');
  await page.waitForTimeout(200);
  const off = await page.evaluate(() => ({ hl: document.querySelectorAll('.i3rab-hl').length, bar: document.getElementById('i3rabColorBar').hidden, color: window.RAFIQ_I3RAB.prefs().color }));
  check('«اقفل التلوين» removes every highlight in one tap', off.hl === 0 && off.bar && off.color === null, JSON.stringify(off));

  // ── ambiguous words never become examples / quiz answers ──
  const ambEx = await page.evaluate(() => { window.RAFIQ_MEM.addPrior(8, 44, 8, 44); const all = ['fa3il', 'maf3ul', 'naib', 'kalam'].flatMap(id => window.RAFIQ_I3RAB.examples(id).fromMemory); return { n: all.length, hit: all.some(e => e.s === 8 && e.a === 44 && e.w === 2) }; });
  check('A «فيه أوجه تانية» word (8:44:2) is never used as an example or quiz answer', ambEx.n > 0 && !ambEx.hit, JSON.stringify(ambEx));

  // ── backup ──
  await goto(page, 'settings');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.querySelector('#exportData').click())]);
  const backup = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  const bk = backup.localStorage?.['rafiq-i3rab-v1'];
  const bkv = typeof bk === 'string' ? JSON.parse(bk) : bk;
  check('Backup export includes the setting + rule-review history (rafiq-i3rab-v1)', bkv?.on === true && bkv?.srs?.[`fa3il|${quiz.s}:${quiz.a}`]?.w === 1, JSON.stringify(bk).slice(0, 200));
  // turning the setting off hides everything again
  await page.click('label.toggle:has(#i3rabToggle)');
  await page.waitForTimeout(200);
  const offAll = await page.evaluate(() => ({ on: window.RAFIQ_I3RAB.isOn(), btn: document.getElementById('mushafI3rabBtn').hidden, dis: document.getElementById('i3rabOpenBtn').disabled }));
  check('Turning the setting off hides the «إعراب» button and disables the lessons', !offAll.on && offAll.btn && offAll.dis, JSON.stringify(offAll));
  check('No JS errors on the page', page.jsErrors.length === 0, page.jsErrors.join(' | ').slice(0, 300));
  await page.context().close();

  // ── offline after first load ──
  const p2 = await freshPage(browser, url);
  await finishOnboarding(p2);
  const cached = await p2.waitForFunction(async () => {
    const reg = await navigator.serviceWorker?.getRegistration(); if (!reg?.active) return false;
    return !!(await caches.match('./data/i3rab-qac-v1.json') && await caches.match('./js/i3rab-lessons.js'));
  }, null, { timeout: 20000, polling: 500 }).then(() => true).catch(() => false);
  check('After first load the service worker has cached i3rab-lessons.js and its data', cached);
  await p2.context().setOffline(true);
  await p2.reload({ waitUntil: 'load' }).catch(() => {});
  await p2.waitForTimeout(1500);
  await p2.evaluate(() => { window.RAFIQ_I3RAB.setOn(true); window.RAFIQ_MEM.addPrior(2, 1, 2, 286); });
  await p2.evaluate(() => window.RAFIQ_I3RAB.open('fa3il'));
  const offl = await p2.waitForFunction(() => document.querySelectorAll('.i3rab-examples.from-memory .i3rab-labels li').length >= 10, null, { timeout: 10000 }).then(() => true).catch(() => false);
  check('Offline (network off): lesson «الفاعل» loads with ≥10 examples from البقرة', offl);
  await p2.context().close();
}
