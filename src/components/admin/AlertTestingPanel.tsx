"use client";

import { useEffect, useState } from "react";
import { MAX_X_POST_WEIGHT, xPostWeightedLength } from "@/lib/alerts/xDraft";

type UserOption = { id: string; name: string; email: string; emailVerified: boolean; banned: boolean; role: string };
type UsersResponse = { users?: UserOption[]; error?: string };
type TelegramChat = { id: string; type: string; title?: string; username?: string };
type XDraftType = "daily" | "morning" | "changes" | "swing" | "stock";

type ApiResult = {
  ok?: boolean;
  error?: string;
  message?: string;
  configured?: boolean;
  chatIdTail?: string | null;
  chats?: TelegramChat[];
  preview?: string | null;
  previewError?: string | null;
  morningPreview?: string | null;
  morningPreviewError?: string | null;
  changesPreview?: string | null;
  changesPreviewError?: string | null;
  stateChanges?: { lastCheckedAt: number | null; lastSentAt: number | null; lastError: string | null; trackedCount: number };
  events?: number;
  autoSend?: boolean;
  lastSentAt?: number | null;
  lastError?: string | null;
  messageId?: string;
  parts?: number;
  dateKey?: string;
  symbol?: string;
  to?: string;
  requested?: number;
  sent?: Array<{ userId: string; email: string; messageId: string }>;
  failed?: Array<{ userId: string; email: string; error: string }>;
  posts?: string[];
  postCount?: number;
  type?: XDraftType;
};

function isXDraftType(value: string): value is XDraftType {
  return value === "daily" || value === "morning" || value === "changes" || value === "swing" || value === "stock";
}

async function readJson(response: Response): Promise<ApiResult> {
  const text = await response.text();
  try { return JSON.parse(text) as ApiResult; } catch {
    // Gateways may return an HTML error page; show a short actionable message instead of dumping HTML.
    if (/^\s*<(?:!doctype|html)/i.test(text)) {
      return { error: `Gateway error (${response.status}): the server returned an HTML error page. Check Railway logs and retry.` };
    }
    return { error: text.trim().slice(0, 300) || `Request failed (${response.status}).` };
  }
}

function fmtErr(result: ApiResult, fallback: string) {
  return result.error || result.previewError || fallback;
}

export function AlertTestingPanel() {
  const [users, setUsers] = useState<UserOption[]>([]);
  const [usersError, setUsersError] = useState("");
  const [loadingUsers, setLoadingUsers] = useState(true);

  const [tgBusy, setTgBusy] = useState<string | null>(null);
  const [tgError, setTgError] = useState("");
  const [tgResult, setTgResult] = useState("");
  const [tgPreview, setTgPreview] = useState("");
  const [tgMorningPreview, setTgMorningPreview] = useState("");
  const [tgChangesPreview, setTgChangesPreview] = useState("");
  const [tgChangesStatus, setTgChangesStatus] = useState<NonNullable<ApiResult["stateChanges"]> | null>(null);
  const [tgSymbol, setTgSymbol] = useState("RELIANCE");
  const [tgChats, setTgChats] = useState<TelegramChat[]>([]);
  const [tgDiscoverHint, setTgDiscoverHint] = useState("");

  const [xType, setXType] = useState<XDraftType>("daily");
  const [xSymbol, setXSymbol] = useState("RELIANCE");
  const [xBusy, setXBusy] = useState(false);
  const [xError, setXError] = useState("");
  const [xResult, setXResult] = useState("");
  const [xPosts, setXPosts] = useState<string[]>([]);

  const [emailBusy, setEmailBusy] = useState<string | null>(null);
  const [emailError, setEmailError] = useState("");
  const [emailResult, setEmailResult] = useState("");
  const [emailKind, setEmailKind] = useState<"hourly" | "preopen">("hourly");
  const [recipientMode, setRecipientMode] = useState<"selected" | "all_verified">("selected");
  const [selectedUserId, setSelectedUserId] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch("/api/admin/users?limit=100&offset=0", { cache: "no-store" });
        const data = await readJson(res) as UsersResponse;
        if (!res.ok) throw new Error(data.error || `Could not load users (${res.status}).`);
        if (active) {
          const list = (data.users ?? []).filter((u) => u.email);
          setUsers(list);
          setSelectedUserId((prev) => prev || list[0]?.id || "");
        }
      } catch (e) {
        if (active) setUsersError(e instanceof Error ? e.message : "Could not load registered users.");
      } finally {
        if (active) setLoadingUsers(false);
      }
    })();
    return () => { active = false; };
  }, []);

  async function runTelegram(action: "preview" | "daily" | "morning" | "stock" | "changes" | "changes_test") {
    setTgBusy(action);
    setTgError("");
    setTgResult("");
    try {
      if (action === "preview") {
        const res = await fetch("/api/alerts/telegram", { cache: "no-store" });
        const data = await readJson(res);
        if (!res.ok || data.ok === false) throw new Error(fmtErr(data, `Telegram preview failed (${res.status}).`));
        setTgPreview(data.preview || "");
        setTgMorningPreview(data.morningPreview || "");
        setTgChangesPreview(data.changesPreview || "");
        setTgChangesStatus(data.stateChanges ?? null);
        setTgResult(`Telegram config ${data.configured ? "looks configured" : "is missing"}. ${data.autoSend ? "Auto-send is on." : "Auto-send is off."}`);
        if (data.previewError) setTgError(String(data.previewError));
        else if (data.morningPreviewError) setTgError(String(data.morningPreviewError));
        else if (data.changesPreviewError) setTgError(String(data.changesPreviewError));
        return;
      }
      const body: { type: string; symbol?: string } = action === "stock"
        ? { type: "stock", symbol: tgSymbol.trim().toUpperCase() }
        : { type: action };
      if (action === "stock" && !body.symbol) throw new Error("Enter a stock symbol.");
      const res = await fetch("/api/alerts/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await readJson(res);
      if (!res.ok || data.ok === false) throw new Error(fmtErr(data, `Telegram send failed (${res.status}).`));
      if (action === "stock") setTgResult(`Telegram stock alert sent for ${data.symbol || body.symbol}.`);
      else if (action === "daily") setTgResult(`Telegram daily alert sent (${data.parts ?? 1} message part${(data.parts ?? 1) === 1 ? "" : "s"}).`);
      else if (action === "morning") setTgResult(`Telegram morning brief sent (${data.parts ?? 1} message part${(data.parts ?? 1) === 1 ? "" : "s"}).`);
      else if (action === "changes") setTgResult(data.message || `State-change alerts sent (${data.events ?? 0} event${(data.events ?? 0) === 1 ? "" : "s"}).`);
      else if (action === "changes_test") setTgResult(`[TEST] state-change alert sent (${data.events ?? 0} sample event${(data.events ?? 0) === 1 ? "" : "s"}).`);
    } catch (e) {
      setTgError(e instanceof Error ? e.message : "Telegram request failed.");
    } finally {
      setTgBusy(null);
    }
  }

  function clearXDraft() {
    setXPosts([]);
    setXError("");
    setXResult("");
  }

  async function generateXDraft() {
    setXBusy(true);
    setXError("");
    setXResult("");
    setXPosts([]);
    try {
      const params = new URLSearchParams({ type: xType });
      if (xType === "stock") {
        const symbol = xSymbol.trim().toUpperCase();
        if (!symbol) throw new Error("Enter a stock symbol.");
        params.set("symbol", symbol);
      }
      const response = await fetch(`/api/alerts/x?${params}`, { cache: "no-store" });
      const data = await readJson(response);
      if (!response.ok || data.ok === false || !data.posts?.length) {
        throw new Error(fmtErr(data, `X draft preview failed (${response.status}).`));
      }
      setXPosts(data.posts);
      setXResult(`Prepared ${data.postCount ?? data.posts.length} editable post${(data.postCount ?? data.posts.length) === 1 ? "" : "s"}. Nothing has been published.`);
    } catch (error) {
      setXPosts([]);
      setXError(error instanceof Error ? error.message : "Could not prepare the X draft.");
    } finally {
      setXBusy(false);
    }
  }

  async function copyXPost(index: number) {
    try {
      await navigator.clipboard.writeText(xPosts[index]);
      setXError("");
      setXResult(`Post ${index + 1} copied. Review it in X before publishing.`);
    } catch {
      setXError("Clipboard access failed. Select and copy the text from the preview manually.");
    }
  }

  function updateXPost(index: number, value: string) {
    setXPosts((current) => current.map((post, i) => i === index ? value : post));
    setXResult("");
  }

  async function detectTelegramChats() {
    setTgBusy("chats");
    setTgError("");
    setTgResult("");
    setTgDiscoverHint("");
    try {
      const res = await fetch("/api/alerts/telegram/chats", { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok || data.ok === false) throw new Error(fmtErr(data, `Chat detection failed (${res.status}).`));
      const chats = data.chats ?? [];
      setTgChats(chats);
      setTgDiscoverHint(chats.length
        ? `Found ${chats.length} chat${chats.length === 1 ? "" : "s"}. Copy the -100... channel ID into Railway's TELEGRAM_CHAT_ID and redeploy, or use Send test to verify first.`
        : "No chats detected yet. Add @traders_adda_bot as an admin of your channel (Post Messages), post a message in the channel, then click Detect chat / channel ID again.");
    } catch (e) {
      setTgError(e instanceof Error ? e.message : "Chat detection failed.");
    } finally {
      setTgBusy(null);
    }
  }

  async function testTelegramChat(chatId: string) {
    setTgBusy(`chat:${chatId}`);
    setTgError("");
    setTgResult("");
    try {
      const res = await fetch("/api/alerts/telegram/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId }),
      });
      const data = await readJson(res);
      if (!res.ok || data.ok === false) throw new Error(fmtErr(data, `Telegram chat test failed (${res.status}).`));
      setTgResult(`Test message sent to chat ${chatId}.`);
    } catch (e) {
      setTgError(e instanceof Error ? e.message : "Telegram chat test failed.");
    } finally {
      setTgBusy(null);
    }
  }

  async function verifyEmail() {
    setEmailBusy("verify");
    setEmailError("");
    setEmailResult("");
    try {
      const res = await fetch("/api/alerts/email?verify=1", { method: "POST" });
      const data = await readJson(res);
      if (!res.ok || data.ok === false) throw new Error(fmtErr(data, `Email verify failed (${res.status}).`));
      setEmailResult("Email configuration verified. Resend connection looks OK.");
    } catch (e) {
      setEmailError(e instanceof Error ? e.message : "Email verification failed.");
    } finally {
      setEmailBusy(null);
    }
  }

  async function sendTestEmail() {
    setEmailBusy("send");
    setEmailError("");
    setEmailResult("");
    try {
      const payload = recipientMode === "all_verified"
        ? { kind: emailKind, allVerified: true }
        : { kind: emailKind, userIds: selectedUserId ? [selectedUserId] : [] };
      if (recipientMode === "selected" && !selectedUserId) throw new Error("Select a registered user.");

      const selected = users.find((u) => u.id === selectedUserId);
      const confirmText = recipientMode === "all_verified"
        ? `Send [TEST] ${emailKind} email to ALL verified registered users?`
        : `Send [TEST] ${emailKind} email to ${selected?.email || "selected user"}?`;
      if (!window.confirm(confirmText)) return;

      const res = await fetch("/api/admin/alerts/email-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await readJson(res);
      const sent = data.sent ?? [];
      const failed = data.failed ?? [];
      if (!res.ok && !sent.length && !failed.length) throw new Error(fmtErr(data, `Email test failed (${res.status}).`));
      const lines = [] as string[];
      if (sent.length) lines.push(`Sent: ${sent.length}${data.requested ? `/${data.requested}` : ""}.`);
      if (failed.length) lines.push(`Failed: ${failed.length}.`);
      setEmailResult(lines.join(" ") || "Email test completed.");
      if (failed.length) {
        setEmailError(failed.map((f) => `${f.email}: ${f.error}`).join(" | "));
      } else if (!res.ok || data.ok === false) {
        setEmailError(fmtErr(data, `Email test failed (${res.status}).`));
      }
    } catch (e) {
      setEmailError(e instanceof Error ? e.message : "Email test failed.");
    } finally {
      setEmailBusy(null);
    }
  }

  const selectedUser = users.find((u) => u.id === selectedUserId);
  const xPostsValid = xPosts.length > 0 && xPosts.every((post) => post.trim() && xPostWeightedLength(post) <= MAX_X_POST_WEIGHT);
  const xFirstPostUrl = xPostsValid && xPosts[0] && xPostWeightedLength(xPosts[0]) <= MAX_X_POST_WEIGHT
    ? `https://x.com/intent/tweet?text=${encodeURIComponent(xPosts[0])}`
    : "";

  return (
    <section aria-label="Alert testing" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div>
        <p className="text-xs font-black uppercase tracking-[0.14em] text-emerald-700">Admin tools</p>
        <h2 className="mt-1 text-lg font-black text-slate-900">Alert testing</h2>
        <p className="mt-1 text-xs text-slate-500">
          Preview X drafts and test Telegram/email alerts here. X drafts are never published automatically. Errors are shown on this page. Email test sends a real <span className="font-semibold">[TEST]</span> email and does not change normal hourly/pre-open schedule state.
        </p>
      </div>

      <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50/60 p-4">
        <div>
          <p className="text-sm font-black text-slate-900">X / Twitter draft composer</p>
          <p className="mt-1 text-xs text-slate-600">
            Builds editable, length-checked drafts from the same market alerts. It never publishes. Review in X and post manually; additional thread posts must be added as replies there.
          </p>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="min-w-[220px] flex-1 text-xs font-semibold text-slate-600">
            Market alert
            <select
              value={xType}
              disabled={xBusy}
              onChange={(event) => {
                if (isXDraftType(event.target.value)) {
                  setXType(event.target.value);
                  clearXDraft();
                }
              }}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
            >
              <option value="daily">Daily curated scanner picks</option>
              <option value="morning">Morning market brief</option>
              <option value="changes">Pending stock state changes</option>
              <option value="swing">Pending swing-stage changes</option>
              <option value="stock">Individual stock analysis</option>
            </select>
          </label>
          {xType === "stock" && (
            <label className="min-w-[180px] flex-1 text-xs font-semibold text-slate-600">
              Stock symbol
              <input
                value={xSymbol}
                disabled={xBusy}
                onChange={(event) => {
                  setXSymbol(event.target.value);
                  clearXDraft();
                }}
                placeholder="e.g. RELIANCE"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-500"
              />
            </label>
          )}
          <button
            type="button"
            disabled={xBusy}
            onClick={() => void generateXDraft()}
            className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            {xBusy ? "Preparing..." : "Generate X preview"}
          </button>
          {xFirstPostUrl && (
            <a
              href={xFirstPostUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-lg border border-sky-300 bg-white px-3 py-2 text-xs font-bold text-sky-800"
            >
              Open X with post 1
            </a>
          )}
        </div>

        {xPosts.length > 1 && (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
            X self-serve API replies are restricted, so this tool prepares drafts only. Open post 1 in X, review and publish it, then add each remaining numbered post as a reply in order. Do not paste the whole thread into one post.
          </p>
        )}
        {xPosts.map((post, index) => {
          const weight = xPostWeightedLength(post);
          const tooLong = weight > MAX_X_POST_WEIGHT;
          return (
            <div key={`${index}-${xPosts.length}`} className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <label htmlFor={`x-draft-${index}`} className="text-xs font-bold text-slate-700">
                  {xPosts.length > 1 ? `Thread post ${index + 1} of ${xPosts.length}` : "X post"}
                  <span className={`ml-2 font-medium ${tooLong ? "text-rose-700" : "text-slate-500"}`}>
                    estimated weight {weight}/{MAX_X_POST_WEIGHT}
                  </span>
                </label>
                <button
                  type="button"
                  disabled={tooLong || !post.trim()}
                  onClick={() => void copyXPost(index)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 disabled:opacity-50"
                >
                  Copy post {index + 1}
                </button>
              </div>
              <textarea
                id={`x-draft-${index}`}
                value={post}
                onChange={(event) => updateXPost(index, event.target.value)}
                rows={Math.min(7, Math.max(3, post.split("\n").length))}
                className={`w-full resize-y rounded-lg border bg-white px-3 py-2 text-sm leading-6 text-slate-800 outline-none focus:border-sky-500 ${tooLong ? "border-rose-400" : "border-slate-200"}`}
              />
              {tooLong && <p className="mt-1 text-xs font-semibold text-rose-700">Shorten this post before copying it; the estimate is intentionally conservative.</p>}
            </div>
          );
        })}
        {xPosts.length > 0 && !xPostsValid && (
          <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">Every post must contain text and fit within the estimated X post limit.</p>
        )}
        {xError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm font-semibold text-rose-800">{xError}</p>}
        {xResult && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">{xResult}</p>}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-black text-slate-900">Telegram alert</p>
              <p className="mt-1 text-xs text-slate-500">Preview is safe. Send buttons send a real Telegram message.</p>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={tgBusy !== null} onClick={() => void runTelegram("preview")} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-50">
              {tgBusy === "preview" ? "Checking..." : "Preview / Check config"}
            </button>
            <button type="button" disabled={tgBusy !== null} onClick={() => void runTelegram("daily")} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
              {tgBusy === "daily" ? "Sending..." : "Send daily alert"}
            </button>
            <button type="button" disabled={tgBusy !== null} onClick={() => void runTelegram("morning")} className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 disabled:opacity-50">
              {tgBusy === "morning" ? "Sending..." : "Send morning brief"}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="telegram-stock-symbol">Stock symbol</label>
            <input id="telegram-stock-symbol" value={tgSymbol} onChange={(e) => setTgSymbol(e.target.value)} placeholder="Symbol (e.g. RELIANCE)" className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-500" />
            <button type="button" disabled={tgBusy !== null} onClick={() => void runTelegram("stock")} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-50">
              {tgBusy === "stock" ? "Sending..." : "Send stock alert"}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-200 pt-3">
            <button type="button" disabled={tgBusy !== null} onClick={() => void runTelegram("changes")} className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 disabled:opacity-50">
              {tgBusy === "changes" ? "Checking..." : "Send state-change alerts"}
            </button>
            <button type="button" disabled={tgBusy !== null} onClick={() => void runTelegram("changes_test")} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-50">
              {tgBusy === "changes_test" ? "Sending..." : "Test change alert"}
            </button>
            <span className="text-xs text-slate-500">Fires only on status, trigger/skip or stop changes; deduplicated.</span>
          </div>
          {tgChangesStatus && (
            <p className="mt-2 text-xs text-slate-500">
              Tracked {tgChangesStatus.trackedCount} · Last check {tgChangesStatus.lastCheckedAt ? new Date(tgChangesStatus.lastCheckedAt).toLocaleString("en-IN") : "never"} · Last change sent {tgChangesStatus.lastSentAt ? new Date(tgChangesStatus.lastSentAt).toLocaleString("en-IN") : "never"}{tgChangesStatus.lastError ? ` · Error: ${tgChangesStatus.lastError}` : ""}
            </p>
          )}

          <div className="mt-3 border-t border-slate-200 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" disabled={tgBusy !== null} onClick={() => void detectTelegramChats()} className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 disabled:opacity-50">
                {tgBusy === "chats" ? "Detecting..." : "Detect chat / channel ID"}
              </button>
              <span className="text-xs text-slate-500">For a channel: add the bot as admin, post a message, then detect.</span>
            </div>
            {tgDiscoverHint && <p className="mt-2 rounded-lg bg-slate-100 p-3 text-xs font-semibold text-slate-700">{tgDiscoverHint}</p>}
            {tgChats.length > 0 && (
              <div className="mt-2 grid gap-2">
                {tgChats.map((chat) => (
                  <div key={chat.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
                    <div className="text-xs text-slate-700">
                      <span className="font-bold">{chat.title || chat.username || chat.type}</span>
                      <span className="ml-2 font-mono text-slate-500">{chat.type} · {chat.id}</span>
                    </div>
                    <button type="button" disabled={tgBusy !== null} onClick={() => void testTelegramChat(chat.id)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 disabled:opacity-50">
                      {tgBusy === `chat:${chat.id}` ? "Sending..." : "Send test"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {tgError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm font-semibold text-rose-800">{tgError}</p>}
          {tgResult && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">{tgResult}</p>}
          {tgPreview && (
            <details className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
              <summary className="cursor-pointer text-xs font-bold text-slate-700">Telegram daily preview message</summary>
              <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap text-xs text-slate-600">{tgPreview}</pre>
            </details>
          )}
          {tgMorningPreview && (
            <details className="mt-3 rounded-lg border border-emerald-200 bg-white p-3">
              <summary className="cursor-pointer text-xs font-bold text-slate-700">Telegram morning brief preview</summary>
              <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap text-xs text-slate-600">{tgMorningPreview}</pre>
            </details>
          )}
          {tgChangesPreview && (
            <details className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
              <summary className="cursor-pointer text-xs font-bold text-slate-700">Pending state-change preview</summary>
              <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap text-xs text-slate-600">{tgChangesPreview}</pre>
            </details>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div>
            <p className="text-sm font-black text-slate-900">Email alert</p>
            <p className="mt-1 text-xs text-slate-500">Needs Railway/env config: <span className="font-semibold">RESEND_API_KEY</span> and <span className="font-semibold">EMAIL_FROM</span> (verified Resend domain). Scheduled alerts go to verified, non-banned registered users, with <span className="font-semibold">EMAIL_TO</span> as fallback. Test send uses registered user email.</p>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={emailBusy !== null} onClick={() => void verifyEmail()} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-50">
              {emailBusy === "verify" ? "Verifying..." : "Verify email config"}
            </button>
            <a href="/api/alerts/email?html=1" target="_blank" rel="noreferrer" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700">Preview hourly HTML</a>
            <a href="/api/alerts/preopen?html=1" target="_blank" rel="noreferrer" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700">Preview pre-open HTML</a>
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-semibold text-slate-600">
              Email type
              <select value={emailKind} onChange={(e) => setEmailKind(e.target.value === "preopen" ? "preopen" : "hourly")} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
                <option value="hourly">Hourly email</option>
                <option value="preopen">Pre-open email</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Recipients
              <select value={recipientMode} onChange={(e) => setRecipientMode(e.target.value === "all_verified" ? "all_verified" : "selected")} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
                <option value="selected">Selected registered user</option>
                <option value="all_verified">All verified registered users</option>
              </select>
            </label>
          </div>

          {recipientMode === "selected" && (
            <label className="mt-2 block text-xs font-semibold text-slate-600">
              Registered user
              <select value={selectedUserId} onChange={(e) => setSelectedUserId(e.target.value)} disabled={loadingUsers || users.length === 0} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 disabled:opacity-60">
                {users.length === 0 && <option value="">{loadingUsers ? "Loading users..." : "No registered users found"}</option>}
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.email} {u.name ? `(${u.name})` : ""}{u.emailVerified ? "" : " - unverified"}
                  </option>
                ))}
              </select>
            </label>
          )}

          {recipientMode === "all_verified" && (
            <p className="mt-2 text-xs text-amber-800">This sends a real test email to all verified, non-banned registered users (limit 200).</p>
          )}
          {selectedUser && recipientMode === "selected" && !selectedUser.emailVerified && (
            <p className="mt-2 text-xs text-amber-800">Selected user is not marked as verified. The test can still be sent to this selected user.</p>
          )}
          {usersError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm font-semibold text-rose-800">{usersError}</p>}

          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={emailBusy !== null || (recipientMode === "selected" && !selectedUserId)} onClick={() => void sendTestEmail()} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
              {emailBusy === "send" ? "Sending test..." : "Send test email"}
            </button>
          </div>

          {emailError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm font-semibold text-rose-800">{emailError}</p>}
          {emailResult && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">{emailResult}</p>}
        </div>
      </div>

      <p className="mt-4 text-xs text-slate-500">
        Telegram needs <span className="font-semibold">TELEGRAM_BOT_TOKEN</span> and <span className="font-semibold">TELEGRAM_CHAT_ID</span> (for a channel, use its <span className="font-mono">-100...</span> ID after making the bot an admin). Email needs <span className="font-semibold">RESEND_API_KEY</span> and <span className="font-semibold">EMAIL_FROM</span> (verified Resend domain), plus optional <span className="font-semibold">EMAIL_TO</span> as a fallback recipient list. Add vars in Railway and redeploy.
      </p>
    </section>
  );
}
