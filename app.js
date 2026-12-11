/* Shared across every page.
 *
 * The filter state lives in the address bar rather than in a variable, which
 * is what makes the pages agree with each other: navigating from the map to
 * the statistics carries the city, the neighbourhood and every filter along
 * with it, and a link someone sends to a friend opens on the same view.
 */

const DATA_BASE = 'https://maskan-build.azita-maskan.workers.dev';
async function apiFetch(path, opts){
  try { const r = await fetch(path, opts); if (r.ok) return r; } catch (e) {}
  return fetch(DATA_BASE + path.replace(/^\/api\//, '/'), opts);
}
/* Bump this whenever the page files change. It is the only way to tell,
   from a phone in another country, whether a push actually arrived — and a
   stale stamp sends you hunting for a deployment problem that is not there,
   which is exactly what it did on 7 September. */
const APP_VERSION = '2026-09-07 12:30';

/* The price history starts here.
   Before mid-September the data came from a much smaller sample — one search
   per city, capped at Divar's 215-page ceiling, before price bands reached
   the rest of each market. The medians from that period measure a different
   slice of the market, and the step up in the line around 10 Shahrivar is
   the collection changing, not prices. Move this date to show more or less. */
const HISTORY_START = '2026-09-15';

/* ------------------------------------------------------------- numbers */
const FA_DIGITS = t => String(t).replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
const FA  = n => Number(n).toLocaleString('fa-IR').replace(/,/g, '\u066C');
const FA1 = n => Number(n).toLocaleString('fa-IR',
  { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace(/,/g, '\u066C');
// A year is not a quantity. FA(1405) gives ۱٬۴۰۵, which is not a year.
const FA_YEAR = y => FA_DIGITS(y);

const esc = t => String(t ?? '').replace(/[&<>"']/g,
  c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

const median = a => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const round1 = v => Math.round(v * 10) / 10;
const CSSVAR = n => getComputedStyle(document.documentElement)
  .getPropertyValue(n).trim();

/* -------------------------------------------------------------- jalali */
const J_MONTHS = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور',
                  'مهر','آبان','آذر','دی','بهمن','اسفند'];
function toJalali(gy, gm, gd){
  const gdm = [0,31,59,90,120,151,181,212,243,273,304,334];
  let jy = gy <= 1600 ? 0 : 979;
  gy -= gy <= 1600 ? 621 : 1600;
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days = 365*gy + Math.floor((gy2+3)/4) - Math.floor((gy2+99)/100)
           + Math.floor((gy2+399)/400) - 80 + gd + gdm[gm-1];
  jy += 33 * Math.floor(days/12053); days %= 12053;
  jy += 4 * Math.floor(days/1461); days %= 1461;
  if (days > 365){ jy += Math.floor((days-1)/365); days = (days-1)%365; }
  const jm = days < 186 ? 1 + Math.floor(days/31) : 7 + Math.floor((days-186)/30);
  const jd = 1 + (days < 186 ? days%31 : (days-186)%30);
  return [jy, jm, jd];
}
function faDate(iso){
  const [y,m,d] = iso.split('-').map(Number);
  const [jy,jm,jd] = toJalali(y,m,d);
  return `${FA_DIGITS(jd)} ${J_MONTHS[jm-1]} ${FA_YEAR(jy)}`;
}
function faShortDate(iso){
  const [y,m,d] = iso.split('-').map(Number);
  const [,jm,jd] = toJalali(y,m,d);
  return `${FA_DIGITS(jd)} ${J_MONTHS[jm-1]}`;
}
function faMonth(iso){
  const [y,m,d] = iso.split('-').map(Number);
  const [jy,jm] = toJalali(y,m,d);
  return `${J_MONTHS[jm-1]} ${FA_YEAR(jy)}`;
}

const PROVINCE = {
 // from the National Cartographic Center gazetteer; these five were missing
 // and each showed up in the province list as a province of its own
 "قرچک": "تهران",
 "تهراندشت": "البرز",
 "کردان": "البرز",
 "سهیلیه": "البرز",
 "شهرک وحدت": "البرز",
 "رودهن": "تهران",
 "شهرجدیدهشتگرد": "البرز",
 "چهارباغ": "البرز",
 "آسارا": "البرز",
 "کرج": "البرز",
 "فردیس": "البرز",
 "نظرآباد": "البرز",
 "هشتگرد": "البرز",
 "کمال‌شهر": "البرز",
 "محمدشهر": "البرز",
 "ماهدشت": "البرز",
 "مشکین‌دشت": "البرز",
 "گرمدره": "البرز",
 "اشتهارد": "البرز",
 "طالقان": "البرز",
 "تهران": "تهران",
 "شهریار": "تهران",
 "اسلامشهر": "تهران",
 "ملارد": "تهران",
 "قدس": "تهران",
 "ورامین": "تهران",
 "پاکدشت": "تهران",
 "رباط کریم": "تهران",
 "پردیس": "تهران",
 "اندیشه": "تهران",
 "پرند": "تهران",
 "ری": "تهران",
 "شهر ری": "تهران",
 "بومهن": "تهران",
 "نسیم شهر": "تهران",
 "صالحیه": "تهران",
 "فیروزکوه": "تهران",
 "دماوند": "تهران",
 "مشهد": "خراسان رضوی",
 "نیشابور": "خراسان رضوی",
 "سبزوار": "خراسان رضوی",
 "تربت حیدریه": "خراسان رضوی",
 "کاشمر": "خراسان رضوی",
 "قوچان": "خراسان رضوی",
 "تربت جام": "خراسان رضوی",
 "گناباد": "خراسان رضوی",
 "طرقبه": "خراسان رضوی",
 "چناران": "خراسان رضوی",
 "سرخس": "خراسان رضوی",
 "اصفهان": "اصفهان",
 "کاشان": "اصفهان",
 "نجف‌آباد": "اصفهان",
 "نجف آباد": "اصفهان",
 "خمینی‌شهر": "اصفهان",
 "خمینی شهر": "اصفهان",
 "شاهین‌شهر": "اصفهان",
 "شاهین شهر": "اصفهان",
 "فولادشهر": "اصفهان",
 "گلپایگان": "اصفهان",
 "شهرضا": "اصفهان",
 "مبارکه": "اصفهان",
 "اردستان": "اصفهان",
 "نطنز": "اصفهان",
 "شیراز": "فارس",
 "مرودشت": "فارس",
 "جهرم": "فارس",
 "کازرون": "فارس",
 "فسا": "فارس",
 "لار": "فارس",
 "داراب": "فارس",
 "صدرا": "فارس",
 "نی‌ریز": "فارس",
 "اقلید": "فارس",
 "تبریز": "آذربایجان شرقی",
 "مراغه": "آذربایجان شرقی",
 "مرند": "آذربایجان شرقی",
 "اهر": "آذربایجان شرقی",
 "میانه": "آذربایجان شرقی",
 "بناب": "آذربایجان شرقی",
 "سراب": "آذربایجان شرقی",
 "شبستر": "آذربایجان شرقی",
 "آذرشهر": "آذربایجان شرقی",
 "ارومیه": "آذربایجان غربی",
 "خوی": "آذربایجان غربی",
 "مهاباد": "آذربایجان غربی",
 "بوکان": "آذربایجان غربی",
 "میاندوآب": "آذربایجان غربی",
 "سلماس": "آذربایجان غربی",
 "پیرانشهر": "آذربایجان غربی",
 "نقده": "آذربایجان غربی",
 "ماکو": "آذربایجان غربی",
 "اهواز": "خوزستان",
 "دزفول": "خوزستان",
 "آبادان": "خوزستان",
 "خرمشهر": "خوزستان",
 "اندیمشک": "خوزستان",
 "شوشتر": "خوزستان",
 "بهبهان": "خوزستان",
 "ماهشهر": "خوزستان",
 "بندر ماهشهر": "خوزستان",
 "شوش": "خوزستان",
 "ایذه": "خوزستان",
 "مسجدسلیمان": "خوزستان",
 "مسجد سلیمان": "خوزستان",
 "رامهرمز": "خوزستان",
 "ساری": "مازندران",
 "بابل": "مازندران",
 "آمل": "مازندران",
 "قائم‌شهر": "مازندران",
 "قائم شهر": "مازندران",
 "بابلسر": "مازندران",
 "چالوس": "مازندران",
 "نوشهر": "مازندران",
 "تنکابن": "مازندران",
 "رامسر": "مازندران",
 "محمودآباد": "مازندران",
 "بهشهر": "مازندران",
 "نکا": "مازندران",
 "نور": "مازندران",
 "فریدونکنار": "مازندران",
 "سرخرود": "مازندران",
 "ایزدشهر": "مازندران",
 "رشت": "گیلان",
 "بندر انزلی": "گیلان",
 "انزلی": "گیلان",
 "لاهیجان": "گیلان",
 "لنگرود": "گیلان",
 "رودسر": "گیلان",
 "آستارا": "گیلان",
 "تالش": "گیلان",
 "فومن": "گیلان",
 "صومعه‌سرا": "گیلان",
 "صومعه سرا": "گیلان",
 "آستانه اشرفیه": "گیلان",
 "ماسال": "گیلان",
 "رودبار": "گیلان",
 "همدان": "همدان",
 "ملایر": "همدان",
 "نهاوند": "همدان",
 "تویسرکان": "همدان",
 "اسدآباد": "همدان",
 "بهار": "همدان",
 "کبودرآهنگ": "همدان",
 "رزن": "همدان",
 "کرمان": "کرمان",
 "سیرجان": "کرمان",
 "رفسنجان": "کرمان",
 "بم": "کرمان",
 "جیرفت": "کرمان",
 "زرند": "کرمان",
 "بردسیر": "کرمان",
 "کهنوج": "کرمان",
 "کرمانشاه": "کرمانشاه",
 "اسلام‌آباد غرب": "کرمانشاه",
 "کنگاور": "کرمانشاه",
 "سنقر": "کرمانشاه",
 "هرسین": "کرمانشاه",
 "جوانرود": "کرمانشاه",
 "پاوه": "کرمانشاه",
 "سنندج": "کردستان",
 "سقز": "کردستان",
 "مریوان": "کردستان",
 "بانه": "کردستان",
 "قروه": "کردستان",
 "بیجار": "کردستان",
 "کامیاران": "کردستان",
 "خرم‌آباد": "لرستان",
 "خرم آباد": "لرستان",
 "بروجرد": "لرستان",
 "دورود": "لرستان",
 "الیگودرز": "لرستان",
 "کوهدشت": "لرستان",
 "الشتر": "لرستان",
 "نورآباد": "لرستان",
 "گرگان": "گلستان",
 "گنبد کاووس": "گلستان",
 "علی‌آباد": "گلستان",
 "علی آباد": "گلستان",
 "بندر ترکمن": "گلستان",
 "آق‌قلا": "گلستان",
 "کردکوی": "گلستان",
 "مینودشت": "گلستان",
 "اراک": "مرکزی",
 "ساوه": "مرکزی",
 "خمین": "مرکزی",
 "محلات": "مرکزی",
 "دلیجان": "مرکزی",
 "شازند": "مرکزی",
 "تفرش": "مرکزی",
 "قزوین": "قزوین",
 "تاکستان": "قزوین",
 "الوند": "قزوین",
 "آبیک": "قزوین",
 "بوئین‌زهرا": "قزوین",
 "محمدیه": "قزوین",
 "زنجان": "زنجان",
 "ابهر": "زنجان",
 "خرمدره": "زنجان",
 "قیدار": "زنجان",
 "سمنان": "سمنان",
 "شاهرود": "سمنان",
 "دامغان": "سمنان",
 "گرمسار": "سمنان",
 "مهدی‌شهر": "سمنان",
 "یزد": "یزد",
 "میبد": "یزد",
 "اردکان": "یزد",
 "بافق": "یزد",
 "مهریز": "یزد",
 "تفت": "یزد",
 "اشکذر": "یزد",
 "بندرعباس": "هرمزگان",
 "قشم": "هرمزگان",
 "میناب": "هرمزگان",
 "کیش": "هرمزگان",
 "بندر لنگه": "هرمزگان",
 "رودان": "هرمزگان",
 "بوشهر": "بوشهر",
 "برازجان": "بوشهر",
 "گناوه": "بوشهر",
 "بندر گناوه": "بوشهر",
 "دیلم": "بوشهر",
 "عسلویه": "بوشهر",
 "خورموج": "بوشهر",
 "کنگان": "بوشهر",
 "زاهدان": "سیستان و بلوچستان",
 "زابل": "سیستان و بلوچستان",
 "ایرانشهر": "سیستان و بلوچستان",
 "چابهار": "سیستان و بلوچستان",
 "سراوان": "سیستان و بلوچستان",
 "خاش": "سیستان و بلوچستان",
 "اردبیل": "اردبیل",
 "پارس‌آباد": "اردبیل",
 "پارس آباد": "اردبیل",
 "مشگین‌شهر": "اردبیل",
 "مشگین شهر": "اردبیل",
 "خلخال": "اردبیل",
 "گرمی": "اردبیل",
 "بجنورد": "خراسان شمالی",
 "شیروان": "خراسان شمالی",
 "اسفراین": "خراسان شمالی",
 "آشخانه": "خراسان شمالی",
 "بیرجند": "خراسان جنوبی",
 "قائن": "خراسان جنوبی",
 "فردوس": "خراسان جنوبی",
 "طبس": "خراسان جنوبی",
 "نهبندان": "خراسان جنوبی",
 "قم": "قم",
 "ایلام": "ایلام",
 "دهلران": "ایلام",
 "ایوان": "ایلام",
 "آبدانان": "ایلام",
 "شهرکرد": "چهارمحال و بختیاری",
 "بروجن": "چهارمحال و بختیاری",
 "فارسان": "چهارمحال و بختیاری",
 "لردگان": "چهارمحال و بختیاری",
 "یاسوج": "کهگیلویه و بویراحمد",
 "گچساران": "کهگیلویه و بویراحمد",
 "دوگنبدان": "کهگیلویه و بویراحمد",
 "دهدشت": "کهگیلویه و بویراحمد"
};

// A city not in the table is shown under its own name rather than dropped,
// so a new city appearing in the data never vanishes from the list.
const provNorm = t => String(t || '').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\s\u200c]/g, '');
let PROV_N = null;
function provinceOf(city){
  if (PROVINCE[city]) return PROVINCE[city];
  if (!PROV_N) PROV_N = new Map(Object.entries(PROVINCE).map(([k, v]) => [provNorm(k), v]));
  return PROV_N.get(provNorm(city)) || city;
}

// localeCompare with 'fa' orders the Persian alphabet properly; a plain
// sort would use code points and put ی before ک.
const byFa = (a, b) => String(a).localeCompare(String(b), 'fa');

/* ------------------------------------------------------- shared state */
const PAGES = [
  { file:'index.html',  label:'خانه' },
  /* شهرها و محله‌ها was removed from the menu at the owner's request. The page
     itself is kept as _cities.html.unused; to bring it back, rename the file
     to cities.html and restore this line. Nothing else references it. */
  { file:'stats.html',  label:'آمار و نمودارها' },
  { file:'compare.html', label:'مقایسه مناطق' },
  { file:'ads.html',    label:'آگهی‌ها و نقشه' },
  { file:'value.html',  label:'قیمت خانه من' },
  { file:'about.html',  label:'روش کار' },
];

/* `kind` is not an ordinary filter. A flat, a villa and a plot of land are
   three different markets — land in Tehran runs many times the price per
   metre of a flat in the same street, because you are buying the ground
   rather than a share of a building. Mixing them into one median produces a
   figure that moves when the mix of what was advertised moves, not when
   prices move. So kind always has a value, never blank, and every figure on
   every page belongs to exactly one of them. */
const KINDS = [
  { id:'apartment', label:'آپارتمان' },
  { id:'villa',     label:'خانه و ویلا' },
  { id:'land',      label:'زمین و کلنگی' },
];

const DEFAULTS = { kind:'apartment', prov:'', city:'', hood:'', min:'', max:'',
                   pmin:'', pmax:'', mmin:'', mmax:'',
                   rooms:'all', age:'999', agelo:'', agehi:'', date:'0', sample:'20',
                   q:'', feat:'', cmp:'', src:'' };

/* A value that changes every minute, appended to each data request.
   The files are rebuilt every five minutes, and without this a reader can be
   served a copy from a cache for far longer — the price chart sat on
   21 September while the database already held 23. */
const cacheTick = () => Math.floor(Date.now() / 60000);

const S = { ...DEFAULTS };

// every filter control and the state key it drives
const FILTER_INPUTS = [['fMin','min'],['fMax','max'],['fPmin','pmin'],['fPmax','pmax'],['fMmin','mmin'],['fMmax','mmax'],['fRooms','rooms'],['fAge','age']];          // current filter state
let DB = null, CITY = null;

function readState(){
  const p = new URLSearchParams(location.search);
  for (const k of Object.keys(DEFAULTS))
    S[k] = p.get(k) ?? DEFAULTS[k];
}

function writeState(replace){
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(S))
    if (v && v !== DEFAULTS[k]) p.set(k, v);
  const url = location.pathname + (p.toString() ? '?' + p : '');
  history[replace ? 'replaceState' : 'pushState'](null, '', url);
}

function linkTo(file){
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(S))
    if (v && v !== DEFAULTS[k]) p.set(k, v);
  return file + (p.toString() ? '?' + p : '');
}

// The top menu starts each page clean. Links inside a page — the cards at the
// foot of the main page, a neighbourhood row — carry the view across, which is
// what makes those feel connected; the menu is for starting again.
function menuLink(file){ return file; }

const featureSet = () => new Set(S.feat ? S.feat.split(',').filter(Boolean) : []);

/* ------------------------------------------------------------ filtering */
function ageOk(l, age){
  // a range picked by clicking a bar in the age chart
  if (S.agelo !== '' && S.agelo != null) {
    if (l.g == null) return false;
    const lo = +S.agelo, hi = S.agehi === '' ? Infinity : +S.agehi;
    return l.g >= lo && l.g <= hi;
  }
  if (age === 999) return true;
  if (l.g == null) return false;
  if (age === 0) return l.g <= 1;
  if (age === 21) return l.g > 20;
  return l.g <= age;
}

/**
 * The one filter every page uses.
 *
 * `except` leaves a single control out, so a chart can show the choice the
 * reader made in the context of what they narrowed away from.
 */
/* A typed limit, or no limit. Persian digits are accepted, since that is
   what a phone keyboard set to Persian produces. */
const num = (v, none) => {
  if (v === '' || v == null) return none;
  const n = Number(String(v).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
                            .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
                            .replace(/[,،٬\s]/g, '').replace('٫', '.'));
  return isFinite(n) ? n : none;
};

function passes(l, except){
  const minA = num(S.min, 0), maxA = num(S.max, Infinity);
  // total price is stored in million toman and typed in billion
  const minP = num(S.pmin, 0) * 1000, maxP = num(S.pmax, Infinity) * 1000;
  const minM = num(S.mmin, 0), maxM = num(S.mmax, Infinity);
  const age = +S.age, days = +S.date;
  const feats = featureSet();
  const cutoff = days
    ? new Date(Date.now() - days*864e5).toISOString().slice(0,10) : null;
  return (except === 'area' || (l.a >= minA && l.a <= maxA))
    && (except === 'price' || (!(l.p > 0) && !S.pmin && !S.pmax)
        || (l.p >= minP && l.p <= maxP))
    && (except === 'm2'    || (l.m >= minM && l.m <= maxM))
    && (except === 'rooms' || S.rooms === 'all' || String(l.r) === S.rooms)
    && (except === 'age'   || ageOk(l, age))
    && (!cutoff || (l.d && l.d >= cutoff))
    && (!feats.size || [...feats].every(f => (l.f || []).includes(f)))
    && (!S.src || (l.s || 'divar') === S.src)
    && (!S.q || matches(hay(l), S.q));
}

const hay = l => [l.n, l.h, l.ad, ...(l.f || [])].filter(Boolean).join(' ');
const norm = t => String(t).replace(/[يﻯﻰ]/g,'ی').replace(/[ك]/g,'ک')
  .replace(/آ/g,'ا').replace(/[\u064B-\u0652\u200c\u0640]/g,'').toLowerCase();
const matches = (text, q) => norm(text).includes(norm(q));

// Every listing query runs inside one kind. Nothing on any page ever mixes
// them, which is why kind is applied here rather than left to each caller.
const ofKind = l => (l.k || 'apartment') === S.kind;

function activeListings(except){
  const all = (CITY && CITY.listings) || [];
  const inHood = l => !S.hood || l.h === S.hood;
  return all.filter(l => ofKind(l) && passes(l, except) && inHood(l));
}
function cityWideListings(){
  return ((CITY && CITY.listings) || []).filter(l => ofKind(l) && passes(l));
}

function activeFilterCount(){
  let n = 0;
  if (S.min !== DEFAULTS.min || S.max !== DEFAULTS.max) n++;
  if (S.pmin !== DEFAULTS.pmin || S.pmax !== DEFAULTS.pmax) n++;
  if (S.mmin !== DEFAULTS.mmin || S.mmax !== DEFAULTS.mmax) n++;
  if (S.rooms !== DEFAULTS.rooms) n++;
  if (S.age !== DEFAULTS.age || S.agelo !== DEFAULTS.agelo) n++;
  if (S.date !== DEFAULTS.date) n++;
  if (S.src) n++;
  return n + featureSet().size;
}

/* ------------------------------------------------------------ confidence */
function confLevel(n){
  if (n >= 100) return { cls:'hi',  label:'اعتبار بالا',   short:'بالا' };
  if (n >= 20)  return { cls:'mid', label:'اعتبار متوسط', short:'متوسط' };
  return          { cls:'lo',  label:'اعتبار کم',     short:'کم' };
}
function confBadge(n, short){
  const c = confLevel(n);
  return `<span class="conf ${c.cls}"><i></i><b>${short ? c.short : c.label}</b></span>`;
}

function areaFill(color, alpha = .22){
  const rgba = a => {
    const h = color.replace('#', '');
    return `rgba(${parseInt(h.slice(0,2),16)},${parseInt(h.slice(2,4),16)},${parseInt(h.slice(4,6),16)},${a})`;
  };
  return c => {
    const a = c.chart.chartArea;
    if (!a || !/^#[0-9a-f]{6}$/i.test(color)) return color;
    const g = c.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
    g.addColorStop(0, rgba(alpha)); g.addColorStop(1, rgba(0));
    return g;
  };
}

function miniBars(vals, color){
  const v = vals.filter(x => x != null).slice(-8);
  if (v.length < 2) return '';
  const w = 9, gap = 4, h = 40, max = Math.max(...v), min = Math.min(...v) * .85;
  const bars = v.map((x, i) => {
    const bh = Math.max(4, (x - min) / ((max - min) || 1) * (h - 4));
    return `<rect x="${i * (w + gap)}" y="${h - bh}" width="${w}" height="${bh}" rx="2.5"
      fill="${color}" opacity="${i === v.length - 1 ? 1 : .32}"/>`;
  }).join('');
  return `<svg width="${v.length * (w + gap) - gap}" height="${h}" aria-hidden="true">${bars}</svg>`;
}
function miniRing(frac, color){
  const r = 17, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, frac));
  return `<svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
    <circle cx="22" cy="22" r="${r}" fill="none" stroke="var(--rule)" stroke-width="6"/>
    <circle cx="22" cy="22" r="${r}" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round"
      stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 22 22)"/></svg>`;
}
function kpiCard(o){
  return `<div class="kpi"><div class="kb"><div>
      <div class="k">${o.k}${o.scope ? `<span class="scope">${o.scope}</span>` : ''}</div>
      <div class="v ${o.cls || ''}">${o.v}</div>
      <div class="u">${o.u || ''}</div></div>
      ${o.viz ? `<div class="kviz">${o.viz}</div>` : ''}</div>
    <div class="kf"><span>${o.foot || ''}</span>${o.link ? `<a href="${o.link[0]}">${o.link[1]}</a>` : ''}</div></div>`;
}
function spark(vals, color){
  const v = (vals || []).filter(x => x != null && isFinite(x));
  if (v.length < 2) return '<div class="spark empty"></div>';
  const w = 200, h = 44, lo = Math.min(...v), hi = Math.max(...v), r = (hi - lo) || 1;
  const pts = v.map((x, i) => [i * w / (v.length - 1), h - 6 - (x - lo) / r * (h - 12)]);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <path d="${line} L${w} ${h} L0 ${h}Z" fill="${color}" opacity=".12"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="2.2" vector-effect="non-scaling-stroke"/></svg>`;
}
function kpi3(o){
  return `<div class="kpi kpi3">
      <div class="kt"><span class="kico"><svg viewBox="0 0 24 24">${o.icon}</svg></span><div><div class="k">${o.k}</div>${o.scope ? `<span class="scope">${o.scope}</span>` : ''}</div></div>
      <div class="v ${o.cls || ''}">${o.v}${o.unit ? `<small>${o.unit}</small>` : ''}</div>
      <div class="d">${o.d || '&nbsp;'}</div>
      ${o.series ? spark(o.series, o.color) : '<div class="spark empty"></div>'}
    </div>`;
}
const KPI_ICON = {
  med: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  count: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  change: '<path d="M4 20V14M10 20V9M16 20v-6M3 20h18"/><path d="M4 10l6-5 4 3 6-5"/>',
  hoods: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  conf: '<path d="M12 2.5l8 3.25v6.25c0 4.6-3.35 8.5-8 9.5-4.65-1-8-4.9-8-9.5V5.75z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
};

function freshCount(rows, days = 7){
  const cut = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  return rows.filter(l => (l.d0 || l.d || '') >= cut).length;
}

/* ------------------------------------------------------------ price heat */
function heat(v, lo, hi){
  if (!isFinite(v) || hi <= lo) return '#20A779';
  const stops = [[32,167,121],[164,206,92],[244,196,66],[240,138,75],[214,84,52]];
  const x = Math.max(0, Math.min(1, (v-lo)/(hi-lo))) * (stops.length-1);
  const i = Math.min(stops.length-2, Math.floor(x)), f = x - i;
  const c = k => Math.round(stops[i][k] + (stops[i+1][k]-stops[i][k])*f);
  return `rgb(${c(0)},${c(1)},${c(2)})`;
}

function collectStart(){ return (CITY && CITY.collect_from) || 1405 * 12 + 5; }

function seqTeal(v, lo, hi){
  const a = [167, 220, 200], b = [13, 92, 82];
  const f = !isFinite(v) || hi <= lo ? 1 : Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  const c = k => Math.round(a[k] + (b[k] - a[k]) * f);
  return `rgb(${c(0)},${c(1)},${c(2)})`;
}

function chartTheme(){
  if (typeof Chart === 'undefined' || !Chart.defaults) return;
  const d = Chart.defaults;
  d.font.family = 'Vazirmatn, Tahoma, sans-serif';
  d.font.size = 12;
  d.color = CSSVAR('--muted');
  d.borderColor = CSSVAR('--rule');
  const t = d.plugins.tooltip;
  t.rtl = true; t.textDirection = 'rtl';
  t.backgroundColor = '#12343A'; t.titleColor = '#fff'; t.bodyColor = '#E5F3EE';
  t.padding = 10; t.cornerRadius = 10; t.boxPadding = 4; t.usePointStyle = true;
  t.titleFont = { family: 'Vazirmatn', weight: '700', size: 13 };
  t.bodyFont = { family: 'Vazirmatn', size: 12.5 };
  d.plugins.legend.rtl = true;
  d.plugins.legend.labels.usePointStyle = true;
}

function axisTitle(text){
  return { display: true, text, color: CSSVAR('--muted'), font: { family: 'Vazirmatn', size: 11.5, weight: '600' }, padding: { top: 4, bottom: 4 } };
}

function setMeta(id, o){
  const el = document.getElementById(id);
  if (!el) return;
  const parts = [];
  if (o.range) parts.push(`<span class="cm"><svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>${o.range}</span>`);
  if (o.unit) parts.push(`<span class="cm">${o.unit}</span>`);
  if (o.n != null) parts.push(o.n < (o.min || 30)
    ? `<span class="cm warn" title="برای این انتخاب آگهی کمی هست؛ عددها را با احتیاط بخوانید"><svg viewBox="0 0 24 24"><path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17v.5"/></svg>نمونه کم: ${o.approx ? 'حدود ' : ''}${FA(o.n)} آگهی${o.nl ? ' ' + o.nl : ''}</span>`
    : `<span class="cm">${o.approx ? 'حدود ' : ''}${FA(o.n)} آگهی${o.nl ? ' ' + o.nl : ''}</span>`);
  el.innerHTML = parts.join('');
  el.classList.toggle('hide', !parts.length);
}

/* ------------------------------------------------------------ the icons */
/* One icon set, drawn on a 24-grid with a single stroke weight.
   The previous set was too light and too small for the box it sat in, which
   is what made it look like clip-art. These are heavier, fill the frame, and
   use a filled accent shape where a solid mass reads better than an outline. */
const ico = b => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"
  aria-hidden="true">${b}</svg>`;

const ICONS = {
  search:  ico('<circle cx="10.5" cy="10.5" r="6.75"/><path d="M15.6 15.6L21 21"/>'),
  theme:   ico('<path d="M20.4 13.6A8.4 8.4 0 0 1 10.4 3.6a8.4 8.4 0 1 0 10 10z"/>'),
  burger:  ico('<path d="M3.5 7h17M3.5 12h17M3.5 17h17"/>'),

  // a line rising through plotted points, not a bare arrow
  trend:   ico('<path d="M3 20V4"/><path d="M3 20h18"/>'
             + '<path d="M6.5 15.5l4-4.5 3.5 3 5.5-7"/>'
             + '<circle cx="6.5" cy="15.5" r="1.4" fill="currentColor" stroke="none"/>'
             + '<circle cx="10.5" cy="11" r="1.4" fill="currentColor" stroke="none"/>'
             + '<circle cx="14" cy="14" r="1.4" fill="currentColor" stroke="none"/>'
             + '<circle cx="19.5" cy="7" r="1.4" fill="currentColor" stroke="none"/>'),

  // a house with a door, so it reads at 20px
  house:   ico('<path d="M2.5 11L12 3l9.5 8"/>'
             + '<path d="M5 9.4V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.4"/>'
             + '<path d="M9.75 21v-5.5a2.25 2.25 0 0 1 4.5 0V21"/>'),

  // a filled segment, which reads better than a hairline wedge
  chart:   ico('<circle cx="12" cy="12" r="8.75"/>'
             + '<path d="M12 3.25A8.75 8.75 0 0 1 20.75 12H12z" fill="currentColor" stroke="none"/>'
             + '<path d="M12 3.25v8.75h8.75"/>'),

  clock:   ico('<rect x="3" y="4.75" width="18" height="16.25" rx="2.75"/>'
             + '<path d="M3 9.75h18"/><path d="M8 2.5v4.5M16 2.5v4.5"/>'
             + '<path d="M7.5 13.75h3M7.5 17.25h7"/>'),

  lock:    ico('<rect x="4" y="10" width="16" height="11" rx="2.75"/>'
             + '<path d="M7.75 10V7.25a4.25 4.25 0 0 1 8.5 0V10"/>'
             + '<circle cx="12" cy="15" r="1.5" fill="currentColor" stroke="none"/>'
             + '<path d="M12 16.5v1.75"/>'),

  refresh: ico('<path d="M20.5 12a8.5 8.5 0 1 1-2.9-6.4"/>'
             + '<path d="M20.5 3.5V10h-6.5"/>'),

  data:    ico('<ellipse cx="12" cy="5.75" rx="8" ry="3.25"/>'
             + '<path d="M4 5.75v12.5c0 1.8 3.6 3.25 8 3.25s8-1.45 8-3.25V5.75"/>'
             + '<path d="M4 12c0 1.8 3.6 3.25 8 3.25s8-1.45 8-3.25"/>'),

  shield:  ico('<path d="M12 2.5l8 3.25v6.25c0 4.6-3.35 8.5-8 9.5-4.65-1-8-4.9-8-9.5V5.75z"/>'
             + '<path d="M8.5 12l2.5 2.5 4.5-5"/>'),
};

const LOGO = `<rect width="64" height="64" rx="14" fill="#16915F"/>
  <path d="M14 30L32 16l18 14" stroke="#fff" stroke-width="5" fill="none"
        stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="18" y="36" width="7" height="12" rx="2" fill="#fff" opacity=".55"/>
  <rect x="28.5" y="31" width="7" height="17" rx="2" fill="#fff" opacity=".78"/>
  <rect x="39" y="26" width="7" height="22" rx="2" fill="#fff"/>`;

/* ------------------------------------------------------------- the nav */
const NAV_ICON = {
  'index.html': '<path d="M3 11 12 4l9 7"/><path d="M5 9.5V20h14V9.5"/><path d="M10 20v-5h4v5"/>',
  'stats.html': '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  'ads.html':   '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>',
  'value.html': '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h2M12 11h2M16 11h0M8 15h2M12 15h2M8 18h8"/>',
  'about.html': '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  'compare.html':'<path d="M12 3v18M5 7h14M7 7l-3 7h6zM17 7l-3 7h6z"/><path d="M8 21h8"/>',
  'cities.html':'<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
};
const navIco = f => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NAV_ICON[f] || NAV_ICON['about.html']}</svg>`;

function renderNav(current){
  const page = PAGES.find(p => p.file === current);
  const links = PAGES.map(p =>
    `<a href="${menuLink(p.file)}" title="${p.label}"${p.file === current ? ' class="on" aria-current="page"' : ''}>${navIco(p.file)}<span>${p.label}</span></a>`).join('');
  const brand = `<a class="brand" href="index.html">
        <svg class="mark" viewBox="0 0 64 64" aria-hidden="true">${LOGO}</svg>
        <span><b>تحلیل بازار مسکن</b><small>قیمت‌ها و روند بازار</small></span></a>`;
  document.body.classList.add('has-side');
  { let st = null; try { st = sessionStorage.getItem('mk_side'); } catch (e) {} if (st !== 'full') document.body.classList.add('side-mini'); }
  document.body.insertAdjacentHTML('afterbegin', `
    <aside class="side" id="side" aria-label="فهرست اصلی">
      ${brand}
      <nav class="snav" id="menu">${links}</nav>
      <div class="spromo"><p>همه ارقام از آگهی‌های عمومی دیوار و شیپور محاسبه می‌شود و هر چند دقیقه به‌روز می‌شود.</p>
        <a href="about.html">روش کار و منبع داده</a></div>
      <button class="sidetog" id="sideTog" type="button"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/><path d="M20 6v12" opacity=".5"/></svg><span>جمع کردن فهرست</span></button>
    </aside>
    <div class="sideshade" id="sideShade"></div>
    <header class="topbar"><div class="wrap">
      <button class="iconbtn burger" id="burger" aria-label="فهرست" aria-controls="side" aria-expanded="false">${ICONS.burger}</button>
      ${brand}
      <div class="tb-title">${page ? page.label : ''}<small>تحلیل بازار مسکن</small></div>
      <nav class="tnav" aria-label="بخش‌ها">${PAGES.map(p => `<a href="${menuLink(p.file)}"${p.file === current ? ' class="on" aria-current="page"' : ''}>${p.label}</a>`).join('')}</nav>
      <button class="iconbtn" id="theme" title="روشن / تیره" aria-label="روشن یا تیره">${ICONS.theme}</button>
    </div></header>`);
  const side = document.getElementById('side'), shade = document.getElementById('sideShade'),
        burger = document.getElementById('burger');
  const setOpen = (on) => {
    side.classList.toggle('open', on); shade.classList.toggle('open', on);
    burger.setAttribute('aria-expanded', on ? 'true' : 'false');
  };
  const ph = document.querySelector('.phead');
  if (ph && page && current !== 'index.html') {
    ph.insertAdjacentHTML('afterbegin',
      `<nav class="crumbs" aria-label="مسیر"><a href="index.html">خانه</a> <span aria-hidden="true">‹</span> ${page.label}</nav>`);
  }
  burger.addEventListener('click', () => setOpen(!side.classList.contains('open')));
  const tog = document.getElementById('sideTog');
  const syncTog = () => {
    const mini = document.body.classList.contains('side-mini');
    const t = mini ? 'باز کردن فهرست' : 'جمع کردن فهرست';
    tog.setAttribute('aria-label', t); tog.title = t; tog.setAttribute('aria-expanded', mini ? 'false' : 'true');
    tog.querySelector('span').textContent = t;
  };
  syncTog();
  tog.addEventListener('click', () => {
    if (window.innerWidth <= 1100) { setOpen(false); return; }
    const mini = document.body.classList.toggle('side-mini');
    try { sessionStorage.setItem('mk_side', mini ? 'mini' : 'full'); } catch (e) {}
    syncTog();
    setTimeout(() => window.dispatchEvent(new Event('resize')), 240);
  });
  shade.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); });


  const saved = (() => { try { return localStorage.getItem('mk_theme'); } catch(e){ return null; } })();
  if (saved) document.documentElement.dataset.theme = saved;
  document.getElementById('theme').addEventListener('click', () => {
    const now = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = now;
    try { localStorage.setItem('mk_theme', now); } catch(e){}
    window.dispatchEvent(new Event('mk:theme'));
  });
}

/* Links are rebuilt whenever the filters change, so every page in the menu
   opens on the view the reader is currently looking at. */
// Only in-page links track the filters; the menu deliberately does not.
function refreshNavLinks(){
  document.querySelectorAll('[data-page]').forEach(a =>
    a.href = linkTo(a.dataset.page));
}

/* ------------------------------------------------------- the search bar */
/* Clearing the search means the state, the box in the filter bar and the box
   on the map — they are three views of one value, and leaving any of them
   behind shows a filter that is no longer applied, or applies one the reader
   cannot see. */
function clearQuery(){
  S.q = '';
  const q = document.getElementById('q');
  if (q) q.value = '';
  const mq = document.getElementById('mq');
  if (mq) mq.value = '';
  for (const id of ['qClear', 'mqClear']) {
    const b = document.getElementById(id);
    if (b) b.classList.add('hide');
  }
  const sugg = document.getElementById('sugg');
  if (sugg) sugg.classList.add('hide');
}

function renderSearchBar(host){
  host.innerHTML = `
    <div class="searchbar">
      <div class="kindtabs" id="kindTabs"></div>
      <p class="note hide" id="kindNote"></p>

      <div class="search">
        <span class="go">${ICONS.search}</span>
        <input id="q" type="search" autocomplete="off"
               placeholder="جست‌وجوی شهر، محله، امکانات یا متن آگهی…"
               data-short="جست‌وجو در آگهی‌ها…">
        <button class="clear hide" id="qClear" aria-label="پاک کردن">×</button>
        <button class="gobtn" id="qGo">جست‌وجو</button>
        <div class="sugg hide" id="sugg"></div>
      </div>

      <button class="filterbtn" id="filterBtn">فیلترهای بیشتر</button>

      <div class="filters" id="filters">
        <label><span>استان</span><select id="fProv"></select></label>
        <label><span>شهر</span><select id="fCity"></select></label>
        <label><span>محله</span><select id="fHood"></select></label>
        <label><span>اتاق خواب</span><select id="fRooms">
          <option value="all">همه</option><option value="1">۱ خوابه</option>
          <option value="2">۲ خوابه</option><option value="3">۳ خوابه</option>
          <option value="4">۴ خوابه و بیشتر</option></select></label>
        <label><span>سن بنا</span><select id="fAge">
          <option value="999">همه</option><option value="0">نوساز</option>
          <option value="5">تا ۵ سال</option><option value="10">تا ۱۰ سال</option>
          <option value="20">تا ۲۰ سال</option><option value="21">بالای ۲۰ سال</option>
          </select></label>
        <div class="range"><span>متراژ <small>(متر)</small></span>
          <div class="pair">
            <input id="fMin" type="text" inputmode="numeric" placeholder="از">
            <input id="fMax" type="text" inputmode="numeric" placeholder="تا">
          </div></div>
        <div class="range"><span>قیمت کل <small>(میلیارد تومان)</small></span>
          <div class="pair">
            <input id="fPmin" type="text" inputmode="decimal" placeholder="از">
            <input id="fPmax" type="text" inputmode="decimal" placeholder="تا">
          </div></div>
        <div class="range"><span>قیمت هر متر <small>(میلیون تومان)</small></span>
          <div class="pair">
            <input id="fMmin" type="text" inputmode="decimal" placeholder="از">
            <input id="fMmax" type="text" inputmode="decimal" placeholder="تا">
          </div></div>
      </div>

      <div class="chips" id="chips"></div>
      <div class="summary" id="summary"></div>
    </div>`;

  const q = document.getElementById('q');
  q.value = S.q;
  document.getElementById('qClear').classList.toggle('hide', !S.q);

  fillKindSelect();
  /* A phone cuts the long placeholder off mid-word — "…یا متن آگه". The
     short one is used on narrow screens, and swaps back if the window grows
     or the phone is turned. */
  const fitPlaceholder = () => {
    for (const el of document.querySelectorAll('input[data-short]')) {
      const long = el.getAttribute('data-long') || el.placeholder;
      if (!el.getAttribute('data-long')) el.setAttribute('data-long', long);
      el.placeholder = window.innerWidth <= 720
        ? el.getAttribute('data-short') : el.getAttribute('data-long');
    }
  };
  fitPlaceholder();
  window.addEventListener('resize', fitPlaceholder);

  fillProvSelect();
  fillCitySelect();
  fillHoodSelect();
  for (const [id, key] of FILTER_INPUTS) {
    const el = document.getElementById(id);
    if (el) el.value = S[key];
  }

  document.getElementById('fProv').addEventListener('change', async e => {
    S.prov = e.target.value;
    // a city outside the chosen province cannot stay selected
    const inProv = DB.cities.filter(c => !S.prov || provinceOf(c.name) === S.prov);
    /* The neighbourhood goes whenever the province does, not only when the
       city happens to change with it. It was cleared inside the branch below,
       so choosing a province whose first city was already selected left the
       old neighbourhood in the state and in the URL — the page then filtered
       by a neighbourhood the dropdown no longer showed. */
    S.hood = '';
    if (inProv.length && !inProv.some(c => c.id === S.city)) {
      S.city = inProv.sort((a,b) => b.n - a.n)[0].id;
      await loadCity(S.city);
    }
    /* The text search goes with the province, as it already does with the
       city. A neighbourhood name is only meaningful inside one city: searching
       سعیدیه in Hamadan and then switching to Tehran carried the word across
       and returned nothing, which reads as "Tehran has no listings" rather
       than "that filter no longer applies". */
    clearQuery();
    fillCitySelect(); fillHoodSelect(); commit();
  });

  document.getElementById('fCity').addEventListener('change', async e => {
    S.city = e.target.value; S.hood = '';
    clearQuery();
    await loadCity(S.city);
    fillHoodSelect();
    commit();
  });
  document.getElementById('fHood').addEventListener('change', e => {
    S.hood = e.target.value; commit();
  });
  /* The typed boxes apply as you type, after a short pause, so a number is
     not applied one digit at a time; the dropdowns apply on change. */
  for (const [id, key] of FILTER_INPUTS) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (el.tagName === 'SELECT') {
      el.addEventListener('change', e => { S[key] = e.target.value; commit(); });
    } else {
      let t = null;
      el.addEventListener('input', e => {
        clearTimeout(t);
        t = setTimeout(() => {
          if (S[key] === e.target.value.trim()) return;
          S[key] = e.target.value.trim(); commit();
        }, 450);
      });
    }
  }

  const qGo = document.getElementById('qGo');
  if (qGo) qGo.addEventListener('click', () => {
    const el = document.getElementById('q');
    S.q = el ? el.value.trim() : ''; commit();
    if (el) el.blur();
  });

  document.getElementById('filterBtn').addEventListener('click', () =>
    document.getElementById('filters').classList.toggle('open'));

  document.getElementById('qClear').addEventListener('click', () => {
    S.q = ''; q.value = ''; closeSugg(); commit();
  });

  let timer = null;
  q.addEventListener('input', () => {
    document.getElementById('qClear').classList.toggle('hide', !q.value);
    drawSuggestions(q.value.trim());
    clearTimeout(timer);
    timer = setTimeout(() => { S.q = q.value.trim(); commit(); }, 260);
  });
  q.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeSugg(); q.blur(); }
    if (e.key === 'Enter')  { clearTimeout(timer); S.q = q.value.trim(); closeSugg(); commit(); }
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('.search')) closeSugg();
  });
}

function fillCitySelect(){
  const sel = document.getElementById('fCity');
  if (!sel || !DB) return;
  /* The count is for the market being viewed. c.n is always the apartment
     figure, so with زمین و کلنگی selected Tabriz read "4,525 آگهی" beside a
     page showing its 1,233 plots. Cities with none of this market are left
     out rather than listed as empty. */
  const kn = document.getElementById('kindNote');
  if (kn && (((DB.cities.find(c => c.id === S.city) || {}).byKind
              || {})[S.kind] || {}).n) kn.classList.add('hide');
  const countOf = (c) => ((c.byKind || {})[S.kind] || {}).n
                         ?? (S.kind === 'apartment' ? c.n : 0);
  const groups = {};
  for (const c of citiesInProvince()) {
    if (!countOf(c) && c.id !== S.city) continue;
    (groups[provinceOf(c.name)] ||= []).push(c);
  }
  sel.innerHTML = Object.keys(groups).sort(byFa).map(prov => {
    const rows = groups[prov].sort((a, b) => byFa(a.name, b.name));
    return `<optgroup label="استان ${esc(prov)}">` + rows.map(c =>
      `<option value="${c.id}">${esc(c.name)} (${FA(countOf(c))} آگهی)</option>`).join('')
      + '</optgroup>';
  }).join('');
  sel.value = S.city;
}

function fillKindSelect(){
  const box = document.getElementById('kindTabs');
  if (!box) return;
  /* The big number is the country, the small one is the city in view.
     The city count alone made a tab look empty when a market simply has not
     been collected in that city yet — خانه و ویلا reads as "there are no
     villas" rather than "none here, thousands elsewhere". stats.json already
     carries byKind for every city, so the national figure is a sum, not a
     new fetch. A tab is only disabled when the whole country has none. */
  const national = (kindId) => (DB && DB.cities || [])
    .reduce((sum, c) => sum + (((c.byKind || {})[kindId] || {}).n || 0), 0);

  box.innerHTML = KINDS.map(k => {
    /* byKind counts every listing in the city; CITY.listings holds only the
       newest of them, because a file with all of Tehran's would exceed the
       25 MB limit on a stored value. Counting the array would under-report
       a large city by tens of thousands. */
    const here = ((CITY && CITY.byKind && CITY.byKind[k.id]) || {}).n
      ?? ((CITY && CITY.listings) || [])
           .filter(l => (l.k || 'apartment') === k.id).length;
    const all = national(k.id);
    return `<button data-k="${k.id}"${k.id === S.kind ? ' class="on"' : ''}
      ${all ? '' : ' disabled title="این بازار هنوز جمع‌آوری نشده"'}
      title="${all ? FA(all) + ' آگهی در کل کشور، ' + FA(here) + ' در ' +
              esc((CITY && CITY.name) || '') : ''}">
      ${k.label}<span class="c">${all ? FA(all) : '—'}</span>
      <span class="c2">${all ? (here ? FA(here) + ' در این شهر'
                                     : 'در این شهر نیست') : ''}</span></button>`;
  }).join('');
  box.querySelectorAll('button').forEach(b =>
    b.addEventListener('click', async () => {
      if (b.disabled || b.dataset.k === S.kind) return;
      S.kind = b.dataset.k;
    // neighbourhoods are listed per kind, so one chosen under آپارتمان may
    // not exist under خانه و ویلا; fillHoodSelect would drop it silently and
    // the URL would keep it
    S.hood = '';
      // rooms and building age describe a building, not a plot
      if (S.kind === 'land') { S.rooms = 'all'; S.age = '999'; }
      for (const [id, key] of [['fRooms','rooms'],['fAge','age']]) {
        const el = document.getElementById(id);
        if (el) el.value = S[key];
      }

      /* Stay where the reader is.
         This used to jump to whichever city had most of the chosen market —
         click زمین و کلنگی in تهران and land in قم. Being moved to another
         city for pressing a tab is disorienting, and the empty tab is honest:
         that market has not been collected here yet. Say so instead. */
      const here = DB.cities.find(c => c.id === S.city);
      const hasHere = (((here || {}).byKind || {})[S.kind] || {}).n || 0;
      const note = document.getElementById('kindNote');
      if (note) {
        if (hasHere) note.classList.add('hide');
        else {
          const best = DB.cities
            .filter(c => ((c.byKind || {})[S.kind] || {}).n > 0)
            .sort((x, y) => y.byKind[S.kind].n - x.byKind[S.kind].n)[0];
          note.innerHTML = `${esc(kindLabel())} هنوز در ${esc((here || {}).name || '')}` +
            ` جمع‌آوری نشده است.` +
            (best ? ` <button class="reset" id="goBest">دیدن در ${esc(best.name)}` +
                    ` (${FA(best.byKind[S.kind].n)} آگهی)</button>` : '');
          note.classList.remove('hide');
          const go = document.getElementById('goBest');
          if (go) go.addEventListener('click', async () => {
            S.city = best.id; S.hood = ''; S.prov = '';
            await loadCity(S.city);
            fillProvSelect(); fillCitySelect(); fillHoodSelect(); commit();
          });
        }
      }

      // the city list counts the market being viewed, so it has to be
      // redrawn when the market changes — not only when the city does
      fillCitySelect(); fillKindSelect(); fillHoodSelect(); commit();
    }));

  const land = S.kind === 'land';
  for (const id of ['fRooms','fAge']) {
    const el = document.getElementById(id);
    if (el) el.closest('label').classList.toggle('hide', land);
  }
}

const kindLabel = () =>
  (KINDS.find(k => k.id === S.kind) || KINDS[0]).label;

function fillProvSelect(){
  const sel = document.getElementById('fProv');
  if (!sel || !DB) return;
  const provs = [...new Set(DB.cities.map(c => provinceOf(c.name)))].sort(byFa);
  sel.innerHTML = '<option value="">همه استان‌ها</option>' +
    provs.map(pv => `<option value="${esc(pv)}">${esc(pv)}</option>`).join('');
  sel.value = S.prov;
}

/** The cities the current province filter allows. */
/** A city's figures for the selected market. Falls back to the flat figures
 *  for a file written before kinds existed. */
function cityFigures(c){
  const bk = c.byKind && c.byKind[S.kind];
  if (bk) return bk;
  return S.kind === 'apartment'
    ? { n: c.n, median: c.median, hoods: c.hoods }
    : { n: 0, median: null, hoods: 0 };
}

function citiesInProvince(){
  if (!DB) return [];
  return DB.cities.filter(c => !S.prov || provinceOf(c.name) === S.prov);
}

/**
 * A province summary from stats.json alone.
 *
 * Charting a whole province would mean downloading every one of its city
 * files. The median is instead interpolated from the city medians weighted by
 * how many listings sit behind each — the same method used to rebuild the
 * early snapshots, about 2% off in testing. It is labelled as a summary, not
 * presented as a measured figure.
 */
function provinceSummary(prov){
  const rows = DB.cities.filter(c => provinceOf(c.name) === prov && c.median > 0)
    .sort((a, b) => a.median - b.median);
  if (!rows.length) return null;
  const total = rows.reduce((s, c) => s + c.n, 0);
  const half = total / 2;
  let run = 0;
  const pts = rows.map(c => { const mid = run + c.n/2; run += c.n; return [mid, c.median]; });
  let v = pts[pts.length-1][1];
  for (let i = 0; i < pts.length; i++) {
    if (pts[i][0] < half) continue;
    if (i === 0) { v = pts[0][1]; break; }
    const [x0,y0] = pts[i-1], [x1,y1] = pts[i];
    v = y0 + (y1-y0)*(half-x0)/(x1-x0);
    break;
  }
  return { prov, median: round1(v), listings: total, cities: rows.length,
           dearest: rows[rows.length-1], cheapest: rows[0] };
}

function fillHoodSelect(){
  const sel = document.getElementById('fHood');
  if (!sel) return;
  /* Built from the listings, not from CITY.rows.
     rows carries no property kind — build.js pushes the neighbourhoods of
     every kind into one array — so a villa neighbourhood appeared in the
     apartment list, and choosing it filtered to nothing. Counting the
     listings of the kind in view fixes that and guarantees the option
     matches: the same l.h string the filter compares against. */
  const byHood = new Map();
  for (const l of ((CITY && CITY.listings) || [])) {
    if (!ofKind(l) || !l.h) continue;
    if (!byHood.has(l.h)) byHood.set(l.h, []);
    if (l.m > 0) byHood.get(l.h).push(l.m);
  }
  /* The price is the point of the list. A name on its own makes the reader
     choose one, look at the figure, go back and choose another; with the
     median beside it the comparison is the list itself. Median rather than
     mean, as everywhere else on the site — one palace should not move a
     neighbourhood. */
  const rows = [...byHood.entries()]
    .filter(([, v]) => v.length >= 10)
    .map(([hood, v]) => ({ hood, n: v.length, med: round1(median(v)) }))
    .sort((a, b) => byFa(a.hood, b.hood));
  sel.innerHTML = '<option value="">همه محله‌ها</option>' +
    rows.map(r => `<option value="${esc(r.hood)}">${esc(r.hood)} — ${
      FA1(r.med)} میلیون (${FA(r.n)} آگهی)</option>`).join('');
  // a neighbourhood from another city, or another market, cannot survive here
  if (S.hood && !rows.some(r => r.hood === S.hood)) S.hood = '';
  sel.value = S.hood;
}

function closeSugg(){
  const s = document.getElementById('sugg');
  if (s) s.classList.add('hide');
}

function drawSuggestions(term){
  const box = document.getElementById('sugg');
  if (!term || !DB) return closeSugg();
  const cities = DB.cities.filter(c => matches(c.name, term)).slice(0, 5);
  const hoods = ((CITY && CITY.rows) || [])
    .filter(r => (r.k || 'apartment') === S.kind &&
                 matches(r.hood, term) && r.n >= 10).slice(0, 6);
  if (!cities.length && !hoods.length) {
    box.innerHTML = '<div class="head">چیزی پیدا نشد — همین متن در آگهی‌ها جست‌وجو می‌شود</div>';
    box.classList.remove('hide');
    return;
  }
  box.innerHTML =
    (cities.length ? '<div class="head">شهرها</div>' + cities.map(c =>
      `<div class="row" data-city="${c.id}"><span>${esc(c.name)}</span>
       <span class="meta">${FA(c.n)} آگهی</span></div>`).join('') : '') +
    (hoods.length ? `<div class="head">محله‌ها در ${esc(CITY.name)}</div>` +
      hoods.map(h => `<div class="row" data-hood="${esc(h.hood)}">
       <span>${esc(h.hood)}</span>
       <span class="meta">${FA1(h.median)} میلیون</span></div>`).join('') : '');
  box.classList.remove('hide');

  box.querySelectorAll('[data-city]').forEach(el =>
    el.addEventListener('click', async () => {
      S.city = el.dataset.city; S.hood = ''; S.q = '';
      document.getElementById('q').value = '';
      await loadCity(S.city);
      fillCitySelect(); fillHoodSelect(); closeSugg(); commit();
    }));
  box.querySelectorAll('[data-hood]').forEach(el =>
    el.addEventListener('click', () => {
      S.hood = el.dataset.hood; S.q = '';
      document.getElementById('q').value = '';
      fillHoodSelect(); closeSugg(); commit();
    }));
}

function drawChips(){
  const box = document.getElementById('chips');
  if (!box) return;
  const base = cityWideListings();
  const counts = {};
  for (const l of base) for (const f of (l.f || [])) counts[f] = (counts[f] || 0) + 1;
  const feats = featureSet();
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8);
  box.innerHTML = top.map(([f, n]) =>
    `<button data-f="${esc(f)}"${feats.has(f) ? ' class="on"' : ''}>${esc(f)}
      <span class="c">${FA(n)}</span></button>`).join('');
  box.querySelectorAll('button').forEach(b =>
    b.addEventListener('click', () => {
      const f = b.dataset.f, cur = featureSet();
      cur.has(f) ? cur.delete(f) : cur.add(f);
      S.feat = [...cur].join(',');
      commit();
    }));
}

function drawSummary(){
  const box = document.getElementById('summary');
  if (!box) return;
  /* With nothing filtered this is the city's real total, which the build
     counted over every listing. The file itself holds only the newest of
     them — all of Tehran's would exceed the 25 MB limit on a stored value —
     so counting the array said 12,000 beside a tab reading 102,578. */
  const fcNow = activeFilterCount();
  const bk = (CITY && CITY.byKind && CITY.byKind[S.kind]) || null;
  const n = (!S.hood && !fcNow && !S.q && bk && bk.n != null)
    ? bk.n : activeListings().length;
  const where = S.hood ? `${esc(S.hood)}، ${esc(CITY.name)}`
    : esc(CITY ? CITY.name : '') + (S.prov ? ` (استان ${esc(S.prov)})` : '');
  const fc = activeFilterCount();
  box.innerHTML =
    `<span><b>${esc(kindLabel())}</b></span>` +
    `<span><b>${FA(n)}</b> آگهی در ${where}</span>` +
    (fc ? `<span>${FA(fc)} فیلتر فعال</span>` : '') +
    (S.q ? `<span>شامل «${esc(S.q)}»</span>` : '') +
    ((fc || S.q || S.hood) ? '<button class="reset" id="resetAll">پاک کردن فیلترها</button>' : '');
  const r = document.getElementById('resetAll');
  if (r) r.addEventListener('click', () => {
    const city = S.city;
    Object.assign(S, DEFAULTS, { city });
    const q = document.getElementById('q'); if (q) q.value = '';
    for (const [id, key] of FILTER_INPUTS) {
      const el = document.getElementById(id);
      if (el) el.value = S[key];
    }
    fillProvSelect(); fillCitySelect(); fillHoodSelect();
    commit();
  });

  const btn = document.getElementById('filterBtn');
  // the label says what is behind the button now that the location filters
  // are always visible on a phone
  if (btn) btn.innerHTML = fc
    ? `فیلترهای بیشتر <span class="n">${FA(fc)}</span>` : 'فیلترهای بیشتر';
}

function syncAdFilters(){
  const host = document.getElementById('adFilters');
  if (!host || !CITY) return;
  if (!host.dataset.ready) {
    host.dataset.ready = '1';
    host.innerHTML = `
      <label><span>منبع</span><select id="afSrc"></select></label>
      <label><span>محله</span><select id="afHood"></select></label>
      <label class="rng"><span>متراژ (متر)</span>
        <span class="pair"><input id="afMin" inputmode="numeric" placeholder="از"><input id="afMax" inputmode="numeric" placeholder="تا"></span></label>
      <label class="rng"><span>قیمت کل (میلیارد)</span>
        <span class="pair"><input id="afPmin" inputmode="decimal" placeholder="از"><input id="afPmax" inputmode="decimal" placeholder="تا"></span></label>`;
    const mirror = { afMin:['min','fMin'], afMax:['max','fMax'], afPmin:['pmin','fPmin'], afPmax:['pmax','fPmax'] };
    for (const [id, [key, globalId]] of Object.entries(mirror)) {
      let t = null;
      document.getElementById(id).addEventListener('input', e => {
        clearTimeout(t);
        t = setTimeout(() => {
          S[key] = e.target.value.trim();
          const g = document.getElementById(globalId); if (g) g.value = S[key];
          commit();
        }, 450);
      });
    }
    document.getElementById('afSrc').addEventListener('change', e => { S.src = e.target.value; commit(); });
    document.getElementById('afHood').addEventListener('change', e => {
      S.hood = e.target.value; fillHoodSelect(); commit();
    });
  }
  const all = (CITY.listings || []).filter(ofKind);
  const order = ['divar', 'sheypoor', 'kilid'];
  const srcs = [...new Set(all.map(l => l.s || 'divar'))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const names = { divar:'دیوار', sheypoor:'شیپور', kilid:'کیلید' };
  document.getElementById('afSrc').innerHTML = '<option value="">همه منابع</option>' +
    srcs.map(s => `<option value="${esc(s)}"${S.src === s ? ' selected' : ''}>${esc(names[s] || s)}</option>`).join('');
  const hoods = [...new Set(all.map(l => l.h).filter(h => h && h !== 'نامشخص'))].sort(byFa);
  if (S.hood && !hoods.includes(S.hood)) hoods.unshift(S.hood);
  document.getElementById('afHood').innerHTML = '<option value="">همه محله‌ها</option>' +
    hoods.map(h => `<option${S.hood === h ? ' selected' : ''}>${esc(h)}</option>`).join('');
  for (const [id, key] of [['afMin','min'],['afMax','max'],['afPmin','pmin'],['afPmax','pmax']]) {
    const el = document.getElementById(id);
    if (document.activeElement !== el) el.value = S[key] || '';
  }
}

let adsServer = null, adsKey = '';
function adsParams(sort, limit, bounds){
  const p = new URLSearchParams({ city: (CITY && CITY.name) || '', kind: S.kind, sort, limit });
  for (const k of ['hood','src','min','max','pmin','pmax','mmin','mmax','rooms','age','agelo','agehi','date','feat','q'])
    if (S[k] && S[k] !== DEFAULTS[k]) p.set(k, S[k]);
  if (bounds && bounds.getSouth) p.set('bbox', [bounds.getSouth(), bounds.getWest(), bounds.getNorth(), bounds.getEast()].map(v => v.toFixed(5)).join(','));
  return p.toString();
}
function serverAds(sort, limit, bounds, redraw){
  const key = adsParams(sort, limit, bounds);
  if (key !== adsKey) {
    adsKey = key; adsServer = null;
    apiFetch(`/api/ads?${key}`).then(r => r.ok ? r.json() : null).then(j => {
      if (key !== adsKey || !j || !Array.isArray(j.rows)) return;
      adsServer = j; redraw();
    }).catch(() => {});
  }
  return adsServer;
}

/* Every page registers what to redraw; the search bar calls it. */
let PAGE_RENDER = () => {};
function commit(){
  writeState(true);
  refreshNavLinks();
  fillKindSelect();
  drawChips();
  drawSummary();
  PAGE_RENDER();
}

/* ---------------------------------------------------------- data access */
function beacon(step, ok, t0){
  try {
    const body = JSON.stringify({ s: step, ok, ms: Math.round(performance.now() - t0) });
    if (navigator.sendBeacon) navigator.sendBeacon('/api/beacon', body);
  } catch (e) {}
}
async function timed(step, fn){
  const t0 = performance.now();
  let done = false;
  const slow = setTimeout(() => { if (!done) beacon(step, 'slow', t0); }, 30000);
  try { const v = await fn(); done = true; beacon(step, true, t0); return v; }
  catch (e) { done = true; beacon(step, false, t0); throw e; }
  finally { clearTimeout(slow); }
}
async function loadStats(){
  DB = await timed('stats', async () => (await apiFetch('/data/stats.json?v=' + cacheTick())).json());
  return DB;
}
async function loadCity(id){
  CITY = await timed('city', async () => (await apiFetch(`/data/${id}.json?v=${cacheTick()}`)).json());
  CITY.id = id;
  if (!CITY.listings) {
    CITY.listings = [];
    const want = CITY;
    timed('listings', async () => (await apiFetch(`/data/${id}.l.json?v=${cacheTick()}`)).json())
      .then(ls => { if (CITY === want && Array.isArray(ls)) { CITY.listings = ls; PAGE_RENDER(); } })
      .catch(() => {});
  }
  return CITY;
}

/**
 * Everything a page needs before it can draw, in the right order.
 * A page calls this and then its own render; nothing else.
 */
/* A refresh starts clean.
 *
 * The filters live in the query string, which is what lets a link carry a
 * selection and what keeps it while moving between pages. A reload is a
 * different intention: someone pressing refresh wants the page as it comes,
 * not the state they were in. The Navigation Timing type tells the two
 * apart, so links and in-site navigation keep working — only an actual
 * reload wipes the query and falls back to the defaults. */
function resetOnReload(){
  let isReload = false;
  try {
    const nav = performance.getEntriesByType &&
                performance.getEntriesByType('navigation')[0];
    if (nav) isReload = nav.type === 'reload';
    else if (performance.navigation) isReload = performance.navigation.type === 1;
  } catch (e) { return; }            // unsupported: leave the URL alone
  if (!isReload || !location.search) return;
  history.replaceState(null, '', location.pathname);
}

async function bootPage(currentFile, render){
  resetOnReload();
  readState();
  renderNav(currentFile);
  try {
    await loadStats();
  } catch (e) {
    document.getElementById('main').innerHTML =
      '<div class="loading">داده‌ها بارگذاری نشد. اتصال را بررسی کنید و صفحه را دوباره باز کنید.</div>';
    return;
  }
  /* Tehran by default, not whichever city happens to be first in the file.
     The order there follows how the build worker grouped its work, so a
     first visit could land in قم. Tehran is the market most people arrive
     looking for; the largest city is the fallback if it is ever absent. */
  if (!S.city || !DB.cities.some(c => c.id === S.city)) {
    const tehran = DB.cities.find(c => c.name === 'تهران');
    S.city = (tehran || [...DB.cities].sort((a, b) => (b.n || 0) - (a.n || 0))[0]
              || DB.cities[0]).id;
  }
  try { await loadCity(S.city); } catch (e) {}

  const host = document.getElementById('searchHost');
  if (host) renderSearchBar(host);

  PAGE_RENDER = render;
  chartTheme();
  writeState(true);
  refreshNavLinks();
  drawChips();
  drawSummary();
  render();

  /* APP_VERSION is typed by hand and goes stale the moment anyone forgets
     to bump it — it read 7 September for days after the data had moved on.
     A reader takes a date in the footer to mean "how fresh is this", which
     is DB.generated: the moment the build worker last rebuilt the figures,
     every ten minutes. The hardcoded version stays as the fallback for when
     stats.json has not loaded. */
  const ver = document.getElementById('ver');
  if (ver) ver.textContent = (DB && DB.generated)
    ? `آخرین به‌روزرسانی ${faDate(DB.generated.slice(0, 10))}`
    : `نسخه ${faDate(APP_VERSION.split(' ')[0])}`;

  window.addEventListener('mk:theme', () => { chartTheme(); render(); });
  window.addEventListener('popstate', async () => {
    readState();
    if (CITY && CITY.id !== S.city) await loadCity(S.city);
    fillCitySelect(); fillHoodSelect(); drawChips(); drawSummary(); render();
  });
}
