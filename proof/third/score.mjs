// Scores the third test with the app's own code. node proof/third/score.mjs   (--show lists every take)
import { existsSync, readFileSync } from "node:fs";
import { rests } from "../../src/motion.js";
import { findClips } from "../../src/cuts.js";
import { createProject, problems } from "../../src/project.js";
import { words } from "../../src/takes.js";
import { meaning } from "../../test/table.mjs";

const json = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const sum = { lines: 0, right: 0, known: 0, noise: 0, words: 0, pauses: 0 };
for (const name of ["a", "b", "c", "d", "e"]) {
  if (!existsSync(new URL(`${name}/read.json`, import.meta.url))) { console.log(`${name}: not filmed`); continue; }
  const { script, takes } = json(`${name}/shoot.json`), { motion, fps, seconds, segments } = json(`${name}/read.json`);
  // Where takes really are: each time the hands went up. spans.json is there if that had to be put right by eye.
  let ups = [], from = 0;
  for (const [a, b] of [...rests(motion), [seconds, seconds]]) {
    if (a - from >= 0.4) ups.push([from, a]);
    from = b;
  }
  if (existsSync(new URL(`${name}/spans.json`, import.meta.url))) ups = json(`${name}/spans.json`);
  if (ups.length !== takes.length) console.log(`${name}: the hands went up ${ups.length} times for ${takes.length} takes. LOOK AT IT BY EYE`);
  const owner = (start, end) => {
    const shared = ups.map(([a, b]) => Math.min(b, end) - Math.max(a, start)), most = Math.max(...shared);
    return most > 0 ? shared.indexOf(most) : -1;
  };
  const clips = findClips({ motion, fps, seconds, segments }), p = createProject({ name, script, sourceId: "a", seconds, clips, meaning });
  const marked = new Map(problems(p).map((x) => [x.lineId, x.kind]));
  const answer = script.map((_, i) => takes.findLastIndex((t) => t.line === i + 1 && t.whole));
  if (process.argv.includes("--show")) for (const t of p.takes) console.log(`   ${t.start.toFixed(1)}-${t.end.toFixed(1)} take ${owner(t.start, t.end) + 1} (true line ${takes[owner(t.start, t.end)]?.line}) put at ${t.lineId ?? "-"}: ${t.read}`);

  // Two simple rivals on the same reading: count shared words, or look at pauses only.
  const share = (a, b) => { const x = new Set(words(a)), y = new Set(words(b)); return (2 * [...x].filter((w) => y.has(w)).length) / (x.size + y.size || 1); };
  const byWords = clips.map((c) => { const s = script.map((l) => share(l, c.text)), best = Math.max(...s); return { line: best >= 0.3 ? s.indexOf(best) : -1, score: best, at: owner(c.start, c.end) }; });
  const simple = script.map((_, i) => { const mine = byWords.filter((c) => c.line === i), top = Math.max(0, ...mine.map((c) => c.score)); return mine.filter((c) => c.score >= top * 0.8).at(-1)?.at ?? -1; });
  const long = ups.map(([a, b], i) => [b - a, i]).sort((a, b) => b[0] - a[0]).slice(0, script.length).map((x) => x[1]).sort((a, b) => a - b);

  let right = 0;
  p.lines.forEach((line, i) => {
    const t = p.takes.find((x) => x.id === line.takeId), got = t ? owner(t.start, t.end) : -1, says = marked.get(line.id);
    sum.words += simple[i] === answer[i];
    sum.pauses += long[i] === answer[i];
    if (got === answer[i]) { right++; if (says) { sum.noise++; console.log(`${name} line ${i + 1}: right, but marked "${says}"`); } return; }
    sum.known += Boolean(says);
    console.log(`${name} line ${i + 1} WRONG "${script[i]}"\n   kept take ${got + 1} ("${t?.read ?? "nothing"}"), wanted take ${answer[i] + 1} ("${takes[answer[i]].signed}"). ${says ? `Marked: ${says}` : "NOT MARKED"}`);
  });
  sum.lines += script.length;
  sum.right += right;
  console.log(`${name} (${json(`${name}/shoot.json`).avatar}): ${right} of ${script.length}`);
}
const wrong = sum.lines - sum.right;
console.log(`third test: right take ${sum.right} of ${sum.lines} (${Math.round((100 * sum.right) / sum.lines)}%), of ${wrong} wrong ${sum.known} marked or empty, ${sum.noise} right ones marked for nothing`);
console.log(`rivals: shared words ${sum.words}, pauses only ${sum.pauses}`);
