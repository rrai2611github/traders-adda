"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NavIcon, type NavIconName } from "./NavIcons";
import { authClient } from "@/lib/auth-client";

type Tab = { key: "today" | "watchlist" | "portfolio" | "research"; href: string; label: string; icon: NavIconName };
type SheetLink = { href: string; label: string; icon: NavIconName; detail: string; adminOnly?: boolean };

const TABS: ReadonlyArray<Tab> = [
  { key: "today", href: "/", label: "Today", icon: "today" },
  { key: "watchlist", href: "/#watchlist", label: "Watchlist", icon: "watchlist" },
  { key: "portfolio", href: "/positions", label: "Portfolio", icon: "journal" },
  { key: "research", href: "/#scanner-directory", label: "Find ideas", icon: "search" },
];

const NAV_PATHS = new Set([
  "/", "/positions", "/tracker", "/backtest", "/playbook", "/assistant",
  "/radar", "/performance", "/opencode", "/admin",
]);

function subscribeToHash(callback: () => void) {
  window.addEventListener("hashchange", callback);
  window.addEventListener("popstate", callback);
  return () => {
    window.removeEventListener("hashchange", callback);
    window.removeEventListener("popstate", callback);
  };
}

function getHashSnapshot() {
  return window.location.hash;
}

function getServerHashSnapshot() {
  return "";
}

const MORE_LINKS: ReadonlyArray<{ label: string; links: ReadonlyArray<SheetLink> }> = [
  {
    label: "Market context",
    links: [
      { href: "/#market", label: "Market pulse", icon: "breadth", detail: "Breadth, rotation, sectors and breakouts in one view" },
      { href: "/#daily-changes", label: "What changed", icon: "setups", detail: "Setup changes in the latest scan" },
      { href: "/#sector-stage-2", label: "Sector trend scan", icon: "setups", detail: "Sector strength and Stage 2 view" },
    ],
  },
  {
    label: "Setup finders",
    links: [
      { href: "/#swing-stages", label: "Swing stages (weekly)", icon: "signals", detail: "Weekly Stage 2, near-pivot and Mansfield RS view" },
      { href: "/#stage-2-bases", label: "Breakout bases (daily)", icon: "setups", detail: "Stocks in or near Stage 2 bases" },
      { href: "/#monthly-setups", label: "Monthly bases", icon: "setups", detail: "Higher-timeframe base patterns" },
      { href: "/#bottomed-out", label: "Reversal watch", icon: "setups", detail: "Stocks showing possible base recovery" },
      { href: "/#picks", label: "Archived picks", icon: "picks", detail: "Earlier experimental pick lists" },
    ],
  },
  {
    label: "Scanners",
    links: [
      { href: "/#stock-screener", label: "Custom screener", icon: "search", detail: "Filter stocks and save scans" },
      { href: "/#scanner-range", label: "Trigger scans", icon: "triggers", detail: "Range and trigger-based scanners" },
      { href: "/#rsi-edge", label: "RSI scans", icon: "rsi", detail: "Daily and weekly RSI Edge results" },
      { href: "/#scanner-directory", label: "All scanners", icon: "setups", detail: "Browse every scanner in one place" },
      { href: "/#research", label: "Idea board", icon: "signals", detail: "Ideas, chart checks and technical context" },
    ],
  },
  {
    label: "Advanced",
    links: [
      { href: "/#setups", label: "Setup library", icon: "setups", detail: "Main technical setup scans" },
      { href: "/#signals", label: "Momentum checks", icon: "signals", detail: "RPCI and oscillator context, not entry calls" },
      { href: "/#setup-lab", label: "Pattern lab", icon: "setups", detail: "Compare how setups behaved in past data" },
    ],
  },
  {
    label: "Practice & help",
    links: [
      { href: "/positions#strategy-check", label: "Strategy tracker", icon: "signals", detail: "Track paper-trading strategy progress" },
      { href: "/#journal", label: "Paper journal", icon: "journal", detail: "Practice trades and keep notes" },
      { href: "/backtest", label: "Rule tester", icon: "signals", detail: "Test rules on historical data" },
      { href: "/playbook", label: "User guide", icon: "about", detail: "Workflow, glossary and risk guide" },
      { href: "/assistant", label: "Ask Adda", icon: "search", detail: "Ask about a stock or this app" },
    ],
  },
  {
    label: "Admin controls",
    links: [
      { href: "/performance", label: "Backtest results", icon: "breadth", detail: "Backtest results and review", adminOnly: true },
      { href: "/radar", label: "Email log", icon: "picks", detail: "Pick history and email delivery", adminOnly: true },
      { href: "/scalp", label: "Scalp desk", icon: "triggers", detail: "Index desk and broker controls", adminOnly: true },
      { href: "/opencode", label: "OpenCode", icon: "link", detail: "Research code workspace", adminOnly: true },
      { href: "/admin", label: "Users & roles", icon: "about", detail: "Manage accounts and permissions", adminOnly: true },
    ],
  },
];

/**
 * The four main destinations stay one thumb-tap away; "More" keeps secondary tools accessible without crowding the tab bar.
 * Admin links are filtered by role and are not rendered for members.
 */
export function MobileTabBar() {
  const pathname = usePathname();
  if (!NAV_PATHS.has(pathname) && !pathname.startsWith("/scalp")) return null;
  // Remount on a route change so the sheet is always closed without an effect that resets state after render.
  return <VisibleMobileTabBar key={pathname} pathname={pathname} />;
}

function VisibleMobileTabBar({ pathname }: { pathname: string }) {
  const { data: session } = authClient.useSession();
  const isAdmin = session?.user.role === "admin";
  const [moreOpen, setMoreOpen] = useState(false);
  const hash = useSyncExternalStore(subscribeToHash, getHashSnapshot, getServerHashSnapshot);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!moreOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [moreOpen]);

  const isCurrent = (key: Tab["key"]) => {
    const dashboardHash = hash.replace(/^#\/?/, "");
    if (key === "today") return pathname === "/" && (!dashboardHash || dashboardHash.startsWith("metric-"));
    if (key === "watchlist") return pathname === "/" && dashboardHash === "watchlist";
    if (key === "portfolio") return pathname === "/positions" || pathname === "/tracker" || (pathname === "/" && dashboardHash === "journal");
    return (pathname === "/" && !!dashboardHash && dashboardHash !== "watchlist" && dashboardHash !== "journal" && !dashboardHash.startsWith("metric-"))
      || (pathname !== "/" && pathname !== "/positions" && pathname !== "/tracker");
  };

  return (
    <>
      <nav aria-label="Main tabs" className="tabbar">
        {TABS.map((tab) => {
          const current = isCurrent(tab.key);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={current ? "page" : undefined}
              className="tabbar-item"
              onClick={(event) => {
                if (tab.key === "today" && current) {
                  event.preventDefault();
                  window.history.pushState(null, "", "/");
                  window.dispatchEvent(new PopStateEvent("popstate"));
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
              }}
            >
              <NavIcon name={tab.icon} size={20} />
              <span>{tab.label}</span>
            </Link>
          );
        })}
        <button type="button" className="tabbar-item" aria-expanded={moreOpen} aria-controls="mobile-more-sheet" onClick={() => setMoreOpen(true)}>
          <NavIcon name="menu" size={20} />
          <span>More</span>
        </button>
      </nav>

      {moreOpen && (
        <div className="mobile-sheet" role="presentation">
          <button type="button" aria-label="Close navigation" className="mobile-sheet-backdrop" onClick={() => setMoreOpen(false)} />
          <div id="mobile-more-sheet" role="dialog" aria-modal="true" aria-label="More navigation" className="mobile-sheet-panel">
            <div className="mobile-sheet-head">
              <div>
                <p className="section-eyebrow">Quick navigation</p>
                <p className="text-xs text-muted">Everything else you can open from here.</p>
              </div>
              <button ref={closeRef} type="button" onClick={() => setMoreOpen(false)} aria-label="Close navigation" className="ui-icon-button">
                <NavIcon name="close" size={17} />
              </button>
            </div>

            {MORE_LINKS.map((section) => {
              const links = section.links.filter((link) => !link.adminOnly || isAdmin);
              if (!links.length) return null;
              return (
                <section key={section.label} className="mobile-sheet-section" aria-label={section.label}>
                  <p className="mobile-sheet-label">{section.label}</p>
                  {links.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      aria-current={link.href === pathname || (link.href.startsWith("/#") && pathname === "/" && link.href.slice(1) === hash) ? "page" : undefined}
                      className="mobile-sheet-link"
                      onClick={() => setMoreOpen(false)}
                    >
                      <NavIcon name={link.icon} size={18} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold">{link.label}</span>
                        <span className="block truncate text-[11px] text-muted">{link.detail}</span>
                      </span>
                    </Link>
                  ))}
                </section>
              );
            })}
            <p className="mobile-sheet-foot">Any order is placed by you in your broker; this app does not place orders.</p>
          </div>
        </div>
      )}
    </>
  );
}
