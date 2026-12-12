import type { Metadata } from "next";
import { AppShell } from "@/components/AppShell";
import { WorkspaceFrame, WorkspaceHero } from "@/components/WorkspaceShell";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "OpenCode — Traders Adda",
  description: "Admin-only link to the separately hosted OpenCode workspace.",
};

function openCodeConfiguration(): { url: string | null; error: string | null } {
  const configured = process.env.OPENCODE_WEB_URL?.trim();
  if (!configured) return { url: null, error: null };

  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    return { url: null, error: "OPENCODE_WEB_URL must be a complete HTTPS URL." };
  }

  const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if ((url.protocol !== "https:" && !localHttp) || url.username || url.password) {
    return { url: null, error: "Use an HTTPS URL without a username or password (HTTP is allowed only for localhost)." };
  }

  return { url: url.toString(), error: null };
}

export default function OpenCodePage() {
  const config = openCodeConfiguration();

  return (
    <AppShell current="opencode">
      <div className="mx-auto max-w-[1280px] space-y-4 p-4 lg:p-6">
        <WorkspaceFrame>
          <WorkspaceHero
            title="OpenCode"
            eyebrow="Separate coding workspace"
            icon="link"
            description="Open your separately hosted OpenCode web interface. This link does not connect OpenCode to Traders Adda files, stock data, or trading actions."
          />
          <div className="space-y-4 p-5">
            {config.error ? (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                OpenCode URL configuration problem: {config.error}
              </p>
            ) : config.url ? (
              <div className="space-y-3">
                <p className="text-sm text-slate-600">OpenCode may ask you to sign in separately.</p>
                <a
                  href={config.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-800"
                >
                  Open OpenCode
                </a>
              </div>
            ) : (
              <div className="space-y-3">
                <h2 className="text-sm font-bold text-slate-900">OpenCode is not connected yet</h2>
                <ol className="list-inside list-decimal space-y-2 text-sm leading-6 text-slate-600">
                  <li>Host OpenCode separately and protect it with its own sign-in.</li>
                  <li>Set <code className="rounded bg-slate-100 px-1.5 py-0.5">OPENCODE_WEB_URL</code> to its public HTTPS address in the website&apos;s environment settings.</li>
                  <li>Redeploy Traders Adda, then return here to open it.</li>
                </ol>
                <p className="text-xs leading-5 text-slate-500">
                  Do not put an OpenCode password or model API key in this setting.{" "}
                  <a
                    href="https://opencode.ai/docs/cli/web/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-bold text-emerald-700 underline"
                  >
                    OpenCode hosting and sign-in guide
                  </a>
                </p>
              </div>
            )}
          </div>
        </WorkspaceFrame>
      </div>
    </AppShell>
  );
}
