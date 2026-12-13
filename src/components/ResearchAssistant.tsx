"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "./AppShell";
import { WorkspaceFrame, WorkspaceHero } from "./WorkspaceShell";
import { APPLICATION_INTENTS, QUESTIONS, type ResearchAnswer } from "@/lib/assistant/research";
import { SymbolSearch } from "./SymbolSearch";

const timestamp = (at: number | null) => at == null ? "Not recorded" : new Date(at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST";
type Turn = { question: string; answer?: ResearchAnswer; error?: string };

const CHECK_STYLE = {
  pass: { icon: "✓", className: "bg-emerald-600 text-white" },
  warn: { icon: "!", className: "bg-amber-500 text-white" },
  fail: { icon: "✕", className: "bg-rose-600 text-white" },
  na: { icon: "–", className: "bg-slate-300 text-slate-700" },
} as const;

const VERDICT_STYLE = {
  ready: "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200",
  partly: "bg-amber-50 text-amber-900 ring-1 ring-amber-200",
  "not-yet": "bg-rose-50 text-rose-800 ring-1 ring-rose-200",
} as const;

function followUps(answer: ResearchAnswer): string[] {
  const symbol = answer.symbols[0];
  if (answer.focus === "radar") return ["Why these stocks?", "How is the market / breadth gate?", "What are the main risks in this shortlist?"];
  if (answer.focus === "market") return ["Which stocks should I keep on my radar?", "Which strategy do we use?", "How are the paper results?"];
  if (answer.focus === "performance" || answer.focus === "operations" || answer.focus === "strategy" || answer.focus === "features") return ["How is the market / breadth gate?", "Which stocks should I keep on my radar?", "How are the paper results?"];
  if (!symbol) return QUESTIONS.slice(0, 4) as unknown as string[];
  if (answer.focus === "readiness") return [`What changed for ${symbol} since the last close?`, `What are the main risks for ${symbol}?`, `Show entry, stop and exit for ${symbol}`];
  if (answer.focus === "changes") return [`Why is ${symbol} not buy-ready?`, `What are the main risks for ${symbol}?`, `Is ${symbol} extended or late?`];
  return [
    `Why is ${symbol} not buy-ready?`,
    `What changed for ${symbol} since the last close?`,
    `What are the main risks for ${symbol}?`,
    `Show entry, stop and exit for ${symbol}`,
    answer.symbols[1] ? `Compare ${answer.symbols[0]} and ${answer.symbols[1]}` : `Is ${symbol} extended or late?`,
  ];
}

export function ResearchAssistant() {
  const params = useSearchParams();
  const [stock, setStock] = useState(params.get("symbol") ?? "");
  const [compare, setCompare] = useState(params.get("compare") ?? "");
  const [question, setQuestion] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<number | null>(null);
  const controller = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement | null>(null);
  const askedFromUrl = useRef(false);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [turns, busy]);

  async function ask(message: string) {
    if (busy) return;
    setBusy(true);
    controller.current = new AbortController();
    const symbols = [stock, compare].map((s) => s.trim().toUpperCase()).filter(Boolean);
    const previousAnswer = turns.at(-1)?.answer;
    const context = previousAnswer?.focus;
    const turn: Turn = { question: message };
    setTurns((previous) => [...previous.slice(-9), turn]);
    setQuestion("");
    try {
      const response = await fetch("/api/assistant", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ message, symbols, ...(context ? { context } : {}) }), signal: controller.current.signal,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? `Research failed (${response.status}).`);
      setTurns((previous) => [...previous.slice(0, -1), { ...turn, answer: body }]);
      setNames((previous) => ({ ...previous, ...Object.fromEntries((body as ResearchAnswer).stocks.map((s) => [s.symbol, s.name])) }));
      const answer: ResearchAnswer = body;
      if (!APPLICATION_INTENTS.includes(answer.focus) && answer.symbols.length) {
        setStock(answer.symbols[0]);
        setCompare(answer.symbols[1] ?? "");
      }
    } catch (error) {
      if (!controller.current.signal.aborted) setTurns((previous) => [...previous.slice(0, -1), { ...turn, error: error instanceof Error ? error.message : "Research unavailable." }]);
    } finally { setBusy(false); }
  }

  useEffect(() => {
    const q = params.get("q")?.trim();
    if (!q || askedFromUrl.current) return;
    askedFromUrl.current = true;
    void ask(q);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- run once from URL intent
  }, []);

  const lastAnswer = useMemo(() => [...turns].reverse().find((t) => t.answer)?.answer, [turns]);

  async function copyAnswer(answer: ResearchAnswer, index: number) {
    const text = [answer.title, answer.summary, ...answer.stocks.flatMap((s) => [`${s.symbol} (${s.name})`, `Outlook: ${s.outlook.label}`, s.status, ...s.risks.slice(0, 3).map((r) => `Risk: ${r}`)])].join("\n");
    try { await navigator.clipboard.writeText(text); setCopied(index); setTimeout(() => setCopied((v) => v === index ? null : v), 1500); } catch {}
  }

  return <AppShell current="assistant">
    <div className="mx-auto max-w-[1280px] space-y-4 p-4 lg:p-6">
      <WorkspaceFrame><WorkspaceHero title="Stock analysis assistant" eyebrow="Rule-based • No LLM" icon="search"
        description="Ask about a stock setup, buy-ready checklist, risks, entry/stop/exit, market breadth, or app status. Answers are computed from approved app data only — no external AI model, no price predictions, and no trade execution." /></WorkspaceFrame>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <div role="log" aria-label="Research conversation" aria-live="polite" aria-busy={busy} className="space-y-5">
            {!turns.length && <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm leading-6 text-slate-600 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-black uppercase tracking-wide text-emerald-800 ring-1 ring-emerald-200">App data only</span>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600">No predictions</span>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600">Shows freshness</span>
              </div>
              <p className="mt-3"><b className="text-slate-900">Ask a stock question directly.</b> Try: &ldquo;Summarize SBIN setup&rdquo;, &ldquo;Is it buy-ready?&rdquo;, &ldquo;What changed since last close?&rdquo;, &ldquo;What are its risks?&rdquo;, &ldquo;Show entry, stop and exit&rdquo;, or &ldquo;Why is RELIANCE on radar?&rdquo;.</p>
              <p className="mt-2 text-xs text-slate-500">Bullish trend is not buy approval. Missing or stale data is called out.</p>
            </div>}

            {turns.map((turn, index) => <section key={index} className="space-y-3">
              <div className="ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-emerald-700 p-4 text-white shadow-sm"><p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-emerald-100">You</p><h2 className="break-words text-sm font-semibold">{turn.question}</h2></div>
              <div className="rounded-2xl rounded-tl-sm border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-emerald-700">Assistant • App data only</p>
                  {turn.answer && <button type="button" onClick={() => void copyAnswer(turn.answer!, index)} className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-50">{copied === index ? "Copied" : "Copy summary"}</button>}
                </div>
                {!turn.answer && !turn.error && <div className="space-y-2" role="status"><div className="skeleton h-4 w-48 rounded" /><div className="skeleton h-4 w-full rounded" /><div className="skeleton h-4 w-5/6 rounded" /><p className="pt-1 text-sm text-slate-500">Reading the research snapshot...</p></div>}
                {turn.error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{turn.error}</p>}
                {turn.answer && <>
                  <h3 className="text-sm font-bold text-slate-800">{turn.answer.title}</h3>
                  <p className="mt-1 text-sm leading-6 text-slate-600">{turn.answer.summary}</p>
                  <p className="mt-2 text-xs text-slate-500">Report read: {timestamp(turn.answer.readAt)}. Underlying source times may differ.</p>

                  {turn.answer.focus === "radar" && turn.answer.sections.slice(0, 2).map((s) => <div key={s.title} className="my-3 rounded-xl bg-slate-50 p-3"><h3 className="text-sm font-bold text-slate-800">{s.title}</h3>{s.lines.map((line) => <p key={line} className="mt-1 text-xs leading-5 text-slate-600">{line}</p>)}</div>)}

                  {turn.answer.stocks.length > 0 && <div className="mt-3 grid gap-4 lg:grid-cols-2">{turn.answer.stocks.map((s, candidateIndex) => <article key={s.symbol} className="min-w-0 rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="font-extrabold text-slate-900">{turn.answer?.focus === "radar" ? `${candidateIndex + 1}. ` : ""}{s.symbol} — {s.name}</h3>
                      <span className={`rounded-lg px-2.5 py-1 text-xs font-extrabold ${s.outlook.label === "Bullish" ? "bg-emerald-50 text-emerald-800" : s.outlook.label === "Bearish" ? "bg-rose-50 text-rose-800" : "bg-slate-100 text-slate-700"}`}>{s.outlook.label}</span>
                    </div>
                    <p className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Daily trend • not a forecast</p>
                    <p className="mt-2 text-xs leading-5 text-slate-600">{s.outlook.explanation}</p>
                    <p className="my-2 text-sm font-bold text-emerald-700">{s.status}</p>
                    {turn.answer?.focus === "changes" && <ul className="mt-2 list-inside list-disc space-y-1 text-xs leading-5 text-slate-600">{s.changeNotes.map((note) => <li key={note}>{note}</li>)}</ul>}
                    {turn.answer?.focus === "radar" && <p className="text-xs leading-5 text-slate-600">{s.evidence[0]} {s.evidence[3]}</p>}

                    <details open={turn.answer?.focus !== "radar"} className="mt-2">
                      <summary className="cursor-pointer text-xs font-bold text-emerald-700">Facts, risks and reference levels</summary>
                      <p className="mt-2 break-words rounded-lg bg-slate-50 p-2 text-xs leading-5 text-slate-500">{s.source} • Session {s.session ?? "unavailable"}<br />Provider/session: {timestamp(s.quoteAt)}<br />Fetched: {timestamp(s.fetchedAt)}</p>
                      <dl className="my-3 grid grid-cols-2 gap-3">{s.metrics.map((m) => <div key={m.label} className="min-w-0"><dt className="text-xs text-slate-500">{m.label}</dt><dd className="break-words text-sm font-bold text-slate-900">{m.value}</dd></div>)}</dl>
                      {s.checklist && <div className="my-3 rounded-xl border border-slate-200 bg-white p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-xs font-bold text-slate-800">Buy-ready checklist</h4>
                          <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${VERDICT_STYLE[s.checklist.verdict]}`}>{s.checklist.headline}</span>
                        </div>
                        <ul className="mt-2 space-y-1.5">
                          {s.checklist.items.map((item) => <li key={item.key} className="flex items-start gap-2 text-xs">
                            <span aria-label={item.state} className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10.5px] font-black ${CHECK_STYLE[item.state].className}`}>{CHECK_STYLE[item.state].icon}</span>
                            <span className="min-w-0"><b className="text-slate-800">{item.label}</b><span className="block text-[11px] leading-5 text-slate-500">{item.detail}</span></span>
                          </li>)}
                        </ul>
                        <p className="mt-2 text-[11px] text-slate-500">Same rules as the app&apos;s trade checklist. A pass is not a buy signal.</p>
                      </div>}
                      {[{ title: "Measured evidence", lines: s.evidence, focus: "setup" }, { title: "Risks / limitations", lines: s.risks, focus: "risks" }, { title: "Reference levels (plan)", lines: s.levels, focus: "levels" }, { title: "Missing information", lines: s.missing, focus: "" }].sort((a,b) => Number(b.focus === turn.answer?.focus) - Number(a.focus === turn.answer?.focus)).map(({title, lines}) =>
                        <div key={title} className="mt-3"><h4 className="text-xs font-bold text-slate-800">{title}</h4><ul className="mt-1 list-inside list-disc space-y-1 text-xs leading-5 text-slate-600">{lines.map((line) => <li key={line}>{line}</li>)}</ul></div>)}
                    </details>
                  </article>)}</div>}

                  {turn.answer.sections.slice(turn.answer.focus === "radar" ? 2 : 0).map((s) => <div key={s.title} className="my-3 rounded-xl bg-slate-50 p-3"><h3 className="text-sm font-bold text-slate-800">{s.title}</h3>{s.lines.map((line) => <p key={line} className="mt-1 text-xs leading-5 text-slate-600">{line}</p>)}</div>)}

                  <div className="mt-3 flex flex-wrap gap-3">{turn.answer.sources.map((s) => <Link key={s.href} href={s.href} className="text-xs font-bold text-emerald-700 underline">{s.label}</Link>)}</div>

                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">Suggested follow-ups</p>
                    <div className="flex flex-wrap gap-2">{followUps(turn.answer).map((q) => <button type="button" key={q} disabled={busy} onClick={() => void ask(q)} className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{q}</button>)}</div>
                  </div>
                </>}
              </div>
            </section>)}
            <div ref={end} />
          </div>

          <form onSubmit={(event) => { event.preventDefault(); if (question.trim()) void ask(question.trim()); }} className="sticky bottom-3 space-y-3 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-lg backdrop-blur">
            <div><h2 className="text-sm font-bold text-slate-800">Ask a question</h2><p className="mt-1 text-xs text-slate-500">Selected stocks stay for follow-ups. Application-wide questions need no stock.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">{[{label: "Stock", value: stock, change: setStock, other: compare}, {label: "Compare with (optional)", value: compare, change: setCompare, other: stock}].map((field) =>
                <div key={field.label} className="min-w-0"><p className="mb-1 text-xs font-bold text-slate-700">{field.label}</p>
                  <SymbolSearch equitiesOnly fullWidth disabled={busy} label={`Search ${field.label}`} existing={[field.other].filter(Boolean)} onSelect={field.change} onChoose={(s) => setNames((previous) => ({...previous, [s.symbol]: s.name}))} />
                  {field.value && <div className="mt-2 flex items-start justify-between gap-2 rounded-xl bg-emerald-50 p-2 text-xs text-emerald-800"><span className="min-w-0 break-words"><b>{field.value}</b>{names[field.value] ? ` — ${names[field.value]}` : ""}</span><button type="button" disabled={busy} aria-label={`Remove ${field.value}`} onClick={() => field.change("")} className="font-bold">Remove</button></div>}
                </div>)}</div>
            </div>
            <div className="flex items-end gap-2"><textarea aria-label="Message" value={question} onChange={(e) => setQuestion(e.target.value)} disabled={busy} maxLength={500} rows={2} required placeholder="Ask about a stock, setup, risk, or market..." onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (question.trim()) void ask(question.trim()); } }} className="min-w-0 flex-1 resize-y rounded-xl border border-slate-200 p-3 text-sm" /><button disabled={busy || !question.trim()} className="rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50">{busy ? "Reading..." : "Send"}</button></div>
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-slate-500">Enter to send • Shift+Enter for a new line. Last 10 replies, page memory only.</p><button type="button" disabled={busy} onClick={() => setTurns([])} className="text-xs font-bold text-slate-500 hover:text-slate-700">Clear conversation</button></div>
          </form>
        </div>

        <aside className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-800">Quick questions</h2>
            <p className="mt-1 text-xs text-slate-500">Use these for common analysis tasks.</p>
            <div className="mt-3 flex flex-col gap-2">{QUESTIONS.map((q) => <button type="button" key={q} disabled={busy} onClick={() => void ask(q)} className="rounded-xl border border-slate-200 px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{q}</button>)}</div>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900">
            <p className="font-bold">Safety notes</p>
            <ul className="mt-2 list-inside list-disc space-y-1">
              <li>Research only, not investment advice.</li>
              <li>No price predictions or guarantees.</li>
              <li>No order placement or settings changes.</li>
              <li>Uses app snapshot data; stale/missing data is shown.</li>
            </ul>
          </div>
          {lastAnswer && <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-800">Current context</h2>
            <p className="mt-2 text-xs text-slate-600">Last focus: <b className="text-slate-900">{lastAnswer.focus}</b></p>
            {lastAnswer.symbols.length > 0 && <p className="mt-1 text-xs text-slate-600">Stocks: <b className="text-slate-900">{lastAnswer.symbols.join(", ")}</b></p>}
            <p className="mt-1 text-xs text-slate-500">Report read: {timestamp(lastAnswer.readAt)}</p>
          </div>}
          <Link href="/" className="inline-block text-sm font-bold text-emerald-700">Back to Today</Link>
        </aside>
      </div>
    </div>
  </AppShell>;
}
