import { after } from "next/server";
import { z } from "zod";
import {
  checkDuplicate,
  followUpsNeedingAttention,
  listContacts,
  newContact,
  pacificDay,
  publicContact,
  syncSheet,
  updateContact,
  writeDraft,
} from "@/lib/contacts.ts";
import { dbPut } from "@/lib/db.ts";
import { errorResponse, json, preflight, requireToken } from "@/lib/http.ts";
import { AnalysisInputSchema, ProfileInputSchema, ScoreSchema } from "@/lib/schemas.ts";
import { scoreAnalysis } from "@/lib/scoring.ts";
import { getHayden } from "@/lib/store.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

export function OPTIONS() {
  return preflight();
}

// GET ?day=YYYY-MM-DD (default today) or ?day=all -> { day, contacts, followUps, goal, today }
export async function GET(req: Request) {
  const denied = requireToken(req);
  if (denied) return denied;
  try {
    const day = new URL(req.url).searchParams.get("day") || pacificDay();
    const [all, hayden] = await Promise.all([listContacts(), getHayden()]);
    const contacts = (day === "all" ? all : all.filter((c) => c.day === day)).sort((a, b) => b.score.total - a.score.total);
    const today = all.filter((c) => c.day === pacificDay()).length;
    return json({
      day,
      goal: hayden.dailyGoal,
      today,
      contacts: contacts.map(publicContact),
      followUps: followUpsNeedingAttention(all).map(({ contact, followUp }) => ({ slug: contact.slug, n: followUp.n })),
    });
  } catch (err) {
    return errorResponse(err);
  }
}

const AddSchema = z.object({
  profile: ProfileInputSchema,
  analysis: AnalysisInputSchema,
  score: ScoreSchema.optional(), // Hayden's edited score, if he changed it in the side panel
});

// POST { profile, analysis, score? } -> { contact }. The draft is written in the background.
export async function POST(req: Request) {
  const denied = requireToken(req);
  if (denied) return denied;
  const parsed = AddSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Invalid request", details: parsed.error.issues }, 400);
  const { profile, analysis } = parsed.data;

  try {
    // Last check right before adding: every tab of the sheet (the Tool tab too) and the dashboard.
    const dup = await checkDuplicate({ url: profile.url, name: analysis.full_name, email: analysis.contact_email || undefined }, {});
    if (dup.status === "contacted") return json({ error: "Already contacted", contacted: dup }, 409);

    const hayden = await getHayden();
    const auto = scoreAnalysis(analysis, hayden);
    const edited = parsed.data.score && parsed.data.score.total !== auto.total ? parsed.data.score : null;
    const contact = newContact({ profile, analysis, score: edited ?? auto, scoreEdited: Boolean(edited), hayden });
    if (!contact.slug) return json({ error: "Not a LinkedIn profile URL" }, 400);
    await dbPut("contacts", contact.slug, contact);

    after(async () => {
      try {
        const draft = await writeDraft(contact, hayden);
        await updateContact(contact.slug, (c) => ({ ...c, ...draft, status: c.status === "drafting" ? "ready" : c.status }));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await updateContact(contact.slug, (c) => ({ ...c, draftError: message, status: "error" }));
      }
      await syncSheet(contact.slug);
    });

    return json({ contact: publicContact(contact), contacted: dup }, 201);
  } catch (err) {
    return errorResponse(err);
  }
}
