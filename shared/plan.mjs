import { SURAHS, RECITERS } from "./common.mjs";
import DUR from "./durations.json" with { type: "json" };

export const MAX_SECONDS = 300;
export const CONFIRM_SECONDS = 180;
export const SURAH_MAX = 480;

// Per-ayah durations come from a table built by the "durations" workflow (everyayah MP3 sizes / constant bitrate).
const OFF = []; { let o = 0; for (const [, n] of SURAHS) { OFF.push(o); o += n; } }
export function surahDurations(key, s) {
  const d = DUR[key]; if (!d) return null;
  const n = SURAHS[s - 1][1];
  const out = d.slice(OFF[s - 1], OFF[s - 1] + n);
  return out.length === n && out.every((x) => x > 0) ? out : null;
}
export function estimateSeconds(key, s, a, b) {
  const d = surahDurations(key, s); if (!d) return 0;
  return d.slice(a - 1, b).reduce((x, y) => x + y, 0);
}

// Split ayat into parts of about `target` seconds, cutting only between ayat.
export function planParts(durs, target = 300) {
  const total = durs.reduce((x, y) => x + y, 0);
  const n = Math.max(1, Math.ceil(total / target));
  const parts = [];
  let a = 0, cum = 0;
  for (let k = 1; k <= n; k++) {
    let b = a, sec = 0;
    if (k === n) { b = durs.length - 1; sec = durs.slice(a).reduce((x, y) => x + y, 0); }
    else {
      const goal = (total * k) / n;
      let c = cum;
      let best = a, bd = 1e9;
      for (let i = a; i < durs.length - (n - k); i++) { c += durs[i]; const d = Math.abs(c - goal); if (d < bd) { bd = d; best = i; } if (c > goal + target) break; }
      b = best; sec = durs.slice(a, b + 1).reduce((x, y) => x + y, 0);
    }
    parts.push({ a: a + 1, b: b + 1, sec });
    cum += sec; a = b + 1;
  }
  return parts;
}


const BISM = "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ";
// The API orders the shadda/damma marks differently from the constant above, so compare bare letters.
const bare = (s) => s.replace(/[\u064B-\u065F\u0670\u0671\u06D6-\u06ED\u0640]/g, "");
const BISM_BARE = bare(BISM);
const BISM_WORDS = BISM.split(/\s+/).length;
export function stripBismillah(t) {
  if (!bare(t).startsWith(BISM_BARE)) return t;
  const words = t.split(/\s+/);
  return words.length > BISM_WORDS ? words.slice(BISM_WORDS).join(" ") : t;
}
const ar = (n) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
export async function ayahTexts(s, a, b) {
  try {
    const r = await fetch(`https://api.alquran.cloud/v1/surah/${s}/quran-uthmani?offset=${a - 1}&limit=${b - a + 1}`, { signal: AbortSignal.timeout(10000) });
    const j = await r.json();
    const list = j?.data?.ayahs || [];
    return list.map((x) => {
      let t = (x.text || "").trim();
      if (x.numberInSurah === 1 && s !== 1 && s !== 9) t = stripBismillah(t);
      return { n: x.numberInSurah, t };
    });
  } catch { return []; }
}

export function rangeLabel(s, a, b) {
  return a === b ? `سورة ${SURAHS[s - 1][0]} ، آية ${a}` : `سورة ${SURAHS[s - 1][0]} ، الآيات ${a}-${b}`;
}

