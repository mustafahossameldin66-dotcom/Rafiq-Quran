// 29 نوفمبر (بعد تجربة على الموبايل): فراغات المصحف، الخروج من وضع التركيز، والوصول للتسميع بالصوت من المصحف.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, freshPage, finishOnboarding, goto } from './lib.mjs';
export const name = 'fix 29 Nov (b): Madani lines never wrap on phones (per-page fitted font, no inflated word gaps, QPC + Unicode fallback, re-fit on resize), focus mode always has «خروج من التركيز» + back exits, «🎙 سمّع بصوتك» from the Mushaf opens voice tasmee\'';

// خط صفحة QUL: لو QPC_FONT_DIR فيه pN.woff2 الحقيقي بنستخدمه، غير كده بنستخدم خط حفص اللي في المشروع كبديل
// (الحساب بتاع fitPageLines مش معتمد على شكل الخط، فالاختبار بيتأكد من القاعدة نفسها).
const fallbackFont = fs.readFileSync(path.join(ROOT, 'assets', 'fonts', 'UthmanicHafs1Ver18.woff2'));
const REAL_FONTS = !!(process.env.QPC_FONT_DIR && fs.existsSync(path.join(process.env.QPC_FONT_DIR, 'p3.woff2')));
const pageFont = n => {
  const d = process.env.QPC_FONT_DIR;
  const f = d && path.join(d, `p${n}.woff2`);
  return f && fs.existsSync(f) ? fs.readFileSync(f) : fallbackFont;
};

async function qpcPage(browser, url, { width, height }) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: 'ar', serviceWorkers: 'block', isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.jsErrors = [];
  page.on('pageerror', e => page.jsErrors.push(e.message));
  page.on('dialog', d => d.accept());
  const origin = new URL(url).origin;
  await page.route('**/*', r => {
    const u = r.request().url();
    if (u.startsWith(origin)) return r.continue();
    const m = u.match(/static-cdn\.tarteel\.ai\/qul\/fonts\/quran_fonts\/v2\/woff2\/p(\d+)\.woff2/);
    if (m) return r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'font/woff2' }, body: pageFont(Number(m[1])) });
    return r.abort();
  });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await finishOnboarding(page);
  await goto(page, 'quran');
  return page;
}

// تحت ضغط الجهاز الضبط بيخلص بعد فريم أو اتنين: نقيس لحد ما الأرقام تثبت (حد أقصى 3 ثواني) بدل توقيت ثابت
async function stableStats(page) { let prev = null; for (let i = 0; i < 15; i++) { const s = await lineStats(page); if (prev && s.fit === prev.fit && s.maxGapEm === prev.maxGapEm && s.qpc === prev.qpc) return s; prev = s; await page.waitForTimeout(200); } return prev; }
const lineStats = page => page.evaluate(() => {
  const wrap = document.querySelector('#mushafVerses .mushaf-page-lines');
  const lines = [...document.querySelectorAll('#mushafVerses .mushaf-line-ayah[data-line]')];
  let multiRow = 0, overflow = 0, maxGapEm = 0;
  for (const l of lines) {
    const rects = [...l.querySelectorAll('.mushaf-word, .ayah-number-badge')].map(w => w.getBoundingClientRect()).filter(r => r.width);
    // صف واحد = كل الكلمات متقاطعة رأسيًا مع أول كلمة
    const r0 = rects[0];
    if (rects.some(r => r.bottom < r0.top + 2 || r.top > r0.bottom - 2)) multiRow++;
    if (l.scrollWidth > l.clientWidth + 1) overflow++;
    const fs = parseFloat(getComputedStyle(l).fontSize);
    const sorted = rects.slice().sort((a, b) => b.right - a.right);
    for (let i = 1; i < sorted.length; i++) maxGapEm = Math.max(maxGapEm, (sorted[i - 1].left - sorted[i].right) / fs);
  }
  return {
    qpc: !!wrap?.classList.contains('is-qpc-v2'), fitted: !!wrap?.classList.contains('is-fitted'),
    fit: Number(wrap?.dataset.fitSize || 0), lines: lines.length, multiRow, overflow, maxGapEm: +maxGapEm.toFixed(2),
    page: window.RAFIQ_MUSHAF.currentPage().page
  };
});

async function openPage(page, n, { qpc }) {
  await page.evaluate(p => window.RAFIQ_MUSHAF.goToPage(p), n);
  if (qpc) await page.waitForFunction(p => document.querySelector('#mushafVerses .mushaf-page-lines.is-qpc-v2.is-fitted') && window.RAFIQ_MUSHAF.currentPage().page === p, n, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(500);
  return stableStats(page);
}

export async function run({ browser, url, check }) {
  // ── 1. سطور المصحف المدني على الموبايل ──
  for (const [w, h] of [[390, 844], [360, 800]]) {
    const page = await qpcPage(browser, url, { width: w, height: h });
    for (const n of [3, 106, 300]) {
      const s = await openPage(page, n, { qpc: true });
      check(`${w}px page ${n} (QPC page font): every Madani line stays ONE line, nothing overflows`, s.qpc && s.fitted && s.page === n && s.lines >= 13 && s.multiRow === 0 && s.overflow === 0, JSON.stringify(s));
      // مع خطوط QUL الحقيقية (QPC_FONT_DIR) الخط لازم يصغر عن 25px؛ مع الخط البديل الحروف الخاصة مش موجودة فالعرض مختلف
      check(`${w}px page ${n}: word gaps stay small (< 1.2em; was up to 1.65em)${REAL_FONTS ? ' and the fitted font is below the 25px default' : ''}`, s.fit > 10 && s.maxGapEm < 1.2 && (!REAL_FONTS || s.fit < 25), JSON.stringify(s));
    }
    // تغيير العرض (لف الموبايل) → الحساب يتعاد (بيتختبر هنا بالخطوط الحقيقية، وتحت دايمًا بالنص الاحتياطي)
    if (REAL_FONTS) {
    const before = (await stableStats(page)).fit;
    await page.setViewportSize({ width: w + 300, height: h });
    await page.waitForTimeout(600);
    const wide = await stableStats(page);
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(600);
    const back = await stableStats(page);
    check(`${w}px: wider screen → bigger fitted font, back → same size again, still one row per line`, wide.fit > before && Math.abs(back.fit - before) < 0.6 && wide.multiRow === 0 && back.multiRow === 0, JSON.stringify({ before, wide, back }));
    }
    // حجم خط أصغر من العرض: الصفحة تضيق بدل ما المسافات تتفرد
    await page.evaluate(() => { const sl = document.getElementById('fontSizeSlider'); sl.value = '16'; sl.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForTimeout(500);
    const small = await page.evaluate(() => { const wrap = document.querySelector('#mushafVerses .mushaf-page-lines'); return { fit: Number(wrap.dataset.fitSize), maxW: wrap.style.maxWidth, box: wrap.parentElement.clientWidth }; });
    const smallStats = await stableStats(page);
    check(`${w}px: user font 16px → lines keep 16px or less and gaps stay small`, small.fit <= 16 && smallStats.multiRow === 0 && smallStats.maxGapEm < 1.2, JSON.stringify({ small, smallStats }));
    await page.evaluate(() => { const sl = document.getElementById('fontSizeSlider'); sl.value = '25'; sl.dispatchEvent(new Event('input', { bubbles: true })); });
    check(`${w}px: no JS errors`, page.jsErrors.length === 0, page.jsErrors.join(' | '));
    await page.context().close();
  }

  // ── 1ب. النص الاحتياطي (من غير خط المصحف — أول مرة من غير نت) ──
  {
    const page = await freshPage(browser, url, { width: 390, height: 844 });
    await finishOnboarding(page);
    await goto(page, 'quran');
    for (const n of [3, 106]) {
      const s = await openPage(page, n, { qpc: false });
      check(`Unicode fallback page ${n} at 390px: one row per Madani line, no overflow, font below 25px, gaps < 1.3em (was up to 1.8em)`, !s.qpc && s.fitted && s.fit < 25 && s.multiRow === 0 && s.overflow === 0 && s.maxGapEm < 1.3, JSON.stringify(s));
    }
    {
      const before = (await stableStats(page)).fit;
      await page.setViewportSize({ width: 700, height: 844 });
      await page.waitForTimeout(700);
      const wide = await stableStats(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(700);
      const back = await stableStats(page);
      check('Fallback: wider screen → bigger fitted font, back → same size again, one row per line', wide.fit > before && Math.abs(back.fit - before) < 0.6 && wide.multiRow === 0 && back.multiRow === 0, JSON.stringify({ before, wide, back }));
    }

    // ── 2. وضع التركيز ──
    await page.evaluate(() => { document.querySelector('.mushaf-more-menu').open = true; });
    await page.click('#mushafFocusBtn');
    await page.waitForTimeout(300);
    const on = await page.evaluate(() => {
      const b = document.getElementById('mihrabFocusExit');
      const r = b?.getBoundingClientRect();
      const hit = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { focus: document.body.classList.contains('mihrab-focus'), visible: !!b && !b.hidden && getComputedStyle(b).display !== 'none' && r.width > 40 && r.top >= 0 && r.bottom <= innerHeight, clash: [...document.querySelectorAll('button,a,summary')].filter(x => x !== b && !b.contains(x) && x.offsetParent && getComputedStyle(x).visibility !== 'hidden').some(x => { const q = x.getBoundingClientRect(); return q.width && q.height && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top; }), onTop: !!hit && (hit === b || b.contains(hit)), text: b?.textContent, menuOpen: !!document.querySelector('.mushaf-more-menu[open]') };
    });
    check('Focus mode on: «خروج من التركيز» button is always visible on screen, not covered and not overlapping any other button', on.focus && on.visible && on.onTop && !on.clash && /خروج من التركيز/.test(on.text || ''), JSON.stringify(on));
    check('Opening focus closes the «المزيد» menu', on.menuOpen === false, JSON.stringify(on));
    await page.click('#mihrabFocusExit');
    await page.waitForTimeout(300);
    const off = await page.evaluate(() => ({ focus: document.body.classList.contains('mihrab-focus'), btnHidden: document.getElementById('mihrabFocusExit').hidden, nav: getComputedStyle(document.querySelector('.bottom-nav') || document.body).display }));
    check('Tapping «خروج من التركيز» exits focus mode and brings the bottom bar back', !off.focus && off.btnHidden && off.nav !== 'none', JSON.stringify(off));
    // زرار الرجوع
    await page.evaluate(() => { document.querySelector('.mushaf-more-menu').open = true; });
    await page.click('#mushafFocusBtn');
    await page.waitForTimeout(300);
    await page.goBack().catch(() => {});
    await page.waitForTimeout(500);
    const afterBack = await page.evaluate(() => ({ focus: document.body.classList.contains('mihrab-focus'), view: document.body.dataset.view, url: location.href }));
    check('Phone/browser back exits focus mode and stays on the Mushaf page', !afterBack.focus && afterBack.view === 'quran' && /index\.html/.test(afterBack.url), JSON.stringify(afterBack));

    // ── 3. «🎙 سمّع بصوتك» من المصحف ──
    await page.evaluate(() => window.RAFIQ_MUSHAF.goToPage(3));
    await page.waitForTimeout(500);
    const vis = await page.evaluate(() => {
      const v = document.getElementById('view-quran');
      return [...v.querySelectorAll('button,select,input:not([type=hidden]),summary')].filter(e => {
        const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !e.closest('[hidden],[aria-hidden="true"],.mushaf-index') && !(e.closest('details:not([open])') && e.tagName !== 'SUMMARY') && e.id !== 'mushafRetryFontBtn' && !e.closest('.rk-page-groups-row'); // سطر المتشابهات تحت الصفحة مش زرار في الشريط
      }).map(e => e.id || e.tagName);
    });
    check('Mushaf still shows only 7 visible controls (no new toolbar button)', vis.length === 7, vis.join(','));
    await page.evaluate(() => { document.querySelector('.mushaf-more-menu').open = true; });
    await page.click('#mushafMaskBtn');
    await page.waitForTimeout(300);
    const hint = await page.evaluate(() => { const b = document.getElementById('mushafVoiceReciteBtn'); return { hintShown: !document.getElementById('mushafMaskHint').hidden, btn: !!b && b.offsetParent !== null, text: b?.textContent }; });
    check('«تسميع» (hide text) on → hint shows a «🎙 سمّع بصوتك» button', hint.hintShown && hint.btn && /سمّع بصوتك/.test(hint.text || ''), JSON.stringify(hint));
    await page.click('#mushafVoiceReciteBtn');
    await page.waitForTimeout(500);
    const modal = await page.evaluate(() => {
      const m = document.querySelector('.mem-free-recite');
      const keys = m?.querySelector('.tasmee-panel')?.dataset.keys || '';
      return { open: !!m, panel: !!m?.querySelector('.tasmee-panel [data-tasmee-start]'), first: keys.split(',')[0], last: keys.split(',').at(-1), n: keys ? keys.split(',').length : 0, textHidden: m?.querySelector('#reciteText')?.hidden, noCommit: !m?.querySelector('#newReciteCommitBtn'), meta: window.RAFIQ_QURAN_INDEX.pageMeta(3) };
    });
    check('It opens the voice tasmee\' screen («سمّع وسجّل») for exactly page 3 (2:6 → 2:16), text hidden, no «حفظتها» commit button', modal.open && modal.panel && modal.first === '2:6' && modal.last === '2:16' && modal.textHidden === true && modal.noCommit, JSON.stringify(modal));
    const dataBefore = await page.evaluate(() => JSON.stringify(window.RAFIQ_MEM.getData().items || []));
    await page.click('.mem-free-recite [data-free-close]');
    await page.waitForTimeout(200);
    const dataAfter = await page.evaluate(() => JSON.stringify(window.RAFIQ_MEM.getData().items || []));
    check('Closing it changes nothing in hifz/review data', !(await page.$('.mem-free-recite')) && dataBefore === dataAfter);
    // من قايمة الآية: من الآية دي لآخر الصفحة
    await page.evaluate(() => { document.querySelector('.mushaf-more-menu').open = true; });
    await page.click('#mushafMaskBtn'); // اقفل الإخفاء
    await page.waitForTimeout(200);
    await page.evaluate(() => document.querySelector('#mushafVerses .mushaf-ayah[data-surah="2"][data-ayah="10"] .mushaf-ayah-text').click());
    await page.waitForTimeout(400);
    const barBtn = await page.$('[data-voice-recite="10"]');
    check('Ayah tap menu has «🎙 سمّع بصوتك»', !!barBtn);
    if (barBtn) {
      await barBtn.click();
      await page.waitForTimeout(400);
      const k = await page.evaluate(() => (document.querySelector('.mem-free-recite .tasmee-panel')?.dataset.keys || '').split(','));
      check('From the ayah menu it covers that ayah to the end of the page (2:10 → 2:16)', k[0] === '2:10' && k.at(-1) === '2:16', k.join(','));
      await page.evaluate(() => document.querySelector('.mem-free-recite .mem-modal-close')?.click());
    }
    check('No JS errors (fallback / focus / voice)', page.jsErrors.length === 0, page.jsErrors.join(' | '));
    await page.context().close();
  }
}
