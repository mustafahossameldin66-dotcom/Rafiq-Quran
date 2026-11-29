import fs from 'node:fs';
import path from 'node:path';
import { ROOT, freshPage, finishOnboarding, goto } from './lib.mjs';
export const name = 'stage 11: «من حفص إلى ورش» (off by default, toggle keeps page + Hafs text, farsh colouring = data, flip shows exact Warsh source text and back restores Hafs, filter, notice + review badge, no invented explanations, out-of-scope, backup, offline)';

// Fixture pages (Madani): 582 = النبأ 78:1–30, 585 = عبس 80:1–40, 595 = البلد 90:19 → الليل 92:9 (الشمس 91:15),
// 604 = الإخلاص/الفلق/الناس, 2 = البقرة 2:1–5, 5 = 2:25–29 (only 2:25 in scope → partial), 300 = out of scope.
export async function run({ browser, url, check }) {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'warsh-diff-v1.json'), 'utf8'));
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  check('sw.js precaches the Warsh script, data and font', ["'./js/warsh-diff.js'", "'./data/warsh-diff-v1.json'", "'./assets/fonts/UthmanicWarsh-v3.0.woff2'"].every(x => sw.includes(x)));
  check('Data names its sources, riwaya, tariq and says it is NOT reviewed', /ورش/.test(data.meta.riwaya) && /الأزرق/.test(data.meta.tariq) && data.meta.reviewed === false && /مجمع الملك فهد/.test(data.meta.warshSource.description) && data.meta.warshSource.version && data.meta.hafsSource.name && /موضع الكلمة|position/.test(data.meta.method));
  const fontBuf = fs.readFileSync(path.join(ROOT, 'assets', 'fonts', 'UthmanicWarsh-v3.0.woff2'));
  check('KFGQPC Warsh font is bundled unmodified (88,792 bytes, wOF2)', fontBuf.length === 88792 && fontBuf.subarray(0, 4).toString() === 'wOF2');

  const page = await freshPage(browser, url, { acceptDownloads: true });
  await finishOnboarding(page);
  await goto(page, 'quran');
  await page.waitForTimeout(400);
  const go = async p => { await page.evaluate(p => window.RAFIQ_MUSHAF.goToPage(p), p); await page.waitForFunction(p => window.RAFIQ_MUSHAF.currentPage().page === p && document.querySelector('#mushafVerses .mushaf-word'), p, { timeout: 8000 }); await page.waitForTimeout(350); };
  const snap = () => page.evaluate(() => {
    const words = [...document.querySelectorAll('#mushafVerses .mushaf-word[data-loc]')];
    return { page: window.RAFIQ_MUSHAF.currentPage().page, text: document.querySelector('#mushafVerses .mushaf-page-lines')?.textContent || '', html: words.map(w => w.dataset.loc + '|' + w.innerHTML).join('\n') };
  });

  // ── off by default ──
  await go(585);
  const def = await page.evaluate(() => ({ btn: !!document.getElementById('mushafWarshBtn'), pressed: document.getElementById('mushafWarshBtn')?.getAttribute('aria-pressed'), panel: document.getElementById('warshPanel')?.hidden, farsh: document.querySelectorAll('.warsh-farsh').length, ls: localStorage.getItem('rafiq-warsh-v1') }));
  check('«فروق ورش» button is on the page actions and the feature is OFF by default (nothing coloured)', def.btn && def.pressed === 'false' && def.panel === true && def.farsh === 0 && !def.ls, JSON.stringify(def));

  // ── toggle on/off keeps page and identical Hafs text ──
  const before = await snap();
  await page.evaluate(s => document.querySelector(s).click(), '#mushafWarshBtn');
  await page.waitForFunction(() => window.RAFIQ_WARSH.pageStats() && document.querySelector('#warshPanel:not([hidden])'), null, { timeout: 8000 });
  await page.waitForTimeout(200);
  const on = await snap();
  const onUi = await page.evaluate(() => ({ notice: document.getElementById('warshNotice')?.textContent.trim(), badge: document.getElementById('warshBadge')?.textContent, status: document.getElementById('warshStatus')?.textContent, visibleNotice: document.getElementById('warshNotice')?.offsetHeight > 0, visibleBadge: document.getElementById('warshBadge')?.offsetHeight > 0 }));
  check('Toggle ON keeps the same page and leaves the Hafs words untouched', on.page === 585 && on.html === before.html, `${on.page}`);
  check('Fixed notice «دي أداة توضيح، والقراءة بورش بتتاخد بالتلقي من شيخ» is shown', onUi.notice === 'دي أداة توضيح، والقراءة بورش بتتاخد بالتلقي من شيخ' && onUi.visibleNotice, JSON.stringify(onUi));
  check('Clear «لسه محتاج مراجعة شيخ مُجاز في ورش» badge is shown', /لسه محتاج مراجعة شيخ مُجاز في ورش/.test(onUi.badge) && onUi.visibleBadge);
  await page.evaluate(s => document.querySelector(s).click(), '#mushafWarshBtn');
  await page.waitForTimeout(250);
  const off = await snap();
  const offUi = await page.evaluate(() => ({ farsh: document.querySelectorAll('.warsh-farsh,.warsh-usul-mark,.warsh-usul-word').length, panel: document.getElementById('warshPanel').hidden }));
  check('Toggle OFF: same page, byte-identical Hafs words, all marks removed', off.page === 585 && off.html === before.html && off.text === before.text && offUi.farsh === 0 && offUi.panel, JSON.stringify(offUi));
  await page.evaluate(s => document.querySelector(s).click(), '#mushafWarshBtn');
  await page.waitForTimeout(300);

  // ── farsh colouring = data, on fixture pages ──
  for (const pg of [582, 585, 595, 604, 2]) {
    await go(pg);
    const r = await page.evaluate(() => ({
      coloured: [...document.querySelectorAll('#mushafVerses .mushaf-word.warsh-farsh')].map(e => e.dataset.loc).sort(),
      locs: [...document.querySelectorAll('#mushafVerses .mushaf-word[data-loc]')].map(e => e.dataset.loc),
      marks: [...document.querySelectorAll('#mushafVerses .warsh-usul-mark')].flatMap(m => m.dataset.locs.split(',')).sort(),
    }));
    const expF = r.locs.filter(l => data.words[l]?.f).sort();
    const expU = r.locs.filter(l => data.words[l]?.u?.length).sort();
    check(`Page ${pg}: coloured farsh words = data (${expF.length}) and usul margin markers cover exactly the data's usul words (${expU.length})`, JSON.stringify(r.coloured) === JSON.stringify(expF) && JSON.stringify(r.marks) === JSON.stringify(expU), `got ${r.coloured.join(' ')} exp ${expF.join(' ')} | marks ${r.marks.length}/${expU.length}`);
  }
  await go(585);
  check('Fixture: 80:4 «فَتَنفَعَهُ» is coloured as farsh (Warsh: فَتَنفَعُهُ)', await page.evaluate(() => document.querySelector('.mushaf-word[data-loc="80:4:3"]')?.classList.contains('warsh-farsh')) && data.words['80:4:3'].w === 'فَتَنفَعُهُ');

  // ── tap farsh → Warsh reading ──
  await page.click('.mushaf-word[data-loc="80:4:3"]');
  await page.waitForTimeout(250);
  const pop = await page.evaluate(() => { const p = document.getElementById('warshPopover'); return p && { w: p.querySelector('.warsh-warsh-text')?.textContent, h: p.querySelector('.warsh-hafs-text')?.textContent, ff: getComputedStyle(p.querySelector('.warsh-warsh-text')).fontFamily, badge: /لسه محتاج مراجعة شيخ/.test(p.textContent), mech: /مقارنة آلية/.test(p.textContent), inView: p.getBoundingClientRect().right <= innerWidth && p.getBoundingClientRect().left >= 0 }; });
  check('Tapping a farsh word shows its Warsh reading from the data (Warsh font), marked as mechanical + needs review', pop && pop.w === 'فَتَنفَعُهُ' && pop.h === 'فَتَنفَعَهُ' && /RafiqWarsh/.test(pop.ff) && pop.badge && pop.mech && pop.inView, JSON.stringify(pop));
  const reviewOpen = await page.evaluate(() => !!document.querySelector('.ayah-actions-sheet.open, #ayahActionSheet.open, .ayah-sheet.open'));
  check('…and the tap does not also open the normal ayah actions', !reviewOpen);
  await page.keyboard.press('Escape');

  // ── usul marker → rule name + reference + «الشرح مش متاح لسه» (never an invented explanation) ──
  await page.click('#mushafVerses .warsh-usul-mark');
  await page.waitForTimeout(250);
  const up = await page.evaluate(() => { const p = document.getElementById('warshPopover'); return p && { t: p.textContent, rules: [...p.querySelectorAll('.warsh-pop-explain b')].map(b => b.textContent) }; });
  const ruleNames = Object.values(data.meta.rules);
  check('Usul marker shows rule names from the data + «الشرح مش متاح لسه» + the named reference (البدور الزاهرة)', up && up.rules.length > 0 && up.rules.every(r => ruleNames.includes(r.replace(/:$/, ''))) && (up.t.match(/الشرح مش متاح لسه/g) || []).length === up.rules.length && /البدور الزاهرة/.test(up.t) && /غيث النفع/.test(up.t), up && up.t.slice(0, 200));
  await page.keyboard.press('Escape');

  // ── filter farsh / usul / both ──
  const cnt = () => page.evaluate(() => ({ f: document.querySelectorAll('#mushafVerses .warsh-farsh').length, u: document.querySelectorAll('#mushafVerses .warsh-usul-mark').length }));
  const both = await cnt();
  await page.click('[data-warsh-filter="farsh"]'); await page.waitForTimeout(150); const fo = await cnt();
  await page.click('[data-warsh-filter="usul"]'); await page.waitForTimeout(150); const uo = await cnt();
  await page.click('[data-warsh-filter="both"]'); await page.waitForTimeout(150); const bo = await cnt();
  check('Filter: فرش بس hides usul markers, أصول بس hides farsh colouring, الاتنين shows both', both.f > 0 && both.u > 0 && fo.f === both.f && fo.u === 0 && uo.f === 0 && uo.u === both.u && bo.f === both.f && bo.u === both.u, JSON.stringify({ both, fo, uo, bo }));

  // ── flip Hafs → Warsh shows the source text exactly, and back restores identical Hafs ──
  for (const pg of [585, 604, 2]) {
    await go(pg);
    const hafs = await snap();
    await page.click('#warshFlipBtn');
    await page.waitForTimeout(700);
    const w = await page.evaluate(() => {
      const words = [...document.querySelectorAll('#mushafVerses .mushaf-word[data-loc]')];
      const byAyah = {};
      for (const el of words) { if (!el.classList.contains('warsh-word')) continue; const [s, a] = el.dataset.loc.split(':'); (byAyah[s] ??= []).push(el); }
      const ends = [...document.querySelectorAll('#mushafVerses .warsh-ayah-end')].map(e => ({ k: e.dataset.warshAyah, m: e.textContent }));
      const hiddenBadges = [...document.querySelectorAll('#mushafVerses .ayah-number-badge')].every(b => getComputedStyle(b).display === 'none');
      return { page: window.RAFIQ_MUSHAF.currentPage().page, view: window.RAFIQ_WARSH.view(), btn: document.getElementById('warshFlipBtn').textContent, words: words.filter(e => e.classList.contains('warsh-word')).map(e => [e.dataset.loc, e.textContent]), nonFlipped: words.filter(e => !e.classList.contains('warsh-word') && !e.classList.contains('warsh-hidden-end')).length, ends, hiddenBadges, ff: getComputedStyle(words[0]).fontFamily };
    });
    // every word = data; every Warsh ayah that starts and ends on this page = its official text, joined in order
    const wordOk = w.words.length > 0 && w.words.every(([l, t]) => t === data.words[l].w);
    const seq = {};
    for (const [l, t] of w.words) { const [s] = l.split(':'); const k = `${s}:${data.words[l].wa}`; (seq[k] ??= []).push(t); }
    const fullKeys = w.ends.map(e => e.k).filter(k => { const first = Object.keys(data.words).find(l => l.startsWith(k.split(':')[0] + ':') && `${k.split(':')[0]}:${data.words[l].wa}` === k); return first && w.words.some(([l]) => l === first); });
    const textOk = fullKeys.length > 0 && fullKeys.every(k => seq[k].join(' ') === data.warshAyahs[k].text);
    const markOk = w.ends.length > 0 && w.ends.every(e => e.m === data.warshAyahs[e.k].marker);
    check(`Page ${pg}: flip → Warsh text on the same page, every word and ${fullKeys.length} whole ayahs equal the official Warsh source exactly, Warsh ayah markers, Warsh font`, w.page === pg && w.view === 'warsh' && w.btn === 'ارجع لحفص' && wordOk && textOk && markOk && w.nonFlipped === 0 && w.hiddenBadges && /RafiqWarsh/.test(w.ff), JSON.stringify({ page: w.page, n: w.words.length, wordOk, textOk, markOk, nf: w.nonFlipped, hb: w.hiddenBadges, ff: w.ff.slice(0, 30) }));
    await page.click('#warshFlipBtn');
    await page.waitForTimeout(700);
    const back = await snap();
    const leftovers = await page.evaluate(() => document.querySelectorAll('#mushafVerses .warsh-word,#mushafVerses .warsh-ayah-end,#mushafVerses .warsh-hidden-end,.is-warsh-view').length);
    check(`Page ${pg}: back to Hafs restores byte-identical Hafs words on the same page`, back.page === pg && back.html === hafs.html && back.text === hafs.text && leftovers === 0, `${back.page} leftovers=${leftovers}`);
  }

  // Warsh view survives a page re-render (e.g. font switch) and turning the feature off returns to Hafs
  await go(604);
  const h604 = await snap();
  await page.click('#warshFlipBtn'); await page.waitForTimeout(500);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('rafiq-mushaf-page-rendered', { detail: { page: 604 } })));
  await page.waitForTimeout(300);
  const still = await page.evaluate(() => window.RAFIQ_WARSH.view() === 'warsh' && document.querySelectorAll('#mushafVerses .warsh-ayah-end').length);
  await page.evaluate(s => document.querySelector(s).click(), '#mushafWarshBtn'); await page.waitForTimeout(300);
  const offHafs = await snap();
  check('Turning «فروق ورش» off while showing Warsh goes back to the identical Hafs page', still > 0 && offHafs.html === h604.html && offHafs.page === 604);
  await page.evaluate(s => document.querySelector(s).click(), '#mushafWarshBtn'); await page.waitForTimeout(300);

  // ── partial page and out-of-scope page ──
  await go(5);
  const part = await page.evaluate(() => ({ dis: document.getElementById('warshFlipBtn').disabled, st: document.getElementById('warshStatus').textContent, n: document.querySelectorAll('.warsh-farsh,.warsh-usul-mark').length }));
  check('Page 5 (only 2:25 in scope): status says partial and the page flip is disabled (no half-Warsh page)', part.dis && /جزء من الصفحة بس/.test(part.st), JSON.stringify(part));
  await go(300);
  const oos = await page.evaluate(() => ({ dis: document.getElementById('warshFlipBtn').disabled, st: document.getElementById('warshStatus').textContent, n: document.querySelectorAll('.warsh-farsh,.warsh-usul-mark').length }));
  check('Out-of-scope page: «البيانات مش متاحة لسه» + the available scope, flip disabled, nothing coloured', oos.dis && /البيانات مش متاحة لسه/.test(oos.st) && /582–604/.test(oos.st) && oos.n === 0, JSON.stringify(oos));
  const digits = await page.evaluate(() => /[\u0660-\u0669\u06F0-\u06F9]/.test(document.getElementById('warshPanel').textContent));
  check('Panel uses Western digits only', !digits);

  // ── prefs persist + backup ──
  await page.click('[data-warsh-filter="farsh"]'); await page.waitForTimeout(100);
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(1500);
  await goto(page, 'quran'); await page.waitForTimeout(300);
  const rl = await page.evaluate(() => ({ on: window.RAFIQ_WARSH.isOn(), f: window.RAFIQ_WARSH.filter(), view: window.RAFIQ_WARSH.view() }));
  check('After reload: feature stays on with the chosen filter, but the page opens in Hafs', rl.on && rl.f === 'farsh' && rl.view === 'hafs', JSON.stringify(rl));
  await goto(page, 'settings');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.querySelector('#exportData').click())]);
  const backup = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  const bk = backup.localStorage?.['rafiq-warsh-v1'];
  const bkv = typeof bk === 'string' ? JSON.parse(bk) : bk;
  check('Backup export includes the Warsh settings (rafiq-warsh-v1)', bkv?.on === true && bkv?.filter === 'farsh', JSON.stringify(bk));
  check('No JS errors on the page', page.jsErrors.length === 0, page.jsErrors.join(' | ').slice(0, 300));
  await page.context().close();

  // ── offline after first load: SW precache serves data + font with the network off ──
  const p2 = await freshPage(browser, url);
  await finishOnboarding(p2);
  const cached = await p2.waitForFunction(async () => {
    const reg = await navigator.serviceWorker?.getRegistration(); if (!reg?.active) return false;
    const d = await caches.match('./data/warsh-diff-v1.json'), f = await caches.match('./assets/fonts/UthmanicWarsh-v3.0.woff2'), j = await caches.match('./js/warsh-diff.js');
    return !!(d && f && j);
  }, null, { timeout: 20000, polling: 500 }).then(() => true).catch(() => false);
  check('After first load the service worker has cached warsh-diff.js, the data and the Warsh font', cached);
  await p2.context().setOffline(true);
  await p2.reload({ waitUntil: 'load' }).catch(() => {});
  await p2.waitForTimeout(1500);
  await goto(p2, 'quran');
  await p2.evaluate(() => window.RAFIQ_MUSHAF.goToPage(604));
  await p2.waitForTimeout(800);
  await p2.evaluate(s => document.querySelector(s).click(), '#mushafWarshBtn');
  await p2.waitForFunction(() => window.RAFIQ_WARSH?.pageStats()?.covered > 0, null, { timeout: 8000 }).catch(() => {});
  await p2.click('#warshFlipBtn').catch(() => {});
  await p2.waitForTimeout(600);
  const offl = await p2.evaluate(async () => ({ view: window.RAFIQ_WARSH?.view(), words: document.querySelectorAll('#mushafVerses .warsh-word').length, font: await document.fonts.load('20px RafiqWarsh', 'ورش').then(f => f.length).catch(() => 0) }));
  check('Offline (network off, after first load): «فروق ورش» loads, flips page 604 to Warsh, and the Warsh font loads', offl.view === 'warsh' && offl.words > 10 && offl.font > 0, JSON.stringify(offl));
  await p2.context().close();
  // ── QPC page-font mode (the normal online mode): the QUL page font is routed to a local woff2 so the glyph layout path runs ──
  // (service worker blocked here so page.route sees the font request; any other non-local request is aborted)
  const ctx3 = await browser.newContext({ viewport: { width: 400, height: 900 }, locale: 'ar', serviceWorkers: 'block' });
  const p3 = await ctx3.newPage();
  p3.jsErrors = [];
  p3.on('pageerror', e => p3.jsErrors.push(e.message));
  p3.on('dialog', d => d.accept());
  const origin3 = new URL(url).origin;
  await p3.route('**/*', r => { const u = r.request().url(); if (u.startsWith(origin3)) return r.continue(); if (/static-cdn\.tarteel\.ai\/qul\/fonts\//.test(u)) return r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'font/woff2' }, body: fontBuf }); return r.abort(); });
  await p3.goto(url, { waitUntil: 'load' });
  await p3.waitForTimeout(1500);
  await finishOnboarding(p3);
  await goto(p3, 'quran');
  await p3.evaluate(() => window.RAFIQ_MUSHAF.goToPage(603));
  await p3.waitForFunction(() => document.querySelector('#mushafVerses .mushaf-page-lines.is-qpc-v2 .mushaf-word') && window.RAFIQ_MUSHAF.currentPage().page === 603, null, { timeout: 10000 }).catch(() => {});
  const qpcMode = await p3.evaluate(() => !!document.querySelector('#mushafVerses .mushaf-page-lines.is-qpc-v2'));
  const qSnap = () => p3.evaluate(() => [...document.querySelectorAll('#mushafVerses .mushaf-word[data-loc]')].map(w => w.dataset.loc + '|' + w.innerHTML).join('\n'));
  const q0 = await qSnap();
  await p3.evaluate(s => document.querySelector(s).click(), '#mushafWarshBtn');
  await p3.waitForFunction(() => window.RAFIQ_WARSH.pageStats()?.covered > 0, null, { timeout: 8000 }).catch(() => {});
  await p3.click('#warshFlipBtn').catch(() => {});
  await p3.waitForTimeout(600);
  const q1 = await p3.evaluate(() => {
    const all = [...document.querySelectorAll('#mushafVerses .mushaf-word[data-loc]')];
    return { flipped: all.filter(e => e.classList.contains('warsh-word')).map(e => [e.dataset.loc, e.textContent]), endHidden: all.filter(e => e.classList.contains('warsh-hidden-end')).every(e => getComputedStyle(e).display === 'none'), ends: all.filter(e => e.classList.contains('warsh-hidden-end')).length, rest: all.filter(e => !e.classList.contains('warsh-word') && !e.classList.contains('warsh-hidden-end')).length };
  });
  check('QPC page-font mode: the flip replaces every word glyph with the official Warsh word, hides the Hafs ayah-end glyphs and adds none of its own text', qpcMode && q1.flipped.length > 10 && q1.flipped.every(([l, t]) => t === data.words[l].w) && q1.ends > 0 && q1.endHidden && q1.rest === 0, JSON.stringify({ qpcMode, n: q1.flipped.length, ends: q1.ends, rest: q1.rest }));
  await p3.click('#warshFlipBtn').catch(() => {});
  await p3.waitForTimeout(600);
  check('QPC page-font mode: back to Hafs restores byte-identical glyph spans', (await qSnap()) === q0 && q0.length > 0);
  check('QPC mode: no JS errors', p3.jsErrors.length === 0, p3.jsErrors.join(' | ').slice(0, 300));
  await p3.context().close();
}
