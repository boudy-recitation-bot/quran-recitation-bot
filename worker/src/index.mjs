import { splitAyah, SURAHS, RECITERS, findSurah, parseVerse, audioUrl, DEFAULT, PICKS } from "../../shared/common.mjs";
import { surahDurations, planParts, SURAH_MAX, ayahTexts, estimateSeconds, MAX_SECONDS, CONFIRM_SECONDS, rangeLabel } from "../../shared/plan.mjs";

const MAX_IN = 20 * 1024 * 1024;

// ---- reciter store: one Durable Object per chat (strongly consistent) ----
export class Prefs {
  constructor(state) { this.state = state; }
  async fetch(req) {
    const u = new URL(req.url);
    if (u.pathname === "/set") { await this.state.storage.put("reciter", u.searchParams.get("v")); return new Response("ok"); }
    if (u.pathname === "/setamb") { await this.state.storage.put("amb", u.searchParams.get("v")); return new Response("ok"); }
    if (u.pathname === "/getamb") return new Response((await this.state.storage.get("amb")) || "0");
    return new Response((await this.state.storage.get("reciter")) || "");
  }
}
const stub = (env, chat) => env.PREFS.get(env.PREFS.idFromName(String(chat)));
async function getReciter(env, chat) {
  try { const v = await (await stub(env, chat).fetch("https://prefs/get")).text(); if (v && RECITERS[v]) return v; } catch {}
  return DEFAULT;
}
async function setReciter(env, chat, k) {
  try { const r = await stub(env, chat).fetch("https://prefs/set?v=" + encodeURIComponent(k)); return r.ok; } catch { return false; }
}
async function getAmb(env, chat) {
  try { return (await (await stub(env, chat).fetch("https://prefs/getamb")).text()) === "1"; } catch { return false; }
}
async function setAmb(env, chat, on) {
  try { const r = await stub(env, chat).fetch("https://prefs/setamb?v=" + (on ? "1" : "0")); return r.ok; } catch { return false; }
}

// ---- start a render job on GitHub Actions ----
async function dispatch(env, job) {
  if (!env.GH_TOKEN) return false;
  const r = await fetch(`https://api.github.com/repos/${env.GH_REPO}/actions/workflows/render.yml/dispatches`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.GH_TOKEN}`, accept: "application/vnd.github+json", "user-agent": "quran-bot-worker", "x-github-api-version": "2022-11-28", "content-type": "application/json" },
    body: JSON.stringify({ ref: "main", inputs: { job: JSON.stringify(job) } }),
  });
  if (!r.ok) console.log("dispatch failed", r.status, (await r.text()).slice(0, 200));
  return r.status === 204;
}

const HELP = `البوت ده بيجهزلك فيديو بتلاوة القرآن (مشاهد طبيعة + صوت القارئ).

اكتب اسم سورة، مثال: الفلق
هتختار: السورة كاملة، أو آية معينة.
السور الطويلة (أكتر من 8 دقايق) بقسمها أجزاء حوالي 5 دقايق وانت تختار الجزء.

أو اكتب سورة ورقم آية، مثال: البقرة 255
هتختار: الآية كاملة أو جزء منها.
وتقدر تكتب مدى آيات: البقرة 255-257

تحت الفيديو: زرار "صوت فقط" وزرار "تغيير القارئ".
/reciter ، اختيار القارئ`;

const START = `أهلاً بيك 🌿
اكتب اسم سورة (مثال: الفلق) وتختار السورة كاملة أو آية.
أو اكتب سورة ورقم آية (مثال: البقرة 255) وتختار الآية كاملة أو جزء منها.
وهجهزلك فيديو بالتلاوة.
لتغيير القارئ: /reciter
للمساعدة: /help`;

const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { "content-type": "application/json" } });
const ok = () => new Response("ok", { status: 200 });

function reciterKeyboard() {
  return { inline_keyboard: Object.entries(RECITERS).map(([k, [n]]) => [{ text: n, callback_data: "r:" + k }]) };
}

function audioReply(chat, key, s, a) {
  const [rname] = RECITERS[key];
  return {
    method: "sendAudio", chat_id: chat, audio: audioUrl(key, s, a),
    caption: `سورة ${SURAHS[s - 1][0]} ، آية ${a}\nالقارئ: ${rname}`,
    title: `${SURAHS[s - 1][0]} ${a}`, performer: rname,
  };
}

function surahOnly(text) {
  const t = text.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/\s+/g, " ").trim();
  if (!t || t.length > 40 || t.startsWith("/")) return 0;
  return findSurah(t.replace(/^(سورة|سوره)\s+/, "")) || 0;
}

function suggestions(chat, s) {
  const name = SURAHS[s - 1][0];
  const list = PICKS[s] || [];
  const rows = [[{ text: `📖 سورة ${name} كاملة`, callback_data: `s:${s}` }]];
  for (const a of list) rows.push([{ text: `آية ${a}`, callback_data: `v:${s}:${a}` }]);
  return {
    method: "sendMessage", chat_id: chat,
    text: list.length
      ? `سورة ${name} (${SURAHS[s - 1][1]} ${SURAHS[s - 1][1] <= 10 ? "آيات" : "آية"}). تحب السورة كاملة ولا آية معينة؟ (الآيات تحت اخترتها يدوي، مش إحصائية. ولو عايز آية تانية اكتبها، مثال: ${name} 1)`
      : `سورة ${name} (${SURAHS[s - 1][1]} ${SURAHS[s - 1][1] <= 10 ? "آيات" : "آية"}). تحب السورة كاملة؟ ولو عايز آية معينة اكتبها، مثال: ${name} 1`,
    reply_markup: { inline_keyboard: rows },
  };
}

const dur = (sec) => { sec = Math.round(sec); const m = Math.floor(sec / 60), r = sec % 60; const ms = m === 1 ? "دقيقة" : m === 2 ? "دقيقتين" : m <= 10 ? `${m} دقايق` : `${m} دقيقة`; return m ? `${ms}${r ? ` و${r} ثانية` : ""}` : `${r} ثانية`; };

async function requestSurah(env, chat, s, a, b, k, n, audioOnly = false) {
  const reciter = await getReciter(env, chat);
  try {
    if (!(await dispatch(env, { kind: "gen", chat, s, a, b, reciter, audioOnly, amb: await getAmb(env, chat), surah: { k, n } }))) throw new Error("bg");
  } catch { return { method: "sendMessage", chat_id: chat, text: "ما قدرتش أبدأ التجهيز دلوقتي. جرب تاني بعد شوية." }; }
  const name = SURAHS[s - 1][0];
  const label = n <= 1 ? `سورة ${name} كاملة` : `سورة ${name} - الجزء ${k} (آيات ${a}-${b})`;
  const tag = `${s}:${a}:${b}:${k}:${n}`;
  return {
    method: "sendMessage", chat_id: chat,
    text: `جاري تجهيز ${audioOnly ? "الصوت" : "الفيديو"} لـ ${label} بصوت ${RECITERS[reciter][0]}... السور الطويلة ممكن تاخد كام دقيقة.`,
    reply_markup: { inline_keyboard: audioOnly ? [[{ text: "🎙️ تغيير القارئ", callback_data: "rc" }]] : [[{ text: "🎧 صوت فقط", callback_data: `u:${tag}` }, { text: "🎙️ تغيير القارئ", callback_data: "rc" }]] },
  };
}

async function surahChoice(env, chat, s) {
  const name = SURAHS[s - 1][0], N = SURAHS[s - 1][1];
  const reciter = await getReciter(env, chat);
  const durs = surahDurations(reciter, s);
  if (!durs) return { method: "sendMessage", chat_id: chat, text: "ما قدرتش أحسب مدة السورة دلوقتي من عند القارئ ده. جرب تاني أو غيّر القارئ من /reciter." };
  const total = durs.reduce((x, y) => x + y, 0);
  if (total <= SURAH_MAX) {
    const r = await requestSurah(env, chat, s, 1, N, 1, 1);
    if (r.reply_markup) r.text = `مدة سورة ${name} حوالي ${dur(total)}.\n` + r.text;
    return r;
  }
  const parts = planParts(durs, 300);
  const rows = parts.map((p, i) => [{ text: `الجزء ${i + 1} | آيات ${p.a}-${p.b} | حوالي ${dur(p.sec)}`, callback_data: `w:${s}:${p.a}:${p.b}:${i + 1}:${parts.length}` }]);
  return {
    method: "sendMessage", chat_id: chat,
    text: `سورة ${name} طولها حوالي ${dur(total)}، وده طويل على فيديو واحد. قسمتها ${parts.length} أجزاء، اختار الجزء اللي عايزه:`,
    reply_markup: { inline_keyboard: rows },
  };
}

const mins = (sec) => { const m = sec / 60; return m < 1 ? "أقل من دقيقة" : `حوالي ${Math.round(m * 10) / 10} دقيقة`; };

function askPart(chat, s, a) {
  return {
    method: "sendMessage", chat_id: chat,
    text: `${rangeLabel(s, a, a)}\nالآية كاملة ولا جزء منها؟`,
    reply_markup: { inline_keyboard: [[{ text: "الآية كاملة", callback_data: `f:${s}:${a}` }, { text: "جزء منها", callback_data: `p:${s}:${a}` }]] },
  };
}

const short = (t) => t.replace(/[ۚۖۗۘۛۙۜ]/g, "").split(/\s+/).filter(Boolean);
async function partChoices(chat, s, a, msgId) {
  const t = await ayahTexts(s, a, a);
  const sp = t.length ? splitAyah(t[0].t) : null;
  if (!sp) return { method: "sendMessage", chat_id: chat, text: "الآية قصيرة أو مقدرتش أقسمها. دوس \"الآية كاملة\" وهجهزها.", reply_markup: { inline_keyboard: [[{ text: "الآية كاملة", callback_data: `f:${s}:${a}` }]] } };
  const n = sp.parts.length;
  const rows = sp.parts.map((p, k) => {
    const w = short(p.text);
    const lbl = `${k + 1}) ${w.slice(0, 3).join(" ")} ... ${w.slice(-2).join(" ")}`;
    return [{ text: lbl, callback_data: `g:${s}:${a}:${k}:${n}` }];
  });
  rows.push([{ text: "الآية كاملة", callback_data: `f:${s}:${a}` }]);
  const body = { chat_id: chat, text: `${rangeLabel(s, a, a)}\nاختار الجزء:`, reply_markup: { inline_keyboard: rows } };
  return msgId ? { method: "editMessageText", message_id: msgId, ...body } : { method: "sendMessage", ...body };
}

async function requestVideo(env, chat, s, a, b, { audioOnly = false, confirmed = false, ask = false, part = null } = {}) {
  b = b || a;
  const reciter = await getReciter(env, chat);
  const tag = a === b ? `${s}:${a}` : `${s}:${a}:${b}`;
  const label = rangeLabel(s, a, b);
  if (ask && a === b && !audioOnly) return askPart(chat, s, a);
  if (b > a && !audioOnly) {
    const est = estimateSeconds(reciter, s, a, b);
    if (est > MAX_SECONDS) {
      return { method: "sendMessage", chat_id: chat, text: `${label} طولها ${mins(est)}، وده أطول من الحد (5 دقايق للفيديو الواحد). قسّم المدى لأجزاء أقصر، مثلاً نص المدى.` };
    }
    if (est > CONFIRM_SECONDS && !confirmed) {
      return {
        method: "sendMessage", chat_id: chat,
        text: `${label} طولها ${mins(est)}. التجهيز هياخد حوالي ${mins(est * 1.4 + 30)}. تكمّل؟`,
        reply_markup: { inline_keyboard: [[{ text: "تمام، جهّز الفيديو", callback_data: `c:${tag}` }], [{ text: "🎧 صوت فقط", callback_data: `a:${tag}` }]] },
      };
    }
  }
  try {
    if (!(await dispatch(env, { kind: "gen", chat, s, a, b, reciter, audioOnly, amb: await getAmb(env, chat), part }))) throw new Error("bg");
  } catch {
    if (a === b && !part) return audioReply(chat, reciter, s, a);
    return { method: "sendMessage", chat_id: chat, text: "ما قدرتش أبدأ التجهيز دلوقتي. جرب تاني بعد شوية." };
  }
  const ptag = part ? `${s}:${a}:${part.k}:${part.n}` : "";
  const pn = part ? ` (جزء ${part.k + 1} من ${part.n})` : "";
  if (part && !audioOnly) return { method: "sendMessage", chat_id: chat, text: `جاري تجهيز الفيديو لـ ${label}${pn} بصوت ${RECITERS[reciter][0]}... ممكن ياخد دقيقة.`, reply_markup: { inline_keyboard: [[{ text: "🎧 صوت فقط", callback_data: `h:${ptag}` }, { text: "🎙️ تغيير القارئ", callback_data: "rc" }]] } };
  return {
    method: "sendMessage", chat_id: chat,
    text: `جاري تجهيز ${audioOnly ? "الصوت" : "الفيديو"} لـ ${label} بصوت ${RECITERS[reciter][0]}... ممكن ياخد دقيقة.`,
    reply_markup: { inline_keyboard: audioOnly ? [[{ text: "🎙️ تغيير القارئ", callback_data: "rc" }]] : [[{ text: "🎧 صوت فقط", callback_data: `a:${tag}` }, { text: "🎙️ تغيير القارئ", callback_data: "rc" }]] },
  };
}

async function handle(req, env) {
  if (req.method !== "POST") return new Response("Telegram bot webhook", { status: 200 });
  const secret = env.WEBHOOK_SECRET;
  if (secret && req.headers.get("x-telegram-bot-api-secret-token") !== secret) return new Response("forbidden", { status: 403 });
  let u;
  try { u = await req.json(); } catch { return ok(); }

  if (u.callback_query) {
    const cq = u.callback_query;
    const chat = cq.message?.chat?.id;
    const data = cq.data || "";
    if (!chat) return ok();
    if (data.startsWith("r:") && RECITERS[data.slice(2)]) {
      const k = data.slice(2);
      const saved = await setReciter(env, chat, k);
      return json({ method: "sendMessage", chat_id: chat, text: saved ? `تم اختيار القارئ: ${RECITERS[k][0]} ✅ (هيتطبق على الفيديو الجاي)` : "ما قدرتش أحفظ الاختيار، هستخدم القارئ الافتراضي." });
    }
    if (data === "rc") return json({ method: "sendMessage", chat_id: chat, text: "اختار القارئ (هيتطبق على الفيديو الجاي):", reply_markup: reciterKeyboard() });
    if (data === "amb") {
      const on = !(await getAmb(env, chat));
      const saved = await setAmb(env, chat, on);
      return json({ method: "sendMessage", chat_id: chat, text: !saved ? "ما قدرتش أحفظ الاختيار، جرب تاني." : on ? "صوت الخلفية (مطر خفيف) اتشغل ✅ هيتطبق على الفيديو الجاي." : "صوت الخلفية اتقفل ✅ هيتطبق على الفيديو الجاي." });
    }
    if (/^s:\d+$/.test(data)) { const s = +data.slice(2); if (s >= 1 && s <= 114) return json(await surahChoice(env, chat, s)); return ok(); }
    const mw = data.match(/^([wu]):(\d+):(\d+):(\d+):(\d+):(\d+)$/);
    if (mw) {
      const [s, a, b, k, n] = mw.slice(2).map(Number);
      if (s >= 1 && s <= 114 && a >= 1 && b >= a && b <= SURAHS[s - 1][1] && n >= 1 && n <= 40 && k >= 1 && k <= n) return json(await requestSurah(env, chat, s, a, b, k, n, mw[1] === "u"));
      return ok();
    }
    const mp = data.match(/^([fpgh]):(\d+):(\d+)(?::(\d+):(\d+))?$/);
    if (mp) {
      const s = +mp[2], a = +mp[3];
      if (s >= 1 && s <= 114 && a >= 1 && a <= SURAHS[s - 1][1]) {
        if (mp[1] === "f") return json(await requestVideo(env, chat, s, a, a));
        if (mp[1] === "p") return json(await partChoices(chat, s, a, cq.message.message_id));
        const part = { k: +mp[4], n: +mp[5] };
        if (part.n >= 2 && part.n <= 3 && part.k < part.n) return json(await requestVideo(env, chat, s, a, a, { part, audioOnly: mp[1] === "h" }));
      }
      return ok();
    }
    const m = data.match(/^([vac]):(\d+):(\d+)(?::(\d+))?$/);
    if (m) {
      const s = +m[2], a = +m[3], b = m[4] ? +m[4] : a;
      if (s >= 1 && s <= 114 && a >= 1 && b >= a && b <= SURAHS[s - 1][1]) {
        if (m[1] === "a" && a === b) return json(audioReply(chat, await getReciter(env, chat), s, a));
        return json(await requestVideo(env, chat, s, a, b, { audioOnly: m[1] === "a", confirmed: m[1] === "c", ask: m[1] === "v" }));
      }
    }
    return ok();
  }

  const msg = u.message;
  if (!msg) return ok();
  const chat = msg.chat.id;
  const reply = (t, extra = {}) => json({ method: "sendMessage", chat_id: chat, text: t, ...extra });

  // Video (sent as video, or as a file with a video mime type), caption or reply carries the verse
  const vsrc = msg.video || (msg.document?.mime_type?.startsWith("video/") ? msg.document : null)
    || msg.reply_to_message?.video || (msg.reply_to_message?.document?.mime_type?.startsWith("video/") ? msg.reply_to_message.document : null);
  const hasOwnVideo = msg.video || msg.document?.mime_type?.startsWith("video/");
  if (vsrc && (hasOwnVideo || msg.text)) {
    const label = (hasOwnVideo ? msg.caption : msg.text) || "";
    const v = label ? parseVerse(label) : null;
    if (!v) return reply("وصلني الفيديو. اكتب في الوصف السورة والآية، مثال: البقرة 255. تقدر تبعت الفيديو تاني بالوصف، أو تعمل Reply على الفيديو بالسورة والآية.");
    if (v.err) return reply(v.err);
    if (vsrc.file_size && vsrc.file_size > MAX_IN) {
      return reply("الفيديو أكبر من 20 ميجا وتيليجرام ما بيسمحش للبوت ينزله. ابعته كفيديو عادي (مش كملف) أو قصّره/صغّره وابعته تاني.");
    }
    const reciter = await getReciter(env, chat);
    const okd = await dispatch(env, { kind: "merge", chat, fileId: vsrc.file_id, replyTo: hasOwnVideo ? msg.message_id : msg.reply_to_message.message_id, s: v.s, a: v.a, reciter });
    if (!okd) return reply("ما قدرتش أبدأ معالجة الفيديو. جرب تاني.");
    return reply(`جاري تجهيز الفيديو بتلاوة سورة ${SURAHS[v.s - 1][0]} آية ${v.a} بصوت ${RECITERS[reciter][0]}... ممكن ياخد دقيقة.`);
  }

  if (!msg.text) return ok();
  const text = msg.text.trim();
  if (/^\/start/.test(text)) return reply(START);
  if (/^\/help/.test(text)) return reply(HELP);
  if (/^\/reciter/.test(text)) return reply("اختار القارئ:", { reply_markup: reciterKeyboard() });

  const v = parseVerse(text);
  if (v && v.err) return reply(v.err);
  if (v) return json(await requestVideo(env, chat, v.s, v.a, v.b, { ask: true }));
  const s = surahOnly(text);
  if (s) return json(suggestions(chat, s));
  return reply("ابعت اسم السورة ورقم الآية، مثال: البقرة 255\nأو اسم سورة بس وهرشحلك آيات.\nأو /help");
};

export default {
  async fetch(req, env) {
    try { return await handle(req, env); } catch (e) { console.log("error", String(e)); return new Response("ok", { status: 200 }); }
  },
};
