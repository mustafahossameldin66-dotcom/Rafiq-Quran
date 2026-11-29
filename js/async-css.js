/* بديل onload="this.media='all'" (CSP من غير unsafe-inline): خطوط جوجل بتتحمّل من غير ما توقف العرض */
(function(){document.querySelectorAll('link[data-async-css]').forEach(function(l){var on=function(){l.media='all'};if(l.sheet)on();else{l.addEventListener('load',on);l.addEventListener('error',on)}})})();
