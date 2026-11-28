import { ANALYZE_MODEL, DRAFT_MODEL } from "@/lib/claude.ts";
import { sheetConfigured } from "@/lib/sheet.ts";

export const dynamic = "force-dynamic";

// Phase 1 has no dashboard yet: this page only confirms the server is running and configured.
export default function Home() {
  const checks = [
    ["Claude API key", Boolean(process.env.ANTHROPIC_API_KEY)],
    ["Extension token", Boolean(process.env.EXTENSION_TOKEN)],
    ["Google Sheet", sheetConfigured()],
  ] as const;
  return (
    <main style={{ maxWidth: 560 }}>
      <h1>Coffee Chat Sourcer</h1>
      <p>The server is running. Phase 1 works through the Chrome extension&apos;s side panel; the dashboard arrives in phase 2.</p>
      <ul>
        {checks.map(([label, ok]) => (
          <li key={label}>
            {ok ? "✓" : "✗"} {label} {ok ? "configured" : "missing. See web/.env.example"}
          </li>
        ))}
        <li>Scoring model: {ANALYZE_MODEL}</li>
        <li>Drafting model: {DRAFT_MODEL}</li>
      </ul>
    </main>
  );
}
