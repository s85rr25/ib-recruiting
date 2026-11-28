import type { Profile } from "./types";

type PageRead = Profile & { debug: { hasMain: boolean; mainChars: number; bodyChars: number; nameFrom: string } };

// Runs inside the LinkedIn tab via chrome.scripting.executeScript, so it must be
// self-contained: no imports, no closures over outside variables.
// It only reads the page Hayden already has open. It never clicks, scrolls or navigates.
//
// LinkedIn changes its markup often, so nothing here depends on class names:
// - text: the <main> element if it has real content, otherwise the whole page
// - name: the first <h1>, otherwise the tab title ("(17) Aiden Tandiono | LinkedIn")
function readProfilePage(): PageRead {
  const clean = (s: string) => s.replace(/\n{3,}/g, "\n\n").trim();
  const main = document.querySelector("main") as HTMLElement | null;
  const mainText = main ? clean(main.innerText) : "";
  const bodyText = clean(document.body.innerText);
  const text = mainText.length >= 300 ? mainText : bodyText;

  const h1 = ((main?.querySelector("h1") ?? document.querySelector("h1"))?.textContent ?? "").trim();
  const titleName = document.title.replace(/^\(\d+\)\s*/, "").split("|")[0].trim();
  const name = h1 || (/^linkedin$/i.test(titleName) ? "" : titleName);

  return {
    url: location.href,
    name,
    text: text.slice(0, 30000),
    debug: { hasMain: Boolean(main), mainChars: mainText.length, bodyChars: bodyText.length, nameFrom: h1 ? "h1" : name ? "title" : "none" },
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Reads the open profile, waiting up to ~6 seconds for LinkedIn to finish rendering. */
export async function captureProfile(tabId: number): Promise<Profile> {
  await sleep(800); // LinkedIn swaps profile content shortly after the URL changes
  let last: PageRead | undefined;
  for (let attempt = 0; attempt < 6; attempt++) {
    const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: readProfilePage });
    last = res?.result as PageRead | undefined;
    if (last && last.name && last.text.length > 300) {
      const { debug: _debug, ...profile } = last;
      return profile;
    }
    await sleep(1000);
  }
  const d = last?.debug;
  throw new Error(
    `Couldn't read this profile. Wait for it to load, then press Score again.` +
      (d ? ` (name: ${d.nameFrom}, main: ${d.hasMain ? d.mainChars : "missing"}, page: ${d.bodyChars} chars)` : " (no result from the page)"),
  );
}
