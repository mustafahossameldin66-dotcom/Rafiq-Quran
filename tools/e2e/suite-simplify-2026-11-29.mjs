import { freshPage, finishOnboarding, goto } from './lib.mjs';
export const name = 'simplify 29 Nov (2): player above bottom nav, repeat-mode exit, mushaf «المزيد» menu, plain Warsh labels';

export async function run({ browser, url, check }) {
  const page = await freshPage(browser, url, { width: 390, height: 844 });
  await finishOnboarding(page);

  // ── 1. المشغل: مخفي لما مش شغال، وثابت فوق شريط التنقل لما يشتغل ──
  const idle = await page.evaluate(() => getComputedStyle(document.getElementById('floatingPlayer')).display);
  check('Player bar is hidden when nothing is playing (no stray bar at the end of every page)', idle === 'none', idle);
  await page.evaluate(() => document.getElementById('floatingPlayer').classList.add('active'));
  await page.waitForTimeout(200);
  const pl = await page.evaluate(() => {
    const a = document.getElementById('floatingPlayer').getBoundingClientRect(), n = document.getElementById('bottomNav').getBoundingClientRect();
    return { pos: getComputedStyle(document.getElementById('floatingPlayer')).position, bottom: a.bottom, top: a.top, navTop: n.top, vh: innerHeight };
  });
  check('Playing: player is fixed, fully on screen and above the bottom nav', pl.pos === 'fixed' && pl.top >= 0 && pl.bottom <= pl.navTop, JSON.stringify(pl));
  await page.evaluate(() => document.getElementById('floatingPlayer').classList.remove('active'));

  // ── 2. صفحة المصحف: أزرار قليلة ظاهرة والباقي في «المزيد» ──
  await goto(page, 'quran');
  await page.waitForTimeout(1500);
  const vis = await page.evaluate(() => {
    const v = document.getElementById('view-quran');
    return [...v.querySelectorAll('button,select,input:not([type=hidden]),summary')].filter(e => {
      const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !e.closest('[hidden],[aria-hidden="true"],.mushaf-index') && !(e.closest('details:not([open])') && e.tagName !== 'SUMMARY') && e.id !== 'mushafRetryFontBtn';
    }).map(e => e.id || e.tagName);
  });
  check('Mushaf page shows at most 8 controls (index, prev, next, المزيد, listen, repeat, add)', vis.length <= 8, vis.join(','));
  const inMore = await page.evaluate(() => ['mushafComfortBtn', 'mushafWarshBtn', 'mushafPageInput', 'mushafSurahSelect', 'fontSizeSlider', 'ayahSearchInput']
    .every(id => document.getElementById(id)?.closest('.mushaf-more-dropdown')));
  check('Secondary tools (comfort reading, Warsh, jump-to, font size, search) live inside «المزيد»', inMore);
  await page.click('.mushaf-more-menu summary');
  await page.waitForTimeout(150);
  const opened = await page.evaluate(() => { const d = document.querySelector('.mushaf-more-dropdown').getBoundingClientRect(); return { open: document.querySelector('.mushaf-more-menu').open, l: d.left, r: d.right, w: innerWidth }; });
  check('«المزيد» opens fully on screen', opened.open && opened.l >= 0 && opened.r <= opened.w, JSON.stringify(opened));
  await page.click('#mushafComfortBtn');
  await page.waitForTimeout(300);
  check('Choosing a tool closes «المزيد»', await page.evaluate(() => !document.querySelector('.mushaf-more-menu').open));
  await page.keyboard.press('Escape').catch(() => {});
  await page.evaluate(() => document.querySelector('.cr-close, [data-cr-close], #crCloseBtn')?.click());
  await page.waitForTimeout(200);

  // ── 3. التكرار: من غير زرار «إظهار النص»، وفيه خروج واضح + زرار الرجوع ──
  await goto(page, 'quran');
  await page.waitForTimeout(300);
  await page.evaluate(() => document.getElementById('mushafRepeatPageBtn').click());
  await page.waitForTimeout(700);
  const rm = await page.evaluate(() => ({ modal: !!document.querySelector('.repeat-mode-modal'), restore: !!document.getElementById('repeatRestoreBtn'), exit: document.querySelector('.repeat-mode-modal .mem-modal-close')?.textContent || '' }));
  check('Repeat mode opens without the redundant «إظهار النص» button and with a visible «خروج»', rm.modal && !rm.restore && /خروج/.test(rm.exit), JSON.stringify(rm));
  await page.goBack().catch(() => {});
  await page.waitForTimeout(500);
  check('Phone/browser back button exits repeat mode', await page.evaluate(() => !document.querySelector('.repeat-mode-modal')));
  await page.evaluate(() => document.getElementById('mushafRepeatPageBtn').click());
  await page.waitForTimeout(600);
  await page.click('.repeat-mode-modal .mem-modal-close');
  await page.waitForTimeout(300);
  check('«خروج» closes repeat mode', await page.evaluate(() => !document.querySelector('.repeat-mode-modal')));

  // ── 4. ورش: أسماء عربي بسيط ──
  await page.evaluate(() => document.getElementById('mushafWarshBtn').click());
  await page.waitForTimeout(800);
  const labels = await page.evaluate(() => [...document.querySelectorAll('[data-warsh-filter]')].map(b => b.textContent.trim()));
  check('Warsh filters use plain words: كلمات معيّنة / قواعد عامة / الكل', labels.join('|') === 'كلمات معيّنة|قواعد عامة|الكل', labels.join('|'));
  await page.close();
}
