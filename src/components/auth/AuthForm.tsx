"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";

export type LoginPreviewItem = {
  symbol: string;
  name: string;
  status: string;
  tone: "good" | "info" | "warn" | "muted";
  rs: number;
  price: number;
};

export type LoginPreview = {
  title: string;
  subtitle: string;
  asOf: string;
  source: string;
  breadth50: number | null;
  items: LoginPreviewItem[];
};

/* Decorative preview data: symbol names only, no quotes, so the sign-in page never implies live prices. */
const TICKER = [
  "NIFTY 50",
  "BANK NIFTY",
  "RELIANCE",
  "SBIN",
  "INFY",
  "TCS",
  "HDFC BANK",
  "ICICI BANK",
  "LT",
  "BHARTIARTL",
  "ITC",
  "TATAMOTORS",
];

/* Open/close pairs in viewBox space (y grows downwards). The wick and body are derived so the chart stays valid. */
const CANDLES = [
  { x: 30, open: 188, close: 176 },
  { x: 64, open: 176, close: 184 },
  { x: 98, open: 184, close: 170 },
  { x: 132, open: 170, close: 176 },
  { x: 166, open: 176, close: 160 },
  { x: 200, open: 160, close: 152 },
  { x: 234, open: 152, close: 162 },
  { x: 268, open: 162, close: 144 },
  { x: 302, open: 144, close: 152 },
  { x: 336, open: 152, close: 132 },
  { x: 370, open: 132, close: 140 },
  { x: 404, open: 140, close: 120 },
  { x: 438, open: 120, close: 128 },
  { x: 472, open: 128, close: 106 },
  { x: 506, open: 106, close: 112 },
  { x: 540, open: 112, close: 94 },
];

const CHART_LINE =
  "M30 184 C 72 190 96 170 132 176 S 200 156 234 160 S 302 140 336 144 S 404 116 438 124 S 506 96 540 92";

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden="true">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A11.99 11.99 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.27 14.29A7.2 7.2 0 0 1 4.89 12c0-.8.14-1.57.38-2.29V6.62H1.29A11.99 11.99 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.98-3.09Z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.25 2.69 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75Z" />
    </svg>
  );
}

function PreviewChart() {
  return (
    <div className="relative mt-8 overflow-hidden rounded-2xl border border-[#1b2a42] bg-[#071224]/80 shadow-[0_24px_60px_-30px_rgba(0,0,0,0.9)] backdrop-blur">
      <div className="flex items-center justify-between gap-3 border-b border-[#1b2a42] px-4 py-3">
        <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-[#8fa4c7]">
          <span className="pulse-dot h-2 w-2 rounded-full bg-[#22c55e]" aria-hidden="true" />
          Market preview
        </span>
        <span className="rounded-full border border-[#2b3f61] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#7f93b8]">
          Illustrative
        </span>
      </div>

      <svg viewBox="0 0 560 250" className="h-44 w-full sm:h-52" aria-hidden="true">
        <defs>
          <linearGradient id="auth-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#e6b53c" stopOpacity="0.26" />
            <stop offset="100%" stopColor="#e6b53c" stopOpacity="0" />
          </linearGradient>
          <radialGradient id="auth-dot" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#e6b53c" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#e6b53c" stopOpacity="0" />
          </radialGradient>
        </defs>

        {[50, 100, 150, 200].map((y) => (
          <line key={`h-${y}`} x1="16" y1={y} x2="544" y2={y} stroke="#1a2c49" strokeWidth="1" strokeDasharray="3 7" />
        ))}
        {[120, 240, 360, 480].map((x) => (
          <line key={`v-${x}`} x1={x} y1="26" x2={x} y2="228" stroke="#152742" strokeWidth="1" />
        ))}

        <path d={`${CHART_LINE} L540 228 L30 228 Z`} fill="url(#auth-area)" />
        <path className="auth-chart-line" d={CHART_LINE} fill="none" stroke="#e6b53c" strokeWidth="2.5" strokeLinecap="round" />

        {CANDLES.map((candle, index) => {
          const up = candle.close < candle.open;
          const top = Math.min(candle.open, candle.close);
          const height = Math.max(Math.abs(candle.open - candle.close), 4);
          const color = up ? "#22c55e" : "#f43f5e";
          return (
            <g
              key={candle.x}
              className="auth-candle"
              style={{ animationDelay: `${index * 55}ms` }}
            >
              <line x1={candle.x} y1={top - 8} x2={candle.x} y2={top + height + 8} stroke={color} strokeWidth="1.6" opacity="0.75" />
              <rect x={candle.x - 5.5} y={top} width="11" height={height} rx="1.5" fill={color} opacity="0.9" />
            </g>
          );
        })}

        <circle className="auth-glow" cx="540" cy="92" r="18" fill="url(#auth-dot)" />
        <circle cx="540" cy="92" r="4" fill="#e6b53c" />
      </svg>

      <div className="auth-fade-x relative overflow-hidden border-t border-[#1b2a42] py-2.5" aria-hidden="true">
        <div className="auth-ticker flex w-max">
          {[0, 1].map((copy) => (
            <div key={copy} className="flex shrink-0 items-center gap-7 pr-7">
              {TICKER.map((symbol) => (
                <span key={`${copy}-${symbol}`} className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#7f93b8]">
                  <span className="h-1 w-1 rounded-full bg-[#e6b53c]/70" />
                  {symbol}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const TONE_CLASS: Record<LoginPreviewItem["tone"], string> = {
  good: "bg-emerald-400/15 text-emerald-300 ring-1 ring-emerald-400/25",
  info: "bg-sky-400/15 text-sky-300 ring-1 ring-sky-400/25",
  warn: "bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/25",
  muted: "bg-slate-400/10 text-slate-300 ring-1 ring-slate-400/20",
};

function formatInr(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "—";
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

const MOBILE_HIGHLIGHTS = [
  { title: "Market context", detail: "Breadth and regime frame each setup." },
  { title: "Explainable scans", detail: "See stages, checks, and risk flags." },
  { title: "Defined-risk plans", detail: "Review entries, stops, targets, and sizing." },
  { title: "Track and review", detail: "Save plans; review close-based outcomes." },
];

function MobileShowcase({ preview }: { preview?: LoginPreview | null }) {
  const items = preview?.items.slice(0, 3) ?? [];

  return (
    <div className="mt-4 space-y-3 lg:hidden">
      {preview && items.length > 0 && (
        <section aria-labelledby="mobile-scan-title" className="overflow-hidden rounded-2xl border border-[#294064] bg-gradient-to-br from-[#0d1b32] to-[#081225] p-3 shadow-[0_14px_36px_-24px_rgba(230,181,60,0.45)]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.16em] text-[#e6b53c]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#e6b53c]" aria-hidden="true" />
                Latest NSE scan
              </p>
              <h3 id="mobile-scan-title" className="mt-1 truncate text-sm font-black text-[#f4f7ff]">
                {preview.title.replace(/\s+\(live scan\)$/i, "")}
              </h3>
              <p className="mt-0.5 text-[10px] leading-4 text-[#8fa4c7]">{preview.subtitle}</p>
            </div>
            {preview.breadth50 != null && (
              <div className="shrink-0 rounded-xl border border-[#2b3f61] bg-[#0a1527]/80 px-2 py-1.5 text-right">
                <p className="text-[8px] font-bold uppercase tracking-[0.1em] text-[#7f93b8]">50-DMA breadth</p>
                <p className="mt-0.5 text-sm font-black tabular-nums text-[#e8eefb]">{preview.breadth50.toFixed(0)}%</p>
              </div>
            )}
          </div>

          <ul className="mt-2 divide-y divide-[#1b2a42] rounded-xl border border-[#1b2a42] bg-[#071224]/70 px-2.5">
            {items.map((item) => (
              <li key={item.symbol} className="flex min-w-0 items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-black text-[#f4f7ff]">
                    {item.symbol} <span className="ml-1 font-semibold text-[#9db0d0]">{formatInr(item.price)}</span>
                  </p>
                  <p className="truncate text-[9px] text-[#7f93b8]">{item.name} · RS {item.rs}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-1 text-[9px] font-bold ${TONE_CLASS[item.tone]}`}>{item.status}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[9px] leading-4 text-[#7187aa]">
            Snapshot as of {preview.asOf} IST · {preview.source}. Research only, not a recommendation.
          </p>
        </section>
      )}

      <section aria-labelledby="mobile-highlights-title">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="mobile-highlights-title" className="text-[9px] font-black uppercase tracking-[0.16em] text-[#8fa4c7]">
            Inside your research workspace
          </h3>
          <span className="text-[9px] font-semibold text-[#647a9d]">NSE · Research only</span>
        </div>
        <ul className="grid grid-cols-2 gap-2" aria-label="Workspace highlights">
          {MOBILE_HIGHLIGHTS.map((item) => (
            <li key={item.title} className="rounded-xl border border-[#1b2a42] bg-gradient-to-br from-[#0b172b]/90 to-[#081225]/80 px-2.5 py-2">
              <p className="text-[10.5px] font-bold leading-4 text-[#e8eefb]">{item.title}</p>
              <p className="mt-0.5 text-[9.5px] leading-4 text-[#8fa4c7]">{item.detail}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function AuthForm({ googleEnabled, preview }: { googleEnabled: boolean; preview?: LoginPreview | null }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      const result = await authClient.signIn.email({
        email: email.trim().toLowerCase(),
        password,
      });
      if (result.error) throw new Error(result.error.message || "Could not sign in.");
      router.replace("/");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function signInWithGoogle() {
    setBusy(true);
    setError(null);

    try {
      const result = await authClient.signIn.social({ provider: "google", callbackURL: "/" });
      if (result.error) throw new Error(result.error.message || "Could not sign in with Google.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Google sign-in failed. Please try again.");
      setBusy(false);
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#050d1f] text-[#e8eefb]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="auth-grid absolute inset-0 opacity-70" />
        <div className="auth-orb absolute -left-32 -top-40 h-[440px] w-[440px] rounded-full bg-[#1d4ed8]/20 blur-[110px]" />
        <div
          className="auth-orb absolute -bottom-48 -right-24 h-[520px] w-[520px] rounded-full bg-[#0f766e]/20 blur-[120px]"
          style={{ animationDelay: "-7s" }}
        />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(230,181,60,0.10),transparent_40%),linear-gradient(180deg,rgba(5,13,31,0.25),#050d1f_78%)]" />
      </div>

      <div className="relative mx-auto grid min-h-screen w-full max-w-7xl items-center gap-10 px-5 py-8 sm:px-8 lg:grid-cols-[1.1fr_0.9fr] lg:gap-14 lg:px-10 lg:py-10">
        <section className="auth-rise hidden min-w-0 lg:block">
          <div className="flex items-center gap-3">
            <Image
              src="/brand/traders-adda-logo-email.jpg"
              alt="Traders Adda logo"
              width={440}
              height={304}
              priority
              className="h-12 w-auto rounded-xl ring-1 ring-[#2b3f61]"
            />
            <div>
              <p className="text-sm font-black tracking-tight text-[#f4f7ff]">Traders Adda</p>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#7f93b8]">NSE research workspace</p>
            </div>
          </div>

          <span className="mt-8 inline-flex items-center gap-2 rounded-full border border-[#2b3f61] bg-[#0a1527]/80 px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#a9bcdd]">
            <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-[#22c55e]" aria-hidden="true" />
            NSE research workspace · Research only
          </span>

          <h1 className="mt-5 max-w-xl text-4xl font-black leading-[1.08] tracking-tight text-[#f4f7ff] sm:text-5xl">
            Trade the plan.
            <span className="mt-2 block bg-gradient-to-r from-[#f0c14b] via-[#e6b53c] to-[#b8860b] bg-clip-text text-transparent">
              Not the noise.
            </span>
          </h1>
          <p className="mt-5 max-w-lg text-sm leading-7 text-[#9db0d0]">
            Traders Adda brings market breadth, setup scanners, trade plans, and tracking into one calm daily workspace for NSE research.
          </p>

          {preview && preview.items.length > 0 ? (
            <div className="auth-features mt-8 max-w-xl rounded-2xl border border-[#263a5a] bg-[#081225]/80 p-4 backdrop-blur">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#e6b53c]">Live from our scan</p>
                  <h2 className="mt-1 text-sm font-black text-[#f4f7ff]">{preview.title}</h2>
                  <p className="mt-1 text-[11px] leading-5 text-[#8fa4c7]">{preview.subtitle}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] font-semibold text-[#7f93b8]">As of {preview.asOf} IST</p>
                  {preview.breadth50 != null && (
                    <p className="mt-1 text-[10px] font-semibold text-[#9db0d0]">Breadth (50-DMA): <span className="text-[#e8eefb]">{preview.breadth50.toFixed(0)}%</span></p>
                  )}
                </div>
              </div>
              <div className="mt-3 overflow-hidden rounded-xl border border-[#1b2a42]">
                <div className="grid grid-cols-[minmax(0,1.2fr)_auto_auto] gap-2 border-b border-[#1b2a42] bg-[#0a1730] px-3 py-2 text-[9px] font-black uppercase tracking-[0.14em] text-[#7f93b8]">
                  <span>Stock</span><span className="text-right">RS</span><span className="text-right">Status</span>
                </div>
                <ul className="divide-y divide-[#16243d]">
                  {preview.items.slice(0, 8).map((item) => (
                    <li key={item.symbol} className="grid grid-cols-[minmax(0,1.2fr)_auto_auto] items-center gap-2 px-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-[11px] font-bold text-[#e8eefb]">
                          <span className="text-[#f4f7ff]">{item.symbol}</span>
                          <span className="ml-1.5 font-semibold text-[#7f93b8]">{formatInr(item.price)}</span>
                        </p>
                        <p className="truncate text-[10px] text-[#7f93b8]">{item.name}</p>
                      </div>
                      <span className="text-right font-mono text-[10px] font-semibold text-[#b9c9e6]">{item.rs}</span>
                      <span className={`inline-flex justify-self-end rounded-full px-2 py-0.5 text-[9px] font-bold ${TONE_CLASS[item.tone]}`}>{item.status}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <p className="mt-2 text-[10px] leading-4 text-[#6f86ad]">
                Real scan output ({preview.source}). For education/research only — not investment advice or a recommendation.
              </p>
            </div>
          ) : (
            <ul className="auth-features mt-8 grid max-w-xl gap-4 sm:grid-cols-2">
              <li className="rounded-2xl border border-[#1b2a42] bg-[#081225]/70 p-4">
                <svg viewBox="0 0 24 24" className="h-5 w-5 text-[#e6b53c]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M4 19h16M6 16V9m6 7V5m6 11v-7" strokeLinecap="round" />
                </svg>
                <p className="mt-2.5 text-xs font-black text-[#e8eefb]">Today at a glance</p>
                <p className="mt-1 text-[11px] leading-5 text-[#8fa4c7]">Market breadth and curated Traders Adda Picks in one daily view.</p>
              </li>
              <li className="rounded-2xl border border-[#1b2a42] bg-[#081225]/70 p-4">
                <svg viewBox="0 0 24 24" className="h-5 w-5 text-[#e6b53c]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <circle cx="11" cy="11" r="6.5" />
                  <path d="m16 16 4.5 4.5M8 12l2-2.5 2 2L15 8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <p className="mt-2.5 text-xs font-black text-[#e8eefb]">Find setups faster</p>
                <p className="mt-1 text-[11px] leading-5 text-[#8fa4c7]">Swing stages, breakout bases, and custom screeners across the NSE universe.</p>
              </li>
              <li className="rounded-2xl border border-[#1b2a42] bg-[#081225]/70 p-4">
                <svg viewBox="0 0 24 24" className="h-5 w-5 text-[#e6b53c]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-1M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2" strokeLinecap="round" />
                  <path d="m9 14 2 2 4-5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <p className="mt-2.5 text-xs font-black text-[#e8eefb]">Plan &amp; track</p>
                <p className="mt-1 text-[11px] leading-5 text-[#8fa4c7]">Trade plans, watchlist, positions, and a paper journal to stay disciplined.</p>
              </li>
              <li className="rounded-2xl border border-[#1b2a42] bg-[#081225]/70 p-4">
                <svg viewBox="0 0 24 24" className="h-5 w-5 text-[#e6b53c]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M12 3 5 6v5.5c0 4.2 2.9 7.5 7 9.5 4.1-2 7-5.3 7-9.5V6l-7-3Z" strokeLinejoin="round" />
                  <path d="M12 8v4l2.5 1.5" strokeLinecap="round" />
                </svg>
                <p className="mt-2.5 text-xs font-black text-[#e8eefb]">Timely alerts</p>
                <p className="mt-1 text-[11px] leading-5 text-[#8fa4c7]">Optional Telegram updates when key setup conditions change.</p>
              </li>
            </ul>
          )}
          <p className="mt-4 max-w-xl text-[11px] leading-5 text-[#7f93b8]">Built for NSE research. Research only — not investment advice.</p>

          <PreviewChart />
        </section>

        <section
          className="auth-rise mx-auto w-full max-w-[440px] justify-self-center lg:justify-self-end"
          style={{ animationDelay: "120ms" }}
        >
          <div className="rounded-3xl border border-[#223557]/90 bg-[#0a1527]/90 p-6 shadow-[0_40px_100px_-40px_rgba(0,0,0,0.95)] backdrop-blur-xl sm:p-8">
            <div className="mb-7 flex items-center gap-3 lg:hidden">
              <Image
                src="/brand/traders-adda-logo-email.jpg"
                alt="Traders Adda logo"
                width={440}
                height={304}
                className="h-11 w-auto rounded-xl ring-1 ring-[#2b3f61]"
              />
              <div>
                <p className="text-sm font-black tracking-tight text-[#f4f7ff]">Traders Adda</p>
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#7f93b8]">NSE research workspace</p>
              </div>
            </div>

            <p className="text-[10.5px] font-black uppercase tracking-[0.2em] text-[#e6b53c]">Members</p>
            <h2 className="mt-2 text-2xl font-black tracking-tight text-[#f4f7ff] sm:text-3xl">Sign in to your desk</h2>
            <p className="mt-2 text-sm leading-6 text-[#9db0d0]">
              Read the market, understand each setup, define risk, and review your research process.
            </p>
            <MobileShowcase preview={preview} />

            {googleEnabled ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void signInWithGoogle()}
                className="mt-7 flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-[#2b3f61] bg-[#0e1c33] px-4 text-sm font-bold text-[#e8eefb] transition hover:border-[#3d567f] hover:bg-[#132444] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e6b53c] disabled:cursor-wait disabled:opacity-60"
              >
                <GoogleMark />
                {busy ? "Please wait..." : "Continue with Google"}
              </button>
            ) : (
              <p role="status" className="mt-7 rounded-xl border border-[#6b4a12] bg-[#2a1e07] px-3 py-2.5 text-sm leading-5 text-[#f3d9a4]">
                Google sign-in is not configured yet. Existing members can still sign in below.
              </p>
            )}

            <div className="my-6 flex items-center gap-3 text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#6f83a6]">
              <span className="h-px flex-1 bg-[#223557]" />
              Existing members
              <span className="h-px flex-1 bg-[#223557]" />
            </div>

            <form className="space-y-4" onSubmit={submit} aria-busy={busy}>
              <div>
                <label htmlFor="login-email" className="block text-xs font-bold uppercase tracking-[0.1em] text-[#a9bcdd]">
                  Email
                </label>
                <span className="relative mt-2 block">
                  <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6f83a6]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <rect x="3" y="5" width="18" height="14" rx="2.5" />
                    <path d="m3.5 7 8.5 6 8.5-6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <input
                    id="login-email"
                    autoComplete="email"
                    type="email"
                    required
                    maxLength={254}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@example.com"
                    className="h-12 w-full rounded-xl border border-[#223557] bg-[#081225] pl-11 pr-3 text-sm font-medium text-[#eef3ff] outline-none transition placeholder:text-[#5c6e8d] focus:border-[#e6b53c]/70 focus:ring-2 focus:ring-[#e6b53c]/15"
                  />
                </span>
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-bold uppercase tracking-[0.1em] text-[#a9bcdd]">
                  Password
                </label>
                <span className="relative mt-2 block">
                  <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6f83a6]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <rect x="4" y="10.5" width="16" height="10" rx="2.5" />
                    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" strokeLinecap="round" />
                  </svg>
                  <input
                    id="login-password"
                    autoComplete="current-password"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={1}
                    maxLength={128}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Your password"
                    className="h-12 w-full rounded-xl border border-[#223557] bg-[#081225] pl-11 pr-12 text-sm font-medium text-[#eef3ff] outline-none transition placeholder:text-[#5c6e8d] focus:border-[#e6b53c]/70 focus:ring-2 focus:ring-[#e6b53c]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-[#7f93b8] transition hover:text-[#e8eefb] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#e6b53c]"
                  >
                    {showPassword ? (
                      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                        <path d="M3 3l18 18M10.6 10.7a2 2 0 0 0 2.7 2.7M9.9 5.2A10.6 10.6 0 0 1 12 5c5 0 8.5 4.3 9.5 7-.4 1.1-1.1 2.3-2 3.4M6.2 6.4C4.1 7.9 2.8 10 2.5 12c1 2.7 4.5 7 9.5 7 1.5 0 2.9-.4 4.1-1.1" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                        <path d="M2.5 12C3.5 9.3 7 5 12 5s8.5 4.3 9.5 7C20.5 14.7 17 19 12 19s-8.5-4.3-9.5-7Z" strokeLinejoin="round" />
                        <circle cx="12" cy="12" r="2.7" />
                      </svg>
                    )}
                  </button>
                </span>
              </div>

              {error && (
                <p role="alert" className="rounded-xl border border-[#7f2338] bg-[#33101c] px-3 py-2.5 text-sm font-semibold leading-5 text-[#ffb4c0]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#e6b53c] px-4 text-sm font-black text-[#1a1304] shadow-[0_10px_30px_-12px_rgba(230,181,60,0.8)] transition hover:bg-[#f0c14b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e6b53c] disabled:cursor-wait disabled:opacity-60"
              >
                {busy ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#1a1304]/30 border-t-[#1a1304]" aria-hidden="true" />
                    Signing in...
                  </>
                ) : (
                  "Sign in with email"
                )}
              </button>
            </form>

            <div className="mt-6 flex items-start gap-2.5 border-t border-[#1b2a42] pt-5">
              <svg viewBox="0 0 24 24" className="mt-0.5 h-4 w-4 shrink-0 text-[#7f93b8]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 11v5M12 8h.01" strokeLinecap="round" />
              </svg>
              <p className="text-[11px] leading-5 text-[#7f93b8]">
                New members can create an account with Google. This is a research-only workspace — not investment
                advice, and never a guarantee of returns.
              </p>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
