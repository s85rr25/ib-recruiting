import { createHmac, timingSafeEqual } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { ClaudeRefusalError } from "./claude.ts";

// The side panel and the Apps Script call these routes with an x-api-token header; the
// dashboard (same origin) uses a session cookie set by /api/login.
export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-api-token",
};

export const SESSION_COOKIE = "ccs_session";

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: CORS_HEADERS });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The dashboard password: DASHBOARD_PASSWORD, or the extension token if that isn't set. */
export function dashboardPassword(): string | undefined {
  return process.env.DASHBOARD_PASSWORD || process.env.EXTENSION_TOKEN || undefined;
}

/** The cookie value for a logged-in dashboard. Changing the password logs everyone out. */
export function sessionValue(): string | null {
  const pw = dashboardPassword();
  return pw ? createHmac("sha256", pw).update("dashboard-session-v1").digest("hex") : null;
}

export function validSession(cookieValue: string | undefined): boolean {
  const expected = sessionValue();
  return Boolean(expected && cookieValue && same(cookieValue, expected));
}

function cookieFrom(req: Request, name: string): string | undefined {
  const header = req.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

/** Returns an error response unless the request has the API token or a dashboard session. */
export function requireToken(req: Request): Response | null {
  const expected = process.env.EXTENSION_TOKEN;
  if (!expected) return json({ error: "EXTENSION_TOKEN is not set on the server" }, 500);
  const given = req.headers.get("x-api-token");
  if (given !== null) return same(given, expected) ? null : json({ error: "Wrong API token" }, 401);
  if (validSession(cookieFrom(req, SESSION_COOKIE))) return null;
  return json({ error: "Not logged in" }, 401);
}

export function errorResponse(err: unknown): Response {
  if (err instanceof ClaudeRefusalError) return json({ error: err.message }, 422);
  if (err instanceof Anthropic.AuthenticationError) return json({ error: "Claude API key is missing or invalid" }, 500);
  if (err instanceof Anthropic.RateLimitError) return json({ error: "Claude rate limit hit. Try again in a minute" }, 429);
  if (err instanceof Anthropic.APIError) return json({ error: `Claude API error ${err.status}: ${err.message}` }, 502);
  console.error(err);
  return json({ error: err instanceof Error ? err.message : "Unexpected error" }, 500);
}
