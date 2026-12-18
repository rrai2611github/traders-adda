"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { NavIcon, type NavIconName } from "./NavIcons";
import { authClient } from "@/lib/auth-client";

type Tab = { href: string; label: string; icon: NavIconName; adminOnly?: boolean };
type SheetLink = Tab & { detail: string };

const TABS: ReadonlyArray<Tab> = [
  { href: "/", label: "Today", icon: "today" },
  { href: "/assistant", label: "Assistant", icon: "search" },
  { href: "/positions", label: "Portfolio", icon: "journal" },
  { href: "/backtest", label: "Backtest", icon: "signals" },
  { href: "/radar", label: "Emails", icon: "picks", adminOnly: true },
];

// Only routes listed in routeAccess: member links first, admin-only links kept in their own group and never rendered for members.
const MORE_LINKS: ReadonlyArray<{ label: string; links: ReadonlyArray<SheetLink> }> = [
  {
    label: "Your research",
    links: [
      { href: "/tracker", label: "Live strategy check", icon: "signals", detail: "Paper-follow today's rules" },
      { href: "/playbook", label: "Trading playbook", icon: "about", detail: "The rules and the why behind them" },
      { href: "/#watchlist", label: "Watchlist", icon: "watchlist", detail: "Names you are tracking" },
      { href: "/#market", label: "Market overview", icon: "breadth", detail: "Breadth, index and session check" },
      { href: "/#scanner-directory", label: "Scanner directory", icon: "setups", detail: "All research scanners" },
    ],
  },
  {
    label: "Admin tools",
    links: [
      { href: "/performance", label: "Results", icon: "breadth", detail: "Backtest results and review", adminOnly: true },
      { href: "/radar", label: "Email track record", icon: "picks", detail: "Pick history and delivery", adminOnly: true },
      { href: "/scalp", label: "Index Scalp Desk", icon: "triggers", detail: "Index desk and broker controls", adminOnly: true },
      { href: "/opencode", label: "OpenCode", icon: "link", detail: "Research code workspace", adminOnly: true },
      { href: "/admin", label: "Members & access", icon: "about", detail: "Accounts and permissions", adminOnly: true },
    ],
  },
];

/**
 * The pages you use every week, one thumb-tap apart at the bottom of a phone screen. Shown only on those pages and only on narrow
 * screens (the stylesheet hides it from 640px up, where the sidebar and the top buttons do the job). "More" opens a short sheet
 * with the rest of the allowlisted member tools; admin links live in a separate group and are not rendered for members.
 */
export function MobileTabBar() {
  const pathname = usePathname();
  if (!TABS.some((tab) => tab.href === pathname)) return null;
  // Remount on a route change so the sheet is always closed without an effect that resets state after render.
  return <VisibleMobileTabBar key={pathname} pathname={pathname} />;
}

function VisibleMobileTabBar({ pathname }: { pathname: string }) {
  const { data: session } = authClient.useSession();
  const isAdmin = session?.user.role === "admin";
  const tabs = isAdmin ? TABS : TABS.filter((tab) => !tab.adminOnly);
  const [moreOpen, setMoreOpen] = useState(false);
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

  return (
    <>
      <nav aria-label="Main tabs" className="tabbar">
        {tabs.map((tab) => {
          const current = tab.href === pathname;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={current ? "page" : undefined}
              className="tabbar-item"
              onClick={(event) => {
                if (tab.href === "/" && current) {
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
                      aria-current={link.href === pathname ? "page" : undefined}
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
            <p className="mobile-sheet-foot">Research tools only. Nothing here places an order or changes broker settings.</p>
          </div>
        </div>
      )}
    </>
  );
}
