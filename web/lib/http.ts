import { timingSafeEqual } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { ClaudeRefusalError } from "./claude.ts";

// The side panel calls these routes from a chrome-extension:// page.
export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-api-token",
};

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: CORS_HEADERS });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/** Returns an error response if the x-api-token header doesn't match EXTENSION_TOKEN. */
export function requireToken(req: Request): Response | null {
  const expected = process.env.EXTENSION_TOKEN;
  if (!expected) return json({ error: "EXTENSION_TOKEN is not set on the server" }, 500);
  const given = req.headers.get("x-api-token") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return json({ error: "Wrong API token" }, 401);
  return null;
}

export function errorResponse(err: unknown): Response {
  if (err instanceof ClaudeRefusalError) return json({ error: err.message }, 422);
  if (err instanceof Anthropic.AuthenticationError) return json({ error: "Claude API key is missing or invalid" }, 500);
  if (err instanceof Anthropic.RateLimitError) return json({ error: "Claude rate limit hit. Try again in a minute" }, 429);
  if (err instanceof Anthropic.APIError) return json({ error: `Claude API error ${err.status}: ${err.message}` }, 502);
  console.error(err);
  return json({ error: err instanceof Error ? err.message : "Unexpected error" }, 500);
}
