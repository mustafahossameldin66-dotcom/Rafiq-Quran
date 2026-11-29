import fs from 'node:fs';
import path from 'node:path';
import { ROOT, freshPage, finishOnboarding, goto, installClock, MEM, memData } from './lib.mjs';
export const name = 'stage 13أ: «رفيقك» weekly card (button on تقدّمي, numbers = seeded engine data recomputed independently, every line toggle/editable, day details off by default and reset on every open, toggled-off lines absent from the drawn card, Western digits, no blame words, Web Share with a PNG file when canShare, PNG download otherwise, nothing sent before «شارك», companion name saved locally + in backup, offline)';

const BLAME = ['فاتك', 'فاتت', 'فايت', 'متأخر', 'اتأخرت', 'تأخرت', 'مقصر', 'مقصّر', 'قصّرت', 'قصرت', 'فشلت', 'ضيعت', 'ضيّعت', 'للأسف', 'غبت', 'كسلت'];
const EAST = /[\u0660-\u0669\u06F0-\u06F9]/;

/* Independent page maths: PAGE_BOUNDS parsed from quran-index.js + ayah counts from quran-uthmani.json */
function pageMaths() {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'quran-index.js'), 'utf8');
  const bounds = JSON.parse(/const PAGE_BOUNDS=(\[\[.*?\]\]);/.exec(src)[1]);
  const counts = JSON.parse(fs.readFileSync(path.join(ROOT, 'quran-uthmani.json'), 'utf8')).map(s => s.count);
  const pageOf = new Map(), perPage = new Map();
  bounds.forEach(([s, a, es, ea], i) => {
    let cs = s, ca = a, n = 0;
    while (true) { pageOf.set(`${cs}:${ca}`, i + 1); n++; if (cs === es && ca === ea) break; if (ca < counts[cs - 1]) ca++; else { cs++; ca = 1; } }
    perPage.set(i + 1, n);
  });
  const ayahs = (s, a, es, ea) => { const out = []; let cs = s, ca = a; while (true) { out.push(`${cs}:${ca}`); if (cs === es && ca === ea) break; if (ca < counts[cs - 1]) ca++; else { cs++; ca = 1; } } return out; };
  const pages = set => { let t = 0; for (const k of set) t += 1 / perPage.get(pageOf.get(k)); return t <= 0 ? 0 : Math.max(0.5, Math.round(t * 2) / 2); };
  return { ayahs, pages };
}

const cardState = page => page.evaluate(async () => {
  const drawn = await window.RAFIQ_COMPANION.whenRendered();
  const m = window.RAFIQ_COMPANION.getModel();
  return { drawn, model: m, ids: m.items.map(i => i.id), body: document.getElementById('companionSheet')?.innerText || '' };
});

export async function run({ browser, url, check }) {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  check('sw.js precaches js/companion-card.js (works offline)', sw.includes("'./js/companion-card.js'"));
  const src = fs.readFileSync(path.join(ROOT, 'js', 'companion-card.js'), 'utf8').replace(/const BLAME_WORDS = \[[^\]]*\];/, '');
  check('No blame word in any string of companion-card.js (outside the forbidden-words list itself)', !BLAME.some(w => src.includes(w)));
  const eng = fs.readFileSync(path.join(ROOT, 'js', 'memorization-engine.js'), 'utf8');
  check('Home «خلصت النهارده» box also offers «ابعت ملخص أسبوعي»', /id="todayCompleteCompanion">ابعت ملخص أسبوعي</.test(eng) && /RAFIQ_COMPANION\?\.open/.test(eng));
  const M = pageMaths();

  const page = await freshPage(browser, url, { acceptDownloads: true });
  const external = [];
  // The app's own content prefetch (e.g. page meanings) may try GETs in the background; what matters is that no request carries card data.
  page.on('request', r => { const u = r.url(); if (u.startsWith('data:') || u.startsWith('blob:')) return; external.push({ u, m: r.method(), body: r.postData() || '' }); });
  const dec = u => { try { return decodeURIComponent(u); } catch { return u; } };
  const leaks = () => external.filter(x => x.m !== 'GET' || (!x.u.startsWith(url) && /companion|weekly|عبدالله|rafiq-weekly|اسألني/.test(dec(x.u) + x.body)));
  const clock = await installClock(page);
  await clock.set(0);
  await finishOnboarding(page);

  // ── nothing done yet → card still neutral (no blame words) ──
  await goto(page, 'progress');
  const btn = await page.evaluate(() => { const b = document.getElementById('companionOpenBtn'); return { text: b?.textContent, visible: !!b && b.offsetParent !== null }; });
  check('«ابعت ملخص أسبوعي» button is on the تقدّمي page', btn.visible && /ابعت ملخص أسبوعي/.test(btn.text || ''), JSON.stringify(btn));
  await page.click('#companionOpenBtn');
  await page.waitForSelector('#companionCanvas');
  const empty = await cardState(page);
  check('Empty week: «أيام الخطة: 0 من 7» and 0 pages, no blame wording anywhere', empty.drawn.includes('أيام الخطة: 0 من 7') && empty.drawn.includes('حفظ جديد: 0 صفحة') && !BLAME.some(w => (empty.drawn.join(' ') + empty.body).includes(w)), JSON.stringify(empty.drawn));
  await page.click('#companionClose');

  // ── seed a real week through the engine ──
  await MEM(page, 'addPrior', 5, 1, 5, 120);
  await MEM(page, 'addPrior', 12, 1, 12, 111);
  const segs = (await memData(page)).reviewQueue.segments;
  await clock.set(1); await MEM(page, 'recordMistakes', segs[0].id, 0);
  await clock.set(2); await MEM(page, 'markNew', 2, 1, 2, 5);        // page 2
  await clock.set(4); await MEM(page, 'recordMistakes', segs[1]?.id || segs[0].id, 1);
  await clock.set(6); await MEM(page, 'markNew', 2, 6, 2, 16);       // page 3
  await clock.set(9); // window = days 3..9 → only day 4 (review) and day 6 (new) are inside
  await MEM(page, 'recordMistakes', (await memData(page)).reviewQueue.segments[0].id, 0); // day 9 review

  const d = await memData(page);
  const keyOf = async n => clock.key(n);
  const win = new Set(); for (let n = 3; n <= 9; n++) win.add(await keyOf(n));
  const revIds = d.history.filter(h => h.type === 'review' && win.has(h.key)).map(h => h.itemId);
  const revSet = new Set();
  for (const id of revIds) { const sg = d.reviewQueue.segments.find(s => s.id === id); if (sg) M.ayahs(sg.start.s, sg.start.a, sg.end.s, sg.end.a).forEach(k => revSet.add(k)); }
  const memSet = new Set(M.ayahs(2, 6, 2, 16)); // day 2's page is outside the window
  const activeExp = new Set([...d.history.filter(h => win.has(h.key) && ['review', 'memorized', 'stabilization'].includes(h.type)).map(h => h.key)]);
  const exp = { days: activeExp.size, mem: M.pages(memSet), rev: M.pages(revSet) };

  await goto(page, 'progress');
  await page.click('#companionOpenBtn');
  await page.waitForSelector('#companionCanvas');
  const sum = await page.evaluate(() => window.RAFIQ_COMPANION.getSummary());
  check('Summary covers exactly the last 7 days (today + 6 before)', sum.days === 7 && sum.startKey === [...win][0] && sum.endKey === [...win][6], `${sum.startKey}→${sum.endKey}`);
  check('Days count = days with plan activity in the engine data (review day 4, new day 6, review day 9 = 3)', sum.daysActive === exp.days && exp.days === 3, `${sum.daysActive} vs ${exp.days}`);
  check('Pages memorized = independent page maths on the seeded new hifz (page 3 only = 1 page)', sum.pagesMemorized === exp.mem && exp.mem === 1, `${sum.pagesMemorized} vs ${exp.mem}`);
  check('Pages reviewed = independent page maths on the reviewed queue segments', sum.pagesReviewed === exp.rev && exp.rev > 0, `${sum.pagesReviewed} vs ${exp.rev}`);

  const def = await cardState(page);
  const fmtPages = n => n === 1 ? 'صفحة واحدة' : n === 2 ? 'صفحتين' : (Number.isInteger(n) && n >= 3 && n <= 10) ? `${n} صفحات` : `${n} صفحة`;
  check('Drawn card text = engine numbers («أيام الخطة: 3 أيام من 7», «حفظ جديد: صفحة واحدة», reviewed pages)', def.drawn.includes('أيام الخطة: 3 أيام من 7') && def.drawn.includes('حفظ جديد: صفحة واحدة') && def.drawn.includes(`مراجعة وتثبيت: ${fmtPages(exp.rev)}`), JSON.stringify(def.drawn));
  check('Day-by-day details are OFF by default (count only)', !def.ids.includes('dayDetails') && def.model.perDay === null && !def.drawn.some(t => /✓|·/.test(t)), JSON.stringify(def.ids));
  check('Default card has brand, title, date range and a question; no name line until a name is given', ['brand', 'title', 'range', 'days', 'memorized', 'reviewed', 'question'].every(i => def.ids.includes(i)) && !def.ids.includes('to'), JSON.stringify(def.ids));
  const sugg = sum.suggestions.map(s => s.text);
  const q0 = def.model.items.find(i => i.id === 'question')?.text;
  check('Question suggestions come from the user\'s data (next queue segment, e.g. «اسألني: راجعت المائدة؟»)', sugg.some(t => /^اسألني: راجعت (المائدة|يوسف)/.test(t)) && q0 === sugg[0], JSON.stringify(sugg));
  check('Western digits everywhere on the card and editor (date range included)', !EAST.test(def.drawn.join(' ') + def.body) && /\d/.test(sum.rangeText), sum.rangeText);
  check('No blame words («فاتك»، «متأخر»…) in the card or editor', !BLAME.some(w => (def.drawn.join(' ') + def.body).includes(w)));
  const px = await page.evaluate(() => { const c = document.getElementById('companionCanvas'); const g = c.getContext('2d').getImageData(540, 400, 1, 1).data; return { w: c.width, h: c.height, nonBlank: g[3] > 0 }; });
  check('Card is rendered locally on a 1080×1350 canvas', px.w === 1080 && px.h === 1350 && px.nonBlank, JSON.stringify(px));

  // ── user controls every line ──
  await page.click('[data-line="dayDetails"] label.toggle');
  const dd = await cardState(page);
  check('Turning day details ON draws the 7 days (weekday + ✓ for active days only)', dd.ids.includes('dayDetails') && dd.model.perDay.length === 7 && dd.model.perDay.filter(x => x.active).length === 3 && dd.drawn.filter(t => t === '✓').length === 3, JSON.stringify(dd.model.perDay));
  check('Day details still carry no blame wording', !BLAME.some(w => dd.drawn.join(' ').includes(w)));
  await page.click('[data-line="reviewed"] label.toggle');
  await page.click('[data-line="brand"] label.toggle');
  const off = await cardState(page);
  check('Toggled-off lines (reviewed pages, app name) are absent from the model AND the drawn card', !off.ids.includes('reviewed') && !off.ids.includes('brand') && !off.drawn.some(t => t.startsWith('مراجعة وتثبيت') || t === 'رفيق القرآن'), JSON.stringify(off.drawn));
  await page.fill('[data-edit="days"]', 'خلّصت خطتي 3 أيام الحمد لله');
  await page.fill('#companionQuestion', 'اسألني: سمّعت يوسف كلها؟');
  const ed = await cardState(page);
  check('Edited text replaces the default on the card, letter for letter', ed.drawn.includes('خلّصت خطتي 3 أيام الحمد لله') && ed.drawn.includes('اسألني: سمّعت يوسف كلها؟') && !ed.drawn.includes('أيام الخطة: 3 أيام من 7'), JSON.stringify(ed.drawn));
  await page.click('[data-line="question"] label.toggle');
  const nq = await cardState(page);
  check('Question line can be turned off too', !nq.ids.includes('question') && !nq.drawn.some(t => t.startsWith('اسألني')));
  await page.fill('#companionName', 'عبدالله');
  await page.dispatchEvent('#companionName', 'change');
  const nm = await cardState(page);
  check('Companion name adds an optional «لـ …» line', nm.drawn.includes('لـ عبدالله'), JSON.stringify(nm.drawn));
  check('Nothing left the device while editing (no request carries card data, no POST)', leaks().length === 0, JSON.stringify(leaks()).slice(0, 200));

  // ── share: Web Share with file when supported ──
  await page.evaluate(() => {
    window.__shared = null;
    navigator.canShare = d => !!(d && d.files && d.files.length && d.files.every(f => f.type === 'image/png'));
    navigator.share = async d => { window.__shared = { keys: Object.keys(d), files: d.files.map(f => ({ name: f.name, type: f.type, size: f.size })) }; };
  });
  check('Nothing shared before the user presses «شارك»', await page.evaluate(() => window.__shared === null));
  await page.click('#companionShareBtn');
  await page.waitForFunction(() => window.__shared !== null, null, { timeout: 8000 });
  const sh = await page.evaluate(() => ({ s: window.__shared, last: window.RAFIQ_COMPANION.getLastShare() }));
  check('«شارك» uses navigator.share with one PNG file only (no extra text) when canShare({files}) is true', sh.last === 'share' && sh.s.files.length === 1 && sh.s.files[0].type === 'image/png' && sh.s.files[0].size > 5000 && /^rafiq-weekly-.*\.png$/.test(sh.s.files[0].name) && JSON.stringify(sh.s.keys) === '["files"]', JSON.stringify(sh));
  // ── fallback: download PNG ──
  await page.evaluate(() => { navigator.canShare = () => false; navigator.share = async () => { window.__sharedAgain = true; }; });
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('#companionShareBtn')]);
  const dlPath = await dl.path();
  const head = fs.readFileSync(dlPath).subarray(0, 8).toString('hex');
  check('No file sharing support → the card downloads as a PNG (navigator.share not called)', /\.png$/.test(dl.suggestedFilename()) && head === '89504e470d0a1a0a' && await page.evaluate(() => !window.__sharedAgain && window.RAFIQ_COMPANION.getLastShare() === 'download'), dl.suggestedFilename());

  // ── reopen: day details reset to OFF, other choices + name remembered ──
  await page.click('#companionClose');
  await page.click('#companionOpenBtn');
  await page.waitForSelector('#companionCanvas');
  const re = await cardState(page);
  check('Reopening: day details back OFF, edited text reset, toggles + name remembered', !re.ids.includes('dayDetails') && !re.ids.includes('reviewed') && !re.ids.includes('brand') && re.drawn.includes('لـ عبدالله') && re.drawn.includes('أيام الخطة: 3 أيام من 7'), JSON.stringify(re.ids));
  await page.click('#companionClose');

  // ── backup ──
  await goto(page, 'settings');
  const [bdl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.querySelector('#exportData').click())]);
  const backup = JSON.parse(fs.readFileSync(await bdl.path(), 'utf8'));
  const bk = backup.localStorage?.['rafiq-companion-v1'];
  const bkv = typeof bk === 'string' ? JSON.parse(bk) : bk;
  check('Backup export includes the companion name + line choices (rafiq-companion-v1)', bkv?.name === 'عبدالله' && bkv?.show?.reviewed === false && !('dayDetails' in (bkv?.show || {})), JSON.stringify(bk));
  check('Whole flow: no request ever carried the card, the name or any POST data (share stays on the device until the OS share sheet)', leaks().length === 0, JSON.stringify(leaks()).slice(0, 200));
  check('No JS errors on the page', page.jsErrors.length === 0, page.jsErrors.join(' | ').slice(0, 300));
  await page.close();
}
