import { freshPage, finishOnboarding, goto } from './lib.mjs';
export const name = 'smoke: boot, every view, built-in juz index';
const VIEWS = ['home', 'quran', 'plan', 'recitations', 'progress', 'settings'];
export async function run({ browser, url, check }) {
  const page = await freshPage(browser, url);
  check('first run shows onboarding', await page.evaluate(() => !document.querySelector('#welcomeScreen')?.classList.contains('hidden')));
  await finishOnboarding(page);
  check('onboarding completes and is remembered', await page.evaluate(() => { const k = Object.keys(localStorage).find(k => /^rafiq-state-/.test(k)); return JSON.parse(localStorage[k]).onboardingComplete === true; }));
  for (const v of VIEWS) { await goto(page, v); check(`view "${v}" opens`, await page.evaluate(() => document.body.dataset.view) === v); }
  // Ayah floating bar: shows only in quran when an ayah is selected, shifts above #floatingPlayer, and hides on leaving quran
  await goto(page, 'quran');
  await page.evaluate(() => document.querySelector('#mushafVerses .mushaf-ayah-text')?.click());
  await page.waitForTimeout(200);
  check('ayah bar shows when ayah is clicked in quran', await page.evaluate(() => {
    const bar = document.getElementById('mushafAyahBar');
    return !!bar && !bar.hidden && getComputedStyle(bar).display !== 'none';
  }));
  await page.evaluate(() => {
    const fp = document.getElementById('floatingPlayer');
    if (fp) {
      // Force the player to occupy the bottom 72px so syncAyahBarPosition can measure it
      fp.style.cssText += ';display:flex!important;height:72px!important;bottom:0!important;top:auto!important;';
      fp.classList.add('active');
    }
  });
  await page.waitForTimeout(80);
  await page.evaluate(() => { window.RAFIQ_SYNC_AYAH_BAR?.(); });
  await page.waitForTimeout(80);
  const noPlayerOverlap = await page.evaluate(() => {
    const fp = document.getElementById('floatingPlayer');
    if (!fp) return true;
    const bar = document.getElementById('mushafAyahBar');
    if (!bar || bar.hasAttribute('hidden')) return true;
    // Check via CSS bottom value: bar bottom should be >= player height + some margin
    const barBottom = parseInt(bar.style.bottom || '0', 10);
    const fpRect = fp.getBoundingClientRect();
    const playerH = fpRect.height > 0 ? fpRect.height : 72;
    fp.classList.remove('active');
    fp.style.cssText = '';
    return barBottom >= playerH;
  });
  check('ayah bar shifts above active #floatingPlayer without overlap', noPlayerOverlap);
  await goto(page, 'plan');
  check('ayah bar hides and clears selection outside quran', await page.evaluate(() => {
    const bar = document.getElementById('mushafAyahBar');
    const barHidden = !bar || bar.hidden || getComputedStyle(bar).display === 'none';
    const selCount = document.querySelectorAll('#mushafVerses .mushaf-ayah.selected').length;
    return barHidden && selCount === 0;
  }));
  const juz = await page.evaluate(async () => JSON.stringify(await window.RAFIQ_QURAN_INDEX.resolve('juz', 30, 1)));
  check('juz 30 resolves offline to 78:1 → 114:6', juz.includes('"s":78,"a":1') && juz.includes('"s":114,"a":6'), juz);
  check('no uncaught JavaScript errors', page.jsErrors.length === 0, page.jsErrors.join(' | '));
  await page.context().close();
}
