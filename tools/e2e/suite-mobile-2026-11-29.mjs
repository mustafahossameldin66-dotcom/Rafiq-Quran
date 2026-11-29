import fs from 'node:fs';
import path from 'node:path';
import { ROOT, freshPage, finishOnboarding, goto } from './lib.mjs';
export const name = 'mobile fixes 29 Nov: still background by default on phones (same look, «خلفية متحركة» toggle), lazy Mushaf layout, settings essentials + «إعدادات متقدمة», tasmee\' download in the panel + ayah-by-ayah live reveal';

const openRecite = async page => {
  await goto(page, 'home');
  await page.click('#todayFocusStart');
  await page.waitForTimeout(400);
  await page.click('.mem-session-task [data-action="recite"]');
  await page.waitForTimeout(500);
};

export async function run({ browser, url, check }) {
  // ── 1. الخلفية على الموبايل ──
  const page = await freshPage(browser, url, { width: 390, height: 844 });
  const qulReq = [];
  page.on('request', r => { if (r.url().includes('qul-madani-v2.json')) qulReq.push(r.url()); });
  await finishOnboarding(page);
  const m = await page.evaluate(() => ({
    motion: document.body.dataset.motion, checked: document.getElementById('motionToggle')?.checked,
    label: document.getElementById('motionToggle')?.closest('.switch')?.querySelector('b')?.textContent,
    bg: getComputedStyle(document.querySelector('.celestial-sanctuary') || document.body, '::before').backgroundImage,
    stars: !!document.getElementById('celestialCanvas')
  }));
  check('Phone first run: background is still by default, toggle «خلفية متحركة» is off', m.motion === 'off' && m.checked === false && m.label === 'خلفية متحركة', JSON.stringify(m));
  check('Still background keeps the same nebula image and the star canvas', /bg-nebula/.test(m.bg) && m.stars, m.bg);
  const frames = await page.evaluate(() => new Promise(res => { let n = 0; const orig = window.requestAnimationFrame; let calls = 0; window.requestAnimationFrame = f => { calls++; return orig(f); }; setTimeout(() => { window.requestAnimationFrame = orig; res(calls); }, 1500); }));
  check('No running animation loop while the background is still', frames === 0, String(frames));
  await page.evaluate(() => { const t = document.getElementById('motionToggle'); t.checked = true; t.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(300);
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(1200);
  const m2 = await page.evaluate(() => document.body.dataset.motion);
  check('Turning «خلفية متحركة» on is remembered after reload (one-time default only)', m2 === 'on', m2);

  // ── 2. المصحف بيتحمّل لما يتفتح بس ──
  check('Home load does not fetch the Mushaf layout (qul-madani-v2.json)', qulReq.length === 0, qulReq.join(' '));
  await goto(page, 'quran');
  await page.waitForTimeout(2500);
  const ms = await page.evaluate(() => ({ lines: document.querySelectorAll('#mushafVerses .mushaf-line, #mushafVerses [class*="line"]').length, txt: (document.getElementById('mushafVerses')?.textContent || '').length }));
  check('Opening the Mushaf loads the layout and renders the page', qulReq.length >= 1 && ms.txt > 50, JSON.stringify({ req: qulReq.length, ...ms }));
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  check('sw.js still precaches the Mushaf layout and Quran text for offline', sw.includes("'./data/qul-madani-v2.json'") && sw.includes("'./quran-uthmani.json'"));
  await page.close();

  // desktop keeps motion on
  const desk = await freshPage(browser, url, { width: 1280, height: 900 });
  await finishOnboarding(desk);
  check('Desktop first run keeps the moving background', (await desk.evaluate(() => document.body.dataset.motion)) === 'on');
  await desk.close();

  // ── 3. الإعدادات ──
  const p = await freshPage(browser, url, { width: 390, height: 844 });
  await finishOnboarding(p);
  await goto(p, 'settings', { advanced: false });
  const st = await p.evaluate(() => {
    const vis = id => { let e = document.getElementById(id); if (e && e.type === 'checkbox') e = e.closest('.switch, .access-control, label') || e; return !!e && e.checkVisibility(); };
    const adv = document.getElementById('settingsAdvanced');
        return {
      advClosed: adv && !adv.open, advTitle: adv?.querySelector('summary h3')?.textContent,
      ess: ['motionToggle', 'exportData'].every(vis) && !!document.querySelector('#settingsEssentials [data-font-size="large"]'),
      hidden: ['tasmeeSettings', 'i3rabSettings', 'maghribSettings', 'offlineReadyCard', 'contrastToggle', 'mihrabGlowToggle'].every(id => adv?.contains(document.getElementById(id)) && !vis(id)),
      unique: ['motionToggle', 'contrastToggle', 'gharibToggle', 'tasmeeSettings', 'i3rabToggle', 'exportData', 'importData', 'reportIssueEmail', 'listenQueueToggle'].every(id => document.querySelectorAll('#' + id).length === 1)
    };
  });
  check('Settings show only the essentials (background, text size, backup) with «إعدادات متقدمة» closed', st.advClosed && st.advTitle === 'إعدادات متقدمة' && st.ess, JSON.stringify(st));
  check('Everything else lives inside «إعدادات متقدمة» (hidden until opened), every id still exists once', st.hidden && st.unique, JSON.stringify(st));
  await p.click('#settingsAdvanced > summary');
  await p.waitForTimeout(200);
  check('Opening «إعدادات متقدمة» shows the tasmee\' and i3rab settings', await p.evaluate(() => document.getElementById('tasmeeSettings').checkVisibility() && document.getElementById('i3rabSettings').checkVisibility()));
  await p.click('#settingsEssentials [data-font-size="large"]');
  check('Text size still works from the essentials', await p.evaluate(() => document.querySelector('#settingsEssentials [data-font-size="large"]').classList.contains('active')));

  // ── 4. التسميع ──
  await p.evaluate(() => { window.RAFIQ_MEM.addPrior(1, 1, 1, 7); });
  await p.waitForTimeout(300);
  await openRecite(p);
  const before = await p.evaluate(() => ({ dl: !document.querySelector('.tasmee-panel .tasmee-dl-row').hidden, txt: document.querySelector('[data-tasmee-dl]')?.textContent, how: document.querySelector('.tasmee-how').checkVisibility() }));
  check('No model: download button inside the tasmee panel, per-ayah how-text shown up front', before.dl && /23 ميجا، مرة واحدة/.test(before.txt) && before.how, JSON.stringify(before));
  await p.click('.mem-recite-card .mem-modal-close').catch(() => {});
  await p.click('.mem-session-card .mem-modal-close').catch(() => {});
  await p.evaluate(() => { window.__RAFIQ_TASMEE_MODEL_BYTES = new TextEncoder().encode('RAFIQMOCK' + JSON.stringify({ script: '', rest: '', prob: 0.99 })).buffer; });
  await openRecite(p);
  const after = await p.evaluate(() => ({ dl: !document.querySelector('.tasmee-panel .tasmee-dl-row').checkVisibility(), how: document.querySelector('.tasmee-how')?.textContent, howShown: !document.querySelector('.tasmee-how').hidden, auto: document.querySelector('[data-tasmee-auto]').checked }));
  check('Model ready: download hidden, auto on, and it says recognition is per ayah after a pause, not per word', after.dl && after.auto && after.howShown && /آية آية مش كلمة كلمة/.test(after.how), JSON.stringify(after));
  const keys = await p.$eval('.tasmee-panel', el => el.dataset.keys.split(','));
  await p.click('[data-tasmee-start]');
  await p.waitForTimeout(1500);
  const busy = await p.evaluate(() => { const s = document.querySelector('.tasmee-panel').__tasmeeSession; s.onBusy(1); const on = !document.querySelector('.tasmee-checking').hidden; s.onBusy(0); return { on, off: document.querySelector('.tasmee-checking').hidden, t: document.querySelector('.tasmee-checking').textContent }; });
  check('A quiet «بيراجع الآية…» shows while an ayah is being checked, and goes away after', busy.on && busy.off && busy.t === 'بيراجع الآية…', JSON.stringify(busy));
  const live = await p.evaluate(k => {
    const panel = document.querySelector('.tasmee-panel');
    panel.__tasmeeRevealLive({ results: [
      { key: k[0], complete: true, remarks: [{ key: k[0], word: 1, severity: 'hifz', msg: 'x' }] },
      { key: k[1], complete: true, remarks: [] },
      { key: k[2], pending: true, remarks: [] }
    ] });
    const notes = [...panel.querySelectorAll('.tasmee-ayah-note')];
    const first = notes[0];
    const words = first ? [...first.querySelectorAll('.tasmee-live-word')] : [];
    return { n: notes.length, key: first?.dataset.key, wrongIdx: words.findIndex(w => w.classList.contains('is-wrong')), wrong: words.filter(w => w.classList.contains('is-wrong')).length, words: words.length, recording: !document.querySelector('.tasmee-live').hidden };
  }, keys);
  check('While reciting, a finished ayah appears with its text and only the wrong word in red; the ayah still being read stays hidden', live.n === 1 && live.key === keys[0] && live.wrong === 1 && live.wrongIdx === 1 && live.words > 2 && live.recording, JSON.stringify(live));
  const again = await p.evaluate(k => { const panel = document.querySelector('.tasmee-panel'); panel.__tasmeeRevealLive({ results: [{ key: k[0], complete: true, remarks: [] }, { key: k[1], complete: true, remarks: [] }, { key: k[2], complete: true, remarks: [] }, { key: k[3], pending: true, remarks: [] }] }); return [...panel.querySelectorAll('.tasmee-ayah-note')].map(x => x.dataset.key); }, keys);
  check('Next ayat are revealed progressively, each once', again.join(',') === keys.slice(0, 2).join(','), again.join(','));
  const noDialog = await p.evaluate(() => !document.querySelector('[role="alertdialog"], .toast.show, dialog[open]'));
  check('No popup / interruption while revealing', noDialog);
  await p.click('[data-tasmee-stop]');
  await p.waitForTimeout(1500);
  check('Final review still shown at the end', await p.evaluate(() => !document.querySelector('.tasmee-review').hidden));
  await p.close();
}
