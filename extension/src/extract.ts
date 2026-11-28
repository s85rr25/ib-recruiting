import type { Profile } from "./types";

// Runs inside the LinkedIn tab via chrome.scripting.executeScript, so it must be
// self-contained: no imports, no closures over outside variables.
// It only reads the page Hayden already has open. It never clicks, scrolls or navigates.
function readProfilePage(): { url: string; name: string; text: string } {
  const main = document.querySelector("main") as HTMLElement | null;
  const h1 = main?.querySelector("h1") ?? document.querySelector("h1");
  const text = (main ?? document.body).innerText.replace(/\n{3,}/g, "\n\n").trim();
  return { url: location.href, name: (h1?.textContent ?? "").trim(), text: text.slice(0, 30000) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Reads the open profile, waiting up to ~6 seconds for LinkedIn to finish rendering. */
export async function captureProfile(tabId: number): Promise<Profile> {
  await sleep(800); // LinkedIn swaps profile content shortly after the URL changes
  for (let attempt = 0; attempt < 6; attempt++) {
    const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: readProfilePage });
    const p = res?.result;
    if (p && p.name && p.text.length > 400) return p;
    await sleep(1000);
  }
  throw new Error("Couldn't read this profile. Wait for it to load, then press Score again.");
}
