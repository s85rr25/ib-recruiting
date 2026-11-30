# Gmail drafts script

This script runs inside Hayden's own Google account, so drafts land in his @berkeley.edu Gmail. It
**only creates drafts**: it never sends. Every 5 minutes it:

1. saves the emails he pressed **Save to Gmail drafts** on, with his resume attached,
2. saves approved follow-ups as reply drafts in the original thread,
3. checks those threads for what he sent and who replied, so the dashboard and the Tool tab
   show sent dates and follow-ups come due only when nobody answered.

Hayden then opens Gmail, proofreads each draft and uses **Schedule send**.

## Set up (about 5 minutes, signed in as Hayden's @berkeley.edu account)

1. Go to [script.google.com](https://script.google.com) and click **New project**. Name it "Coffee Chat Sourcer".
2. Replace the contents of `Code.gs` with [`Code.gs`](Code.gs) from this folder.
3. **Project Settings** (gear icon): tick **Show "appsscript.json" manifest file in editor**. Back in the
   editor, replace `appsscript.json` with [`appsscript.json`](appsscript.json). This turns on the Gmail
   service used for follow-up replies.
4. **Project Settings → Script properties**, add:
   - `SERVER_URL`: your dashboard's address, exactly as shown under **Domains** in Vercel
     (`https://<your-project>.vercel.app`, no trailing slash). Open `<that address>/api/health` to
     check it's yours.
   - `API_TOKEN`: the server's `EXTENSION_TOKEN`
   - `RESUME_FILE_ID` (optional): open the resume in Google Drive and copy the long id from its URL
     (`/d/<this part>/`). A Google Doc is attached as a PDF.
5. In the editor, pick the `setup` function and click **Run**. Approve the permissions Google asks for
   (Gmail drafts, reading mail, Drive for the resume, connecting to the server). The log should say
   "Connected".

That's it. To check it any time, open **Executions** in the script editor.

If Berkeley blocks the permission screen for an unverified app, use **Advanced → Go to Coffee Chat
Sourcer (unsafe)**. It's Hayden's own script, so this is expected.
