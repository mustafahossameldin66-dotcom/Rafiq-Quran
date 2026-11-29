import { freshPage, finishOnboarding, goto, installClock, MEM, memData } from './lib.mjs';
export const name = 'review queue: "وقفت عند", weak list, day level 🟢🟡🔴, stabilization & Tawbah 11 page fix';

export async function run({ browser, url, check }) {
  const page = await freshPage(browser, url);
  await finishOnboarding(page);
  const clock = await installClock(page);
  await clock.set(0);

  // 1) Default mode is queue
  check('default reviewMode is "queue"', (await memData(page)).plan.reviewMode === 'queue');

  // 2) Missed day -> pointer stays, quantity unchanged (no debt)
  await page.evaluate(() => {
    const M = window.RAFIQ_MEM;
    M.addPrior(1, 1, 1, 7);   // segment 0
    M.addPrior(2, 1, 2, 10);  // segment 1
    M.addPrior(2, 11, 2, 20); // segment 2
    M.addPrior(2, 21, 2, 30); // segment 3
  });
  await page.waitForTimeout(250);
  const q0 = (await memData(page)).reviewQueue;
  const planDay0 = await MEM(page, 'plan');
  check('queue populated with 4 ordered segments and pointer at 0', q0.segments.length === 4 && q0.pointerIdx === 0 && planDay0.reviews[0]?.id === q0.segments[0].id);

  await clock.set(3); // Skip 3 days!
  const planDay3 = await MEM(page, 'plan');
  const q3 = (await memData(page)).reviewQueue;
  check('missed 3 days: pointer stays at 0 and quantity unchanged (no debt)',
    q3.pointerIdx === 0 && planDay3.reviews.length === 1 && planDay3.reviews[0].id === q0.segments[0].id,
    `ptr=${q3.pointerIdx} reviews=${planDay3.reviews.length}`);

  // 3) Record >3 mistakes via Recitation UI -> enters weak list -> mid-cycle review + 2 clean reviews -> exits
  await goto(page, 'home');
  await page.waitForTimeout(200);
  await page.click('#todayFocusStart');
  await page.waitForTimeout(400);
  await page.click('.mem-session-task [data-action="recite"]');
  await page.waitForTimeout(300);
  await page.click('.mem-mistake-chip[data-mistakes="4"]');
  await page.click('#reciteSubmitMistakes');
  await page.waitForTimeout(950);
  await page.click('.mem-modal-close');
  await page.waitForTimeout(200);

  const afterMistake = (await memData(page)).reviewQueue;
  const seg0Id = q0.segments[0].id;
  check('>3 mistakes (4) puts segment 0 into weakList and advances pointer to 1',
    afterMistake.pointerIdx === 1 && afterMistake.weakList.some(w => w.segmentId === seg0Id && w.cleanCount === 0),
    JSON.stringify({ ptr: afterMistake.pointerIdx, weak: afterMistake.weakList }));

  // Advance to day 4 (pointerIdx=1 -> seg1), then day 5 (pointerIdx=2 -> mid-cycle! seg0 appears as extra weak review!)
  await clock.set(4);
  await MEM(page, 'recordMistakes', q0.segments[1].id, 0);
  await clock.set(5);
  const planMid = await MEM(page, 'plan');
  const hasMidWeak = planMid.reviews.some(r => r.id === seg0Id && r.isWeakExtra === true);
  check('weak segment surfaces again mid-cycle (twice per cycle)', hasMidWeak, JSON.stringify(planMid.reviews.map(r => [r.id, r.queueRole])));

  // 1st clean review on seg0 -> stays in weakList with cleanCount === 1; a 4-mistake slip resets; then 2 clean reviews exit
  await MEM(page, 'recordMistakes', seg0Id, 2);
  let wEntry = (await memData(page)).reviewQueue.weakList.find(w => w.segmentId === seg0Id);
  check('1 clean review (≤3 mistakes) increments cleanCount to 1 (still in weakList)', wEntry && wEntry.cleanCount === 1);
  await MEM(page, 'recordMistakes', seg0Id, 5);
  wEntry = (await memData(page)).reviewQueue.weakList.find(w => w.segmentId === seg0Id);
  check('>3 mistakes resets consecutive cleanCount back to 0', wEntry && wEntry.cleanCount === 0);
  await clock.set(6);
  await MEM(page, 'recordMistakes', seg0Id, 1);
  await clock.set(7);
  await MEM(page, 'recordMistakes', seg0Id, 0);
  wEntry = (await memData(page)).reviewQueue.weakList.find(w => w.segmentId === seg0Id);
  check('2 consecutive clean reviews (≤3 mistakes) exit weakList', !wEntry);

  // 4) Manual weak add/remove, postpone, pointer move, split, reorder & undo
  await MEM(page, 'addToWeakList', q0.segments[2].id);
  check('manual addToWeakList adds segment', (await memData(page)).reviewQueue.weakList.some(w => w.segmentId === q0.segments[2].id));
  await MEM(page, 'removeFromWeakList', q0.segments[2].id);
  check('manual removeFromWeakList removes segment', !(await memData(page)).reviewQueue.weakList.some(w => w.segmentId === q0.segments[2].id));

  await clock.set(10);
  const ptrBeforePostpone = (await memData(page)).reviewQueue.pointerIdx;
  await MEM(page, 'postponeTodayReview');
  const pPostponed = await MEM(page, 'plan');
  await clock.set(11);
  const pNextAfterPostpone = await MEM(page, 'plan');
  check('postpone today review clears today without moving pointer or adding tomorrow debt',
    pPostponed.reviews.length === 0 && (await memData(page)).reviewQueue.pointerIdx === ptrBeforePostpone && pNextAfterPostpone.reviews.length === 1);

  await MEM(page, 'setQueuePointer', 1);
  check('manual pointer move updates pointerIdx', (await memData(page)).reviewQueue.pointerIdx === 1);
  await MEM(page, 'recordMistakes', q0.segments[1].id, 0);
  check('completing moved pointer advances to 2', (await memData(page)).reviewQueue.pointerIdx === 2);
  await MEM(page, 'undoLastQueueAction');
  check('undoLastQueueAction restores pointer back to 1', (await memData(page)).reviewQueue.pointerIdx === 1);

  const countBeforeSplit = (await memData(page)).reviewQueue.segments.length;
  await MEM(page, 'splitQueueSegment', q0.segments[1].id);
  check('splitting segment increases segment count by 1', (await memData(page)).reviewQueue.segments.length === countBeforeSplit + 1);

  // 5) Day Level 🟢🟡🔴 (prompt + 🔴 tomorrow unchanged + 🟡 1-page cap + history)
  await clock.set(20);
  await MEM(page, 'setPlanPreset', { unit: 'ayahs', amount: 20, startSurah: 3, startAyah: 1 });
  await goto(page, 'home');
  await page.waitForTimeout(250);
  check('first screen shows "يومك عامل إزاي؟" with 3 day-level pills',
    await page.evaluate(() => /يومك عامل إزاي/.test(document.querySelector('#dayLevelMount')?.textContent || '') && document.querySelectorAll('[data-day-level]').length === 3));

  await page.click('[data-day-level="red"]');
  await page.waitForTimeout(250);
  const redPlan = await MEM(page, 'plan');
  const redMsg = await page.textContent('#dayLevelRedMessage');
  check('🔴 day has NO new memorization, minimal review, and calm encouraging message',
    redPlan.newRanges.length === 0 && redPlan.stabilizing.length === 0 && /كفاية كده النهارده/.test(redMsg || ''),
    JSON.stringify({ new: redPlan.newRanges.length, msg: redMsg }));

  await clock.set(21);
  const dayAfterRed = await MEM(page, 'plan');
  const afterRedCount = dayAfterRed.newRange ? (dayAfterRed.newRange.end.a - dayAfterRed.newRange.start.a + 1) : 0;
  check('day after 🔴 is unchanged (exact 20 ayahs, zero addition)',
    afterRedCount === 20 && dayAfterRed.reviews.length === 1,
    `count=${afterRedCount} reviews=${dayAfterRed.reviews.length}`);

  await MEM(page, 'setDayLevel', 'yellow');
  await MEM(page, 'setPlanPreset', { unit: 'page', amount: 3, startSurah: 2, startAyah: 1, startIndex: 2 });
  const yellowPlan = await MEM(page, 'plan');
  check('🟡 medium day caps new memorization to 1 page max',
    yellowPlan.newRange && yellowPlan.newRange.start.s === 2 && yellowPlan.newRange.start.a === 1 && yellowPlan.newRange.end.a === 5,
    JSON.stringify(yellowPlan.newRange));

  // 6) Stabilization + new separated sections & 7-session stabilization joining queue end
  await clock.set(30);
  await MEM(page, 'setDayLevel', 'green');
  await MEM(page, 'setPlanPreset', { unit: 'ayahs', amount: 4, startSurah: 78, startAyah: 1 });
  const stabItem = await page.evaluate(() => window.RAFIQ_MEM.markNew(78, 10, 78, 15));
  await goto(page, 'plan');
  await page.click('#memStartSession');
  await page.waitForTimeout(350);
  const sectionTitles = await page.$$eval('.mem-session-section-title', els => els.map(e => e.textContent.trim()));
  check('session modal displays review, stabilization, and new in SEPARATE sections',
    sectionTitles.length === 3 && sectionTitles[0].includes('القديم') && sectionTitles[1].includes('تثبيت') && sectionTitles[2].includes('الجديد'),
    sectionTitles.join(' | '));
  await page.click('.mem-modal-close');

  // Complete 7 sessions with missed days in between -> should NOT corrupt, and joins end of queue
  const daysWithGaps = [30, 32, 33, 35, 38, 39, 41];
  for (const d of daysWithGaps) {
    await clock.set(d);
    await MEM(page, 'grade', stabItem.id, 'good');
  }
  const postStab = await memData(page);
  const graduated = postStab.items.find(i => i.id === stabItem.id);
  const lastSeg = postStab.reviewQueue.segments.at(-1);
  check('7-session stabilization tolerates missed days and auto-joins END of review queue',
    graduated?.phase === 'review' && lastSeg?.sourceId === stabItem.id,
    JSON.stringify({ phase: graduated?.phase, lastSeg }));

  // 7) Bug fix: page-per-day plan from Tawbah 11 -> full page 188 (9:7..9:13), NOT 9:11-11
  await clock.set(50);
  await MEM(page, 'setPlanPreset', { unit: 'page', amount: 1, startSurah: 9, startAyah: 11 });
  const tawbahPlan = await MEM(page, 'plan');
  check('page-per-day from Tawbah 11 resolves full Madani page 188 (9:7–9:13), not 9:11–11',
    tawbahPlan.newRange && tawbahPlan.newRange.start.s === 9 && tawbahPlan.newRange.start.a === 7 && tawbahPlan.newRange.end.s === 9 && tawbahPlan.newRange.end.a === 13,
    JSON.stringify(tawbahPlan.newRange));

  // Also test Tawbah 11 via Goal starting at 9:11 with page-per-day
  await page.evaluate(() => window.RAFIQ_MEM.addGoal({ start: { s: 9, a: 11 }, end: { s: 9, a: 129 } }));
  const tawbahGoalPlan = await MEM(page, 'plan');
  check('page-per-day with Goal starting at Tawbah 11 resolves full page (9:7–9:13), not 1 ayah',
    tawbahGoalPlan.newRange && tawbahGoalPlan.newRange.start.s === 9 && tawbahGoalPlan.newRange.start.a === 7 && tawbahGoalPlan.newRange.end.s === 9 && tawbahGoalPlan.newRange.end.a === 13,
    JSON.stringify(tawbahGoalPlan.newRange));

  // 8) Legacy v6 storage migration preserves priorRanges & items and builds reviewQueue
  await page.evaluate(() => {
    const legacy = {
      version: 6,
      plan: { unit: 'ayahs', amount: 5, startSurah: 1, startAyah: 1, reviewMode: 'weekly', stabilizationDays: 7, enabled: true, autoEnabled: true },
      items: [{ id: 'old-1', origin: 'new', start: { s: 103, a: 1 }, end: { s: 103, a: 3 }, phase: 'stabilizing', stabilizationHistory: [{ key: 'rafiq-2026-03-01', grade: 'good' }] }],
      priorRanges: [{ id: 'old-p1', origin: 'prior', start: { s: 112, a: 1 }, end: { s: 112, a: 4 }, phase: 'review' }]
    };
    localStorage.setItem('rafiq-memorization-core-v5', JSON.stringify(legacy));
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(1000);
  const migrated = await memData(page);
  check('legacy v6 migration preserves stabilizing item + priorRanges and populates queue',
    migrated.items.some(i => i.id === 'old-1' && i.stabilizationHistory.length === 1) &&
    migrated.priorRanges.some(p => p.id === 'old-p1') &&
    migrated.reviewQueue.segments.some(s => s.sourceId === 'old-p1') &&
    migrated.plan.reviewMode === 'queue');

  // 9) Western digits check on home/plan UI (no Eastern Arabic-Indic digits ٠١٢٣٤٥٦٧٨٩ in UI)
  await goto(page, 'home');
  await page.waitForTimeout(200);
  const hasEasternDigits = await page.evaluate(() => {
    const uiText = (document.querySelector('#todayFocus')?.textContent || '') + (document.querySelector('.stats')?.textContent || '');
    return /[٠-٩]/.test(uiText);
  });
  check('UI numerals and dates use Western digits (0-9)', !hasEasternDigits);

  check('no uncaught JavaScript errors', page.jsErrors.length === 0, page.jsErrors.join(' | '));
  await page.context().close();
}
