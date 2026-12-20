export function DisclaimerFooter() {
  return (
    <footer
      role="contentinfo"
      aria-label="SEBI and risk disclosure"
      className="border-t border-border bg-surface px-4 py-5 text-xs leading-5 text-muted lg:px-6"
    >
      <p>
        <strong className="text-foreground">Educational content only.</strong>{" "}
        Traders Adda is not registered with SEBI as an Investment Adviser or
        Research Analyst. All content, scanners, charts, signals, levels and
        performance data are for general educational and informational purposes
        only. They are not investment advice, a recommendation, or an offer or
        solicitation to buy or sell any security.
      </p>
      <p className="mt-1.5">
        Investing and trading in securities involve risk and may result in loss.
        You are solely responsible for your investment decisions. Consult a
        SEBI-registered Investment Adviser or Research Analyst and conduct
        independent due diligence before investing. Past performance and
        backtests are not indicative of future results.
      </p>
    </footer>
  );
}
