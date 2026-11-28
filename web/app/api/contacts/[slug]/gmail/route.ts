import { getContact, updateContact, publicContact } from "@/lib/contacts.ts";
import { errorResponse, json, preflight, requireToken } from "@/lib/http.ts";

export const runtime = "nodejs";

export function OPTIONS() {
  return preflight();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// POST -> queues the email for the Apps Script, which saves it to Hayden's Gmail drafts
// (never sends it). If it's already in his drafts, the old draft is replaced.
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const denied = requireToken(req);
  if (denied) return denied;
  const slug = decodeURIComponent((await ctx.params).slug);
  try {
    const c = await getContact(slug);
    if (!c) return json({ error: "Not found" }, 404);
    if (!EMAIL_RE.test(c.email)) return json({ error: "Add their email address first" }, 400);
    if (!c.body.trim()) return json({ error: "There's no draft yet" }, 400);
    if (c.status === "sent" || c.status === "replied") return json({ error: "Already sent" }, 409);
    const updated = await updateContact(slug, (cur) => ({
      ...cur,
      status: "queued",
      gmail: { ...cur.gmail, replaceDraftId: cur.gmail.draftId, queuedAt: new Date().toISOString(), error: undefined },
    }));
    return json({ contact: updated && publicContact(updated) });
  } catch (err) {
    return errorResponse(err);
  }
}
