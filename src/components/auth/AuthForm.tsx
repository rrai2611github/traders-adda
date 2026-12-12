"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";

export function AuthForm({ googleEnabled }: { googleEnabled: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      const result = await authClient.signIn.email({
        email: email.trim().toLowerCase(),
        password,
      });
      if (result.error) throw new Error(result.error.message || "Could not sign in.");
      router.replace("/");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function signInWithGoogle() {
    setBusy(true);
    setError(null);

    try {
      const result = await authClient.signIn.social({ provider: "google", callbackURL: "/" });
      if (result.error) throw new Error(result.error.message || "Could not sign in with Google.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Google sign-in failed. Please try again.");
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10">
      <section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 shadow-2xl sm:p-9">
        <p className="text-xs font-black uppercase tracking-[0.18em] text-emerald-700">Traders Adda</p>
        <h1 className="mt-2 text-2xl font-black tracking-tight text-slate-900">Sign in to Traders Adda</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          New members can create an account with Google. Existing members can continue using their email and password.
        </p>

        {googleEnabled ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void signInWithGoogle()}
            className="mt-7 h-11 w-full rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-800 transition hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
          >
            {busy ? "Please wait..." : "Continue with Google"}
          </button>
        ) : (
          <p role="status" className="mt-7 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Google sign-in is not configured yet. Existing members can still sign in below.
          </p>
        )}

        <div className="my-6 flex items-center gap-3 text-xs font-bold uppercase tracking-wide text-slate-400">
          <span className="h-px flex-1 bg-slate-200" />
          Existing members
          <span className="h-px flex-1 bg-slate-200" />
        </div>

        <form className="space-y-4" onSubmit={submit}>
          <label className="block text-sm font-bold text-slate-700">
            Email
            <input
              autoComplete="email"
              type="email"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 px-3 text-sm font-medium outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
            />
          </label>
          <label className="block text-sm font-bold text-slate-700">
            Password
            <input
              autoComplete="current-password"
              type="password"
              required
              minLength={1}
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 px-3 text-sm font-medium outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
            />
          </label>
          {error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800">{error}</p>}
          <button
            type="submit"
            disabled={busy}
            className="h-11 w-full rounded-xl bg-emerald-700 px-4 text-sm font-black text-white transition hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60"
          >
            {busy ? "Please wait..." : "Sign in with email"}
          </button>
        </form>
      </section>
    </main>
  );
}
