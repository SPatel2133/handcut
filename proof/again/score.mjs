// Scores the second reading of the five recordings with the app's own code. node proof/again/score.mjs
import { readFileSync } from "node:fs";
import { rests } from "../../src/motion.js";
import { findClips } from "../../src/cuts.js";
import { createProject, problems } from "../../src/project.js";
import { meaning } from "../../test/table.mjs";

const json = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const total = { lines: 0, first: 0, second: 0, wrong: 0, flagged: 0, calm: 0 };
for (const n of [1, 2, 3, 4, 5]) {
  const { script, takes } = json(`../test-${n}/shoot.json`), { motion, fps, seconds, segments } = json(`../../sample/test-${n}/sample.json`);
  // The takes' real places: each time the hands went up. There are as many as there were takes, 86 of 86.
  const ups = [];
  let from = 0;
  for (const [a, b] of [...rests(motion), [seconds, seconds]]) {
    if (a - from >= 0.4) ups.push([from, a]);
    from = b;
  }
  if (ups.length !== takes.length) throw new Error(`test-${n}: hands went up ${ups.length} times for ${takes.length} takes`);
  const pick = (reading) => {
    const p = createProject({ name: "x", script, sourceId: "a", seconds, clips: findClips({ motion, fps, seconds, segments: reading }), meaning });
    const marked = new Set(problems(p).map((x) => x.lineId));
    return p.lines.map((line) => {
      const t = p.takes.find((x) => x.id === line.takeId);
      const shared = ups.map(([a, b]) => (t ? Math.min(b, t.end) - Math.max(a, t.start) : 0));
      return { take: t ? shared.indexOf(Math.max(...shared)) : -1, marked: marked.has(line.id), read: t?.read };
    });
  };
  const one = pick(segments), two = pick(json(`test-${n}.json`).segments);
  script.forEach((text, i) => {
    const want = takes.findLastIndex((t) => t.line === i + 1 && t.whole);
    total.lines++;
    total.first += one[i].take === want;
    if (two[i].take === want) { total.second++; total.calm += two[i].marked; }
    else {
      total.wrong++;
      total.flagged += two[i].marked;
      console.log(`test-${n} line ${i + 1} "${text}"\n   kept take ${two[i].take + 1} ("${two[i].read ?? "nothing"}"), wanted take ${want + 1}. ${two[i].marked ? "Marked" : "NOT marked"}`);
    }
  });
}
console.log(`first reading ${total.first} of ${total.lines}, second reading ${total.second} of ${total.lines}`);
console.log(`second reading: ${total.flagged} of ${total.wrong} wrong picks marked, ${total.calm} right ones marked for nothing`);
