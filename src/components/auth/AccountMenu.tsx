"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { authClient } from "@/lib/auth-client";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = (parts[0]?.[0] ?? "U") + (parts[1]?.[0] ?? "");
  return letters.toUpperCase();
}

export function AccountMenu() {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
  const userId = session?.user.id;

  useEffect(() => {
    if (!userId) return;
    void fetch("/api/visitor", { method: "POST", keepalive: true })
      .then((response) => {
        if (!response.ok) throw new Error(`Visitor count request failed (${response.status}).`);
      })
      .catch((error: unknown) => console.error("[visitor-count] request failed:", error));
  }, [userId]);

  if (isPending) return <div className="h-9 w-24 animate-pulse rounded-xl bg-slate-100" aria-hidden="true" />;
  if (!session) {
    return (
      <Link
        href="/login"
        className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
      >
        Sign in
      </Link>
    );
  }

  const isAdmin = session.user.role === "admin";
  const name = session.user.name?.trim() || session.user.email || "Account";

  async function signOut() {
    await authClient.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="flex shrink-0 items-center gap-2 border-l border-slate-200/80 pl-3 sm:gap-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[11px] font-black ring-1 ${
            isAdmin
              ? "bg-[#0b1a34] text-[#f0c14b] ring-[#c8951c]/40"
              : "bg-slate-100 text-slate-700 ring-slate-200"
          }`}
          aria-hidden="true"
          title={isAdmin ? "Administrator account" : "Member account"}
        >
          {initials(name)}
        </span>
        <div className="hidden min-w-0 md:block">
          <p className="max-w-32 truncate text-xs font-bold text-slate-800">{name}</p>
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            <span className={`inline-block h-1.5 w-1.5 rounded-full ${isAdmin ? "bg-[#d4a017]" : "bg-emerald-500"}`} aria-hidden="true" />
            {isAdmin ? "Admin" : "Member"}
          </p>
        </div>
      </div>

      {isAdmin && (
        <Link
          href="/admin"
          className="hidden items-center rounded-lg border border-[#e6d3a3] bg-[#fffaf0] px-2.5 py-1.5 text-[11px] font-bold text-[#8c6200] transition hover:bg-[#fff3d6] sm:inline-flex"
        >
          Admin
        </Link>
      )}

      <button
        type="button"
        onClick={() => void signOut()}
        className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 sm:px-3"
        aria-label="Sign out"
        title="Sign out"
      >
        <span className="sm:hidden">Exit</span>
        <span className="hidden sm:inline">Sign out</span>
      </button>
    </div>
  );
}
