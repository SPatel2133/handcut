import test from "node:test";
import assert from "node:assert/strict";
import { arrange, guessScript } from "../src/takes.js";
import { near } from "./table.mjs";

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

// Seconds are 0.4 a word, so that a longer sentence is also a longer take.
const signed = (...texts) => {
  let t = 0;
  return texts.map((text) => ({ start: (t += 1.5), end: (t += Math.max(1, text.split(" ").length) * 0.4), text, sure: true }));
};
const doubts = (script, ...texts) => {
  const { takes, kept } = arrange(script, signed(...texts), { near });
  return kept.map((k) => takes[k]?.doubt ?? null);
};
const lines = (script, ...texts) => arrange(script, signed(...texts), { near }).takes.map((t) => t.line + 1);

test("side talk that shares a word with a line is not called a try at that line", () => {
  const script = ["Cover the bowl with a towel and wait two hours.", "Bake the bread for forty minutes."];
  assert.deepEqual(lines(script, "Cover the bowl.", "Sorry, I forgot to wait.", "Cover the bowl with a towel and wait two hours.", "Bake the bread for 40 minutes."), [1, 0, 1, 2]);
});

test("a line signed in other words is found by its meaning", () => {
  const script = ["Building rent and electricity take up almost half of our yearly income.", "Please send any funding requests to Helen before October first."];
  assert.deepEqual(lines(script, "If you want money for a project, email Helen ahead of October 1st.", "Nearly 50% of all money coming in pays for our lease and power bills."), [2, 1]);
});

test("a take that was read badly is placed by the lines around it", () => {
  const script = ["The speakers sound tinny when it is loud.", "Its smooth glass back slips out of wet hands.", "Overall, I give the phone an eight out of ten."];
  assert.deepEqual(lines(script, "The speaker is a little tinny when you turn it up.", "The polished rear panel glistened away.", "All in all, my score for the phone is 8 out of 10."), [1, 2, 3]);
});

test("the last complete take is kept, not one that was given up", () => {
  const script = ["The meeting moved to Tuesday afternoon.", "Lunch will be served in the main hall at noon.", "Bring your laptop and a charger."];
  const { kept } = arrange(script, signed(script[0], script[1], "Lunch will be served in the", script[2]), { near });
  assert.deepEqual(kept, [0, 1, 3]);
});

test("it says so when the kept take may be the wrong one", () => {
  const lunch = ["The meeting moved to Tuesday afternoon.", "Lunch will be served in the main hall.", "Bring your laptop and a charger."];
  assert.deepEqual(doubts(lunch, ...lunch, "Lunch will be served in the"), [null, "later take", null], "signed again after it");
  assert.deepEqual(doubts(lunch, lunch[0], "Lunch will be", lunch[2]), [null, "short take", null], "only a false start");
  const shop = ["Bring your own bag.", "We close at six.", "Parking is behind the building."];
  assert.deepEqual(doubts(shop, "Bring your own bag. We close at six.", shop[2]), ["two lines", null, null], "two lines in one breath");
});

test("it stays quiet when all is well", () => {
  const script = ["Mix everything in a big bowl with your hands.", "Cover the bowl with a towel and wait two hours."];
  assert.deepEqual(doubts(script, "Mix it all with your hands in a large bowl.", script[0], "Cover the bowl", script[1]), [null, null]);
});
