import assert from "node:assert/strict";
import { test } from "node:test";
import { stripViewerLines } from "./sanitize.ts";

test("viewer-relative LinkedIn lines are removed, the person's own lines stay", () => {
  const page = [
    "Jamie Test",
    "Investment Banking Analyst at Example Bank",
    "Charlotte, Alexander and 83 other mutual connections",
    "Highlights",
    "You both studied at Example International School",
    "Get introduced to Jamie",
    "Ask your mutual connections to help you start a conversation.",
    "Education",
    "Example International School",
    "Activities and societies: Varsity soccer",
  ].join("\n");
  assert.equal(
    stripViewerLines(page),
    [
      "Jamie Test",
      "Investment Banking Analyst at Example Bank",
      "Education",
      "Example International School",
      "Activities and societies: Varsity soccer",
    ].join("\n"),
  );
});
