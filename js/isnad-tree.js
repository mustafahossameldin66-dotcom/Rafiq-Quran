/* Phase 14 — «سندك»: مشجّر سند القرآن (حفص من طريق الشاطبية، ورش من طريق الأزرق) من ابن الجزري لحد النبي ﷺ.
   • البيانات: data/isnad-v1.json (محلي، في كاش الـ SW). كل حلقة عليها نص منقول بالحرف + المصدر (الكتاب/الجزء/الصفحة/الرابط).
     الحلقة اللي مالهاش نص → «حلقة محتاجة مصدر». الراوي اللي مالوش نبذة منقولة → «النبذة مش متاحة لسه».
   • الرسم: SVG خفيف (≤ ~60 عقدة)، تكبير/تصغير بالأزرار وبالصباعين (pointer events) وسحب. مفيش مكتبات.
   • خط النور: stroke-dashoffset بـ CSS على أول طريق في البيانات بس — بيتقفل مع prefers-reduced-motion أو «الحركة» مقفولة
     أو جهاز ضعيف (perf tier lite) أو RAFIQ_PERF بعد ما ينزّل الجودة للمستوى 3.
   • «سند شيخي»: المستخدم يكتب سنده بإيده من إجازته الورقية → localStorage['rafiq-isnad-v1'] (بيدخل في النسخة الاحتياطية تلقائيًا).
     ده الوحيد اللي التطبيق بيسمّيه «سندك». الكارت (canvas 1080×1350) عليه دايمًا «الأداة دي عرض بس، مش إجازة».
   • الأرقام غربية في كل حاجة (Intl ar-EG latn). */
(function () {
  'use strict';
  const KEY = 'rafiq-isnad-v1';
  const DATA_URL = './data/isnad-v1.json';
  const NOTICE = 'الأداة دي عرض بس، مش إجازة';
  const REVIEW_NOTE = 'لازم يتراجع من شيخ/متخصص قبل النشر';
  const NO_BIO = 'النبذة مش متاحة لسه';
  const NEED_SRC = 'حلقة محتاجة مصدر';
  const MAX_LINES = 60;
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('ar-EG', { numberingSystem: 'latn', useGrouping: false });
  const num = n => nf.format(n);
  const toast = m => window.rafiqToast?.(m);
  // أي أرقام شرقية المستخدم يكتبها بتتحوّل لغربية (0 1 2 3)
  const west = t => String(t || '').replace(/[\u0660-\u0669]/g, c => String(c.charCodeAt(0) - 0x0660)).replace(/[\u06F0-\u06F9]/g, c => String(c.charCodeAt(0) - 0x06F0));
  const SVGNS = 'http://www.w3.org/2000/svg';

  let data = null, loading = null;
  let tab = 'hafs';
  let selected = null;           // {type:'node', id} | {type:'edge', i}
  let view = { s: 1, x: 0, y: 0 };
  let lay = null;                // آخر layout مرسوم
  let lastDrawn = [], blob = null, lastShare = null;

  /* ── التخزين (سند المستخدم بس) ── */
  function readMine() {
    try {
      const p = JSON.parse(localStorage.getItem(KEY) || '{}');
      const m = p && p.mine;
      if (!m || !Array.isArray(m.chain)) return null;
      return {
        name: String(m.name || '').slice(0, 60), riwaya: String(m.riwaya || '').slice(0, 80), date: String(m.date || '').slice(0, 40),
        chain: m.chain.map(x => String(x || '').trim().slice(0, 90)).filter(Boolean).slice(0, MAX_LINES), savedAt: m.savedAt || null
      };
    } catch { return null; }
  }
  function writeMine(m) {
    try {
      if (!m) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, JSON.stringify({ v: 1, mine: m }));
      return true;
    } catch { return false; }
  }

  /* ── البيانات ── */
  async function load() {
    if (data) return data;
    if (!loading) loading = fetch(DATA_URL).then(r => { if (!r.ok) throw new Error('http ' + r.status); return r.json(); }).then(d => (data = d)).catch(e => { loading = null; throw e; });
    return loading;
  }
  const riw = id => data?.riwayat.find(r => r.id === id);
  const nameOf = id => data?.names?.[id] || id;
  const edgeQuotes = e => (e.q || []).map(k => data.quotes[k]).filter(Boolean);
  const edgeSrc = e => (e.src && data.sources[e.src]) || null;
  const hasSource = e => edgeQuotes(e).length > 0 && !!edgeSrc(e);

  function citation(src) {
    if (!src) return '';
    const parts = [`«${src.book}» لـ${src.author}`];
    if (src.vol != null) parts.push(`ج${num(src.vol)}`);
    if (src.page != null) parts.push(`ص${typeof src.page === 'number' ? num(src.page) : String(src.page)}`);
    if (src.tarjama != null) parts.push(`ترجمة ${num(src.tarjama)}`);
    return parts.join('، ');
  }
  const deathText = d => d ? `ت ${d.approx ? 'نحو ' : ''}${num(d.year)} هـ` : '';

  /* ── الـ layout: عمق = أطول طريق من ابن الجزري؛ النبي ﷺ فوق وابن الجزري تحت ── */
  const COL = 122, ROW = 82, NW = 112, NH = 54, PAD = 24;
  function layout(r) {
    const out = new Map(); r.nodes.forEach(n => out.set(n, []));
    r.edges.forEach((e, i) => out.get(e.from).push(i));
    const depth = new Map([[r.root, 0]]);
    // DAG: نكرر لحد ما يستقر (≤ عدد العقد)
    for (let k = 0; k < r.nodes.length; k++) {
      let changed = false;
      for (const e of r.edges) { const d = (depth.get(e.from) ?? -1); if (d >= 0 && (depth.get(e.to) ?? -1) < d + 1) { depth.set(e.to, d + 1); changed = true; } }
      if (!changed) break;
    }
    const maxD = Math.max(...depth.values());
    const rows = []; for (let d = 0; d <= maxD; d++) rows.push([]);
    r.nodes.forEach(n => rows[depth.get(n) ?? 0].push(n));
    const widest = Math.max(...rows.map(x => x.length));
    const W = widest * COL + PAD * 2, H = (maxD + 1) * ROW + PAD * 2;
    const pos = new Map();
    const place = () => rows.forEach((row, d) => {
      const w = row.length * COL, x0 = (W - w) / 2;
      row.forEach((n, i) => pos.set(n, { x: x0 + i * COL + COL / 2, y: PAD + (maxD - d) * ROW + ROW / 2, d }));
    });
    place();
    // ترتيب كل صف بمتوسط مكان اللي قرأوا عليه (barycenter) — مرتين
    for (let pass = 0; pass < 2; pass++) {
      for (let d = 1; d <= maxD; d++) {
        const bc = n => { const ps = r.edges.filter(e => e.to === n).map(e => pos.get(e.from).x); return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : 0; };
        const order = rows[d].map((n, i) => [n, bc(n), i]).sort((a, b) => (a[1] - b[1]) || (a[2] - b[2]));
        rows[d] = order.map(x => x[0]);
      }
      place();
    }
    // خط النور: أول طريق في البيانات من ابن الجزري للنبي ﷺ
    const glow = []; let cur = r.root, guard = 0;
    while (cur !== r.end && guard++ < 80) { const i = out.get(cur)?.[0]; if (i == null) break; glow.push(i); cur = r.edges[i].to; }
    return { W, H, pos, depth, maxD, glow, rows };
  }

  function wrapLabel(t, max = 13) {
    const words = String(t).split(/\s+/); const lines = []; let c = '';
    for (const w of words) { const n = c ? `${c} ${w}` : w; if (n.length > max && c) { lines.push(c); c = w; } else c = n; }
    if (c) lines.push(c);
    return lines.length > 2 ? [lines[0], lines.slice(1).join(' ')] : lines;
  }

  // MediaQueryList واحدة متخزّنة: matchMedia() جديدة كل مرة كانت بتجبر المتصفح يحسب الـ style للصفحة كلها
  const reduceMQ = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const animAllowed = () => {
    const b = document.body;
    if (reduceMQ?.matches) return false;
    if (b.dataset.motion === 'off' || b.dataset.perfTier === 'lite') return false;
    if (Number(b.dataset.fx || window.RAFIQ_PERF?.level || 0) >= 3) return false;
    return true;
  };

  function el(tag, attrs, parent) { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent && parent.appendChild(e); return e; }

  function renderTree() {
    const r = riw(tab); const svg = $('#isnadSvg'); if (!r || !svg) return;
    lay = layout(r);
    svg.textContent = '';
    svg.setAttribute('aria-label', `مشجّر ${r.title}`);
    const g = el('g', { id: 'isnadStage' }, svg);
    const ge = el('g', { class: 'isnad-edges' }, g), gg = el('g', { class: 'isnad-glows' }, g), gn = el('g', { class: 'isnad-nodes' }, g);
    const pathD = (a, b) => { const y1 = a.y - NH / 2, y2 = b.y + NH / 2, my = (y1 + y2) / 2; return `M${a.x},${y1} C${a.x},${my} ${b.x},${my} ${b.x},${y2}`; };
    r.edges.forEach((e, i) => {
      const a = lay.pos.get(e.from), b = lay.pos.get(e.to), d = pathD(a, b), ok = hasSource(e);
      const grp = el('g', { class: `isnad-edge${ok ? '' : ' no-src'}`, 'data-edge': i, tabindex: '-1' }, ge);
      el('path', { d, class: 'isnad-edge-hit' }, grp);
      el('path', { d, class: 'isnad-edge-line' }, grp);
      if (!ok) { const t = el('text', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, class: 'isnad-edge-flag', 'text-anchor': 'middle' }, grp); t.textContent = NEED_SRC; }
    });
    // خط نور واحد متصل على طول الطريق (path واحد = رسم رخيص)
    if (lay.glow.length) {
      const d = lay.glow.map((i, k) => { const e = r.edges[i]; const seg = pathD(lay.pos.get(e.from), lay.pos.get(e.to)); return k ? seg.replace(/^M/, 'L') : seg; }).join(' ');
      el('path', { d, class: 'isnad-glow', pathLength: '100' }, gg);
    }
    for (const n of r.nodes) {
      const p = lay.pos.get(n), bio = data.bios[n];
      const isEnd = n === r.end, isRoot = n === r.root;
      const grp = el('g', { class: `isnad-node${isEnd ? ' is-end' : ''}${isRoot ? ' is-root' : ''}${bio ? ' has-bio' : ''}`, 'data-node': n, transform: `translate(${p.x},${p.y})`, role: 'button', tabindex: '0', 'aria-label': nameOf(n) }, gn);
      el('rect', { x: -NW / 2, y: -NH / 2, width: NW, height: NH, rx: isEnd ? NH / 2 : 12 }, grp);
      const lines = wrapLabel(nameOf(n)); const dt = deathText(bio?.death);
      const total = lines.length + (dt ? 1 : 0); let y = -((total - 1) * 15) / 2 + 5;
      for (const l of lines) { const t = el('text', { x: 0, y, 'text-anchor': 'middle', class: 'isnad-name' }, grp); t.textContent = l; y += 15; }
      if (dt) { const t = el('text', { x: 0, y: y - 1, 'text-anchor': 'middle', class: 'isnad-death' }, grp); t.textContent = dt; }
    }
    svg.classList.toggle('is-anim', animAllowed());
    // fit() بيقيس الـ svg (getBoundingClientRect) — لو اتنادى هنا بيجبر reflow كامل للصفحة (4000+ عنصر) في نص السكربت
    // وبعدين المتصفح يعيده تاني وهو بيرسم. نأجله لأول frame (قبل الرسم، فمفيش قفزة) فيبقى layout واحد بس.
    fitSoon();
    markSelected();
    const sub = $('#isnadSub'); if (sub) sub.textContent = r.subtitle;
  }

  /* ── تكبير/تصغير/سحب ── */
  function applyView() {
    const g = $('#isnadStage'); if (g) g.setAttribute('transform', `translate(${view.x.toFixed(1)},${view.y.toFixed(1)}) scale(${view.s.toFixed(3)})`);
    const z = $('#isnadZoomLabel'); if (z) z.textContent = `${num(Math.round(view.s * 100))}%`;
  }
  function box() { const svg = $('#isnadSvg'); const r = svg?.getBoundingClientRect(); return { w: r?.width || 360, h: r?.height || 480, left: r?.left || 0, top: r?.top || 0 }; }
  function fit() {
    if (!lay) return; const b = box();
    const s = Math.max(0.3, Math.min(1.2, b.w / lay.W));
    // نبدأ من تحت (ابن الجزري) والنور طالع لفوق
    view = { s, x: (b.w - lay.W * s) / 2, y: Math.min(0, b.h - lay.H * s) };
    applyView();
  }
  let fitRaf = 0;
  function fitSoon() { cancelAnimationFrame(fitRaf); fitRaf = requestAnimationFrame(() => { fitRaf = 0; fit(); }); }
  // يحرّك المشجّر عشان راوي معيّن ييجي في النص (للبحث/الاختبار)
  function focusNode(id) {
    const p = lay?.pos.get(id); if (!p) return false; const b = box();
    view.x = b.w / 2 - p.x * view.s; view.y = b.h / 2 - p.y * view.s; applyView(); return true;
  }
  function zoomAt(f, cx, cy) {
    const b = box(); if (cx == null) { cx = b.w / 2; cy = b.h / 2; }
    const s = Math.max(0.3, Math.min(3, view.s * f)); const k = s / view.s;
    view = { s, x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k };
    applyView();
  }
  function bindGestures(svg) {
    const pts = new Map(); let start = null, moved = false, pinch = null;
    svg.addEventListener('pointerdown', e => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      // مفيش pointer capture هنا: لو اتعمل، الـ click بيتحوّل للـ svg نفسه ومش بنعرف دوس على مين
      if (pts.size === 1) { start = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; moved = false; }
      if (pts.size === 2) { for (const id of pts.keys()) { try { svg.setPointerCapture(id); } catch {} } const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: view.s }; moved = true; }
    });
    svg.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size >= 2 && pinch) {
        const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y) || 1; const bx = box();
        zoomAt((pinch.s * d / pinch.d) / view.s, (a.x + b.x) / 2 - bx.left, (a.y + b.y) / 2 - bx.top);
      } else if (start) {
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        if (!moved && Math.abs(dx) + Math.abs(dy) > 6) { moved = true; try { svg.setPointerCapture(e.pointerId); } catch {} }
        if (moved) { view.x = start.vx + dx; view.y = start.vy + dy; applyView(); }
      }
    });
    const end = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (pts.size === 1) { const [p] = pts.values(); start = { x: p.x, y: p.y, vx: view.x, vy: view.y }; } if (!pts.size) start = null; };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    svg.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const b = box(); zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - b.left, e.clientY - b.top); }, { passive: false });
    svg.addEventListener('click', e => {
      if (moved) { moved = false; return; }
      const n = e.target.closest?.('[data-node]'); if (n) return select({ type: 'node', id: n.dataset.node });
      const ed = e.target.closest?.('[data-edge]'); if (ed) return select({ type: 'edge', i: Number(ed.dataset.edge) });
    });
    svg.addEventListener('keydown', e => { if (e.key !== 'Enter' && e.key !== ' ') return; const n = e.target.closest?.('[data-node]'); if (n) { e.preventDefault(); select({ type: 'node', id: n.dataset.node }); } });
  }

  /* ── التفاصيل ── */
  function quoteHtml(quotes, src) {
    if (!quotes.length || !src) return `<p class="isnad-missing">${NEED_SRC}</p>`;
    return `<blockquote class="isnad-quote">«${quotes.map(esc).join(' … ')}»</blockquote>
      <p class="isnad-cite">المصدر: ${esc(citation(src))}${src.section ? ` — ${esc(src.section)}` : ''}. <span class="muted">${esc(src.edition || '')}</span>
      <a href="${esc(src.url)}" target="_blank" rel="noopener" dir="ltr">${esc(src.url.replace(/^https:\/\//, ''))}</a>${src.url2 ? ` <a href="${esc(src.url2)}" target="_blank" rel="noopener" dir="ltr">${esc(src.url2.replace(/^https:\/\//, ''))}</a>` : ''}</p>`;
  }
  function detailHtml() {
    const r = riw(tab); if (!r || !selected) return `<p class="muted">دوس على أي اسم عشان تشوف نبذته، أو على أي خط عشان تشوف نص الحلقة ومصدرها.</p>`;
    if (selected.type === 'edge') {
      const e = r.edges[selected.i]; if (!e) return '';
      return `<h4>${esc(nameOf(e.from))} <span class="isnad-arrow">قرأ على</span> ${esc(nameOf(e.to))}</h4>${quoteHtml(edgeQuotes(e), edgeSrc(e))}`;
    }
    const id = selected.id, bio = data.bios[id];
    let h = `<h4>${esc(nameOf(id))}</h4>`;
    if (bio) {
      if (bio.death) h += `<p class="isnad-death-line">سنة الوفاة: <b>${esc(deathText(bio.death))}</b>${bio.death.alt ? ` (وقيل ${num(bio.death.alt)})` : ''} <span class="muted">— متحوّلة لأرقام من كلام المصدر: «${esc(bio.death.words)}»</span></p>`;
      h += `<div class="isnad-bio">${quoteHtml(bio.quote, bio.src)}</div>`;
    } else if (id !== r.end) {
      h += `<p class="isnad-nobio">${NO_BIO}</p>`;
    }
    // الحلقات اللي هو فيها «قرأ على» (كل نص مرة واحدة)
    const outs = r.edges.filter(e => e.from === id);
    const groups = new Map();
    for (const e of outs) { const k = `${(e.q || []).join('+')}|${e.src || ''}`; if (!groups.has(k)) groups.set(k, { e, to: [] }); groups.get(k).to.push(nameOf(e.to)); }
    for (const { e, to } of groups.values()) h += `<div class="isnad-link"><p class="isnad-link-head">قرأ على: <b>${to.map(esc).join('، ')}</b></p>${quoteHtml(edgeQuotes(e), edgeSrc(e))}</div>`;
    if (id === r.end) h += `<p class="muted">نهاية السند.</p>`;
    return h;
  }
  function markSelected() {
    document.querySelectorAll('#isnadSvg .is-selected').forEach(x => x.classList.remove('is-selected'));
    if (!selected) return;
    const q = selected.type === 'node' ? `#isnadSvg [data-node="${selected.id}"]` : `#isnadSvg [data-edge="${selected.i}"]`;
    document.querySelector(q)?.classList.add('is-selected');
  }
  function select(s) {
    selected = s; markSelected();
    const d = $('#isnadDetail'); if (d) { d.innerHTML = detailHtml(); }
  }

  /* ── «سند شيخي» (اللي المستخدم كتبه بس) ── */
  function mineHtml() {
    const m = readMine();
    const chainText = m ? m.chain.join('\n') : '';
    return `<div class="isnad-mine">
      <p class="isnad-mine-intro">اكتب سندك <b>إنت</b> زي ما هو مكتوب في إجازتك الورقية. ده الوحيد اللي التطبيق بيسمّيه «سندك» — والتطبيق مش بيكمّله ولا بيصحّحه.</p>
      <p class="isnad-notice">${NOTICE}</p>
      <label for="isnadMineName">اسمك (اللي أخد الإجازة)</label><input id="isnadMineName" class="companion-text" maxlength="60" value="${esc(m?.name || '')}"/>
      <label for="isnadMineRiwaya">الرواية / القراءة</label><input id="isnadMineRiwaya" class="companion-text" maxlength="80" value="${esc(m?.riwaya || '')}" placeholder="مثلًا: رواية حفص عن عاصم"/>
      <label for="isnadMineChain">السند من شيخك لحد النبي ﷺ — كل اسم في سطر (لحد ${num(MAX_LINES)} سطر)</label>
      <textarea id="isnadMineChain" class="companion-text isnad-mine-chain" rows="8" placeholder="شيخك&#10;شيخ شيخك&#10;…">${esc(chainText)}</textarea>
      <label for="isnadMineDate">تاريخ الإجازة (اختياري)</label><input id="isnadMineDate" class="companion-text" maxlength="40" value="${esc(m?.date || '')}"/>
      <div class="isnad-mine-actions"><button type="button" class="btn primary" id="isnadMineSave">احفظ سندي</button>${m ? '<button type="button" class="btn" id="isnadMineDelete">امسح سندي</button>' : ''}</div>
      ${m ? `<div class="isnad-mine-view"><h4>سندك اللي كتبته بإيدك${m.riwaya ? ` — ${esc(m.riwaya)}` : ''}</h4><ol class="isnad-mine-list">${m.chain.map(n => `<li>${esc(n)}</li>`).join('')}</ol>
        <div class="companion-preview-wrap"><canvas id="isnadCanvas" class="companion-canvas" aria-label="معاينة كارت السند"></canvas></div>
        <div class="companion-actions"><button type="button" class="btn primary" id="isnadShareBtn">شارك كارت السند</button><button type="button" class="btn" id="isnadDownloadBtn">نزّله صورة</button></div></div>` : ''}
    </div>`;
  }
  function saveMine() {
    const chain = west($('#isnadMineChain')?.value || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (!chain.length) { toast('اكتب اسم شيخك على الأقل'); return false; }
    if (chain.length > MAX_LINES) toast(`أول ${num(MAX_LINES)} سطر بس اللي اتحفظوا`);
    const m = { name: west($('#isnadMineName')?.value || '').trim().slice(0, 60), riwaya: west($('#isnadMineRiwaya')?.value || '').trim().slice(0, 80), date: west($('#isnadMineDate')?.value || '').trim().slice(0, 40), chain: chain.slice(0, MAX_LINES).map(s => s.slice(0, 90)), savedAt: new Date().toISOString() };
    if (!writeMine(m)) { toast('معرفناش نحفظ — المساحة مليانة؟'); return false; }
    toast('سندك اتحفظ على جهازك');
    renderPane();
    return true;
  }

  /* ── كارت السند (canvas) ── */
  function cardModel() {
    const m = readMine(); if (!m) return null;
    const items = [{ id: 'brand', text: 'رفيق القرآن' }, { id: 'title', text: 'كارت سند' }];
    if (m.name) items.push({ id: 'name', text: `سند ${m.name}` });
    if (m.riwaya) items.push({ id: 'riwaya', text: m.riwaya });
    items.push(...m.chain.map((t, i) => ({ id: `chain${i}`, text: t })));
    if (m.date) items.push({ id: 'date', text: m.date });
    items.push({ id: 'source', text: 'كتبه صاحبه بنفسه من إجازته' });
    items.push({ id: 'notice', text: NOTICE });
    return { items, chain: m.chain };
  }
  function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function fitText(ctx, t, maxW) { if (ctx.measureText(t).width <= maxW) return t; let s = t; while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1); return s + '…'; }
  const cssVar = (n, fb) => { try { return getComputedStyle(document.documentElement).getPropertyValue(n).trim() || fb; } catch { return fb; } };
  async function drawCard(canvas, model) {
    const W = 1080, H = 1350; canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d'); const drawn = [];
    const gold = cssVar('--mihrab-gold', '#d4af37'), goldHi = cssVar('--goldHi', '#f4dc86'), jade = cssVar('--mihrab-jade', '#75cf9c'), ink = cssVar('--ink', '#020b08'), bg2 = cssVar('--bg2', '#06261d'), muted = cssVar('--muted', '#93aaa0');
    try { await Promise.race([Promise.all(['700 60px Amiri', '600 40px Tajawal'].map(f => document.fonts?.load?.(f))), new Promise(r => setTimeout(r, 600))]); } catch {}
    const bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, ink); bg.addColorStop(0.5, bg2); bg.addColorStop(1, ink);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const g1 = ctx.createRadialGradient(W / 2, 120, 0, W / 2, 120, W * 0.6); g1.addColorStop(0, 'rgba(244,220,134,.16)'); g1.addColorStop(1, 'rgba(244,220,134,0)');
    ctx.fillStyle = g1; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(244,220,134,.35)'; ctx.lineWidth = 3; ctx.strokeRect(30, 30, W - 60, H - 60);
    ctx.strokeStyle = 'rgba(117,207,156,.25)'; ctx.lineWidth = 1.5; ctx.strokeRect(46, 46, W - 92, H - 92);
    ctx.direction = 'rtl'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const say = (t, x, y) => { ctx.fillText(t, x, y); drawn.push(t); };
    const get = id => model.items.find(i => i.id === id);
    const cx = W / 2; let y = 120;
    ctx.fillStyle = muted; ctx.font = '600 28px Tajawal, sans-serif'; say(get('brand').text, cx, y); y += 78;
    ctx.fillStyle = goldHi; ctx.font = '700 66px Amiri, serif'; say(get('title').text, cx, y); y += 62;
    if (get('name')) { ctx.fillStyle = jade; ctx.font = '700 38px Tajawal, sans-serif'; say(fitText(ctx, get('name').text, W - 220), cx, y); y += 50; }
    if (get('riwaya')) { ctx.fillStyle = muted; ctx.font = '500 30px Tajawal, sans-serif'; say(fitText(ctx, get('riwaya').text, W - 220), cx, y); y += 40; }
    // السند: عمود أسماء متوصّلة بخط ذهبي
    const footTop = H - 250; const n = model.chain.length;
    const avail = footTop - (y + 30);
    const cols = n > 18 ? 2 : 1; const perCol = Math.ceil(n / cols);
    const step = Math.min(64, avail / Math.max(1, perCol));
    const fs = Math.max(16, Math.min(36, step * 0.58));
    const colW = (W - 220) / cols;
    // سند قصير → نوسّطه في المساحة بدل ما يفضل فراغ تحت
    y += 30 + Math.max(0, (avail - perCol * step) / 2) + step / 2;
    for (let c = 0; c < cols; c++) {
      const x = cols === 1 ? cx : (W - 110 - colW / 2 - c * colW);
      const slice = model.chain.slice(c * perCol, (c + 1) * perCol);
      ctx.strokeStyle = 'rgba(212,175,55,.45)'; ctx.lineWidth = 2;
      if (slice.length > 1) { ctx.beginPath(); ctx.moveTo(x, y - step / 2 + 4); ctx.lineTo(x, y + (slice.length - 1) * step - step / 2 + 4); }
      slice.forEach((t, i) => {
        const yy = y + i * step;
        ctx.font = `600 ${fs}px Amiri, serif`;
        const tt = fitText(ctx, t, colW - 40); const tw = ctx.measureText(tt).width;
        roundRect(ctx, x - tw / 2 - 18, yy - fs * 0.95, tw + 36, fs * 1.35, 12);
        ctx.fillStyle = 'rgba(7,31,23,.85)'; ctx.fill(); ctx.strokeStyle = 'rgba(233,205,112,.30)'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = '#f1f5ef'; say(tt, x, yy);
      });
    }
    let fy = footTop + 40;
    if (get('date')) { ctx.fillStyle = muted; ctx.font = '500 26px Tajawal, sans-serif'; say(fitText(ctx, get('date').text, W - 220), cx, fy); fy += 40; }
    ctx.fillStyle = muted; ctx.font = '500 24px Tajawal, sans-serif'; say(get('source').text, cx, fy); fy += 30;
    // التنبيه الثابت — دايمًا مرسوم
    roundRect(ctx, 170, fy, W - 340, 74, 22); ctx.fillStyle = 'rgba(212,175,55,.12)'; ctx.fill(); ctx.strokeStyle = gold; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = goldHi; ctx.font = '700 34px Tajawal, sans-serif'; say(NOTICE, cx, fy + 48);
    lastDrawn = drawn;
    return new Promise(res => canvas.toBlob(res, 'image/png'));
  }
  async function renderCard() {
    const model = cardModel(); if (!model) { blob = null; lastDrawn = []; return null; }
    const c = $('#isnadCanvas') || document.createElement('canvas');
    blob = await drawCard(c, model);
    return blob;
  }
  const fileName = () => 'rafiq-sanad-card.png';
  async function share() {
    const b = blob || await renderCard(); if (!b) { toast('احفظ سندك الأول'); return null; }
    const file = new File([b], fileName(), { type: 'image/png' });
    let can = false; try { can = !!(navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share); } catch {}
    if (can) {
      try { await navigator.share({ files: [file] }); lastShare = 'share'; return 'share'; }
      catch (err) { if (err && err.name === 'AbortError') { lastShare = 'cancelled'; return 'cancelled'; } }
    }
    return download(b);
  }
  async function download(b) {
    b = b || blob || await renderCard(); if (!b) return null;
    const url = URL.createObjectURL(b); const a = document.createElement('a'); a.href = url; a.download = fileName(); document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000); lastShare = 'download'; toast('كارت السند اتنزّل على جهازك'); return 'download';
  }

  /* ── الشيت ── */
  function ensureSheet() {
    let s = document.getElementById('isnadSheet'); if (s) return s;
    s = document.createElement('section'); s.id = 'isnadSheet'; s.className = 'companion-sheet isnad-sheet'; s.hidden = true;
    s.setAttribute('role', 'dialog'); s.setAttribute('aria-modal', 'true'); s.setAttribute('aria-labelledby', 'isnadTitle');
    s.innerHTML = `<div class="companion-sheet-card isnad-sheet-card">
      <header class="companion-head"><h3 id="isnadTitle">سندك — مشجّر سند القرآن</h3><button type="button" class="icon-btn" id="isnadClose" aria-label="اقفل">✕</button></header>
      <div class="isnad-tabs" role="tablist"><button type="button" role="tab" data-isnad-tab="hafs">حفص</button><button type="button" role="tab" data-isnad-tab="warsh">ورش</button><button type="button" role="tab" data-isnad-tab="mine">سند شيخي</button></div>
      <div class="companion-body isnad-body" id="isnadBody"></div>
      <footer class="isnad-foot"><p class="isnad-review">${REVIEW_NOTE}</p></footer></div>`;
    document.body.appendChild(s);
    s.querySelector('#isnadClose').addEventListener('click', close);
    s.addEventListener('click', e => {
      if (e.target === s) return close();
      const t = e.target.closest?.('[data-isnad-tab]'); if (t) return setTab(t.dataset.isnadTab);
      const z = e.target.closest?.('[data-isnad-zoom]');
      if (z) { const v = z.dataset.isnadZoom; if (v === 'in') zoomAt(1.25); else if (v === 'out') zoomAt(1 / 1.25); else fit(); return; }
      if (e.target.id === 'isnadMineSave') return saveMine();
      if (e.target.id === 'isnadMineDelete') { writeMine(null); blob = null; lastDrawn = []; toast('سندك اتمسح من جهازك'); return renderPane(); }
      if (e.target.id === 'isnadShareBtn') return share();
      if (e.target.id === 'isnadDownloadBtn') return download();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !s.hidden) close(); });
    return s;
  }
  function renderPane() {
    const body = $('#isnadBody'); if (!body) return;
    document.querySelectorAll('[data-isnad-tab]').forEach(b => { const on = b.dataset.isnadTab === tab; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', String(on)); });
    if (tab === 'mine') { body.innerHTML = mineHtml(); lay = null; if (readMine()) renderCard(); return; }
    const r = riw(tab);
    body.innerHTML = `<p class="isnad-title"><b>${esc(r.title)}</b></p><p class="isnad-sub" id="isnadSub"></p>
      <p class="isnad-disclaimer">${esc(data.disclaimer)}</p>
      <div class="isnad-tree-wrap"><svg id="isnadSvg" class="isnad-svg" role="group" xmlns="${SVGNS}"></svg>
        <div class="isnad-zoom" aria-label="التكبير"><button type="button" class="icon-btn" data-isnad-zoom="in" aria-label="كبّر">+</button><span id="isnadZoomLabel">100%</span><button type="button" class="icon-btn" data-isnad-zoom="out" aria-label="صغّر">−</button><button type="button" class="icon-btn" data-isnad-zoom="fit" aria-label="رجّع الحجم">⤢</button></div></div>
      <div class="isnad-detail" id="isnadDetail" aria-live="polite"></div>
      <p class="isnad-method muted">${esc(data.method)}</p>`;
    bindGestures($('#isnadSvg'));
    selected = null;
    renderTree();
    select(null);
  }
  function setTab(t) { if (!['hafs', 'warsh', 'mine'].includes(t)) return; tab = t; renderPane(); }
  async function open(t) {
    const s = ensureSheet(); s.hidden = false; document.body.classList.add('companion-open');
    if (t) tab = t;
    const body = $('#isnadBody'); if (!data && body) body.innerHTML = '<p class="muted">بيحمّل…</p>';
    try { await load(); } catch { if (body) body.innerHTML = `<p class="isnad-nobio">البيانات مش متاحة لسه</p>`; return; }
    renderPane();
  }
  function close() { const s = document.getElementById('isnadSheet'); if (s) s.hidden = true; document.body.classList.remove('companion-open'); }

  function bind() {
    document.addEventListener('click', e => { const b = e.target.closest?.('[data-isnad-open]'); if (b) open(b.dataset.isnadOpen || null); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once: true }); else bind();

  window.RAFIQ_ISNAD = {
    open, close, load, setTab, select, share, download,
    focusNode,
    zoomIn: () => zoomAt(1.25), zoomOut: () => zoomAt(1 / 1.25), fit,
    getView: () => ({ ...view }),
    getData: () => data,
    getLayout: () => lay && { W: lay.W, H: lay.H, maxD: lay.maxD, glow: [...lay.glow], nodes: [...lay.pos.keys()] },
    getDetailText: () => $('#isnadDetail')?.innerText || '',
    isAnimating: () => !!$('#isnadSvg')?.classList.contains('is-anim'),
    getMine: readMine,
    getCardModel: cardModel,
    getDrawnTexts: () => [...lastDrawn],
    whenCardRendered: async () => { await renderCard(); return [...lastDrawn]; },
    getLastShare: () => lastShare,
    KEY, NOTICE, REVIEW_NOTE, NO_BIO, NEED_SRC,
    // للاختبار بس: يركّب بيانات معدّلة (مثلًا حلقة من غير مصدر) ويرسم من جديد
    _setData: d => { data = d; loading = Promise.resolve(d); if (!document.getElementById('isnadSheet')?.hidden) renderPane(); }
  };
})();
