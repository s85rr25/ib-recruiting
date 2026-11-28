import { analyzeProfile } from "@/lib/claude.ts";
import { checkContacted, type ContactedCheck } from "@/lib/contacted.ts";
import { errorResponse, json, preflight, requireToken } from "@/lib/http.ts";
import { ProfileInputSchema } from "@/lib/schemas.ts";
import { scoreAnalysis } from "@/lib/scoring.ts";
import { getContactedIndex, sheetConfigured } from "@/lib/sheet.ts";
import { saveProfile } from "@/lib/store.ts";

export const runtime = "nodejs";

export function OPTIONS() {
  return preflight();
}

// POST { profile, force? } -> { contacted, analysis?, score? }
// Already-contacted people are not sent to Claude unless force is true.
export async function POST(req: Request) {
  const denied = requireToken(req);
  if (denied) return denied;

  const body = await req.json().catch(() => null);
  const parsed = ProfileInputSchema.safeParse(body?.profile);
  if (!parsed.success) return json({ error: "Invalid profile", details: parsed.error.issues }, 400);
  const profile = parsed.data;

  try {
    let contacted: ContactedCheck = { status: "new", reasons: ["Sheet not connected, so duplicates aren't checked"] };
    if (sheetConfigured()) {
      contacted = checkContacted(await getContactedIndex(), { url: profile.url, name: profile.name });
    }
    if (contacted.status === "contacted" && !body?.force) return json({ contacted });

    await saveProfile(profile);
    const { value: analysis, usage, model } = await analyzeProfile(profile);
    // Re-check with the cleaner name and any email Claude found on the profile.
    if (sheetConfigured() && contacted.status !== "contacted") {
      contacted = checkContacted(await getContactedIndex(), {
        url: profile.url,
        name: analysis.full_name,
        email: analysis.contact_email || undefined,
      });
    }
    return json({ contacted, analysis, score: scoreAnalysis(analysis), model, usage });
  } catch (err) {
    return errorResponse(err);
  }
}
