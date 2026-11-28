import { z } from "zod";
import { draftFollowUp } from "@/lib/claude.ts";
import { getContact, updateContact, type FollowUp, publicContact } from "@/lib/contacts.ts";
import { errorResponse, json, preflight, requireToken } from "@/lib/http.ts";
import { getHayden } from "@/lib/store.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

export function OPTIONS() {
  return preflight();
}

const Schema = z.object({
  n: z.union([z.literal(1), z.literal(2)]),
  // write: Claude drafts it. save: Hayden's edits. approve: save to his Gmail drafts. skip: don't follow up.
  action: z.enum(["write", "save", "approve", "skip"]),
  body: z.string().max(5000).optional(),
});

// Follow-ups only ever reach Gmail after Hayden approves each one, and then only as a draft.
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const denied = requireToken(req);
  if (denied) return denied;
  const slug = decodeURIComponent((await ctx.params).slug);
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Invalid request" }, 400);
  const { n, action, body } = parsed.data;

  try {
    const c = await getContact(slug);
    const f = c?.followUps.find((x) => x.n === n);
    if (!c || !f) return json({ error: "No such follow-up" }, 404);
    if (c.repliedAt) return json({ error: "They already replied" }, 409);
    if (f.status === "sent" || f.status === "in_gmail") return json({ error: "Already in Gmail" }, 409);

    let change: Partial<FollowUp>;
    if (action === "write") {
      const sentAt = n === 1 ? c.sentAt : c.followUps.find((x) => x.n === 1)?.sentAt;
      const daysSince = sentAt ? Math.round((Date.now() - Date.parse(sentAt)) / 86_400_000) : 7;
      const res = await draftFollowUp({ firstName: c.firstName, firm: c.firm, originalBody: c.body, n, daysSince }, { hayden: await getHayden() });
      change = { body: res.value, status: "draft", error: undefined };
    } else if (action === "save") {
      change = { body: body ?? f.body, status: "draft" };
    } else if (action === "approve") {
      const text = (body ?? f.body ?? "").trim();
      if (!text) return json({ error: "Write the follow-up first" }, 400);
      if (!c.gmail.threadId) return json({ error: "Can't find the original email thread in Gmail yet" }, 409);
      change = { body: text, status: "queued", error: undefined };
    } else {
      change = { status: "cancelled" };
    }

    const updated = await updateContact(slug, (cur) => ({
      ...cur,
      followUps: cur.followUps.map((x) => (x.n === n ? { ...x, ...change } : x)),
    }));
    return json({ contact: updated && publicContact(updated) });
  } catch (err) {
    return errorResponse(err);
  }
}
