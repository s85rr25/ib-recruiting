import { assembleEmail, draftEmail } from "@/lib/claude.ts";
import { checkContacted, linkedinSlug } from "@/lib/contacted.ts";
import { subjectFor } from "@/lib/hayden.ts";
import { errorResponse, json, preflight, requireToken } from "@/lib/http.ts";
import { DraftRequestSchema } from "@/lib/schemas.ts";
import { getContactedIndex, sheetConfigured } from "@/lib/sheet.ts";
import { maxSimilarity, SIMILARITY_LIMIT } from "@/lib/similarity.ts";
import { recentPersonalParagraphs, saveDraft } from "@/lib/store.ts";

export const runtime = "nodejs";

export function OPTIONS() {
  return preflight();
}

// POST { profile, analysis } -> { subject, body, similarity }
export async function POST(req: Request) {
  const denied = requireToken(req);
  if (denied) return denied;

  const parsed = DraftRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Invalid request", details: parsed.error.issues }, 400);
  const { profile, analysis, instructions, previousBody } = parsed.data;
  const slug = linkedinSlug(profile.url) ?? profile.url;

  try {
    // Check again right before drafting, in case he added them to the sheet by hand.
    if (sheetConfigured()) {
      const contacted = checkContacted(await getContactedIndex(true), { url: profile.url, name: analysis.full_name });
      if (contacted.status === "contacted") return json({ error: "Already contacted", contacted }, 409);
    }

    const recent = await recentPersonalParagraphs(slug);
    const redraft = { instructions, previousBody };
    let result = await draftEmail(profile, analysis, redraft);
    let sim = maxSimilarity(result.value.personal_paragraph, recent);
    if (sim > SIMILARITY_LIMIT) {
      // Too close to an email he already sent: rewrite once, showing Claude what to avoid.
      const similar = recent.filter((p) => maxSimilarity(result.value.personal_paragraph, [p]) > SIMILARITY_LIMIT);
      result = await draftEmail(profile, analysis, { ...redraft, avoid: similar.slice(0, 5) });
      sim = maxSimilarity(result.value.personal_paragraph, recent);
    }

    const body = assembleEmail(analysis.first_name, result.value);
    await saveDraft({ slug, at: new Date().toISOString(), model: result.model, personal: result.value.personal_paragraph, body });
    return json({
      subject: subjectFor(analysis.firm),
      body,
      similarity: Number(sim.toFixed(2)),
      tooSimilar: sim > SIMILARITY_LIMIT,
      model: result.model,
      usage: result.usage,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
