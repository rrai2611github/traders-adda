/**
 * Broker-style Daily Market Brief, in the same section order as a morning
 * market brief: Market snapshot, Global markets, Commodities & currency,
 * Focus at a glance, Actionable, Technical view — key levels, Sector-wise
 * outlook, Institutional activity (cash), Market outlook today.
 *
 * Every value comes from data this app already loads. Sections with no free,
 * reliable source (FII/DII cash flows, option-chain OI/PCR, an IPO or
 * economic-event calendar) are named as not included rather than estimated.
 * Pure and client-safe so both the email and the in-app brief share it.
 */

import type { Headline } from "../market/indiaNews.ts";
import type { BriefCueLine, IndexLevels, MorningBrief } from "./morningBrief.ts";
import type { MarketOutlook } from "./marketOutlook.ts";
import { sectorCues } from "./sectorCues.ts";
import type { SectorHeatLine } from "./sectorHeatmap.ts";

export interface DailyBriefActionable {
  symbol: string;
  /** Buy ready / Watch / Paper trade — our own rule status, not a broker call. */
  status: string;
  price?: number | null;
}

export interface DailyBriefInput {
  brief: MorningBrief;
  outlook?: MarketOutlook | null;
  headlines?: ReadonlyArray<Headline> | null;
  sectorHeat?: ReadonlyArray<SectorHeatLine> | null;
  /** Names from our own rule-based scans, not broker news triggers. */
  actionable?: ReadonlyArray<DailyBriefActionable> | null;
  /** Symbols with results today from NSE's board-meeting calendar. */
  resultsToday?: ReadonlyArray<string> | null;
  generatedAt: number;
}

export interface DailyBriefSnapshot {
  label: string;
  close: number;
  changePercent: number;
}

export interface DailyBriefHeadline {
  title: string;
  source: string;
  when: string;
  link: string;
}

export interface DailyBriefSector {
  sector: string;
  changePercent: number;
  above50Percent: number | null;
  advancing: number;
  total: number;
  tone: "up" | "down" | "flat";
}

export interface DailyBriefSheet {
  dateLabel: string;
  strapline: string;
  snapshot: DailyBriefSnapshot[];
  globalMarkets: Array<{ title: string; lines: BriefCueLine[] }>;
  commoditiesCurrency: BriefCueLine[];
  focusBullets: string[];
  headlines: DailyBriefHeadline[];
  actionable: DailyBriefActionable[];
  actionableNote: string;
  keyLevels: IndexLevels[];
  sectorOutlook: DailyBriefSector[];
  sectorNotes: string[];
  institutionalLine: string;
  marketOutlookLine: string;
  notIncluded: string[];
  unavailable: string[];
}

const whole = (v: number) => Math.round(v).toLocaleString("en-IN");
const inr = (v: number) => `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const signed = (v: number, d = 2) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}`;

const DATE_FULL = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const WHEN = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const LEVEL_ORDER = ["Nifty 50", "Sensex", "Bank Nifty"];
const GLOBAL_TITLES = ["US overnight", "Asia now", "Europe"];
const SNAPSHOT_ORDER = ["Nifty 50", "Bank Nifty", "Sensex"];

export const DAILY_BRIEF_STRAPLINE = "Markets | News | Triggers | Levels | Ideas";
export const DAILY_BRIEF_INSTITUTIONAL =
  "FII/DII cash activity is not included — there is no reliable free feed, so no number is estimated here.";

/** Build the sheet from already-loaded facts; never invents a quote, event or flow. */
export function buildDailyBrief(input: DailyBriefInput): DailyBriefSheet {
  const { brief, outlook = null, headlines = null, sectorHeat = null, actionable = null, resultsToday = null, generatedAt } = input;
  const byIndex = new Map(brief.levels.map((l) => [l.label, l]));
  const snapshot = SNAPSHOT_ORDER.flatMap((label) => {
    const l = byIndex.get(label);
    return l ? [{ label: l.label, close: l.close, changePercent: l.changePercent }] : [];
  });
  const keyLevels = LEVEL_ORDER.flatMap((label) => {
    const l = byIndex.get(label);
    return l ? [l] : [];
  });

  const sections = new Map(brief.cues.map((s) => [s.title, s.lines]));
  const globalMarkets = GLOBAL_TITLES.flatMap((title) => {
    const lines = sections.get(title);
    return lines?.length ? [{ title, lines }] : [];
  });
  const commoditiesCurrency = ["Commodities", "Currency", "Rates", "India"].flatMap(
    (title) => sections.get(title) ?? [],
  );
  const allCueLines = brief.cues.flatMap((s) => s.lines);
  const sectorNotes = sectorCues(allCueLines);

  const biasPercent = brief.bias.score != null ? ` (${signed(brief.bias.score)}%)` : "";
  const names = (actionable ?? []).filter((a) => a.symbol).slice(0, 10);
  const focusBullets: string[] = [];
  if (outlook?.gift) {
    focusBullets.push(
      `GIFT Nifty ${signed(outlook.gift.gapPercent)}% against the last Nifty close (${whole(outlook.gift.quote.price)}); unofficial feed, verify before trading.`,
    );
  } else {
    focusBullets.push(`${brief.bias.label}${biasPercent} — derived opening call, not a quoted GIFT Nifty level.`);
  }

  const biggest = [...allCueLines].sort((a, b) => Math.abs(b.changePercent) - Math.abs(a.changePercent))[0];
  if (biggest && Math.abs(biggest.changePercent) >= 0.75) {
    focusBullets.push(`Largest overnight move among tracked cues: ${biggest.label} ${biggest.value} (${signed(biggest.changePercent)}%).`);
  }
  const brent = biggest?.label === "Brent crude" ? null : allCueLines.find((l) => l.label === "Brent crude");
  if (brent) {
    const level = Number(brent.value.replace(/[^0-9.]/g, ""));
    if (Number.isFinite(level) && level > 0) {
      focusBullets.push(`Brent crude at ${brent.value} (${signed(brent.changePercent)}%), ${level < 90 ? "below" : "above"} $90/bbl.`);
    }
  }
  if (resultsToday?.length) {
    const shown = resultsToday.slice(0, 6).join(", ");
    focusBullets.push(
      `Results today (NSE board meetings): ${shown}${resultsToday.length > 6 ? ` and ${resultsToday.length - 6} more` : ""}.`,
    );
  }
  const focusNames = names.slice(0, 5);
  focusBullets.push(
    names.length
      ? `Actionable (rule-based research, not broker triggers): ${focusNames.map((a) => a.symbol).join(", ")}${names.length > focusNames.length ? ` and ${names.length - focusNames.length} more` : ""}.`
      : "Actionable: no Buy-ready idea on the last completed close — watchlist day.",
  );

  const headlineRows = (headlines ?? []).slice(0, 5).map((h) => ({
    title: h.title,
    source: h.source,
    when: WHEN.format(h.publishedAt),
    link: h.link,
  }));

  const heat = [...(sectorHeat ?? [])].sort((a, b) => b.changePercent - a.changePercent);
  const picked = heat.length > 6 ? [...heat.slice(0, 4), ...heat.slice(-2)] : heat;
  const sectorOutlook: DailyBriefSector[] = picked.map((s) => ({
    sector: s.sector,
    changePercent: s.changePercent,
    above50Percent: s.above50Percent,
    advancing: s.advancing,
    total: s.total,
    tone: s.changePercent > 0.1 ? "up" : s.changePercent < -0.1 ? "down" : "flat",
  }));

  const marketOutlookLine = outlook
    ? `${outlook.label.toLowerCase()} conditions (${signed(outlook.score, 0)} of ±${outlook.maxScore}, ${outlook.conviction.toLowerCase()} conviction). ${outlook.summary} Rule-based conditions, not a forecast.`
    : `${brief.bias.label}${biasPercent}. ${brief.bias.summary}`;

  const notIncluded = [
    "FII/DII cash flows and institutional activity",
    "Option-chain open interest / PCR (levels here are session pivots)",
    "IPO listings and economic-event calendar",
  ];
  if (!outlook?.gift) notIncluded.push("GIFT Nifty live quote (opening call is derived)");
  if (!sectorHeat?.length) notIncluded.push("Sector heat map (cue-based sector notes only)");

  return {
    dateLabel: DATE_FULL.format(generatedAt),
    strapline: DAILY_BRIEF_STRAPLINE,
    snapshot,
    globalMarkets,
    commoditiesCurrency,
    focusBullets,
    headlines: headlineRows,
    actionable: names,
    actionableNote: "Names from Traders Adda's own rule-based scans on the last completed close — not broker triggers or investment advice.",
    keyLevels,
    sectorOutlook,
    sectorNotes,
    institutionalLine: DAILY_BRIEF_INSTITUTIONAL,
    marketOutlookLine,
    notIncluded,
    unavailable: [...brief.unavailable],
  };
}

/** Copyable/plain-text version in the same section order. */
export function formatDailyBriefText(sheet: DailyBriefSheet): string {
  const lines: string[] = [
    `Traders Adda — Daily Market Brief — ${sheet.dateLabel}`,
    sheet.strapline,
    "",
    "MARKET SNAPSHOT (PREVIOUS CLOSE)",
    ...sheet.snapshot.map((s) => `${s.label} ${whole(s.close)} (${signed(s.changePercent)}%)`),
    "",
    "GLOBAL MARKETS (OVERNIGHT)",
    ...sheet.globalMarkets.flatMap((s) => [
      `${s.title}:`,
      ...s.lines.map((l) => `  ${l.label} ${l.value} (${signed(l.changePercent)}%)`),
    ]),
    "",
    "COMMODITIES & CURRENCY",
    ...sheet.commoditiesCurrency.map((l) => `  ${l.label} ${l.value} (${signed(l.changePercent)}%)`),
    "",
    "FOCUS AT A GLANCE",
    ...sheet.focusBullets.map((b) => `- ${b}`),
    ...(sheet.headlines.length
      ? ["", "HEADLINES (headlines only)", ...sheet.headlines.map((h) => `- ${h.title} (${h.source}, ${h.when} IST) ${h.link}`)]
      : []),
    "",
    "ACTIONABLE",
    ...(sheet.actionable.length
      ? sheet.actionable.map((a) => `  ${a.symbol} · ${a.status}${a.price != null ? ` · ${inr(a.price)}` : ""}`)
      : ["  No Buy-ready idea on the last completed close — watchlist day."]),
    `  ${sheet.actionableNote}`,
    "",
    "TECHNICAL VIEW — KEY LEVELS (session pivots, not option OI)",
    ...sheet.keyLevels.map(
      (l) =>
        `${l.label} ${whole(l.close)} (${signed(l.changePercent)}%) · R2 ${whole(l.resistance2)} / R1 ${whole(l.resistance1)} / Pivot ${whole(l.pivot)} / S1 ${whole(l.support1)} / S2 ${whole(l.support2)}`,
    ),
    "",
    "SECTOR-WISE OUTLOOK",
    ...(sheet.sectorOutlook.length
      ? sheet.sectorOutlook.map(
          (s) =>
            `  ${s.sector}: ${signed(s.changePercent)}% avg move · ${s.advancing}/${s.total} advancing${s.above50Percent == null ? "" : ` · ${Math.round(s.above50Percent)}% above 50D`}`,
        )
      : ["  Sector heat unavailable this morning."]),
    ...sheet.sectorNotes.map((n) => `  ${n}`),
    "",
    "INSTITUTIONAL ACTIVITY (CASH)",
    `  ${sheet.institutionalLine}`,
    "",
    "MARKET OUTLOOK TODAY",
    `  ${sheet.marketOutlookLine}`,
    "",
    `Not included here: ${sheet.notIncluded.join("; ")}.`,
    ...(sheet.unavailable.length ? [`Unavailable this morning: ${sheet.unavailable.join(", ")}.`] : []),
    "",
    "Automated, rule-based research output — not investment advice.",
  ];
  return lines.join("\n");
}
