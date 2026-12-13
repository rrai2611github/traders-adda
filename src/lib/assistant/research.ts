import type { StockMetrics } from "../screen/metrics.ts";
import type { Candle, Quote } from "../market/types.ts";
import type { AnalysedPick } from "../screen/topPicksResults.ts";
import { quoteSourceLabel } from "../market/quoteQuality.ts";
import { dataFreshness } from "../market/freshness.ts";
import { setupStatus } from "../screen/setupGate.ts";
import { quickRows } from "../screen/quickRead.ts";
import { buildChecklist, type CheckState } from "../screen/checklist.ts";
import { buildTradePlan, measurePlanInputs } from "../screen/tradePlan.ts";

export const QUESTIONS = ["Summarize this stock setup", "Is this stock bullish or bearish?", "What are its main risks?", "Is it extended or late?", "Is it buy-ready?", "What changed since last close?", "Show entry, stop and exit", "Why is it on radar?", "Compare these stocks", "How is the market / breadth gate?"] as const;
export const RESEARCH_INTENTS = ["analysis", "sentiment", "decision", "price", "volume", "setup", "risks", "levels", "readiness", "changes", "compare", "education", "radar", "market", "strategy", "performance", "operations", "features"] as const;
export type ResearchIntent = typeof RESEARCH_INTENTS[number];
export const APPLICATION_INTENTS: ResearchIntent[] = ["radar", "market", "strategy", "performance", "operations", "features"];
export interface ResearchAnswer {
  title: string;
  summary: string;
  symbols: string[];
  readAt: number;
  sections: Array<{ title: string; lines: string[] }>;
  stocks: StockResearch[];
  sources: Array<{ label: string; href: string }>;
  focus: ResearchIntent;
}
export interface StockResearch {
  symbol: string;
  name: string;
  session: string | null;
  source: string;
  fetchedAt: number | null;
  quoteAt: number | null;
  status: string;
  outlook: { label: "Bullish" | "Bearish" | "Mixed / neutral" | "Insufficient data"; explanation: string };
  metrics: Array<{ label: string; value: string }>;
  evidence: string[];
  risks: string[];
  levels: string[];
  missing: string[];
  /** The same trade-checklist rules the drawer shows, computed from the same metrics. */
  checklist: {
    verdict: "ready" | "partly" | "not-yet";
    headline: string;
    items: Array<{ key: string; label: string; state: CheckState; detail: string }>;
  } | null;
  /** Price, trend and volume versus the previous close and the stock's own averages. */
  changeNotes: string[];
}

export function researchIntent(message: string, stockContext = false): ResearchIntent | null {
  const text = message.toLowerCase().trim();
  if (/\b(execute|automate|guarantee|guaranteed|predict|prediction|forecast|holdings|news|fundamentals)\b|place.{0,25}order|send.{0,25}order|my portfolio/.test(text)) return null;
  if (stockContext && /compar\w* (to|with|against) (the )?(market|nifty|benchmark)/.test(text)) return "analysis";
  if (stockContext && /compare|\bvs\b|versus/.test(text)) return "compare";
  if (stockContext && /buy.?ready|ready (to buy|for a buy)|checklist|what.{0,30}(missing|stopping|prevent)|why.{0,30}not (buy|ready|in (the )?top picks)|pass(es|ing)? (the )?(buy )?checks/.test(text)) return "readiness";
  if (stockContext && /\bwhat (has |have )?changed|\bchanges? since (the )?(last|previous)|since (the )?(last|previous) (close|session)|today.?s (move|change)/.test(text)) return "changes";
  if (/bullish|bearish|sentiment|positive or negative|uptrend|downtrend/.test(text)) return "sentiment";
  if (stockContext && /relative strength|\brs\b/.test(text) && /explain|what|meaning/.test(text)) return "education";
  if (/extended|late|too late|chasing|overextended|stretched/.test(text)) return "risks";
  if (/data.{0,20}(fresh|stale|old|recent|updated|live|reliable)|fresh data|is.{0,20}data/.test(text)) return stockContext ? "analysis" : "operations";
  if (/can i buy|should i buy|good (time|stock|buy)|worth buying|buy or sell|should i sell|should i hold|entry\b/.test(text)) return "decision";
  if (/support|resistance|stop.?loss|target|invalidat|exit\b/.test(text)) return "levels";
  if (stockContext && /risk|caution|warning|watch out|red flag/.test(text)) return "risks";
  if (stockContext && /volume|liquidity|turnover/.test(text)) return "volume";
  if (stockContext && /\bprice\b|\bcmp\b|\bltp\b/.test(text)) return "price";
  if (/why.{0,50}(radar|top picks|shortlist|picked|selected)|on radar/.test(text)) return "setup";
  if (/summari[sz]e|summary|quick (view|read|take)|overview|explain this stock|tell me about this stock/.test(text)) return "analysis";
  if (stockContext && /trend|doing|outlook|view|strong|weak|momentum|analy[sz]e|analysis|tell me about|what about|setup/.test(text)) return "analysis";
  if (/why.{0,40}\bin top picks/.test(text)) return "setup";
  if (/radar|shortlist|watchlist|watch list|top picks|which.{0,45}stocks?\b|best.{0,25}stocks?\b|stocks?.{0,30}(watch|track|monitor)/.test(text)) return "radar";
  if (/email|fyers|quota|login|engine|order mode|kill switch|not working|application working|system status|data fresh|application status|app working|paper trading.{0,35}(start|stop|running|work)|why.{0,30}paper/.test(text)) return "operations";
  if (/performance|paper results|profit|backtest|capital|money used|\bpnl\b|p&l|winning|win rate|trading results/.test(text)) return "performance";
  if (/strategy|strategies|trading rules|stop.loss rule/.test(text)) return "strategy";
  if (/market|breadth|gate\b/.test(text)) return "market";
  if (/application|features|scanners|what can you|help|what can i ask/.test(text)) return "features";
  if (/relative strength|\brs\b/.test(text) && /explain|what|meaning/.test(text)) return "education";
  if (/compare|\bvs\b|versus/.test(text)) return "compare";
  if (/risk|caution|warning/.test(text)) return "risks";
  if (/volume|liquidity|turnover/.test(text)) return "volume";
  if (/\bprice\b|\bcmp\b|\bltp\b/.test(text)) return "price";
  if (/level|stop|target|invalidat|exit/.test(text)) return "levels";
  if (/setup|qualif|top picks|why/.test(text)) return "setup";
  if (/analy[sz]e|analysis|research|trend|tell me about/.test(text)) return "analysis";
  return null;
}

/** Only inherit an app topic for explicit follow-ups, not unrelated unsupported questions. */
export function resolveResearchIntent(message: string, context?: ResearchIntent, stockContext = false): ResearchIntent | null {
  const direct = researchIntent(message, stockContext);
  const prompt = message.trim();
  if (context && !APPLICATION_INTENTS.includes(context) && /^(why|explain|tell me more|more details|what about (it|this|that))[\s?!.]*$/i.test(prompt)) return context;
  if (context && !APPLICATION_INTENTS.includes(context) && /^(summari[sz]e|summary|and risks|main risks|entry|stop|exit|is it extended|too late|is it buy.?ready|checklist|what changed|why not)\b/i.test(prompt)) return direct ?? context;
  if (context && APPLICATION_INTENTS.includes(context) && /^(why (these|those|them|this shortlist)|explain (these|those|that|the shortlist)|tell me more|more details|what about (these|those|them)|show risks|which ones|what should i do next)\b/i.test(message.trim()) &&
    (direct === null || direct === "setup" || direct === "risks") &&
    !/\b(news|fundamentals|predict|guarantee|order|holdings)\b/i.test(message)) return context;
  return direct;
}

export function mentionedStocks(message: string, instruments: ReadonlyArray<{ symbol: string; name: string }>): string[] {
  const text = message.toUpperCase();
  const tokens = [...text.matchAll(/[A-Z0-9&]+(?:[.-][A-Z0-9&]+)*/g)];
  const common = new Set(["RS", "IT", "A", "I", "THE", "THIS", "ALL", "AND", "YES", "MORE"]);
  const matches: Array<{ symbol: string; start: number; end: number }> = [];
  for (const instrument of instruments) {
    if (!common.has(instrument.symbol)) {
      for (const token of tokens.filter((t) => t[0] === instrument.symbol)) {
        matches.push({ symbol: instrument.symbol, start: token.index, end: token.index + token[0].length });
      }
    }
    if (instrument.name.length < 4 || common.has(instrument.name.toUpperCase())) continue;
    const company = instrument.name.replace(/\s+(limited|ltd\.?)$/i, "").trim();
    const name = company.toUpperCase().split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
    for (const match of text.matchAll(new RegExp(`(?:^|[^A-Z0-9&])(${name})(?=$|[^A-Z0-9&])`, "g"))) {
      const end = match.index + match[0].length;
      matches.push({ symbol: instrument.symbol, start: end - match[1].length, end });
    }
  }
  // "Bank of India" inside "State Bank of India" is not a second selected stock.
  return [...new Set(matches.filter((match) => !matches.some((other) =>
    other.start <= match.start && other.end >= match.end && other.end - other.start > match.end - match.start
  )).sort((a, b) => a.start - b.start).map((match) => match.symbol))];
}

const pct = (n: number | null | undefined) => n == null ? "Not available" : `${n.toFixed(1)}%`;
const price = (n: number | null | undefined) => n == null ? "Not available" : `INR ${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export function stockResearch(input: {
  symbol: string; name: string; metrics: StockMetrics | null; quote: Quote | null;
  lastDay: string | null; pick: AnalysedPick | null; picksAvailable: boolean;
  warnings: string[]; breadth: number | null; now: number; candles?: Candle[];
}): StockResearch {
  const { metrics: m, quote: q, pick, now } = input;
  const fresh = dataFreshness({ lastCandleDay: input.lastDay, refreshedDay: null, now });
  const gate = setupStatus(input.breadth);
  const missing = [];
  if (!m) missing.push("Validated scan metrics unavailable or history too short.");
  if (!q) missing.push("No quote available in this snapshot.");
  if (!input.picksAvailable) missing.push("Top Picks source is not ready; membership and setup levels cannot be verified.");
  missing.push("This local version does not retrieve news, announcements, earnings calendars or fundamentals.");
  const limited = fresh.state === "stale" || input.warnings.length > 0 || !m || q?.source === "mock";
  const validTrends = m?.vs50 != null && Number.isFinite(m.vs50) && m.vs200 != null && Number.isFinite(m.vs200);
  const trend = validTrends ? quickRows({ vs50: m.vs50, vs200: m.vs200, rs: m.rs, paScore: null, rvol: m.volumeRatio, fromHigh: m.fromHigh, riskFlags: null })[0] : null;
  const outlook: StockResearch["outlook"] = limited || !trend ? {
    label: "Insufficient data", explanation: "A current bullish/bearish view is withheld because validated, fresh 50/200-day trend data is unavailable or limited.",
  } : {
    label: trend.rating === "Up" ? "Bullish" : trend.rating === "Down" ? "Bearish" : "Mixed / neutral",
    explanation: `${trend.note} This describes the daily-price trend, not an intraday forecast, guaranteed return or trade signal.`,
  };
  const evidence = [
    m?.vs50 == null ? "50-day trend unavailable." : `Price is ${Math.abs(m.vs50).toFixed(1)}% ${m.vs50 >= 0 ? "above" : "below"} its 50-day average.`,
    m?.vs200 == null ? "200-day trend unavailable." : `Price is ${Math.abs(m.vs200).toFixed(1)}% ${m.vs200 >= 0 ? "above" : "below"} its 200-day average.`,
    m ? `Trading liquidity floor: ${m.passesFloor ? "passes" : "does not pass"}.` : "Liquidity cannot be verified.",
    pick ? `Current Top Picks tag: ${pick.tag}. Screens: ${pick.screens.join(", ") || "not recorded"}.` :
      input.picksAvailable ? "Not in the current Top Picks list. Absence alone is not a sell signal." : "Top Picks membership unavailable.",
    gate.reason,
  ];
  const risks = [...input.warnings];
  if (fresh.state === "stale") risks.push(fresh.message);
  if (!gate.allowed) risks.push("Breadth gate does not permit new tested-strategy entries.");
  if (m && !m.passesFloor) risks.push("Fails trading liquidity/series checks.");
  if (m?.vs50 != null && m.vs50 < 0) risks.push("Below the 50-day average; this is the tested strategy's exit condition for an existing holding, not an instruction to sell.");
  if (m?.vs50 != null && m.vs50 > 25) risks.push("More than 25% above the 50-day average: extended price context.");
  if (q?.tradeTimestamp === null) risks.push("Quote trade-time freshness unverified; fetch time is not an exchange tick.");
  if (q?.source === "mock") risks.push("Simulated prices are not market evidence.");

  // The same rules as the drawer's trade checklist, with the 2 x ATR stop used only to judge whether normal swings fit a 12% stop.
  const planInputs = input.candles?.length ? measurePlanInputs(input.candles) : null;
  const swingPlan = planInputs ? buildTradePlan(planInputs) : null;
  const checklist = m ? buildChecklist({ breadth50: input.breadth, values: m, stopPercent: swingPlan?.stopPercent ?? null }) : null;
  const currentPrice = q?.ltp ?? m?.price ?? null;
  const changePercent = q?.changePercent ?? m?.changePercent ?? null;
  const previousClose = q?.previousClose ?? null;
  const gapPercent = q && previousClose && previousClose > 0 ? ((q.open - previousClose) / previousClose) * 100 : null;
  const changeNotes = [
    currentPrice == null || changePercent == null
      ? "The price change versus the previous close is not available in this snapshot."
      : `${price(currentPrice)}, ${changePercent >= 0 ? "+" : ""}${changePercent.toFixed(2)}% versus the previous close${previousClose != null ? ` of ${price(previousClose)}` : ""}.`,
    q
      ? `Day range ${price(q.low)}-${price(q.high)}; opened at ${price(q.open)}${gapPercent != null ? ` (${gapPercent >= 0 ? "+" : ""}${gapPercent.toFixed(2)}% gap versus the previous close)` : ""}.`
      : "Intraday open, high and low are not available in this snapshot.",
    m?.vs50 == null || m?.vs200 == null
      ? "Trend measures versus the 50/200-day averages are not available."
      : `Trend: ${pct(m.vs50)} versus the 50-day average and ${pct(m.vs200)} versus the 200-day average${m.rs != null ? `; RS ${Math.round(m.rs)}` : ""}.`,
    m?.volumeRatio == null
      ? "Volume versus the 50-day average is not available."
      : `Volume so far is ${m.volumeRatio.toFixed(2)}x the 50-day average${q ? "" : " (session volume may be unavailable)"}.`,
    "Only price, trend and volume versus the previous close/its own averages are compared. Yesterday's scan membership and RS are not stored, so Top Picks or rating changes since the last close cannot be verified.",
  ];

  const plan = !limited ? pick?.analysis.plan : null;
  const levels = plan ? [
    `App setup reference buy: ${price(plan.buy)}; stop: ${price(plan.stop)} (${pct(plan.stopPercent)}). Not an executable quote.`,
    `Existing strategy exit rule: ${plan.exit}`,
    ...(plan.targets ? [`Partial-profit references: ${price(plan.targets.t1)} / ${price(plan.targets.t2)}. Reference levels, not price forecasts or fixed strategy exits.`] : []),
  ] : ["No verified setup-specific plan available. No entry, stop or target is invented."];
  return {
    symbol: input.symbol, name: input.name, session: input.lastDay,
    source: q ? quoteSourceLabel(q) : "Quote source unavailable", fetchedAt: q?.fetchedAt ?? null, quoteAt: q?.timestamp ?? null,
    outlook, status: limited ? "Data limited — research only" : !gate.allowed ? "Market gate blocked — watch only" :
      pick ? `Top Picks: ${pick.tag} — technical context, not an execution approval` : "No current Top Picks setup",
    metrics: [
      { label: "Snapshot price", value: price(q?.ltp ?? m?.price) },
      { label: "RS rating (not win probability)", value: m?.rs == null ? "Not available" : m.rs.toFixed(0) },
      { label: "Price vs SMA50", value: pct(m?.vs50) },
      { label: "Price vs SMA200", value: pct(m?.vs200) },
      { label: "Median turnover", value: m?.turnoverCr == null ? "Not available" : `INR ${m.turnoverCr.toFixed(1)} Cr/day` },
      { label: "Pivot reference", value: price(m?.pivotPrice) },
      { label: "SMA50 reference", value: price(m?.ma50) },
      { label: "SMA200 reference", value: price(m?.ma200) },
      { label: "Volume vs 50-day average", value: m?.volumeRatio == null ? "Not available" : `${m.volumeRatio.toFixed(2)}x (partial session if market open)` },
    ], evidence, risks: risks.length ? risks : ["No warning from these limited technical checks; this is not proof of low risk."], levels, missing,
    checklist: checklist ? { verdict: checklist.verdict, headline: checklist.headline, items: checklist.items } : null,
    changeNotes,
  };
}

export function researchAnswer(intent: ResearchIntent, stocks: StockResearch[], breadth: number | null, now: number): ResearchAnswer {
  const educational = intent === "education";
  const metric = (s: StockResearch, label: string) => s.metrics.find((m) => m.label === label)?.value ?? "Not available";
  const checklistLine = (s: StockResearch) => {
    if (!s.checklist) return "Checklist unavailable: validated scan metrics are missing.";
    const flagged = s.checklist.items.filter((item) => item.state === "fail" || item.state === "warn");
    const detail = flagged.length ? flagged.map((item) => `${item.label} — ${item.detail}`).join(" ") : "Every checklist item passes.";
    return `${s.checklist.headline} ${detail}`;
  };
  const direct = stocks.map((s) => {
    if (intent === "risks") return `${s.symbol}: ${s.risks.join(" ")}`;
    if (intent === "readiness") return `${s.symbol}: ${checklistLine(s)} A checklist pass is not a buy signal or a forecast.`;
    if (intent === "changes") return `${s.symbol}: ${s.changeNotes.join(" ")}`;
    if (intent === "levels") return `${s.symbol}: SMA50 ${metric(s, "SMA50 reference")}; SMA200 ${metric(s, "SMA200 reference")}; breakout pivot ${metric(s, "Pivot reference")}. These are trend/pivot references, not confirmed support/resistance. ${s.levels.join(" ")}`;
    if (intent === "price") return `${s.symbol}: snapshot price ${metric(s, "Snapshot price")} (session ${s.session ?? "unknown"}). This is not a guaranteed live executable price.`;
    if (intent === "volume") return `${s.symbol}: volume ${metric(s, "Volume vs 50-day average")}; median turnover ${metric(s, "Median turnover")}. An unfinished session is not comparable to a full day's volume.`;
    if (intent === "decision") return `${s.symbol}: ${s.outlook.label} daily trend, but ${s.status}. ${s.checklist ? `Checklist: ${s.checklist.headline} ` : ""}${s.outlook.label === "Bullish" ? "Bullish does not by itself mean buy." : "No buy approval is inferred from this view."} Review the complete checklist, earnings calendar and fresh execution data before acting.`;
    if (intent === "setup") return `${s.symbol}: ${s.status}. ${s.evidence[0]} ${s.evidence[1]} ${s.evidence[3]}`;
    if (intent === "analysis") return `${s.symbol}: ${s.outlook.label} daily trend. ${s.status}. ${s.evidence[0]} ${s.evidence[1]} Key risk: ${s.risks[0] ?? "No major warning from limited checks."} Data: ${s.source}, session ${s.session ?? "unknown"}.`;
    return `${s.symbol}: ${s.outlook.label}. ${s.outlook.explanation} RS rating: ${metric(s, "RS rating (not win probability)")} (historical relative strength, not a win probability).`;
  }).join("\n");
  return {
    focus: intent,
    title: educational ? "Understanding relative strength" : intent === "compare" ? "Stock comparison" :
      intent === "sentiment" ? "Bullish or bearish?" : intent === "decision" ? "Can I buy this stock?" :
      intent === "readiness" ? "Buy-ready checklist" : intent === "changes" ? "What changed since the last close" :
      intent === "price" ? "Stock price" : intent === "volume" ? "Volume and liquidity" :
      intent === "risks" ? "Risk review" : intent === "levels" ? "Reference levels (entry / stop / exit)" :
      intent === "setup" ? "Setup summary / why on radar" : "Stock research summary",
    summary: educational ? "RS ranks historical relative performance among the scanned stocks. It is not a probability of profit or a forecast." :
      intent === "readiness" ? stocks.map((s) => `${s.symbol}: ${s.checklist?.headline ?? "checklist unavailable"}`).join(" ") || "Buy-ready checklist unavailable." :
      intent === "changes" ? "Price, trend and volume versus the previous close and the stock's own averages. No forecast." :
      direct || "Read-only, rule-based explanation of the application's snapshot. No external AI, predictions or trade execution.",
    symbols: stocks.map((s) => s.symbol), readAt: now,
    sections: [
      { title: "Market context", lines: [setupStatus(breadth).reason, "Nifty against its 200-day average is context, not the tested entry gate."] },
      ...(intent === "compare" ? [{ title: "Comparison limits", lines: [
        "Both stocks use the same universe snapshot, but their underlying sessions/fetch times may differ. No winner or investment ranking is inferred.",
        ...(new Set(stocks.map((s) => s.session)).size > 1 ? ["Underlying stock sessions differ: this is not an aligned-session comparison."] : []),
      ] }] : []),
      ...(intent === "readiness" ? [{ title: "How this checklist works", lines: [
        "These are the same rules as the app's trade checklist: market health, a tested setup, RS strength, uptrend and distance from the 52-week high, liquidity, extension and stop width.",
        "The stop-width check uses the 2 x ATR stop only to measure normal swings; the trade plan still supplies the entry, the 12% stop and position size.",
        "A checklist pass is not a buy order, a prediction or a guarantee. Unavailable checks are shown as unavailable, not assumed to pass.",
      ] }] : []),
      ...(intent === "changes" ? [{ title: "What is not tracked", lines: [
        "Only price, trend and volume versus the previous close and the stock's own averages are compared.",
        "Yesterday's scan membership, RS score and checklist result are not stored, so changes in Top Picks membership or rating since the last close cannot be verified here.",
        "A price move alone is not a buy or sell signal.",
      ] }] : []),
      ...(educational ? [{ title: "How to use RS", lines: ["Higher RS means stronger historical relative performance in the scan. Compare aligned sessions and the same universe.", "A high RS score does not override breadth, liquidity, setup or data-quality checks."] }] : []),
      { title: "Scope and limitations", lines: ["Separate facts from setup eligibility. Historical backtests use today's listed stocks and may be optimistic.", "No personal holdings, broker tokens or chat history are sent to a model. Conversation stays in page memory and clears on reload.", "For unsupported questions, use the linked research tools. This assistant cannot place orders or change settings."] },
    ],
    stocks,
    sources: [
      { label: "Top Picks / market context", href: "/" },
      { label: "Core Setups snapshot", href: "/#setups" },
      { label: "Performance / data reliability", href: "/performance" },
    ],
  };
}
