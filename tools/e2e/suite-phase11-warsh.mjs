import fs from 'node:fs';
import path from 'node:path';
import { ROOT, freshPage, finishOnboarding, goto } from './lib.mjs';
export const name = 'stage 11: «من حفص إلى ورش» (off by default, toggle keeps page + Hafs text, farsh colouring = data, flip shows exact Warsh source text and back restores Hafs, filter, notice + review badge, no invented explanations, whole Quran in 30 lazy juz files, different-word-count spans, calm message when a juz file is unavailable, backup, offline)';

// Fixture pages (Madani): 582 = النبأ 78:1–30, 585 = عبس 80:1–40, 595 = البلد 90:19 → الليل 92:9 (الشمس 91:15),
// 604 = الإخلاص/الفلق/الناس, 2 = البقرة 2:1–5, 5 = 2:25–29 (only 2:25 in scope → partial), 300 = out of scope.
export async function run({ browser, url, check }) {
  // v2: the whole Quran, one file per juz + meta.json (merged here exactly like js/warsh-diff.js does)
  const wdir = path.join(ROOT, 'data', 'warsh');
  const data = { meta: JSON.parse(fs.readFileSync(path.join(wdir, 'meta.json'), 'utf8')).meta, words: {}, warshAyahs: {} };
  for (const f of Object.values(data.meta.files)) { const c = JSON.parse(fs.readFileSync(path.join(wdir, f.file), 'utf8')); Object.assign(data.words, c.words); Object.assign(data.warshAyahs, c.warshAyahs); }
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  check('sw.js precaches the Warsh script, data and font', ["'./js/warsh-diff.js'", "'./data/warsh/meta.json'", "'./assets/fonts/UthmanicWarsh-v3.0.woff2'"].every(x => sw.includes(x)) && sw.includes("'/data/warsh/juz-'") && sw.includes('rafiq-warsh-v2'));
  check('Whole Quran: 30 juz files, every file under 250 KB, 6236 Hafs ayahs covered, nothing missing', Object.keys(data.meta.files).length === 30 && Object.values(data.meta.files).every(f => f.bytes < 250000 && fs.statSync(path.join(wdir, f.file)).size === f.bytes) && data.meta.counts.ayahs === 6236 && data.meta.missingAyahs.length === 0, JSON.stringify(data.meta.counts));
  check('Different word counts handled as one farsh span (57:24 «هُوَ» has no Warsh word; 40:26 «أَوۡ أَن» ↔ «وَأَنْ»; 72:16 «وَأَلَّوِ» ↔ «وَأَن لَّوِ»)', data.words['57:24:10']?.f === 1 && data.words['57:24:10'].w === '' && data.words['40:26:13']?.w === 'وَأَنْ' && data.words['40:26:14']?.cont === 1 && data.words['72:16:1']?.f === 1 && data.words['72:16:1'].w.split(' ').length === 2 && data.words['72:16:1'].sp === 1);
  check('Al-Fatiha basmala: Warsh print basmala, marked as not counted (b:1), Warsh 1:1 starts at «الحمد»', data.words['1:1:1']?.b === 1 && data.words['1:2:1']?.wa === 1);
  check('Data names its sources, riwaya, tariq and says it is NOT reviewed', /ورش/.test(data.meta.riwaya) && /الأزرق/.test(data.meta.tariq) && data.meta.reviewed === false && /مجمع الملك فهد/.test(data.meta.warshSource.description) && data.meta.warshSource.version && data.meta.hafsSource.name && /موضع الكلمة|position/.test(data.meta.method));
  const fontBuf = fs.readFileSync(path.join(ROOT, 'assets', 'fonts', 'UthmanicWarsh-v3.0.woff2'));
  check('KFGQPC Warsh font is bundled unmodified (88,792 bytes, wOF2)', fontBuf.length === 88792 && fontBuf.subarray(0, 4).toString() === 'wOF2');

  const page = await freshPage(browser, url, { acceptDownloads: true });
  await finishOnboarding(page);
  await goto(page, 'quran');
  await page.waitForTimeout(400);
  const go = async p => { await page.evaluate(p => window.RAFIQ_MUSHAF.goToPage(p), p); await page.waitForFunction(p => window.RAFIQ_MUSHAF.currentPage().page === p && document.querySelector('#mushafVerses .mushaf-word'), p, { timeout: 8000 }); await page.waitForTimeout(350); await page.waitForFunction(() => !window.RAFIQ_WARSH.isOn() || (window.RAFIQ_WARSH.pageStats()?.covered > 0), null, { timeout: 8000 }).catch(() => {}); await page.waitForFunction(() => { if (!window.RAFIQ_WARSH.isOn()) return true; const st = window.RAFIQ_WARSH.pageStats(); return !document.querySelector('#mushafVerses.is-page-loading') && (st.farsh + st.usul === 0 || document.querySelector('#mushafVerses .warsh-farsh, #mushafVerses .warsh-usul-mark')); }, null, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(150); };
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
  for (const pg of [582, 585, 595, 604, 2, 1, 3, 106, 300, 590]) {
    await go(pg);
    const r = await page.evaluate(() => ({
      coloured: [...document.querySelectorAll('#mushafVerses .mushaf-word.warsh-farsh')].map(e => e.dataset.loc).sort(),
      locs: [...document.querySelectorAll('#mushafVerses .mushaf-word[data-loc]')].map(e => e.dataset.loc),
      marks: [...document.querySelectorAll('#mushafVerses .mushaf-word.warsh-usul-word')].map(e => e.dataset.loc).sort(),
    }));
    const expF = r.locs.filter(l => data.words[l]?.f).sort();
    const expU = r.locs.filter(l => data.words[l]?.u?.length && !data.words[l]?.f).sort();
    check(`Page ${pg}: coloured farsh words = data (${expF.length}) and green usul words = exactly the data's usul words (${expU.length})`, JSON.stringify(r.coloured) === JSON.stringify(expF) && JSON.stringify(r.marks) === JSON.stringify(expU), `got ${r.coloured.join(' ')} exp ${expF.join(' ')} | marks ${r.marks.length}/${expU.length}`);
    const full = await page.evaluate(() => ({ st: window.RAFIQ_WARSH.pageStats(), dis: document.getElementById('warshFlipBtn').disabled, txt: document.getElementById('warshStatus').textContent }));
    check(`Page ${pg}: Warsh data covers every word of the page, flip enabled, no «مش متاحة»`, full.st && full.st.covered === full.st.total && full.st.total > 0 && !full.dis && !/مش متاحة/.test(full.txt), JSON.stringify(full));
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
  const uloc = await page.evaluate(() => document.querySelector('#mushafVerses .mushaf-word.warsh-usul-word')?.dataset.loc);
  await page.click(`#mushafVerses .mushaf-word[data-loc="${uloc}"]`);
  await page.waitForTimeout(250);
  const up = await page.evaluate(() => { const p = document.getElementById('warshPopover'); return p && { t: p.textContent, rules: [...p.querySelectorAll('.warsh-pop-explain b')].map(b => b.textContent), w: p.querySelector('.warsh-warsh-text')?.textContent, h: p.querySelector('.warsh-hafs-text')?.textContent, listen: !!p.querySelector('.warsh-listen [data-wl="hafs"]') && !!p.querySelector('.warsh-listen [data-wl="warsh"]') }; });
  const ucol = await page.evaluate(l => { const e = document.querySelector(`#mushafVerses .mushaf-word[data-loc="${l}"]`); const f = document.querySelector('#mushafVerses .mushaf-word.warsh-farsh'); return { u: getComputedStyle(e).color, f: f ? getComputedStyle(f).color : null }; }, uloc);
  check('Usul (قاعدة عامة) words are coloured on the page in their own colour (green, not the farsh blue)', !!uloc && ucol.u === 'rgb(166, 232, 184)' && ucol.u !== ucol.f, JSON.stringify(ucol));
  check('Tapping a usul word opens its popover: Hafs vs Warsh word from the data + «اسمع الفرق» (▶ حفص / ▶ ورش)', up && up.w === data.words[uloc].w && up.h === data.words[uloc].h && up.listen, JSON.stringify({ uloc, w: up?.w, listen: up?.listen }));
  const usulSheet = await page.evaluate(() => !!document.querySelector('.ayah-actions-sheet.open, #ayahActionSheet.open, .ayah-sheet.open'));
  check('…and the usul tap does not also open the normal ayah actions', !usulSheet);
  check('No leftover line-edge usul markers', await page.evaluate(() => document.querySelectorAll('.warsh-usul-mark').length === 0));
  await page.keyboard.press('Escape');
  await go(3);
  await page.waitForFunction(() => document.querySelector('#mushafVerses .mushaf-word.warsh-usul-word.rk-mut'), null, { timeout: 8000 }).catch(() => {});
  const dual = await page.evaluate(() => document.querySelector('#mushafVerses .mushaf-word.warsh-usul-word.rk-mut')?.dataset.loc || null);
  if (dual) { await page.click(`#mushafVerses .mushaf-word[data-loc="${dual}"]`); await page.waitForTimeout(300); }
  const bothR = await page.evaluate(() => ({ warsh: !!document.querySelector('#warshPopover .warsh-listen'), rk: !!document.getElementById('rkSheet') }));
  check('A green usul word that also has a ضابط: the tap opens only the Warsh popover (no ضابط sheet behind it)', !!dual && bothR.warsh && !bothR.rk, JSON.stringify({ dual, ...bothR }));
  await page.keyboard.press('Escape'); await page.evaluate(() => document.getElementById('rkSheet')?.remove());
  await go(585);
  const ruleNames = Object.values(data.meta.rules);
  check('Usul word popover shows rule names from the data + «الشرح مش متاح لسه» + the named reference (البدور الزاهرة)', up && up.rules.length > 0 && up.rules.every(r => ruleNames.includes(r.replace(/:$/, ''))) && (up.t.match(/الشرح مش متاح لسه/g) || []).length === up.rules.length && /البدور الزاهرة/.test(up.t) && /غيث النفع/.test(up.t), up && up.t.slice(0, 200));
  await page.keyboard.press('Escape');

  // ── filter farsh / usul / both ──
  const cnt = () => page.evaluate(() => ({ f: document.querySelectorAll('#mushafVerses .warsh-farsh').length, u: document.querySelectorAll('#mushafVerses .warsh-usul-word').length }));
  const both = await cnt();
  await page.click('[data-warsh-filter="farsh"]'); await page.waitForTimeout(150); const fo = await cnt();
  await page.click('[data-warsh-filter="usul"]'); await page.waitForTimeout(150); const uo = await cnt();
  await page.click('[data-warsh-filter="both"]'); await page.waitForTimeout(150); const bo = await cnt();
  check('Filter: كلمات معيّنة hides usul colouring, قواعد عامة hides farsh colouring, الكل shows both', both.f > 0 && both.u > 0 && fo.f === both.f && fo.u === 0 && uo.f === 0 && uo.u >= both.u && bo.f === both.f && bo.u === both.u, JSON.stringify({ both, fo, uo, bo }));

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

  // ── pages that used to be out of the sample now have data; 40:26 (different word count) flips to the Warsh run ──
  await go(5);
  const part = await page.evaluate(() => ({ dis: document.getElementById('warshFlipBtn').disabled, st: document.getElementById('warshStatus').textContent }));
  check('Page 5 (was partial in the sample): full data now, flip enabled', !part.dis && !/جزء من الصفحة/.test(part.st), JSON.stringify(part));
  const p4026 = await page.evaluate(() => { const ap = window.RAFIQ_QURAN_INDEX?.pageForAyah?.(40, 26); return ap || null; });
  check('pageForAyah(40, 26) found', !!p4026);
  if (p4026) {
    await go(p4026);
    await page.click('#warshFlipBtn'); await page.waitForTimeout(500);
    const fl = await page.evaluate(() => ({ a: document.querySelector('.mushaf-word[data-loc="40:26:13"]')?.textContent, b: document.querySelector('.mushaf-word[data-loc="40:26:14"]')?.textContent }));
    check(`Page ${p4026}: flip shows Warsh «وَأَنْ» in place of Hafs «أَوۡ أَن» (one run, second slot empty)`, fl.a === 'وَأَنْ' && fl.b === '', JSON.stringify(fl));
    await page.click('#warshFlipBtn'); await page.waitForTimeout(400);
  }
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
    const d = await caches.match('./data/warsh/meta.json'), f = await caches.match('./assets/fonts/UthmanicWarsh-v3.0.woff2'), j = await caches.match('./js/warsh-diff.js');
    return !!(d && f && j);
  }, null, { timeout: 20000, polling: 500 }).then(() => true).catch(() => false);
  check('After first load the service worker has cached warsh-diff.js, data/warsh/meta.json and the Warsh font', cached);
  // turning the feature on (online) downloads all 30 juz files in the background into 'rafiq-warsh-v2'
  await goto(p2, 'quran');
  await p2.evaluate(s => document.querySelector(s).click(), '#mushafWarshBtn');
  let allCached = false;
  for (let i = 0; i < 90 && !allCached; i++) {
    allCached = (await p2.evaluate(async () => { const c = await caches.open('rafiq-warsh-v2'); return (await c.keys()).filter(k => /\/data\/warsh\/juz-\d\d\.json\?v=/.test(k.url)).length; })) === 30;
    if (!allCached) await p2.waitForTimeout(1000);
  }
  check('Feature ON (online): all 30 juz files get cached for offline use (rafiq-warsh-v2)', allCached);
  await p2.evaluate(s => document.querySelector(s).click(), '#mushafWarshBtn');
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
  await p2.click('#warshFlipBtn').catch(() => {}); await p2.waitForTimeout(300);
  await p2.evaluate(() => window.RAFIQ_MUSHAF.goToPage(300)); await p2.waitForTimeout(1200);
  const off300 = await p2.evaluate(() => ({ st: window.RAFIQ_WARSH.pageStats(), txt: document.getElementById('warshStatus')?.textContent }));
  check('Offline: page 300 (juz 15) also has full Warsh data from the cache', off300.st?.covered === off300.st?.total && off300.st?.total > 0 && !/مش متاحة|ماتحمّلتش/.test(off300.txt || ''), JSON.stringify(off300));
  await p2.context().close();
  // ── a juz file that can't be loaded (offline, never cached) → calm message, flip disabled, nothing invented ──
  {
    const ctx4 = await browser.newContext({ viewport: { width: 400, height: 900 }, locale: 'ar', serviceWorkers: 'block' });
    const p4 = await ctx4.newPage(); p4.jsErrors = []; p4.on('pageerror', e => p4.jsErrors.push(e.message)); p4.on('dialog', d => d.accept());
    const o4 = new URL(url).origin;
    await p4.route('**/*', r => { const u = r.request().url(); if (/\/data\/warsh\/juz-15\.json/.test(u)) return r.abort(); if (u.startsWith(o4)) return r.continue(); return r.abort(); });
    await p4.goto(url, { waitUntil: 'load' }); await p4.waitForTimeout(1200);
    await finishOnboarding(p4); await goto(p4, 'quran');
    await p4.evaluate(() => { localStorage.setItem('rafiq-warsh-v1', JSON.stringify({ on: true, filter: 'both' })); });
    await p4.evaluate(() => window.RAFIQ_MUSHAF.goToPage(300)); await p4.waitForTimeout(600);
    await p4.evaluate(s => document.querySelector(s).click(), '#mushafWarshBtn'); await p4.waitForTimeout(300);
    if (!(await p4.evaluate(() => window.RAFIQ_WARSH.isOn()))) { await p4.evaluate(s => document.querySelector(s).click(), '#mushafWarshBtn'); }
    await p4.waitForTimeout(1500);
    const m4 = await p4.evaluate(() => ({ txt: document.getElementById('warshStatus')?.textContent, dis: document.getElementById('warshFlipBtn')?.disabled, n: document.querySelectorAll('.warsh-farsh,.warsh-usul-word').length }));
    check('Juz file not available (offline, never cached): calm «لسه ماتحمّلتش… افتح الميزة مرة وإنت متصل بالنت» message, flip disabled, nothing coloured', /ماتحمّلتش/.test(m4.txt || '') && m4.dis && m4.n === 0, JSON.stringify(m4));
    check('…and no JS errors', p4.jsErrors.length === 0, p4.jsErrors.join(' | '));
    await ctx4.close();
  }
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
  await p3.waitForFunction(() => document.querySelector('#mushafVerses .mushaf-page-lines.is-qpc-v2 .mushaf-word') && window.RAFIQ_MUSHAF.currentPage().page === 603, null, { timeout: 30000 }).catch(() => {});  // 30s: تحت حمل التشغيل الكامل الصفحة بتتأخر
  await p3.waitForTimeout(500);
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
  const qB = await qSnap(); const dlq = qB.split('\n').filter((l, i) => l !== q0.split('\n')[i]);
  check('QPC page-font mode: back to Hafs restores byte-identical glyph spans', qB === q0 && q0.length > 0, dlq.slice(0, 2).join(' || ').slice(0, 300) + ' / ' + q0.split('\n').filter((l, i) => l !== qB.split('\n')[i]).slice(0, 2).join(' || ').slice(0, 300));
  check('QPC mode: no JS errors', p3.jsErrors.length === 0, p3.jsErrors.join(' | ').slice(0, 300));
  await p3.context().close();
}
