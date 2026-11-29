import fs from 'node:fs';
import { freshPage, finishOnboarding, goto, MEM } from './lib.mjs';
export const name = 'استيراد جزئي (partial:true): بيستبدل بيانات الحفظ والمراجعة بس ويسيب الإعدادات، وبيحذّر قبلها؛ + (اختياري) فحص ملف بيانات شخصي حقيقي';

async function importAndCheck(page, check, body, label) {
  const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); });
  const stateBefore = await page.evaluate(() => localStorage.getItem('rafiq-state-v85'));
  await goto(page, 'settings');
  await page.setInputFiles('#importData', { name: 'm.json', mimeType: 'application/json', buffer: Buffer.from(body) });
  await page.waitForLoadState('load'); await page.waitForTimeout(2500);
  check(`${label}: warning before import says only hifz/review data is replaced and suggests a backup first`, dialogs.some(m => /الحفظ والمراجعة بس/.test(m) && /نسخة احتياطية/.test(m)), dialogs.join(' | ').slice(0, 160));
  const st = await page.evaluate(() => localStorage.getItem('rafiq-state-v85'));
  const strip = v => { const o = JSON.parse(v || 'null'); if (o) delete o.__activityVersion; return JSON.stringify(o); };
  check(`${label}: app settings (reciter, onboarding…) untouched`, strip(st) === strip(stateBefore));
  return page.evaluate(() => window.RAFIQ_MEM.getData());
}

export async function run({ browser, url, check }) {
  // 1) generic: partial file only touches its own key
  {
    const page = await freshPage(browser, url, { width: 390, height: 844 });
    await finishOnboarding(page, 1);
    await MEM(page, 'addPrior', 114, 1, 114, 6);
    await page.waitForTimeout(300);
    const mem = await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('rafiq-memorization-core-v5')); d.priorRanges = [{ id: 'p1', start: { s: 1, a: 1 }, end: { s: 1, a: 7 } }]; d.reviewQueue.segments = [{ id: 'g1', start: { s: 1, a: 1 }, end: { s: 1, a: 7 }, label: 'الفاتحة' }]; d.reviewQueue.pointerIdx = 0; return d; });
    const body = JSON.stringify({ format: 'rafiq-backup', version: 2, partial: true, localStorage: { 'rafiq-memorization-core-v5': mem } });
    const d = await importAndCheck(page, check, body, 'partial');
    check('partial: memorization data replaced by the file', d.reviewQueue.segments.length === 1 && d.reviewQueue.segments[0].label === 'الفاتحة');
    check('no uncaught JavaScript errors', page.jsErrors.length === 0, page.jsErrors.join(' | '));
    await page.context().close();
  }
  // 2) a real personal data file (only when the path is given; the file is NOT in the repo)
  const f = process.env.RAFIQ_PERSONAL_IMPORT;
  if (f && fs.existsSync(f)) {
    const page = await freshPage(browser, url, { width: 390, height: 844 });
    await finishOnboarding(page);
    const d = await importAndCheck(page, check, fs.readFileSync(f, 'utf8'), 'personal');
    const segs = d.reviewQueue.segments.map(s => s.label);
    check('personal: 7 review segments in his order, next due = segment 6 (إبراهيم + الشعراء + النمل)', segs.length === 7 && d.reviewQueue.pointerIdx === 5 && segs[5] === 'إبراهيم + الشعراء + النمل', segs.join(' | '));
    check('personal: المائدة on the weak list', d.reviewQueue.weakList.length === 1 && d.reviewQueue.weakList[0].start.s === 5);
    check('personal: new hifz = مريم (page 305), 2 pages good day, 1 page on a yellow day', d.plan.unit === 'page' && d.plan.amount === 2 && d.plan.startIndex === 305 && d.plan.yellowNewPages === 1);
    check('personal: listening list الأعراف، النحل، الإسراء، الحجر، الرعد with Fares Abbad', d.listeningQueue.items.map(i => i.s).join(',') === '7,16,17,15,13' && d.listeningQueue.items.every(i => i.reciterFolder === 'Fares_Abbad_64kbps'));
    await goto(page, 'home'); await page.waitForTimeout(1200);
    const home = await page.evaluate(() => ({ review: document.querySelector('[data-today-step="review"] .today-step-summary')?.textContent || '', nw: document.querySelector('[data-today-step="new"] .today-step-summary')?.textContent || '' }));
    check('personal: «النهارده» shows review = segment 6 and new hifz from مريم', /إبراهيم/.test(home.review) && /مريم/.test(home.nw), JSON.stringify(home));
    await page.screenshot({ path: '/tmp/personal-import-home.png' });
    check('personal: no uncaught JavaScript errors', page.jsErrors.length === 0, page.jsErrors.join(' | '));
    await page.context().close();
  }
}
