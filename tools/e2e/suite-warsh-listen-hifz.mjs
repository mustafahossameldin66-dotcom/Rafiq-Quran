import fs from 'node:fs';
import path from 'node:path';
import { ROOT, freshPage, finishOnboarding, goto } from './lib.mjs';
export const name = '«اسمع الفرق» (عبد الباسط حفص كلمة بكلمة من توقيتات QUL + ورش بالآية بترقيم ورش، أونلاين بس، رسالة هادية أوفلاين) + الحفظ حفص بس (الحصري افتراضي، ومايغيّرش قارئ اختاره المستخدم)';

// Mock audio: records src/currentTime/play calls, never touches the network.
const MOCK = () => {
  window.__aud = [];
  window.Audio = class {
    constructor() { this.readyState = 4; this.currentTime = 0; this._l = {}; window.__aud.push(this); this.plays = 0; }
    addEventListener(t, f) { (this._l[t] = this._l[t] || []).push(f); }
    play() { this.plays++; this.playedAt = this.currentTime; return Promise.resolve(); }
    pause() { this.paused = true; }
  };
};

export async function run({ browser, url, check }) {
  const am = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/warsh-audio/meta.json'), 'utf8'));
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  check('Hafs word timings: 30 small per-juz files (<120 KB each) + meta naming QUL 115 as the source; Warsh wordLevel=false with the reason', Object.keys(am.files.hafs).length === 30 && Object.values(am.files.hafs).every(f => f.bytes < 120000 && fs.existsSync(path.join(ROOT, 'data/warsh-audio', f.file))) && /115/.test(am.hafs.url) && am.warsh.wordLevel === false && !!am.warsh.why, JSON.stringify(am.stats));
  check('Hafs timings only where trustworthy: broken <150 ms and ayah-start (0 ms) segments dropped, the rest fall back to the whole ayah', am.stats.timed > 5000 && am.stats.timed + am.stats.skippedShort + am.stats.skippedAyahStart + am.stats.noSeg === am.stats.diffWords, JSON.stringify(am.stats));
  check('Audio is NOT precached by sw.js (streams online only)', !/everyayah\.com\/data\/warsh/.test(sw) && !/warsh-audio\/hafs-juz/.test(sw));

  const page = await freshPage(browser, url);
  await finishOnboarding(page);
  await goto(page, 'quran');
  await page.waitForTimeout(400);
  await page.evaluate(MOCK);
  const go = async p => { await page.evaluate(p => window.RAFIQ_MUSHAF.goToPage(p), p); await page.waitForFunction(p => window.RAFIQ_MUSHAF.currentPage().page === p && document.querySelector('#mushafVerses .mushaf-word'), p, { timeout: 8000 }); await page.waitForTimeout(250); };
  await go(3);
  await page.evaluate(() => document.getElementById('mushafWarshBtn').click());
  await page.waitForFunction(() => window.RAFIQ_WARSH.pageStats(), null, { timeout: 8000 });
  await page.waitForTimeout(300);
  const visibleBefore = await page.evaluate(() => [...document.querySelectorAll('.mushaf-toolbar > .action, .mushaf-toolbar > details > summary')].filter(e => e.offsetParent).length);

  // tap a farsh word → popover has «اسمع الفرق»
  const loc = await page.evaluate(() => document.querySelector('#mushafVerses .mushaf-word.warsh-farsh')?.dataset.loc);
  await page.evaluate(l => document.querySelector(`#mushafVerses .mushaf-word[data-loc="${l}"]`).click(), loc);
  await page.waitForSelector('#warshPopover .warsh-listen', { timeout: 4000 });
  await page.waitForTimeout(400);
  const pop = await page.evaluate(() => {
    const b = document.querySelector('#warshPopover .warsh-listen');
    const vis = e => !!e && !e.hidden && e.offsetParent !== null;
    const hs = b.querySelector('[data-wl-scope="hafs"]'), ws = b.querySelector('[data-wl-scope="warsh"]');
    return { hafs: !!b.querySelector('[data-wl="hafs"]'), warsh: !!b.querySelector('[data-wl="warsh"]'), note: b.querySelector('.warsh-listen-note').textContent, src: b.querySelector('[data-wl-src]').textContent, scopeHidden: hs.hidden, th: b.dataset.th, tw: b.dataset.tw,
      hafsScopeInHafsRow: hs.closest('[data-wl-side]')?.dataset.wlSide === 'hafs', hafsScopeVis: vis(hs), warshScopeVis: vis(ws),
      warshHint: vis(b.querySelector('[data-wl-hint="warsh"]')) ? b.querySelector('[data-wl-hint="warsh"]').textContent : '', hafsHintVis: vis(b.querySelector('[data-wl-hint="hafs"]')) };
  });
  check('«الكلمة بس / الآية كلها» sits only next to ▶ حفص (shown when Hafs has word timing); Warsh has no such toggle', pop.hafsScopeInHafsRow && pop.hafsScopeVis === !!pop.th && pop.hafsHintVis === !pop.th && (pop.tw ? true : !pop.warshScopeVis), JSON.stringify(pop));
  check('Next to ▶ ورش a clear line says Warsh is whole-ayah only (no word timing in the Warsh recording)', pop.tw ? true : /الآية كاملة بس/.test(pop.warshHint) && /مفيش توقيت للكلمات/.test(pop.warshHint), pop.warshHint);
  check('Farsh word popover shows «اسمع الفرق» with ▶ حفص / ▶ ورش and a one-line «في حفص: … / في ورش: …» note from the data', pop.hafs && pop.warsh && /^في حفص: «.+» \/ في ورش: «.*»/.test(pop.note), `${loc} ${pop.note}`);
  check('Source line names Abdul Basit, says Warsh is whole-ayah, and online', /عبد الباسط/.test(pop.src) && /أونلاين/.test(pop.src) && (pop.th ? /ورش بالآية كاملة/.test(pop.src) : /بالآية كاملة/.test(pop.src)), pop.src);

  // ▶ حفص → Abdul Basit Hafs everyayah URL, word range with 150 ms padding
  await page.evaluate(() => document.querySelector('#warshPopover [data-wl="hafs"]').click());
  await page.waitForTimeout(200);
  const h = await page.evaluate(() => { const a = window.__aud.at(-1); const th = document.querySelector('#warshPopover .warsh-listen').dataset.th; return { src: a?.src, t: a?.playedAt, plays: a?.plays, th, hl: document.querySelectorAll('.warsh-listening').length }; });
  const [s, a] = loc.split(':');
  const expSrc = `https://everyayah.com/data/Abdul_Basit_Murattal_192kbps/${s.padStart(3, '0')}${a.padStart(3, '0')}.mp3`;
  const startOk = h.th ? Math.abs(h.t - Math.max(0, (Number(h.th.split(',')[0]) - 150) / 1000)) < 0.001 : h.t === 0;
  check('▶ حفص plays Abdul Basit Murattal (Hafs) for that ayah, starting at the word (−150 ms) when timed', h.src === expSrc && h.plays === 1 && startOk, JSON.stringify(h));
  check('While playing, the differing word is highlighted on the page and in the note', h.hl >= 2, String(h.hl));

  // ▶ ورش → Warsh numbering
  await page.evaluate(() => document.querySelector('#warshPopover [data-wl="warsh"]').click());
  await page.waitForTimeout(200);
  const w = await page.evaluate(l => ({ src: window.__aud.at(-1)?.src, wa: window.RAFIQ_WARSH.wordData(l)?.wa ?? null }), loc);
  check('▶ ورش plays Abdul Basit Warsh using the WARSH ayah number (everyayah folder is Madani-numbered, 6214 files)', /warsh\/warsh_Abdul_Basit_128kbps\/\d{6}\.mp3$/.test(w.src || ''), JSON.stringify(w));

  // Warsh numbering check on a known shifted ayah: Hafs 2:2 «ذلك الكتاب» = Warsh 2:1
  const map = await page.evaluate(() => [window.RAFIQ_WARSH.wordData('2:2:1')?.wa, window.RAFIQ_WARSH.wordData('2:1:1')?.wa, window.RAFIQ_WARSH.wordData('1:7:1')?.wa, window.RAFIQ_WARSH.wordData('1:7:5')?.wa]);
  check('Ayah mapping Hafs→Warsh: 2:1+2:2 → Warsh 2:1; Hafs 1:7 split → Warsh 1:6 / 1:7 (so ▶ ورش plays the right file)', JSON.stringify(map) === '[1,1,6,7]', JSON.stringify(map));

  // «الكلمة بس / الآية كلها»: tapping a mode selects it AND plays Hafs right away; selected looks clearly different
  // find a coloured word on this page whose Hafs word has timing (the toggle only shows then)
  let timed = !!pop.th;
  if (!timed) {
    const cands = await page.evaluate(() => [...document.querySelectorAll('#mushafVerses .mushaf-word.warsh-farsh, #mushafVerses .mushaf-word.warsh-usul-word')].map(e => e.dataset.loc).slice(0, 40));
    for (const l of cands) {
      await page.evaluate(l => document.querySelector(`#mushafVerses .mushaf-word[data-loc="${l}"]`).click(), l);
      await page.waitForTimeout(600);
      if (await page.evaluate(() => !!document.querySelector('#warshPopover .warsh-listen')?.dataset.th)) { timed = true; break; }
    }
  }
  check('Found a word with Hafs word timing to test the «الكلمة بس / الآية كلها» control', timed);
  if (timed) {
    const n1 = await page.evaluate(() => window.__aud.reduce((x, a) => x + a.plays, 0));
    await page.evaluate(() => document.querySelector('#warshPopover [data-wl-scope="hafs"] [data-wl-mode="ayah"]').click());
    await page.waitForTimeout(200);
    const m1 = await page.evaluate(() => { const a = window.__aud.at(-1); return { n: window.__aud.reduce((x, a) => x + a.plays, 0), t: a?.playedAt, src: a?.src, pressed: document.querySelector('#warshPopover [data-wl-mode="ayah"]').getAttribute('aria-pressed') }; });
    check('Tapping «الآية كلها» selects it and immediately plays the whole Hafs ayah from 0', m1.n === n1 + 1 && m1.t === 0 && m1.pressed === 'true' && /Abdul_Basit_Murattal/.test(m1.src || ''), JSON.stringify(m1));
    await page.evaluate(() => document.querySelector('#warshPopover [data-wl-scope="hafs"] [data-wl-mode="word"]').click());
    await page.waitForTimeout(200);
    const m2 = await page.evaluate(() => { const a = window.__aud.at(-1); const th = document.querySelector('#warshPopover .warsh-listen').dataset.th; const on = document.querySelector('#warshPopover [data-wl-mode="word"]'), off = document.querySelector('#warshPopover [data-wl-mode="ayah"]'); const cs = e => getComputedStyle(e); return { n: window.__aud.reduce((x, a) => x + a.plays, 0), t: a?.playedAt, th, onBg: cs(on).backgroundColor, offBg: cs(off).backgroundColor, onOp: cs(on).opacity, offOp: cs(off).opacity }; });
    check('Tapping «الكلمة بس» plays Hafs again starting at the word (not a silent toggle)', m2.n === m1.n + 1 && Math.abs(m2.t - Math.max(0, (Number(m2.th.split(',')[0]) - 150) / 1000)) < 0.001, JSON.stringify(m2));
    check('Selected mode is visibly different (filled background + full opacity vs muted)', m2.onBg !== m2.offBg && Number(m2.onOp) > Number(m2.offOp), JSON.stringify(m2));
  }

  // offline → calm message, no audio
  await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }); });
  const n0 = await page.evaluate(() => window.__aud.length && window.__aud.at(-1).plays);
  await page.evaluate(() => document.querySelector('#warshPopover [data-wl="hafs"]').click());
  await page.waitForTimeout(150);
  const off = await page.evaluate(() => ({ msg: document.querySelector('#warshPopover [data-wl-msg]').textContent, plays: window.__aud.at(-1).plays }));
  check('Offline: calm «الصوت محتاج نت» message and nothing plays', /محتاج نت/.test(off.msg) && off.plays === n0, JSON.stringify(off));
  await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }); });

  // audio error → calm message
  await page.evaluate(() => document.querySelector('#warshPopover [data-wl="warsh"]').click());
  await page.evaluate(() => window.__aud.at(-1).onerror?.());
  const err = await page.evaluate(() => document.querySelector('#warshPopover [data-wl-msg]').textContent);
  check('Missing recording (audio error) shows «التسجيل ده مش متاح دلوقتي» instead of breaking', /مش متاح/.test(err), err);

  // Basmala of Al-Fatiha (wa=0) → no Warsh recording message
  await page.evaluate(() => window.RAFIQ_WARSH.closePopover?.() || document.getElementById('warshPopover')?.remove());
  await go(1);
  await page.waitForTimeout(300);
  const bas = await page.evaluate(() => { const el = document.querySelector('#mushafVerses .mushaf-word[data-loc="1:1:1"]'); if (!el) return 'no-el'; el.click(); return 'ok'; });
  await page.waitForTimeout(400);
  const basR = await page.evaluate(() => { const b = document.querySelector('#warshPopover [data-wl="warsh"]'); if (!b) return { none: true }; b.click(); return { msg: document.querySelector('#warshPopover [data-wl-msg]').textContent }; });
  check('Al-Fatiha basmala (not an ayah in Warsh count): ▶ ورش says there is no recording, no crash', bas === 'ok' && (basR.none || /مفيش تسجيل/.test(basR.msg)), JSON.stringify(basR));
  await page.evaluate(() => document.getElementById('warshPopover')?.remove());

  // Ayah tap menu → «🎧 اسمع الفرق» only when the ayah has a difference
  await go(2);
  const bar = await page.evaluate(async () => {
    const row = document.querySelector('#mushafVerses .mushaf-ayah[data-ayah], #mushafVerses [data-ayah]');
    const ayahs = [...new Set([...document.querySelectorAll('#mushafVerses .mushaf-word[data-loc]')].map(e => e.dataset.loc.split(':').slice(0, 2).join(':')))];
    const withDiff = ayahs.find(k => { const [s, a] = k.split(':').map(Number); return window.RAFIQ_WARSH.ayahHasDiff(s, a); });
    return { withDiff, row: !!row };
  });
  check('ayahHasDiff finds a differing ayah on page 2', !!bar.withDiff, JSON.stringify(bar));
  const visibleAfter = await page.evaluate(() => [...document.querySelectorAll('.mushaf-toolbar > .action, .mushaf-toolbar > details > summary')].filter(e => e.offsetParent).length);
  check('Visible mushaf controls unchanged (no new toolbar button)', visibleAfter === visibleBefore, `${visibleBefore}→${visibleAfter}`);
  // Feature off → ayahHasDiff false (no menu button)
  await page.evaluate(() => document.getElementById('mushafWarshBtn').click());
  await page.waitForTimeout(200);
  const offHas = await page.evaluate(k => { const [s, a] = k.split(':').map(Number); return window.RAFIQ_WARSH.ayahHasDiff(s, a); }, bar.withDiff);
  check('With «فروق ورش» off, the ayah menu does not offer «اسمع الفرق»', offHas === false);
  await page.close();

  // ── Hifz = Hafs only, Husary default ──
  const p2 = await freshPage(browser, url);
  await finishOnboarding(p2);
  const d = await p2.evaluate(() => ({ r: window.RAFIQ_MEM.hifzReciter().folder, note: window.RAFIQ_MEM.HIFZ_NOTE }));
  check('Fresh user: memorization reciter = Al-Husary murattal (Husary_128kbps)', d.r === 'Husary_128kbps', d.r);
  check('Hafs-only note text exists', /حفص بس/.test(d.note) && /ورش/.test(d.note));
  const chosen = await p2.evaluate(() => { const st = window.RAFIQ_API.state; st.prefs = st.prefs || {}; st.prefs.reciter = 'Minshawy_Murattal_128kbps'; return window.RAFIQ_MEM.hifzReciter().folder; });
  check('A reciter the user explicitly picked (Minshawy) is kept for memorization', chosen === 'Minshawy_Murattal_128kbps', chosen);
  const warshPick = await p2.evaluate(() => { const st = window.RAFIQ_API.state; window.RAFIQ_RECITERS.push({ name: 'تجربة', folder: 'mp3quran-x-warsh', source: 'mp3quran', readName: 'رواية ورش عن نافع', mode: 'surah' }); st.prefs.reciter = 'mp3quran-x-warsh'; return window.RAFIQ_MEM.hifzReciter().folder; });
  check('A non-Hafs (Warsh) reciter is never used for memorization → falls back to Al-Husary', warshPick === 'Husary_128kbps', warshPick);
  const lqNote = await p2.evaluate(async () => { window.RAFIQ_MEM.openListeningQueueModal(); await new Promise(r => setTimeout(r, 300)); const n = document.querySelector('.mem-listen-queue-modal .mem-hifz-note'); return n ? n.textContent : ''; });
  check('The one-line Hafs-only note shows in the listening list (memorization flow)', /حفص بس/.test(lqNote), lqNote);
  await p2.close();
}
