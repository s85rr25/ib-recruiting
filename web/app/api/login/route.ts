import { createHash, timingSafeEqual } from "node:crypto";
import { dashboardPassword, SESSION_COOKIE, sessionValue } from "@/lib/http.ts";

export const runtime = "nodejs";

const digest = (s: string) => createHash("sha256").update(s).digest();

// POST { password } -> sets the dashboard session cookie for 30 days.
export async function POST(req: Request) {
  const expected = dashboardPassword();
  if (!expected) return Response.json({ error: "Set DASHBOARD_PASSWORD on the server" }, { status: 500 });
  const { password } = ((await req.json().catch(() => ({}))) ?? {}) as { password?: string };
  if (typeof password !== "string" || !timingSafeEqual(digest(password), digest(expected))) {
    return Response.json({ error: "Wrong password" }, { status: 401 });
  }
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return Response.json(
    { ok: true },
    { headers: { "set-cookie": `${SESSION_COOKIE}=${sessionValue()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}` } },
  );
}
