// Every test, scored now, with the code that the page uses. Needs nothing but Node: npm run proof
import { readFileSync } from "node:fs";
import { rests } from "../src/motion.js";
import { findClips } from "../src/cuts.js";
import { words } from "../src/words.js";
import { recordings, score } from "./lab/bench.mjs";

const json = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const third = ["a", "b", "c", "d", "e"].map((n) => ({ name: `third-${n}`, group: "third", ...json(`third/${n}/shoot.json`), ...json(`third/${n}/read.json`) }));
const known = recordings().filter((r) => r.name !== "My grandmother's bread"); // the one it was built with

// Two simple rivals on the same readings: count shared words, or look at pauses only.
function rivals(r) {
  const ups = [];
  let from = 0;
  for (const [a, b] of [...rests(r.motion), [r.seconds, r.seconds]]) {
    if (a - from >= 0.4) ups.push([from, a]);
    from = b;
  }
  const share = (a, b) => { const x = new Set(words(a)), y = new Set(words(b)); return (2 * [...x].filter((w) => y.has(w)).length) / (x.size + y.size || 1); };
  const at = (c) => { const shared = ups.map(([a, b]) => Math.min(b, c.end) - Math.max(a, c.start)); return shared.indexOf(Math.max(...shared)); };
  const best = findClips(r).map((c) => { const all = r.script.map((l) => share(l, c.text)), top = Math.max(...all); return { line: top >= 0.3 ? all.indexOf(top) : -1, top, k: at(c) }; });
  const long = ups.map(([a, b], i) => [b - a, i]).sort((a, b) => b[0] - a[0]).slice(0, r.script.length).map((x) => x[1]).sort((a, b) => a - b);
  return r.script.map((_, i) => {
    const want = r.takes.findLastIndex((t) => t.line === i + 1 && t.whole), mine = best.filter((b) => b.line === i), top = Math.max(0, ...mine.map((b) => b.top));
    return { words: mine.filter((b) => b.top >= top * 0.8).at(-1)?.k === want, pauses: long[i] === want };
  });
}

const tests = [
  ["first test", known.filter((r) => r.group === "first"), "easy. Passed with 52 when it was new (45 needed). Used to improve Handcut since"],
  ["  read a second time", known.filter((r) => r.group === "again"), "the same footage"],
  ["second test", known.filter((r) => r.group === "second"), "hard. FAILED with 23 when it was new (34 needed). Used to rewrite the matching since"],
  ["third test", third, "hard, and never used to improve anything (43 needed)"],
];
for (const [name, list, note] of tests) {
  const all = list.flatMap((r) => score(r)), simple = list.flatMap(rivals), n = (x, f) => x.filter(f).length;
  const right = n(all, (x) => x.right), wrong = all.length - right;
  console.log(`${name}: right take ${right} of ${all.length}. Shared words ${n(simple, (x) => x.words)}, pauses only ${n(simple, (x) => x.pauses)}. ${note}`);
  if (name === "third test") console.log(`  warnings, which failed their marks: ${n(all, (x) => !x.right && x.marked)} of ${wrong} wrong lines marked (5 needed), ${n(all, (x) => x.right && x.marked)} of ${right} right lines marked for nothing (10 at most)`);
}
