
export const SURAHS = [
["الفاتحة",7],["البقرة",286],["آل عمران",200],["النساء",176],["المائدة",120],["الأنعام",165],["الأعراف",206],["الأنفال",75],["التوبة",129],["يونس",109],
["هود",123],["يوسف",111],["الرعد",43],["إبراهيم",52],["الحجر",99],["النحل",128],["الإسراء",111],["الكهف",110],["مريم",98],["طه",135],
["الأنبياء",112],["الحج",78],["المؤمنون",118],["النور",64],["الفرقان",77],["الشعراء",227],["النمل",93],["القصص",88],["العنكبوت",69],["الروم",60],
["لقمان",34],["السجدة",30],["الأحزاب",73],["سبأ",54],["فاطر",45],["يس",83],["الصافات",182],["ص",88],["الزمر",75],["غافر",85],
["فصلت",54],["الشورى",53],["الزخرف",89],["الدخان",59],["الجاثية",37],["الأحقاف",35],["محمد",38],["الفتح",29],["الحجرات",18],["ق",45],
["الذاريات",60],["الطور",49],["النجم",62],["القمر",55],["الرحمن",78],["الواقعة",96],["الحديد",29],["المجادلة",22],["الحشر",24],["الممتحنة",13],
["الصف",14],["الجمعة",11],["المنافقون",11],["التغابن",18],["الطلاق",12],["التحريم",12],["الملك",30],["القلم",52],["الحاقة",52],["المعارج",44],
["نوح",28],["الجن",28],["المزمل",20],["المدثر",56],["القيامة",40],["الإنسان",31],["المرسلات",50],["النبأ",40],["النازعات",46],["عبس",42],
["التكوير",29],["الانفطار",19],["المطففين",36],["الانشقاق",25],["البروج",22],["الطارق",17],["الأعلى",19],["الغاشية",26],["الفجر",30],["البلد",20],
["الشمس",15],["الليل",21],["الضحى",11],["الشرح",8],["التين",8],["العلق",19],["القدر",5],["البينة",8],["الزلزلة",8],["العاديات",11],
["القارعة",11],["التكاثر",8],["العصر",3],["الهمزة",9],["الفيل",5],["قريش",4],["الماعون",7],["الكوثر",3],["الكافرون",6],["النصر",3],
["المسد",5],["الإخلاص",4],["الفلق",5],["الناس",6]];

export const RECITERS = {
  afasy: ["مشاري العفاسي", "Alafasy_128kbps"],
  basit: ["عبد الباسط عبد الصمد", "Abdul_Basit_Murattal_192kbps"],
  husary: ["محمود خليل الحصري", "Husary_128kbps"],
  minshawy: ["محمد صديق المنشاوي", "Minshawy_Murattal_128kbps"],
  sudais: ["عبد الرحمن السديس", "Abdurrahmaan_As-Sudais_192kbps"],
  shuraim: ["سعود الشريم", "Saood_ash-Shuraym_128kbps"],
  maher: ["ماهر المعيقلي", "MaherAlMuaiqly128kbps"],
  shatri: ["أبو بكر الشاطري", "Abu_Bakr_Ash-Shaatree_128kbps"],
};
export const DEFAULT = "afasy";

export const norm = (s) => s
  .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
  .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
  .replace(/^سوره\s+/, "").replace(/^سورة\s+/, "")
  .trim();
const toLatin = (s) => s.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
const NAMES = SURAHS.map(([n]) => norm(n));

const strip = (t) => t.replace(/^ال/, "");
const skel = (t) => strip(t).replace(/ا/g, "").replace(/ي$/, "ه");
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
export function findSurah(txt) {
  const t = norm(txt);
  if (!t) return 0;
  if (/^\d+$/.test(t)) { const n = +t; return n >= 1 && n <= 114 ? n : 0; }
  const ALIAS = { "ياسين": 36, "طاها": 20, "طه": 20, "الفاتحه": 1, "الكرسي": 2, "ايه الكرسي": 2 };
  if (ALIAS[t]) return ALIAS[t];
  let i = NAMES.findIndex((n) => strip(n) === strip(t));
  if (i >= 0) return i + 1;
  const st = skel(t);
  if (st.length >= 2) {
    i = NAMES.findIndex((n) => skel(n) === st);
    if (i >= 0) return i + 1;
  }
  if (st.length >= 4) {
    let best = -1, bd = 2, tie = false;
    NAMES.forEach((n, k) => {
      const d = lev(skel(n), st);
      if (d < bd) { bd = d; best = k; tie = false; } else if (d === bd && d < 2) tie = true;
    });
    if (best >= 0 && !tie && bd <= 1) return best + 1;
  }
  return 0;
}

export function parseVerse(text) {
  let t = text.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
  t = t.replace(/[–—‒−ـ]/g, "-").replace(/[:،,]/g, " ");
  t = t.replace(/(^|\s)(الى|إلى|حتى|to)(?=\s|$)/gi, "-").replace(/(^|\s)من(?=\s)/g, " ");
  t = t.replace(/(^|\s)(اية|آية|ايه|آيه|الايات|الآيات|ايات|آيات|ayah|ayat|verse|verses)(?=\s|$)/gi, " ");
  t = t.replace(/\s*-\s*/g, "-").replace(/\s+/g, " ").trim();
  const m = t.match(/^(.+?)\s+(\d+)(?:-(\d+))?$/);
  if (!m) return null;
  const s = findSurah(m[1]);
  if (!s) return { err: "ما لقيتش سورة بالاسم ده. جرّب مثلاً: البقرة 255 أو البقرة 255-257" };
  const a = +m[2];
  const b = m[3] ? +m[3] : a;
  const max = SURAHS[s - 1][1];
  if (a < 1 || a > max || b > max) return { err: `سورة ${SURAHS[s - 1][0]} فيها ${max} آية بس.` };
  if (b < a) return { err: "رقم آخر آية لازم يكون أكبر من أو يساوي رقم أول آية. مثال: البقرة 255-257" };
  if (b - a + 1 > 60) return { err: "المدى كبير أوي. اختار مدى أقصر (أقل من 60 آية)." };
  return { s, a, b };
}

export function audioUrl(key, s, a) {
  const dir = RECITERS[key][1];
  return `https://everyayah.com/data/${dir}/${String(s).padStart(3, "0")}${String(a).padStart(3, "0")}.mp3`;
}

// Curated picks: well-known verses often used in this kind of content.
// A hand-made list, not a ranking of what is popular.
export const PICKS = {
1:[1,2,6],2:[152,255,286],3:[8,139,190],5:[2,3],6:[59,162],7:[56,156,204],9:[40,51,129],10:[62,107],
11:[6,88,112],12:[18,86,87],13:[11,28],14:[7,24,40],15:[9,99],16:[18,90,125],17:[23,80,82],18:[10,46,110],
19:[4,96],20:[25,46,114],21:[69,87,107],23:[1,118],24:[35],25:[63,74],26:[78,80,89],27:[19,62],28:[7,24,77],
29:[45,69],30:[21,22,50],31:[13,17],33:[41,56],35:[28],36:[9,58,82],39:[10,53],40:[44,60],41:[30,34,53],
42:[11,19],47:[7],48:[1,4],49:[10,13],50:[16],51:[22,56],53:[39,42],54:[17],55:[13,26,60],57:[3,4,20],
59:[21,22,24],62:[10],64:[11,16],65:[2,3],67:[3,15,19],68:[4],73:[8],76:[9],78:[6,7,16],79:[40,41],
81:[1,18],82:[6,7],84:[6],87:[1,14,17],88:[17,18,19,20],89:[27,28,30],91:[1,9],92:[5],93:[1,3,5],
94:[1,5,6],95:[1,4],96:[1,5,19],97:[1,3],99:[7,8],102:[1],103:[1,2,3],106:[1,4],108:[1],109:[1,6],
110:[1,3],111:[1],112:[1,2,3,4],113:[1,5],114:[1,6]
};
for (const [s, list] of Object.entries(PICKS)) {
  const max = SURAHS[s - 1][1];
  PICKS[s] = list.filter((a) => a >= 1 && a <= max);
}

// ---------- Split one ayah into parts at natural phrase breaks (waqf signs), for the "part of the ayah" option ----------
const WAQF = new Set(["ۚ", "ۖ", "ۗ", "ۘ", "ۛ", "ۙ", "ۜ"]);
export const letterCount = (w) => (w.match(/[\u0621-\u064A\u0671\u06CC]/g) || []).length;

// Returns { words:[{w,len,waqf}], parts:[{from,to,text,f0,f1}] } or null when the ayah is too short to split.
export function splitAyah(text) {
  const raw = text.split(/\s+/).filter(Boolean);
  const words = [];
  for (const t of raw) {
    if ([...t].every((c) => WAQF.has(c))) { if (words.length) words[words.length - 1].waqf = true; continue; }
    words.push({ w: t, len: letterCount(t), waqf: false });
  }
  const N = words.length;
  if (N < 6) return null;
  const total = words.reduce((x, y) => x + y.len, 0) || 1;
  const cum = []; let c = 0;
  for (const w of words) { c += w.len; cum.push(c / total); }   // cum[i] = fraction after word i
  const wq = []; // allowed cut points: after a word that carries a waqf sign, not too close to the ends
  for (let i = 2; i < N - 3; i++) if (words[i].waqf) wq.push(i);
  const waqfFrac = [];
  words.forEach((w, i) => { if (w.waqf && i < N - 1) waqfFrac.push({ i, f: cum[i] }); });
  let n = N >= 14 ? 3 : 2;
  const pick = (nn) => {
    const cs = [];
    for (let k = 1; k < nn; k++) {
      let best = -1, bd = 0.2;
      for (const i of wq) { if (cs.length && i < cs[cs.length - 1] + 3) continue; if (cs.includes(i)) continue; const d = Math.abs(cum[i] - k / nn); if (d < bd) { bd = d; best = i; } }
      if (best < 0) return null;
      cs.push(best);
    }
    return cs;
  };
  let cuts = pick(n);
  if (!cuts && n === 3) { n = 2; cuts = pick(2); }
  if (!cuts) return null;
  const bounds = [-1, ...cuts, N - 1];
  const parts = [];
  for (let k = 0; k < bounds.length - 1; k++) {
    const from = bounds[k] + 1, to = bounds[k + 1];
    parts.push({
      from, to,
      text: words.slice(from, to + 1).map((x) => x.w).join(" "),
      f0: from === 0 ? 0 : cum[from - 1], f1: to === N - 1 ? 1 : cum[to],
      cutWaqf: to < N - 1 && words[to].waqf,
    });
  }
  return { words, parts, waqfFrac };
}
