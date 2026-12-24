/**
 * build.js — turn the listings into the files the site reads.
 *
 * Replaces build.py. Runs once a day, after the scraper and enricher have
 * had their turn.
 *
 * Three jobs:
 *   1. record today's median for every city and neighbourhood — this is the
 *      price history, and it cannot be backfilled, so it matters that it
 *      runs even on a day when nothing else does
 *   2. compute the aggregates the site displays
 *   3. write one JSON file per city into KV, plus a small index
 *
 * The site fetches those files. Splitting per city means a visitor
 * downloads the 5 KB index and one city, not eleven megabytes.
 */

const MIN_SAMPLE = 20;            // below this a neighbourhood median is noise
const MIN_CITY_LISTINGS = 1;
const HISTORY_DAYS = 180;         // how much per-neighbourhood history to ship
const MAD_CUTOFF = 3.5;
const CITY_BAND = [0.25, 12.0];
const HOOD_MIN_FOR_BAND = 20;    // relative to the city's own median


/* Listings written into each city file, per kind. 12,000 x 3 kinds is about
   12 MB of JSON — inside the 25 MB limit on a stored value, with room for
   the database to keep growing. */
const PER_KIND_CAP = 12000;

/* How far back the history is recomputed. Listings that expired before the
   scraper first ran are not in the database, so days beyond this rest on too
   few of them to mean anything. */
const BACKFILL_DAYS = 0;
const BACKFILL_PER_RUN = 2;

const ACTIVE_DAYS = 21;
const BOUNDS = {
  apartment: { m2: [2e6, 1.5e9] },
  villa:     { m2: [1e6, 1.5e9] },
  land:      { m2: [1e5, 1.5e9] },
};
const boundsSql = (kind) => {
  const b = BOUNDS[kind] || BOUNDS.apartment;
  return `(price_m2 IS NULL OR price_m2 BETWEEN ${b.m2[0]} AND ${b.m2[1]})`;
};

/**
 * A matching key for place names — never for display.
 *
 * "سعادت‌آباد", "سعادت آباد" and "سعادت اباد" are one neighbourhood. Without
 * folding them, each spelling becomes its own row with a fraction of the
 * listings, and a real neighbourhood can fall below the sample threshold
 * purely because its name is written three ways.
 */
function sheypoorUrl(title, id) {
  const slug = String(title || "").split(/[^\p{L}\p{N}\u200c]+/u).filter(Boolean).join("-");
  return `https://www.sheypoor.com/v/${slug ? slug + "-" : ""}${id}.html`;
}

function canonicalPlace(name) {
  if (!name) return "";
  let t = String(name);
  for (let i = 0; i < 10; i++) {
    t = t.split("۰۱۲۳۴۵۶۷۸۹"[i]).join(String(i));
  }
  t = t
    .replace(/ك/g, "ک").replace(/[يئ]/g, "ی").replace(/ة/g, "ه")
    .replace(/[أإآ]/g, "ا").replace(/ؤ/g, "و")
    .replace(/\u0640/g, "")
    .replace(/[\u200c\u200e\u200f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const f of ["محله ", "منطقه ", "شهرک ", "بلوار ", "خیابان ", "میدان "]) {
    if (t.startsWith(f)) t = t.slice(f.length);
  }
  return t.replace(/[\s\-_.]/g, "");
}

const MONTHS = ["فروردین","اردیبهشت","خرداد","تیر","مرداد","شهریور",
                "مهر","آبان","آذر","دی","بهمن","اسفند"];

/* ── small statistics ───────────────────────────────────────────────── */

/* Where each city is, from Iran's National Cartographic Center gazetteer
 * (gndb.ncc.org.ir). Four provincial capitals were cut off in the copy used —
 * همدان, یزد, بندرعباس and اراک — and are their standard city centres.
 *
 * Villages the scraper meets in titles — تهراندشت, کردان, سهیلیه — are not
 * in the gazetteer because they are not cities. A listing there goes to the
 * nearest city that is, which for all three is کرج. */
const CITY_POS = {
  "تهران":[35.7122,51.3684],"مشهد":[36.3033,59.5819],"اصفهان":[32.6666,51.6607],
  "کرج":[35.8378,50.9709],"شیراز":[29.5992,52.5325],"تبریز":[38.0793,46.2892],
  "قم":[34.6456,50.8721],"اهواز":[31.3096,48.6722],"کرمانشاه":[34.3432,47.1002],
  "ارومیه":[37.5481,45.0562],"رشت":[37.2841,49.5904],"زاهدان":[29.4905,60.8603],
  "همدان":[34.7980,48.5146],"کرمان":[30.2799,57.0592],"یزد":[31.8974,54.3569],
  "اردبیل":[38.2449,48.2897],"بندرعباس":[27.1832,56.2666],"اراک":[34.0917,49.6892],
  "اسلامشهر":[35.5534,51.2408],"زنجان":[36.6785,48.4959],"سنندج":[35.3040,46.9987],
  "قزوین":[36.2858,50.0066],"خرم آباد":[33.5052,48.3643],"گرگان":[36.8392,54.4390],
  "ساری":[36.5614,53.0611],"شهریار":[35.6574,51.0586],"قدس":[35.7115,51.1158],
  "کاشان":[33.9749,51.4359],"دزفول":[32.3784,48.4086],"بابل":[36.5462,52.6783],
  "ملارد":[35.6630,50.9783],"سبزوار":[36.2092,57.6823],"آمل":[36.4722,52.3562],
  "نیشابور":[36.2079,58.7940],"بجنورد":[37.4743,57.3264],"ورامین":[35.3294,51.6347],
  "پاکدشت":[35.4816,51.6876],"بوشهر":[28.9214,50.8377],"بیرجند":[32.8569,59.2195],
  "سیرجان":[29.4449,55.6752],"بروجرد":[33.8981,48.7554],"ایلام":[33.6349,46.4300],
  "مرودشت":[29.8791,52.8109],"شهرکرد":[32.3319,50.8583],"خوی":[38.5500,44.9540],
  "مراغه":[37.3862,46.2410],"سقز":[36.2417,46.2726],"رفسنجان":[30.4005,55.9871],
  "لاهیجان":[37.2044,50.0061],"یاسوج":[30.6652,51.5877],"اندیشه":[35.6897,51.0223],
  "هشتگرد":[35.9607,50.6867],"فردیس":[35.7453,51.0010],"پردیس":[35.7455,51.8052],
  "پرند":[35.4859,50.9387],"نظرآباد":[35.9519,50.6045],"محمدشهر":[35.7486,50.8979],
  "قرچک":[35.4210,51.5835],"بومهن":[35.7295,51.8702],"رودهن":[35.7376,51.9104],
  "شهرجدیدهشتگرد":[35.9955,50.7505],"چهارباغ":[35.8393,50.8478],
  "ماهدشت":[35.7260,50.8094],"کمال‌شهر":[35.8639,50.8822],
  "مشکین‌دشت":[35.7470,50.9474],"گرمدره":[35.7458,51.0755],
  "آسارا":[36.0395,51.1866],"طالقان":[36.1730,50.7685],
};

function median(xs) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Median absolute deviation, not standard deviation.
 *
 * One 5,000-billion-toman villa in an ordinary neighbourhood drags a mean
 * anywhere. MAD ignores it. Fixed price bands would need rewriting every
 * year under Iranian inflation; this calibrates itself to the data.
 */
function trimOutliers(values) {
  if (values.length < 5) return values;
  const med = median(values);
  const mad = median(values.map((v) => Math.abs(v - med)));
  if (!mad) return values;
  return values.filter((v) => Math.abs(0.6745 * (v - med) / mad) <= MAD_CUTOFF);
}

/* ── Jalali dates ───────────────────────────────────────────────────── */

function gregorianToJalali(gy, gm, gd) {
  const g_d_m = [0,31,59,90,120,151,181,212,243,273,304,334];
  let jy = gy <= 1600 ? 0 : 979;
  gy -= gy <= 1600 ? 621 : 1600;
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days = 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100)
           + Math.floor((gy2 + 399) / 400) - 80 + gd + g_d_m[gm - 1];
  jy += 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) { jy += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  return [jy, jm];
}

function faDigits(n) {
  return String(n).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
}

function monthLabels(n, jy, jm) {
  const out = [];
  for (let back = n - 1; back >= 0; back--) {
    let m = jm - back, y = jy;
    while (m <= 0) { m += 12; y -= 1; }
    out.push(`${MONTHS[m - 1]} ${faDigits(y)}`);
  }
  return out;
}

/* ── the build ──────────────────────────────────────────────────────── */

/**
 * One night's build, in slices.
 *
 * This used to do everything in a single invocation: read every listing,
 * fold every neighbourhood name, compute every median, and stringify fifty
 * JSON files — Tehran's alone is over two megabytes. That worked until the
 * data reached about 150,000 listings, at which point Cloudflare stopped it
 * for exceeding its CPU allowance (error 1102). It would only have got
 * worse as the data grew.
 *
 * It now handles SLICE cities per invocation and hands on to the next slice
 * itself, so each one starts with a fresh allowance. The city files are
 * written as each slice finishes; stats.json is written by the last one, so
 * the site never sees a half-built index.
 */
const SLICE_DEFAULT = 8;
const BIG_ROWS = 100000, SLICE_ROWS = 150000;
const SOLO_CITIES = new Set(["تهران", "مشهد", "اندیشه", "کرج", "شیراز", "اصفهان", "تبریز", "اهواز"]);


const ADDR_HOOD_MIN = 5;
const ADDR_STREET = ["خیابان", "خ ", "کوچه", "بلوار", "بزرگراه", "اتوبان", "میدان", "جاده",
                     "نبش", "بین ", "پلاک", "فاز ", "متری", "کیلومتر", "روبروی", "جنب"];
function hoodFromAddress(address, city) {
  if (!address) return null;
  const parts = String(address).split(/[،,]/).map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const start = parts[0] === city ? 1 : 0;
  const cand = parts[start];
  if (!cand || cand === city || cand.length < 2 || cand.length > 40) return null;
  if (/^[\d۰-۹٠-٩]/.test(cand)) return null;
  if (ADDR_STREET.some((w) => cand.startsWith(w))) return null;
  return cand;
}
const MONTHS_BACK = 12;

function jKey(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return null;
  const [a, b] = gregorianToJalali(y, m, d);
  return a * 12 + b - 1;
}

/* Each advert counts once in every month it was on the market: from the
   month of its first Divar date to the month it was last seen (or this
   month, while it is still up). In each month it carries the price it had
   by the end of that month. */
function startOf(r) {
  const ds = [r.first_posted, r.posted_at].filter(Boolean).map((d) => String(d).slice(0, 10)).sort();
  return ds[0] || (r.seen ? String(r.seen).slice(0, 10) : null);
}

function monthlyOf(list, jyNow, jmNow, activeFrom, history) {
  return monthlyOut(monthlyAdd(list, jyNow, jmNow, activeFrom, history, new Map()));
}

class IntSet {
  constructor(cap = 1 << 16) { this.t = new Int32Array(cap); this.size = 0; }
  _slot(t, v) { const m = t.length - 1; let i = Math.imul(v, 0x9E3779B1) & m; while (t[i] !== 0 && t[i] !== v) i = (i + 1) & m; return i; }
  has(v) { v = (v | 0) || 1; return this.t[this._slot(this.t, v)] === v; }
  add(v) {
    v = (v | 0) || 1;
    if ((this.size + 1) * 10 > this.t.length * 7) {
      const old = this.t, t = new Int32Array(old.length * 2);
      for (const x of old) if (x !== 0) t[this._slot(t, x)] = x;
      this.t = t;
    }
    const i = this._slot(this.t, v);
    if (this.t[i] !== v) { this.t[i] = v; this.size++; }
    return this;
  }
}

class FloatList {
  constructor() { this.a = new Float64Array(64); this.length = 0; }
  push(v) {
    if (this.length === this.a.length) { const b = new Float64Array(this.a.length * 2); b.set(this.a); this.a = b; }
    this.a[this.length++] = v;
  }
  median() {
    if (!this.length) return 0;
    const s = this.a.slice(0, this.length).sort();
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
}

function monthlyOut(g) {
  const out = [];
  for (const [k, b] of [...g].sort((x, y) => x[0] - y[0])) {
    out.push([k, b.n, b.v.length ? Math.round(b.v.median() / 1e5) / 10 : null]);
  }
  return out;
}

function monthlyAdd(list, jyNow, jmNow, activeFrom, history, g) {
  const nowK = jyNow * 12 + jmNow - 1;
  const fromK = nowK - MONTHS_BACK + 1;
  for (const r of list) {
    if (r.dup) continue;
    const sK = jKey(startOf(r));
    if (sK == null) continue;
    const seen = String(r.seen || "").slice(0, 10);
    const eK = r.removed ? jKey(r.removed)
      : !seen || seen >= activeFrom ? nowK : jKey(seen);
    if (eK == null || eK < fromK) continue;
    const h = history && history.get(r.source_id);
    const liveNow = !r.removed && (!seen || seen >= activeFrom);
    for (let k = Math.max(sK, fromK); k <= Math.min(eK, nowK); k++) {
      if (k === nowK && !liveNow) continue;
      let p = r.price_m2;
      if (h && h.length && r.area_m2 > 0) {
        let pick = null;
        for (const e of h) if (e.k <= k) pick = e;
        const hp = Math.round((pick || h[0]).price / r.area_m2);
        const bd = (BOUNDS[r.kind] || BOUNDS.apartment).m2;
        if (hp >= bd[0] && hp <= bd[1]) p = hp;
      }
      if (!g.has(k)) g.set(k, { n: 0, v: new FloatList() });
      const b = g.get(k);
      b.n++;
      if (p > 0) b.v.push(p);
    }
  }
  return g;
}

function hash31(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 1;
}

const busy = (e) => /overloaded|too many resources|D1_ERROR.*(reset|timeout|unavailable)|Network connection lost/i.test(String(e && e.message));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function calm(fn) {
  const waits = [2000, 5000, 10000, 20000, 30000];
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) { if (!busy(e) || i >= waits.length) throw e; await pause(waits[i]); }
  }
}

function movesAway(r, city, built) {
  if (!r.lat || !r.lng || !CITY_POS[city]) return false;
  const km = (c) => {
    const p = CITY_POS[c]; if (!p) return Infinity;
    const R = 6371, rad = Math.PI / 180;
    const dLat = (p[0] - r.lat) * rad, dLng = (p[1] - r.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(r.lat * rad) * Math.cos(p[0] * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  if (km(city) <= 20) return false;
  for (const c in CITY_POS) if (c !== city && built.has(c) && km(c) <= 20) return true;
  return false;
}

async function buildBatched(env, log, from, city, everyCity, nextFrom) {
  const db = env.DB;
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date();
  const [jy, jm] = gregorianToJalali(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate());
  const activeFrom = new Date(Date.now() - ACTIVE_DAYS * 864e5).toISOString().slice(0, 10);
  const cut = "AND COALESCE(last_seen, substr(scraped_at, 1, 10)) >= '2026-07-01'";
  const BATCH_ROWS = 25000;
  const acc = { city, k: {}, rows: [], hood_monthly: {}, _hm: {}, snapshots: [], hoodFills: [], moves: [],
                seen: new IntSet(), extra: new Map(), known: new Map(), stride: {}, read: 0, dupes: 0, onDivar: 0 };
  let cityErr = null;
  const built = new Set(everyCity);
  try {
    let hc = await calm(() => db.prepare(`
      SELECT hood, COALESCE(kind, 'apartment') AS kind, COUNT(*) AS n,
             SUM(removed_at IS NULL AND COALESCE(last_seen, scraped_at) >= ?) AS act
      FROM listings WHERE city = ? AND price_toman > 0 ${cut}
      GROUP BY hood, COALESCE(kind, 'apartment')`).bind(activeFrom, city).all());
    const groups = new Map();
    const actBy = {};
    let nullRows = 0;
    for (const r of hc.results) {
      actBy[r.kind] = (actBy[r.kind] || 0) + (r.act || 0);
      if (!r.hood) { nullRows += r.n; continue; }
      const key = canonicalPlace(r.hood) || r.hood;
      if (!acc.known.has(r.kind)) acc.known.set(r.kind, new Set());
      acc.known.get(r.kind).add(key);
      if (!groups.has(key)) groups.set(key, { raws: new Set(), n: 0 });
      const g = groups.get(key); g.raws.add(r.hood); g.n += r.n;
    }
    hc = null;
    for (const [kind, a] of Object.entries(actBy)) acc.stride[kind] = Math.max(1, Math.floor(a / PER_KIND_CAP));

    const shey = await db.prepare(`SELECT COUNT(*) AS n FROM listings WHERE city = ? AND source = 'sheypoor'`).bind(city).first();
    if (shey && shey.n > 0) {
      const loose = (r) => {
        const a = Math.round(r.area_m2 || 0), p = Number(r.price_toman) || 0;
        if (!a || !p) return null;
        const d = Math.ceil(Math.log10(p)) - 3;
        return hash31(`${canonicalPlace(city)}|${r.kind}|${a}|${Math.round(p / 10 ** d)}`);
      };
      const want = new Set();
      const sh = await calm(() => db.prepare(`
        SELECT dedupe_key, area_m2, price_toman, COALESCE(kind, 'apartment') AS kind
        FROM listings WHERE city = ? AND source = 'sheypoor' AND price_toman > 0 ${cut}`).bind(city).all());
      for (const r of sh.results) {
        if (r.dedupe_key) want.add(hash31(r.dedupe_key));
        const k = loose(r); if (k != null) want.add(k);
      }
      acc.divarKeys = new Set();
      const take = (r) => {
        if (movesAway(r, city, built)) return;
        if (r.dedupe_key) { const k = hash31(r.dedupe_key); if (want.has(k)) acc.divarKeys.add(k); }
        const k = loose(r); if (k != null && want.has(k)) acc.divarKeys.add(k);
      };
      let lp = -1, lr = 0;
      for (;;) {
        const page = await calm(() => db.prepare(`
          SELECT rowid AS rid, price_m2, dedupe_key, area_m2, price_toman, lat, lng, COALESCE(kind, 'apartment') AS kind
          FROM listings WHERE city = ? AND source = 'divar' AND removed_at IS NULL AND price_toman > 0 ${cut}
            AND (price_m2, rowid) > (?, ?) ORDER BY price_m2, rowid LIMIT 5000`).bind(city, lp, lr).all());
        for (const r of page.results) take(r);
        await pause(100);
        if (page.results.length < 5000) break;
        const z = page.results[page.results.length - 1]; lp = z.price_m2; lr = z.rid;
      }
      const np = await calm(() => db.prepare(`
        SELECT dedupe_key, area_m2, price_toman, lat, lng, COALESCE(kind, 'apartment') AS kind
        FROM listings WHERE city = ? AND source = 'divar' AND removed_at IS NULL AND price_toman > 0 ${cut}
          AND price_m2 IS NULL`).bind(city).all());
      for (const r of np.results) take(r);
    }

    acc.priceHistory = new Map();
    try {
      let ph = await calm(() => db.prepare(`
        SELECT h.source_id, h.day, h.price_toman FROM price_history h
        JOIN listings l ON l.source = h.source AND l.source_id = h.source_id
        WHERE l.city = ? ORDER BY h.day`).bind(city).all());
      for (const r of ph.results) {
        const k = r.day.startsWith("0000") ? -1 : jKey(r.day);
        if (k == null) continue;
        if (!acc.priceHistory.has(r.source_id)) acc.priceHistory.set(r.source_id, []);
        acc.priceHistory.get(r.source_id).push({ k, price: Number(r.price_toman) });
      }
      ph = null;
    } catch (e) { /* no history table */ }
    acc.geo = new Map();
    try {
      const g = await db.prepare("SELECT city, hood, lat, lng FROM hood_geo WHERE lat IS NOT NULL AND city = ?").bind(city).all();
      for (const r of g.results) acc.geo.set(`${r.city}|${r.hood}`, [r.lat, r.lng]);
    } catch (e) { /* table may not exist yet */ }

    if (nullRows) { acc.nullHood = true; acc.hoods = []; await build(env, [], from, null, acc); acc.nullHood = false; }
    const keys = [...groups.keys()].sort();
    let batch = [], size = 0, batches = 0;
    const run = async () => {
      if (!batch.length) return;
      acc.hoods = batch;
      await build(env, [], from, null, acc);
      batch = []; size = 0; batches++;
    };
    for (const key of keys) {
      const g = groups.get(key);
      if (size && size + g.n > BATCH_ROWS) await run();
      for (const raw of g.raws) batch.push(raw);
      size += g.n;
    }
    await run();
    if (acc.extra.size) {
      const names = [];
      for (const [, list] of acc.extra) for (const r of list) names.push(r.hood);
      acc.hoods = [...new Set(names)];
      await build(env, [], from, null, acc);
      batches++;
    }
    log.push(`${city}: ${acc.read} listings read in ${batches} batches, ${acc.dupes} duplicate reposts, ${acc.onDivar} also on Divar`);
    acc.seen = null; acc.priceHistory = null; acc.divarKeys = null; acc.extra = null; acc.geo = null;
  } catch (e) {
    cityErr = String(e.message || e).slice(0, 200);
    log.push(`${city}: not built — ${cityErr}`);
  }

  let perKindHistory = false;
  try {
    const cols = await db.prepare("PRAGMA table_info(city_snapshots)").all();
    perKindHistory = cols.results.some((c) => c.name === "kind");
  } catch (e) { /* assume not */ }
  let carried = [];
  try {
    const prev = await env.SITE.get("build:index", { type: "json" });
    if (prev && Array.isArray(prev.cities)) carried = prev.cities;
  } catch (e) { /* start the index again */ }
  const index = { generated: today, is_sample: false, month_labels: monthLabels(36, jy, jm), cities: carried };
  const id = `c${everyCity.indexOf(city)}`;

  if (!cityErr && Object.keys(acc.k).length) {
    const order = Object.entries(acc.k).sort((a, b) => b[1].active - a[1].active);
    const cityFile = { name: city, rows: [], listings: [], ours: {}, hood_hist: {}, byKind: {},
                       monthly: {}, hood_monthly: acc.hood_monthly, collect_from: acc.collect_from };
    for (const [kind, a] of order) {
      cityFile.monthly[kind] = monthlyOut(a.g);
      const cityMed = a.vals.length ? Math.round(a.vals.median() / 1e5) / 10 : null;
      const kr = acc.rows.filter((r) => r.k === kind).sort((x, y) => y.median - x.median);
      for (const r of kr) cityFile.rows.push(r);
      cityFile.byKind[kind] = { n: a.n, median: cityMed, hoods: a.hoods, shown: Math.min(a.active, PER_KIND_CAP) };
      if (perKindHistory) {
        acc.snapshots.push(db.prepare("INSERT OR IGNORE INTO city_snapshots VALUES (?,?,?,?,?,?,?)")
          .bind(city, kind, today, jy, jm, cityMed, a.n));
      } else if (kind === "apartment") {
        acc.snapshots.push(db.prepare("INSERT OR IGNORE INTO city_snapshots VALUES (?,?,?,?,?,?)")
          .bind(city, today, jy, jm, cityMed, a.active));
      }
      const c = a.cand;
      for (const arr of Object.values(a.top)) for (const [, o] of arr) c.push(o);
      const uniq = new Map(c.map((o) => [`${o.s}|${o.t}`, o]));
      const all = [...uniq.values()].sort((x, y) => (y.m || 0) - (x.m || 0));
      if (all.length <= PER_KIND_CAP) { for (const o of all) cityFile.listings.push(o); }
      else {
        const keep = new Set();
        const priced = all.filter((o) => o.m > 0);
        for (let i = 0; i < 300 && i < priced.length; i++) { keep.add(priced[i]); keep.add(priced[priced.length - 1 - i]); }
        const top = (f, n) => all.filter((o) => f(o) != null).sort((x, y) => f(y) - f(x)).slice(0, n);
        for (const o of top((o) => (o._p > 0 ? o._p : null), 200)) keep.add(o);
        for (const o of top((o) => (o._p > 0 ? -o._p : null), 200)) keep.add(o);
        for (const o of top((o) => o._d, 800)) keep.add(o);
        const room = PER_KIND_CAP - keep.size;
        const step = all.length / room;
        for (let i = 0; i < room; i++) keep.add(all[Math.floor(i * step)]);
        for (const o of all) if (keep.has(o)) cityFile.listings.push(o);
      }
      a.cand = null; a.vals = null; a.g = null;
    }
    for (const o of cityFile.listings) { delete o._p; delete o._d; delete o._m; }
    await fillText(db, cityFile.listings);
    cityFile.listings.sort((a, b) => (b.m || 0) - (a.m || 0));
    const apt = cityFile.byKind.apartment || Object.values(cityFile.byKind)[0] || {};
    cityFile.our_year = { y: jy, v: apt.median };

    for (let i = 0; i < acc.snapshots.length; i += 100) await calm(() => db.batch(acc.snapshots.slice(i, i + 100)));
    log.push(`${acc.snapshots.length} snapshots recorded for ${today}`);

    const kindCol = perKindHistory ? "kind" : "'apartment' AS kind";
    const h = await db.prepare(`SELECT ${kindCol}, day, median_m2, n_listings FROM city_snapshots WHERE city = ? ORDER BY day`).bind(city).all();
    for (const r of h.results) (cityFile.ours[r.kind] ||= []).push({ d: r.day, v: Math.round(r.median_m2 * 10) / 10, n: r.n_listings });
    const hh = await db.prepare(`SELECT hood, ${kindCol}, day, median_m2, n_listings FROM hood_snapshots
      WHERE city = ? AND day >= date('now', ?) ORDER BY day`).bind(city, `-${HISTORY_DAYS} days`).all();
    for (const r of hh.results) ((cityFile.hood_hist[r.kind] ||= {})[r.hood] ||= []).push({ d: r.day, v: Math.round(r.median_m2 * 10) / 10, n: r.n_listings });

    try {
      const prev = await env.SITE.getWithMetadata(`hm:${city}`);
      const age = prev && prev.metadata && prev.metadata.t ? Date.now() - prev.metadata.t : Infinity;
      if (age > 6 * 3600e3 && Object.keys(acc._hm).length)
        await env.SITE.put(`hm:${city}`, JSON.stringify(acc._hm), { metadata: { t: Date.now() } });
    } catch (e) { /* medians for opportunities can wait */ }

    const ls = cityFile.listings;
    delete cityFile.listings;
    cityFile.lsplit = ls.length;
    await env.SITE.put(`data/${id}.l.json`, JSON.stringify(ls));
    await env.SITE.put(`data/${id}.json`, JSON.stringify(cityFile));
    const entry = { id, name: city, n: apt.n || 0, hoods: apt.hoods || 0, median: apt.median,
                    byKind: cityFile.byKind, newest: ls.reduce((m, l) => (l.d && l.d > m ? l.d : m), ""),
                    built: new Date().toISOString(), rows: acc.read };
    const at = index.cities.findIndex((c) => c.name === city);
    if (at >= 0) index.cities[at] = entry; else index.cities.push(entry);
  }

  try {
    const prevErr = (await env.SITE.get("build:errors", { type: "json" })) || {};
    if (cityErr) prevErr[city] = { at: new Date().toISOString(), error: cityErr };
    else delete prevErr[city];
    await env.SITE.put("build:errors", JSON.stringify(prevErr));
  } catch (e) { /* the log still has it */ }

  const more = nextFrom < everyCity.length;
  await env.SITE.put("data/stats.json", JSON.stringify(index));
  await env.SITE.put("build:index", JSON.stringify({ day: today, cities: index.cities, next: more ? nextFrom : null }),
    { expirationTtl: 86400 });
  log.push(more ? `slice ${from}-${nextFrom} done (${city} in batches), ${everyCity.length - nextFrom} left`
                : `stats.json written with ${index.cities.length} cities — pass complete`);

  if (acc.hoodFills.length) {
    const fb = acc.hoodFills.slice(0, 3000).map((m) => db.prepare(
      `UPDATE listings SET hood = ? WHERE source = ? AND source_id = ? AND (hood IS NULL OR hood = '')`)
      .bind(m.hood, m.source, m.source_id));
    for (let i = 0; i < fb.length; i += 50) await db.batch(fb.slice(i, i + 50));
  }
  if (acc.moves.length) {
    const mb = acc.moves.slice(0, 2000).map((m) => db.prepare(
      `UPDATE listings SET city = ?, hood = '' WHERE source = ? AND source_id = ?`).bind(m.city, m.source, m.source_id));
    for (let i = 0; i < mb.length; i += 50) await db.batch(mb.slice(i, i + 50));
  }
  return { log, cities: index.cities.length, slice: `${from}-${nextFrom}`, more, listings: acc.read, day: today };
}

async function fillText(db, listings) {
  const bySrc = new Map();
  for (const l of listings) {
    if (!bySrc.has(l.s)) bySrc.set(l.s, []);
    bySrc.get(l.s).push(l);
  }
  for (const [src, list] of bySrc) {
    for (let i = 0; i < list.length; i += 1000) {
      const part = list.slice(i, i + 1000);
      const at = new Map(part.map((l) => [String(l.t), l]));
      try {
        const { results } = await calm(() => db.prepare(`
          SELECT source_id, substr(title, 1, 70) AS title, url, substr(address, 1, 80) AS address, features
          FROM listings WHERE source = ? AND source_id IN (SELECT value FROM json_each(?))`)
          .bind(src, JSON.stringify([...at.keys()].flatMap((k) => (/^\d{1,15}$/.test(k) ? [k, Number(k)] : [k])))).all());
        await pause(200);
        for (const r of results) {
          const l = at.get(String(r.source_id));
          if (!l) continue;
          l.n = r.title || "";
          l.u = src === "sheypoor" ? sheypoorUrl(r.title, r.source_id)
            : src === "divar" ? `https://divar.ir/v/${r.source_id}` : (r.url || "");
          if (r.address) l.ad = r.address;
          if (r.features) l.f = String(r.features).split(",");
        }
      } catch (e) { /* titles are cosmetic; the figures stand without them */ }
    }
    for (const l of list) {
      if (l.n == null) l.n = "";
      if (l.u == null) l.u = src === "divar" ? `https://divar.ir/v/${l.t}` : "";
    }
  }
}

export async function build(env, log = [], from = 0, self = null, acc = null) {
  const SLICE = Number(env.SLICE) || SLICE_DEFAULT;
  /* Which cities this slice covers, decided before a single listing is read.
   *
   * Each slice used to read the whole listings table and then throw away the
   * cities it was not handling — a hundred and fifty thousand rows, seven
   * times over, for one build. Worse, a slice that failed was retried by the
   * cron every ten minutes, each attempt reading the whole table again: a
   * hundred and forty-four attempts a day, twenty-one million reads, against
   * an allowance of five million. That is what has been exhausting the reads
   * before breakfast.
   *
   * The city list comes from scrape_state instead, which has one row per city
   * — forty-eight rows rather than a hundred and fifty thousand — and the
   * listings query then asks only for those cities. */
  const cityRows = await env.DB.prepare(
    "SELECT city FROM scrape_state WHERE source='divar' GROUP BY city ORDER BY MIN(rowid)").all();
  const everyCity = cityRows.results.map((r) => r.city);
  let sliceCities = [];
  if (!acc) {
    let sizes = new Map();
    try {
      const prev = await env.SITE.get("build:index", { type: "json" });
      for (const c of (prev && prev.cities) || []) if (c.rows) sizes.set(c.name, c.rows);
    } catch (e) { /* sizes unknown: the fixed list decides */ }
    let sum = 0;
    for (let i = from; i < everyCity.length && sliceCities.length < SLICE; i++) {
      const c = everyCity[i], n = sizes.get(c) || 0;
      if (SOLO_CITIES.has(c) || n > BIG_ROWS) { if (!sliceCities.length) sliceCities.push(c); break; }
      if (sliceCities.length && sum + n > SLICE_ROWS) break;
      sliceCities.push(c); sum += n;
    }
  }
  if (acc) sliceCities = [acc.city];
  const nextFrom = from + sliceCities.length;
  if (!acc && sliceCities.length === 1) {
    let n = 0;
    try {
      const prev = await env.SITE.get("build:index", { type: "json" });
      const e = ((prev && prev.cities) || []).find((c) => c.name === sliceCities[0]);
      n = (e && e.rows) || 0;
    } catch (e) { /* unknown */ }
    if (SOLO_CITIES.has(sliceCities[0]) || n > BIG_ROWS)
      return buildBatched(env, log, from, sliceCities[0], everyCity, nextFrom);
  }
  if (!sliceCities.length) {
    return { log: ["nothing to build: no cities in this slice"], cities: 0, more: false };
  }
  const db = env.DB;
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date();
  const [jy, jm] = gregorianToJalali(
    now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate());

  // Only rows that can produce a price per square metre. The scraper already
  // rejects instalment and cooperative ads by title; this catches the ones
  // whose titles gave nothing away, by comparing against their own city.
  // One pass. The previous version read every listing twice — once to work
  // out each city's median and again for the aggregation — which is 172,000
  // row reads for no reason. The medians come from the same rows.
  let hasLastSeen = false, hasPriceChanged = false, hasFirstPosted = false, hasPriceHistory = false;
  let hasRemoved = false;
  try {
    const cols = await db.prepare("PRAGMA table_info(listings)").all();
    hasRemoved = cols.results.some((c) => c.name === "removed_at");
    hasLastSeen = cols.results.some((c) => c.name === "last_seen");
    hasPriceChanged = cols.results.some((c) => c.name === "price_changed_at");
    hasFirstPosted = cols.results.some((c) => c.name === "first_posted_at");
    if (!cols.results.some((c) => c.name === "outlier")) {
      await db.prepare("ALTER TABLE listings ADD COLUMN outlier INTEGER").run();
    }
    const t = await db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='price_history'").all();
    hasPriceHistory = t.results.length > 0;
  } catch (e) { /* treat every listing as active */ }
  const activeFrom = new Date(Date.now() - ACTIVE_DAYS * 864e5).toISOString().slice(0, 10);

  const baseSql = `
    SELECT rowid AS rid, source, source_id, city, hood, price_toman, area_m2,
           price_m2, rooms, age_years, lat, lng,
           CASE WHEN hood IS NULL OR hood = '' THEN substr(address, 1, 80) END AS address, posted_at,
           dedupe_key, COALESCE(kind,'apartment') AS kind,
           ${hasLastSeen ? "COALESCE(last_seen, scraped_at)" : "scraped_at"} AS seen,
           ${hasPriceChanged
             ? "CASE WHEN price_changed_at > COALESCE(posted_at, '') THEN price_changed_at ELSE posted_at END"
             : "posted_at"} AS eff,
           ${hasFirstPosted ? "first_posted_at" : "posted_at"} AS first_posted,
           ${hasRemoved ? "removed_at" : "NULL"} AS removed
    FROM listings
    WHERE price_toman IS NOT NULL AND price_toman > 0
      AND city = ?
      ${acc ? (acc.nullHood ? "AND (hood IS NULL OR hood = '')" : "AND hood IN (SELECT value FROM json_each(?))") : ""}
      ${hasLastSeen ? "AND COALESCE(last_seen, substr(scraped_at, 1, 10)) >= '2026-07-01'" : ""}`;
  const hb = acc && !acc.nullHood ? [JSON.stringify(acc.hoods)] : [];
  const pool = new Map();
  const I = (v) => {
    if (typeof v !== "string") return v;
    const x = pool.get(v);
    if (x !== undefined) return x;
    pool.set(v, v);
    return v;
  };
  const lean = (r) => ({
    source: I(r.source), source_id: r.source_id, city: I(r.city), hood: I(r.hood),
    price_toman: r.price_toman, area_m2: r.area_m2, price_m2: r.price_m2,
    rooms: r.rooms, age_years: r.age_years, lat: r.lat, lng: r.lng, address: r.address,
    posted_at: I(r.posted_at), dedupe_key: r.dedupe_key, kind: I(r.kind), seen: I(r.seen),
    eff: I(r.eff), first_posted: I(r.first_posted), removed: I(r.removed),
  });
  const all = { results: [] };
  const PAGE = acc ? 12500 : 5000;
  const cityErr = {};
  const rowsRead = {};
  for (const c of sliceCities) {
   const got = [];
   try {
    let last = 0;
    for (;;) {
      const page = await calm(() => db.prepare(baseSql + " AND price_m2 IS NULL AND rowid > ? ORDER BY rowid LIMIT " + PAGE)
        .bind(c, ...hb, last).all());
      for (const r of page.results) got.push(lean(r));
      await pause(150);
      if (page.results.length < PAGE) break;
      last = page.results[page.results.length - 1].rid;
    }
    let lp = -1, lr = 0;
    for (;;) {
      const page = await calm(() => db.prepare(baseSql + " AND (price_m2, rowid) > (?, ?) ORDER BY price_m2, rowid LIMIT " + PAGE)
        .bind(c, ...hb, lp, lr).all());
      for (const r of page.results) got.push(lean(r));
      await pause(150);
      if (page.results.length < PAGE) break;
      const z = page.results[page.results.length - 1];
      lp = z.price_m2; lr = z.rid;
    }
    for (const r of got) all.results.push(r);
    rowsRead[c] = got.length;
   } catch (e) {
    cityErr[c] = String(e.message || e).slice(0, 200);
    log.push(`${c}: not read — ${cityErr[c]}`);
   }
  }
  pool.clear();

  const KEEP_SOURCES = new Set(["divar", "sheypoor"]);
  const dropped = all.results.length;
  all.results = all.results.filter((r) => KEEP_SOURCES.has(r.source || "divar"));
  log.push(`${all.results.length} listings read (${dropped - all.results.length} from unmaintained sources left out)`);

  const priceHistory = acc && acc.priceHistory ? acc.priceHistory : new Map();
  if (hasPriceHistory && !(acc && acc.priceHistory)) {
    try {
      const ph = { results: [] };
      for (const c of sliceCities) {
        const part = await calm(() => db.prepare(`
          SELECT h.source_id, h.day, h.price_toman FROM price_history h
          JOIN listings l ON l.source = h.source AND l.source_id = h.source_id
          WHERE l.city = ?
          ORDER BY h.day`).bind(c).all());
        for (const r of part.results) ph.results.push(r);
        await pause(200);
      }
      for (const r of ph.results) {
        const k = r.day.startsWith("0000") ? -1 : jKey(r.day);
        if (k == null) continue;
        if (!priceHistory.has(r.source_id)) priceHistory.set(r.source_id, []);
        priceHistory.get(r.source_id).push({ k, price: Number(r.price_toman) });
      }
      log.push(`${ph.results.length} price changes read`);
    } catch (e) { log.push(`price history not read: ${e.message}`); }
  }

  /* A listing's city comes from text — Divar's label, or a town named in the
   * title — and text is wrong often enough: a بنگاه's address, a road called
   * جاده تهران, a village called تهراندشت. Its coordinates come from Divar's
   * own map for that one listing, and are far more reliable. So when they
   * disagree, the coordinates decide.
   *
   * A listing more than NEAR_KM from its own city's centre, and within
   * NEAR_KM of another city's, is in that other city: it is moved, and the
   * move is written back so the other city's own build picks it up. One more
   * than FAR_KM from its city and near no other is somewhere the scraper
   * does not cover, and is left out.
   *
   * The two thresholds keep adjacent towns from trading listings: کرج and
   * فردیس are ten kilometres apart, so a Fardis flat filed under Karaj is
   * still inside NEAR_KM of Karaj and stays where it is. */
  const NEAR_KM = 20, FAR_KM = 30;
  const kmTo = (r, city) => {
    const p = CITY_POS[city]; if (!p) return null;
    const R = 6371, rad = Math.PI / 180;
    const dLat = (p[0] - r.lat) * rad, dLng = (p[1] - r.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 +
      Math.cos(r.lat * rad) * Math.cos(p[0] * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const moves = [];
  let misplaced = 0;
  // only a city this build processes can receive a listing — one filed
  // anywhere else would sit in the database and never reach the site
  for (const r of all.results) {
    if (!(r.area_m2 > 0) || (r.kind !== "apartment" && r.area_m2 < 30)) r.price_m2 = null;
  }
  const built = new Set(everyCity);
  all.results = all.results.filter(r => {
    if (!r.lat || !r.lng || !CITY_POS[r.city]) return true;   // cannot check
    const own = kmTo(r, r.city);
    if (own <= NEAR_KM) return true;
    let best = null, bestKm = Infinity;
    for (const c in CITY_POS) {
      if (c === r.city || !built.has(c)) continue;
      const d = kmTo(r, c);
      if (d < bestKm) { bestKm = d; best = c; }
    }
    if (best && bestKm <= NEAR_KM) {
      moves.push({ source: r.source, source_id: r.source_id, city: best });
      misplaced++;
      return false;                 // it belongs to another city's build
    }
    if (own > FAR_KM) misplaced++;
    return true;
  });

  const seen = new Set();
  const cities = new Map();
  let dupes = 0, onDivar = 0;
  const looseKey = (r) => {
    const a = Math.round(r.area_m2 || 0), p = Number(r.price_toman) || 0;
    if (!a || !p) return null;
    const d = Math.ceil(Math.log10(p)) - 3;
    return `${canonicalPlace(r.city)}|${r.kind}|${a}|${Math.round(p / 10 ** d)}`;
  };
  const divarKeys = new Set();
  for (const r of acc ? [] : all.results) {
    if (r.source !== "divar" || r.removed) continue;
    if (r.dedupe_key) divarKeys.add(r.dedupe_key);
    const k = looseKey(r);
    if (k) divarKeys.add(k);
  }
  all.results.sort((a, b) => (a.source === "divar" ? 0 : 1) - (b.source === "divar" ? 0 : 1));

  if (acc && acc.extra) {
    for (const h of new Set((acc.hoods || []).map((x) => canonicalPlace(x)))) {
      const add = acc.extra.get(h);
      if (add) { for (const r of add) all.results.push(r); acc.extra.delete(h); }
    }
  }
  for (const r of all.results) {
    if (r._pre) {
      const gk = `${r.city}|${r.kind}`;
      if (!cities.has(gk)) cities.set(gk, []);
      cities.get(gk).push(r);
      continue;
    }
    if (acc) {
      if (r.source !== "divar" && acc.divarKeys &&
          ((r.dedupe_key && acc.divarKeys.has(hash31(r.dedupe_key))) ||
           (looseKey(r) && acc.divarKeys.has(hash31(looseKey(r)))))) { onDivar++; continue; }
      if (r.dedupe_key) {
        const hk = hash31(r.dedupe_key);
        if (acc.seen.has(hk)) { dupes++; r.dup = true; }
        else acc.seen.add(hk);
      }
    } else {
    if (r.source !== "divar" &&
        ((r.dedupe_key && divarKeys.has(r.dedupe_key)) || divarKeys.has(looseKey(r)))) { onDivar++; continue; }
    if (r.dedupe_key) {
      if (seen.has(r.dedupe_key)) { dupes++; r.dup = true; }
      else seen.add(r.dedupe_key);
    }
    }
    const gk = `${r.city}|${r.kind}`;
    if (!cities.has(gk)) cities.set(gk, []);
    cities.get(gk).push(r);
  }

  const hoodFills = [];
  for (const [gk, list] of cities) {
    const city = gk.split("|")[0];
    const known = acc && acc.known ? (acc.known.get(gk.split("|")[1]) || new Set())
      : new Set(list.filter((r) => r.hood).map((r) => canonicalPlace(r.hood)));
    const counts = new Map();
    const cand = new Map();
    for (const r of list) {
      if (r.hood) continue;
      const h = hoodFromAddress(r.address, city);
      if (!h) continue;
      cand.set(r, h);
      const k = canonicalPlace(h);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    for (const [r, h] of cand) {
      const k = canonicalPlace(h);
      if (known.has(k) || counts.get(k) >= ADDR_HOOD_MIN) {
        r.hood = h;
        hoodFills.push({ source: r.source, source_id: r.source_id, hood: h });
      }
    }
  }
  if (acc && acc.nullHood) {
    for (const [gk, list] of cities) {
      const stay = [];
      for (const r of list) {
        if (!r.hood) { stay.push(r); continue; }
        r._pre = true;
        const k = canonicalPlace(r.hood);
        if (!acc.extra.has(k)) acc.extra.set(k, []);
        acc.extra.get(k).push(r);
      }
      cities.set(gk, stay);
    }
  }
  const sane = (r, kind) => {
    const b = BOUNDS[kind] || BOUNDS.apartment;
    return !(r.price_m2 > 0) || (r.price_m2 >= b.m2[0] && r.price_m2 <= b.m2[1]);
  };
  const outliers = new Map();
  let outlierN = 0;
  for (const [gk, list] of cities) {
    const [city, kind] = gk.split("|");
    const keep = [];
    for (const r of list) {
      if (sane(r, kind)) { keep.push(r); continue; }
      if (!outliers.has(city)) outliers.set(city, []);
      outliers.get(city).push(r);
      outlierN++;
    }
    cities.set(gk, keep);
  }
  log.push(`${outlierN} ads left out: impossible price per metre for the kind`);
  log.push(`${onDivar} ads from other sites left out because the same ad is on Divar`);
  log.push(`${dupes} duplicate reposts (shown, not counted twice in statistics), ` +
           `${misplaced} whose map position is in another town ` +
           `(${moves.length} moved to it)`);

  // looked-up neighbourhood positions, so a neighbourhood without a single
  // enriched listing can still appear on the map
  const geo = acc && acc.geo ? acc.geo : new Map();
  if (!(acc && acc.geo)) try {
    const g = await db.prepare(
      "SELECT city, hood, lat, lng FROM hood_geo WHERE lat IS NOT NULL").all();
    for (const r of g.results) geo.set(`${r.city}|${r.hood}`, [r.lat, r.lng]);
  } catch (e) { /* table may not exist yet */ }

  const labels = monthLabels(36, jy, jm);
  // the index is accumulated across slices and written by the last one
  /* Start every slice from the last published index, not from nothing.
   *
   * This loaded the previous cities only when continuing a pass (from > 0),
   * so the first slice of each new pass wrote stats.json with eight cities
   * in it. The national total halved and climbed back every forty minutes —
   * 192,262 apartments, then 140,887, with Tehran unchanged in both.
   *
   * A city now keeps its last figures until its own slice rebuilds them, so
   * the file is always complete: some entries are up to a pass old, none are
   * missing. Yesterday's index is accepted for the same reason — the first
   * pass after midnight should not publish a near-empty country. */
  let carried = [];
  try {
    const prev = await env.SITE.get("build:index", { type: "json" });
    if (prev && Array.isArray(prev.cities)) carried = prev.cities;
  } catch (e) { /* start the index again */ }
  const index = { generated: today, is_sample: false,
                  month_labels: labels, cities: carried };
  /* Does the snapshot table know about property kinds yet?
   *
   * Collecting villas and land needs nothing but the listings table, which
   * already has the column. Only the daily history needs `kind` in the
   * snapshot key. So the worker asks, rather than requiring the tables to be
   * migrated first: with the key in place it records history for all three
   * markets; without it, it records apartments as before and simply does not
   * write history for the other two — which is better than overwriting the
   * apartment series with villa numbers under the same key.
   *
   * Villas and land therefore appear on the site immediately. Their price
   * history begins whenever the two small SQL files are run, and nothing is
   * lost by running them later. */
  let perKindHistory = false;
  try {
    const cols = await db.prepare("PRAGMA table_info(city_snapshots)").all();
    perKindHistory = cols.results.some((c) => c.name === "kind");
  } catch (e) { /* assume not */ }

  const snapshots = [];
  const files = [];
  let backfilled = 0;

  // One file per city, holding all three kinds. Splitting the file per kind
  // would mean a fresh download every time the reader switches tab; keeping
  // them together costs a little size and makes switching instant.
  const ordered = [...cities.entries()]
    .filter(([, rows]) => rows.length >= MIN_CITY_LISTINGS)
    .sort((a, b) => b[1].length - a[1].length);

  const byCity = new Map();   // city -> { kind -> rows }
  for (const [gk, rows] of ordered) {
    const [city, kind] = gk.split("|");
    if (!byCity.has(city)) byCity.set(city, new Map());
    byCity.get(city).set(kind, rows);
  }

  const slice = [...byCity.entries()];
  const more = nextFrom < everyCity.length;

  for (const [city, kinds] of slice) {
   try {
    const cityFile = { name: city, rows: [], listings: [],
                       ours: {}, hood_hist: {}, byKind: {},
                       monthly: {}, hood_monthly: {}, _hm: {} };
    try {
      let start = Number(await env.SITE.get(`start:${city}`)) || 0;
      if (!start) {
        const f = await db.prepare("SELECT MIN(day) AS d FROM city_snapshots WHERE city = ?").bind(city).first();
        start = f && f.d && f.d < "2026-10-15" ? 1405 * 12 + 5 : jy * 12 + jm - 1;
        await env.SITE.put(`start:${city}`, String(start));
      }
      cityFile.collect_from = start;
    } catch (e) { /* the site falls back to the default start */ }

   for (const [kind, allRows] of kinds) {
    const ak = acc ? (acc.k[kind] ||= { g: new Map(), vals: new FloatList(), n: 0, hoods: 0, active: 0,
                                          cand: [], top: { mHi: [], mLo: [], pHi: [], pLo: [], d: [] } }) : null;
    if (ak) monthlyAdd(allRows, jy, jm, activeFrom, priceHistory, ak.g);
    else cityFile.monthly[kind] = monthlyOf(allRows, jy, jm, activeFrom, priceHistory);
    {
      const hg = new Map(), hn = new Map();
      for (const r of allRows) {
        const raw = r.hood || "نامشخص";
        const key = canonicalPlace(raw) || "نامشخص";
        if (!hg.has(key)) { hg.set(key, []); hn.set(key, raw); }
        hg.get(key).push(r);
      }
      const hm = {};
      for (const [key, members] of hg) {
        const m = monthlyOf(members, jy, jm, activeFrom, priceHistory);
        if (m.some((x) => x[1] >= 3)) hm[hn.get(key)] = m;
      }
      cityFile.hood_monthly[kind] = hm;
    }
    const activeRows = allRows.filter((r) => !r.removed &&
      (!hasLastSeen || String(r.seen || "").slice(0, 10) >= activeFrom));
    const rows = acc || activeRows.length >= 5 ? activeRows : allRows.filter((r) => !r.removed);
    // per neighbourhood
    // group by the folded name, display the first spelling seen
    const groups = new Map();
    const display = new Map();
    for (const r of rows) {
      const raw = r.hood || "نامشخص";
      const key = canonicalPlace(raw) || "نامشخص";
      if (!groups.has(key)) { groups.set(key, []); display.set(key, raw); }
      groups.get(key).push(r);
    }

    const hoodRows = [];
    for (const [key, members] of groups) {
      const hood = display.get(key);
      const priced = members.filter((m) => !m.dup && m.price_m2 > 0);
      const kept = priced.map((m) => m.price_m2);
      if (!kept.length) continue;
      const inliers = priced;
      const med = Math.round(median(kept) / 1e5) / 10;   // million toman, 1dp

      const pts = inliers.filter((m) => m.lat && m.lng);
      const row = {
        // the kind belongs on the row: every kind's neighbourhoods are
        // pushed into one cityFile.rows, and without it the site cannot tell
        // an apartment neighbourhood from a villa one
        k: kind,
        hood, m: 35, median: med, n: members.filter((x) => !x.dup).length,
        area: Math.round(median(inliers.map((m) => m.area_m2).filter(Boolean)) || 0),
        rooms: Math.round(median(inliers.map((m) => m.rooms).filter((v) => v != null)) || 2),
        age: Math.round(median(inliers.map((m) => m.age_years).filter((v) => v != null)) || 10),
      };
      if (pts.length) {
        row.lat = +(pts.reduce((s, p) => s + p.lat, 0) / pts.length).toFixed(5);
        row.lng = +(pts.reduce((s, p) => s + p.lng, 0) / pts.length).toFixed(5);
      } else {
        // the geocoder stored raw names, so try each spelling in this group
        for (const m of members) {
          if (m.hood && geo.has(`${city}|${m.hood}`)) {
            [row.lat, row.lng] = geo.get(`${city}|${m.hood}`);
            row.geo = "lookup";
            break;
          }
        }
      }
      hoodRows.push(row);
      if (kept.length >= 20) {
        const hk = (cityFile._hm[kind] ||= {});
        for (const m of members) if (m.hood && !(m.hood in hk)) hk[m.hood] = med;
      }

      row.k = kind;
      if (perKindHistory) {
        snapshots.push(db.prepare(
          "INSERT OR IGNORE INTO hood_snapshots VALUES (?,?,?,?,?,?)")
          .bind(city, hood, kind, today, med, kept.length));
      } else if (kind === "apartment") {
        snapshots.push(db.prepare(
          "INSERT OR IGNORE INTO hood_snapshots VALUES (?,?,?,?,?)")
          .bind(city, hood, today, med, kept.length));
      }
    }
    hoodRows.sort((a, b) => b.median - a.median);

    // the listings the site shows, sorted dearest first
    const hoodDisplay = new Map();
    for (const [key, name] of display) hoodDisplay.set(key, name);

    const toListing = (r) => {
      const o = {
        h: hoodDisplay.get(canonicalPlace(r.hood || "نامشخص")) ||
           r.hood || "نامشخص",
        t: r.source_id,
        a: Math.round(r.area_m2 || 0),
        p: Math.round((r.price_toman || 0) / 1e6),
        m: r.price_m2 > 0 ? Math.round(r.price_m2 / 1e5) / 10 : null,
        s: r.source, k: kind,
      };
      if (r.rooms != null) o.r = r.rooms;
      if (r.age_years != null) o.g = r.age_years;
      if (r.lat) { o.y = +r.lat.toFixed(5); o.x = +r.lng.toFixed(5); }
      if (r.eff || r.posted_at) o.d = String(r.eff || r.posted_at).slice(0, 10);
      if (r.first_posted && o.d && String(r.first_posted).slice(0, 10) < o.d)
        o.d0 = String(r.first_posted).slice(0, 10);
      return o;
    };
    const rowDay = (r) => (r.eff || r.posted_at) ? Date.parse(String(r.eff || r.posted_at).slice(0, 10)) : null;
    const byM = [...rows].sort((a, b) => (b.price_m2 > 0 ? b.price_m2 : 0) - (a.price_m2 > 0 ? a.price_m2 : 0));
    const statVals = rows.filter((r) => !r.dup && r.price_m2 > 0).map((r) => r.price_m2);
    if (ak) { for (const v of statVals) ak.vals.push(v); }
    const cityMed = ak ? null : statVals.length ? Math.round(median(statVals) / 1e5) / 10 : null;

    /* The history, recomputed from today's listings.
     *
     * A day's median used to be whatever had been scraped by then, so the
     * line moved when coverage moved: Tehran fell to 218.8 and rose to 247.5
     * while its listing count went from 16,350 to 102,578 in five days.
     * Neither was the market.
     *
     * Every listing carries its posting date, and a Divar advert runs about
     * 28 days, so which listings were on the market on any past day can be
     * worked out from the ones held now — and every day measured the same
     * way, on the same data. Rewritten daily, because today's listings are a
     * better record of last week than last week's scrape was.
     *
     * It reaches back only as far as the listings do: an advert that expired
     * before the scraper first ran is not here, so the earliest days rest on
     * fewer listings and drift. BACKFILL_DAYS keeps it to a window the data
     * genuinely covers. */
    /* At most a couple of rebuilds per run. Each is cheap now, but eight
       cities times three kinds in one invocation is not, and a run that
       overruns writes nothing at all. The rest are picked up by later runs,
       since each is remembered for the day once done. */
    const backfillKey = `backfill:${city}|${kind}:${today}`;
    let doneToday = true;
    if (BACKFILL_DAYS > 0 && backfilled < BACKFILL_PER_RUN) {
      try { doneToday = !!(await env.SITE.get(backfillKey)); } catch (e) { doneToday = false; }
    }
    if (!doneToday) {
      backfilled++;
      /* Dates are turned into numbers once, not re-parsed for every day.
         Parsing inside the loop meant three million Date.parse calls for
         Tehran alone, and over seven million across the big cities in one
         slice — past the thirty seconds a run gets, so the run died and
         nothing was written at all. */
      const dayMs = 864e5, now = Date.parse(today);
      const dated = [];
      for (const r of rows) {
        if (!r.posted_at || !(r.price_m2 > 0)) continue;
        const t = Date.parse(r.posted_at);
        const s = hasLastSeen && r.seen ? Date.parse(String(r.seen).slice(0, 10)) : Infinity;
        if (isFinite(t)) dated.push({ t, s: isFinite(s) ? s : Infinity, p: r.price_m2 });
      }

      for (let back = BACKFILL_DAYS; back >= 1; back--) {
        const dayT = now - back * dayMs;
        const d = new Date(dayT).toISOString().slice(0, 10);
        const live = [];
        /* On the market on that day means posted by then. A Divar advert
           stays up until its seller takes it down, so there is no lifetime
           after which to drop it — cutting at 28 days was throwing away most
           of what was genuinely for sale. */
        for (const r of dated) {
          if (r.t > dayT || r.s < dayT) continue;
          live.push(r.p);
        }
        if (live.length < 30) continue;                        // too few to trust
        const m = Math.round(median(live) / 1e5) / 10;
        const dt = new Date(d);
        const [jy2, jm2] = gregorianToJalali(
          dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
        if (perKindHistory) {
          snapshots.push(db.prepare(
            "INSERT OR REPLACE INTO city_snapshots VALUES (?,?,?,?,?,?,?)")
            .bind(city, kind, d, jy2, jm2, m, live.length));
        } else if (kind === "apartment") {
          snapshots.push(db.prepare(
            "INSERT OR REPLACE INTO city_snapshots VALUES (?,?,?,?,?,?)")
            .bind(city, d, jy2, jm2, m, live.length));
        }
      }
      try { await env.SITE.put(backfillKey, "1", { expirationTtl: 172800 }); }
      catch (e) { /* it will simply run again */ }
    }
    if (ak) { /* the city figure is written once every batch is in */ }
    else if (perKindHistory) {
      snapshots.push(db.prepare(
        "INSERT OR IGNORE INTO city_snapshots VALUES (?,?,?,?,?,?,?)")
        .bind(city, kind, today, jy, jm, cityMed, rows.filter((r) => !r.dup).length));
    } else if (kind === "apartment") {
      snapshots.push(db.prepare(
        "INSERT OR IGNORE INTO city_snapshots VALUES (?,?,?,?,?,?)")
        .bind(city, today, jy, jm, cityMed, rows.length));
    }

    cityFile.rows.push(...hoodRows);
    /* Only the newest listings go in the file.
     *
     * A stored value cannot exceed 25 MB. Tehran crossed 87,595 listings on
     * 21 September — about 29 MB of JSON — and every write since was
     * refused, so the site kept serving the last file that fitted while the
     * database went on growing. It is also what made the site slow to open
     * on a phone: the whole file is downloaded before anything appears.
     *
     * The medians, neighbourhood figures and counts above are computed from
     * every listing first, so nothing in the statistics is sampled. What the
     * cap limits is the ads table and the map, which show a few dozen at a
     * time. */
    /* An even sample, not the first N.
     *
     * The file cannot hold every listing — Tehran's would pass the 25 MB
     * limit on a stored value — but what it holds has to look like the whole
     * city, because the distribution chart is drawn from it. Taking a slice
     * of whatever order the query returned gave a median of 600 against the
     * city's true 240: the chart and the headline were reading different
     * listings.
     *
     * Every k-th row keeps the shape of the distribution whatever the order,
     * and spreads the sample across prices, neighbourhoods and dates alike. */
    if (ak) {
      const lst = (r) => { const o = toListing(r); o._p = r.price_toman || 0; o._d = rowDay(r); o._m = r.price_m2 || 0; return o; };
      const best = (arr, rows, f, n) => {
        for (const r of rows) { const v = f(r); if (v != null && !Number.isNaN(v)) arr.push([v, r]); }
        arr.sort((x, y) => y[0] - x[0]);
        arr.length = Math.min(arr.length, n);
        for (let i = 0; i < arr.length; i++) if (!arr[i][1].h) arr[i][1] = lst(arr[i][1]);
      };
      const T = ak.top;
      best(T.mHi, byM, (r) => (r.price_m2 > 0 ? r.price_m2 : null), 300);
      best(T.mLo, byM, (r) => (r.price_m2 > 0 ? -r.price_m2 : null), 300);
      best(T.pHi, byM, (r) => (r.price_toman > 0 ? r.price_toman : null), 200);
      best(T.pLo, byM, (r) => (r.price_toman > 0 ? -r.price_toman : null), 200);
      best(T.d, byM, rowDay, 800);
      const step = Math.max(1, acc.stride[kind] || 1);
      for (let i = 0; i < byM.length; i += step) ak.cand.push(lst(byM[i]));
    } else if (byM.length <= PER_KIND_CAP) {
      for (const r of byM) cityFile.listings.push(toListing(r));
    } else {
      const keep = new Set();
      const priced = byM.filter((r) => r.price_m2 > 0);
      for (let i = 0; i < 300 && i < priced.length; i++) {
        keep.add(priced[i]); keep.add(priced[priced.length - 1 - i]);
      }
      const topN = (score, n) => {
        const best = [];
        for (const l of byM) {
          const v = score(l);
          if (v == null || Number.isNaN(v)) continue;
          if (best.length < n) { best.push([v, l]); if (best.length === n) best.sort((x, y) => x[0] - y[0]); continue; }
          if (v <= best[0][0]) continue;
          let i = 1;
          while (i < n && best[i][0] < v) i++;
          best.splice(i, 0, [v, l]); best.shift();
        }
        for (const [, l] of best) keep.add(l);
      };
      topN((r) => (r.price_toman > 0 ? r.price_toman : null), 200);
      topN((r) => (r.price_toman > 0 ? -r.price_toman : null), 200);
      topN(rowDay, 800);
      const room = PER_KIND_CAP - keep.size;
      const step = byM.length / room;
      for (let i = 0; i < room; i++) {
        const r = byM[Math.floor(i * step)];
        if (!keep.has(r)) keep.add(r);
      }
      for (const r of byM) if (keep.has(r)) cityFile.listings.push(toListing(r));
    }
    if (ak) { ak.n += rows.filter((r) => !r.dup).length; ak.hoods += hoodRows.length; ak.active += rows.length; }
    else cityFile.byKind[kind] = { n: rows.filter((r) => !r.dup).length, median: cityMed,
                              hoods: hoodRows.length,
                              shown: Math.min(rows.length, PER_KIND_CAP) };
   }   // end of kinds
    if (acc) {
      for (const r of cityFile.rows) acc.rows.push(r);
      for (const [kind, hm] of Object.entries(cityFile.hood_monthly)) Object.assign((acc.hood_monthly[kind] ||= {}), hm);
      for (const [kind, hm] of Object.entries(cityFile._hm)) for (const [h, v] of Object.entries(hm)) if (!((acc._hm[kind] ||= {})[h] !== undefined)) acc._hm[kind][h] = v;
      acc.collect_from = cityFile.collect_from;
      continue;
    }

    await fillText(db, cityFile.listings);
    cityFile.listings.sort((a, b) => (b.m || 0) - (a.m || 0));
    const apt = cityFile.byKind.apartment || Object.values(cityFile.byKind)[0] || {};

    /* The id is the city's fixed place in the full city list, not how many
     * entries happen to have been written so far.
     *
     * With `c${index.cities.length}` an id depended on the order and number
     * of previous slices. Run a slice twice — a manual /run overlapping the
     * cron does it — and the same city is appended a second time under a new
     * id, while its own data file keeps the old one. The index and the file
     * it points at then disagree, which is what left Tehran's villa count
     * reading 245 in stats.json and something quite different in c0.json.
     * A fixed id plus replace-by-name makes a repeat pass idempotent. */
    const id = `c${everyCity.indexOf(city)}`;
    cityFile.our_year = { y: jy, v: apt.median };
    files.push([id, cityFile]);
    // n and median stay the apartment figures, which is what the site opens
    // on; byKind carries the other two for the market cards
    const entry = { id, name: city, n: apt.n || 0,
                    hoods: apt.hoods || 0, median: apt.median,
                    byKind: cityFile.byKind,
                    newest: cityFile.listings.reduce((m, l) => (l.d && l.d > m ? l.d : m), ""),
                    built: new Date().toISOString(), rows: rowsRead[city] || 0 };
    const at = index.cities.findIndex((c) => c.name === city);
    if (at >= 0) index.cities[at] = entry; else index.cities.push(entry);
   } catch (e) {
    cityErr[city] = String(e.message || e).slice(0, 200);
    log.push(`${city}: not built — ${cityErr[city]}`);
   }
  }
  if (acc) {
    if (cityErr[acc.city]) throw new Error(cityErr[acc.city]);
    for (const st of snapshots) acc.snapshots.push(st);
    for (const m of hoodFills) acc.hoodFills.push(m);
    for (const m of moves) acc.moves.push(m);
    acc.read += all.results.length;
    acc.dupes += dupes; acc.onDivar += onDivar;
    return { log };
  }
  try {
    const prevErr = (await env.SITE.get("build:errors", { type: "json" })) || {};
    for (const c of sliceCities) {
      if (cityErr[c]) prevErr[c] = { at: new Date().toISOString(), error: cityErr[c] };
      else if (byCity.has(c)) delete prevErr[c];
    }
    await env.SITE.put("build:errors", JSON.stringify(prevErr));
  } catch (e) { /* the log still has it */ }

  index.cities = index.cities.filter((c) => !sliceCities.includes(c.name) || byCity.has(c.name) || cityErr[c.name]);

  // record the day's measurements before writing any files — the history is
  // the part that cannot be recreated
  for (let i = 0; i < snapshots.length; i += 100) {
    await calm(() => db.batch(snapshots.slice(i, i + 100)));
  }
  log.push(`${snapshots.length} snapshots recorded for ${today}`);

  // attach each city's own recorded history
  // Each kind keeps its own history. They are never concatenated: a villa
  // series and a flat series measure different markets, and joining them
  // would produce a step change on the day the second one started.
  for (const [id, payload] of files) {
    const kindCol = perKindHistory ? "kind" : "'apartment' AS kind";
    const h = await db.prepare(`
      SELECT ${kindCol}, day, median_m2, n_listings FROM city_snapshots
      WHERE city = ? ORDER BY day`).bind(payload.name).all();
    payload.ours = {};
    for (const r of h.results) {
      (payload.ours[r.kind] ||= []).push({
        d: r.day, v: Math.round(r.median_m2 * 10) / 10, n: r.n_listings });
    }

    const hh = await db.prepare(`
      SELECT hood, ${kindCol}, day, median_m2, n_listings FROM hood_snapshots
      WHERE city = ? AND day >= date('now', ?) ORDER BY day`)
      .bind(payload.name, `-${HISTORY_DAYS} days`).all();
    payload.hood_hist = {};
    for (const r of hh.results) {
      ((payload.hood_hist[r.kind] ||= {})[r.hood] ||= []).push({
        d: r.day, v: Math.round(r.median_m2 * 10) / 10, n: r.n_listings });
    }

    const hm = payload._hm; delete payload._hm;
    try {
      const prev = await env.SITE.getWithMetadata(`hm:${payload.name}`);
      const age = prev && prev.metadata && prev.metadata.t ? Date.now() - prev.metadata.t : Infinity;
      if (age > 6 * 3600e3 && hm && Object.keys(hm).length)
        await env.SITE.put(`hm:${payload.name}`, JSON.stringify(hm), { metadata: { t: Date.now() } });
    } catch (e) { /* medians for opportunities can wait for the next pass */ }
    const ls = payload.listings || [];
    delete payload.listings;
    payload.lsplit = ls.length;
    await env.SITE.put(`data/${id}.l.json`, JSON.stringify(ls));
    await env.SITE.put(`data/${id}.json`, JSON.stringify(payload));
  }

  if (more) {
    /* Record where to resume.
     *
     * A Worker cannot fetch its own address — Cloudflare blocks it to
     * prevent loops — so the slices cannot hand on directly. Instead the
     * next position is written here and the cron picks it up on its next
     * tick, a few minutes later. The build finishes itself over the course
     * of an hour without anyone driving it. */
    /* stats.json is written on every slice, not only when a pass ends.
     *
     * It used to wait for the last slice, so with more cities than one slice
     * could hold the site showed a file from the previous complete pass while
     * the city files were current — 45,557 apartments on the tab and 33,759
     * in the dropdown, from the same page. The index carries across slices,
     * so writing it each time costs nothing and the file is always as fresh
     * as the last slice made it. */
    await env.SITE.put("data/stats.json", JSON.stringify(index));
    await env.SITE.put("build:index",
      JSON.stringify({ day: today, cities: index.cities, next: nextFrom }),
      { expirationTtl: 86400 });
    log.push(`slice ${from}-${from + slice.length} done, ` +
             `stats.json has ${index.cities.length} cities, ` +
             `${Math.max(0, everyCity.length - nextFrom)} left`);
  } else {
    await env.SITE.put("data/stats.json", JSON.stringify(index));
    await env.SITE.put("build:index",
      JSON.stringify({ day: today, cities: index.cities, next: null }),
      { expirationTtl: 86400 });
    log.push(`stats.json written with ${index.cities.length} cities — pass complete`);

  }

  log.push(`${files.length} city files written`);

  /* Write the moves back. Each is a listing whose coordinates put it in a
     different city from the one it was filed under; recording the right city
     means the other city's own slice picks it up, and it is not re-detected
     on every build. The neighbourhood goes too — it came from the wrong
     city. Capped per run so a first pass over a large backlog cannot become
     one enormous write. */
  if (!(await env.SITE.get("outlier:cleared"))) {
    await db.prepare("UPDATE listings SET outlier = NULL WHERE outlier = 1").run();
    await env.SITE.put("outlier:cleared", "1");
  }
  if (hoodFills.length) {
    const fb = hoodFills.slice(0, 3000).map((m) => db.prepare(
      `UPDATE listings SET hood = ? WHERE source = ? AND source_id = ? AND (hood IS NULL OR hood = '')`)
      .bind(m.hood, m.source, m.source_id));
    for (let i = 0; i < fb.length; i += 50) await db.batch(fb.slice(i, i + 50));
    log.push(`${fb.length} listings given a neighbourhood from their address`);
  }
  if (moves.length) {
    const batch = moves.slice(0, 2000).map(m => db.prepare(
      `UPDATE listings SET city = ?, hood = '' WHERE source = ? AND source_id = ?`)
      .bind(m.city, m.source, m.source_id));
    for (let i = 0; i < batch.length; i += 50) await db.batch(batch.slice(i, i + 50));
    log.push(`${batch.length} listings refiled to the city their map position is in`);
  }
  return { log, cities: index.cities.length, slice: `${from}-${from + slice.length}`, more,
           listings: all.results.length, day: today };
}

/**
 * Recompute the city snapshots recorded before the method changed.
 *
 * The old figure was the median of the neighbourhood medians, which counts a
 * neighbourhood with three listings the same as one with three hundred. The
 * current figure is the median across listings.
 *
 * Those early days can be rebuilt rather than discarded, because
 * hood_snapshots stored each neighbourhood's median together with how many
 * listings it came from. Treating each neighbourhood as n listings sitting
 * at its median and taking the weighted median gives the listing-weighted
 * figure back. It ignores the spread inside each neighbourhood, so it is an
 * estimate — but an estimate from real counts, not an invention, and far
 * closer to the current method than the number it replaces.
 */
/**
 * Rebuild the pre-Cloudflare snapshots using the live method.
 *
 * The four days before 1 September were measured by the laptop pipeline,
 * which took the median of each neighbourhood's median. The worker takes the
 * median across all of a city's listings. Those are different numbers, and
 * where the two methods met the chart showed a 31% jump that no house price
 * actually made.
 *
 * The listings themselves are still in the table with the date they were
 * scraped, so those days can be recomputed rather than estimated: take the
 * listings known by that date and run exactly the same steps build() runs —
 * same city band, same deduplication, same minimum, same median. The result
 * is not an approximation of the live method, it is the live method.
 *
 * ?apply=1 writes. Without it this only reports what it would change, since
 * the alternative is discovering a mistake after the history is overwritten.
 * ?method=interp falls back to estimating from neighbourhood medians, for
 * days where too few listings survive to recompute honestly.
 */
export async function backfill(env, before = "2026-09-01", opts = {}) {
  const db = env.DB;
  const apply = !!opts.apply;

  const dayRows = await db.prepare(
    "SELECT DISTINCT day FROM city_snapshots WHERE day < ? AND kind='apartment' ORDER BY day")
    .bind(before).all();
  const days = dayRows.results.map((r) => r.day);
  if (!days.length) return { log: ["no earlier snapshots to rebuild"], changed: 0 };

  const existing = new Map();
  const prev = await db.prepare(
    "SELECT city, day, median_m2, n_listings FROM city_snapshots WHERE day < ? AND kind='apartment'")
    .bind(before).all();
  for (const r of prev.results) existing.set(`${r.city}|${r.day}`, r);

  if (opts.method === "interp") {
    return backfillInterpolated(db, before, days, existing, apply);
  }

  // One scan, bucketed in memory afterwards. A query per day would multiply
  // the row reads by the number of days for no extra information.
  const maxDay = days[days.length - 1];
  const rows = await db.prepare(`
    SELECT city, price_m2, dedupe_key, substr(scraped_at, 1, 10) AS d
    FROM listings
    WHERE COALESCE(kind,'apartment')='apartment'
      AND price_m2 IS NOT NULL AND price_m2 > 0
      AND city IS NOT NULL AND scraped_at IS NOT NULL
      AND substr(scraped_at, 1, 10) <= ?`).bind(maxDay).all();

  const log = [`${rows.results.length} listings scraped on or before ${maxDay}`];

  // If the migration stamped every row with its own date rather than the
  // original scrape date, there is nothing here to rebuild from and the
  // estimate is the honest option. Say so rather than writing a flat line.
  if (rows.results.length < 500) {
    log.push("too few listings carry an early scrape date — " +
             "cannot recompute; retry with ?method=interp to estimate instead");
    return { log, changed: 0, applied: false };
  }

  const stmts = [];
  const report = [];

  for (const day of days) {
    const upto = rows.results.filter((r) => r.d <= day);
    const byCity = new Map();
    for (const r of upto) {
      if (!byCity.has(r.city)) byCity.set(r.city, []);
      byCity.get(r.city).push(r);
    }

    const [jy, jm] = gregorianToJalali(
      +day.slice(0, 4), +day.slice(5, 7), +day.slice(8, 10));

    let cities = 0;
    for (const [city, all] of byCity) {
      // the same three steps build() applies, in the same order
      const cm = median(all.map((r) => r.price_m2));
      const inBand = all.filter((r) =>
        r.price_m2 >= CITY_BAND[0] * cm && r.price_m2 <= CITY_BAND[1] * cm);

      const seen = new Set();
      const kept = [];
      for (const r of inBand) {
        if (r.dedupe_key) {
          if (seen.has(r.dedupe_key)) continue;
          seen.add(r.dedupe_key);
        }
        kept.push(r);
      }
      if (kept.length < MIN_CITY_LISTINGS) continue;

      const med = Math.round(median(kept.map((r) => r.price_m2)) / 1e5) / 10;
      cities++;

      stmts.push(db.prepare(
        "INSERT OR REPLACE INTO city_snapshots VALUES (?,?,?,?,?,?)")
        .bind(city, day, jy, jm, med, kept.length));

      const was = existing.get(`${city}|${day}`);
      if (report.length < 12 && was) {
        const delta = was.median_m2
          ? Math.round((med - was.median_m2) / was.median_m2 * 1000) / 10 : null;
        report.push(`${day} ${city}: ${was.median_m2} -> ${med}` +
                    (delta === null ? "" : ` (${delta > 0 ? "+" : ""}${delta}%)`) +
                    `  n ${was.n_listings} -> ${kept.length}`);
      }
    }
    log.push(`${day}: ${upto.length} listings known, ${cities} cities rebuilt`);
  }

  if (apply) {
    for (let i = 0; i < stmts.length; i += 200) {
      await db.batch(stmts.slice(i, i + 200));
    }
  }

  return {
    method: "recomputed from listings, same steps as the daily build",
    applied: apply,
    changed: stmts.length,
    log: apply
      ? [`${stmts.length} snapshots rewritten`, ...log, ...report]
      : [`${stmts.length} snapshots WOULD be rewritten — add ?apply=1 to write`,
         ...log, ...report],
  };
}

/**
 * Fallback: estimate the listing-weighted median from the neighbourhood
 * medians and counts that were recorded at the time. Each neighbourhood's
 * median is treated as sitting at the midpoint of its share of the
 * distribution, and the halfway point is interpolated between neighbours —
 * about 2% off in testing, against 9% for simply taking whichever
 * neighbourhood contains the midpoint.
 */
async function backfillInterpolated(db, before, days, existing, apply) {
  const rows = await db.prepare(`
    SELECT city, day, median_m2, n_listings
    FROM hood_snapshots
    WHERE day < ? AND kind='apartment' AND median_m2 IS NOT NULL AND n_listings > 0
    ORDER BY city, day, median_m2`).bind(before).all();

  const buckets = new Map();
  for (const r of rows.results) {
    const k = `${r.city}|${r.day}`;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(r);
  }

  const stmts = [];
  const report = [];

  for (const [k, hoods] of buckets) {
    const [city, day] = k.split("|");
    hoods.sort((a, b) => a.median_m2 - b.median_m2);
    const total = hoods.reduce((s, h) => s + h.n_listings, 0);
    if (!total) continue;

    const half = total / 2;
    let running = 0;
    const points = hoods.map((h) => {
      const mid = running + h.n_listings / 2;
      running += h.n_listings;
      return [mid, h.median_m2];
    });

    let v = points[points.length - 1][1];
    for (let i = 0; i < points.length; i++) {
      if (points[i][0] < half) continue;
      if (i === 0) { v = points[0][1]; break; }
      const [x0, y0] = points[i - 1], [x1, y1] = points[i];
      v = y0 + (y1 - y0) * (half - x0) / (x1 - x0);
      break;
    }
    v = Math.round(v * 10) / 10;

    const [jy, jm] = gregorianToJalali(
      +day.slice(0, 4), +day.slice(5, 7), +day.slice(8, 10));

    stmts.push(db.prepare(
      "INSERT OR REPLACE INTO city_snapshots VALUES (?,?,?,?,?,?,?)")
      .bind(city, 'apartment', day, jy, jm, v, total));

    const was = existing.get(k);
    if (report.length < 12 && was) {
      report.push(`${day} ${city}: ${was.median_m2} -> ${v} (${total} listings)`);
    }
  }

  if (apply) {
    for (let i = 0; i < stmts.length; i += 200) {
      await db.batch(stmts.slice(i, i + 200));
    }
  }

  return {
    method: "estimated from neighbourhood medians (approximate)",
    applied: apply,
    changed: stmts.length,
    log: [`${stmts.length} snapshots ${apply ? "rewritten" : "WOULD be rewritten"}`,
          ...report],
  };
}

/* The daily read and write limits are a normal condition, not a fault; the
 * build simply resumes tomorrow rather than throwing every ten minutes. */
function isLimitError(e) {
  return /exceeded .*(daily|limit)/i.test(String(e && e.message));
}


const ADS_SORT = {
  new: "COALESCE(price_changed_at, posted_at, substr(scraped_at, 1, 10)) DESC",
  cheap: "price_m2 ASC",
  dear: "price_m2 DESC",
  cheapTotal: "price_toman ASC",
  dearTotal: "price_toman DESC",
};

const foldPlace = (t) => String(t || "").replace(/[يى]/g, "ی").replace(/ك/g, "ک")
  .replace(/آ/g, "ا").replace(/[\s‌\-_.]/g, "");

function adRow(r) {
    const o = {
      h: r.hood || "نامشخص", t: r.source_id, n: (r.title || "").slice(0, 70),
      a: Math.round(r.area_m2 || 0), p: Math.round((r.price_toman || 0) / 1e6),
      m: r.price_m2 > 0 ? Math.round(r.price_m2 / 1e5) / 10 : null,
      s: r.source, k: r.kind,
      u: r.source === "sheypoor" ? sheypoorUrl(r.title, r.source_id)
        : r.source === "divar" ? `https://divar.ir/v/${r.source_id}` : (r.url || ""),
    };
    if (r.rooms != null) o.r = r.rooms;
    if (r.age_years != null) o.g = r.age_years;
    if (r.lat) { o.y = +Number(r.lat).toFixed(5); o.x = +Number(r.lng).toFixed(5); }
    if (r.d) o.d = String(r.d).slice(0, 10);
    if (r.first_posted_at && o.d && String(r.first_posted_at).slice(0, 10) < o.d) o.d0 = String(r.first_posted_at).slice(0, 10);
    if (r.address) o.ad = r.address;
    if (r.features) o.f = r.features.split(",");
    return o;
}

function adsWhere(q, num) {
  const where = [
    "city = ?", "COALESCE(kind, 'apartment') = ?",
    "source IN ('divar', 'sheypoor')", "removed_at IS NULL",
    "price_toman > 0", boundsSql(q.get("kind") || "apartment"), "COALESCE(last_seen, substr(scraped_at, 1, 10)) >= date('now', ?)",
    `NOT (source = 'sheypoor' AND dedupe_key IS NOT NULL AND EXISTS (
       SELECT 1 FROM listings d WHERE d.dedupe_key = listings.dedupe_key
         AND d.source = 'divar' AND d.removed_at IS NULL))`,
  ];
  const args = [q.get("city") || "", q.get("kind") || "apartment", `-${ACTIVE_DAYS} days`];
  const add = (sql, ...v) => { where.push(sql); args.push(...v); };

  if (q.get("hood")) {
    const h = q.get("hood").trim();
    const v = [...new Set([h, h.replace(/ی/g, "ي"), h.replace(/ک/g, "ك"), h.replace(/ی/g, "ي").replace(/ک/g, "ك"),
      h.replace(/ي/g, "ی").replace(/ك/g, "ک"), h.replace(/آ/g, "ا"), h.replace(/\u200c/g, " "), h.replace(/ /g, "\u200c")])];
    add(`hood IN (${v.map(() => "?").join(",")})`, ...v);
  }
  if (q.get("src")) add("source = ?", q.get("src"));
  if (num("min") != null) add("area_m2 >= ?", num("min"));
  if (num("max") != null) add("area_m2 <= ?", num("max"));
  if (num("pmin") != null) add("price_toman >= ?", num("pmin") * 1e9);
  if (num("pmax") != null) add("price_toman <= ?", num("pmax") * 1e9);
  if (num("mmin") != null) add("price_m2 >= ?", num("mmin") * 1e6);
  if (num("mmax") != null) add("price_m2 <= ?", num("mmax") * 1e6);
  if (q.get("rooms") && q.get("rooms") !== "all") add("rooms = ?", Number(q.get("rooms")));
  if (q.get("agelo") != null && q.get("agelo") !== "") {
    add("age_years >= ?", num("agelo"));
    if (num("agehi") != null) add("age_years <= ?", num("agehi"));
  } else {
    const age = num("age");
    if (age != null && age !== 999) {
      if (age === 0) add("age_years <= 1");
      else if (age === 21) add("age_years > 20");
      else add("age_years <= ?", age);
    }
  }
  const days = num("date");
  if (days) add("COALESCE(price_changed_at, posted_at) >= date('now', ?)", `-${days} days`);
  for (const f of (q.get("feat") || "").split(",").filter(Boolean)) add("features LIKE ?", `%${f}%`);
  if (q.get("q")) {
    const t = `%${q.get("q").trim()}%`;
    add("(title LIKE ? OR hood LIKE ? OR address LIKE ? OR features LIKE ?)", t, t, t, t);
  }
  const box = (q.get("bbox") || "").split(",").map(Number);
  if (box.length === 4 && box.every(Number.isFinite)) {
    add("lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?", box[0], box[2], box[1], box[3]);
  }

  return { where, args };
}

const DIVAR_DETAIL = "https://api.divar.ir/v8/posts-v2/web/";
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";
const REMOVED_TEXT = /آگهی\s*(?:حذف\s*شده|منقضی\s*شده|غیرفعال|دیگر\s*در\s*دسترس\s*نیست)|این\s*آگهی\s*(?:حذف|منقضی)/;

const IMG_RE = /https:\/\/[a-z0-9.-]*divarcdn\.com\/static\/[^"'\s\\]+?\.(?:jpe?g|webp|png)/i;
const OG_IMG = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i;

function faNum(t) {
  return Number(String(t).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[^\d]/g, "")) || null;
}
function parsePriceText(text) {
  let t = String(text || "");
  for (let i = 0; i < 10; i++) t = t.split("۰۱۲۳۴۵۶۷۸۹"[i]).join(String(i)).split("٠١٢٣٤٥٦٧٨٩"[i]).join(String(i));
  if (/توافقی|تماس|رایگان/.test(t)) return null;
  const rial = /ریال/.test(t);
  t = t.replace(/٫/g, ".").replace(/(?<=\d)\/(?=\d)/g, ".").replace(/[,٬\s]/g, "");
  let scale = 1;
  for (const [w, m] of [["میلیارد", 1e9], ["ملیارد", 1e9], ["میلیون", 1e6], ["ملیون", 1e6], ["هزار", 1e3]]) {
    if (t.includes(w)) { scale = m; t = t.split(w).join(" "); break; }
  }
  const m = t.match(/\d+(?:\.\d+)?/);
  if (!m) return null;
  let v = parseFloat(m[0]) * scale;
  if (rial) v /= 10;
  return Math.round(v) || null;
}
function divarPrice(text) {
  const m = text.match(/"قیمت کل"[\s\S]{0,160}?"value"\s*:\s*"([^"]+)"/) ||
            text.match(/"value"\s*:\s*"([^"]+)"[^{}]{0,200}?"قیمت کل"/);
  return m ? parsePriceText(m[1]) : null;
}
const priceOk = (fresh, old, area) => fresh && old && fresh / old > 0.4 && fresh / old < 2.5 &&
  (!area || (fresh / area > 1e6 && fresh / area < 5e9));

async function probe(src, id, dbg = false) {
  const opt = { headers: { "User-Agent": BROWSER_UA, Accept: src === "divar" ? "application/json" : "text/html", "Accept-Language": "fa,en;q=0.8" } };
  try { opt.signal = AbortSignal.timeout(3500); } catch (e) { /* older runtime */ }
  try {
    if (src === "divar") {
      const res = await fetch(DIVAR_DETAIL + id, opt);
      if (res.status === 404 || res.status === 410) return { up: false };
      if (!res.ok) return { up: null, code: res.status };
      const text = (await res.text()).replace(/\\u002F/gi, "/").replace(/\\\//g, "/");
      if (REMOVED_TEXT.test(text)) return { up: false };
      const all = text.match(new RegExp(IMG_RE.source, "gi")) || [];
      const img = all.find((u) => /\/photo\//.test(u) && !/thumbnail/i.test(u)) || all.find((u) => !/thumbnail/i.test(u)) || all[0] || null;
      const out = { up: true, img, price: divarPrice(text) };
      if (dbg && !img) { const i = text.search(/image|photo|divarcdn/i); out.sample = text.slice(Math.max(0, i - 80), i + 320); }
      return out;
    }
    if (src === "sheypoor") {
      const res = await fetch(`https://www.sheypoor.com/v/x-${id}.html`, { ...opt, redirect: "manual" });
      if (res.status === 404 || res.status === 410) return { up: false };
      if (res.status >= 300 && res.status < 400) return { up: (res.headers.get("location") || "").includes(id) ? true : false };
      if (res.status !== 200) return { up: null, code: res.status };
      const html = await res.text();
      const all = html.match(/https:\/\/cdn\.sheypoor\.com\/imgs\/[^"'\s\\]+?\.(?:webp|jpe?g|png)/gi) || [];
      const size = (u) => { const m = u.match(/\/(\d+)x(\d+)/); return m ? +m[1] * +m[2] : 0; };
      const own = all.filter((u) => u.includes(`/${id}/`));
      const pick = (own.length ? own : all).sort((a, b) => size(b) - size(a))[0] || null;
      return { up: true, img: pick };
    }
  } catch (e) { return { up: null, code: String(e && e.name || e) }; }
  return { up: null };
}

async function probeApi(url, env) {
  const n = Math.min(Number(url.searchParams.get("n")) || 5, 10);
  const src = url.searchParams.get("src") || "divar";
  const ids = url.searchParams.get("id") ? [url.searchParams.get("id")]
    : (await env.DB.prepare(`SELECT source_id FROM listings WHERE source = ? AND removed_at IS NULL
        ORDER BY rowid DESC LIMIT ?`).bind(src, n).all()).results.map((r) => r.source_id);
  const t = Date.now();
  const out = await Promise.all(ids.map(async (id) => ({ id, ...(await probe(src, id, true)) })));
  return json({ ms: Date.now() - t, out });
}
async function stillUp(src, id) { return (await probe(src, id)).up; }

const OPPS_CACHE = new Map(), ALIVE = new Map(), IMG = new Map();
let imgCol = false;

const FOLD_SQL = (c) => `replace(replace(replace(replace(replace(replace(replace(replace(replace(${c},' ',''),'‌',''),'-',''),'_',''),'.',''),'آ','ا'),'ي','ی'),'ى','ی'),'ك','ک')`;

async function oppsApi(url, env, request) {
  const db = env.DB;
  const q = url.searchParams;
  const num = (k) => { const v = q.get(k); const n = v == null || v === "" ? null : Number(v); return Number.isFinite(n) ? n : null; };
  const city = q.get("city") || "", kind = q.get("kind") || "apartment";
  const want = Math.min(Math.max(num("limit") || 8, 1), 24);
  const cacheKey = url.search;
  const hit = OPPS_CACHE.get(cacheKey);
  const cached = hit && Date.now() - hit.t < 180e3 ? hit.body : null;
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=60", "access-control-allow-origin": "*" };
  if (cached) return new Response(cached, { headers });

  let given = null;
  if (request && request.method === "POST") {
    try { given = (JSON.parse(await request.text()) || {}).hm; } catch (e) { given = null; }
  }
  const stored = ((await env.SITE.get(`hm:${city}`, { type: "json" })) || {})[kind] || {};
  const byFold = {};
  for (const [k, v] of Object.entries(given && typeof given === "object" ? given : stored)) {
    const n = Number(v); if (k && n > 0 && !(foldPlace(k) in byFold)) byFold[foldPlace(k)] = n;
  }
  const hm = {};
  const names = [...Object.keys(given || {}), ...Object.keys(stored)];
  for (const k of names) {
    const med = byFold[foldPlace(k)];
    if (!med) continue;
    for (const v of [k, k.replace(/ی/g, "ي"), k.replace(/ک/g, "ك"), k.replace(/ی/g, "ي").replace(/ک/g, "ك"), k.replace(/ي/g, "ی").replace(/ك/g, "ک")])
      if (!(v in hm)) hm[v] = med;
  }
  if (!Object.keys(hm).length) return new Response(JSON.stringify({ rows: [], total: 0, ready: false }), { headers });

  if (!imgCol) {
    try { await db.prepare("ALTER TABLE listings ADD COLUMN image_url TEXT").run(); } catch (e) { /* already there */ }
    if (!(await env.SITE.get("idx:opps:v1"))) {
      await db.prepare("CREATE INDEX IF NOT EXISTS idx_city_hood_m2 ON listings(city, hood, price_m2)").run();
      await env.SITE.put("idx:opps:v1", "1");
    }
    imgCol = true;
  }
  const { where, args } = adsWhere(q, num);
  const days = num("fresh") || 45;
  const { results } = await db.prepare(`
    WITH hm(hk, med) AS (SELECT key, value FROM json_each(?))
    SELECT source, source_id, hood, substr(title, 1, 150) AS title, url, price_toman, area_m2, price_m2,
           rooms, age_years, lat, lng, substr(address, 1, 80) AS address, features,
           COALESCE(price_changed_at, posted_at) AS d, first_posted_at, COALESCE(kind,'apartment') AS kind,
           hm.med AS hood_med, price_m2 / (hm.med * 1e6) AS ratio, checked_at, image_url, dedupe_key
    FROM hm CROSS JOIN listings INDEXED BY idx_city_hood_m2
    WHERE listings.city = ? AND listings.hood = hm.hk AND ${where.join(" AND ")}
      AND area_m2 > 0 AND price_m2 BETWEEN hm.med * 1e6 * 0.55 AND hm.med * 1e6 * 0.88
      AND COALESCE(price_changed_at, posted_at, substr(scraped_at, 1, 10)) >= date('now', ?)
    ORDER BY ratio ASC LIMIT 60`).bind(JSON.stringify(hm), city, ...args, `-${days} days`).all();

  const today = new Date().toISOString().slice(0, 10);
  const out = [], gone = [], seen = [], taken = new Set();
  let checked = 0;
  for (let i = 0; i < results.length && out.length < want && checked < 28; ) {
    const batch = results.slice(i, i + Math.max(want - out.length + 4, 6));
    i += batch.length;
    const states = await Promise.all(batch.map(async (r) => {
      const key = `${r.source}:${r.source_id}`;
      const c = ALIVE.get(key);
      if (c && Date.now() - c < 1200e3) return { up: true, img: IMG.get(key) || r.image_url };
      checked++;
      const p = await probe(r.source, r.source_id);
      if (p.up === true) {
        ALIVE.set(key, Date.now()); if (p.img) IMG.set(key, p.img);
        if (priceOk(p.price, r.price_toman, r.area_m2) && Math.abs(p.price - r.price_toman) / r.price_toman > 0.005) {
          r.price_toman = p.price; r.price_m2 = r.area_m2 > 0 ? Math.round(p.price / r.area_m2) : r.price_m2; r._repriced = true;
        }
        seen.push([r, p.img]);
      }
      return p;
    }));
    batch.forEach((r, j) => {
      if (states[j].up === false) { gone.push(r); return; }
      if (r._repriced && !(r.price_m2 <= r.hood_med * 1e6 * 0.88 && r.price_m2 >= r.hood_med * 1e6 * 0.55)) return;
      const k1 = `${foldPlace(r.hood)}|${Math.round(r.area_m2)}|${Math.round(r.price_toman / 1e7)}`;
      const k2 = states[j].img ? states[j].img.replace(/^.*\//, "") : null;
      const k3 = r.dedupe_key || null;
      if (taken.has(k1) || (k2 && taken.has(k2)) || (k3 && taken.has(k3))) return;
      taken.add(k1); if (k2) taken.add(k2); if (k3) taken.add(k3);
      if (out.length < want) out.push({ ...adRow(r), hm: Math.round(r.hood_med * 10) / 10, v: states[j].up === true, img: states[j].img || null });
    });
  }
  if (seen.length) {
    const st = seen.map(([r, img]) => r._repriced
      ? db.prepare("UPDATE listings SET checked_at = ?, last_seen = ?, image_url = COALESCE(?, image_url), price_toman = ?, price_m2 = ?, price_changed_at = ? WHERE source = ? AND source_id = ?")
          .bind(today, today, img || null, r.price_toman, r.price_m2, today, r.source, r.source_id)
      : db.prepare("UPDATE listings SET checked_at = ?, last_seen = ?, image_url = COALESCE(?, image_url) WHERE source = ? AND source_id = ?")
          .bind(today, today, img || null, r.source, r.source_id));
    try { for (let i = 0; i < st.length; i += 90) await db.batch(st.slice(i, i + 90)); } catch (e) { /* next time */ }
  }
  if (gone.length && !(gone.length >= 12 && out.length === 0)) {
    const stmts = gone.map((r) => db.prepare(
      "UPDATE listings SET removed_at = COALESCE(removed_at, ?), checked_at = ? WHERE source = ? AND source_id = ?")
      .bind(today, today, r.source, r.source_id));
    for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
  }
  const body = JSON.stringify({ rows: out, total: out.length, removed: gone.length, checkedAt: new Date().toISOString(), ready: true });
  OPPS_CACHE.set(cacheKey, { t: Date.now(), body });
  if (OPPS_CACHE.size > 200) OPPS_CACHE.delete(OPPS_CACHE.keys().next().value);
  if (ALIVE.size > 5000) ALIVE.clear();
  return new Response(body, { headers });
}

async function verifyFront(env, results, max) {
  const today = new Date().toISOString().slice(0, 10);
  const todo = results.filter((r) => {
    if (String(r.checked_at || "").slice(0, 10) === today) return false;
    const c = ALIVE.get(`${r.source}:${r.source_id}`);
    return !(c && Date.now() - c < 1200e3);
  }).slice(0, max);
  if (!todo.length) return 0;
  const probes = await Promise.all(todo.map((r) => probe(r.source, r.source_id)));
  const states = probes.map((p) => p.up);
  const gone = todo.filter((_, i) => states[i] === false);
  const up = todo.filter((_, i) => states[i] === true);
  todo.forEach((r, i) => {
    const pr = probes[i].price;
    if (states[i] === true && priceOk(pr, r.price_toman, r.area_m2) && Math.abs(pr - r.price_toman) / r.price_toman > 0.005) {
      r.price_toman = pr; if (r.area_m2 > 0) r.price_m2 = Math.round(pr / r.area_m2); r._repriced = true;
    }
  });
  if (gone.length >= 8 && up.length === 0) return 0;
  for (const r of up) ALIVE.set(`${r.source}:${r.source_id}`, Date.now());
  for (const r of gone) r._gone = true;
  const stmts = [
    ...gone.map((r) => env.DB.prepare("UPDATE listings SET removed_at = COALESCE(removed_at, ?), checked_at = ? WHERE source = ? AND source_id = ?").bind(today, today, r.source, r.source_id)),
    ...up.map((r) => r._repriced
      ? env.DB.prepare("UPDATE listings SET checked_at = ?, last_seen = ?, price_toman = ?, price_m2 = ?, price_changed_at = ? WHERE source = ? AND source_id = ?").bind(today, today, r.price_toman, r.price_m2, today, r.source, r.source_id)
      : env.DB.prepare("UPDATE listings SET checked_at = ?, last_seen = ? WHERE source = ? AND source_id = ?").bind(today, today, r.source, r.source_id)),
  ];
  try { for (let i = 0; i < stmts.length; i += 90) await env.DB.batch(stmts.slice(i, i + 90)); } catch (e) { /* next view retries */ }
  return gone.length;
}

const ADS_CACHE = new Map(), COUNT_CAP = 3000;
const ADS_HEADERS = { "content-type": "application/json; charset=utf-8",
  "cache-control": "public, max-age=120", "access-control-allow-origin": "*" };

async function adsApi(url, env) {
  const db = env.DB;
  const q = url.searchParams;
  const num = (k) => {
    const v = q.get(k);
    if (v == null || v === "") return null;
    const n = Number(String(v).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[,٬\s]/g, "").replace("٫", "."));
    return Number.isFinite(n) ? n : null;
  };

  if (!(await env.SITE.get("idx:ads:v3"))) {
    await env.SITE.put("idx:ads:v3", "1");
    for (const sql of [
      "CREATE INDEX IF NOT EXISTS idx_ads_city_m2 ON listings(city, price_m2)",
      "CREATE INDEX IF NOT EXISTS idx_ads_dedupe ON listings(dedupe_key)",
      "CREATE INDEX IF NOT EXISTS idx_ads_city_new ON listings(city, COALESCE(price_changed_at, posted_at, substr(scraped_at, 1, 10)))",
      "DROP INDEX IF EXISTS idx_ads_city_price",
    ]) { try { await db.prepare(sql).run(); } catch (e) { console.log("index: " + e.message); } }
  }
  const hit = ADS_CACHE.get(url.search);
  if (hit && Date.now() - hit.t < 120e3) return new Response(hit.body, { headers: ADS_HEADERS });

  const { where, args } = adsWhere(q, num);
  if (q.get("sort") === "cheap") where.push("price_m2 > 0");
  const order = ADS_SORT[q.get("sort")] || ADS_SORT.new;
  const limit = Math.min(Math.max(num("limit") || 60, 1), 2000);
  const w = where.join(" AND ");
  const [{ results }, cnt] = await Promise.all([
    db.prepare(`
      SELECT source, source_id, hood, substr(title, 1, 150) AS title, url, price_toman, area_m2, price_m2,
             rooms, age_years, lat, lng, substr(address, 1, 80) AS address, features,
             COALESCE(price_changed_at, posted_at) AS d, first_posted_at, COALESCE(kind,'apartment') AS kind, checked_at
      FROM listings WHERE ${w} ORDER BY ${order} LIMIT ?`).bind(...args, limit).all(),
    db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM listings WHERE ${w} LIMIT ${COUNT_CAP})`).bind(...args).first(),
  ]);

  const front = Math.min(Math.max(num("verify") ?? 16, 0), 24);
  const goneN = front ? await verifyFront(env, results, front) : 0;
  const rows = results.filter((r) => !r._gone).map(adRow);
  const n = cnt ? cnt.n : rows.length;
  const body = JSON.stringify({ total: Math.max(0, n - goneN), capped: n >= COUNT_CAP, rows });
  ADS_CACHE.set(url.search, { t: Date.now(), body });
  if (ADS_CACHE.size > 300) ADS_CACHE.delete(ADS_CACHE.keys().next().value);
  return new Response(body, { headers: ADS_HEADERS });
}

async function repairPrices(env) {
  const db = env.DB;
  const { results } = await db.prepare(`SELECT source, source_id, price_toman, area_m2 FROM listings
    WHERE source IN ('divar', 'sheypoor') AND removed_at IS NULL AND price_m2 >= 5e9
      AND price_changed_at >= '2026-10-26' LIMIT 25`).all();
  const log = [];
  for (const r of results) {
    const p = await probe(r.source, r.source_id);
    let fixed = null;
    if (p.up === false) {
      await db.prepare("UPDATE listings SET removed_at = COALESCE(removed_at, date('now')) WHERE source = ? AND source_id = ?").bind(r.source, r.source_id).run();
      log.push(`${r.source_id} removed`);
    }
    if (p.price && r.area_m2 > 0 && p.price / r.area_m2 > 1e6 && p.price / r.area_m2 < 5e9) fixed = p.price;
    else if (r.area_m2 > 0 && r.price_toman / 1000 / r.area_m2 > 1e6 && r.price_toman / 1000 / r.area_m2 < 5e9) fixed = Math.round(r.price_toman / 1000);
    if (fixed) {
      await db.prepare("UPDATE listings SET price_toman = ?, price_m2 = ? WHERE source = ? AND source_id = ?")
        .bind(fixed, Math.round(fixed / r.area_m2), r.source, r.source_id).run();
      try {
        await db.prepare("DELETE FROM price_history WHERE source = ? AND source_id = ? AND price_toman >= ?")
          .bind(r.source, r.source_id, r.price_toman).run();
      } catch (e) { /* no history table */ }
      log.push(`${r.source_id} ${r.price_toman} -> ${fixed}`);
    }
  }
  return log;
}

function calmD1(db) {
  try {
    if (!db || db.__calm) return db;
    const retry = async (fn) => {
      const waits = [1500, 4000, 8000];
      for (let i = 0; ; i++) {
        try { return await fn(); }
        catch (e) { if (!/overloaded|too many resources/i.test(String(e && e.message)) || i >= waits.length) throw e; await pause(waits[i]); }
      }
    };
    const proto = Object.getPrototypeOf(db.prepare("SELECT 1"));
    if (!proto || proto === Object.prototype) return db;
    for (const m of ["all", "run", "first", "raw"]) {
      const orig = proto[m];
      if (!Object.prototype.hasOwnProperty.call(proto, m) || typeof orig !== "function" || orig.__calm) continue;
      const w = function (...a) { return retry(() => orig.apply(this, a)); };
      w.__calm = true;
      proto[m] = w;
    }
    const ob = db.batch.bind(db);
    db.batch = (st) => retry(() => ob(st));
    db.__calm = true;
  } catch (e) { /* plain binding still works */ }
  return db;
}

export default {
  async scheduled(event, env, ctx) {
    calmD1(env.DB);
    /* Runs every five minutes and rebuilds continuously.
     *
     * It used to stop for the day once a pass finished: six ticks after
     * midnight and nothing until tomorrow. That fitted a scraper that ran
     * hourly. The scraper now runs every two minutes, so a build that stops
     * at 00:30 leaves the site a day behind — which is exactly what it did,
     * showing 19,809 Tehran apartments while the database held 30,882. A
     * finished pass now starts another. */
    ctx.waitUntil((async () => {
      const today = new Date().toISOString().slice(0, 10);
      if (new Date(event.scheduledTime || Date.now()).getUTCMinutes() < 15) {
        try {
          const st = (await env.SITE.get("data/stats.json", { type: "json" })) || {};
          const errs = (await env.SITE.get("build:errors", { type: "json" })) || {};
          const cityRows = await env.DB.prepare(
            "SELECT city FROM scrape_state WHERE source='divar' GROUP BY city ORDER BY MIN(rowid)").all();
          const every = cityRows.results.map((r) => r.city);
          const built = new Map((st.cities || []).map((c) => [c.name, c.built ? Date.parse(c.built) : 0]));
          const stale = every
            .filter((c) => Date.now() - (built.get(c) || 0) > 30 * 36e5)
            .filter((c) => !errs[c] || Date.now() - Date.parse(errs[c].at) > 6 * 36e5)
            .sort((a, b) => (built.get(a) || 0) - (built.get(b) || 0));
          let pick = null;
          for (const c of stale) if (!(await env.SITE.get(`overdue:${c}`))) { pick = c; break; }
          if (pick) {
            stale[0] = pick;
            await env.SITE.put(`overdue:${pick}`, "1", { expirationTtl: 6 * 3600 });
            const keep = await env.SITE.get("build:index", { type: "json" });
            const r = await build(env, [], every.indexOf(stale[0]));
            const after = (await env.SITE.get("build:index", { type: "json" })) || {};
            await env.SITE.put("build:index", JSON.stringify({ ...after,
              day: keep && keep.day === today ? keep.day : after.day,
              next: keep && keep.day === today ? keep.next : 0 }), { expirationTtl: 86400 });
            console.log(`overdue city rebuilt first: ${stale[0]}\n` + r.log.join("\n"));
            return;
          }
        } catch (e) { console.log("overdue check failed: " + e.message); }
      }
      let from = 0;
      try {
        const p = await env.SITE.get("build:index", { type: "json" });
        if (p && p.day === today) {
          from = p.next === null ? 0 : (p.next || 0);
        }
      } catch (e) { /* start from the beginning */ }
      try {
        const prev = await env.SITE.get("build:index", { type: "json" });
        await env.SITE.put("build:index", JSON.stringify({
          ...(prev || {}), day: today, next: from + 1,
          started: from, startedAt: new Date().toISOString(),
        }), { expirationTtl: 86400 });
      } catch (e) { /* progress is saved by the build itself */ }
      try {
        const r = await build(env, [], from);
        if (r.more === false && r.cities === 0) {
          const p = await env.SITE.get("build:index", { type: "json" });
          await env.SITE.put("build:index",
            JSON.stringify({ day: today, cities: (p && p.cities) || [], next: null }),
            { expirationTtl: 86400 });
        }
        console.log(r.log.join("\n"));
      } catch (e) {
        /* A slice that throws must not be retried on the next tick. Before
         * this, a failing slice was reattempted every ten minutes and each
         * attempt read the whole listings table, which emptied the daily read
         * allowance within the hour. The position is advanced past it: one
         * bad slice costs eight cities their update for a day, which is far
         * better than costing every city its update. */
        await env.SITE.put("build:index", JSON.stringify({
          day: today, cities: (await env.SITE.get("build:index", { type: "json" }))?.cities || [],
          next: from + 1, lastError: String(e.message).slice(0, 200),
        }), { expirationTtl: 86400 });
        console.log(`slice from ${from} failed, skipping ahead: ${e.message}`);
        if (isLimitError(e)) throw e;
      }
    })().catch((e) => {
      if (isLimitError(e)) {
        console.log("daily limit reached; the build resumes tomorrow");
        return;
      }
      throw e;
    }));
  },

  async fetch(request, env) {
    calmD1(env.DB);
    const url = new URL(request.url);

    // report the failure rather than letting Cloudflare show a bare 1101
    try {
      if (url.pathname === "/run") {
        const from = +(url.searchParams.get("from") || 0);
        // its own address, so a slice can hand on to the next
        const self = `${url.origin}/run`;
        return json(await build(env, [], from, self));
      }
      if (url.pathname === "/backfill") {
        const before = url.searchParams.get("before") || "2026-09-01";
        return json(await backfill(env, before, {
          apply: url.searchParams.get("apply") === "1",
          method: url.searchParams.get("method") || "recompute",
        }));
      }
    } catch (err) {
      return json({ error: `${err.name}: ${err.message}`,
                    stack: String(err.stack || "").split("\n").slice(0, 4) }, 500);
    }

    // the site fetches its data through here
    if (url.pathname === "/repair") {
      try { return json({ fixed: await repairPrices(env) }); } catch (err) { return json({ error: String(err.message || err) }, 500); }
    }
    if (url.pathname === "/probe") {
      try { return await probeApi(url, env); } catch (err) { return json({ error: String(err.message || err) }, 500); }
    }
    if (url.pathname === "/opps") {
      if (request.method === "OPTIONS") return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "content-type" } });
      try { return await oppsApi(url, env, request); }
      catch (err) {
        return new Response(JSON.stringify({ error: String(err.message || err) }), { status: 500,
          headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" } });
      }
    }
    if (url.pathname === "/audit") {
      try { return await auditApi(url, env); } catch (err) { return json({ error: String(err.message || err) }, 500); }
    }
    if (url.pathname === "/hooddiag") {
      try { return await hoodDiag(url, env); } catch (err) { return json({ error: String(err.message || err) }, 500); }
    }
    if (url.pathname === "/ads") {
      try { return await adsApi(url, env); }
      catch (err) {
        return new Response(JSON.stringify({ error: String(err.message || err) }), { status: 500,
          headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" } });
      }
    }
    if (url.pathname.startsWith("/data/")) {
      const key = url.pathname.slice(1);
      const body = await env.SITE.get(key);
      if (!body) return new Response("not found", { status: 404 });
      return new Response(body, {
        headers: {
          "content-type": "application/json; charset=utf-8",
          /* One minute, not thirty. Thirty was set when the build ran
             hourly; it now runs every five minutes, so the site could sit
             half an hour behind its own data — the chart kept showing
             21 September while the database had 23. */
          "cache-control": "public, max-age=60, must-revalidate",
          "access-control-allow-origin": "*",
        },
      });
    }
    return json({ routes: ["/run — rebuild now", "/data/stats.json"] });
  },
};

async function auditApi(url, env) {
  if (url.searchParams.get("full") !== "1") {
    const st = (await env.SITE.get("data/stats.json", { type: "json" })) || {};
    const errs = (await env.SITE.get("build:errors", { type: "json" })) || {};
    const bi = (await env.SITE.get("build:index", { type: "json" })) || {};
    const cityRows = await env.DB.prepare(
      "SELECT city FROM scrape_state WHERE source='divar' GROUP BY city ORDER BY MIN(rowid)").all();
    const shown = new Map((st.cities || []).map((c) => [c.name, c]));
    const nowMs = Date.now();
    const by_city = cityRows.results.map(({ city }) => {
      const c = shown.get(city) || {};
      const age = c.built ? Math.round((nowMs - Date.parse(c.built)) / 36e5) : null;
      return { city, apartments: c.n ?? null, ads_read: c.rows ?? null, built: c.built || null,
               hours_since_built: age, newest_ad: c.newest || null, ...(errs[city] ? { error: errs[city] } : {}) };
    });
    const stale = by_city.filter((c) => c.hours_since_built == null || c.hours_since_built > 36).map((c) => c.city);
    return json({ at: new Date().toISOString(), cities: by_city.length, stale_over_36h: stale,
                  build_errors: errs, build_position: { day: bi.day, next: bi.next, lastError: bi.lastError || null },
                  by_city });
  }
  const ck = "audit:v2";
  if (url.searchParams.get("fresh") !== "1") {
    const hit = await env.SITE.get(ck);
    if (hit) return new Response(hit, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  }
  const st = await env.SITE.get("data/stats.json", { type: "json" }) || {};
  const errs = (await env.SITE.get("build:errors", { type: "json" })) || {};
  const shown = new Map((st.cities || []).map((c) => [c.name, c]));
  const cities = (await env.DB.prepare(
    "SELECT city FROM scrape_state WHERE source='divar' GROUP BY city ORDER BY MIN(rowid)").all()).results.map((r) => r.city);
  const out = [];
  for (const c of cities) {
    const r = await calm(() => env.DB.prepare(`
      SELECT COUNT(*) AS rows,
        SUM(removed_at IS NULL AND COALESCE(last_seen, substr(scraped_at, 1, 10)) >= date('now', '-21 days')) AS active,
        SUM(removed_at IS NULL AND COALESCE(last_seen, substr(scraped_at, 1, 10)) < date('now', '-21 days')) AS unseen_21d,
        SUM(removed_at IS NULL AND COALESCE(last_seen, substr(scraped_at, 1, 10)) < date('now', '-21 days') AND checked_at IS NULL) AS unseen_never_checked,
        SUM(removed_at >= date('now', '-30 days')) AS removed_30d,
        SUM(removed_at >= date('now', '-1 day')) AS removed_1d,
        SUM(first_posted_at IS NULL AND posted_at IS NULL) AS no_post_date,
        SUM(removed_at IS NULL AND (hood IS NULL OR hood = '')) AS no_hood,
        SUM(removed_at IS NULL AND price_m2 IS NULL) AS no_area,
        SUM(source = 'sheypoor') AS sheypoor,
        MAX(substr(COALESCE(last_seen, scraped_at), 1, 10)) AS last_seen_max,
        MAX(substr(posted_at, 1, 10)) AS newest_post
      FROM listings WHERE city = ? AND price_toman > 0
        AND COALESCE(last_seen, substr(scraped_at, 1, 10)) >= '2026-07-01'`).bind(c).first());
    const s = shown.get(c) || {};
    out.push({ city: c, ...r, site_apartments: s.n ?? null, site_built: s.built || null,
      ...(errs[c] ? { build_error: errs[c] } : {}) });
    await pause(150);
  }
  out.sort((a, b) => (b.unseen_never_checked || 0) - (a.unseen_never_checked || 0));
  const tot = (k) => out.reduce((t, x) => t + (x[k] || 0), 0);
  const body = JSON.stringify({ at: new Date().toISOString(), cities: out.length,
    totals: { rows: tot("rows"), active: tot("active"), unseen_21d: tot("unseen_21d"),
      unseen_never_checked: tot("unseen_never_checked"), removed_30d: tot("removed_30d"), removed_1d: tot("removed_1d"),
      no_post_date: tot("no_post_date"), no_hood: tot("no_hood"), no_area: tot("no_area") },
    build_errors: errs, by_city: out }, null, 1);
  await env.SITE.put(ck, body, { expirationTtl: 21600 });
  return new Response(body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

async function hoodDiag(url, env) {
  const city = url.searchParams.get("city") || "تهران";
  const q = url.searchParams.get("hood") || "";
  const kind = url.searchParams.get("kind") || "apartment";
  if (!q) return json({ error: "hood missing" }, 400);
  const ck = `diag3:${city}:${q}:${kind}`;
  const hit = await env.SITE.get(ck);
  if (hit) return new Response(hit, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  const { results } = await calm(() => env.DB.prepare(`
    SELECT source, source_id, hood, substr(title, 1, 60) AS title, price_toman, area_m2, price_m2,
           posted_at, first_posted_at, last_seen, scraped_at, removed_at, checked_at, price_changed_at, dedupe_key
    FROM listings
    WHERE city = ? AND hood LIKE ? AND COALESCE(kind, 'apartment') = ? AND price_toman > 0`)
    .bind(city, `%${q}%`, kind).all());
  const today = new Date().toISOString().slice(0, 10);
  const activeFrom = new Date(Date.now() - ACTIVE_DAYS * 864e5).toISOString().slice(0, 10);
  const nowK = jKey(today);
  const b = +(url.searchParams.get("b") || nowK - 1), a = +(url.searchParams.get("a") || b - 1);
  const lab = (k) => `${Math.floor(k / 12)}-${(k % 12) + 1}`;
  const med = (xs) => { const v = xs.filter((x) => x > 0).sort((x, y) => x - y); return v.length ? Math.round(v[Math.floor(v.length / 2)] / 1e5) / 10 : null; };
  const ads = results.map((r) => {
    const seen = String(r.last_seen || r.scraped_at || "").slice(0, 10);
    const start = startOf({ first_posted: r.first_posted_at, posted_at: r.posted_at, seen });
    const sK = start ? jKey(start) : null;
    const eK = r.removed_at ? jKey(r.removed_at) : !seen || seen >= activeFrom ? nowK : jKey(seen);
    const why = r.removed_at ? "removed" : !seen || seen >= activeFrom ? "active" : "not_seen_21d";
    return { ...r, seen, sK, eK, why };
  });
  const on = (x, k) => x.sK != null && x.sK <= k && x.eK >= k;
  const inA = ads.filter((x) => on(x, a)), inB = ads.filter((x) => on(x, b));
  const left = inA.filter((x) => !on(x, b)), stayed = inA.filter((x) => on(x, b)), fresh = inB.filter((x) => !on(x, a));
  const tally = (xs, f) => xs.reduce((o, x) => { const k = f(x); o[k] = (o[k] || 0) + 1; return o; }, {});
  const keyCount = tally(ads.filter((x) => x.dedupe_key), (x) => x.dedupe_key);
  const out = {
    city, hood_like: q, kind, months: { a: lab(a), b: lab(b) }, rows: ads.length,
    hoods: tally(ads, (x) => x.hood),
    no_post_date: ads.filter((x) => !x.first_posted_at && !x.posted_at).length,
    no_post_date_last_seen_month: tally(ads.filter((x) => !x.first_posted_at && !x.posted_at), (x) => x.seen ? lab(jKey(x.seen)) : "none"),
    month_a: { n: inA.length, median: med(inA.map((x) => x.price_m2)), by_source: tally(inA, (x) => x.source) },
    month_b: { n: inB.length, median: med(inB.map((x) => x.price_m2)), by_source: tally(inB, (x) => x.source) },
    left_after_a: { n: left.length, median: med(left.map((x) => x.price_m2)), by_source: tally(left, (x) => x.source),
      reason: tally(left, (x) => x.why), last_seen_day: tally(left, (x) => x.seen),
      checked: left.filter((x) => x.checked_at).length, posted_month: tally(left, (x) => lab(x.sK)) },
    stayed: { n: stayed.length, median: med(stayed.map((x) => x.price_m2)) },
    new_in_b: { n: fresh.length, median: med(fresh.map((x) => x.price_m2)), by_source: tally(fresh, (x) => x.source) },
    duplicate_keys: Object.values(keyCount).filter((n) => n > 1).length,
    sample_left: left.sort((x, y) => (x.price_m2 || 0) - (y.price_m2 || 0)).slice(0, 15).map((x) => ({
      src: x.source, id: x.source_id, t: x.title, toman_m: Math.round(x.price_toman / 1e6), m2: x.area_m2,
      ppm_m: x.price_m2 ? Math.round(x.price_m2 / 1e5) / 10 : null, posted: x.posted_at, first: x.first_posted_at,
      seen: x.seen, removed: x.removed_at, checked: x.checked_at })),
  };
  const body = JSON.stringify(out, null, 1);
  await env.SITE.put(ck, body, { expirationTtl: 1800 });
  return new Response(body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

function json(o, status = 200) {
  return new Response(JSON.stringify(o, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
