// Phase 1 model comparison: run the same saved profiles through each model, then write a
// side-by-side report so Hayden can pick the cheapest model whose drafts he'd actually send.
//
//   npm run compare-models              # first 10 profiles in web/data/profiles
//   npm run compare-models -- --limit 5
//
// Profiles are saved automatically each time the extension scores one.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

try {
  process.loadEnvFile(".env.local");
} catch {
  // fall back to variables already in the environment
}

const { analyzeProfile, assembleEmail, draftEmail } = await import("../lib/claude.ts");
const { scoreAnalysis } = await import("../lib/scoring.ts");
const { loadProfiles } = await import("../lib/store.ts");
const { subjectFor } = await import("../lib/hayden.ts");

// $ per million tokens (input, output), Anthropic API list prices.
const MODELS: Record<string, { input: number; output: number }> = {
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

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
  console.error("No saved profiles in web/data/profiles. Score some profiles with the extension first.");
  process.exit(1);
}

const totals: Record<string, { cost: number; n: number; errors: number }> = {};
const sections: string[] = [];

for (const profile of profiles) {
  console.log(`\n${profile.name}`);
  const parts = [`## ${profile.name}\n\n${profile.url}\n`];
  for (const model of Object.keys(MODELS)) {
    const t = (totals[model] ??= { cost: 0, n: 0, errors: 0 });
    try {
      const a = await analyzeProfile(profile, model);
      const d = await draftEmail(profile, a.value, { model });
      const c = cost(model, a.usage) + cost(model, d.usage);
      t.cost += c;
      t.n += 1;
      const s = scoreAnalysis(a.value);
      const hooks = a.value.hooks.map((h) => `${h.label} (${h.strength}): "${h.evidence}"`).join("; ") || "none";
      parts.push(
        `### ${model}\n\nScore ${s.total} · ${a.value.current_title}, ${a.value.team} · ${a.value.city} · $${c.toFixed(4)}\n\nHooks: ${hooks}\n\n**${subjectFor(a.value.firm)}**\n\n\`\`\`\n${assembleEmail(a.value.first_name, d.value)}\n\`\`\`\n`,
      );
      console.log(`  ${model}: score ${s.total}, $${c.toFixed(4)}`);
    } catch (err) {
      t.errors += 1;
      parts.push(`### ${model}\n\nFailed: ${err instanceof Error ? err.message : String(err)}\n`);
      console.log(`  ${model}: failed`);
    }
  }
  sections.push(parts.join("\n"));
}

const summary = [
  "| Model | Avg cost per contact | Projected per month (50 a day) | Failures |",
  "| --- | --- | --- | --- |",
  ...Object.entries(totals).map(([m, t]) => {
    const avg = t.n ? t.cost / t.n : 0;
    return `| ${m} | $${avg.toFixed(4)} | $${(avg * 50 * 30).toFixed(0)} | ${t.errors} |`;
  }),
].join("\n");

const report = `# Model comparison, ${new Date().toISOString().slice(0, 10)}\n\n${profiles.length} profiles. Cost covers scoring plus drafting; follow-ups and profiles scored but not added are extra.\n\n${summary}\n\n${sections.join("\n")}`;
const out = path.join(process.cwd(), "data", `compare-${Date.now()}.md`);
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, report);
console.log(`\n${summary}\n\nReport: ${out}`);
