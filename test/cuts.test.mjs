import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findClips } from "../src/cuts.js";
import { rests } from "../src/motion.js";
import { arrange, guessScript } from "../src/takes.js";
import { near } from "./table.mjs";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const recordings = ["dev", "test-1", "test-3", "test-5"].map((name) => ({
  name, ...json(`fixtures/${name}.json`), shoot: json(`../proof/${name}/shoot.json`), segments: json(`../proof/${name}/read.json`).segments,
}));

const random = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
// Enough grain over everything that the rest finder finds nothing.
function noisy(motion, seed) {
  const next = random(seed), top = [...motion].sort((a, b) => a - b)[Math.floor(motion.length * 0.9)];
  return motion.map((v) => v + top * (0.2 + 0.15 * next()));
}
function jittered(segments, seed) {
  const next = random(seed);
  return segments.map((s) => ({ ...s, start: s.start + next() - 0.5, end: s.end + next() - 0.5 }));
}

function score(change) {
  const total = { lines: 0, right: 0, cuts: 0, down: 0 };
  for (const r of recordings) {
    const input = { ...r, ...change(r) };
    const clips = findClips(input), { takes, kept } = arrange(r.shoot.script, clips, { near });
    check(clips, r.seconds);
    const owner = (c) => {
      let best = -1, most = 0;
      r.spans.forEach(([a, b], i) => { const s = Math.min(b, c.end) - Math.max(a, c.start); if (s > most) [best, most] = [i, s]; });
      return best;
    };
    r.shoot.script.forEach((_, i) => {
      total.lines++;
      const answer = r.shoot.takes.findLastIndex((t) => t.line === i + 1 && t.whole);
      if (kept[i] >= 0 && owner(takes[kept[i]]) === answer) total.right++;
      if (kept[i] < 0) return;
      for (const t of [takes[kept[i]].start - 0.1, takes[kept[i]].end + 0.1]) {
        if (t <= 0.2 || t >= r.seconds - 0.2) continue;
        total.cuts++;
        if (!r.spans.some(([a, b]) => t >= a && t < b)) total.down++;
      }
    });
  }
  return total;
}

function check(clips, seconds) {
  clips.forEach((c, i) => {
    assert.ok(c.start >= 0 && c.end <= seconds + 1e-9 && c.end > c.start, `bad clip ${c.start}-${c.end}`);
    if (i) assert.ok(c.start >= clips[i - 1].end - 1e-9, `overlap at ${c.start}`);
  });
}

test("frozen recordings: rests as they are", (t) => {
  const s = score(() => ({}));
  t.diagnostic(`right take ${s.right}/${s.lines}, hands down at cuts ${s.down}/${s.cuts}`);
  assert.ok(s.right >= s.lines - 1);
  assert.ok(s.down / s.cuts >= 0.95);
});

test("frozen recordings: no clear rest anywhere", (t) => {
  for (const r of recordings) assert.equal(rests(noisy(r.motion, 7)).length, 0);
  const s = score((r) => ({ motion: noisy(r.motion, 7) }));
  t.diagnostic(`right take ${s.right}/${s.lines}, hands down at cuts ${s.down}/${s.cuts}`);
  assert.ok(s.right / s.lines >= 0.9);
});

test("frozen recordings: reader times off by up to half a second", (t) => {
  for (const [label, noise] of [["rests", false], ["no rests", true]]) {
    const all = { lines: 0, right: 0 };
    for (let seed = 1; seed <= 20; seed++) {
      const s = score((r) => ({ segments: jittered(r.segments, seed), motion: noise ? noisy(r.motion, seed) : r.motion }));
      all.lines += s.lines, all.right += s.right;
    }
    t.diagnostic(`jitter, ${label}: right take ${all.right}/${all.lines}`);
    assert.ok(all.right / all.lines >= 0.9);
  }
});

test("frozen recordings: number of lines guessed without a script", (t) => {
  for (const r of recordings) {
    const found = guessScript(findClips(r)).length, aside = r.shoot.takes.filter((x) => !x.line).length;
    t.diagnostic(`${r.name}: ${found} lines, script has ${r.shoot.script.length} and ${aside} side remarks`);
    assert.ok(Math.abs(found - r.shoot.script.length - aside) <= 2);
  }
});

const motion = (seconds, ...busy) => Array.from({ length: seconds * 30 }, (_, i) => (busy.some(([a, b]) => i >= a * 30 && i < b * 30) ? 2 : 0));

test("no segments: movement still becomes clips without text", () => {
  const clips = findClips({ motion: motion(10, [1, 3], [5, 5.2], [7, 9]), fps: 30, seconds: 10, segments: [] });
  assert.deepEqual(clips.map((c) => [Math.round(c.start), Math.round(c.end), c.text]), [[1, 3, ""], [7, 9, ""]]);
});

test("signing the reader missed does not vanish", () => {
  const clips = findClips({ motion: motion(12, [1, 3], [5, 7], [9, 11]), fps: 30, seconds: 12, segments: [{ start: 1, end: 3, text: "one" }, { start: 9, end: 11, text: "three" }] });
  assert.deepEqual(clips.map((c) => c.text), ["one", "", "three"]);
});

test("a cut at a rest is sure, a cut through movement is not", () => {
  const segments = [{ start: 1, end: 3, text: "one" }, { start: 5, end: 7, text: "two" }];
  assert.deepEqual(findClips({ motion: motion(9, [1, 3], [5, 7]), fps: 30, seconds: 9, segments }).map((c) => c.sure), [true, true]);
  assert.deepEqual(findClips({ motion: motion(9, [0, 9]), fps: 30, seconds: 9, segments }).map((c) => c.sure), [false, false]);
});

test("odd input: overlaps, touching, nested, reversed, outside, short motion, nothing", () => {
  const segments = [{ start: 4, end: 6, text: "c" }, { start: 0, end: 3, text: "a" }, { start: 2, end: 4, text: "b" }, { start: 4.5, end: 4.6, text: "in" }, { start: 8, end: 7, text: "back" }, { start: 50, end: 60, text: "out" }, { start: -5, end: 0.1, text: "early" }, { start: NaN, end: 2, text: "nan" }];
  for (const m of [motion(10, [0, 10]), motion(2, [0, 2]), [], [NaN, Infinity, 1]]) {
    const clips = findClips({ motion: m, fps: 30, seconds: 10, segments });
    check(clips, 10);
    for (const word of ["a", "b", "c", "in", "early"]) assert.ok(clips.some((c) => c.text.split(" ").includes(word)), word);
  }
  assert.deepEqual(findClips({ motion: [], fps: 30, seconds: 0, segments: [] }), []);
  assert.deepEqual(findClips({ motion: motion(5), fps: 30, seconds: 5 }), []);
});

test("thirty minutes take well under a second", () => {
  const busy = Array.from({ length: 300 }, (_, i) => [i * 6 + 1, i * 6 + 4]);
  const input = { motion: motion(1800, ...busy), fps: 30, seconds: 1800, segments: busy.map(([start, end], i) => ({ start, end, text: `line ${i}` })) };
  const from = performance.now(), clips = findClips(input);
  assert.equal(clips.length, 300);
  assert.ok(performance.now() - from < 1000);
});

test("footage that is still moving at its end is not cut past its end", () => {
  // 301 pictures at 60 a second, as a phone films when somebody reaches out to stop it.
  const seconds = 301 / 60, clips = findClips({ motion: Array(151).fill(5), fps: 30, seconds, segments: [{ start: 0.2, end: 5, text: "Hello." }] });
  assert.equal(clips.length, 1);
  assert.ok(clips[0].end <= seconds, `${clips[0].end} is past ${seconds}`);
});
