export type WorkspaceKey = "today" | "watchlist" | "portfolio" | "research";

export const WORKSPACE_NAVIGATION = [
  { key: "today", label: "Today", href: "/", icon: "today" },
  { key: "watchlist", label: "Watchlist", href: "/#watchlist", icon: "watchlist" },
  { key: "portfolio", label: "Portfolio", href: "/positions", icon: "journal" },
  { key: "research", label: "Research", href: "/#scanner-directory", icon: "search" },
] as const;

export function workspaceForLocation(pathname: string, hash = ""): WorkspaceKey {
  if (pathname === "/positions" || pathname === "/tracker" || (pathname === "/" && hash === "#journal")) return "portfolio";
  if (pathname === "/" && hash === "#watchlist") return "watchlist";
  if (pathname === "/plans" || pathname === "/research-scorecard" || pathname === "/backtest" || pathname === "/radar" || pathname === "/performance" || pathname === "/assistant" || pathname === "/playbook" || pathname === "/opencode" || pathname === "/admin" || pathname.startsWith("/scalp")) return "research";
  if (pathname === "/" && hash && !hash.startsWith("#metric-")) return "research";
  return "today";
}
