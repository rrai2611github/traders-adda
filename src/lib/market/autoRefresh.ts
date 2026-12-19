import { getFreshUniverseSnapshot } from "./universeSnapshot";
import { getIndexContext } from "./indexContext";
import { shouldUpdateIndexOutlookJournal } from "./indexOutlookJournal";
import { getActiveSession } from "./marketHours";
import { createScheduledResearchAlertRequest } from "./scheduledAlertRequest";

/** Keep the shared snapshot fresh without requiring an open browser. */
export function startMarketAutoRefresh() {
  const globalRef = globalThis as typeof globalThis & {
    __marketAutoRefreshTimer?: ReturnType<typeof setInterval>;
  };
  if (globalRef.__marketAutoRefreshTimer) return;
  let running = false;
  let evaluatedAlertSnapshotKey: string | null = null;
  let retryAlertSnapshotKey: string | null = null;
  let retryAlertsAt = 0;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const state = await getFreshUniverseSnapshot();
      if (state.status === "failed") console.error("[market] automatic refresh failed:", state.error);
      if (state.status === "ready") {
        const activeSession = getActiveSession();
        const snapshot = state.snapshot;
        const closeAt = Date.parse(`${activeSession.dateKey}T15:30:00+05:30`);
        const snapshotKey = `${snapshot.providerId}:${snapshot.id}`;
        if (
          !activeSession.isLive
          && snapshot.sessionDateKey === activeSession.dateKey
          && snapshot.completedAt >= closeAt
          && evaluatedAlertSnapshotKey !== snapshotKey
          && (retryAlertSnapshotKey !== snapshotKey || Date.now() >= retryAlertsAt)
        ) {
          try {
            const { GET } = await import("../../app/api/market/screen/route");
            const response = await GET(createScheduledResearchAlertRequest());
            if (!response.ok) throw new Error(`Scheduled market scan failed (${response.status}).`);
            const body = await response.json() as {
              scheduledResearchAlertEvaluation?: {
                retryable: boolean;
                skippedReason: string | null;
                failedAccounts: number;
              };
            };
            const result = body.scheduledResearchAlertEvaluation;
            if (!result || typeof result.retryable !== "boolean") {
              throw new Error("Scheduled market scan returned no research-alert evaluation status.");
            }
            if (result.retryable) {
              retryAlertSnapshotKey = snapshotKey;
              retryAlertsAt = Date.now() + 5 * 60_000;
              console.error("[research-alerts] scheduled evaluation will retry:", result);
            } else {
              evaluatedAlertSnapshotKey = snapshotKey;
              retryAlertSnapshotKey = null;
              retryAlertsAt = 0;
              if (result.skippedReason) {
                console.warn("[research-alerts] scheduled evaluation skipped:", result.skippedReason);
              }
            }
          } catch (error) {
            retryAlertSnapshotKey = snapshotKey;
            retryAlertsAt = Date.now() + 5 * 60_000;
            console.error("[research-alerts] scheduled evaluation failed:", error);
          }
        }
      }
      if (shouldUpdateIndexOutlookJournal(Date.now())) await getIndexContext("completed");
    } catch (error) {
      console.error("[market] automatic refresh failed:", error);
    } finally {
      running = false;
    }
  };
  void tick();
  globalRef.__marketAutoRefreshTimer = setInterval(() => void tick(), 60_000);
  globalRef.__marketAutoRefreshTimer.unref?.();
}
