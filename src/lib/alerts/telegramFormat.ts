import { escapeHtml } from "./telegram.ts";

/** Shared Telegram layout for every Traders Adda alert: one header style, clear sections, one footer. */
export const TELEGRAM_CHANNEL = "https://t.me/TradersAddaByRR";
export const WEBSITE = "https://traderspro.trade/";
export const RULE = "━━━━━━━━━━━━━━━━━━";

export const RESEARCH_DISCLAIMER =
  "<i>Technical research for educational purposes only. Levels are indicative, not buy/sell recommendations. Not investment advice. Verify live prices and manage your risk.</i>";

export function tgHeader(title: string, lines: string[] = []): string {
  return [`📊 <b>${escapeHtml(title)}</b>`, ...lines].join("\n");
}

/** Bold section heading followed by its body on the next line. */
export function tgSection(icon: string, title: string, body: string | string[]): string {
  const text = Array.isArray(body) ? body.join("\n") : body;
  return `${icon} <b>${escapeHtml(title)}</b>\n${text}`;
}

export function tgFooter(extra?: string): string {
  const lines = [`🔗 <b>Telegram:</b> ${TELEGRAM_CHANNEL}`, `🌐 <b>Website:</b> ${WEBSITE}`];
  if (extra) lines.push(extra);
  lines.push(`⚠️ ${RESEARCH_DISCLAIMER}`);
  return lines.join("\n");
}

export function tgMessage(blocks: Array<string | null | false | undefined>): string {
  return blocks.filter((block): block is string => Boolean(block)).join("\n\n");
}
