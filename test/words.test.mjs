import test from "node:test";
import assert from "node:assert/strict";
import { comparer, words } from "../src/words.js";
import { createMeaning } from "../src/meaning.js";
import { near } from "./table.mjs";

test("numbers meet, however they are written", () => {
  for (const [said, written] of [["eighteen thousand four hundred dollars", "$18,400"], ["nineteen sixty nine", "1969"], ["sixteen ten", "1610"], ["five five five zero one nine two", "555 0192"],
    ["two thirty sharp", "2:30"], ["April twelfth", "April 12th"], ["eight hundred ninety nine", "899"], ["two hundred thirty eight thousand miles", "238,000 miles"], ["one hundred twenty three", "123"], ["forty minutes", "40 minutes"]]) {
    const a = words(said).filter((w) => /^\d/.test(w)), b = words(written).filter((w) => /^\d/.test(w));
    assert.equal(a.join(""), b.join(""), said);
  }
});

test("words close in meaning count, unrelated ones don't", () => {
  assert.ok(near("rent", "lease") > 0.4 && near("rent", "banana") < 0.2);
  const line = "Instead of boxed gifts, the couple prefers handwritten notes.", compare = comparer([line], near);
  assert.ok(compare(line, "Skip buying wrapped gifts and write us a personal card.").sense > compare(line, "Please wear flat shoes on the damp grass.").sense + 0.2);
});

test("odd texts do no harm", () => {
  const compare = comparer(["", "Hello there."], near);
  for (const text of ["", "   ", "😀", "שלום", "a".repeat(500), "<b>", "0", "hundred", "thousand million"]) {
    const c = compare("Hello there.", text);
    assert.ok([c.cover, c.fit, c.score, c.sense].every((x) => x >= 0 && x <= 1.0001), JSON.stringify([text, c]));
  }
});

test("a damaged word table is refused", () => {
  assert.throws(() => createMeaning("a\nb", new ArrayBuffer(10)), /damaged/);
});
