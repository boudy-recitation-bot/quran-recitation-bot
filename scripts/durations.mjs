// Builds shared/durations.json: seconds per ayah for every reciter (from MP3 sizes, constant bitrate files).
import fs from "node:fs";
import { SURAHS, RECITERS, audioUrl } from "../shared/common.mjs";
const kbps = (k) => +(RECITERS[k][1].match(/(\d+)kbps/)?.[1] || 128);
const out = {};
for (const key of Object.keys(RECITERS)) {
  const jobs = [];
  SURAHS.forEach(([, n], si) => { for (let a = 1; a <= n; a++) jobs.push([si + 1, a]); });
  const res = new Array(jobs.length).fill(0);
  let next = 0;
  await Promise.all(Array.from({ length: 64 }, async () => {
    while (next < jobs.length) {
      const i = next++;
      for (let t = 0; t < 4 && !res[i]; t++) {
        try {
          const r = await fetch(audioUrl(key, jobs[i][0], jobs[i][1]), { method: "HEAD", signal: AbortSignal.timeout(15000) });
          const sz = +(r.headers.get("content-length") || 0);
          if (sz) res[i] = Math.round(((sz * 8) / (kbps(key) * 1000)) * 10) / 10;
        } catch {}
      }
    }
  }));
  const missing = res.filter((x) => !x).length;
  console.log(key, "ayat", res.length, "missing", missing);
  out[key] = res;
}
fs.writeFileSync(new URL("../shared/durations.json", import.meta.url), JSON.stringify(out));
