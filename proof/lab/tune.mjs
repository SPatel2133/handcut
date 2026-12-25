// Looks for good RULES (src/takes.js) on the recordings with known answers, and says honestly how well that should carry
// over: each recording is scored with rules that were chosen without it. node proof/lab/tune.mjs [TRIES]
import { rests } from "../../src/motion.js";
import { findClips } from "../../src/cuts.js";
import { RULES, arrange } from "../../src/takes.js";
import { comparer } from "../../src/words.js";
import { poor, random } from "../stress/lib.mjs";
import { meaning, recordings } from "./bench.mjs";

const TRIES = Number(process.argv[2] ?? 400), next = random(7);
const cases = [];
for (const r of recordings()) {
  const ups = [];
  let from = 0;
  for (const [a, b] of [...rests(r.motion), [r.seconds, r.seconds]]) {
    if (a - from >= 0.4) ups.push([from, a]);
    from = b;
  }
  const base = comparer(r.script, meaning.near), memo = new Map();
  const compare = (line, text) => { const k = `${line}\n${text}`; if (!memo.has(k)) memo.set(k, base(line, text)); return memo.get(k); };
  const want = r.script.map((_, i) => r.takes.findLastIndex((x) => x.line === i + 1 && x.whole));
  // As read, and read worse, twice. A worse reading counts for less.
  const versions = [[r.segments, 1], ...[0.1, 0.2].flatMap((p, k) => [1, 2].map((seed) => [poor(r.segments, p, random(seed * 100 + k), { ...r, spans: ups }), 0.25]))];
  for (const [segments, weight] of versions) {
    // Two readings of the same footage are not two recordings.
    const clips = findClips({ motion: r.motion, fps: r.fps, seconds: r.seconds, segments });
    // Avatars always sign at the same speed. People don't, and a second try is often quicker. So the same takes are also
    // shown with their lengths changed by up to 22%, or the rules would learn to trust length too much.
    if (weight === 1) for (const seed of [1, 2, 3]) {
      const pace = random(seed * 31);
      cases.push({ topic: r.script[0], group: r.group, weight: 0.4 * (r.group === "second" ? 1.5 : r.group === "again" ? 0.5 : 1), ups, want, script: r.script, compare, paced: true, clips: clips.map((c) => ({ ...c, end: c.start + (c.end - c.start) * (0.78 + 0.22 * pace()) })) });
    }
    cases.push({ topic: r.script[0], group: r.group, weight: weight * (r.group === "second" ? 1.5 : r.group === "again" ? 0.5 : 1), ups, want, script: r.script, compare, clean: weight === 1, clips });
  }
}
const topics = [...new Set(cases.map((c) => c.topic))];
function right(c, rules) {
  const { takes, kept } = arrange(c.script, c.clips, { rules, compare: c.compare });
  return kept.filter((k, i) => {
    if (k < 0) return false;
    const shared = c.ups.map(([a, b]) => Math.min(b, takes[k].end) - Math.max(a, takes[k].start));
    return shared.indexOf(Math.max(...shared)) === c.want[i];
  }).length;
}

const between = (a, b) => a + next() * (b - a);
const tries = [RULES, ...Array.from({ length: TRIES }, () => {
  const sense = between(0.2, 0.8), fit = between(0, 1 - sense);
  return { sense, fit, cover: 1 - sense - fit, least: between(0.15, 0.45), skip: between(0, 0.25), back: between(0, 0.3), time: between(0, 1), whole: between(0.7, 0.97) };
})];
const table = tries.map((rules) => cases.map((c) => right(c, rules)));
const score = (row, keep) => cases.reduce((sum, c, i) => sum + (keep(c) ? c.weight * row[i] : 0), 0);

const all = tries.map((rules, i) => ({ rules, i, score: score(table[i], () => true) })).sort((a, b) => b.score - a.score);
const lines = (keep) => cases.reduce((sum, c) => sum + (keep(c) ? c.want.length : 0), 0);
const count = (i, keep) => cases.reduce((sum, c, k) => sum + (keep(c) ? table[i][k] : 0), 0);
const show = (i) => ["first", "again", "second"].map((g) => `${g} ${count(i, (c) => c.clean && c.group === g)}/${lines((c) => c.clean && c.group === g)}`).join(", ") + `, read worse ${count(i, (c) => !c.clean && !c.paced)}/${lines((c) => !c.clean && !c.paced)}, other speeds ${count(i, (c) => c.paced)}/${lines((c) => c.paced)}`;
console.log("now   ", show(0));
for (const x of all.slice(0, 5)) console.log("best  ", show(x.i), JSON.stringify(Object.fromEntries(Object.entries(x.rules).map(([k, v]) => [k, +v.toFixed(2)]))));
// The middle of the 20 best is steadier than the single best.
const top = all.slice(0, 20).map((x) => x.rules), middle = Object.fromEntries(Object.keys(RULES).map((k) => [k, +top.map((t) => t[k]).sort((a, b) => a - b)[10].toFixed(2)]));
console.log("middle of the 20 best", JSON.stringify(middle));

const held = { first: 0, again: 0, second: 0 };
for (const topic of topics) {
  const best = tries.map((_, i) => [score(table[i], (c) => c.topic !== topic), i]).sort((a, b) => b[0] - a[0])[0][1];
  for (const g of Object.keys(held)) held[g] += count(best, (c) => c.clean && c.group === g && c.topic === topic);
}
console.log("each recording with rules chosen without it:", Object.entries(held).map(([g, n]) => `${g} ${n}/${lines((c) => c.clean && c.group === g)}`).join(", "));
