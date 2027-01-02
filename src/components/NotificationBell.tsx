"use client";

import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { useNotificationUnread } from "@/hooks/useNotificationUnread";
import { NavIcon } from "./NavIcons";

/** Unread pill placed beside the Alerts item in the sidebar. */
export function NotificationNavBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      data-testid="notification-nav-badge"
      title={`${count} unread alert${count === 1 ? "" : "s"}`}
      className="sidenav-count sidenav-count-live"
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

/** Header bell linking to the unified Alerts inbox; hidden for signed-out visitors. */
export function NotificationBell() {
  const router = useRouter();
  const { data: session } = authClient.useSession();
  const unread = useNotificationUnread(!!session);
  if (!session) return null;
  return (
    <button
      type="button"
      onClick={() => router.push("/notifications")}
      aria-label={unread > 0 ? `Alerts (${unread} unread)` : "Alerts"}
      title={unread > 0 ? `${unread} unread alert${unread === 1 ? "" : "s"}` : "Alerts"}
      className="ui-toolbar-button relative"
    >
      <NavIcon name="bell" />
      {unread > 0 && (
        <span
          data-testid="notification-badge"
          className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-black leading-none text-white"
        >
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </button>
  );
}
