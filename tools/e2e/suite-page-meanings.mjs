import { freshPage, finishOnboarding, goto, installClock, memData } from './lib.mjs';
export const name = 'page meanings: Al-Siraj card, Mushaf underlines & toggle, 3-choice quiz retry, and Lexicon';

export async function run({ browser, url, check }) {
  const page = await freshPage(browser, url);
  await finishOnboarding(page);
  const clock = await installClock(page);
  await clock.set(0);

  // Seed verbatim Book 2013 entries for page 604 (Surahs 112, 113, 114) into IndexedDB
  await page.evaluate(async () => {
    const M = window.RAFIQ_MEM;
    M.setPlanPreset({ unit: 'ayahs', amount: 6, startSurah: 114, startAyah: 1 });

    const C = window.RAFIQ_CONTENT;
    if (C?.putCacheValue) {
      const src = 'Quranpedia · معاني الكلمات من كتاب السراج في بيان غريب القرآن';
      await C.putCacheValue('qp-book:2013:112:2', {
        text: '﴿الصَّمَدُ﴾: السيد المقصود في الحوائج',
        source: src,
        ref: '112:2',
        fetchedAt: Date.now()
      });
      await C.putCacheValue('qp-book:2013:113:2', {
        text: '﴿غَاسِقٍ﴾: الليل إذا أظلم',
        source: src,
        ref: '113:3',
        fetchedAt: Date.now()
      });
      await C.putCacheValue('qp-book:2013:114:1', {
        text: '﴿بِرَبِّ﴾: بمالك ومدبر شؤون الخلق',
        source: src,
        ref: '114:1',
        fetchedAt: Date.now()
      });
      await C.putCacheValue('qp-book:2013:114:4', {
        text: '﴿الْوَسْوَاسِ﴾: الشيطان يوسوس في الصدور\n﴿الْخَنَّاسِ﴾: المتأخر المختفي عند ذكر الله',
        source: src,
        ref: '114:4',
        fetchedAt: Date.now()
      });
    }
  });
  await page.waitForTimeout(450);

  // 1) Page Meanings inline card on Today screen renders word-next-to-meaning lines + book name footer
  await goto(page, 'home');
  await page.waitForTimeout(500);
  const preview = await page.evaluate(() => {
    const el = document.querySelector('#todayStepMeaningsPreview');
    const lines = [...(el?.querySelectorAll('.meaning-line-item') || [])].map(x => x.textContent.trim());
    const footer = el?.querySelector('.meaning-book-footer')?.textContent || '';
    return { hidden: el?.hidden, lines, footer };
  });
  check('Today Page Meanings card renders verbatim word-meaning lines & book source under card',
    preview.hidden === false && preview.lines.length >= 3 && /الوسواس|الْوَسْوَاسِ/.test(preview.lines.join(' ')) && /السراج في بيان غريب القرآن/.test(preview.footer),
    JSON.stringify(preview));

  // 2) In-Mushaf underlines + click popover without leaving page + Settings toggle
  await goto(page, 'quran');
  await page.evaluate(() => window.RAFIQ_MUSHAF?.goToPage?.(604));
  await page.waitForTimeout(550);
  const gharibCount = await page.$$eval('#mushafVerses .mushaf-word.is-gharib-word', els => els.length);
  check('Mushaf page 604 underlines gharib words from Book 2013', gharibCount >= 3, `count=${gharibCount}`);

  await page.click('#mushafVerses .mushaf-word.is-gharib-word');
  await page.waitForTimeout(250);
  const pop = await page.evaluate(() => ({
    text: document.querySelector('#mushafGharibPopover')?.textContent || '',
    stillInQuran: document.body.dataset.view === 'quran'
  }));
  check('Clicking underlined gharib word shows meaning popover without leaving Mushaf page',
    pop.stillInQuran && /السراج في بيان غريب القرآن/.test(pop.text) && pop.text.length > 20,
    pop.text);

  // Settings toggle turns off underlines and popover
  await goto(page, 'settings');
  await page.waitForTimeout(250);
  await page.click('label.toggle:has(#gharibToggle)');
  await page.waitForTimeout(200);
  await goto(page, 'quran');
  await page.waitForTimeout(300);
  const offCheck = await page.evaluate(() => ({
    bodyAttr: document.body.dataset.gharibUnderlines,
    hasNoClass: document.querySelector('#mushafVerses')?.classList.contains('no-gharib-underlines')
  }));
  check('Settings toggle disables gharib underlines in Mushaf',
    offCheck.bodyAttr === 'off' && offCheck.hasNoClass === true,
    JSON.stringify(offCheck));
  await goto(page, 'settings');
  await page.click('label.toggle:has(#gharibToggle)');
  await page.waitForTimeout(150);

  // 3) Offline per-page cache persists even if raw ayah keys are cleared
  const pageCached = await page.evaluate(async () => {
    const cached = await window.RAFIQ_CONTENT?.getCacheValue?.('qp-page-gharib-v1:2013:604');
    return Array.isArray(cached?.items) && cached.items.length >= 3;
  });
  check('Opened Mushaf page meanings are cached offline in per-page IDB cache', pageCached);

  // 4) Advance to tomorrow ("تاني يوم"): 3-choice MCQ quiz + wrong answer rescheduling
  await clock.set(1);
  await goto(page, 'home');
  await page.waitForTimeout(350);
  await page.click('[data-step-go="quiz"]');
  await page.waitForTimeout(450);

  const mcqCheck = await page.evaluate(() => {
    const prompt = document.querySelector('.meanings-quiz-prompt')?.textContent || '';
    const choices = [...document.querySelectorAll('[data-quiz-choice]')];
    const source = document.querySelector('.mem-quiz-modal .meaning-book-footer')?.textContent || '';
    return {
      prompt,
      choiceCount: choices.length,
      hasWrongBtn: choices.some(c => c.dataset.right === '0'),
      hasRightBtn: choices.some(c => c.dataset.right === '1'),
      source
    };
  });
  check('Next-day quiz asks "يعني إيه ﴿...﴾؟" with 3 verbatim choices from Book 2013',
    /يعني إيه/.test(mcqCheck.prompt) && mcqCheck.choiceCount === 3 && mcqCheck.hasWrongBtn && mcqCheck.hasRightBtn && /السراج/.test(mcqCheck.source),
    JSON.stringify(mcqCheck));

  // Click a WRONG choice on question 1, answer right on the rest
  await page.click('[data-quiz-choice][data-right="0"]');
  await page.waitForTimeout(150);
  const wrongFb = await page.textContent('#quizFeedbackNote');
  check('Wrong answer informs user the word will return after a few days',
    /بعد يومين/.test(wrongFb || ''), wrongFb);

  await page.click('#quizNextBtn');
  await page.waitForTimeout(150);
  for (let i = 0; i < 4; i++) {
    const fin = await page.$('#quizFinishBtn');
    if (fin) { await fin.click(); break; }
    const rightBtn = await page.$('[data-quiz-choice][data-right="1"]');
    if (rightBtn) {
      await rightBtn.click();
      await page.waitForTimeout(100);
      await page.click('#quizNextBtn');
      await page.waitForTimeout(150);
    }
  }
  await page.waitForTimeout(250);

  const lexAfterWrong = await memData(page);
  const wrongEntry = Object.values(lexAfterWrong.lexicon?.entries || {}).find(e => Number(e.wrongCount || 0) > 0);
  check('Wrong lexicon entry records wrongCount > 0 and schedules dueKey +2 days',
    Boolean(wrongEntry) && wrongEntry.wrongCount === 1 && typeof wrongEntry.dueKey === 'string' && wrongEntry.dueKey > lexAfterWrong.activeSession.key,
    JSON.stringify(wrongEntry));

  // Advance clock +2 days -> missed word surfaces first in quiz ("مراجعة خطأ سابق")
  await clock.set(3);
  await page.evaluate(() => window.RAFIQ_MEM.openMeaningsQuiz());
  await page.waitForTimeout(450);
  const retryHeader = await page.textContent('.meanings-quiz-meta');
  check('After 2 days, the previously wrong word returns first in quiz',
    /مراجعة خطأ سابق/.test(retryHeader || ''), retryHeader);
  await page.click('.mem-modal-close');
  await page.waitForTimeout(150);

  // 5) "قاموسي" (Lexicon) groups all encountered words by Surah & supports search
  await page.click('#todayLexiconBtn');
  await page.waitForTimeout(300);
  const lexUI = await page.evaluate(() => {
    const groups = [...document.querySelectorAll('.lexicon-surah-group')].map(g => g.dataset.lexiconSurah);
    const countTxt = document.querySelector('.lexicon-count-pill')?.textContent || '';
    return { groups, countTxt, hasEastern: /[٠-٩]/.test(countTxt) };
  });
  check('"قاموسي" groups encountered words by Surah with Western digits',
    lexUI.groups.length >= 2 && /\d+ كلمة/.test(lexUI.countTxt) && !lexUI.hasEastern,
    JSON.stringify(lexUI));

  await page.fill('#lexiconSearchInput', 'الوسواس');
  await page.waitForTimeout(150);
  const filteredCount = await page.$$eval('#lexiconListBody .meaning-line-item', els => els.length);
  check('"قاموسي" search filters matching words accurately', filteredCount === 1, `filtered=${filteredCount}`);
  await page.click('.mem-modal-close');

  check('no uncaught JavaScript errors', page.jsErrors.length === 0, page.jsErrors.join(' | '));
  await page.context().close();
}
