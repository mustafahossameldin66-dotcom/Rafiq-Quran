import fs from 'node:fs';
import path from 'node:path';
import { ROOT, freshPage, finishOnboarding, goto } from './lib.mjs';
export const name = 'stage 10: «وضع القراءة المريحة» (toggle keeps Mushaf place, identical text on 5 random pages, no letter-spacing, word tap audio, timed pointer, repeat, settings + backup, offline cache)';

// Quran.com is mocked: /verses/by_page (word audio_url), /recitations/<id>/by_chapter (segments) and the audio files
// (a short silent WAV) are fulfilled locally, so the runner stays offline and deterministic.
function silentWav(seconds = 1) {
  const rate = 8000, n = Math.round(rate * seconds), buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  return buf;
}
const CORS = { 'Access-Control-Allow-Origin': '*' };

export async function run({ browser, url, check }) {
  const quran = JSON.parse(fs.readFileSync(path.join(ROOT, 'quran-uthmani.json'), 'utf8'));
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  check('sw.js precaches js/comfort-reader.js', sw.includes("'./js/comfort-reader.js'"));
  const css = fs.readdirSync(path.join(ROOT, 'css')).map(f => fs.readFileSync(path.join(ROOT, 'css', f), 'utf8')).join('\n');
  const crRules = [...css.matchAll(/([^{}]*\.cr-[^{}]*)\{([^}]*)\}/g)];
  check('No CSS rule for the comfort reader sets a non-zero letter-spacing', crRules.length > 10 && !crRules.some(m => /letter-spacing\s*:\s*(?!0\b|normal)/.test(m[2])), String(crRules.length));

  const page = await freshPage(browser, url, { acceptDownloads: true });
  await finishOnboarding(page);
  const ext = [];
  page.on('request', r => { const u = r.url(); if (/api\.quran\.com|qurancdn|verses\.quran\.com/.test(u)) ext.push(u); });
  const wavShort = silentWav(0.7), wavLong = silentWav(3);
  // Word audio file numbers deliberately differ from the word position after word 7 (like the real QUL numbering).
  await page.route('**/api.quran.com/api/v4/verses/by_page/**', async r => {
    const pg = Number(new URL(r.request().url()).pathname.split('/').pop());
    const verses = await page.evaluate(p => {
      const m = window.RAFIQ_QURAN_INDEX.pageMeta(p), out = [];
      let s = m.start.s, a = m.start.a;
      for (let g = 0; g < 400; g++) {
        const w = window.RAFIQ_MUSHAF.ayahWords(s, a);
        out.push({ verse_key: `${s}:${a}`, words: [...w.map((_, i) => ({ position: i + 1, char_type_name: 'word', audio_url: `wbw/${String(s).padStart(3, '0')}_${String(a).padStart(3, '0')}_${String(i + 1 + (i >= 7 ? 1 : 0)).padStart(3, '0')}.mp3` })), { position: w.length + 1, char_type_name: 'end', audio_url: null }] });
        if (s === m.end.s && a === m.end.a) break;
        const su = window.RAFIQ_API.quran.find(x => x.s === s);
        if (a < su.count) a++; else { s++; a = 1; }
      }
      return out;
    }, pg);
    await r.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify({ verses, pagination: { next_page: null } }) });
  });
  await page.route('**/api.quran.com/api/v4/recitations/7/by_chapter/**', async r => {
    const s = Number(new URL(r.request().url()).pathname.split('/').pop());
    const su = quran[s - 1];
    const files = su.verses.map(v => ({ verse_key: `${s}:${v.a}`, url: `Alafasy/mp3/${String(s).padStart(3, '0')}${String(v.a).padStart(3, '0')}.mp3`, segments: [[0, 1, 0, 300], [1, 2, 300, 600], [2, 3, 600, 900], [3, 4, 900, 1200], [4, 5, 1200, 1500], [5, 6, 1500, 1800]] }));
    await r.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify({ audio_files: files, pagination: { next_page: null } }) });
  });
  await page.route('**/api.quran.com/api/v4/recitations/6/by_chapter/**', r => r.abort());
  await page.route('**/verses.quran.com/**', r => r.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'audio/wav' }, body: page.__longAudio ? wavLong : wavShort }));
  await page.route('**/audio.qurancdn.com/wbw/**', r => r.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'audio/wav' }, body: wavShort }));

  await goto(page, 'quran');
  await page.waitForTimeout(500);

  // ── entry button + toggle keeps the Mushaf place ──
  check('Madani mushaf page actions have the «القراءة المريحة» button', Boolean(await page.$('#view-quran #mushafComfortBtn')));
  await page.evaluate(([s, v]) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, ['#mushafPageInput', '106']);
  await page.evaluate(s => document.querySelector(s).click(), '#mushafPageGoBtn');
  await page.waitForTimeout(500);
  // الكلمات اللي عليها علامة ضابط بتفتح الضابط — بندوس على كلمة من غير علامة عشان نختار الآية
  await page.evaluate(() => { const w = [...document.querySelectorAll('#mushafVerses .mushaf-ayah[data-surah="5"][data-ayah="1"] .mushaf-word')].find(x => !x.classList.contains('rk-mut')); (w || document.querySelector('#mushafVerses .mushaf-ayah[data-surah="5"][data-ayah="1"] .mushaf-ayah-text')).click(); });
  await page.waitForTimeout(200);
  await page.evaluate(s => document.querySelector(s).click(), '#mushafComfortBtn');
  await page.waitForTimeout(300);
  const o1 = await page.evaluate(() => {
    const r = document.getElementById('comfortReader'), b = r.getBoundingClientRect();
    const top = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    return { open: !r.hidden, cur: window.RAFIQ_COMFORT.current(), covers: b.width >= innerWidth - 1 && b.height >= innerHeight - 1 && r.contains(top), where: document.getElementById('crWhere').textContent, info: document.getElementById('crPageInfo').textContent };
  });
  check('Opens full-screen at the ayah selected in the Mushaf (5:1), shows surah/ayah + Madani page', o1.open && o1.cur?.s === 5 && o1.cur?.a === 1 && o1.covers && /المائدة/.test(o1.where) && /صفحة 106/.test(o1.info), JSON.stringify(o1));
  await page.click('#crClose');
  await page.waitForTimeout(300);
  const m1 = await page.evaluate(() => ({ title: document.getElementById('mushafSurahTitle').textContent.trim(), sel: [...document.querySelectorAll('#mushafVerses .mushaf-ayah.selected')].map(e => `${e.dataset.surah}:${e.dataset.ayah}`)[0], open: window.RAFIQ_COMFORT.isOpen() }));
  check('Closing (✕) leaves the Mushaf exactly where it was (page 106, 5:1 selected)', !m1.open && m1.title === 'صفحة 106' && m1.sel === '5:1', JSON.stringify(m1));
  await page.evaluate(s => document.querySelector(s).click(), '#mushafComfortBtn');
  await page.waitForTimeout(250);
  for (let i = 0; i < 2; i++) { await page.click('#crNext'); await page.waitForTimeout(120); }
  const moved = await page.evaluate(() => window.RAFIQ_COMFORT.current());
  await page.click('#crBackMushaf');
  await page.waitForTimeout(700);
  const m2 = await page.evaluate(() => ({ view: document.body.dataset.view, title: document.getElementById('mushafSurahTitle').textContent.trim(), sel: [...document.querySelectorAll('#mushafVerses .mushaf-ayah.selected')].map(e => `${e.dataset.surah}:${e.dataset.ayah}`)[0], page: window.RAFIQ_MUSHAF.currentPage().page, expected: window.RAFIQ_QURAN_INDEX.pageForAyah(5, 3) }));
  check('«↩ المصحف المدني» returns to the Madani page of the ayah being read (5:3) with it selected', moved?.a === 3 && m2.view === 'quran' && m2.page === m2.expected && m2.sel === '5:3', JSON.stringify({ moved, m2 }));

  // ── text identical to the Madani mushaf on 5 random pages ──
  const pages = [];
  let seed = Date.now() % 100000;
  while (pages.length < 5) { seed = (seed * 9301 + 49297) % 233280; const p = 1 + Math.floor(seed / 233280 * 604); if (!pages.includes(p)) pages.push(p); }
  const diffs = [];
  let ayahsChecked = 0, interior = 0;
  for (const p of pages) {
    await page.evaluate(p => { window.RAFIQ_COMFORT.close(); window.RAFIQ_MUSHAF.goToPage(p); }, p);
    await page.waitForTimeout(450);
    const res = await page.evaluate(async () => {
      const byAyah = new Map();
      document.querySelectorAll('#mushafVerses .mushaf-word[data-loc]').forEach(w => {
        const [s, a, pos] = w.dataset.loc.split(':').map(Number);
        const k = `${s}:${a}`; if (!byAyah.has(k)) byAyah.set(k, []);
        byAyah.get(k)[pos - 1] = w.textContent;
      });
      const keys = [...byAyah.keys()];
      const [s0, a0] = keys[0].split(':').map(Number);
      window.RAFIQ_COMFORT.open({ s: s0, a: a0 });
      const out = [];
      for (let i = 0; i < keys.length; i++) {
        const cur = window.RAFIQ_COMFORT.current();
        const els = [...document.querySelectorAll('#crCurrent .cr-word')];
        out.push({ key: `${cur.s}:${cur.a}`, mushaf: (byAyah.get(`${cur.s}:${cur.a}`) || []).join(' '), mode: els.map(e => e.textContent).join(' '), children: els.reduce((n, e) => n + e.children.length, 0) });
        document.getElementById('crNext').click();
        await new Promise(r => setTimeout(r, 15));
      }
      return { keys, out };
    });
    for (const r of res.out) {
      ayahsChecked++;
      const [s, a] = r.key.split(':').map(Number);
      const raw = quran[s - 1].verses[a - 1].text.replace(/\s+/g, '');
      if (r.mushaf !== r.mode || r.mode.replace(/\s+/g, '') !== raw || r.children) diffs.push({ p, ...r });
      else interior++;
    }
    if (res.out.map(o => o.key).join() !== res.keys.join()) diffs.push({ p, order: res.out.map(o => o.key), keys: res.keys });
  }
  check(`Text in the mode = Madani mushaf words, letter for letter incl. diacritics (pages ${pages.join(', ')}; ${ayahsChecked} ayahs) and = quran-uthmani.json`, ayahsChecked > 10 && diffs.length === 0, JSON.stringify(diffs.slice(0, 2)));
  check('Words are plain text spans (no per-letter colouring/markup inside a word)', diffs.every(d => !d.children));

  // ── no letter-spacing, wider word/line spacing, big nav, dimmed neighbours ──
  await page.evaluate(() => { window.RAFIQ_COMFORT.close(); window.RAFIQ_COMFORT.open({ s: 2, a: 255 }); });
  await page.waitForTimeout(250);
  const ls = [];
  for (const bg of ['cream', 'sand', 'green', 'dim']) {
    for (const gap of ['0', '2']) {
      await page.click('#crSettingsBtn').catch(() => {});
      await page.evaluate(([bg, gap]) => { document.getElementById('crSettings').hidden = false; document.querySelector(`[data-cr-bg="${bg}"]`).click(); document.querySelector(`[data-cr-wordgap="${gap}"]`).click(); document.querySelector(`[data-cr-linegap="${gap}"]`).click(); }, [bg, gap]);
      ls.push(await page.evaluate(() => {
        const all = [...document.querySelectorAll('#comfortReader .cr-ayah, #comfortReader .cr-word')];
        const bad = all.map(e => getComputedStyle(e).letterSpacing).filter(v => v !== 'normal' && v !== '0px');
        const cs = getComputedStyle(document.getElementById('crCurrent'));
        return { bg: document.getElementById('comfortReader').dataset.bg, bad, n: all.length, ws: parseFloat(cs.wordSpacing) || 0, lh: parseFloat(cs.lineHeight) / parseFloat(cs.fontSize) };
      }));
    }
  }
  check('Computed letter-spacing is normal/0 on every Quran text element, for all 4 backgrounds and all spacing levels', ls.every(x => x.n > 20 && x.bad.length === 0), JSON.stringify(ls.filter(x => x.bad.length)).slice(0, 300));
  check('Word and line spacing really widen (level 3 > level 1)', ls[1].ws > ls[0].ws && ls[1].lh > ls[0].lh, JSON.stringify(ls.slice(0, 2)));
  const look = await page.evaluate(() => {
    const r = document.getElementById('comfortReader');
    const c = getComputedStyle(r), cur = getComputedStyle(document.getElementById('crCurrent')), prev = getComputedStyle(document.getElementById('crNextAyah'));
    const lum = col => { const m = col.match(/\d+(\.\d+)?/g).map(Number); return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255; };
    return { bg: c.backgroundColor, text: c.color, bgL: lum(c.backgroundColor), txtL: lum(c.color), curFs: parseFloat(cur.fontSize), nbFs: parseFloat(prev.fontSize), nbColor: prev.color, navH: document.getElementById('crNext').getBoundingClientRect().height, font: cur.fontFamily };
  });
  check('Calm palette even in the dark choice: background is not pure black and text is not pure white', look.bgL > 0.05 && look.txtL < 0.97, JSON.stringify(look));
  check('Neighbouring ayahs are dimmed and smaller; next/prev buttons are big (≥ 56px)', look.nbFs < look.curFs && /rgba/.test(look.nbColor) && look.navH >= 56, JSON.stringify(look));

  // ── settings persist (and are in the backup) ──
  await page.evaluate(() => {
    document.getElementById('crSettings').hidden = false;
    const fs = document.getElementById('crFontSize'); fs.value = '44'; fs.dispatchEvent(new Event('input'));
    document.querySelector('[data-cr-font="amiri"]').click();
    document.querySelector('[data-cr-bg="green"]').click();
    document.querySelector('[data-cr-wordgap="2"]').click();
    const rp = document.getElementById('crRepeat'); rp.value = '3'; rp.dispatchEvent(new Event('change'));
  });
  const fontsOffered = await page.$$eval('[data-cr-font]', b => b.length);
  const bgsOffered = await page.$$eval('[data-cr-bg]', b => b.length);
  check('At most 2 fonts (both bundled: UthmanicHafs, AmiriQuran) and 3–4 calm backgrounds', fontsOffered === 2 && bgsOffered >= 3 && bgsOffered <= 4);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await goto(page, 'quran');
  await page.waitForTimeout(300);
  await page.evaluate(s => document.querySelector(s).click(), '#mushafComfortBtn');
  await page.waitForTimeout(300);
  const st = await page.evaluate(() => { const r = document.getElementById('comfortReader'); return { bg: r.dataset.bg, fs: getComputedStyle(document.getElementById('crCurrent')).fontSize, ff: getComputedStyle(document.getElementById('crCurrent')).fontFamily, rep: document.getElementById('crRepeat').value, s: window.RAFIQ_COMFORT.settings() }; });
  check('Settings come back after reload (font size 44, Amiri Quran, green, wide words, repeat 3)', st.bg === 'green' && st.fs === '44px' && /AmiriQuran/.test(st.ff.split(',')[0]) && st.rep === '3' && st.s.wordGap === 2, JSON.stringify(st));
  await page.click('#crClose');
  await goto(page, 'settings');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.querySelector('#exportData').click())]);
  const backup = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  const inBk = backup.localStorage?.['rafiq-comfort-reader-v1'];
  check('Backup export includes the comfort-reading settings (rafiq-comfort-reader-v1)', inBk && (inBk.fontSize === 44 || JSON.parse(typeof inBk === 'string' ? inBk : '{}').fontSize === 44), JSON.stringify(inBk).slice(0, 120));

  // ── tap a word → that word's audio; pointer on it ──
  await goto(page, 'quran');
  await page.evaluate(() => window.RAFIQ_COMFORT.open({ s: 2, a: 255 }));
  await page.waitForTimeout(250);
  ext.length = 0;
  await page.click('#crCurrent .cr-word[data-pos="8"]');
  await page.waitForTimeout(1200);
  const wReq = ext.filter(u => /audio\.qurancdn\.com\/wbw\//.test(u));
  const ptr8 = await page.evaluate(() => ({ p: window.RAFIQ_COMFORT.pointer(), marked: [...document.querySelectorAll('#crCurrent .cr-word.is-pointer')].map(e => e.dataset.pos) }));
  check('Tapping word 8 of 2:255 requests that word\'s audio (file from Quran.com word data, not guessed): wbw/002_255_009.mp3', wReq.length >= 1 && wReq.every(u => u.endsWith('/wbw/002_255_009.mp3')) && ext.some(u => /verses\/by_page\/42\b/.test(u)), JSON.stringify(ext));
  check('…and the pointer highlights exactly that word', ptr8.p.from === 8 && ptr8.marked.join() === '8', JSON.stringify(ptr8));
  check('Single tap does NOT start the whole ayah', !ext.some(u => /verses\.quran\.com/.test(u)));

  // ── timing fixture: pure function + paint ──
  const tf = await page.evaluate(() => {
    const C = window.RAFIQ_COMFORT;
    const alafasy11 = [[0, 1, 60, 610], [1, 2, 620, 1310], [2, 3, 1320, 2450], [3, 4, 2460, 5970]];
    const grouped = [[0, 3, 4980, 8580], [3, 4, 8590, 10200]];
    const strings = [['0', '1', '50', '980'], ['1', '2', '990', '1770']];
    const at = (s, ms) => { const r = C.wordsAtTime(s, ms); return r ? `${r.from}-${r.to}` : '—'; };
    C.applyTimeMs(1700, [[0, 1, 0, 1000], [1, 2, 1000, 2000], [2, 3, 2000, 3000]]);
    const painted = [...document.querySelectorAll('#crCurrent .cr-word.is-pointer')].map(e => e.dataset.pos).join();
    return { a: [0, 100, 615, 700, 1400, 3000, 7000].map(ms => at(alafasy11, ms)), g: [5000, 9000].map(ms => at(grouped, ms)), s: [500, 1000].map(ms => at(strings, ms)), painted };
  });
  check('Timing fixture (Quran.com 1:1 Alafasy segments): pointer = — ,1,1(pause keeps last),2,3,4,4', tf.a.join() === '—,1-1,1-1,2-2,3-3,4-4,4-4', JSON.stringify(tf.a));
  check('Grouped segments highlight the whole word group; string segment values work', tf.g.join() === '1-3,4-4' && tf.s.join() === '1-1,2-2', JSON.stringify(tf));
  check('applyTimeMs paints the right word on the page (1700 ms → word 2)', tf.painted === '2', tf.painted);

  // ── double tap → whole ayah with the pointer following the audio ──
  page.__longAudio = true;
  await page.evaluate(() => { const s = document.getElementById('crRecitation'); s.value = '7'; s.dispatchEvent(new Event('change')); });
  ext.length = 0;
  await page.dblclick('#crCurrent .cr-word[data-pos="3"]');
  let seen = new Set(), t0 = Date.now();
  while (Date.now() - t0 < 6000) { const p = await page.evaluate(() => window.RAFIQ_COMFORT.pointer().from); if (p) seen.add(p); if (seen.size >= 3) break; await page.waitForTimeout(120); }
  const dbl = { ayahReq: ext.filter(u => /verses\.quran\.com/.test(u)), segReq: ext.filter(u => /recitations\/7\/by_chapter\/2\b/.test(u)), status: await page.textContent('#crStatus'), seen: [...seen] };
  check('Double tap plays the whole ayah (Alafasy 2:255 audio from Quran.com) using the word timings', dbl.ayahReq.some(u => u.endsWith('/Alafasy/mp3/002255.mp3')) && dbl.segReq.length === 1 && /المؤشر ماشي/.test(dbl.status), JSON.stringify(dbl));
  check('Pointer moves word by word with the audio', dbl.seen.length >= 3 && Math.max(...dbl.seen) > Math.min(...dbl.seen), JSON.stringify(dbl.seen));
  await page.click('#crPlay'); // stop
  page.__longAudio = false;

  // ── repeat X times, text stays visible ──
  await page.evaluate(() => { const rp = document.getElementById('crRepeat'); rp.value = '3'; rp.dispatchEvent(new Event('change')); });
  await page.click('#crPlay');
  let passTexts = new Set(); t0 = Date.now();
  while (Date.now() - t0 < 16000) {
    const s = await page.evaluate(() => ({ p: document.getElementById('crPass').hidden ? '' : document.getElementById('crPass').textContent, st: document.getElementById('crStatus').textContent, words: document.querySelectorAll('#crCurrent .cr-word').length }));
    if (s.p) passTexts.add(s.p);
    if (/خلّصت 3 مرات/.test(s.st)) { passTexts.add('done'); break; }
    await page.waitForTimeout(100);
  }
  const visible = await page.evaluate(() => { const c = document.getElementById('crCurrent'); return c.offsetHeight > 0 && c.querySelectorAll('.cr-word').length > 10; });
  check('Repeat 3×: counter shows the passes, finishes with «خلّصت 3 مرات», ayah text visible throughout', passTexts.has('done') && [...passTexts].some(t => /التكرار [23] من 3/.test(t)) && visible, JSON.stringify([...passTexts]));

  // ── cached after first use: works with Quran.com unreachable ──
  await page.unroute('**/api.quran.com/api/v4/verses/by_page/**');
  await page.unroute('**/api.quran.com/api/v4/recitations/7/by_chapter/**');
  await page.unroute('**/verses.quran.com/**');
  await page.unroute('**/audio.qurancdn.com/wbw/**');
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await goto(page, 'quran');
  await page.evaluate(() => { const rp = JSON.parse(localStorage.getItem('rafiq-comfort-reader-v1')); rp.repeat = 1; localStorage.setItem('rafiq-comfort-reader-v1', JSON.stringify(rp)); window.RAFIQ_COMFORT.open({ s: 2, a: 255 }); });
  await page.waitForTimeout(250);
  await page.click('#crPlay');
  await page.waitForTimeout(1500);
  const off = await page.evaluate(() => ({ st: document.getElementById('crStatus').textContent, p: window.RAFIQ_COMFORT.pointer() }));
  check('After first use the timings + ayah audio come from the local cache (Quran.com blocked)', /المؤشر ماشي/.test(off.st) && off.p.from >= 1, JSON.stringify(off));
  await page.click('#crPlay').catch(() => {});
  await page.click('#crCurrent .cr-word[data-pos="8"]');
  await page.waitForTimeout(1200);
  const offWord = await page.evaluate(() => ({ st: document.getElementById('crStatus').textContent, url: window.RAFIQ_COMFORT.lastWordUrl() }));
  check('Word audio also works from the cache (same URL, no error message)', offWord.url.endsWith('/wbw/002_255_009.mp3') && !/مش متاح|محتاج نت/.test(offWord.st), JSON.stringify(offWord));

  // ── no timings for this reciter → honest message + manual pointer by tapping ──
  await page.evaluate(() => { document.getElementById('crSettings').hidden = false; const s = document.getElementById('crRecitation'); s.value = '6'; s.dispatchEvent(new Event('change')); });
  await page.click('#crPlay');
  await page.waitForTimeout(800);
  const noT = await page.textContent('#crStatus');
  await page.click('#crPlay').catch(() => {});
  await page.evaluate(() => window.RAFIQ_COMFORT.close());
  await page.evaluate(() => window.RAFIQ_COMFORT.open({ s: 112, a: 1 }));
  const manual = [];
  for (let i = 0; i < 5; i++) { await page.click('#crStepWord'); manual.push(await page.evaluate(() => { const c = window.RAFIQ_COMFORT.current(); return `${c.a}:${window.RAFIQ_COMFORT.pointer().from}`; })); }
  check('Without word timings: clear message, and «الكلمة اللي بعدها» moves the pointer manually (into the next ayah at the end)', /توقيت الكلمات (مش متاح|محتاجين نت)/.test(noT) && manual.join() === '1:1,1:2,1:3,1:4,2:1', JSON.stringify({ noT, manual }));
  const txt = await page.textContent('#comfortReader');
  check('No «treatment/diagnosis» wording in the mode', !/علاج|تشخيص|عسر|ديسلكسيا|مرض/.test(txt));
  await page.evaluate(() => window.RAFIQ_COMFORT.close());

  // ── entry from the review recitation screen (keeps the segment range) ──
  await page.evaluate(() => window.RAFIQ_MEM.addPrior(1, 1, 1, 7));
  await page.waitForTimeout(300);
  await goto(page, 'home');
  await page.click('#todayFocusStart').catch(() => {});
  await page.waitForTimeout(400);
  await page.click('.mem-session-task [data-action="recite"]').catch(() => {});
  await page.waitForTimeout(500);
  const hasBtn = Boolean(await page.$('.mem-recite-card [data-comfort-open]'));
  if (hasBtn) await page.click('.mem-recite-card [data-comfort-open]');
  await page.waitForTimeout(300);
  const fromRev = await page.evaluate(() => ({ open: window.RAFIQ_COMFORT.isOpen(), cur: window.RAFIQ_COMFORT.current(), prevDisabled: document.getElementById('crPrev').disabled, info: document.getElementById('crPageInfo').textContent }));
  check('Review recitation screen opens the mode at the segment start, bounded to the segment', hasBtn && fromRev.open && fromRev.cur?.s === 1 && fromRev.cur?.a === 1 && fromRev.prevDisabled && /1 من 7 في المقطع/.test(fromRev.info), JSON.stringify(fromRev));
  await page.click('#crClose');
  await page.waitForTimeout(200);
  check('Closing the mode returns to the recitation screen underneath', Boolean(await page.$('.mem-recite-card')));
  await page.click('.mem-recite-card .mem-modal-close').catch(() => {});
  await page.click('.mem-session-card .mem-modal-close').catch(() => {});
  const src = fs.readFileSync(path.join(ROOT, 'js', 'memorization-engine.js'), 'utf8');
  check('New-hifz recitation screen and Today step 4 also have the entry', /data-repeat-open>🔁 وضع التكرار<\/button><button type="button" data-comfort-open>/.test(src) && /data-step-go="new-comfort"/.test(src));

  check('No uncaught JS errors', page.jsErrors.length === 0, page.jsErrors.join(' | '));
  await page.context().close();
}
