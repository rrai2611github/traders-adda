export type PlanStatus = "watching" | "triggered" | "active" | "hit_t1" | "hit_t2" | "stopped" | "invalidated" | "closed" | "expired";

export interface UserPlan {
  id: number;
  symbol: string;
  name: string;
  horizon: "swing" | "positional" | "longterm";
  status: PlanStatus;
  triggerPrice: number | null;
  stopPrice: number | null;
  target1Price: number | null;
  target2Price: number | null;
  quantity: number | null;
  riskAmount: number | null;
  note: string;
  source: string;
  statusNote: string;
  statusPrice: number | null;
  statusAt: number | null;
  lastEvaluatedAt: number | null;
  lastEvaluatedPrice: number | null;
  analysisSnapshot: PlanAnalysisSnapshot | null;
  outcomeReview?: PlanOutcomeReview | null;
  createdAt: number;
  updatedAt: number;
}

export interface PlanAnalysisSnapshot {
  version: 1;
  capturedAt: number;
  asOf: number;
  sessionDateKey: string;
  dataSourceId: string;
  provisional: boolean;
  inputs: {
    close: number;
    atr: number;
    swingLow: number;
    ema21: number;
    ema50: number | null;
    sma50: number | null;
    sma100: number | null;
    high52: number;
  };
  marketBreadthPercent: number | null;
  benchmarkPrice: number | null;
  sizing: {
    capital: number;
    riskPercent: number;
    quantity: number;
    invested: number;
    maxLoss: number;
  } | null;
}

export interface PlanOutcomeMilestone {
  sessions: 5 | 20 | 60;
  observedSessions: number;
  state: "pending" | "ready" | "unavailable";
  asOfSessionDate: string | null;
  stockReturnPercent: number | null;
  benchmarkReturnPercent: number | null;
  relativeReturnPercent: number | null;
  levelTouches: {
    entry: boolean;
    stop: boolean;
    target1: boolean;
    target2: boolean;
    ambiguousSameSession: boolean;
  } | null;
}

export interface PlanOutcomeReview {
  snapshotAsOf: number;
  latestCompletedSessionDate: string | null;
  stale: boolean;
  milestones: PlanOutcomeMilestone[];
}

export interface NewPlanInput {
  symbol: string;
  name?: string;
  horizon?: string;
  triggerPrice?: number | null;
  stopPrice?: number | null;
  target1Price?: number | null;
  target2Price?: number | null;
  quantity?: number | null;
  riskAmount?: number | null;
  note?: string;
  source?: string;
  analysisSnapshot?: unknown;
}

export class PlanInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlanInputError";
  }
}

export const PLAN_STATUS_LABEL: Record<PlanStatus, string> = {
  watching: "Watching",
  triggered: "Triggered",
  active: "Active",
  hit_t1: "Hit T1",
  hit_t2: "Hit T2",
  stopped: "Stopped out",
  invalidated: "Invalidated",
  closed: "Closed",
  expired: "Expired",
};

export function isOpenPlanStatus(status: PlanStatus): boolean {
  return status === "watching" || status === "triggered" || status === "active";
}

function cleanSymbol(value: unknown): string {
  if (typeof value !== "string") throw new PlanInputError("Symbol is required.");
  const symbol = value.trim().toUpperCase().replace(/^NSE:/, "");
  if (!/^[A-Z0-9][A-Z0-9.&_-]{0,19}$/.test(symbol)) throw new PlanInputError("Invalid symbol.");
  return symbol;
}

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function cleanPrice(value: unknown, label: string): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) throw new PlanInputError(`${label} must be a valid price.`);
  const rounded = Number(n.toFixed(2));
  if (rounded <= 0) throw new PlanInputError(`${label} must be at least ₹0.01.`);
  return rounded;
}

function cleanQty(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) throw new PlanInputError("Quantity must be a positive number.");
  const quantity = Math.round(n);
  if (quantity < 1) throw new PlanInputError("Quantity must be at least one share.");
  return quantity;
}

function cleanSnapshot(value: unknown): PlanAnalysisSnapshot | null {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw new PlanInputError("Analysis snapshot must be an object.");
  const v = value as Record<string, unknown>;
  const inputs = v.inputs;
  if (v.version !== 1 || typeof v.asOf !== "number" || !Number.isSafeInteger(v.asOf)
    || v.asOf < 1 || v.asOf > Date.now() + 5 * 60_000) {
    throw new PlanInputError("Analysis snapshot version or timestamp is invalid.");
  }
  const sessionDate = typeof v.sessionDateKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.sessionDateKey)
    ? Date.parse(`${v.sessionDateKey}T00:00:00.000Z`)
    : Number.NaN;
  if (typeof v.sessionDateKey !== "string" || !Number.isFinite(sessionDate)
    || new Date(sessionDate).toISOString().slice(0, 10) !== v.sessionDateKey) {
    throw new PlanInputError("Analysis snapshot session date is invalid.");
  }
  if (new Date(v.asOf + 330 * 60_000).toISOString().slice(0, 10) !== v.sessionDateKey) {
    throw new PlanInputError("Analysis snapshot timestamp does not match its session date.");
  }
  const capturedAt = v.capturedAt == null ? Date.now() : v.capturedAt;
  if (typeof capturedAt !== "number" || !Number.isSafeInteger(capturedAt) || capturedAt < 1 || capturedAt > Date.now() + 5 * 60_000) {
    throw new PlanInputError("Analysis snapshot capture time is invalid.");
  }
  if (typeof v.dataSourceId !== "string" || !/^[a-z0-9_-]{1,32}$/i.test(v.dataSourceId)) {
    throw new PlanInputError("Analysis snapshot data source is invalid.");
  }
  if (typeof v.provisional !== "boolean" || inputs == null || typeof inputs !== "object" || Array.isArray(inputs)) {
    throw new PlanInputError("Analysis snapshot inputs are invalid.");
  }
  const facts = inputs as Record<string, unknown>;
  const cleanFact = (key: string, label: string): number => {
    const n = cleanPrice(facts[key], label);
    if (n == null) throw new PlanInputError(`${label} is required in the analysis snapshot.`);
    return n;
  };
  const cleanOptionalFact = (key: string, label: string): number | null => cleanPrice(facts[key], label);
  const breadth = v.marketBreadthPercent == null ? null : Number(v.marketBreadthPercent);
  if (breadth != null && (!Number.isFinite(breadth) || breadth < 0 || breadth > 100)) {
    throw new PlanInputError("Analysis snapshot breadth must be between 0 and 100.");
  }
  let sizing: PlanAnalysisSnapshot["sizing"] = null;
  if (v.sizing != null) {
    if (typeof v.sizing !== "object" || Array.isArray(v.sizing)) throw new PlanInputError("Analysis snapshot sizing is invalid.");
    const size = v.sizing as Record<string, unknown>;
    const capital = cleanPrice(size.capital, "Account value");
    const riskPercent = Number(size.riskPercent);
    const quantity = cleanQty(size.quantity);
    const invested = cleanPrice(size.invested, "Invested amount");
    const maxLoss = cleanPrice(size.maxLoss, "Maximum planned risk");
    if (capital == null || invested == null || maxLoss == null || quantity == null
      || !Number.isFinite(riskPercent) || riskPercent <= 0 || riskPercent > 100) {
      throw new PlanInputError("Analysis snapshot sizing is incomplete.");
    }
    sizing = { capital, riskPercent, quantity, invested, maxLoss };
  }
  return {
    version: 1,
    capturedAt,
    asOf: v.asOf,
    sessionDateKey: v.sessionDateKey,
    dataSourceId: v.dataSourceId,
    provisional: v.provisional,
    inputs: {
      close: cleanFact("close", "Saved price"),
      atr: cleanFact("atr", "ATR"),
      swingLow: cleanFact("swingLow", "Swing low"),
      ema21: cleanFact("ema21", "EMA 21"),
      ema50: cleanOptionalFact("ema50", "EMA 50"),
      sma50: cleanOptionalFact("sma50", "SMA 50"),
      sma100: cleanOptionalFact("sma100", "SMA 100"),
      high52: cleanFact("high52", "52-week high"),
    },
    marketBreadthPercent: breadth == null ? null : Number(breadth.toFixed(2)),
    benchmarkPrice: cleanPrice(v.benchmarkPrice, "Benchmark price"),
    sizing,
  };
}

export function parseNewPlan(input: unknown): NewPlanInput & { symbol: string; horizon: "swing" | "positional" | "longterm"; name: string; note: string; source: string } {
  if (input === null || typeof input !== "object" || Array.isArray(input)) throw new PlanInputError("Plan payload must be an object.");
  const v = input as Record<string, unknown>;
  const symbol = cleanSymbol(v.symbol);
  let horizon: "swing" | "positional" | "longterm" = "swing";
  if (v.horizon != null) {
    if (typeof v.horizon !== "string") throw new PlanInputError("Invalid plan horizon.");
    const horizonRaw = v.horizon.trim().toLowerCase();
    if (horizonRaw === "positional") horizon = "positional";
    else if (horizonRaw === "longterm") horizon = "longterm";
    else if (horizonRaw !== "swing") throw new PlanInputError("Invalid plan horizon.");
  }
  const triggerPrice = cleanPrice(v.triggerPrice, "Trigger");
  const stopPrice = cleanPrice(v.stopPrice, "Stop");
  const target1Price = cleanPrice(v.target1Price, "Target 1");
  const target2Price = cleanPrice(v.target2Price, "Target 2");
  if (triggerPrice != null && stopPrice != null && stopPrice >= triggerPrice) {
    throw new PlanInputError("For a long plan, the stop must be below the trigger.");
  }
  if (triggerPrice != null && target1Price != null && target1Price <= triggerPrice) {
    throw new PlanInputError("Target 1 must be above the trigger.");
  }
  if (triggerPrice != null && target2Price != null && target2Price <= triggerPrice) {
    throw new PlanInputError("Target 2 must be above the trigger.");
  }
  if (target1Price != null && target2Price != null && target2Price <= target1Price) {
    throw new PlanInputError("Target 2 must be above Target 1.");
  }
  return {
    symbol,
    name: cleanText(v.name, 80),
    horizon,
    triggerPrice,
    stopPrice,
    target1Price,
    target2Price,
    quantity: cleanQty(v.quantity),
    riskAmount: cleanPrice(v.riskAmount, "Risk amount"),
    note: cleanText(v.note, 280),
    source: cleanText(v.source, 40) || "manual",
    analysisSnapshot: cleanSnapshot(v.analysisSnapshot),
  };
}

export function rowToPlan(row: Record<string, unknown>): UserPlan {
  const asNum = (v: unknown): number | null => typeof v === "number" ? v : (typeof v === "string" && v.trim() ? Number(v) : null);
  const asTs = (v: unknown): number | null => {
    if (v instanceof Date) return v.getTime();
    if (typeof v === "string" || typeof v === "number") { const t = new Date(v).getTime(); return Number.isFinite(t) ? t : null; }
    return null;
  };
  const statusRaw = String(row.status ?? "watching");
  const status: PlanStatus = (["watching","triggered","active","hit_t1","hit_t2","stopped","invalidated","closed","expired"] as const).includes(statusRaw as PlanStatus)
    ? statusRaw as PlanStatus : "watching";
  const horizonRaw = String(row.horizon ?? "swing");
  const horizon = (horizonRaw === "positional" || horizonRaw === "longterm") ? horizonRaw : "swing";
  let storedPayload = row.plan_payload;
  if (typeof storedPayload === "string") {
    try {
      storedPayload = JSON.parse(storedPayload) as unknown;
    } catch {
      throw new Error("Stored plan snapshot is not valid JSON.");
    }
  }
  const analysisSnapshot = storedPayload != null && typeof storedPayload === "object" && !Array.isArray(storedPayload)
    ? cleanSnapshot((storedPayload as Record<string, unknown>).analysisSnapshot)
    : null;
  return {
    id: Number(row.id),
    symbol: String(row.symbol ?? ""),
    name: String(row.name ?? ""),
    horizon,
    status,
    triggerPrice: asNum(row.trigger_price),
    stopPrice: asNum(row.stop_price),
    target1Price: asNum(row.target1_price),
    target2Price: asNum(row.target2_price),
    quantity: asNum(row.quantity) == null ? null : Math.round(asNum(row.quantity)!),
    riskAmount: asNum(row.risk_amount),
    note: String(row.note ?? ""),
    source: String(row.source ?? "manual"),
    statusNote: String(row.status_note ?? ""),
    statusPrice: asNum(row.status_price),
    statusAt: asTs(row.status_at),
    lastEvaluatedAt: asTs(row.last_evaluated_at),
    lastEvaluatedPrice: asNum(row.last_evaluated_price),
    analysisSnapshot,
    outcomeReview: null,
    createdAt: asTs(row.created_at) ?? Date.now(),
    updatedAt: asTs(row.updated_at) ?? Date.now(),
  };
}

export interface PlanEvaluation {
  status: PlanStatus;
  statusNote: string;
  statusPrice: number | null;
  statusAt: number | null;
}

/** Evaluate a long plan against a latest price. Conservative: only advance status, never auto-delete. */
export function evaluatePlan(plan: UserPlan, price: number, now: number): PlanEvaluation | null {
  if (!Number.isFinite(price) || price <= 0) return null;
  if (!isOpenPlanStatus(plan.status)) return null;
  const stop = plan.stopPrice;
  const t1 = plan.target1Price;
  const t2 = plan.target2Price;
  const trigger = plan.triggerPrice;

  // Priority for downside risk first.
  if (stop != null && price <= stop) {
    return { status: "stopped", statusNote: `Price hit stop (${stop}).`, statusPrice: price, statusAt: now };
  }
  if (t2 != null && price >= t2) {
    return { status: "hit_t2", statusNote: `Price hit target 2 (${t2}).`, statusPrice: price, statusAt: now };
  }
  if (t1 != null && price >= t1) {
    if (plan.status === "hit_t1") return null;
    return { status: "hit_t1", statusNote: `Price hit target 1 (${t1}).`, statusPrice: price, statusAt: now };
  }
  if (trigger != null && price >= trigger) {
    if (plan.status === "watching") {
      return { status: "triggered", statusNote: `Price crossed trigger (${trigger}).`, statusPrice: price, statusAt: now };
    }
  }
  return null;
}
