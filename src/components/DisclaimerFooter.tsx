export function DisclaimerFooter() {
  return (
    <footer
      role="contentinfo"
      aria-label="SEBI and risk disclosure"
      className="mt-auto border-t-2 border-[color-mix(in_srgb,var(--warn)_45%,var(--border))] bg-[color-mix(in_srgb,var(--warn)_9%,var(--surface))] px-4 py-4 shadow-[0_-2px_12px_color-mix(in_srgb,var(--warn)_10%,transparent)] lg:px-6"
    >
      <div className="mx-auto flex max-w-[1500px] items-start gap-3 sm:gap-4">
        <div
          className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[color-mix(in_srgb,var(--warn)_35%,var(--border))] bg-[color-mix(in_srgb,var(--warn)_14%,var(--surface))] text-warn"
          aria-hidden
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 9v4" />
            <path d="M12 17h.01" />
            <path d="M10.3 4.5 2.9 17.3A2 2 0 0 0 4.6 20h14.8a2 2 0 0 0 1.7-2.7l-7.4-12.8a2 2 0 0 0-3.4 0Z" />
          </svg>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-extrabold tracking-tight text-foreground sm:text-[15px]">Important disclosure</p>
            <span className="rounded-full border border-[color-mix(in_srgb,var(--warn)_35%,var(--border))] bg-surface px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.08em] text-warn">
              Educational only · Not SEBI registered
            </span>
          </div>
          <p className="mt-1.5 text-[13px] leading-6 text-foreground/90">
            <strong>Traders Adda is not registered with SEBI</strong> as an Investment Adviser or Research Analyst. Scanners, charts, signals, levels, and performance data are for general educational and informational purposes only. They are <strong>not investment advice</strong>, a recommendation, or an offer to buy or sell any security.
          </p>
          <p className="mt-1.5 text-[13px] leading-6 text-muted">
            Trading and investing involve risk and can cause loss. You are responsible for your own decisions. Consult a SEBI-registered adviser and do your own due diligence before acting. Past performance and backtests do not guarantee future results.
          </p>
        </div>
      </div>
    </footer>
  );
}
