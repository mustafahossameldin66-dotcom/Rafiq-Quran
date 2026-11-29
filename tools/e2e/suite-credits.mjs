import fs from 'node:fs';
import path from 'node:path';
import { freshPage, finishOnboarding, goto } from './lib.mjs';
export const name = '«المصادر والشكر»: صفحة واحدة من الإعدادات و«عن التطبيق»، متولّدة من ملفات المحتوى، ومفيش صوت لأي معلم';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
export async function run({ browser, url, check }) {
  const cr = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/credits.json'), 'utf8'));
  // كل مصدر مكتوب تحت بند في المحتوى المشحون لازم يكون له سطر في الصفحة
  const names = new Set(); const walk = o => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { for (const k of ['sources', 'source']) { const v = o[k]; (Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : []).forEach(s => s?.name && names.add(s.name)); } Object.values(o).forEach(walk); } };
  for (const f of fs.readdirSync(path.join(ROOT, 'data/knowledge'))) if (f !== 'index.json') walk(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/knowledge', f), 'utf8')));
  let noSrc = 0, nItems = 0, noQ = 0, nQ = 0;
  for (const f of fs.readdirSync(path.join(ROOT, 'data/knowledge'))) {
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/knowledge', f), 'utf8'));
    if (/^mut-\d+\.json$/.test(f)) for (const it of Object.values(d.items)) { nItems++; if (!(it.sources?.length || it.see)) noSrc++; }
    if (/^quiz-/.test(f)) for (const q of d.questions) { nQ++; if (!(Array.isArray(q.source) ? q.source.length : q.source)) noQ++; }
  }
  check('Every shipped ضابط and every question carries its own source line', nItems >= 2000 && noSrc === 0 && nQ >= 2000 && noQ === 0, JSON.stringify({ nItems, noSrc, nQ, noQ }));
  const flat = cr.groups.flatMap(g => g.items.map(i => i.name)).join('\n');
  const keyBits = ['الكرماني', 'السخاوي', 'الكسائي', 'الزركشي', 'السيوطي', 'الإسكافي', 'الدنفاسي', 'النميري', 'ابن بري', 'الجمزوري', 'الجزري', 'نشأت الأزهري', 'كنز الحفاظ', 'الأسئلة الحسان'];
  const usedBits = keyBits.filter(b => [...names].some(n => n.includes(b)));
  check('Every main source used in the content (classical books, modern books, teachers) has a line on the credits page', usedBits.length >= 10 && usedBits.every(b => flat.includes(b)), usedBits.filter(b => !flat.includes(b)).join(','));
  check('Groups: books + «انظر» books + teachers + منقول; data sources incl. QUL, Quranpedia, Tanzil, EveryAyah, Quranic Arabic Corpus + phase-12 sources (Treebank, MASAQ, العكبري, الآجرومية); no 9ب model/onnxruntime (removed)', ['books', 'modern', 'teachers', 'mnqul'].every(id => cr.groups.some(g => g.id === id)) && ['QUL', 'Quranpedia', 'Tanzil', 'EveryAyah', 'Quranic Arabic Corpus', 'Quranic Treebank', 'MASAQ', 'العكبري', 'الآجرومية'].every(n => cr.data.some(d => d.name.includes(n))) && !cr.data.some(d => /tajweed-v2|onnxruntime/i.test(d.name)));
  check('Teachers: أ. أمل ثابت credited (her notes + items are shipped); recommended apps مسبار القرآن + ترتيل listed with official links', cr.groups.find(g => g.id === 'teachers')?.items.some(i => i.name.includes('أمل ثابت')) && (cr.apps || []).some(a => a.name.includes('مسبار') && a.url === 'https://misbarquran.com/') && (cr.apps || []).some(a => a.name.includes('ترتيل') && a.url.includes('com.mmmoussa.iqra')));
  check('The paid book «وعلامات» and its page-image posts are not listed', !/وعلامات/.test(JSON.stringify(cr)) && !/927566952862579|1287146926904578/.test(JSON.stringify(cr)));
  check('Author/editor names kept intact (not scrubbed): «محمد مصطفى آيدين» in content, no «المستخدم آيدين»', [...names].some(n => n.includes('محمد مصطفى آيدين')) && ![...names].some(n => /المستخدم (آيدين|متولي)/.test(n)));
  // مفيش صوت لمعلم: مفيش ملفات صوت في المستودع، والصوت بييجي من مواقع التلاوات بس
  const audioFiles = []; const scan = d => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { if (['node_modules', '.git'].includes(f.name)) continue; const p = path.join(d, f.name); if (f.isDirectory()) scan(p); else if (/\.(mp3|m4a|ogg|opus|wav|aac)$/i.test(f.name)) audioFiles.push(p); } }; scan(ROOT);
  const js = fs.readdirSync(path.join(ROOT, 'js')).map(f => fs.readFileSync(path.join(ROOT, 'js', f), 'utf8')).join('\n');
  check('No teacher audio shipped: no audio files in the app, and no Telegram/Facebook/YouTube audio sources in code', audioFiles.length === 0 && !/new Audio\([^)]*(t\.me|facebook|youtube)/.test(js), audioFiles.slice(0, 3).join(','));

  const page = await freshPage(browser, url, { width: 390, height: 844 });
  await finishOnboarding(page, 1);
  await goto(page, 'settings');
  check('Settings has «📜 المصادر والشكر» (no new nav item)', await page.evaluate(() => !!document.getElementById('creditsBtnSettings') && document.querySelectorAll('#sideNav [data-view]').length > 0 && ![...document.querySelectorAll('#sideNav [data-view]')].some(b => /المصادر/.test(b.textContent))));
  await page.click('#creditsBtnSettings');
  await page.waitForSelector('#rkSheet .rk-credits li', { timeout: 8000 });
  const ui = await page.evaluate(() => { const b = document.getElementById('rkSheet'); return { title: b.querySelector('h3')?.textContent, groups: b.querySelectorAll('.rk-credits-group').length, lis: b.querySelectorAll('.rk-credits li').length, links: b.querySelectorAll('.rk-credits a[target=_blank][rel~=noopener]').length, ov: document.documentElement.scrollWidth - innerWidth, east: /[٠-٩]/.test(b.textContent) }; });
  check('Credits sheet: title, ≥6 collapsible groups, every entry listed, links open safely in a new tab, no overflow, Western digits', ui.title === 'المصادر والشكر' && ui.groups >= 6 && ui.lis >= cr.groups.reduce((n, g) => n + g.items.length, 0) && ui.links >= 20 && ui.ov <= 0 && !ui.east, JSON.stringify(ui));
  await page.evaluate(() => window.RAFIQ_KNOW.closeSheet());
  await page.evaluate(() => document.getElementById('aboutBtn').click());
  await page.waitForTimeout(300);
  await page.evaluate(() => document.getElementById('creditsBtnAbout').click());
  await page.waitForSelector('#rkSheet .rk-credits li', { timeout: 8000 });
  check('«عن التطبيق» → «المصادر والشكر» closes the about box and opens the page', await page.evaluate(() => !document.getElementById('aboutModal').classList.contains('open') && !!document.querySelector('#rkSheet .rk-credits')));
  check('no uncaught JavaScript errors', page.jsErrors.length === 0, page.jsErrors.join(' | '));
  await page.context().close();
}
