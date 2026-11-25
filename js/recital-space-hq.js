/* ═══════════════════════════════════════════════════════════════════════════════
   فضاء التلاوة — المشهد الغامر عالي الجودة (وحدة معزولة)
   • بتتحمّل عند أول دخول بس (recital-space.js)، وبتتبني عند الدخول وتتهدم بالكامل عند الخروج:
     سياق WebGL خاص بيتقفل (loseContext)، وحلقة رسم واحدة بتتلغي، والـDOM بيتشال.
   • أثناء وجودها بتوقف حلقات الخلفية العادية (perf-governor: suspend) فمفيش حلقتين شغّالين مع بعض،
     وبترجّعهم عند الخروج. الخلفية العادية نفسها ما اتلمستش.
   • نفس عنصر الصوت #quranAudio ونفس المشغّل (#playerToggle) ونفس محلل الصوت (mihrab-experience.js).
   • الجودة بتتحدد حسب الجهاز (software/نواة/ذاكرة/موبايل/اختيار المستخدم) وبتنزل لوحدها لو قاست تقطيع.
   • التفاعل مع الصوت: قياس فعلي (RMS + نطاقات التردد) بتنعيم بالزمن (attack/release). الصمت = هدوء تدريجي.
     لو مصدر الصوت محجوب بـCORS: رسالة صريحة + إضاءة ثابتة هادية، مش تزامن مفبرك.
   ═══════════════════════════════════════════════════════════════════════════════ */
(() => {
  'use strict';
  if (window.RAFIQ_HQ) return;
  const body = document.body;
  const $ = (s, r = document) => r.querySelector(s);
  const audio = $('#quranAudio');
  const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ── مستويات الجودة ───────────────────────────────────────────────────────── */
  const TIERS = {
    HQ: { smoke: 5, curtains: 3, rayMax: 12, starLayers: 3, scale: 0.80, maxPx: 1.6e6, fps: 60, budget: 24 },
    MQ: { smoke: 4, curtains: 2, rayMax: 8,  starLayers: 3, scale: 0.60, maxPx: 0.9e6, fps: 45, budget: 30 },
    LQ: { smoke: 3, curtains: 2, rayMax: 4,  starLayers: 2, scale: 0.45, maxPx: 0.45e6, fps: 30, budget: 40 }
  };
  const pickTier = (renderer) => {
    const t = body.dataset.perfTier || 'balanced';
    if (t === 'lite') return 'LQ';
    if (t === 'high') return 'HQ';
    const soft = /swiftshader|llvmpipe|software|basic render|microsoft basic/i.test(renderer || '');
    const mob = window.innerWidth < 760 || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 4;
    if (soft || cores <= 2 || mem <= 2) return 'LQ';
    if (mob) return 'MQ';
    return cores >= 8 && mem >= 8 ? 'HQ' : 'MQ';
  };

  /* ── الشيدر ─────────────────────────────────────────────────────────────── */
  const VERT = 'attribute vec2 aPos;void main(){gl_Position=vec4(aPos,0.0,1.0);}';
  const fbmFn = (name, n) => `float ${name}(vec2 p){float v=0.0,a=0.5;for(int i=0;i<${n};i++){v+=a*noise(p);p=M*p;a*=0.5;}return v/${(1 - Math.pow(0.5, n)).toFixed(5)};}`;
  const fragSrc = (Q) => `
precision highp float;
#define CURTAINS ${Q.curtains}
#define RAY_MAX ${Q.rayMax}
#define RAY_MAXF ${Q.rayMax}.0
#define STAR_LAYERS ${Q.starLayers}
uniform vec2 uRes; uniform float uT; uniform float uTA; uniform vec2 uLan;
uniform float uLamp; uniform float uAur; uniform float uWave; uniform float uStar;
uniform float uIn; uniform float uSteps; uniform vec3 uGold;

float hash(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
  float a=hash(i),b=hash(i+vec2(1.0,0.0)),c=hash(i+vec2(0.0,1.0)),d=hash(i+vec2(1.0,1.0));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
mat2 M=mat2(1.6,1.2,-1.2,1.6);
${fbmFn('fbm3', 3)}
${fbmFn('fbmS', Q.smoke)}

// ستارة شفق: حافة سفلية مضيئة (hem) وجسم يخفت لفوق، وبنية أشعة رأسية، وانطواءات بطيئة
vec3 curtain(vec2 uv,float asp,float seed,float scale,float speed,float tA,float energy){
  float x=uv.x*asp*scale+seed*7.3, tt=tA*speed;
  float fold=fbm3(vec2(x*0.55,tt*0.35+seed))*2.0-1.0;
  float xx=x+fold*1.4+0.18*sin(uv.y*2.6+seed*3.0+tt*0.6);
  float rays=0.5+0.5*noise(vec2(xx*13.0,tt*0.25+seed));
  float edge=0.34+0.15*fbm3(vec2(xx*0.7,tt*0.15+seed*2.0))+0.06*seed;
  float hh=uv.y-edge;
  float hem=exp(-pow(hh/0.030,2.0));
  float bodyK=smoothstep(-0.015,0.04,hh)*exp(-max(hh,0.0)*(2.7-0.8*energy));
  float where=smoothstep(0.18,0.62,fbm3(vec2(xx*0.9+seed*5.0,2.7+seed)));
  float k=(hem*0.9+bodyK*0.5)*rays*where;
  float hgt=clamp(hh*2.4,0.0,1.0);
  vec3 c=mix(vec3(0.30,0.95,0.68),vec3(0.04,0.62,0.42),smoothstep(0.0,0.35,hgt));
  c=mix(c,vec3(0.04,0.42,0.62),smoothstep(0.35,1.0,hgt));
  return c*k;
}

void main(){
  vec2 uv=gl_FragCoord.xy/uRes;
  float asp=uRes.x/uRes.y;
  vec2 ap=vec2(asp,1.0);
  vec2 L=uLan;
  float zoom=asp<1.0?1.55:1.15;
  vec2 p=(uv-0.5)*ap*zoom;
  float t=uT*0.02;

  // ١) سماء بعيدة: دخان زمردي (نفس هوية الخلفية) بس أخفت عشان الشفق يبان قدّامه
  vec2 q=vec2(fbm3(p+vec2(0.0,t)),fbm3(p+vec2(5.2,1.3)-vec2(t*0.8,0.0)));
  vec2 r=vec2(fbm3(p+2.2*q+vec2(1.7,9.2)+0.35*t),fbm3(p+2.2*q+vec2(8.3,2.8)-0.30*t));
  float f=fbmS(p+2.2*r);
  float d=smoothstep(0.34,0.76,f); d=d*d*(1.0+0.55*d); d=clamp(d,0.0,1.0);
  vec3 col=mix(vec3(0.004,0.020,0.020),vec3(0.022,0.34,0.25),d)*0.95;
  col=mix(col,vec3(0.014,0.25,0.34)*0.95,smoothstep(0.35,0.95,length(q))*0.5*d);
  col+=vec3(0.010,0.085,0.070)*exp(-uv.y*5.5)*(0.45+0.55*f);                       // ضباب الأفق

  // ٢) نجوم: ٣ طبقات عمق بانجراف بطيء جدًا وتلألؤ خفيف (مفيش وميض)
  float ridgeA=0.17+0.055*fbm3(vec2(uv.x*asp*1.4+3.1,0.5));
  float ridgeB=0.075+0.05*fbm3(vec2(uv.x*asp*2.1+7.7,1.3));
  float skyMask=smoothstep(ridgeA-0.01,ridgeA+0.05,uv.y);
  vec3 stars=vec3(0.0);
  for(int i=0;i<STAR_LAYERS;i++){
    float fi=float(i);
    vec2 g=uv*ap*(22.0+fi*16.0)+vec2(fi*17.3,fi*5.1)+vec2(uT*0.0018*(1.0+fi*0.9),0.0);
    vec2 id=floor(g),fr=fract(g)-0.5;
    float h=hash(id+fi*13.0);
    vec2 off=(vec2(hash(id+1.7),hash(id+9.3))-0.5)*0.6;
    float dd=length(fr-off);
    float rad=(0.035+0.05*hash(id+3.3))*(1.0-0.18*fi);
    float tw=1.0+0.10*sin(uT*(0.25+h*0.5)+h*40.0);
    float s=step(0.84-0.03*fi,h)*(1.0-smoothstep(0.0,rad,dd))*tw*(1.0-0.22*fi);
    stars+=mix(vec3(0.70,0.88,1.0),vec3(1.0,0.90,0.74),hash(id+5.5))*s;
  }
  col+=stars*(0.60+0.50*uStar)*skyMask;
  // نجوم مميزة بأشعة حيود ناعمة
  float hero=0.0;
  for(int i=0;i<6;i++){
    float fi=float(i);
    vec2 hp=vec2(0.10+0.80*hash(vec2(fi,3.1)),0.60+0.34*hash(vec2(fi,7.7)));
    vec2 dq=(uv-hp)*ap; float dr=length(dq);
    float core=exp(-dr*dr/0.00005), halo=exp(-dr*38.0)*0.14;
    float spike=(exp(-abs(dq.x)*80.0)*exp(-abs(dq.y)*650.0)+exp(-abs(dq.y)*80.0)*exp(-abs(dq.x)*650.0))*0.45;
    hero+=(core+halo+spike)*(0.72+0.28*sin(uT*0.10+fi*2.1))*smoothstep(0.12,0.26,length((hp-L)*ap));
  }
  col+=vec3(0.88,0.96,1.0)*hero*0.80*(0.85+0.35*uStar);

  // ٣) الشفق: ستائر بتتحرك أسرع شوية مع طبقة الصوت العالية (uTA بيتراكم في الـJS)
  float aurE=(0.62+0.62*uAur)*uIn*uIn;
  vec3 aur=vec3(0.0);
  for(int i=0;i<CURTAINS;i++){
    float fi=float(i);
    aur+=curtain(uv,asp,fi,1.0+0.45*fi,0.62+0.25*fi,uTA,uAur)*(1.0-0.22*fi);
  }
  col+=aur*aurE*1.25;

  // ٤) الفانوس: ضوء ذهبي بيمتد ويتقلص + أشعة حجمية من خلال الدخان + حلقات ضوء ناعمة
  vec2 lq=(uv-L)*ap; float ld=length(lq);
  float r0=0.15+0.28*uLamp;
  float bloom=exp(-ld*ld/(r0*r0))*0.85+exp(-ld*2.8)*0.30;
  float trans=1.0, scat=0.0;
  for(int i=0;i<RAY_MAX;i++){
    if(float(i)>=uSteps) break;
    float u=(float(i)+0.5)/uSteps;
    vec2 sp=uv+(L-uv)*u;
    float dens=noise(sp*ap*3.2+vec2(t*2.0,0.0))*0.65+noise(sp*ap*7.5-vec2(0.0,t*1.3))*0.35;
    dens=smoothstep(0.30,0.85,dens);
    float lf=exp(-length((sp-L)*ap)*3.6);
    scat+=dens*lf*trans/uSteps*1.35;
    trans*=exp(-dens*2.6/uSteps);
  }
  vec3 warm=uGold;
  col+=warm*bloom*(0.18+0.58*uLamp)*uIn;
  col+=warm*scat*(0.22+0.80*uLamp)*uIn;
  col=mix(col,col*(vec3(1.0)+warm*1.3),clamp(bloom*0.55*(0.4+0.6*uLamp),0.0,1.0));          // الدخان والشفق بياخدوا لون الضوء
  col+=warm*exp(-ld*ld/0.0014)*(0.5+0.9*uLamp)*uIn;                                        // قلب اللهب
  float ring=pow(0.5+0.5*sin(ld*18.0-uT*0.45*(0.7+uWave)),4.0)*exp(-ld*2.2)*smoothstep(0.05,0.30,ld);
  col+=mix(vec3(0.30,0.90,0.70),warm,0.4)*ring*(0.010+0.085*uWave)*uIn;                    // موجات ضوء بتخرج من النور

  // ٥) عمق أمامي: تلّتين بضباب بينهم (مضاءين بخفة من الفانوس)
  float mA=smoothstep(ridgeA+0.006,ridgeA-0.006,uv.y);
  float mB=smoothstep(ridgeB+0.004,ridgeB-0.004,uv.y);
  float mistA=exp(-pow((uv.y-ridgeA)*8.0,2.0))*0.55;
  vec3 farCol=vec3(0.006,0.040,0.036)+vec3(0.012,0.075,0.060)*exp(-uv.y*5.0);
  col=mix(col,farCol+warm*bloom*0.05,mA);
  col+=vec3(0.04,0.20,0.16)*mistA*(0.5+0.5*f)*(0.5+0.5*uIn)+warm*mistA*bloom*0.10;
  vec3 nearCol=vec3(0.002,0.012,0.011);
  col=mix(col,nearCol,mB);
  col+=warm*smoothstep(0.014,0.0,abs(uv.y-ridgeB))*bloom*0.35*(1.0-mB*0.0);                // حافة التلّة القريبة بتلمع من النور

  // ٦) تدرّج لوني سينمائي + تعتيم الأطراف + حُبيبات ناعمة
  col*=smoothstep(0.0,1.0,uIn);
  col=1.0-exp(-col*1.7);
  col=pow(col,vec3(0.96,0.98,1.02));
  float vg=1.0-smoothstep(0.35,1.15,length((uv-0.5)*vec2(1.0,1.15)*1.25));
  col*=mix(0.58,1.0,vg);
  col+=(hash(gl_FragCoord.xy+fract(uT))-0.5)/255.0*1.5;
  gl_FragColor=vec4(col,1.0);
}`;

  /* ── الفانوس: SVG مفصّل (نمط مغربي/مشربية) ───────────────────────────────────
     تاج مقبّب بفتحات مضيئة، حلقات وحبّات نحاسية، ٣ نوافذ مقوّسة بزجاج دافئ وشبكة مشربية،
     لهب شمعة حقيقي، قاعدة مخروطية مثقوبة، وحلية معلّقة. */
  const lanternSVG = `
<svg class="rsx-lantern-svg" viewBox="0 0 200 460" aria-hidden="true">
 <defs>
  <linearGradient id="rxBrass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5a3f0e"/><stop offset=".18" stop-color="#a98128"/><stop offset=".42" stop-color="#f3dc8c"/><stop offset=".58" stop-color="#c9a23c"/><stop offset="1" stop-color="#6a4a12"/></linearGradient>
  <linearGradient id="rxBrassV" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0d680"/><stop offset=".5" stop-color="#b8902f"/><stop offset="1" stop-color="#6b4b13"/></linearGradient>
  <linearGradient id="rxGlass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd26e" stop-opacity=".62"/><stop offset=".55" stop-color="#ff9d33" stop-opacity=".62"/><stop offset="1" stop-color="#c2561a" stop-opacity=".68"/></linearGradient>
  <radialGradient id="rxFlameG" cx="50%" cy="62%" r="55%"><stop offset="0" stop-color="#fffdf0"/><stop offset=".35" stop-color="#ffe9a0"/><stop offset=".7" stop-color="#ffb54a" stop-opacity=".9"/><stop offset="1" stop-color="#ff8a1e" stop-opacity="0"/></radialGradient>
  <radialGradient id="rxInner" cx="50%" cy="58%" r="62%"><stop offset="0" stop-color="#ffe9a8" stop-opacity=".95"/><stop offset=".5" stop-color="#ffb04a" stop-opacity=".5"/><stop offset="1" stop-color="#ff8a1e" stop-opacity="0"/></radialGradient>
  <pattern id="rxLat" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 7H14M7 0V14" stroke="#6e4f12" stroke-width="1.15"/><circle cx="7" cy="7" r="2.2" fill="none" stroke="#e8c765" stroke-width=".9"/></pattern>
  <clipPath id="rxWC"><path d="M90 324L88 198C88 180 95 169 100 160C105 169 112 180 112 198L110 324Z"/></clipPath>
  <clipPath id="rxWL"><path d="M68 322L55 206C55 190 61 178 68 170C75 178 81 190 81 206L84 322Z"/></clipPath>
  <clipPath id="rxWR"><path d="M132 322L145 206C145 190 139 178 132 170C125 178 119 190 119 206L116 322Z"/></clipPath>
 </defs>
 <!-- حلقة التعليق + عنق -->
 <ellipse cx="100" cy="14" rx="12" ry="13" fill="none" stroke="url(#rxBrass)" stroke-width="4.5"/>
 <path d="M91 28H109L111 50H89Z" fill="url(#rxBrass)"/>
 <circle cx="100" cy="30" r="7" fill="url(#rxBrassV)"/>
 <!-- التاج المقبّب -->
 <path d="M100 50C108 62 134 74 150 108L153 124H47L50 108C66 74 92 62 100 50Z" fill="url(#rxBrass)"/>
 <path d="M100 52C90 80 80 102 62 124M100 52C110 80 120 102 138 124" stroke="#6a4a12" stroke-width="1.4" fill="none" opacity=".7"/>
 <path d="M70 102C80 82 92 68 100 60" stroke="#fff6c8" stroke-width="1.3" fill="none" opacity=".55"/>
 <g class="rsx-glass" fill="url(#rxInner)" stroke="#e8c765" stroke-width=".8">
  <path d="M100 82l6 9-6 9-6-9Z"/><path d="M80 98l5 8-5 8-5-8Z"/><path d="M120 98l5 8-5 8-5-8Z"/><path d="M65 112l4 6-4 6-4-6Z"/><path d="M135 112l4 6-4 6-4-6Z"/>
 </g>
 <!-- طوق علوي بحبّات -->
 <rect x="43" y="124" width="114" height="14" rx="3" fill="url(#rxBrassV)"/>
 <g fill="#f9e9a8" opacity=".85"><circle cx="52" cy="131" r="1.9"/><circle cx="62" cy="131" r="1.9"/><circle cx="72" cy="131" r="1.9"/><circle cx="82" cy="131" r="1.9"/><circle cx="92" cy="131" r="1.9"/><circle cx="102" cy="131" r="1.9"/><circle cx="112" cy="131" r="1.9"/><circle cx="122" cy="131" r="1.9"/><circle cx="132" cy="131" r="1.9"/><circle cx="142" cy="131" r="1.9"/></g>
 <!-- الجسم: خلفية مضيئة من جوّه ثم النوافذ -->
 <path d="M50 138H150L139 330H61Z" fill="#2a1604"/>
 <g class="rsx-glass">
  <path d="M50 138H150L139 330H61Z" fill="url(#rxGlass)"/>
  <path d="M50 138H150L139 330H61Z" fill="url(#rxInner)" opacity=".9"/>
 </g>
 <g class="rsx-glass">
  <path d="M90 324L88 198C88 180 95 169 100 160C105 169 112 180 112 198L110 324Z" fill="url(#rxGlass)"/>
  <path d="M68 322L55 206C55 190 61 178 68 170C75 178 81 190 81 206L84 322Z" fill="url(#rxGlass)" opacity=".85"/>
  <path d="M132 322L145 206C145 190 139 178 132 170C125 178 119 190 119 206L116 322Z" fill="url(#rxGlass)" opacity=".85"/>
 </g>
 <!-- لهب شمعة -->
 <g class="rsx-flame">
  <ellipse cx="100" cy="262" rx="26" ry="38" fill="url(#rxInner)"/>
  <path d="M100 228C112 244 115 262 100 278C85 262 88 244 100 228Z" fill="url(#rxFlameG)"/>
  <rect x="96.5" y="278" width="7" height="30" rx="2.4" fill="#efe2bc"/><ellipse cx="100" cy="310" rx="13" ry="3.4" fill="url(#rxBrassV)"/>
 </g>
 <!-- شبكة مشربية فوق الزجاج -->
 <rect x="86" y="158" width="28" height="168" fill="url(#rxLat)" clip-path="url(#rxWC)" opacity=".92"/>
 <rect x="52" y="168" width="34" height="156" fill="url(#rxLat)" clip-path="url(#rxWL)" opacity=".85"/>
 <rect x="114" y="168" width="34" height="156" fill="url(#rxLat)" clip-path="url(#rxWR)" opacity=".85"/>
 <!-- أعمدة نحاسية -->
 <g fill="url(#rxBrass)"><path d="M46 136H57L70 332H59Z"/><path d="M79 136H89L91 332H82Z"/><path d="M121 136H111L109 332H118Z"/><path d="M154 136H143L130 332H141Z"/></g>
 <g fill="#fff8d0" opacity=".55"><circle cx="84" cy="166" r="1.5"/><circle cx="84" cy="212" r="1.5"/><circle cx="85" cy="258" r="1.5"/><circle cx="86" cy="304" r="1.5"/><circle cx="116" cy="166" r="1.5"/><circle cx="116" cy="212" r="1.5"/><circle cx="115" cy="258" r="1.5"/><circle cx="114" cy="304" r="1.5"/></g>
 <!-- طوق سفلي + قاعدة مخروطية مثقوبة + حلية -->
 <rect x="57" y="330" width="86" height="14" rx="3" fill="url(#rxBrassV)"/>
 <g fill="#f9e9a8" opacity=".85"><circle cx="66" cy="337" r="1.8"/><circle cx="77" cy="337" r="1.8"/><circle cx="88" cy="337" r="1.8"/><circle cx="100" cy="337" r="1.8"/><circle cx="112" cy="337" r="1.8"/><circle cx="123" cy="337" r="1.8"/><circle cx="134" cy="337" r="1.8"/></g>
 <path d="M62 344H138C134 372 120 396 100 412C80 396 66 372 62 344Z" fill="url(#rxBrass)"/>
 <g class="rsx-glass" fill="url(#rxInner)" stroke="#e8c765" stroke-width=".7"><circle cx="100" cy="368" r="4.4"/><circle cx="86" cy="360" r="3.2"/><circle cx="114" cy="360" r="3.2"/><circle cx="92" cy="383" r="2.6"/><circle cx="108" cy="383" r="2.6"/></g>
 <path d="M95 410H105V424H95Z" fill="url(#rxBrassV)"/>
 <path d="M100 424C88 436 90 452 100 460C110 452 112 436 100 424Z" fill="url(#rxBrassV)"/>
</svg>`;

  const canopySVG = `<svg class="rsx-canopy" viewBox="0 0 80 26" aria-hidden="true"><defs><linearGradient id="rcB" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5a3f0e"/><stop offset=".4" stop-color="#f3dc8c"/><stop offset="1" stop-color="#6a4a12"/></linearGradient></defs><path d="M8 25C12 11 25 4 40 4C55 4 68 11 72 25Z" fill="url(#rcB)"/><circle cx="40" cy="4" r="3.4" fill="#f3dc8c"/><rect x="6" y="22" width="68" height="4" rx="2" fill="url(#rcB)"/></svg>`;

  /* ── حالة الجلسة (بتتبني عند الدخول وتتمسح عند الخروج) ───────────────────────── */
  let S0 = null;                      // الجلسة الحالية أو null
  const S = { lamp: 0.10, aur: 0, wave: 0, star: 0 };   // مخرجات التنعيم (للقراءة من الاختبارات)
  const dbg = { quality: null, renderScale: 0, steps: 0, loop: false, fps: 0, notice: false };

  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const ease = (cur, tgt, dt, up, down) => cur + (tgt - cur) * (1 - Math.exp(-dt / (tgt > cur ? up : down)));
  const DAYPARTS = { fajr: [0.96, 0.82, 0.55], day: [0.93, 0.74, 0.34], evening: [0.99, 0.65, 0.22], night: [0.90, 0.69, 0.36] };
  const goldNow = () => {
    const d = new Date(), m = d.getHours() * 60 + d.getMinutes();
    const k = body.dataset.daypart || (m >= 210 && m < 450 ? 'fajr' : m >= 450 && m < 960 ? 'day' : m >= 960 && m < 1170 ? 'evening' : 'night');
    return DAYPARTS[k] || DAYPARTS.day;
  };

  const buildScene = (ov) => {
    const canvas = document.createElement('canvas');
    canvas.className = 'rs-canvas';
    ov.insertBefore(canvas, ov.firstChild);
    const mobile = window.innerWidth < 760;
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: mobile ? 'low-power' : 'high-performance', preserveDrawingBuffer: false });
    if (!gl) return null;
    const hp = gl.getShaderPrecisionFormat && gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    if (!hp || hp.precision <= 0) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
    const order = { HQ: ['HQ', 'MQ', 'LQ'], MQ: ['MQ', 'LQ'], LQ: ['LQ'] }[pickTier(renderer)];
    let prog = null, tier = null, Q = null;
    for (const name of order) {                                   // لو الشيدر العالي مااتكمبلش نجرّب اللي أقل
      const vs = gl.createShader(gl.VERTEX_SHADER); gl.shaderSource(vs, VERT); gl.compileShader(vs);
      const fs = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(fs, fragSrc(TIERS[name])); gl.compileShader(fs);
      if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS) || !gl.getShaderParameter(vs, gl.COMPILE_STATUS)) continue;
      const pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
      if (gl.getProgramParameter(pr, gl.LINK_STATUS)) { prog = pr; tier = name; Q = TIERS[name]; break; }
    }
    if (!prog) return null;
    gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = {}; ['uRes', 'uT', 'uTA', 'uLan', 'uLamp', 'uAur', 'uWave', 'uStar', 'uIn', 'uSteps', 'uGold'].forEach((n) => { U[n] = gl.getUniformLocation(prog, n); });
    return { canvas, gl, U, tier, Q, renderer };
  };

  const open = () => {
    if (S0 || !audio) return;
    const ov = document.createElement('div');
    ov.className = 'recital-space'; ov.id = 'recitalSpace';
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'فضاء التلاوة');
    ov.innerHTML = `
      <div class="rsx-lantern" aria-hidden="true"><div class="rsx-sway">${canopySVG}<div class="rsx-chain"></div><div class="rsx-body"><div class="rsx-halo"></div>${lanternSVG}</div></div></div>
      <button class="rs-exit" type="button" aria-label="الخروج من فضاء التلاوة"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <div class="rs-notice" role="status" hidden>تعذّر تحليل الصوت لهذا المصدر (قيود CORS من الخادم)، لذلك يعمل المشهد بإضاءة هادئة ثابتة بدل التزامن مع الصوت.</div>
      <div class="rs-controls">
        <div class="rs-caption"><b class="rs-title"></b><small class="rs-sub"></small></div>
        <div class="rs-bar" aria-hidden="true"><i></i></div>
        <div class="rs-row">
          <button class="rs-play" type="button" aria-label="تشغيل / إيقاف مؤقت">
            <svg class="rs-ico-play" viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>
            <svg class="rs-ico-pause" viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><rect x="6" y="5" width="4.2" height="14" rx="1.2"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.2"/></svg>
          </button>
          <label class="rs-vol"><span class="sr-only">مستوى الصوت</span><input type="range" min="0" max="1" step="0.01" aria-label="مستوى الصوت"></label>
        </div>
      </div>`;
    document.body.appendChild(ov);

    const scene = buildScene(ov);
    const flame = $('.rsx-flame', ov);
    const elTitle = $('.rs-title', ov), elSub = $('.rs-sub', ov), elBar = $('.rs-bar i', ov);
    const btnPlay = $('.rs-play', ov), btnExit = $('.rs-exit', ov), vol = $('.rs-vol input', ov), notice = $('.rs-notice', ov);
    vol.value = String(audio.volume);

    const sess = { ov, scene, raf: 0, last: 0, prevRaf: 0, T: 40 + Math.random() * 100, TA: 20, tIn: 0, lan: [0.5, 0.55], gold: goldNow(),
      freq: null, tbuf: null, pkRms: 0.006, pkLow: 0.01, pkMid: 0.01, flatMs: 0, ownBlind: false, lastCheck: 0, idleT: 0, enteredFs: false,
      scaleMul: 1, steps: scene ? scene.Q.rayMax : 0, acc: 0, n: 0, bad: 0, degrades: 0, cleanup: [], mo: null };
    S0 = sess; Object.assign(S, { lamp: 0.10, aur: 0, wave: 0, star: 0 });

    /* التحكم: المشغّل الموجود الأول، وبعدين الاحتياطي */
    const playing = () => !audio.paused && !audio.ended;
    const togglePlay = () => {
      const wasPaused = audio.paused;
      const t = $('#playerToggle'); if (t) t.click();
      setTimeout(() => {
        if (audio.paused !== wasPaused) return;
        if (audio.currentSrc && audio.readyState > 0) { (wasPaused ? audio.play() : (audio.pause(), Promise.resolve())).catch(() => {}); }
        else { $('#playSelectedRecitation')?.click(); }
      }, 140);
    };
    const on = (t, e, f, o) => { t.addEventListener(e, f, o); sess.cleanup.push(() => t.removeEventListener(e, f, o)); };
    on(btnPlay, 'click', togglePlay); on(btnExit, 'click', () => close());
    on(vol, 'input', () => { audio.volume = Number(vol.value); });
    on(audio, 'volumechange', () => { vol.value = String(audio.volume); });
    const syncPlay = () => ov.classList.toggle('is-playing', playing());
    ['play', 'pause', 'ended', 'playing'].forEach((e) => on(audio, e, syncPlay)); syncPlay();
    on(audio, 'timeupdate', () => { const d = audio.duration; elBar.style.transform = `scaleX(${d && isFinite(d) ? Math.min(1, audio.currentTime / d).toFixed(4) : 0})`; });
    const syncCaption = () => {
      const t = $('#playerTitle'), s = $('#playerSub');
      elTitle.textContent = (t && t.textContent.trim()) || 'فضاء التلاوة';
      const sub = s ? s.textContent.trim() : ''; elSub.textContent = sub && sub !== '—' ? sub : '';
    };
    syncCaption(); sess.mo = new MutationObserver(syncCaption);
    ['#playerTitle', '#playerSub'].forEach((q) => { const n = $(q); if (n) sess.mo.observe(n, { childList: true, characterData: true, subtree: true }); });

    const wake = () => { ov.classList.remove('rs-idle'); clearTimeout(sess.idleT); sess.idleT = setTimeout(() => { if (playing() && !ov.contains(document.activeElement)) ov.classList.add('rs-idle'); }, 3500); };
    ['pointermove', 'pointerdown', 'touchstart', 'keydown'].forEach((e) => on(ov, e, wake, { passive: true })); on(ov, 'focusin', wake);
    on(document, 'keydown', (e) => { if (e.key === 'Escape') close(); else if (e.key === ' ' && document.activeElement !== vol) { e.preventDefault(); togglePlay(); } });
    on(document, 'fullscreenchange', () => { if (sess.enteredFs && !document.fullscreenElement) { sess.enteredFs = false; close(); } });
    on(window, 'resize', () => { requestAnimationFrame(() => { sizeCanvas(true); placeLantern(); }); }, { passive: true });

    /* وقف حلقات الخلفية العادية طول وجودنا، وإخفاء الواجهة */
    if (window.RAFIQ_PERF && window.RAFIQ_PERF.suspend) window.RAFIQ_PERF.suspend('recital', true);
    body.classList.add('recital-space-on');

    /* المقاس: دقة حسب الجودة + سقف على عدد البكسلات، وبيتخفض لوحده لو الجهاز مش لاحق */
    const sizeCanvas = (force) => {
      if (!scene) return;
      const { canvas, gl, Q } = scene;
      const cw = window.innerWidth, ch = window.innerHeight;
      let sc = Q.scale * sess.scaleMul * Math.min(window.devicePixelRatio || 1, 1.5);
      sc = Math.min(sc, Math.sqrt(Q.maxPx / (cw * ch)));
      const w = Math.max(200, Math.round(cw * sc)), h = Math.max(200, Math.round(ch * sc));
      if (force || canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); gl.uniform2f(scene.U.uRes, w, h); }
      dbg.renderScale = +sc.toFixed(3);
    };
    const placeLantern = () => {
      const r = flame.getBoundingClientRect(); if (!r.width) return;
      sess.lan = [(r.left + r.width / 2) / window.innerWidth, 1 - (r.top + r.height * 0.55) / window.innerHeight];
    };

    /* تحليل الصوت الفعلي + تنعيم بالزمن */
    const band = (A, lo, hi) => {
      const hz = A.ctx.sampleRate / A.analyser.fftSize;
      const a = Math.max(1, Math.floor(lo / hz)), b = Math.min(sess.freq.length - 1, Math.ceil(hi / hz));
      let s = 0; for (let i = a; i <= b; i++) s += sess.freq[i];
      return s / ((b - a + 1) * 255);
    };
    const tick = (now, dt) => {
      const A = window.__rafiqAudio, isOn = playing();
      let lampT = 0.10, aurT = 0, waveT = 0, starT = 0;
      if (isOn && A && A.ready && A.analyser) {
        if (!sess.tbuf || sess.tbuf.length !== A.analyser.fftSize) sess.tbuf = new Uint8Array(A.analyser.fftSize);
        if (!sess.freq || sess.freq.length !== A.analyser.frequencyBinCount) sess.freq = new Uint8Array(A.analyser.frequencyBinCount);
        A.analyser.getByteTimeDomainData(sess.tbuf);
        let sq = 0, flat = true;
        for (let i = 0; i < sess.tbuf.length; i++) { const v = (sess.tbuf[i] - 128) / 128; sq += v * v; if (sess.tbuf[i] !== 128) flat = false; }
        // مصدر محجوب بـCORS بيرجّع أصفار: لو الصوت شغّال وكل العينات ثابتة أكتر من ٣ ثواني نعتبره محجوب
        sess.flatMs = flat ? sess.flatMs + dt * 1000 : 0;
        sess.ownBlind = sess.flatMs > 3000 && audio.currentTime > 1.5;
        if (!(A.blind || sess.ownBlind)) {
          A.analyser.getByteFrequencyData(sess.freq);
          const rms = Math.sqrt(sq / sess.tbuf.length);
          sess.pkRms = Math.max(rms, sess.pkRms * 0.9985, 0.006);
          const voice = clamp01(Math.pow(Math.max(0, rms - 0.002) / Math.max(1e-4, sess.pkRms - 0.002), 0.9));
          const lowV = band(A, 100, 600), midV = band(A, 1200, 4500);
          sess.pkLow = Math.max(lowV, sess.pkLow * 0.9985, 0.01); sess.pkMid = Math.max(midV, sess.pkMid * 0.9985, 0.01);
          lampT = 0.10 + 0.90 * voice;                                       // النور = علوّ الصوت الفعلي
          aurT = clamp01(midV / sess.pkMid) * voice;                          // الشفق = الطبقة العليا × الشدة
          waveT = clamp01(0.5 * voice + 0.5 * clamp01(lowV / sess.pkLow) * voice);
          starT = 0.8 * voice;
        }
      }
      const blind = isOn && A && (A.blind || sess.ownBlind);
      if (blind) lampT = aurT = waveT = starT = 0.28;                          // مفيش تحليل ممكن: إضاءة ثابتة، مش نبض مفبرك
      const k = reduced ? 0.6 : 1;
      S.lamp = ease(S.lamp, lampT, dt, 0.16, 1.25);                           // يطلع بسرعة، ويهدى ببطء
      S.aur = ease(S.aur, aurT * k, dt, 0.70, 3.00);
      S.wave = ease(S.wave, waveT * k, dt, 1.00, 3.40);
      S.star = ease(S.star, starT * k, dt, 2.20, 5.00);                       // النجوم أبطأ حاجة: بتتفاعل بهدوء ومش بتومض
      ov.style.setProperty('--lv', S.lamp.toFixed(3));
      if (now - sess.lastCheck > 1000) { sess.lastCheck = now; const show = !!blind; notice.hidden = !show; dbg.notice = show; }
    };

    /* حاكم جودة داخلي: لو متوسط الفاصل أعلى من ميزانية الجودة في نافذتين ورا بعض ننزّل الدقة ثم الأشعة (ما بيرجعش يرفع) */
    const governor = (now) => {
      if (!scene) return;
      if (sess.prevRaf) { const d = now - sess.prevRaf; if (d < 1000) { sess.acc += d; sess.n++; } }
      sess.prevRaf = now;
      if (sess.acc >= 1500 && sess.n >= 12) {
        const avg = sess.acc / sess.n; sess.acc = 0; sess.n = 0;
        sess.bad = avg > scene.Q.budget ? sess.bad + 1 : 0;
        if (sess.bad >= 2 && sess.degrades < 4) {
          sess.bad = 0; sess.degrades++;
          if (sess.degrades % 2 === 1) { sess.scaleMul = Math.max(0.5, sess.scaleMul * 0.85); sizeCanvas(true); }
          else { sess.steps = Math.max(2, Math.round(sess.steps * 0.6)); }
        }
      }
    };

    const draw = () => {
      if (!scene) return;
      const { gl, U } = scene, g = sess.gold;
      gl.uniform1f(U.uT, sess.T); gl.uniform1f(U.uTA, sess.TA); gl.uniform2f(U.uLan, sess.lan[0], sess.lan[1]);
      gl.uniform1f(U.uLamp, S.lamp * (sess.tIn > 0.4 ? 1 : sess.tIn / 0.4)); gl.uniform1f(U.uAur, S.aur); gl.uniform1f(U.uWave, S.wave); gl.uniform1f(U.uStar, S.star);
      gl.uniform1f(U.uIn, Math.min(1, sess.tIn / 2.4)); gl.uniform1f(U.uSteps, sess.steps); gl.uniform3f(U.uGold, g[0], g[1], g[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const frame = (now) => {
      sess.raf = requestAnimationFrame(frame);
      if (document.hidden) return;
      governor(now);
      const minDt = 1000 / (scene ? scene.Q.fps : 30);
      if (now - sess.last < minDt - 1.5) return;
      const dt = Math.min((now - (sess.last || now)) / 1000, 0.1); sess.last = now;
      tick(now, dt);
      sess.tIn += dt;
      const ts = reduced ? 0.25 : 1;
      sess.T += dt * ts; sess.TA += dt * (0.7 + 0.9 * S.aur) * ts;
      draw();
      dbg.fps = dt > 0 ? Math.round(1 / dt) : 0; dbg.steps = sess.steps;
    };
    const onVis = () => { if (!document.hidden) { sess.last = 0; sess.prevRaf = 0; } };
    on(document, 'visibilitychange', onVis);

    sizeCanvas(true);
    dbg.quality = scene ? scene.tier : 'DOM-only'; dbg.loop = true;
    requestAnimationFrame(() => { ov.classList.add('rs-on'); placeLantern(); });
    sess.raf = requestAnimationFrame(frame);
    try { const el = document.documentElement; if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).then(() => { sess.enteredFs = true; }).catch(() => {}); } catch { /* optional */ }
    wake();
    setTimeout(() => btnPlay.focus({ preventScroll: true }), 80);
  };

  const close = () => {
    const sess = S0; if (!sess) return;
    S0 = null;
    cancelAnimationFrame(sess.raf); dbg.loop = false;
    clearTimeout(sess.idleT);
    sess.cleanup.forEach((f) => f());
    sess.mo && sess.mo.disconnect();
    // هدم كامل لمشهد WebGL: نقفل السياق وننضّف المورد
    if (sess.scene) { try { const x = sess.scene.gl.getExtension('WEBGL_lose_context'); x && x.loseContext(); } catch { /* ignore */ } sess.scene.canvas.remove(); }
    if (sess.enteredFs && document.fullscreenElement) { document.exitFullscreen?.().catch(() => {}); }
    sess.ov.classList.add('rs-leaving');
    setTimeout(() => sess.ov.remove(), 460);
    body.classList.remove('recital-space-on');
    if (window.RAFIQ_PERF && window.RAFIQ_PERF.suspend) window.RAFIQ_PERF.suspend('recital', false);   // الخلفية العادية ترجع
    Object.assign(S, { lamp: 0.10, aur: 0, wave: 0, star: 0 });
    $('#openRecitalSpace')?.focus({ preventScroll: true });
  };

  window.RAFIQ_HQ = { open, close, get isOpen() { return !!S0; } };
  window.__rafiqImmersive = { get open() { return !!S0; }, get lamp() { return S.lamp; }, get aur() { return S.aur; }, get wave() { return S.wave; }, get star() { return S.star; }, get noticeShown() { return dbg.notice; }, get quality() { return dbg.quality; }, get renderScale() { return dbg.renderScale; }, get steps() { return dbg.steps; }, get loopRunning() { return dbg.loop; }, openScene: open, closeScene: close };
})();
