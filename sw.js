const CACHE='rafiq-offline-d00831b8c1';
const CORE=['./','./index.html','./css/app.css','./css/ambient-effects.css','./css/perfect-architecture.css','./css/ui-overrides.css','./css/memorization-core.css','./css/ui-enhancements.css','./css/quran-ornaments.css','./css/mihrab-identity.css','./css/rafiq-luxe.css','./css/mobile.css','./js/tajweed-parser.js','./js/content-manager.js','./js/feature-loader.js','./js/app.js','./js/settings.js','./js/ambient-effects.js','./js/mihrab-experience.js','./js/nebula-gl.js','./js/ayah-actions-ui.js','./js/identity.js','./js/quran-modes.js','./js/perf-governor.js','./js/mushaf-premium.js','./js/comfort-reader.js','./js/warsh-diff.js','./js/rafiq-knowledge.js','./js/i3rab-lessons.js','./js/companion-card.js','./js/isnad-tree.js','./js/ui-enhancements.js','./js/recitation-sync.js','./js/sw-register.js','./js/memorization-engine.js','./js/quran-index.js','./js/mobile-shell.js','./js/quran-bookmarks.js','./js/quick-tafsir.js','./js/tasmee-engine.js','./js/tasmee.js','./js/tasmee-worker.js','./assets/fonts/UthmanicHafs1Ver18.woff2','./assets/fonts/AmiriQuran-arabic.woff2','./assets/fonts/UthmanicWarsh-v3.0.woff2','./data/qul-madani-v2.json','./data/warsh/meta.json','./data/knowledge/index.json','./data/tajweed/rules.json','./data/i3rab-qac-v1.json','./data/isnad-v1.json','./quran-uthmani.json','./daily-content.json','./content-manifest.json','./manifest.webmanifest','./assets/icon-192-maskable.png','./assets/icon-512-maskable.png','./assets/icon-192.png','./assets/icon-512.png','./assets/bg-nebula.webp','./assets/bg-nebula-glow.webp','./assets/bg-nebula-m.webp','./assets/bg-nebula-glow-m.webp'];
// Icons are nice-to-have; everything else must be cached or the install fails and is retried,
// so an "installed" offline app never silently misses its own code.
const OPTIONAL=['./assets/icon-192-maskable.png','./assets/icon-512-maskable.png','./assets/icon-192.png','./assets/icon-512.png','./assets/bg-nebula.webp','./assets/bg-nebula-glow.webp','./assets/bg-nebula-m.webp','./assets/bg-nebula-glow-m.webp','./daily-content.json'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(async c=>{
  const results=await Promise.allSettled(CORE.map(url=>c.add(new Request(url,{cache:'reload'}))));
  const failed=CORE.filter((url,i)=>results[i].status==='rejected'&&!OPTIONAL.includes(url));
  if(failed.length)throw new Error('rafiq precache failed: '+failed.join(', '));
}).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('rafiq-offline-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET')return;
  const u=new URL(req.url);
  // Google Fonts (CSS + font files): serve from cache instantly, refresh in the background, so the
  // Quran text keeps its font offline after the first online visit. Kept in a separate cache so it
  // survives app-version bumps (the activate step only deletes `rafiq-offline-*`).
  if(u.hostname==='fonts.googleapis.com'||u.hostname==='fonts.gstatic.com'){
    event.respondWith((async()=>{
      const c=await caches.open('rafiq-fonts-v1');
      const cached=await c.match(req);
      const refresh=fetch(req).then(res=>{if(res&&(res.ok||res.type==='opaque'))c.put(req,res.clone()).catch(()=>{});return res}).catch(()=>null);
      if(cached){event.waitUntil(refresh);return cached}
      return (await refresh)||new Response('',{status:503,statusText:'Offline'});
    })());
    return;
  }
  if(u.hostname==='static-cdn.tarteel.ai'&&u.pathname.includes('/fonts/')){
    event.respondWith((async()=>{
      const c=await caches.open('rafiq-qul-fonts-v1');
      const cached=await c.match(req);
      if(cached)return cached;
      try{
        const fresh=await fetch(req);
        if(fresh&&fresh.ok)c.put(req,fresh.clone()).catch(()=>{});
        return fresh;
      }catch{
        return new Response('',{status:503,statusText:'Offline'});
      }
    })());
    return;
  }
  if(u.origin!==location.origin)return;

  // التسميع التلقائي (المرحلة 9ب): onnxruntime-web ومرجع الأصوات كبار ومش بيتغيروا، فبيتحفظوا في كاش لوحدهم
  // ('rafiq-tasmee-v1'، مش بيتمسح مع تحديث النسخة) ويتردّ منه على طول. الموديل نفسه (من Hugging Face) بيحطه
  // js/tasmee.js في نفس الكاش بعد أول تحميل، فكل التسميع بيشتغل من غير نت.
  if(u.pathname.includes('/vendor/ort/')||u.pathname.endsWith('/data/tasmee-ref-hafs.json')){
    event.respondWith((async()=>{
      const cached=await caches.match(req,{ignoreSearch:true});
      if(cached)return cached;
      try{
        const fresh=await fetch(req);
        if(fresh.ok){const c=await caches.open('rafiq-tasmee-v1');c.put(req,fresh.clone()).catch(()=>{});}
        return fresh;
      }catch{return new Response('',{status:503,statusText:'Offline'})}
    })());
    return;
  }

  // فروق ورش (القرآن كله، ملف لكل جزء): بتتحمّل أول مرة وتتحفظ في كاش لوحدها ('rafiq-warsh-v2'، مش بيتمسح مع تحديث النسخة).
  // اللينك فيه ?v=<hash> من data/warsh/meta.json، فأي تحديث للبيانات = لينك جديد.
  // نفس الفكرة لبيانات الدراسة المقسّمة (فهرس أحكام التجويد لكل جزء، توقيتات «اسمع الفرق»): كاش 'rafiq-study-v1'.
  const isWarshJuz=u.pathname.includes('/data/warsh/juz-');
  if(isWarshJuz||u.pathname.includes('/data/tajweed/ayah-juz-')||u.pathname.includes('/data/warsh-audio/')||(u.pathname.includes('/data/knowledge/')&&!u.pathname.endsWith('/index.json'))){
    event.respondWith((async()=>{
      const c=await caches.open(isWarshJuz?'rafiq-warsh-v2':'rafiq-study-v1');
      const cached=await c.match(req);
      if(cached)return cached;
      try{
        const fresh=await fetch(req);
        if(fresh.ok){c.put(req,fresh.clone()).catch(()=>{});
          // old versions of the same juz file are dropped
          c.keys().then(ks=>ks.filter(k=>{const x=new URL(k.url);return x.pathname===u.pathname&&x.search!==u.search}).forEach(k=>c.delete(k))).catch(()=>{});}
        return fresh;
      }catch{return (await c.match(req,{ignoreSearch:true}))||new Response('',{status:503,statusText:'Offline'})}
    })());
    return;
  }

  // Files loaded with a "?v=..." cache-busting query string get a brand-new URL every time
  // their content actually changes (the version string is bumped in index.html), so a cache
  // hit for the exact request URL is always safe and correct - no need to re-fetch every load.
  if(u.search.includes('v=')){
    event.respondWith((async()=>{
      const cached=await caches.match(req);
      if(cached)return cached;
      try{
        const fresh=await fetch(req);
        if(fresh.ok){const c=await caches.open(CACHE);c.put(req,fresh.clone()).catch(()=>{});}
        return fresh;
      }catch{
        return (await caches.match(req,{ignoreSearch:true}))||new Response('',{status:503,statusText:'Offline'});
      }
    })());
    return;
  }

  // The bundled Quran text is large and effectively static: answer instantly from cache when
  // available, and refresh the cache in the background so the next load stays current.
  if(u.pathname.endsWith('/quran-uthmani.json')||u.pathname.endsWith('/data/qul-madani-v2.json')){
    event.respondWith((async()=>{
      const cached=await caches.match(req,{ignoreSearch:true});
      const refresh=(async()=>{try{const fresh=await fetch(req,{cache:'no-cache'});if(fresh.status===200){const c=await caches.open(CACHE);c.put(req,fresh.clone()).catch(()=>{});}return fresh;}catch{return null}})();
      return cached||(await refresh)||new Response('',{status:503,statusText:'Offline'});
    })());
    return;
  }

  // Everything else (the app shell/index.html, daily content, manifest, icons...) can change
  // without a version bump, so keep checking the network first and falling back to cache offline.
  event.respondWith((async()=>{
    try{
      const fresh=await fetch(req,{cache:'no-cache'});
      if(fresh.ok){const c=await caches.open(CACHE);c.put(req,fresh.clone()).catch(()=>{});return fresh;}
    }catch{}
    return (await caches.match(req,{ignoreSearch:true}))||new Response('',{status:503,statusText:'Offline'});
  })());
});
