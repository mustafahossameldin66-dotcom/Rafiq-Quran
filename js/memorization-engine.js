/* Rafiq Quran — Memorization Core v7
 * Unified offline memorization, 7-session stabilization, queue-based review ("وقفت عند"),
 * weak list (قايمة الضعيف), and Day Level (🟢🟡🔴) engine.
 * Review modes: queue (default) | spaced | weekly.
 */
(() => {
  'use strict';
  /* الحفظ في التطبيق برواية حفص بس. القارئ القياسي للحفظ = الحصري (مرتّل) «زي المحلول القياسي».
     لو المستخدم اختار قارئ حفص قبل كده بيفضل زي ما هو؛ أي قارئ رواية تانية (ورش…) مش بيتستخدم في الحفظ. */
  const HIFZ_DEFAULT_FOLDER = 'Husary_128kbps';
  const HIFZ_NOTE = 'الحفظ في التطبيق برواية حفص بس — ورش موجود للتعرّف على الفروق، مش للحفظ.';
  const isNonHafsReciter = r => !!r && /ورش|قالون|warsh|qalo|الدوري|السوسي|شعبة|البزي|قنبل|هشام|ذكوان|رواية خلف|الكسائي|حمزة/i.test(`${r.readName || ''} ${r.quality || ''} ${r.folder || ''}`);
  function hifzReciter() {
    const list = window.RAFIQ_RECITERS || [];
    const pref = window.RAFIQ_API?.state?.prefs?.reciter || window.RAFIQ_API?.state?.audio?.reciter;
    const chosen = pref && list.find(x => x.folder === pref);
    if (chosen && !isNonHafsReciter(chosen)) return chosen;
    return list.find(x => x.folder === HIFZ_DEFAULT_FOLDER) || list.find(x => !isNonHafsReciter(x)) || { name: 'محمود خليل الحصري', folder: HIFZ_DEFAULT_FOLDER, source: 'everyayah', mode: 'verse' };
  }

  const STORAGE_KEY = 'rafiq-memorization-core-v5';
  const normPlanAmount = (unit, val) => {
    const n = Number(val);
    if (unit === 'page' && Number.isFinite(n) && n > 0 && n < 1) return 0.5;
    return Math.max(1, Math.round(Number.isFinite(n) && n > 0 ? n : 1));
  };
  const PLAN_UNITS = ['ayahs', 'surah', 'page', 'juz'];
  const REVIEW_MODES = ['queue', 'spaced', 'weekly'];
  const DAY_LEVELS = ['green', 'yellow', 'red'];
  const unitNoun = u => u === 'ayahs' ? 'آية' : u === 'surah' ? 'سورة' : u === 'page' ? 'صفحة' : 'جزء';
  const unitMax = u => u === 'page' ? 604 : u === 'juz' ? 30 : 114;
  const LEGACY_KEYS = ['rafiq-memorization-core-v4', 'rafiq-memorization-core-v3', 'rafiq-memorization-core-v2', 'rafiq-memorization-core-v1', 'rafiq-state-v85'];
  const $ = s => document.querySelector(s);
  const esc = v => { const d = document.createElement('div'); d.textContent = String(v ?? ''); return d.innerHTML; };
  const toast = m => window.rafiqToast?.(m);
  const FMT_NOUNS = {
    day: { one: 'يوم', two: 'يومان', few: 'أيام', many: 'يوم' },
    section: { one: 'مقطع', two: 'مقطعان', few: 'مقاطع', many: 'مقطع' },
    time: { one: 'مرة', two: 'مرتان', few: 'مرات', many: 'مرة' },
    mistake: { one: 'خطأ', two: 'خطآن', few: 'أخطاء', many: 'خطأ' },
    word: { one: 'كلمة', two: 'كلمتان', few: 'كلمات', many: 'كلمة' },
    page: { one: 'صفحة', two: 'صفحتان', few: 'صفحات', many: 'صفحة' },
    ayah: { one: 'آية', two: 'آيتان', few: 'آيات', many: 'آية' }
  };
  const fmtCount = (n, unitKey) => {
    const raw = Number(n) || 0;
    if (window.RAFIQ_AR?.count && window.RAFIQ_AR?.UNITS?.[unitKey]) return window.RAFIQ_AR.count(raw, unitKey);
    const num = Math.abs(Math.trunc(raw)), m = num % 100;
    const u = FMT_NOUNS[unitKey] || { one: unitKey, two: unitKey, few: unitKey, many: unitKey };
    const noun = !Number.isInteger(raw) ? u.many : num === 0 ? u.many : num === 1 ? u.one : num === 2 ? u.two : (m >= 3 && m <= 10) ? u.few : u.many;
    return `${raw} ${noun}`;
  };

  const DEFAULT = {
    version: 7,
    plan: {
      unit: 'ayahs',
      amount: 5,
      startSurah: 1,
      startAyah: 1,
      startIndex: 1,
      cursor: null,
      reviewMode: 'queue',
      stabilizationDays: 7,
      reviewCycleDays: 7,
      yellowNewPages: 1,
      goals: [],
      activeGoalIndex: 0,
      goalCursor: null,
      goalRange: null,
      enabled: false,
      mode: 'rate',
      autoEnabled: true,
      weeklyReview: { enabled: true, days: 7, distribution: 'smart' },
      reviewAnchor: null
    },
    reviewQueue: {
      segments: [],
      pointerIdx: 0,
      weakList: [],
      postponedKey: null,
      completedKeys: {},
      weakReviewedKeys: {},
      lastAction: null
    },
    dayLevel: null,
    dayLevelHistory: [],
    dailyTasks: {},
    dailyReviews: {},
    items: [],
    priorRanges: [],
    history: [],
    sessions: [],
    activeSession: null,
    lexicon: { entries: {} },
    confusions: [],
    redWords: [],
    mutashabihatQuiz: { stats: {} },
    surahOrderQuiz: { stats: {} },
    listeningQueue: { enabled: true, defaultTargetDays: 7, items: [] },
    unitCache: {}
  };

  let quran = [];
  let data = load();
  let ready = false;
  let sessionModal = null;
  let pickerModal = null;
  let repeatModal = null;
  let meaningsModal = null;
  let quizModal = null;
  let lexiconModal = null;
  let confusionsModal = null;
  let mutashabihatModal = null;
  let surahOrderModal = null;
  let listenQueueModal = null;
  let echoModal = null;

  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function load() {
    try {
      const current = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (current) return merge(current);
      for (const key of LEGACY_KEYS) {
        const raw = JSON.parse(localStorage.getItem(key) || 'null');
        if (raw && typeof raw === 'object') return migrateLegacy(raw);
      }
    } catch {}
    return clone(DEFAULT);
  }

  function normReviewMode(rawMode, rawVersion) {
    if (REVIEW_MODES.includes(rawMode)) {
      // Upgrade pre-v7 default ('weekly') to 'queue' while keeping explicit 'spaced'.
      if (Number(rawVersion || 0) < 7 && rawMode !== 'spaced') return 'queue';
      return rawMode;
    }
    return 'queue';
  }

  function merge(raw) {
    const d = clone(DEFAULT);
    const legacyGoal = raw.plan?.goalRange ? { start: raw.plan.goalRange.start, end: raw.plan.goalRange.end } : null;
    const rawGoals = Array.isArray(raw.plan?.goals) ? raw.plan.goals : (legacyGoal ? [legacyGoal] : []);
    const dUnit = PLAN_UNITS.includes(raw.plan?.unit) ? raw.plan.unit : 'ayahs';
    const rawHasStartIdx = raw.plan?.startIndex != null && Number(raw.plan.startIndex) > 0;
    const dStartSurah = Math.max(1, Number(raw.plan?.startSurah || 1));
    const dStartAyah = Math.max(1, Number(raw.plan?.startAyah || 1));
    let dStartIndex = rawHasStartIdx ? Number(raw.plan.startIndex) : 0;
    if (!dStartIndex && dUnit !== 'ayahs') {
      if (dUnit === 'surah') dStartIndex = dStartSurah;
      else if (dUnit === 'page' && window.RAFIQ_QURAN_INDEX?.pageForAyah) dStartIndex = window.RAFIQ_QURAN_INDEX.pageForAyah(dStartSurah, dStartAyah) || 1;
      else if (dUnit === 'juz' && window.RAFIQ_QURAN_INDEX?.juzForAyah) dStartIndex = window.RAFIQ_QURAN_INDEX.juzForAyah(dStartSurah, dStartAyah) || 1;
    }
    d.plan = {
      ...d.plan,
      ...(raw.plan || {}),
      unit: dUnit,
      amount: normPlanAmount(dUnit, raw.plan?.amount || 5),
      startSurah: dStartSurah,
      startAyah: dStartAyah,
      startIndex: dStartIndex || (dUnit === 'ayahs' ? 1 : 0),
      _resolveStartFromPoint: !rawHasStartIdx && dUnit !== 'ayahs' && !dStartIndex,
      reviewMode: normReviewMode(raw.plan?.reviewMode, raw.version),
      stabilizationDays: Math.max(1, Math.min(30, Number(raw.plan?.stabilizationDays || 7))),
      reviewCycleDays: Math.max(1, Math.min(60, Number(raw.plan?.reviewCycleDays || 7))),
      yellowNewPages: Math.max(1, Math.min(5, Number(raw.plan?.yellowNewPages || 1))),
      weeklyReview: {
        enabled: raw.plan?.weeklyReview?.enabled !== false,
        days: 7,
        distribution: ['smart', 'ayahs', 'pages', 'surahs'].includes(raw.plan?.weeklyReview?.distribution) ? raw.plan.weeklyReview.distribution : 'smart'
      },
      reviewAnchor: (raw.plan?.reviewAnchor && Number.isFinite(raw.plan.reviewAnchor.s) && Number.isFinite(raw.plan.reviewAnchor.a)) ? { s: raw.plan.reviewAnchor.s, a: raw.plan.reviewAnchor.a } : null,
      goals: rawGoals.filter(g => g?.start && g?.end).map(g => ({ start: clone(g.start), end: clone(g.end) })),
      activeGoalIndex: Math.max(0, Number(raw.plan?.activeGoalIndex || 0)),
      goalCursor: raw.plan?.goalCursor ? clone(raw.plan.goalCursor) : null,
      goalRange: null,
      enabled: raw.plan?.enabled !== false,
      mode: raw.plan?.mode || 'rate',
      autoEnabled: raw.plan?.autoEnabled !== false
    };
    if (!raw.plan?.enabled && (raw.plan?.goalRange || raw.plan?.goals?.length || raw.plan?.amount || raw.plan?.startSurah)) d.plan.enabled = true;
    d.dailyTasks = raw.dailyTasks && typeof raw.dailyTasks === 'object' ? raw.dailyTasks : {};
    d.dailyReviews = raw.dailyReviews && typeof raw.dailyReviews === 'object' ? raw.dailyReviews : {};
    d.items = Array.isArray(raw.items) ? raw.items : [];
    d.priorRanges = Array.isArray(raw.priorRanges) ? raw.priorRanges : [];
    d.history = Array.isArray(raw.history) ? raw.history : [];
    d.sessions = Array.isArray(raw.sessions) ? raw.sessions : [];
    d.activeSession = raw.activeSession && typeof raw.activeSession === 'object' ? raw.activeSession : null;
    d.lexicon = {
      entries: raw.lexicon?.entries && typeof raw.lexicon.entries === 'object' && !Array.isArray(raw.lexicon.entries) ? raw.lexicon.entries : {}
    };
    d.confusions = Array.isArray(raw.confusions) ? raw.confusions.filter(c => c && c.s && c.a) : [];
    d.redWords = Array.isArray(raw.redWords) ? raw.redWords.filter(r => r && r.s && r.a && r.wordIdx) : [];
    d.mutashabihatQuiz = {
      stats: raw.mutashabihatQuiz?.stats && typeof raw.mutashabihatQuiz.stats === 'object' ? raw.mutashabihatQuiz.stats : {}
    };
    d.surahOrderQuiz = {
      stats: raw.surahOrderQuiz?.stats && typeof raw.surahOrderQuiz.stats === 'object' ? raw.surahOrderQuiz.stats : {}
    };
    const lq = raw.listeningQueue && typeof raw.listeningQueue === 'object' ? raw.listeningQueue : {};
    d.listeningQueue = {
      enabled: lq.enabled !== false,
      defaultTargetDays: lq.defaultTargetDays === null ? null : Math.max(1, Math.min(60, Number(lq.defaultTargetDays || 7))),
      items: Array.isArray(lq.items) ? lq.items.filter(x => x && x.s).map(x => ({
        id: String(x.id || makeId('lq')),
        s: Math.max(1, Math.min(114, Number(x.s))),
        partIndex: x.partIndex ? Number(x.partIndex) : null,
        partTotal: x.partTotal ? Number(x.partTotal) : null,
        startAyah: Math.max(1, Number(x.startAyah || 1)),
        endAyah: Math.max(1, Number(x.endAyah || 1)),
        reciterFolder: String(x.reciterFolder || ''),
        targetDays: x.targetDays === null ? null : Math.max(1, Math.min(60, Number(x.targetDays || 7))),
        listenedDays: Array.isArray(x.listenedDays) ? [...new Set(x.listenedDays.filter(Boolean))] : [],
        repeatSessions: Math.max(0, Number(x.repeatSessions || 0)),
        movedToHifz: Boolean(x.movedToHifz),
        addedKey: String(x.addedKey || today())
      })) : []
    };
    d.unitCache = raw.unitCache && typeof raw.unitCache === 'object' ? raw.unitCache : {};

    const rq = raw.reviewQueue && typeof raw.reviewQueue === 'object' ? raw.reviewQueue : null;
    if (rq) {
      d.reviewQueue = {
        segments: Array.isArray(rq.segments) ? rq.segments.filter(s => s?.start && s?.end).map(s => ({ ...s, id: String(s.id || makeId('qseg')), ranges: Array.isArray(s.ranges) ? s.ranges.map(clone) : undefined })) : [],
        pointerIdx: Math.max(0, Number(rq.pointerIdx || 0)),
        weakList: Array.isArray(rq.weakList) ? rq.weakList.filter(w => w && (w.segmentId || w.start)) : [],
        postponedKey: rq.postponedKey || null,
        completedKeys: rq.completedKeys && typeof rq.completedKeys === 'object' ? rq.completedKeys : {},
        weakReviewedKeys: rq.weakReviewedKeys && typeof rq.weakReviewedKeys === 'object' ? rq.weakReviewedKeys : {},
        lastAction: rq.lastAction && typeof rq.lastAction === 'object' ? rq.lastAction : null
      };
      if (d.reviewQueue.segments.length) {
        d.reviewQueue.pointerIdx = Math.min(d.reviewQueue.pointerIdx, d.reviewQueue.segments.length - 1);
      } else {
        d.reviewQueue.pointerIdx = 0;
      }
    } else {
      // Auto-migrate v<=6 reviewable ranges into ordered reviewQueue.segments without losing anything.
      d.reviewQueue.segments = buildInitialQueueSegments(d.priorRanges, d.items);
      d.reviewQueue.pointerIdx = 0;
    }

    if (raw.dayLevel && DAY_LEVELS.includes(raw.dayLevel.level) && raw.dayLevel.date) {
      d.dayLevel = { date: String(raw.dayLevel.date), level: raw.dayLevel.level, ts: Number(raw.dayLevel.ts || Date.now()) };
    }
    d.dayLevelHistory = Array.isArray(raw.dayLevelHistory)
      ? raw.dayLevelHistory.filter(x => x && x.date && DAY_LEVELS.includes(x.level)).slice(-90)
      : [];

    return d;
  }

  function buildInitialQueueSegments(priorRanges, items) {
    const revItems = [
      ...(Array.isArray(priorRanges) ? priorRanges : []),
      ...(Array.isArray(items) ? items.filter(i => i?.phase === 'review') : [])
    ].filter(i => i?.start && i?.end);
    revItems.sort((a, b) => (a.start.s - b.start.s) || (a.start.a - b.start.a));
    return revItems.map(i => ({
      id: makeId('qseg'),
      start: clone(i.start),
      end: clone(i.end),
      label: i.label || safeRangeLabel(i),
      sourceId: i.id || null
    }));
  }

  function safeRangeLabel(r) {
    if (quran.length === 114) return rangeLabel(r);
    return `${r.start.s}:${r.start.a} → ${r.end.s}:${r.end.a}`;
  }

  function migrateLegacy(raw) {
    const d = clone(DEFAULT);
    if (raw.settings) {
      d.plan.amount = Math.max(1, Number(raw.settings.newPerDay || 1));
      d.plan.startSurah = Math.max(1, Number(raw.settings.startSurah || 1));
      d.plan.startAyah = Math.max(1, Number(raw.settings.startAyah || 1));
      d.plan.startIndex = 0;
      d.plan._resolveStartFromPoint = true;
      d.plan.reviewMode = normReviewMode(raw.settings.reviewMode, 5);
      d.plan.stabilizationDays = Math.max(1, Math.min(30, Number(raw.settings.stabilizationDays || 7)));
    }
    d.items = Array.isArray(raw.items) ? clone(raw.items) : [];
    d.priorRanges = Array.isArray(raw.priorRanges) ? clone(raw.priorRanges) : [];
    d.plan.enabled = true;
    d.reviewQueue.segments = buildInitialQueueSegments(d.priorRanges, d.items);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(d)); } catch {}
    return d;
  }

  let saveWarned = false;
  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
    catch {
      if (!saveWarned) {
        saveWarned = true;
        toast('تعذر حفظ تقدّم الحفظ على هذا الجهاز — قد يكون التخزين ممتلئًا. صدّر نسخة احتياطية الآن.');
      }
    }
    document.dispatchEvent(new CustomEvent('rafiq-memorization-change'));
  }

  async function loadQuran() {
    if (quran.length === 114) return quran;
    if (Array.isArray(window.RAFIQ_QURAN) && window.RAFIQ_QURAN.length === 114) return quran = window.RAFIQ_QURAN;
    if (typeof window.RAFIQ_FETCH_QURAN === 'function') {
      try { const d = await window.RAFIQ_FETCH_QURAN(); if (Array.isArray(d) && d.length === 114) return quran = d; } catch {}
    }
    try { const r = await fetch('./quran-uthmani.json', { cache: 'force-cache' }); if (r.ok) quran = await r.json(); } catch {}
    return quran;
  }

  function ritualKey() {
    try { if (typeof window.RAFIQ_GET_RITUAL_KEY === 'function') return window.RAFIQ_GET_RITUAL_KEY(); } catch {}
    const d = new Date();
    return `rafiq-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function keyDate(k) { const m = /^rafiq-(\d{4})-(\d{2})-(\d{2})$/.exec(String(k || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(); }
  function addDays(k, n) { const d = keyDate(k); d.setDate(d.getDate() + Number(n || 0)); return `rafiq-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
  function diffDays(a, b) { return Math.round((keyDate(b) - keyDate(a)) / 86400000); }
  function today() { return ritualKey(); }
  function fmtDate(k, opts) { return new Intl.DateTimeFormat('ar-EG', { numberingSystem: 'latn', ...opts }).format(keyDate(k)); }
  function humanDate(k) { return fmtDate(k, { day: 'numeric', month: 'long' }); }
  function shortDate(k) { return fmtDate(k, { weekday: 'short', day: 'numeric', month: 'short' }); }
  function weekdayName(k) { return fmtDate(k, { weekday: 'short' }); }

  function surah(s) { return quran[Number(s) - 1] || null; }
  function count(s) { return Number(surah(s)?.count || surah(s)?.verses?.length || 0); }
  function point(s, a) { const c = count(s) || 1; return { s: Math.max(1, Math.min(114, +s || 1)), a: Math.max(1, Math.min(c, +a || 1)) }; }
  function cmp(a, b) { return a.s === b.s ? a.a - b.a : a.s - b.s; }
  function nextPoint(p) { const c = count(p.s); return p.a < c ? { s: p.s, a: p.a + 1 } : p.s < 114 ? { s: p.s + 1, a: 1 } : null; }
  function points(start, end, limit = 12000) {
    let a = point(start.s, start.a), b = point(end.s, end.a);
    if (cmp(a, b) > 0) [a, b] = [b, a];
    const out = []; let p = a;
    while (p && cmp(p, b) <= 0 && out.length < limit) { out.push({ ...p }); if (cmp(p, b) === 0) break; p = nextPoint(p); }
    return out;
  }
  function orderedPair(r) { const a = point(r.start.s, r.start.a), b = point(r.end.s, r.end.a); return cmp(a, b) > 0 ? [b, a] : [a, b]; }
  function rangeCount(r) { return points(r.start, r.end, 20000).length; }
  function rangeLabel(r) {
    if (!r?.start || !r?.end) return 'مقطع غير محدد';
    const a = point(r.start.s, r.start.a), b = point(r.end.s, r.end.a), sa = surah(a.s), sb = surah(b.s);
    if (!sa || !sb) return r.label || `${a.s}:${a.a} → ${b.s}:${b.a}`;
    if (a.s === b.s && a.a === 1 && b.a === count(a.s)) return `${sa.name} · سورة كاملة`;
    return a.s === b.s ? `${sa.name} · الآيات ${a.a}–${b.a}` : `${sa.name} ${a.a} → ${sb.name} ${b.a}`;
  }
  function nextAfterRange(r) { return nextPoint(point(r.end.s, r.end.a)); }
  function makeId(p = 'm') { return `${p}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }
  function overlap(a, b) {
    const norm = r => { let s = point(r.start.s, r.start.a), e = point(r.end.s, r.end.a); if (cmp(s, e) > 0) [s, e] = [e, s]; return [s, e]; };
    const [as, ae] = norm(a), [bs, be] = norm(b);
    return cmp(as, be) <= 0 && cmp(bs, ae) <= 0;
  }

  async function resolveUnit(unit, index, amount) {
    unit = String(unit); amount = Math.max(1, Number(amount) || 1); index = Math.max(1, Number(index) || 1);
    if (unit === 'ayahs') return null;
    if (unit === 'surah') {
      const end = Math.min(114, index + amount - 1);
      return { start: { s: index, a: 1 }, end: { s: end, a: count(end) }, label: amount === 1 ? `${surah(index)?.name || 'السورة'} كاملة` : `السور ${index}–${end}` };
    }
    const resolved = await window.RAFIQ_QURAN_INDEX?.resolve?.(unit, index, amount);
    if (!resolved) return null;
    return { start: resolved.start, end: resolved.end, label: unitLabel(unit, index, amount) };
  }
  function unitLabel(unit, index, amount) {
    const names = { surah: amount === 1 ? 'سورة' : 'سور', page: amount === 1 ? 'صفحة' : 'صفحات', juz: amount === 1 ? 'جزء' : 'أجزاء' };
    return `${names[unit] || unit} ${index}${amount > 1 ? `–${index + amount - 1}` : ''}`;
  }
  async function pointToUnitIndex(unit, p) {
    if (unit === 'surah') return p.s;
    if (unit === 'page' && window.RAFIQ_QURAN_INDEX?.pageForAyah) return window.RAFIQ_QURAN_INDEX.pageForAyah(p.s, p.a);
    if (unit === 'juz' && window.RAFIQ_QURAN_INDEX?.juzForAyah) return window.RAFIQ_QURAN_INDEX.juzForAyah(p.s, p.a);
    const cached = await window.RAFIQ_QURAN_INDEX?.ensure?.();
    const bucket = cached?.[unit];
    if (Array.isArray(bucket)) {
      const hit = bucket.find(x => x.start && x.end && cmp(x.start, p) <= 0 && cmp(p, x.end) <= 0);
      if (hit) return Number(hit.index);
    }
    return null;
  }

  async function resolvePlanRange() {
    const p = data.plan;
    if (!p.enabled || p.autoEnabled === false) return null;
    const goal = normalizeGoalCursor();
    let st = null, limit = null;
    if (goal) { st = goal.cursor; limit = goal.range.end; }
    else st = p.unit === 'ayahs' ? point(p.cursor?.s || p.startSurah, p.cursor?.a || p.startAyah) : null;

    if (p.unit === 'ayahs') {
      let all = [], cur = st;
      while (cur && all.length < p.amount) {
        if (limit && cmp(cur, limit) > 0) break;
        all.push(cur);
        cur = nextPoint(cur);
      }
      return all.length ? { start: all[0], end: all[all.length - 1] } : null;
    }

    let startIndex = Number(p.startIndex || 0);
    if (!startIndex || p._resolveStartFromPoint) {
      const pt = point(p.startSurah || 1, p.startAyah || 1);
      const mapped = p.unit === 'surah' ? pt.s : await pointToUnitIndex(p.unit, pt);
      startIndex = mapped || 1;
      if (mapped && p._resolveStartFromPoint) { p.startIndex = mapped; delete p._resolveStartFromPoint; }
    }
    if (goal) {
      const mapped = await pointToUnitIndex(p.unit, st);
      if (mapped) startIndex = mapped;
    } else if (p.unit === 'page' && p.cursor && Number.isFinite(p.cursor.s) && Number.isFinite(p.cursor.a)) {
      const mapped = await pointToUnitIndex('page', point(p.cursor.s, p.cursor.a));
      if (mapped) startIndex = mapped;
    }

    const maxIndex = unitMax(p.unit);
    if (p.unit === 'page' && Number(p.amount) === 0.5) {
      const idxApi = window.RAFIQ_QURAN_INDEX;
      const explicitStart = (!goal && !p.cursor && p.startSurah && p.startAyah) ? point(p.startSurah, p.startAyah) : null;
      const curStart = st || (p.cursor?.s ? point(p.cursor.s, p.cursor.a) : explicitStart);
      const pg = curStart && idxApi?.pageForAyah ? idxApi.pageForAyah(curStart.s, curStart.a) : Math.max(1, Math.min(604, startIndex));
      const pgMeta = idxApi?.pageMeta?.(pg);
      if (pgMeta?.start && pgMeta?.end) {
        const pagePts = points(pgMeta.start, pgMeta.end, 500);
        if (pagePts.length) {
          const atPageStart = !curStart || cmp(curStart, pgMeta.start) <= 0;
          let sPt, ePt;
          if (atPageStart) {
            const halfN = Math.max(1, Math.ceil(pagePts.length / 2));
            sPt = pagePts[0];
            ePt = pagePts[halfN - 1];
          } else {
            sPt = point(curStart.s, curStart.a);
            ePt = pagePts[pagePts.length - 1];
          }
          if (limit && cmp(sPt, limit) > 0) return null;
          if (limit && cmp(ePt, limit) > 0) ePt = clone(limit);
          return { start: clone(sPt), end: clone(ePt), unit: 'page', index: pg, amount: 0.5, label: rangeLabel({ start: sPt, end: ePt }) };
        }
      }
    }
    let amount = Math.min(Math.max(1, Number(p.amount || 1)), Math.max(0, maxIndex - startIndex + 1));
    if (!amount) return null;
    let r = await resolveUnit(p.unit, startIndex, amount);
    if (!r) return null;

    // For page-per-day plans, always preserve full Madani page start and end boundaries
    // (never collapse a mid-page start like Tawbah 11 into a 1-ayah fragment).
    if (p.unit === 'page') {
      if (limit && cmp(r.start, limit) > 0) return null;
      if (limit && cmp(r.end, limit) > 0 && cmp(r.start, limit) < 0) {
        let cur = r.start, last = null, n = 0;
        while (cur && cmp(cur, limit) <= 0 && n < 20000) { last = cur; n++; cur = nextPoint(cur); }
        return last ? { start: r.start, end: last, label: rangeLabel({ start: r.start, end: last }) } : null;
      }
      return r;
    }

    if (goal && cmp(r.start, st) < 0) { const end = r.end; r = { ...r, start: st, label: rangeLabel({ start: st, end }) }; }
    if (limit && cmp(r.start, limit) > 0) return null;
    if (limit && cmp(r.end, limit) > 0) {
      let cur = r.start, last = null, n = 0;
      while (cur && cmp(cur, limit) <= 0 && n < 20000) { last = cur; n++; cur = nextPoint(cur); }
      return last ? { start: r.start, end: last } : null;
    }
    return r;
  }

  function advancePlanCursor(range) {
    const p = data.plan;
    if (!range) return;
    const goal = normalizeGoalCursor();
    if (goal) {
      p.goalCursor = nextAfterRange(range);
      normalizeGoalCursor();
      return;
    }
    if (p.unit === 'ayahs') {
      p.cursor = nextAfterRange(range);
      p.startSurah = p.cursor?.s || 1;
      p.startAyah = p.cursor?.a || 1;
    } else {
      const nextPt = nextAfterRange(range);
      if (p.unit === 'page' && nextPt && window.RAFIQ_QURAN_INDEX?.pageForAyah) {
        p.startIndex = window.RAFIQ_QURAN_INDEX.pageForAyah(nextPt.s, nextPt.a);
        p.cursor = nextPt;
      } else {
        p.startIndex = Math.max(1, Number(p.startIndex || 1) + Math.max(1, Number(p.amount || 1)));
      }
    }
  }

  function clampRangeToPages(range, maxPages = 1) {
    if (!range?.start || !range?.end) return range;
    const idxApi = window.RAFIQ_QURAN_INDEX;
    if (!idxApi?.pageForAyah || !idxApi?.pageMeta) return range;
    const startPg = idxApi.pageForAyah(range.start.s, range.start.a);
    const targetEndPg = Math.min(604, startPg + Math.max(1, maxPages) - 1);
    const meta = idxApi.pageMeta(targetEndPg);
    if (!meta?.end) return range;
    if (cmp(range.end, meta.end) > 0) {
      const end = cmp(meta.end, range.start) >= 0 ? meta.end : range.start;
      return { ...range, end: clone(end), label: rangeLabel({ start: range.start, end }) };
    }
    return range;
  }

  function sliceMinimalReview(item) {
    if (!item?.start || !item?.end) return item;
    const idxApi = window.RAFIQ_QURAN_INDEX;
    const total = rangeCount(item);
    if (idxApi?.pageForAyah && idxApi?.pageMeta) {
      const sp = idxApi.pageForAyah(item.start.s, item.start.a);
      const ep = idxApi.pageForAyah(item.end.s, item.end.a);
      if (ep > sp) {
        const meta = idxApi.pageMeta(sp);
        if (meta?.end && cmp(meta.end, item.start) >= 0) {
          return { ...item, start: clone(item.start), end: clone(meta.end), fullRange: { start: clone(item.start), end: clone(item.end) }, minimalRed: true, label: rangeLabel({ start: item.start, end: meta.end }) };
        }
      }
    }
    if (total <= 1) return { ...item, minimalRed: true };
    const half = Math.max(1, Math.ceil(total / 2));
    const pts = points(item.start, item.end, half);
    const end = pts[pts.length - 1] || item.end;
    return { ...item, start: clone(item.start), end: clone(end), fullRange: { start: clone(item.start), end: clone(item.end) }, minimalRed: true, label: rangeLabel({ start: item.start, end }) };
  }

  function allItems() { return [...data.items, ...data.priorRanges]; }
  function dueItems(k = today()) {
    // Spaced mode does not accumulate missed-day overload: keep up to 5 due items ordered calmly, no debt penalties.
    const due = allItems()
      .filter(i => i.phase === 'review' && (!i.dueKey || diffDays(i.dueKey, k) >= 0) && (!i.snoozedUntil || i.snoozedUntil <= k))
      .sort((a, b) => String(a.dueKey || '').localeCompare(String(b.dueKey || '')));
    return data.plan.reviewMode === 'spaced' ? due.slice(0, 5) : due;
  }
  function stabilizationDue(k = today()) {
    return data.items.filter(i => i.phase === 'stabilizing' && !(i.stabilizationHistory || []).some(x => x.key === k) && (!i.snoozedUntil || i.snoozedUntil <= k));
  }
  function nextDue(item) { return item.dueKey || today(); }
  function formatNext(item) {
    if (item?.queueItem) return item.isWeakExtra ? 'مراجعة إضافية · قائمة الضعيف' : 'دورك الحالي في الطابور (وقفت عند)';
    const d = nextDue(item);
    const n = diffDays(today(), d);
    return n <= 0 ? 'مستحق اليوم' : n === 1 ? 'غدًا' : n === 2 ? 'بعد يومين' : `بعد ${fmtCount(n, 'day')} · ${humanDate(d)}`;
  }

  function activeWeak() {
    const rq = data.reviewQueue || { weakList: [], segments: [] };
    if (data.plan.reviewMode === 'queue' || (rq.weakList && rq.weakList.length)) {
      return rq.weakList.map(w => ({
        id: w.segmentId,
        segmentId: w.segmentId,
        sourceId: w.sourceId || null,
        start: w.start,
        end: w.end,
        label: w.label || rangeLabel(w),
        cleanCount: Number(w.cleanCount || 0),
        lastMistakes: Number(w.lastMistakes || 0),
        manual: !!w.manual,
        isQueueWeak: true
      }));
    }
    return allItems()
      .filter(i => (Number(i.lapses) || 0) > 0 || Number(i.difficulty || 5) >= 7 || ((i.history || []).filter(h => h.grade === 'hard' || h.grade === 'relearn').length >= 2))
      .sort((a, b) => ((Number(b.lapses) || 0) + ((b.history || []).filter(h => h.grade === 'hard' || h.grade === 'relearn').length || 0)) - ((Number(a.lapses) || 0) + ((a.history || []).filter(h => h.grade === 'hard' || h.grade === 'relearn').length || 0)))
      .slice(0, 8);
  }

  function recordSessionEvent(type, itemId, extra = {}) {
    const k = today();
    data.history.push({ key: k, type, itemId: itemId || null, ts: Date.now(), ...extra });
    data.sessions.push({ key: k, type, itemId: itemId || null, ts: Date.now() });
    if (data.history.length > 500) data.history = data.history.slice(-500);
    if (data.sessions.length > 300) data.sessions = data.sessions.slice(-300);
  }
  function lastActivityKey() { return String(data.history.at(-1)?.key || ''); }
  function goalList() { return Array.isArray(data.plan.goals) ? data.plan.goals : []; }
  function currentGoal() {
    const goals = goalList(); if (!goals.length) return null;
    const idx = Math.min(Math.max(0, Number(data.plan.activeGoalIndex || 0)), goals.length - 1);
    const g = goals[idx];
    const cursor = data.plan.goalCursor ? point(data.plan.goalCursor.s, data.plan.goalCursor.a) : point(g.start.s, g.start.a);
    return { index: idx, range: g, cursor };
  }
  function normalizeGoalCursor() {
    const goals = goalList(); if (!goals.length) return null;
    let idx = Math.min(Math.max(0, Number(data.plan.activeGoalIndex || 0)), goals.length - 1);
    let cursor = data.plan.goalCursor ? point(data.plan.goalCursor.s, data.plan.goalCursor.a) : point(goals[idx].start.s, goals[idx].start.a);
    while (idx < goals.length && cmp(cursor, goals[idx].end) > 0) {
      idx++;
      if (idx < goals.length) cursor = point(goals[idx].start.s, goals[idx].start.a);
    }
    data.plan.activeGoalIndex = idx;
    data.plan.goalCursor = cursor;
    return idx < goals.length ? { index: idx, range: goals[idx], cursor } : null;
  }
  function hasGoal() { return goalList().length > 0; }
  function goalLabel() {
    const g = currentGoal(); if (!g) return 'لا يوجد هدف محدد';
    return goalList().length > 1 ? `الهدف الحالي: ${rangeLabel(g.range)} · ${goalList().length} أهداف في خطتك` : rangeLabel(g.range);
  }
  function isPlanPaused() {
    const last = lastActivityKey();
    return !!last && diffDays(last, today()) >= 7;
  }

  // Day Level 🟢🟡🔴
  function getDayLevel(key = today()) {
    return data.dayLevel?.date === key && DAY_LEVELS.includes(data.dayLevel.level) ? data.dayLevel.level : null;
  }
  function setDayLevel(level, key = today()) {
    if (!DAY_LEVELS.includes(level)) return null;
    const ts = Date.now();
    data.dayLevel = { date: key, level, ts };
    data.dayLevelHistory = Array.isArray(data.dayLevelHistory) ? data.dayLevelHistory : [];
    const idx = data.dayLevelHistory.findIndex(x => x.date === key);
    if (idx >= 0) data.dayLevelHistory[idx] = { date: key, level, ts };
    else data.dayLevelHistory.push({ date: key, level, ts });
    data.dayLevelHistory.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (data.dayLevelHistory.length > 90) data.dayLevelHistory = data.dayLevelHistory.slice(-90);
    save();
    if (level === 'red') toast('كفاية كده النهارده، الاستمرار أهم من الكمية.');
    else if (level === 'yellow') toast('يوم متوسط: مراجعة + تثبيت + صفحة واحدة جديدة.');
    else toast('يوم عادي: الخطة الكاملة جاهزة لك.');
    render();
    renderHomeCore();
    return clone(data.dayLevel);
  }
  function getDayLevelHistory(days = 7, endKey = today()) {
    const map = new Map((data.dayLevelHistory || []).map(x => [x.date, x.level]));
    const out = [];
    for (let i = days - 1; i >= 0; i--) {
      const k = addDays(endKey, -i);
      out.push({ key: k, date: k, dayName: weekdayName(k), short: shortDate(k), level: map.get(k) || null });
    }
    return out;
  }

  // Queue Management ("وقفت عند") & Weak List (قايمة الضعيف)
  function ensureQueueSynced() {
    data.reviewQueue = data.reviewQueue || clone(DEFAULT.reviewQueue);
    const segs = data.reviewQueue.segments || (data.reviewQueue.segments = []);
    if (!segs.length) {
      const candidates = allItems().filter(i => i.phase === 'review');
      if (candidates.length) {
        data.reviewQueue.segments = buildInitialQueueSegments(data.priorRanges, data.items);
        data.reviewQueue.pointerIdx = 0;
      }
    } else if (quran.length === 114) {
      segs.forEach(s => { if (!s.label || /^\d+:\d+/.test(s.label)) s.label = rangeLabel(s); });
    }
  }

  function appendSegmentToQueueEnd(item) {
    if (!item?.start || !item?.end) return null;
    data.reviewQueue = data.reviewQueue || clone(DEFAULT.reviewQueue);
    const segs = data.reviewQueue.segments || (data.reviewQueue.segments = []);
    const exists = segs.some(s => (item.id && s.sourceId === item.id) || (cmp(s.start, item.start) === 0 && cmp(s.end, item.end) === 0));
    if (exists) return segs.find(s => (item.id && s.sourceId === item.id) || (cmp(s.start, item.start) === 0 && cmp(s.end, item.end) === 0));
    const seg = { id: makeId('qseg'), start: clone(item.start), end: clone(item.end), label: item.label || safeRangeLabel(item), sourceId: item.id || null };
    segs.push(seg);
    return seg;
  }

  function expandItemPoints(item, limit = 3000) {
    if (!item) return [];
    if (Array.isArray(item.ranges) && item.ranges.length) {
      const out = [];
      for (const r of item.ranges) {
        if (!r?.start || !r?.end) continue;
        for (const p of points(r.start, r.end, limit - out.length)) {
          out.push(p);
          if (out.length >= limit) return out;
        }
      }
      return out;
    }
    return (item.start && item.end) ? points(item.start, item.end, limit) : [];
  }

  function pageTotalAyahsCount(pg) {
    const meta = window.RAFIQ_QURAN_INDEX?.pageMeta?.(pg);
    if (!meta?.start || !meta?.end) return 15;
    return Math.max(1, points(meta.start, meta.end, 200).length);
  }

  function computeQueueSplitSegments(items, days = 7) {
    days = Math.max(1, Math.min(60, Number(days || 7)));
    const valid = (items || []).filter(i => i?.start && i?.end);
    if (!valid.length) return { segments: [], totalAyahs: 0, days };
    const pts = [];
    const seen = new Set();
    const idxApi = window.RAFIQ_QURAN_INDEX;
    for (const item of valid) {
      for (const p of expandItemPoints(item, 30000)) {
        const key = `${p.s}:${p.a}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const pg = idxApi?.pageForAyah?.(p.s, p.a) || 1;
        pts.push({ ...p, pg, sourceId: item.id || null });
      }
    }
    pts.sort((a, b) => cmp(a, b));
    const total = pts.length;
    if (!total) return { segments: [], totalAyahs: 0, days: 0 };

    // 1) Group points by Madani Mushaf page boundaries
    const pageGroups = [];
    for (const p of pts) {
      const last = pageGroups[pageGroups.length - 1];
      if (last && last.pg === p.pg) last.pts.push(p);
      else pageGroups.push({ pg: p.pg, pts: [p] });
    }

    // 2) Merge any fragment smaller than half a Madani page into adjacent group (preferring previous)
    let mergedCrumb = true;
    while (mergedCrumb && pageGroups.length > 1) {
      mergedCrumb = false;
      for (let i = 0; i < pageGroups.length; i++) {
        const halfMin = Math.max(1, Math.ceil(pageTotalAyahsCount(pageGroups[i].pg) / 2));
        if (pageGroups[i].pts.length < halfMin) {
          if (i > 0) {
            pageGroups[i - 1].pts.push(...pageGroups[i].pts);
            pageGroups.splice(i, 1);
          } else {
            pageGroups[1].pts = [...pageGroups[0].pts, ...pageGroups[1].pts];
            pageGroups.splice(0, 1);
          }
          mergedCrumb = true;
          break;
        }
      }
    }

    // 3) If fewer Madani page groups than days, allow clean half-page splits (still >= half page minimum)
    let atomicUnits = pageGroups.map(g => ({ pts: g.pts }));
    if (atomicUnits.length < days) {
      const splitUnits = [];
      for (const g of pageGroups) {
        const fullHalf = Math.max(1, Math.ceil(pageTotalAyahsCount(g.pg) / 2));
        const maxPieces = Math.floor(g.pts.length / fullHalf);
        if (maxPieces >= 2 && atomicUnits.length + (splitUnits.length - pageGroups.indexOf(g)) < days + 2) {
          const pieces = Math.min(maxPieces, Math.max(2, Math.ceil(days / pageGroups.length)));
          let off = 0;
          for (let k = 0; k < pieces && off < g.pts.length; k++) {
            const remP = pieces - k;
            const take = k === pieces - 1 ? (g.pts.length - off) : Math.max(fullHalf, Math.round((g.pts.length - off) / remP));
            splitUnits.push({ pts: g.pts.slice(off, off + take) });
            off += take;
          }
        } else {
          splitUnits.push({ pts: g.pts });
        }
      }
      if (splitUnits.length > atomicUnits.length) atomicUnits = splitUnits;
    }

    // 4) Partition atomicUnits into exact target days (balanced by ayah count on page/half-page boundaries)
    const actualDays = Math.min(days, atomicUnits.length);
    const buckets = [];
    let uIdx = 0;
    for (let d = 0; d < actualDays && uIdx < atomicUnits.length; d++) {
      const remDays = actualDays - d;
      if (remDays === 1) {
        buckets.push(atomicUnits.slice(uIdx).flatMap(u => u.pts));
        break;
      }
      const remAyahs = atomicUnits.slice(uIdx).reduce((n, u) => n + u.pts.length, 0);
      const target = remAyahs / remDays;
      const maxTake = atomicUnits.length - uIdx - (remDays - 1);
      let acc = 0, take = 0;
      while (take < maxTake) {
        const nextAcc = acc + atomicUnits[uIdx + take].pts.length;
        if (take > 0 && Math.abs(nextAcc - target) >= Math.abs(acc - target)) break;
        acc = nextAcc;
        take++;
      }
      buckets.push(atomicUnits.slice(uIdx, uIdx + take).flatMap(u => u.pts));
      uIdx += take;
    }

    const newSegs = buckets.map(chunk => {
      const subRanges = mergeContiguousPoints(chunk);
      const label = subRanges.map(r => safeRangeLabel(r)).join(' + ');
      return {
        id: makeId('qseg'),
        start: clone(subRanges[0].start),
        end: clone(subRanges.at(-1).end),
        ranges: subRanges.length > 1 ? subRanges.map(r => ({ start: clone(r.start), end: clone(r.end) })) : undefined,
        label,
        ayahs: chunk.length,
        sourceId: chunk[0]?.sourceId || null
      };
    });
    return { segments: newSegs, totalAyahs: total, days: newSegs.length };
  }

  function suggestReviewCycle(totalPages = 0, totalAyahs = 0) {
    const pages = Math.max(0, Number(totalPages || 0));
    const ayahs = Math.max(0, Number(totalAyahs || 0));
    if (ayahs <= 0) {
      return { days: 7, reason: 'افتراضي متوازن عند بدء تكوين محفوظك لاحقًا (7 أيام).' };
    }
    let days = 7;
    if (pages <= 3) days = Math.max(2, Math.round(pages) || 2);
    else if (pages <= 10) days = 5;
    else if (pages <= 30) days = 7;
    else if (pages <= 100) days = Math.max(7, Math.min(14, Math.round(pages / 4)));
    else if (pages <= 300) days = Math.max(14, Math.min(21, Math.round(pages / 10)));
    else days = Math.max(21, Math.min(30, Math.round(pages / 20)));
    const perDayPages = Math.max(1, Math.round((pages / days) * 10) / 10);
    return {
      days,
      reason: `مقترح لحجم محفوظك (~${fmtCount(pages, 'page')} · ${fmtCount(ayahs, 'ayah')}): دورة كل ${fmtCount(days, 'day')} (تقريبًا ${fmtCount(perDayPages, 'page')} في الجلسة).`
    };
  }

  function autoSplitQueue(days = 7, { silent = false } = {}) {
    days = Math.max(1, Math.min(60, Number(days || 7)));
    const items = [...(data.priorRanges || []), ...(data.items || []).filter(i => i.phase === 'review')].filter(i => i?.start && i?.end);
    if (!items.length) {
      if (!silent) toast('أضف محفوظًا سابقًا أو أتمّ تثبيت مقطع أولًا لتقسيم الطابور.');
      return [];
    }
    const { segments: newSegs } = computeQueueSplitSegments(items, days);
    data.plan.reviewCycleDays = days;
    data.reviewQueue = data.reviewQueue || clone(DEFAULT.reviewQueue);
    data.reviewQueue.segments = newSegs.map(({ id, start, end, ranges, label, sourceId }) => ({ id, start, end, ...(ranges ? { ranges } : {}), label, sourceId }));
    data.reviewQueue.pointerIdx = 0;
    data.reviewQueue.postponedKey = null;
    save(); render(); renderHomeCore();
    if (!silent) toast(`تم تقسيم المحفوظ إلى ${fmtCount(newSegs.length, 'section')} بالترتيب ✓`);
    return clone(data.reviewQueue.segments);
  }

  function splitQueueSegment(segId, splitPoint = null) {
    const segs = data.reviewQueue?.segments || [];
    const idx = segs.findIndex(s => s.id === segId);
    if (idx < 0) return false;
    const seg = segs[idx];
    const pts = points(seg.start, seg.end, 20000);
    if (pts.length < 2) { toast('المقطع مكون من آية واحدة ولا يمكن تقسيمه أكثر.'); return false; }
    let cut = Math.floor(pts.length / 2);
    if (splitPoint && Number.isFinite(splitPoint.s) && Number.isFinite(splitPoint.a)) {
      const found = pts.findIndex(p => cmp(p, splitPoint) >= 0);
      if (found > 0 && found < pts.length) cut = found;
    }
    cut = Math.max(1, Math.min(pts.length - 1, cut));
    const rA = { start: clone(pts[0]), end: clone(pts[cut - 1]) };
    const rB = { start: clone(pts[cut]), end: clone(pts[pts.length - 1]) };
    const sA = { id: makeId('qseg'), ...rA, label: rangeLabel(rA), sourceId: seg.sourceId || null };
    const sB = { id: makeId('qseg'), ...rB, label: rangeLabel(rB), sourceId: seg.sourceId || null };
    segs.splice(idx, 1, sA, sB);
    if (data.reviewQueue.pointerIdx > idx) data.reviewQueue.pointerIdx++;
    save(); render(); renderHomeCore();
    toast('تم تقسيم المقطع إلى مقطعين ✓');
    return true;
  }

  function moveQueueSegment(segId, dir) {
    const segs = data.reviewQueue?.segments || [];
    const idx = segs.findIndex(s => s.id === segId);
    const to = idx + (dir < 0 ? -1 : 1);
    if (idx < 0 || to < 0 || to >= segs.length) return false;
    [segs[idx], segs[to]] = [segs[to], segs[idx]];
    if (data.reviewQueue.pointerIdx === idx) data.reviewQueue.pointerIdx = to;
    else if (data.reviewQueue.pointerIdx === to) data.reviewQueue.pointerIdx = idx;
    save(); render(); renderHomeCore();
    return true;
  }

  function editQueueSegment(segId, range) {
    const seg = (data.reviewQueue?.segments || []).find(s => s.id === segId);
    if (!seg || !range?.start || !range?.end) return false;
    const [os, oe] = orderedPair(range);
    seg.start = os;
    seg.end = oe;
    seg.label = rangeLabel({ start: os, end: oe });
    save(); render(); renderHomeCore();
    toast('تم تعديل المقطع ✓');
    return true;
  }

  function removeQueueSegment(segId) {
    const segs = data.reviewQueue?.segments || [];
    const idx = segs.findIndex(s => s.id === segId);
    if (idx < 0) return false;
    segs.splice(idx, 1);
    if (data.reviewQueue.pointerIdx >= segs.length) data.reviewQueue.pointerIdx = Math.max(0, segs.length - 1);
    else if (data.reviewQueue.pointerIdx > idx) data.reviewQueue.pointerIdx--;
    data.reviewQueue.weakList = (data.reviewQueue.weakList || []).filter(w => w.segmentId !== segId);
    save(); render(); renderHomeCore();
    return true;
  }

  function setQueuePointer(idx) {
    const segs = data.reviewQueue?.segments || [];
    if (!segs.length) return 0;
    const clamped = Math.max(0, Math.min(segs.length - 1, Number(idx || 0)));
    data.reviewQueue.pointerIdx = clamped;
    data.reviewQueue.postponedKey = null;
    if (data.reviewQueue.completedKeys) delete data.reviewQueue.completedKeys[today()];
    save(); render(); renderHomeCore();
    toast(`تم نقل مؤشر «وقفت عند» إلى: ${segs[clamped].label || rangeLabel(segs[clamped])}`);
    return clamped;
  }

  function postponeTodayReview(key = today()) {
    data.reviewQueue = data.reviewQueue || clone(DEFAULT.reviewQueue);
    data.reviewQueue.postponedKey = key;
    save(); render(); renderHomeCore();
    toast('تم تأجيل مراجعة اليوم — لن يُضاف شيء للغد، وموضع «وقفت عند» محفوظ.');
    return true;
  }

  function addToWeakList(segOrId, mistakes = null, key = today(), manual = true) {
    data.reviewQueue = data.reviewQueue || clone(DEFAULT.reviewQueue);
    const weak = data.reviewQueue.weakList || (data.reviewQueue.weakList = []);
    const id = typeof segOrId === 'string' ? segOrId : (segOrId?.segmentId || segOrId?.id);
    const seg = (typeof segOrId === 'object' && segOrId?.start && segOrId?.end)
      ? segOrId
      : ((data.reviewQueue.segments || []).find(s => s.id === id) || allItems().find(i => i.id === id));
    if (!seg || !id) return null;
    const existing = weak.find(w => w.segmentId === id);
    if (existing) {
      existing.cleanCount = 0;
      if (mistakes != null) existing.lastMistakes = Number(mistakes);
      if (manual) existing.manual = true;
      save(); render();
      return clone(existing);
    }
    const entry = {
      segmentId: id,
      sourceId: seg.sourceId || null,
      start: clone(seg.start),
      end: clone(seg.end),
      label: seg.label || safeRangeLabel(seg),
      cleanCount: 0,
      lastMistakes: mistakes != null ? Number(mistakes) : 0,
      manual: !!manual,
      addedKey: key
    };
    weak.push(entry);
    save(); render();
    return clone(entry);
  }

  function removeFromWeakList(segId) {
    data.reviewQueue = data.reviewQueue || clone(DEFAULT.reviewQueue);
    const before = (data.reviewQueue.weakList || []).length;
    data.reviewQueue.weakList = (data.reviewQueue.weakList || []).filter(w => w.segmentId !== segId);
    if (data.reviewQueue.weakList.length !== before) {
      save(); render();
      toast('تمت إزالة المقطع من قائمة الضعيف.');
      return true;
    }
    return false;
  }

  function evaluateWeakList(segOrItem, mistakes, key = today()) {
    const id = segOrItem?.segmentId || segOrItem?.id;
    if (!id) return { status: 'none', cleanCount: 0 };
    data.reviewQueue = data.reviewQueue || clone(DEFAULT.reviewQueue);
    const weak = data.reviewQueue.weakList || (data.reviewQueue.weakList = []);
    const numMistakes = Math.max(0, Number(mistakes || 0));
    const idx = weak.findIndex(w => w.segmentId === id || (segOrItem.sourceId && w.sourceId === segOrItem.sourceId));

    if (numMistakes > 3) {
      if (idx >= 0) {
        weak[idx].cleanCount = 0;
        weak[idx].lastMistakes = numMistakes;
      } else {
        weak.push({
          segmentId: id,
          sourceId: segOrItem.sourceId || null,
          start: clone(segOrItem.start),
          end: clone(segOrItem.end),
          label: segOrItem.label || safeRangeLabel(segOrItem),
          cleanCount: 0,
          lastMistakes: numMistakes,
          manual: false,
          addedKey: key
        });
      }
      return { status: 'entered', cleanCount: 0 };
    }

    if (idx >= 0) {
      weak[idx].cleanCount = (Number(weak[idx].cleanCount) || 0) + 1;
      weak[idx].lastMistakes = numMistakes;
      if (weak[idx].cleanCount >= 2) {
        weak.splice(idx, 1);
        return { status: 'exited', cleanCount: 2 };
      }
      return { status: 'progress', cleanCount: weak[idx].cleanCount };
    }

    return { status: 'clean', cleanCount: 0 };
  }

  function completeQueueReview(seg, gradeVal = 'good', mistakes = 0, key = today(), role = 'queue') {
    data.reviewQueue = data.reviewQueue || clone(DEFAULT.reviewQueue);
    const segs = data.reviewQueue.segments || [];
    const targetSeg = segs.find(s => s.id === seg.id) || seg;
    if (!targetSeg) return null;

    data.reviewQueue.lastAction = {
      pointerIdx: data.reviewQueue.pointerIdx,
      completedKeys: clone(data.reviewQueue.completedKeys || {}),
      weakReviewedKeys: clone(data.reviewQueue.weakReviewedKeys || {}),
      weakList: clone(data.reviewQueue.weakList || []),
      historyLen: data.history.length,
      sessionsLen: data.sessions.length,
      key,
      segmentId: targetSeg.id
    };

    const numMistakes = Math.max(0, Number(mistakes || 0));
    const weakRes = evaluateWeakList(targetSeg, numMistakes, key);
    if (numMistakes === 0 && gradeVal !== 'relearn' && gradeVal !== 'hard') {
      advanceCleanRedWords(targetSeg);
    }

    recordSessionEvent('review', targetSeg.id, { grade: gradeVal, mistakes: numMistakes, queueRole: role });
    if (targetSeg.sourceId) {
      const backing = allItems().find(i => i.id === targetSeg.sourceId);
      if (backing) {
        backing.history = backing.history || [];
        backing.history.push({ key, grade: gradeVal, mistakes: numMistakes, phase: 'queue' });
      }
    }

    if (role === 'weak') {
      data.reviewQueue.weakReviewedKeys = data.reviewQueue.weakReviewedKeys || {};
      const list = data.reviewQueue.weakReviewedKeys[key] || [];
      if (!list.includes(targetSeg.id)) list.push(targetSeg.id);
      data.reviewQueue.weakReviewedKeys[key] = list;
    } else {
      data.reviewQueue.completedKeys = data.reviewQueue.completedKeys || {};
      data.reviewQueue.completedKeys[key] = { segmentId: targetSeg.id, idx: data.reviewQueue.pointerIdx, ts: Date.now() };
      if (segs.length > 0) {
        data.reviewQueue.pointerIdx = (Number(data.reviewQueue.pointerIdx || 0) + 1) % segs.length;
      }
    }

    save();
    let msg = '';
    if (weakRes.status === 'entered') {
      msg = `تم تسجيل ${numMistakes} أخطاء — دخل المقطع قائمة الضعيف لتكراره مرتين في الدورة.`;
    } else if (weakRes.status === 'exited') {
      msg = 'أحسنت! مراجعتان متتاليتان بإتقان — خرج المقطع من قائمة الضعيف ✓';
    } else if (weakRes.status === 'progress') {
      msg = `مراجعة نظيفة (${weakRes.cleanCount} من 2) — خطوة أخرى ويخرج من قائمة الضعيف.`;
    } else if (role === 'weak') {
      msg = 'تمت المراجعة الإضافية بنجاح ✓';
    } else if (segs.length > 0) {
      const nextSeg = segs[data.reviewQueue.pointerIdx];
      msg = `تمت المراجعة — مؤشر «وقفت عند» التالي: ${nextSeg?.label || rangeLabel(nextSeg)}`;
    } else {
      msg = 'تمت المراجعة بنجاح ✓';
    }
    return { segment: clone(targetSeg), weakStatus: weakRes, next: msg };
  }

  function undoLastQueueAction() {
    const snap = data.reviewQueue?.lastAction;
    if (!snap) { toast('لا يوجد تسجيل أخير للتراجع عنه.'); return false; }
    data.reviewQueue.pointerIdx = snap.pointerIdx;
    data.reviewQueue.completedKeys = snap.completedKeys || {};
    data.reviewQueue.weakReviewedKeys = snap.weakReviewedKeys || {};
    data.reviewQueue.weakList = snap.weakList || [];
    if (Number.isFinite(snap.historyLen)) data.history = data.history.slice(0, snap.historyLen);
    if (Number.isFinite(snap.sessionsLen)) data.sessions = data.sessions.slice(0, snap.sessionsLen);
    if (data.activeSession && data.activeSession.key === snap.key && Array.isArray(data.activeSession.done)) {
      data.activeSession.done = data.activeSession.done.filter(id => id !== String(snap.segmentId));
    }
    data.reviewQueue.lastAction = null;
    save(); render(); renderHomeCore();
    toast('تم التراجع عن آخر تسجيل ✓');
    return true;
  }

  function nextInterval(item, grade, key) {
    const prev = String(item.history?.at(-1)?.key || item.createdKey || key), elapsed = Math.max(1, diffDays(prev, key));
    const current = Math.max(1, Number(item.stability || 3));
    const d = Math.max(1, Math.min(10, Number(item.difficulty || 5)));
    const retr = Math.exp(Math.log(0.9) * elapsed / current);
    let stability = current, next = 1;
    if (grade === 'relearn') { stability = Math.max(1, Math.min(2, current * 0.45)); next = 1; item.lapses = (Number(item.lapses) || 0) + 1; }
    else if (grade === 'hard') { stability = Math.max(1.5, current * (0.85 + 0.08 * retr) * (1 - (d - 5) * 0.015)); next = Math.max(1, Math.round(stability * 0.8)); }
    else if (grade === 'good') { stability = Math.max(2, current * (1.25 + 0.20 * retr) * (1 + (5 - d) * 0.02)); next = Math.max(2, Math.round(stability)); }
    else { stability = Math.max(4, current * (1.7 + 0.35 * retr) * (1 + (5 - d) * 0.025)); next = Math.max(3, Math.round(stability)); }
    item.stability = Math.round(stability * 10) / 10;
    item.interval = next;
    item.difficulty = Math.max(1, Math.min(10, d + (grade === 'easy' ? -0.35 : grade === 'good' ? -0.1 : grade === 'hard' ? 0.25 : 0.6)));
    item.dueKey = addDays(key, next);
    return next;
  }

  function createNew(range, key = today(), options = {}) {
    if (data.items.some(i => i.origin === 'new' && i.createdKey === key && i.start?.s === range.start.s && i.start?.a === range.start.a && i.end?.s === range.end.s && i.end?.a === range.end.a)) {
      return data.items.find(i => i.origin === 'new' && i.createdKey === key && i.start?.s === range.start.s && i.start?.a === range.start.a && i.end?.s === range.end.s && i.end?.a === range.end.a);
    }
    const [os, oe] = orderedPair(range);
    const item = {
      id: makeId('new'),
      origin: 'new',
      start: os,
      end: oe,
      createdKey: key,
      phase: 'stabilizing',
      stabilizationHistory: [],
      mode: data.plan.reviewMode,
      history: [],
      stability: 3,
      difficulty: 5,
      interval: 1,
      lapses: 0,
      snoozedUntil: null,
      dueKey: key
    };
    const goalHit = !options.advancePlan && hasGoal() && currentGoal() && cmp(range.start, currentGoal().cursor) === 0;
    item.fromPlan = !!options.advancePlan || !!goalHit;
    data.items.push(item);
    if (options.advancePlan) advancePlanCursor(range);
    else if (goalHit) { data.plan.goalCursor = nextAfterRange(range); normalizeGoalCursor(); }
    save();
    return item;
  }

  function recordExplicitNew(range, key = today(), options = {}) {
    if (allItems().some(i => overlap(i, range))) { toast('هذا المقطع موجود بالفعل في سجل الحفظ.'); return null; }
    const item = createNew({ ...range }, key, options);
    recordSessionEvent('memorized', item.id, { range: clone(item.start), end: clone(item.end) });
    toast(`تم تسجيل ${rangeLabel(item)} كمحفوظ.`);
    render();
    return item;
  }

  function addPrior(range) {
    if (allItems().some(i => overlap(i, range))) { toast('هذا المقطع مسجل بالفعل.'); return null; }
    const [ps, pe] = orderedPair(range);
    const item = {
      id: makeId('prior'),
      origin: 'prior',
      start: ps,
      end: pe,
      createdKey: today(),
      phase: 'review',
      mode: data.plan.reviewMode,
      dueKey: today(),
      interval: 7,
      stability: 7,
      difficulty: 5,
      history: [],
      lapses: 0,
      snoozedUntil: null
    };
    data.priorRanges.push(item);
    appendSegmentToQueueEnd(item);
    save();
    toast(`تمت إضافة ${rangeLabel(item)} إلى المحفوظ السابق.`);
    render();
    return item;
  }

  function noteStabilization(item, gradeVal, key) {
    if (gradeVal === 'relearn') {
      item.stabilizationHistory = [];
      item.lapses = (Number(item.lapses) || 0) + 1;
      item.snoozedUntil = null;
      item.history.push({ key, grade: gradeVal, phase: 'stabilizing' });
      recordSessionEvent('stabilization_failed', item.id);
      toast('لم يثبت بعد؛ سنعيد التثبيت من اليوم الأول.');
      return;
    }
    const done = new Set((item.stabilizationHistory || []).map(x => x.key));
    if (!done.has(key)) item.stabilizationHistory.push({ key, grade: gradeVal });
    item.snoozedUntil = null;
    item.history.push({ key, grade: gradeVal, phase: 'stabilizing' });
    recordSessionEvent('stabilization', item.id, { grade: gradeVal });
    const required = Math.max(1, Math.min(30, Number(data.plan.stabilizationDays || 7)));
    if (new Set(item.stabilizationHistory.map(x => x.key)).size >= required) {
      item.phase = 'review';
      item.stability = required;
      item.interval = required;
      item.difficulty = gradeVal === 'easy' ? 4 : gradeVal === 'hard' ? 6 : 5;
      item.mode = item.mode || data.plan.reviewMode;
      item.dueKey = addDays(key, required);
      appendSegmentToQueueEnd(item);
      toast(`تم تثبيت ${rangeLabel(item)} — انضم إلى نهاية طابور المراجعة.`);
    }
  }

  function scheduleSpaced(item, gradeVal, key) { nextInterval(item, gradeVal, key); }

  function grade(itemId, gradeVal, key = today(), mistakes = null) {
    // Allow grading a queue segment directly by segment ID if passed
    const qSeg = (data.reviewQueue?.segments || []).find(s => s.id === itemId);
    const item = allItems().find(i => i.id === itemId);
    if (!item && qSeg) {
      const m = mistakes != null ? Number(mistakes) : (gradeVal === 'relearn' || gradeVal === 'hard' ? 4 : 0);
      const res = completeQueueReview(qSeg, gradeVal, m, key, 'queue');
      render();
      return res;
    }
    if (!item) return null;
    gradeVal = ['relearn', 'hard', 'good', 'easy'].includes(gradeVal) ? gradeVal : 'good';
    item.history = item.history || [];
    item.snoozedUntil = null;
    if (item.phase === 'stabilizing') {
      noteStabilization(item, gradeVal, key);
    } else {
      item.history.push({ key, grade: gradeVal, mistakes: mistakes != null ? Number(mistakes) : undefined, phase: 'review' });
      if ((item.mode || data.plan.reviewMode) === 'weekly') {
        const days = gradeVal === 'relearn' ? 1 : 7;
        item.interval = days;
        item.dueKey = addDays(key, days);
        if (gradeVal === 'relearn') item.lapses = (Number(item.lapses) || 0) + 1;
      } else {
        scheduleSpaced(item, gradeVal, key);
      }
      if (mistakes != null) evaluateWeakList(item, mistakes, key);
      if (Number(mistakes || 0) === 0 && gradeVal !== 'relearn' && gradeVal !== 'hard') {
        advanceCleanRedWords(item);
      }
      recordSessionEvent('review', item.id, { grade: gradeVal, next: item.dueKey, mistakes });
    }
    save();
    render();
    return { item: clone(item), next: formatNext(item) };
  }

  function snooze(itemId) {
    const qSeg = (data.reviewQueue?.segments || []).find(s => s.id === itemId);
    if (qSeg && data.plan.reviewMode === 'queue') {
      return postponeTodayReview(today());
    }
    const item = allItems().find(i => i.id === itemId);
    if (item) {
      item.snoozedUntil = addDays(today(), 1);
      save(); render();
      toast('تم تأجيل المراجعة إلى الغد.');
      return;
    }
    const sched = data.plan.weeklyReview?.schedule; if (!sched || !Array.isArray(sched.buckets)) return;
    const days = sched.buckets.length; const todayIdx = diffDays(sched.anchor, today()); if (todayIdx < 0 || todayIdx >= days) return;
    const bucket = sched.buckets[todayIdx]; if (!Array.isArray(bucket)) return;
    const pos = bucket.findIndex((u, j) => `weekly-${today()}-${j}` === itemId); if (pos < 0) return;
    const [unit] = bucket.splice(pos, 1);
    const tomorrowIdx = (todayIdx + 1) % days;
    sched.buckets[tomorrowIdx] = sched.buckets[tomorrowIdx] || [];
    sched.buckets[tomorrowIdx].push(unit);
    save(); render();
    toast('تم تأجيل هذا الجزء من المراجعة الأسبوعية إلى الغد.');
  }

  async function pointPageMap() {
    const idx = await window.RAFIQ_QURAN_INDEX?.ensure?.();
    const pages = Array.isArray(idx?.pages) ? idx.pages : [];
    if (!pages.length) return null;
    const map = new Map();
    for (const page of pages) {
      for (const p of points(page.start, page.end, 20000)) map.set(`${p.s}:${p.a}`, Number(page.index));
    }
    return map;
  }
  function mergeContiguousPoints(arr) {
    if (!arr.length) return [];
    const out = []; let start = arr[0], prev = arr[0];
    for (let i = 1; i < arr.length; i++) {
      const cur = arr[i];
      const expected = nextPoint(prev);
      if (expected && expected.s === cur.s && expected.a === cur.a) { prev = cur; continue; }
      out.push({ start: { ...start }, end: { ...prev } }); start = cur; prev = cur;
    }
    out.push({ start: { ...start }, end: { ...prev } });
    return out;
  }
  function buildAyahUnits(items, days) {
    const pts = []; for (const item of items) pts.push(...points(item.start, item.end, 30000).map(p => ({ ...p, sourceId: item.id })));
    const total = pts.length, target = Math.max(1, Math.ceil(total / days)), out = [];
    for (let i = 0; i < pts.length; i += target) {
      const chunk = pts.slice(i, i + target);
      const ranges = mergeContiguousPoints(chunk);
      for (const r of ranges) out.push({ ...r, sourceIds: [...new Set(chunk.map(x => x.sourceId))] });
    }
    return out;
  }

  async function buildWeeklyReviewAssignments() {
    const cfg = data.plan.weeklyReview || {};
    if (cfg.enabled === false || data.plan.reviewMode !== 'weekly') return {};
    const days = Math.max(1, Number(cfg.days || 7));
    const items = (data.priorRanges || []).filter(i => i?.start && i?.end);
    if (!items.length) return {};
    let units = [];
    const distribution = ['smart', 'ayahs', 'pages', 'surahs'].includes(cfg.distribution) ? cfg.distribution : 'smart';
    let effectiveDistribution = distribution;
    if (distribution === 'ayahs') {
      units = buildAyahUnits(items, days);
    } else if (distribution === 'pages') {
      const pageMap = await pointPageMap();
      const pageUnits = [];
      if (pageMap) {
        const pageMapToPoints = new Map();
        for (const item of items) {
          for (const p of points(item.start, item.end, 30000)) {
            const pg = pageMap.get(`${p.s}:${p.a}`); if (pg == null) continue;
            if (!pageMapToPoints.has(pg)) pageMapToPoints.set(pg, []);
            pageMapToPoints.get(pg).push({ ...p, sourceId: item.id });
          }
        }
        const pages = [...pageMapToPoints.keys()].sort((a, b) => a - b);
        const target = Math.max(1, Math.ceil(pages.length / days));
        for (let i = 0; i < pages.length; i += target) {
          const chosen = pages.slice(i, i + target), pts = chosen.flatMap(pg => pageMapToPoints.get(pg) || []).sort((a, b) => a.s - b.s || a.a - b.a);
          if (!pts.length) continue;
          for (const r of mergeContiguousPoints(pts)) {
            pageUnits.push({ start: r.start, end: r.end, sourceIds: [...new Set(pts.filter(p => cmp(p, r.start) >= 0 && cmp(p, r.end) <= 0).map(x => x.sourceId))], label: `الصفحات ${chosen[0]}–${chosen.at(-1)}` });
          }
        }
      }
      if (pageUnits.length) { units = pageUnits; } else { units = buildAyahUnits(items, days); effectiveDistribution = 'ayahs'; }
    }
    if (distribution === 'surahs') {
      for (const item of items) {
        let p = point(item.start.s, item.start.a), end = point(item.end.s, item.end.a);
        while (p && p.s <= end.s) {
          const lastAyah = p.s === end.s ? end.a : count(p.s);
          units.push({ start: { s: p.s, a: p.a }, end: { s: p.s, a: lastAyah }, sourceIds: [item.id], label: `${surah(p.s)?.name || 'السورة'} · ${p.s === end.s && p.a === 1 && lastAyah === count(p.s) ? 'كاملة' : `آيات ${p.a}–${lastAyah}`}` });
          if (p.s === end.s) break;
          p = { s: p.s + 1, a: 1 };
        }
      }
    } else if (distribution === 'smart') {
      const ordered = [];
      for (const item of items) ordered.push(...points(item.start, item.end, 30000).map(p => ({ ...p, sourceId: item.id })));
      ordered.sort((a, b) => cmp(a, b));
      const anchor = data.plan.reviewAnchor;
      if (anchor) {
        let idx = ordered.findIndex(p => cmp(p, anchor) >= 0);
        if (idx < 0) idx = 0;
        if (idx > 0) ordered.push(...ordered.splice(0, idx));
      }
      const total = ordered.length, target = total / days; let cursor = 0;
      for (let d = 0; d < days && cursor < total; d++) {
        const remain = total - cursor, daysLeft = days - d, desired = Math.max(1, Math.round(remain / daysLeft));
        let cut = Math.min(total, cursor + desired);
        if (d < days - 1) {
          let best = cut, bestScore = Infinity;
          const window = Math.max(2, Math.floor(desired * 0.15)), lo = Math.max(cursor + 1, cut - window), hi = Math.min(total - 1, cut + window);
          for (let j = lo; j <= hi; j++) {
            const prev = ordered[j - 1], next = ordered[j], breakHere = prev.s !== next.s;
            const score = Math.abs(j - (cursor + target)) - (breakHere ? Math.min(2, target * 0.08) : 0);
            if (score < bestScore) { bestScore = score; best = j; }
          }
          cut = best;
        }
        const chunk = ordered.slice(cursor, cut), ranges = mergeContiguousPoints(chunk);
        for (const r of ranges) {
          const ids = [...new Set(chunk.filter(p => cmp(p, r.start) >= 0 && cmp(p, r.end) <= 0).map(p => p.sourceId))];
          units.push({ ...r, sourceIds: ids, label: rangeLabel(r) });
        }
        cursor = cut;
      }
    }
    if (!units.length) return {};
    const fp = items.map(i => `${i.id || ''}:${i.start.s}:${i.start.a}:${i.end.s}:${i.end.a}`).sort().join('|') + '#' + distribution + '#' + days + '#' + (data.plan.reviewAnchor ? `${data.plan.reviewAnchor.s}:${data.plan.reviewAnchor.a}` : 'none');
    const todayKey = today();
    const stored = cfg.schedule;
    const age = stored ? diffDays(stored.anchor, todayKey) : Infinity;
    let bucketsUnits, anchor;
    if (stored && stored.fingerprint === fp && Array.isArray(stored.buckets) && stored.buckets.length === days && age >= 0 && age < days) {
      anchor = stored.anchor; bucketsUnits = stored.buckets; effectiveDistribution = stored.effectiveDistribution || distribution;
    } else {
      const buckets = Array.from({ length: days }, () => ({ load: 0, units: [] }));
      const weight = u => Math.max(1, rangeCount(u));
      for (const u of [...units].sort((a, b) => weight(b) - weight(a))) {
        let idx = 0; for (let i = 1; i < buckets.length; i++) if (buckets[i].load < buckets[idx].load) idx = i;
        buckets[idx].units.push(u); buckets[idx].load += weight(u);
      }
      bucketsUnits = buckets.map(b => b.units); anchor = todayKey;
      data.plan.weeklyReview = { ...cfg, schedule: { anchor, fingerprint: fp, buckets: bucketsUnits, effectiveDistribution } };
      save();
    }
    const out = {};
    for (let i = 0; i < days; i++) {
      const key = addDays(anchor, i);
      out[key] = (bucketsUnits[i] || []).map((u, j) => ({ id: `weekly-${key}-${j}`, start: u.start, end: u.end, sourceIds: u.sourceIds || [], weekly: true, distribution: effectiveDistribution }));
    }
    return out;
  }
  function weeklyTaskForDay(assignments, key) { return Array.isArray(assignments?.[key]) ? assignments[key] : []; }

  function buildQueueReviewsForDay(key) {
    ensureQueueSynced();
    const rq = data.reviewQueue || { segments: [], pointerIdx: 0, weakList: [] };
    const segs = rq.segments || [];
    if (!segs.length) return [];
    const N = segs.length;
    const pIdx = Math.max(0, Math.min(N - 1, Number(rq.pointerIdx || 0)));
    const out = [];
    const postponedToday = rq.postponedKey === key;
    const completedToday = !!rq.completedKeys?.[key];

    if (!postponedToday && !completedToday) {
      const seg = segs[pIdx];
      out.push({
        id: seg.id,
        segmentId: seg.id,
        sourceId: seg.sourceId || null,
        start: clone(seg.start),
        end: clone(seg.end),
        label: seg.label || safeRangeLabel(seg),
        queueItem: true,
        queueRole: 'turn',
        queueIndex: pIdx,
        queueTotal: N
      });
    }

    // Extra mid-cycle weak reviews for segments in weakList
    const weakReviewedToday = new Set(rq.weakReviewedKeys?.[key] || []);
    if (!postponedToday && N >= 2) {
      for (const w of rq.weakList || []) {
        const wIdx = segs.findIndex(s => s.id === w.segmentId);
        if (wIdx < 0) continue;
        const midIdx = (wIdx + Math.max(1, Math.floor(N / 2))) % N;
        if (pIdx === midIdx && !weakReviewedToday.has(w.segmentId) && !out.some(x => x.id === w.segmentId)) {
          const wSeg = segs[wIdx];
          out.push({
            id: wSeg.id,
            segmentId: wSeg.id,
            sourceId: wSeg.sourceId || null,
            start: clone(wSeg.start),
            end: clone(wSeg.end),
            label: wSeg.label || safeRangeLabel(wSeg),
            queueItem: true,
            queueRole: 'weak',
            isWeakExtra: true,
            weakCleanCount: Number(w.cleanCount || 0)
          });
        }
      }
    }
    return out;
  }

  async function buildPlanForDay(key = today()) {
    const level = getDayLevel(key) || 'green';
    const manual = Array.isArray(data.dailyTasks?.[key]) ? data.dailyTasks[key] : [];
    const manualReviewTasks = Array.isArray(data.dailyReviews?.[key]) ? data.dailyReviews[key] : [];
    const manualReviewItems = manualReviewTasks.flatMap(x => (x.itemIds || []).map(id => allItems().find(i => i.id === id)).filter(Boolean));
    const recorded = data.items.find(i => i.origin === 'new' && i.createdKey === key);

    let newRanges = [];
    if (level !== 'red') {
      const plannedDone = data.items.some(i => i.origin === 'new' && i.createdKey === key && i.fromPlan);
      if (data.plan.enabled && data.plan.autoEnabled !== false && !plannedDone) {
        const auto = await resolvePlanRange();
        if (auto) {
          const capped = level === 'yellow' ? clampRangeToPages(auto, data.plan.yellowNewPages || 1) : auto;
          newRanges.push({ ...capped, auto: true });
        }
      }
      manual.map(x => x.range || x).filter(Boolean).forEach(r => {
        if (!newRanges.some(x => overlap(x, r))) newRanges.push({ ...r, auto: false });
      });
      if (recorded && !newRanges.some(r => overlap(r, recorded))) newRanges.push(recorded);
      if (level === 'yellow' && newRanges.length > 1) {
        const recordedOrFirst = newRanges.filter(r => r.origin === 'new');
        newRanges = recordedOrFirst.length ? recordedOrFirst : [newRanges[0]];
      }
    }

    const stabilizing = level === 'red' ? [] : stabilizationDue(key);

    const reviewMap = new Map();
    const weeklyAssignments = data.plan.reviewMode === 'weekly' ? await buildWeeklyReviewAssignments() : {};
    if (data.plan.reviewMode === 'queue') {
      for (const q of buildQueueReviewsForDay(key)) reviewMap.set(`${q.id}:${q.queueRole}`, q);
      manualReviewItems.forEach(i => reviewMap.set(i.id, i));
    } else if (data.plan.reviewMode === 'weekly') {
      if (weeklyTaskForDay(weeklyAssignments, key).length) {
        for (const w of weeklyTaskForDay(weeklyAssignments, key)) reviewMap.set(w.id, w);
      }
      [...dueItems(key).filter(i => i.origin !== 'prior'), ...manualReviewItems].forEach(i => reviewMap.set(i.id, i));
    } else {
      [...dueItems(key), ...manualReviewItems].forEach(i => reviewMap.set(i.id, i));
    }

    let reviews = [...reviewMap.values()];
    if (level === 'red') {
      reviews = reviews.slice(0, 1).map(sliceMinimalReview);
    }

    return {
      key,
      dayLevel: level,
      newRanges,
      newRange: newRanges[0] || null,
      stabilizing,
      reviews,
      tomorrowKey: addDays(key, 1),
      manualCount: manual.length,
      manualReviewCount: manualReviewTasks.length,
      auto: data.plan.enabled && data.plan.autoEnabled !== false,
      weeklyAssignments
    };
  }

  function addDailyTask(range, key = today()) {
    if (!range) return null;
    data.dailyTasks = data.dailyTasks || {};
    const arr = Array.isArray(data.dailyTasks[key]) ? data.dailyTasks[key] : [];
    if (arr.some(x => overlap(x.range || x, range))) { toast('هذا المقطع مضاف بالفعل لمهمة اليوم.'); return null; }
    arr.push({ id: makeId('day'), range: { start: clone(range.start), end: clone(range.end) }, createdAt: Date.now() });
    data.dailyTasks[key] = arr.slice(-6);
    save();
    toast(`تمت إضافة ${rangeLabel(range)} لمهمة اليوم.`);
    render(); renderHomeCore();
    return arr.at(-1);
  }
  function removeDailyTask(id, key = today()) {
    const arr = Array.isArray(data.dailyTasks?.[key]) ? data.dailyTasks[key] : [];
    data.dailyTasks[key] = arr.filter(x => x.id !== id);
    save(); render(); renderHomeCore();
  }
  function addDailyReview(range, key = today()) {
    if (!range?.reviewItemIds?.length) return null;
    data.dailyReviews = data.dailyReviews || {};
    const arr = Array.isArray(data.dailyReviews[key]) ? data.dailyReviews[key] : [];
    if (arr.some(x => (x.itemIds || []).some(id => range.reviewItemIds.includes(id)))) { toast('هذه المراجعة مضافة بالفعل لليوم.'); return null; }
    arr.push({ id: makeId('review-day'), range: { start: clone(range.start), end: clone(range.end) }, itemIds: [...range.reviewItemIds], createdAt: Date.now() });
    data.dailyReviews[key] = arr.slice(-6);
    save();
    toast(`تمت إضافة ${rangeLabel(range)} إلى مراجعة اليوم.`);
    render(); renderHomeCore();
    return arr.at(-1);
  }
  function removeDailyReview(id, key = today()) {
    const arr = Array.isArray(data.dailyReviews?.[key]) ? data.dailyReviews[key] : [];
    data.dailyReviews[key] = arr.filter(x => x.id !== id);
    save(); render(); renderHomeCore();
  }

  function goalProgress() {
    const goals = goalList(); if (!goals.length) return null;
    const current = normalizeGoalCursor(); let total = 0, remaining = 0;
    goals.forEach((g, i) => { const full = rangeCount(g); total += full; if (i > Number(data.plan.activeGoalIndex || 0)) remaining += full; });
    if (current) remaining += rangeCount({ start: current.cursor, end: current.range.end });
    const done = Math.max(0, total - remaining);
    return { total, remaining, done, percent: Math.min(100, Math.round(done / Math.max(1, total) * 100)), goals: goals.length, current: current?.range || null };
  }
  async function forecast() {
    const p = data.plan || {}, g = goalProgress(); if (!p.enabled || !g || !p.amount || p.autoEnabled === false) return null;
    const dailyRange = await resolvePlanRange(); if (!dailyRange) return null;
    const dailyAyahs = Math.max(1, rangeCount(dailyRange));
    const days = Math.max(1, Math.ceil(g.remaining / dailyAyahs));
    const date = new Date(); date.setDate(date.getDate() + days);
    return { days, finish: date, remaining: g.remaining, percent: g.percent, dailyAyahs };
  }
  async function futurePreview(days = 7) {
    const arr = [];
    for (let i = 0; i < days; i++) {
      const key = addDays(today(), i);
      const p = await buildPlanForDay(key);
      arr.push({ key, newRange: i === 0 ? p.newRange : null, stabilizing: p.stabilizing, reviews: p.reviews });
    }
    return arr;
  }

  function closeModal(m) { m?.remove(); }
  function openRangePicker({ title = 'تحديد المقطع', mode = 'new', onDone } = {}) {
    closeModal(pickerModal);
    pickerModal = document.createElement('div'); pickerModal.className = 'mem-modal';
    const modeLabel = mode === 'prior' ? 'المحفوظ السابق' : mode === 'review' ? 'المراجعة' : mode === 'goal' ? 'هدف الحفظ' : mode === 'segment' ? 'تعديل المقطع' : 'الحفظ الجديد';
    pickerModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-picker-card" role="dialog" aria-modal="true"><button class="mem-modal-close" type="button" aria-label="إغلاق">×</button><div class="mem-modal-kicker">${modeLabel}</div><h3>${esc(title)}</h3><p class="mem-help">اختَر طريقة تحديد المقطع كما تناسبك: بالسورة، بالآيات، بالصفحات أو بالأجزاء. لا تحتاج لحساب عدد الآيات بنفسك.</p><div class="picker-tabs" role="tablist"><button type="button" data-unit="surah">بالسورة</button><button type="button" data-unit="ayahs">بالآيات</button><button type="button" data-unit="page">بالصفحات</button><button type="button" data-unit="juz">بالأجزاء</button></div><div id="pickerFields"></div><div class="mem-picker-note" id="pickerNote" aria-live="polite"></div><div class="mem-quick-actions"><button class="btn" type="button" data-cancel>إلغاء</button><button class="btn primary" type="button" data-confirm>تأكيد المقطع</button></div></div>`;
    document.body.appendChild(pickerModal);
    const fields = pickerModal.querySelector('#pickerFields'), note = pickerModal.querySelector('#pickerNote'); let unit = 'surah';
    function surahOptions() { return quran.map(s => `<option value="${s.s}">\u2066${s.s}.\u2069 ${esc(s.name)}</option>`).join(''); }
    function rangeByAyahFields() {
      const allowAmount = mode !== 'prior' && mode !== 'segment';
      return `<div class="mem-form-grid">
        <label>السورة<select id="pickStartSurah">${surahOptions()}</select></label>
        <label>من آية<input id="pickStartAyah" type="number" min="1" value="1" inputmode="numeric"></label>
        ${allowAmount ? '<label class="full-width">طريقة التحديد<select id="pickAyahMode"><option value="range">من آية إلى آية</option><option value="amount">من آية + عدد آيات</option></select></label>' : ''}
        <label id="pickEndAyahWrap">إلى آية<input id="pickEndAyah" type="number" min="1" value="1" inputmode="numeric"></label>
        ${allowAmount ? '<label id="pickAmountWrap" hidden>عدد الآيات<input id="pickAmount" type="number" min="1" value="5" inputmode="numeric"></label>' : ''}
      </div>`;
    }
    function bindDynamic() {
      const ss = $('#pickStartSurah');
      if (ss) { const max = count(Number(ss.value) || 1); const sa = $('#pickStartAyah'), ea = $('#pickEndAyah'); if (sa) sa.max = String(max); if (ea) ea.max = String(max); ss.addEventListener('change', () => { const m = count(Number(ss.value) || 1); if (sa) sa.max = String(m); if (ea) ea.max = String(m); }); }
      const am = $('#pickAyahMode');
      if (am) am.addEventListener('change', () => { const isAmount = am.value === 'amount'; $('#pickEndAyahWrap')?.toggleAttribute('hidden', isAmount); $('#pickAmountWrap')?.toggleAttribute('hidden', !isAmount); });
    }
    function renderFields() {
      if (unit === 'surah') {
        fields.innerHTML = `<div class="mem-form-grid"><label>السورة<select id="pickSurah">${surahOptions()}</select></label><label class="full-width"><span>ما الذي تريد تحديده؟</span><select id="pickSurahMode"><option value="full">السورة كاملة</option><option value="range">من آية إلى آية</option></select></label><label id="pickSurahFromWrap" hidden>من آية<input id="pickSurahFrom" type="number" min="1" value="1" inputmode="numeric"></label><label id="pickSurahToWrap" hidden>إلى آية<input id="pickSurahTo" type="number" min="1" value="1" inputmode="numeric"></label></div>`;
        const sel = $('#pickSurah'), sm = $('#pickSurahMode'), fw = $('#pickSurahFromWrap'), tw = $('#pickSurahToWrap');
        const sync = () => { const show = sm?.value === 'range'; fw?.toggleAttribute('hidden', !show); tw?.toggleAttribute('hidden', !show); const max = count(Number(sel?.value || 1)); if ($('#pickSurahFrom')) $('#pickSurahFrom').max = String(max); if ($('#pickSurahTo')) $('#pickSurahTo').max = String(max); };
        sel?.addEventListener('change', sync); sm?.addEventListener('change', sync); sync();
      } else if (unit === 'ayahs') {
        fields.innerHTML = rangeByAyahFields(); bindDynamic();
      } else if (unit === 'page') {
        fields.innerHTML = `<div class="mem-form-grid"><label>من صفحة<input id="pickIndex" type="number" min="1" max="604" value="1" inputmode="numeric"></label><label>إلى صفحة<input id="pickEndIndex" type="number" min="1" max="604" value="1" inputmode="numeric"></label></div>`;
      } else {
        fields.innerHTML = `<div class="mem-form-grid"><label>من جزء<input id="pickIndex" type="number" min="1" max="30" value="1" inputmode="numeric"></label><label>إلى جزء<input id="pickEndIndex" type="number" min="1" max="30" value="1" inputmode="numeric"></label></div>`;
      }
      pickerModal.querySelectorAll('.picker-tabs button').forEach(b => b.classList.toggle('active', b.dataset.unit === unit));
      note.textContent = '';
    }
    pickerModal.querySelectorAll('.picker-tabs button').forEach(b => b.onclick = () => { unit = b.dataset.unit; renderFields(); });
    pickerModal.querySelector('[data-cancel]').onclick = () => closeModal(pickerModal);
    pickerModal.querySelector('.mem-modal-close').onclick = () => closeModal(pickerModal);
    pickerModal.querySelector('.mem-modal-backdrop').onclick = () => closeModal(pickerModal);
    pickerModal.querySelector('[data-confirm]').onclick = async () => {
      try {
        let range = null;
        if (unit === 'surah') {
          const ss = Number($('#pickSurah')?.value || 1), sm = $('#pickSurahMode')?.value || 'full';
          if (sm === 'range') {
            const aa = Number($('#pickSurahFrom')?.value || 1), ea = Number($('#pickSurahTo')?.value || aa);
            if (aa > ea) { note.textContent = 'يجب أن تكون آية البداية قبل آية النهاية.'; return; }
            range = { start: point(ss, aa), end: point(ss, ea) };
          } else { range = { start: { s: ss, a: 1 }, end: { s: ss, a: count(ss) }, label: `${surah(ss).name} · سورة كاملة` }; }
        } else if (unit === 'ayahs') {
          const ss = Number($('#pickStartSurah')?.value || 1), aa = Number($('#pickStartAyah')?.value || 1), mode2 = $('#pickAyahMode')?.value || 'range';
          if (mode2 === 'amount') {
            const amt = Math.max(1, Number($('#pickAmount')?.value || 1)); let cur = point(ss, aa), all = [];
            while (cur && all.length < amt) { all.push(cur); cur = nextPoint(cur); }
            range = all.length ? { start: all[0], end: all[all.length - 1] } : null;
          } else {
            const ea = Number($('#pickEndAyah')?.value || aa), st = point(ss, aa), en = point(ss, ea);
            if (cmp(st, en) > 0) { note.textContent = 'يجب أن تكون آية البداية قبل آية النهاية.'; return; }
            range = { start: st, end: en };
          }
        } else {
          const idx = Number($('#pickIndex')?.value || 1), end = Number($('#pickEndIndex')?.value || idx);
          if (end < idx) { note.textContent = 'يجب أن تكون البداية قبل النهاية.'; return; }
          note.textContent = 'جارٍ تحديد المقطع…';
          const r1 = await resolveUnit(unit, idx, 1), r2 = await resolveUnit(unit, end, 1);
          if (!r1 || !r2) { note.textContent = 'هذا التقسيم غير متاح الآن محليًا.'; return; }
          range = { start: r1.start, end: r2.end, label: `${unitLabel(unit, idx, 1)} → ${unitLabel(unit, end, 1)}` };
        }
        if (!range) { note.textContent = 'لم أستطع تحديد المقطع. جرّب اختيارًا آخر.'; return; }
        if (mode === 'review') {
          const matches = allItems().filter(i => overlap(i, range));
          if (!matches.length) { note.textContent = 'يجب أن تكون المراجعة اليدوية من محفوظ مسجَّل لديك أولًا.'; return; }
          range.reviewItemIds = matches.map(i => i.id);
        }
        closeModal(pickerModal); onDone?.(range, { unit });
      } catch { note.textContent = 'تعذر تحديد المقطع. جرّب مرة أخرى.'; }
    };
    renderFields();
  }

  function taskHtml(t, i) {
    const id = String(t.item.id || `${t.kind}:${rangeLabel(t.item)}`);
    const pg = window.RAFIQ_QURAN_INDEX?.pageForAyah?.(t.item.start.s, t.item.start.a) || 1;
    const title = t.kind === 'new' ? 'حفظ جديد' : t.kind === 'stabilize' ? 'تثبيت' : (t.item.isWeakExtra ? 'مراجعة مستحقة (قائمة الضعيف)' : 'مراجعة مستحقة');
    const sub = t.kind === 'new'
      ? 'أ. استمع ← ب. احفظ من المصحف (أو بالتكرار) ← ج. سمّع والنص مخفي ← د. حفظتها'
      : t.kind === 'stabilize'
        ? `جلسة تثبيت ${((t.item.stabilizationHistory || []).length) + 1} من ${Number(data.plan.stabilizationDays || 7)}`
        : (t.item.minimalRed ? 'مراجعة خفيفة ليوم ثقيل (بدون أي تراكم للغد)' : formatNext(t.item));
    const btns = t.kind === 'new'
      ? '<button type="button" data-action="play">أ · استماع</button><button type="button" data-action="open-page">ب · المصحف</button><button type="button" data-action="repeat">🔁 تكرار</button><button type="button" data-action="recite-new">ج · سمّع مخفي</button><button type="button" data-action="meanings">معاني الصفحة</button><button type="button" class="primary" data-action="record">د · حفظتها ✓</button>'
      : '<button type="button" data-action="recite">سمّع</button><button type="button" data-action="open-page">عرض الصفحة</button><button type="button" data-action="study">معاني وتدبر</button><button type="button" data-action="play">استماع</button><button type="button" data-action="snooze">تأجيل للغد</button>';
    return `<article class="mem-session-task" data-task="${esc(id)}" data-task-kind="${esc(t.kind)}"><b>${i + 1}</b><div><strong>${title}</strong><span>${esc(rangeLabel(t.item))} · ص ${pg}</span><small>${sub}</small></div><div class="mem-task-buttons">${btns}</div></article>`;
  }

  async function startSession(opts = {}) {
    const p = await buildPlanForDay();
    const reviewTasks = p.reviews.map(i => ({ kind: i.queueItem ? (i.queueRole === 'weak' ? 'weak' : 'queue') : (i.weekly ? 'weekly' : 'review'), item: i }));
    const stabilizeTasks = p.stabilizing.map(i => ({ kind: 'stabilize', item: i }));
    const newTasks = (p.newRanges || []).map(r => ({ kind: 'new', item: r })).filter(t => t.item.origin !== 'new');
    const ordered = [...reviewTasks, ...stabilizeTasks, ...newTasks];

    const sessionKey = today();
    const active = getActiveSession(sessionKey);
    const done = new Set(active.done || []);
    const isPending = t => !done.has(String(t.item.id || `${t.kind}:${rangeLabel(t.item)}`));
    const pendingReviews = reviewTasks.filter(isPending);
    const pendingStab = stabilizeTasks.filter(isPending);
    const pendingNew = newTasks.filter(isPending);
    const tasks = ordered.filter(isPending);

    closeModal(sessionModal);
    sessionModal = document.createElement('div'); sessionModal.className = 'mem-modal';
    if (!tasks.length) {
      const resume = active.done?.length || p.dayLevel === 'red';
      const redMsg = p.dayLevel === 'red' ? 'كفاية كده النهارده، الاستمرار أهم من الكمية. لا يوجد حفظ جديد اليوم ولن يتراكم أي شيء للغد.' : 'تم حفظ تقدم جلستك. لا توجد مهام أخرى مستحقة الآن.';
      sessionModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card" role="dialog" aria-modal="true"><button class="mem-modal-close" type="button">×</button><div class="mem-modal-kicker">جلسة اليوم</div><h3>${p.dayLevel === 'red' ? 'يوم خفيف بحمد الله ✓' : resume ? 'أنجزت مهام اليوم ✓' : 'لا توجد جلسة مجهّزة لليوم بعد'}</h3><p class="mem-help">${resume ? redMsg : 'أضف حفظ اليوم أو شغّل الخطة التلقائية وحدد المعدل والهدف، وستظهر الجلسة هنا بعد ذلك.'}</p><div class="mem-quick-actions"><button class="btn" data-close>إغلاق</button>${resume ? '' : '<button class="btn primary" data-plan>افتح الخطة</button>'}</div></div>`;
      document.body.appendChild(sessionModal);
      sessionModal.querySelector('[data-close]').onclick = () => closeModal(sessionModal);
      sessionModal.querySelector('[data-plan]')?.addEventListener('click', () => { closeModal(sessionModal); window.RAFIQ_APP?.go?.('plan'); });
      sessionModal.querySelector('.mem-modal-close').onclick = () => closeModal(sessionModal);
      sessionModal.querySelector('.mem-modal-backdrop').onclick = () => closeModal(sessionModal);
      return;
    }

    let num = 0;
    const sections = [];
    if (pendingReviews.length) {
      sections.push(`<section class="mem-session-section" data-session-section="review"><h4 class="mem-session-section-title">1 · القديم للمراجعة</h4><div class="mem-session-section-rows">${pendingReviews.map(t => taskHtml(t, num++)).join('')}</div></section>`);
    }
    if (pendingStab.length) {
      sections.push(`<section class="mem-session-section" data-session-section="stabilize"><h4 class="mem-session-section-title">2 · تثبيت القريب (منفصل عن الجديد)</h4><div class="mem-session-section-rows">${pendingStab.map(t => taskHtml(t, num++)).join('')}</div></section>`);
    }
    if (pendingNew.length) {
      sections.push(`<section class="mem-session-section" data-session-section="new"><h4 class="mem-session-section-title">3 · الحفظ الجديد</h4><div class="mem-session-section-rows">${pendingNew.map(t => taskHtml(t, num++)).join('')}</div></section>`);
    }

    const levelBanner = p.dayLevel === 'red'
      ? '<div class="mem-level-banner is-red">يوم ثقيل 🔴 — مراجعة خفيفة فقط، وبدون حفظ جديد. الاستمرار أهم من الكمية.</div>'
      : p.dayLevel === 'yellow'
        ? '<div class="mem-level-banner is-yellow">يوم متوسط 🟡 — مراجعة + تثبيت + صفحة واحدة جديدة كحد أقصى.</div>'
        : '';

    sessionModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-session-card" role="dialog" aria-modal="true"><button class="mem-modal-close" type="button">×</button><div class="mem-modal-kicker">جلسة اليوم</div><h3>مهمتك اليوم بالترتيب</h3><p class="mem-help">القديم للمراجعة ← تثبيت القريب ← معاني الصفحة ← الحفظ الجديد ← التسميع. كل مرحلة منفصلة بوضوح.</p>${levelBanner}<div class="mem-session-task-list">${sections.join('')}</div><div class="mem-session-footer">يمكنك الخروج والعودة لاحقًا؛ التقدم سيبقى محفوظًا بدون أي تراكم للغد.</div></div>`;
    document.body.appendChild(sessionModal);
    sessionModal.querySelector('.mem-modal-close').onclick = () => closeModal(sessionModal);
    sessionModal.querySelector('.mem-modal-backdrop').onclick = () => closeModal(sessionModal);

    if (opts.focusSection) {
      const targetSec = sessionModal.querySelector(`[data-session-section="${opts.focusSection}"]`);
      targetSec?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    sessionModal.querySelectorAll('.mem-session-task').forEach(row => row.querySelectorAll('[data-action]').forEach(btn => btn.onclick = async () => {
      const task = tasks.find(t => String(t.item.id || `${t.kind}:${rangeLabel(t.item)}`) === row.dataset.task);
      if (!task) return;
      const action = btn.dataset.action;
      if (action === 'record') {
        const created = recordExplicitNew(task.item, today(), { advancePlan: task.kind === 'new' && task.item.auto === true });
        if (created) {
          active.done.push(String(created.id));
          active.newSubsteps = { ...(active.newSubsteps || {}), done: true };
          active.stepsDone = { ...(active.stepsDone || {}), new: true };
          save();
          row.querySelector('.mem-task-buttons').innerHTML = '<span class="mem-done">✓ تم</span>';
          render();
          renderHomeCore();
        }
      } else if (action === 'recite') {
        openRecitation(task.item, task.kind, active, row);
      } else if (action === 'recite-new') {
        openNewRecitationModal(task.item, active, row);
      } else if (action === 'repeat') {
        if (task.kind === 'new') markNewSubstep('mushaf', true);
        closeModal(sessionModal);
        openRepetitionMode(task.item);
      } else if (action === 'open-page') {
        if (task.kind === 'new') markNewSubstep('mushaf', true);
        window.RAFIQ_RETURN_TO_SESSION = true;
        closeModal(sessionModal);
        window.RAFIQ_APP?.go?.('quran');
        window.RAFIQ_MUSHAF?.goToAyah?.(task.item.start.s, task.item.start.a, { range: task.item, select: true, scroll: true });
      } else if (action === 'meanings') {
        closeModal(sessionModal);
        openPageMeaningsModal(task.item);
      } else if (action === 'study') {
        window.RAFIQ_RETURN_TO_SESSION = true;
        closeModal(sessionModal);
        window.RAFIQ_APP?.go?.('quran');
        window.RAFIQ_MUSHAF?.goToAyah?.(task.item.start.s, task.item.start.a, { range: task.item, select: true, scroll: true });
        setTimeout(() => window.openAyahStudy?.(task.item.start.s, task.item.start.a, 'gharib'), 180);
      } else if (action === 'play') {
        if (task.kind === 'new') markNewSubstep('listen', true);
        await playRange(task.item);
      } else if (action === 'snooze') {
        snooze(task.item.id);
        active.done.push(String(task.item.id));
        save();
        row.querySelector('.mem-task-buttons').innerHTML = '<span class="mem-done">✓ تأجل للغد</span>';
        renderHomeCore();
      }
    }));
  }

  async function playRange(r) {
    const audio = document.querySelector('#quranAudio');
    if (!audio) return toast('مشغل التلاوة غير متاح هنا.');
    const p = point(r.start.s, r.start.a);
    const list = window.RAFIQ_RECITERS || [];
    const reciter = hifzReciter();
    if (!reciter) return toast('اختر قارئًا من صفحة التلاوات أولًا.');
    const url = reciter.source === 'mp3quran' ? `${reciter.server}${String(p.s).padStart(3, '0')}.mp3` : `https://everyayah.com/data/${reciter.folder}/${String(p.s).padStart(3, '0')}${String(p.a).padStart(3, '0')}.mp3`;
    const playable = await window.RAFIQ_CONTENT?.getPlayableAudio(url) || url;
    audio.src = playable; audio.currentTime = 0;
    audio.play().catch(() => toast('التلاوة تحتاج اتصالًا أو تنزيلًا مسبقًا.'));
  }

  function openRecitation(item, phase, activeSession = null, row = null) {
    const modal = document.createElement('div'); modal.className = 'mem-modal';
    const verses = expandItemPoints(item, 3000).map(p => ({ p, text: surah(p.s)?.verses?.[p.a - 1]?.text || '' }));
    const startPg = window.RAFIQ_QURAN_INDEX?.pageForAyah?.(item.start.s, item.start.a) || 1;
    modal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-recite-card" role="dialog" aria-modal="true"><button class="mem-modal-close" type="button">×</button><div class="mem-modal-kicker">التسميع</div><p class="mem-hifz-note">${esc(HIFZ_NOTE)}</p><h3>${esc(item.label || rangeLabel(item))}</h3><div class="mem-recall-state"><span>النص مخفي. استرجعه من الذاكرة أولًا ثم استمع للتصحيح.</span><span>${fmtCount(verses.length, 'ayah')} · ص ${startPg}</span></div><div class="mem-recite-hints"><button type="button" data-hint="first">إظهار أول آية</button><button type="button" data-hint="firstword">إظهار أول كلمة</button><button type="button" data-hint="all">إظهار النص</button><button type="button" data-recite-listen>استماع للتصحيح</button><button type="button" data-open-mushaf>عرض صفحة المصحف</button><button type="button" data-comfort-open>Aa القراءة المريحة</button></div><div class="mem-recite-text" id="reciteText" hidden></div><div class="recite-ayah-controls" id="reciteAyahControls"></div><div class="mem-mistakes-box"><label for="reciteMistakesInput">عدد الأخطاء بعد التسميع <small>(أكثر من 3 أخطاء يدخل قائمة الضعيف، ويخرج بعد مرتين نظيفتين متتاليتين)</small></label><div class="mem-mistakes-controls"><div class="mem-mistake-chips" role="group" aria-label="عدد الأخطاء السريع"><button type="button" class="mem-mistake-chip active" data-mistakes="0">0</button><button type="button" class="mem-mistake-chip" data-mistakes="1">1</button><button type="button" class="mem-mistake-chip" data-mistakes="2">2</button><button type="button" class="mem-mistake-chip" data-mistakes="3">3</button><button type="button" class="mem-mistake-chip" data-mistakes="4">4</button><button type="button" class="mem-mistake-chip" data-mistakes="5">5+</button></div><input id="reciteMistakesInput" type="number" min="0" max="99" value="0" inputmode="numeric" aria-label="عدد الأخطاء"><button type="button" class="btn primary" id="reciteSubmitMistakes">تسجيل التسميع</button></div></div><div class="mem-grade-grid"><button type="button" data-grade="relearn"><b>لم أتذكر</b><small>احتجت للنص أو لم أستطع الإكمال.</small></button><button type="button" data-grade="hard"><b>احتجت مساعدة</b><small>استخدمت تلميحًا أو أخطأت في أكثر من موضع.</small></button><button type="button" data-grade="good"><b>جيد</b><small>استرجاع صحيح مع تردد بسيط.</small></button><button type="button" data-grade="easy"><b>أتقنت</b><small>استرجاع كامل تقريبًا من الذاكرة.</small></button></div><p class="mem-next-preview" id="reciteNextPreview">سجّل عدد الأخطاء أو اختر تقييمك بعد التسميع.</p></div>`;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.querySelector('.mem-modal-close').onclick = close;
    modal.querySelector('.mem-modal-backdrop').onclick = close;
    modal.querySelector('[data-recite-listen]')?.addEventListener('click', () => playRange(item));
    modal.querySelector('[data-comfort-open]')?.addEventListener('click', () => window.RAFIQ_COMFORT?.open?.({ s: item.start.s, a: item.start.a, range: item, from: 'modal' }));
    modal.querySelector('[data-open-mushaf]')?.addEventListener('click', () => {
      close(); closeModal(sessionModal); window.RAFIQ_RETURN_TO_SESSION = true;
      window.RAFIQ_APP?.go?.('quran');
      window.RAFIQ_MUSHAF?.goToAyah?.(item.start.s, item.start.a, { range: item, select: true, scroll: true });
    });

    const mistakesInput = modal.querySelector('#reciteMistakesInput');
    const bumpMistakes = (delta = 1) => {
      if (!mistakesInput) return;
      const val = Math.max(0, Number(mistakesInput.value || 0) + delta);
      mistakesInput.value = String(val);
      modal.querySelectorAll('[data-mistakes]').forEach(c => c.classList.toggle('active', Number(c.dataset.mistakes) === Math.min(5, val)));
    };

    const renderAyahControls = () => {
      const box = modal.querySelector('#reciteAyahControls');
      if (!box) return;
      const shown = verses.slice(0, 20);
      box.innerHTML = shown.map(v => {
        const confs = (data.confusions || []).filter(c => Number(c.s) === v.p.s && Number(c.a) === v.p.a && c.confusedWith);
        const reds = (data.redWords || []).filter(r => Number(r.s) === v.p.s && Number(r.a) === v.p.a);
        const alertHtml = confs.map(c => {
          const otherText = surah(c.confusedWith.s)?.verses?.[c.confusedWith.a - 1]?.text || '';
          const snippet = otherText.trim().split(/\s+/).slice(0, 6).join(' ');
          return `<div class="recite-confusion-alert">⚠️ خد بالك: بتتلخبط هنا مع ﴿ ${esc(snippet)}… ﴾ (${esc(surah(c.confusedWith.s)?.name || '')} · آية ${c.confusedWith.a})</div>`;
        }).join('') + (reds.length ? `<div class="recite-redword-note">🔴 كلمات معلمة من خطأ سابق (${reds.map(r => esc(r.wordText)).join(' · ')})</div>` : '');
        return `<div class="recite-ayah-ctrl-row">
          <div class="recite-ayah-ctrl-meta">
            <span>${esc(surah(v.p.s)?.name || '')} · آية ${v.p.a}</span>
            <button type="button" class="btn recite-confuse-btn" data-confuse-ayah="${v.p.s}:${v.p.a}">اتلخبطت هنا</button>
          </div>
          ${alertHtml}
        </div>`;
      }).join('');

      box.querySelectorAll('[data-confuse-ayah]').forEach(btn => {
        btn.onclick = () => {
          const [cs, ca] = btn.dataset.confuseAyah.split(':').map(Number);
          openConfusionQuickModal({
            s: cs,
            a: ca,
            onDone: () => {
              bumpMistakes(1);
              renderAyahControls();
            }
          });
        };
      });
    };
    renderAyahControls();
    // المرحلة 9: «سمّع وسجّل» بس (js/tasmee.js؛ التسميع الآلي 9ب اتشال 29 نوفمبر). الغلطات بتدخل في نفس العداد والكلمات الحمرا.
    window.RAFIQ_TASMEE?.attach(modal.querySelector('.mem-recite-card'), { range: item, onMistakes: d => bumpMistakes(d), onChange: renderAyahControls });

    const text = modal.querySelector('#reciteText');
    const renderRevealedVerses = (targetVerses) => {
      const redMap = new Set((data.redWords || []).map(r => `${r.s}:${r.a}:${r.wordIdx}`));
      text.innerHTML = targetVerses.map(v => {
        const words = String(v.text || '').trim().split(/\s+/).filter(Boolean);
        const wordsHtml = words.map((w, wi) => {
          const wIdx = wi + 1;
          const isRed = redMap.has(`${v.p.s}:${v.p.a}:${wIdx}`);
          return `<span class="recite-word-pick ${isRed ? 'is-red' : ''}" data-pick-red="${v.p.s}:${v.p.a}:${wIdx}" data-wtext="${esc(w)}" title="اضغط لتعليم الكلمة الغلط بالأحمر">${esc(w)}</span>`;
        }).join(' ');
        return `<p><span class="recite-ayah-num">${v.p.a}</span> ${wordsHtml}</p>`;
      }).join('');
      text.querySelectorAll('[data-pick-red]').forEach(el => {
        el.onclick = () => {
          const [rs, ra, wi] = el.dataset.pickRed.split(':').map(Number);
          const existing = (data.redWords || []).find(r => Number(r.s) === rs && Number(r.a) === ra && Number(r.wordIdx) === wi);
          if (existing) {
            removeRedWord(existing.id);
            el.classList.remove('is-red');
          } else {
            addRedWord({ s: rs, a: ra, wordIdx: wi, wordText: el.dataset.wtext || el.textContent });
            el.classList.add('is-red');
            bumpMistakes(1);
          }
          renderAyahControls();
        };
      });
    };

    modal.querySelectorAll('[data-hint]').forEach(b => b.onclick = () => {
      const h = b.dataset.hint;
      text.hidden = false;
      if (h === 'first') text.innerHTML = `<p>${esc(verses[0]?.text || '')}</p>`;
      else if (h === 'firstword') {
        const first = (verses[0]?.text || '').trim().split(/\s+/)[0] || '';
        text.innerHTML = `<p>${esc(first)} …</p>`;
      } else {
        renderRevealedVerses(verses);
      }
    });

    modal.querySelectorAll('[data-mistakes]').forEach(chip => {
      chip.onclick = () => {
        if (mistakesInput) mistakesInput.value = chip.dataset.mistakes;
        modal.querySelectorAll('[data-mistakes]').forEach(c => c.classList.toggle('active', c === chip));
      };
    });

    const finishWith = (gradeVal, mistakesVal) => {
      const m = Math.max(0, Number(mistakesVal || 0));
      let result = null;
      if (phase === 'queue' || phase === 'weak' || item.queueItem) {
        result = completeQueueReview(item, gradeVal, m, today(), phase === 'weak' || item.queueRole === 'weak' ? 'weak' : 'queue');
      } else if (phase === 'weekly') {
        result = gradeWeeklyTask(item, gradeVal, today(), m);
      } else {
        result = grade(item.id, gradeVal, today(), m);
      }
      if (result) {
        if (activeSession) {
          activeSession.done = activeSession.done || [];
          if (!activeSession.done.includes(String(item.id))) activeSession.done.push(String(item.id));
          save();
        }
        modal.querySelector('#reciteNextPreview').textContent = `${result.next}`;
        setTimeout(() => {
          close();
          if (row) row.querySelector('.mem-task-buttons').innerHTML = '<span class="mem-done">✓ تم</span>';
          render();
          renderHomeCore();
        }, 700);
      }
    };

    modal.querySelector('#reciteSubmitMistakes')?.addEventListener('click', () => {
      const m = Math.max(0, Number(mistakesInput?.value || 0));
      const derived = m === 0 ? 'easy' : m <= 3 ? 'good' : m <= 6 ? 'hard' : 'relearn';
      finishWith(derived, m);
    });

    modal.querySelectorAll('[data-grade]').forEach(b => b.onclick = () => {
      const m = Math.max(0, Number(mistakesInput?.value || 0));
      finishWith(b.dataset.grade, m);
    });
  }

  function setInput(id, v) { const e = $(id); if (e) e.value = String(v ?? ''); }
  function syncPlanIndexUi(u) {
    const idx = $('#planStartIndex'); if (idx) idx.max = String(unitMax(u));
    const lab = $('#planStartUnitLabel'); const t = lab && [...lab.childNodes].find(n => n.nodeType === 3);
    if (t) t.textContent = `رقم ${u === 'surah' ? 'السورة' : u === 'page' ? 'الصفحة' : 'الجزء'} للبداية`;
  }
  function populateSurahs(select) { if (!select || !quran.length) return; select.innerHTML = quran.map(s => `<option value="${s.s}">\u2066${s.s}.\u2069 ${esc(s.name)}</option>`).join(''); }
  function setWeeklyReviewConfig({ enabled = true, distribution = 'smart' } = {}) {
    const d = ['smart', 'ayahs', 'pages', 'surahs'].includes(distribution) ? distribution : 'smart';
    data.plan.weeklyReview = { enabled: enabled !== false, days: 7, distribution: d };
    save(); render(); renderHomeCore();
    toast(enabled === false ? 'تم إيقاف المراجعة الأسبوعية للمحفوظ السابق.' : `تم ضبط المراجعة الأسبوعية: ${d === 'smart' ? 'توزيع ذكي' : d === 'ayahs' ? 'آيات متقاربة' : d === 'pages' ? 'صفحات' : 'حسب السور'}.`);
  }
  function gradeWeeklyTask(task, gradeVal, key = today(), mistakes = null) {
    const ids = [...(task.sourceIds || [])];
    ids.forEach(id => {
      const item = allItems().find(i => i.id === id);
      if (!item) return;
      item.history = item.history || [];
      item.history.push({ key, grade: gradeVal, mistakes: mistakes != null ? Number(mistakes) : undefined, phase: 'weekly' });
      if (gradeVal === 'relearn') item.lapses = (Number(item.lapses) || 0) + 1;
    });
    if (mistakes != null) evaluateWeakList(task, mistakes, key);
    save();
    return { next: 'المراجعة الأسبوعية القادمة ستكون في موعد الدورة التالية.' };
  }

  function setReviewMode(mode) {
    const m = REVIEW_MODES.includes(mode) ? mode : 'queue';
    data.plan.reviewMode = m;
    if (m === 'queue') ensureQueueSynced();
    for (const item of data.items || []) {
      if (item.phase !== 'review') continue;
      item.mode = m;
      const last = String(item.history?.at(-1)?.key || item.createdKey || today());
      const days = m === 'weekly' ? 7 : Math.max(1, Number(item.interval || 7));
      item.dueKey = addDays(last, days);
    }
    for (const item of data.priorRanges || []) item.mode = m;
    save(); render();
    const label = m === 'queue' ? 'تم اختيار طابور المراجعة (وقفت عند).' : m === 'weekly' ? 'تم اختيار المراجعة الأسبوعية.' : 'تم اختيار المراجعة المتباعدة.';
    toast(label);
  }

  function addGoal(range) {
    if (!range) return; data.plan.goals = data.plan.goals || [];
    if (data.plan.goals.some(g => overlap(g, range))) { toast('هذا الهدف يتداخل مع هدف موجود بالفعل.'); return null; }
    data.plan.goals.push({ start: clone(range.start), end: clone(range.end) });
    if (data.plan.goals.length === 1) { data.plan.activeGoalIndex = 0; data.plan.goalCursor = clone(range.start); }
    data.plan.enabled = true; data.plan.autoEnabled = true; data.plan.mode = 'goal';
    toast(`تمت إضافة الهدف: ${rangeLabel(range)}`); save(); render(); renderHomeCore(); return range;
  }
  function removeGoal(index) {
    const goals = goalList(); if (index < 0 || index >= goals.length) return;
    goals.splice(index, 1);
    if (!goals.length) { data.plan.activeGoalIndex = 0; data.plan.goalCursor = null; }
    else { data.plan.activeGoalIndex = Math.min(Number(data.plan.activeGoalIndex || 0), goals.length - 1); const g = goals[data.plan.activeGoalIndex]; data.plan.goalCursor = clone(g.start); }
    save(); render(); renderHomeCore(); toast('تم حذف الهدف.');
  }

  async function savePlan() {
    const unit = PLAN_UNITS.includes($('#planUnit')?.value) ? $('#planUnit').value : 'ayahs';
    const amount = normPlanAmount(unit, $('#planAmount')?.value || 1);
    const selectedReviewMode = document.querySelector('input[name="planReviewMode"]:checked')?.value || data.plan.reviewMode || 'queue';
    const yellowNewPages = Math.max(1, Math.min(5, Number($('#planYellowNewPages')?.value || data.plan.yellowNewPages || 1)));
    data.plan = {
      ...data.plan,
      enabled: true,
      mode: hasGoal() ? 'goal' : 'rate',
      unit,
      amount,
      startSurah: Number($('#planStartSurah')?.value || 1),
      startAyah: Number($('#planStartAyah')?.value || 1),
      startIndex: Number($('#planStartIndex')?.value || 1),
      cursor: data.plan.cursor || null,
      reviewMode: REVIEW_MODES.includes(selectedReviewMode) ? selectedReviewMode : 'queue',
      stabilizationDays: Math.max(1, Math.min(30, Number($('#planStabilizationDays')?.value || data.plan.stabilizationDays || 7))),
      yellowNewPages
    };
    setReviewMode(data.plan.reviewMode);
    const resolved = await resolvePlanRange();
    if (!resolved && !hasGoal() && unit === 'page') {
      toast('تم حفظ المعدل، لكن فهرس الصفحات غير متاح الآن.');
      render(); renderHomeCore(); return;
    }
    toast(hasGoal() ? `تم تحديث المعدل اليومي لخطة أهدافك: ${amount} ${unitNoun(unit)} يوميًا.` : `تم حفظ المعدل اليومي: ${amount} ${unitNoun(unit)} يوميًا.`);
    render(); renderHomeCore();
  }

  function renderPlanInputs() {
    const p = data.plan, unitSelect = $('#planUnit'); if (!unitSelect) return;
    unitSelect.value = p.unit || 'ayahs';
    setInput('#planAmount', p.amount || 5);
    populateSurahs($('#planStartSurah'));
    setInput('#planStartSurah', p.startSurah || 1);
    setInput('#planStartAyah', p.startAyah || 1);
    setInput('#planStartIndex', p.startIndex || 1);
    const ayahFieldsEl = $('#planAyahFields'); if (ayahFieldsEl) ayahFieldsEl.hidden = p.unit !== 'ayahs';
    const indexFieldsEl = $('#planIndexFields'); if (indexFieldsEl) indexFieldsEl.hidden = p.unit === 'ayahs';
    syncPlanIndexUi(p.unit || 'ayahs');
    const idx = $('#planStartIndex'); if (idx) { idx.max = String(unitMax(p.unit)); idx.min = '1'; }
    const explain = $('#planStartExplain'); const hasGoalsNow = hasGoal();
    if (explain) explain.textContent = hasGoalsNow ? 'لديك أهداف؛ لذلك ينتقل الحفظ بينها تلقائيًا بالترتيب.' : 'حدد من أين يبدأ أول مقدار يومي.';
    const startBlock = $('.plan-start-block'); if (startBlock) startBlock.hidden = hasGoalsNow;
    if ($('#planReviewModeQueue')) $('#planReviewModeQueue').checked = p.reviewMode === 'queue';
    if ($('#planReviewModeWeekly')) $('#planReviewModeWeekly').checked = p.reviewMode === 'weekly';
    if ($('#planReviewModeSpaced')) $('#planReviewModeSpaced').checked = p.reviewMode === 'spaced';
    if ($('#planStabilizationDays')) $('#planStabilizationDays').value = p.stabilizationDays || 7;
    if ($('#planYellowNewPages')) $('#planYellowNewPages').value = p.yellowNewPages || 1;
    if ($('#queueSplitDays')) $('#queueSplitDays').value = p.reviewCycleDays || 7;
    if ($('#weeklyReviewDistribution')) $('#weeklyReviewDistribution').value = p.weeklyReview?.distribution || 'smart';
    const wdb2 = $('#weeklyDistributionSection'); if (wdb2) wdb2.hidden = p.reviewMode !== 'weekly';
    const qm = $('#queueManagerSection'); if (qm) qm.hidden = p.reviewMode !== 'queue';
  }

  function renderQueueManager() {
    const box = $('#queueManagerBody'); if (!box) return;
    ensureQueueSynced();
    const rq = data.reviewQueue || clone(DEFAULT.reviewQueue);
    const segs = rq.segments || [];
    const weakIds = new Set((rq.weakList || []).map(w => w.segmentId));
    const pIdx = segs.length ? Math.min(Math.max(0, Number(rq.pointerIdx || 0)), segs.length - 1) : 0;
    const curSeg = segs[pIdx];
    const hasUndo = !!rq.lastAction;

    const pointerBanner = curSeg
      ? `<div class="queue-pointer-banner">
           <div><small>مؤشر «وقفت عند»</small><strong>${esc(curSeg.label || rangeLabel(curSeg))}</strong><span>مقطع ${pIdx + 1} من ${segs.length}${rq.postponedKey === today() ? ' · مؤجل اليوم (لا تراكم غدًا)' : ''}</span></div>
           <div class="queue-pointer-actions">
             <button type="button" class="btn" id="queuePostponeBtn">تأجيل اليوم</button>
             <button type="button" class="btn" id="queueUndoBtn" ${hasUndo ? '' : 'disabled'}>تراجع عن آخر تسجيل</button>
           </div>
         </div>`
      : `<div class="mem-empty">لم تدخل مقاطع في طابور المراجعة بعد. أضف محفوظًا سابقًا أو أتمّ تثبيت 7 جلسات لأي حفظ جديد.</div>`;

    const segRows = segs.length
      ? segs.map((s, i) => {
          const isPtr = i === pIdx;
          const isWeak = weakIds.has(s.id);
          return `<article class="queue-segment-row ${isPtr ? 'is-pointer' : ''} ${isWeak ? 'is-weak' : ''}" data-seg-id="${esc(s.id)}">
            <div class="queue-seg-meta">
              <span class="queue-seg-num">${i + 1}</span>
              <div>
                <strong>${esc(s.label || rangeLabel(s))}</strong>
                <div class="queue-seg-badges">
                  ${isPtr ? '<span class="queue-pointer-badge">وقفت عند ←</span>' : ''}
                  ${isWeak ? '<span class="queue-weak-badge">في قائمة الضعيف</span>' : ''}
                </div>
              </div>
            </div>
            <div class="queue-seg-actions">
              ${isPtr ? '' : `<button type="button" class="btn" data-qact="pointer">وقفت عند هنا</button>`}
              <button type="button" class="btn" data-qact="up" ${i === 0 ? 'disabled' : ''} aria-label="أعلى">↑</button>
              <button type="button" class="btn" data-qact="down" ${i === segs.length - 1 ? 'disabled' : ''} aria-label="أسفل">↓</button>
              <button type="button" class="btn" data-qact="split">تقسيم</button>
              <button type="button" class="btn" data-qact="edit">تعديل</button>
              <button type="button" class="btn" data-qact="${isWeak ? 'unweak' : 'weak'}">${isWeak ? 'إزالة من الضعيف' : 'أضف للضعيف'}</button>
            </div>
          </article>`;
        }).join('')
      : '';

    box.innerHTML = `${pointerBanner}<div class="queue-segment-list">${segRows}</div>`;
    box.querySelector('#queuePostponeBtn')?.addEventListener('click', () => postponeTodayReview());
    box.querySelector('#queueUndoBtn')?.addEventListener('click', () => undoLastQueueAction());
    box.querySelectorAll('.queue-segment-row').forEach(row => {
      const segId = row.dataset.segId;
      const seg = segs.find(x => x.id === segId);
      row.querySelectorAll('[data-qact]').forEach(btn => {
        btn.onclick = () => {
          const act = btn.dataset.qact;
          const i = segs.findIndex(x => x.id === segId);
          if (act === 'pointer') setQueuePointer(i);
          else if (act === 'up') moveQueueSegment(segId, -1);
          else if (act === 'down') moveQueueSegment(segId, 1);
          else if (act === 'split') splitQueueSegment(segId);
          else if (act === 'edit' && seg) openRangePicker({ title: 'تعديل مقطع الطابور', mode: 'segment', onDone: r => { if (r) editQueueSegment(segId, r); } });
          else if (act === 'weak' && seg) { addToWeakList(seg, null, today(), true); toast('أُضيف المقطع إلى قائمة الضعيف.'); }
          else if (act === 'unweak') removeFromWeakList(segId);
        };
      });
    });
  }

  // خريطة المصحف (المرحلة 3.5): اللون بيتحسب من بيانات المراجعة الموجودة بس (آخر مراجعة + غلطاتها + قايمة الضعيف)، من غير أي تقييم جديد.
  function getMushafMapData() {
    const idxApi = window.RAFIQ_QURAN_INDEX;
    const bounds = idxApi?.PAGE_BOUNDS || [];
    const k = today();
    const cycleDays = Math.max(1, Number(data.plan?.reviewCycleDays || 7));
    const staleAfter = cycleDays * 2;
    const segs = data.reviewQueue?.segments || [];
    const items = allItems().filter(r => r?.start && r?.end);
    // آخر مراجعة مسجلة لكل مقطع في الطابور (من سجل الجلسات)
    const lastBySeg = new Map();
    for (const h of (data.history || [])) {
      if (h?.type !== 'review' || !h.itemId || !h.key) continue;
      const prev = lastBySeg.get(h.itemId);
      if (!prev || diffDays(prev.key, h.key) >= 0) lastBySeg.set(h.itemId, { key: h.key, mistakes: h.mistakes != null ? Number(h.mistakes) : null, grade: h.grade || null });
    }
    const weakIds = new Set((data.reviewQueue?.weakList || []).map(w => w.segmentId));
    const weakRanges = [...segs, ...items].filter(r => weakIds.has(r.id));
    const ptIn = (pt, r) => cmp(pt, r.start) >= 0 && cmp(pt, r.end) <= 0;
    const touches = (r, pr) => (Array.isArray(r.ranges) && r.ranges.length) ? r.ranges.some(sub => overlap(sub, pr)) : overlap(r, pr);
    const pages = [];
    for (let p = 1; p <= 604; p++) {
      const b = bounds[p - 1];
      if (!b) continue;
      const pr = { start: { s: b[0], a: b[1] }, end: { s: b[2], a: b[3] } };
      const hitItems = items.filter(r => touches(r, pr));
      const hitSegs = segs.filter(r => touches(r, pr));
      const memorized = hitItems.length > 0 || hitSegs.length > 0;
      const reds = (data.redWords || []).filter(r => ptIn({ s: Number(r.s), a: Number(r.a) }, pr));
      const confs = (data.confusions || []).filter(c => ptIn({ s: Number(c.s), a: Number(c.a) }, pr));
      const inWeak = weakRanges.some(r => touches(r, pr));
      let last = null;
      const consider = (h) => {
        if (!h?.key) return;
        if (!last || diffDays(last.key, h.key) > 0) last = { key: h.key, mistakes: h.mistakes != null ? Number(h.mistakes) : null, grade: h.grade || null };
      };
      hitSegs.forEach(sg => consider(lastBySeg.get(sg.id)));
      let isStabilizing = false;
      for (const it of hitItems) {
        if (it.phase === 'stabilizing' || it.phase === 'new') isStabilizing = true;
        // مراجعات الطابور بتتسجل على المقطع نفسه؛ هنا بناخد بس سجل المقاطع اللي مش في الطابور (تثبيت/مراجعة متباعدة)
        [...(it.stabilizationHistory || []), ...(it.history || [])].filter(h => h.phase !== 'queue').forEach(consider);
      }
      let status = 'unmem';
      if (memorized) {
        const ageDays = last ? diffDays(last.key, k) : 0;
        if (inWeak) status = 'red';
        else if (isStabilizing || (last?.mistakes > 0) || last?.grade === 'relearn' || reds.length || confs.length || (last && ageDays > staleAfter)) status = 'yellow';
        else status = 'green';
      }
      pages.push({
        page: p, start: pr.start, end: pr.end,
        juz: idxApi?.juzForAyah?.(b[0], b[1]) || 1,
        surahName: surah(b[0])?.name || `سورة ${b[0]}`,
        status, isStabilizing,
        lastReviewKey: last?.key || null,
        lastMistakes: last?.mistakes ?? null,
        redCount: reds.length, confCount: confs.length, inWeak
      });
    }
    return pages;
  }

  let selectedMapPage = null;
  function renderMushafProgressMap({ force = false } = {}) {
    const host = $('#mushafMapSection');
    if (!host) return;
    // الخريطة بتترسم بس لما صفحة «تقدّمي» تكون مفتوحة، عشان ماتتقّلش باقي التطبيق على الموبايلات الضعيفة
    if (!force && document.body?.dataset?.view !== 'progress') { host.dataset.dirty = '1'; return; }
    host.dataset.dirty = '';
    const pages = getMushafMapData();
    if (!pages.length) return;
    const counts = { green: 0, yellow: 0, red: 0, unmem: 0 };
    pages.forEach(pg => { counts[pg.status] = (counts[pg.status] || 0) + 1; });
    const juzFilter = Number($('#mushafMapJuzFilter')?.value || 0);
    const statusLabel = { green: '🟢 ثابتة', yellow: '🟡 بتضعف أو لسه بتتثبت', red: '🔴 في قايمة الضعيف', unmem: '⚪ لسه ما اتحفظتش' };
    const statusShort = s => s === 'green' ? '🟢' : s === 'yellow' ? '🟡' : s === 'red' ? '🔴' : '';

    host.innerHTML = `
      <div class="chart-head">
        <div>
          <h3>خريطة المصحف (604 صفحة)</h3>
          <p>دوس على أي صفحة تشوف آخر مراجعة وغلطاتها، وتراجعها على طول.</p>
        </div>
        <select id="mushafMapJuzFilter" aria-label="تصفية حسب الجزء">
          <option value="0" ${juzFilter === 0 ? 'selected' : ''}>كل المصحف (604)</option>
          ${Array.from({ length: 30 }, (_, i) => `<option value="${i + 1}" ${juzFilter === i + 1 ? 'selected' : ''}>الجزء ${i + 1}</option>`).join('')}
        </select>
      </div>
      <div class="mushaf-map-legend">
        <span>🟢 ثابتة: <b>${counts.green}</b></span>
        <span>🟡 بتضعف أو لسه بتتثبت: <b>${counts.yellow}</b></span>
        <span>🔴 في قايمة الضعيف: <b>${counts.red}</b></span>
        <span>⚪ لسه ما اتحفظتش: <b>${counts.unmem}</b></span>
      </div>
      <div class="mushaf-map-grid" id="mushafMapGrid">
        ${pages.filter(pg => !juzFilter || pg.juz === juzFilter).map(pg => `
          <button type="button" class="mushaf-map-cell is-${pg.status} ${selectedMapPage === pg.page ? 'is-selected' : ''}" data-map-page="${pg.page}" title="صفحة ${pg.page} · ${esc(pg.surahName)} · ${statusLabel[pg.status]}">
            <span>${pg.page}</span>${statusShort(pg.status) ? `<i aria-hidden="true">${statusShort(pg.status)}</i>` : ''}
          </button>`).join('')}
      </div>
      <div class="mushaf-map-detail" id="mushafMapDetail" ${selectedMapPage ? '' : 'hidden'}></div>`;

    const drawDetail = (pgNo) => {
      const box = host.querySelector('#mushafMapDetail');
      const info = pages.find(x => x.page === pgNo);
      if (!box || !info) return;
      selectedMapPage = pgNo;
      host.querySelectorAll('.mushaf-map-cell.is-selected').forEach(el => el.classList.remove('is-selected'));
      host.querySelector(`.mushaf-map-cell[data-map-page="${pgNo}"]`)?.classList.add('is-selected');
      box.hidden = false;
      const lastStr = info.lastReviewKey
        ? fmtDate(info.lastReviewKey, { day: 'numeric', month: 'long', year: 'numeric' })
        : (info.status === 'unmem' ? 'لسه ما اتحفظتش' : (info.isStabilizing ? 'لسه في التثبيت' : 'مفيش مراجعة متسجلة لسه'));
      box.innerHTML = `
        <div class="mushaf-map-detail-head">
          <div>
            <strong>صفحة ${info.page} · ${esc(rangeLabel({ start: info.start, end: info.end }))}</strong>
            <small>الجزء ${info.juz} · ${statusLabel[info.status]}</small>
          </div>
          <div class="mushaf-map-detail-actions">
            <button type="button" class="btn primary" id="mushafMapReviewNowBtn">راجعها دلوقتي</button>
            <button type="button" class="btn" id="mushafMapOpenPageBtn">افتح الصفحة</button>
          </div>
        </div>
        <div class="mushaf-map-detail-meta">
          <span>آخر مراجعة: <b>${esc(lastStr)}</b></span>
          <span>غلطات آخر مراجعة: <b>${info.lastMistakes == null ? '—' : fmtCount(info.lastMistakes, 'mistake')}</b>${info.redCount ? ` · كلمات حمراء: ${info.redCount}` : ''}${info.confCount ? ` · لخبطات: ${info.confCount}` : ''}</span>
        </div>`;
      box.querySelector('#mushafMapReviewNowBtn').onclick = () => {
        openRecitation({ id: `map-page-${info.page}`, start: clone(info.start), end: clone(info.end), label: `صفحة ${info.page}` }, 'review');
      };
      box.querySelector('#mushafMapOpenPageBtn').onclick = () => {
        window.RAFIQ_APP?.go?.('quran');
        setTimeout(() => window.RAFIQ_MUSHAF?.goToPage?.(info.page, { scroll: true }), 180);
      };
    };

    if (selectedMapPage) drawDetail(selectedMapPage);
    host.querySelector('#mushafMapJuzFilter')?.addEventListener('change', () => {
      selectedMapPage = null;
      renderMushafProgressMap();
    });
    host.querySelectorAll('[data-map-page]').forEach(btn => {
      btn.onclick = () => drawDetail(Number(btn.dataset.mapPage));
    });
  }

  function render() {
    renderMushafProgressMap();
    const host = $('#memCoreHost'); if (!host) return;
    renderPlanInputs(); renderGoalList(); renderQueueManager();
    buildPlanForDay().then(async p => {
      const todayNew = p.dayLevel === 'red' ? 'متوقف اليوم (يوم ثقيل)' : (p.newRanges?.length ? p.newRanges.map(rangeLabel).join(' + ') : '—');
      let tomorrowText = 'لا توجد مهمة حفظ جديدة بعد';
      if (p.newRanges?.length) {
        const lastRange = p.newRanges[p.newRanges.length - 1];
        if (data.plan.unit === 'ayahs' && data.plan.enabled && data.plan.autoEnabled !== false) {
          const nextStart = nextAfterRange(lastRange);
          const sa = nextStart ? surah(nextStart.s) : null;
          tomorrowText = sa ? `غدًا: يبدأ من ${sa.name} · آية ${nextStart.a}` : 'غدًا: خطتك مكتملة بحمد الله ✓';
        } else if (data.plan.enabled && data.plan.autoEnabled !== false) {
          tomorrowText = `غدًا: يكمل رفيق القرآن من حيث توقفت (${data.plan.unit === 'page' ? 'الصفحة' : data.plan.unit === 'surah' ? 'السورة' : 'الجزء'} التالي تلقائيًا)`;
        } else {
          tomorrowText = 'الخطة التلقائية متوقفة؛ أضف مهمة يدوية لغدٍ من هنا.';
        }
      }
      setText('#memNewToday', todayNew);
      setText('#memNewDesc', p.manualCount ? 'اختيارك لليوم' : 'خطة تلقائية من الهدف والمعدل اليومي');
      setText('#memStabilizeToday', rangeSummary(p.stabilizing));
      setText('#memReviewToday', rangeSummary(p.reviews));
      // Never show debt accumulation guilt
      setText('#memBacklog', '');
      setText('#memTomorrow', tomorrowText);

      const AR = window.RAFIQ_AR || { num: n => String(n), count: (n, u) => `${n} ${u}`, ratio: (a, b) => `\u2066${a} / ${b}\u2069` };
      setText('#memPlanSummary', planSummary());
      const dt = $('#memDailyTasks');
      const todays = Array.isArray(data.dailyTasks?.[today()]) ? data.dailyTasks[today()] : [];
      const todaysReviews = Array.isArray(data.dailyReviews?.[today()]) ? data.dailyReviews[today()] : [];
      if (dt) {
        const rows = [...todays.map(x => ({ kind: 'حفظ', cls: 'new', label: rangeLabel(x.range || x), id: x.id })), ...todaysReviews.map(x => ({ kind: 'مراجعة', cls: 'review', label: rangeLabel(x.range || x), id: x.id }))];
        dt.innerHTML = rows.length ? rows.map(x => `<article class="daily-task-row ${x.cls}"><span><b>${x.kind}</b> ${esc(x.label)}</span><button type="button" class="btn" data-remove-${x.cls}="${x.id}">حذف</button></article>`).join('') : '<div class="daily-task-empty">لم تضف مهمة يدوية اليوم.</div>';
        dt.querySelectorAll('[data-remove-new]').forEach(b => b.onclick = () => removeDailyTask(b.dataset.removeNew));
        dt.querySelectorAll('[data-remove-review]').forEach(b => b.onclick = () => removeDailyReview(b.dataset.removeReview));
      }
      const pf = $('#planForecastBox');
      const fc = await forecast();
      window.RAFIQ_MEM_FORECAST = fc || null;
      if (pf) {
        const unitKey = { ayahs: 'ayah', page: 'page', juz: 'juz', surah: 'surah' }[data.plan.unit] || 'ayah';
        const g = goalProgress();
        pf.innerHTML = fc
          ? `<div><strong>${g.goals > 1 ? `إجمالي ${AR.count(g.goals, 'goal')} · ` : ''}متبقي ${AR.count(fc.remaining, 'ayah')}</strong><span>${AR.count(data.plan.amount, unitKey)} يوميًا · تقدير الوصول ${fc.finish.toLocaleDateString('ar-EG', { numberingSystem: 'latn', day: 'numeric', month: 'long', year: 'numeric' })}</span></div><b>${fc.percent}%</b>`
          : `<div><strong>${data.plan.enabled ? 'المعدل اليومي محفوظ' : 'الخطة التلقائية متوقفة'}</strong><span>${hasGoal() ? `الهدف الحالي: ${esc(rangeLabel(currentGoal().range))}. أضف أهدافًا أخرى متى شئت.` : `ابدأ بإضافة هدف أو اكتفِ بمعدل يومي يبدأ من نقطة البداية التي تحددها.`}</span></div>`;
      }
      setText('#memReturnNote', isPlanPaused() ? 'مرحبًا بعودتك. تستأنف من حيث وقفت بهدوء ومن غير أي ديون متراكمة.' : '');
      if ($('#weeklyReviewPreview')) {
        const weekly = await buildWeeklyReviewAssignments();
        const rows = Array.from({ length: 7 }, (_, i) => {
          const k = addDays(today(), i), rs = weekly[k] || [];
          return `<div class="weekly-day"><b>${i === 0 ? 'اليوم' : weekdayName(k)}</b><span>${rs.length ? rs.map(r => esc(rangeLabel(r))).join(' · ') : '—'}</span></div>`;
        }).join('');
        $('#weeklyReviewPreview').innerHTML = `<div class="weekly-preview-grid">${rows}</div>`;
      }
      const counts = allItems().reduce((acc, i) => {
        acc.total += rangeCount(i);
        if (i.phase === 'stabilizing') acc.active++;
        if (i.phase === 'review' && i.dueKey && diffDays(i.dueKey, today()) >= 0) acc.due++;
        return acc;
      }, { total: 0, active: 0, due: 0 });
      const dueShown = data.plan.reviewMode === 'queue' ? p.reviews.length : counts.due;
      setText('#memSavedCount', AR.count(counts.total, 'ayah'));
      setText('#memSavedCount2', AR.count(counts.total, 'ayah'));
      setText('#memActiveCount', `${AR.count(counts.active, 'section')} تحت التثبيت`);
      setText('#memDueCount', `${AR.count(dueShown, 'section')} مستحقة`);
      setText('#memWeakCount', `${AR.count(activeWeak().length, 'section')} في قائمة الضعيف`);
      renderWeek(); renderUpcoming(); renderWeak(); renderSaved(); renderGaps(); renderHistory();
    });
  }

  function setText(id, v) { const e = $(id); if (e) e.textContent = v; }
  function planSummary() {
    const AR = window.RAFIQ_AR || { count: (n, u) => `${n} ${u}` };
    const p = data.plan; const rate = `${p.amount} ${unitNoun(p.unit)} يوميًا`; const g = goalProgress();
    if (g) return `${AR.count(g.goals, 'goal')} · ${rate} · ${AR.count(g.remaining, 'ayah')} متبقية`;
    return `معدل يومي · ${rate}`;
  }

  async function renderWeek() {
    const AR = window.RAFIQ_AR || { count: (n, u) => `${n} ${u}` };
    const box = $('#memWeekGrid'); if (!box) return;
    const arr = [];
    const todayP = await buildPlanForDay(today());
    for (let i = 0; i < 7; i++) {
      const k = addDays(today(), i);
      const rangeText = i === 0 ? (todayP.newRanges?.length ? todayP.newRanges.map(r => esc(rangeLabel(r))).join(' + ') : '—') : (todayP.newRanges?.length ? 'يُحسب تلقائيًا حسب تقدمك' : '—');
      const p = i === 0 ? todayP : await buildPlanForDay(k);
      arr.push(`<article class="mem-week-card ${i === 0 ? 'today' : ''}"><header><b>${i === 0 ? 'اليوم' : i === 1 ? 'غدًا' : weekdayName(k)}</b><span>${humanDate(k)}</span></header><div><small>حفظ جديد</small><strong>${rangeText}</strong></div><div><small>تثبيت</small><strong>${p.stabilizing.length ? AR.count(p.stabilizing.reduce((n, x) => n + rangeCount(x), 0), 'ayah') : '—'}</strong></div><div><small>مراجعة</small><strong>${p.reviews.length ? AR.count(p.reviews.reduce((n, x) => n + rangeCount(x), 0), 'ayah') : '—'}</strong></div></article>`);
    }
    box.innerHTML = arr.join('');
  }
  function renderUpcoming() {
    const AR = window.RAFIQ_AR || { count: (n, u) => `${n} ${u}`, ratio: (a, b) => `\u2066${a} / ${b}\u2069` };
    const box = $('#memUpcomingList'); if (!box) return;
    const rows = allItems().filter(i => i.phase === 'stabilizing' || i.phase === 'review').sort((a, b) => String((a.dueKey || '')).localeCompare(String(b.dueKey || ''))).slice(0, 8);
    box.innerHTML = rows.length ? rows.map(i => {
      const doneStab = (new Set((i.stabilizationHistory || []).map(x => x.key))).size, totalStab = Number(data.plan.stabilizationDays || 7), remStab = Math.max(0, totalStab - doneStab);
      return `<article><b>${esc(rangeLabel(i))}</b><span>${i.phase === 'stabilizing' ? `تثبيت ${AR.ratio(doneStab, totalStab)} · باقي ${AR.count(remStab, 'session')}` : formatNext(i)}</span></article>`;
    }).join('') : `<div class="mem-empty">لا توجد مواعيد مؤجلة حاليًا.</div>`;
  }
  function renderWeak() {
    const box = $('#memWeakList'); if (!box) return;
    const rows = activeWeak();
    box.innerHTML = rows.length ? rows.map(i => {
      const statusText = i.isQueueWeak
        ? `مراجعات متقنة متتالية: ${i.cleanCount || 0} / 2 · آخر أخطاء: ${i.lastMistakes || 0}`
        : `${Number(i.lapses || 0)} مرات إعادة تثبيت · صعوبة ${Math.round(Number(i.difficulty || 5)) / 10}`;
      return `<article class="mem-range-row"><div><strong>${esc(i.label || rangeLabel(i))}</strong><small>${statusText}</small></div><div class="mem-weak-row-actions"><button class="btn" data-weak="${esc(i.id)}">سمّع الآن</button>${i.isQueueWeak ? `<button class="btn" data-remove-weak="${esc(i.id)}">إزالة</button>` : ''}</div></article>`;
    }).join('') : `<div class="mem-empty">قائمة الضعيف فارغة حاليًا.</div>`;
    box.querySelectorAll('[data-weak]').forEach(b => b.onclick = () => {
      const seg = (data.reviewQueue?.segments || []).find(x => x.id === b.dataset.weak);
      if (seg) { openRecitation({ ...seg, queueItem: true, queueRole: 'weak' }, 'weak'); return; }
      const i = allItems().find(x => x.id === b.dataset.weak);
      if (i) openRecitation(i, 'review');
    });
    box.querySelectorAll('[data-remove-weak]').forEach(b => b.onclick = () => removeFromWeakList(b.dataset.removeWeak));
  }
  function renderSaved() {
    const box = $('#memSavedList'); if (!box) return;
    const rows = [...data.items, ...data.priorRanges].sort((a, b) => String(b.createdKey || '').localeCompare(String(a.createdKey || ''))).slice(0, 8);
    box.innerHTML = rows.length ? rows.map(i => `<article class="mem-range-row"><div><strong>${esc(rangeLabel(i))}</strong><small>${i.phase === 'stabilizing' ? `تثبيت · ${new Set((i.stabilizationHistory || []).map(x => x.key)).size}/${Number(data.plan.stabilizationDays || 7)}` : `موعد المراجعة: ${formatNext(i)}`}</small></div></article>`).join('') : `<div class="mem-empty">لم تضف محفوظًا بعد.</div>`;
  }
  function renderGaps() {
    const box = $('#memGapsList'); if (!box) return;
    const gaps = [];
    for (let s = 1; s <= 114 && gaps.length < 10; s++) {
      const ranges = allItems().filter(i => i.start?.s <= s && i.end?.s >= s).map(i => ({ a: i.start.s === s ? i.start.a : 1, b: i.end.s === s ? i.end.a : count(s) })).sort((a, b) => a.a - b.a);
      if (!ranges.length) continue;
      let end = 0;
      for (const r of ranges) { if (r.a > end + 1) gaps.push({ s, a: end + 1, b: r.a - 1 }); end = Math.max(end, r.b); }
      if (end < count(s)) gaps.push({ s, a: end + 1, b: count(s) });
    }
    box.innerHTML = gaps.length ? gaps.slice(0, 8).map(g => `<article class="mem-range-row"><div><strong>${esc(surah(g.s)?.name || '')}</strong><small>الآيات ${g.a}–${g.b} غير مضافة إلى المحفوظ</small></div><button class="btn" data-gap="${g.s}:${g.a}:${g.b}">إضافة للحفظ</button></article>`).join('') : `<div class="mem-empty">لا توجد فجوات بين المقاطع التي سجلتها.</div>`;
    box.querySelectorAll('[data-gap]').forEach(b => b.onclick = () => { const [ss, aa, bb] = b.dataset.gap.split(':').map(Number); addPrior({ start: point(ss, aa), end: point(ss, bb) }); });
  }
  function renderGoalList() {
    const box = $('#planGoalList'); if (!box) return; const goals = goalList();
    box.innerHTML = goals.length ? goals.map((g, i) => `<article class="plan-goal-row"><div class="plan-goal-index">${i + 1}</div><div class="plan-goal-copy"><strong>${esc(rangeLabel(g))}</strong><small>${i === Number(data.plan.activeGoalIndex || 0) ? 'الهدف الحالي' : 'سيأتي بعده'}</small></div><button type="button" class="icon-btn danger" data-remove-goal="${i}" aria-label="حذف الهدف">×</button></article>`).join('') : '<div class="plan-goal-empty">لا توجد أهداف محددة. أضف سورة أو مقطع، وبعدها أضف هدفًا آخر حتى لو كان في سورة بعيدة تمامًا.</div>';
    box.querySelectorAll('[data-remove-goal]').forEach(b => b.onclick = () => removeGoal(Number(b.dataset.removeGoal)));
  }
  function renderHistory() {
    const box = $('#memHistoryList'); if (!box) return;
    const rows = data.history.slice(-12).reverse();
    box.innerHTML = rows.length ? rows.map(h => `<article class="mem-upcoming-list article"><b>${h.type === 'memorized' ? 'حفظ' : h.type === 'review' ? 'مراجعة' : h.type === 'stabilization' ? 'تثبيت' : h.type === 'stabilization_failed' ? 'تعثر' : 'نشاط'}</b><span>${humanDate(h.key)} · ${h.mistakes != null ? `${h.mistakes} أخطاء` : (h.grade || '')}</span></article>`).join('') : `<div class="mem-empty">سيظهر هنا سجل رحلتك أولًا بأول.</div>`;
  }

  function injectUI() {
    const view = $('#view-plan'); if (!view || $('#memCoreRoot')) return;
    const root = document.createElement('section'); root.id = 'memCoreRoot'; root.className = 'mem-core-root';
    root.innerHTML = `<div class="mem-core-head compact"><div><span class="mem-kicker">خطتي وإعدادات الحفظ</span><h2>إدارة الحفظ والمراجعة</h2><p>أضف محفوظك السابق، حدّد أهدافك أو مقدارك اليومي، واختر نظام المراجعة؛ والمحرك يدير التثبيت وطابور المراجعة تلقائيًا دون تراكم.</p></div><div class="mem-core-actions"><button class="btn" id="memListenQueueBtn" type="button">🎧 قايمة الاستماع</button><button class="btn" id="memLexiconBtn" type="button">📖 قاموسي</button><button class="btn" id="memConfusionsBtn" type="button">⚠️ لخبطاتي</button><button class="btn" id="memMutashabihatBtn" type="button">⚖️ المتشابهات</button><button class="btn" id="memSurahOrderBtn" type="button">📚 ترتيب السور</button><button class="btn primary" id="memStartSession" type="button">ابدأ جلسة اليوم</button></div></div>

      <section class="mem-panel plan-flow-card"><div class="plan-flow-head"><div><span class="mem-kicker">1 · المحفوظ السابق</span><h3>ماذا كنت حافظًا قبل رفيق القرآن؟</h3><p>أضف السور أو المقاطع التي تحفظها بالفعل لتدخل فورًا في طابور المراجعة أو النظام الذي تختاره.</p></div><button class="btn primary" id="memAddPrior" type="button">+ إضافة محفوظ سابق</button></div><div class="prior-mini-state"><strong id="memSavedCount">0 آية</strong><span id="memDueCount">0 مقاطع مستحقة اليوم</span></div>
        <div class="review-anchor-box"><div><b>أين توقّفت في مراجعتك الشخصية؟</b><small>اختياري — يُستخدم في وضع المراجعة الأسبوعية لتحديد موضع البداية.</small></div><div class="review-anchor-controls"><select id="reviewAnchorSurah"></select><label>آية<input id="reviewAnchorAyah" min="1" type="number" value="1"></label><button class="btn primary" id="saveReviewAnchor" type="button">حفظ نقطة البداية</button><button class="btn" id="clearReviewAnchor" type="button" hidden>إلغاء التحديد</button></div><div class="review-anchor-status" id="reviewAnchorStatus"></div></div>
      </section>

      <section class="mem-panel plan-flow-card"><div class="plan-flow-head"><div><span class="mem-kicker">2 · الحفظ الجديد</span><h3>احفظ اليوم أو اطلب منا أن نخطط لك</h3><p>تقدر تحدد مهمة اليوم بنفسك، أو تضيف هدفًا واحدًا أو عدة أهداف ليتم توزيعها تلقائيًا.</p></div></div><div class="plan-choice-grid compact"><article class="plan-choice"><div><small>مهمة اليوم</small><strong>أنا أختار ماذا أحفظ</strong><span>بالسورة أو بالآيات أو بالصفحات أو بالأجزاء.</span></div><button class="btn primary" id="memAddDaily" type="button">+ أضف حفظ اليوم</button></article><article class="plan-choice"><div><small>خطة تلقائية</small><strong>أريد من رفيق القرآن أن يخطط لي</strong><span>أضف أهدافك بالترتيب وحدد مقدارًا يوميًا، وسنكمل معك هدفًا بعد هدف.</span></div><button class="btn" id="memSetGoal" type="button">+ أضف هدفًا</button></article></div><section class="plan-section-card inner"><div class="plan-section-head"><div><h4>أهداف الحفظ</h4><p>أضف ما تريد حفظه على المدى الطويل، حتى لو كانت السور بعيدة عن بعضها.</p></div><label class="plan-switch"><input id="planAutoEnabled" type="checkbox" checked><span></span><b>تشغيل الخطة</b></label></div><div id="planGoalList" class="plan-goal-list"></div><div class="plan-inline-add"><button class="btn" id="memSetGoalInline" type="button">+ إضافة هدف آخر</button></div></section></section>

      <section class="mem-panel plan-flow-card"><div class="plan-flow-head"><div><span class="mem-kicker">3 · مقدار الحفظ</span><h3>كم تريد أن تحفظ كل يوم؟</h3><p>هذا الإعداد يستخدم عندما تكون الخطة التلقائية مفعلة.</p></div><button class="btn" id="coreSavePlan" type="button">حفظ الإعداد</button></div><div class="plan-rate-grid"><label>المقدار<input id="planAmount" type="number" min="0.5" step="any" value="5"></label><label>الوحدة<select id="planUnit"><option value="ayahs">آيات</option><option value="surah">سور</option><option value="page">صفحات</option><option value="juz">أجزاء</option></select></label></div><div class="plan-start-block"><div class="plan-start-title"><b>من أين تبدأ؟</b><small id="planStartExplain">تستخدم فقط إذا لم تضف هدفًا.</small></div><div id="planAyahFields" class="plan-start-grid"><label>السورة<select id="planStartSurah"></select></label><label>من آية<input id="planStartAyah" type="number" min="1" value="1"></label></div><div id="planIndexFields" class="plan-start-grid" hidden><label id="planStartUnitLabel">بداية المقطع<input id="planStartIndex" type="number" min="1" value="1"></label><div class="plan-start-hint">سيحوّل التطبيق الصفحة أو الجزء إلى موضع فعلي في المصحف.</div></div><div class="plan-forecast-box" id="planForecastBox"></div></div></section>

      <section class="mem-panel plan-flow-card"><div class="plan-flow-head"><div><span class="mem-kicker">4 · نظام المراجعة (الافتراضي: طابور المراجعة)</span><h3>اختر أسلوب المراجعة الذي يناسبك</h3><p>النظام الافتراضي هو طابور المراجعة بمؤشر «وقفت عند» — لا ديون ولا تراكم لو غبت يومًا.</p></div></div>
        <div class="review-mode-grid review-mode-3">
          <label class="review-mode-card"><input id="planReviewModeQueue" name="planReviewMode" type="radio" value="queue"><span><b>طابور المراجعة (وقفت عند)</b><small>الافتراضي — مقاطع مرتبة ومؤشر واحد، والغد لا يتراكم فيه شيء.</small></span></label>
          <label class="review-mode-card"><input id="planReviewModeSpaced" name="planReviewMode" type="radio" value="spaced"><span><b>تكرار متباعد</b><small>تحديد الموعد حسب التقييم دون تراكم ديون.</small></span></label>
          <label class="review-mode-card"><input id="planReviewModeWeekly" name="planReviewMode" type="radio" value="weekly"><span><b>دورة 7 أيام</b><small>توزيع المحفوظ السابق على 7 أيام.</small></span></label>
        </div>
        <div class="review-settings-row"><label>مدة التثبيت قبل دخول الطابور<input id="planStabilizationDays" type="number" min="1" max="30" value="7"><small>عدد الجلسات المتتالية؛ الافتراضي 7.</small></label><label>صفحات الجديد في اليوم المتوسط 🟡<input id="planYellowNewPages" type="number" min="1" max="5" value="1"><small>الحد الأقصى للصفحات الجديدة في اليوم المتوسط.</small></label></div>
      </section>

      <section class="mem-panel plan-flow-card" id="queueManagerSection">
        <div class="plan-flow-head">
          <div><span class="mem-kicker">5 · طابور المراجعة («وقفت عند») وقائمة الضعيف</span><h3>مقاطع المراجعة وموضعك الحالي</h3><p>مقطع واحد في اليوم عند مؤشر «وقفت عند»، والمقاطع ذات الأخطاء (&gt;3) تدخل قائمة الضعيف وتُراجع مرتين في الدورة.</p></div>
          <div class="queue-autosplit-controls"><label>أيام<input id="queueSplitDays" type="number" min="1" max="60" value="7" aria-label="عدد أيام التقسيم"></label><button class="btn primary" id="queueAutoSplitBtn" type="button">اقترح تقسيمًا تلقائيًا</button></div>
        </div>
        <div id="queueManagerBody"></div>
      </section>

      <section class="mem-panel plan-flow-card" id="weeklyDistributionSection"><div class="plan-flow-head"><div><span class="mem-kicker">5 · توزيع الأسبوع (عند اختيار "دورة 7 أيام")</span><h3>كيف نوزع محفوظك على أيام الأسبوع؟</h3><p>يُحفظ تلقائيًا عند التغيير.</p></div></div><div class="weekly-review-controls"><label>طريقة التوزيع<select id="weeklyReviewDistribution"><option value="smart">ذكي ومتوازن (حسب حجم المحفوظ)</option><option value="ayahs">آيات متقاربة</option><option value="pages">صفحات متقاربة</option><option value="surahs">حسب السور قدر الإمكان</option></select></label></div><div class="weekly-review-preview" id="weeklyReviewPreview"></div></section>

      <section class="daily-task-list-wrap plan-section-card"><div class="daily-task-list-head"><div><strong>مراجعة إضافية اليوم</strong><small>إن كان لديك مقطع تريد مراجعته اليوم يدويًا، أضفه من هنا دون تغيير جدولك.</small></div><button class="btn" id="memAddReview" type="button">+ أضف مراجعة اليوم</button></div><div id="memDailyTasks" class="daily-task-list"></div></section>

      <details class="mem-collapse"><summary>تفاصيل المتابعة وقائمة الضعيف</summary><div class="mem-collapse-body"><section class="mem-grid-2"><section class="mem-panel"><div class="mem-panel-head"><div><h3>حفظت شيئًا خارج الخطة؟</h3><p>سجّل المقطع الذي أتقنته فعلًا.</p></div></div><button class="btn primary" id="memRecordNew" type="button">تحديد ما حفظته</button></section><section class="mem-panel"><div class="mem-panel-head"><div><h3>ملخصك</h3><p>أرقام قليلة تكفي لمعرفة حالتك.</p></div></div><div class="mem-stat-row"><div><small>المحفوظ</small><b id="memSavedCount2">0 آية</b></div><div><small>قيد التثبيت</small><b id="memActiveCount">0 مقاطع</b></div><div><small>مستحق اليوم</small><b id="memDueCount2">0 مقاطع</b></div><div><small>قائمة الضعيف</small><b id="memWeakCount">0 مقاطع</b></div></div></section></section><details class="mem-collapse" open><summary>قائمة الضعيف</summary><div class="mem-collapse-body"><div class="mem-range-list" id="memWeakList"></div></div></details><details class="mem-collapse"><summary>هذا الأسبوع</summary><div class="mem-collapse-body"><div class="mem-week-grid" id="memWeekGrid"></div></div></details><details class="mem-collapse"><summary>المواعيد القادمة</summary><div class="mem-collapse-body"><div class="mem-upcoming-list" id="memUpcomingList"></div></div></details><details class="mem-collapse"><summary>فجوات في المحفوظ</summary><div class="mem-collapse-body"><div class="mem-range-list" id="memGapsList"></div></div></details><details class="mem-collapse"><summary>سجل الحفظ والمراجعة</summary><div class="mem-collapse-body"><div class="mem-range-list" id="memHistoryList"></div></div></details></div></details>`;
    $('#memCoreHost')?.appendChild(root);

    $('#planUnit')?.addEventListener('change', () => {
      const u = $('#planUnit').value;
      $('#planAyahFields').hidden = u !== 'ayahs';
      $('#planIndexFields').hidden = u === 'ayahs';
      syncPlanIndexUi(u);
      const explain = $('#planStartExplain');
      if (explain) explain.textContent = hasGoal() ? 'يُستخدم فقط إذا لم تضف أهدافًا بعد.' : 'حدد من أين يبدأ أول مقدار يومي.';
    });
    $('#weeklyReviewDistribution')?.addEventListener('change', () => setWeeklyReviewConfig({ enabled: true, distribution: $('#weeklyReviewDistribution')?.value || 'smart' }));
    const applyReviewModeVisibility = () => {
      const wdb = $('#weeklyDistributionSection'); if (wdb) wdb.hidden = data.plan.reviewMode !== 'weekly';
      const qm = $('#queueManagerSection'); if (qm) qm.hidden = data.plan.reviewMode !== 'queue';
    };
    const syncReviewMode = () => {
      const mode = document.querySelector('input[name="planReviewMode"]:checked')?.value || data.plan.reviewMode || 'queue';
      setReviewMode(mode);
      applyReviewModeVisibility();
      renderHomeCore();
    };
    $('#planReviewModeQueue')?.addEventListener('change', syncReviewMode);
    $('#planReviewModeWeekly')?.addEventListener('change', syncReviewMode);
    $('#planReviewModeSpaced')?.addEventListener('change', syncReviewMode);
    applyReviewModeVisibility();

    $('#planStabilizationDays')?.addEventListener('change', () => {
      const n = Math.max(1, Math.min(30, Number($('#planStabilizationDays').value || 7)));
      data.plan.stabilizationDays = n; save(); render(); renderHomeCore();
    });
    $('#planYellowNewPages')?.addEventListener('change', () => {
      const n = Math.max(1, Math.min(5, Number($('#planYellowNewPages').value || 1)));
      data.plan.yellowNewPages = n; save(); render(); renderHomeCore();
    });
    $('#queueAutoSplitBtn')?.addEventListener('click', () => {
      const days = Math.max(1, Math.min(60, Number($('#queueSplitDays')?.value || 7)));
      autoSplitQueue(days);
    });

    const addGoalClick = () => openRangePicker({ title: 'إضافة هدف حفظ', mode: 'goal', onDone: r => addGoal(r) });
    $('#memSetGoal')?.addEventListener('click', addGoalClick);
    $('#memSetGoalInline')?.addEventListener('click', addGoalClick);
    $('#memStartSession')?.addEventListener('click', startSession);
    $('#memListenQueueBtn')?.addEventListener('click', openListeningQueueModal);
    $('#memLexiconBtn')?.addEventListener('click', openLexicon);
    $('#memConfusionsBtn')?.addEventListener('click', openConfusionsView);
    $('#memMutashabihatBtn')?.addEventListener('click', openMutashabihatQuiz);
    $('#memSurahOrderBtn')?.addEventListener('click', openSurahOrderQuiz);
    $('#coreSavePlan')?.addEventListener('click', savePlan);
    $('#memAddDaily')?.addEventListener('click', () => openRangePicker({ title: 'حفظ اليوم', mode: 'new', onDone: r => { if (r) addDailyTask(r); } }));
    $('#memAddReview')?.addEventListener('click', () => openRangePicker({ title: 'مراجعة اليوم', mode: 'review', onDone: r => { if (r) addDailyReview(r); } }));
    $('#planAutoEnabled')?.addEventListener('change', () => {
      data.plan.autoEnabled = $('#planAutoEnabled').checked;
      data.plan.enabled = data.plan.autoEnabled;
      save(); render(); renderHomeCore();
      toast(data.plan.autoEnabled ? 'تم تشغيل الخطة التلقائية.' : 'تم إيقاف الخطة التلقائية؛ مهام اليوم اليدوية تظل متاحة.');
    });
    $('#memRecordNew')?.addEventListener('click', () => openRangePicker({ title: 'ماذا حفظت اليوم؟', mode: 'new', onDone: r => { if (r) recordExplicitNew(r); } }));
    $('#memAddPrior')?.addEventListener('click', () => openRangePicker({ title: 'إضافة محفوظ سابق', mode: 'prior', onDone: r => { if (r) addPrior(r); } }));

    populateSurahs($('#reviewAnchorSurah'));
    const renderAnchorStatus = () => {
      const box = $('#reviewAnchorStatus'), clearBtn = $('#clearReviewAnchor');
      const a = data.plan.reviewAnchor;
      if (a) { const sa = surah(a.s); box.textContent = sa ? `محدد حاليًا: ${sa.name} · آية ${a.a}` : ''; clearBtn.hidden = false; }
      else { box.textContent = 'غير محدد — التوزيع الحالي عشوائي حسب حجم المحفوظ.'; clearBtn.hidden = true; }
    };
    renderAnchorStatus();
    $('#saveReviewAnchor')?.addEventListener('click', () => {
      const s = Number($('#reviewAnchorSurah')?.value || 1), a = Number($('#reviewAnchorAyah')?.value || 1);
      if (!surah(s)) { toast('اختر سورة صحيحة'); return; }
      const c = count(s); if (a < 1 || a > c) { toast(`عدد آيات هذه السورة ${window.RAFIQ_AR ? window.RAFIQ_AR.count(c, 'ayah') : c + ' آية'} فقط`); return; }
      data.plan.reviewAnchor = { s, a }; save(); renderAnchorStatus(); render(); renderHomeCore();
      toast(`تم تحديد نقطة البداية: ${surah(s).name} آية ${a} ✓`);
    });
    $('#clearReviewAnchor')?.addEventListener('click', () => {
      data.plan.reviewAnchor = null; save(); renderAnchorStatus(); render(); renderHomeCore();
      toast('تم إلغاء نقطة البداية — التوزيع رجع للوضع العادي.');
    });
  }

  function syncPlanInputs() {
    const p = data.plan; populateSurahs($('#planStartSurah'));
    if ($('#planAutoEnabled')) $('#planAutoEnabled').checked = p.autoEnabled !== false;
    setInput('#planUnit', PLAN_UNITS.includes(p.unit) ? p.unit : 'ayahs');
    setInput('#planAmount', p.amount || 5);
    setInput('#planStartSurah', p.startSurah || 1);
    setInput('#planStartAyah', p.startAyah || 1);
    setInput('#planStartIndex', p.startIndex || 1);
    if ($('#planReviewModeQueue')) $('#planReviewModeQueue').checked = p.reviewMode === 'queue';
    if ($('#planReviewModeWeekly')) $('#planReviewModeWeekly').checked = p.reviewMode === 'weekly';
    if ($('#planReviewModeSpaced')) $('#planReviewModeSpaced').checked = p.reviewMode === 'spaced';
    setInput('#planStabilizationDays', p.stabilizationDays || 7);
    setInput('#planYellowNewPages', p.yellowNewPages || 1);
    setInput('#weeklyReviewDistribution', p.weeklyReview?.distribution || 'smart');
    const wdb = $('#weeklyDistributionSection'); if (wdb) wdb.hidden = p.reviewMode !== 'weekly';
    const qm = $('#queueManagerSection'); if (qm) qm.hidden = p.reviewMode !== 'queue';
    const u = p.unit || 'ayahs';
    if ($('#planAyahFields')) $('#planAyahFields').hidden = u !== 'ayahs';
    if ($('#planIndexFields')) $('#planIndexFields').hidden = u === 'ayahs';
  }

  function rangeSummary(items, max = 3) {
    const arr = (items || []).map(r => r?.label || rangeLabel(r));
    if (!arr.length) return 'لا يوجد';
    const shown = arr.slice(0, max).join(' · ');
    const extra = arr.length - max;
    return extra > 0 ? `${shown} · +${window.RAFIQ_AR ? window.RAFIQ_AR.count(extra, 'section') : extra + ' مقاطع'}` : shown;
  }

  function getActiveSession(k = today()) {
    if (!data.activeSession || data.activeSession.key !== k) {
      data.activeSession = { key: k, startedAt: Date.now(), done: [], stepsDone: {}, newSubsteps: {} };
      save();
    }
    data.activeSession.done = Array.isArray(data.activeSession.done) ? data.activeSession.done : [];
    data.activeSession.stepsDone = data.activeSession.stepsDone && typeof data.activeSession.stepsDone === 'object' ? data.activeSession.stepsDone : {};
    data.activeSession.newSubsteps = data.activeSession.newSubsteps && typeof data.activeSession.newSubsteps === 'object' ? data.activeSession.newSubsteps : {};
    return data.activeSession;
  }

  function markStepDone(stepId, val = true, k = today()) {
    const active = getActiveSession(k);
    active.stepsDone[stepId] = !!val;
    save();
    render();
    renderHomeCore();
  }

  function markNewSubstep(subId, val = true, k = today()) {
    const active = getActiveSession(k);
    active.newSubsteps[subId] = !!val;
    save();
    renderHomeCore();
  }

  async function computeTodayPipeline(p = null) {
    const planObj = p || await buildPlanForDay();
    const k = planObj.key || today();
    const active = getActiveSession(k);
    const doneSet = new Set(active.done || []);
    const isRed = planObj.dayLevel === 'red';

    const queueCompletedToday = data.plan.reviewMode === 'queue' && !!data.reviewQueue?.completedKeys?.[k];
    const queuePostponedToday = data.plan.reviewMode === 'queue' && data.reviewQueue?.postponedKey === k;
    const nonQueueReviewDoneToday = allItems().some(i => i.phase === 'review' && (i.history || []).some(h => h.key === k && h.phase === 'review'));
    const pendingReviews = (planObj.reviews || []).filter(r => !doneSet.has(String(r.id || `review:${rangeLabel(r)}`)));
    const reviewApplicable = Boolean((planObj.reviews || []).length || queueCompletedToday || queuePostponedToday || nonQueueReviewDoneToday);
    const reviewDone = Boolean(active.stepsDone.review) || (reviewApplicable && pendingReviews.length === 0);

    const stabDoneToday = allItems().some(i => (i.stabilizationHistory || []).some(h => h.key === k) || (i.history || []).some(h => h.key === k && h.phase === 'stabilizing'));
    const pendingStab = (planObj.stabilizing || []).filter(i => !doneSet.has(String(i.id)));
    const stabApplicable = !isRed && Boolean((planObj.stabilizing || []).length || stabDoneToday);
    const stabDone = Boolean(active.stepsDone.stabilize) || (stabApplicable && pendingStab.length === 0);

    const recordedToday = (data.items || []).find(i => i.origin === 'new' && i.createdKey === k) || null;
    const pendingNew = (planObj.newRanges || []).filter(r => r.origin !== 'new' && !doneSet.has(String(r.id || `new:${rangeLabel(r)}`)));
    const newRange = pendingNew[0] || planObj.newRanges?.[0] || recordedToday || null;
    const newApplicable = !isRed && Boolean(newRange);
    const newDone = Boolean(active.stepsDone.new) || Boolean(recordedToday && pendingNew.length === 0);

    const meaningsRange = (isRed ? null : newRange) || planObj.stabilizing?.[0] || planObj.reviews?.[0] || recordedToday || null;
    const meaningsApplicable = Boolean(meaningsRange);
    const meaningsDone = Boolean(active.stepsDone.meanings);

    const hasPastMaterial = allItems().length > 0 || (data.reviewQueue?.segments || []).length > 0 || Boolean(meaningsRange);
    const quizApplicable = hasPastMaterial;
    const quizDone = Boolean(active.stepsDone.quiz);

    const sub = active.newSubsteps || {};
    const substeps = [
      { id: 'listen', key: 'أ', label: 'استمع للصفحة', done: Boolean(sub.listen) || newDone },
      { id: 'mushaf', key: 'ب', label: 'احفظ من المصحف', done: Boolean(sub.mushaf) || newDone },
      { id: 'recite', key: 'ج', label: 'سمّع والنص مخفي', done: Boolean(sub.recite) || newDone },
      { id: 'done', key: 'د', label: 'حفظتها', done: Boolean(sub.done) || newDone }
    ];

    const steps = [
      {
        id: 'review',
        num: 1,
        title: 'مراجعة قديمة',
        range: planObj.reviews?.[0] || null,
        summary: reviewApplicable
          ? (reviewDone
              ? (queuePostponedToday ? 'مؤجلة لليوم (بدون تراكم)' : 'أتممت مراجعة اليوم ✓')
              : rangeSummary(pendingReviews.length ? pendingReviews : planObj.reviews))
          : 'لا مراجعات مستحقة بعد',
        applicable: reviewApplicable,
        done: reviewDone,
        skippedNote: 'ستبدأ المراجعة هنا بمجرد إتمام تثبيت 7 جلسات أو إضافة محفوظ سابق.'
      },
      {
        id: 'stabilize',
        num: 2,
        title: 'تثبيت القريب',
        range: planObj.stabilizing?.[0] || null,
        summary: isRed
          ? 'مؤجل ليوم أخف (لا تراكم غدًا)'
          : stabApplicable
            ? (stabDone ? 'أتممت جلسة التثبيت اليوم ✓' : rangeSummary(pendingStab.length ? pendingStab : planObj.stabilizing))
            : 'لا مقاطع قيد التثبيت حاليًا',
        applicable: stabApplicable,
        done: stabDone,
        skippedNote: isRed ? 'يوم ثقيل 🔴 — التثبيت يستأنف غدًا بهدوء.' : 'كل حفظ جديد يمر هنا 7 جلسات يومية.'
      },
      {
        id: 'meanings',
        num: 3,
        title: 'معاني صفحة النهارده',
        range: meaningsRange,
        summary: meaningsApplicable
          ? (meaningsDone ? `أتممت قراءة معاني ${rangeLabel(meaningsRange)} ✓` : `${rangeLabel(meaningsRange)} · ص ${window.RAFIQ_QURAN_INDEX?.pageForAyah?.(meaningsRange.start.s, meaningsRange.start.a) || 1}`)
          : 'تُعرض بمجرد توفر مقطع اليوم',
        applicable: meaningsApplicable,
        done: meaningsDone,
        skippedNote: 'ستظهر معاني كلمات صفحتك هنا حرفيًا من مصدرها.'
      },
      {
        id: 'new',
        num: 4,
        title: 'حفظ جديد',
        range: newRange,
        summary: isRed
          ? 'متوقف اليوم (يوم ثقيل 🔴)'
          : newApplicable
            ? (newDone ? `تم حفظ ${rangeLabel(newRange)} ودخل التثبيت ✓` : `${rangeLabel(newRange)} · ص ${window.RAFIQ_QURAN_INDEX?.pageForAyah?.(newRange.start.s, newRange.start.a) || 1}`)
            : 'لا يوجد حفظ جديد محدد اليوم',
        applicable: newApplicable,
        done: newDone,
        substeps,
        skippedNote: isRed ? 'استرح اليوم من الجديد، ويكفيك ما تيسّر.' : 'أضف مهمة اليوم أو فعّل خطة تلقائية من صفحة خطتي.'
      },
      {
        id: 'quiz',
        num: 5,
        title: 'اختبار المعاني السريع',
        range: meaningsRange,
        summary: quizApplicable
          ? (quizDone ? 'أتممت اختبار المعاني السريع ✓' : 'مراجعة سريعة لمعاني كلمات الأيام السابقة')
          : 'سيظهر بعد إضافة أول محفوظ أو ورد يومي',
        applicable: quizApplicable,
        done: quizDone,
        skippedNote: 'أسئلة سريعة من كلمات محفوظك لتثبيت الفهم.'
      }
    ];

    const pendingSteps = steps.filter(s => s.applicable && !s.done);
    const applicableCount = steps.filter(s => s.applicable).length;
    const doneCount = steps.filter(s => s.applicable && s.done).length;
    const currentStep = pendingSteps[0] || null;
    const allDayComplete = applicableCount > 0 && pendingSteps.length === 0;

    return {
      plan: planObj,
      active,
      steps,
      pendingSteps,
      currentStep,
      applicableCount,
      doneCount,
      allDayComplete,
      meaningsRange,
      newRange
    };
  }

  function openNewRecitationModal(range, activeSession = null, row = null) {
    if (!range) return;
    const modal = document.createElement('div'); modal.className = 'mem-modal';
    const verses = points(range.start, range.end, 500).map(p => ({ p, text: surah(p.s)?.verses?.[p.a - 1]?.text || '' }));
    const startPg = window.RAFIQ_QURAN_INDEX?.pageForAyah?.(range.start.s, range.start.a) || 1;
    modal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-recite-card" role="dialog" aria-modal="true"><button class="mem-modal-close" type="button">×</button><div class="mem-modal-kicker">4 · ج — التسميع والنص مخفي</div><h3>${esc(rangeLabel(range))}</h3><div class="mem-recall-state"><span>النص مخفي. سمّع من ذاكرتك أولًا ثم استمع للتصحيح.</span><span>${verses.length} آية · ص ${startPg}</span></div><div class="mem-recite-hints"><button type="button" data-hint="first">إظهار أول آية</button><button type="button" data-hint="firstword">إظهار أول كلمة</button><button type="button" data-hint="all">إظهار النص</button><button type="button" data-recite-listen>استماع للتصحيح</button><button type="button" data-repeat-open>🔁 وضع التكرار</button><button type="button" data-comfort-open>Aa القراءة المريحة</button></div><div class="mem-recite-text" id="reciteText" hidden></div><div class="mem-quick-actions"><button type="button" class="btn" id="newReciteOnlyDone">تم التسميع ✓</button><button type="button" class="btn primary" id="newReciteCommitBtn">د · حفظتها ← يدخل التثبيت ✓</button></div></div>`;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.querySelector('.mem-modal-close').onclick = close;
    modal.querySelector('.mem-modal-backdrop').onclick = close;
    modal.querySelector('[data-recite-listen]')?.addEventListener('click', () => playRange(range));
    modal.querySelector('[data-repeat-open]')?.addEventListener('click', () => { close(); openRepetitionMode(range); });
    modal.querySelector('[data-comfort-open]')?.addEventListener('click', () => window.RAFIQ_COMFORT?.open?.({ s: range.start.s, a: range.start.a, range, from: 'modal' }));
    window.RAFIQ_TASMEE?.attach(modal.querySelector('.mem-recite-card'), { range });

    const text = modal.querySelector('#reciteText');
    modal.querySelectorAll('[data-hint]').forEach(b => b.onclick = () => {
      const h = b.dataset.hint;
      text.hidden = false;
      if (h === 'first') text.innerHTML = `<p>${esc(verses[0]?.text || '')}</p>`;
      else if (h === 'firstword') {
        const first = (verses[0]?.text || '').trim().split(/\s+/)[0] || '';
        text.innerHTML = `<p>${esc(first)} …</p>`;
      } else {
        text.innerHTML = verses.map(v => `<p><span class="recite-ayah-num">${v.p.a}</span> ${esc(v.text)}</p>`).join('');
      }
    });

    modal.querySelector('#newReciteOnlyDone').onclick = () => {
      markNewSubstep('recite', true);
      close();
      toast('تم تسجيل إتمام التسميع ✓');
    };

    modal.querySelector('#newReciteCommitBtn').onclick = () => {
      const created = recordExplicitNew(range, today(), { advancePlan: range.auto === true });
      const active = activeSession || getActiveSession(today());
      if (created) active.done.push(String(created.id));
      active.newSubsteps = { ...(active.newSubsteps || {}), recite: true, done: true };
      active.stepsDone = { ...(active.stepsDone || {}), new: true };
      save();
      if (row) row.querySelector('.mem-task-buttons').innerHTML = '<span class="mem-done">✓ تم</span>';
      close();
      render();
      renderHomeCore();
    };
  }

  // 29 نوفمبر: «🎙 سمّع بصوتك» من صفحة المصحف — نفس شاشة التسميع بالصوت، من غير ما تسجّل حفظ جديد أو مراجعة.
  function openFreeRecitation(range) {
    if (!range?.start || !range?.end) return null;
    const modal = document.createElement('div'); modal.className = 'mem-modal mem-free-recite';
    const verses = points(range.start, range.end, 500).map(p => ({ p, text: surah(p.s)?.verses?.[p.a - 1]?.text || '' }));
    const startPg = window.RAFIQ_QURAN_INDEX?.pageForAyah?.(range.start.s, range.start.a) || 1;
    modal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-recite-card" role="dialog" aria-modal="true"><button class="mem-modal-close" type="button" aria-label="إغلاق">×</button><div class="mem-modal-kicker">🎙 سمّع بصوتك</div><h3>${esc(rangeLabel(range))}</h3><div class="mem-recall-state"><span>النص مخفي. دوس «سمّع وسجّل» وسمّع من حفظك.</span><span>${verses.length} آية · ص ${startPg}</span></div><div class="mem-recite-hints"><button type="button" data-hint="first">إظهار أول آية</button><button type="button" data-hint="firstword">إظهار أول كلمة</button><button type="button" data-hint="all">إظهار النص</button></div><div class="mem-recite-text" id="reciteText" hidden></div><div class="mem-quick-actions"><button type="button" class="btn" data-free-close>اقفل</button></div></div>`;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.querySelector('.mem-modal-close').onclick = close;
    modal.querySelector('.mem-modal-backdrop').onclick = close;
    modal.querySelector('[data-free-close]').onclick = close;
    window.RAFIQ_TASMEE?.attach(modal.querySelector('.mem-recite-card'), { range });
    const text = modal.querySelector('#reciteText');
    modal.querySelectorAll('[data-hint]').forEach(b => b.onclick = () => {
      const h = b.dataset.hint;
      text.hidden = false;
      if (h === 'first') text.innerHTML = `<p>${esc(verses[0]?.text || '')}</p>`;
      else if (h === 'firstword') text.innerHTML = `<p>${esc((verses[0]?.text || '').trim().split(/\s+/)[0] || '')} …</p>`;
      else text.innerHTML = verses.map(v => `<p><span class="recite-ayah-num">${v.p.a}</span> ${esc(v.text)}</p>`).join('');
    });
    return modal;
  }

  function normLexWord(w) {
    return String(w || '')
      .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u06DE\u06E9\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function addLexiconEntries(items = [], k = today()) {
    if (!Array.isArray(items) || !items.length) return 0;
    data.lexicon = data.lexicon && typeof data.lexicon === 'object' ? data.lexicon : { entries: {} };
    data.lexicon.entries = data.lexicon.entries && typeof data.lexicon.entries === 'object' ? data.lexicon.entries : {};
    let added = 0;
    for (const it of items) {
      if (!it?.word || !it?.meaning || it.isWholeAyah) continue;
      const s = Number(it.s || 0), a = Number(it.a || 0);
      const nw = normLexWord(it.word);
      if (!s || !a || !nw) continue;
      const id = `${s}:${a}:${nw}`;
      if (!data.lexicon.entries[id]) {
        data.lexicon.entries[id] = {
          id,
          s,
          a,
          page: Number(it.page || window.RAFIQ_QURAN_INDEX?.pageForAyah?.(s, a) || 1),
          word: String(it.word).trim(),
          meaning: String(it.meaning).trim(),
          source: it.source || 'السراج في بيان غريب القرآن — Quranpedia.net',
          firstSeenKey: k,
          wrongCount: 0,
          rightCount: 0,
          dueKey: addDays(k, 1),
          lastTestedKey: null
        };
        added += 1;
      } else if (it.meaning && data.lexicon.entries[id].meaning !== String(it.meaning).trim()) {
        data.lexicon.entries[id].meaning = String(it.meaning).trim();
      }
    }
    if (added > 0) save();
    return added;
  }

  function recordLexiconResult(entryId, isCorrect, k = today()) {
    const entries = data.lexicon?.entries;
    if (!entries || !entries[entryId]) return null;
    const e = entries[entryId];
    e.lastTestedKey = k;
    if (isCorrect) {
      e.rightCount = (Number(e.rightCount) || 0) + 1;
      e.dueKey = addDays(k, 7 + e.rightCount * 7);
    } else {
      e.wrongCount = (Number(e.wrongCount) || 0) + 1;
      e.dueKey = addDays(k, 2);
    }
    save();
    return clone(e);
  }

  function openLexicon() {
    closeModal(lexiconModal);
    const all = Object.values(data.lexicon?.entries || {});
    const surahCount = new Set(all.map(x => Number(x.s))).size;
    lexiconModal = document.createElement('div');
    lexiconModal.className = 'mem-modal';
    lexiconModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-lexicon-modal" role="dialog" aria-modal="true">
      <button class="mem-modal-close" type="button" aria-label="إغلاق">×</button>
      <div class="mem-modal-kicker">قاموسي الشخصي</div>
      <h3>كل الكلمات الغريبة التي مررت بها</h3>
      <div class="lexicon-head-bar">
        <span class="lexicon-count-pill">${all.length} كلمة · ${surahCount} سورة</span>
        <input id="lexiconSearchInput" type="search" placeholder="ابحث عن كلمة أو معنى أو سورة…" autocomplete="off" aria-label="بحث في قاموسي">
      </div>
      <div id="lexiconListBody" class="lexicon-groups-list"></div>
      <footer class="meaning-book-footer">المصدر: السراج في بيان غريب القرآن — <a href="https://quranpedia.net" target="_blank" rel="noopener noreferrer">Quranpedia.net</a></footer>
    </div>`;
    document.body.appendChild(lexiconModal);
    const close = () => closeModal(lexiconModal);
    lexiconModal.querySelector('.mem-modal-close').onclick = close;
    lexiconModal.querySelector('.mem-modal-backdrop').onclick = close;

    const renderList = (query = '') => {
      const box = lexiconModal.querySelector('#lexiconListBody');
      const q = normLexWord(query);
      const rawQ = String(query || '').trim();
      const filtered = all.filter(item => {
        if (!q && !rawQ) return true;
        const sName = surah(item.s)?.name || '';
        return normLexWord(item.word).includes(q) || normLexWord(item.meaning).includes(q) || sName.includes(rawQ);
      });
      if (!filtered.length) {
        box.innerHTML = `<div class="mem-empty">${all.length ? 'لا توجد كلمات مطابقة لبحثك.' : 'لم تمر على كلمات غريبة مسجلة بعد. افتح أي صفحة في المصحف أو كارت «معاني الصفحة» لتُحفظ كلماته هنا تلقائيًا.'}</div>`;
        return;
      }
      const bySurah = new Map();
      filtered.sort((a, b) => (a.s - b.s) || (a.a - b.a));
      for (const item of filtered) {
        if (!bySurah.has(item.s)) bySurah.set(item.s, []);
        bySurah.get(item.s).push(item);
      }
      box.innerHTML = [...bySurah.entries()].map(([sNum, arr]) => `
        <section class="lexicon-surah-group" data-lexicon-surah="${sNum}">
          <header class="lexicon-surah-head"><strong>${esc(surah(sNum)?.name || `سورة ${sNum}`)}</strong><span>${arr.length} كلمة</span></header>
          <div class="meaning-lines-list">
            ${arr.map(item => `
              <div class="meaning-line-item">
                <span class="meaning-line-word">﴿ ${esc(item.word)} ﴾</span>
                <span class="meaning-line-sep">—</span>
                <span class="meaning-line-text">${esc(item.meaning)}</span>
                <small class="meaning-line-meta">آية ${item.a}${item.wrongCount > 0 ? ' · تُراجع قريبًا' : ''}</small>
              </div>`).join('')}
          </div>
        </section>`).join('');
    };

    renderList('');
    lexiconModal.querySelector('#lexiconSearchInput')?.addEventListener('input', e => renderList(e.target.value));
  }

  async function resolvePageAndGharib(range) {
    if (!range?.start || !range?.end) return { pageNo: 1, targetRange: range, pts: [], res: { items: [], rawAyahs: [] } };
    const pg = window.RAFIQ_QURAN_INDEX?.pageForAyah?.(range.start.s, range.start.a) || 1;
    let resolvedPage = null;
    try { resolvedPage = await window.RAFIQ_QURAN_INDEX?.resolve?.('page', pg, 1); } catch {}
    const targetRange = resolvedPage || range;
    const pts = points(targetRange.start, targetRange.end, 60);
    const CONTENT = window.RAFIQ_CONTENT;
    if (CONTENT?.getPageGharib) {
      const res = await CONTENT.getPageGharib(pg, pts);
      if (res?.items?.length) addLexiconEntries(res.items.map(x => ({ ...x, page: pg })));
      return { pageNo: pg, targetRange, pts, res };
    }
    return { pageNo: pg, targetRange, pts, res: { items: [], rawAyahs: [] } };
  }

  async function openPageMeaningsModal(range) {
    if (!range?.start || !range?.end) {
      toast('حدد مقطعًا أو صفحة أولًا لعرض معانيها.');
      return;
    }
    closeModal(meaningsModal);
    const pg = window.RAFIQ_QURAN_INDEX?.pageForAyah?.(range.start.s, range.start.a) || 1;

    meaningsModal = document.createElement('div');
    meaningsModal.className = 'mem-modal';
    meaningsModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-meanings-modal" role="dialog" aria-modal="true"><button class="mem-modal-close" type="button" aria-label="إغلاق">×</button><div class="mem-modal-kicker">3 · معاني صفحة النهارده</div><h3>كلمات صفحة ${pg} الغريبة</h3><p class="mem-help">الكلمات الغريبة لهذه الصفحة فقط، منقولة حرفيًا من مصدرها.</p><div id="pageMeaningsBody" class="meanings-list"><div class="mem-empty">جارٍ جلب معاني الصفحة من المصدر…</div></div><footer class="meaning-book-footer">المصدر: السراج في بيان غريب القرآن — <a href="https://quranpedia.net" target="_blank" rel="noopener noreferrer">Quranpedia.net</a></footer><div class="mem-quick-actions"><button type="button" class="btn" id="pageMeaningsLexiconBtn">📖 قاموسي</button><button type="button" class="btn" id="pageMeaningsOpenMushaf">عرض في المصحف</button><button type="button" class="btn primary" id="pageMeaningsMarkDone">قرأت المعاني ✓</button></div></div>`;
    document.body.appendChild(meaningsModal);

    const close = () => closeModal(meaningsModal);
    meaningsModal.querySelector('.mem-modal-close').onclick = close;
    meaningsModal.querySelector('.mem-modal-backdrop').onclick = close;
    meaningsModal.querySelector('#pageMeaningsLexiconBtn').onclick = () => { close(); openLexicon(); };
    meaningsModal.querySelector('#pageMeaningsMarkDone').onclick = () => {
      markStepDone('meanings', true);
      close();
      toast('تم تسجيل قراءة معاني الصفحة ✓');
    };

    const { targetRange, res } = await resolvePageAndGharib(range);
    meaningsModal.querySelector('#pageMeaningsOpenMushaf').onclick = () => {
      close();
      window.RAFIQ_APP?.go?.('quran');
      window.RAFIQ_MUSHAF?.goToAyah?.(targetRange.start.s, targetRange.start.a, { range: targetRange, select: true, scroll: true });
      setTimeout(() => window.openAyahStudy?.(targetRange.start.s, targetRange.start.a, 'meanings'), 180);
    };

    const body = meaningsModal.querySelector('#pageMeaningsBody');
    if (!body.isConnected) return;
    const pairs = res?.items || [];
    if (pairs.length) {
      body.innerHTML = `<div class="meaning-lines-list">${pairs.map(it => `
        <div class="meaning-line-item">
          <span class="meaning-line-word">${it.isWholeAyah ? esc(it.word) : `﴿ ${esc(it.word)} ﴾`}</span>
          <span class="meaning-line-sep">—</span>
          <span class="meaning-line-text">${esc(it.meaning)}</span>
          <small class="meaning-line-meta">آية ${it.a}</small>
        </div>`).join('')}</div>`;
    } else {
      body.innerHTML = `<div class="mem-empty">حزمة «السراج في بيان غريب القرآن (Quranpedia)» غير محملة محليًا لهذه الصفحة بعد.<br>عند الاتصال بالإنترنت يمكنك تحميلها من «أدوات الآية ← تجهيز الدراسة أوفلاين» أو التوجه إلى الإعدادات.</div>`;
    }
  }

  function openRepetitionMode(initialRange = null) {
    closeModal(repeatModal);
    let fallbackRange = initialRange;
    if (!fallbackRange?.start || !fallbackRange?.end) {
      fallbackRange = { start: point(1, 1), end: point(1, Math.min(7, count(1) || 7)), label: 'سورة الفاتحة' };
    }
    const basePoints = points(fallbackRange.start, fallbackRange.end, 120);
    if (!basePoints.length) { toast('تعذر تحديد آيات للتكرار.'); return; }

    let fromIdx = 0;
    let toIdx = basePoints.length - 1;
    let targetCount = 5;
    let currentPass = 0;
    let restored = false;
    let playing = false;
    let currentAyahStep = 0;
    let repeatAudio = null;
    let nextTimer = null;

    const cleanAudio = () => {
      if (nextTimer) { clearTimeout(nextTimer); nextTimer = null; }
      if (repeatAudio) {
        repeatAudio.onended = null;
        repeatAudio.onerror = null;
        try { repeatAudio.pause(); } catch {}
        repeatAudio = null;
      }
    };

    repeatModal = document.createElement('div');
    repeatModal.className = 'mem-modal';
    const pointOptions = basePoints.map((pt, idx) => `<option value="${idx}">${esc(surah(pt.s)?.name || `سورة ${pt.s}`)} · آية ${pt.a}</option>`).join('');
    repeatModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card repeat-mode-modal" role="dialog" aria-modal="true">
      <button class="mem-modal-close repeat-exit-btn" type="button" aria-label="خروج من التكرار">→ خروج</button>
      <div class="mem-modal-kicker">🔁 وضع التكرار للحفظ بالإخفاء التدريجي</div>
      <p class="mem-hifz-note">${esc(HIFZ_NOTE)}</p>
      <h3 id="repeatRangeTitle">${esc(fallbackRange.label || rangeLabel(fallbackRange))}</h3>
      <div class="repeat-controls-grid">
        <label>من آية<select id="repeatFromIdx">${pointOptions}</select></label>
        <label>إلى آية<select id="repeatToIdx">${pointOptions}</select></label>
        <div class="repeat-count-wrap">
          <span>عدد التكرارات</span>
          <div class="repeat-count-pills">
            <button type="button" class="repeat-pill active" data-repeat-count="5">5 مرات</button>
            <button type="button" class="repeat-pill" data-repeat-count="10">10 مرات</button>
            <input id="repeatTargetInput" type="number" min="1" max="50" value="5" inputmode="numeric" aria-label="عدد التكرارات المخصص">
          </div>
        </div>
      </div>
      <div class="repeat-counter" id="repeatCounterBar">
        <div><strong>مرة <span id="repeatCurrentNum">0</span> من <span id="repeatTotalNum">5</span></strong><small id="repeatVisibilityLabel">النص ظاهر 100% — اضغط ابدأ للتكرار</small></div>
        <div class="repeat-progress-track"><div class="repeat-progress-fill" id="repeatProgressFill" style="width:0%"></div></div>
      </div>
      <div class="repeat-verses-box" id="repeatVersesBox" aria-live="polite"></div>
      <div class="repeat-audio-status" id="repeatAudioStatus" aria-live="polite"></div>
      <div class="repeat-actions-bar">
        <button type="button" class="btn primary" id="repeatStartBtn">▶ ابدأ التكرار</button>
        <button type="button" class="btn" id="repeatNextPassBtn">المرة التالية ←</button>
        <button type="button" class="btn" id="repeatStopBtn" disabled>■ إيقاف</button>
      </div>
    </div>`;
    document.body.appendChild(repeatModal);

    const fromSel = repeatModal.querySelector('#repeatFromIdx');
    const toSel = repeatModal.querySelector('#repeatToIdx');
    const targetInput = repeatModal.querySelector('#repeatTargetInput');
    const curNumEl = repeatModal.querySelector('#repeatCurrentNum');
    const totalNumEl = repeatModal.querySelector('#repeatTotalNum');
    const visLabelEl = repeatModal.querySelector('#repeatVisibilityLabel');
    const fillEl = repeatModal.querySelector('#repeatProgressFill');
    const versesBox = repeatModal.querySelector('#repeatVersesBox');
    const statusEl = repeatModal.querySelector('#repeatAudioStatus');
    const startBtn = repeatModal.querySelector('#repeatStartBtn');
    const nextPassBtn = repeatModal.querySelector('#repeatNextPassBtn');
    const stopBtn = repeatModal.querySelector('#repeatStopBtn');

    fromSel.value = String(fromIdx);
    toSel.value = String(toIdx);

    const selectedPoints = () => basePoints.slice(Math.min(fromIdx, toIdx), Math.max(fromIdx, toIdx) + 1);

    const computeHideRatio = () => {
      if (restored || currentPass <= 1) return 0;
      if (targetCount <= 1) return 1;
      return Math.min(1, Math.max(0, (currentPass - 1) / (targetCount - 1)));
    };

    const buildWordOrder = (totalWords, seed) => {
      const order = Array.from({ length: totalWords }, (_, i) => i);
      let s = (seed || 17) >>> 0;
      for (let i = order.length - 1; i > 0; i--) {
        s = (s * 1664525 + 1013904223) >>> 0;
        const j = s % (i + 1);
        [order[i], order[j]] = [order[j], order[i]];
      }
      return order;
    };

    const renderVersesAndCounter = () => {
      const pts = selectedPoints();
      const firstPt = pts[0];
      const lastPt = pts[pts.length - 1];
      repeatModal.querySelector('#repeatRangeTitle').textContent = firstPt && lastPt ? rangeLabel({ start: firstPt, end: lastPt }) : '';
      curNumEl.textContent = String(currentPass);
      totalNumEl.textContent = String(targetCount);
      const pctProgress = targetCount > 0 ? Math.min(100, Math.round((currentPass / targetCount) * 100)) : 0;
      fillEl.style.width = `${pctProgress}%`;

      const hideRatio = computeHideRatio();
      const hidePct = Math.round(hideRatio * 100);
      if (restored) {
        visLabelEl.textContent = 'النص ظاهر مؤقتًا بطلبك';
      } else if (currentPass === 0) {
        visLabelEl.textContent = 'النص ظاهر 100% — اضغط «ابدأ التكرار» أو «المرة التالية»';
      } else if (hidePct >= 100) {
        visLabelEl.textContent = 'النص مخفي 100% — سمّع من حفظك';
      } else if (hidePct === 0) {
        visLabelEl.textContent = 'المرة 1: النص ظاهر بالكامل للاستماع والتركيز';
      } else {
        visLabelEl.textContent = `تم إخفاء ${hidePct}% من الكلمات تدريجيًا`;
      }

      const tokenized = [];
      let wGlobal = 0;
      pts.forEach((pt, vIdx) => {
        const rawText = surah(pt.s)?.verses?.[pt.a - 1]?.text || '';
        const words = rawText.trim().split(/\s+/).filter(Boolean);
        const startWord = wGlobal;
        wGlobal += words.length;
        tokenized.push({ pt, vIdx, words, startWord });
      });

      const seed = (firstPt ? firstPt.s * 97 + firstPt.a : 1) + pts.length;
      const order = buildWordOrder(wGlobal, seed);
      const hideCount = restored ? 0 : Math.round(wGlobal * hideRatio);
      const hiddenSet = new Set(order.slice(0, hideCount));

      versesBox.innerHTML = tokenized.map(({ pt, vIdx, words, startWord }) => {
        const isCurrentAyah = playing && vIdx === currentAyahStep;
        const wordHtml = words.map((w, wi) => {
          const idx = startWord + wi;
          const isHidden = hiddenSet.has(idx);
          return `<span class="repeat-word ${isHidden ? 'is-hidden' : ''}" data-widx="${idx}">${esc(w)}</span>`;
        }).join(' ');
        return `<p class="repeat-ayah-line ${isCurrentAyah ? 'is-playing' : ''}">${wordHtml} <span class="repeat-ayah-num">(${pt.a})</span></p>`;
      }).join('');

      versesBox.querySelectorAll('.repeat-word.is-hidden').forEach(el => {
        el.onclick = () => el.classList.toggle('is-peeked');
      });

      stopBtn.disabled = !playing;
      startBtn.textContent = playing ? 'يعمل الآن…' : (currentPass > 0 && currentPass < targetCount ? '▶ تابع التكرار' : '▶ ابدأ التكرار');
      startBtn.disabled = playing;
    };

    const stopPlayback = (msg = '') => {
      playing = false;
      cleanAudio();
      if (msg) statusEl.textContent = msg;
      renderVersesAndCounter();
    };

    const advancePass = () => {
      if (currentPass >= targetCount) {
        stopPlayback(`أتممت ${targetCount} تكرارات بحمد الله ✓`);
        return false;
      }
      currentPass += 1;
      currentAyahStep = 0;
      if (currentPass > 1 && restored) restored = false;
      renderVersesAndCounter();
      return true;
    };

    const playCurrentAyahStep = async () => {
      if (!playing || !repeatModal.isConnected) return;
      const pts = selectedPoints();
      const pt = pts[currentAyahStep];
      if (!pt) {
        if (currentPass >= targetCount) {
          stopPlayback(`أتممت ${targetCount} تكرارات بحمد الله ✓`);
          markNewSubstep('mushaf', true);
          return;
        }
        nextTimer = setTimeout(() => {
          if (!playing) return;
          if (advancePass()) playCurrentAyahStep();
        }, 450);
        return;
      }
      renderVersesAndCounter();

      const list = window.RAFIQ_RECITERS || [];
      const reciter = hifzReciter();
      if (!reciter || reciter.source === 'mp3quran') {
        stopPlayback('التكرار الصوتي الآلي يدعم قراء الآيات المتتالية (EveryAyah). يمكنك الضغط على «المرة التالية» للتكرار الذاتي.');
        return;
      }

      const url = `https://everyayah.com/data/${reciter.folder}/${String(pt.s).padStart(3, '0')}${String(pt.a).padStart(3, '0')}.mp3`;
      let playable = url;
      try { playable = await window.RAFIQ_CONTENT?.getPlayableAudio?.(url) || url; } catch {}

      cleanAudio();
      repeatAudio = new Audio(playable);
      repeatAudio.onended = () => {
        if (!playing) return;
        currentAyahStep += 1;
        playCurrentAyahStep();
      };
      repeatAudio.onerror = () => {
        stopPlayback('التلاوة الصوتية غير متاحة دون اتصال أو تنزيل — استمر بالتكرار الذاتي عبر زر «المرة التالية ←».');
      };
      repeatAudio.play().catch(() => {
        stopPlayback('التلاوة الصوتية غير متاحة دون اتصال أو تنزيل — استمر بالتكرار الذاتي عبر زر «المرة التالية ←».');
      });
    };

    startBtn.onclick = () => {
      markNewSubstep('mushaf', true);
      if (currentPass >= targetCount) currentPass = 0;
      if (currentPass === 0) currentPass = 1;
      currentAyahStep = 0;
      playing = true;
      statusEl.textContent = '';
      renderVersesAndCounter();
      playCurrentAyahStep();
    };

    nextPassBtn.onclick = () => {
      markNewSubstep('mushaf', true);
      stopPlayback('');
      if (currentPass >= targetCount) currentPass = 0;
      advancePass();
      if (currentPass >= targetCount) {
        statusEl.textContent = `وصلت إلى المرة ${targetCount} من ${targetCount} ✓ يمكنك الآن الانتقال إلى التسميع والنص مخفي.`;
      }
    };

    stopBtn.onclick = () => stopPlayback('تم إيقاف التكرار مؤقتًا.');

    fromSel.onchange = () => {
      fromIdx = Number(fromSel.value);
      if (fromIdx > toIdx) { toIdx = fromIdx; toSel.value = String(toIdx); }
      currentPass = 0; stopPlayback('');
    };
    toSel.onchange = () => {
      toIdx = Number(toSel.value);
      if (toIdx < fromIdx) { fromIdx = toIdx; fromSel.value = String(fromIdx); }
      currentPass = 0; stopPlayback('');
    };
    repeatModal.querySelectorAll('[data-repeat-count]').forEach(btn => {
      btn.onclick = () => {
        targetCount = Math.max(1, Number(btn.dataset.repeatCount || 5));
        targetInput.value = String(targetCount);
        repeatModal.querySelectorAll('[data-repeat-count]').forEach(b => b.classList.toggle('active', b === btn));
        renderVersesAndCounter();
      };
    });
    targetInput.onchange = () => {
      targetCount = Math.max(1, Math.min(50, Number(targetInput.value || 5)));
      targetInput.value = String(targetCount);
      repeatModal.querySelectorAll('[data-repeat-count]').forEach(b => b.classList.toggle('active', Number(b.dataset.repeatCount) === targetCount));
      renderVersesAndCounter();
    };

    // الخروج: زرار «خروج» فوق، أو الضغط برا، أو زرار الرجوع في الموبايل/المتصفح.
    const thisModal = repeatModal;
    const onBack = () => { if (thisModal.isConnected) { cleanAudio(); closeModal(thisModal); } };
    try { history.pushState({ rafiqRepeat: 1 }, ''); } catch {}
    window.addEventListener('popstate', onBack, { once: true });
    const closeRepeat = () => {
      cleanAudio(); closeModal(thisModal);
      window.removeEventListener('popstate', onBack);
      try { if (history.state && history.state.rafiqRepeat) history.back(); } catch {}
    };
    repeatModal.querySelector('.mem-modal-close').onclick = closeRepeat;
    repeatModal.querySelector('.mem-modal-backdrop').onclick = closeRepeat;

    renderVersesAndCounter();
  }

  async function openMeaningsQuiz(fallbackRange = null) {
    closeModal(quizModal);
    quizModal = document.createElement('div');
    quizModal.className = 'mem-modal';
    quizModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-quiz-modal" role="dialog" aria-modal="true"><button class="mem-modal-close" type="button" aria-label="إغلاق">×</button><div class="mem-modal-kicker">5 · اختبار المعاني السريع</div><h3>اختبر نفسك في كلمات الغريب</h3><div id="meaningsQuizBody"><div class="mem-empty">جارٍ تجهيز أسئلة المعاني من المصدر…</div></div><footer class="meaning-book-footer">المصدر: السراج في بيان غريب القرآن — <a href="https://quranpedia.net" target="_blank" rel="noopener noreferrer">Quranpedia.net</a></footer></div>`;
    document.body.appendChild(quizModal);
    const close = () => closeModal(quizModal);
    quizModal.querySelector('.mem-modal-close').onclick = close;
    quizModal.querySelector('.mem-modal-backdrop').onclick = close;

    const k = today();
    const CONTENT = window.RAFIQ_CONTENT;
    // Also index recent memorized/review ranges into lexicon if cached in Book 2013
    const candidatePts = [];
    const seenPt = new Set();
    const pushRangePts = r => {
      if (!r?.start || !r?.end) return;
      for (const p of points(r.start, r.end, 25)) {
        const key = `${p.s}:${p.a}`;
        if (!seenPt.has(key)) { seenPt.add(key); candidatePts.push(p); }
      }
    };
    [...(data.items || [])].reverse().slice(0, 5).forEach(pushRangePts);
    [...(data.priorRanges || [])].slice(0, 3).forEach(pushRangePts);
    (data.reviewQueue?.segments || []).slice(0, 3).forEach(pushRangePts);
    if (fallbackRange) pushRangePts(fallbackRange);

    if (CONTENT?.getBookContent && CONTENT?.parseGharibEntries) {
      for (const pt of candidatePts.slice(0, 18)) {
        try {
          const res = await CONTENT.getBookContent(pt.s, pt.a, 2013);
          if (res?.text && String(res.text).trim()) {
            const parsed = CONTENT.parseGharibEntries(res.text, pt.s, pt.a);
            if (parsed.length) addLexiconEntries(parsed);
          }
        } catch {}
      }
    }

    const body = quizModal.querySelector('#meaningsQuizBody');
    if (!body.isConnected) return;

    const allLex = Object.values(data.lexicon?.entries || {});
    // Prioritize: (1) previously wrong & due today or earlier, (2) due today/past days, (3) any lexicon word
    const dueRetry = allLex.filter(e => Number(e.wrongCount || 0) > 0 && (!e.dueKey || diffDays(e.dueKey, k) >= 0));
    const pastDue = allLex.filter(e => !dueRetry.includes(e) && e.firstSeenKey && diffDays(e.firstSeenKey, k) > 0 && (!e.dueKey || diffDays(e.dueKey, k) >= 0));
    const others = allLex.filter(e => !dueRetry.includes(e) && !pastDue.includes(e));
    const pool = [...dueRetry, ...pastDue, ...others];

    const distinctMeaningsPool = [];
    const seenMeanings = new Set();
    for (const item of pool) {
      const nm = normLexWord(item.meaning);
      if (nm && !seenMeanings.has(nm)) {
        seenMeanings.add(nm);
        distinctMeaningsPool.push(item);
      }
    }

    if (!distinctMeaningsPool.length) {
      body.innerHTML = `<div class="mem-empty">لم تتوفر كلمات غريبة محملة محليًا من «السراج في بيان غريب القرآن» لاختبارها أوفلاين بعد.<br>بإمكانك تنزيل حزمة المعاني عند الاتصال، أو إتمام الخطوة الآن.</div><div class="mem-quick-actions"><button type="button" class="btn" id="quizCancelBtn">إغلاق</button><button type="button" class="btn primary" id="quizSkipDoneBtn">إتمام الخطوة ✓</button></div>`;
      body.querySelector('#quizCancelBtn').onclick = close;
      body.querySelector('#quizSkipDoneBtn').onclick = () => {
        markStepDone('quiz', true);
        close();
        toast('تم إتمام خطوة الاختبار ✓');
      };
      return;
    }

    const quizCount = Math.min(3, distinctMeaningsPool.length);
    const questions = distinctMeaningsPool.slice(0, quizCount);
    const useMcq = distinctMeaningsPool.length >= 3;

    let idx = 0;
    let correctCount = 0;

    const renderQuestion = () => {
      if (idx >= questions.length) {
        body.innerHTML = `<div class="meanings-quiz-done"><strong>أحسنت! انتهيت من الاختبار السريع ✓</strong><p>أجبت ${correctCount} من ${questions.length} إجابة صحيحة — الكلمات التي تحتاج مراجعة ستعود إليك بعد يومين.</p><div class="mem-quick-actions"><button type="button" class="btn" id="quizOpenLexBtn">📖 قاموسي</button><button type="button" class="btn primary" id="quizFinishBtn">إنهاء اليوم ✓</button></div></div>`;
        body.querySelector('#quizOpenLexBtn').onclick = () => { markStepDone('quiz', true); close(); openLexicon(); };
        body.querySelector('#quizFinishBtn').onclick = () => {
          markStepDone('quiz', true);
          close();
          toast('أتممت اختبار المعاني السريع ✓');
        };
        return;
      }

      const q = questions[idx];
      const refText = `${surah(q.s)?.name || ''} · آية ${q.a}${q.wrongCount > 0 ? ' · مراجعة خطأ سابق' : ''}`;

      if (!useMcq) {
        // Fallback when fewer than 3 distinct source entries are cached offline
        body.innerHTML = `
          <div class="meanings-quiz-meta"><span>سؤال ${idx + 1} من ${questions.length}</span><small>${esc(refText)}</small></div>
          <div class="meanings-quiz-card">
            <div class="meanings-quiz-prompt">يعني إيه ﴿ ${esc(q.word)} ﴾؟</div>
            <div class="meanings-quiz-answer" id="quizAnswerBox" hidden><div>${esc(q.meaning)}</div></div>
          </div>
          <div class="mem-quick-actions" id="quizRevealWrap"><button type="button" class="btn primary" id="quizRevealBtn">إظهار المعنى</button></div>
          <div class="mem-quick-actions" id="quizJudgeWrap" hidden><button type="button" class="btn" id="quizAgainBtn">أخطأت / راجعها</button><button type="button" class="btn primary" id="quizKnownBtn">عرفتها ✓</button></div>`;
        body.querySelector('#quizRevealBtn').onclick = () => {
          body.querySelector('#quizAnswerBox').hidden = false;
          body.querySelector('#quizRevealWrap').hidden = true;
          body.querySelector('#quizJudgeWrap').hidden = false;
        };
        body.querySelector('#quizKnownBtn').onclick = () => { recordLexiconResult(q.id, true, k); correctCount += 1; idx += 1; renderQuestion(); };
        body.querySelector('#quizAgainBtn').onclick = () => { recordLexiconResult(q.id, false, k); idx += 1; renderQuestion(); };
        return;
      }

      // Build 3-choice MCQ: 1 exact meaning + 2 distractors from OTHER words in the same source
      const distractors = distinctMeaningsPool
        .filter(x => x.id !== q.id && normLexWord(x.meaning) !== normLexWord(q.meaning))
        .slice(0, 2);
      const options = [
        { meaning: q.meaning, isRight: true },
        ...distractors.map(d => ({ meaning: d.meaning, isRight: false }))
      ];
      const shift = (q.s + q.a + idx) % options.length;
      const orderedOpts = options.map((_, i) => options[(i + shift) % options.length]);

      body.innerHTML = `
        <div class="meanings-quiz-meta"><span>سؤال ${idx + 1} من ${questions.length}</span><small>${esc(refText)}</small></div>
        <div class="meanings-quiz-card">
          <div class="meanings-quiz-prompt">يعني إيه ﴿ ${esc(q.word)} ﴾؟</div>
          <div class="quiz-choice-list" role="group" aria-label="اختر المعنى الصحيح">
            ${orderedOpts.map((opt, oi) => `<button type="button" class="quiz-choice-btn" data-quiz-choice="${oi}" data-right="${opt.isRight ? '1' : '0'}">${esc(opt.meaning)}</button>`).join('')}
          </div>
          <div class="quiz-feedback-note" id="quizFeedbackNote" hidden></div>
        </div>
        <div class="mem-quick-actions" id="quizNextWrap" hidden>
          <button type="button" class="btn primary" id="quizNextBtn">${idx + 1 < questions.length ? 'السؤال التالي ←' : 'عرض النتيجة ✓'}</button>
        </div>`;

      const choiceBtns = [...body.querySelectorAll('[data-quiz-choice]')];
      choiceBtns.forEach(btn => {
        btn.onclick = () => {
          const isRight = btn.dataset.right === '1';
          choiceBtns.forEach(b => {
            b.disabled = true;
            if (b.dataset.right === '1') b.classList.add('is-correct');
            else if (b === btn && !isRight) b.classList.add('is-wrong');
          });
          recordLexiconResult(q.id, isRight, k);
          if (isRight) correctCount += 1;
          const fb = body.querySelector('#quizFeedbackNote');
          if (fb) {
            fb.hidden = false;
            fb.textContent = isRight
              ? 'أحسنت! إجابة صحيحة ✓'
              : 'إجابة غير صحيحة — ستعود لك هذه الكلمة للمراجعة بعد يومين.';
          }
          body.querySelector('#quizNextWrap').hidden = false;
        };
      });
      body.querySelector('#quizNextBtn').onclick = () => { idx += 1; renderQuestion(); };
    };
    renderQuestion();
  }

  async function startCurrentStep() {
    const pipe = await computeTodayPipeline();
    const cur = pipe.currentStep;
    if (!cur) {
      await startSession();
      return;
    }
    if (cur.id === 'review' || cur.id === 'stabilize') {
      await startSession({ focusSection: cur.id });
    } else if (cur.id === 'meanings') {
      await openPageMeaningsModal(cur.range || pipe.meaningsRange);
    } else if (cur.id === 'new') {
      await startSession({ focusSection: 'new' });
    } else if (cur.id === 'quiz') {
      await openMeaningsQuiz(pipe.meaningsRange);
    } else {
      await startSession();
    }
  }

  function renderDayLevelBar() {
    const mount = $('#dayLevelMount'); if (!mount) return;
    const k = today();
    const cur = getDayLevel(k);
    const redCalm = cur === 'red'
      ? `<div class="day-level-calm" id="dayLevelRedMessage"><strong>كفاية كده النهارده، الاستمرار أهم من الكمية.</strong><small>مراجعة خفيفة فقط، ولا يُضاف أي عبء إلى الغد.</small></div>`
      : '';
    mount.innerHTML = `
      <div class="day-level-card ${cur ? `is-${cur}` : 'is-unpicked'}" id="dayLevelCard">
        <div class="day-level-head">
          <div>
            <strong>يومك عامل إزاي؟</strong>
            <small>${cur === 'green' ? 'خطة كاملة اليوم' : cur === 'yellow' ? 'مراجعة + تثبيت + صفحة واحدة جديدة' : cur === 'red' ? 'مراجعة خفيفة فقط، بدون حفظ جديد' : 'اختَر حالتك لنضبط مهام اليوم بهدوء دون أي تراكم للغد.'}</small>
          </div>
          <div class="day-level-pills" role="group" aria-label="حالة اليوم">
            <button type="button" class="day-level-pill ${cur === 'green' ? 'active' : ''}" data-day-level="green"><span>🟢</span> عادي</button>
            <button type="button" class="day-level-pill ${cur === 'yellow' ? 'active' : ''}" data-day-level="yellow"><span>🟡</span> متوسط</button>
            <button type="button" class="day-level-pill ${cur === 'red' ? 'active' : ''}" data-day-level="red"><span>🔴</span> ثقيل</button>
          </div>
        </div>
        ${redCalm}
      </div>`;
    mount.querySelectorAll('[data-day-level]').forEach(btn => {
      btn.onclick = () => setDayLevel(btn.dataset.dayLevel, today());
    });
  }

  function renderHomeCore() {
    renderDayLevelBar();
    const focus = $('#todayFocusContent') || $('#todayList'); if (!focus) return;
    buildPlanForDay().then(async p => {
      const pipe = await computeTodayPipeline(p);
      const startBtnSpan = $('#todayFocusStart span');
      if (startBtnSpan) {
        startBtnSpan.textContent = pipe.allDayComplete
          ? 'تم اليوم ✓'
          : pipe.currentStep
            ? `ابدأ: ${pipe.currentStep.title}`
            : 'ابدأ';
      }

      if (pipe.allDayComplete) {
        const doneNames = pipe.steps.filter(s => s.applicable && s.done).map(s => s.title).join(' · ');
        focus.innerHTML = `<div class="today-complete" id="todayCompleteBox">
          <div class="today-complete-badge">✓</div>
          <div>
            <h3>خلصت النهارده ✓</h3>
            <p>${pipe.doneCount} من ${pipe.applicableCount} خطوات مكتملة اليوم (${esc(doneNames)}) — موعدنا غدًا بإذن الله.</p>
          </div>
          <div class="today-complete-actions">
            <button type="button" class="btn" id="todayCompleteShowSteps">عرض الخطوات</button>
            <button type="button" class="btn primary" id="todayCompleteOpenMushaf">افتح المصحف</button>
            <button type="button" class="btn" id="todayCompleteCompanion">ابعت ملخص أسبوعي</button>
          </div>
        </div>`;
        $('#todayCompleteOpenMushaf')?.addEventListener('click', () => window.RAFIQ_APP?.go?.('quran'));
        $('#todayCompleteCompanion')?.addEventListener('click', () => window.RAFIQ_COMPANION?.open?.());
        $('#todayCompleteShowSteps')?.addEventListener('click', () => {
          focus.querySelector('#todayCompleteBox')?.setAttribute('hidden', 'hidden');
          const stepsWrap = focus.querySelector('#todayStepsPipeline');
          if (stepsWrap) stepsWrap.hidden = false;
        });
        // Also append the steps list hidden so user can inspect anytime
        const stepsDiv = document.createElement('div');
        stepsDiv.id = 'todayStepsPipeline';
        stepsDiv.hidden = true;
        stepsDiv.innerHTML = renderStepsHtml(pipe);
        focus.appendChild(stepsDiv);
        bindStepHandlers(focus, pipe);
        return;
      }

      focus.innerHTML = `<div id="todayStepsPipeline">${renderStepsHtml(pipe)}</div>
      <div class="today-focus-foot">
        <span>${p.manualCount ? 'لديك مهمة يدوية لليوم.' : ''}${p.auto ? ' الخطة التلقائية مفعلة.' : ''}${pipe.applicableCount ? ` · تم ${pipe.doneCount} من ${pipe.applicableCount}` : ''}</span>
        <div class="today-focus-foot-btns">
          <button class="btn" type="button" id="todayListenQueueBtn">🎧 قايمة الاستماع</button>
          <button class="btn" type="button" id="todayLexiconBtn">📖 قاموسي</button>
          <button class="btn" type="button" id="todayConfusionsBtn">⚠️ لخبطاتي</button>
          <button class="btn" type="button" id="todayMutashabihatBtn">⚖️ المتشابهات</button>
          <button class="btn" type="button" id="todaySurahOrderBtn">📚 ترتيب السور</button>
          <button class="btn" type="button" id="todaySessionModalBtn">عرض الجلسة كاملة</button>
          <button class="btn" type="button" id="todayPlanBtn">تعديل الخطة</button>
        </div>
      </div>`;
      bindStepHandlers(focus, pipe);
      $('#todayListenQueueBtn')?.addEventListener('click', openListeningQueueModal);
      $('#todayLexiconBtn')?.addEventListener('click', openLexicon);
      $('#todayConfusionsBtn')?.addEventListener('click', openConfusionsView);
      $('#todayMutashabihatBtn')?.addEventListener('click', openMutashabihatQuiz);
      $('#todaySurahOrderBtn')?.addEventListener('click', openSurahOrderQuiz);
      $('#todaySessionModalBtn')?.addEventListener('click', () => startSession());
      $('#todayPlanBtn')?.addEventListener('click', () => window.RAFIQ_APP?.go?.('plan'));
      if (pipe.meaningsRange) {
        resolvePageAndGharib(pipe.meaningsRange).then(({ pageNo: pg, res }) => {
          const box = focus.querySelector('#todayStepMeaningsPreview');
          if (!box || !box.isConnected) return;
          const items = (res?.items || []).slice(0, 10);
          if (!items.length) return;
          box.hidden = false;
          box.innerHTML = `
            <div class="today-page-meanings-head"><span>معاني كلمات صفحة ${pg} (غالبًا 5–10 كلمات)</span><small>${items.length} كلمة</small></div>
            <div class="meaning-lines-list">${items.map(it => `
              <div class="meaning-line-item">
                <span class="meaning-line-word">${it.isWholeAyah ? esc(it.word) : `﴿ ${esc(it.word)} ﴾`}</span>
                <span class="meaning-line-sep">—</span>
                <span class="meaning-line-text">${esc(it.meaning)}</span>
              </div>`).join('')}
            </div>
            <footer class="meaning-book-footer">المصدر: السراج في بيان غريب القرآن — Quranpedia.net</footer>`;
        }).catch(() => {});
      }
    });
  }

  function renderOptionalListenCardHtml() {
    const lq = data.listeningQueue || { enabled: true, items: [] };
    if (lq.enabled === false) return '';
    const item = getActiveListeningItem();
    if (!item) return '';
    const su = surah(item.s);
    const sName = su?.name || `سورة ${item.s}`;
    const partLabel = item.partTotal > 1 ? ` · الجزء ${item.partIndex} من ${item.partTotal} (آيات ${item.startAyah}–${item.endAyah})` : '';
    const rec = reciterInfo(item.reciterFolder || defaultReciterFolder());
    const k = today();
    const doneCount = (item.listenedDays || []).length;
    const target = item.targetDays;
    const pct = target ? Math.min(100, Math.round((doneCount / target) * 100)) : Math.min(100, doneCount * 15);
    const heardToday = (item.listenedDays || []).includes(k);
    const ready = isListeningItemReady(item);
    return `<article class="today-listen-card ${ready ? 'is-ready' : ''}" id="todayListenCard" data-today-optional-listen="${esc(item.id)}">
      <div class="today-listen-head">
        <div>
          <small class="today-listen-kicker">🎧 استماع اليوم (اختياري قبل الحفظ)</small>
          <strong>${esc(sName)}${esc(partLabel)}</strong>
          <span class="today-listen-reciter">القارئ: ${esc(rec.name || '')} · ناس كتير بتلاقي الحفظ أسهل لما تسمع الأول</span>
        </div>
        <div class="today-listen-stats">
          <span>سمعتها: <b>${target ? `${doneCount} / ${fmtCount(target, 'day')}` : fmtCount(doneCount, 'day')}</b></span>
          <span>رددت: <b>${fmtCount(item.repeatSessions || 0, 'time')}</b></span>
        </div>
      </div>
      <div class="today-listen-bar"><i style="width:${pct}%"></i></div>
      ${ready ? `<div class="today-listen-ready-banner"><span>«${esc(sName)}» جاهزة تحفظها، تبدأ؟</span><button type="button" class="btn primary" data-today-listen-start="${esc(item.id)}">ابدأ ←</button></div>` : ''}
      <div class="today-listen-actions">
        <button type="button" class="btn primary" data-today-listen-play="${esc(item.id)}">▶ استمع</button>
        <button type="button" class="btn" data-today-listen-echo="${esc(item.id)}">🎙️ ردد ورا الشيخ</button>
        <button type="button" class="btn" data-today-listen-ext="${esc(item.id)}" ${heardToday ? 'disabled' : ''}>${heardToday ? '✓ سُمعت اليوم' : '✓ سمعتها برا التطبيق'}</button>
        <button type="button" class="btn" data-today-listen-manage>إدارة القايمة</button>
      </div>
    </article>`;
  }

  function renderStepsHtml(pipe) {
    const curId = pipe.currentStep?.id || '';
    const listenHtml = renderOptionalListenCardHtml();
    return `<div class="today-steps-list">${pipe.steps.map(step => {
      const stateCls = step.done ? 'is-done' : step.id === curId ? 'is-current' : (!step.applicable ? 'is-inactive' : '');
      const checkTxt = step.done ? '✓' : String(step.num);
      let actionBtn = '';
      if (step.applicable && !step.done) {
        if (step.id === 'review') actionBtn = '<button type="button" class="btn primary" data-step-go="review">سمّع المراجعة</button>';
        else if (step.id === 'stabilize') actionBtn = '<button type="button" class="btn primary" data-step-go="stabilize">سمّع التثبيت</button>';
        else if (step.id === 'meanings') actionBtn = '<button type="button" class="btn primary" data-step-go="meanings">اقرأ المعاني</button>';
        else if (step.id === 'new') actionBtn = '<button type="button" class="btn" data-step-go="new-repeat">🔁 تكرار للحفظ</button><button type="button" class="btn" data-step-go="new-comfort">Aa القراءة المريحة</button><button type="button" class="btn primary" data-step-go="new-next">نفّذ الخطوة التالية</button>';
        else if (step.id === 'quiz') actionBtn = '<button type="button" class="btn primary" data-step-go="quiz">ابدأ الاختبار</button>';
      } else if (!step.applicable && step.id === 'new' && pipe.plan.dayLevel !== 'red') {
        actionBtn = '<button type="button" class="btn" data-step-go="pick-new">تحديد حفظ اليوم</button>';
      }

      let substepsHtml = '';
      if (step.id === 'new' && step.applicable && Array.isArray(step.substeps)) {
        substepsHtml = `<div class="today-step-substeps">${step.substeps.map(sub => `
          <button type="button" class="today-substep-btn ${sub.done ? 'is-done' : ''}" data-new-substep="${sub.id}">
            <span class="today-substep-check">${sub.done ? '✓' : sub.key}</span>
            <span>${esc(sub.label)}</span>
          </button>`).join('')}
        </div>`;
      }
      // ضوابط المتشابهات من الكتب للمقطع ده (بتظهر بس لو فيه) — js/rafiq-knowledge.js بيملاها
      const dawabitHtml = step.id === 'new' && step.applicable && !step.done && step.range?.start && step.range?.end
        ? `<div class="rk-page-dawabit" data-rk-range="${step.range.start.s}:${step.range.start.a}-${step.range.end.s}:${step.range.end.a}" hidden></div>`
        : '';
      const meaningsCardHtml = step.id === 'meanings' && step.applicable
        ? '<div class="today-page-meanings-card" id="todayStepMeaningsPreview" hidden></div>'
        : '';

      const preNewListen = step.id === 'new' ? listenHtml : '';
      return `${preNewListen}<article class="today-step ${stateCls}" data-today-step="${step.id}">
        <div class="today-step-check" aria-hidden="true">${checkTxt}</div>
        <div class="today-step-body">
          <div class="today-step-head">
            <div>
              <small>خطوة ${step.num} من 5</small>
              <strong>${esc(step.title)}</strong>
            </div>
            <div class="today-step-actions">${actionBtn}</div>
          </div>
          <p class="today-step-summary">${esc(step.applicable ? step.summary : step.skippedNote)}</p>
          ${meaningsCardHtml}
          ${dawabitHtml}
          ${substepsHtml}
        </div>
      </article>`;
    }).join('')}</div>`;
  }

  function bindStepHandlers(rootEl, pipe) {
    rootEl.querySelectorAll('.rk-page-dawabit[data-rk-range]').forEach(el => window.RAFIQ_KNOW?.fillRange?.(el));
    rootEl.querySelectorAll('[data-today-listen-play]').forEach(btn => {
      btn.onclick = () => playListeningItem(btn.dataset.todayListenPlay);
    });
    rootEl.querySelectorAll('[data-today-listen-echo]').forEach(btn => {
      btn.onclick = () => openEchoMode(btn.dataset.todayListenEcho);
    });
    rootEl.querySelectorAll('[data-today-listen-ext]').forEach(btn => {
      btn.onclick = () => logListeningDay(btn.dataset.todayListenExt, today(), 'external');
    });
    rootEl.querySelectorAll('[data-today-listen-start]').forEach(btn => {
      btn.onclick = () => startListeningItemInHifz(btn.dataset.todayListenStart);
    });
    rootEl.querySelectorAll('[data-today-listen-manage]').forEach(btn => {
      btn.onclick = () => openListeningQueueModal();
    });

    rootEl.querySelectorAll('[data-step-go]').forEach(btn => {
      btn.onclick = async () => {
        const go = btn.dataset.stepGo;
        if (go === 'review') {
          if (pipe.plan.reviews.length === 1) openRecitation(pipe.plan.reviews[0], pipe.plan.reviews[0].queueItem ? (pipe.plan.reviews[0].queueRole || 'queue') : (pipe.plan.reviews[0].weekly ? 'weekly' : 'review'), getActiveSession());
          else startSession({ focusSection: 'review' });
        } else if (go === 'stabilize') {
          if (pipe.plan.stabilizing.length === 1) openRecitation(pipe.plan.stabilizing[0], 'stabilize', getActiveSession());
          else startSession({ focusSection: 'stabilize' });
        } else if (go === 'meanings') {
          await openPageMeaningsModal(pipe.meaningsRange);
        } else if (go === 'new-comfort') {
          const r = pipe.newRange;
          if (r) window.RAFIQ_COMFORT?.open?.({ s: r.start.s, a: r.start.a, range: r, from: 'today' });
        } else if (go === 'new-repeat') {
          markNewSubstep('mushaf', true);
          openRepetitionMode(pipe.newRange);
        } else if (go === 'new-next') {
          const r = pipe.newRange;
          if (!r) return;
          const subs = pipe.active.newSubsteps || {};
          if (!subs.listen) {
            markNewSubstep('listen', true);
            await playRange(r);
          } else if (!subs.mushaf) {
            markNewSubstep('mushaf', true);
            window.RAFIQ_APP?.go?.('quran');
            window.RAFIQ_MUSHAF?.goToAyah?.(r.start.s, r.start.a, { range: r, select: true, scroll: true });
          } else if (!subs.recite) {
            openNewRecitationModal(r, pipe.active);
          } else {
            const created = recordExplicitNew(r, today(), { advancePlan: r.auto === true });
            if (created) pipe.active.done.push(String(created.id));
            pipe.active.newSubsteps = { ...subs, done: true };
            pipe.active.stepsDone = { ...(pipe.active.stepsDone || {}), new: true };
            save(); render(); renderHomeCore();
          }
        } else if (go === 'quiz') {
          await openMeaningsQuiz(pipe.meaningsRange);
        } else if (go === 'pick-new') {
          openRangePicker({ title: 'حفظ اليوم', mode: 'new', onDone: r => { if (r) addDailyTask(r); } });
        }
      };
    });

    rootEl.querySelectorAll('[data-new-substep]').forEach(btn => {
      btn.onclick = async () => {
        const subId = btn.dataset.newSubstep;
        const r = pipe.newRange;
        if (!r) return;
        if (subId === 'listen') {
          markNewSubstep('listen', true);
          await playRange(r);
        } else if (subId === 'mushaf') {
          markNewSubstep('mushaf', true);
          window.RAFIQ_APP?.go?.('quran');
          window.RAFIQ_MUSHAF?.goToAyah?.(r.start.s, r.start.a, { range: r, select: true, scroll: true });
        } else if (subId === 'recite') {
          openNewRecitationModal(r, pipe.active);
        } else if (subId === 'done') {
          const created = recordExplicitNew(r, today(), { advancePlan: r.auto === true });
          if (created) pipe.active.done.push(String(created.id));
          pipe.active.newSubsteps = { ...(pipe.active.newSubsteps || {}), done: true };
          pipe.active.stepsDone = { ...(pipe.active.stepsDone || {}), new: true };
          save(); render(); renderHomeCore();
        }
      };
    });
  }

  /* ── Stage 6.1: Confusions ("اتلخبطت مع…"), Red Mistake Words, Pre-ayah Alerts & "لخبطاتي" ── */
  function diffArabicWords(textA, textB) {
    const wordsA = String(textA || '').trim().split(/\s+/).filter(Boolean);
    const wordsB = String(textB || '').trim().split(/\s+/).filter(Boolean);
    const normA = wordsA.map(normLexWord);
    const normB = wordsB.map(normLexWord);
    const setB = new Set(normB);
    const setA = new Set(normA);
    const tokA = wordsA.map((w, i) => ({ word: w, diff: !setB.has(normA[i]) || normA[i] !== normB[i] }));
    const tokB = wordsB.map((w, i) => ({ word: w, diff: !setA.has(normB[i]) || normB[i] !== normA[i] }));
    return { tokA, tokB };
  }

  function addRedWord({ s, a, wordIdx, wordText }) {
    s = Number(s); a = Number(a); wordIdx = Number(wordIdx);
    if (!s || !a || !wordIdx) return null;
    data.redWords = Array.isArray(data.redWords) ? data.redWords : [];
    const existing = data.redWords.find(r => Number(r.s) === s && Number(r.a) === a && Number(r.wordIdx) === wordIdx);
    if (existing) {
      existing.cleanReviews = 0;
      if (wordText) existing.wordText = String(wordText).trim();
      save();
      document.dispatchEvent(new CustomEvent('rafiq-red-words-change'));
      return clone(existing);
    }
    const entry = {
      id: makeId('redw'),
      s,
      a,
      wordIdx,
      wordText: String(wordText || surah(s)?.verses?.[a - 1]?.text?.trim().split(/\s+/)[wordIdx - 1] || '').trim(),
      cleanReviews: 0,
      addedKey: today()
    };
    data.redWords.push(entry);
    save();
    document.dispatchEvent(new CustomEvent('rafiq-red-words-change'));
    return clone(entry);
  }

  function removeRedWord(id) {
    const before = (data.redWords || []).length;
    data.redWords = (data.redWords || []).filter(r => r.id !== id);
    if (data.redWords.length !== before) {
      save();
      document.dispatchEvent(new CustomEvent('rafiq-red-words-change'));
      return true;
    }
    return false;
  }

  function advanceCleanRedWords(range) {
    if (!range?.start || !range?.end || !Array.isArray(data.redWords) || !data.redWords.length) return 0;
    const subRanges = (Array.isArray(range.ranges) && range.ranges.length) ? range.ranges : [range];
    let changed = false;
    const kept = [];
    for (const r of data.redWords) {
      const pt = { s: Number(r.s), a: Number(r.a) };
      const inRange = subRanges.some(sub => {
        const [st, en] = orderedPair(sub);
        return cmp(pt, st) >= 0 && cmp(pt, en) <= 0;
      });
      if (inRange) {
        r.cleanReviews = (Number(r.cleanReviews) || 0) + 1;
        changed = true;
        if (r.cleanReviews >= 2) continue; // Auto-clears after 2 clean reviews!
      }
      kept.push(r);
    }
    if (changed) {
      data.redWords = kept;
      save();
      document.dispatchEvent(new CustomEvent('rafiq-red-words-change'));
    }
    return changed ? 1 : 0;
  }

  function getRedWordsForPage(pageNo) {
    const meta = window.RAFIQ_QURAN_INDEX?.pageMeta?.(pageNo);
    if (!meta) return clone(data.redWords || []);
    return (data.redWords || []).filter(r => {
      const pt = { s: Number(r.s), a: Number(r.a) };
      return cmp(pt, meta.start) >= 0 && cmp(pt, meta.end) <= 0;
    }).map(clone);
  }

  function getConfusionsForPage(pageNo) {
    const meta = window.RAFIQ_QURAN_INDEX?.pageMeta?.(pageNo);
    if (!meta) return clone(data.confusions || []);
    return (data.confusions || []).filter(c => {
      const pt = { s: Number(c.s), a: Number(c.a) };
      return cmp(pt, meta.start) >= 0 && cmp(pt, meta.end) <= 0;
    }).map(clone);
  }

  function recordConfusion({ s, a, type = 'confused', confusedWith = null, wordIdx = null, wordText = '' } = {}) {
    s = Number(s); a = Number(a);
    if (!s || !a) return null;
    data.confusions = Array.isArray(data.confusions) ? data.confusions : [];
    const entry = {
      id: makeId('conf'),
      s,
      a,
      type: ['confused', 'forgot', 'word', 'stopped'].includes(type) ? type : 'confused',
      confusedWith: confusedWith?.s && confusedWith?.a ? { s: Number(confusedWith.s), a: Number(confusedWith.a) } : null,
      wordIdx: wordIdx ? Number(wordIdx) : null,
      wordText: wordText ? String(wordText).trim() : '',
      key: today(),
      ts: Date.now()
    };
    data.confusions.push(entry);
    if (entry.wordIdx) addRedWord({ s, a, wordIdx: entry.wordIdx, wordText: entry.wordText });
    save();
    return clone(entry);
  }

  function removeConfusion(id) {
    const before = (data.confusions || []).length;
    data.confusions = (data.confusions || []).filter(c => c.id !== id);
    if (data.confusions.length !== before) {
      save();
      return true;
    }
    return false;
  }

  function normSearchVariants(str) {
    const cleanBase = s => String(s || '')
      .replace(/[\u0610-\u061A\u064B-\u065F\u06D6-\u06ED\u06DE\u06E9\u0640\u06E1\u06DF\u06E0\u06E2\u06E3\u06E4\u06E5\u06E6\u06E7\u06E8\u06EA\u06EB\u06EC]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/\s+/g, ' ')
      .trim();
    const withAlef = cleanBase(String(str || '').replace(/\u0670/g, 'ا'));
    const noDagger = cleanBase(String(str || '').replace(/\u0670/g, ''));
    return [withAlef, noDagger];
  }

  function searchAyahsByText(query, excludeS = 0, excludeA = 0) {
    const [qAlef, qNoDagger] = normSearchVariants(query);
    if (!qAlef || qAlef.length < 2) return [];
    const out = [];
    for (const su of quran) {
      for (const v of su.verses || []) {
        if (su.s === excludeS && v.a === excludeA) continue;
        const [vAlef, vNoDagger] = normSearchVariants(v.text);
        if (vAlef.includes(qAlef) || vNoDagger.includes(qNoDagger) || vAlef.includes(qNoDagger)) {
          out.push({ s: su.s, a: v.a, name: su.name, text: v.text });
          if (out.length >= 12) return out;
        }
      }
    }
    return out;
  }

  function openConfusionQuickModal({ s, a, onDone } = {}) {
    const su = surah(s);
    const verseText = su?.verses?.[a - 1]?.text || '';
    const words = verseText.trim().split(/\s+/).filter(Boolean);
    const modal = document.createElement('div');
    modal.className = 'mem-modal';
    let selectedType = 'confused';
    let selectedOther = null;
    let selectedWordIdx = null;
    let selectedWordText = '';

    modal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-confuse-quick-modal" role="dialog" aria-modal="true">
      <button class="mem-modal-close" type="button" aria-label="إغلاق">×</button>
      <div class="mem-modal-kicker">تسجيل لخبطة سريعة</div>
      <h3>اتلخبطت مع إيه؟ (${esc(su?.name || '')} · آية ${a})</h3>
      <div class="confuse-type-chips" role="group" aria-label="نوع اللخبطة">
        <button type="button" class="repeat-pill active" data-ctype="confused">اتلخبطت مع آية تانية</button>
        <button type="button" class="repeat-pill" data-ctype="forgot">نسيت</button>
        <button type="button" class="repeat-pill" data-ctype="word">غلطة في كلمة</button>
        <button type="button" class="repeat-pill" data-ctype="stopped">قفلت</button>
      </div>
      <div class="confuse-search-wrap" id="confuseSearchWrap">
        <label>ابحث عن الآية التانية بالكلمة (اختياري)<input id="confusionSearchInput" type="search" placeholder="اكتب كلمة من الآية المتشابهة…" autocomplete="off"></label>
        <div class="confuse-search-results" id="confusionSearchResults"></div>
      </div>
      <div class="confuse-word-pick-wrap">
        <small>اضغط على الكلمة اللي غلطت فيها لتعليمها بالأحمر على صفحة المصحف (اختياري):</small>
        <div class="confuse-word-tokens">${words.map((w, i) => `<button type="button" class="confuse-word-chip" data-cword="${i + 1}">${esc(w)}</button>`).join('')}</div>
      </div>
      <div class="mem-quick-actions">
        <button type="button" class="btn" data-close>إلغاء</button>
        <button type="button" class="btn primary" id="confuseSaveBtn">حفظ اللخبطة ✓</button>
      </div>
    </div>`;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.querySelector('.mem-modal-close').onclick = close;
    modal.querySelector('.mem-modal-backdrop').onclick = close;
    modal.querySelector('[data-close]').onclick = close;

    modal.querySelectorAll('[data-ctype]').forEach(btn => {
      btn.onclick = () => {
        selectedType = btn.dataset.ctype;
        modal.querySelectorAll('[data-ctype]').forEach(b => b.classList.toggle('active', b === btn));
      };
    });

    modal.querySelectorAll('[data-cword]').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.cword);
        if (selectedWordIdx === idx) {
          selectedWordIdx = null; selectedWordText = '';
          btn.classList.remove('active');
        } else {
          selectedWordIdx = idx; selectedWordText = btn.textContent.trim();
          modal.querySelectorAll('[data-cword]').forEach(b => b.classList.toggle('active', b === btn));
        }
      };
    });

    const resBox = modal.querySelector('#confusionSearchResults');
    modal.querySelector('#confusionSearchInput')?.addEventListener('input', e => {
      const hits = searchAyahsByText(e.target.value, s, a);
      if (!hits.length) {
        resBox.innerHTML = e.target.value.trim().length >= 2 ? '<small class="muted">لم يُعثر على آية مطابقة.</small>' : '';
        return;
      }
      resBox.innerHTML = hits.map(h => `
        <button type="button" class="confuse-hit-btn" data-hit="${h.s}:${h.a}">
          <strong>${esc(h.name)} · آية ${h.a}</strong>
          <span>${esc(h.text)}</span>
        </button>`).join('');
      resBox.querySelectorAll('[data-hit]').forEach(btn => {
        btn.onclick = () => {
          const [hs, ha] = btn.dataset.hit.split(':').map(Number);
          selectedOther = { s: hs, a: ha };
          resBox.querySelectorAll('[data-hit]').forEach(b => b.classList.toggle('active', b === btn));
        };
      });
    });

    modal.querySelector('#confuseSaveBtn').onclick = () => {
      const saved = recordConfusion({ s, a, type: selectedType, confusedWith: selectedOther, wordIdx: selectedWordIdx, wordText: selectedWordText });
      close();
      toast('تم تسجيل اللخبطة وإضافتها إلى أخطاء التسميع ✓');
      onDone?.(saved);
    };
  }

  function openConfusionsView() {
    closeModal(confusionsModal);
    confusionsModal = document.createElement('div');
    confusionsModal.className = 'mem-modal';

    const renderBody = () => {
      const confs = [...(data.confusions || [])].reverse();
      const reds = [...(data.redWords || [])];
      const typeNames = { confused: 'تشابه مع آية تانية', forgot: 'نسيان', word: 'غلطة في كلمة', stopped: 'توقف / قفل' };

      const confHtml = confs.length ? confs.map(c => {
        const textA = surah(c.s)?.verses?.[c.a - 1]?.text || '';
        let pairHtml = `<div class="confusion-single-ayah"><small>${esc(surah(c.s)?.name || '')} · آية ${c.a}</small><p>${esc(textA)}</p></div>`;
        if (c.confusedWith) {
          const textB = surah(c.confusedWith.s)?.verses?.[c.confusedWith.a - 1]?.text || '';
          const { tokA, tokB } = diffArabicWords(textA, textB);
          pairHtml = `<div class="confusion-pair-grid">
            <div class="confusion-side"><small>${esc(surah(c.s)?.name || '')} · آية ${c.a}</small><p>${tokA.map(t => `<span class="${t.diff ? 'diff-word-diff' : ''}">${esc(t.word)}</span>`).join(' ')}</p></div>
            <div class="confusion-side"><small>${esc(surah(c.confusedWith.s)?.name || '')} · آية ${c.confusedWith.a}</small><p>${tokB.map(t => `<span class="${t.diff ? 'diff-word-diff' : ''}">${esc(t.word)}</span>`).join(' ')}</p></div>
          </div>`;
        }
        return `<article class="confusion-card" data-conf-id="${esc(c.id)}">
          <div class="confusion-card-head">
            <span>${esc(typeNames[c.type] || c.type)} · ${humanDate(c.key)}${c.wordText ? ` · الكلمة: «${esc(c.wordText)}»` : ''}</span>
            <button type="button" class="btn" data-del-conf="${esc(c.id)}">حذف</button>
          </div>
          ${pairHtml}
        </article>`;
      }).join('') : '<div class="mem-empty">لا توجد لخبطات مسجلة بعد. استخدم زر «اتلخبطت هنا» أثناء التسميع لتظهر مواضع الشبه والفرق ملوّنًا هنا.</div>';

      const redHtml = reds.length ? `<div class="redwords-section"><h4>كلمات معلمة بالأحمر على المصحف (${reds.length})</h4><div class="redwords-chips">${reds.map(r => `
        <span class="redword-badge">
          <b>${esc(r.wordText)}</b>
          <small>${esc(surah(r.s)?.name || '')} · آية ${r.a} (مراجعة نظيفة: ${r.cleanReviews || 0}/2)</small>
          <button type="button" data-del-red="${esc(r.id)}" aria-label="إزالة العلامة">✕</button>
        </span>`).join('')}</div></div>` : '';

      confusionsModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-confusions-modal" role="dialog" aria-modal="true">
        <button class="mem-modal-close" type="button" aria-label="إغلاق">×</button>
        <div class="mem-modal-kicker">6.1 · لخبطاتي والمتشابه الشخصي</div>
        <h3>أزواج اللخبطة والكلمات المعلمة</h3>
        <p class="mem-help">كل زوجين اتلخبطت بينهما مع الفرق ملوّنًا، والكلمات الحمراء تختفي تلقائيًا بعد مراجعتين نظيفتين أو بحذفها يدويًا.</p>
        ${redHtml}
        <div class="confusions-list">${confHtml}</div>
        <div class="mem-quick-actions rk-conf-links"><button type="button" class="btn" data-rk-lib>📚 ضوابط المتشابهات من الكتب</button><button type="button" class="btn" data-rk-quiz-mut>🧠 اختبر نفسك (10 أسئلة)</button></div>
        <footer class="meaning-book-footer">المصدر: لخبطاتك المسجلة ونص المصحف العثماني</footer>
      </div>`;

      confusionsModal.querySelector('.mem-modal-close').onclick = () => closeModal(confusionsModal);
      confusionsModal.querySelector('.mem-modal-backdrop').onclick = () => closeModal(confusionsModal);
      confusionsModal.querySelector('[data-rk-lib]')?.addEventListener('click', () => { closeModal(confusionsModal); window.RAFIQ_KNOW?.openLibrary?.(); });
      confusionsModal.querySelector('[data-rk-quiz-mut]')?.addEventListener('click', () => { closeModal(confusionsModal); window.RAFIQ_KNOW?.openQuiz?.('mut'); });
      confusionsModal.querySelectorAll('[data-del-conf]').forEach(btn => {
        btn.onclick = () => { removeConfusion(btn.dataset.delConf); renderBody(); };
      });
      confusionsModal.querySelectorAll('[data-del-red]').forEach(btn => {
        btn.onclick = () => { removeRedWord(btn.dataset.delRed); renderBody(); };
      });
    };

    document.body.appendChild(confusionsModal);
    renderBody();
  }

  /* ── Helper: User's Memorized Surahs & Ayahs ── */
  function memorizedSurahSet() {
    const sSet = new Set();
    const list = [...allItems(), ...(data.reviewQueue?.segments || [])];
    for (const r of list) {
      if (!r?.start || !r?.end) continue;
      for (let s = Number(r.start.s); s <= Number(r.end.s); s++) sSet.add(s);
    }
    return sSet;
  }

  function memorizedAyahPoints(limit = 1500) {
    const out = [];
    const seen = new Set();
    const list = [...allItems(), ...(data.reviewQueue?.segments || [])];
    for (const r of list) {
      if (!r?.start || !r?.end) continue;
      for (const p of points(r.start, r.end, limit)) {
        const key = `${p.s}:${p.a}`;
        if (!seen.has(key)) { seen.add(key); out.push(p); }
        if (out.length >= limit) return out;
      }
    }
    return out;
  }

  /* ── Stage 6.2: Mutashabihat Quiz (strictly from memorized surahs & logged confusions, zero AI rules) ── */
  function findSharedPhrasePairsInMemorized(memPts) {
    if (memPts.length < 2) return [];
    const trigramMap = new Map();
    for (const pt of memPts) {
      const txt = surah(pt.s)?.verses?.[pt.a - 1]?.text || '';
      const normWords = txt.trim().split(/\s+/).map(normLexWord).filter(Boolean);
      if (normWords.length < 3) continue;
      const tri = normWords.slice(0, 3).join(' ');
      if (!trigramMap.has(tri)) trigramMap.set(tri, []);
      trigramMap.get(tri).push(pt);
    }
    const pairs = [];
    for (const [, arr] of trigramMap.entries()) {
      if (arr.length >= 2) {
        pairs.push({ a: arr[0], b: arr[1], source: 'المصحف العثماني (تطابق لفظي من محفوظك فقط)', rule: null });
        if (pairs.length >= 12) break;
      }
    }
    return pairs;
  }

  function openMutashabihatQuiz() {
    closeModal(mutashabihatModal);
    mutashabihatModal = document.createElement('div');
    mutashabihatModal.className = 'mem-modal';
    document.body.appendChild(mutashabihatModal);
    const close = () => closeModal(mutashabihatModal);

    const k = today();
    const memSurahs = memorizedSurahSet();
    const memPts = memorizedAyahPoints(1500);
    const stats = data.mutashabihatQuiz?.stats || (data.mutashabihatQuiz = { stats: {} }).stats;

    if (!memSurahs.size || memPts.length < 2) {
      mutashabihatModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-quiz-modal" role="dialog" aria-modal="true"><button class="mem-modal-close" type="button" aria-label="إغلاق">×</button><div class="mem-modal-kicker">6.2 · اختبار المتشابهات</div><h3>من سورك المحفوظة فقط</h3><div class="mem-empty">أضف محفوظك السابق أو سجّل حفظك أولًا؛ الأسئلة تُبنى حصريًا من السور التي تحفظها ولخبطاتك المسجلة دون أي إضافات خارجية.</div><div class="mem-quick-actions"><button type="button" class="btn primary" data-close>حسناً</button></div></div>`;
      mutashabihatModal.querySelector('.mem-modal-close').onclick = close;
      mutashabihatModal.querySelector('.mem-modal-backdrop').onclick = close;
      mutashabihatModal.querySelector('[data-close]').onclick = close;
      return;
    }

    // Priority 1: User's confusion pairs (within memorized surahs)
    const pairPool = [];
    const seenPair = new Set();
    for (const c of data.confusions || []) {
      if (!c.confusedWith) continue;
      if (!memSurahs.has(Number(c.s)) || !memSurahs.has(Number(c.confusedWith.s))) continue;
      const pk = `${c.s}:${c.a}<->${c.confusedWith.s}:${c.confusedWith.a}`;
      if (!seenPair.has(pk)) {
        seenPair.add(pk);
        pairPool.push({
          qid: `pair:${pk}`,
          a: { s: c.s, a: c.a },
          b: { s: c.confusedWith.s, a: c.confusedWith.a },
          source: 'لخبطاتك المسجلة · نص المصحف العثماني',
          rule: null
        });
      }
    }

    // Priority 2: Verified shared verbal matches inside user's memorized ranges
    for (const sp of findSharedPhrasePairsInMemorized(memPts)) {
      const pk = `${sp.a.s}:${sp.a.a}<->${sp.b.s}:${sp.b.a}`;
      if (!seenPair.has(pk)) {
        seenPair.add(pk);
        pairPool.push({ qid: `pair:${pk}`, ...sp });
      }
    }

    // Build concrete quiz questions strictly from memorized surahs (prioritizing due retry & pairs)
    const questions = [];
    const pushDueFirst = list => list.sort((x, y) => {
      const sx = stats[x.qid] || {}, sy = stats[y.qid] || {};
      const dx = sx.wrongCount > 0 && (!sx.dueKey || diffDays(sx.dueKey, k) >= 0) ? 1 : 0;
      const dy = sy.wrongCount > 0 && (!sy.dueKey || diffDays(sy.dueKey, k) >= 0) ? 1 : 0;
      return dy - dx;
    });

    for (const pr of pairPool.slice(0, 6)) {
      const tA = surah(pr.a.s)?.verses?.[pr.a.a - 1]?.text || '';
      const tB = surah(pr.b.s)?.verses?.[pr.b.a - 1]?.text || '';
      if (!tA || !tB) continue;

      // Type 1: "الفرق" (if differing words exist)
      const { tokA, tokB } = diffArabicWords(tA, tB);
      const diffA = tokA.find(x => x.diff)?.word;
      const diffB = tokB.find(x => x.diff)?.word;
      if (diffA && diffB && normLexWord(diffA) !== normLexWord(diffB)) {
        const extraWord = memPts.map(pt => surah(pt.s)?.verses?.[pt.a - 1]?.text?.trim().split(/\s+/).at(-1)).find(w => w && normLexWord(w) !== normLexWord(diffA) && normLexWord(w) !== normLexWord(diffB));
        const diffChoices = [
          { text: diffA, isRight: true },
          { text: diffB, isRight: false }
        ];
        if (extraWord) diffChoices.push({ text: extraWord, isRight: false });
        questions.push({
          qid: `${pr.qid}:diff`,
          kindLabel: 'الفرق',
          prompt: `أي كلمة تُميز موضع (${surah(pr.a.s).name} · آية ${pr.a.a}) في الآيتين؟`,
          pairA: pr.a,
          pairB: pr.b,
          choices: diffChoices,
          source: pr.source,
          rule: pr.rule
        });
      }

      // Type 2: "كمّل"
      const wA = tA.trim().split(/\s+/);
      if (wA.length >= 4) {
        const startFrag = wA.slice(0, Math.min(3, Math.floor(wA.length / 2))).join(' ');
        const endA = wA.slice(Math.min(3, Math.floor(wA.length / 2))).join(' ');
        const endB = tB.trim().split(/\s+/).slice(Math.min(3, Math.floor(tB.trim().split(/\s+/).length / 2))).join(' ') || tB;
        if (normLexWord(endA) !== normLexWord(endB)) {
          questions.push({
            qid: `${pr.qid}:complete`,
            kindLabel: 'كمّل',
            prompt: `كمّل آية (${surah(pr.a.s).name} · آية ${pr.a.a}): ﴿ ${startFrag} … ﴾`,
            pairA: pr.a,
            pairB: pr.b,
            choices: [
              { text: endA, isRight: true },
              { text: endB, isRight: false }
            ],
            source: pr.source,
            rule: pr.rule
          });
        }
      }
    }

    // Type 3 & 4: "في أي سورة؟" & "قبلها/بعدها" strictly from memorized surahs
    const surahArr = [...memSurahs];
    for (const pt of memPts.slice(0, 6)) {
      if (questions.length >= 6) break;
      const su = surah(pt.s);
      const txt = su?.verses?.[pt.a - 1]?.text || '';
      if (!txt) continue;

      if (surahArr.length >= 2) {
        const wrongSurahs = surahArr.filter(s => s !== pt.s).slice(0, 2);
        questions.push({
          qid: `surah:${pt.s}:${pt.a}`,
          kindLabel: 'في أي سورة؟',
          prompt: `في أي سورة وردت: ﴿ ${txt} ﴾؟`,
          pairA: pt,
          pairB: null,
          choices: [
            { text: su.name, isRight: true },
            ...wrongSurahs.map(ws => ({ text: surah(ws)?.name || `سورة ${ws}`, isRight: false }))
          ],
          source: 'نص المصحف العثماني (من سورك المحفوظة فقط)',
          rule: null
        });
      }

      if (pt.a < su.verses.length && su.verses.length >= 3) {
        const nextV = su.verses[pt.a]?.text || '';
        const nextWords = new Set(nextV.trim().split(/\s+/).map(normLexWord).filter(w => w.length >= 2));
        const candMap = new Map();
        const addCand = (sNum, aNum, txtCand) => {
          if (!txtCand || normLexWord(txtCand) === normLexWord(nextV)) return;
          if (sNum === pt.s && (aNum === pt.a || aNum === pt.a + 1)) return;
          const kCand = `${sNum}:${aNum}`;
          if (candMap.has(kCand)) return;
          const cWords = txtCand.trim().split(/\s+/).map(normLexWord).filter(w => w.length >= 2);
          const shared = cWords.filter(w => nextWords.has(w)).length;
          candMap.set(kCand, { text: txtCand, shared });
        };
        for (const pr of pairPool) {
          addCand(pr.a.s, pr.a.a, surah(pr.a.s)?.verses?.[pr.a.a - 1]?.text);
          addCand(pr.b.s, pr.b.a, surah(pr.b.s)?.verses?.[pr.b.a - 1]?.text);
        }
        for (const mpt of memPts) addCand(mpt.s, mpt.a, surah(mpt.s)?.verses?.[mpt.a - 1]?.text);
        const similarWrong = [...candMap.values()].filter(x => x.shared > 0).sort((a, b) => b.shared - a.shared).slice(0, 2);
        const wrongVs = similarWrong.length
          ? similarWrong
          : su.verses.filter((_, idx) => idx !== pt.a && idx !== pt.a - 1).slice(0, 2);
        if (nextV && wrongVs.length >= 1) {
          questions.push({
            qid: `after:${pt.s}:${pt.a}`,
            kindLabel: 'بعدها',
            prompt: `ما الآية التي تأتي مباشرة بعد: ﴿ ${txt} ﴾؟`,
            pairA: pt,
            pairB: { s: pt.s, a: pt.a + 1 },
            choices: [
              { text: nextV, isRight: true },
              ...wrongVs.map(wv => ({ text: wv.text, isRight: false }))
            ],
            source: `نص المصحف العثماني · ${su.name} (من محفوظك فقط)`,
            rule: null
          });
        }
      }
    }

    pushDueFirst(questions);
    const activeQs = questions.slice(0, 4);
    let idx = 0;
    let score = 0;

    const renderQ = () => {
      if (!activeQs.length || idx >= activeQs.length) {
        mutashabihatModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-quiz-modal" role="dialog" aria-modal="true"><button class="mem-modal-close" type="button" aria-label="إغلاق">×</button><div class="mem-modal-kicker">6.2 · اختبار المتشابهات</div><div class="meanings-quiz-done"><strong>${activeQs.length ? `انتهيت! أجبت ${score} من ${activeQs.length} ✓` : 'أضف المزيد من المحفوظ أو لخبطاتك لتوليد أسئلة متشابهات'}</strong><p>الأسئلة التي أخطأت فيها ستعود إليك في المراجعة بعد يومين (دون أي منافسة).</p><div class="mem-quick-actions"><button type="button" class="btn primary" data-close>إغلاق</button></div></div></div>`;
        mutashabihatModal.querySelector('.mem-modal-close').onclick = close;
        mutashabihatModal.querySelector('.mem-modal-backdrop').onclick = close;
        mutashabihatModal.querySelector('[data-close]').onclick = close;
        return;
      }

      const q = activeQs[idx];
      const stInfo = stats[q.qid];
      const isRetry = stInfo && stInfo.wrongCount > 0;
      const shift = (idx + (q.pairA?.a || 1)) % q.choices.length;
      const opts = q.choices.map((_, i) => q.choices[(i + shift) % q.choices.length]);

      mutashabihatModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-quiz-modal" role="dialog" aria-modal="true">
        <button class="mem-modal-close" type="button" aria-label="إغلاق">×</button>
        <div class="mem-modal-kicker">6.2 · اختبار المتشابهات — ${esc(q.kindLabel)}</div>
        <div class="meanings-quiz-meta"><span>سؤال ${idx + 1} من ${activeQs.length}</span><small>${isRetry ? 'مراجعة خطأ سابق' : 'من سورك المحفوظة'}</small></div>
        <p class="mem-help">ملاحظة: هذه الأسئلة متولّدة من نص المصحف نفسه (من سورك المحفوظة ولخبطاتك) وليست مأخوذة من كتاب متشابهات حتى الآن.</p>
        <div class="meanings-quiz-card">
          <div class="meanings-quiz-prompt">${esc(q.prompt)}</div>
          <div class="quiz-choice-list" role="group">
            ${opts.map((o, oi) => `<button type="button" class="quiz-choice-btn" data-mchoice="${oi}" data-right="${o.isRight ? '1' : '0'}">${esc(o.text)}</button>`).join('')}
          </div>
          <div id="mutashabihatRevealBox" hidden></div>
        </div>
        <footer class="meaning-book-footer">المصدر: ${esc(q.source)}</footer>
        <div class="mem-quick-actions" id="mutashabihatNextWrap" hidden>
          <button type="button" class="btn primary" id="mutashabihatNextBtn">${idx + 1 < activeQs.length ? 'السؤال التالي ←' : 'إنهاء الاختبار ✓'}</button>
        </div>
      </div>`;

      mutashabihatModal.querySelector('.mem-modal-close').onclick = close;
      mutashabihatModal.querySelector('.mem-modal-backdrop').onclick = close;
      const btns = [...mutashabihatModal.querySelectorAll('[data-mchoice]')];
      btns.forEach(btn => {
        btn.onclick = () => {
          const isRight = btn.dataset.right === '1';
          btns.forEach(b => {
            b.disabled = true;
            if (b.dataset.right === '1') b.classList.add('is-correct');
            else if (b === btn && !isRight) b.classList.add('is-wrong');
          });
          if (!stats[q.qid]) stats[q.qid] = { rightCount: 0, wrongCount: 0, dueKey: k };
          if (isRight) {
            score += 1;
            stats[q.qid].rightCount += 1;
            stats[q.qid].dueKey = addDays(k, 7);
          } else {
            stats[q.qid].wrongCount += 1;
            stats[q.qid].dueKey = addDays(k, 2);
          }
          save();

          const rev = mutashabihatModal.querySelector('#mutashabihatRevealBox');
          if (rev) {
            rev.hidden = false;
            const tA = q.pairA ? (surah(q.pairA.s)?.verses?.[q.pairA.a - 1]?.text || '') : '';
            const tB = q.pairB ? (surah(q.pairB.s)?.verses?.[q.pairB.a - 1]?.text || '') : '';
            let compHtml = '';
            if (tA && tB) {
              const { tokA, tokB } = diffArabicWords(tA, tB);
              compHtml = `<div class="confusion-pair-grid">
                <div class="confusion-side"><small>${esc(surah(q.pairA.s)?.name || '')} · آية ${q.pairA.a}</small><p>${tokA.map(t => `<span class="${t.diff ? 'diff-word-diff' : ''}">${esc(t.word)}</span>`).join(' ')}</p></div>
                <div class="confusion-side"><small>${esc(surah(q.pairB.s)?.name || '')} · آية ${q.pairB.a}</small><p>${tokB.map(t => `<span class="${t.diff ? 'diff-word-diff' : ''}">${esc(t.word)}</span>`).join(' ')}</p></div>
              </div>`;
            } else if (tA) {
              compHtml = `<div class="confusion-single-ayah"><small>${esc(surah(q.pairA.s)?.name || '')} · آية ${q.pairA.a}</small><p>${esc(tA)}</p></div>`;
            }
            const ruleHtml = q.rule ? `<div class="mutashabihat-rule-box"><b>ضابط من الكتاب:</b> ${esc(q.rule)}</div>` : '';
            rev.innerHTML = `<div class="quiz-feedback-note">${isRight ? 'إجابة صحيحة ✓' : 'إجابة غير صحيحة — سيعود هذا السؤال للمراجعة بعد يومين.'}</div>${compHtml}${ruleHtml}`;
          }
          mutashabihatModal.querySelector('#mutashabihatNextWrap').hidden = false;
        };
      });
      mutashabihatModal.querySelector('#mutashabihatNextBtn').onclick = () => { idx += 1; renderQ(); };
    };
    renderQ();
  }

  /* ── Stage 6.3: Surah Ordering Exercise ── */
  function openSurahOrderQuiz({ scope = null } = {}) {
    closeModal(surahOrderModal);
    surahOrderModal = document.createElement('div');
    surahOrderModal.className = 'mem-modal';
    document.body.appendChild(surahOrderModal);
    const close = () => closeModal(surahOrderModal);

    const k = today();
    const memArr = [...memorizedSurahSet()].sort((a, b) => a - b);
    let activeScope = scope || (memArr.length >= 2 ? 'memorized' : 'all');
    const poolSurahs = () => (activeScope === 'memorized' && memArr.length >= 2 ? memArr : quran.map(s => Number(s.s)));
    const stats = data.surahOrderQuiz?.stats || (data.surahOrderQuiz = { stats: {} }).stats;

    let qIdx = 0;
    let score = 0;
    const totalQ = 3;

    const buildQuestion = (stepNum) => {
      const pool = poolSurahs();
      // Prioritize due wrong surahs first
      const dueWrong = pool.filter(s => stats[`s:${s}`]?.wrongCount > 0 && (!stats[`s:${s}`].dueKey || diffDays(stats[`s:${s}`].dueKey, k) >= 0));
      const baseS = dueWrong[0] || pool[(stepNum * 3) % pool.length] || 1;
      const mode = (stepNum === 2 && pool.length >= 4) ? 'order4' : (stepNum % 2 === 1 ? 'opening' : 'neighbor');

      if (mode === 'order4') {
        const chosen = [];
        for (let i = 0; i < pool.length && chosen.length < 4; i++) {
          const idx = (i * 2 + stepNum) % pool.length;
          if (!chosen.includes(pool[idx])) chosen.push(pool[idx]);
        }
        chosen.sort((a, b) => a - b);
        const shuffled = [chosen[2], chosen[0], chosen[3], chosen[1]].filter(Boolean);
        return { mode, targetS: chosen[0], expected: chosen, shuffled };
      }

      if (mode === 'opening') {
        const su = surah(baseS);
        const openingText = su?.verses?.[0]?.text || '';
        const wrong = pool.filter(s => s !== baseS).slice(0, 2);
        while (wrong.length < 2) {
          const cand = ((baseS + wrong.length + 1) % 114) + 1;
          if (cand !== baseS && !wrong.includes(cand)) wrong.push(cand);
        }
        return {
          mode,
          targetS: baseS,
          prompt: `هذه بداية سورة (الاسم مخفي) — ما اسمها؟\n﴿ ${openingText} ﴾`,
          choices: [
            { s: baseS, name: su?.name || `سورة ${baseS}`, isRight: true },
            ...wrong.map(ws => ({ s: ws, name: surah(ws)?.name || `سورة ${ws}`, isRight: false }))
          ]
        };
      }

      // neighbor mode: which surah comes right after/before baseS
      const askNext = baseS < 114;
      const targetNeighbor = askNext ? baseS + 1 : baseS - 1;
      const wrong = pool.filter(s => s !== targetNeighbor && s !== baseS).slice(0, 2);
      while (wrong.length < 2) {
        const cand = ((targetNeighbor + wrong.length + 2) % 114) + 1;
        if (cand !== targetNeighbor && cand !== baseS && !wrong.includes(cand)) wrong.push(cand);
      }
      return {
        mode: 'neighbor',
        targetS: targetNeighbor,
        prompt: askNext
          ? `أي سورة تأتي مباشرة بعد «${surah(baseS)?.name || ''}» في ترتيب المصحف؟`
          : `أي سورة تأتي مباشرة قبل «${surah(baseS)?.name || ''}» في ترتيب المصحف؟`,
        choices: [
          { s: targetNeighbor, name: surah(targetNeighbor)?.name || '', isRight: true },
          ...wrong.map(ws => ({ s: ws, name: surah(ws)?.name || '', isRight: false }))
        ]
      };
    };

    const renderScreen = () => {
      if (qIdx >= totalQ) {
        surahOrderModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-quiz-modal" role="dialog" aria-modal="true"><button class="mem-modal-close" type="button" aria-label="إغلاق">×</button><div class="mem-modal-kicker">6.3 · تمرين ترتيب السور</div><div class="meanings-quiz-done"><strong>أحسنت! أتممت التمرين ✓</strong><p>أجبت ${score} من ${totalQ} بشكل صحيح — الأخطاء ستعود للمراجعة بعد يومين (دون منافسة).</p><div class="mem-quick-actions"><button type="button" class="btn primary" data-close>إغلاق</button></div></div></div>`;
        surahOrderModal.querySelector('.mem-modal-close').onclick = close;
        surahOrderModal.querySelector('.mem-modal-backdrop').onclick = close;
        surahOrderModal.querySelector('[data-close]').onclick = close;
        return;
      }

      const q = buildQuestion(qIdx);
      const scopeBar = `<div class="surah-order-scope-bar">
        <button type="button" class="repeat-pill ${activeScope === 'memorized' ? 'active' : ''}" data-scope="memorized" ${memArr.length < 2 ? 'disabled' : ''}>من محفوظي (${memArr.length})</button>
        <button type="button" class="repeat-pill ${activeScope === 'all' ? 'active' : ''}" data-scope="all">المصحف كله (114)</button>
      </div>`;

      if (q.mode === 'order4') {
        let curOrder = [...q.shuffled];
        const drawSort = () => {
          surahOrderModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-quiz-modal" role="dialog" aria-modal="true">
            <button class="mem-modal-close" type="button" aria-label="إغلاق">×</button>
            <div class="mem-modal-kicker">6.3 · تمرين ترتيب السور (الترتيب مخفي)</div>
            ${scopeBar}
            <div class="meanings-quiz-meta"><span>تمرين ${qIdx + 1} من ${totalQ}</span><small>رتّب 4 سور حسب ترتيب المصحف</small></div>
            <div class="surah-sort-list" id="surahSortList">
              ${curOrder.map((sNum, i) => `<div class="surah-sort-row" draggable="true" data-sort-idx="${i}" data-snum="${sNum}">
                <strong>${esc(surah(sNum)?.name || '')}</strong>
                <div class="surah-sort-btns">
                  <button type="button" class="btn" data-move="-1" data-idx="${i}" ${i === 0 ? 'disabled' : ''} aria-label="أعلى">↑</button>
                  <button type="button" class="btn" data-move="1" data-idx="${i}" ${i === curOrder.length - 1 ? 'disabled' : ''} aria-label="أسفل">↓</button>
                </div>
              </div>`).join('')}
            </div>
            <div class="quiz-feedback-note" id="surahOrderFb" hidden></div>
            <div class="mem-quick-actions">
              <button type="button" class="btn primary" id="surahOrderCheckBtn">تحقق من الترتيب ✓</button>
              <button type="button" class="btn primary" id="surahOrderNextBtn" hidden>إنهاء التمرين ✓</button>
            </div>
          </div>`;

          surahOrderModal.querySelector('.mem-modal-close').onclick = close;
          surahOrderModal.querySelector('.mem-modal-backdrop').onclick = close;
          surahOrderModal.querySelectorAll('[data-scope]').forEach(b => b.onclick = () => {
            activeScope = b.dataset.scope; qIdx = 0; score = 0; renderScreen();
          });
          surahOrderModal.querySelectorAll('[data-move]').forEach(btn => {
            btn.onclick = () => {
              const i = Number(btn.dataset.idx), d = Number(btn.dataset.move);
              if (i + d < 0 || i + d >= curOrder.length) return;
              [curOrder[i], curOrder[i + d]] = [curOrder[i + d], curOrder[i]];
              drawSort();
            };
          });
          let dragIdx = null;
          surahOrderModal.querySelectorAll('.surah-sort-row').forEach(row => {
            row.ondragstart = () => { dragIdx = Number(row.dataset.sortIdx); };
            row.ondragover = e => e.preventDefault();
            row.ondrop = () => {
              const dropIdx = Number(row.dataset.sortIdx);
              if (dragIdx == null || dragIdx === dropIdx) return;
              const [moved] = curOrder.splice(dragIdx, 1);
              curOrder.splice(dropIdx, 0, moved);
              dragIdx = null;
              drawSort();
            };
          });
          surahOrderModal.querySelector('#surahOrderCheckBtn').onclick = () => {
            const isRight = curOrder.every((v, i) => v === q.expected[i]);
            if (isRight) score += 1;
            const keyId = `s:${q.targetS}`;
            stats[keyId] = stats[keyId] || { rightCount: 0, wrongCount: 0, dueKey: k };
            if (isRight) { stats[keyId].rightCount += 1; stats[keyId].dueKey = addDays(k, 7); }
            else { stats[keyId].wrongCount += 1; stats[keyId].dueKey = addDays(k, 2); }
            save();
            const fb = surahOrderModal.querySelector('#surahOrderFb');
            fb.hidden = false;
            fb.textContent = isRight
              ? 'ترتيب صحيح! ما شاء الله ✓'
              : `الترتيب الصحيح: ${q.expected.map(s => surah(s)?.name).join(' ← ')} (سيعود لاحقًا للمراجعة)`;
            surahOrderModal.querySelector('#surahOrderCheckBtn').hidden = true;
            surahOrderModal.querySelector('#surahOrderNextBtn').hidden = false;
          };
          surahOrderModal.querySelector('#surahOrderNextBtn').onclick = () => { qIdx += 1; renderScreen(); };
        };
        drawSort();
        return;
      }

      const shift = (qIdx + q.targetS) % q.choices.length;
      const opts = q.choices.map((_, i) => q.choices[(i + shift) % q.choices.length]);
      surahOrderModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-quiz-modal" role="dialog" aria-modal="true">
        <button class="mem-modal-close" type="button" aria-label="إغلاق">×</button>
        <div class="mem-modal-kicker">6.3 · تمرين ترتيب السور (الأسماء والأرقام مخفية)</div>
        ${scopeBar}
        <div class="meanings-quiz-meta"><span>سؤال ${qIdx + 1} من ${totalQ}</span><small>${activeScope === 'memorized' ? 'من سورك المحفوظة' : 'المصحف كله'}</small></div>
        <div class="meanings-quiz-card">
          <div class="meanings-quiz-prompt">${esc(q.prompt).replace(/\n/g, '<br>')}</div>
          <div class="quiz-choice-list" role="group">
            ${opts.map((o, oi) => `<button type="button" class="quiz-choice-btn" data-schoice="${oi}" data-right="${o.isRight ? '1' : '0'}">${esc(o.name)}</button>`).join('')}
          </div>
          <div class="quiz-feedback-note" id="surahOrderFb" hidden></div>
        </div>
        <div class="mem-quick-actions" id="surahOrderNextWrap" hidden>
          <button type="button" class="btn primary" id="surahOrderNextBtn">${qIdx + 1 < totalQ ? 'السؤال التالي ←' : 'عرض النتيجة ✓'}</button>
        </div>
      </div>`;

      surahOrderModal.querySelector('.mem-modal-close').onclick = close;
      surahOrderModal.querySelector('.mem-modal-backdrop').onclick = close;
      surahOrderModal.querySelectorAll('[data-scope]').forEach(b => b.onclick = () => {
        activeScope = b.dataset.scope; qIdx = 0; score = 0; renderScreen();
      });
      const btns = [...surahOrderModal.querySelectorAll('[data-schoice]')];
      btns.forEach(btn => {
        btn.onclick = () => {
          const isRight = btn.dataset.right === '1';
          btns.forEach(b => {
            b.disabled = true;
            if (b.dataset.right === '1') b.classList.add('is-correct');
            else if (b === btn && !isRight) b.classList.add('is-wrong');
          });
          const keyId = `s:${q.targetS}`;
          stats[keyId] = stats[keyId] || { rightCount: 0, wrongCount: 0, dueKey: k };
          if (isRight) { score += 1; stats[keyId].rightCount += 1; stats[keyId].dueKey = addDays(k, 7); }
          else { stats[keyId].wrongCount += 1; stats[keyId].dueKey = addDays(k, 2); }
          save();
          const fb = surahOrderModal.querySelector('#surahOrderFb');
          fb.hidden = false;
          fb.textContent = isRight ? 'إجابة صحيحة ✓' : 'إجابة غير صحيحة — ستعود للمراجعة بعد يومين.';
          surahOrderModal.querySelector('#surahOrderNextWrap').hidden = false;
        };
      });
      surahOrderModal.querySelector('#surahOrderNextBtn').onclick = () => { qIdx += 1; renderScreen(); };
    };

    renderScreen();
  }

  /* ── Stage 8: Listening Queue ("قايمة الاستماع") & Echo Mode ("ردد ورا الشيخ") ── */
  function defaultReciterFolder() {
    return hifzReciter().folder;
  }
  function reciterInfo(folder) {
    const recList = window.RAFIQ_RECITERS || [];
    return recList.find(r => r.folder === folder) || recList[0] || { name: 'القارئ الافتراضي', folder: folder || 'Husary_128kbps', source: 'everyayah', mode: 'verse' };
  }
  function isSurahFullyMemorized(sNum) {
    const total = count(sNum);
    if (!total) return false;
    const ranges = [...allItems(), ...(data.reviewQueue?.segments || [])].filter(r => r?.start && r?.end);
    let covered = 0;
    for (let a = 1; a <= total; a++) {
      const pt = { s: Number(sNum), a };
      if (ranges.some(r => cmp(pt, r.start) >= 0 && cmp(pt, r.end) <= 0)) covered++;
    }
    return covered >= total;
  }
  function splitSurahIntoListenParts(sNum, partsCount = 1) {
    const total = Math.max(1, count(sNum));
    const parts = Math.max(1, Math.min(6, Math.min(total, Number(partsCount || 1))));
    if (parts === 1) return [{ partIndex: null, partTotal: null, startAyah: 1, endAyah: total }];
    const out = [];
    const per = total / parts;
    let cur = 1;
    for (let i = 0; i < parts && cur <= total; i++) {
      const end = i === parts - 1 ? total : Math.min(total, Math.max(cur, Math.round((i + 1) * per)));
      out.push({ partIndex: i + 1, partTotal: parts, startAyah: cur, endAyah: end });
      cur = end + 1;
    }
    return out;
  }
  function ensureListeningQueue() {
    if (!data.listeningQueue || typeof data.listeningQueue !== 'object') {
      data.listeningQueue = clone(DEFAULT.listeningQueue);
    }
    if (!Array.isArray(data.listeningQueue.items)) data.listeningQueue.items = [];
    return data.listeningQueue;
  }
  function getListeningSettings() {
    const lq = ensureListeningQueue();
    return { enabled: lq.enabled !== false, defaultTargetDays: lq.defaultTargetDays };
  }
  function setListeningSettings({ enabled, defaultTargetDays } = {}) {
    const lq = ensureListeningQueue();
    if (typeof enabled === 'boolean') lq.enabled = enabled;
    if (defaultTargetDays !== undefined) {
      lq.defaultTargetDays = (defaultTargetDays === null || defaultTargetDays === 'free')
        ? null
        : Math.max(1, Math.min(60, Number(defaultTargetDays) || 7));
    }
    save(); render(); renderHomeCore();
    document.dispatchEvent(new CustomEvent('rafiq-listening-settings-change', { detail: getListeningSettings() }));
    return getListeningSettings();
  }
  function addToListeningQueue(sNum, { reciterFolder = null, targetDays = undefined, partsCount = 1 } = {}) {
    const s = Math.max(1, Math.min(114, Number(sNum) || 1));
    const lq = ensureListeningQueue();
    lq.enabled = true;
    const rec = reciterFolder || defaultReciterFolder();
    const td = targetDays === undefined ? lq.defaultTargetDays : ((targetDays === null || targetDays === 'free' || Number(targetDays) === 0) ? null : Math.max(1, Math.min(60, Number(targetDays))));
    const chunks = splitSurahIntoListenParts(s, partsCount);
    const created = [];
    for (const ch of chunks) {
      const exists = lq.items.some(x => !x.movedToHifz && Number(x.s) === s && Number(x.startAyah) === ch.startAyah && Number(x.endAyah) === ch.endAyah);
      if (exists) continue;
      const item = {
        id: makeId('lq'),
        s,
        partIndex: ch.partIndex,
        partTotal: ch.partTotal,
        startAyah: ch.startAyah,
        endAyah: ch.endAyah,
        reciterFolder: rec,
        targetDays: td,
        listenedDays: [],
        repeatSessions: 0,
        movedToHifz: false,
        addedKey: today()
      };
      lq.items.push(item);
      created.push(item);
    }
    save(); render(); renderHomeCore();
    if (created.length) {
      toast(`تمت إضافة ${surah(s)?.name || `سورة ${s}`} إلى قايمة الاستماع ✓`);
    } else {
      toast('هذا الموضع موجود بالفعل في قايمة الاستماع.');
    }
    return created;
  }
  function removeFromListeningQueue(id) {
    const lq = ensureListeningQueue();
    const before = lq.items.length;
    lq.items = lq.items.filter(x => x.id !== id);
    if (lq.items.length !== before) { save(); render(); renderHomeCore(); return true; }
    return false;
  }
  function setListeningItemReciter(id, reciterFolder) {
    const lq = ensureListeningQueue();
    const item = lq.items.find(x => x.id === id);
    if (!item) return false;
    item.reciterFolder = String(reciterFolder || defaultReciterFolder());
    save(); render(); renderHomeCore();
    return true;
  }
  function logListeningDay(id, key = today(), sourceLabel = 'external') {
    const lq = ensureListeningQueue();
    const item = lq.items.find(x => x.id === id);
    if (!item) return null;
    item.listenedDays = Array.isArray(item.listenedDays) ? item.listenedDays : [];
    if (!item.listenedDays.includes(key)) {
      item.listenedDays.push(key);
      save(); render(); renderHomeCore();
      const sName = surah(item.s)?.name || `سورة ${item.s}`;
      toast(sourceLabel === 'in-app'
        ? `تم احتساب استماع اليوم لسورة ${sName} (وصلت 80%+) ✓`
        : `تم تسجيل استماع اليوم لسورة ${sName} ✓`);
    }
    return clone(item);
  }
  function recordInAppListeningProgress(sNum, ratio = 0, ayahNum = null, key = today()) {
    if (Number(ratio) < 0.8) return null;
    const lq = ensureListeningQueue();
    if (lq.enabled === false) return null;
    const active = lq.items.filter(x => !x.movedToHifz && Number(x.s) === Number(sNum));
    if (!active.length) return null;
    const target = (ayahNum != null
      ? active.find(x => Number(ayahNum) >= Number(x.startAyah) && Number(ayahNum) <= Number(x.endAyah))
      : null) || active[0];
    if (!target) return null;
    if ((target.listenedDays || []).includes(key)) return clone(target);
    return logListeningDay(target.id, key, 'in-app');
  }
  function recordEchoCompletion(id, increment = 1) {
    const lq = ensureListeningQueue();
    const item = lq.items.find(x => x.id === id);
    if (!item) return null;
    item.repeatSessions = Math.max(0, Number(item.repeatSessions || 0)) + Math.max(1, Number(increment || 1));
    save(); render(); renderHomeCore();
    return clone(item);
  }
  function getActiveListeningItem() {
    const lq = ensureListeningQueue();
    if (lq.enabled === false) return null;
    return lq.items.find(x => !x.movedToHifz) || null;
  }
  function isListeningItemReady(item) {
    if (!item || item.movedToHifz) return false;
    if (item.targetDays == null) return false;
    return (item.listenedDays || []).length >= Number(item.targetDays);
  }
  function playListeningItem(id) {
    const lq = ensureListeningQueue();
    const item = lq.items.find(x => x.id === id);
    if (!item) return;
    const rec = reciterInfo(item.reciterFolder || defaultReciterFolder());
    const startIdx = Math.max(0, (item.startAyah || 1) - 1);
    if (window.RAFIQ_API?.playRecitation) {
      window.RAFIQ_API.playRecitation(rec, item.s, startIdx, 0);
    } else {
      playRange({ start: point(item.s, item.startAyah || 1), end: point(item.s, item.endAyah || 1) });
    }
  }
  function startListeningItemInHifz(id) {
    const lq = ensureListeningQueue();
    const item = lq.items.find(x => x.id === id);
    if (!item) return null;
    const startA = Math.max(1, Number(item.startAyah || 1));
    const endA = Math.max(startA, Number(item.endAyah || count(item.s) || startA));
    const startPg = window.RAFIQ_QURAN_INDEX?.pageForAyah?.(item.s, startA) || 1;
    item.movedToHifz = true;
    const hasGoalsNow = Array.isArray(data.plan.goals) && data.plan.goals.length > 0;
    if (hasGoalsNow || item.partTotal > 1) {
      data.plan.goals = Array.isArray(data.plan.goals) ? data.plan.goals : [];
      data.plan.goals.unshift({ start: { s: item.s, a: startA }, end: { s: item.s, a: endA } });
      data.plan.activeGoalIndex = 0;
      data.plan.goalCursor = { s: item.s, a: startA };
      data.plan.enabled = true;
      data.plan.autoEnabled = true;
      if (!data.plan.unit || data.plan.unit === 'ayahs') {
        data.plan.unit = 'page';
        data.plan.amount = 1;
      }
      data.plan.mode = 'goal';
    } else {
      data.plan = {
        ...data.plan,
        enabled: true,
        autoEnabled: true,
        mode: 'rate',
        unit: data.plan.unit === 'juz' || data.plan.unit === 'surah' ? 'page' : (data.plan.unit || 'page'),
        amount: normPlanAmount(data.plan.unit || 'page', data.plan.amount || 1),
        startSurah: item.s,
        startAyah: startA,
        startIndex: startPg,
        cursor: { s: item.s, a: startA }
      };
    }
    save(); syncPlanInputs(); render(); renderHomeCore();
    const sName = surah(item.s)?.name || `سورة ${item.s}`;
    toast(`بدأت حفظ ${sName} من ص ${startPg} ✓ — والأجزاء التالية باقية في الاستماع`);
    return clone(item);
  }

  function openEchoMode(idOrSurah) {
    closeModal(echoModal);
    const lq = ensureListeningQueue();
    let item = typeof idOrSurah === 'string'
      ? lq.items.find(x => x.id === idOrSurah)
      : (typeof idOrSurah === 'number' ? lq.items.find(x => !x.movedToHifz && x.s === idOrSurah) : idOrSurah);
    if (!item && typeof idOrSurah === 'number') {
      item = addToListeningQueue(idOrSurah)[0];
    }
    if (!item) { toast('اختر سورة من قايمة الاستماع أولًا.'); return; }

    const su = surah(item.s);
    const sName = su?.name || `سورة ${item.s}`;
    const startA = Math.max(1, Number(item.startAyah || 1));
    const endA = Math.max(startA, Math.min(count(item.s), Number(item.endAyah || count(item.s))));
    const totalAyahs = endA - startA + 1;
    let curAyah = startA;
    let stateMode = 'idle'; // idle | playing | echoing
    let audioEl = null;
    let echoTimer = null;
    let echoTick = null;

    const cleanup = () => {
      if (echoTimer) { clearTimeout(echoTimer); echoTimer = null; }
      if (echoTick) { clearInterval(echoTick); echoTick = null; }
      if (audioEl) {
        audioEl.onended = null;
        audioEl.onerror = null;
        try { audioEl.pause(); } catch {}
        audioEl = null;
      }
      stateMode = 'idle';
    };

    echoModal = document.createElement('div');
    echoModal.className = 'mem-modal';
    const recList = window.RAFIQ_RECITERS || [];
    const verseReciters = recList.filter(r => r.mode !== 'surah');
    const chosenRec = reciterInfo(item.reciterFolder || defaultReciterFolder());
    const isSurahModeReciter = chosenRec.mode === 'surah';
    let activeVerseRec = isSurahModeReciter ? (verseReciters[0] || chosenRec) : chosenRec;
    const surahReciterNotice = isSurahModeReciter
      ? `<div class="echo-surah-warning" id="echoSurahReciterNotice">تنبيه: القارئ <b>«${esc(chosenRec.name)}»</b> تلاوته سورة كاملة فقط ولا يدعم التوقف آية بآية في هذا الوضع. نقترح اختيار قارئ بنظام آية بآية مثل <b>«${esc(activeVerseRec.name)}»</b> من القائمة أدناه.</div>`
      : '';

    echoModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-echo-modal" role="dialog" aria-modal="true">
      <button class="mem-modal-close" type="button" aria-label="إغلاق">×</button>
      <div class="mem-modal-kicker">🎙️ وضع «ردد ورا الشيخ»</div>
      <p class="mem-hifz-note">${esc(HIFZ_NOTE)}</p>
      <h3>${esc(sName)}${item.partTotal > 1 ? ` · جزء ${item.partIndex} من ${item.partTotal}` : ''}</h3>
      <p class="mem-help">القارئ يقرأ الآية ثم يسكت مدة تساويها لتردد بعده، ويُحتسب الترديد تلقائيًا بعد سماعها.</p>
      ${surahReciterNotice}
      <div class="echo-meta-bar">
        <label>قارئ الترديد (آية بآية)<select id="echoReciterSelect">${(verseReciters.length ? verseReciters : recList).map(r => `<option value="${esc(r.folder)}" ${r.folder === activeVerseRec.folder ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>
        <div class="echo-count-badge">مرات الترديد: <b id="echoRepeatCount">${item.repeatSessions || 0}</b></div>
      </div>
      <div class="echo-ayah-card">
        <div class="echo-ayah-ref" id="echoAyahRef">آية ${curAyah} من ${endA}</div>
        <div class="echo-ayah-text" id="echoAyahText"></div>
      </div>
      <div class="echo-phase-box" id="echoPhaseBox">
        <strong id="echoPhaseLabel">جاهز — اضغط ابدأ الترديد</strong>
        <div class="repeat-progress-track"><div class="repeat-progress-fill" id="echoPhaseBar" style="width:0%"></div></div>
      </div>
      <p class="mem-help echo-status" id="echoStatus" role="status" aria-live="polite"></p>
      <div class="mem-quick-actions">
        <button type="button" class="btn primary" id="echoStartBtn">▶ ابدأ الترديد</button>
        <button type="button" class="btn" id="echoNextBtn">✓ رددت ← الآية التالية</button>
        <button type="button" class="btn" id="echoStopBtn" disabled>■ إيقاف</button>
      </div>
    </div>`;
    document.body.appendChild(echoModal);

    const close = () => { cleanup(); closeModal(echoModal); };
    echoModal.querySelector('.mem-modal-close').onclick = close;
    echoModal.querySelector('.mem-modal-backdrop').onclick = close;

    const refEl = echoModal.querySelector('#echoAyahRef');
    const txtEl = echoModal.querySelector('#echoAyahText');
    const cntEl = echoModal.querySelector('#echoRepeatCount');
    const phaseLabel = echoModal.querySelector('#echoPhaseLabel');
    const phaseBar = echoModal.querySelector('#echoPhaseBar');
    const startBtn = echoModal.querySelector('#echoStartBtn');
    const stopBtn = echoModal.querySelector('#echoStopBtn');
    const statusEl = echoModal.querySelector('#echoStatus');
    const setStatus = (msg = '') => { if (statusEl) statusEl.textContent = msg; };

    const renderAyah = () => {
      const txt = su?.verses?.[curAyah - 1]?.text || '';
      if (refEl) refEl.textContent = `آية ${curAyah} من ${endA} (${curAyah - startA + 1} / ${totalAyahs})`;
      if (txtEl) txtEl.textContent = txt;
      if (cntEl) cntEl.textContent = String(item.repeatSessions || 0);
    };
    renderAyah();

    echoModal.querySelector('#echoReciterSelect')?.addEventListener('change', e => {
      activeVerseRec = reciterInfo(e.target.value);
      // التنبيه بيختفي أول ما يختار قارئ آية بآية (وده الحل اللي التنبيه بيقترحه)
      const notice = echoModal.querySelector('#echoSurahReciterNotice');
      if (notice) notice.hidden = activeVerseRec.mode !== 'surah';
    });

    const beginEchoSilence = (durationMs) => {
      if (!echoModal?.isConnected) return;
      stateMode = 'echoing';
      const ms = Math.max(1200, Math.min(25000, Math.round(durationMs || 2000)));
      const started = Date.now();
      if (phaseLabel) phaseLabel.textContent = `🎙️ دورك الآن — ردّد الآية (${Math.max(1, Math.round(ms / 1000))} ث)`;
      if (phaseBar) phaseBar.style.width = '0%';
      if (echoTick) clearInterval(echoTick);
      echoTick = setInterval(() => {
        const pct = Math.min(100, Math.round(((Date.now() - started) / ms) * 100));
        if (phaseBar) phaseBar.style.width = `${pct}%`;
      }, 100);
      echoTimer = setTimeout(() => {
        if (echoTick) { clearInterval(echoTick); echoTick = null; }
        if (phaseBar) phaseBar.style.width = '100%';
        recordEchoCompletion(item.id, 1);
        renderAyah();
        if (curAyah < endA) {
          curAyah += 1;
          renderAyah();
          playCurrentEchoAyah();
        } else {
          cleanup();
          startBtn.disabled = false;
          stopBtn.disabled = true;
          if (phaseLabel) phaseLabel.textContent = 'أتممت ترديد الموضع كاملًا ✓';
        }
      }, ms);
    };

    const playCurrentEchoAyah = async () => {
      if (!echoModal?.isConnected) return;
      stateMode = 'playing';
      setStatus('');
      startBtn.disabled = true;
      stopBtn.disabled = false;
      if (phaseLabel) phaseLabel.textContent = `🔊 القارئ يقرأ آية ${curAyah} (${activeVerseRec.name})…`;
      if (phaseBar) phaseBar.style.width = '30%';

      const sStr = String(item.s).padStart(3, '0'), aStr = String(curAyah).padStart(3, '0');
      const url = activeVerseRec.source === 'mp3quran'
        ? `${activeVerseRec.server}${sStr}.mp3`
        : `https://everyayah.com/data/${activeVerseRec.folder}/${sStr}${aStr}.mp3`;
      const playable = await window.RAFIQ_CONTENT?.getPlayableAudio?.(url) || url;
      if (!echoModal?.isConnected || stateMode !== 'playing') return;

      const tStart = performance.now();
      let settled = false;
      const failAudio = () => {
        if (settled || stateMode !== 'playing' || !echoModal?.isConnected) return;
        settled = true;
        cleanup();
        startBtn.disabled = false;
        stopBtn.disabled = true;
        if (phaseBar) phaseBar.style.width = '0%';
        if (phaseLabel) phaseLabel.textContent = 'الصوت مش متاح دلوقتي';
        setStatus('الصوت مش متاح دلوقتي — تأكد من الاتصال بالإنترنت أو نزّل التلاوة الأول. مش هيتحسب أي ترديد لوحده، ولو رددت بنفسك دوس «رددت ← الآية التالية».');
      };
      try {
        audioEl = new Audio(playable);
        audioEl.onended = () => {
          if (settled || stateMode !== 'playing' || !echoModal?.isConnected) return;
          settled = true;
          const playedMs = (audioEl?.duration && Number.isFinite(audioEl.duration)) ? audioEl.duration * 1000 : (performance.now() - tStart);
          beginEchoSilence(Math.max(1200, playedMs));
        };
        audioEl.onerror = failAudio;
        await audioEl.play();
      } catch {
        failAudio();
      }
    };

    startBtn.onclick = () => { cleanup(); playCurrentEchoAyah(); };
    stopBtn.onclick = () => {
      cleanup();
      startBtn.disabled = false;
      stopBtn.disabled = true;
      if (phaseLabel) phaseLabel.textContent = 'متوقف مؤقتًا';
      if (phaseBar) phaseBar.style.width = '0%';
    };
    echoModal.querySelector('#echoNextBtn').onclick = () => {
      const wasRunning = stateMode !== 'idle';
      cleanup();
      recordEchoCompletion(item.id, 1);
      if (curAyah < endA) curAyah += 1;
      renderAyah();
      if (wasRunning) playCurrentEchoAyah();
      else {
        startBtn.disabled = false;
        stopBtn.disabled = true;
        if (phaseLabel) phaseLabel.textContent = `تم احتساب الترديد (${item.repeatSessions}) ✓`;
      }
    };
  }

  function openListeningQueueModal() {
    closeModal(listenQueueModal);
    listenQueueModal = document.createElement('div');
    listenQueueModal.className = 'mem-modal';
    const recList = window.RAFIQ_RECITERS || [];
    const lq = ensureListeningQueue();

    listenQueueModal.innerHTML = `<div class="mem-modal-backdrop"></div><div class="mem-modal-card mem-listen-queue-modal" role="dialog" aria-modal="true">
      <button class="mem-modal-close" type="button" aria-label="إغلاق">×</button>
      <div class="mem-modal-kicker">8 · قايمة الاستماع (اسمع قبل ما تحفظ)</div>
      <h3>استمع وردّد قبل الحفظ</h3>
      <p class="mem-help">ناس كتير بتلاقي الحفظ أسهل لما تسمع الأول. خطوة مقترحة وهادئة — لا تمنع الحفظ في أي وقت، ولا ينكسر عدّادها لو فاتك يوم.</p>
      <p class="mem-hifz-note">${esc(HIFZ_NOTE)}</p>
      <div class="listen-add-box">
        <div class="listen-add-grid">
          <label><span>السورة (غير المحفوظة)</span><select id="listenAddSurah"></select></label>
          <label><span>القارئ لهذه السورة</span><select id="listenAddReciter"></select></label>
          <label><span>مدة الاستماع</span><select id="listenAddDays"><option value="7">أسبوع (7 أيام)</option><option value="14">أسبوعين (14 يومًا)</option><option value="free">براحتي (مفتوحة)</option></select></label>
          <label><span>تقسيم السور الطويلة</span><select id="listenAddParts"><option value="1">السورة كاملة</option><option value="2">نصفين (2 جزء)</option><option value="3">3 أجزاء</option><option value="4">4 أجزاء</option></select></label>
        </div>
        <button type="button" class="btn primary" id="listenAddBtn">+ أضف لقايمة الاستماع</button>
      </div>
      <div class="listening-queue-list" id="listeningQueueList"></div>
    </div>`;
    document.body.appendChild(listenQueueModal);

    const close = () => closeModal(listenQueueModal);
    listenQueueModal.querySelector('.mem-modal-close').onclick = close;
    listenQueueModal.querySelector('.mem-modal-backdrop').onclick = close;

    const surahSel = listenQueueModal.querySelector('#listenAddSurah');
    const recSel = listenQueueModal.querySelector('#listenAddReciter');
    const daysSel = listenQueueModal.querySelector('#listenAddDays');
    const partsSel = listenQueueModal.querySelector('#listenAddParts');

    if (surahSel) {
      surahSel.innerHTML = quran.map(s => {
        const mem = isSurahFullyMemorized(s.s);
        return `<option value="${s.s}" ${s.s === 7 && !mem ? 'selected' : ''}>${s.s}. ${esc(s.name)} (${count(s.s)} آية)${mem ? ' — محفوظة' : ''}</option>`;
      }).join('');
      const firstUnmem = quran.find(s => !isSurahFullyMemorized(s.s));
      if (firstUnmem && !isSurahFullyMemorized(7)) surahSel.value = '7';
      else if (firstUnmem) surahSel.value = String(firstUnmem.s);
    }
    if (recSel) {
      const defRec = defaultReciterFolder();
      recSel.innerHTML = recList.map(r => `<option value="${esc(r.folder)}" ${r.folder === defRec ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
    }
    if (daysSel) daysSel.value = lq.defaultTargetDays === null ? 'free' : String(lq.defaultTargetDays || 7);

    const renderItems = () => {
      const box = listenQueueModal.querySelector('#listeningQueueList');
      if (!box) return;
      const items = ensureListeningQueue().items.filter(x => !x.movedToHifz);
      if (!items.length) {
        box.innerHTML = '<div class="mem-empty">قايمة الاستماع فارغة حاليًا. أضف أي سورة تريد بناء ذاكرتها السمعية أولًا.</div>';
        return;
      }
      const k = today();
      box.innerHTML = items.map(item => {
        const sName = surah(item.s)?.name || `سورة ${item.s}`;
        const partTag = item.partTotal > 1 ? ` · جزء ${item.partIndex} من ${item.partTotal} (آيات ${item.startAyah}–${item.endAyah})` : '';
        const daysCount = (item.listenedDays || []).length;
        const target = item.targetDays;
        const pct = target ? Math.min(100, Math.round((daysCount / target) * 100)) : Math.min(100, daysCount * 15);
        const heardToday = (item.listenedDays || []).includes(k);
        const ready = isListeningItemReady(item);
        const recOpts = recList.map(r => `<option value="${esc(r.folder)}" ${r.folder === item.reciterFolder ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
        return `<article class="listen-q-card ${ready ? 'is-ready' : ''}" data-lq-id="${esc(item.id)}">
          <div class="listen-q-head">
            <div>
              <strong>${esc(sName)}${esc(partTag)}</strong>
              <small>سمعتها: <b>${target ? `${daysCount} / ${fmtCount(target, 'day')}` : fmtCount(daysCount, 'day')}</b> · رددت مع القارئ: <b>${fmtCount(item.repeatSessions || 0, 'time')}</b></small>
            </div>
            <label class="listen-q-reciter"><span>القارئ</span><select data-lq-reciter="${esc(item.id)}">${recOpts}</select></label>
          </div>
          <div class="today-listen-bar"><i style="width:${pct}%"></i></div>
          ${ready ? `<div class="today-listen-ready-banner"><span>«${esc(sName)}» جاهزة تحفظها، تبدأ؟</span><button type="button" class="btn primary" data-lq-start="${esc(item.id)}">ابدأ ←</button></div>` : ''}
          <div class="listen-q-actions">
            <button type="button" class="btn primary" data-lq-play="${esc(item.id)}">▶ استمع (يحسب عند 80%)</button>
            <button type="button" class="btn" data-lq-echo="${esc(item.id)}">🎙️ ردد ورا الشيخ</button>
            <button type="button" class="btn" data-lq-ext="${esc(item.id)}" ${heardToday ? 'disabled' : ''}>${heardToday ? '✓ سُمعت اليوم' : '✓ سمعتها برا التطبيق'}</button>
            ${!ready ? `<button type="button" class="btn" data-lq-start="${esc(item.id)}">ابدأ الحفظ الآن</button>` : ''}
            <button type="button" class="btn" data-lq-del="${esc(item.id)}">حذف</button>
          </div>
        </article>`;
      }).join('');

      box.querySelectorAll('[data-lq-reciter]').forEach(sel => {
        sel.onchange = () => { setListeningItemReciter(sel.dataset.lqReciter, sel.value); };
      });
      box.querySelectorAll('[data-lq-play]').forEach(btn => {
        btn.onclick = () => playListeningItem(btn.dataset.lqPlay);
      });
      box.querySelectorAll('[data-lq-echo]').forEach(btn => {
        btn.onclick = () => openEchoMode(btn.dataset.lqEcho);
      });
      box.querySelectorAll('[data-lq-ext]').forEach(btn => {
        btn.onclick = () => { logListeningDay(btn.dataset.lqExt, today(), 'external'); renderItems(); };
      });
      box.querySelectorAll('[data-lq-start]').forEach(btn => {
        btn.onclick = () => { startListeningItemInHifz(btn.dataset.lqStart); renderItems(); };
      });
      box.querySelectorAll('[data-lq-del]').forEach(btn => {
        btn.onclick = () => { removeFromListeningQueue(btn.dataset.lqDel); renderItems(); };
      });
    };

    listenQueueModal.querySelector('#listenAddBtn').onclick = () => {
      const s = Number(surahSel?.value || 7);
      const r = recSel?.value || defaultReciterFolder();
      const dRaw = daysSel?.value || '7';
      const td = dRaw === 'free' ? null : Number(dRaw);
      const p = Number(partsSel?.value || 1);
      addToListeningQueue(s, { reciterFolder: r, targetDays: td, partsCount: p });
      renderItems();
    };

    renderItems();
  }

  function bindGlobal() {
    document.addEventListener('rafiq-memorization-change', () => { render(); renderHomeCore(); });
    window.addEventListener('rafiq-view-change', e => { if ((e.detail?.view || e.detail) === 'progress') renderMushafProgressMap({ force: true }); });
    window.addEventListener('storage', e => { if (e.key === STORAGE_KEY) { data = load(); render(); renderHomeCore(); } });
  }
  function onReady() {
    if (ready) return; ready = true;
    loadQuran().then(async () => {
      if (data.plan && (data.plan._resolveStartFromPoint || (!data.plan.startIndex && data.plan.unit !== 'ayahs'))) {
        const pt = point(data.plan.startSurah || 1, data.plan.startAyah || 1);
        const mapped = data.plan.unit === 'surah' ? pt.s : await pointToUnitIndex(data.plan.unit, pt);
        if (mapped) { data.plan.startIndex = mapped; delete data.plan._resolveStartFromPoint; save(); }
      }
      ensureQueueSynced();
      injectUI(); syncPlanInputs(); bindGlobal(); render(); renderHomeCore();
    });
  }

  // المرحلة 13أ «رفيقك»: ملخص آخر 7 أيام (النهارده + 6 قبله) من البيانات الموجودة بس، من غير أي تسجيل جديد.
  // «يوم من خطتك» = يوم اتعمل فيه أي خطوة من الخطة (مراجعة / تثبيت / حفظ جديد / خطوة اتعلّمت ✓).
  // الصفحات = آيات اتحفظت / اتراجعت (من غير تكرار) ÷ عدد آيات الصفحة المدنية، مقرّبة لأقرب نص صفحة.
  function getWeeklySummary(days = 7, endKey = today()) {
    days = Math.max(1, Math.min(31, Number(days) || 7));
    const keys = Array.from({ length: days }, (_, i) => addDays(endKey, i - days + 1));
    const inWin = new Set(keys);
    const activeDays = new Set();
    const memPts = new Map(), revPts = new Map();
    const addPts = (map, pts) => { for (const p of pts) map.set(`${p.s}:${p.a}`, p); };
    const byId = new Map();
    for (const it of allItems()) if (it?.id) byId.set(it.id, it);
    for (const sg of (data.reviewQueue?.segments || [])) if (sg?.id) byId.set(sg.id, sg);
    for (const h of (data.history || [])) {
      if (!h?.key || !inWin.has(h.key)) continue;
      if (h.type === 'memorized') {
        activeDays.add(h.key);
        if (h.range && h.end) addPts(memPts, points(h.range, h.end));
        else addPts(memPts, expandItemPoints(byId.get(h.itemId)));
      } else if (h.type === 'review' || h.type === 'stabilization' || h.type === 'stabilization_failed') {
        activeDays.add(h.key);
        addPts(revPts, expandItemPoints(byId.get(h.itemId)));
      }
    }
    for (const it of allItems()) {
      if (it.origin === 'new' && inWin.has(it.createdKey)) { activeDays.add(it.createdKey); addPts(memPts, expandItemPoints(it)); }
      for (const h of [...(it.stabilizationHistory || []), ...(it.history || [])]) {
        if (h?.key && inWin.has(h.key)) { activeDays.add(h.key); addPts(revPts, expandItemPoints(it)); }
      }
    }
    for (const k of Object.keys(data.reviewQueue?.completedKeys || {})) if (inWin.has(k)) activeDays.add(k);
    for (const [k, list] of Object.entries(data.reviewQueue?.weakReviewedKeys || {})) if (inWin.has(k) && Array.isArray(list) && list.length) activeDays.add(k);
    const act = data.activeSession;
    if (act?.key && inWin.has(act.key) && (Object.values(act.stepsDone || {}).some(Boolean) || (act.done || []).length)) activeDays.add(act.key);
    const toPages = map => {
      const idx = window.RAFIQ_QURAN_INDEX;
      let total = 0;
      for (const p of map.values()) {
        const pg = idx?.pageForAyah?.(p.s, p.a);
        total += pg ? 1 / pageTotalAyahsCount(pg) : 1 / 15;
      }
      if (total <= 0) return 0;
      return Math.max(0.5, Math.round(total * 2) / 2);
    };
    // اقتراحات السؤال من بيانات المستخدم
    const qLabel = r => {
      if (!r?.start || !r?.end) return '';
      const [a, b] = orderedPair(r), sa = surah(a.s), sb = surah(b.s);
      if (!sa || !sb) return '';
      if (a.s === b.s) return (a.a === 1 && b.a === count(a.s)) ? sa.name : `${sa.name} ${a.a}–${b.a}`;
      return `${sa.name} ← ${sb.name}`;
    };
    const suggestions = [];
    const push = (text, from) => { if (text && !suggestions.some(x => x.text === text)) suggestions.push({ text, from }); };
    const segs = data.reviewQueue?.segments || [];
    if (segs.length) {
      const pi = Math.max(0, Math.min(segs.length - 1, Number(data.reviewQueue.pointerIdx || 0)));
      const nxt = qLabel(segs[pi]); if (nxt) push(`اسألني: راجعت ${nxt}؟`, 'queue');
    }
    for (const w of (data.reviewQueue?.weakList || []).slice(0, 2)) { const l = qLabel(w); if (l) push(`اسألني: ثبّت ${l}؟`, 'weak'); }
    for (const it of allItems().filter(i => i.phase === 'stabilizing').slice(0, 2)) { const l = qLabel(it); if (l) push(`اسألني: سمّعت ${l} من غير المصحف؟`, 'stabilizing'); }
    const lastNew = (data.items || []).filter(i => i.origin === 'new').sort((x, y) => cmp(y.end, x.end))[0];
    if (lastNew) { const nx = nextPoint(orderedPair(lastNew)[1]); if (nx && surah(nx.s)) push(`اسألني: بدأت أحفظ ${surah(nx.s).name}؟`, 'next-new'); }
    push('اسألني: سمّعت النهارده؟', 'generic');
    push('اسألني: ثبتّ على المراجعة الأسبوع ده؟', 'generic');
    return {
      startKey: keys[0], endKey: keys[keys.length - 1], days,
      daysActive: activeDays.size,
      perDay: keys.map(k => ({ key: k, weekday: weekdayName(k), active: activeDays.has(k) })),
      ayahsMemorized: memPts.size, ayahsReviewed: revPts.size,
      pagesMemorized: toPages(memPts), pagesReviewed: toPages(revPts),
      rangeText: `${fmtDate(keys[0], { day: 'numeric', month: 'long' })} – ${fmtDate(keys[keys.length - 1], { day: 'numeric', month: 'long' })}`,
      suggestions
    };
  }

  window.RAFIQ_MEM = {
    hifzReciter, HIFZ_NOTE, isNonHafsReciter,
    getData: () => clone(data),
    getWeeklySummary,
    plan: async () => await buildPlanForDay(),
    getMushafMap: getMushafMapData,
    renderMushafMap: () => renderMushafProgressMap({ force: true }),
    startSession,
    startCurrentStep,
    openRepetitionMode,
    openFreeRecitation,
    openPageMeaningsModal,
    openMeaningsQuiz,
    openLexicon,
    addLexiconEntries,
    getLexicon: () => clone(data.lexicon?.entries || {}),
    recordConfusion,
    removeConfusion,
    addRedWord,
    removeRedWord,
    advanceCleanRedWords,
    getRedWordsForPage,
    getConfusionsForPage,
    getAllConfusions: () => clone(data.confusions || []),
    openConfusionQuickModal,
    openConfusionsView,
    openMutashabihatQuiz,
    openSurahOrderQuiz,
    getListeningSettings,
    setListeningSettings,
    addToListeningQueue,
    removeFromListeningQueue,
    setListeningItemReciter,
    logListeningDay,
    recordInAppListeningProgress,
    recordEchoCompletion,
    getActiveListeningItem,
    isListeningItemReady,
    startListeningItemInHifz,
    openListeningQueueModal,
    openEchoMode,
    markStepDone,
    markNewSubstep,
    grade: (id, g, mistakes = null) => grade(id, g, today(), mistakes),
    recordMistakes: (itemOrSegId, mistakes, key = today()) => {
      const m = Math.max(0, Number(mistakes || 0));
      const derived = m === 0 ? 'easy' : m <= 3 ? 'good' : m <= 6 ? 'hard' : 'relearn';
      const qSeg = (data.reviewQueue?.segments || []).find(s => s.id === itemOrSegId);
      if (qSeg) {
        const res = completeQueueReview(qSeg, derived, m, key, 'queue');
        render(); renderHomeCore();
        return res;
      }
      return grade(itemOrSegId, derived, key, m);
    },
    addPrior: (s, a, es, ea) => addPrior({ start: point(s, a), end: point(es || s, ea || a) }),
    markNew: (s, a, es, ea) => recordExplicitNew({ start: point(s, a), end: point(es || s, ea || a) }),
    addGoal,
    setReviewMode,
    setWeeklyReviewConfig,
    setPlanPreset: ({ amount = 5, startSurah = 1, startAyah = 1, unit = 'ayahs', startIndex = null, reviewCycleDays = null } = {}) => {
      const u = PLAN_UNITS.includes(unit) ? unit : 'ayahs';
      let idx = Number(startIndex || 0);
      if (!idx && (u === 'page' || u === 'juz')) {
        idx = u === 'page'
          ? (window.RAFIQ_QURAN_INDEX?.pageForAyah?.(startSurah, startAyah) || 1)
          : (window.RAFIQ_QURAN_INDEX?.juzForAyah?.(startSurah, startAyah) || 1);
      }
      if (!idx) idx = u === 'surah' ? Math.max(1, Number(startSurah) || 1) : 1;
      data.plan = {
        ...data.plan,
        enabled: true,
        mode: hasGoal() ? 'goal' : 'rate',
        unit: u,
        amount: normPlanAmount(u, amount),
        startSurah: Math.max(1, Number(startSurah) || 1),
        startAyah: Math.max(1, Number(startAyah) || 1),
        startIndex: idx,
        reviewCycleDays: reviewCycleDays != null ? Math.max(1, Math.min(60, Number(reviewCycleDays) || 7)) : (data.plan.reviewCycleDays || 7),
        cursor: null
      };
      save(); render(); renderHomeCore();
    },
    suggestReviewCycle,
    previewQueueSplit: (ranges = [], days = 7) => computeQueueSplitSegments(ranges, days),
    applyOnboardingSetup: ({ priorRanges = [], dailyPlan = {}, reviewCycleDays = 7, autoSplit = true, listeningQueue = null } = {}) => {
      if (listeningQueue && typeof listeningQueue === 'object') {
        const lq = ensureListeningQueue();
        lq.enabled = listeningQueue.enabled !== false;
        if (listeningQueue.defaultTargetDays !== undefined) {
          lq.defaultTargetDays = listeningQueue.defaultTargetDays === null ? null : Math.max(1, Math.min(60, Number(listeningQueue.defaultTargetDays) || 7));
        }
      }
      const cycleDays = Math.max(1, Math.min(60, Number(reviewCycleDays || 7)));
      for (const r of (Array.isArray(priorRanges) ? priorRanges : [])) {
        if (!r?.start || !r?.end) continue;
        const [ps, pe] = orderedPair(r);
        if (allItems().some(i => overlap(i, { start: ps, end: pe }))) continue;
        const item = {
          id: makeId('prior'),
          origin: 'prior',
          start: ps,
          end: pe,
          createdKey: today(),
          phase: 'review',
          mode: data.plan.reviewMode || 'queue',
          dueKey: today(),
          interval: cycleDays,
          stability: cycleDays,
          difficulty: 5,
          history: [],
          lapses: 0,
          snoozedUntil: null
        };
        data.priorRanges.push(item);
        appendSegmentToQueueEnd(item);
      }
      const u = PLAN_UNITS.includes(dailyPlan.unit) ? dailyPlan.unit : 'page';
      const sSurah = Math.max(1, Math.min(114, Number(dailyPlan.startSurah) || 1));
      const sAyah = Math.max(1, Number(dailyPlan.startAyah) || 1);
      let idx = Number(dailyPlan.startIndex || 0);
      if (!idx && (u === 'page' || u === 'juz')) {
        idx = u === 'page'
          ? (window.RAFIQ_QURAN_INDEX?.pageForAyah?.(sSurah, sAyah) || 1)
          : (window.RAFIQ_QURAN_INDEX?.juzForAyah?.(sSurah, sAyah) || 1);
      }
      if (!idx) idx = u === 'surah' ? sSurah : 1;
      data.plan = {
        ...data.plan,
        enabled: true,
        autoEnabled: true,
        mode: hasGoal() ? 'goal' : 'rate',
        unit: u,
        amount: normPlanAmount(u, dailyPlan.amount ?? 1),
        startSurah: sSurah,
        startAyah: sAyah,
        startIndex: idx,
        reviewCycleDays: cycleDays,
        cursor: null
      };
      if (autoSplit && data.priorRanges.length) {
        autoSplitQueue(cycleDays, { silent: true });
      } else {
        save(); render(); renderHomeCore();
      }
      syncPlanInputs();
    },
    addDailyTask,
    removeDailyTask,
    getForecast: forecast,
    setDayLevel,
    getDayLevel,
    getDayLevelHistory,
    autoSplitQueue,
    splitQueueSegment,
    moveQueueSegment,
    editQueueSegment,
    removeQueueSegment,
    setQueuePointer,
    postponeTodayReview,
    undoLastQueueAction,
    addToWeakList,
    removeFromWeakList
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onReady, { once: true });
  else onReady();
})();
