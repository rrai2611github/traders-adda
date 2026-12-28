import type {
  DailyBriefActionable,
  DailyBriefHeadline,
  DailyBriefSheet,
  DailyBriefSnapshot,
  DailyBriefSector,
} from "../screen/dailyBrief.ts";
import type { BriefCueLine, IndexLevels } from "../screen/morningBrief.ts";
import { BRAND, BRAND_FONT, LOGO_CID } from "./brand.ts";
import { esc, grid2 } from "./modernCards.ts";

/**
 * Broker-style Daily Market Brief sheet for the pre-open email, in the same
 * two-column section arrangement as a morning market brief:
 *
 *   Market snapshot (previous close) | Global markets (overnight)
 *   Commodities & currency           | Focus at a glance
 *   Actionable                       | Technical view — key levels
 *   Sector-wise outlook              | Institutional activity (cash)
 *   Market outlook today
 *
 * Table-based with inline styles so Outlook, Gmail and Apple Mail keep the
 * grid; `.c2` stacks the columns on phones via BRAND_STYLE.
 */

const F = BRAND_FONT;
const NAVY = "#0b1a34";
const NAVY_2 = "#12264a";
const GOLD = "#e6b53c";
const signed = (v: number, d = 2) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}`;
const whole = (v: number) => Math.round(v).toLocaleString("en-IN");
const inr = (v: number) => `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

const toneColor = (v: number) => (v > 0 ? "#12814c" : v < 0 ? "#b42318" : "#64748b");

/** Compact card: thin gold/navy heading bar and a body, with an optional right-hand note. */
function sectionCard(title: string, body: string, right = ""): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${BRAND.line};border-radius:12px;background:#ffffff;margin-bottom:10px"><tr><td style="padding:10px 12px 11px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="border-left:3px solid ${GOLD};padding-left:8px;font:800 11px ${F};letter-spacing:0.3px;color:${NAVY}">${esc(title)}</td>
      ${right ? `<td align="right" style="font:600 10px ${F};color:${BRAND.muted};padding-left:6px;white-space:nowrap">${esc(right)}</td>` : ""}
    </tr></table>
    <div style="padding-top:8px">${body}</div>
  </td></tr></table>`;
}

/** Tight quote rows: label left, value and move right, coloured by effect on Indian equities. */
function quoteRows(lines: BriefCueLine[]): string {
  return lines
    .map((l, i) => {
      const effect = l.inverseTone ? -l.changePercent : l.changePercent;
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="${i ? "border-top:1px solid #eef2f6;" : ""}"><tr>
        <td style="padding:4px 4px 4px 0;font:600 11px/1.35 ${F};color:#334155">${esc(l.label)}</td>
        <td align="right" style="padding:4px 0;font:700 11px/1.35 ${F};color:${BRAND.ink};white-space:nowrap">${esc(l.value)}&nbsp; <b style="color:${toneColor(effect)}">${signed(l.changePercent)}%</b></td>
      </tr></table>`;
    })
    .join("");
}

function snapshotBody(rows: DailyBriefSnapshot[]): string {
  if (!rows.length) return `<div style="font:500 11px ${F};color:${BRAND.muted}">Index closes unavailable this morning.</div>`;
  const w = (100 / rows.length).toFixed(1);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 -2px;width:calc(100% + 4px)"><tr>${rows
    .map((s) => {
      const c = toneColor(s.changePercent);
      return `<td width="${w}%" valign="top" style="padding:0 2px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:9px"><tr><td style="padding:7px 8px">
        <div style="font:700 9.5px ${F};color:${BRAND.muted};white-space:nowrap">${esc(s.label)}</div>
        <div class="lv" style="font:800 14px ${F};color:${NAVY};padding-top:3px;white-space:nowrap">${whole(s.close)}</div>
        <div style="font:800 10.5px ${F};color:${c};padding-top:2px;white-space:nowrap">${signed(s.changePercent)}%</div>
      </td></tr></table></td>`;
    })
    .join("")}</tr></table>`;
}

function globalBody(groups: DailyBriefSheet["globalMarkets"]): string {
  if (!groups.length) return `<div style="font:500 11px ${F};color:${BRAND.muted}">Overnight cue feed unavailable this morning.</div>`;
  return groups
    .map(
      (g, i) => `<div style="${i ? "border-top:1px solid #eef2f6;margin-top:5px;padding-top:5px;" : ""}">
      <div style="font:800 9px ${F};letter-spacing:0.9px;text-transform:uppercase;color:${BRAND.muted};padding-bottom:2px">${esc(g.title)}</div>
      ${quoteRows(g.lines)}
    </div>`,
    )
    .join("");
}

function focusBody(sheet: DailyBriefSheet): string {
  const bullets = sheet.focusBullets
    .map((b) => `<div style="font:500 11.5px/1.5 ${F};color:#334155;padding:0 0 4px 12px;position:relative"><span style="position:absolute;left:0;color:${GOLD};font-weight:800">•</span>${esc(b)}</div>`)
    .join("");
  const headlines = sheet.headlines.length
    ? `<div style="border-top:1px solid #eef2f6;margin-top:6px;padding-top:6px">
        <div style="font:800 9px ${F};letter-spacing:0.9px;text-transform:uppercase;color:${BRAND.muted};padding-bottom:3px">Headlines</div>
        ${sheet.headlines
          .map(
            (h: DailyBriefHeadline, i: number) =>
              `<div style="${i ? "border-top:1px solid #f1f5f9;" : ""}padding:4px 0"><a href="${esc(h.link)}" style="font:600 11px/1.4 ${F};color:#1d4ed8;text-decoration:none">${esc(h.title)}</a><span style="font:500 10px ${F};color:${BRAND.muted}"> · ${esc(h.source)}, ${esc(h.when)} IST</span></div>`,
          )
          .join("")}
      </div>`
    : "";
  return bullets + headlines;
}

function actionableBody(sheet: DailyBriefSheet): string {
  const rows = sheet.actionable
    .map((a: DailyBriefActionable, i: number) => {
      const isBuy = /buy/i.test(a.status);
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="${i ? "border-top:1px solid #eef2f6;" : ""}"><tr>
        <td style="padding:5px 4px 5px 0;font:800 11.5px ${F};color:${NAVY}">${esc(a.symbol)}</td>
        <td style="padding:5px 4px 5px 0"><span style="display:inline-block;border-radius:999px;padding:2px 7px;font:800 9px ${F};letter-spacing:0.4px;text-transform:uppercase;background:${isBuy ? "#dcfce7" : "#e0f2fe"};color:${isBuy ? "#15803d" : "#0369a1"}">${esc(a.status)}</span></td>
        <td align="right" style="padding:5px 0;font:700 11px ${F};color:${BRAND.ink};white-space:nowrap">${a.price != null ? inr(a.price) : "—"}</td>
      </tr></table>`;
    })
    .join("");
  return `${rows || `<div style="font:600 11px/1.5 ${F};color:#713f12;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:7px 9px">No Buy-ready idea on the last completed close — watchlist day.</div>`}
    <div style="font:500 10px/1.45 ${F};color:${BRAND.muted};padding-top:6px">${esc(sheet.actionableNote)}</div>`;
}

function levelsBody(levels: IndexLevels[]): string {
  if (!levels.length) return `<div style="font:500 11px ${F};color:${BRAND.muted}">Previous-session ranges unavailable.</div>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr><td style="font:700 9px ${F};color:${BRAND.muted};padding:0 4px 4px 0">Index</td>
      <td align="right" style="font:700 9px ${F};color:#12814c;padding:0 4px 4px 0">R2 / R1</td>
      <td align="right" style="font:700 9px ${F};color:${BRAND.muted};padding:0 4px 4px 0">Pivot</td>
      <td align="right" style="font:700 9px ${F};color:#b42318;padding:0 0 4px 0">S1 / S2</td></tr>
    ${levels
      .map(
        (l, i) => `<tr style="${i ? "border-top:1px solid #eef2f6;" : ""}">
        <td style="padding:5px 4px 5px 0;font:800 11px ${F};color:${NAVY}">${esc(l.label)}<span style="font:600 10px ${F};color:${toneColor(l.changePercent)}"> ${signed(l.changePercent)}%</span></td>
        <td align="right" style="padding:5px 4px 5px 0;font:700 10.5px ${F};color:#12814c;white-space:nowrap">${whole(l.resistance2)} / ${whole(l.resistance1)}</td>
        <td align="right" style="padding:5px 4px 5px 0;font:800 10.5px ${F};color:${NAVY};white-space:nowrap">${whole(l.pivot)}</td>
        <td align="right" style="padding:5px 0;font:700 10.5px ${F};color:#b42318;white-space:nowrap">${whole(l.support1)} / ${whole(l.support2)}</td>
      </tr>`,
      )
      .join("")}
  </table>
  <div style="font:500 10px/1.4 ${F};color:${BRAND.muted};padding-top:5px">Floor pivots from the last session's range — not option OI walls.</div>`;
}

function sectorBody(sheet: DailyBriefSheet): string {
  const rows = sheet.sectorOutlook
    .map((s: DailyBriefSector, i: number) => {
      const c = toneColor(s.changePercent);
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="${i ? "border-top:1px solid #eef2f6;" : ""}"><tr>
        <td style="padding:4px 4px 4px 0;font:700 11px ${F};color:${BRAND.ink}">${esc(s.sector)}<span style="font:500 10px ${F};color:${BRAND.muted}"> · ${s.advancing}/${s.total} up${s.above50Percent == null ? "" : ` · ${Math.round(s.above50Percent)}% &gt;50D`}</span></td>
        <td align="right" style="padding:4px 0;font:800 11px ${F};color:${c};white-space:nowrap">${signed(s.changePercent)}%</td>
      </tr></table>`;
    })
    .join("");
  const notes = sheet.sectorNotes.length
    ? `<div style="border-top:1px solid #eef2f6;margin-top:5px;padding-top:5px;font:500 10.5px/1.5 ${F};color:#475569">${sheet.sectorNotes.map((n) => esc(n)).join("<br>")}</div>`
    : "";
  return `${rows || `<div style="font:500 11px ${F};color:${BRAND.muted}">Sector heat unavailable this morning.</div>`}${notes}
    <div style="font:500 10px ${F};color:${BRAND.muted};padding-top:5px">Average 1-day move of liquid stocks; cue notes are historical tendencies, not a sector rating.</div>`;
}

/** The compact broker-style header: "Daily Market Brief", date and the section strapline. */
export function dailyBriefHeader(sheet: DailyBriefSheet): string {
  return `<tr><td style="background:${GOLD};height:3px;font-size:0;line-height:0">&nbsp;</td></tr>
  <tr><td class="pad" style="background:${NAVY};background-image:linear-gradient(135deg,${NAVY} 0%,${NAVY_2} 100%);padding:14px 22px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="vertical-align:middle;padding-right:10px">
        <div style="font:800 10px ${F};letter-spacing:1.8px;color:${GOLD}">DAILY MARKET BRIEF</div>
        <div class="hero" style="font:800 17px/1.25 ${F};color:#ffffff;padding-top:4px">${esc(sheet.dateLabel)}</div>
        <div style="font:600 10px/1.5 ${F};letter-spacing:0.6px;color:#94a3b8;padding-top:3px">${esc(sheet.strapline)}</div>
      </td>
      <td width="84" align="right" style="vertical-align:middle"><img class="logo" src="cid:${LOGO_CID}" width="84" alt="Traders Adda" style="display:block;width:84px;height:auto;border:0"></td>
    </tr></table>
  </td></tr>`;
}

/** Two-column broker-style sheet; rows stack on phones. */
export function dailyBriefSheetHtml(sheet: DailyBriefSheet): string {
  const cards = [
    sectionCard("Market snapshot (previous close)", snapshotBody(sheet.snapshot), "NSE close"),
    sectionCard("Global markets (overnight)", globalBody(sheet.globalMarkets), "colour = effect on India"),
    sectionCard("Commodities & currency", quoteRows(sheet.commoditiesCurrency) || `<div style="font:500 11px ${F};color:${BRAND.muted}">Unavailable.</div>`),
    sectionCard("Focus at a glance", focusBody(sheet)),
    sectionCard("Actionable", actionableBody(sheet), "rule-based research"),
    sectionCard("Technical view — key levels", levelsBody(sheet.keyLevels), "floor pivots"),
    sectionCard("Sector-wise outlook", sectorBody(sheet)),
    sectionCard("Institutional activity (cash)", `<div style="font:500 11px/1.5 ${F};color:${BRAND.muted}">${esc(sheet.institutionalLine)}</div>`),
    sectionCard(
      "Market outlook today",
      `<div style="font:600 12px/1.55 ${F};color:#334155">${esc(sheet.marketOutlookLine)}</div>
       <div style="font:500 10px/1.45 ${F};color:${BRAND.muted};padding-top:6px">Not included here: ${esc(sheet.notIncluded.join("; "))}.${sheet.unavailable.length ? ` Unavailable this morning: ${esc(sheet.unavailable.join(", "))}.` : ""}</div>`,
    ),
  ];
  // Eight paired cards in the two-column grid, then "Market outlook today" full width like a closing summary.
  return `<tr><td class="pad" style="padding:12px 22px 0 22px">${grid2(cards.slice(0, 8))}${cards[8] ?? ""}</td></tr>`;
}
