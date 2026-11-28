import type { Profile } from "./types";

type PageRead = Profile & {
  hasExperience: boolean;
  hasEducation: boolean;
  debug: { hasMain: boolean; mainChars: number; bodyChars: number; nameFrom: string };
};

// Runs inside the LinkedIn tab via chrome.scripting.executeScript, so it must be
// self-contained: no imports, no closures over outside variables.
//
// LinkedIn changes its markup often, so nothing here depends on class names:
// - text: the <main> element if it has real content, otherwise the whole page
// - name: the first <h1>, otherwise the tab title ("(17) Aiden Tandiono | LinkedIn")
// - hasExperience / hasEducation: LinkedIn loads lower sections only once they're
//   scrolled near, and the firm and the best hooks often appear only there.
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
    hasEducation: /^\s*Education\s*$/m.test(text),
    debug: { hasMain: Boolean(main), mainChars: mainText.length, bodyChars: bodyText.length, nameFrom: h1 ? "h1" : name ? "title" : "none" },
  };
}

// Also runs inside the LinkedIn tab. Expands truncated descriptions ("…see more") in the
// About, Experience and Education sections so the full text can be read. It clicks only
// those in-place expand buttons: never links, "Show all" pages, or anything that navigates.
function expandSeeMore(): number {
  const main = document.querySelector("main") ?? document.body;
  const candidates = main.querySelectorAll<HTMLElement>("button, [role='button']");
  let clicked = 0;
  for (const el of candidates) {
    if (clicked >= 20) break;
    const label = (el.innerText || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
    const isSeeMore = /^(…|\.\.\.)?\s*(see|show) more$/i.test(label) || /^see more,/i.test(label);
    if (!isSeeMore || el.closest("a[href]") || el.getAttribute("aria-expanded") === "true") continue;
    el.click();
    clicked++;
  }
  return clicked;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function read(tabId: number): Promise<PageRead | undefined> {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: readProfilePage });
  return res?.result as PageRead | undefined;
}

export type Capture = { profile: Profile; hasExperience: boolean };

/**
 * Reads the open profile:
 * 1. waits up to ~6 seconds for the page to render,
 * 2. waits up to ~45 seconds for Experience and then ~15 seconds for Education, which
 *    LinkedIn loads only when Hayden scrolls toward them (onWaiting says which),
 * 3. expands "…see more" descriptions and reads the full text.
 */
export async function captureProfile(
  tabId: number,
  opts: { onWaiting?: (section: "Experience" | "Education") => void; cancelled?: () => boolean } = {},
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

  const waitFor = async (section: "Experience" | "Education", maxMs: number) => {
    const has = () => (section === "Experience" ? last!.hasExperience : last!.hasEducation);
    if (has()) return;
    opts.onWaiting?.(section);
    for (let waited = 0; waited < maxMs && !has(); waited += 1500) {
      if (opts.cancelled?.()) return;
      await sleep(1500);
      last = (await read(tabId)) ?? last;
    }
  };
  await waitFor("Experience", 45000);
  // Education is optional (some people leave it off), so wait less and never block on it.
  if (last.hasExperience) await waitFor("Education", 15000);

  if (!opts.cancelled?.()) {
    const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: expandSeeMore });
    if (res?.result) {
      await sleep(700);
      last = (await read(tabId)) ?? last;
    }
  }

  const { debug: _debug, hasExperience, hasEducation: _hasEducation, ...profile } = last;
  return { profile, hasExperience };
}
