// Scores the takes that an AI session picked by eye, from still pictures (picks.json). node proof/by-eye/score.mjs
// A pick is right if it overlaps the last complete take more than any other take. The takes' real times come from the
// reading, which was right about where takes are in all 86 cases (proof/PROOF.md).
import { readFileSync } from "node:fs";
import { rests } from "../../src/motion.js";

const at = (f) => new URL(f, import.meta.url), json = (f) => JSON.parse(readFileSync(at(f)));
let all = 0, good = 0, time = 0, film = 0;
for (const r of json("picks.json")) {
  const { takes, script } = json(`../${r.recording}/shoot.json`), { motion, seconds } = json(`../../sample/${r.recording}/sample.json`);
  const spans = [];
  let from = 0;
  for (const [a, b] of [...rests(motion), [seconds, seconds]]) {
    if (a - from >= 0.4) spans.push([from, a]);
    from = b;
  }
  if (spans.length !== takes.length) throw new Error(`${r.recording}: ${spans.length} stretches for ${takes.length} takes`);
  const right = script.filter((_, i) => {
    const want = takes.findLastIndex((t) => t.line === i + 1 && t.whole), pick = r.lines.find((l) => l.line === i + 1);
    const shared = spans.map(([a, b]) => Math.min(b, pick?.end ?? -1) - Math.max(a, pick?.start ?? 0));
    return pick && Math.max(...shared) > 0 && shared.indexOf(Math.max(...shared)) === want;
  }).length;
  console.log(`${r.recording}: ${right} of ${script.length} right, ${r.seconds_spent} s for ${Math.round(seconds)} s of footage`);
  all += script.length; good += right; time += r.seconds_spent; film += seconds;
}
console.log(`ALL ${good} of ${all}, ${Math.round(time)} s for ${Math.round(film)} s of footage`);
