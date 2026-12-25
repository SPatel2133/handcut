// The README is a promise too. These are claims that were once wrong, or could easily become wrong.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const at = (f) => new URL(`../${f}`, import.meta.url), readme = readFileSync(at("README.md"), "utf8");

test("it says that no deaf person has tried it, and gives no excuse that didn't happen", () => {
  assert.match(readme, /No deaf person has tried Handcut/);
  assert.doesNotMatch(readme, /could not reach|before the deadline/i);
});

test("it does not say that the pictures of real signers stayed here", () => {
  // An AI session was shown still pictures of them.
  assert.doesNotMatch(readme, /never left our computer/i);
  assert.match(readme, /shown still pictures/i);
});

test("every file it links to is there", () => {
  for (const [, file] of readme.matchAll(/\]\((?!https?:)([^)#]+)\)/g)) assert.ok(existsSync(at(file)), file);
  assert.ok(existsSync(at("LICENSE")));
});
