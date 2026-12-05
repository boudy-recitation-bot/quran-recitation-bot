// Entry point for the GitHub Actions render job. The job description comes in the JOB env var (JSON).
import { generateVideo, processVideo } from "./lib.mjs";

const job0 = JSON.parse(process.env.JOB || "{}");
const token = job0.dry ? "dry" : process.env.TG_BOT_TOKEN;
if (job0.dry) process.env.DRY_RUN = "1";
if (!token) { console.error("TG_BOT_TOKEN is missing"); process.exit(1); }
const job = JSON.parse(process.env.JOB || "{}");
console.log("job", job.kind, job.s, job.a, job.b, job.reciter, job.audioOnly ? "audio" : "video", JSON.stringify(job.surah || null), JSON.stringify(job.part || null));
if (job.kind === "gen") await generateVideo({ token, ...job });
else if (job.kind === "merge") await processVideo({ token, ...job });
else { console.error("unknown job kind"); process.exit(1); }
