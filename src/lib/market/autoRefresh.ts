import { getFreshUniverseSnapshot } from "./universeSnapshot";
import { getIndexContext } from "./indexContext";
import { shouldUpdateIndexOutlookJournal } from "./indexOutlookJournal";
import { getActiveSession } from "./marketHours";
import { createScheduledResearchAlertRequest } from "./scheduledAlertRequest";
import { updateResearchAlertSchedulerHealth } from "./researchAlertSchedulerHealth";

async function recordResearchAlertSchedulerHealth(
  update: Parameters<typeof updateResearchAlertSchedulerHealth>[0],
): Promise<void> {
  try {
    await updateResearchAlertSchedulerHealth(update);
  } catch (error) {
    console.error("[research-alerts] scheduler health persistence failed:", error);
  }
}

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
          const attemptAt = new Date().toISOString();
          await recordResearchAlertSchedulerHealth({
            status: "running",
            sessionDateKey: activeSession.dateKey,
            snapshotCompletedAt: new Date(snapshot.completedAt).toISOString(),
            lastAttemptAt: attemptAt,
            lastFinishedAt: null,
            configuredAccounts: null,
            evaluatedAccounts: null,
            failedAccounts: null,
            retryAt: null,
            message: "Evaluating configured accounts from the completed scan.",
          });
          try {
            const { GET } = await import("../../app/api/market/screen/route");
            const response = await GET(createScheduledResearchAlertRequest());
            if (!response.ok) throw new Error(`Scheduled market scan failed (${response.status}).`);
            const body = await response.json() as {
              scheduledResearchAlertEvaluation?: {
                sessionDateKey: string;
                configuredAccounts: number;
                evaluatedAccounts: number;
                failedAccounts: number;
                retryable: boolean;
                skippedReason: string | null;
              };
              signalEvidenceEvaluation?: {
                status: "completed" | "skipped" | "failed";
                capturedSignals: number;
                skippedSignals: number;
                updatedOutcomes: number;
                reason: string | null;
              };
            };
            const result = body.scheduledResearchAlertEvaluation;
            if (
              !result
              || typeof result.retryable !== "boolean"
              || typeof result.sessionDateKey !== "string"
              || !Number.isInteger(result.configuredAccounts)
              || !Number.isInteger(result.evaluatedAccounts)
              || !Number.isInteger(result.failedAccounts)
              || (result.skippedReason !== null && typeof result.skippedReason !== "string")
            ) {
              throw new Error("Scheduled market scan returned no research-alert evaluation status.");
            }
            const evidence = body.signalEvidenceEvaluation;
            if (
              !evidence
              || !["completed", "skipped", "failed"].includes(evidence.status)
              || !Number.isInteger(evidence.capturedSignals)
              || !Number.isInteger(evidence.skippedSignals)
              || !Number.isInteger(evidence.updatedOutcomes)
              || (evidence.reason !== null && typeof evidence.reason !== "string")
            ) {
              throw new Error("Scheduled market scan returned no research-evidence evaluation status.");
            }
            if (evidence.status === "failed") {
              throw new Error(`Research evidence could not be updated: ${evidence.reason ?? "storage failure"}`);
            }
            if (evidence.status === "skipped" && snapshot.providerId !== "mock") {
              console.warn("[research-evidence] scheduled capture skipped:", evidence.reason ?? "scan is not eligible.");
            } else if (evidence.status === "completed") {
              console.info(`[research-evidence] captured ${evidence.capturedSignals} signal(s), skipped ${evidence.skippedSignals}, updated ${evidence.updatedOutcomes} outcome record(s).`);
            }
            const { evaluateActiveUserPlansFromSnapshot } = await import("../plans/server");
            const planMonitoring = await evaluateActiveUserPlansFromSnapshot(snapshot);
            if (planMonitoring.failedAccounts > 0) {
              throw new Error(`My Plans status checks failed for ${planMonitoring.failedAccounts} account(s).`);
            }
            if (planMonitoring.skippedReason) {
              console.warn("[plans] scheduled status check skipped:", planMonitoring.skippedReason);
              if (snapshot.providerId !== "mock") throw new Error(`My Plans status check could not run: ${planMonitoring.skippedReason}`);
            } else if (planMonitoring.configuredAccounts > 0) {
              console.info(`[plans] checked ${planMonitoring.evaluatedAccounts} of ${planMonitoring.configuredAccounts} account(s) against completed closes; recorded ${planMonitoring.alertsRecorded} status alert(s), sent ${planMonitoring.alertEmailsSent} email(s).`);
            }
            if (planMonitoring.alertFailures > 0) {
              console.warn(`[plan-alerts] ${planMonitoring.alertFailures} status alert email(s) need another attempt.`);
            }
            const finishedAt = new Date().toISOString();
            if (result.retryable) {
              retryAlertSnapshotKey = snapshotKey;
              retryAlertsAt = Date.now() + 5 * 60_000;
              await recordResearchAlertSchedulerHealth({
                status: "retrying",
                sessionDateKey: result.sessionDateKey,
                lastFinishedAt: finishedAt,
                configuredAccounts: result.configuredAccounts,
                evaluatedAccounts: result.evaluatedAccounts,
                failedAccounts: result.failedAccounts,
                retryAt: new Date(retryAlertsAt).toISOString(),
                message: result.skippedReason ?? "One or more accounts need a retry.",
              });
              console.error("[research-alerts] scheduled evaluation will retry:", result);
            } else {
              evaluatedAlertSnapshotKey = snapshotKey;
              retryAlertSnapshotKey = null;
              retryAlertsAt = 0;
              const status = result.skippedReason ? "skipped" : "completed";
              await recordResearchAlertSchedulerHealth({
                status,
                sessionDateKey: result.sessionDateKey,
                lastFinishedAt: finishedAt,
                configuredAccounts: result.configuredAccounts,
                evaluatedAccounts: result.evaluatedAccounts,
                failedAccounts: result.failedAccounts,
                retryAt: null,
                message: result.skippedReason ?? `Evaluated ${result.evaluatedAccounts} of ${result.configuredAccounts} configured accounts.`,
                ...(status === "completed" ? {
                  lastSuccessfulAt: finishedAt,
                  lastSuccessfulSessionDateKey: result.sessionDateKey,
                } : {}),
              });
              if (result.skippedReason) {
                console.warn("[research-alerts] scheduled evaluation skipped:", result.skippedReason);
              }
            }
          } catch (error) {
            retryAlertSnapshotKey = snapshotKey;
            retryAlertsAt = Date.now() + 5 * 60_000;
            await recordResearchAlertSchedulerHealth({
              status: "retrying",
              lastFinishedAt: new Date().toISOString(),
              failedAccounts: null,
              retryAt: new Date(retryAlertsAt).toISOString(),
              message: "Evaluation failed; a retry is scheduled.",
            });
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
