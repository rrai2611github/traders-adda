import { UserManager } from "@/components/admin/UserManager";
import { AdminAuditLog } from "@/components/admin/AdminAuditLog";
import { ServiceHealth } from "@/components/admin/ServiceHealth";
import { ResearchAlertSchedulerHealth } from "@/components/admin/ResearchAlertSchedulerHealth";
import { VisitorCount } from "@/components/admin/VisitorCount";
import { AlertTestingPanel } from "@/components/admin/AlertTestingPanel";
import { AccountMenu } from "@/components/auth/AccountMenu";
import Link from "next/link";

export default function AdminPage() {
  return (
    <main className="min-h-screen bg-slate-50">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4">
        <div className="flex items-center gap-3">
          <Link href="/" className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900">
            ← Workspace
          </Link>
          <div>
            <p className="text-xs font-black uppercase tracking-[0.16em] text-emerald-700">Traders Adda</p>
            <h1 className="mt-1 flex items-center gap-2 text-xl font-black text-slate-900">
              Admin tools
              <span className="rounded-full border border-[#e6d3a3] bg-[#fffaf0] px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.12em] text-[#8c6200]">Admin only</span>
            </h1>
          </div>
        </div>
        <AccountMenu />
      </header>
      <div className="mx-auto max-w-6xl space-y-5 px-4 py-8">
        <div>
          <h2 className="text-2xl font-black text-slate-900">Manage members</h2>
          <p className="mt-1 text-sm text-slate-600">Review registrations, change account roles, test alerts, or disable and restore access.</p>
        </div>
        <VisitorCount />
        <ServiceHealth />
        <ResearchAlertSchedulerHealth />
        <AlertTestingPanel />
        <UserManager />
        <AdminAuditLog />
      </div>
    </main>
  );
}
