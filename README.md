# ib-recruiting

Coffee chat sourcing for investment banking recruiting. A Chrome extension scores the LinkedIn profile you have open, checks it against your outreach sheet so you never email someone twice, and drafts a personalized cold email with Claude.

**Phase 1 (this version): the core loop.** Open a profile, see the score and shared hooks, add the person to today's list, then copy the drafted email into Gmail and schedule it by hand. The ranked dashboard, sheet logging and automatic sending come in phase 2.

## How it fits together

```
LinkedIn tab ──(you open a profile)──> extension side panel ──> web/ API (localhost:3000)
                                                                 ├─ Claude: extract role, team, city, hooks; draft email
                                                                 └─ Google Sheets (read only): already contacted?
```

- `extension/`: Chrome extension (Manifest V3, React). Reads only the profile page you open. It waits for you to scroll Experience and Education into view, expands "…see more" descriptions in place, and never scrolls, follows links or crawls LinkedIn.
- `web/`: Next.js app. API routes call Claude and read the sheet. Keeps the Claude key off the extension.
- `web/lib/hayden.ts`: Hayden's background, hook weights, the subject line and the example email. Edit this to change what counts as a match.

## Setup

You need Node 20 or newer and Chrome.

### 1. Install

```bash
npm install
```

### 2. Claude API key

Create a key at [platform.claude.com](https://platform.claude.com), add credits, and set a monthly spend limit.

### 3. Google service account (read access to the sheet)

The server reads every tab of the tracking sheet to find people you've already contacted. It never writes to it in phase 1.

1. In [Google Cloud Console](https://console.cloud.google.com), create a project. Use a personal Google account if Berkeley's account won't let you create one.
2. Enable the **Google Sheets API**.
3. Under **IAM & Admin → Service accounts**, create a service account, then **Keys → Add key → JSON**. Save the file as `web/service-account.json`. It's gitignored.
4. Open the sheet, click **Share**, and add the service account's `client_email` (from the JSON file) as a **Viewer**.

### 4. Configure the server

```bash
cp web/.env.example web/.env.local
```

Fill in `ANTHROPIC_API_KEY` and `EXTENSION_TOKEN`. For the token, run `openssl rand -hex 24` and paste the result. `SHEET_ID` and `GOOGLE_SERVICE_ACCOUNT_FILE` are already set.

```bash
npm run dev
```

Open http://localhost:3000. All three checks should show ✓.

### 5. Load the extension

```bash
npm run build -w extension
```

1. Go to `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick the `extension/dist` folder.
3. Pin **Coffee Chat Sourcer** and click it to open the side panel.
4. In **Settings**, paste the same `EXTENSION_TOKEN` and click **Save and test connection**. It should show the number of LinkedIn profiles found in the sheet.

After changing extension code, run `npm run build -w extension` again and click the reload icon on `chrome://extensions`.

## Daily use

1. Search LinkedIn as usual and open a banker's profile.
2. The side panel scores it automatically: team, city, seniority and shared hooks, each hook quoting the profile line it came from. If the person is already in the sheet, it says so and blocks adding them.
3. Click **Add to today**. The counter goes up and Claude drafts the email.
4. Edit the draft if needed, then use **Copy subject** and **Copy email**, paste into Gmail, attach the resume, and schedule it.
5. Tick **Scheduled in Gmail**. The **Today** tab lists everyone added today, ranked by score.

## Phase 1 gate: pick the model

Every scored profile is saved to `web/data/profiles/`, which is gitignored and never leaves the laptop. After scoring at least 10 profiles, run:

```bash
npm run compare-models
```

Scoring and drafting use separate models, set in `web/.env.local`:

- `CLAUDE_ANALYZE_MODEL` scores every profile opened. The default, `claude-haiku-5-5`, is the cheapest.
- `CLAUDE_DRAFT_MODEL` writes emails for people added. The default is `claude-sonnet-5-5`.

The comparison runs the same profiles through three setups: Haiku scoring with Sonnet drafting, Haiku for both, and Sonnet for both. Add `-- --with-opus` to include Opus, which costs several times more. It writes `web/data/compare-<timestamp>.md` with the hooks and drafts side by side, the cost per profile, and a monthly projection. The report updates after every profile, so stopping early with Ctrl+C keeps what's done. It makes real API calls, roughly 40 cents for 10 profiles without Opus. Pick the cheapest setup whose hooks are right and whose drafts Hayden would send.

## Development

```bash
npm test            # unit tests: dedupe, scoring, similarity
npm run typecheck   # both apps
npm run build       # both apps
```

## Privacy

- Captured profiles and drafts stay in `web/data/` on the laptop and are gitignored.
- The service account key and `.env.local` are gitignored.
- Profile text is sent only to Claude, for analysis and drafting.
