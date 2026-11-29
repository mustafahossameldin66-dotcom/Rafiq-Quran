import { freshPage, installClock, MEM, memData } from './lib.mjs';
export const name = 'stage 7: 4-question onboarding, all 114 surahs/30 juz, half-page, cycle suggestion, skip & existing-user migration';

export async function run({ browser, url, check }) {
  // ── Part A: Full 4-question flow on fresh install ──
  const page = await freshPage(browser, url);
  const welcomeVisible = await page.evaluate(() => !document.querySelector('#welcomeScreen')?.classList.contains('hidden'));
  const stepDots = await page.$$eval('[data-step-dot]', els => els.length);
  const hasNotificationsInOnb = await page.evaluate(() => /إشعارات|الإشعارات/.test(document.querySelector('#welcomeScreen')?.textContent || ''));
  check('First run shows 4-step onboarding without notifications prompt', welcomeVisible && stepDots === 4 && !hasNotificationsInOnb, `vis=${welcomeVisible} dots=${stepDots}`);

  // Step 1: check all 114 surahs and 30 juz are available
  await page.click('[data-prior-mode="surahs"]');
  await page.waitForTimeout(150);
  const totalSurahsRendered = await page.$$eval('#onboardingSurahList [data-onb-surah]', els => els.length);
  await page.fill('#onboardingSurahSearch', 'الكهف');
  await page.waitForTimeout(100);
  const searchFiltered = await page.$$eval('#onboardingSurahList [data-onb-surah]', els => els.map(e => Number(e.dataset.onbSurah)));
  await page.fill('#onboardingSurahSearch', '');
  await page.click('[data-onb-surah="1"]'); // Select Al-Fatiha (surah 1)
  await page.click('[data-prior-mode="juz"]');
  await page.waitForTimeout(100);
  const juzCount = await page.$$eval('#onboardingJuzGrid [data-onb-juz]', els => els.length);
  await page.click('[data-onb-juz="30"]'); // Select Juz 30
  const summaryTxt = await page.textContent('#onboardingPriorSummary');
  check('Step 1 provides all 114 surahs + 30 juz + search & updates prior summary',
    totalSurahsRendered === 114 && searchFiltered.includes(18) && juzCount === 30 && /آية/.test(summaryTxt || ''),
    `surahs=${totalSurahsRendered} juz=${juzCount} summary=${summaryTxt}`);

  // Step 2: Half-page / page / two-pages / custom + default Madani note
  await page.click('#onboardingNext');
  await page.waitForTimeout(150);
  const paceValues = await page.$$eval('input[name="onboardingDailyPace"]', els => els.map(e => e.value));
  await page.evaluate(() => document.querySelector('input[name="onboardingDailyPace"][value="half"]')?.click());
  const startSurahCount = await page.$$eval('#onboardingStartSurah option', els => els.length);
  const startSurahVal = await page.$eval('#onboardingStartSurah', el => el.value);
  check('Step 2 offers half/1/2/custom daily pace, all 114 start surahs, and suggests Al-Baqarah after Al-Fatiha',
    paceValues.join(',') === 'half,one,two,custom' && startSurahCount === 114 && startSurahVal === '2',
    `paces=${paceValues.join(',')} startCount=${startSurahCount} startVal=${startSurahVal}`);

  // Step 3: Review cycle suggestion & live segment split preview
  await page.click('#onboardingNext');
  await page.waitForTimeout(200);
  const suggestText = await page.textContent('#onboardingCycleSuggestBox');
  const initialPreview = await page.textContent('#onboardingSplitPreview');
  await page.fill('#onboardingCycleDays', '10');
  await page.waitForTimeout(150);
  const updatedPreview = await page.textContent('#onboardingSplitPreview');
  check('Step 3 suggests cycle days from memorized amount and previews segment split live',
    /مقترح لحجم محفوظك/.test(suggestText || '') && /المقطع 1/.test(initialPreview || '') && /10 أيام/.test(updatedPreview || ''),
    `suggest=${suggestText} preview=${updatedPreview}`);

  // Step 4: Reciter with Fares Abbad
  await page.click('#onboardingNext');
  await page.waitForTimeout(150);
  const hasFares = await page.evaluate(() => !!document.querySelector('input[name="onboardingReciter"][value="Fares_Abbad_64kbps"]'));
  await page.evaluate(() => document.querySelector('input[name="onboardingReciter"][value="Fares_Abbad_64kbps"]')?.click());
  await page.click('#onboardingNext');
  await page.waitForTimeout(700);

  const dAfter = await memData(page);
  const mainAfter = await page.evaluate(() => JSON.parse(localStorage.getItem('rafiq-state-v85') || '{}'));
  check('Completing 4 steps saves prior ranges, splits queue to 10 exact segments, saves half-page plan, Madani default & Fares Abbad',
    mainAfter.onboardingComplete === true &&
    mainAfter.prefs?.mushaf === 'madani' &&
    mainAfter.prefs?.reciter === 'Fares_Abbad_64kbps' &&
    dAfter.priorRanges.length >= 2 &&
    dAfter.reviewQueue.segments.length === 10 &&
    dAfter.plan.unit === 'page' &&
    dAfter.plan.amount === 0.5 &&
    dAfter.plan.reviewCycleDays === 10,
    JSON.stringify({ reciter: mainAfter.prefs?.reciter, prior: dAfter.priorRanges.length, segs: dAfter.reviewQueue.segments.length, plan: dAfter.plan }));

  // Verify half-page daily progression: Page 2 (2:1..2:5) splits into Day 0 = 2:1..2:3, Day 1 = 2:4..2:5
  const clock = await installClock(page);
  await clock.set(0);
  const pDay0 = await MEM(page, 'plan');
  await page.evaluate(() => {
    window.RAFIQ_MEM.setPlanPreset({ unit: 'page', amount: 0.5, startSurah: 2, startAyah: 4 });
  });
  await clock.set(1);
  const pDay1 = await MEM(page, 'plan');
  check('Half-page plan proposes 2:1-3 first then 2:4-5 for remainder of page 2',
    pDay0.newRange?.start?.s === 2 && pDay0.newRange?.start?.a === 1 && pDay0.newRange?.end?.a === 3 &&
    pDay1.newRange?.start?.s === 2 && pDay1.newRange?.start?.a === 4 && pDay1.newRange?.end?.a === 5,
    JSON.stringify({ d0: pDay0.newRange, d1: pDay1.newRange }));

  check('no uncaught JS errors in Part A', page.jsErrors.length === 0, page.jsErrors.join(' | '));
  await page.context().close();

  // ── Part B: Skip button starts with clean defaults ──
  const pageSkip = await freshPage(browser, url);
  await pageSkip.click('#onboardingSkip');
  await pageSkip.waitForTimeout(500);
  const skipState = await pageSkip.evaluate(() => JSON.parse(localStorage.getItem('rafiq-state-v85') || '{}'));
  const skipMem = await memData(pageSkip);
  const skipHidden = await pageSkip.evaluate(() => document.querySelector('#welcomeScreen')?.classList.contains('hidden') === true);
  check('Skip button ("تخطي") closes onboarding with default Madani 1-page plan and empty prior',
    skipState.onboardingComplete === true &&
    skipState.prefs?.mushaf === 'madani' &&
    skipMem.plan.unit === 'page' &&
    skipMem.plan.amount === 1 &&
    skipMem.priorRanges.length === 0 &&
    skipHidden,
    JSON.stringify({ onb: skipState.onboardingComplete, skipHidden, plan: skipMem.plan }));
  await pageSkip.context().close();

  // ── Part C: Existing user with prior data NEVER sees onboarding & data migrates intact ──
  const ctxOld = await browser.newContext({ viewport: { width: 400, height: 900 }, locale: 'ar' });
  const pageOld = await ctxOld.newPage();
  pageOld.jsErrors = [];
  pageOld.on('pageerror', e => pageOld.jsErrors.push(e.message));
  const origin = new URL(url).origin;
  await pageOld.route('**/*', r => (r.request().url().startsWith(origin) ? r.continue() : r.abort()));
  await pageOld.addInitScript(() => {
    if (!localStorage.getItem('rafiq-memorization-core-v5')) {
      localStorage.setItem('rafiq-memorization-core-v5', JSON.stringify({
        version: 6,
        plan: { unit: 'ayahs', amount: 7, startSurah: 2, startAyah: 1, enabled: true },
        priorRanges: [{ id: 'old-p1', origin: 'prior', start: { s: 1, a: 1 }, end: { s: 1, a: 7 }, phase: 'review' }],
        items: []
      }));
    }
  });
  await pageOld.goto(url, { waitUntil: 'load' });
  await pageOld.waitForTimeout(1600);
  const oldHidden = await pageOld.evaluate(() => document.querySelector('#welcomeScreen')?.classList.contains('hidden') === true);
  const oldMain = await pageOld.evaluate(() => JSON.parse(localStorage.getItem('rafiq-state-v85') || '{}'));
  const oldMem = await memData(pageOld);
  check('Existing user without onboardingComplete flag does not see onboarding and keeps all migrated data',
    oldHidden && oldMain.onboardingComplete === true && oldMem.priorRanges.length === 1 && oldMem.reviewQueue.segments.length >= 1,
    JSON.stringify({ oldHidden, onb: oldMain.onboardingComplete, prior: oldMem.priorRanges.length, segs: oldMem.reviewQueue.segments.length }));
  check('no uncaught JS errors in Part C', pageOld.jsErrors.length === 0, pageOld.jsErrors.join(' | '));
  await ctxOld.close();
}
