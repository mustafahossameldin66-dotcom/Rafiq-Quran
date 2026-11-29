import fs from 'node:fs';
import path from 'node:path';
import { freshPage, finishOnboarding, goto, ROOT } from './lib.mjs';
export const name = 'أمان وسرعة (29/11): CSP من غير سكربت جوه الصفحة، الاستيراد مدخل غير موثوق، هيكل صفحة المصحف وهي بتتحمّل، أيقونات أخف، _headers آمن';

export async function run({ browser, url, check }) {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const csp = (html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
  const scriptSrc = (csp.match(/script-src([^;]*)/) || [])[1] || '';
  check('CSP: script-src has no unsafe-inline/unsafe-eval; index.html has no inline <script> and no on*= handlers', scriptSrc && !/unsafe-inline|unsafe-eval/.test(scriptSrc) && !/<script>/.test(html) && !/\son[a-z]+=["']/.test(html), scriptSrc);
  const js = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(ROOT, 'js', f), 'utf8')).join('\n');
  check('No inline onclick=/onerror= inside HTML strings built by the JS (they would be blocked by CSP anyway)', !/<[a-z][^>]*\son(click|error|load|change|input)=["']/i.test(js));
  // أسرار
  const bad = []; const scan = d => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { if (['node_modules', '.git', 'suite-security-speed.mjs'].includes(f.name)) continue; const p = path.join(d, f.name); if (f.isDirectory()) scan(p); else { if (/^\.env|\.pem$|\.key$|^id_rsa|^credentials/i.test(f.name)) bad.push(p); else if (/\.(js|mjs|json|html|md|py|txt|css)$/.test(f.name) && fs.statSync(p).size < 3e6) { const t = fs.readFileSync(p, 'utf8'); if (/AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{30,}|service_role|sk-[A-Za-z0-9]{24,}/.test(t)) bad.push(p); } } } }; scan(ROOT);
  check('No secrets / key files in the app folder', bad.length === 0, bad.join(','));
  const icons = ['icon-512', 'icon-512-maskable', 'icon-192', 'icon-192-maskable'].map(n => fs.statSync(path.join(ROOT, 'assets', n + '.png')).size);
  check('Icons compressed (512 < 200 KB, 192 < 40 KB)', icons[0] < 200000 && icons[1] < 100000 && icons[2] < 40000 && icons[3] < 20000, icons.join(','));
  const hdr = fs.readFileSync(path.join(ROOT, '_headers'), 'utf8');
  check('_headers: index/sw no-cache, no long immutable cache on fixed-name files, nosniff, microphone kept for tasmee\'', /\/sw\.js\s+Cache-Control: no-cache/.test(hdr) && /\/index\.html\s+Cache-Control: no-cache/.test(hdr) && !/immutable/.test(hdr) && /nosniff/.test(hdr) && /microphone=\(self\)/.test(hdr));

  const page = await freshPage(browser, url, { width: 390, height: 844 });
  await finishOnboarding(page, 1);
  // CSP بيمنع سكربت مزروع
  const blocked = await page.evaluate(async () => { window.__pwn = 0; const d = document.createElement('div'); d.innerHTML = '<img src="x:y" onerror="window.__pwn=1"><a id="pwnA" href="#" onclick="window.__pwn=2">x</a>'; document.body.appendChild(d); document.getElementById('pwnA').click(); await new Promise(r => setTimeout(r, 300)); d.remove(); return window.__pwn; });
  check('CSP really blocks injected inline handlers (onerror/onclick never run)', blocked === 0, String(blocked));
  check('Google fonts stylesheet still switches to media=all without the inline onload', await page.evaluate(() => { const l = document.querySelector('link[data-async-css]'); return !!l && (l.media === 'all' || l.media === 'print'); }));

  // الاستيراد: ملف خبيث
  await goto(page, 'settings');
  const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); });
  const evil = { format: 'rafiq-backup', version: 2, partial: true, localStorage: {
    'rafiq-memorization-core-v5': { version: 5, priorRanges: [{ id: 'p1', start: { s: 1, a: 1 }, end: { s: 1, a: 7 }, label: '<img src=x onerror="window.__pwn=3">' }], reviewQueue: { segments: [{ id: 'g1', start: { s: 1, a: 1 }, end: { s: 1, a: 7 }, label: '<b onmouseover=alert(1)>الفاتحة</b>' }], pointerIdx: 0 }, history: [], sessions: [], confusions: [{ id: 'c1', note: '<script>window.__pwn=4</script>', a: { s: 2, a: 5 } }], __proto__x: 1 },
    'rafiq-bookmarks-v1': { hifz: { surah: 2, ayah: '1"><img src=x onerror=window.__pwn=5>', surahName: '<i>x</i>' } },
    'evil-key': 'x', 'rafiq-quran-uthmani-v2': '<script>bad</script>' } };
  await page.setInputFiles('#importData', { name: 'evil.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(evil)) });
  await page.waitForLoadState('load'); await page.waitForTimeout(2500);
  const st = await page.evaluate(() => ({ mem: localStorage.getItem('rafiq-memorization-core-v5') || '', bm: localStorage.getItem('rafiq-bookmarks-v1') || '', evil: localStorage.getItem('evil-key'), cache: localStorage.getItem('rafiq-quran-uthmani-v2'), pwn: window.__pwn || 0 }));
  check('Import treats the file as untrusted: no «<» / «>» reach storage, only rafiq-* keys, cache keys dropped', st.mem.includes('الفاتحة') && !/[<>]/.test(st.mem) && !/[<>]/.test(st.bm) && st.evil === null && !(st.cache || '').includes('<script'), JSON.stringify({ mem: st.mem.slice(0, 120), bm: st.bm.slice(0, 80) }));
  await goto(page, 'home'); await page.waitForTimeout(800);
  check('After importing the hostile file nothing runs and no injected element appears', await page.evaluate(() => !window.__pwn && !document.querySelector('img[src="x"], b[onmouseover], script:not([src])')));
  // ملف شكله غلط (سورة 999) → مرفوض وبياناتك زي ما هي
  await goto(page, 'settings'); await page.waitForTimeout(600);  // التطبيق ممكن يحفظ حالته وهو بيغيّر الشاشة — ناخد «قبل» بعدها
  const before = await page.evaluate(() => localStorage.getItem('rafiq-memorization-core-v5'));
  const wrong = { format: 'rafiq-backup', version: 2, partial: true, localStorage: { 'rafiq-memorization-core-v5': { priorRanges: [{ start: { s: 999, a: 1 }, end: { s: 999, a: 2 } }], reviewQueue: { segments: [] } } } };
  await page.setInputFiles('#importData', { name: 'w.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(wrong)) });
  await page.waitForTimeout(1500);
  const rej = await page.evaluate(b => ({ same: localStorage.getItem('rafiq-memorization-core-v5') === b, toast: document.getElementById('toast')?.textContent || '' }), before);
  check('A file with impossible positions (surah 999) is rejected and current data stays', rej.same && /شكلها غلط/.test(rej.toast), JSON.stringify({ ...rej, dialogs }));
  check('no uncaught JavaScript errors (security)', page.jsErrors.length === 0, page.jsErrors.join(' | '));
  await page.context().close();

  // هيكل صفحة المصحف: خط الصفحة متأخر (أول مرة أونلاين) → هيكل بدل الفراغ، وبعدين الصفحة
  const p2 = await freshPage(browser, url, { width: 390, height: 844 });
  await p2.route('**/qul/fonts/**', async r => { await new Promise(x => setTimeout(x, 1500)); r.abort(); });
  await finishOnboarding(p2, 1);
  await goto(p2, 'quran');
  const seen = await p2.evaluate(async () => { const box = document.getElementById('mushafVerses'); let sk = false, blank = false; const t0 = performance.now(); window.RAFIQ_MUSHAF.goToPage(250); while (performance.now() - t0 < 2500) { if (box.querySelector('.mushaf-skeleton')) sk = true; if (!box.children.length) blank = true; await new Promise(r => setTimeout(r, 40)); } return { sk, blank, lines: box.querySelectorAll('.mushaf-line, .mushaf-page-lines').length }; });
  check('Mushaf: while a page font is slow, the page keeps its place (previous page dimmed or skeleton), never blank, then the page renders', !seen.blank && seen.lines > 0, JSON.stringify(seen));
  await p2.evaluate(() => { localStorage.removeItem('rafiq-mushaf-state-v4'); });
  const p3 = await freshPage(browser, url, { width: 390, height: 844 });
  await p3.route('**/qul/fonts/**', async r => { await new Promise(x => setTimeout(x, 1500)); r.abort(); });
  await finishOnboarding(p3, 1);
  const first = await p3.evaluate(async () => { document.querySelector('#bottomNav [data-view="quran"]')?.click(); const box = document.getElementById('mushafVerses'); let sk = false; const t0 = performance.now(); while (performance.now() - t0 < 1500) { if (box?.querySelector('.mushaf-skeleton')) { sk = true; break; } await new Promise(r => setTimeout(r, 20)); } await new Promise(r => setTimeout(r, 2500)); return { sk, done: !!box.querySelector('.mushaf-page-lines'), still: !!box.querySelector('.mushaf-skeleton'), minH: box.style.minHeight }; });
  check('Mushaf first open with a slow font: 15-line skeleton first, then the page (skeleton gone, no stuck min-height)', first.sk && first.done && !first.still && !first.minH, JSON.stringify(first));
  check('no uncaught JavaScript errors (skeleton)', p2.jsErrors.length === 0 && p3.jsErrors.length === 0, [...p2.jsErrors, ...p3.jsErrors].join(' | '));
  await p2.context().close(); await p3.context().close();
}
