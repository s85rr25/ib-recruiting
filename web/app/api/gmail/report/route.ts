import { z } from "zod";
import { applyThreadStatus, syncSheet, updateContact, type Contact } from "@/lib/contacts.ts";
import { errorResponse, json, preflight, requireToken } from "@/lib/http.ts";
import { getHayden } from "@/lib/store.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

export function OPTIONS() {
  return preflight();
}

const Schema = z.object({
  created: z
    .array(
      z.object({
        slug: z.string(),
        kind: z.enum(["email", "followup"]),
        n: z.union([z.literal(1), z.literal(2)]).optional(),
        draftId: z.string().optional(),
        threadId: z.string().optional(),
        error: z.string().optional(),
      }),
    )
    .default([]),
  threads: z
    .array(
      z.object({
        slug: z.string(),
        threadId: z.string().optional(),
        sentDates: z.array(z.string()),
        repliedAt: z.string().optional(),
      }),
    )
    .default([]),
});

// The Apps Script reports what it did (drafts created) and what it saw (sent, replied).
export async function POST(req: Request) {
  const denied = requireToken(req);
  if (denied) return denied;
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Invalid report", details: parsed.error.issues }, 400);
  const now = new Date().toISOString();

  try {
    const hayden = await getHayden();
    const changed = new Set<string>();

    for (const r of parsed.data.created) {
      await updateContact(r.slug, (c): Contact => {
        if (r.kind === "email") {
          return r.error
            ? { ...c, status: "ready", gmail: { ...c.gmail, error: r.error } }
            : {
                ...c,
                status: c.status === "queued" ? "in_gmail" : c.status,
                gmail: { ...c.gmail, draftId: r.draftId, threadId: r.threadId, createdAt: now, replaceDraftId: undefined, error: undefined },
              };
        }
        return {
          ...c,
          followUps: c.followUps.map((f) =>
            f.n !== r.n ? f : r.error ? { ...f, status: "draft", error: r.error } : { ...f, status: "in_gmail", draftId: r.draftId, error: undefined },
          ),
        };
      });
      changed.add(r.slug);
    }

    for (const t of parsed.data.threads) {
      let before = "";
      await updateContact(t.slug, (c) => {
        before = JSON.stringify([c.status, c.sentAt, c.repliedAt, c.followUps]);
        return applyThreadStatus(c, t, hayden);
      }).then((c) => {
        if (c && JSON.stringify([c.status, c.sentAt, c.repliedAt, c.followUps]) !== before) changed.add(t.slug);
      });
    }

    for (const slug of changed) await syncSheet(slug);
    return json({ ok: true, updated: changed.size });
  } catch (err) {
    return errorResponse(err);
  }
}
