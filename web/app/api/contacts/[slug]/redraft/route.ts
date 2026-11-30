import { after } from "next/server";
import { z } from "zod";
import { getContact, syncSheet, updateContact, writeDraft, publicContact, statusForBody } from "@/lib/contacts.ts";
import { errorResponse, json, preflight, requireToken } from "@/lib/http.ts";
import { getHayden } from "@/lib/store.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

export function OPTIONS() {
  return preflight();
}

const Schema = z.object({ instructions: z.string().max(500).optional() });

// POST { instructions? } -> { contact } with a Claude draft: the first one, or a rewrite of the
// current text. Hayden's note steers it. Drafting only ever happens when he asks.
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const denied = requireToken(req);
  if (denied) return denied;
  const slug = decodeURIComponent((await ctx.params).slug);
  const parsed = Schema.safeParse((await req.json().catch(() => ({}))) ?? {});
  if (!parsed.success) return json({ error: "Invalid request" }, 400);
  try {
    const c = await getContact(slug);
    if (!c) return json({ error: "Not found" }, 404);
    if (c.status === "sent" || c.status === "replied") return json({ error: "Already sent" }, 409);
    const draft = await writeDraft(c, await getHayden(), { instructions: parsed.data.instructions, previousBody: c.body || undefined });
    const updated = await updateContact(slug, (cur) => ({
      ...cur,
      ...draft,
      status: statusForBody(cur.status, draft.body),
    }));
    after(() => syncSheet(slug));
    return json({ contact: updated && publicContact(updated) });
  } catch (err) {
    return errorResponse(err);
  }
}
