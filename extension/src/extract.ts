import type { Profile } from "./types";

type PageRead = Profile & {
  hasExperience: boolean;
  hasEducation: boolean;
  /** "Show all" links to sections LinkedIn cuts short on the main profile, e.g. /details/education/. */
  showAll: string[];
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

  // "Show all 5 educations →" style links. They open a separate page with every entry.
  const wanted = /\/in\/[^/]+\/details\/(experience|education|volunteering-experiences|honors|organizations|projects)\/?(\?|$)/;
  const showAll = Array.from((main ?? document).querySelectorAll<HTMLAnchorElement>("a[href*='/details/']"))
    .map((a) => a.href.split("#")[0])
    .filter((href, i, all) => wanted.test(new URL(href).pathname + "?") && all.indexOf(href) === i);

  return {
    url: location.href,
    name,
    text: text.slice(0, 40000),
    showAll,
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

// Also runs inside the LinkedIn tab. Scrolls down through the page and back, so LinkedIn
// loads the sections it only renders once they're near the screen (Experience, Education).
// Same as Hayden scrolling himself; it puts the page back where it was.
async function scrollToLoad(): Promise<void> {
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const main = document.querySelector("main");
  const scrollers: Element[] = [document.scrollingElement ?? document.documentElement];
  for (let el = main?.parentElement ?? null; el; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 50) scrollers.push(el);
  }
  for (const el of scrollers) {
    const start = el.scrollTop;
    for (let i = 1; i <= 6; i++) {
      el.scrollTop = (el.scrollHeight * i) / 6;
      await pause(350);
    }
    el.scrollTop = start;
  }
}

// Runs inside a "Show all" page opened in a background tab: expands "see more" and returns
// the list's text once it has rendered.
async function readShowAllPage(): Promise<{ text: string; title: string }> {
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const mainText = () => ((document.querySelector("main") as HTMLElement | null)?.innerText ?? "").trim();
  let last = "";
  for (let i = 0; i < 20; i++) {
    const t = mainText();
    if (t.length > 150 && t === last) break; // rendered and settled
    last = t;
    await pause(500);
  }
  const main = document.querySelector("main") ?? document.body;
  let clicked = 0;
  for (const el of main.querySelectorAll<HTMLElement>("button, [role='button']")) {
    const label = (el.innerText || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
    if ((/^(…|\.\.\.)?\s*(see|show) more$/i.test(label) || /^see more,/i.test(label)) && !el.closest("a[href]") && clicked < 30) {
      el.click();
      clicked++;
    }
  }
  if (clicked) await pause(600);
  const heading = ((document.querySelector("main h1, main h2") as HTMLElement | null)?.innerText ?? "").trim();
  return { text: mainText().replace(/\n{3,}/g, "\n\n"), title: heading };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Opens one "Show all" page in a background tab, reads it, and closes the tab. */
async function readShowAll(url: string, nextTo: number): Promise<string> {
  const current = await chrome.tabs.get(nextTo).catch(() => undefined);
  const tab = await chrome.tabs.create({ url, active: false, index: current ? current.index + 1 : undefined });
  if (tab.id === undefined) return "";
  try {
    for (let waited = 0; waited < 15000; waited += 500) {
      const t = await chrome.tabs.get(tab.id);
      if (t.status === "complete") break;
      await sleep(500);
    }
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readShowAllPage });
    const page = res?.result as { text: string; title: string } | undefined;
    return page?.text ?? "";
  } catch {
    return ""; // a page that won't load just means less detail, never a failed score
  } finally {
    await chrome.tabs.remove(tab.id).catch(() => undefined);
  }
}

const SECTION_NAME: Record<string, string> = {
  experience: "Experience",
  education: "Education",
  "volunteering-experiences": "Volunteering",
  honors: "Honors & awards",
  organizations: "Organizations",
  projects: "Projects",
};

async function read(tabId: number): Promise<PageRead | undefined> {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: readProfilePage });
  return res?.result as PageRead | undefined;
}

export type Capture = { profile: Profile; hasExperience: boolean; showAllRead: string[] };

/**
 * Reads the open profile:
 * 1. waits up to ~6 seconds for the page to render,
 * 2. waits up to ~45 seconds for Experience and then ~15 seconds for Education, which
 *    LinkedIn loads only when Hayden scrolls toward them (onWaiting says which),
 * 3. expands "…see more" descriptions and reads the full text,
 * 4. with readShowAll on, opens each "Show all" link (Experience, Education, Volunteering…)
 *    in a background tab, reads every entry there, and closes it again.
 */
export async function captureProfile(
  tabId: number,
  opts: {
    onWaiting?: (section: "Experience" | "Education") => void;
    onStatus?: (message: string) => void;
    readShowAll?: boolean;
    cancelled?: () => boolean;
  } = {},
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

  // Scroll through the page once so LinkedIn renders its lower sections without Hayden
  // having to scroll. Only needed when Experience or Education hasn't appeared yet.
  if (!last.hasExperience || !last.hasEducation) {
    await chrome.scripting.executeScript({ target: { tabId }, func: scrollToLoad }).catch(() => undefined);
    await sleep(500);
    last = (await read(tabId)) ?? last;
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

  const showAllRead: string[] = [];
  if (opts.readShowAll && last.showAll.length && !opts.cancelled?.()) {
    const extra: string[] = [];
    for (const href of last.showAll.slice(0, 4)) {
      if (opts.cancelled?.()) break;
      const key = /\/details\/([^/?]+)/.exec(href)?.[1] ?? "";
      const name = SECTION_NAME[key] ?? key;
      opts.onStatus?.(`Reading the full ${name} list…`);
      const text = await readShowAll(href, tabId);
      if (text.length > 50) {
        extra.push(`\n\n=== Full ${name} section (from LinkedIn's "Show all" page) ===\n${text}`);
        showAllRead.push(name);
      }
    }
    if (extra.length) last = { ...last, text: (last.text + extra.join("")).slice(0, 40000) };
  }

  const { debug: _debug, hasExperience, hasEducation: _hasEducation, showAll: _showAll, ...profile } = last;
  return { profile, hasExperience, showAllRead };
}
