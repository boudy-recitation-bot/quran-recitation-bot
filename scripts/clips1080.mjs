// Re-fetches every clip in clips.json at 1080p from Mixkit and normalises it to 1920x1080, 24 fps, no audio.
import fs from "node:fs";
import { spawnSync } from "node:child_process";
const clips = JSON.parse(fs.readFileSync(new URL("../clips.json", import.meta.url)));
const dir = new URL("../clips/", import.meta.url).pathname;
let fail = 0;
for (const c of clips) {
  const raw = `/tmp/raw${c.mixkit_id}.mp4`;
  let ok = false;
  for (const q of [1080, 720]) {
    const r = await fetch(`https://assets.mixkit.co/videos/${c.mixkit_id}/${c.mixkit_id}-${q}.mp4`);
    if (r.ok) { fs.writeFileSync(raw, Buffer.from(await r.arrayBuffer())); ok = true; console.log(c.file, "source", q); break; }
  }
  if (!ok) { console.log("FAILED download", c.file, c.mixkit_id); fail++; continue; }
  const out = dir + c.file + ".new.mp4";
  const p = spawnSync("ffmpeg", ["-y", "-v", "error", "-i", raw, "-an", "-vf", "scale=1920:1080:force_original_aspect_ratio=increase:flags=lanczos,crop=1920:1080,fps=24,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-movflags", "+faststart", out]);
  if (p.status !== 0) { console.log("FAILED encode", c.file, String(p.stderr).slice(-200)); fail++; continue; }
  fs.renameSync(out, dir + c.file);
  console.log(c.file, fs.statSync(dir + c.file).size);
}
process.exit(fail ? 1 : 0);
