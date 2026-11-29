import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const fail = [];
const ok = (label, detail='') => console.log(`✓ ${label}${detail ? ` — ${detail}` : ''}`);
const bad = (label, detail='') => { console.error(`✗ ${label}${detail ? ` — ${detail}` : ''}`); fail.push(label); };

const htmlPath = path.join(root,'index.html');
const html = fs.readFileSync(htmlPath,'utf8');
const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(m=>m[1]);
const dupIds = [...new Set(ids.filter((id,i)=>ids.indexOf(id)!==i))];
dupIds.length ? bad('duplicate ids',dupIds.join(', ')) : ok('unique HTML ids',String(ids.length));
const body = html.split(/<\/head>/i)[1] || '';
(body.match(/<style\b/gi)||[]).length ? bad('style tags outside head',String((body.match(/<style\b/gi)||[]).length)) : ok('no style tags outside head');
const localRefs = [...html.matchAll(/<(?:script[^>]+src|link[^>]+href)=["']([^"']+)["']/gi)].map(m=>m[1]).filter(x=>/^(?:\.?\/)?(?:assets|css|js|quran-uthmani|manifest|sw\.js)/.test(x));
const missing = [];
for (const ref of localRefs){const file=ref.split('?')[0];if(!fs.existsSync(path.join(root,file)))missing.push(ref)}
missing.length ? bad('missing local refs',missing.join(', ')) : ok('local references resolve',String(localRefs.length));

for (const dir of ['js']) {
  for (const file of fs.readdirSync(path.join(root,dir)).filter(x=>x.endsWith('.js'))) {
    try { execFileSync('node',['--check',path.join(root,dir,file)],{stdio:'ignore'}); ok(`syntax ${dir}/${file}`); }
    catch { bad(`syntax ${dir}/${file}`); }
  }
}

for (const file of fs.readdirSync(path.join(root,'css')).filter(x=>x.endsWith('.css'))) {
  const text=fs.readFileSync(path.join(root,'css',file),'utf8');
  let depth=0, quote=null, esc=false, start=0; const blocks=[];
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quote){if(esc)esc=false;else if(ch==='\\')esc=true;else if(ch===quote)quote=null;continue}
    if(ch==='"'||ch==="'"){quote=ch;continue}
    if(ch==='{'){if(depth===0)start=text.lastIndexOf('\n',i)+1;depth++}
    else if(ch==='}'){depth--;if(depth<0){bad(`CSS brace balance ${file}`);break}if(depth===0)blocks.push(text.slice(start,i+1).trim())}
  }
  if(depth!==0)bad(`CSS brace balance ${file}`); else ok(`CSS brace balance ${file}`);
  const counts=new Map(); for(const b of blocks)counts.set(b,(counts.get(b)||0)+1);
  const exact=[...counts.values()].filter(v=>v>1).reduce((n,v)=>n+v-1,0);
  // Warning only: exact copies are only safe to delete when nothing between them re-targets the same
  // properties, which must be verified per rule (see css/ audit notes) - so don't fail the build on them.
  exact ? console.warn(`⚠ exact duplicate CSS blocks ${file} — ${exact} (review before removing)`) : ok(`no exact duplicate CSS blocks ${file}`,String(blocks.length));
}

for (const file of ['content-manifest.json','manifest.webmanifest']) {
  try { JSON.parse(fs.readFileSync(path.join(root,file),'utf8')); ok(`valid JSON ${file}`); }
  catch { bad(`invalid JSON ${file}`); }
}

// Built-in juz table (js/quran-index.js) must be 30 contiguous ranges that match the bundled Quran text.
try {
  const quran = JSON.parse(fs.readFileSync(path.join(root,'quran-uthmani.json'),'utf8'));
  const src = fs.readFileSync(path.join(root,'js','quran-index.js'),'utf8');
  const J = JSON.parse(src.match(/const JUZ_BOUNDS=(\[\[.*?\]\]);/s)[1]);
  const cnt = s => quran[s-1].count, errs = [];
  if (J.length !== 30) errs.push(`expected 30 juz, found ${J.length}`);
  J.forEach(([s,a,es,ea],i) => {
    if (!(a>=1&&a<=cnt(s)) || !(ea>=1&&ea<=cnt(es))) errs.push(`juz ${i+1}: ayah out of range`);
    if (i<J.length-1) { const nx = ea<cnt(es)?[es,ea+1]:[es+1,1]; if (nx[0]!==J[i+1][0]||nx[1]!==J[i+1][1]) errs.push(`juz ${i+1}→${i+2} not contiguous`); }
  });
  if (J[0][0]!==1||J[0][1]!==1||J[29][2]!==114||J[29][3]!==cnt(114)) errs.push('juz table must span 1:1 → 114:end');
  errs.length ? bad('built-in juz table',errs.join('; ')) : ok('built-in juz table','30 contiguous ranges');
} catch (e) { bad('built-in juz table',String(e.message||e)); }

// Built-in 604 page table (js/quran-index.js) must be 604 contiguous ranges that match the bundled Quran text.
try {
  const quran = JSON.parse(fs.readFileSync(path.join(root,'quran-uthmani.json'),'utf8'));
  const src = fs.readFileSync(path.join(root,'js','quran-index.js'),'utf8');
  const P = JSON.parse(src.match(/const PAGE_BOUNDS=(\[\[.*?\]\]);/s)[1]);
  const cnt = s => quran[s-1].count, errs = [];
  if (P.length !== 604) errs.push(`expected 604 pages, found ${P.length}`);
  P.forEach(([s,a,es,ea],i) => {
    if (!(a>=1&&a<=cnt(s)) || !(ea>=1&&ea<=cnt(es))) errs.push(`page ${i+1}: ayah out of range`);
    if (i<P.length-1) { const nx = ea<cnt(es)?[es,ea+1]:[es+1,1]; if (nx[0]!==P[i+1][0]||nx[1]!==P[i+1][1]) errs.push(`page ${i+1}→${i+2} not contiguous`); }
  });
  if (P[0][0]!==1||P[0][1]!==1||P[603][2]!==114||P[603][3]!==cnt(114)) errs.push('page table must span 1:1 → 114:end');
  errs.length ? bad('built-in page table',errs.join('; ')) : ok('built-in page table','604 contiguous ranges');

  // QUL Madani 604-page layout JSON must exist, cover 604 pages, and agree 100% with PAGE_BOUNDS.
  const qulPath = path.join(root,'data','qul-madani-v2.json');
  const qul = JSON.parse(fs.readFileSync(qulPath,'utf8'));
  const qErrs = [];
  if (!Array.isArray(qul?.pages) || qul.pages.length !== 604) qErrs.push(`expected 604 QUL pages, got ${qul?.pages?.length}`);
  else {
    qul.pages.forEach((lines, i) => {
      const runs = lines.filter(l => typeof l[0] === 'number').flatMap(l => l[1]);
      if (!runs.length) { qErrs.push(`page ${i+1}: empty`); return; }
      const first = runs[0], last = runs[runs.length - 1], cur = P[i];
      if (first[0] !== cur[0] || first[1] !== cur[1] || last[0] !== cur[2] || last[1] !== cur[3]) {
        qErrs.push(`page ${i+1}: [${first[0]},${first[1]}..${last[0]},${last[1]}] != [${cur.join(',')}]`);
      }
    });
  }
  qErrs.length ? bad('QUL Madani 604-page layout matches PAGE_BOUNDS', qErrs.slice(0,5).join('; ')) : ok('QUL Madani 604-page layout matches PAGE_BOUNDS','604 pages · 0 diffs');
} catch (e) { bad('built-in page table',String(e.message||e)); }

// Every js/ file referenced in index.html or js/feature-loader.js must be precached in sw.js CORE.
try {
  const swSrc = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const coreBlock = swSrc.match(/const CORE=\[([^\]]*)\]/s)?.[1] || '';
  const coreFiles = new Set([...coreBlock.matchAll(/'([^']+)'/g)].map(m => m[1].replace(/^\.\//, '').split('?')[0]));
  const flSrc = fs.readFileSync(path.join(root, 'js', 'feature-loader.js'), 'utf8');
  const htmlScripts = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map(m => m[1].replace(/^\.\//, '').split('?')[0]).filter(x => x.startsWith('js/'));
  const lazyScripts = [...flSrc.matchAll(/['"](js\/[^'"]+\.js(?:\?[^'"]*)?)['"]/g)].map(m => m[1].replace(/^\.\//, '').split('?')[0]);
  const requiredJs = [...new Set([...htmlScripts, ...lazyScripts])];
  const missingInCore = requiredJs.filter(f => !coreFiles.has(f));
  missingInCore.length ? bad('sw.js CORE covers all js/ scripts', `missing: ${missingInCore.join(', ')}`) : ok('sw.js CORE covers all js/ scripts', `${requiredJs.length} scripts`);
} catch (e) { bad('sw.js CORE covers all js/ scripts', String(e.message || e)); }

// 29 نوفمبر (ب): سطور المصحف بتتظبط على عرض الشاشة، خروج واضح من التركيز، والتسميع بالصوت من المصحف
try {
  const mp = fs.readFileSync(path.join(root, 'js', 'mushaf-premium.js'), 'utf8');
  const lux = fs.readFileSync(path.join(root, 'css', 'rafiq-luxe.css'), 'utf8');
  const mx = fs.readFileSync(path.join(root, 'js', 'mihrab-experience.js'), 'utf8');
  const me = fs.readFileSync(path.join(root, 'js', 'memorization-engine.js'), 'utf8');
  const fitOk = /function fitPageLines\(/.test(mp) && (mp.match(/fitPageLines\(box\)/g) || []).length >= 2 && /--mushaf-fit-size/.test(lux) && /is-fitted[^{]*\{[^}]*nowrap/.test(lux);
  fitOk ? ok('Madani lines fitted per page (no wrap, no inflated justify gaps)') : bad('Madani lines fitted per page', 'fitPageLines / --mushaf-fit-size / nowrap missing');
  /mihrabFocusExit/.test(mx) && /popstate/.test(mx) ? ok('Focus mode has an always-visible exit + back exits') : bad('Focus mode exit', 'mihrabFocusExit/popstate missing');
  /function openFreeRecitation\(/.test(me) && /openFreeRecitation,/.test(me) && html.includes('id="mushafVoiceReciteBtn"') && /data-voice-recite/.test(mp) ? ok('Voice tasmee\' reachable from the Mushaf («🎙 سمّع بصوتك»)') : bad('Voice tasmee\' from the Mushaf', 'button/handler missing');
} catch (e) { bad('29 Nov (b) fixes', String(e.message || e)); }

// 29 نوفمبر (قرار مصطفى): التسميع الآلي 9ب اتشال — مفيش موديل ولا onnxruntime بيتحمّل أو يتخزن، و9أ فاضل
try {
  const swS = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const tasS = fs.readFileSync(path.join(root, 'js', 'tasmee.js'), 'utf8');
  const liveJs = fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js') && !['tasmee-engine.js', 'tasmee-worker.js'].includes(f));
  const refs = liveJs.filter(f => /huggingface\.co|vendor\/ort|onnxruntime/.test(fs.readFileSync(path.join(root, 'js', f), 'utf8')));
  (!/tasmee-engine|tasmee-worker|vendor\/ort|tasmee-ref/.test(swS) && !/tasmee-engine\.js|tasmeeLevel|huggingface/.test(html) && !refs.length)
    ? ok('No auto-tasmee\' model / onnxruntime in sw precache, index.html or live JS (9ب removed)') : bad('9ب removed', `sw/html/js still reference the model: ${refs.join(',')}`);
  (/data-tasmee-start/.test(tasS) && /misbarquran\.com/.test(tasS) && /com\.mmmoussa\.iqra/.test(tasS) && /caches\.delete\(OLD_CACHE\)/.test(tasS))
    ? ok('9أ record & self-mark kept + recommended apps line + legacy model cache cleanup') : bad('9أ / guidance', 'record button, links or cleanup missing');
} catch (e) { bad('9ب removal', String(e.message || e)); }


// 29 نوفمبر (د): «اسمع الحكم» + المعرفة في سياقها (ضوابط/تجويد/أصول ورش/اختبار)
try {
  const tr = JSON.parse(fs.readFileSync(path.join(root, 'data', 'tajweed', 'rules.json'), 'utf8'));
  const tf = Object.values(tr.files || {});
  tf.length === 30 && tf.every(f => { try { return fs.statSync(path.join(root, 'data', 'tajweed', f.file)).size === f.bytes; } catch { return false; } }) && tr.rules.length === 22 && /CC BY 4.0/.test(tr.tags.license)
    ? ok('Tajweed sounds data: 22 rules, 30 ayah-tag files, cpfair CC BY 4.0 credited', `${tr.counts.tags} tags`) : bad('Tajweed data', 'rules.json / ayah files mismatch');
  const ki = JSON.parse(fs.readFileSync(path.join(root, 'data', 'knowledge', 'index.json'), 'utf8'));
  const kfl = Object.values(ki.files).flatMap(f => f.file ? [f] : Object.values(f));
  const kfOk = kfl.every(f => { try { return fs.statSync(path.join(root, 'data', 'knowledge', f.file)).size === f.bytes; } catch { return false; } });
  const raw = kfl.map(f => fs.readFileSync(path.join(root, 'data', 'knowledge', f.file), 'utf8')).join('');
  kfOk && !raw.includes('السلسبيل') && !raw.includes('927566952862579') ? ok('Knowledge data present; no السلسبيل OCR; no «وعلامات» page images', `${ki.counts.items} items / ${ki.counts.ayahs} ayahs / ${ki.counts.quizzes} questions`) : bad('Knowledge data', 'missing files or excluded content present');
  const swk = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  swk.includes("'./js/rafiq-knowledge.js'") && swk.includes("'./data/knowledge/index.json'") && swk.includes("'./data/tajweed/rules.json'") && !/Husary_128kbps/.test(swk) ? ok('sw: knowledge index + tajweed rules precached, audio not precached') : bad('sw knowledge', 'precache list');
} catch (e) { bad('29 Nov (d) knowledge', String(e.message || e)); }

// 29 نوفمبر (و): تنظيم المتشابهات — كارت لكل مجموعة، الأشهر الأول، التبيان مابيتحسبش، بيانات لكل جزء
try {
  const ki = JSON.parse(fs.readFileSync(path.join(root, 'data', 'knowledge', 'index.json'), 'utf8'));
  const gf = Object.values(ki.files.groups || {});
  const G = {}; let pagesOk = true, sizeOk = gf.length === 30;
  for (const f of gf) {
    const fp = path.join(root, 'data', 'knowledge', f.file);
    if (!fs.existsSync(fp) || fs.statSync(fp).size !== f.bytes) { sizeOk = false; continue; }
    const d = JSON.parse(fs.readFileSync(fp, 'utf8'));
    Object.assign(G, d.groups);
    for (const [p, lst] of Object.entries(d.pages)) {
      for (let i = 1; i < lst.length; i++) if (d.groups[lst[i]].n > d.groups[lst[i - 1]].n) pagesOk = false;  // مترتبة بالشهرة
    }
  }
  const gs = Object.values(G);
  const TYPES = new Set(['add', 'letter', 'order', 'end', 'word', 'same', 'single']);
  const tibOnly = gs.filter(g => g.src.length && g.src.every(x => x.t));
  const raw = gf.map(f => fs.readFileSync(path.join(root, 'data', 'knowledge', f.file), 'utf8')).join('');
  (sizeOk && gs.length > 2000 && pagesOk && gs.every(g => TYPES.has(g.t) && (g.sh || g.r).every(r => g.w[r] || !(g.sh || []).length)) && gs.every(g => g.b === (g.n >= 2 ? 1 : 0)))
    ? ok('Mutashabihat groups: 30 juz files, pages ranked by independent sources, level أساسي = ≥2 sources, known diff types', `${gs.length} groups / ${gs.filter(g => g.b).length} أساسي`) : bad('groups data', JSON.stringify({ sizeOk, n: gs.length, pagesOk }));
  (tibOnly.length > 0 && tibOnly.every(g => g.n === 0 && g.b === 0) && gs.every(g => !g.ln || (g.ln.s && g.ln.x)) && !raw.includes('وعلامات') && !/مصطفى(?! (آيدين|متولي))/.test(raw.replace(/أحمد مصطفى|محمد مصطفى/g, '')))
    ? ok('«التبيان» never counts toward شهرة (Tibyan-only groups = تفاصيل, n=0); every ضابط line has a named source; no «وعلامات», no user name', `${tibOnly.length} Tibyan-only`) : bad('groups rules', 'Tibyan counted / unsourced line / excluded content');
  const notes = JSON.parse(fs.readFileSync(path.join(root, 'data', 'knowledge', 'notes-amal.json'), 'utf8')).notes;
  const aud = Object.entries(notes).filter(([id]) => id.startsWith('amal-a-'));
  (aud.length >= 100 && notes['amal-a-072']?.review === true && aud.every(([, n]) => n.source === 'من دروس أ. أمل ثابت' && !/PTT-|\.ogg|\.opus|\.mp3/i.test(JSON.stringify(n))))
    ? ok('Amal audio ideas integrated as summaries (no audio files/names), amal-a-072 «قيد المراجعة»', `${aud.length} ideas, ${gs.reduce((k, g) => k + (g.am || []).length, 0)} attached to cards`) : bad('Amal audio ideas', String(aud.length));
  const kj = fs.readFileSync(path.join(root, 'js', 'rafiq-knowledge.js'), 'utf8');
  (/في \$\{rest\.length\} متشابهات تانية/.test(kj) && /const TOP = 2;/.test(kj) && /getAllConfusions/.test(kj) && /rk-page-groups-row/.test(kj))
    ? ok('UI: top 2 cards + one «في N متشابهات تانية…» button, user slips first, page button in the mushaf') : bad('groups UI', 'rafiq-knowledge.js');
} catch (e) { bad('29 Nov (f) groups', String(e.message || e)); }

// 29 نوفمبر (ج): ورش للقرآن كله + «اسمع الفرق» + الحفظ حفص بس
try {
  const wm = JSON.parse(fs.readFileSync(path.join(root, 'data', 'warsh', 'meta.json'), 'utf8')).meta;
  const files = Object.values(wm.files || {});
  const filesOk = files.length === 30 && files.every(f => { try { return fs.statSync(path.join(root, 'data', 'warsh', f.file)).size === f.bytes && f.bytes < 250000; } catch { return false; } });
  filesOk && wm.reviewed === false && (wm.missingAyahs || []).length === 0 ? ok('Warsh v2 data: 30 juz files, sizes match meta, not marked reviewed', `${files.reduce((a, f) => a + f.bytes, 0)} bytes`) : bad('Warsh v2 data', 'juz files / sizes / reviewed flag / missing ayahs');
  const am = JSON.parse(fs.readFileSync(path.join(root, 'data', 'warsh-audio', 'meta.json'), 'utf8'));
  Object.values(am.files.hafs).every(f => fs.existsSync(path.join(root, 'data', 'warsh-audio', f.file))) && am.warsh.wordLevel === false ? ok('Warsh listen timings present (Hafs word-level, Warsh whole ayah)', String(am.stats.timed)) : bad('Warsh listen timings', 'files missing');
  const me = fs.readFileSync(path.join(root, 'js', 'memorization-engine.js'), 'utf8');
  /function hifzReciter\(/.test(me) && /HIFZ_DEFAULT_FOLDER = 'Husary_128kbps'/.test(me) ? ok('Memorization = Hafs only, Al-Husary default') : bad('Memorization reciter', 'hifzReciter / Husary default missing');
} catch (e) { bad('29 Nov (c) Warsh', String(e.message || e)); }

try { execFileSync('node',[path.join(root,'tools','stamp.mjs'),'--check'],{stdio:'inherit',cwd:root}); }
catch { bad('asset version stamps out of date','run: node tools/stamp.mjs'); }

if(fail.length){process.exitCode=1;console.error(`\n${fail.length} checks failed.`)}else{console.log('\nAll preflight checks passed.')}
