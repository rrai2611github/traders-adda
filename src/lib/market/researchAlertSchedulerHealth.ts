import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

export type ResearchAlertSchedulerRunStatus =
  | "waiting"
  | "running"
  | "completed"
  | "retrying"
  | "skipped"
  | "failed";

export interface ResearchAlertSchedulerHealth {
  version: 1;
  status: ResearchAlertSchedulerRunStatus;
  updatedAt: string | null;
  sessionDateKey: string | null;
  snapshotCompletedAt: string | null;
  lastAttemptAt: string | null;
  lastFinishedAt: string | null;
  lastSuccessfulAt: string | null;
  lastSuccessfulSessionDateKey: string | null;
  configuredAccounts: number | null;
  evaluatedAccounts: number | null;
  failedAccounts: number | null;
  retryAt: string | null;
  message: string;
}

export type ResearchAlertSchedulerHealthUpdate = Partial<
  Omit<ResearchAlertSchedulerHealth, "version" | "updatedAt">
>;

const HEALTH_FILE = join(process.cwd(), ".cache", "research-alert-scheduler.json");
const queues = new Map<string, Promise<unknown>>();

export function initialResearchAlertSchedulerHealth(): ResearchAlertSchedulerHealth {
  return {
    version: 1,
    status: "waiting",
    updatedAt: null,
    sessionDateKey: null,
    snapshotCompletedAt: null,
    lastAttemptAt: null,
    lastFinishedAt: null,
    lastSuccessfulAt: null,
    lastSuccessfulSessionDateKey: null,
    configuredAccounts: null,
    evaluatedAccounts: null,
    failedAccounts: null,
    retryAt: null,
    message: "Waiting for a fresh, complete post-close scan.",
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isIsoTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}

function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function isNullableTimestamp(value: unknown): value is string | null {
  return value === null || isIsoTimestamp(value);
}

function isNullableDateKey(value: unknown): value is string | null {
  return value === null || isDateKey(value);
}

function isNullableCount(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isInteger(value) && value >= 0);
}

function isRunStatus(value: unknown): value is ResearchAlertSchedulerRunStatus {
  return ["waiting", "running", "completed", "retrying", "skipped", "failed"].includes(String(value));
}

export function parseResearchAlertSchedulerHealth(value: unknown): ResearchAlertSchedulerHealth {
  if (!isRecord(value)) throw new Error("Stored research-alert scheduler health is malformed.");
  const status = value.status;
  const updatedAt = value.updatedAt;
  const sessionDateKey = value.sessionDateKey;
  const snapshotCompletedAt = value.snapshotCompletedAt;
  const lastAttemptAt = value.lastAttemptAt;
  const lastFinishedAt = value.lastFinishedAt;
  const lastSuccessfulAt = value.lastSuccessfulAt;
  const lastSuccessfulSessionDateKey = value.lastSuccessfulSessionDateKey;
  const configuredAccounts = value.configuredAccounts;
  const evaluatedAccounts = value.evaluatedAccounts;
  const failedAccounts = value.failedAccounts;
  const retryAt = value.retryAt;
  const message = value.message;
  if (
    value.version !== 1
    || !isRunStatus(status)
    || !isNullableTimestamp(updatedAt)
    || !isNullableDateKey(sessionDateKey)
    || !isNullableTimestamp(snapshotCompletedAt)
    || !isNullableTimestamp(lastAttemptAt)
    || !isNullableTimestamp(lastFinishedAt)
    || !isNullableTimestamp(lastSuccessfulAt)
    || !isNullableDateKey(lastSuccessfulSessionDateKey)
    || !isNullableCount(configuredAccounts)
    || !isNullableCount(evaluatedAccounts)
    || !isNullableCount(failedAccounts)
    || !isNullableTimestamp(retryAt)
    || typeof message !== "string"
  ) {
    throw new Error("Stored research-alert scheduler health is malformed.");
  }
  return {
    version: 1,
    status,
    updatedAt,
    sessionDateKey,
    snapshotCompletedAt,
    lastAttemptAt,
    lastFinishedAt,
    lastSuccessfulAt,
    lastSuccessfulSessionDateKey,
    configuredAccounts,
    evaluatedAccounts,
    failedAccounts,
    retryAt,
    message,
  };
}

function missing(error: unknown): boolean {
  return !!error && typeof error === "object" && "code" in error && error.code === "ENOENT";
}

async function load(file: string): Promise<ResearchAlertSchedulerHealth> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (missing(error)) return initialResearchAlertSchedulerHealth();
    throw new Error(`Research-alert scheduler health read failed: ${file}`, { cause: error });
  }
  try {
    return parseResearchAlertSchedulerHealth(JSON.parse(text) as unknown);
  } catch (error) {
    throw new Error(`Research-alert scheduler health parse failed: ${file}`, { cause: error });
  }
}

async function save(file: string, health: ResearchAlertSchedulerHealth): Promise<void> {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(temporary, JSON.stringify(health, null, 2), { encoding: "utf8", flag: "wx" });
    await rename(temporary, file);
  } catch (error) {
    throw new Error(`Research-alert scheduler health write failed: ${file}`, { cause: error });
  } finally {
    try {
      await unlink(temporary);
    } catch (error) {
      if (!missing(error)) throw new Error(`Research-alert scheduler health cleanup failed: ${temporary}`, { cause: error });
    }
  }
}

function serialized<T>(file: string, action: () => Promise<T>): Promise<T> {
  const prior = queues.get(file) ?? Promise.resolve();
  const next = prior.catch(() => undefined).then(action);
  queues.set(file, next);
  void next.finally(() => {
    if (queues.get(file) === next) queues.delete(file);
  }).catch(() => undefined);
  return next;
}

export async function readResearchAlertSchedulerHealth(filePath = HEALTH_FILE): Promise<ResearchAlertSchedulerHealth> {
  return load(resolve(/* turbopackIgnore: true */ filePath));
}

export async function updateResearchAlertSchedulerHealth(
  update: ResearchAlertSchedulerHealthUpdate,
  filePath = HEALTH_FILE,
): Promise<ResearchAlertSchedulerHealth> {
  const file = resolve(/* turbopackIgnore: true */ filePath);
  return serialized(file, async () => {
    const current = await load(file);
    const next = parseResearchAlertSchedulerHealth({
      ...current,
      ...update,
      version: 1,
      updatedAt: new Date().toISOString(),
    });
    await save(file, next);
    return next;
  });
}
