// يبني توقيتات كلمات حفص (عبد الباسط مرتّل، QUL recitation 115 / api id 15) للكلمات اللي فيها فرق ورش بس.
// الاستخدام: node tools/build-warsh-audio.mjs <dir-of-qul-surah-json>   (s1.json … s114.json من
//   https://qul.tarteel.ai/api/v1/audio/ayah_segments/15?surah=N&per_page=300&page=1)
// ورش: مفيش توقيتات كلمات منشورة لعبد الباسط ورش، ومش هنولّدها بنفسنا (شوف CHANGES.md) → ورش بالآية كاملة.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const src = process.argv[2]; if (!src) { console.error('usage: build-warsh-audio.mjs <dir>'); process.exit(1); }
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/warsh/meta.json'), 'utf8'));
const segs = {};
for (let s = 1; s <= 114; s++) Object.assign(segs, JSON.parse(fs.readFileSync(path.join(src, `s${s}.json`), 'utf8')).segments);
const out = {}; const stats = { diffWords: 0, timed: 0, skippedShort: 0, skippedAyahStart: 0, noSeg: 0 };
for (const j of Object.keys(meta.meta.files).sort()) {
  const chunk = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/warsh', meta.meta.files[j].file), 'utf8'));
  const res = {};
  for (const [loc, r] of Object.entries(chunk.words)) {
    if (!(r.f || r.sp || (r.u && r.u.length))) continue;
    if (r.cont) continue;
    stats.diffWords++;
    const [s, a, w] = loc.split(':').map(Number);
    const e = segs[`${s}:${a}`]; const list = e?.segments || [];
    const n = r.sp || 1; // span covers n words
    const first = list.find(x => x[1] === w), last = list.find(x => x[1] === w + n - 1) || first;
    if (!first) { stats.noSeg++; continue; }
    const st = first[2], en = last[3];
    if (en - st < 150) { stats.skippedShort++; continue; } // مقاطع مكسورة زي [0,1,0,70]
    // أول كلمة بتبدأ من 0 ms فيها سكتة بداية الملف؛ فحص الطاقة (29 نوفمبر) لقى 5 من 5 حالات زي دي مش مضمونة → الآية كلها.
    if (st === 0) { stats.skippedAyahStart++; continue; }
    res[loc] = [st, en]; stats.timed++;
  }
  out[j] = res;
}
stats.spotCheck = '2026-11-29: 26 كلمة من 26 سورة؛ 21 نضيفة (كلام ≥60% من المقطع)، والـ5 التانيين كلهم أول كلمة بتبدأ من 0 ms → اتشالوا.';
const dir = path.join(ROOT, 'data/warsh-audio'); fs.mkdirSync(dir, { recursive: true });
const files = { hafs: {} };
for (const [j, res] of Object.entries(out)) {
  const body = JSON.stringify(res); const file = `hafs-juz-${String(j).padStart(2, '0')}.json`;
  fs.writeFileSync(path.join(dir, file), body);
  files.hafs[j] = { file, v: crypto.createHash('sha1').update(body).digest('hex').slice(0, 10), bytes: Buffer.byteLength(body) };
}
fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ version: 1,
  hafs: { reciter: 'عبد الباسط عبد الصمد — مرتّل (حفص)', source: 'QUL recitation 115 (word segments), audio = everyayah Abdul_Basit_Murattal_192kbps (نفس الملفات)', url: 'https://qul.tarteel.ai/resources/recitation/115', padMs: 150 },
  warsh: { reciter: 'عبد الباسط عبد الصمد — ورش', source: 'everyayah warsh/warsh_Abdul_Basit_128kbps (ترقيم ورش المدني، 6214 ملف)', wordLevel: false, why: 'مفيش توقيتات كلمات منشورة لورش، وتوليدها محتاج تحويل نص ورش لأصوات = أحكام ورش من عندنا' },
  stats, files }, null, 1));
console.log(stats);
