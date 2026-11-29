import { freshPage, finishOnboarding, goto, MEM, memData } from './lib.mjs';
export const name = 'today screen: 5 ordered steps, repetition mode progressive hiding, meanings quiz & completion';

export async function run({ browser, url, check }) {
  const page = await freshPage(browser, url);
  await finishOnboarding(page);

  // Setup: prior review + stabilizing item + new daily plan + cached Book 2013 verbatim meanings in IDB
  await page.evaluate(async () => {
    const M = window.RAFIQ_MEM;
    M.addPrior(1, 1, 1, 7);          // Step 1: review
    M.markNew(112, 1, 112, 4);       // Step 2: stabilize
    M.setPlanPreset({ unit: 'ayahs', amount: 3, startSurah: 114, startAyah: 1 }); // Step 4: new (Nas 1-3)

    if (window.RAFIQ_CONTENT?.putCacheValue) {
      await window.RAFIQ_CONTENT.putCacheValue('qp-book:2013:114:1', {
        text: 'بِرَبِّ النَّاسِ: مالكهم ومدبر أمورهم',
        source: 'Quranpedia · معاني الكلمات من كتاب السراج في بيان غريب القرآن',
        ref: '114:1',
        fetchedAt: Date.now()
      });
      await window.RAFIQ_CONTENT.putCacheValue('qp-book:2013:1:1', {
        text: 'العَالَمِينَ: كل ما سوى الله تعالى',
        source: 'Quranpedia · معاني الكلمات من كتاب السراج في بيان غريب القرآن',
        ref: '1:1',
        fetchedAt: Date.now()
      });
    }
  });
  await page.waitForTimeout(300);

  await goto(page, 'home');
  await page.waitForTimeout(350);

  // 1) Home screen renders 5 ordered steps
  const stepIds = await page.$$eval('[data-today-step]', els => els.map(e => e.dataset.todayStep));
  check('Today screen displays 5 ordered steps: review → stabilize → meanings → new → quiz',
    stepIds.join('|') === 'review|stabilize|meanings|new|quiz', stepIds.join('|'));

  // 2) Step 4 shows 4 sub-steps (أ ب ج د)
  const substeps = await page.$$eval('[data-new-substep]', els => els.map(e => e.dataset.newSubstep));
  check('Step 4 renders 4 sub-steps: listen, mushaf, recite, done',
    substeps.join('|') === 'listen|mushaf|recite|done', substeps.join('|'));

  // 3) First pending step is review -> highlight & "ابدأ" label reflects it
  const startLabel1 = await page.textContent('#todayFocusStart');
  check('Big "ابدأ" button points to first pending step (مراجعة قديمة)',
    /مراجعة قديمة/.test(startLabel1 || '') &&
    await page.$eval('[data-today-step="review"]', el => el.classList.contains('is-current')),
    startLabel1);

  // Complete Step 1 (review) & Step 2 (stabilize) via API and verify ✓ checkmarks
  await page.evaluate(async () => {
    const p = await window.RAFIQ_MEM.plan();
    if (p.reviews[0]) window.RAFIQ_MEM.recordMistakes(p.reviews[0].id, 0);
    if (p.stabilizing[0]) window.RAFIQ_MEM.grade(p.stabilizing[0].id, 'good');
  });
  await page.waitForTimeout(300);
  check('Steps 1 and 2 show ✓ (is-done) after completion and Step 3 becomes current',
    await page.evaluate(() =>
      document.querySelector('[data-today-step="review"]')?.classList.contains('is-done') &&
      document.querySelector('[data-today-step="stabilize"]')?.classList.contains('is-done') &&
      document.querySelector('[data-today-step="meanings"]')?.classList.contains('is-current')
    ));

  // 4) Clicking "ابدأ" now jumps directly to Step 3 (Page Meanings Modal with verbatim source)
  await page.click('#todayFocusStart');
  await page.waitForTimeout(450);
  const meaningsModalText = await page.evaluate(() => document.querySelector('.mem-meanings-modal')?.textContent || '');
  check('Clicking "ابدأ" jumps to Page Meanings modal with verbatim text and source attribution',
    /بِرَبِّ النَّاسِ/.test(meaningsModalText) && /Quranpedia/.test(meaningsModalText),
    meaningsModalText.slice(0, 120));
  await page.click('#pageMeaningsMarkDone');
  await page.waitForTimeout(300);
  check('Marking meanings done checks ✓ on Step 3',
    await page.$eval('[data-today-step="meanings"]', el => el.classList.contains('is-done')));

  // 5) Repetition mode from Mushaf button & progressive word hiding
  await goto(page, 'quran');
  await page.waitForTimeout(450);
  await page.click('#mushafRepeatPageBtn');
  await page.waitForTimeout(350);
  check('Repetition Mode opens from Mushaf page button with counter 0 / 5',
    /مرة 0 من 5/.test(await page.textContent('#repeatCounterBar') || ''));

  await page.click('[data-repeat-count="10"]');
  await page.waitForTimeout(100);
  check('Clicking 10-repeat pill updates total counter to 10',
    /مرة 0 من 10/.test(await page.textContent('#repeatCounterBar') || ''));

  // Switch back to 5 passes for quick full pass progression test
  await page.click('[data-repeat-count="5"]');
  await page.click('#repeatNextPassBtn'); // Pass 1 -> 0% hidden
  const pass1Hidden = await page.$$eval('.repeat-word.is-hidden', els => els.length);
  await page.click('#repeatNextPassBtn'); // Pass 2 -> ~25% hidden
  const pass2Hidden = await page.$$eval('.repeat-word.is-hidden', els => els.length);
  await page.click('#repeatNextPassBtn'); // Pass 3 -> ~50% hidden
  const pass3Hidden = await page.$$eval('.repeat-word.is-hidden', els => els.length);
  await page.click('#repeatNextPassBtn'); // Pass 4
  await page.click('#repeatNextPassBtn'); // Pass 5 -> 100% hidden
  const totalWords = await page.$$eval('.repeat-word', els => els.length);
  const pass5Hidden = await page.$$eval('.repeat-word.is-hidden', els => els.length);
  check('Repetition Mode counter reaches 5/5 and progressively hides 0% -> partial -> 100% words',
    /مرة 5 من 5/.test(await page.textContent('#repeatCounterBar') || '') &&
    pass1Hidden === 0 && pass2Hidden > 0 && pass3Hidden > pass2Hidden && pass5Hidden === totalWords && totalWords > 0,
    `total=${totalWords} p1=${pass1Hidden} p2=${pass2Hidden} p3=${pass3Hidden} p5=${pass5Hidden}`);

  // 29 Nov: زرار «إظهار النص» اتشال (النص ظاهر أصلًا)، وفيه زرار «خروج» واضح
  check('Repeat mode has no redundant show-text button and has a visible exit button',
    (await page.$$('#repeatRestoreBtn')).length === 0 && /خروج/.test(await page.textContent('.repeat-mode-modal .mem-modal-close') || ''));
  await page.click('.mem-modal-close');
  await page.waitForTimeout(200);

  // 6) Complete Step 4 (new memorization via substep hidden recitation modal)
  await goto(page, 'home');
  await page.waitForTimeout(300);
  await page.click('[data-new-substep="recite"]');
  await page.waitForTimeout(300);
  check('Step 4c opens recitation with text hidden initially',
    await page.$eval('#reciteText', el => el.hidden === true));
  await page.click('#newReciteCommitBtn');
  await page.waitForTimeout(350);
  check('Step 4d records new memorization, enters stabilization, and marks Step 4 ✓',
    await page.$eval('[data-today-step="new"]', el => el.classList.contains('is-done')) &&
    (await memData(page)).items.some(i => i.start.s === 114 && i.phase === 'stabilizing'));

  // 7) Complete Step 5 (Quick Meanings Quiz)
  await page.click('#todayFocusStart'); // Current step is now Step 5 (quiz)
  await page.waitForTimeout(450);
  const quizVisible = await page.$('.mem-quiz-modal');
  check('Clicking "ابدأ" launches Quick Meanings Quiz modal for Step 5', Boolean(quizVisible));
  // Complete all cards in quiz (click reveal -> known loop)
  for (let guard = 0; guard < 8; guard++) {
    const finishBtn = await page.$('#quizFinishBtn');
    if (finishBtn) { await finishBtn.click(); break; }
    const skipBtn = await page.$('#quizSkipDoneBtn');
    if (skipBtn) { await skipBtn.click(); break; }
    const revealBtn = await page.$('#quizRevealBtn');
    if (revealBtn) {
      await revealBtn.click();
      await page.waitForTimeout(100);
      await page.click('#quizKnownBtn');
      await page.waitForTimeout(150);
    }
  }
  await page.waitForTimeout(350);

  // 8) Day completion screen "خلصت النهارده ✓" + Western digits
  const completeText = await page.textContent('#todayCompleteBox');
  check('Day completion screen "خلصت النهارده ✓" appears with 1-line summary & Western digits',
    /خلصت النهارده/.test(completeText || '') && /5 من 5/.test(completeText || '') && !/[٠-٩]/.test(completeText || ''),
    completeText);

  check('no uncaught JavaScript errors', page.jsErrors.length === 0, page.jsErrors.join(' | '));
  await page.context().close();
}
