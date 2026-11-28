import assert from "node:assert/strict";
import { test } from "node:test";
import { buildIndex, checkContacted, linkedinSlug, normalizeName } from "./contacted.ts";

// Fake rows shaped like "The List": blank, name, bank, LinkedIn, city, email, ...
const tabs = [
  {
    title: "The List",
    rows: [
      ["", "Name", "Bank", "Linkedin", "Loc"],
      ["", "Jamie Rivera", "Jefferies", "https://www.linkedin.com/in/jamie-rivera-12/", "SF", "jamie.rivera@jefferies.com"],
      ["", "MB in Undergrad", "Wells", "https://www.linkedin.com/in/Pat%C3%A9-Lee~", "NY", "pate.lee@wellsfargo.com"],
      ["", "", "UBS", "https://www.linkedin.com/in/sam-cho/?isSelfProfile=false", "SF"],
    ],
  },
  { title: "Next Week", rows: [["Alex Kim", "Lincoln", "https://www.linkedin.com/in/alexkim/"]] },
];
const index = buildIndex(tabs);

test("linkedinSlug normalizes case, query strings, encoding and trailing junk", () => {
  assert.equal(linkedinSlug("https://www.linkedin.com/in/Jamie-Rivera-12/?x=1"), "jamie-rivera-12");
  assert.equal(linkedinSlug("linkedin.com/in/pat%C3%A9-lee~"), "paté-lee");
  assert.equal(linkedinSlug("https://example.com/in/nope"), null);
});

test("normalizeName drops credentials and middle names", () => {
  assert.equal(normalizeName("Jamie R. Rivera, CFA"), "jamie rivera");
  assert.equal(normalizeName("Madonna"), null);
});

test("a LinkedIn URL on any tab blocks the profile", () => {
  assert.equal(checkContacted(index, { url: "https://www.linkedin.com/in/sam-cho" }).status, "contacted");
  const r = checkContacted(index, { url: "https://linkedin.com/in/alexkim" });
  assert.equal(r.status, "contacted");
  assert.match(r.reasons[0], /Next Week/);
});

test("an email already in the sheet blocks the profile", () => {
  assert.equal(checkContacted(index, { email: "Pate.Lee@wellsfargo.com" }).status, "contacted");
});

test("a matching name only warns", () => {
  const r = checkContacted(index, { url: "https://www.linkedin.com/in/someone-else", name: "Jamie Rivera" });
  assert.equal(r.status, "possible");
});

test("a new person is new", () => {
  assert.equal(checkContacted(index, { url: "https://www.linkedin.com/in/new-person", name: "New Person" }).status, "new");
});
