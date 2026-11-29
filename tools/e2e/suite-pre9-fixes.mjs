import { freshPage, goto, installClock, MEM, memData } from './lib.mjs';
export const name = 'pre-stage-9 fixes: exact day splits, 604-page Mushaf map, migration startIndex & echo/mobile/cleanup regressions';

export async function run({ browser, url, check }) {
  // ── 1) Fix 1 + 8: Exact day count split on Madani page boundaries + no < half-page crumbs + Western plurals ──
  const page = await freshPage(browser, url);
  const clock = await installClock(page);
  await clock.set(0);

  await page.click('[data-prior-mode="juz"]');
  await page.waitForTimeout(100);
  await page.click('[data-onb-juz="30"]');
  await page.click('#onboardingNext'); // -> step 2
  await page.waitForTimeout(150);
  await page.click('#onboardingNext'); // -> step 3
  await page.waitForTimeout(150);
  await page.fill('#onboardingCycleDays', '7');
  await page.waitForTimeout(150);
  const preview7 = await page.textContent('#onboardingSplitPreview');
  await page.click('#onboardingNext'); // -> step 4
  await page.waitForTimeout(150);
  await page.click('#onboardingNext'); // finish
  await page.waitForTimeout(600);

  const mem1 = await memData(page);
  const segs7 = mem1.reviewQueue?.segments || [];
  const everySegNonTiny = await page.evaluate((segs) => {
    const idx = window.RAFIQ_QURAN_INDEX;
    const q = window.RAFIQ_QURAN;
    if (!idx || !Array.isArray(q)) return false;
    const pre = [0];
    q.forEach(su => pre.push(pre[pre.length - 1] + (su.verses?.length || 0)));
    const ui = pt => pre[pt.s - 1] + pt.a - 1;
    const len = r => ui(r.end) - ui(r.start) + 1;
    return segs.every(seg => {
      const startPage = idx.pageForAyah(seg.start.s, seg.start.a);
      const b = idx.PAGE_BOUNDS[startPage - 1];
      const pgLen = b ? len({ start: { s: b[0], a: b[1] }, end: { s: b[2], a: b[3] } }) : 10;
      const units = Array.isArray(seg.ranges) && seg.ranges.length
        ? seg.ranges.reduce((sum, r) => sum + len(r), 0)
        : len(seg);
      return units >= Math.max(1, Math.floor(pgLen * 0.4));
    });
  }, segs7);
  check('Fix 1: Juz 30 split into 7 days produces exact 7 segments on page boundaries with no tiny crumbs',
    segs7.length === 7 && /7 أيام/.test(preview7 || '') && everySegNonTiny,
    JSON.stringify({ len: segs7.length, preview7, everySegNonTiny }));

  // Fix 8: Arabic plural rule (3..10 plural, 11+ singular): "21 يوم" not "21 أيام"
  const pluralCheck = await page.evaluate(() => window.RAFIQ_MEM?.suggestReviewCycle?.(320, 4000));
  check('Fix 8: plurals follow Arabic count rule ("21 يوم"، not "21 أيام")',
    pluralCheck?.days === 21 && /21 يوم/.test(pluralCheck.reason || '') && !/21 أيام/.test(pluralCheck.reason || ''),
    JSON.stringify(pluralCheck));

  // ── 2) Fix 2: Stage 3.5 Mushaf 604-page map inside #view-progress, colours from existing review data only ──
  // Juz 30 (pages 582–604) is memorized and split in 7 segments above. Review seg 0 clean, seg 1 with 1 mistake, seg 2 with 5 mistakes (-> weak list).
  const segIds = segs7.map(x => x.id);
  await MEM(page, 'grade', segIds[0], 'good', 0);
  await MEM(page, 'grade', segIds[1], 'good', 1);
  await MEM(page, 'grade', segIds[2], 'hard', 5);
  const mapPages = await page.evaluate((ids) => {
    const d = window.RAFIQ_MEM.getData();
    const idx = window.RAFIQ_QURAN_INDEX;
    const pg = id => { const sg = d.reviewQueue.segments.find(x => x.id === id); return idx.pageForAyah(sg.end.s, sg.end.a); };
    return { green: pg(ids[0]), yellow: pg(ids[1]), red: pg(ids[2]), weak: (d.reviewQueue.weakList || []).map(w => w.segmentId) };
  }, segIds);
  await goto(page, 'progress');
  await page.waitForTimeout(350);
  const mapStats = await page.evaluate((mp) => {
    const cells = document.querySelectorAll('#mushafMapGrid .mushaf-map-cell');
    const cls = n => document.querySelector(`.mushaf-map-cell[data-map-page="${n}"]`)?.className || '';
    const sec = document.querySelector('#mushafMapSection')?.textContent || '';
    return { count: cells.length, c1: cls(1), cg: cls(mp.green), cy: cls(mp.yellow), cr: cls(mp.red), legend: document.querySelector('#mushafMapSection .mushaf-map-legend')?.textContent || '', hasPct: /%|٪/.test(sec), blame: /متأخر|عاجلة/.test(sec) };
  }, mapPages);
  await page.click(`.mushaf-map-cell[data-map-page="${mapPages.red}"]`);
  await page.waitForTimeout(180);
  const detailTxt = await page.textContent('#mushafMapDetail');
  await page.click('#mushafMapReviewNowBtn');
  await page.waitForTimeout(250);
  const reciteModalOpen = await page.isVisible('.mem-recite-card');
  await page.click('.mem-recite-card .mem-modal-close');
  await page.waitForTimeout(150);

  check('Fix 2: 604-page Mushaf map: 604 squares, 🟢 clean / 🟡 mistakes / 🔴 weak list / grey unmemorized, no % or blame text',
    mapStats.count === 604 && mapPages.weak.includes(segIds[2]) &&
    mapStats.c1.includes('is-unmem') && mapStats.cg.includes('is-green') && mapStats.cy.includes('is-yellow') && mapStats.cr.includes('is-red') &&
    /قايمة الضعيف/.test(mapStats.legend) && !mapStats.hasPct && !mapStats.blame,
    JSON.stringify({ mapPages, mapStats }));
  check('Fix 2: tapping a page shows its last review + mistakes and "راجعها دلوقتي" opens recitation',
    new RegExp(`صفحة ${mapPages.red}`).test(detailTxt || '') && /آخر مراجعة/.test(detailTxt || '') && /5 أخطاء/.test(detailTxt || '') && reciteModalOpen,
    JSON.stringify({ detailTxt, reciteModalOpen }));

  // ── 3) Fix 4: Echo mode offline notice + full-surah vs verse reciter notice ──
  await page.evaluate(() => {
    window.RAFIQ_MEM.addToListeningQueue(7, { reciterFolder: 'Fares_Abbad_64kbps', targetDays: 7 });
    window.RAFIQ_MEM.openEchoMode(window.RAFIQ_MEM.getData().listeningQueue.items[0].id);
  });
  await page.waitForTimeout(250);
  const surahWarnBefore = await page.isVisible('#echoSurahReciterNotice');
  await page.selectOption('#echoReciterSelect', 'Husary_128kbps');
  await page.waitForTimeout(150);
  const surahWarnAfter = await page.isVisible('#echoSurahReciterNotice');
  await page.click('#echoStartBtn');
  await page.waitForTimeout(700);
  const echoErrTxt = await page.textContent('#echoStatus');
  const echoCnt = Number(await page.textContent('#echoRepeatCount'));
  await page.click('.mem-echo-modal .mem-modal-close');
  await page.waitForTimeout(150);

  check('Fix 4: Echo mode warns on full-surah reciter (Fares Abbad), hides warning on verse reciter & counts 0 on offline failure',
    surahWarnBefore && !surahWarnAfter && /الصوت مش متاح دلوقتي/.test(echoErrTxt || '') && echoCnt === 0,
    JSON.stringify({ surahWarnBefore, surahWarnAfter, echoErrTxt, echoCnt }));

  // ── 4) Fix 5 + 6 + 7 + 8: Mobile grid geometry, stage 1 cleanup & mutashabihat note ──
  await page.setViewportSize({ width: 390, height: 844 });
  await goto(page, 'home');
  await page.waitForTimeout(200);
  const homeCleanup = await page.evaluate(() => ({
    resume: !!document.querySelector('#resumeCard'),
    bookmarks: !!document.querySelector('#homeBookmarksWidget'),
    charity: !!document.querySelector('#charityCard'),
    dayWeekDots: !!document.querySelector('#dayLevelWeekStrip')
  }));

  await goto(page, 'plan');
  await page.waitForTimeout(250);
  const actionRects = await page.$$eval('.mem-core-actions .btn', els => els.map(el => {
    const r = el.getBoundingClientRect();
    return { width: Math.round(r.width), height: Math.round(r.height), top: Math.round(r.top), text: el.textContent.trim() };
  }));
  const twoColOk = actionRects.length >= 2 && actionRects.every(r => r.width >= 130 && r.height <= 85) &&
    new Set(actionRects.map(r => r.top)).size < actionRects.length;

  await goto(page, 'quran');
  await page.waitForTimeout(250);
  const mushafUi = await page.evaluate(() => {
    const surahLbl = document.querySelector('#mushafJumpBar .mushaf-jump-field > span');
    const menuSummary = document.querySelector('.mushaf-more-menu summary')?.textContent?.trim() || '';
    return {
      reciteBtn: !!document.querySelector('#mushafRecitePageBtn'),
      voicePanel: !!document.querySelector('#voiceRecitePanel'),
      surahLabelHeight: surahLbl ? Math.round(surahLbl.getBoundingClientRect().height) : 0,
      menuSummary
    };
  });

  await page.evaluate(() => window.RAFIQ_MEM.openMutashabihatQuiz());
  await page.waitForTimeout(200);
  const mutNoteTxt = await page.textContent('.mem-quiz-modal');
  await page.click('.mem-quiz-modal .mem-modal-close');

  check('Fix 5/6/7/8: Home/Mushaf cleanups done, mobile .mem-core-actions forms 2-column grid, "سورة" stays 1 line, menu says "المزيد", mutashabihat clarifies Mushaf source',
    !homeCleanup.resume && !homeCleanup.bookmarks && !homeCleanup.charity && !homeCleanup.dayWeekDots &&
    !mushafUi.reciteBtn && !mushafUi.voicePanel &&
    twoColOk &&
    mushafUi.surahLabelHeight > 0 && mushafUi.surahLabelHeight <= 36 &&
    /المزيد/.test(mushafUi.menuSummary) &&
    /من نص المصحف نفسه/.test(mutNoteTxt || '') && !/\bالعليم\b/.test(mutNoteTxt || ''),
    JSON.stringify({ homeCleanup, twoColOk, actionRects, mushafUi }));

  check('no uncaught JS errors in Part A', page.jsErrors.length === 0, page.jsErrors.join(' | '));
  await page.context().close();

  // ── 5) Fix 3: Legacy plan migration without startIndex preserves (9, 11) -> page 188, and onboarding suggests first unmemorized ──
  const ctxOld = await browser.newContext({ viewport: { width: 400, height: 900 }, locale: 'ar' });
  const pOld = await ctxOld.newPage();
  pOld.jsErrors = [];
  pOld.on('pageerror', e => pOld.jsErrors.push(e.message));
  const origin = new URL(url).origin;
  await pOld.route('**/*', r => (r.request().url().startsWith(origin) ? r.continue() : r.abort()));
  await pOld.addInitScript(() => {
    localStorage.setItem('rafiq-state-v85', JSON.stringify({ onboardingComplete: true }));
    localStorage.setItem('rafiq-memorization-core-v5', JSON.stringify({
      version: 6,
      plan: { unit: 'page', amount: 1, startSurah: 9, startAyah: 11, enabled: true }, // NO startIndex!
      priorRanges: [],
      items: []
    }));
  });
  await pOld.goto(url, { waitUntil: 'load' });
  await pOld.waitForTimeout(1400);
  const oldPlan = await pOld.evaluate(() => window.RAFIQ_MEM.plan());
  check('Fix 3a: Old plan missing startIndex starting at Tawbah (9:11) resolves page 188 (9:7-13), NOT Al-Fatiha',
    oldPlan.newRange?.start?.s === 9 && oldPlan.newRange?.start?.a === 7 && oldPlan.newRange?.end?.s === 9 && oldPlan.newRange?.end?.a === 13,
    JSON.stringify(oldPlan.newRange));
  await ctxOld.close();

  const pOnb = await freshPage(browser, url);
  await pOnb.click('[data-prior-mode="surahs"]');
  await pOnb.waitForTimeout(100);
  await pOnb.click('[data-onb-surah="1"]'); // Al-Fatiha
  await pOnb.click('[data-onb-surah="2"]'); // Al-Baqarah
  await pOnb.click('#onboardingNext'); // -> Step 2
  await pOnb.waitForTimeout(150);
  const sugS = await pOnb.$eval('#onboardingStartSurah', el => el.value);
  const sugA = await pOnb.$eval('#onboardingStartAyah', el => el.value);
  check('Fix 3b: Onboarding Step 2 suggests first unmemorized ayah (3:1 Al-Imran) after memorizing Fatiha + Baqarah',
    sugS === '3' && sugA === '1',
    `suggested=${sugS}:${sugA}`);
  await pOnb.context().close();
}
