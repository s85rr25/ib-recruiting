import assert from "node:assert/strict";
import { test } from "node:test";
import { assembleEmail, plainText } from "./claude.ts";
import { statusForBody } from "./contacts.ts";

test("assembled emails are plain paragraphs with no Markdown or broken lines", () => {
  const body = assembleEmail(
    "Ivy",
    {
      intro_paragraph: "My name is **Hayden**, a sophomore\nat UC Berkeley.  ",
      personal_paragraph: "I also play __golf__.",
      ask_paragraph: "Would you have 15 minutes?",
    },
    "Best,\nHayden",
  );
  assert.equal(
    body,
    "Hi Ivy,\n\nMy name is Hayden, a sophomore at UC Berkeley.\n\nI also play golf.\n\nWould you have 15 minutes?\n\nBest,\nHayden",
  );
});

test("plainText keeps the sign-off's line break", () => {
  assert.equal(plainText("Hi Max,\n\n\n\nThanks!  \n\nBest,\nHayden "), "Hi Max,\n\nThanks!\n\nBest,\nHayden");
});

test("the status follows whether there is an email yet", () => {
  assert.equal(statusForBody("new", "Hi Ivy, ..."), "ready");
  assert.equal(statusForBody("ready", "   "), "new");
  assert.equal(statusForBody("error", "Hi"), "ready");
  assert.equal(statusForBody("in_gmail", ""), "in_gmail");
  assert.equal(statusForBody("sent", "Hi"), "sent");
});
