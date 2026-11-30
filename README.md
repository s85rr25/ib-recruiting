# ib-recruiting

Coffee chat sourcing for investment banking recruiting. A Chrome extension scores the LinkedIn profile you have open and checks it against every tab of your outreach sheet so you never email someone twice. A dashboard ranks the people you added, holds each email (pasted in by Hayden, or drafted by Claude when he asks), and saves it to your Gmail drafts, where you proofread it and schedule it yourself.

## How it fits together

```
LinkedIn tab ──> extension side panel ──┐
                                        ├──> web/ (Vercel): API + dashboard ──> Claude (score, draft)
dashboard page (new tab) ───────────────┘          │                     ├─> Supabase (contacts, profile)
                                                   │                     └─> Google Sheet: read every tab,
Gmail drafts <── Apps Script in Hayden's account <─┘                         write only the Tool tab
```

- `extension/`: Chrome side panel. Scores the open profile, shows the breakdown and hooks, and adds the person to today's list. Reads only the profile page you open; never crawls LinkedIn.
- `web/`: Next.js. The dashboard (`/`), Hayden's editable profile (`/profile`), and the API.
- `apps-script/`: runs in Hayden's Google account and saves approved emails to his Gmail **drafts**. Nothing is ever sent automatically.
- `supabase/schema.sql`: the one database table.

## Scoring (out of 100)

| Part | Points |
| --- | --- |
| Team (30) | Tech or consumer 30 · every other group (DCM, ECM, regional, restructuring, generalist…) 15 · healthcare or biotech: the whole score is 0 |
| City (20) | From the current Experience entry's location, not the headline. SF Bay Area 20 · New York 15 · Los Angeles 10 · anywhere else 0 |
| Seniority (20) | Analyst 20 · Associate 15 · VP 10 · Director 6 · MD 3 · intern 5 |
| Hooks (30) | What he shares with the person, using the points set on the Profile page. Medium matches get 60%, weak 30% |

Hayden can override any score on the side panel or the dashboard.

## Setup

You need Node 20 or newer and Chrome.

### 1. Install

```bash
npm install
```

### 2. Accounts and keys

1. **Claude**: create a key at [platform.claude.com](https://platform.claude.com) and set a monthly spend limit.
2. **Google service account**: in [Google Cloud Console](https://console.cloud.google.com) enable the **Google Sheets API**, create a service account, and download a JSON key. Share the sheet with its `client_email` as **Editor**. The tool reads every tab and writes only to the **Tool** tab; the tab name is fixed in code so it can't write anywhere else.
3. **Supabase** (for the hosted version): create a free project at [supabase.com](https://supabase.com), open **SQL Editor**, paste [`supabase/schema.sql`](supabase/schema.sql) and run it. Copy the project URL and the `service_role` key from **Project Settings → API**.

### 3. Deploy to Vercel

1. At [vercel.com](https://vercel.com), import the GitHub repo. Set **Root Directory** to `web`.
2. Add the environment variables from [`web/.env.example`](web/.env.example). For the Google key, use `GOOGLE_SERVICE_ACCOUNT_JSON` and paste the whole JSON file as the value.
3. Deploy, open the site, and log in with `DASHBOARD_PASSWORD`.

### 4. Gmail drafts

Follow [`apps-script/README.md`](apps-script/README.md), signed in as Hayden's @berkeley.edu account.

### 5. Load the extension

```bash
npm run build -w extension
```

1. Go to `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick `extension/dist`.
2. Open the side panel. In **Settings**, set the server URL to the Vercel address, paste `EXTENSION_TOKEN`, and click **Save and test connection**. Chrome asks to allow the Vercel site once.

### Running on the laptop instead

Copy `web/.env.example` to `web/.env.local`, leave the Supabase values empty (data is kept in `web/data/db`), and run `npm run dev`. The dashboard is at http://localhost:3000.

## Daily use

1. Open a banker's LinkedIn profile. The side panel scores it and blocks anyone already on any tab of the sheet.
2. **Add to today**. The person is added to the dashboard and the Tool tab. No email is written yet.
3. Open the dashboard: everyone added today, ranked by score. Paste your email into the empty box and press **Save edits**, or press **Draft with Claude** (optionally with a note) to have one written. Add their email address and press **Save to Gmail drafts**.
4. Within 5 minutes the draft is in Gmail with the resume attached. Proofread it there and **Schedule send**.
5. Once it's sent, the Tool tab gets the date. If there's no reply after a week, a follow-up appears under **Follow-ups**: write it, edit it, and approve it, and it's saved as a reply draft in the same thread. A reply stops all follow-ups.
6. **My profile** holds Hayden's background and the hooks he wants matched, with their points. Changes apply to every score and draft from then on.

## Picking the models

Scoring uses `CLAUDE_ANALYZE_MODEL` (default `claude-haiku-5-5`), drafting `CLAUDE_DRAFT_MODEL` (default `claude-sonnet-5-5`). To compare setups on profiles you've scored:

```bash
npm run compare-models
```

It writes `web/data/compare-<timestamp>.md` with hooks, drafts, cost per profile and a monthly projection. Add `-- --with-opus` to include Opus. It makes real API calls (roughly 40 cents for 10 profiles without Opus).

## Development

```bash
npm test            # unit tests: dedupe, scoring, follow-ups, similarity
npm run typecheck   # both apps
npm run build       # both apps
```

## Privacy

- The service account key and `.env.local` are gitignored. On Vercel, secrets live in environment variables.
- The Supabase table has row-level security on and no public access; only the server's service key can read it.
- Profile text is sent only to Claude, for analysis and drafting.
