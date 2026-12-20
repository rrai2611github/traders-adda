import { NextResponse, type NextRequest } from "next/server";
import { FYERS_STATE_COOKIE, FyersAuthError, fyersConfig, fyersLoginUrl, newFyersState } from "@/lib/fyers/fyersClient";
import { requireAdminResponse } from "@/lib/auth-session";

export const dynamic = "force-dynamic";

/** Starts the daily Fyers login: redirects to Fyers with a one-time state cookie. */
export async function GET(request: NextRequest) {
  const denied = await requireAdminResponse(request);
  if (denied) return denied;
  const config = fyersConfig();
  if (!config) return NextResponse.redirect(new URL("/scalp?broker=not-configured", request.url));
  // The state cookie must be set on the same host Fyers redirects back to.
  const callback = new URL(config.redirectUri);
  if (request.headers.get("host") !== callback.host) {
    return NextResponse.redirect(new URL("/api/broker/login", callback.origin));
  }
  try {
    const state = newFyersState();
    const response = NextResponse.redirect(fyersLoginUrl(state));
    response.cookies.set(FYERS_STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", path: "/api", maxAge: 600 });
    return response;
  } catch (error) {
    const message = error instanceof FyersAuthError ? error.message : "Could not start broker login.";
    return NextResponse.redirect(new URL(`/scalp?broker=error&message=${encodeURIComponent(message)}`, request.url));
  }
}
