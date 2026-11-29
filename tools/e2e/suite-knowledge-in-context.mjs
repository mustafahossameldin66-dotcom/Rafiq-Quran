import fs from 'node:fs';
import path from 'node:path';
import { ROOT, freshPage, finishOnboarding, goto } from './lib.mjs';
export const name = 'المعرفة في سياقها: علامة ضابط على كلمات المصحف + شيت الضابط بمواضعه ومصدره، أحكام الآية + «اسمع الحكم» (الحصري، مقطع الكلمة، أونلاين)، «ضوابط الصفحة دي» في الحفظ الجديد، أصول ورش (نص حرفي)، اختبار 10 أسئلة بالمصدر';

const MOCK = () => {
  window.__aud = [];
  window.Audio = class {
    constructor() { this.readyState = 4; this.currentTime = 0; this._l = {}; window.__aud.push(this); this.plays = 0; }
    addEventListener(t, f) { (this._l[t] = this._l[t] || []).push(f); }
    fire(t) { (this._l[t] || []).forEach(f => f()); }
    play() { this.plays++; this.playedAt = this.currentTime; return Promise.resolve(); }
    pause() { this.paused = true; }
  };
};

export async function run({ browser, url, check }) {
  const K = p => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/knowledge', p), 'utf8'));
  const idx = K('index.json');
  const mut = K('mutashabihat.json').items;
  const taj = K('tajweed.json');
  const qz = K('quizzes.json');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  check('Build: 140 ضوابط (v1 38 + v2 102) indexed on 512 ayahs; index.json small (<40 KB) and precached', Object.keys(mut).length === 140 && idx.counts.ayahs === 512 && fs.statSync(path.join(ROOT, 'data/knowledge/index.json')).size < 40000 && sw.includes("'./data/knowledge/index.json'"), JSON.stringify(idx.counts));
  check('Flags kept: 8+ «غير منسوب لمؤلف», Facebook items carry «منقول عن» source + review flag', Object.values(mut).filter(i => i.unsourced).length >= 8 && Object.values(mut).filter(i => i.via?.length).every(i => i.review));
  const raw = fs.readFileSync(path.join(ROOT, 'data/knowledge/mutashabihat.json'), 'utf8') + fs.readFileSync(path.join(ROOT, 'data/knowledge/quizzes.json'), 'utf8');
  check('Paid book «وعلامات»: its page-image posts are never shown as a source; free text mnemonic attributed to the author stays as «منقول عن»', !raw.includes('927566952862579') && !raw.includes('1287146926904578') && !raw.includes('كتاب «وعلامات»') && !!mut['fb-taba-nisa'] && mut['fb-taba-nisa'].via?.length === 1);
  check('No السلسبيل OCR text shipped', !JSON.stringify(taj).includes('السلسبيل') && !('salsabil' in taj.ra));
  check('Quizzes: v1 264 + v2 800, every question has a source and one of the 6 groups', qz.questions.length === 1064 && qz.questions.every(q => q.source && ['complete_ayah', 'which_surah', 'true_false', 'complete_verse', 'ruling', 'decode'].includes(q.group)));
  check('Auto-classified madd_type questions carry «قيد المراجعة»', qz.questions.filter(q => q.type === 'madd_type').every(q => q.review));
  const wu = K('warsh-usul.json');
  const wuPath = path.join(ROOT, '..', 'content-research', 'warsh-usul-v2.json');
  if (fs.existsSync(wuPath)) { const wuSrc = JSON.parse(fs.readFileSync(wuPath, 'utf8'));
    check('أصول ورش = أبيات ابن بري حرفيًا (نفس النص بالظبط)', JSON.stringify(wu.sections.map(s => s.verses)) === JSON.stringify(wuSrc.sections.map(s => s.verses))); }
  else check('أصول ورش: 14 chapters, 67 verses', wu.sections.length === 14 && wu.sections.reduce((n, s) => n + s.verses.length, 0) === 67);

  const page = await freshPage(browser, url, { width: 390, height: 844 });
  await finishOnboarding(page);
  await goto(page, 'quran');
  await page.evaluate(MOCK);
  const go = async p => { await page.evaluate(p => window.RAFIQ_MUSHAF.goToPage(p), p); await page.waitForFunction(p => window.RAFIQ_MUSHAF.currentPage().page === p && document.querySelector('#mushafVerses .mushaf-word'), p, { timeout: 8000 }); await page.waitForTimeout(400); };
  await go(87); // النساء 57 «خالدين فيها أبدا»
  const marks = await page.evaluate(() => [...document.querySelectorAll('#mushafVerses .mushaf-word.rk-mut')].map(e => e.dataset.loc));
  check('Mushaf p.87: «خَـٰلِدِينَ فِيهَآ أَبَدًا» in 4:57 (words 11–13) carries the single subtle ضابط marker', ['4:57:11', '4:57:12', '4:57:13'].every(l => marks.includes(l)), marks.slice(0, 8).join(','));
  const style = await page.evaluate(() => { const e = document.querySelector('#mushafVerses .mushaf-word.rk-mut:not(.is-gharib-word)'); return e ? getComputedStyle(e).textDecorationStyle : ''; });
  check('Marker is one calm style (dashed underline only)', style === 'dashed', style);

  await page.evaluate(() => document.querySelector('#mushafVerses .mushaf-word[data-loc="4:57:12"]').click());
  await page.waitForSelector('#rkSheet .rk-item, #rkSheet .rk-fold', { timeout: 6000 });
  await page.waitForTimeout(300);
  const sh = await page.evaluate(() => {
    const s = document.getElementById('rkSheet');
    return { title: s.querySelector('.rk-title').textContent, folds: s.querySelectorAll('.rk-body > .rk-fold').length, open: s.querySelectorAll('.rk-body > .rk-fold[open]').length, text: s.textContent };
  });
  check('Tap on a marked word opens the ضوابط sheet for that ayah (collapsed list when several)', /النساء 57/.test(sh.title) && (sh.folds === 0 || sh.open === 0), JSON.stringify({ title: sh.title, folds: sh.folds, open: sh.open }));
  await page.evaluate(() => document.querySelector('#rkSheet .rk-body > .rk-fold > summary')?.click());
  await page.waitForTimeout(200);
  const item = await page.evaluate(() => { const f = document.querySelector('#rkSheet .rk-fold[open]') || document.querySelector('#rkSheet .rk-body'); return { pos: f.querySelectorAll('.rk-pos').length, here: f.querySelectorAll('.rk-pos.is-here').length, src: f.querySelector('.rk-src-box') ? f.querySelector('.rk-src-box').textContent : '', badge: document.querySelector('#rkSheet .rk-foot')?.textContent || '' }; });
  check('ضابط shows all positions (current one marked «هنا»), a source box and the sheikh-review badge', item.pos >= 5 && item.here >= 1 && item.src.length > 10 && /مراجعة شيخ/.test(item.badge), JSON.stringify(item).slice(0, 200));
  await page.evaluate(() => [...document.querySelectorAll('#rkSheet .rk-fold[open] .rk-pos')].find(b => !b.classList.contains('is-here') && /^9:/.test(b.dataset.rkGo))?.click());
  await page.waitForTimeout(900);
  const jumped = await page.evaluate(() => ({ sheet: !!document.getElementById('rkSheet'), page: window.RAFIQ_MUSHAF.currentPage().page }));
  check('Tapping a position closes the sheet and jumps to that mushaf page (التوبة)', !jumped.sheet && jumped.page >= 187 && jumped.page <= 208, JSON.stringify(jumped));

  // back button closes the sheet
  await page.evaluate(() => window.RAFIQ_KNOW.openAyah(4, 57));
  await page.waitForSelector('#rkSheet', { timeout: 4000 });
  await page.goBack().catch(() => {});
  await page.waitForTimeout(400);
  check('Phone/browser back closes the sheet', await page.evaluate(() => !document.getElementById('rkSheet')));

  // ayah bar «📌 ضابط»
  await go(87);
  await page.evaluate(() => { const el = document.querySelector('#mushafVerses .mushaf-word[data-loc="4:57:2"]') || document.querySelector('#mushaf-ayah-4-57 .mushaf-word'); el.click(); });
  await page.waitForTimeout(500);
  const barBtn = await page.evaluate(() => !!document.querySelector('[data-rk-dawabit]'));
  const visible = await page.evaluate(() => {
    const v = document.getElementById('view-quran');
    return [...v.querySelectorAll('button,select,input:not([type=hidden]),summary')].filter(e => {
      const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !e.closest('[hidden],[aria-hidden="true"],.mushaf-index,#mushafVerses,.ayah-action-bar,#mushafAyahBar') && !(e.closest('details:not([open])') && e.tagName !== 'SUMMARY') && e.id !== 'mushafRetryFontBtn';
    }).length;
  });
  check('Ayah tap bar shows «📌 ضابط» when the ayah has one; visible mushaf controls stay 7', barBtn && visible === 7, `bar=${barBtn} visible=${visible}`);

  // ayah study panel: overview + tajweed
  await page.evaluate(() => window.openAyahStudy(2, 7));
  await page.waitForSelector('#ayahStudyInner', { timeout: 6000 });
  await page.evaluate(() => document.querySelector('#study-tab-tajweed').click());
  await page.waitForSelector('#ayahStudyInner .rk-study', { timeout: 10000 });
  const st = await page.evaluate(() => { const w = document.querySelector('#ayahStudyInner .rk-study'); return { open: w.querySelector('details').open, rows: [...w.querySelectorAll('.rk-taj-row b')].map(b => b.textContent), listen: w.querySelectorAll('[data-rk-rule]').length, verse: w.querySelector('.rk-verse-line')?.textContent || '' }; });
  check('دراسة الآية › التجويد (2:7): collapsed list of the sourced rules in the ayah with the تحفة verse and «اسمع الحكم»', !st.open && st.rows.length >= 2 && st.listen === st.rows.length && st.verse.includes('…') && st.rows.some(r => /إدغام|الإدغام/.test(r)), JSON.stringify(st));
  await page.evaluate(() => [...document.querySelectorAll('#ayahStudyInner .rk-study [data-rk-rule]')].find(b => /idgham-ghunna/.test(b.dataset.rkRule) || /اسمع/.test(b.textContent)).click());
  await page.waitForSelector('#rkSheet .rk-examples', { timeout: 6000 });
  await page.waitForTimeout(300);
  const rule = await page.evaluate(() => { const s = document.getElementById('rkSheet'); return { title: s.querySelector('.rk-title').textContent, tuhfa: !!s.querySelector('.rk-tuhfa'), ex: s.querySelectorAll('.rk-ex').length, refs: [...s.querySelectorAll('.rk-ex .rk-pos')].map(b => b.dataset.rkGo) }; });
  check('Rule page: name, أبيات التحفة, 3–4 real examples each with the word + ayah reference', rule.tuhfa && rule.ex >= 3 && rule.ex <= 5 && rule.refs.every(r => /^\d+:\d+$/.test(r)), JSON.stringify(rule));
  await page.evaluate(() => document.querySelector('#rkSheet [data-rk-ex="0"]').click());
  await page.waitForTimeout(250);
  const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tajweed/rules.json'), 'utf8'));
  const a = await page.evaluate(() => { const x = window.__aud.at(-1); return { src: x?.src, t: x?.playedAt, plays: x?.plays }; });
  const ruleId = await page.evaluate(() => document.querySelector('#rkSheet .rk-ex .rk-pos') && [...document.querySelectorAll('#rkSheet .rk-ex .rk-pos')][0].dataset.rkGo);
  const r0 = rules.rules.find(r => r.examples?.[0] && `${r.examples[0].s}:${r.examples[0].a}` === ruleId && r.name === rule.title);
  const e0 = r0?.examples[0];
  const exp = e0 ? `https://everyayah.com/data/Husary_128kbps/${String(e0.s).padStart(3, '0')}${String(e0.a).padStart(3, '0')}.mp3` : '';
  check('«▶ اسمع» plays Al-Husary (Hafs murattal) starting at the tagged word (−150 ms)', !!e0 && a.src === exp && a.plays === 1 && Math.abs(a.t - Math.max(0, (e0.clip[0] - 150) / 1000)) < 0.001, JSON.stringify({ a, exp }));
  await page.evaluate(() => { const x = window.__aud.at(-1); x.currentTime = 9999; });
  await page.waitForTimeout(150);
  check('Clip stops by itself at the end of the word (+150 ms)', await page.evaluate(() => window.__aud.at(-1).paused === true && !document.querySelector('#rkSheet .rk-play.is-playing')));
  await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }); });
  const n = await page.evaluate(() => window.__aud.length);
  await page.evaluate(() => document.querySelector('#rkSheet [data-rk-ex="1"]').click());
  await page.waitForTimeout(150);
  const off = await page.evaluate(n => ({ msg: [...document.querySelectorAll('#rkSheet .rk-ex-status')].map(e => e.textContent).join('|'), n: window.__aud.length, n0: n }), n);
  check('Offline: calm «الصوت محتاج نت», nothing plays', /محتاج نت/.test(off.msg) && off.n === off.n0, JSON.stringify(off));
  await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }); });
  await page.evaluate(() => document.querySelector('#rkSheet [data-rk-ex="1"]').click());
  await page.waitForTimeout(100);
  await page.evaluate(() => window.__aud.at(-1).fire('error'));
  await page.waitForTimeout(100);
  check('Audio error: «التسجيل ده مش متاح دلوقتي»', await page.evaluate(() => [...document.querySelectorAll('#rkSheet .rk-ex-status')].some(e => /مش متاح/.test(e.textContent))));
  // rule without tagged examples
  await page.evaluate(() => window.RAFIQ_KNOW.openRule('nun-izhar'));
  await page.waitForTimeout(400);
  check('Rule with no sourced tagged examples says so (definition + أبيات only)', await page.evaluate(() => /مفيش أمثلة موسومة/.test(document.getElementById('rkSheet').textContent) && !!document.querySelector('#rkSheet .rk-tuhfa')));
  // tajweed library
  await page.evaluate(() => window.RAFIQ_KNOW.openTajweedLibrary());
  await page.waitForSelector('#rkSheet .rk-chip[data-rk-rule]', { timeout: 6000 });
  const lib = await page.evaluate(() => { const s = document.getElementById('rkSheet'); return { rules: s.querySelectorAll('[data-rk-rule]').length, folds: s.querySelectorAll('.rk-body > .rk-fold').length, review: s.querySelectorAll('.rk-review').length, text: s.textContent.includes('السلسبيل') }; });
  check('مكتبة التجويد: 22 rules + مخارج/صفات/راءات/لحن/أبواب الجزرية; reviewed-needed parts tagged; no السلسبيل', lib.rules === 22 && lib.folds === 6 && lib.review >= 2 && !lib.text, JSON.stringify(lib));
  await page.evaluate(() => window.RAFIQ_KNOW.closeSheet());

  // Warsh panel entry
  await go(3);
  await page.evaluate(() => document.getElementById('mushafWarshBtn').click());
  await page.waitForTimeout(600);
  const wbtn = await page.evaluate(() => !!document.querySelector('#warshPanel .rk-warsh-usul'));
  await page.evaluate(() => document.querySelector('#warshPanel .rk-warsh-usul')?.click());
  await page.waitForSelector('#rkSheet .rk-fold', { timeout: 6000 });
  const ws = await page.evaluate(() => { const s = document.getElementById('rkSheet'); return { title: s.querySelector('.rk-title').textContent, sec: s.querySelectorAll('.rk-body > .rk-fold').length, verses: s.querySelectorAll('.rk-verses p').length }; });
  check('Warsh panel has «📜 أصول ورش من الدرر اللوامع» → 14 chapters, 67 verses verbatim', wbtn && ws.sec === 14 && ws.verses === 67, JSON.stringify(ws));
  await page.evaluate(() => window.RAFIQ_KNOW.closeSheet());
  await page.evaluate(() => document.getElementById('mushafWarshBtn').click());

  // quiz
  await page.evaluate(() => window.RAFIQ_KNOW.openQuiz('mut'));
  await page.waitForSelector('#rkSheet [data-rk-qg]', { timeout: 6000 });
  const groups = await page.evaluate(() => [...document.querySelectorAll('#rkSheet [data-rk-qg]')].map(b => b.dataset.rkQg));
  await page.evaluate(() => document.querySelector('#rkSheet [data-rk-qg="which_surah"]').click());
  await page.waitForTimeout(200);
  let answered = 0, srcShown = 0;
  for (let k = 0; k < 10; k++) {
    const r = await page.evaluate(() => {
      const ch = document.querySelector('#rkSheet .rk-choice');
      if (ch) ch.click(); else document.querySelector('#rkSheet [data-rk-reveal]')?.click();
      const ans = document.querySelector('#rkSheet .rk-answer');
      const ok = ans && !ans.hidden && /المصدر/.test(ans.textContent);
      const nx = document.querySelector('#rkSheet [data-rk-next]:not([hidden])') || document.querySelector('#rkSheet [data-self="1"]');
      nx?.click();
      return ok;
    });
    answered++; if (r) srcShown++;
    await page.waitForTimeout(60);
  }
  const done = await page.evaluate(() => document.querySelector('#rkSheet .rk-score')?.textContent || '');
  check('Quiz: types offered for mutashabihat, session = 10 questions, source shown under every answer, score at the end', groups.includes('which_surah') && groups.includes('true_false') && srcShown === 10 && /\/ 10/.test(done), JSON.stringify({ groups, srcShown, done }));
  await page.evaluate(() => window.RAFIQ_KNOW.closeSheet());

  // «النهارده»: ضوابط الصفحة دي before new hifz
  await page.evaluate(() => { window.RAFIQ_MEM.setPlanPreset({ unit: 'ayahs', amount: 3, startSurah: 4, startAyah: 56 }); });
  await goto(page, 'home');
  await page.waitForTimeout(900);
  const nd = await page.evaluate(() => { const el = document.querySelector('[data-today-step="new"] .rk-page-dawabit'); return el ? { hidden: el.hidden, open: el.querySelector('details')?.open, rows: el.querySelectorAll('.rk-lib-row').length, sum: el.querySelector('summary')?.textContent } : null; });
  check('«النهارده» new-hifz step (النساء 56–58) shows collapsed «📌 ضوابط الصفحة دي»', nd && !nd.hidden && nd.open === false && nd.rows >= 1 && /ضوابط الصفحة دي/.test(nd.sum), JSON.stringify(nd));
  await page.evaluate(() => { window.RAFIQ_MEM.setPlanPreset({ unit: 'ayahs', amount: 3, startSurah: 114, startAyah: 1 }); });
  await goto(page, 'quran'); await goto(page, 'home');
  await page.waitForTimeout(700);
  const nd2 = await page.evaluate(() => { const el = document.querySelector('[data-today-step="new"] .rk-page-dawabit'); return el ? el.hidden : 'none'; });
  check('…and shows nothing when the page has no ضابط (الناس)', nd2 === true || nd2 === 'none', String(nd2));
  await page.close();
}
