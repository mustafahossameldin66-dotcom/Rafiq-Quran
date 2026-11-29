import { freshPage, goto, installClock, MEM, memData } from './lib.mjs';
export const name = 'stage 8: listening queue ("قايمة الاستماع"), 80% progress, echo mode ("ردد ورا الشيخ"), long surah split & ready trigger';

export async function run({ browser, url, check }) {
  const page = await freshPage(browser, url);
  const clock = await installClock(page);
  await clock.set(0);

  // 1) Step 4 onboarding includes the optional listening-days question (no "scientific" claims)
  for (let i = 0; i < 3; i++) {
    await page.click('#onboardingNext', { force: true });
    await page.waitForTimeout(180);
  }
  const onbListenText = await page.textContent('[data-onboarding-step="4"]');
  const hasListenChoices = await page.$$eval('input[name="onboardingListenDays"]', els => els.map(e => e.value).join(','));
  check('Onboarding asks listening duration (مش عايز / أسبوع / أسبوعين / براحتي) without scientific claims',
    hasListenChoices === '0,7,14,free' &&
    /تحب تسمع السورة كام يوم/.test(onbListenText || '') &&
    /ناس كتير بتلاقي الحفظ أسهل لما تسمع الأول/.test(onbListenText || '') &&
    !/علمي|علمية/.test(onbListenText || ''),
    `choices=${hasListenChoices}`);

  // Pick 14 days on onboarding, finish -> verify Settings reflects 14 days and can be toggled cleanly
  await page.evaluate(() => document.querySelector('input[name="onboardingListenDays"][value="14"]')?.click());
  await page.click('#onboardingNext', { force: true });
  await page.waitForTimeout(700);

  await goto(page, 'settings');
  await page.waitForTimeout(250);
  const settingDays = await page.$eval('#listenQueueDaysSelect', el => el.value);
  check('Settings reflects onboarding choice (14 days)', settingDays === '14', `val=${settingDays}`);

  await page.click('label.toggle:has(#listenQueueToggle)');
  await page.waitForTimeout(150);
  const offState = await memData(page);
  await page.click('label.toggle:has(#listenQueueToggle)');
  await page.waitForTimeout(150);
  const onState = await memData(page);
  check('Settings toggle disables and re-enables listening queue cleanly without locking memorization',
    offState.listeningQueue.enabled === false && onState.listeningQueue.enabled === true);

  // 2) Add Al-A'raf (surah 7) split into 3 parts with 7-day goal & Fares Abbad reciter via Listening Queue modal
  await goto(page, 'home');
  await page.waitForTimeout(300);
  await page.click('#todayListenQueueBtn');
  await page.waitForTimeout(250);
  await page.selectOption('#listenAddSurah', '7');
  await page.selectOption('#listenAddReciter', 'Fares_Abbad_64kbps');
  await page.selectOption('#listenAddDays', '7');
  await page.selectOption('#listenAddParts', '3');
  await page.click('#listenAddBtn');
  await page.waitForTimeout(200);

  const lqAfterAdd = (await memData(page)).listeningQueue.items;
  check('Long surah (الأعراف) splits into 3 listening parts with chosen reciter and 7-day goal',
    lqAfterAdd.length === 3 &&
    lqAfterAdd[0].s === 7 && lqAfterAdd[0].startAyah === 1 &&
    lqAfterAdd[2].endAyah === 206 &&
    lqAfterAdd.every(x => x.reciterFolder === 'Fares_Abbad_64kbps' && x.targetDays === 7),
    JSON.stringify(lqAfterAdd.map(x => [x.partIndex, x.startAyah, x.endAyah])));

  await page.click('.mem-listen-queue-modal .mem-modal-close');
  await page.waitForTimeout(200);

  // 3) Today screen shows optional "استماع اليوم" card BEFORE Step 4 while keeping 5 ordered steps intact
  const todayOrder = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#todayStepsPipeline .today-step, #todayStepsPipeline .today-listen-card')];
    return cards.map(c => c.dataset.todayStep || 'optional-listen');
  });
  const cardTxt = await page.textContent('#todayListenCard');
  check('Today screen shows optional "استماع اليوم" card before Step 4 (حفظ جديد)',
    todayOrder.join('|') === 'review|stabilize|meanings|optional-listen|new|quiz' &&
    /الأعراف/.test(cardTxt || '') && /الجزء 1 من 3/.test(cardTxt || ''),
    todayOrder.join('|'));

  // 4) External listen button logs day 0; missing days 1-2 do NOT reset counter; <80% ignored; >=80% counts
  await page.click('[data-today-listen-ext]');
  await page.waitForTimeout(200);
  let item0 = (await memData(page)).listeningQueue.items[0];
  check('"سمعتها برا التطبيق" records day 0 listen cleanly', item0.listenedDays.length === 1);

  await clock.set(3); // Missed days 1 and 2 -> zero guilt, count remains 1!
  await MEM(page, 'recordInAppListeningProgress', 7, 0.5, 5); // < 80% should NOT count
  const afterHalf = (await memData(page)).listeningQueue.items[0].listenedDays.length;
  await MEM(page, 'recordInAppListeningProgress', 7, 0.85, 10); // >= 80% counts day 3!
  item0 = (await memData(page)).listeningQueue.items[0];
  check('Missed days do not reset counter; <80% ignored; >=80% in-app listening auto-logs day',
    afterHalf === 1 && item0.listenedDays.length === 2,
    `afterHalf=${afterHalf} days=${item0.listenedDays.length}`);

  // 5) Echo Mode ("ردد ورا الشيخ"): notifies about full-surah reciter, offline failure does NOT increment counter, manual "التالية" works
  await page.click('[data-today-listen-echo]');
  await page.waitForTimeout(250);
  const reciterNotice = await page.textContent('#echoSurahReciterNotice');
  await page.click('#echoStartBtn'); // Offline audio fails -> shows "الصوت مش متاح دلوقتي" and MUST NOT count repeat!
  await page.waitForTimeout(800);
  const offlineStatusTxt = await page.textContent('#echoStatus');
  const cntAfterOfflineFail = Number(await page.textContent('#echoRepeatCount'));
  await page.click('#echoNextBtn'); // Manual confirm increments to 1
  await page.waitForTimeout(150);
  const echoCntTxt = await page.textContent('#echoRepeatCount');
  await page.click('.mem-echo-modal .mem-modal-close');
  await page.waitForTimeout(200);
  item0 = (await memData(page)).listeningQueue.items[0];
  check('"ردد ورا الشيخ" warns on full-surah reciter, shows offline notice with 0 auto-count, and increments on manual confirm',
    /فارس عباد/.test(reciterNotice || '') &&
    /الصوت مش متاح دلوقتي/.test(offlineStatusTxt || '') &&
    cntAfterOfflineFail === 0 &&
    Number(echoCntTxt) >= 1 && item0.repeatSessions >= 1,
    JSON.stringify({ reciterNotice, offlineStatusTxt, cntAfterOfflineFail, echoCntTxt, saved: item0.repeatSessions }));

  // 6) Reaching 7 listened days surfaces gentle "جاهزة تحفظها، تبدأ؟" prompt & moves Part 1 to New Memorization (first page) while Parts 2-3 remain
  for (let d = 4; d <= 8; d++) {
    await clock.set(d);
    await MEM(page, 'logListeningDay', item0.id, await clock.key(d), 'external');
  }
  await page.waitForTimeout(300);
  const readyTxt = await page.textContent('#todayListenCard .today-listen-ready-banner');
  check('After target days (7), gentle ready banner "جاهزة تحفظها، تبدأ؟" appears',
    /الأعراف.*جاهزة تحفظها، تبدأ؟/.test(readyTxt || ''), readyTxt);

  await page.click('[data-today-listen-start]');
  await page.waitForTimeout(300);
  const afterStartMem = await memData(page);
  const newPlan = await MEM(page, 'plan');
  const activeListeningParts = afterStartMem.listeningQueue.items.filter(x => !x.movedToHifz);
  check('Clicking "ابدأ" moves Part 1 to New Memorization starting at first page while Parts 2 & 3 stay in Listening Queue',
    afterStartMem.listeningQueue.items[0].movedToHifz === true &&
    activeListeningParts.length === 2 &&
    activeListeningParts[0].partIndex === 2 &&
    newPlan.newRange?.start?.s === 7 && newPlan.newRange?.start?.a === 1,
    JSON.stringify({ moved: afterStartMem.listeningQueue.items[0].movedToHifz, remaining: activeListeningParts.length, newRange: newPlan.newRange }));

  check('no uncaught JavaScript errors', page.jsErrors.length === 0, page.jsErrors.join(' | '));
  await page.context().close();
}
