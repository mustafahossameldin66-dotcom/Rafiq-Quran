(function(){
  'use strict';
  const $=s=>document.querySelector(s),$$=s=>Array.from(document.querySelectorAll(s));
  const esc=v=>{const d=document.createElement('div');d.textContent=String(v??'');return d.innerHTML};
  const cleanIslamicText=t=>!t?'':String(t)
    .replace(/<br\s*\/?>/gi,'\n')
    .replace(/<span[^>]*class=["'][^"']*book-ayah[^"']*["'][^>]*>\s*\(?([\s\S]*?)\)?\s*<\/span>/gi,'﴿ $1 ﴾')
    .replace(/<span[^>]*>([\s\S]*?)<\/span>/gi,'$1')
    .replace(/<[^>]+>/g,'')
    .replace(/\[\d+\]/g,'')
    .replace(/&quot;/g,'"')
    .replace(/&amp;/g,'&')
    .replace(/&lt;/g,'<')
    .replace(/&gt;/g,'>')
    .replace(/[ \t]+/g,' ')
    .replace(/\n\s*\n+/g,'\n\n')
    .trim();
  const toast=msg=>window.rafiqToast?.(msg);
  const stateKey='rafiq-mushaf-state-v4';
  const state=(()=>{try{return JSON.parse(localStorage.getItem(stateKey)||'{}')}catch{return{}}})();
  const CONTENT=window.RAFIQ_CONTENT;
  const QUL_FONT_CACHE='rafiq-qul-fonts-v1';
  const QUL_FONT_CDN='https://static-cdn.tarteel.ai/qul/fonts/quran_fonts/v2/woff2';

  let quran=[];
  let qulLayout=null;
  let pageNo=Math.max(1,Math.min(604,Number(state.page||0)||0));
  let surahNo=Number(state.surah||1)||1, selectedSurah=surahNo, selectedAyah=Number(state.ayah||0)||0, studyTab='overview';
  let highlightRange=null;
  let maskMode=false;
  let renderSeq=0;
  let gharibWordMap=new Map();

  const fontState=new Map(); // page -> { status: 'loaded'|'error', family: string }
  const fontPromises=new Map();
  const ayahTokenCache=new Map();

  const QP_WEB='https://quranpedia.net';
  const TAFSIR_BOOK=2012,MEANINGS_BOOK=2013,ASBAB_BOOK=2919;
  const TAFSIR_QP_BOOK_ID=32;
  const TAJWEED_RULES=window.RAFIQ_TAJWEED?.RULES||{};
  const tajInfo=cls=>{const r=TAJWEED_RULES[Object.keys(TAJWEED_RULES).find(k=>TAJWEED_RULES[k].className===cls)]||null;return r?[r.name,r.description]:['حكم تجويدي','حكم ملوّن وارد من النص التجويدي المعلَّم من المصدر المرجعي.']};
  function normalizeClass(el){return String(el?.dataset?.rule||el?.className||'').split(/\s+/).filter(x=>x&&x!=='tajweed-mark')[0]||'';}

  function stripArabicSpacing(v){return String(v||'').replace(/\s+/gu,' ').trim()}
  function buildConnectedPronunciation(original,tajweedHtml){
    const text=stripArabicSpacing(original);
    const html=String(tajweedHtml||'');
    const joins=[];
    const words=text.split(' ');
    const out=[];
    const hasExplicitNoGhunnah=/idgham(?:_|-|\s)[^>]*(?:without|no)[^>]*ghunnah|idgham_?(?:wo|no)_ghunnah/i.test(html);
    const hasExplicitGhunnah=/idgham(?:_|-|\s)[^>]*(?:with|ghunnah)/i.test(html);
    for(let i=0;i<words.length;i++){
      const cur=words[i], next=words[i+1]||'';
      const noGhunnahTarget=/^[لر]/u.test(next);
      const nunEnding=/ن(?:ْ|ّ?ً|ّ?ٍ|ّ?ٌ)?$/u.test(cur);
      if((hasExplicitNoGhunnah||noGhunnahTarget) && noGhunnahTarget && nunEnding){
        const merged=cur.replace(/ن(?:ْ|ّ?ً|ّ?ٍ|ّ?ٌ)?$/u,'')+next;
        out.push(merged);
        joins.push({from:cur,to:next,result:merged,rule:'إدغام بغير غنة: يُدغم صوت النون الساكنة أو التنوين في اللام أو الراء عند الوصل.'});
        i++;
        continue;
      }
      out.push(cur);
    }
    const joinedText=out.join(' ');
    if(!joins.length || (!hasExplicitNoGhunnah && !hasExplicitGhunnah && !/لَّ|رَّ/u.test(text))) return {text,joins:[]};
    return {text:joinedText,joins};
  }
  async function getAuthoritativeTajweed(s,a){
    try{return await CONTENT?.getTajweed?.(Number(s),Number(a))||null}catch{return null}
  }
  function prefetchStudy(s,a){
    if(!CONTENT)return;
    const jobs=[
      CONTENT.getBookContent?.(Number(s),Number(a),TAFSIR_BOOK),
      CONTENT.getBookContent?.(Number(s),Number(a),MEANINGS_BOOK),
      CONTENT.getBookContent?.(Number(s),Number(a),ASBAB_BOOK),
      getAuthoritativeTajweed(s,a)
    ];
    Promise.allSettled(jobs).catch(()=>{});
  }
  function savePosition(){try{localStorage.setItem(stateKey,JSON.stringify({page:pageNo,surah:surahNo,ayah:selectedAyah}))}catch{}}
  function getSurah(s){const q=quran.length?quran:(window.RAFIQ_API?.quran||window.RAFIQ_QURAN||[]);return (Array.isArray(q)?q:[]).find(x=>Number(x.s)===Number(s))||q[0]}
  function setStatus(msg,show){const el=$('#mushafLoading');if(el){el.textContent=msg||'';el.hidden=!show}}
  function openSource(s,a,type,book){const u=new URL(`${QP_WEB}/embed`);u.searchParams.set('surah',s);u.searchParams.set('ayah',a);u.searchParams.set('type',type);u.searchParams.set('book',book===TAFSIR_BOOK?TAFSIR_QP_BOOK_ID:book);u.searchParams.set('theme','dark');u.searchParams.set('bg','transparent');u.searchParams.set('lock','1');u.searchParams.set('ayah_text','1');return u.toString()}
  function sourceLinks(s,a,book=TAFSIR_BOOK){
    const type=book===ASBAB_BOOK?'asbab':book===MEANINGS_BOOK?'meanings':'tafsir';
    const id=book===TAFSIR_BOOK?TAFSIR_QP_BOOK_ID:book;
    return `<div class="source-badges"><a href="${openSource(s,a,type,book)}" target="_blank" rel="noopener noreferrer">فتح المصدر · Quranpedia</a><a href="${QP_WEB}/book/${id}" target="_blank" rel="noopener noreferrer">صفحة الكتاب</a></div>`;
  }
  function renderTajweed(box,data,v){
    const connected=buildConnectedPronunciation(v.text,data.html);
    const joins=connected.joins.map(j=>`<li><b>${esc(j.from)} + ${esc(j.to)}</b><span>→</span><strong>${esc(j.result)}</strong><small>${esc(j.rule)}</small></li>`).join('');
    const hasKhanjaria=/\u0670/u.test(String(v.text||''));
    const daggerCard=hasKhanjaria?`<section class="tajweed-dagger-card"><b>ألف خنجرية (ٰ)</b><p>علامة من علامات الرسم العثماني، وتُشرح هنا تعليميًا فقط؛ لا نغيّر نص المصحف.</p><div class="tajweed-dagger-example">مثال: هَٰذَا</div></section>`:'';
    box.innerHTML=`<div class="mushaf-note">التجويد معروض من نصٍّ معلَّم من المصدر المرجعي، بلا استنتاج آلي للأحكام. <a href="https://alquran.cloud/tajweed-guide" target="_blank" rel="noopener noreferrer">دليل القواعد والألوان</a></div>${daggerCard}<section class="tajweed-reader-card"><div class="tajweed-reader-head"><div><h4>النص الملوّن بأحكام التجويد</h4><span>اضغط على أي موضع ملوّن لمعرفة الحكم</span></div><span class="tajweed-source-pill">Al Quran Cloud · quran-tajweed</span></div><div class="ayah-tajweed-text">${data.html}</div><div class="ayah-taj-source">المصدر: ${esc(data.source)}</div><div id="tajInspector" class="taj-inspector"><b>اختر حكمًا ملوّنًا</b><p>سيظهر اسم الحكم وشرحه المختصر هنا.</p></div></section>${joins?`<section class="connected-pronunciation"><div class="connected-pronunciation-head"><h4>النطق عند الوصل</h4><span>يعرض فقط الوصل التعليمي المدعوم بالحكم المعلَّم في المصدر</span></div><div class="connected-pronunciation-text">${esc(connected.text)}</div><ul class="connected-joins">${joins}</ul><div class="connected-disclaimer">تمثيل تعليمي للنطق عند الوصل، ولا يغيّر نص الآية الأصلي.</div></section>`:''}`;
    const els=[...box.querySelectorAll('.tajweed-mark')];
    els.forEach(el=>{
      const cls=normalizeClass(el);
      const info=tajInfo(cls);
      const isDagger=el.textContent.includes('ٰ');
      el.title=isDagger?'ألف خنجرية (ٰ)':info[0];
      el.setAttribute('role','button');
      el.tabIndex=0;
      const activate=(ev)=>{ev.preventDefault();ev.stopPropagation();els.forEach(x=>x.classList.remove('selected'));el.classList.add('selected');const ins=box.querySelector('#tajInspector');if(ins)ins.innerHTML=`<b>${esc(isDagger?'ألف خنجرية (ٰ)':info[0])}</b><p>${esc(isDagger?'علامة من علامات الرسم العثماني تُقرأ ألفًا في موضعها.':info[1])}</p>`;};
      el.addEventListener('click',activate);
      el.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){activate(ev);}});
    });
  }

  /* ── Tokenize Quran Uthmani text 1:1 with QUL Madani word slots ── */
  function tokenizeAyah(s,a){
    const key=`${s}:${a}`;
    if(ayahTokenCache.has(key))return ayahTokenCache.get(key);
    const su=getSurah(s), v=su?.verses?.find(x=>Number(x.a)===Number(a));
    if(!v)return [];
    const rawToks=String(v.text||'').trim().split(/\s+/).filter(Boolean);
    const out=[];
    for(let i=0;i<rawToks.length;i++){
      const tok=rawToks[i];
      if(/^[\u06D6-\u06ED\u06DE\u06E9]+$/u.test(tok) && out.length){
        out[out.length-1]+=tok;
      }else if(Number(s)===37 && Number(a)===130 && tok==='إِلْ' && rawToks[i+1]==='يَاسِينَ'){
        out.push('إِلْ يَاسِينَ');
        i++;
      }else{
        out.push(tok);
      }
    }
    ayahTokenCache.set(key,out);
    return out;
  }

  /* ── QUL per-page QPC V2 font loading + Cache Storage persistence ── */
  function pageFontUrl(p){return `${QUL_FONT_CDN}/p${p}.woff2?v=3.2`}
  function pageFontFamily(p){return `RafiqQpcV2P${p}`}

  async function ensurePageFont(p,{force=false,prefetchOnly=false}={}){
    const cur=fontState.get(p);
    if(cur?.status==='loaded' && (!prefetchOnly || cur.cached))return {ok:true,family:cur.family};
    if(!force && fontPromises.has(p))return fontPromises.get(p);

    const job=(async()=>{
      const url=pageFontUrl(p), family=pageFontFamily(p);
      let buffer=null;
      // 1) Try Cache Storage first (works 100% offline)
      if(typeof caches!=='undefined'){
        try{
          const cache=await caches.open(QUL_FONT_CACHE);
          const match=await cache.match(url);
          if(match && match.ok)buffer=await match.arrayBuffer();
        }catch{}
      }
      // 2) Fetch from QUL CDN if missing and online
      if(!buffer && navigator.onLine){
        const ac=new AbortController();
        const tid=setTimeout(()=>ac.abort(),6000);
        try{
          const res=await fetch(url,{mode:'cors',signal:ac.signal});
          if(res && res.ok){
            if(typeof caches!=='undefined'){
              try{const cache=await caches.open(QUL_FONT_CACHE);await cache.put(url,res.clone());}catch{}
            }
            buffer=await res.arrayBuffer();
          }
        }catch{}finally{clearTimeout(tid);}
      }
      if(!buffer){
        if(!prefetchOnly)fontState.set(p,{status:'error',family});
        return {ok:false,reason:navigator.onLine?'network':'offline'};
      }
      if(prefetchOnly)return {ok:true,family};
      try{
        const face=new FontFace(family,buffer);
        await face.load();
        document.fonts.add(face);
        fontState.set(p,{status:'loaded',family,cached:true});
        updateCacheBadge();
        return {ok:true,family};
      }catch{
        fontState.set(p,{status:'error',family});
        return {ok:false,reason:'decode'};
      }
    })();

    if(!prefetchOnly){
      fontPromises.set(p,job);
      try{return await job;}finally{fontPromises.delete(p);}
    }
    return job;
  }

  function prefetchNeighborFonts(p){
    if(!navigator.onLine || navigator.connection?.saveData)return;
    const run=()=>{
      if(p<604)ensurePageFont(p+1,{prefetchOnly:true}).catch(()=>{});
      if(p>1)ensurePageFont(p-1,{prefetchOnly:true}).catch(()=>{});
    };
    if('requestIdleCallback' in window)requestIdleCallback(run,{timeout:2000});
    else setTimeout(run,350);
  }

  async function updateCacheBadge(){
    const el=$('#mushafCacheStatus');
    if(!el)return;
    if(typeof caches==='undefined'){el.textContent='تخطيط QUL';return;}
    try{
      const c=await caches.open(QUL_FONT_CACHE);
      const keys=await c.keys();
      el.textContent=keys.length?`${keys.length} / 604 خط محفوظ`:'جاهز';
    }catch{el.textContent='جاهز';}
  }

  /* ── Index Drawer (Surahs / Juz / Pages) + Jump Selectors ── */
  function renderIndex(){
    const box=$('#mushafSurahList');
    if(!box)return;
    const q=($('#mushafSearch')?.value||'').trim();
    const list=quran.filter(s=>!q||String(s.s)===q||String(s.name).includes(q));
    const AR=window.RAFIQ_AR;
    const IDX=window.RAFIQ_QURAN_INDEX;
    const activeSurahs=pageSurahs(pageNo);
    box.innerHTML=list.map(s=>{
      const startPg=IDX?.surahStartPage?.(s.s)||1;
      const isAct=activeSurahs.includes(Number(s.s));
      return `<button type="button" class="mushaf-surah-btn ${isAct?'active':''}" data-sura="${s.s}" data-page="${startPg}"><span class="mushaf-surah-num">${s.s}</span><span class="mushaf-surah-name">${esc(s.name)}</span><span class="mushaf-surah-meta">${esc(s.type||'')} · ${AR?AR.count(s.count,'ayah'):s.count+' آية'} · ص ${startPg}</span></button>`;
    }).join('')||'<div class="mushaf-empty">لا توجد سورة مطابقة.</div>';
    box.querySelectorAll('[data-sura]').forEach(b=>b.onclick=()=>{
      const s=Number(b.dataset.sura)||1;
      goToSurah(s);
    });

    const juzBox=$('#mushafJuzList');
    if(juzBox && !juzBox.dataset.built){
      juzBox.dataset.built='1';
      juzBox.innerHTML=Array.from({length:30},(_,i)=>{
        const j=i+1, sp=IDX?.juzStartPage?.(j)||1, meta=IDX?.pageMeta?.(sp);
        const sName=meta?getSurah(meta.start.s)?.name||'':'';
        return `<button type="button" class="mushaf-surah-btn mushaf-juz-btn" data-juz="${j}" data-page="${sp}"><span class="mushaf-surah-num">${j}</span><span class="mushaf-surah-name">الجزء ${j}</span><span class="mushaf-surah-meta">${esc(sName)} · ص ${sp}</span></button>`;
      }).join('');
      juzBox.querySelectorAll('[data-juz]').forEach(b=>b.onclick=()=>goToPage(Number(b.dataset.page)||1,{scroll:true}));
    }
    if(juzBox){
      const curJuz=IDX?.pageMeta?.(pageNo)?.juz||1;
      juzBox.querySelectorAll('.mushaf-juz-btn').forEach(b=>b.classList.toggle('active',Number(b.dataset.juz)===curJuz));
    }

    const pgBox=$('#mushafPageGrid');
    if(pgBox && !pgBox.dataset.built){
      pgBox.dataset.built='1';
      pgBox.innerHTML=Array.from({length:604},(_,i)=>`<button type="button" class="mushaf-page-chip" data-pg="${i+1}">${i+1}</button>`).join('');
      pgBox.querySelectorAll('[data-pg]').forEach(b=>b.onclick=()=>goToPage(Number(b.dataset.pg)||1,{scroll:true}));
    }
    if(pgBox){
      pgBox.querySelectorAll('.mushaf-page-chip').forEach(b=>b.classList.toggle('active',Number(b.dataset.pg)===pageNo));
    }
  }

  function populateJumpSelects(){
    const ss=$('#mushafSurahSelect');
    if(ss && !ss.options.length && quran.length){
      ss.innerHTML=quran.map(s=>`<option value="${s.s}">${s.s}. ${esc(s.name)}</option>`).join('');
      ss.addEventListener('change',()=>goToSurah(Number(ss.value)||1));
    }
    const js=$('#mushafJuzSelect');
    if(js && !js.options.length){
      js.innerHTML=Array.from({length:30},(_,i)=>`<option value="${i+1}">الجزء ${i+1}</option>`).join('');
      js.addEventListener('change',()=>{
        const sp=window.RAFIQ_QURAN_INDEX?.juzStartPage?.(Number(js.value)||1)||1;
        goToPage(sp,{scroll:true});
      });
    }
  }

  /* ── Ayah Share State ── */
  let activeSharePayload=null;
  let currentShareTheme='mihrab';

  function openAyahShareModal(su,v){
    const modal=$('#ayahShareModal');if(!modal)return;
    activeSharePayload={su,v};
    const sub=$('#shareModalSubtitle');if(sub)sub.textContent=`${su.name} · الآية ${v.a}`;
    const txt=$('#sharePreviewText');if(txt)txt.textContent=`﴿ ${v.text} ﴾`;
    const ref=$('#sharePreviewRef');if(ref)ref.textContent=`سورة ${su.name} · الآية ${v.a}`;
    const prev=$('#ayahSharePreview');
    if(prev)prev.className=`ayah-share-preview-card preview-theme-${currentShareTheme||'mihrab'}`;
    modal.classList.add('open','active');modal.setAttribute('aria-hidden','false');
  }
  function closeAyahShareModal(){
    const modal=$('#ayahShareModal');if(!modal)return;
    modal.classList.remove('open','active');modal.setAttribute('aria-hidden','true');
    activeSharePayload=null;
  }
  async function shareAyah(s,a){
    const su=quran.find(x=>Number(x.s)===Number(s)),v=su?.verses?.find(x=>Number(x.a)===Number(a));
    if(!su||!v)return;
    openAyahShareModal(su,v);
  }
  const toAr=n=>String(n).replace(/\d/g,d=>'٠١٢٣٤٥٦٧٨٩'[d]);

  /* ── Floating ayah action bar (fixed bottom, outside inline flow) ── */
  function getAyahBar(){
    let bar=document.getElementById('mushafAyahBar');
    if(!bar){
      bar=document.createElement('div');
      bar.id='mushafAyahBar';
      bar.setAttribute('hidden','');
      bar.setAttribute('role','toolbar');
      bar.setAttribute('aria-label','أدوات الآية');
      document.body.appendChild(bar);
    }
    return bar;
  }
  function syncAyahBarPosition(){
    const bar=document.getElementById('mushafAyahBar');
    if(!bar||bar.hasAttribute('hidden'))return;
    if(document.body.dataset.view!=='quran'){hideAyahBar();return;}
    let bottomPx=24;
    const bnav=document.getElementById('bottomNav');
    if(bnav&&getComputedStyle(bnav).display!=='none'){
      const br=bnav.getBoundingClientRect();
      if(br.height>0&&br.top<window.innerHeight)bottomPx=Math.max(bottomPx,Math.ceil(window.innerHeight-br.top+10));
    }
    const player=document.getElementById('floatingPlayer');
    if(player&&player.classList.contains('active')&&getComputedStyle(player).display!=='none'){
      const pr=player.getBoundingClientRect();
      const ph=pr.height||parseInt(player.style.height)||0;
      const ptop=pr.height>0?pr.top:(window.innerHeight-(parseInt(player.style.bottom)||0)-ph);
      if(ph>0&&ptop<window.innerHeight)bottomPx=Math.max(bottomPx,Math.ceil(window.innerHeight-ptop+12));
    }
    bar.style.setProperty('bottom',bottomPx+'px','important');
  }
  function hideAyahBar(){
    const bar=document.getElementById('mushafAyahBar');
    if(bar){bar.setAttribute('hidden','');bar.style.removeProperty('bottom');}
  }
  function clearAyahSelection(){
    hideAyahBar();
    selectedAyah=0;
    document.querySelectorAll('#mushafVerses .mushaf-ayah.selected').forEach(el=>el.classList.remove('selected'));
  }
  function showAyahBar(su,a,row){
    if(document.body.dataset.view!=='quran'||!row||!row.classList.contains('selected')){hideAyahBar();return;}
    const bar=getAyahBar();
    const sNo=Number(su.s), aNo=Number(a);
    const lastState=window.RAFIQ_API?.state?.last;
    const isMarked=(Number(lastState?.s)===sNo && Number(lastState?.a)===aNo) || (selectedSurah===sNo && selectedAyah===aNo);
    bar.innerHTML=`
      <button type="button" class="ayah-action-btn ayah-action-btn-close" title="إغلاق" id="mushafBarClose">✕</button>
      <button type="button" class="ayah-action-btn" data-play="${aNo}"><span class="ayah-ico" data-ico="play"></span> استماع</button>
      <button type="button" class="ayah-action-btn" data-study="${aNo}"><span class="ayah-ico" data-ico="study"></span> دراسة</button>
      <button type="button" class="ayah-action-btn" data-mark="${aNo}"><span class="ayah-ico" data-ico="${isMarked?'pinned':'pin'}"></span> حفظ الموضع</button>
      <button type="button" class="ayah-action-btn" data-share="${aNo}"><span class="ayah-ico" data-ico="share"></span> مشاركة</button>
      <button type="button" class="ayah-action-btn" data-voice-recite="${aNo}" title="سمّع بصوتك من الآية دي لآخر الصفحة">🎙 سمّع بصوتك</button>
      ${(window.RAFIQ_KNOW?.hasAyahKnowledge?.(sNo,aNo) ?? window.RAFIQ_KNOW?.itemsForAyah?.(sNo,aNo)?.length)?`<button type="button" class="ayah-action-btn" data-rk-dawabit="${aNo}" title="ضوابط المتشابهات والربط للآية دي">📌 ضابط</button>`:''}
      ${window.RAFIQ_WARSH?.ayahHasDiff?.(sNo,aNo)?`<button type="button" class="ayah-action-btn" data-warsh-listen="${aNo}" title="اسمع الفرق بين حفص وورش في الآية دي">🎧 اسمع الفرق</button>`:''}
    `;
    bar.removeAttribute('hidden');
    syncAyahBarPosition();
    bar.querySelector('#mushafBarClose').onclick=()=>{
      clearAyahSelection();
      savePosition();
    };
    bar.querySelector('[data-play]').onclick=()=>playAyah(sNo,aNo);
    bar.querySelector('[data-study]').onclick=()=>openStudy(sNo,aNo);
    bar.querySelector('[data-share]').onclick=()=>shareAyah(sNo,aNo);
    bar.querySelector('[data-voice-recite]').onclick=()=>openVoiceRecite({s:sNo,a:aNo});
    const rk=bar.querySelector('[data-rk-dawabit]'); if(rk) rk.onclick=e=>{e.stopPropagation();window.RAFIQ_KNOW.openAyah(sNo,aNo);};
    const wl=bar.querySelector('[data-warsh-listen]'); if(wl) wl.onclick=e=>{e.stopPropagation();window.RAFIQ_WARSH.showAyahDiff(sNo,aNo,wl);};
    const markBtn=bar.querySelector('[data-mark]');
    if(markBtn) markBtn.onclick=()=>{
      selectedSurah=sNo;selectedAyah=aNo;surahNo=sNo;
      savePosition();
      if(window.RAFIQ_API?.state){
        window.RAFIQ_API.state.last={s:sNo,a:aNo};
        window.RAFIQ_API.save?.();
      }
      const box=$('#mushafVerses');
      if(box) box.querySelectorAll('.mushaf-ayah').forEach(el=>el.classList.toggle('selected',Number(el.dataset.surah)===sNo && Number(el.dataset.ayah)===aNo));
      markBtn.innerHTML=`<span class="ayah-ico" data-ico="pinned"></span> موضع القراءة`;
      toast(`تم حفظ موضع قراءتك في ${su.name} · الآية ${aNo} 📍`);
      window.dispatchEvent(new CustomEvent('rafiq-glow', { detail: { type: 'ward', msg: 'تم حفظ موضع قراءتك في المصحف 📍' } }));
    };
  }

  /* ── Page Metadata & QUL Line Rendering ── */
  function pageSurahs(p){
    const lines=qulLayout?.pages?.[p-1];
    if(Array.isArray(lines)){
      const seen=new Set();
      for(const l of lines){
        if(l[0]==='S')seen.add(Number(l[1]));
        else if(typeof l[0]==='number')for(const r of l[1])seen.add(Number(r[0]));
      }
      if(seen.size)return [...seen];
    }
    const meta=window.RAFIQ_QURAN_INDEX?.pageMeta?.(p);
    if(meta){
      const out=[];
      for(let s=meta.start.s;s<=meta.end.s;s++)out.push(s);
      return out;
    }
    return [surahNo||1];
  }

  function inTaskHighlight(s,a){
    if(!highlightRange)return false;
    const pt=Number(s)*1000+Number(a);
    const st=Number(highlightRange.start.s)*1000+Number(highlightRange.start.a);
    const en=Number(highlightRange.end.s)*1000+Number(highlightRange.end.a);
    return pt>=st && pt<=en;
  }

  function buildPageHtml(p,fontInfo){
    const lines=qulLayout?.pages?.[p-1];
    const IDX=window.RAFIQ_QURAN_INDEX;
    const meta=IDX?.pageMeta?.(p)||{page:p,start:{s:surahNo,a:1},end:{s:surahNo,a:1},juz:1};
    const surahIds=pageSurahs(p);
    const surahNames=surahIds.map(id=>getSurah(id)?.name).filter(Boolean).join(' · ');
    const useQpc=Boolean(fontInfo?.ok && fontInfo.family);
    const seenIds=new Set();
    const AR=window.RAFIQ_AR;

    let linesHtml='';
    if(Array.isArray(lines)){
      const ayahLastIndex=new Map();
      for(const l of lines){
        if(typeof l[0]==='number'){
          for(const [s,a] of l[1]){
            const k=`${s}:${a}`;
            if(!ayahLastIndex.has(k))ayahLastIndex.set(k,tokenizeAyah(s,a).length+1);
          }
        }
      }
      const isSpecialShortPage=(p<=2);
      linesHtml=lines.map((l,idx)=>{
        if(l[0]==='S'){
          const su=getSurah(l[1]);
          const cnt=AR?AR.count(su?.count||0,'ayah'):`${su?.count||0} آية`;
          return `<div class="mushaf-line mushaf-line-surah" data-line="${idx+1}" data-surah="${l[1]}"><div class="surah-header-ornament mushaf-page-surah-banner"><div class="surah-title-wrap"><span class="surah-side-ornament">۞</span><h2 class="surah-main-name">سُورَةُ ${esc(su?.name||'')}</h2><span class="surah-side-ornament">۞</span></div><div class="surah-meta-row"><span>${esc(su?.type||'')}</span><span>•</span><span>${cnt}</span></div></div></div>`;
        }
        if(l[0]==='B'){
          return `<div class="mushaf-line mushaf-line-basm" data-line="${idx+1}"><span class="basmala-text">بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ</span></div>`;
        }
        if(l[0]==='E'){
          return isSpecialShortPage?'':`<div class="mushaf-line mushaf-line-empty" data-line="${idx+1}" aria-hidden="true"></div>`;
        }
        const [isCenter,runs]=l;
        const runsHtml=runs.map(([s,a,wStart,glyphs])=>{
          const su=getSurah(s);
          const k=`${s}:${a}`;
          const isFirst=!seenIds.has(k);
          seenIds.add(k);
          const isSel=(Number(s)===selectedSurah && Number(a)===selectedAyah);
          const inTask=inTaskHighlight(s,a);
          const toks=tokenizeAyah(s,a);
          const endSlot=ayahLastIndex.get(k)||(toks.length+1);
          let inner='';
          if(useQpc){
            inner=glyphs.map((g,gi)=>`<span class="mushaf-word" data-loc="${s}:${a}:${wStart+gi}">${esc(g)}</span>`).join(' ');
          }else{
            inner=glyphs.map((_,gi)=>{
              const wPos=wStart+gi;
              if(wPos>=endSlot){
                return `<span class="ayah-number-badge" aria-label="آية ${a}"><span>${toAr(a)}</span></span>`;
              }
              const wordText=toks[wPos-1]||'';
              return wordText?`<span class="mushaf-word mushaf-word-unicode" data-loc="${s}:${a}:${wPos}">${esc(wordText)}</span>`:'';
            }).filter(Boolean).join(' ');
          }
          const idAttr=isFirst?`id="mushaf-ayah-${s}-${a}"`:'';
          const cls=`mushaf-ayah${isSel?' selected':''}${inTask?' in-task-range':''}`;
          return `<span class="${cls}" ${idAttr} data-surah="${s}" data-ayah="${a}"><span class="mushaf-ayah-text" tabindex="0" role="button" aria-label="${esc(su?.name||'')} · الآية ${a}">${inner}</span></span>`;
        }).join(' ');
        return `<div class="mushaf-line mushaf-line-ayah ${isCenter?'is-centered':'is-justified'}" data-line="${idx+1}">${runsHtml}</div>`;
      }).join('');
    }else{
      // Ultimate defensive fallback if layout JSON wasn't loaded
      const su=getSurah(surahNo);
      linesHtml=(su?.verses||[]).map(v=>`<div class="mushaf-line mushaf-line-ayah is-justified"><span class="mushaf-ayah ${Number(v.a)===selectedAyah?'selected':''}" id="mushaf-ayah-${su.s}-${v.a}" data-surah="${su.s}" data-ayah="${v.a}"><span class="mushaf-ayah-text" tabindex="0" role="button">${esc(v.text)} <span class="ayah-number-badge"><span>${toAr(v.a)}</span></span></span></span></div>`).join('');
    }

    const fontStyle=useQpc?`style="--qpc-page-font:'${fontInfo.family}'"`:'';
    return `
      <div class="mushaf-sheet-meta"><span>الجزء ${meta.juz}</span><span>${esc(surahNames)}</span></div>
      <div class="mushaf-page-lines ${useQpc?'is-qpc-v2':'is-unicode-fallback'} ${pageNo<=2?'is-opening-page':''}" ${fontStyle}>${linesHtml}</div>
      <div class="mushaf-sheet-footer"><span>صفحة ${pageNo} من 604</span></div>
    `;
  }

  function isGharibEnabled(){
    if(document.body?.dataset?.gharibUnderlines==='off')return false;
    if(window.RAFIQ_API?.state?.prefs?.showGharibUnderlines===false)return false;
    return true;
  }

  function closeGharibPopover(){
    const pop=document.getElementById('mushafGharibPopover');
    if(pop)pop.remove();
  }

  function showGharibPopover(anchorEl,info){
    closeGharibPopover();
    if(!anchorEl||!info)return;
    const su=getSurah(info.s);
    const pop=document.createElement('div');
    pop.id='mushafGharibPopover';
    pop.className='mushaf-gharib-popover';
    pop.setAttribute('role','dialog');
    pop.setAttribute('aria-label',`معنى ${info.word}`);
    pop.innerHTML=`
      <div class="mushaf-gharib-pop-head">
        <div><strong>﴿ ${esc(info.word)} ﴾</strong><small>${esc(su?.name||'')} · آية ${info.a}</small></div>
        <button type="button" class="mushaf-gharib-pop-close" aria-label="إغلاق">✕</button>
      </div>
      <div class="mushaf-gharib-pop-meaning">${esc(info.meaning)}</div>
      <footer class="mushaf-gharib-pop-source">المصدر: ${esc(info.source||'السراج في بيان غريب القرآن — Quranpedia.net')}</footer>
    `;
    document.body.appendChild(pop);
    pop.querySelector('.mushaf-gharib-pop-close').onclick=closeGharibPopover;

    const r=anchorEl.getBoundingClientRect();
    const pr=pop.getBoundingClientRect();
    const left=Math.max(12,Math.min(window.innerWidth-pr.width-12,r.left+(r.width/2)-(pr.width/2)));
    const preferTop=r.bottom+pr.height+12>window.innerHeight && r.top-pr.height-12>12;
    const top=preferTop?Math.max(12,r.top-pr.height-8):Math.min(window.innerHeight-pr.height-12,r.bottom+8);
    pop.style.left=`${Math.round(left)}px`;
    pop.style.top=`${Math.round(top)}px`;

    window.RAFIQ_MEM?.addLexiconEntries?.([{...info,page:pageNo}]);
  }

  // تطبيع النص العربي لمطابقة كلمات الغريب مع كلمات الصفحة (بيستخدمه annotatePageGharib)
  function normalizeArabic(text){
    return String(text||'')
      .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g,'')
      .replace(/[أإآٱ]/g,'ا')
      .replace(/ة/g,'ه')
      .replace(/ى/g,'ي')
      .replace(/\u0640/g,'')
      .replace(/[^\u0621-\u063A\u0641-\u064A\s]/g,'')
      .replace(/\s+/g,' ')
      .trim();
  }

  async function annotatePageGharib(p,box,seq){
    if(!box||!CONTENT?.getPageGharib)return;
    box.classList.toggle('no-gharib-underlines',!isGharibEnabled());
    const seen=new Set();
    const pts=[];
    box.querySelectorAll('.mushaf-ayah[data-surah][data-ayah]').forEach(el=>{
      const s=Number(el.dataset.surah), a=Number(el.dataset.ayah);
      const k=`${s}:${a}`;
      if(s&&a&&!seen.has(k)){seen.add(k);pts.push({s,a});}
    });
    if(!pts.length)return;
    const res=await CONTENT.getPageGharib(p,pts);
    if(seq!==renderSeq || !box.isConnected)return;
    const items=(res?.items||[]).filter(x=>x&&!x.isWholeAyah&&x.word&&x.meaning);
    if(!items.length)return;

    window.RAFIQ_MEM?.addLexiconEntries?.(items.map(x=>({...x,page:p})));

    const nextMap=new Map();
    const stripLead=w=>w.replace(/^[وفبل]/u,'');
    for(const item of items){
      const toks=tokenizeAyah(item.s,item.a).map(t=>normalizeArabic(t));
      const gWords=normalizeArabic(item.word).split(/\s+/).filter(Boolean);
      if(!toks.length || !gWords.length)continue;
      let matchStart=-1;
      for(let i=0;i<=toks.length-gWords.length;i++){
        let ok=true;
        for(let j=0;j<gWords.length;j++){
          const tw=toks[i+j], gw=gWords[j];
          if(tw===gw)continue;
          if(gw.length>=2 && (stripLead(tw)===gw || tw===stripLead(gw)))continue;
          ok=false;break;
        }
        if(ok){matchStart=i;break;}
      }
      if(matchStart<0){
        for(let i=0;i<toks.length;i++){
          if(gWords.some(gw=>gw.length>=3 && toks[i] && toks[i].includes(gw))){matchStart=i;break;}
        }
      }
      if(matchStart>=0){
        const spanLen=Math.max(1,gWords.length);
        for(let j=0;j<spanLen;j++){
          const loc=`${item.s}:${item.a}:${matchStart+j+1}`;
          nextMap.set(loc,item);
          const wordEl=box.querySelector(`.mushaf-word[data-loc="${loc}"]`);
          if(wordEl)wordEl.classList.add('is-gharib-word');
        }
      }
    }
    gharibWordMap=nextMap;
  }

  function closeRedWordPopover(){
    const pop=document.getElementById('mushafRedWordPopover');
    if(pop)pop.remove();
  }

  function showRedWordPopover(anchorEl,info){
    closeGharibPopover();
    closeRedWordPopover();
    if(!anchorEl||!info)return;
    const su=getSurah(info.s);
    const pop=document.createElement('div');
    pop.id='mushafRedWordPopover';
    pop.className='mushaf-gharib-popover is-red-word-pop';
    pop.setAttribute('role','dialog');
    pop.innerHTML=`
      <div class="mushaf-gharib-pop-head">
        <div><strong>🔴 ${esc(info.wordText||'كلمة متعلمة')}</strong><small>${esc(su?.name||'')} · آية ${info.a} · مراجعات نظيفة: ${Number(info.cleanReviews||0)} / 2</small></div>
        <button type="button" class="mushaf-gharib-pop-close" aria-label="إغلاق">✕</button>
      </div>
      <div class="mushaf-gharib-pop-meaning">تختفي هذه العلامة تلقائيًا بعد مراجعتين نظيفتين متتاليتين، أو يمكنك إزالتها يدويًا الآن.</div>
      <button type="button" class="btn" id="mushafRemoveRedWordBtn">إزالة العلامة يدويًا</button>
    `;
    document.body.appendChild(pop);
    pop.querySelector('.mushaf-gharib-pop-close').onclick=closeRedWordPopover;
    pop.querySelector('#mushafRemoveRedWordBtn').onclick=()=>{
      window.RAFIQ_MEM?.removeRedWord?.(info.id);
      closeRedWordPopover();
    };
    const r=anchorEl.getBoundingClientRect();
    const pr=pop.getBoundingClientRect();
    const left=Math.max(12,Math.min(window.innerWidth-pr.width-12,r.left+(r.width/2)-(pr.width/2)));
    const top=Math.min(window.innerHeight-pr.height-12,r.bottom+8);
    pop.style.left=`${Math.round(left)}px`;
    pop.style.top=`${Math.round(top)}px`;
  }

  function applyRedWordsOnPage(p,box){
    if(!box)return;
    box.querySelectorAll('.mushaf-word.is-red-mistake-word').forEach(el=>{
      el.classList.remove('is-red-mistake-word');
      delete el.dataset.redId;
    });
    const reds=window.RAFIQ_MEM?.getRedWordsForPage?.(p)||[];
    for(const r of reds){
      const el=box.querySelector(`.mushaf-word[data-loc="${r.s}:${r.a}:${r.wordIdx}"]`);
      if(el){
        el.classList.add('is-red-mistake-word');
        el.dataset.redId=r.id;
      }
    }
  }

  function wirePageInteractions(box){
    box.querySelectorAll('.mushaf-ayah-text').forEach(t=>{
      const activate=(ev)=>{
        const redTarget=ev?.target?.closest?.('.mushaf-word.is-red-mistake-word');
        if(redTarget && !maskMode){
          const reds=window.RAFIQ_MEM?.getRedWordsForPage?.(pageNo)||[];
          const rInfo=reds.find(r=>r.id===redTarget.dataset.redId);
          if(rInfo){
            ev.preventDefault();
            ev.stopPropagation();
            showRedWordPopover(redTarget,rInfo);
            return;
          }
        }
        const wordTarget=ev?.target?.closest?.('.mushaf-word.is-gharib-word');
        if(wordTarget && isGharibEnabled() && !maskMode){
          const info=gharibWordMap.get(wordTarget.dataset.loc||'');
          if(info){
            ev.preventDefault();
            ev.stopPropagation();
            showGharibPopover(wordTarget,info);
            return;
          }
        }
        closeGharibPopover();
        const row=t.closest('.mushaf-ayah');
        const s=Number(row?.dataset?.surah);
        const a=Number(row?.dataset?.ayah);
        if(!s||!a)return;
        const allForAyah=box.querySelectorAll(`.mushaf-ayah[data-surah="${s}"][data-ayah="${a}"]`);
        if(maskMode){
          const revealNow=!t.classList.contains('revealed');
          allForAyah.forEach(el=>el.querySelector('.mushaf-ayah-text')?.classList.toggle('revealed',revealNow));
          return;
        }
        const wasSelected=row.classList.contains('selected');
        box.querySelectorAll('.mushaf-ayah.selected').forEach(el=>el.classList.remove('selected'));
        hideAyahBar();
        if(!wasSelected){
          allForAyah.forEach(el=>el.classList.add('selected'));
          selectedSurah=s;surahNo=s;selectedAyah=a;
          savePosition();
          showAyahBar(getSurah(s),a,row);
        }else{
          selectedAyah=0;
          savePosition();
        }
      };
      t.onclick=activate;
      t.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate(e);}};
    });
  }

  function syncToolbarAndMemorizeBtn(){
    const IDX=window.RAFIQ_QURAN_INDEX;
    const meta=IDX?.pageMeta?.(pageNo)||{page:pageNo,start:{s:surahNo,a:1},end:{s:surahNo,a:1},juz:1};
    const surahIds=pageSurahs(pageNo);
    const surahNames=surahIds.map(id=>getSurah(id)?.name).filter(Boolean).join(' · ');
    const titleEl=$('#mushafSurahTitle'), metaEl=$('#mushafSurahMeta');
    if(titleEl)titleEl.textContent=`صفحة ${pageNo}`;
    if(metaEl)metaEl.textContent=`${surahNames} · الجزء ${meta.juz}`;

    const prevBtn=$('#mushafPrev'), nextBtn=$('#mushafNext');
    if(prevBtn)prevBtn.disabled=pageNo<=1;
    if(nextBtn)nextBtn.disabled=pageNo>=604;

    const pi=$('#mushafPageInput');if(pi)pi.value=String(pageNo);
    const ss=$('#mushafSurahSelect');if(ss&&surahIds[0])ss.value=String(surahIds[0]);
    const js=$('#mushafJuzSelect');if(js)js.value=String(meta.juz);
  }

  /* 29 نوفمبر: «🎙 سمّع بصوتك» — بيفتح شاشة التسميع بالصوت (نفس شاشة «النهارده») للصفحة الحالية،
     أو من آية معيّنة لآخر الصفحة. */
  function openVoiceRecite(from=null){
    const meta=window.RAFIQ_QURAN_INDEX?.pageMeta?.(pageNo);
    if(!meta?.start||!meta?.end){toast('بيانات الصفحة مش جاهزة لسه.');return null;}
    const start=from?{s:Number(from.s),a:Number(from.a)}:{...meta.start};
    hideAyahBar();
    return window.RAFIQ_MEM?.openFreeRecitation?.({start,end:{...meta.end}})||null;
  }

  /* 29 نوفمبر: سطور مصحف المدينة لازم كل سطر يفضل سطر واحد زي المصحف الورقي.
     الخط الثابت (25px) كان أعرض من شاشة الموبايل، فكل سطر بيتكسر لسطرين والـ justify بيفرد المسافات
     (فراغات كبيرة بين «هم» و«بمؤمنين»). دلوقتي حجم الخط بيتحسب لكل صفحة على عرض الشاشة:
     أعرض سطر يملا العرض بالظبط، والسطور مش بتتكسر، والفرد بيبقى بسيط زي المصحف. */
  function fitPageLines(box){
    const wrap=box?.querySelector?.('.mushaf-page-lines');
    if(!wrap)return null;
    const lines=[...wrap.querySelectorAll('.mushaf-line-ayah[data-line]')];
    if(!lines.length)return null;
    wrap.classList.remove('is-fitted');
    wrap.style.removeProperty('--mushaf-fit-size');
    wrap.style.removeProperty('max-width');
    const avail=wrap.clientWidth;
    if(!avail)return null;
    const rootSize=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ayah-font-size'))||25;
    const measure=()=>{
      wrap.classList.add('is-measuring');
      let w=0;for(const l of lines)w=Math.max(w,l.getBoundingClientRect().width);
      wrap.classList.remove('is-measuring');
      return w;
    };
    const natural=measure();
    if(!natural)return null;
    let size=Math.min(rootSize,rootSize*avail/natural*0.985);
    size=Math.max(10,Math.floor(size*10)/10);
    wrap.style.setProperty('--mushaf-fit-size',size+'px');
    wrap.classList.add('is-fitted');
    // الـ padding حوالين كل آية مش بيتكبّر مع الخط، فنتأكد إن مفيش سطر خرج برا العرض
    for(let i=0;i<4;i++){
      const over=lines.some(l=>l.scrollWidth>l.clientWidth+1);
      if(!over)break;
      size=Math.floor(size*0.97*10)/10;
      wrap.style.setProperty('--mushaf-fit-size',size+'px');
    }
    // لو المستخدم اختار خط أصغر من عرض الشاشة: الصفحة تضيق على قد أعرض سطر بدل ما المسافات تتفرد
    wrap.classList.add('is-measuring');
    const widths=lines.map(l=>l.getBoundingClientRect().width);
    wrap.classList.remove('is-measuring');
    const maxW=Math.max(...widths);
    let target=avail;
    if(size>=rootSize-0.05 && maxW && maxW<avail-2){target=Math.ceil(maxW+2);wrap.style.maxWidth=target+'px';}
    // سطر أقصر بكتير من باقي السطور (بيحصل في النص الاحتياطي): يتوسّط بدل ما الفراغات بين كلماته تكبر
    lines.forEach((l,i)=>l.classList.toggle('fit-loose',!l.classList.contains('is-centered') && widths[i]<target*0.86));
    wrap.dataset.fitSize=String(size);
    // لو فيه خط لسه بيتحمّل (الجهاز بطيء): القياس ده مؤقت — نعيده لما الخطوط تخلص (loadingdone ساعات بيفوت لو التحميل بدأ قبل ما نسمع)
    if(document.fonts?.status==='loading' && !fitPageLines._waiting){fitPageLines._waiting=true;document.fonts.ready.then(()=>{fitPageLines._waiting=false;scheduleFit();});}
    return size;
  }
  let fitRaf=0;
  function scheduleFit(){
    cancelAnimationFrame(fitRaf);
    fitRaf=requestAnimationFrame(()=>fitPageLines($('#mushafVerses')));
  }

  async function renderPage(scroll=false,opts={}){
    const box=$('#mushafVerses');if(!box)return;
    const seq=++renderSeq;
    pageNo=Math.max(1,Math.min(604,Number(pageNo)||1));
    const surahIds=pageSurahs(pageNo);
    if(surahIds.length && !surahIds.includes(surahNo))surahNo=surahIds[0];

    box.classList.toggle('mask-mode',maskMode);
    box.classList.toggle('no-gharib-underlines',!isGharibEnabled());
    closeGharibPopover();
    closeRedWordPopover();
    gharibWordMap=new Map();
    const panel=$('#ayahStudyPanel');
    if(panel&&box.contains(panel)){panel.hidden=true;box.after(panel);}

    syncToolbarAndMemorizeBtn();
    renderIndex();

    const cachedMemFont=fontState.get(pageNo);
    const warnEl=$('#mushafFontWarning');

    // 29/11 سرعة: من غير «قفزة» — لو خط الصفحة مش في الذاكرة، نستنى شوية صغيرة (غالبًا جاي من الكاش) وإحنا عارضين هيكل الصفحة،
    // فتطلع بخطها الصح من أول مرة. لو اتأخر (أول مرة أونلاين) نعرض النص الاحتياطي ونبدّل بهدوء من غير ما ارتفاع الصفحة يتغيّر.
    let firstFont=cachedMemFont?.status==='loaded'?cachedMemFont:null, fontDone=Boolean(firstFont);
    const keepH=box.querySelector('.mushaf-page-lines')?box.offsetHeight:0;
    if(keepH)box.style.minHeight=keepH+'px';
    if(!firstFont && !opts.forceFont){
      if(!keepH)box.innerHTML=mushafSkeletonHtml();
      box.classList.add('is-page-loading');
      const quick=await Promise.race([ensurePageFont(pageNo),new Promise(r=>setTimeout(()=>r(null),navigator.onLine===false?60:280))]); // من غير نت: الخط يا في الكاش (بيرجع فورًا) يا مش هييجي — مانستناش
      if(seq!==renderSeq)return;
      if(quick?.ok){firstFont=quick;fontDone=true;}
    }
    box.classList.remove('is-page-loading');
    box.innerHTML=buildPageHtml(pageNo,firstFont);
    fitPageLines(box);
    wirePageInteractions(box);
    annotatePageGharib(pageNo,box,seq);
    applyRedWordsOnPage(pageNo,box);
    if(warnEl)warnEl.hidden=true;

    if(scroll)document.querySelector('#mushafTop')?.scrollIntoView({behavior:'smooth',block:'start'});
    if(opts.direction){
      box.classList.remove('page-flip-next','page-flip-prev');
      void box.offsetWidth;
      box.classList.add(opts.direction==='next'?'page-flip-next':'page-flip-prev');
    }

    if(!fontDone || opts.forceFont){
      const res=await ensurePageFont(pageNo,{force:Boolean(opts.forceFont)});
      if(seq!==renderSeq)return;
      if(res.ok){
        if(warnEl)warnEl.hidden=true;
        const hNow=box.offsetHeight; box.style.minHeight=hNow+'px';
        box.innerHTML=buildPageHtml(pageNo,res);
        box.querySelector('.mushaf-page-lines')?.classList.add('qpc-swap-in');
        fitPageLines(box);
        wirePageInteractions(box);
        annotatePageGharib(pageNo,box,seq);
        applyRedWordsOnPage(pageNo,box);
        prefetchNeighborFonts(pageNo);
      }else{
        if(warnEl)warnEl.hidden=false;
      }
    }else{
      prefetchNeighborFonts(pageNo);
    }

    if(selectedAyah && document.body.dataset.view==='quran'){
      const firstSel=box.querySelector(`.mushaf-ayah[data-surah="${selectedSurah}"][data-ayah="${selectedAyah}"]`);
      if(firstSel)showAyahBar(getSurah(selectedSurah),selectedAyah,firstSel);
    }
    requestAnimationFrame(()=>{if(seq===renderSeq)box.style.minHeight='';});
    window.dispatchEvent(new CustomEvent('rafiq-mushaf-page-rendered',{detail:{page:pageNo,surahs:surahIds}}));
  }
  function mushafSkeletonHtml(){
    return `<div class="mushaf-skeleton" aria-busy="true" aria-label="جارٍ تجهيز الصفحة">${Array.from({length:15},(_,i)=>`<i style="width:${i===14?62:100}%"></i>`).join('')}</div>`;
  }

  function goToPage(p,{surah=0,ayah=0,range=null,scroll=false,direction=null}={}){
    if(!initialized){start(true).then(()=>{if(initialized)goToPage(p,{surah,ayah,range,scroll,direction});});return;}
    const target=Math.max(1,Math.min(604,Number(p)||1));
    if(target!==pageNo){
      if(!ayah)hideAyahBar();
      studyTab='overview';
      const panel=$('#ayahStudyPanel');if(panel)panel.hidden=true;
    }
    pageNo=target;
    if(surah){surahNo=Number(surah);selectedSurah=surahNo;}
    selectedAyah=Number(ayah)||0;
    highlightRange=range||null;
    savePosition();
    renderPage(scroll,{direction});
  }

  function goToSurah(s){
    const sNo=Math.max(1,Math.min(114,Number(s)||1));
    const pg=window.RAFIQ_QURAN_INDEX?.surahStartPage?.(sNo)||1;
    goToPage(pg,{surah:sNo,ayah:0,scroll:true});
  }

  function goToAyah(s,a,{scroll=true,range=null,select=true}={}){
    if(!initialized){start(true).then(()=>{if(initialized)goToAyah(s,a,{scroll,range,select});});return;}
    const sNo=Number(s)||1, aNo=Number(a)||1;
    const pg=window.RAFIQ_QURAN_INDEX?.pageForAyah?.(sNo,aNo)||1;
    goToPage(pg,{surah:sNo,ayah:select?aNo:0,range,scroll:false});
    if(scroll){
      setTimeout(()=>{
        document.getElementById(`mushaf-ayah-${sNo}-${aNo}`)?.scrollIntoView({behavior:'smooth',block:'center'});
      },90);
    }
  }

  /* ── Ayah Study Panel ── */
  function renderStudyShell(s,v){
    let panel=$('#ayahStudyPanel');
    if(!panel){
      panel=document.createElement('div');
      panel.id='ayahStudyPanel';
      panel.className='ayah-study';
      $('#mushafVerses')?.after(panel);
    }
    const box2=$('#mushafVerses');
    if(box2)box2.after(panel);
    panel.hidden=false;
    panel.innerHTML=`
      <div class="ayah-study-head">
        <div>
          <div class="ayah-study-kicker">أدوات الآية وتدارسها</div>
          <h3><svg class="rq-ico" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 4h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg> ${esc(s.name)} · الآية ${v.a}</h3>
          <p>${esc(v.text)}</p>
        </div>
        <div class="ayah-study-head-actions">
          <button type="button" class="action info" id="studyListenBtn"><svg class="rq-ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M11 5 6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/></svg> استماع</button>
          <button type="button" class="action" id="studyOfflineBtn"><svg class="rq-ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg> تجهيز الدراسة أوفلاين</button>
          <button type="button" class="action" id="closeMushafStudy">✕ إغلاق</button>
        </div>
      </div>
      <div class="ayah-study-tabs" role="tablist" aria-label="أقسام دراسة الآية">
        <button type="button" class="ayah-study-tab active" id="study-tab-overview" role="tab" aria-selected="true" aria-controls="ayahStudyInner" tabindex="0" data-tab="overview">نظرة عامة</button>
        <button type="button" class="ayah-study-tab" id="study-tab-tafsir" role="tab" aria-selected="false" aria-controls="ayahStudyInner" tabindex="-1" data-tab="tafsir">التفسير</button>
        <button type="button" class="ayah-study-tab" id="study-tab-meanings" role="tab" aria-selected="false" aria-controls="ayahStudyInner" tabindex="-1" data-tab="meanings">معاني الكلمات</button>
        <button type="button" class="ayah-study-tab" id="study-tab-tajweed" role="tab" aria-selected="false" aria-controls="ayahStudyInner" tabindex="-1" data-tab="tajweed">التجويد</button>
        <button type="button" class="ayah-study-tab" id="study-tab-asbab" role="tab" aria-selected="false" aria-controls="ayahStudyInner" tabindex="-1" data-tab="asbab">سبب النزول</button>
      </div>
      <div id="ayahStudyInner" role="tabpanel" aria-labelledby="study-tab-overview" tabindex="0"></div>
    `;

    $('#closeMushafStudy').onclick=()=>{
      panel.hidden=true;
      selectedAyah=0;
      savePosition();
      document.querySelectorAll('#mushafVerses .mushaf-ayah.selected').forEach(x=>x.classList.remove('selected'));
      hideAyahBar();
      const activeEl=document.getElementById(`mushaf-ayah-${s.s}-${v.a}`);
      if(activeEl)activeEl.scrollIntoView({behavior:'smooth',block:'nearest'});
      if(window.RAFIQ_RETURN_TO_SESSION){
        window.RAFIQ_RETURN_TO_SESSION=false;
        window.RAFIQ_MEM?.startSession?.();
      }
    };
    $('#studyListenBtn').onclick=()=>playAyah(s.s,v.a);
    $('#studyOfflineBtn').onclick=()=>prepareStudyOffline(s.s,v.a);
    const selectTab=(tab,{focus=false}={})=>{
      studyTab=tab;
      const tabs=[...panel.querySelectorAll('.ayah-study-tab')];
      const active=tabs.find(x=>x.dataset.tab===tab);
      tabs.forEach(x=>{const selected=x===active;x.classList.toggle('active',selected);x.setAttribute('aria-selected',String(selected));x.tabIndex=selected?0:-1;});
      $('#ayahStudyInner')?.setAttribute('aria-labelledby',active?.id||'');
      if(focus) active?.focus();
      renderStudyBody(s,v);
    };
    panel.querySelectorAll('.ayah-study-tab').forEach((b,index)=>{
      b.onclick=()=>selectTab(b.dataset.tab);
      b.onkeydown=e=>{
        const tabs=[...panel.querySelectorAll('.ayah-study-tab')];
        let next=index;
        if(e.key==='ArrowLeft'||e.key==='ArrowUp')next=(index-1+tabs.length)%tabs.length;
        else if(e.key==='ArrowRight'||e.key==='ArrowDown')next=(index+1)%tabs.length;
        else if(e.key==='Home')next=0;
        else if(e.key==='End')next=tabs.length-1;
        else return;
        e.preventDefault();selectTab(tabs[next].dataset.tab,{focus:true});
      };
    });

    renderStudyBody(s,v);
    requestAnimationFrame(()=>{setTimeout(()=>{panel.scrollIntoView({behavior:'smooth',block:'start'});},60);});
  }

  async function prepareStudyOffline(s,a){
    if(!CONTENT)return toast('إدارة المحتوى غير متاحة');
    const btn=$('#studyOfflineBtn');
    if(!navigator.onLine){
      const status=await CONTENT.offlineStatus?.();
      const ready=Boolean(status?.study?.['2012']&&status?.study?.['2013']&&status?.study?.['2919']&&status?.tajweed);
      if(btn)btn.textContent=ready?'✓ الدراسة جاهزة أوفلاين':'⚠️ تحتاج تجهيزًا عند توفر الإنترنت';
      return toast(ready?'المصحف والدراسة جاهزان دون اتصال ✅':'ارجع للاتصال بالإنترنت مرة واحدة لتجهيز المواد العلمية');
    }
    if(btn){btn.disabled=true;btn.textContent='⏳ تجهيز المحتوى العلمي…'}
    try{
      const result=await CONTENT.ensureOfflineCore?.({force:false});
      const ready=Boolean(result?.ready);
      if(btn)btn.textContent=ready?'✓ الدراسة جاهزة أوفلاين':'⚠️ اكتمل تجهيز المتاح';
      toast(ready?'تم تجهيز الدراسة كاملة للعمل دون اتصال ✅':'تم حفظ المواد التي توفرت؛ أعد المحاولة لإكمال التجهيز');
    }catch{if(btn)btn.textContent='⚠️ تعذر التجهيز';toast('تعذر تجهيز المحتوى الآن؛ ستظل الدراسة تعمل أونلاين عند الحاجة')}finally{if(btn)btn.disabled=false}
  }

  function loading(box,msg='جارٍ جلب المادة العلمية…'){box.innerHTML=`<div class="mushaf-note">${esc(msg)}</div><div class="study-skeleton"><i></i><i></i><i></i></div>`}

  function studyEmbedUrl(s,a,book){
    const type=book===ASBAB_BOOK?'asbab':book===MEANINGS_BOOK?'meanings':'tafsir';
    const id=book===TAFSIR_BOOK?TAFSIR_QP_BOOK_ID:book;
    const u=new URL(`${QP_WEB}/embed`);
    u.searchParams.set('surah',s);u.searchParams.set('ayah',a);u.searchParams.set('type',type);u.searchParams.set('book',id);
    u.searchParams.set('theme','dark');u.searchParams.set('bg','transparent');u.searchParams.set('lock','1');u.searchParams.set('ayah_text','1');
    return u.toString();
  }

  function renderBookFrame(box,s,a,book,title){
    const src=studyEmbedUrl(s,a,book);
    box.innerHTML=`<section class="ayah-detail quranpedia-direct-card"><div class="source-kicker">${esc(title)}</div><iframe class="quranpedia-study-frame" title="${esc(title)}" src="${esc(src)}" loading="lazy" sandbox="allow-scripts allow-same-origin" referrerpolicy="strict-origin-when-cross-origin"></iframe><div class="quranpedia-source-note">المصدر المباشر: Quranpedia</div>${sourceLinks(s,a,book)}</section>`;
  }

  function renderAsbabIbtida(box,s,a,v){
    box.innerHTML=`
      <section class="ayah-detail asbab-ibtida-card">
        <div class="source-kicker">علم أسباب النزول — التوجيه والتحقيق المعتمد</div>
        <div class="asbab-ibtida-badge">✨ نزول ابتدائي عام</div>
        <h4 class="asbab-ibtida-title">نزلت هذه الآية الكريمة ابتداءً للهداية والتشريع العام</h4>
        <div class="asbab-scholarly-content">
          <p>هذه الآية الكريمة نزلت <strong>ابتداءً</strong> ضمن السياق القرآني العام لبيان التوحيد وهداية الخلق وتشريع الأحكام، ولم يرتبط نزولها بواقعةٍ خاصة أو سؤالٍ عينيّ مخصوص، وهو الغالب الأعم في أكثر آيات كتاب الله العزيز.</p>
          <div class="asbab-quote-box">
            <blockquote>«القرآن قسمان: قسم نزل ابتداءً وهو الأكثر، وقسم نزل عقب واقعة أو سؤال»</blockquote>
            <div class="asbab-quote-ref">— الحافظ جلال الدين السيوطي رحمه الله في «لباب النقول في أسباب النزول»، والإمام الزركشي في «البرهان في علوم القرآن»</div>
          </div>
          <p>ولمعرفة تفسير هذه الآية ومقاصدها وغريب ألفاظها، يرجى الانتقال مباشرة إلى:</p>
          <div class="asbab-shortcuts">
            <button type="button" class="action primary asbab-quick-nav" data-target="tafsir">📖 قراءة التفسير الميسر</button>
            <button type="button" class="action asbab-quick-nav" data-target="meanings">🔎 بيان معاني الكلمات</button>
          </div>
        </div>
        ${sourceLinks(s,a,ASBAB_BOOK)}
      </section>
    `;
    box.querySelectorAll('.asbab-quick-nav').forEach(btn=>{
      btn.onclick=()=>{
        const target=btn.dataset.target;
        const panel=box.closest('#ayahStudyPanel');
        panel?.querySelector(`.ayah-study-tab[data-tab="${target}"]`)?.click();
      };
    });
  }

  async function renderBook(box,s,a,book,title,v){
    loading(box);
    const data=await CONTENT?.getBookContent?.(s,a,book);
    const cleanedText=cleanIslamicText(data?.text);
    const hasText=Boolean(cleanedText);
    if(!hasText){
      if(book===ASBAB_BOOK){renderAsbabIbtida(box,s,a,v);return;}
      if(navigator.onLine){renderBookFrame(box,s,a,book,title);return;}
      const packs=await CONTENT?.studyPackStatus?.();
      if(book===MEANINGS_BOOK && packs?.[MEANINGS_BOOK]){
        box.innerHTML=`<section class="ayah-detail"><h4>${esc(title)}</h4><p>لا توجد ألفاظ غريبة مسجّلة في «السراج في بيان غريب القرآن» لهذه الآية.</p>${sourceLinks(s,a,book)}</section>`;
        return;
      }
      box.innerHTML=`<section class="ayah-detail"><h4>${esc(title)}</h4><p>المادة غير محفوظة على جهازك بعد. جهّز المواد العلمية من الإعدادات مرة واحدة عند توفر الإنترنت.</p>${sourceLinks(s,a,book)}</section>`;
      return;
    }
    const paragraphs=cleanedText.split(/\n{2,}/).map(x=>x.trim()).filter(Boolean).map(x=>`<p>${esc(x)}</p>`).join('');
    const bookLabel=book===ASBAB_BOOK?'كتاب أسباب نزول القرآن — للإمام أبي الحسن الواحدي النيسابوري (ت 468هـ)':esc(data.book?.name||CONTENT.BOOKS?.[book]?.name||'الموسوعة القرآنية');
    box.innerHTML=`<section class="ayah-detail quranpedia-direct-card"><div class="source-kicker">${esc(title)}</div><div class="source-content">${paragraphs}</div><div class="quranpedia-source-note">المصدر: ${bookLabel}</div>${sourceLinks(s,a,book)}</section>`;
  }

  let studySeq=0;
  async function renderStudyBody(s,v){
    const tab=studyTab, my=++studySeq;
    await renderStudyBodyInner(s,v,()=>my!==studySeq);
    if(my!==studySeq)return;  // اتغيّر التبويب/الآية وإحنا بنحمّل
    // المعرفة في سياقها: ضوابط المتشابهات (نظرة عامة) وأحكام الآية + «اسمع الحكم» (التجويد) — مقفولة لحد ما تتفتح
    if(tab===studyTab) window.RAFIQ_KNOW?.decorateStudy?.($('#ayahStudyInner'),tab,Number(s.s),Number(v.a));
  }
  async function renderStudyBodyInner(s,v,stale=()=>false){
    const box=$('#ayahStudyInner');if(!box)return;
    if(studyTab==='tajweed'){
      loading(box,'جارٍ تجهيز التجويد المعلَّم…');
      const data=await getAuthoritativeTajweed(s.s,v.a);
      if(stale())return;
      if(data?.html){renderTajweed(box,data,v);return;}
      box.innerHTML=`<section class="ayah-detail"><h4>التجويد</h4><p>تعذر تحميل النص التجويدي المعلَّم حاليًا. لن نعرض تحليلًا تقديريًا بدل المصدر المرجعي.</p><div class="source-badges"><a href="https://alquran.cloud/tajweed-guide" target="_blank" rel="noopener noreferrer">دليل التجويد من Al Quran Cloud</a></div></section>`;
      return;
    }
    if(studyTab==='overview'){
      loading(box,'جارٍ تجهيز التفسير والمعاني وسبب النزول…');
      const [items,packs]=await Promise.all([
        Promise.all([
          CONTENT?.getBookContent?.(s.s,v.a,TAFSIR_BOOK),
          CONTENT?.getBookContent?.(s.s,v.a,MEANINGS_BOOK),
          CONTENT?.getBookContent?.(s.s,v.a,ASBAB_BOOK)
        ]),
        CONTENT?.studyPackStatus?.()
      ]);
      if(stale())return;  // ماتكتبش «نظرة عامة» فوق تبويب تاني اتفتح وإحنا مستنيين النت
      const defs=[[TAFSIR_BOOK,'التفسير الميسر'],[MEANINGS_BOOK,'معاني الكلمات'],[ASBAB_BOOK,'سبب النزول']];
      box.innerHTML=`<div class="ayah-detail-grid">${items.map((data,i)=>{
        const [book,title]=defs[i];
        let text;
        const cleaned=cleanIslamicText(data?.text);
        if(cleaned){
          text=cleaned.split(/\n{2,}/).filter(Boolean).slice(0,2).map(x=>`<p>${esc(x)}</p>`).join('');
        } else if(book===ASBAB_BOOK){
          text=`<p class="asbab-overview-ibtida"><strong>✨ نزول ابتدائي:</strong> نزلت الآية ابتداءً للهداية والتشريع العام، ولم يُنقل لها سبب نزول خاص بحادثة عينية في كتب الأسباب المسندة (كالواحدي والسيوطي).</p>`;
        } else if(book===MEANINGS_BOOK && (packs?.[MEANINGS_BOOK] || navigator.onLine)){
          text=`<p class="study-unavailable">لا توجد ألفاظ غريبة مسجّلة في «السراج في بيان غريب القرآن» لهذه الآية.</p>`;
        } else {
          text=`<p class="study-unavailable">المادة غير محفوظة على جهازك بعد — جهّز المواد العلمية من الإعدادات عند توفر الإنترنت.</p>`;
        }
        return `<section class="ayah-detail"><h4>${esc(title)}</h4><div>${text}</div><button type="button" class="action study-open-tab" data-open-tab="${book===TAFSIR_BOOK?'tafsir':book===MEANINGS_BOOK?'meanings':'asbab'}">فتح القسم كاملًا</button></section>`;
      }).join('')}</div>`;
      box.querySelectorAll('[data-open-tab]').forEach(b=>b.onclick=()=>box.closest('#ayahStudyPanel')?.querySelector(`.ayah-study-tab[data-tab="${b.dataset.openTab}"]`)?.click());
      return;
    }
    const book=studyTab==='tafsir'?TAFSIR_BOOK:studyTab==='meanings'?MEANINGS_BOOK:ASBAB_BOOK;
    const title=studyTab==='tafsir'?'التفسير الميسر':studyTab==='meanings'?'معاني الكلمات':'سبب النزول — الواحدي';
    return renderBook(box,s.s,v.a,book,title,v);
  }

  async function openStudy(s,a){
    const sNo=Number(s)||1, aNo=Number(a)||1;
    const su=quran.find(x=>Number(x.s)===sNo),v=su?.verses?.find(x=>Number(x.a)===aNo);
    if(!su||!v)return;
    const targetPg=window.RAFIQ_QURAN_INDEX?.pageForAyah?.(sNo,aNo)||pageNo;
    selectedSurah=sNo;selectedAyah=aNo;surahNo=sNo;
    studyTab='overview';
    savePosition();
    if(pageNo!==targetPg){
      pageNo=targetPg;
      await renderPage(false);
    }else{
      document.querySelectorAll('#mushafVerses .mushaf-ayah').forEach(el=>el.classList.toggle('selected',Number(el.dataset.surah)===sNo && Number(el.dataset.ayah)===aNo));
    }
    prefetchStudy(sNo,aNo);
    renderStudyShell(su,v);
  }
  window.openAyahStudy=openStudy;window.shareRafiqAyah=shareAyah;

  async function playAyah(s,a){
    if(typeof window.RAFIQ_PLAY_AYAH==='function'){
      window.RAFIQ_PLAY_AYAH(s,a);
      return;
    }
    const list=window.RAFIQ_RECITERS||[],pref=window.RAFIQ_API?.state?.prefs?.reciter||window.RAFIQ_API?.state?.audio?.reciter,r=list.find(x=>x.folder===pref)||list[0],audio=$('#quranAudio');
    if(!r||!audio)return toast('اختر قارئًا من صفحة التلاوات أولًا.');
    const url=r.source==='mp3quran'?`${r.server}${String(s).padStart(3,'0')}.mp3`:`https://everyayah.com/data/${r.folder}/${String(s).padStart(3,'0')}${String(a).padStart(3,'0')}.mp3`;
    const playable=await CONTENT?.getPlayableAudio(url)||url;
    audio.src=playable;audio.currentTime=0;
    audio.play().then(()=>toast(`بدأت تلاوة الآية ${a}`)).catch(()=>toast('التلاوة تحتاج اتصالًا أو تنزيلًا مسبقًا.'));
  }

  let initialized=false, starting=null;
  // خفة الموبايل: تخطيط الصفحات (qul-madani-v2.json ~0.7 ميجا) ورسم الصفحة بيستنّوا لحد ما المصحف يتفتح
  // أو حد يطلب صفحة/آية. الملف لسه في كاش الـ SW، فالمصحف شغال أوفلاين زي ما هو.
  const quranViewOpen=()=>document.body.dataset.view==='quran'||!!document.querySelector('#view-quran.active');
  function start(force=false){
    if(initialized)return Promise.resolve();
    if(!force&&!quranViewOpen())return Promise.resolve();
    return starting||(starting=startNow().finally(()=>{starting=null;}));
  }
  async function startNow(){
    if(initialized)return;
    let data=window.RAFIQ_API?.quran||window.RAFIQ_QURAN||[];
    if((!Array.isArray(data)||data.length<114)&&typeof window.RAFIQ_FETCH_QURAN==='function'){
      try{const d=await window.RAFIQ_FETCH_QURAN();if(Array.isArray(d)&&d.length===114)data=d;}catch{}
    }
    if(!Array.isArray(data)||data.length<114){
      try{
        const r=await fetch('./quran-uthmani.json',{cache:'force-cache'});
        if(r.ok){const local=await r.json();if(Array.isArray(local)&&local.length===114)data=local;}
      }catch{}
    }
    if(!Array.isArray(data)||data.length<114){setStatus('⏳ جاري تجهيز بيانات المصحف…',true);return;}

    if(!qulLayout){
      try{
        const lr=await fetch('./data/qul-madani-v2.json',{cache:'force-cache'});
        if(lr.ok){const j=await lr.json();if(Array.isArray(j?.pages)&&j.pages.length===604)qulLayout=j;}
      }catch{}
    }

    initialized=true;
    quran=data;
    if(!pageNo){
      pageNo=window.RAFIQ_QURAN_INDEX?.pageForAyah?.(surahNo,selectedAyah||1)||1;
    }
    setStatus('',false);
    populateJumpSelects();
    updateCacheBadge();
    await renderPage(false);
  }

  function prevPage(){if(pageNo>1)goToPage(pageNo-1,{scroll:true,direction:'prev'});}
  function nextPage(){if(pageNo<604)goToPage(pageNo+1,{scroll:true,direction:'next'});}

  function init(){
    if(!$('#view-quran'))return;
    const toggleDrawer=(open)=>{
      const isOpen=typeof open==='boolean'?open:!document.body.classList.contains('mushaf-index-open');
      document.body.classList.toggle('mushaf-index-open',isOpen);
      $('#mushafIndexToggle')?.setAttribute('aria-expanded',String(isOpen));
    };
    $('#mushafIndexToggle')?.addEventListener('click',()=>toggleDrawer());
    $('#mushafIndexClose')?.addEventListener('click',()=>toggleDrawer(false));

    $('#mushafDrawerTabs')?.addEventListener('click',e=>{
      const tabBtn=e.target.closest('[data-drawer-tab]');if(!tabBtn)return;
      const tab=tabBtn.dataset.drawerTab;
      $$('#mushafDrawerTabs .mushaf-drawer-tab').forEach(b=>{const act=b===tabBtn;b.classList.toggle('active',act);b.setAttribute('aria-selected',String(act));});
      if($('#mushafSurahList'))$('#mushafSurahList').hidden=tab!=='surah';
      if($('#mushafJuzList'))$('#mushafJuzList').hidden=tab!=='juz';
      if($('#mushafPageGrid'))$('#mushafPageGrid').hidden=tab!=='page';
    });

    [$('#mushafSurahList'),$('#mushafJuzList'),$('#mushafPageGrid')].forEach(el=>{
      el?.addEventListener('click',e=>{if(e.target.closest('button'))toggleDrawer(false);});
    });

    $('#ayahSearchInput')?.addEventListener('input',e=>{
      const ms=$('#mushafSearch');
      if(ms){ms.value=e.target.value;renderIndex();}
      if(e.target.value.trim())toggleDrawer(true);
    });
    $('#mushafSearch')?.addEventListener('input',renderIndex);

    $('#mushafPrev')?.addEventListener('click',prevPage);
    $('#mushafNext')?.addEventListener('click',nextPage);

    const doPageJump=()=>{
      const val=Math.max(1,Math.min(604,Number($('#mushafPageInput')?.value)||pageNo));
      goToPage(val,{scroll:true});
    };
    $('#mushafPageGoBtn')?.addEventListener('click',doPageJump);
    $('#mushafPageInput')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();doPageJump();}});

    $('#mushafRetryFontBtn')?.addEventListener('click',()=>renderPage(false,{forceFont:true}));

    $('#mushafListenPageBtn')?.addEventListener('click',()=>{
      const meta=window.RAFIQ_QURAN_INDEX?.pageMeta?.(pageNo);
      if(meta)playAyah(meta.start.s,meta.start.a);
    });
    $('#mushafRepeatPageBtn')?.addEventListener('click',async()=>{
      const range=await window.RAFIQ_QURAN_INDEX?.resolve?.('page',pageNo,1);
      if(!range)return toast('تعذر تحديد نطاق الصفحة');
      window.RAFIQ_MEM?.openRepetitionMode?.({...range,label:`صفحة ${pageNo}`});
    });
    $('#mushafMemorizePageBtn')?.addEventListener('click',async()=>{
      const range=await window.RAFIQ_QURAN_INDEX?.resolve?.('page',pageNo,1);
      if(!range)return toast('تعذر تحديد نطاق الصفحة');
      if(window.RAFIQ_MEM?.addDailyTask){
        const added=window.RAFIQ_MEM.addDailyTask({...range,label:`صفحة ${pageNo}`});
        if(added)toast(`تمت إضافة صفحة ${pageNo} إلى حفظ اليوم ✓`);
      }
    });

    // Touch swipe navigation left/right across the Mushaf page
    const versesBox=$('#mushafVerses');
    if(versesBox){
      let sx=0,sy=0,st=0;
      versesBox.addEventListener('touchstart',e=>{
        if(e.touches.length!==1)return;
        sx=e.touches[0].clientX;sy=e.touches[0].clientY;st=Date.now();
      },{passive:true});
      versesBox.addEventListener('touchend',e=>{
        if(!sx||e.changedTouches.length!==1)return;
        const dx=e.changedTouches[0].clientX-sx;
        const dy=e.changedTouches[0].clientY-sy;
        const dt=Date.now()-st;
        sx=0;sy=0;
        if(dt>700||Math.abs(dx)<52||Math.abs(dx)<Math.abs(dy)*1.35)return;
        // RTL book turning: swipe rightward (dx > 0) turns to next page; swipe leftward (dx < 0) returns to previous page
        if(dx>0)nextPage();
        else prevPage();
      },{passive:true});
      versesBox.addEventListener('keydown',e=>{
        if(e.target!==versesBox)return;
        if(e.key==='ArrowLeft'){e.preventDefault();nextPage();}
        else if(e.key==='ArrowRight'){e.preventDefault();prevPage();}
      });
    }

    const maskBtn=$('#mushafMaskBtn');
    if(maskBtn){
      maskBtn.addEventListener('click',()=>{
        maskMode=!maskMode;
        const box=$('#mushafVerses'), hint=$('#mushafMaskHint');
        if(box)box.classList.toggle('mask-mode',maskMode);
        if(hint)hint.hidden=!maskMode;
        maskBtn.classList.toggle('active',maskMode);
        maskBtn.setAttribute('aria-pressed',String(maskMode));
        maskBtn.textContent=maskMode?'👁️ كشف الكل':'🙈 تسميع';
        if(!maskMode){
          box?.querySelectorAll('.mushaf-ayah-text.revealed').forEach(el=>el.classList.remove('revealed'));
        }else{
          toast('تم تفعيل وضع التسميع: اضغط على أي آية لكشفها والتحقق ✅');
        }
      });
    }
    $('#mushafVoiceReciteBtn')?.addEventListener('click',()=>openVoiceRecite());
    $('#closeAyahShareModal')?.addEventListener('click',closeAyahShareModal);
    $('#ayahShareModal')?.addEventListener('click',e=>{if(e.target===$('#ayahShareModal'))closeAyahShareModal();});
    $$('#shareStyleBtns .btn-share-style').forEach(b=>{
      b.onclick=()=>{
        $$('#shareStyleBtns .btn-share-style').forEach(x=>x.classList.remove('active'));
        b.classList.add('active');
        currentShareTheme=b.dataset.shareTheme||'mihrab';
        const prev=$('#ayahSharePreview');
        if(prev)prev.className=`ayah-share-preview-card preview-theme-${currentShareTheme}`;
      };
    });
    $('#shareAsImageBtn')?.addEventListener('click',async()=>{
      if(!activeSharePayload)return;
      const {su,v}=activeSharePayload;
      closeAyahShareModal();
      if(typeof window.shareAsImage==='function'){
        await window.shareAsImage({text:`﴿ ${v.text} ﴾`,ref:`سورة ${su.name} · الآية ${v.a}`,label:'القرآن الكريم',fallbackTitle:`${su.name} · الآية ${v.a}`,theme:currentShareTheme});
      }else toast('جاري تجهيز الصورة...');
    });
    $('#shareAsTextBtn')?.addEventListener('click',async()=>{
      if(!activeSharePayload)return;
      const {su,v}=activeSharePayload;
      const formatted=`﴿ ${v.text} ﴾\nسورة ${su.name} · الآية ${v.a}\n— رفيق القرآن`;
      closeAyahShareModal();
      try{
        if(navigator.share){await navigator.share({title:`${su.name} · الآية ${v.a}`,text:formatted});}
        else{await navigator.clipboard.writeText(formatted);toast('تم نسخ الآية الكريمة للمشاركة ✅');}
      }catch{toast('تم نسخ النص');}
    });
    $('#mushafTop')?.addEventListener('click',e=>{if(e.target.closest('button,input,select,.mushaf-word.is-gharib-word,.mushaf-word.is-red-mistake-word,.mushaf-gharib-popover'))return;closeGharibPopover();closeRedWordPopover();});
    // 29 نوفمبر: قايمة «المزيد» تتقفل لوحدها بعد ما تختار أداة (الحقول والسلايدر لأ)
    document.querySelector('.mushaf-more-dropdown')?.addEventListener('click',e=>{const b=e.target.closest('button');if(b&&b.id!=='mushafPageGoBtn'){const d=b.closest('details');if(d)d.open=false;}if(b&&b.id==='mushafPageGoBtn'){const d=b.closest('details');if(d)setTimeout(()=>{d.open=false},0);}});
    document.addEventListener('click',e=>{const d=document.querySelector('.mushaf-more-menu[open]');if(d&&!d.contains(e.target))d.open=false;});
    $('#mushafLexiconBtn')?.addEventListener('click',()=>{closeGharibPopover();closeRedWordPopover();window.RAFIQ_MEM?.openLexicon?.();});
    document.addEventListener('rafiq-gharib-toggle',()=>{
      const box=$('#mushafVerses');
      if(box)box.classList.toggle('no-gharib-underlines',!isGharibEnabled());
      if(!isGharibEnabled())closeGharibPopover();
    });
    document.addEventListener('rafiq-red-words-change',()=>{
      const box=$('#mushafVerses');
      if(box)applyRedWordsOnPage(pageNo,box);
    });
    document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeGharibPopover();closeRedWordPopover();}});
    window.addEventListener('rafiq-quran-ready',()=>start(),{once:true});
    document.addEventListener('rafiq-data-ready',()=>start(),{once:true});
    window.addEventListener('rafiq-view-change',e=>{
      closeGharibPopover();
      closeRedWordPopover();
      if(e.detail?.view!=='quran')clearAyahSelection();
      else {if(!initialized)start(true);syncAyahBarPosition();}
    });
    window.addEventListener('resize',syncAyahBarPosition,{passive:true});
    const fp=document.getElementById('floatingPlayer');
    if(fp)new MutationObserver(syncAyahBarPosition).observe(fp,{attributes:true,attributeFilter:['class','style','hidden']});
    window.RAFIQ_SYNC_AYAH_BAR=syncAyahBarPosition;
    // إعادة الحساب لما عرض الشاشة يتغيّر (لف الموبايل، وضع التركيز…) أو الخط يخلص تحميل أو حجم الخط يتغيّر
    try{
      const vb=$('#mushafVerses');
      if(vb&&'ResizeObserver' in window){let lastW=0;new ResizeObserver(en=>{const w=Math.round(en[0]?.contentRect?.width||0);if(w&&w!==lastW){lastW=w;scheduleFit();}}).observe(vb);}
      document.fonts?.addEventListener?.('loadingdone',scheduleFit);
      $('#fontSizeSlider')?.addEventListener('input',scheduleFit);
      window.addEventListener('rafiq-warsh-rendered',scheduleFit);
    }catch{}
    window.RAFIQ_MUSHAF={
      fitPage:()=>fitPageLines($('#mushafVerses')),
      openVoiceRecite,
      goToPage,
      goToSurah,
      goToAyah,
      currentPage:()=>{const meta=window.RAFIQ_QURAN_INDEX?.pageMeta?.(pageNo);return {page:pageNo,surahs:pageSurahs(pageNo),juz:meta?.juz||1,start:meta?.start,end:meta?.end,selected:selectedAyah?{s:selectedSurah,a:selectedAyah}:null};},
      // Phase 10 (comfort reading): the exact same word tokens the Madani page renders, so both views show identical text.
      ayahWords:(s,a)=>tokenizeAyah(s,a).slice(),
      isReady:()=>initialized,
      followRecitation:(s,a)=>{
        if(document.body.dataset.view!=='quran')return;
        const pg=window.RAFIQ_QURAN_INDEX?.pageForAyah?.(s,a);
        if(pg&&pg!==pageNo)goToPage(pg,{surah:s,ayah:0,scroll:false});
      },
      cachedFontCount:async()=>{
        if(typeof caches==='undefined')return 0;
        try{const c=await caches.open(QUL_FONT_CACHE);return (await c.keys()).length;}catch{return 0;}
      }
    };
    start();
  }
  init();
})();
