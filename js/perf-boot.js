/* كان سكربت جوه index.html — اتنقل لملف عشان CSP يمنع أي سكربت مزروع (29/11). نفس الكود بالحرف. */
(() => {
  const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];

  const detectAutoLevel=()=>{
    const cores=navigator.hardwareConcurrency||2;
    const memory=navigator.deviceMemory||2;
    const saveData=!!(navigator.connection&&navigator.connection.saveData);
    if(saveData || cores<=2 || memory<=2) return 'lite';
    if(cores>=8 && memory>=8) return 'high';
    return 'balanced';
  };
  const applyPerf=(requested)=>{
    const level=requested||'auto';
    const effective=level==='auto'?detectAutoLevel():level;
    document.body.classList.remove('performance-lite','performance-balanced','performance-high','performance-auto');
    document.body.classList.add('performance-'+effective);
    document.body.dataset.perfTier=effective;
    localStorage.setItem('rafiq-performance',level);
    document.querySelectorAll('[data-performance]').forEach(b=>b.classList.toggle('active',b.dataset.performance===level));
  };
  document.querySelectorAll('[data-performance]').forEach(b=>b.addEventListener('click',()=>applyPerf(b.dataset.performance)));
  applyPerf(localStorage.getItem('rafiq-performance')||'auto');

})();
