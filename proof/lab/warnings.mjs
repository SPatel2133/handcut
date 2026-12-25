// How good are the warnings? For readings as they are, and made worse on purpose. node proof/lab/warnings.mjs
import { rests } from "../../src/motion.js";
import { poor, random } from "../stress/lib.mjs";
import { recordings, score } from "./bench.mjs";

const rows = [];
for (const p of [0, 0.05, 0.1, 0.2]) {
  const kinds = {}, sum = { lines: 0, right: 0, noise: 0, empty: 0, shown: 0, caught: 0 };
  for (const r of recordings()) {
    const ups = [];
    let from = 0;
    for (const [a, b] of [...rests(r.motion), [r.seconds, r.seconds]]) {
      if (a - from >= 0.4) ups.push([from, a]);
      from = b;
    }
    for (const seed of p ? [1, 2, 3, 4, 5, 6] : [0]) {
      for (const x of score(r, undefined, p ? poor(r.segments, p, random(seed * 977), { ...r, spans: ups }) : r.segments)) {
        sum.lines++;
        if (x.right) { sum.right++; sum.noise += Boolean(x.marked); } else if (x.got < 0) sum.empty++; else { sum.shown++; sum.caught += Boolean(x.marked); }
        if (x.marked && x.got >= 0) { kinds[x.marked] ??= [0, 0]; kinds[x.marked][x.right ? 1 : 0]++; }
      }
    }
  }
  const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : "-");
  rows.push({ damage: p, right: pct(sum.right, sum.lines), "wrong clip shown": sum.shown, "of those marked": pct(sum.caught, sum.shown), "left empty": sum.empty, "right but marked": pct(sum.noise, sum.right), ...Object.fromEntries(Object.entries(kinds).map(([k, [w, n]]) => [k, `${w} hit ${n} false`])) });
}
console.table(rows);
