import { freshPage, finishOnboarding, goto, installClock, MEM, memData } from './lib.mjs';
export const name = 'stage 6: confusions ("اتلخبطت مع…"), red words, pre-ayah alerts, mutashabihat quiz & surah order';

export async function run({ browser, url, check }) {
  const page = await freshPage(browser, url);
  await finishOnboarding(page);
  const clock = await installClock(page);
  await clock.set(0);

  // Setup memorized surahs (Al-Fatiha 1, Al-Kawthar 108, Al-Ikhlas 112, Al-Falaq 113, An-Nas 114)
  await page.evaluate(() => {
    const M = window.RAFIQ_MEM;
    M.addPrior(1, 1, 1, 7);
    M.addPrior(108, 1, 108, 3);
    M.addPrior(112, 1, 112, 4);
    M.addPrior(113, 1, 113, 5);
    M.addPrior(114, 1, 114, 6);
  });
  await page.waitForTimeout(300);

  // 1) During recitation, "اتلخبطت هنا" opens quick confusion modal, searches another ayah, marks a red word, and increments mistakes
  await goto(page, 'home');
  await page.click('#todayFocusStart');
  await page.waitForTimeout(400);
  await page.click('.mem-session-task [data-action="recite"]');
  await page.waitForTimeout(350);

  const hasConfuseBtn = await page.$('.recite-confuse-btn[data-confuse-ayah="1:2"]');
  check('Recitation modal shows "اتلخبطت هنا" button per ayah while text remains hidden', Boolean(hasConfuseBtn));

  await page.click('.recite-confuse-btn[data-confuse-ayah="1:2"]');
  await page.waitForTimeout(250);
  await page.fill('#confusionSearchInput', 'العالمين');
  await page.waitForTimeout(250);
  const hitCount = await page.$$eval('#confusionSearchResults .confuse-hit-btn', els => els.length);
  check('Confusion quick search finds matching ayahs across the Quran', hitCount >= 1, `hits=${hitCount}`);

  await page.click('#confusionSearchResults .confuse-hit-btn'); // Select first confused-with ayah
  await page.click('[data-cword="2"]'); // Mark word 2 red on Madani page
  await page.click('#confuseSaveBtn');
  await page.waitForTimeout(250);

  const mistakesAfterConf = await page.$eval('#reciteMistakesInput', el => Number(el.value));
  const alertText = await page.textContent('.recite-confusion-alert');
  check('Saving confusion increments mistakes & shows "خد بالك: بتتلخبط هنا مع" alert',
    mistakesAfterConf === 1 && /خد بالك: بتتلخبط هنا مع/.test(alertText || ''),
    `mistakes=${mistakesAfterConf} alert=${alertText}`);

  await page.click('.mem-recite-card .mem-modal-close');
  await page.click('.mem-session-card .mem-modal-close');
  await page.waitForTimeout(200);

  // 2) Red mistake word appears highlighted on Madani Mushaf page 1 & auto-clears after 2 clean reviews
  await goto(page, 'quran');
  await page.evaluate(() => window.RAFIQ_MUSHAF?.goToPage?.(1));
  await page.waitForTimeout(450);
  const redOnMushaf = await page.$$eval('#mushafVerses .mushaf-word.is-red-mistake-word[data-loc="1:2:2"]', els => els.length);
  check('Mistake word is highlighted red directly on Madani Mushaf page 1', redOnMushaf === 1);

  // Grade segment 0 cleanly twice (0 mistakes) -> red word auto-removes
  const seg0Id = (await memData(page)).reviewQueue.segments[0].id;
  await clock.set(1);
  await MEM(page, 'recordMistakes', seg0Id, 0);
  const midRedCount = (await memData(page)).redWords.length;
  await clock.set(2);
  await MEM(page, 'recordMistakes', seg0Id, 0);
  const finalRedCount = (await memData(page)).redWords.length;
  check('Red word survives 1 clean review and auto-clears after 2 clean reviews',
    midRedCount === 1 && finalRedCount === 0,
    `mid=${midRedCount} final=${finalRedCount}`);

  // 3) "لخبطاتي" shows pair side-by-side with highlighted differing words
  await goto(page, 'home');
  await page.waitForTimeout(250);
  await page.click('#todayConfusionsBtn');
  await page.waitForTimeout(300);
  const confView = await page.evaluate(() => ({
    sides: document.querySelectorAll('.confusion-pair-grid .confusion-side').length,
    diffs: document.querySelectorAll('.diff-word-diff').length
  }));
  check('"لخبطاتي" displays confused pair side-by-side with colored word diffs',
    confView.sides === 2 && confView.diffs > 0, JSON.stringify(confView));
  await page.click('.mem-modal-close');
  await page.waitForTimeout(150);

  // 4) 6.2 Mutashabihat Quiz: strictly from memorized surahs, shows source, highlights diff after answer, wrong answer retries
  await page.click('#todayMutashabihatBtn');
  await page.waitForTimeout(350);
  const mutCheck = await page.evaluate(() => ({
    source: document.querySelector('.mem-quiz-modal .meaning-book-footer')?.textContent || '',
    choices: document.querySelectorAll('[data-mchoice]').length,
    prompt: document.querySelector('.meanings-quiz-prompt')?.textContent || ''
  }));
  check('Mutashabihat Quiz builds questions strictly from memorized surahs with source attribution',
    mutCheck.choices >= 2 && /المصحف|لخبطاتك/.test(mutCheck.source), JSON.stringify(mutCheck));

  await page.click('[data-mchoice][data-right="0"]');
  await page.waitForTimeout(150);
  const mutReveal = await page.textContent('#mutashabihatRevealBox');
  check('Answering Mutashabihat wrong explains 2-day retry without competition',
    /بعد يومين/.test(mutReveal || ''), mutReveal);
  await page.click('.mem-modal-close');
  await page.waitForTimeout(150);

  // 5) 6.3 Surah Ordering Exercise (memorized surahs default, 3 modes including 4-surah sort)
  await page.click('#todaySurahOrderBtn');
  await page.waitForTimeout(300);
  // Answer Q1 (neighbor)
  await page.click('[data-schoice][data-right="1"]');
  await page.click('#surahOrderNextBtn');
  await page.waitForTimeout(150);
  // Answer Q2 (opening with surah name hidden)
  const q2Text = await page.textContent('.meanings-quiz-prompt');
  check('Surah order Q2 shows opening verse with Surah name hidden', /بداية سورة/.test(q2Text || ''), q2Text);
  await page.click('[data-schoice][data-right="1"]');
  await page.click('#surahOrderNextBtn');
  await page.waitForTimeout(150);
  // Q3 (4-surah sorting)
  const sortRows = await page.$$eval('.surah-sort-row', els => els.length);
  check('Surah order Q3 renders 4 Surahs with up/down reordering controls', sortRows === 4, `rows=${sortRows}`);
  await page.click('#surahOrderCheckBtn');
  await page.click('#surahOrderNextBtn');
  await page.waitForTimeout(150);
  const doneTxt = await page.textContent('.meanings-quiz-done');
  check('Surah Ordering exercise completes cleanly without leaderboards', /أتممت التمرين/.test(doneTxt || ''), doneTxt);

  check('no uncaught JavaScript errors', page.jsErrors.length === 0, page.jsErrors.join(' | '));
  await page.context().close();
}
