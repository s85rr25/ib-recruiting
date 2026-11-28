// Model comparison: run the same saved profiles through several setups (which model scores,
// which one drafts), then write a side-by-side report so Hayden can pick the cheapest setup
// whose hooks are right and whose drafts he'd actually send.
//
//   npm run compare-models                   # first 10 profiles in web/data/profiles
//   npm run compare-models -- --limit 5
//   npm run compare-models -- --with-opus    # also run Opus (much more expensive)
//
// Profiles are saved automatically each time the extension scores one. The report is
// rewritten after every profile, so stopping early (Ctrl+C) keeps what's done.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

try {
  process.loadEnvFile(".env.local");
} catch {
  // fall back to variables already in the environment
}

const { analyzeProfile, assembleEmail, draftEmail } = await import("../lib/claude.ts");
const { scoreAnalysis } = await import("../lib/scoring.ts");
const { getHayden, loadProfiles } = await import("../lib/store.ts");
const hayden = await getHayden();
const { subjectFor } = await import("../lib/hayden.ts");

// $ per million tokens (input, output), Anthropic API list prices.
const MODELS: Record<string, { input: number; output: number }> = {
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

// Setups to compare: which model scores the profile, which one writes the email.
// Opus is left out unless --with-opus is passed, since it costs several times more.
const withOpus = process.argv.includes("--with-opus");
const SETUPS = [
  { name: "Haiku scores, Sonnet drafts (default)", analyze: "claude-haiku-5-5", draft: "claude-sonnet-5-5" },
  { name: "Haiku for both", analyze: "claude-haiku-5-5", draft: "claude-haiku-5-5" },
  { name: "Sonnet for both", analyze: "claude-sonnet-5-5", draft: "claude-sonnet-5-5" },
  ...(withOpus ? [{ name: "Opus for both", analyze: "claude-opus-5-5", draft: "claude-opus-5-5" }] : []),
];

type Usage = { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null };

function cost(model: string, u: Usage): number {
  const p = MODELS[model];
  const input = u.input_tokens + 1.25 * (u.cache_creation_input_tokens ?? 0) + 0.1 * (u.cache_read_input_tokens ?? 0);
  return (input * p.input + u.output_tokens * p.output) / 1_000_000;
}

const limitArg = process.argv.indexOf("--limit");
const limit = limitArg > 0 ? Number(process.argv[limitArg + 1]) : 10;
const profiles = await loadProfiles(limit);
if (profiles.length === 0) {
  console.error("No saved profiles yet. Score some profiles with the extension first.");
  process.exit(1);
}

type Totals = { score: number; draft: number; n: number; errors: number };
const totals: Record<string, Totals> = {};
const sections: string[] = [];
type Analyzed = Awaited<ReturnType<typeof analyzeProfile>>;

const out = path.join(process.cwd(), "data", `compare-${Date.now()}.md`);
await mkdir(path.dirname(out), { recursive: true });

// Monthly estimate: about 80 profiles scored and 50 emails drafted a day, 30 days.
function summaryTable(): string {
  return [
    "| Setup | Scoring per profile | Drafting per email | Projected per month | Failures |",
    "| --- | --- | --- | --- | --- |",
    ...SETUPS.map(({ name }) => {
      const t = totals[name];
      const s = t?.n ? t.score / t.n : 0;
      const d = t?.n ? t.draft / t.n : 0;
      return `| ${name} | $${s.toFixed(4)} | $${d.toFixed(4)} | $${((s * 80 + d * 50) * 30).toFixed(0)} | ${t?.errors ?? 0} |`;
    }),
  ].join("\n");
}

async function writeReport(): Promise<void> {
  const report = `# Model comparison, ${new Date().toISOString().slice(0, 10)}\n\n${sections.length} of ${profiles.length} profiles done. The monthly projection assumes about 80 profiles scored and 50 emails drafted a day; follow-ups are extra.\n\n${summaryTable()}\n\n${sections.join("\n")}`;
  await writeFile(out, report);
}

console.log(
  `Comparing ${SETUPS.length} setups on ${profiles.length} profiles${withOpus ? "" : " (Opus skipped; add --with-opus to include it)"}.`,
);
console.log(`Report (updated after each profile): ${out}`);

for (const profile of profiles) {
  console.log(`\n${profile.name}`);
  const parts = [`## ${profile.name}\n\n${profile.url}\n`];
  // Score once per model and reuse it across setups that share the scoring model.
  const analyses = new Map<string, Analyzed | Error>();
  for (const setup of SETUPS) {
    const t = (totals[setup.name] ??= { score: 0, draft: 0, n: 0, errors: 0 });
    try {
      if (!analyses.has(setup.analyze)) {
        analyses.set(
          setup.analyze,
          await analyzeProfile(profile, { model: setup.analyze, hayden }).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e)))),
        );
      }
      const a = analyses.get(setup.analyze)!;
      if (a instanceof Error) throw a;
      const d = await draftEmail(profile, a.value, { model: setup.draft, hayden });
      const scoreCost = cost(setup.analyze, a.usage);
      const draftCost = cost(setup.draft, d.usage);
      t.score += scoreCost;
      t.draft += draftCost;
      t.n += 1;
      const s = scoreAnalysis(a.value, hayden);
      const hooks = a.value.hooks.map((h) => `${h.label} (${h.strength}): "${h.evidence}"`).join("; ") || "none";
      parts.push(
        `### ${setup.name}\n\nScore ${s.total} · ${a.value.firm} · ${a.value.current_title}, ${a.value.team} · ${a.value.city} · scoring $${scoreCost.toFixed(4)}, drafting $${draftCost.toFixed(4)}\n\nHooks: ${hooks}\n\n**${subjectFor(a.value.firm)}**\n\n\`\`\`\n${assembleEmail(a.value.first_name, d.value, hayden.signOff)}\n\`\`\`\n`,
      );
      console.log(`  ${setup.name}: score ${s.total}, $${(scoreCost + draftCost).toFixed(4)}`);
    } catch (err) {
      t.errors += 1;
      parts.push(`### ${setup.name}\n\nFailed: ${err instanceof Error ? err.message : String(err)}\n`);
      console.log(`  ${setup.name}: failed`);
    }
  }
  sections.push(parts.join("\n"));
  await writeReport();
}

console.log(`\n${summaryTable()}\n\nReport: ${out}`);
