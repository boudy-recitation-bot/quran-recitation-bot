import CLIPS from "../clips.json" with { type: "json" };
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { SURAHS, RECITERS, audioUrl, splitAyah } from "../shared/common.mjs";
import { ayahTexts, rangeLabel, SURAH_MAX, MAX_SECONDS } from "../shared/plan.mjs";
import fsp from "node:fs/promises";

const API = (token) => `${process.env.TG_API_BASE || "https://api.telegram.org"}/bot${token}`;
const FILE = (token, p) => `${process.env.TG_API_BASE || "https://api.telegram.org"}/file/bot${token}/${p}`;

export const MAX_IN = 20 * 1024 * 1024;   // Telegram bots can download up to 20 MB
const MAX_OUT = 49 * 1024 * 1024;         // bots can upload up to 50 MB

function ffmpegBin() { return process.env.FFMPEG_PATH || "ffmpeg"; }

export function run(args) {
  return new Promise((resolve) => {
    const p = spawn(ffmpegBin(), args);
    let err = "";
    p.stderr.on("data", (d) => { err += d; if (err.length > 20000) err = err.slice(-10000); });
    p.on("close", (code) => resolve({ code, err }));
    p.on("error", (e) => resolve({ code: -1, err: String(e) }));
  });
}

async function tg(token, method, body) {
  const r = await fetch(`${API(token)}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  return r.json().catch(() => ({}));
}

// Merge: output length = recitation length. Original video sound is dropped.
// Video shorter than the audio: it loops. Video longer: it is cut at the end of the recitation.
export async function merge(videoPath, audioPath, outPath) {
  const base = ["-y", "-hide_banner", "-stream_loop", "-1", "-i", videoPath, "-i", audioPath, "-map", "0:v:0", "-map", "1:a:0", "-t", "400", "-shortest", "-movflags", "+faststart"];
  let r = await run([...base, "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", outPath]);
  let mode = "copy";
  const size = () => (fs.existsSync(outPath) ? fs.statSync(outPath).size : 0);
  if (r.code !== 0 || size() < 1000 || size() > MAX_OUT) {
    mode = "reencode";
    r = await run([...base, "-vf", "scale='min(1280,iw)':-2,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-maxrate", "3M", "-bufsize", "6M", "-c:a", "aac", "-b:a", "128k", outPath]);
  }
  return { ok: r.code === 0 && size() > 1000 && size() <= MAX_OUT, size: size(), mode, err: r.err };
}

export async function probeSize(videoPath) {
  const r = await run(["-hide_banner", "-i", videoPath]);
  const m = r.err.match(/Video:.*?, (\d{2,5})x(\d{2,5})/);
  if (!m) return {};
  let w = +m[1], h = +m[2];
  const rot = r.err.match(/rotation of (-?\d+)/);
  if (rot && Math.abs(+rot[1]) % 180 === 90) [w, h] = [h, w];
  return { width: w, height: h };
}

export async function processVideo({ token, chat, fileId, replyTo, s, a, reciter }) {
  const say = (text) => tg(token, "sendMessage", { chat_id: chat, text, reply_to_message_id: replyTo });
  const dir = fs.mkdtempSync("/tmp/vid-");
  try {
    const gf = await tg(token, "getFile", { file_id: fileId });
    if (!gf.ok) return say("ما قدرتش أنزل الفيديو من تيليجرام. الحجم لازم يكون أقل من 20 ميجا. ابعته تاني كفيديو عادي (مش كملف).");
    const vin = path.join(dir, "in.mp4");
    const vr = await fetch(FILE(token, gf.result.file_path));
    if (!vr.ok) return say("ما قدرتش أنزل الفيديو. جرب تبعته تاني.");
    fs.writeFileSync(vin, Buffer.from(await vr.arrayBuffer()));
    const ain = path.join(dir, "a.mp3");
    const ar = await fetch(audioUrl(reciter, s, a));
    if (!ar.ok) return say("ما لقيتش التلاوة دي عند القارئ ده. جرب قارئ تاني من /reciter.");
    fs.writeFileSync(ain, Buffer.from(await ar.arrayBuffer()));
    const out = path.join(dir, "out.mp4");
    const res = await merge(vin, ain, out);
    if (!res.ok) {
      console.log("merge failed", res.mode, res.err.slice(-800));
      return say(res.size > MAX_OUT ? "الفيديو الناتج أكبر من 50 ميجا. ابعت فيديو أقصر أو أصغر." : "حصلت مشكلة وأنا بدمج الصوت مع الفيديو. جرب فيديو تاني.");
    }
    const dim = await probeSize(vin);
    const form = new FormData();
    form.append("chat_id", String(chat));
    if (replyTo) form.append("reply_to_message_id", String(replyTo));
    form.append("caption", `سورة ${SURAHS[s - 1][0]} ، آية ${a}\nالقارئ: ${RECITERS[reciter][0]}`);
    form.append("supports_streaming", "true");
    if (dim.width) { form.append("width", String(dim.width)); form.append("height", String(dim.height)); }
    form.append("video", new Blob([fs.readFileSync(out)], { type: "video/mp4" }), "recitation.mp4");
    const sr = await fetch(`${API(token)}/sendVideo`, { method: "POST", body: form });
    const sj = await sr.json().catch(() => ({}));
    if (!sj.ok) { console.log("sendVideo failed", JSON.stringify(sj)); return say("ما قدرتش أبعت الفيديو الناتج. جرب تاني."); }
    console.log("video ok", res.mode, res.size);
  } catch (e) {
    console.log("error", String(e));
    await say("حصل خطأ غير متوقع. جرب تاني بعد شوية.");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ---------- Generated video: Mixkit nature clips (1280x720) cut together + recitation + watermark ----------
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const CLIP_DIR = path.join(ROOT, "clips");

const assetsDir = () => path.join(ROOT, "assets");

const ar = (n) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
const kbps = (key) => +(RECITERS[key][1].match(/(\d+)kbps/)?.[1] || 128);


export async function audioDuration(p) {
  const r = await run(["-hide_banner", "-i", p]);
  const m = r.err.match(/Duration: (\d+):(\d+):(\d+\.?\d*)/);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0;
}

async function dl(url, dest) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("download " + r.status + " " + url);
  await fsp.writeFile(dest, Buffer.from(await r.arrayBuffer()));
}

// Download every ayah MP3 and join them in order (re-encoded to AAC so joins are clean).
export async function buildAudio(dir, key, s, a, b) {
  const files = [];
  for (let i = a; i <= b; i++) files.push(path.join(dir, `a${i}.mp3`));
  for (let i = 0; i < files.length; i += 6) {
    await Promise.all(files.slice(i, i + 6).map((f, k) => dl(audioUrl(key, s, a + i + k), f)));
  }
  if (files.length === 1) return files[0];
  const list = path.join(dir, "audio.txt");
  fs.writeFileSync(list, files.map((f) => `file '${f}'`).join("\n"));
  const out = path.join(dir, "audio.m4a");
  const r = await run(["-y", "-hide_banner", "-f", "concat", "-safe", "0", "-i", list, "-c:a", "aac", "-b:a", "128k", out]);
  if (r.code !== 0) throw new Error("audio concat failed " + r.err.slice(-300));
  return out;
}

function shuffle(arr) {
  const x = arr.slice();
  for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; }
  return x;
}

// Scenes: clips grouped by category, taken in rotation so no two neighbours share a
// category and the categories spread across the whole video. Each clip plays from its
// start for its own length; the last one is trimmed so the total equals the audio length.
const CAT_GROUP = { storm: "rain" };   // storm counts as rain so they never sit side by side
const catOf = (c) => CAT_GROUP[c.cat] || c.cat;

export function planScenes(D, avoidFirst = "") {
  const groups = new Map();
  for (const c of CLIPS) {
    const g = catOf(c);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(c);
  }
  for (const [g, v] of groups) groups.set(g, shuffle(v));
  const keys = [...groups.keys()];
  const firstCat = avoidFirst ? catOf(CLIPS.find((c) => c.file === avoidFirst) || {}) : "";
  let last = firstCat, bag = [];
  const nextCat = () => {
    if (!bag.length) {
      bag = shuffle(keys);
      if (bag[0] === last && bag.length > 1) bag.push(bag.shift());
    }
    last = bag.shift();
    return last;
  };
  const scenes = [];
  let total = 0;
  while (total < D - 0.01) {
    const g = nextCat();
    if (!groups.get(g).length) groups.set(g, shuffle(CLIPS.filter((c) => catOf(c) === g)));
    const c = groups.get(g).shift();
    const rem = D - total;
    const dur = Math.min(c.dur, rem);
    scenes.push({ file: c.file, dur, trimmed: dur < c.dur - 0.01, cat: g });
    total += dur;
  }
  return scenes;
}

// Ambient bed: one free-licence loop per clip category, laid out scene by scene with a
// short crossfade at each boundary so the sound follows what is on screen.
const AMB = {
  rain: "amb_rain.mp3", trees: "amb_trees.mp3", waves: "amb_waves.mp3",
  mountains: "amb_mountains.mp3", clouds: "amb_clouds.mp3",
  waterfall: "amb_waterfall.mp3", sunset: "amb_sunset.mp3",
};
const AMB_FADE = 0.8;
const AMB_VOLUME = 0.40;
// Per-category trim, measured so every bed lands with its loudest peak about 8 dB
// under the recitation's peaks and a similar average level.
const AMB_GAIN = { rain: -0.8, trees: -1.9, waves: -6.4, mountains: -3.0, clouds: -2.3, waterfall: -0.2, sunset: -0.2 };

export async function buildAmbientBed(dir, scenes, D) {
  const have = scenes.map((s) => s.cat).filter((c) => AMB[c] && fs.existsSync(path.join(assetsDir(), AMB[c])));
  if (!have.length) return null;
  const inputs = [], fc = [], tags = [];
  scenes.forEach((s, i) => {
    const file = AMB[s.cat] ? path.join(assetsDir(), AMB[s.cat]) : path.join(assetsDir(), AMB[have[0]]);
    inputs.push("-stream_loop", "-1", "-i", file);
    const start = (i * 7) % 20;
    const len = s.dur + AMB_FADE;
    const g = AMB_GAIN[s.cat] ?? 0;
    fc.push(`[${i}:a]atrim=start=${start}:duration=${len.toFixed(3)},asetpts=N/SR/TB,volume=${g}dB[a${i}]`);
    tags.push(`a${i}`);
  });
  let cur = tags[0];
  for (let i = 1; i < tags.length; i++) {
    fc.push(`[${cur}][${tags[i]}]acrossfade=d=${AMB_FADE}:c1=qsin:c2=qsin[x${i}]`);
    cur = `x${i}`;
  }
  fc.push(`[${cur}]atrim=0:${D.toFixed(3)},afade=t=out:st=${Math.max(0, D - 1.5).toFixed(3)}:d=1.5,volume=${AMB_VOLUME}[bed]`);
  const bedPath = path.join(dir, "amb.m4a");
  const r = await run(["-y", "-hide_banner", ...inputs, "-filter_complex", fc.join(";"), "-map", "[bed]", "-c:a", "aac", "-b:a", "96k", bedPath]);
  if (r.code !== 0 || !fs.existsSync(bedPath)) { console.log("ambient bed failed", r.err.slice(-500)); return null; }
  return bedPath;
}

// Burned verse text: one transparent PNG per phrase, shown during that phrase's window.
// 1920x1080, x264 CRF 20 with a bitrate ceiling that keeps a single video under 50 MB.
export async function makeVideo({ audioPath, outPath, avoidFirst, phrases = [], amb = false, W = 1920, H = 1080 }) {
  const D = await audioDuration(audioPath);
  if (!D) throw new Error("no audio duration");
  const scenes = planScenes(D, avoidFirst);
  const list = outPath + ".txt";
  fs.writeFileSync(list, scenes.map((x) => `file '${path.join(CLIP_DIR, x.file)}'` + (x.trimmed ? `\noutpoint ${x.dur.toFixed(3)}` : "")).join("\n"));
  const wm = path.join(assetsDir(), "wm.png");

  const inputs = ["-f", "concat", "-safe", "0", "-i", list, "-i", audioPath, "-i", wm];
  let next = 3;
  const fc = [`[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=24,setsar=1,format=yuv420p[b0]`];
  let cur = "b0";

  const pngs = (phrases || []).filter((p) => p.png && fs.existsSync(p.png) && p.t1 > p.t0 + 0.15);
  if (pngs.length) {
    // One text track built from the phrase PNGs, then a single overlay. A chain of
    // one-frame PNG inputs stops compositing after the first clip change, so the text
    // layer is rendered to a real 24 fps file first.
    const dir = path.dirname(pngs[0].png);
    const blank = path.join(dir, "blank.png");
    const tl = path.join(dir, "text.txt");
    const lines = [];
    let t = 0;
    for (const p of pngs) {
      if (p.t0 > t + 0.02) { lines.push(`file '${blank}'`, `duration ${(p.t0 - t).toFixed(3)}`); t = p.t0; }
      lines.push(`file '${p.png}'`, `duration ${Math.max(0.05, p.t1 - p.t0).toFixed(3)}`);
      t = p.t1;
    }
    if (D > t + 0.02) lines.push(`file '${blank}'`, `duration ${(D - t).toFixed(3)}`);
    lines.push(`file '${blank}'`);
    fs.writeFileSync(tl, lines.join("\n"));
    const tmov = path.join(dir, "text.mov");
    const tr = await run(["-y", "-hide_banner", "-f", "concat", "-safe", "0", "-i", tl, "-vf", "format=rgba,fps=24", "-an", "-c:v", "qtrle", tmov]);
    if (tr.code === 0 && fs.existsSync(tmov)) {
      inputs.push("-i", tmov);
      fc.push(`[${cur}][${next}:v]overlay=0:0:format=auto[vt]`);
      cur = "vt"; next++;
    } else {
      console.log("text layer failed", tr.err.slice(-400));
    }
  }
  // The watermark keeps its proportion of the frame at every resolution.
  const wmK = H / 1080;
  fc.push(`[2:v]scale=trunc(iw*${wmK.toFixed(3)}):-2[wms]`);
  fc.push(`[${cur}][wms]overlay=0:H-h-${Math.round(30 * wmK)}:format=auto[v]`);

  let amap = "1:a:0";
  const bedPath = await buildAmbientBed(path.dirname(outPath), scenes, D);
  if (bedPath) console.log("ambient bed", scenes.map((s) => `${s.cat}:${s.dur.toFixed(0)}`).join(" "));
  if (bedPath) {
    inputs.push("-i", bedPath);
    const ai = next++;
    fc.push(`[1:a][${ai}:a]amix=inputs=2:duration=first:normalize=0[aout]`);
    amap = "[aout]";
  } else {
    console.log("no ambient bed");
  }

  const enc = (maxrate) => ["-map", "[v]", "-map", amap, "-t", (D + 0.05).toFixed(3), "-shortest", "-c:v", "libx264", "-preset", (process.env.X264_PRESET || "fast"), "-crf", "20", "-maxrate", maxrate, "-bufsize", String(2 * parseInt(maxrate)) + "k", "-r", "24", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", outPath];
  const base = ["-y", "-hide_banner", ...inputs, "-filter_complex", fc.join(";")];
  const kb = Math.max(260, Math.min(6000, Math.floor((44e6 * 8) / D / 1000 - 150)));
  let r = await run([...base, ...enc(kb + "k")]);
  let size = fs.existsSync(outPath) ? fs.statSync(outPath).size : 0;
  if (r.code === 0 && size > MAX_OUT) { r = await run([...base, ...enc(Math.floor(kb * 0.6) + "k")]); size = fs.existsSync(outPath) ? fs.statSync(outPath).size : 0; }
  return { ok: r.code === 0 && size > 1000 && size <= MAX_OUT, size, duration: D, scenes, phrases: pngs.length, err: r.err };
}


// ---------- Cut one part of an ayah: align the text's waqf (pause) signs with the real pauses in the recitation ----------
export async function pauses(dir, audioPath) {
  const raw = path.join(dir, "env.raw");
  const r = await run(["-y", "-v", "error", "-i", audioPath, "-ac", "1", "-ar", "8000", "-f", "s16le", raw]);
  if (r.code !== 0) return null;
  const buf = fs.readFileSync(raw);
  const pcm = new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + (buf.length & ~1)));
  const H = 160, n = Math.floor(pcm.length / H), e = [];
  for (let i = 0; i < n; i++) { let x = 0; for (let j = 0; j < H; j++) { const v = pcm[i * H + j]; x += v * v; } e.push(20 * Math.log10(Math.sqrt(x / H) + 1)); }
  const sm = e.map((_, i) => (e[i - 1] ?? e[i]) * 0.25 + e[i] * 0.5 + (e[i + 1] ?? e[i]) * 0.25);
  const W = 50, dep = [];
  for (let i = 0; i < n; i++) { let m = -1e9; for (let j = Math.max(0, i - W); j < Math.min(n, i + W); j++) m = Math.max(m, sm[j]); dep.push(m - sm[i]); }
  const out = [];
  let i = 0;
  while (i < n) {
    if (dep[i] > 10) { let j = i, best = i; while (j < n && dep[j] > 10) { if (dep[j] > dep[best]) best = j; j++; } out.push({ t0: i * 0.02, t1: j * 0.02, dur: (j - i) * 0.02, depth: dep[best] }); i = j; }
    else i++;
  }
  return { D: n * 0.02, list: out };
}

export async function cutPart(dir, audioPath, split, k) {
  const P = await pauses(dir, audioPath);
  if (!P) return { ok: false, why: "envelope" };
  const D = await audioDuration(audioPath);
  const lead = P.list.find((x) => x.t0 < 0.3);
  const trail = P.list.find((x) => x.t1 > P.D - 0.3);
  const t0 = lead && lead.t1 < 3 ? lead.t1 : 0, t1 = trail && trail.t0 > P.D - 3 ? trail.t0 : P.D;
  const speech = t1 - t0;
  const pz = P.list.filter((x) => x.t0 > t0 + 0.3 && x.t1 < t1 - 0.3 && x.dur >= 0.3 && x.depth >= 22).map((x) => ({ m: (x.t0 + x.t1) / 2, f: ((x.t0 + x.t1) / 2 - t0) / speech, x }));
  const wf = split.waqfFrac;
  // monotonic alignment of waqf signs to pauses
  const SK = 0.07, TOL = 0.14, nW = wf.length, nP = pz.length;
  const C = Array.from({ length: nW + 1 }, () => new Array(nP + 1).fill(0)), B = Array.from({ length: nW + 1 }, () => new Array(nP + 1).fill(0));
  for (let i = 0; i <= nW; i++) for (let j = 0; j <= nP; j++) {
    if (!i && !j) continue;
    let best = Infinity, mv = 0;
    if (i && j) { const d = Math.abs(wf[i - 1].f - pz[j - 1].f); if (d <= TOL && C[i - 1][j - 1] + d < best) { best = C[i - 1][j - 1] + d; mv = 1; } }
    if (i && C[i - 1][j] + SK < best) { best = C[i - 1][j] + SK; mv = 2; }
    if (j && C[i][j - 1] + SK < best) { best = C[i][j - 1] + SK; mv = 3; }
    C[i][j] = best; B[i][j] = mv;
  }
  const match = new Map();
  for (let i = nW, j = nP; i || j;) { const mv = B[i][j]; if (mv === 1) { match.set(wf[i - 1].i, pz[j - 1]); i--; j--; } else if (mv === 2) i--; else j--; }
  const parts = split.parts, cutAt = [];
  for (let q = 0; q < parts.length - 1; q++) {
    const hit = match.get(parts[q].to);
    if (!hit) return { ok: false, why: "no matching pause for break " + q, pauses: pz.map((x) => x.m.toFixed(1)) };
    cutAt.push(hit.m);
  }
  const from = k === 0 ? 0 : cutAt[k - 1];
  const to = k === parts.length - 1 ? D : cutAt[k];
  if (to - from < 1.5) return { ok: false, why: "too short" };
  const out = path.join(dir, `part${k}.m4a`);
  const c = await run(["-y", "-hide_banner", "-i", audioPath, "-ss", from.toFixed(3), "-to", to.toFixed(3), "-c:a", "aac", "-b:a", "128k", out]);
  if (c.code !== 0) return { ok: false, why: "ffmpeg " + c.err.slice(-200) };
  return { ok: true, path: out, from, to, cutAt, D, pauses: pz.map((x) => x.m.toFixed(1)) };
}

// ---------- Verse text on screen: split at waqf signs, time each phrase from the real pauses ----------
const WAQF = new Set(["ۚ", "ۖ", "ۗ", "ۘ", "ۛ", "ۙ", "ۜ"]);
const letters = (w) => (w.match(/[\u0621-\u064A\u0671]/g) || []).length;

// Split an ayah into phrases at its waqf marks, merging anything too short to read.
export function phrasesOf(text) {
  const raw = String(text || "").split(/\s+/).filter(Boolean);
  const words = [];
  for (const t of raw) {
    if ([...t].every((c) => WAQF.has(c))) { if (words.length) words[words.length - 1].waqf = true; continue; }
    words.push({ w: t, len: letters(t) || 1, waqf: false });
  }
  const N = words.length;
  if (!N) return [];
  const total = words.reduce((x, y) => x + y.len, 0) || 1;
  let c = 0;
  const cum = words.map((w) => ((c += w.len), c / total));
  const bounds = [];
  for (let i = 1; i < N - 1; i++) if (words[i].waqf) bounds.push(i);
  // build segments, then merge short ones into a neighbour
  let segs = [];
  let from = 0;
  for (const b of bounds) { segs.push([from, b]); from = b + 1; }
  segs.push([from, N - 1]);
  const MINW = 3;
  for (let guard = 0; guard < 20; guard++) {
    const small = segs.findIndex((s) => s[1] - s[0] + 1 < MINW);
    if (small < 0 || segs.length < 2) break;
    if (small === 0) { segs[1] = [segs[0][0], segs[1][1]]; segs.splice(0, 1); }
    else { segs[small - 1] = [segs[small - 1][0], segs[small][1]]; segs.splice(small, 1); }
  }
  while (segs.length > 5) {
    let k = 0, best = 1e9;
    for (let i = 0; i < segs.length - 1; i++) {
      const w = segs[i][1] - segs[i][0] + segs[i + 1][1] - segs[i + 1][0];
      if (w < best) { best = w; k = i; }
    }
    segs[k] = [segs[k][0], segs[k + 1][1]];
    segs.splice(k + 1, 1);
  }
  return segs.map(([a1, b1]) => ({
    text: words.slice(a1, b1 + 1).map((x) => x.w).join(" "),
    f1: b1 === N - 1 ? 1 : cum[b1],
  }));
}

// Match phrase ends to the real pauses in one ayah's audio. Returns one cut time per
// boundary (null where the pause is not clear enough, so those phrases merge), or null.
export async function alignPhrases(dir, audioPath, frs) {
  const P = await pauses(dir, audioPath);
  if (!P || !frs.length) return null;
  const D = await audioDuration(audioPath);
  const lead = P.list.find((x) => x.t0 < 0.3);
  const trail = P.list.find((x) => x.t1 > P.D - 0.3);
  const t0 = lead && lead.t1 < 3 ? lead.t1 : 0;
  const t1 = trail && trail.t0 > P.D - 3 ? trail.t0 : P.D;
  const speech = t1 - t0;
  if (speech < 3) return null;
  const pz = P.list
    .filter((x) => x.t0 > t0 + 0.2 && x.t1 < t1 - 0.2 && x.dur >= 0.25 && x.depth >= 18)
    .map((x) => ({ m: (x.t0 + x.t1) / 2, f: ((x.t0 + x.t1) / 2 - t0) / speech }));
  if (!pz.length) return null;
  const tol = 0.085;
  const out = [];
  let j = 0, last = 0;
  for (const fr of frs) {
    let best = -1, bd = 1e9;
    for (let k = j; k < pz.length; k++) {
      const d = Math.abs(pz[k].f - fr);
      if (d < bd) { bd = d; best = k; }
      if (pz[k].f > fr + 0.25) break;
    }
    if (best >= 0 && bd <= tol && pz[best].m - last >= 0.9) { out.push(pz[best].m); last = pz[best].m; j = best + 1; }
    else out.push(null);
  }
  if (out.every((x) => x === null)) return null;
  return { cuts: out, D };
}

// Build the on-screen text windows for the whole video. Falls back to the whole ayah
// whenever the pause analysis is not confident, so the text never drifts.
async function planPhrases({ dir, audioPath, texts, a, b, D, single }) {
  const out = [];
  const windows = async (t, audio, dur, off, tag) => {
    const ph = phrasesOf(t);
    if (ph.length > 1) {
      const al = await alignPhrases(dir, audio, ph.slice(0, -1).map((p) => p.f1));
      if (al) {
        const res = [];
        let prev = 0, buf = "";
        ph.forEach((p, i) => {
          buf = buf ? `${buf} ${p.text}` : p.text;
          const cut = i === ph.length - 1 ? dur : al.cuts[i];
          if (cut != null) { res.push({ text: buf, t0: off + prev, t1: off + cut }); buf = ""; prev = cut; }
        });
        if (buf) res.push({ text: buf, t0: off + prev, t1: off + dur });
        if (res.length > 1) return { res, split: 1 };
      }
    }
    return { res: t ? [{ text: t, t0: off, t1: off + dur }] : [], split: 0 };
  };
  if (single) {
    const w = await windows(texts[0]?.t || "", audioPath, D, 0, "one");
    return w.res;
  }
  const n = b - a + 1;
  const durs = [];
  for (let i = a; i <= b; i++) durs.push(await audioDuration(path.join(dir, `a${i}.mp3`)));
  const sum = durs.reduce((x, y) => x + y, 0) || 1;
  const k = D / sum;
  let off = 0, split = 0;
  for (let i = 0; i < n; i++) {
    const dur = durs[i] * k;
    const w = await windows(texts[i]?.t || "", path.join(dir, `a${a + i}.mp3`), dur, off, i);
    out.push(...w.res);
    split += w.split;
    off += dur;
  }
  console.log("phrases", out.length, "ayat split", split, "of", n);
  return out;
}

function spawn2(bin, args) {
  return new Promise((resolve) => {
    const p = spawn(bin, args);
    let err = "";
    p.stderr.on("data", (d) => { err += d; if (err.length > 8000) err = err.slice(-4000); });
    p.on("close", (code) => resolve({ code, err }));
    p.on("error", (e) => resolve({ code: -1, err: String(e) }));
  });
}

// Render every phrase to a transparent 1920x1080 PNG (HarfBuzz shaping, bundled Noto Naskh).
async function renderTextPngs(dir, segs, W = 1920, H = 1080) {
  if (!segs.length) return [];
  const font = path.join(assetsDir(), "fonts", "NotoNaskhArabic-Bold.ttf");
  const spec = {
    canvas: [W, H], cy: 0.72, bottom: Math.round(146 * H / 1080), font, stroke: Math.max(2, Math.round(H / 360)), fill: "000000", stroke_col: "ffffff",
    items: [...segs.map((s, i) => ({ text: s.text, out: path.join(dir, `t${i}.png`) })), { text: "", out: path.join(dir, "blank.png") }],
  };
  const specPath = path.join(dir, "text.json");
  fs.writeFileSync(specPath, JSON.stringify(spec));
  const r = await spawn2(process.env.PYTHON_PATH || "python3", [path.join(ROOT, "render", "textimg.py"), "--spec", specPath]);
  if (r.code !== 0) { console.log("text render failed", r.err.slice(-600)); return []; }
  return segs.map((s, i) => ({ ...s, png: path.join(dir, `t${i}.png`) }));
}

export function reciterButton() {
  return { inline_keyboard: [[{ text: "🎙️ تغيير القارئ", callback_data: "rc" }]] };
}

function chunkText(t, n = 3900) {
  const out = [];
  while (t.length > n) { let i = t.lastIndexOf(" ", n); if (i < 1) i = n; out.push(t.slice(0, i)); t = t.slice(i + 1); }
  out.push(t);
  return out;
}

export async function generateVideo({ token, chat, s, a, b, reciter, audioOnly, part, surah, amb }) {
  b = b || a;
  const say = (text, extra = {}) => tg(token, "sendMessage", { chat_id: chat, text, ...extra });
  const dir = fs.mkdtempSync("/tmp/gen-");
  try {
    console.log("gen start", chat, s, a, b, reciter, JSON.stringify(surah || null));
    let audio;
    try { audio = await buildAudio(dir, reciter, s, a, b); }
    catch (e) { console.log("audio failed", String(e)); return say("ما قدرتش أجيب التلاوة دي من عند القارئ ده. جرب قارئ تاني من /reciter."); }
    let partNote = "", partText = "";
    if (part && a === b) {
      const t = await ayahTexts(s, a, a);
      const sp = t.length ? splitAyah(t[0].t) : null;
      const cut = sp && sp.parts.length === part.n && part.k < part.n ? await cutPart(dir, audio, sp, part.k) : { ok: false, why: "split" };
      if (cut.ok) {
        console.log("part", part.k, "of", part.n, "cuts", JSON.stringify(cut.cutAt), "from", cut.from, "to", cut.to, "D", cut.D);
        audio = cut.path;
        const pp = sp.parts[part.k];
        partText = `${part.k > 0 ? "… " : ""}${pp.text.replace(/\s*[ۚۖۗۘۛۙۜ]\s*$/, "")}${part.k < part.n - 1 ? " …" : ""}`;
        partNote = ` (جزء ${part.k + 1} من ${part.n})`;
      } else {
        console.log("part cut failed", cut.why);
        await say("ما قدرتش أحدد مكان القطع بدقة في تلاوة القارئ ده، فهجهز الآية كاملة. تقدر تجرب قارئ تاني من /reciter.");
      }
    }
    const D = await audioDuration(audio);
    if (D > (surah ? SURAH_MAX + 40 : MAX_SECONDS + 30)) return say("التلاوة أطول من 5 دقايق. قسّم المدى لأجزاء أقصر.");
    const texts = await ayahTexts(s, a, b);
    const lastBg = "";
    const surahLabel = surah ? (surah.n <= 1 ? `سورة ${SURAHS[s - 1][0]} كاملة` : `سورة ${SURAHS[s - 1][0]} - الجزء ${surah.k} (آيات ${a}-${b})`) : "";
    const head = `${surah ? surahLabel : rangeLabel(s, a, b) + partNote}\nالقارئ: ${RECITERS[reciter][0]}`;
    const verse = surah ? "" : partText ? `﴿ ${partText} ﴾` : texts.length ? (a === b ? `﴿ ${texts[0].t} ﴾` : texts.map((x) => `${x.t} ﴿${ar(x.n)}﴾`).join(" ")) : "";

    if (audioOnly) {
      const form = new FormData();
      form.append("chat_id", String(chat));
      form.append("caption", head);
      form.append("title", surah ? surahLabel : rangeLabel(s, a, b) + partNote);
      form.append("performer", RECITERS[reciter][0]);
      form.append("audio", new Blob([fs.readFileSync(audio)], { type: audio.endsWith(".mp3") ? "audio/mpeg" : "audio/mp4" }), audio.endsWith(".mp3") ? "recitation.mp3" : "recitation.m4a");
      const sr = await fetch(`${API(token)}/sendAudio`, { method: "POST", body: form });
      const sj = await sr.json().catch(() => ({}));
      if (!sj.ok) return say("ما قدرتش أبعت الصوت. جرب تاني.");
      return;
    }

    console.log("audio ready", D);
    const out = path.join(dir, "out.mp4");
    const tall = D <= 240;                      // 1080p only while a full-length video still fits the 50 MB cap
    const W = tall ? 1920 : 1280, H = tall ? 1080 : 720;
    console.log("resolution", W + "x" + H, "for", D.toFixed(0) + "s");
    const single = !!(part && a === b && partText);
    const segs0 = await planPhrases({ dir, audioPath: audio, texts: single ? [{ t: partText }] : texts, a, b, D, single });
    const segs = await renderTextPngs(dir, segs0, W, H);
    console.log("text windows", segs.length, "pngs");
    const res = await makeVideo({ audioPath: audio, outPath: out, avoidFirst: lastBg, phrases: segs, amb: !!amb, W, H });
    if (!res.ok) { console.log("makeVideo failed", res.err.slice(-800)); return say(res.size > MAX_OUT ? "الفيديو الناتج أكبر من 50 ميجا. جرب مدى أقصر." : "حصلت مشكلة وأنا بجهز الفيديو. جرب تاني."); }
    if (process.env.DRY_RUN) { fs.copyFileSync(out, "dry-out.mp4"); fs.writeFileSync("dry-caption.txt", verse ? `${verse}\n\n${head}` : head); console.log("dry run ok", res.size, res.duration, res.scenes.length, Math.round((res.size * 8) / res.duration / 1000) + "kbps", res.phrases + " windows"); return; }
    const full = verse ? `${verse}\n\n${head}` : head;
    const inCaption = full.length <= 1000;
    const form = new FormData();
    form.append("chat_id", String(chat));
    form.append("caption", inCaption ? full : head);
    form.append("supports_streaming", "true");
    form.append("width", "1280"); form.append("height", "720");
    form.append("duration", String(Math.round(res.duration)));
    form.append("reply_markup", JSON.stringify(reciterButton()));
    form.append("video", new Blob([fs.readFileSync(out)], { type: "video/mp4" }), "recitation.mp4");
    console.log("sending video", res.size);
    const sr = await fetch(`${API(token)}/sendVideo`, { method: "POST", body: form, signal: AbortSignal.timeout(240000) });
    const sj = await sr.json().catch(() => ({}));
    if (!sj.ok) { console.log("sendVideo failed", JSON.stringify(sj)); return say("ما قدرتش أبعت الفيديو. جرب تاني."); }
    if (!inCaption && verse) for (const part of chunkText(verse)) await say(part);
    console.log("gen ok", res.scenes.length, "scenes", res.size, res.duration);
  } catch (e) {
    console.log("error", String(e));
    await say("حصل خطأ غير متوقع. جرب تاني بعد شوية.");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
