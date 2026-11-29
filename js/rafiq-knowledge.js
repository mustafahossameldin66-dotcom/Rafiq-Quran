/* رفيق القرآن — المعرفة في سياقها (29 نوفمبر):
   ضوابط المتشابهات من الكتب + أحكام التجويد (حفص) + «اسمع الحكم» + أصول ورش من «الدرر اللوامع» + اختبار قصير.
   كل النصوص منقولة من مصادرها (data/knowledge، data/tajweed) — التطبيق مش بيطلّع أحكام من عنده.
   هادي: علامة واحدة (خط منقّط خفيف تحت كلمات الضابط)، وكل حاجة مقفولة لحد ما تفتحها. */
(() => {
  'use strict';
  const BASE = 'data/knowledge/';
  const BADGE = 'لسه محتاج مراجعة شيخ مُجاز';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const getJSON = async url => { const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  const surahName = s => (window.RAFIQ_API?.quran || window.RAFIQ_QURAN || []).find?.(x => Number(x.s) === Number(s))?.name || '';

  /* ── data ── */
  let idx = null, idxP = null;
  const files = {};
  function loadIndex() {
    if (idx) return Promise.resolve(idx);
    idxP = idxP || getJSON(BASE + 'index.json').then(d => (idx = d)).catch(e => { idxP = null; throw e; });
    return idxP;
  }
  async function file(key) {
    await loadIndex();
    if (!files[key]) {
      const f = idx.files[key];
      files[key] = getJSON(BASE + f.file + '?v=' + f.v).catch(e => { delete files[key]; throw e; });
    }
    return files[key];
  }
  /* البنود متقسّمة ملفات صغيرة (mut-NN.json) — بيتحمّل بس اللي محتاجينه */
  const shardP = {};
  async function getItems(ids) {
    await loadIndex();
    const need = [...new Set(ids.map(id => idx.shard?.[id]).filter(n => n != null))];
    const out = {};
    await Promise.all(need.map(async n => {
      const f = idx.files.mutShards[n];
      shardP[n] = shardP[n] || getJSON(BASE + f.file + '?v=' + f.v).catch(e => { delete shardP[n]; throw e; });
      Object.assign(out, (await shardP[n]).items);
    }));
    return out;
  }
  /* الأسئلة متقسّمة: ملف لكل جزء (quiz-jNN) + ملف عام (أسئلة مش مربوطة بآية، زي أبيات التحفة) */
  const quizP = {};
  async function quizzes(keys) {
    await loadIndex();
    const lists = await Promise.all(keys.filter(k => idx.files.quizzes[k]).map(k => {
      const f = idx.files.quizzes[k];
      quizP[k] = quizP[k] || getJSON(BASE + f.file + '?v=' + f.v).catch(e => { delete quizP[k]; throw e; });
      return quizP[k];
    }));
    return lists.flatMap(l => l.questions);
  }
  let quizScope = '';  // '' = القرآن كله، 'j5' = جزء، 's19' = سورة
  const JUZ_NAMES = n => `الجزء ${n}`;
  function scopeCounts(scope) {
    const c = idx.counts || {};
    if (!scope) return c.quizByGroup || {};
    if (scope[0] === 'j') return c.quizByJuz?.[scope.slice(1)] || {};
    return c.quizBySurah?.[scope.slice(1)] || {};
  }
  function scopeLabel(scope) { return !scope ? 'القرآن كله' : scope[0] === 'j' ? JUZ_NAMES(scope.slice(1)) : `سورة ${surahName(scope.slice(1))}`; }
  function surahJuzList(sNo) {  // الأجزاء اللي فيها السورة (محسوبة وقت البناء من صفحات المصحف)
    return idx.counts?.surahJuz?.[sNo] || Array.from({ length: 30 }, (_, i) => i + 1);
  }
  function scopeFiles(scope, needGeneral) {
    const pad = n => 'j' + String(n).padStart(2, '0');
    let js;
    if (!scope) js = shuffle(Array.from({ length: 30 }, (_, i) => i + 1)).slice(0, 4);  // القرآن كله: 4 أجزاء عشوائي كل جلسة (خفيف على الموبايل)
    else if (scope[0] === 'j') js = [Number(scope.slice(1))];
    else js = surahJuzList(Number(scope.slice(1)));
    return [...js.map(pad), ...(needGeneral && !scope ? ['general'] : [])];
  }
  const inScope = (q, scope) => !scope || (scope[0] === 'j' ? q.j === Number(scope.slice(1)) : q.s === Number(scope.slice(1)));
  const norm = t => String(t || '').replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '').replace(/[ٱأإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
  let tajP = null; const tajJuz = {};
  const tajRules = () => (tajP = tajP || getJSON('data/tajweed/rules.json').catch(e => { tajP = null; throw e; }));
  async function tajForAyah(s, a) {
    const r = await tajRules();
    const j = window.RAFIQ_QURAN_INDEX?.juzForAyah?.(s, a) || 1;
    const f = r.files[j]; if (!f) return [];
    tajJuz[j] = tajJuz[j] || getJSON('data/tajweed/' + f.file + '?v=' + f.v).catch(e => { delete tajJuz[j]; throw e; });
    const d = await tajJuz[j];
    return d[`${s}:${a}`] || [];
  }
  /* علامات الضوابط على الكلمات (mut) بقت جوه ملفات الأجزاء grp-jNN — بتتحمّل مع الجزء */
  const mutCache = {};
  const mutForAyah = (s, a) => (mutCache[`${s}:${a}`] || []);
  let akSet = null;
  const hasAk = (s, a) => { if (!idx) return false; akSet = akSet || new Set(String(idx.ak || '').split(',')); return akSet.has(`${s}:${a}`); };
  /* ملاحظات الربط من دروس أ. أمل ثابت (data/knowledge/notes-amal.json، بيتحمّل لما يتطلب بس) */
  const notesForAyah = (s, a) => (idx?.notes?.[`${s}:${a}`] || []);
  async function getNotes(ids) { if (!ids.length || !idx?.files?.notes) return []; const d = await file('notes'); return ids.map(id => d.notes[id] && { id, ...d.notes[id] }).filter(Boolean); }
  const hasAyahKnowledge = (s, a) => hasAk(s, a) || mutForAyah(s, a).length > 0 || notesForAyah(s, a).length > 0;
  function itemsForAyah(s, a) { const seen = new Set(); return mutForAyah(s, a).map(e => e[0]).filter(id => !seen.has(id) && seen.add(id)); }
  const cmp = (x, y) => (x.s - y.s) || (x.a - y.a);
  function notesForRange(start, end) {
    if (!idx?.notes) return [];
    const out = [];
    for (const k of Object.keys(idx.notes)) {
      const [s, a] = k.split(':').map(Number);
      if (cmp({ s, a }, start) < 0 || cmp({ s, a }, end) > 0) continue;
      for (const id of idx.notes[k]) out.push({ id, s, a });
    }
    return out.sort((x, y) => cmp(x, y));
  }
  function itemsForRange(start, end) {
    if (!idx) return [];
    const out = []; const seen = new Set();
    for (const k of Object.keys(mutCache)) {
      const [s, a] = k.split(':').map(Number);
      if (cmp({ s, a }, start) < 0 || cmp({ s, a }, end) > 0) continue;
      for (const e of mutCache[k]) if (!seen.has(e[0])) { seen.add(e[0]); out.push({ id: e[0], s, a }); }
    }
    return out.sort((x, y) => cmp(x, y));
  }

  /* ── sheet (bottom sheet + زرار الرجوع يقفلها) ── */
  let sheetHist = false;
  function closeSheet(fromBack) {
    stopAudio();
    const el = document.getElementById('rkSheet'); if (!el) return;
    el.remove();
    if (sheetHist && !fromBack) { sheetHist = false; window.removeEventListener('popstate', onSheetBack); try { if (history.state?.rkSheet) history.back(); } catch {} }
  }
  function onSheetBack() { sheetHist = false; closeSheet(true); }
  function sheet(title, html, { kicker = '' } = {}) {
    stopAudio();
    let el = document.getElementById('rkSheet');
    if (!el) {
      el = document.createElement('div');
      el.id = 'rkSheet'; el.className = 'rk-sheet';
      el.innerHTML = '<div class="rk-sheet-backdrop"></div><div class="rk-sheet-card" role="dialog" aria-modal="true"><div class="rk-sheet-head"><div><small class="rk-kicker"></small><h3 class="rk-title"></h3></div><button type="button" class="rk-close" aria-label="قفل">✕</button></div><div class="rk-body"></div></div>';
      document.body.appendChild(el);
      el.querySelector('.rk-close').onclick = () => closeSheet();
      el.querySelector('.rk-sheet-backdrop').onclick = () => closeSheet();
      if (!sheetHist) { try { history.pushState({ rkSheet: 1 }, ''); sheetHist = true; window.addEventListener('popstate', onSheetBack, { once: true }); } catch {} }
    }
    el.querySelector('.rk-kicker').textContent = kicker;
    el.querySelector('.rk-title').textContent = title;
    const body = el.querySelector('.rk-body'); body.innerHTML = html; body.scrollTop = 0;
    wire(body);
    return body;
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.getElementById('rkSheet')) closeSheet(); });

  /* ── shared bits ── */
  const posChip = (p, cur) => {
    const [s, a] = String(p.ref).split(':');
    const here = cur && cur === p.ref;
    return `<button type="button" class="rk-pos${here ? ' is-here' : ''}" data-rk-go="${esc(p.ref)}"${p.words ? ` data-rk-w="${esc(p.words.join('-'))}"` : ''}>${esc(p.surah || p.surah_name || surahName(s))} ${esc(a)}${p.page ? ` · ص ${esc(p.page)}` : ''}${here ? ' · هنا' : ''}</button>`;
  };
  const srcLink = (s) => s?.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name || 'المصدر')}</a>` : esc(s?.name || '');
  const reviewTag = '<span class="rk-tag rk-review">قيد المراجعة</span>';
  function sourcesHtml(item) {
    const out = [];
    for (const s of item.sources || []) {
      const fb = /facebook/.test(String(s.url || '')) || /secondhand/.test(String(s.type || ''));
      let line = fb ? `منقول عن ${srcLink({ ...s, name: String(s.name || '').replace(/^منقول\s*(عن)?\s*/, '') || 'منشور'})}` : srcLink(s);
      if (s.locator) line += ` — ${esc(s.locator)}`;
      if (s.unnamed) line += ' <span class="rk-tag">المصدر غير منسوب لمؤلف</span>';
      let extra = '';
      if (Array.isArray(s.verses) && s.verses.length) extra += `<div class="rk-verses">${s.verses.map(v => `<p>${v.n ? `<small>${esc(v.n)}</small> ` : ''}${esc(v.text)}</p>`).join('')}</div>`;
      if (s.quote) extra += `<blockquote class="rk-quote">${esc(s.quote)}</blockquote>`;
      out.push(`<li>${line}${extra}</li>`);
    }
    return out.length ? `<ul class="rk-sources">${out.join('')}</ul>` : '';
  }
  function itemHtml(it, cur) {
    const tags = [it.unsourced ? '<span class="rk-tag">المصدر غير منسوب لمؤلف</span>' : '', it.review ? reviewTag : ''].join('');
    return `<article class="rk-item" data-rk-item="${esc(it.id)}">
      ${tags ? `<div class="rk-tags">${tags}</div>` : ''}
      ${it.mnemonic ? `<p class="rk-mnemonic"><b>التذكرة:</b> ${esc(it.mnemonic)}</p>` : ''}
      ${it.see ? `<p class="rk-see">${esc(it.see)}</p>` : ''}
      ${it.rule ? `<p class="rk-rule">${esc(it.rule)}</p>` : ''}
      ${(it.variants || []).map(v => `<div class="rk-variant"><p class="rk-variant-label">«${esc(v.label)}»${v.count != null ? ` <small>(${esc(v.count)} ${v.count === 1 ? 'موضع' : 'مواضع'})</small>` : ''}</p><div class="rk-positions">${(v.positions || []).map(p => posChip(p, cur)).join('')}</div></div>`).join('')}
      ${it.note ? `<p class="rk-note">${esc(it.note)}</p>` : ''}
      <details class="rk-src-box"><summary>المصدر</summary>${sourcesHtml(it)}</details>
    </article>`;
  }

  function noteHtml(n, cur) {
    return `<article class="rk-item rk-note-item" data-rk-note="${esc(n.id)}">
      ${n.review ? `<div class="rk-tags">${reviewTag}</div>` : ''}
      <p class="rk-rule">${esc(n.idea)}</p>
      ${n.key ? `<p class="rk-mnemonic"><b>مفتاح الربط:</b> ${esc(n.key)}</p>` : ''}
      ${(n.pairs || []).length ? `<div class="rk-positions">${n.pairs.map(p => posChip(p, cur)).join('')}</div>` : ''}
      <p class="rk-note-src">${n.lesson ? `<a href="${esc(n.lesson)}" target="_blank" rel="noopener noreferrer">${esc(n.source || 'من دروس أ. أمل ثابت')}</a>` : esc(n.source || 'من دروس أ. أمل ثابت')} <small class="rk-muted">(ملخّص بصياغتنا · لينك الدرس تقريبي)</small></p>
    </article>`;
  }

  /* ── ضوابط المتشابهات ── */
  async function openItems(ids, { cur = '', title = 'ضوابط المتشابهات', noteIds = [] } = {}) {
    const body = sheet(title, '<p class="rk-muted">جارٍ التحميل…</p>', { kicker: ids.length ? 'من كتب المتشابهات' : 'تثبيت وتربيط' });
    try {
      const [items, notes] = await Promise.all([ids.length ? getItems(ids) : {}, getNotes(noteIds)]);
      const list = ids.map(id => items[id]).filter(Boolean);
      const notesBlock = notes.length ? `<details class="rk-fold rk-notes-fold"${list.length ? '' : ' open'}><summary>🔗 ربط من دروس أ. أمل ثابت (${notes.length})</summary>${notes.map(n => noteHtml(n, cur)).join('')}</details>` : '';
      body.innerHTML = (list.length === 1 ? `<h4 class="rk-item-title">${esc(list[0].title)}</h4>${itemHtml(list[0], cur)}` :
        list.map((it, i) => `<details class="rk-fold"${i === 0 && list.length <= 1 ? ' open' : ''}><summary>${esc(it.title)}</summary>${itemHtml(it, cur)}</details>`).join('')) + notesBlock +
        `<p class="rk-foot">الضوابط منقولة من مصادرها والعدد محسوب من نص المصحف · ⚠ ${BADGE}</p>
        <div class="rk-actions"><button type="button" class="btn" data-rk-quiz="mut">🧠 اختبر نفسك (10 أسئلة)</button></div>`;
      wire(body);
    } catch { body.innerHTML = offlineMsg(); }
  }
  const openAyah = (s, a) => openAyahGroups(s, a);
  async function openLibrary() {
    const body = sheet('ضوابط المتشابهات من الكتب', '<p class="rk-muted">جارٍ التحميل…</p>', { kicker: 'السخاوي · الكرماني · الزركشي وغيرهم' });
    try {
      const { items: list } = await file('mutList');
      body.innerHTML = `<input type="search" class="rk-search" placeholder="ابحث بكلمة أو سورة…" aria-label="بحث في الضوابط">
        <div class="rk-lib">${list.map(([id, title]) => `<button type="button" class="rk-lib-row" data-rk-open="${esc(id)}" data-q="${esc(norm(title))}">${esc(title)}</button>`).join('')}</div>
        <div class="rk-actions"><button type="button" class="btn" data-rk-quiz="mut">🧠 اختبر نفسك (10 أسئلة)</button></div>
        <p class="rk-foot">⚠ ${BADGE}</p>`;
      const inp = body.querySelector('.rk-search');
      inp.oninput = () => { const q = norm(inp.value.trim()); body.querySelectorAll('.rk-lib-row').forEach(b => { b.hidden = q && !b.dataset.q.includes(q); }); };
      wire(body);
    } catch { body.innerHTML = offlineMsg(); }
  }


  /* ── مجموعات المتشابهات (29 نوفمبر): كارت واحد لكل مجموعة ──
     الترتيب: لخبطاتك الأول («اتلخبطت مع…»)، بعدين الأشهر (عدد المصادر المستقلة — مصحف التبيان مابيتحسبش)،
     وبيظهر 1–2 بس + زرار واحد «في N متشابهات تانية في الصفحة دي ←» بيفتح الباقي في مكانه. البيانات per juz (grp-jNN). */
  const TYPE_FALLBACK = { add: 'زيادة/نقص كلمة', letter: 'حرف مختلف', order: 'تقديم وتأخير', end: 'آخر الآية', word: 'كلمة مختلفة', same: 'نفس اللفظ', single: 'لفظ في موضع واحد' };
  const LINE_KIND = { 'تذكرة': 'التذكرة', 'نظم': 'من النظم', 'نص': 'قال', 'ربط': 'مفتاح' };
  const juzOfPage = p => (p < 22 ? 1 : Math.min(30, Math.floor((p - 2) / 20) + 1));
  const grpP = {};
  async function grpJuz(j) {
    await loadIndex();
    const key = 'j' + String(j).padStart(2, '0');
    const f = idx.files.groups?.[key]; if (!f) return { pages: {}, groups: {}, types: TYPE_FALLBACK };
    grpP[key] = grpP[key] || getJSON(BASE + f.file + '?v=' + f.v).then(d => { Object.assign(mutCache, d.mut || {}); return d; }).catch(e => { delete grpP[key]; throw e; });
    return grpP[key];
  }
  const refKey = r => r.split(':').map(Number);
  const refCmp = (x, y) => { const [a, b] = refKey(x), [c, d] = refKey(y); return (a - c) || (b - d); };
  const pageOfAyah = (s, a) => window.RAFIQ_QURAN_INDEX?.pageForAyah?.(s, a) || null;
  function ayahWordsOf(s, a) {
    const q = window.RAFIQ_API?.quran || window.RAFIQ_QURAN || [];
    const su = q.find?.(x => Number(x.s) === Number(s)); const v = su?.verses?.find?.(x => Number(x.a) === Number(a));
    return v ? String(v.text).split(' ').filter(w => /[\u0621-\u064A\u0671]/.test(w)) : [];
  }
  function mySlips() {
    try { return (window.RAFIQ_MEM?.getAllConfusions?.() || []).filter(c => c && c.s && c.a); } catch { return []; }
  }
  const rank = g => [-(g._mine ? 1 : 0), -g.n, g.ln ? 0 : 1, g.r.length > 12 ? 1 : 0, g.t === 'single' ? 1 : 0];
  const rankCmp = (x, y) => { const a = rank(x), b = rank(y); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return refCmp(x.r[0], y.r[0]); };
  function markMine(list, slips, within) {
    for (const g of list) {
      g._mine = slips.some(c => { const a = `${c.s}:${c.a}`; const b = c.confusedWith ? `${c.confusedWith.s}:${c.confusedWith.a}` : null; return g.r.includes(a) && (!b || g.r.includes(b)) && within(a); });
    }
  }
  /* لخبطة مالهاش مجموعة: كارت صغير من الآيتين نفسهم (الفرق محسوب من النص) */
  function slipCards(slips, groups) {
    const out = [];
    for (const c of slips) {
      if (!c.confusedWith) continue;
      const a = `${c.s}:${c.a}`, b = `${c.confusedWith.s}:${c.confusedWith.a}`;
      if (groups.some(g => g.r.includes(a) && g.r.includes(b))) continue;
      if (out.some(g => g.r.includes(a) && g.r.includes(b))) continue;
      out.push({ id: 'slip-' + (c.id || a + '-' + b), r: [a, b], sh: [a, b], t: '', n: 0, _mine: true, _slip: true, src: [] });
    }
    return out;
  }
  function lcsDiff(A, B) {  // كلمات مش مشتركة في الآيتين (للخبطات اللي مالهاش مجموعة)
    const n = norm, a = A.map(n), b = B.map(n), m = a.length, k = b.length;
    const L = Array.from({ length: m + 1 }, () => new Array(k + 1).fill(0));
    for (let i = m - 1; i >= 0; i--) for (let j = k - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const da = new Set(), db = new Set(); let i = 0, j = 0;
    while (i < m && j < k) { if (a[i] === b[j]) { i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) da.add(i++); else db.add(j++); }
    while (i < m) da.add(i++); while (j < k) db.add(j++);
    return [da, db];
  }
  function ayahBox(ref, g, cur) {
    const [s, a] = refKey(ref);
    const ws = ayahWordsOf(s, a);
    let w = g.w?.[ref], d = new Set(g.d?.[ref] || []);
    if (g._slip) { w = [1, ws.length]; d = g._d?.[ref] || new Set(); }
    let text = '';
    if (ws.length) {
      const [w0, w1] = w || [1, ws.length];
      const part = ws.slice(w0 - 1, w1).map((x, i) => d.has(w0 + i) ? `<span class="rk-diff">${esc(x)}</span>` : esc(x)).join(' ');
      text = (w0 > 1 ? '… ' : '') + part + (w1 < ws.length ? ' …' : '');
    }
    return `<div class="rk-gayah"><button type="button" class="rk-pos${cur === ref ? ' is-here' : ''}" data-rk-go="${esc(ref)}">${esc(surahName(s))} ${a}${cur === ref ? ' · هنا' : ''}</button><p class="rk-gtext">${text}</p></div>`;
  }
  function cardHtml(g, types, cur, notesById) {
    if (g._slip) {
      const [r1, r2] = g.r; const [s1, a1] = refKey(r1), [s2, a2] = refKey(r2);
      const [da, db] = lcsDiff(ayahWordsOf(s1, a1), ayahWordsOf(s2, a2));
      g._d = { [r1]: new Set([...da].map(i => i + 1)), [r2]: new Set([...db].map(i => i + 1)) };
    }
    const shown = (g.sh || g.r).slice();
    if (cur && shown.includes(cur)) { shown.splice(shown.indexOf(cur), 1); shown.unshift(cur); }
    const vis = shown.slice(0, 3);
    const more = g.r.length - vis.length;
    const tags = [g._mine ? '<span class="rk-tag rk-mine">اتلخبطت هنا قبل كده</span>' : '',
      g.t ? `<span class="rk-tag rk-type">${esc(types[g.t] || TYPE_FALLBACK[g.t] || 'كلمة مختلفة')}</span>` : '',
      g._slip ? '' : `<span class="rk-tag rk-lvl-${g.b ? 1 : 0}">${g.b ? 'أساسي' : 'تفاصيل'}</span>`].join('');
    const ln = g.ln ? `<p class="rk-gline"><b>${esc(LINE_KIND[g.ln.k] || 'الضابط')}:</b> ${esc(g.ln.x)} <small>— ${esc(g.ln.s)}</small>${g.ln.r ? ' ' + reviewTag : ''}</p>` : '';
    const am = (g.am || []).map(id => notesById[id]).filter(Boolean);
    const srcN = (g.src || []).length + (am.length && !(g.src || []).some(x => /أمل ثابت/.test(x.l)) ? 1 : 0);
    const srcs = (g.src || []).map(x => `<li>${x.u ? `<a href="${esc(x.u)}" target="_blank" rel="noopener noreferrer">${esc(x.l)}</a>` : esc(x.l)}${x.c ? ` <small>(${x.c})</small>` : ''}${x.r ? ' ' + reviewTag : ''}${x.t ? ' <small class="rk-muted">(مابيتحسبش في الشهرة)</small>' : ''}</li>`).join('');
    const amHtml = am.map(n => `<li><span class="rk-gnote">${esc(n.idea)}</span>${n.review ? ' ' + reviewTag : ''} <small>— ${n.lesson ? `<a href="${esc(n.lesson)}" target="_blank" rel="noopener noreferrer">من دروس أ. أمل ثابت</a>` : 'من دروس أ. أمل ثابت'}${n.detail ? ` · ${esc(n.detail)}` : ''} <span class="rk-muted">(ملخّص بصياغتنا)</span></small></li>`).join('');
    const box = g._slip ? '<p class="rk-foot">من لخبطاتك المسجّلة («اتلخبطت مع…») — الفرق محسوب من نص المصحف.</p>' :
      `<details class="rk-src-box"><summary>المصادر (${srcN})</summary><ul class="rk-sources">${srcs}${amHtml}</ul>${(g.it || []).length ? `<div class="rk-actions"><button type="button" class="btn" data-rk-items="${esc(g.it.join(','))}" data-rk-cur="${esc(cur || '')}">كل التفاصيل ←</button></div>` : ''}</details>`;
    return `<article class="rk-gcard${g._mine ? ' is-mine' : ''}" data-rk-g="${esc(g.id)}">
      <div class="rk-gtags">${tags}</div>
      <div class="rk-gayahs">${vis.map(r => ayahBox(r, g, cur)).join('')}</div>
      ${more > 0 ? `<p class="rk-gmore-pos">+ ${more} ${more <= 10 ? 'مواضع' : 'موضع'} تانية: ${g.r.filter(r => !vis.includes(r)).slice(0, 12).map(r => { const [s, a] = refKey(r); return `<button type="button" class="rk-pos" data-rk-go="${esc(r)}">${esc(surahName(s))} ${a}</button>`; }).join(' ')}${more > 12 ? ' …' : ''}</p>` : ''}
      ${ln}${box}</article>`;
  }
  async function notesMap(list) {
    const ids = [...new Set(list.flatMap(g => g.am || []))];
    const ns = await getNotes(ids).catch(() => []);
    return Object.fromEntries(ns.map(n => [n.id, n]));
  }
  /* بلوك واحد: أول TOP كروت + زرار «في N متشابهات تانية …» */
  const TOP = 2;
  async function blockHtml(list, types, cur, where) {
    const notesById = await notesMap(list);
    const top = list.slice(0, TOP), rest = list.slice(TOP);
    const label = where === 'ayah' ? 'في الآية دي' : 'في الصفحة دي';
    return { html: `<div class="rk-gblock">${top.map(g => cardHtml(g, types, cur, notesById)).join('')}
      ${rest.length ? `<button type="button" class="rk-gmore" data-rk-gmore>في ${rest.length} متشابهات تانية ${label} ←</button><div class="rk-gmore-list" hidden></div>` : ''}</div>`,
      rest, notesById };
  }
  function wireBlock(root, rest, types, cur, notesById) {
    wire(root);
    root.querySelectorAll('[data-rk-items]').forEach(b => { b.onclick = () => openItems(b.dataset.rkItems.split(','), { cur: b.dataset.rkCur || '' }); });
    const mb = root.querySelector('[data-rk-gmore]');
    if (mb) mb.onclick = () => {
      const box = mb.nextElementSibling; box.innerHTML = rest.map(g => cardHtml(g, types, cur, notesById)).join(''); box.hidden = false; mb.remove();
      wire(box); box.querySelectorAll('[data-rk-items]').forEach(b => { b.onclick = () => openItems(b.dataset.rkItems.split(','), { cur: b.dataset.rkCur || '' }); });
    };
  }
  async function groupsForRange(start, end) {
    const inR = r => { const [s, a] = refKey(r); return cmp({ s, a }, start) >= 0 && cmp({ s, a }, end) <= 0; };
    const j0 = window.RAFIQ_QURAN_INDEX?.juzForAyah?.(start.s, start.a) || 1, j1 = window.RAFIQ_QURAN_INDEX?.juzForAyah?.(end.s, end.a) || j0;
    const out = new Map(); let types = TYPE_FALLBACK;
    for (let j = j0; j <= j1; j++) {
      const d = await grpJuz(j); types = d.types || types;
      for (const [id, g] of Object.entries(d.groups)) if (!out.has(id) && g.r.some(inR)) out.set(id, { id, ...g });
    }
    const slips = mySlips().filter(c => inR(`${c.s}:${c.a}`));
    const list = [...out.values()];
    markMine(list, slips, inR);
    const all = [...slipCards(slips, list), ...list].sort(rankCmp);
    return { list: all, types };
  }
  async function groupsForPage(p) {
    const d = await grpJuz(juzOfPage(p));
    const list = (d.pages[p] || []).map(id => ({ id, ...d.groups[id] }));
    const meta = window.RAFIQ_QURAN_INDEX?.pageMeta?.(p);
    const inR = meta ? (r => { const [s, a] = refKey(r); return cmp({ s, a }, meta.start) >= 0 && cmp({ s, a }, meta.end) <= 0; }) : (() => true);
    const slips = mySlips().filter(c => inR(`${c.s}:${c.a}`));
    markMine(list, slips, inR);
    return { list: [...slipCards(slips, list), ...list].sort(rankCmp), types: d.types || TYPE_FALLBACK };
  }
  async function groupsForAyah(s, a) {
    const ref = `${s}:${a}`;
    const j = window.RAFIQ_QURAN_INDEX?.juzForAyah?.(s, a) || juzOfPage(pageOfAyah(s, a) || 1);
    const d = await grpJuz(j);
    const list = Object.entries(d.groups).filter(([, g]) => g.r.includes(ref)).map(([id, g]) => ({ id, ...g }));
    const slips = mySlips().filter(c => `${c.s}:${c.a}` === ref || (c.confusedWith && `${c.confusedWith.s}:${c.confusedWith.a}` === ref));
    markMine(list, slips, () => true);
    return { list: [...slipCards(slips, list), ...list].sort(rankCmp), types: d.types || TYPE_FALLBACK };
  }
  async function openPageGroups(p) {
    p = Number(p) || window.RAFIQ_MUSHAF?.currentPage?.()?.page || 1;
    const body = sheet(`متشابهات صفحة ${p}`, '<p class="rk-muted">جارٍ التحميل…</p>', { kicker: 'الأشهر الأول · لخبطاتك قبل أي حاجة' });
    try {
      const { list, types } = await groupsForPage(p);
      if (!list.length) { body.innerHTML = '<p class="rk-muted">مفيش متشابهات مسجّلة للصفحة دي.</p>'; return; }
      const { html, rest, notesById } = await blockHtml(list, types, '', 'page');
      body.innerHTML = html + `<p class="rk-foot">الكلمة المختلفة محسوبة من نص المصحف · «أساسي» = ذكره مصدرين مستقلين أو أكتر · ⚠ ${BADGE}</p>`;
      wireBlock(body, rest, types, '', notesById);
    } catch { body.innerHTML = offlineMsg(); }
  }
  async function openAyahGroups(s, a) {
    const cur = `${s}:${a}`;
    const body = sheet(`متشابهات ${surahName(s)} ${a}`, '<p class="rk-muted">جارٍ التحميل…</p>', { kicker: 'الأشهر الأول · لخبطاتك قبل أي حاجة' });
    try {
      await loadIndex();
      const [{ list, types }, notes] = await Promise.all([groupsForAyah(s, a), getNotes(notesForAyah(s, a)).catch(() => [])]);
      const inCards = new Set(list.flatMap(g => g.am || []));
      const loose = notes.filter(n => !inCards.has(n.id));
      let html = '';
      if (list.length) { const b = await blockHtml(list, types, cur, 'ayah'); html = b.html; body._rk = b; }
      const notesBlock = loose.length ? `<details class="rk-fold rk-notes-fold"${list.length ? '' : ' open'}><summary>🔗 ربط من دروس أ. أمل ثابت (${loose.length})</summary>${loose.map(n => noteHtml(n, cur)).join('')}</details>` : '';
      if (!html && !notesBlock) {
        // احتياطي: بنود مالهاش مجموعة (نادر) → العرض القديم
        await grpJuz(window.RAFIQ_QURAN_INDEX?.juzForAyah?.(s, a) || 1).catch(() => {});
        const ids = itemsForAyah(s, a); if (ids.length) return openItems(ids, { cur, title: `ضوابط ${surahName(s)} ${a}` });
        body.innerHTML = '<p class="rk-muted">مفيش ضوابط مسجّلة للآية دي.</p>'; return;
      }
      body.innerHTML = html + notesBlock + `<p class="rk-foot">الكلمة المختلفة محسوبة من نص المصحف · «أساسي» = ذكره مصدرين مستقلين أو أكتر · ⚠ ${BADGE}</p>
        <div class="rk-actions"><button type="button" class="btn" data-rk-quiz="mut">🧠 اختبر نفسك (10 أسئلة)</button></div>`;
      const b = body._rk; wireBlock(body, b?.rest || [], types, cur, b?.notesById || {});
    } catch { body.innerHTML = offlineMsg(); }
  }
  /* زرار واحد في شريط أزرار الصفحة: «📌 متشابهات الصفحة (N)» */
  function addPageButton() {
    // تحت الصفحة (مش في شريط الأزرار): سطر هادي واحد، عشان أزرار المصحف تفضل زي ما هي
    const verses = document.getElementById('mushafVerses'); if (!verses || !idx?.gp) return;
    let bar = document.getElementById('rkPageGroupsRow');
    if (!bar) { bar = document.createElement('div'); bar.id = 'rkPageGroupsRow'; bar.className = 'rk-page-groups-row'; verses.after(bar); }
    const p = window.RAFIQ_MUSHAF?.currentPage?.()?.page; if (!p) return;
    let b = bar.querySelector('.rk-page-groups-btn');
    const n = idx.gp[p] || 0;
    if (!n) { b?.remove(); return; }
    if (!b) { b = document.createElement('button'); b.type = 'button'; b.className = 'rk-page-groups-btn'; bar.appendChild(b); b.onclick = () => openPageGroups(window.RAFIQ_MUSHAF?.currentPage?.()?.page); }
    b.textContent = `📌 متشابهات الصفحة دي (${n}) ←`;
  }

  /* ── أحكام التجويد (حفص) + «اسمع الحكم» ── */
  let audio = null, stopTimer = null;
  function stopAudio() { clearInterval(stopTimer); stopTimer = null; if (audio) { try { audio.pause(); } catch {} audio = null; } document.querySelectorAll('.rk-play.is-playing').forEach(b => { b.classList.remove('is-playing'); b.textContent = '▶ اسمع'; }); }
  async function playClip(btn, ex) {
    const status = btn.closest('.rk-ex')?.querySelector('.rk-ex-status');
    const say = t => { if (status) status.textContent = t; };
    if (btn.classList.contains('is-playing')) { stopAudio(); return; }
    stopAudio();
    if (navigator.onLine === false) { say('الصوت محتاج نت'); return; }
    const r = await tajRules();
    const pad = r.audio?.padMs ?? 150;
    const url = String(r.audio.url).replace('SSSAAA', String(ex.s).padStart(3, '0') + String(ex.a).padStart(3, '0'));
    const a = new Audio(); audio = a; a.preload = 'auto'; a.src = url;
    const startS = Math.max(0, (ex.clip[0] - pad) / 1000), endS = (ex.clip[1] + pad) / 1000;
    btn.classList.add('is-playing'); btn.textContent = '■ إيقاف'; say('');
    a.addEventListener('error', () => { if (audio === a) { stopAudio(); say('التسجيل ده مش متاح دلوقتي'); } });
    a.addEventListener('loadedmetadata', () => { try { a.currentTime = startS; } catch {} });
    if (a.readyState >= 1) { try { a.currentTime = startS; } catch {} }
    a.dataset && (a.dataset.rkEnd = String(endS));
    a.addEventListener('ended', () => { if (audio === a) stopAudio(); });
    stopTimer = setInterval(() => { if (audio !== a) return; if (a.currentTime >= endS) stopAudio(); }, 40);
    try { await a.play(); } catch { if (audio === a) { stopAudio(); say('التسجيل ده مش متاح دلوقتي'); } }
  }
  const tuhfaHtml = r => (r.tuhfa || []).length ? `<div class="rk-verses rk-tuhfa"><small>من تحفة الأطفال</small>${r.tuhfa.map(v => `<p><small>${esc(v.n)}</small> ${esc(v.shatr1)} … ${esc(v.shatr2)}</p>`).join('')}</div>` : '';
  async function openRule(id) {
    const body = sheet('أحكام التجويد', '<p class="rk-muted">جارٍ التحميل…</p>', { kicker: 'حفص عن عاصم' });
    try {
      const r = await tajRules();
      const rule = r.rules.find(x => x.id === id);
      if (!rule) { body.innerHTML = '<p class="rk-muted">الحكم ده مش موجود.</p>'; return; }
      const exs = rule.examples || [];
      body.closest('.rk-sheet-card').querySelector('.rk-title').textContent = rule.name;
      body.innerHTML = `<p class="rk-kick2">${esc(rule.group || '')}</p>
        ${rule.summary ? `<p class="rk-rule">${esc(rule.summary)}</p>` : ''}
        ${rule.letters ? `<p><b>الحروف:</b> ${esc(rule.letters)}</p>` : ''}
        ${rule.mnemonic ? `<p class="rk-mnemonic"><b>الرمز:</b> ${esc(rule.mnemonic)}</p>` : ''}
        ${tuhfaHtml(rule)}
        ${rule.jazariyya ? `<div class="rk-verses"><small>من الجزرية</small>${[].concat(rule.jazariyya).map(v => `<p>${esc(typeof v === 'string' ? v : (v.text || ((v.shatr1 || '') + ' … ' + (v.shatr2 || ''))))}</p>`).join('')}</div>` : ''}
        <section class="rk-examples" aria-label="اسمع الحكم"><h4>🎧 اسمع الحكم</h4>
        ${exs.length ? exs.map((e, i) => `<div class="rk-ex"><span class="rk-ex-word">${esc(e.text)}</span><button type="button" class="rk-pos" data-rk-go="${e.s}:${e.a}" data-rk-w="${e.w}-${e.w2 || e.w}">${esc(surahName(e.s))} ${e.a}${e.page ? ` · ص ${e.page}` : ''}</button><button type="button" class="rk-play" data-rk-ex="${i}">▶ اسمع</button><small class="rk-ex-status" role="status"></small></div>`).join('')
          : '<p class="rk-muted">مفيش أمثلة موسومة من المصدر للحكم ده لسه — بنعرض التعريف والأبيات بس.</p>'}
        ${exs.length ? `<p class="rk-foot">الصوت: ${esc(r.audio?.name || '')} · مقطع الكلمة بس (أونلاين)</p>` : ''}</section>
        <details class="rk-src-box"><summary>المصدر</summary><ul class="rk-sources"><li>${srcLink(rule.source)}</li><li>الأمثلة من وسوم ${srcLink(r.tags)} (${esc(r.tags?.license || '')}) — ${esc(r.tags?.note || '')}</li><li>توقيت الكلمات: ${esc(r.audio?.segments || '')}</li></ul></details>
        <p class="rk-foot">⚠ ${BADGE}</p>
        <div class="rk-actions"><button type="button" class="btn" data-rk-tajlib>كل الأحكام</button><button type="button" class="btn" data-rk-quiz="taj">🧠 اختبار تجويد</button></div>`;
      wire(body);
      body.querySelectorAll('[data-rk-ex]').forEach(b => { b.onclick = e => { e.stopPropagation(); playClip(b, exs[Number(b.dataset.rkEx)]); }; });
    } catch { body.innerHTML = offlineMsg(); }
  }
  async function openTajweedLibrary() {
    const body = sheet('مكتبة التجويد', '<p class="rk-muted">جارٍ التحميل…</p>', { kicker: 'تحفة الأطفال · الجزرية · التمهيد' });
    try {
      const [r, t] = await Promise.all([tajRules(), file('tajweed')]);
      const groups = {}; r.rules.forEach(x => (groups[x.group] = groups[x.group] || []).push(x));
      const vv = vs => `<div class="rk-verses">${(vs || []).map(v => `<p>${v.n ? `<small>${esc(v.n)}</small> ` : ''}${esc(v.text)}</p>`).join('')}</div>`;
      const mk = t.makharij, sf = t.sifat, ra = t.ra, la = t.lahn;
      body.innerHTML = `
        <details class="rk-fold" open><summary>الأحكام (تحفة الأطفال) — ${r.rules.length}</summary>${Object.entries(groups).map(([g, rs]) => `<p class="rk-kick2">${esc(g)}</p><div class="rk-chips">${rs.map(x => `<button type="button" class="rk-chip" data-rk-rule="${esc(x.id)}">${esc(x.name)}${x.examples?.length ? ' 🎧' : ''}</button>`).join('')}</div>`).join('')}</details>
        <details class="rk-fold"><summary>مخارج الحروف (الجزرية)</summary>${vv(mk.verses)}${reviewTag} <small class="rk-muted">${esc(t.review.makharij)}</small>
          <ul class="rk-list">${mk.items.map(m => `<li><b>${esc(m.makhraj || m.area)}</b>: ${esc((m.letters || []).join(' '))}${m.verse ? `<div class="rk-verses"><p>${esc(m.verse)}</p></div>` : ''}</li>`).join('')}</ul><p class="rk-foot">${srcLink(mk.source)}</p></details>
        <details class="rk-fold"><summary>صفات الحروف (الجزرية)</summary>${vv(sf.verses)}
          <ul class="rk-list">${sf.items.map(x => `<li><b>${esc(x.sifa)}</b>${x.letters_mnemonic ? ` — «${esc(x.letters_mnemonic)}»` : ''}${x.opposite ? ` · ضدها: ${esc(x.opposite)}` : ''}</li>`).join('')}</ul>
          <details class="rk-fold"><summary>جدول صفات كل حرف ${reviewTag}</summary><table class="rk-table"><tbody>${Object.entries(sf.letter_sifat || {}).map(([l, ss]) => `<tr><th>${esc(l)}</th><td>${esc(ss.join('، '))}</td></tr>`).join('')}</tbody></table></details><p class="rk-foot">${srcLink(sf.source)}</p></details>
        <details class="rk-fold"><summary>${esc(ra.title || 'الراءات')}</summary>${vv(ra.jazariyya?.verses)}<p class="rk-foot">${srcLink(ra.jazariyya?.source)}</p>
          ${(ra.sharh || []).map(sh => `<div class="rk-sharh">${reviewTag}<p class="rk-foot">${srcLink(sh.source)}</p>${(sh.quotes || []).map(q => `<blockquote class="rk-quote">${esc(q)}</blockquote>`).join('')}</div>`).join('')}
          ${(ra.examples || []).length ? `<p class="rk-kick2">مواضع من المصحف</p>${ra.examples.map(e => `<div class="rk-variant"><p class="rk-variant-label">«${esc(e.word)}» <small>(${esc(e.count)})</small></p><div class="rk-positions">${(e.positions || []).slice(0, 12).map(p => posChip(p)).join('')}</div></div>`).join('')}` : ''}</details>
        <details class="rk-fold"><summary>${esc(la.title)}</summary><p class="rk-foot">${srcLink(la.source)}</p>${(la.quotes || []).map(q => `<blockquote class="rk-quote">${esc(q)}</blockquote>`).join('')}
          ${(la.examples_from_source || []).map(e => `<div class="rk-variant"><p class="rk-variant-label">${esc(e.type)}: ${esc(e.desc)}</p><div class="rk-positions">${(e.positions || []).map(p => posChip(p)).join('')}</div></div>`).join('')}
          ${(la.khafi_list || []).length ? `<p><b>من أمثلة اللحن الخفي:</b> ${esc(la.khafi_list.join('، '))}</p>` : ''}</details>
        <details class="rk-fold"><summary>أبواب الجزرية — ${t.jazariyya_sections.length}</summary>${t.jazariyya_sections.map(sec => `<details class="rk-fold"><summary>${esc(sec.section)}</summary>${vv(sec.verses)}</details>`).join('')}</details>
        <p class="rk-foot">النصوص منقولة حرفيًا من مصادرها · ⚠ ${BADGE}</p>
        <div class="rk-actions"><button type="button" class="btn" data-rk-quiz="taj">🧠 اختبار تجويد (10 أسئلة)</button></div>`;
      wire(body);
    } catch { body.innerHTML = offlineMsg(); }
  }

  /* ── أصول ورش من «الدرر اللوامع» (نص حرفي بس) ── */
  async function openWarshUsul() {
    const body = sheet('أصول ورش من الدرر اللوامع', '<p class="rk-muted">جارٍ التحميل…</p>', { kicker: 'ابن بري — نص المنظومة كما هو' });
    try {
      const w = await file('warshUsul');
      body.innerHTML = `<p class="rk-muted">${esc(w.policy || 'أبيات المنظومة كما هي، من غير شرح من التطبيق.')}</p>
        ${w.sections.map(sec => `<details class="rk-fold"><summary>${esc(sec.section)}</summary>
          <div class="rk-verses">${(sec.verses || []).map(v => `<p>${esc(v.text)}</p>`).join('')}</div>
          ${(sec.words_named_in_poem || []).map(wd => `<div class="rk-variant"><p class="rk-variant-label">«${esc(wd.word_named_in_poem)}» <small>— ذكرها الناظم · مواضعها في نص حفص (${esc(wd.count_in_hafs_text ?? wd.positions?.length ?? 0)})</small></p><div class="rk-positions">${(wd.positions || []).slice(0, 12).map(p => posChip(p)).join('')}${(wd.positions || []).length > 12 ? `<small class="rk-muted">+${wd.positions.length - 12}</small>` : ''}</div></div>`).join('')}
          <p class="rk-foot">${srcLink(sec.source)}</p></details>`).join('')}
        <p class="rk-foot">⚠ ${BADGE}</p>`;
      wire(body);
    } catch { body.innerHTML = offlineMsg(); }
  }

  /* ── الاختبار (10 أسئلة) ── */
  const GROUPS = { complete_ayah: 'أكمل الآية واذكر السورة', which_surah: 'في أي سورة؟', true_false: 'صح ولا غلط', complete_verse: 'أكمل البيت', ruling: 'ما حكم…؟', decode: 'فك الرمز' };
  const POOLS = { mut: ['complete_ayah', 'which_surah', 'true_false', 'decode'], taj: ['ruling', 'complete_verse'] };
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  async function openQuiz(pool = 'all', group = '') {
    const body = sheet('اختبر نفسك', '<p class="rk-muted">جارٍ التحميل…</p>', { kicker: `10 أسئلة · ${scopeLabel(quizScope)} · المصدر تحت كل إجابة` });
    try { await loadIndex(); } catch { body.innerHTML = offlineMsg(); return; }
    const allowed = POOLS[pool] || Object.keys(GROUPS);
    if (!group) {
      const counts = scopeCounts(quizScope);
      const opts = [['', 'القرآن كله'], ...Array.from({ length: 30 }, (_, i) => [`j${i + 1}`, JUZ_NAMES(i + 1)]), ...Array.from({ length: 114 }, (_, i) => [`s${i + 1}`, `${i + 1}. ${surahName(i + 1)}`])];
      const avail = allowed.filter(g => counts[g]);
      body.innerHTML = `<label class="rk-scope"><span>الأسئلة من:</span> <select class="rk-scope-select" aria-label="الأسئلة من سورة أو جزء">${opts.map(([v, l]) => `<option value="${v}"${v === quizScope ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <p class="rk-muted">اختار نوع الأسئلة:</p>
        ${avail.length ? `<div class="rk-chips">${avail.map(g => `<button type="button" class="rk-chip" data-rk-qg="${g}">${esc(GROUPS[g])} <small>(${counts[g]})</small></button>`).join('')}<button type="button" class="rk-chip" data-rk-qg="*">خليط</button></div>` : `<p class="rk-muted">مفيش أسئلة من النوع ده في ${esc(scopeLabel(quizScope))} لسه — جرّب سورة أو جزء تاني.</p>`}`;
      body.querySelector('.rk-scope-select').onchange = e => { quizScope = e.target.value; openQuiz(pool); };
      body.querySelectorAll('[data-rk-qg]').forEach(b => { b.onclick = () => openQuiz(pool, b.dataset.rkQg); });
      return;
    }
    const groupsUsed = group === '*' ? allowed : [group];
    const genNeeded = groupsUsed.some(g => idx.counts?.quizGeneral?.[g]);
    let pool0; try { pool0 = await quizzes(scopeFiles(quizScope, genNeeded)); } catch { body.innerHTML = offlineMsg(); return; }
    const qs = shuffle(pool0.filter(q => groupsUsed.includes(q.group) && inScope(q, quizScope))).slice(0, 10);
    if (!qs.length) { body.innerHTML = `<p class="rk-muted">مفيش أسئلة من النوع ده في ${esc(scopeLabel(quizScope))}.</p><div class="rk-actions"><button type="button" class="btn" data-rk-types>أنواع تانية</button></div>`; body.querySelector('[data-rk-types]').onclick = () => openQuiz(pool); return; }
    let i = 0, score = 0;
    const srcOf = q => [].concat(q.source || []).map(s => srcLink(s) + (s.locator ? ` — ${esc(s.locator)}` : '') + (s.quality && /غير مسمى/.test(s.quality) ? ' <span class="rk-tag">المصدر غير منسوب لمؤلف</span>' : '')).join('<br>');
    const show = () => {
      if (i >= qs.length) {
        body.innerHTML = `<div class="rk-quiz-done"><p class="rk-score">${score} / ${qs.length}</p><p class="rk-muted">${score === qs.length ? 'كله صح، ما شاء الله.' : 'راجع اللي فاتك وجرّب تاني وقت ما تحب.'}</p><div class="rk-actions"><button type="button" class="btn primary" data-rk-again>جولة تانية</button><button type="button" class="btn" data-rk-types>نوع تاني</button></div></div>`;
        body.querySelector('[data-rk-again]').onclick = () => openQuiz(pool, group);
        body.querySelector('[data-rk-types]').onclick = () => openQuiz(pool);
        return;
      }
      const q = qs[i];
      const choices = Array.isArray(q.choices) && q.choices.length ? shuffle(q.choices.slice()) : null;
      body.innerHTML = `<p class="rk-kick2">سؤال ${i + 1} من ${qs.length} · ${esc(GROUPS[q.group] || '')}</p>
        <p class="rk-q">${esc(q.prompt).replace(/\n/g, '<br>')}</p>
        ${choices ? `<div class="rk-choices">${choices.map(c => `<button type="button" class="rk-choice" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : '<div class="rk-actions"><button type="button" class="btn" data-rk-reveal>اظهر الإجابة</button></div>'}
        <div class="rk-answer" hidden><p><b>الإجابة:</b> ${esc(q.answer)}</p>${q.review ? reviewTag : ''}<p class="rk-foot">المصدر: ${srcOf(q)}</p>
          ${(q.positions || []).length ? `<div class="rk-positions">${q.positions.map(p => posChip(p)).join('')}</div>` : ''}
          <div class="rk-actions">${choices ? '' : '<button type="button" class="btn" data-self="1">عرفتها ✓</button><button type="button" class="btn" data-self="0">لأ</button>'}<button type="button" class="btn primary" data-rk-next${choices ? '' : ' hidden'}>التالي ←</button></div></div>`;
      const ans = body.querySelector('.rk-answer');
      const next = body.querySelector('[data-rk-next]');
      next.onclick = () => { i++; show(); };
      body.querySelectorAll('.rk-choice').forEach(b => { b.onclick = () => {
        if (!ans.hidden) return;
        const ok = b.dataset.c === q.answer; if (ok) score++;
        body.querySelectorAll('.rk-choice').forEach(x => { x.disabled = true; if (x.dataset.c === q.answer) x.classList.add('is-right'); });
        if (!ok) b.classList.add('is-wrong');
        ans.hidden = false;
      }; });
      const rv = body.querySelector('[data-rk-reveal]'); if (rv) rv.onclick = () => { rv.hidden = true; ans.hidden = false; };
      body.querySelectorAll('[data-self]').forEach(b => { b.onclick = () => { if (b.dataset.self === '1') score++; i++; show(); }; });
      wire(body);
    };
    show();
  }

  function offlineMsg() { return `<p class="rk-muted">${navigator.onLine === false ? 'البيانات دي لسه ماتحمّلتش على الجهاز — افتحها مرة وإنت متوصل بالنت.' : 'تعذّر تحميل البيانات دلوقتي.'}</p>`; }

  /* ── wiring: أي زرار جوه الشيت ── */
  function wire(root) {
    root.querySelectorAll('[data-rk-go]').forEach(b => { b.onclick = e => {
      e.stopPropagation();
      const [s, a] = b.dataset.rkGo.split(':').map(Number);
      closeSheet();
      if (document.body.dataset.view !== 'quran') (window.RAFIQ_APP?.go || window.RAFIQ_API?.go)?.('quran');
      window.RAFIQ_MUSHAF?.goToAyah?.(s, a, { select: true, scroll: true });
    }; });
    root.querySelectorAll('[data-rk-open]').forEach(b => { b.onclick = () => openItems([b.dataset.rkOpen]); });
    root.querySelectorAll('[data-rk-rule]').forEach(b => { b.onclick = () => openRule(b.dataset.rkRule); });
    root.querySelectorAll('[data-rk-quiz]').forEach(b => { b.onclick = () => openQuiz(b.dataset.rkQuiz); });
    root.querySelectorAll('[data-rk-tajlib]').forEach(b => { b.onclick = () => openTajweedLibrary(); });
  }

  /* ── في السياق: علامة على كلمات الضابط في صفحة المصحف ── */
  async function markPage() {
    const box = document.getElementById('mushafVerses'); if (!box || !idx) return;
    const cp = window.RAFIQ_MUSHAF?.currentPage?.();
    if (cp?.page) { try { await grpJuz(juzOfPage(cp.page)); } catch {} }
    box.querySelectorAll('.mushaf-word.rk-mut').forEach(el => el.classList.remove('rk-mut'));
    const seen = new Set();
    box.querySelectorAll('.mushaf-ayah[data-surah][data-ayah]').forEach(el => {
      const k = `${el.dataset.surah}:${el.dataset.ayah}`; if (seen.has(k)) return; seen.add(k);
      let marked = false;
      for (const e of mutCache[k] || []) {
        if (e.length < 4) continue;
        for (let w = e[2]; w <= e[3]; w++) box.querySelectorAll(`.mushaf-word[data-loc="${k}:${w}"]`).forEach(x => { x.classList.add('rk-mut'); marked = true; });
      }
      // ملاحظات الربط (من غير كلمات محددة) مابتتعلّمش على الكلمات عشان الدوسة على الآية تفضل تختارها؛
      // بتظهر من «📌 ضابط» في شريط الآية و«دراسة الآية» و«ضوابط الصفحة دي».
    });
  }
  function onPageTap(ev) {
    const w = ev.target.closest?.('.mushaf-word.rk-mut'); if (!w) return;
    const box = document.getElementById('mushafVerses');
    if (box?.classList.contains('mask-mode')) return;
    if (w.matches('.is-gharib-word,.is-red-mistake-word') || (window.RAFIQ_WARSH?.isOn?.() && w.matches('.warsh-farsh,.warsh-usul-word'))) return;
    const [s, a] = w.dataset.loc.split(':').map(Number);
    ev.preventDefault(); ev.stopPropagation();
    openAyah(s, a);
  }

  /* ── في لوحة «دراسة الآية» ── */
  async function decorateStudy(box, tab, s, a) {
    if (!box) return;
    box.querySelector('.rk-study')?.remove();
    // نداء أحدث (تبويب تاني/آية تانية) يلغي القديم لو لسه بيحمّل — عشان مايتحطّش قسمين أو قسم في المكان الغلط
    const tok = (box._rkTok = (box._rkTok || 0) + 1);
    const stale = () => tok !== box._rkTok;
    const wrap = document.createElement('section'); wrap.className = 'rk-study';
    if (tab === 'overview') {
      try { await loadIndex(); } catch { return; }
      if (stale()) return;
      let g = { list: [], types: TYPE_FALLBACK };
      try { g = await groupsForAyah(s, a); } catch {}
      if (stale()) return;
      const inCards = new Set(g.list.flatMap(x => x.am || []));
      const nids = notesForAyah(s, a).filter(id => !inCards.has(id));
      if (!g.list.length && !nids.length) return;
      const notes = await getNotes(nids).catch(() => []);
      const blk = g.list.length ? await blockHtml(g.list, g.types, `${s}:${a}`, 'ayah') : null;
      if (stale()) return;
      wrap.innerHTML = (blk ? `<p class="rk-gtitle"><b>📌 متشابهات الآية دي</b></p>${blk.html}` : '') +
        (notes.length ? `<details class="rk-fold rk-notes-fold"><summary>🔗 ربط من دروس أ. أمل ثابت (${notes.length})</summary>${notes.map(n => noteHtml(n, `${s}:${a}`)).join('')}</details>` : '');
      box.appendChild(wrap); wireBlock(wrap, blk?.rest || [], g.types, `${s}:${a}`, blk?.notesById || {});
      return;
    }
    if (tab === 'tajweed') {
      let tags = [], r = null;
      try { [r, tags] = await Promise.all([tajRules(), tajForAyah(s, a)]); } catch { tags = null; }
      if (stale()) return;
      const words = window.RAFIQ_MUSHAF?.ayahWords?.(s, a) || [];
      let html = '';
      if (tags === null) html = `<p class="rk-muted">${navigator.onLine === false ? 'أحكام الآية لسه ماتحمّلتش على الجهاز.' : 'تعذّر تحميل أحكام الآية.'}</p>`;
      else if (!tags.length) html = '<p class="rk-muted">مفيش أحكام موسومة للآية دي في المصدر.</p>';
      else {
        const by = new Map(); tags.forEach(([id, w]) => { if (!by.has(id)) by.set(id, []); if (!by.get(id).includes(w)) by.get(id).push(w); });
        html = [...by].map(([id, ws]) => { const rule = r.rules.find(x => x.id === id); if (!rule) return ''; const v = rule.tuhfa?.[rule.tuhfa.length - 1];
          return `<div class="rk-taj-row"><div><b>${esc(rule.name)}</b> <small class="rk-muted">في: ${esc(ws.slice(0, 4).map(w => words[w - 1] || '').filter(Boolean).join('، '))}</small>${v ? `<p class="rk-verse-line">${esc(v.shatr1)} … ${esc(v.shatr2)}</p>` : ''}</div><button type="button" class="rk-chip" data-rk-rule="${esc(id)}">${rule.examples?.length ? '🎧 اسمع الحكم' : 'الحكم'}</button></div>`; }).join('');
      }
      wrap.innerHTML = `<details class="rk-fold"><summary>أحكام الآية (تحفة الأطفال) + اسمع الحكم</summary>${html}<p class="rk-foot">الوسوم من cpfair/quran-tajweed (آلية، مش متراجعة) · ⚠ ${BADGE}</p><div class="rk-actions"><button type="button" class="btn" data-rk-tajlib>مكتبة التجويد</button><button type="button" class="btn" data-rk-quiz="taj">🧠 اختبار تجويد</button></div></details>`;
      box.appendChild(wrap); wire(wrap);
    }
  }

  /* ── «ضوابط الصفحة دي» قبل الحفظ الجديد في «النهارده» ── */
  async function fillRange(el) {
    if (!el) return;
    const [a1, a2] = String(el.dataset.rkRange || '').split('-');
    if (!a1 || !a2) return;
    const [s1, y1] = a1.split(':').map(Number), [s2, y2] = a2.split(':').map(Number);
    try { await loadIndex(); } catch { return; }
    const start = { s: s1, a: y1 }, end = { s: s2, a: y2 };
    const nlist = notesForRange(start, end);
    let g = { list: [], types: TYPE_FALLBACK };
    try { g = await groupsForRange(start, end); } catch {}
    const inCards = new Set(g.list.flatMap(x => x.am || []));
    const nl = nlist.filter(x => !inCards.has(x.id));
    if (!g.list.length && !nl.length) { el.hidden = true; return; }
    const notes = await getNotes(nl.map(x => x.id)).catch(() => []);
    let blk = null;
    if (g.list.length) blk = await blockHtml(g.list, g.types, '', 'page');
    el.innerHTML = (blk ? `<p class="rk-gtitle"><b>📌 متشابهات الصفحة دي</b> <small class="rk-muted">(الأشهر الأول)</small></p>${blk.html}` : '') +
      (notes.length ? `<details class="rk-fold rk-notes-fold"><summary>🔗 ربط الصفحة دي من دروس أ. أمل ثابت (${notes.length})</summary>${notes.map(n => noteHtml(n, `${nl.find(x => x.id === n.id)?.s}:${nl.find(x => x.id === n.id)?.a}`)).join('')}</details>` : '');
    el.hidden = false;
    wireBlock(el, blk?.rest || [], g.types, '', blk?.notesById || {});
  }

  /* ── لوحة ورش: «أصول ورش من الدرر اللوامع» ── */
  function addWarshUsulEntry() {
    const p = document.getElementById('warshPanel'); if (!p || p.querySelector('.rk-warsh-usul')) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'action rk-warsh-usul'; b.textContent = '📜 أصول ورش من الدرر اللوامع';
    b.onclick = () => openWarshUsul();
    (p.querySelector('.warsh-about') || p.lastElementChild)?.before(b);
  }

  function bindTap() { const b = document.getElementById('mushafVerses'); if (b && !b.dataset.rkTap) { b.dataset.rkTap = '1'; b.addEventListener('click', onPageTap, true); } }
  function init() {
    loadIndex().then(() => { markPage(); addPageButton(); }).catch(() => {});
    window.addEventListener('rafiq-mushaf-page-rendered', () => { if (idx) { markPage(); addPageButton(); } else loadIndex().then(() => { markPage(); addPageButton(); }).catch(() => {}); addWarshUsulEntry(); });
    window.addEventListener('rafiq-warsh-rendered', () => { markPage(); addWarshUsulEntry(); });
    bindTap();
    addWarshUsulEntry();
  }

  /* «المصادر والشكر» — بتتولّد وقت البناء من ملفات المحتوى (tools/build-credits.py) */
  async function openCredits() {
    const body = sheet('المصادر والشكر', '<p class="rk-muted">جارٍ التحميل…</p>', { kicker: 'نسبة الفضل لأهله' });
    let d; try { d = await getJSON('data/credits.json'); } catch { body.innerHTML = offlineMsg(); return; }
    const link = (u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${i === undefined ? 'الرابط' : 'رابط ' + (i + 1)}</a>`;
    const links = us => !us?.length ? '' : us.length === 1 ? ' · ' + link(us[0]) : ' · ' + us.map((u, i) => link(u, i)).join(' ');
    body.innerHTML = `<p class="rk-credits-intro">${esc(d.intro)}</p>
      ${d.groups.map(g => `<details class="rk-fold rk-credits-group" data-cg="${esc(g.id)}"${g.id === 'books' ? ' open' : ''}><summary>${esc(g.label)} <small>(${g.items.length})</small></summary><ul class="rk-credits">${g.items.map(i => `<li>${esc(i.name)}${links(i.urls)}</li>`).join('')}</ul></details>`).join('')}
      <details class="rk-fold rk-credits-group" data-cg="data"><summary>البيانات والخطوط والصوت <small>(${d.data.length})</small></summary><ul class="rk-credits">${d.data.map(x => `<li><strong>${esc(x.name)}</strong> — ${esc(x.use)} · ${link(x.url)}${x.credits ? ' · ' + `<a href="${esc(x.credits)}" target="_blank" rel="noopener noreferrer">المساهمين</a>` : ''}</li>`).join('')}</ul></details>
      <details class="rk-fold rk-credits-group" data-cg="reciters"><summary>القراء</summary><ul class="rk-credits">${d.reciters.map(r => `<li>${esc(r)}</li>`).join('')}</ul></details>
      ${(d.apps || []).length ? `<details class="rk-fold rk-credits-group" data-cg="apps"><summary>تطبيقات بننصح بيها للتسميع الآلي <small>(${d.apps.length})</small></summary><ul class="rk-credits">${d.apps.map(x => `<li><strong>${esc(x.name)}</strong> — ${esc(x.use)} · ${link(x.url)}</li>`).join('')}</ul></details>` : ''}
      <p class="rk-foot">${esc(d.note)}</p>`;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest?.('#creditsBtnAbout, #creditsBtnSettings'); if (!b) return;
    e.preventDefault();
    if (b.id === 'creditsBtnAbout') document.getElementById('aboutClose')?.click();
    openCredits();
  });
  window.RAFIQ_KNOW = { openCredits, loadIndex, mutForAyah, notesForAyah, hasAyahKnowledge, itemsForAyah, itemsForRange, openAyah, openAyahGroups, openPageGroups, groupsForPage, groupsForAyah, groupsForRange, openItems, openLibrary, openRule, openTajweedLibrary, openWarshUsul, openQuiz, decorateStudy, fillRange, tajForAyah, markPage, closeSheet, stopAudio, _state: () => ({ idx: !!idx, audio }) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  // #mushafVerses ممكن يتعمل بعد التحميل
  window.addEventListener('rafiq-mushaf-page-rendered', bindTap);
})();
