import { after } from "next/server";
import { z } from "zod";
import { getContact, syncSheet, updateContact, publicContact, statusForBody } from "@/lib/contacts.ts";
import { dbDelete } from "@/lib/db.ts";
import { errorResponse, json, preflight, requireToken } from "@/lib/http.ts";
import { ScoreSchema } from "@/lib/schemas.ts";
import { scoreAnalysis } from "@/lib/scoring.ts";
import { getHayden } from "@/lib/store.ts";

export const runtime = "nodejs";

export function OPTIONS() {
  return preflight();
}

type Ctx = { params: Promise<{ slug: string }> };

export async function GET(req: Request, ctx: Ctx) {
  const denied = requireToken(req);
  if (denied) return denied;
  const c = await getContact(decodeURIComponent((await ctx.params).slug));
  return c ? json({ contact: publicContact(c) }) : json({ error: "Not found" }, 404);
}

const PatchSchema = z.object({
  email: z.string().max(200).optional(),
  subject: z.string().max(300).optional(),
  body: z.string().max(10000).optional(),
  score: ScoreSchema.nullable().optional(), // null resets to the automatic score
});

// PATCH { email?, subject?, body?, score? } -> { contact }
export async function PATCH(req: Request, ctx: Ctx) {
  const denied = requireToken(req);
  if (denied) return denied;
  const slug = decodeURIComponent((await ctx.params).slug);
  const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Invalid request", details: parsed.error.issues }, 400);
  const p = parsed.data;
  try {
    const hayden = await getHayden();
    const updated = await updateContact(slug, (c) => ({
      ...c,
      email: p.email?.trim() ?? c.email,
      subject: p.subject ?? c.subject,
      body: p.body ?? c.body,
      ...(p.body !== undefined ? { status: statusForBody(c.status, p.body), draftError: undefined } : {}),
      ...(p.score ? { score: p.score, scoreEdited: true } : {}),
      ...(p.score === null ? { score: scoreAnalysis(c.analysis, hayden), scoreEdited: false } : {}),
    }));
    if (!updated) return json({ error: "Not found" }, 404);
    after(() => syncSheet(slug));
    return json({ contact: publicContact(updated) });
  } catch (err) {
    return errorResponse(err);
  }
}

// DELETE -> removes them from the dashboard. Their Tool tab row stays, so they still count as contacted.
export async function DELETE(req: Request, ctx: Ctx) {
  const denied = requireToken(req);
  if (denied) return denied;
  await dbDelete("contacts", decodeURIComponent((await ctx.params).slug));
  return json({ ok: true });
}
