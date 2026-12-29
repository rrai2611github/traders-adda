"use client";

import { useMemo, useState } from "react";
import type { MarketCues } from "@/lib/market/globalCues";
import {
  buildDailyBrief,
  formatDailyBriefText,
  type DailyBriefSheet,
} from "@/lib/screen/dailyBrief";
import { buildTopPicks, highlightPicks, TOP_PICK_STATUS_LABEL } from "@/lib/screen/topPicks";
import { useWeeklyTop5 } from "@/hooks/useWeeklyTop5";
import type { ScanRow } from "@/hooks/useScreenScan";
import type { MorningBrief } from "@/lib/screen/morningBrief";
import type { SectorHeatLine } from "@/lib/screen/sectorHeatmap";

const whole = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const inr = (v: number) => `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const signed = (v: number, d = 2) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}`;
const tone = (v: number) => (v > 0 ? "text-emerald-700" : v < 0 ? "text-rose-700" : "text-slate-500");

function Card({ title, right, wide, children }: { title: string; right?: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className={`min-w-0 rounded-xl border border-border bg-white p-3${wide ? " lg:col-span-2" : ""}`}>
      <div className="flex items-center justify-between gap-2 border-l-[3px] border-[var(--gold)] pl-2">
        <h4 className="text-[11px] font-extrabold tracking-wide text-foreground">{title}</h4>
        {right && <span className="shrink-0 text-[10px] font-semibold text-muted">{right}</span>}
      </div>
      <div className="pt-2">{children}</div>
    </section>
  );
}

function QuoteRows({ lines }: { lines: ReadonlyArray<{ label: string; value: string; changePercent: number; inverseTone?: boolean }> }) {
  return (
    <ul className="divide-y divide-slate-100">
      {lines.map((l) => (
        <li key={l.label} className="flex items-baseline justify-between gap-2 py-1 text-[11px]">
          <span className="min-w-0 truncate font-semibold text-slate-700">{l.label}</span>
          <span className="shrink-0 font-semibold tabular-nums text-foreground">
            {l.value} <b className={tone(l.inverseTone ? -l.changePercent : l.changePercent)}>{signed(l.changePercent)}%</b>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Broker-style Daily Market Brief board: same section order as the pre-open email sheet. */
export function DailyBriefBoard({
  brief,
  cues,
  rows,
  sectorHeat,
  generatedAt,
}: {
  brief: MorningBrief;
  cues: MarketCues;
  /** Same scan rows as the Traders Adda Picks list on the login screen. */
  rows: ReadonlyArray<ScanRow>;
  sectorHeat?: ReadonlyArray<SectorHeatLine> | null;
  generatedAt: number;
}) {
  const [copied, setCopied] = useState(false);
  const { data: top5 } = useWeeklyTop5();
  // Exact same merged Top Picks and selection as the login preview.
  const actionable = useMemo(
    () => highlightPicks(buildTopPicks(rows, top5?.picks ?? [])).map((p) => ({
      symbol: p.symbol,
      status: TOP_PICK_STATUS_LABEL[p.tag],
      price: p.price,
    })),
    [rows, top5],
  );
  const sheet = useMemo<DailyBriefSheet>(
    () => buildDailyBrief({ brief, headlines: [], actionable, sectorHeat, generatedAt }),
    [brief, actionable, sectorHeat, generatedAt],
  );
  const briefText = useMemo(() => formatDailyBriefText(sheet), [sheet]);

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-white">
      <div className="h-1 bg-[var(--gold)]" />
      <div className="flex flex-wrap items-start justify-between gap-3 bg-[var(--navy)] px-4 py-3 text-white">
        <div className="min-w-0">
          <div className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[var(--gold)]">Daily Market Brief</div>
          <div className="mt-0.5 text-sm font-black sm:text-base">{sheet.dateLabel}</div>
          <div className="mt-0.5 text-[10px] font-semibold tracking-wider text-slate-400">{sheet.strapline}</div>
        </div>
        <button
          type="button"
          className="rounded-lg border border-white/20 px-2.5 py-1 text-[11px] font-bold text-slate-200 transition hover:bg-white/10"
          onClick={() => {
            void navigator.clipboard?.writeText(briefText).then(
              () => { setCopied(true); setTimeout(() => setCopied(false), 2000); },
              () => setCopied(false),
            );
          }}
        >
          {copied ? "Copied ✓" : "Copy brief"}
        </button>
      </div>

      <div className="grid gap-2.5 p-3 lg:grid-cols-2">
        <Card title="Market snapshot (previous close)" right="NSE close">
          {sheet.snapshot.length ? (
            <div className="grid grid-cols-3 gap-1.5">
              {sheet.snapshot.map((s) => (
                <div key={s.label} className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5">
                  <div className="truncate text-[10px] font-bold text-muted">{s.label}</div>
                  <div className="font-mono text-sm font-black tabular-nums text-foreground">{whole.format(s.close)}</div>
                  <div className={`font-mono text-[10px] font-black ${tone(s.changePercent)}`}>{signed(s.changePercent)}%</div>
                </div>
              ))}
            </div>
          ) : <p className="text-[11px] text-muted">Index closes unavailable this morning.</p>}
        </Card>

        <Card title="Global markets (overnight)" right="colour = effect on India">
          {sheet.globalMarkets.length ? sheet.globalMarkets.map((g, i) => (
            <div key={g.title} className={i ? "mt-2 border-t border-slate-100 pt-2" : ""}>
              <div className="text-[9px] font-extrabold uppercase tracking-wider text-muted">{g.title}</div>
              <QuoteRows lines={g.lines} />
            </div>
          )) : <p className="text-[11px] text-muted">Overnight cue feed unavailable this morning.</p>}
        </Card>

        <Card title="Commodities & currency">
          {sheet.commoditiesCurrency.length
            ? <QuoteRows lines={sheet.commoditiesCurrency} />
            : <p className="text-[11px] text-muted">Unavailable.</p>}
        </Card>

        <Card title="Focus at a glance">
          <ul className="space-y-1 text-[11px] leading-5 text-slate-700">
            {sheet.focusBullets.map((b, i) => (
              <li key={i} className="flex gap-1.5"><span className="font-black text-[var(--gold-strong)]">•</span><span>{b}</span></li>
            ))}
          </ul>
        </Card>

        <Card title="Actionable" right="rule-based research">
          {sheet.actionable.length ? (
            <ul className="divide-y divide-slate-100">
              {sheet.actionable.map((a) => (
                <li key={a.symbol} className="flex items-center justify-between gap-2 py-1 text-[11px]">
                  <span className="font-extrabold text-foreground">{a.symbol}</span>
                  <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[9px] font-extrabold uppercase text-sky-800">{a.status}</span>
                  <span className="font-mono font-bold tabular-nums text-foreground">{a.price != null ? inr(a.price) : "—"}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] font-semibold text-amber-900">
              No Buy-ready idea on the last completed close — watchlist day.
            </p>
          )}
          <p className="pt-1.5 text-[10px] leading-4 text-muted">{sheet.actionableNote}</p>
        </Card>

        <Card title="Technical view — key levels" right="floor pivots">
          {sheet.keyLevels.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-[10px] tabular-nums">
                <thead className="text-[9px] uppercase text-muted">
                  <tr><th className="py-1 text-left">Index</th><th className="py-1 text-right text-emerald-700">R2 / R1</th><th className="py-1 text-right">Pivot</th><th className="py-1 text-right text-rose-700">S1 / S2</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sheet.keyLevels.map((l) => (
                    <tr key={l.key}>
                      <td className="py-1 font-extrabold text-foreground">{l.label} <span className={`font-bold ${tone(l.changePercent)}`}>{signed(l.changePercent)}%</span></td>
                      <td className="py-1 text-right font-bold text-emerald-700">{whole.format(l.resistance2)} / {whole.format(l.resistance1)}</td>
                      <td className="py-1 text-right font-black text-foreground">{whole.format(l.pivot)}</td>
                      <td className="py-1 text-right font-bold text-rose-700">{whole.format(l.support1)} / {whole.format(l.support2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="text-[11px] text-muted">Previous-session ranges unavailable.</p>}
          <p className="pt-1 text-[10px] text-muted">Floor pivots from the last session&apos;s range — not option OI walls.</p>
        </Card>

        <Card title="Sector-wise outlook">
          {sheet.sectorOutlook.length ? (
            <ul className="divide-y divide-slate-100">
              {sheet.sectorOutlook.map((s) => (
                <li key={s.sector} className="flex items-baseline justify-between gap-2 py-1 text-[11px]">
                  <span className="min-w-0 truncate font-bold text-foreground">
                    {s.sector} <span className="font-medium text-muted">· {s.advancing}/{s.total} up{s.above50Percent == null ? "" : ` · ${Math.round(s.above50Percent)}% &gt;50D`}</span>
                  </span>
                  <b className={`shrink-0 font-mono ${tone(s.changePercent)}`}>{signed(s.changePercent)}%</b>
                </li>
              ))}
            </ul>
          ) : <p className="text-[11px] text-muted">Sector heat unavailable this morning.</p>}
          {sheet.sectorNotes.length > 0 && (
            <p className="mt-1 border-t border-slate-100 pt-1.5 text-[10px] leading-4 text-slate-600">{sheet.sectorNotes.join(" · ")}</p>
          )}
        </Card>

        <Card title="Institutional activity (cash)">
          <p className="text-[11px] leading-5 text-muted">{sheet.institutionalLine}</p>
        </Card>

        <Card title="Market outlook today" right="rule-based conditions" wide>
          <p className="text-[11px] leading-5 text-slate-700">{sheet.marketOutlookLine}</p>
          <p className="pt-1.5 text-[10px] leading-4 text-muted">Not included here: {sheet.notIncluded.join("; ")}.</p>
          {sheet.unavailable.length > 0 && <p className="pt-1 text-[10px] text-muted">Unavailable this morning: {sheet.unavailable.join(", ")}.</p>}
        </Card>
      </div>
      <div className="border-t border-border bg-slate-50 px-4 py-2 text-[10px] text-muted">
        {cues.generatedAt ? `Cue feed timestamp: ${new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(cues.generatedAt)} IST · ` : ""}
        Automated, rule-based research output — not investment advice.
      </div>
    </div>
  );
}
