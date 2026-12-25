import { notifySystemAlert } from "./systemAlert";

export async function reportAlertSendFailure(channel: "telegram" | "email" | "system", title: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  await notifySystemAlert({
    key: `${channel}-send-failure:${title}`.slice(0, 120),
    title: `${channel.toUpperCase()} send failed: ${title}`,
    message,
    cooldownMs: 30 * 60_000,
    channels: ["telegram", "email"],
  }).catch(() => {});
}

export async function reportDataIssueAlert(source: string, issue: string) {
  await notifySystemAlert({
    key: `data-issue:${source}:${issue}`.slice(0, 160),
    title: `Data/feed issue: ${source}`,
    message: `${issue}\n\nAlerts were skipped/suppressed where required to avoid bad signals.`,
    cooldownMs: 60 * 60_000,
    channels: ["telegram", "email"],
  }).catch(() => {});
}
