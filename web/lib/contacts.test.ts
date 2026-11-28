import assert from "node:assert/strict";
import { test } from "node:test";
import { applyThreadStatus, followUpsNeedingAttention, newContact } from "./contacts.ts";
import { DEFAULT_HAYDEN } from "./hayden.ts";
import type { Analysis } from "./schemas.ts";

const analysis: Analysis = {
  is_investment_banker: true,
  full_name: "Jamie Rivera",
  first_name: "Jamie",
  firm: "Jefferies",
  current_title: "Investment Banking Analyst",
  role_level: "analyst",
  team: "Technology M&A",
  team_category: "tech",
  city: "San Francisco",
  city_region: "sf_bay",
  hooks: [{ category: "soccer", label: "HS soccer", evidence: "Varsity soccer", strength: "strong" }],
  professional_hook: "",
  conversation_details: [],
  contact_email: "jamie@example.com",
};
const contact = {
  ...newContact({
    profile: { url: "https://www.linkedin.com/in/jamie-rivera/", name: "Jamie Rivera", text: "x".repeat(60) },
    analysis,
    score: { total: 90, team: 30, city: 20, seniority: 20, hooks: 20, notIb: false },
    scoreEdited: false,
    hayden: DEFAULT_HAYDEN,
  }),
  status: "in_gmail" as const,
};

test("a new contact gets the fixed subject and the strongest hook", () => {
  assert.equal(contact.subject, "UC Berkeley Sophomore Interested in Jefferies");
  assert.equal(contact.hook, "Soccer");
  assert.equal(contact.slug, "jamie-rivera");
});

test("sending schedules the 1st follow-up, which comes due after the set number of days", () => {
  const sent = applyThreadStatus(contact, { slug: contact.slug, sentDates: ["2026-12-01T17:00:00.000Z"] }, DEFAULT_HAYDEN);
  assert.equal(sent.status, "sent");
  assert.equal(sent.followUps.length, 1);
  assert.equal(sent.followUps[0].dueAt, "2026-12-08T17:00:00.000Z");
  assert.equal(followUpsNeedingAttention([sent], Date.parse("2026-12-05")).length, 0);
  assert.equal(followUpsNeedingAttention([sent], Date.parse("2026-12-09")).length, 1);
});

test("a sent 1st follow-up schedules the 2nd", () => {
  const s = applyThreadStatus(
    contact,
    { slug: contact.slug, sentDates: ["2026-12-01T17:00:00.000Z", "2026-12-09T17:00:00.000Z"] },
    DEFAULT_HAYDEN,
  );
  assert.equal(s.followUps.find((f) => f.n === 1)?.status, "sent");
  assert.equal(s.followUps.find((f) => f.n === 2)?.dueAt, "2026-12-16T17:00:00.000Z");
});

test("a reply cancels follow-ups", () => {
  const s = applyThreadStatus(
    contact,
    { slug: contact.slug, sentDates: ["2026-12-01T17:00:00.000Z"], repliedAt: "2026-12-02T10:00:00.000Z" },
    DEFAULT_HAYDEN,
  );
  assert.equal(s.status, "replied");
  assert.equal(followUpsNeedingAttention([s], Date.parse("2027-01-01")).length, 0);
});
