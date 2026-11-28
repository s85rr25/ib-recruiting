import type { Profile } from "./types";

type PageRead = Profile & {
  hasExperience: boolean;
  debug: { hasMain: boolean; mainChars: number; bodyChars: number; nameFrom: string };
};

// Runs inside the LinkedIn tab via chrome.scripting.executeScript, so it must be
// self-contained: no imports, no closures over outside variables.
// It only reads the page Hayden already has open. It never clicks, scrolls or navigates.
//
// LinkedIn changes its markup often, so nothing here depends on class names:
// - text: the <main> element if it has real content, otherwise the whole page
// - name: the first <h1>, otherwise the tab title ("(17) Aiden Tandiono | LinkedIn")
// - hasExperience: LinkedIn loads lower sections (Experience, Education...) only once
//   they're scrolled near, and the firm often appears only there.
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
    text: text.slice(0, 40000),
    hasExperience: /^\s*Experience\s*$/m.test(text),
    debug: { hasMain: Boolean(main), mainChars: mainText.length, bodyChars: bodyText.length, nameFrom: h1 ? "h1" : name ? "title" : "none" },
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function read(tabId: number): Promise<PageRead | undefined> {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: readProfilePage });
  return res?.result as PageRead | undefined;
}

export type Capture = { profile: Profile; hasExperience: boolean };

/**
 * Reads the open profile. Waits up to ~6 seconds for the page to render, then up to
 * ~45 seconds more for the Experience section, which LinkedIn loads only when Hayden
 * scrolls toward it. Calls onWaiting once if it has to wait for Experience.
 */
export async function captureProfile(
  tabId: number,
  opts: { onWaiting?: () => void; cancelled?: () => boolean } = {},
): Promise<Capture> {
  await sleep(800); // LinkedIn swaps profile content shortly after the URL changes
  let last: PageRead | undefined;
  for (let attempt = 0; attempt < 6; attempt++) {
    last = await read(tabId);
    if (last && last.name && last.text.length > 300) break;
    await sleep(1000);
  }
  if (!last || !last.name || last.text.length <= 300) {
    const d = last?.debug;
    throw new Error(
      `Couldn't read this profile. Wait for it to load, then press Score again.` +
        (d ? ` (name: ${d.nameFrom}, main: ${d.hasMain ? d.mainChars : "missing"}, page: ${d.bodyChars} chars)` : " (no result from the page)"),
    );
  }

  if (!last.hasExperience) {
    opts.onWaiting?.();
    for (let waited = 0; waited < 45000 && !last.hasExperience; waited += 1500) {
      if (opts.cancelled?.()) break;
      await sleep(1500);
      last = (await read(tabId)) ?? last;
    }
  }
  const { debug: _debug, hasExperience, ...profile } = last;
  return { profile, hasExperience };
}
