import { listContacts } from "@/lib/contacts.ts";
import { errorResponse, json, preflight, requireToken } from "@/lib/http.ts";

export const runtime = "nodejs";

export function OPTIONS() {
  return preflight();
}

const TRACK_DAYS = 90;

// Called by the Apps Script in Hayden's Google account every few minutes.
// POST -> { drafts, followUps, track }:
//   drafts:    emails he approved, to save to his Gmail drafts (never sent)
//   followUps: follow-ups he approved, to save as reply drafts in the original thread
//   track:     threads to check for sent messages and replies
export async function POST(req: Request) {
  const denied = requireToken(req);
  if (denied) return denied;
  try {
    const all = await listContacts();
    const cutoff = Date.now() - TRACK_DAYS * 86_400_000;
    return json({
      drafts: all
        .filter((c) => c.status === "queued")
        .map((c) => ({ slug: c.slug, to: c.email, subject: c.subject, body: c.body, replaceDraftId: c.gmail.replaceDraftId ?? null })),
      followUps: all.flatMap((c) =>
        c.followUps
          .filter((f) => f.status === "queued" && c.gmail.threadId && !c.repliedAt)
          .map((f) => ({ slug: c.slug, n: f.n, to: c.email, subject: c.subject, body: f.body, threadId: c.gmail.threadId })),
      ),
      track: all
        .filter((c) => (c.status === "in_gmail" || c.status === "sent") && Date.parse(c.addedAt) > cutoff)
        .map((c) => ({ slug: c.slug, email: c.email, subject: c.subject, threadId: c.gmail.threadId ?? null })),
    });
  } catch (err) {
    return errorResponse(err);
  }
}
