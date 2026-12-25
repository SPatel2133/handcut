import test from "node:test";
import assert from "node:assert/strict";
import { arrange, guessScript } from "../src/takes.js";

const clips = (...texts) => texts.map((text, i) => ({ start: i * 3, end: i * 3 + 2, text, sure: true }));
const on = (list, ...at) => list.map((c, i) => (at.includes(i) ? { ...c, joins: true } : c));
const script = ["Cover the bowl with a towel and wait two hours.", "Bake the bread for forty minutes."];

test("a sentence the reader split in two is one take again", () => {
  const { takes } = arrange(script, on(clips("Cover the bowl", "with a towel and wait two hours."), 1));
  assert.equal(takes.length, 1);
  assert.deepEqual([takes[0].start, takes[0].end, takes[0].line], [0, 5, 0]);
});

test("a retake, another line, or pieces a rest apart stay separate", () => {
  assert.equal(arrange(script, on(clips("Cover the bowl", "Cover the bowl with a towel and wait two hours."), 1)).takes.length, 2);
  assert.equal(arrange(script, on(clips(...script), 1)).takes.length, 2);
  assert.equal(arrange(script, clips("Cover the bowl", "with a towel and wait two hours.")).takes.length, 2);
});

test("without a script, retakes and false starts fold into the fullest reading", () => {
  const read = clips("My family eats.", "My family likes to eat it with honey and butter.", "", "Bake the bread for 40 minutes.", "Bake the bread for 40 minutes.");
  assert.deepEqual(guessScript(read), ["My family likes to eat it with honey and butter.", "Bake the bread for 40 minutes."]);
});

test("without a script, a split sentence is one line", () => {
  assert.deepEqual(guessScript(on(clips("Hello, neighbors!", "The centre has big news."), 1)), ["Hello, neighbors! The centre has big news."]);
});

test("nothing to guess from", () => {
  assert.deepEqual(guessScript([]), []);
  assert.deepEqual(guessScript(clips("", "  ", "...")), []);
  assert.deepEqual(arrange([], clips("hello")).kept, []);
});

test("side talk that shares a word with a line is not called a try at that line", () => {
  const script = ["Cover the bowl with a towel and wait two hours.", "Bake the bread for forty minutes."];
  const clips = ["Cover the bowl.", "Sorry, I forgot to wait.", "Cover the bowl with a towel and wait two hours.", "Bake the bread for 40 minutes."]
    .map((text, i) => ({ start: i * 3, end: i * 3 + 2, text, sure: true }));
  const { takes, kept } = arrange(script, clips);
  assert.deepEqual(takes.map((t) => t.line), [0, -1, 0, 1]);
  assert.deepEqual(kept, [2, 3]);
});

// Seconds are 0.4 a word, so that a longer sentence is also a longer take.
const signed = (...texts) => {
  let t = 0;
  return texts.map((text) => ({ start: (t += 1.5), end: (t += text.split(" ").length * 0.4), text, sure: true }));
};
const doubts = (script, ...texts) => {
  const { takes, kept } = arrange(script, signed(...texts));
  return kept.map((k) => takes[k]?.doubt ?? null);
};

test("it says so when the kept take may be the wrong one", () => {
  const lunch = ["The meeting moved to Tuesday afternoon.", "Lunch will be served in the main hall.", "Bring your laptop and a charger."];
  assert.deepEqual(doubts(lunch, ...lunch, "Lunch will be served in the main"), [null, "fuller take", null], "given up near the end");
  const cake = ["Add one cup of sugar.", "Add one cup of salt.", "Mix it all together."];
  assert.deepEqual(doubts(cake, ...cake), ["twin line", "twin line", null], "lines that differ in one word");
  const shop = ["Bring your own bag.", "We close at six.", "Parking is behind the building."];
  assert.deepEqual(doubts(shop, "Bring your own bag. We close at six.", shop[2]), ["two lines", null, null], "two lines in one breath");
});

test("it stays quiet when all is well", () => {
  const script = ["Mix everything in a big bowl with your hands.", "Cover the bowl with a towel and wait two hours."];
  assert.deepEqual(doubts(script, "Mix it all with your hands in a large bowl.", script[0], "Cover the bowl", script[1]), [null, null]);
});
