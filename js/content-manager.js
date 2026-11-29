(function(){
  'use strict';
  const BASE='https://api.quranpedia.net/v1';
  const QP_WEB='https://quranpedia.net';
  const DB_NAME='rafiq-content-v8';
  const DB_VERSION=7;
  const STORE='entries';
  const CONTENT_VERSION='2026-08-20';
  const TAJWEED_VERSION='alquran-cloud-tajweed-1.0.0';
  const TAJWEED_ENDPOINTS={
    ayah:['https://api.alquran.cloud/v1/ayah/{key}/quran-tajweed','https://alquran.api.islamic.network/v1/ayah/{key}/quran-tajweed'],
    surah:['https://api.alquran.cloud/v1/surah/{surah}/quran-tajweed','https://alquran.api.islamic.network/v1/surah/{surah}/quran-tajweed'],
    pack:['https://api.alquran.cloud/v1/quran/quran-tajweed','https://alquran.api.islamic.network/v1/quran/quran-tajweed']
  };
  const BOOKS={
    2012:{id:32,name:'التفسير الميسر',kind:'tafsir',dump:'https://quranpedia.net/dumps/tafsir-book-32.json.gz'},
    2013:{name:'معاني الكلمات من كتاب السراج في بيان غريب القرآن',kind:'meanings',dump:'https://quranpedia.net/dumps/tafsir-book-2013.json.gz'},
    2919:{name:'أسباب نزول القرآن - الواحدي',kind:'asbab',dump:'https://quranpedia.net/dumps/asbab-book-2919.json.gz'}
  };
  const mem=new Map();
  const dumpPromises=new Map();
  const bookFetchPromises=new Map();
  const refreshPromises=new Map();
  const objectUrlSet=new Set();
  const tajweedAyahPromises=new Map();
  let tajweedPromise=null;
  let dbPromise=null;
  const parsedDumpIndex=new Map();
  const BOOK_REFRESH_MS=24*60*60*1000;

  function openDb(){
    if(dbPromise)return dbPromise;
    dbPromise=new Promise((resolve,reject)=>{
      const r=indexedDB.open(DB_NAME,DB_VERSION);
      r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE)};
      r.onsuccess=()=>resolve(r.result); r.onerror=()=>reject(r.error);
    });
    return dbPromise;
  }
  async function get(key){
    if(mem.has(key))return mem.get(key);
    try{
      const db=await openDb();
      const value=await new Promise((res,rej)=>{const tx=db.transaction(STORE,'readonly');const q=tx.objectStore(STORE).get(key);q.onsuccess=()=>res(q.result??null);q.onerror=()=>rej(q.error)});
      if(value!==null)mem.set(key,value);
      return value;
    }catch{return null}
  }
  async function put(key,value){
    mem.set(key,value);
    try{
      const db=await openDb();
      await new Promise((res,rej)=>{const tx=db.transaction(STORE,'readwrite');const q=tx.objectStore(STORE).put(value,key);q.onsuccess=()=>res();q.onerror=()=>rej(q.error)});
      return true;
    }catch{return false}
  }
  function timeoutSignal(ms=12000){const c=new AbortController();const t=setTimeout(()=>c.abort(),ms);return {signal:c.signal,done:()=>clearTimeout(t)}}
  async function fetchJson(url,ms=12000){const x=timeoutSignal(ms);try{const r=await fetch(url,{cache:'no-store',signal:x.signal});if(!r.ok)throw new Error(`HTTP ${r.status}`);return await r.json()}finally{x.done()}}
  function bookDef(book){return BOOKS[Number(book)]||null}
  function cacheKey(s,a,book){return `qp-book:${Number(book)}:${Number(s)}:${Number(a)}`}
  function cleanIslamicText(t){
    if(!t)return '';
    return String(t)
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
  }
  function normalizeContent(payload,s,a,book){
    if(!payload)return null;
    const content=Array.isArray(payload.content)?payload.content:(payload.content?[payload.content]:[]);
    let text=content.map(x=>String(x?.text??x?.content??x?.value??'').trim()).filter(Boolean).join('\n\n').trim();
    if(!text && typeof payload.text==='string') text=payload.text.trim();
    text=cleanIslamicText(text);
    if(!text)return null;
    return {text,content,book:payload.book||bookDef(book),source:`Quranpedia · ${bookDef(book)?.name||'الموسوعة'}`,ref:`${s}:${a}`,fetchedAt:Date.now()};
  }
  function parseDumpValue(value,s,a,book){
    if(!value)return null;
    if(value.text&&typeof value.text==='string')return {text:cleanIslamicText(value.text),book:value.book||bookDef(book),source:'Quranpedia · official dump',ref:`${s}:${a}`,fetchedAt:Date.now()};
    if(Array.isArray(value)){const texts=value.map(v=>String(v?.text??v?.content??'').trim()).filter(Boolean);if(texts.length)return {text:cleanIslamicText(texts.join('\n\n')),content:value,book:bookDef(book),source:'Quranpedia · official dump',ref:`${s}:${a}`,fetchedAt:Date.now()};}
    if(value.content&&Array.isArray(value.content))return normalizeContent(value,s,a,book);
    return null;
  }
  function indexDump(book,json){
    const index={};
    const add=(s,a,v)=>{const ss=Number(s),aa=Number(a);if(!Number.isFinite(ss)||!Number.isFinite(aa))return;const parsed=parseDumpValue(v,ss,aa,book);if(parsed)index[`${ss}:${aa}`]=parsed};
    const walk=(node,depth=0)=>{
      if(depth>6||node==null)return;
      if(Array.isArray(node)){for(const v of node)walk(v,depth+1);return;}
      if(typeof node!=='object')return;
      const s=node.s??node.surah??node.surah_id??node.surahNumber;
      const a=node.a??node.ayah??node.ayah_number??node.number_in_ayah;
      if(s!==undefined&&a!==undefined&&((typeof node.text==='string')||node.content))add(s,a,node);
      for(const [k,v] of Object.entries(node)){
        if(/^\d{1,3}:\d{1,3}$/.test(k)){const [ks,ka]=k.split(':').map(Number);add(ks,ka,v)}
        else if(depth<5)walk(v,depth+1);
      }
    };
    walk(json); parsedDumpIndex.set(Number(book),index); return index;
  }
  async function getFromDump(s,a,book){
    const b=Number(book); let index=parsedDumpIndex.get(b);
    if(!index){const entry=await get(`qp-dump-v2:${b}`);if(!entry?.index)return null;index=entry.index;parsedDumpIndex.set(b,index)}
    return index?.[`${Number(s)}:${Number(a)}`]||null;
  }
  async function fetchBookFresh(s,a,book){
    s=Number(s);a=Number(a);book=Number(book);const key=cacheKey(s,a,book);
    if(!navigator.onLine)return null;
    if(bookFetchPromises.has(key))return bookFetchPromises.get(key);
    const p=(async()=>{
      try{const apiBook=bookDef(book)?.id||book;const data=normalizeContent(await fetchJson(`${BASE}/ayah/${s}/${a}/book/${apiBook}`,7000),s,a,book);if(data){await put(key,data);return {...data,offline:false,stale:false};}}catch{}
      return null;
    })().finally(()=>bookFetchPromises.delete(key));
    bookFetchPromises.set(key,p);return p;
  }
  function refreshBookInBackground(s,a,book){
    const key=cacheKey(s,a,book);if(refreshPromises.has(key))return refreshPromises.get(key);
    const p=fetchBookFresh(s,a,book).catch(()=>null).finally(()=>refreshPromises.delete(key));refreshPromises.set(key,p);return p;
  }
  async function getBookContent(s,a,book,{force=false}={}){
    s=Number(s);a=Number(a);book=Number(book);const key=cacheKey(s,a,book);
    if(!force){
      const cached=await get(key);
      if(cached?.text){const age=Date.now()-Number(cached.fetchedAt||0);const stale=navigator.onLine&&age>BOOK_REFRESH_MS;if(stale)refreshBookInBackground(s,a,book);return {...cached,offline:!navigator.onLine,stale};}
    }
    const dump=await getFromDump(s,a,book);if(dump?.text)return {...dump,offline:!navigator.onLine,stale:false};
    const fresh=await fetchBookFresh(s,a,book);if(fresh)return fresh;
    return null;
  }
  async function inflateGzip(buffer){
    if(typeof DecompressionStream==='undefined')throw new Error('Gzip decompression unsupported');
    const ds=new DecompressionStream('gzip');
    return await new Response(new Blob([buffer]).stream().pipeThrough(ds)).text();
  }
  async function downloadDump(book,{force=false,onProgress}={}){
    const b=Number(book),def=bookDef(b),key=`qp-dump-v2:${b}`;if(!def)throw new Error('Unknown book');
    const cached=!force?await get(key):null;
    const cachedUsable=!!(cached?.json&&cached?.index);
    // A cache hit is only served without a network round-trip when it also matches the
    // current CONTENT_VERSION; a version bump (e.g. a published tafsir/asbab correction)
    // otherwise triggers a re-download, falling back to the older pack if that fails.
    if(cachedUsable&&cached.version===CONTENT_VERSION)return cached;
    if(dumpPromises.has(b))return dumpPromises.get(b);
    const p=(async()=>{
      if(!navigator.onLine){
        if(cachedUsable)return cached;
        throw new Error('offline');
      }
      const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),60000);
      try{
        const r=await fetch(def.dump,{cache:'no-store',signal:ctl.signal});if(!r.ok)throw new Error(`HTTP ${r.status}`);
        let buffer,total=Number(r.headers.get('content-length')||0);
        if(r.body?.getReader){const reader=r.body.getReader(),chunks=[];let loaded=0;for(;;){const x=await reader.read();if(x.done)break;chunks.push(x.value);loaded+=x.value.byteLength;onProgress?.(total?Math.round(loaded/total*100):null,loaded,total)}const merged=new Uint8Array(chunks.reduce((n,c)=>n+c.byteLength,0));let off=0;for(const c of chunks){merged.set(c,off);off+=c.byteLength}buffer=merged.buffer;}else buffer=await r.arrayBuffer();
        const json=JSON.parse(await inflateGzip(buffer));const index=indexDump(b,json);const entry={json,index,version:CONTENT_VERSION,downloadedAt:Date.now(),book:def};await put(key,entry);return entry;
      }catch(err){
        if(cachedUsable)return cached;
        throw err;
      }finally{clearTimeout(timer)}
    })().finally(()=>dumpPromises.delete(b));
    dumpPromises.set(b,p);return p;
  }
  async function preloadStudyPacks({onProgress}={}){
    const ids=[2012,2013,2919];let done=0;const errors=[];
    await Promise.all(ids.map(id=>downloadDump(id,{onProgress:(pct,loaded,total)=>onProgress?.({book:id,pct,loaded,total,done,totalBooks:ids.length})}).then(()=>{done++;onProgress?.({book:id,pct:100,done,total:ids.length})}).catch(error=>errors.push({book:id,error:String(error?.message||error)}))));
    return {ok:errors.length===0,done,total:ids.length,errors,version:CONTENT_VERSION};
  }
  async function studyPackStatus(){const out={};for(const id of Object.keys(BOOKS)){const x=await get(`qp-dump-v2:${id}`);out[id]=!!(x?.json&&x?.index&&x?.version===CONTENT_VERSION)}return out}

  const TAJWEED_PARSER=window.RAFIQ_TAJWEED;
  if(!TAJWEED_PARSER) throw new Error('Rafiq Tajweed parser is missing');

  function normalizeTajweedEntries(payload, fallbackKey=''){
    const out={};
    const push=(key,raw,source)=>{
      const k=String(key||'').trim();
      const html=TAJWEED_PARSER.sanitizeHtml(raw);
      if(/^\d+:\d+$/.test(k) && html){out[k]={html,source,version:TAJWEED_VERSION,fetchedAt:Date.now()};}
    };
    const collect=(items,source)=>{
      if(!Array.isArray(items))return;
      for(const v of items){
        const key=String(v?.verse_key||'').trim();
        const s=Number(v?.surah?.number||v?.surah_number||v?.chapter_id||0);
        const a=Number(v?.numberInSurah||v?.verse_number||0);
        const raw=v?.text_uthmani_tajweed ?? v?.text ?? v?.content ?? '';
        push(key || (s&&a?`${s}:${a}`:''),raw,source);
      }
    };
    const data=payload?.data;
    collect(payload?.verses,'Al Quran Cloud · quran-tajweed');
    collect(payload?.ayahs,'Al Quran Cloud · quran-tajweed');
    collect(data?.ayahs,'Al Quran Cloud · quran-tajweed');
    collect(data?.verses,'Al Quran Cloud · quran-tajweed');
    const singleHtml=data?.text ?? data?.text_uthmani_tajweed ?? data?.content ?? payload?.text ?? payload?.text_uthmani_tajweed ?? '';
    if(fallbackKey && singleHtml)push(fallbackKey,singleHtml,'Al Quran Cloud · quran-tajweed');
    return out;
  }
  async function fetchTajweedFromEndpoints(s,a){
    const key=`${Number(s)}:${Number(a)}`;
    const ayahUrls=TAJWEED_ENDPOINTS.ayah.map(t=>t.replace('{key}',encodeURIComponent(key)));
    for(const url of ayahUrls){
      try{const payload=await fetchJson(url,9000);const entries=normalizeTajweedEntries(payload,key);if(entries[key])return entries[key];}catch{}
    }
    const surahUrls=TAJWEED_ENDPOINTS.surah.map(t=>t.replace('{surah}',String(Number(s))));
    for(const url of surahUrls){
      try{const payload=await fetchJson(url,12000);const entries=normalizeTajweedEntries(payload);if(entries[key]){await put(`taj-surah:${Number(s)}`,{entries,source:'Al Quran Cloud · quran-tajweed',version:TAJWEED_VERSION,downloadedAt:Date.now()});return entries[key];}}catch{}
    }
    return null;
  }
  async function ensureTajweedPack({force=false,onProgress}={}){
    const cached=!force?await get('tajweed-pack-v1'):null;
    const cachedUsable=!!(cached?.entries&&Object.keys(cached.entries).length>=6000);
    if(cachedUsable&&cached.version===TAJWEED_VERSION)return cached;
    if(tajweedPromise&&!force)return tajweedPromise;
    tajweedPromise=(async()=>{
      if(!navigator.onLine){
        if(cachedUsable)return cached;
        throw new Error('offline');
      }
      let payload=null;
      for(const url of TAJWEED_ENDPOINTS.pack){
        try{payload=await fetchJson(url,45000);if(payload)break}catch{}
      }
      if(!payload){
        if(cachedUsable)return cached;
        throw new Error('tajweed-pack-fetch-failed');
      }
      const entries=normalizeTajweedEntries(payload);
      if(Object.keys(entries).length<6000){
        if(cachedUsable)return cached;
        throw new Error('tajweed-pack-incomplete');
      }
      const pack={entries,source:'Al Quran Cloud · quran-tajweed',version:TAJWEED_VERSION,downloadedAt:Date.now()};
      await put('tajweed-pack-v1',pack);
      onProgress?.(100);
      return pack;
    })().finally(()=>tajweedPromise=null);
    return tajweedPromise;
  }
  async function getTajweed(s,a){
    const sn=Number(s),an=Number(a),key=`${sn}:${an}`;
    // "stale" holds the best cached answer found even if it predates TAJWEED_VERSION, so a
    // version bump never makes an already-cached ayah go from colored to blank.
    let stale=null;
    const pack=await get('tajweed-pack-v1');
    if(pack?.entries?.[key]){
      if(pack.version===TAJWEED_VERSION)return pack.entries[key];
      stale=pack.entries[key];
    }
    const cached=await get(`taj:${key}`);
    if(cached?.html){
      if(cached.version===TAJWEED_VERSION)return cached;
      stale=stale||cached;
    }
    const surahCached=await get(`taj-surah:${sn}`);
    if(surahCached?.entries?.[key]){
      if(surahCached.version===TAJWEED_VERSION){await put(`taj:${key}`,surahCached.entries[key]);return surahCached.entries[key];}
      stale=stale||surahCached.entries[key];
    }
    if(!navigator.onLine)return stale;
    if(tajweedAyahPromises.has(key))return tajweedAyahPromises.get(key);
    const p=(async()=>{
      const data=await fetchTajweedFromEndpoints(sn,an);
      if(data?.html){await put(`taj:${key}`,data);return data;}
      return stale;
    })().finally(()=>tajweedAyahPromises.delete(key));
    tajweedAyahPromises.set(key,p);
    return p;
  }
  async function tajweedStatus(){
    const p=await get('tajweed-pack-v1');
    return !!(p?.entries&&Object.keys(p.entries).length>=6000&&p.version===TAJWEED_VERSION);
  }
  async function ensureOfflineCore({force=false,onProgress}={}){
    const [study,taj]=await Promise.allSettled([
      preloadStudyPacks({onProgress}),
      ensureTajweedPack({force,onProgress:()=>onProgress?.({tajweed:100})})
    ]);
    const studyResult=study.status==='fulfilled'?study.value:{ok:false,done:0,total:3,errors:[String(study.reason||'failed')]};
    return {study:studyResult,tajweed:taj.status==='fulfilled',ready:Boolean(studyResult.ok&&taj.status==='fulfilled')};
  }
  async function audioStatus(){try{if(!('caches' in window))return false;const c=await caches.open('rafiq-audio-v1');const keys=await c.keys();return keys.length>0}catch{return false}}
  async function offlineStatus(){return {quran:true,study:await studyPackStatus(),tajweed:await tajweedStatus(),audio:await audioStatus()}}
  async function getAyahOptions(s,a){const key=`qp-options:${Number(s)}:${Number(a)}`,cached=await get(key);if(cached)return cached;if(!navigator.onLine)return null;try{const d=await fetchJson(`${BASE}/ayah/${Number(s)}/${Number(a)}/options`,9000);await put(key,d);return d}catch{return null}}
  async function saveAudio(url){if(!url)return false;try{const c=await caches.open('rafiq-audio-v1');if(await c.match(url))return true;const r=await fetch(url,{mode:'cors',cache:'no-store'});if(!r.ok)throw new Error(`HTTP ${r.status}`);await c.put(url,r.clone());return true}catch{return false}}
  async function hasAudio(url){try{const c=await caches.open('rafiq-audio-v1');return !!(await c.match(url))}catch{return false}}
  async function getPlayableAudio(url){if(!url)return url;try{const c=await caches.open('rafiq-audio-v1');const r=await c.match(url);if(!r)return url;const u=URL.createObjectURL(await r.blob());objectUrlSet.add(u);return u}catch{return url}}
  function revokeAudioUrl(url){if(objectUrlSet.has(url)){URL.revokeObjectURL(url);objectUrlSet.delete(url)}}
  async function clearAudioCache(){try{return await caches.delete('rafiq-audio-v1')}catch{return false}}
  async function getCacheValue(key){return get(key)}
  async function putCacheValue(key,value){return put(key,value)}

  /* ── Verbatim Al-Siraj (Book 2013) word-meaning parser & per-page offline cache ── */
  const GHARIB_SOURCE_NAME='السراج في بيان غريب القرآن — Quranpedia.net';
  function parseGharibEntries(rawText,s=0,a=0){
    const text=cleanIslamicText(rawText||'');
    if(!text)return [];
    // Split inline multiple "﴿...﴾: ... ﴿...﴾: ..." segments onto separate lines without altering wording
    const normalized=text
      .replace(/([^\n])\s*(?=﴿[^﴿﴾]{1,60}﴾\s*:)/g,'$1\n')
      .replace(/\r/g,'');
    const lines=normalized.split('\n').map(l=>l.trim()).filter(Boolean);
    const out=[];
    for(const line of lines){
      const m=line.match(/^﴿\s*([^﴿﴾]{1,70}?)\s*﴾\s*[:：\-—]\s*(.+)$/);
      if(m){
        const word=m[1].trim(), meaning=m[2].trim();
        if(word && meaning)out.push({s:Number(s)||0,a:Number(a)||0,word,meaning,rawLine:line,source:GHARIB_SOURCE_NAME});
        continue;
      }
      const colonIdx=line.indexOf(':');
      if(colonIdx>0 && colonIdx<=55){
        const left=line.slice(0,colonIdx).replace(/^[•\-–—*\s﴿]+|[﴾\s]+$/g,'').trim();
        const right=line.slice(colonIdx+1).trim();
        if(left && right && !/^\d+$/.test(left)){
          out.push({s:Number(s)||0,a:Number(a)||0,word:left,meaning:right,rawLine:line,source:GHARIB_SOURCE_NAME});
        }
      }
    }
    return out;
  }

  async function getPageGharib(pageNo,pts=[]){
    const pg=Math.max(1,Math.min(604,Number(pageNo)||1));
    const pageCacheKey=`qp-page-gharib-v1:2013:${pg}`;
    const cached=await get(pageCacheKey);
    if(cached && Array.isArray(cached.items) && cached.items.length){
      return {...cached,fromCache:true};
    }
    if(!Array.isArray(pts) || !pts.length){
      return cached||{pageNo:pg,items:[],rawAyahs:[],source:GHARIB_SOURCE_NAME,fromCache:false};
    }
    const items=[];
    const rawAyahs=[];
    for(const pt of pts){
      try{
        const res=await getBookContent(pt.s,pt.a,2013);
        if(res?.text && String(res.text).trim()){
          rawAyahs.push({s:pt.s,a:pt.a,text:res.text,source:res.source||GHARIB_SOURCE_NAME});
          const parsed=parseGharibEntries(res.text,pt.s,pt.a);
          if(parsed.length)items.push(...parsed);
          else items.push({s:pt.s,a:pt.a,word:`آية ${pt.a}`,meaning:cleanIslamicText(res.text),rawLine:res.text,source:res.source||GHARIB_SOURCE_NAME,isWholeAyah:true});
        }
      }catch{}
    }
    const payload={pageNo:pg,items,rawAyahs,source:GHARIB_SOURCE_NAME,cachedAt:Date.now()};
    if(items.length || rawAyahs.length){
      await put(pageCacheKey,payload);
    }
    return {...payload,fromCache:false};
  }
  let quranPromise=null;
  async function fetchQuranData(){
    if(Array.isArray(window.RAFIQ_QURAN)&&window.RAFIQ_QURAN.length===114)return window.RAFIQ_QURAN;
    if(quranPromise)return quranPromise;
    quranPromise=(async()=>{
      try{
        const local=await fetch('quran-uthmani.json',{cache:'force-cache'});
        if(local.ok){
          const data=await local.json();
          if(Array.isArray(data)&&data.length===114){
            window.RAFIQ_QURAN=data;
            try{
              const r=indexedDB.open('rafiq-data',1);
              r.onupgradeneeded=()=>r.result.createObjectStore('cache');
              r.onsuccess=()=>{const db=r.result;/* 29 نوفمبر: كتابة القرآن كله في IndexedDB كانت بتحصل مع كل فتحة وبتقّل الموبايل؛ دلوقتي مرة واحدة بس، ووقت فراغ المتصفح */const idle=window.requestIdleCallback||(f=>setTimeout(f,3000));const k=db.transaction('cache','readonly').objectStore('cache').getKey('rafiq-quran-uthmani-v2');k.onsuccess=()=>{if(k.result)return;idle(()=>{try{db.transaction('cache','readwrite').objectStore('cache').put(data,'rafiq-quran-uthmani-v2');}catch{}});};};
            }catch{}
            return data;
          }
        }
      }catch{}
      try{
        const db=await new Promise((res,rej)=>{
          const r=indexedDB.open('rafiq-data',1);
          r.onupgradeneeded=()=>r.result.createObjectStore('cache');
          r.onsuccess=()=>res(r.result);
          r.onerror=()=>rej(r.error);
        });
        const cached=await new Promise((res,rej)=>{
          const tx=db.transaction('cache','readonly');
          const g=tx.objectStore('cache').get('rafiq-quran-uthmani-v2');
          g.onsuccess=()=>res(g.result||null);
          g.onerror=()=>rej(g.error);
        });
        if(Array.isArray(cached)&&cached.length===114){
          window.RAFIQ_QURAN=cached;
          return cached;
        }
      }catch{}
      if(navigator.onLine){
        try{
          const r=await fetch('https://api.alquran.cloud/v1/quran/quran-uthmani',{cache:'no-store'});
          if(r.ok){
            const payload=await r.json();
            const surahs=payload?.data?.surahs;
            if(Array.isArray(surahs)&&surahs.length===114){
              const data=surahs.map(s=>({
                s:s.number,
                name:s.name,
                type:(s.revelationType||'').toLowerCase().includes('makk')?'مكية':'مدنية',
                count:s.numberOfAyahs,
                verses:(s.ayahs||[]).map(v=>({a:v.numberInSurah,global:v.number,text:v.text}))
              }));
              window.RAFIQ_QURAN=data;
              return data;
            }
          }
        }catch{}
      }
      return null;
    })().finally(()=>{
      if(!window.RAFIQ_QURAN)quranPromise=null;
    });
    return quranPromise;
  }
  window.RAFIQ_FETCH_QURAN=fetchQuranData;
  window.RAFIQ_CONTENT={BOOKS,QP_BASE:BASE,QP_WEB,getBookContent,parseGharibEntries,getPageGharib,GHARIB_SOURCE_NAME,getAyahOptions,downloadDump,preloadStudyPacks,studyPackStatus,ensureTajweedPack,getTajweed,tajweedStatus,audioStatus,ensureOfflineCore,offlineStatus,getCacheValue,putCacheValue,saveAudio,hasAudio,getPlayableAudio,revokeAudioUrl,clearAudioCache,fetchQuranData,CONTENT_VERSION,TAJWEED_VERSION};
})();
