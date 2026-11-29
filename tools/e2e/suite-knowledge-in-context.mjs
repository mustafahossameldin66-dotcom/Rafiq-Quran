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
  idx.mut = Object.assign({}, ...Object.values(idx.files.groups || {}).map(f => K(f.file).mut || {}));  // 29/11: علامات الكلمات اتنقلت لملفات الأجزاء
  const mut = Object.assign({}, ...idx.files.mutShards.map(f => K(f.file).items));
  const taj = K('tajweed.json');
  const qz = { questions: Object.values(idx.files.quizzes).flatMap(f => K(f.file).questions) };
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const shardMax = Math.max(...idx.files.mutShards.map(f => f.bytes));
  check('Build v3: ≥2000 ضوابط (v1 38 + v3 incl. v2) indexed on ≥2000 ayahs; split in small lazy files (<700 KB each); index.json precached (<320 KB, ~60 KB gzip)', Object.keys(mut).length >= 2000 && idx.counts.ayahs >= 2000 && shardMax < 700000 && fs.statSync(path.join(ROOT, 'data/knowledge/index.json')).size < 320000 && sw.includes("'./data/knowledge/index.json'") && Object.keys(mut).every(id => idx.files.mutShards[idx.shard[id]]), JSON.stringify(idx.counts) + ' shardMax=' + shardMax);
  const refOnly = Object.values(mut).filter(i => i.refOnly);
  check('OCR/modern-book items are page references only: «انظر: …» line, no quoted text, title from the mushaf text (no OCR)', refOnly.length >= 200 && refOnly.every(i => i.see && (i.sources || []).every(x => !x.quote && !x.verses && !x.note) && !i.mnemonic && !i.note) && !Object.values(mut).some(i => /أيام ا معدود/.test(i.title)), String(refOnly.length));
  check('v3 review flags → «قيد المراجعة»', Object.values(mut).filter(i => i.verifyFlags?.length).every(i => i.review) && Object.values(mut).filter(i => i.review).length >= 250);
  check('Flags kept: 8+ «غير منسوب لمؤلف», Facebook items carry «منقول عن» source + review flag', Object.values(mut).filter(i => i.unsourced).length >= 8 && Object.values(mut).filter(i => i.via?.length).every(i => i.review));
  const raw = idx.files.mutShards.map(f => fs.readFileSync(path.join(ROOT, 'data/knowledge', f.file), 'utf8')).join('') + Object.values(idx.files.quizzes).map(f => fs.readFileSync(path.join(ROOT, 'data/knowledge', f.file), 'utf8')).join('');
  check('Paid book «وعلامات»: page-image posts never shown; fb-taba-nisa hidden until its وعلامات question is resolved (and its quiz questions too)', !raw.includes('927566952862579') && !raw.includes('1287146926904578') && !Object.values(mut).some(i => (i.sources || []).some(x => String(x.name || '').startsWith('كتاب «وعلامات»'))) && !mut['fb-taba-nisa'] && !qz.questions.some(q => q.ref?.item === 'fb-taba-nisa') && !Object.values(idx.mut).flat().some(e => e[0] === 'fb-taba-nisa') && Object.values(mut).some(i => (i.sources || []).some(x => /منقول عن د\. سعيد حمزة/.test(x.name || ''))));
  check('No السلسبيل OCR text shipped', !JSON.stringify(taj).includes('السلسبيل') && !('salsabil' in taj.ra));
  check('Quizzes: v1 264 + v2 800 + v3 637 (minus hidden), every question has a source and one of the 6 groups', qz.questions.length >= 1650 && qz.questions.every(q => q.source && ['complete_ayah', 'which_surah', 'true_false', 'complete_verse', 'ruling', 'decode'].includes(q.group)));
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
  await page.waitForSelector('#rkSheet .rk-gcard', { timeout: 8000 });
  await page.waitForTimeout(300);
  const sh = await page.evaluate(() => {
    const s = document.getElementById('rkSheet'); const c = s.querySelector('.rk-gcard');
    return { title: s.querySelector('.rk-title').textContent, cards: [...s.querySelectorAll('.rk-gcard')].filter(x => !x.closest('[hidden]')).length,
      more: s.querySelector('[data-rk-gmore]')?.textContent || '', ayahs: c.querySelectorAll('.rk-gayah').length, here: c.querySelectorAll('.rk-pos.is-here').length,
      diff: s.querySelectorAll('.rk-gtext .rk-diff').length, type: c.querySelector('.rk-type')?.textContent || '', lvl: c.querySelector('.rk-lvl-1,.rk-lvl-0')?.textContent || '',
      srcSum: c.querySelector('.rk-src-box > summary')?.textContent || '', srcOpen: c.querySelector('.rk-src-box')?.open, badge: s.querySelector('.rk-foot')?.textContent || '' };
  });
  check('Tap on a marked word opens «متشابهات النساء 57»: at most 2 cards, then one «في N متشابهات تانية في الآية دي ←» button', /النساء 57/.test(sh.title) && sh.cards >= 1 && sh.cards <= 2 && (!sh.more || /^في \d+ متشابهات تانية في الآية دي ←$/.test(sh.more)), JSON.stringify(sh));
  check('Card: ayahs side by side (current first, «هنا»), differing word coloured, type + level label, «المصادر» collapsed, sheikh-review badge', sh.ayahs >= 2 && sh.here === 1 && sh.diff >= 1 && /زيادة|حرف|تقديم|آخر الآية|كلمة|نفس اللفظ|موضع واحد/.test(sh.type) && /أساسي|تفاصيل/.test(sh.lvl) && /^المصادر \(\d+\)$/.test(sh.srcSum) && sh.srcOpen === false && /مراجعة شيخ/.test(sh.badge), JSON.stringify(sh));
  if (sh.more) {
    await page.evaluate(() => document.querySelector('#rkSheet [data-rk-gmore]').click());
    const ex = await page.evaluate(() => ({ btn: !!document.querySelector('#rkSheet [data-rk-gmore]'), cards: document.querySelectorAll('#rkSheet .rk-gmore-list .rk-gcard').length }));
    check('«في N متشابهات تانية…» expands the rest in place (button disappears)', !ex.btn && ex.cards >= 1, JSON.stringify(ex));
  }
  await page.evaluate(() => document.querySelector('#rkSheet .rk-gcard .rk-src-box [data-rk-items]')?.closest('details')?.setAttribute('open', ''));
  await page.evaluate(() => document.querySelector('#rkSheet .rk-gcard .rk-src-box [data-rk-items]')?.click());
  await page.waitForSelector('#rkSheet .rk-item', { timeout: 8000, state: 'attached' });
  const det = await page.evaluate(() => ({ items: document.querySelectorAll('#rkSheet .rk-item').length, src: document.querySelectorAll('#rkSheet .rk-src-box').length }));
  check('«كل التفاصيل ←» opens the full source entries for the card', det.items >= 1 && det.src >= 1, JSON.stringify(det));
  await page.evaluate(() => window.RAFIQ_KNOW.openAyah(4, 57));
  await page.waitForSelector('#rkSheet .rk-gcard', { timeout: 8000 });
  await page.evaluate(() => [...document.querySelectorAll('#rkSheet .rk-gcard .rk-pos')].find(b => !b.classList.contains('is-here') && !/^4:/.test(b.dataset.rkGo))?.click());
  await page.waitForTimeout(900);
  const jumped = await page.evaluate(() => ({ sheet: !!document.getElementById('rkSheet'), page: window.RAFIQ_MUSHAF.currentPage().page }));
  check('Tapping an ayah in a card closes the sheet and jumps to that mushaf page', !jumped.sheet && jumped.page !== 87, JSON.stringify(jumped));

  // صفحة المصحف: زرار واحد «📌 متشابهات الصفحة (N)» → أول 2 بس + «في N متشابهات تانية في الصفحة دي ←»
  await go(87);
  const pb = await page.evaluate(() => document.querySelector('.rk-page-groups-btn')?.textContent || '');
  await page.evaluate(() => document.querySelector('.rk-page-groups-btn')?.click());
  await page.waitForSelector('#rkSheet .rk-gcard', { timeout: 8000 });
  const pg = await page.evaluate(() => { const s = document.getElementById('rkSheet'); const cs = [...s.querySelectorAll('.rk-gblock > .rk-gcard')]; return { title: s.querySelector('.rk-title').textContent, top: cs.length, more: s.querySelector('[data-rk-gmore]')?.textContent || '', ns: cs.map(c => c.querySelector('.rk-lvl-1') ? 1 : 0) }; });
  const n87 = Number((pb.match(/\((\d+)\)/) || [])[1] || 0);
  check('Calm line under the page «📌 متشابهات الصفحة دي (N) ←» → top 2 cards + «في N-2 متشابهات تانية في الصفحة دي ←»', n87 > 2 && /صفحة 87/.test(pg.title) && pg.top === 2 && pg.more === `في ${n87 - 2} متشابهات تانية في الصفحة دي ←`, JSON.stringify({ pb, pg }));
  await page.evaluate(() => window.RAFIQ_KNOW.closeSheet());
  // لخبطة المستخدم بتيجي الأول
  await page.evaluate(() => window.RAFIQ_MEM.recordConfusion({ s: 4, a: 57, type: 'confused', confusedWith: { s: 4, a: 122 } }));
  await page.evaluate(() => window.RAFIQ_KNOW.openAyah(4, 57));
  await page.waitForSelector('#rkSheet .rk-gcard', { timeout: 8000 });
  const mine = await page.evaluate(() => { const c = document.querySelector('#rkSheet .rk-gcard'); return { mine: c.classList.contains('is-mine'), tag: c.querySelector('.rk-mine')?.textContent || '', refs: [...c.querySelectorAll('.rk-gayah .rk-pos')].map(b => b.dataset.rkGo) }; });
  check('User\'s own «اتلخبطت مع…» slip comes first, marked «اتلخبطت هنا قبل كده»', mine.mine && /اتلخبطت هنا/.test(mine.tag) && mine.refs.includes('4:122'), JSON.stringify(mine));
  await page.evaluate(() => { const c = (window.RAFIQ_MEM.getAllConfusions() || []).find(x => x.s === 4 && x.a === 57); if (c) window.RAFIQ_MEM.removeConfusion(c.id); window.RAFIQ_KNOW.closeSheet(); });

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
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !e.closest('[hidden],[aria-hidden="true"],.mushaf-index,#mushafVerses,.ayah-action-bar,#mushafAyahBar') && !(e.closest('details:not([open])') && e.tagName !== 'SUMMARY') && e.id !== 'mushafRetryFontBtn' && !e.closest('.rk-page-groups-row'); // سطر المتشابهات تحت الصفحة مش زرار في الشريط
    }).length;
  });
  check('Ayah tap bar shows «📌 ضابط» when the ayah has one; visible mushaf toolbar controls stay 7 (the calm «متشابهات الصفحة دي» line under the page is not a toolbar button)', barBtn && visible === 7, `bar=${barBtn} visible=${visible}`);

  // ayah study panel: overview + tajweed
  await page.evaluate(() => window.openAyahStudy(2, 7));
  await page.waitForSelector('#ayahStudyInner', { timeout: 6000 });
  await page.evaluate(() => document.querySelector('#study-tab-tajweed').click());
  await page.waitForSelector('#ayahStudyInner .rk-study .rk-taj-row', { timeout: 10000, state: 'attached' });
  await page.waitForTimeout(400); await page.waitForSelector('#ayahStudyInner .rk-study .rk-taj-row', { timeout: 5000, state: 'attached' });  // لو التبويب اترسم تاني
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
  await page.waitForSelector('#rkSheet .rk-q', { timeout: 10000 });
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
  const nd = await page.evaluate(() => { const el = document.querySelector('[data-today-step="new"] .rk-page-dawabit'); return el ? { hidden: el.hidden, title: el.querySelector('.rk-gtitle')?.textContent || '', top: el.querySelectorAll('.rk-gblock > .rk-gcard').length, more: el.querySelector('[data-rk-gmore]')?.textContent || '', diff: el.querySelectorAll('.rk-diff').length } : null; });
  check('«النهارده» new-hifz step (النساء 56–58): «📌 متشابهات الصفحة دي» with the top 2 cards + one «في N متشابهات تانية…» button', nd && !nd.hidden && /متشابهات الصفحة دي/.test(nd.title) && nd.top >= 1 && nd.top <= 2 && nd.diff >= 1 && (nd.top < 2 || /^في \d+ متشابهات تانية في الصفحة دي ←$/.test(nd.more)), JSON.stringify(nd));
  await page.evaluate(() => { window.RAFIQ_MEM.setPlanPreset({ unit: 'ayahs', amount: 3, startSurah: 111, startAyah: 1 }); });
  await goto(page, 'quran'); await goto(page, 'home');
  await page.waitForTimeout(700);
  const nd2 = await page.evaluate(() => { const el = document.querySelector('[data-today-step="new"] .rk-page-dawabit'); return el ? el.hidden : 'none'; });
  check('…and shows nothing when the page has no ضابط (المسد)', nd2 === true || nd2 === 'none', String(nd2));

  // v3: بند إحالة بس (الإسكافي، OCR) → «انظر: …» + «قيد المراجعة»، من غير نص منقول
  await page.evaluate(() => window.RAFIQ_KNOW.openItems(['isk-001'], { cur: '2:35' }));
  await page.waitForSelector('#rkSheet .rk-item', { timeout: 8000 });
  const ro = await page.evaluate(() => { const s = document.getElementById('rkSheet'); return { see: s.querySelector('.rk-see')?.textContent || '', review: !!s.querySelector('.rk-review'), quote: !!s.querySelector('.rk-quote'), pos: s.querySelectorAll('.rk-pos').length }; });
  check('Reference-only item (درة التنزيل, OCR): shows «انظر: …، ص n» + «قيد المراجعة», positions, and no quoted text', /^انظر: درة التنزيل/.test(ro.see) && /ص \d+/.test(ro.see) && ro.review && !ro.quote && ro.pos >= 2, JSON.stringify(ro));
  await page.evaluate(() => window.RAFIQ_KNOW.closeSheet());
  // المكتبة: البحث بكتابة عادية بيلاقي النص العثماني
  await page.evaluate(() => window.RAFIQ_KNOW.openLibrary());
  await page.waitForSelector('#rkSheet .rk-search', { timeout: 8000 });
  await page.fill('#rkSheet .rk-search', 'خالدين فيها ابدا');
  const lib3 = await page.evaluate(() => { const r = [...document.querySelectorAll("#rkSheet .rk-lib-row")]; return { all: r.length, shown: r.filter(b => !b.hidden).length }; });
  check('Library lists all ضوابط and plain typing («خالدين فيها ابدا») finds Uthmani titles', lib3.all >= 900 && lib3.shown >= 1 && lib3.shown < 60, JSON.stringify(lib3));
  await page.evaluate(() => window.RAFIQ_KNOW.closeSheet());

  // القراءة المريحة: زرار الرجوع يرجّع للمصحف ومايقفلش التطبيق
  await goto(page, 'quran');
  const opened = await page.evaluate(() => window.RAFIQ_COMFORT.open({ s: 2, a: 5 }));
  await page.waitForTimeout(500);
  await page.goBack().catch(() => {}); await page.waitForTimeout(900);
  const cr = await page.evaluate(() => ({ inApp: !!window.RAFIQ_MEM, hidden: document.getElementById('comfortReader')?.hidden, view: document.body.dataset.view }));
  check('Comfort reader: phone/browser back returns to the mushaf (app stays open)', opened !== false && cr.inApp && cr.hidden === true && cr.view === 'quran', JSON.stringify(cr));
  // الاختبار للقرآن كله + اختيار سورة/جزء (29/11: المحتوى للتطبيق العام، مش سور معيّنة)
  const qsAll = qz.questions;
  const surahsWithQ = new Set(qsAll.filter(q => q.s).map(q => q.s));
  const juzWithQ = new Set(qsAll.filter(q => q.j).map(q => q.j));
  check('Quizzes cover the whole Quran: every one of 114 surahs and 30 juz has questions; «اكتب الآيات اللي بتبدأ/بتنتهي» + «أكمل الآية والآيتين» in ≥90 surahs', surahsWithQ.size === 114 && juzWithQ.size === 30 && new Set(qsAll.filter(q => ['starts_with_list', 'ends_with_list', 'complete_plus_two'].includes(q.type)).map(q => q.s)).size >= 90, `${surahsWithQ.size} surahs / ${juzWithQ.size} juz`);
  const rulesAll = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tajweed/rules.json'), 'utf8')).rules;
  check('Tajweed examples spread over the whole mushaf (one per quarter of the pages), not a fixed list of surahs', rulesAll.filter(r => r.examples.length === 4).every(r => [0, 1, 2, 3].every(q => r.examples.some(e => Math.min(3, Math.floor((e.page - 1) / 151)) === q))), '');
  await page.evaluate(() => window.RAFIQ_KNOW.openQuiz('mut'));
  await page.waitForSelector('#rkSheet .rk-scope-select', { timeout: 8000 });
  await page.selectOption('#rkSheet .rk-scope-select', 's19');
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector('#rkSheet [data-rk-qg="*"]')?.click());
  await page.waitForSelector('#rkSheet .rk-q', { timeout: 8000 });
  const qsc = await page.evaluate(() => ({ kick: document.querySelector('#rkSheet .rk-kicker, #rkSheet .rk-kick')?.textContent || document.getElementById('rkSheet').textContent.slice(0, 200), n: document.querySelector('#rkSheet .rk-kick2')?.textContent || '' }));
  // تأكد من إن كل سؤال في الجلسة من مريم: نعدّي على الأسئلة بإظهار الإجابة
  let fromScope = 0, seen = 0;
  for (let k = 0; k < 10; k++) {
    const st = await page.evaluate(() => { const b = document.getElementById('rkSheet'); if (!b.querySelector('.rk-q')) return null; const ch = b.querySelector('.rk-choice'); if (ch) ch.click(); else b.querySelector('[data-rk-reveal]')?.click(); const refs = [...b.querySelectorAll('.rk-answer .rk-pos')].map(x => x.dataset.rkGo); const nx = b.querySelector('[data-rk-next]:not([hidden])') || b.querySelector('[data-self="1"]'); return { refs, nx: !!nx }; });
    if (!st) break; seen++;
    if (!st.refs.length || st.refs.some(r => r.startsWith('19:'))) fromScope++;
    await page.evaluate(() => { const b = document.getElementById('rkSheet'); (b.querySelector('[data-rk-next]:not([hidden])') || b.querySelector('[data-self="1"]'))?.click(); });
    await page.waitForTimeout(120);
  }
  check('Quiz scope «مريم»: session label shows the surah and every question is about مريم (its positions include مريم)', /مريم/.test(qsc.kick) && seen >= 3 && fromScope === seen, JSON.stringify({ kick: qsc.kick.slice(0, 80), seen, fromScope }));
  await page.evaluate(() => window.RAFIQ_KNOW.closeSheet());
  // ملاحظات الربط من دروس أ. أمل ثابت (29/11): في سياق الآية، نفس العلامة، المصدر + لينك الدرس، الـ low متخبّية
  const NSRC = path.join(ROOT, '../content-research/amal-thabet-notes-v1.json');  // ملف البحث مش في المستودع — لو مش موجود بنتأكد من المشحون بس
  const notesSrc = fs.existsSync(NSRC) ? JSON.parse(fs.readFileSync(NSRC, 'utf8')).notes : [{ id: '__none__', confidence: 'low' }];
  const notesShip = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/knowledge/notes-amal.json'), 'utf8')).notes;
  const lowIds = notesSrc.filter(n => n.confidence === 'low').map(n => n.id);
  check('Amal Thabet notes shipped: every non-low note (≥270), no low-clarity note, each has «من دروس أ. أمل ثابت» + lesson link, no user name', Object.keys(notesShip).length >= 270 && lowIds.length > 0 && lowIds.every(id => !notesShip[id]) && Object.values(notesShip).every(n => n.source === 'من دروس أ. أمل ثابت' && /^https:\/\/(www\.)?youtube\.com\//.test(n.lesson || '')) && !/مصطفى/.test(JSON.stringify(notesShip)), JSON.stringify({ n: Object.keys(notesShip).length, low: lowIds.length }));
  await page.evaluate(() => window.RAFIQ_KNOW.openAyah(2, 84));
  await page.waitForSelector('#rkSheet .rk-note-item', { timeout: 8000, state: 'attached' });  // مقفولة جوه details لما فيه ضوابط كمان
  const nt = await page.evaluate(() => { const b = document.getElementById('rkSheet'); const it = b.querySelector('.rk-note-item'); return { fold: b.querySelector('.rk-notes-fold summary')?.textContent || '', idea: it.querySelector('.rk-rule')?.textContent || '', link: it.querySelector('.rk-note-src a')?.getAttribute('href') || '', tgt: it.querySelector('.rk-note-src a')?.target, txt: it.querySelector('.rk-note-src')?.textContent || '' }; });
  check('Ayah 2:84 sheet: «🔗 ربط من دروس أ. أمل ثابت» with the note, source line + lesson link in a new tab', /أمل ثابت/.test(nt.fold) && nt.idea.length > 10 && /youtube\.com/.test(nt.link) && nt.tgt === '_blank' && /من دروس أ\. أمل ثابت/.test(nt.txt), JSON.stringify(nt).slice(0, 300));
  await page.evaluate(() => window.RAFIQ_KNOW.closeSheet());
  const st2 = await page.evaluate(async () => { const box = document.createElement('div'); document.body.appendChild(box); const ks = Object.keys((await window.RAFIQ_KNOW.loadIndex()).notes); let k = null; for (const x of ks) { const [s0, a0] = x.split(':').map(Number); if (!(await window.RAFIQ_KNOW.groupsForAyah(s0, a0)).list.length) { k = x; break; } } const [s, a] = k.split(':').map(Number); await window.RAFIQ_KNOW.decorateStudy(box, 'overview', s, a); const r = { k, fold: box.querySelector('.rk-notes-fold') ? box.querySelector('.rk-notes-fold summary').textContent : '', open: box.querySelector('.rk-notes-fold')?.open, has: window.RAFIQ_KNOW.hasAyahKnowledge(s, a) }; box.remove(); return r; });
  check('«دراسة الآية» → نظرة عامة: an ayah with only a ربط note shows a collapsed «🔗 ربط من دروس أ. أمل ثابت» fold', /أمل ثابت/.test(st2.fold) && st2.open === false && st2.has === true, JSON.stringify(st2));
  check('no uncaught JavaScript errors (knowledge v3)', page.jsErrors.length === 0, page.jsErrors.join(' | '));
  await page.close();
}
