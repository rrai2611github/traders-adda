import test from "node:test";
import assert from "node:assert/strict";
import { WORKSPACE_NAVIGATION, workspaceForLocation } from "../src/lib/workspaceNavigation.ts";
import { DEFAULT_ROUTE, routeHash } from "../src/lib/appRoute.ts";

test("desktop, mobile and command palette share exactly four ordered destinations", () => {
  assert.deepEqual(WORKSPACE_NAVIGATION.map(({ label }) => label), [
    "Today", "Watchlist", "Portfolio", "Research",
  ]);
  assert.equal(new Set(WORKSPACE_NAVIGATION.map(({ href }) => href)).size, 4);
  for (const item of WORKSPACE_NAVIGATION) {
    const url = new URL(item.href, "http://localhost");
    assert.equal(workspaceForLocation(url.pathname, url.hash), item.key);
  }
});

test("secondary pages belong to Research and portfolio deep links stay in Portfolio", () => {
  for (const pathname of ["/performance", "/radar", "/backtest", "/research-scorecard"]) {
    assert.equal(workspaceForLocation(pathname), "research");
  }
  for (const hash of ["", "#strategy-check", "#order-approvals", "#email-activity"]) {
    assert.equal(workspaceForLocation("/positions", hash), "portfolio");
  }
  assert.equal(workspaceForLocation("/assistant"), "research");
  assert.equal(workspaceForLocation("/admin"), "research");
  assert.equal(workspaceForLocation("/opencode"), "research");
  assert.equal(workspaceForLocation("/tracker"), "portfolio");
  assert.equal(workspaceForLocation("/scalp"), "research");
  assert.equal(workspaceForLocation("/playbook"), "research"); // the playbook teaches the research tools
  assert.equal(workspaceForLocation("/plans"), "research");
});

test("existing dashboard tools belong to Research, while metrics remain in Today", () => {
  for (const nav of ["monthly", "bottomed", "research", "directory", "picks", "screens", "signals", "scanners", "rsi-edge", "market", "learn"]) {
    assert.equal(workspaceForLocation("/", routeHash({ ...DEFAULT_ROUTE, nav })), "research", nav);
  }
  assert.equal(workspaceForLocation("/", routeHash({ ...DEFAULT_ROUTE, nav: "watchlist" })), "watchlist");
  assert.equal(workspaceForLocation("/", routeHash({ ...DEFAULT_ROUTE, nav: "journal" })), "portfolio");
  assert.equal(workspaceForLocation("/", ""), "today");
  for (const metric of ["above50", "above200", "advancing", "buyReady", "shortReady"]) {
    assert.equal(workspaceForLocation("/", routeHash({ ...DEFAULT_ROUTE, nav: "metrics", metric })), "today");
  }
});
