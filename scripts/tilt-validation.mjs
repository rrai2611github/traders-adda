/**
 * Reproducible check of whether the Positives/Negatives tilt carries information on Traders Adda's own history.
 *
 * Run: node scripts/tilt-validation.mjs
 * Needs local .cache/history10y (daily candles; not committed). Node 22+ for TypeScript stripping.
 *
 * Method: every 5th session over the last 1,000 sessions (200 dates), among stocks with ≥ 320 saved sessions and
 * median daily traded value ≥ ₹1 Cr over the prior 50 sessions. Tilt is computed from candles up to that day's close
 * only, with a point-in-time 1–99 RS rank; outcomes are the next 20 and 60-session returns minus the same-day median
 * stock (excess). Same excess-return definition as the Setup Lab.
 *
 * Limits: today's listed stocks only (survivorship), ~4 years mostly in one regime, overlapping outcomes (divide the
 * reported t-statistics by ~2 at 20 sessions and ~3.5 at 60), entry at the signal close, no costs. A modest
 * descriptive tilt is not a buy signal and does not change our RS or Stage rules.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");
const { prosAndCons } = await import(pathToFileURL(`${ROOT}/src/lib/screen/prosCons.ts`).href);
const IST = 19_800_000;
const day = (t) => new Date(t + IST).toISOString().slice(0, 10);
const historyDir = `${ROOT}/.cache/history10y`;

const files = readdirSync(historyDir).filter((f) => f.endsWith(".json"));
const data = new Map();
const dateCount = new Map();
for (const f of files) {
  const j = JSON.parse(readFileSync(`${historyDir}/${f}`, "utf8"));
  if (!Array.isArray(j.c)) continue;
  const c = j.c.filter((x) => x[4] > 0).map((x) => ({ t: x[0], open: x[1], high: x[2], low: x[3], close: x[4], volume: x[5] ?? 0 }));
  if (c.length < 320) continue;
  const idx = new Map(c.map((x, i) => [day(x.t), i]));
  data.set(decodeURIComponent(f.replace(".json", "")), { c, idx });
  for (const d of idx.keys()) dateCount.set(d, (dateCount.get(d) ?? 0) + 1);
}
const max = Math.max(...dateCount.values());
const cal = [...dateCount].filter(([, n]) => n >= max * 0.5).map(([d]) => d).sort();
const STEP = 5, SPAN = 1000, H1 = 20, H2 = 60;
const sampled = cal.slice(cal.length - SPAN - H2, cal.length - H2).filter((_, k) => k % STEP === 0);
console.log("stocks", data.size, "calendar", cal.length, "sampled dates", sampled.length, sampled[0], "->", sampled.at(-1));

const perf = (c, i) => {
  let sc = 0, w = 0;
  for (const [n, wt] of [[63, .4], [126, .2], [189, .2], [252, .2]]) {
    if (i < n) continue;
    const p = c[i - n].close;
    if (p <= 0) continue;
    sc += (c[i].close / p - 1) * wt;
    w += wt;
  }
  return w ? (sc / w) * 100 : null;
};

const pre = [];
const bySymbol = new Map();
for (const [sym, { c, idx }] of data) {
  const mine = [];
  for (const d of sampled) {
    const i = idx.get(d);
    if (i == null || i < 260 || i + H2 >= c.length) continue;
    const win = c.slice(Math.max(0, i - 749), i + 1);
    const tv = win.slice(-50).map((x) => (x.close * x.volume) / 1e7).sort((a, b) => a - b)[25];
    if (!(tv >= 1)) continue;
    const sc = perf(c, i);
    if (sc == null) continue;
    const entry = { d, sym, i, sc, f20: c[i + H1].close / c[i].close - 1, f60: c[i + H2].close / c[i].close - 1, rs: null };
    pre.push(entry);
    mine.push(entry);
  }
  if (mine.length) bySymbol.set(sym, { c, mine });
}
const grp = new Map();
for (const r of pre) (grp.get(r.d) ?? grp.set(r.d, []).get(r.d)).push(r);
for (const [, l] of grp) {
  const o = [...l].sort((x, y) => x.sc - y.sc);
  o.forEach((r, k) => { r.rs = Math.max(1, Math.min(99, Math.round(1 + (k / (o.length - 1)) * 98))); });
}

const rows = [];
for (const { c, mine } of bySymbol.values()) {
  for (const r of mine) {
    const win = c.slice(Math.max(0, r.i - 749), r.i + 1);
    const a0 = prosAndCons({ candles: win });
    const a1 = prosAndCons({ candles: win, rs: r.rs });
    if (!a0 || !a1) continue;
    rows.push({ d: r.d, rs: r.rs, tilt0: a0.tilt, tilt: a1.tilt, p: a1.positives.length, n: a1.negatives.length, f20: r.f20, f60: r.f60 });
  }
}
console.log("rows", rows.length);

const med = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const byDate = new Map();
for (const r of rows) (byDate.get(r.d) ?? byDate.set(r.d, []).get(r.d)).push(r);
for (const [, l] of byDate) {
  const m20 = med(l.map((x) => x.f20)), m60 = med(l.map((x) => x.f60));
  for (const r of l) { r.e20 = r.f20 - m20; r.e60 = r.f60 - m60; }
}
const stat = (l, k) => l.length < 30 ? null : {
  n: l.length,
  win: +(100 * l.filter((x) => x[k] > 0).length / l.length).toFixed(1),
  median: +(100 * med(l.map((x) => x[k]))).toFixed(2),
  mean: +(100 * l.reduce((s, x) => s + x[k], 0) / l.length).toFixed(2),
};
const buckets = [
  ["Tilt 70 to 100 (RS included)", (r) => r.tilt >= 70],
  ["Tilt 35 to 69 (RS included)", (r) => r.tilt >= 35 && r.tilt < 70],
  ["Tilt 12 to 34", (r) => r.tilt >= 12 && r.tilt < 35],
  ["Tilt -11 to 11", (r) => r.tilt > -12 && r.tilt < 12],
  ["Tilt -34 to -12", (r) => r.tilt <= -12 && r.tilt > -35],
  ["Tilt -100 to -35", (r) => r.tilt <= -35],
  ["Tilt 70+ WITHOUT RS", (r) => r.tilt0 >= 70],
  ["At most 2 negatives (RS included)", (r) => r.n <= 2],
  ["BASELINE: RS 70+ only", (r) => r.rs >= 70],
  ["BASELINE: RS 85+ only", (r) => r.rs >= 85],
  ["Tilt 70+ AND RS 70+", (r) => r.tilt >= 70 && r.rs >= 70],
  ["Tilt 70+ but RS under 70", (r) => r.tilt >= 70 && r.rs < 70],
  ["RS 70+ but tilt under 70", (r) => r.rs >= 70 && r.tilt < 70],
  ["RS 70+ and tilt under 12", (r) => r.rs >= 70 && r.tilt < 12],
  ["All stock-days", () => true],
];
const mid = sampled[Math.floor(sampled.length / 2)];
const out = buckets.map(([name, fn]) => {
  const l = rows.filter(fn);
  return { name, e20: stat(l, "e20"), e60: stat(l, "e60"), firstHalf: stat(l.filter((r) => r.d < mid), "e20"), secondHalf: stat(l.filter((r) => r.d >= mid), "e20") };
});
const ranks = (v) => {
  const o = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
  const r = new Array(v.length);
  o.forEach(([, i], k) => { r[i] = k; });
  return r;
};
const sp = (x, y) => {
  const a = ranks(x), b = ranks(y), m = (a.length - 1) / 2;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < a.length; i++) {
    sxy += (a[i] - m) * (b[i] - m);
    sxx += (a[i] - m) ** 2;
    syy += (b[i] - m) ** 2;
  }
  return sxy / Math.sqrt(sxx * syy);
};
const ic = (k, f = "tilt") => {
  const v = [];
  for (const [, l] of byDate) if (l.length >= 100) v.push(sp(l.map((x) => x[f]), l.map((x) => x[k])));
  const mean = v.reduce((s, x) => s + x, 0) / v.length;
  const sd = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / (v.length - 1));
  return { dates: v.length, mean: +mean.toFixed(3), naiveTStat: +(mean / (sd / Math.sqrt(v.length))).toFixed(2), positiveDates: +(100 * v.filter((x) => x > 0).length / v.length).toFixed(0) };
};
const res = {
  stocks: data.size, rows: rows.length, dates: sampled.length, from: sampled[0], to: sampled.at(-1), mid,
  buckets: out,
  ic20: ic("e20"), ic60: ic("e60"), ic20NoRs: ic("e20", "tilt0"), ic60NoRs: ic("e60", "tilt0"),
  ic20Rs: ic("e20", "rs"), ic60Rs: ic("e60", "rs"),
};
console.log(JSON.stringify(res, null, 1));
if (process.env.SP) writeFileSync(`${process.env.SP}/tilt-study-traders-adda.json`, JSON.stringify(res, null, 1));
