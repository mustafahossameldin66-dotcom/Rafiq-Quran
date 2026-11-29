import { freshPage, finishOnboarding, goto, memData } from './lib.mjs';
export const name = 'mushaf: Madani 604-page QUL layout, jump, swipe/keys, offline warning, session link, about';

export async function run({ browser, url, check }) {
  const page = await freshPage(browser, url);
  await finishOnboarding(page);
  await goto(page, 'quran');
  await page.waitForTimeout(400);

  // Page 1 (Al-Fatihah)
  const p1 = await page.evaluate(() => ({
    title: document.getElementById('mushafSurahTitle')?.textContent?.trim(),
    ayahs: [...document.querySelectorAll('#mushafVerses .mushaf-ayah')].map(el => `${el.dataset.surah}:${el.dataset.ayah}`),
    centered: document.querySelectorAll('#mushafVerses .mushaf-line-ayah.is-centered').length
  }));
  check('mushaf opens on Madani page 1 (1:1..1:7, centered lines)', p1.title === 'صفحة 1' && p1.ayahs[0] === '1:1' && p1.ayahs.at(-1) === '1:7' && p1.centered >= 7, JSON.stringify(p1));

  // Simulate offline navigator so uncached QPC V2 font triggers warning + Uthmani fallback immediately
  await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }); });

  // Jump to page 106 -> exact Madani boundaries (4:176 .. 5:2), 15 lines, Surah 5 header & Basmallah
  await page.evaluate(([s, v]) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, ['#mushafPageInput', '106']);
  await page.evaluate(s => document.querySelector(s).click(), '#mushafPageGoBtn');
  await page.waitForTimeout(350);
  // تحت ضغط الجهاز: نستنى التحذير لحد 3 ثواني بدل توقيت ثابت
  await page.waitForFunction(() => { const w = document.getElementById('mushafFontWarning'); return w && !w.hidden && document.querySelectorAll('#mushafVerses .mushaf-word-unicode').length > 50; }, null, { timeout: 3000 }).catch(() => {});
  const p106 = await page.evaluate(() => {
    const lines = [...document.querySelectorAll('#mushafVerses .mushaf-line')];
    const ayahs = [...document.querySelectorAll('#mushafVerses .mushaf-ayah')].map(el => `${el.dataset.surah}:${el.dataset.ayah}`);
    const warn = document.getElementById('mushafFontWarning');
    const warnShown = !!warn && !warn.hidden && getComputedStyle(warn).display !== 'none';
    const words = document.querySelectorAll('#mushafVerses .mushaf-word-unicode').length;
    return {
      title: document.getElementById('mushafSurahTitle')?.textContent?.trim(),
      meta: document.getElementById('mushafSurahMeta')?.textContent?.trim(),
      lineCount: lines.length,
      l6Surah: lines[5]?.classList.contains('mushaf-line-surah') && lines[5]?.dataset.surah === '5',
      l7Basm: lines[6]?.classList.contains('mushaf-line-basm'),
      firstAyah: ayahs[0],
      lastAyah: ayahs.at(-1),
      warnShown,
      words
    };
  });
  check('page 106 renders 15 Madani lines from 4:176 to 5:2 with Surah 5 banner (line 6) & Basmallah (line 7)',
    p106.title === 'صفحة 106' && p106.lineCount === 15 && p106.l6Surah && p106.l7Basm && p106.firstAyah === '4:176' && p106.lastAyah === '5:2',
    JSON.stringify(p106));
  check('offline uncached font shows clear warning banner and readable Uthmani text', p106.warnShown && p106.words > 50, JSON.stringify(p106));

  // Prev / Next and Keyboard Arrows
  await page.click('#mushafNext');
  await page.waitForTimeout(250);
  check('next button advances to page 107', await page.textContent('#mushafSurahTitle') === 'صفحة 107');
  await page.evaluate(() => { const v = document.getElementById('mushafVerses'); v.focus(); v.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); });
  await page.waitForTimeout(250);
  check('ArrowRight returns to page 106', await page.textContent('#mushafSurahTitle') === 'صفحة 106');

  // Surah & Juz quick jump
  await page.evaluate(([s, v]) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, ['#mushafSurahSelect', '18']);
  await page.waitForTimeout(250);
  check('surah select (Al-Kahf 18) jumps to page 293', await page.textContent('#mushafSurahTitle') === 'صفحة 293');
  await page.evaluate(([s, v]) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, ['#mushafJuzSelect', '30']);
  await page.waitForTimeout(250);
  check('juz select (Juz 30) jumps to page 582', await page.textContent('#mushafSurahTitle') === 'صفحة 582');

  // Self-recitation mask mode on Mushaf page
  await page.evaluate(([s, v]) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, ['#mushafPageInput', '106']);
  await page.evaluate(s => document.querySelector(s).click(), '#mushafPageGoBtn');
  await page.waitForTimeout(250);
  await page.evaluate(() => document.getElementById('mushafMaskBtn')?.click());
  await page.evaluate(() => document.querySelector('#mushafVerses .mushaf-ayah[data-surah="5"][data-ayah="1"] .mushaf-ayah-text')?.click());
  const maskCheck = await page.evaluate(() => ({
    active: document.getElementById('mushafVerses')?.classList.contains('mask-mode'),
    revealed: document.querySelectorAll('#mushafVerses .mushaf-ayah[data-surah="5"][data-ayah="1"] .mushaf-ayah-text.revealed').length
  }));
  check('mask mode hides page words and reveals all runs of clicked ayah', maskCheck.active && maskCheck.revealed >= 1, JSON.stringify(maskCheck));
  await page.evaluate(() => document.getElementById('mushafMaskBtn')?.click());

  // Add current page directly to daily memorization plan
  await page.click('#mushafMemorizePageBtn');
  await page.waitForTimeout(300);
  const mem = await memData(page);
  const key = await page.evaluate(() => window.RAFIQ_GET_RITUAL_KEY());
  const addedTask = mem.dailyTasks?.[key]?.[0]?.range;
  check('mushaf page action adds exact page 106 (4:176..5:2) to daily plan',
    addedTask?.start?.s === 4 && addedTask?.start?.a === 176 && addedTask?.end?.s === 5 && addedTask?.end?.a === 2,
    JSON.stringify(addedTask));

  // About / Sources modal in Settings credits QUL
  await goto(page, 'settings');
  await page.click('#aboutBtn');
  await page.waitForTimeout(200);
  const aboutOk = await page.evaluate(() => {
    const m = document.getElementById('aboutModal');
    return m?.classList.contains('open') && /qul\.tarteel\.ai|KFGQPC V2/i.test(m.textContent || '');
  });
  check('About & Sources modal opens and attributes QUL / KFGQPC V2', aboutOk);
  await page.click('#aboutClose');

  check('no uncaught JavaScript errors', page.jsErrors.length === 0, page.jsErrors.join(' | '));
  await page.context().close();
}
