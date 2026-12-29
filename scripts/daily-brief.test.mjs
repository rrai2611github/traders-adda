import test from "node:test";
import assert from "node:assert/strict";
import { buildDailyBrief, formatDailyBriefText } from "../src/lib/screen/dailyBrief.ts";
import { buildPreOpenEmail } from "../src/lib/alerts/preOpenEmailFormat.ts";
import { highlightPicks } from "../src/lib/screen/topPicks.ts";

const now = Date.parse("2026-12-28T09:00:00+05:30");

const brief = (overrides = {}) => ({
  generatedAt: now,
  sessionLabel: "Fri, 24 Dec",
  bias: {
    key: "mild-up",
    label: "Mildly positive start",
    score: 0.31,
    summary: "Derived opening bias.",
    components: [],
  },
  cues: [
    { title: "US overnight", source: "Last completed US session.", lines: [{ label: "S&P 500", value: "6,700.00", changePercent: 0.7, inverseTone: false }] },
    { title: "Commodities", source: "Front-month futures.", lines: [{ label: "Brent crude", value: "$88.50/bbl", changePercent: -1.2, inverseTone: true }] },
    { title: "Currency", source: "", lines: [{ label: "USD/INR", value: "89.90", changePercent: -0.2, inverseTone: true }] },
  ],
  levels: [
    { key: "nifty", label: "Nifty 50", close: 25280, changePercent: 0.7, pivot: 25200, support1: 25100, support2: 24950, resistance1: 25380, resistance2: 25500, zone: "25,100 – 25,400" },
    { key: "sensex", label: "Sensex", close: 82900, changePercent: 0.6, pivot: 82700, support1: 82400, support2: 82000, resistance1: 83100, resistance2: 83400, zone: "82,400 – 83,100" },
    { key: "banknifty", label: "Bank Nifty", close: 63115, changePercent: 0.7, pivot: 62900, support1: 62600, support2: 62200, resistance1: 63400, resistance2: 63700, zone: "62,600 – 63,400" },
  ],
  ideas: [],
  unavailable: [],
  ...overrides,
});

const table = (rows = []) => ({
  brand: "Traders Adda",
  day: "Mon, 28 Dec 2026",
  scanned: 2300,
  breadth: 52,
  healthy: true,
  summary: "1 Buy-ready idea.",
  rows,
  watch: [],
  empty: [],
  footer: ["Scanned on the completed session."],
});

const outlook = {
  label: "Bullish",
  score: 2,
  maxScore: 6,
  conviction: "low",
  summary: "Overnight cues are supportive, breadth is neutral.",
  gift: null,
  drivers: [],
  indexes: [],
};

test("the daily brief follows the broker sheet's section order in HTML and text", () => {
  const sheet = buildDailyBrief({
    brief: brief(),
    outlook,
    headlines: [{ title: "RBI holds repo rate", link: "https://example.com/rbi", source: "Mint", publishedAt: now - 3600_000 }],
    actionable: [{ symbol: "MENONBE", status: "Buy ready", price: 372.7 }],
    sectorHeat: [{ sector: "IT", changePercent: 1.2, above50Percent: 72, advancing: 9, total: 10 }],
    resultsToday: ["TCS", "INFY"],
    generatedAt: now,
  });
  assert.equal(sheet.snapshot.length, 3);
  assert.equal(sheet.snapshot[0].label, "Nifty 50");
  assert.deepEqual(sheet.sectorOutlook.map((s) => s.sector), ["IT"]);
  assert.match(sheet.focusBullets.join(" "), /Results today \(NSE board meetings\): TCS, INFY/);
  assert.match(sheet.focusBullets.join(" "), /Largest overnight move among tracked cues: Brent crude \$88\.50\/bbl \(−1\.20%\)/);
  assert.match(sheet.institutionalLine, /no reliable free feed/);

  const text = formatDailyBriefText(sheet);
  const order = [
    "MARKET SNAPSHOT (PREVIOUS CLOSE)",
    "GLOBAL MARKETS (OVERNIGHT)",
    "COMMODITIES & CURRENCY",
    "FOCUS AT A GLANCE",
    "ACTIONABLE",
    "TECHNICAL VIEW — KEY LEVELS",
    "SECTOR-WISE OUTLOOK",
    "INSTITUTIONAL ACTIVITY (CASH)",
    "MARKET OUTLOOK TODAY",
  ];
  let last = -1;
  for (const heading of order) {
    const at = text.indexOf(heading);
    assert.ok(at > last, `${heading} must follow the previous section (found at ${at}, previous ${last})`);
    last = at;
  }
  assert.match(text, /MENONBE · Buy ready · ₹372\.7/);
  assert.match(text, /R2 25,500 \/ R1 25,380 \/ Pivot 25,200/);
  assert.match(text, /IT: \+1\.20% avg move · 9\/10 advancing/);
  assert.match(text, /Not included here: FII\/DII cash flows/);
});

test("the pre-open email opens with the broker-style Daily Market Brief, then the research detail", () => {
  const row = {
    n: 1, source: "Range breakout", symbol: "MENONBE", name: "Menon Bearings", close: 372.7, changePercent: 2.1,
    status: "buy", statusLabel: "Buy ready", note: "Auto", entry: 375, buyZoneHigh: 380, stop: 356, riskPercent: 5.1,
    target1: 410, target2: 440, rs: 99, score: 14,
  };
  const { html, text } = buildPreOpenEmail(
    brief(),
    table([row]),
    "Selective",
    now,
    null,
    outlook,
    null,
    null,
    null,
    [{ title: "RBI holds repo rate", link: "https://example.com/rbi", source: "Mint", publishedAt: now - 3600_000 }],
    {
      sectorHeat: [{ sector: "IT", changePercent: 1.2, above50Percent: 72, advancing: 9, total: 10 }],
      resultsToday: ["TCS"],
    },
  );
  assert.match(html, /DAILY MARKET BRIEF/);
  assert.match(html, /Monday, 28 December 2026/);
  assert.match(html, /Market snapshot \(previous close\)/);
  assert.match(html, /Global markets \(overnight\)/);
  assert.match(html, /Commodities &amp; currency/);
  assert.match(html, /Focus at a glance/);
  assert.match(html, /Actionable/);
  assert.match(html, /Technical view — key levels/);
  assert.match(html, /Sector-wise outlook/);
  assert.match(html, /Institutional activity \(cash\)/);
  assert.match(html, /Market outlook today/);
  assert.match(html, /MENONBE/);
  assert.match(html, /9\/10 up · 72% &gt;50D/);
  assert.match(html, /Results today \(NSE board meetings\): TCS/);
  assert.match(html, /Traders Adda research detail/);
  assert.ok(html.indexOf("DAILY MARKET BRIEF") < html.indexOf("Traders Adda research detail"));
  assert.ok(html.indexOf("Market snapshot (previous close)") < html.indexOf("Institutional activity (cash)"));
  assert.match(text, /── DAILY MARKET BRIEF ──/);
  assert.match(text, /── TRADERS ADDA RESEARCH DETAIL ──/);
  assert.ok(text.indexOf("MARKET SNAPSHOT (PREVIOUS CLOSE)") < text.indexOf("MARKET OUTLOOK TODAY"));
  assert.doesNotMatch(html + text, /FII bought|FII sold|DII bought|DII sold|IPO Listing:|21,?000 CR/);
});

test("on a no-buy day the brief's actionable card says watchlist day without inventing names", () => {
  const sheet = buildDailyBrief({ brief: brief(), outlook, actionable: [], generatedAt: now });
  assert.equal(sheet.actionable.length, 0);
  assert.match(sheet.focusBullets.join(" "), /no Buy-ready idea/);
  const { html } = buildPreOpenEmail(brief(), table([]), "Risk-off", now, null, outlook);
  assert.match(html, /No Buy-ready idea on the last completed close — watchlist day/);
});

test("the brief's Actionable card shows the same highlighted Top Picks as the login screen", () => {
  const analysis = { verdict: "buy", status: "Buy now", headline: "", why: [], watchOut: [], plan: null, checklist: [], chips: [], flags: [] };
  const pick = (symbol, tag, price) => ({ symbol, name: symbol, sector: null, tag, rs: 95, price, ext: 1.2, analysis });
  const topPicks = {
    breadth50: 38,
    size: { key: "paper", label: "Paper trade only", detail: "" },
    picks: [
      pick("MENONBE", "broke", 370),
      pick("AEGISLOG", "broke", 1549.9),
      pick("HONASA", "broke", 573.1),
      pick("SAMBHV", "broke", 182.28),
      pick("ASTRAMICRO", "broke", 1880.4),
      pick("FORCEMOT", "broke", 26450),
      pick("WAIT1", "watch", 100),
      pick("WAIT2", "extended", 200),
    ],
  };
  const { html, text } = buildPreOpenEmail(brief(), table([]), "Cautious", now, null, outlook, null, topPicks);
  const actionableSection = text.slice(text.indexOf("ACTIONABLE"), text.indexOf("TECHNICAL VIEW"));
  for (const symbol of ["MENONBE", "AEGISLOG", "HONASA", "SAMBHV", "ASTRAMICRO", "FORCEMOT"]) {
    assert.match(actionableSection, new RegExp(symbol));
  }
  assert.match(actionableSection, /Just broke out/);
  assert.match(actionableSection, /₹1,549\.9/);
  assert.doesNotMatch(actionableSection, /WAIT1|WAIT2/);
  assert.match(html, /Actionable \(rule-based research, not broker triggers\): MENONBE, AEGISLOG, HONASA, SAMBHV, ASTRAMICRO and 1 more/);
  assert.equal(highlightPicks(topPicks.picks).map((p) => p.symbol).length, 6);
  assert.equal(highlightPicks([pick("W1", "watch", 1), pick("W2", "extended", 2)], 10).length, 2);
});

test("HTML escaping applies to actionable names, headlines and sector names", () => {
  const { html } = buildPreOpenEmail(
    brief(),
    table([]),
    "",
    now,
    null,
    outlook,
    null,
    null,
    null,
    [{ title: "RBI <holds> repo", link: "https://example.com/?a=1&b=2", source: "Mint", publishedAt: now }],
    { sectorHeat: [{ sector: "Oil & <Gas>", changePercent: 1, above50Percent: 50, advancing: 3, total: 6 }], resultsToday: ["TCS"] },
  );
  assert.match(html, /RBI &lt;holds&gt; repo/);
  assert.match(html, /https:\/\/example\.com\/\?a=1&amp;b=2/);
  assert.match(html, /Oil &amp; &lt;Gas&gt;/);
  assert.doesNotMatch(html, /<holds>/);
});
