// The bench for improving the matcher: all recordings whose answers are already known, scored through the app's own code.
// node proof/lab/bench.mjs [--show]        (never put recordings here that are still meant to be a test)
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { rests } from "../../src/motion.js";
import { findClips } from "../../src/cuts.js";
import { createProject, problems } from "../../src/project.js";
import { meaning } from "../../test/table.mjs";

const at = (f) => new URL(f, import.meta.url), json = (f) => JSON.parse(readFileSync(at(f)));
export { meaning };

export function recordings() {
  const easy = ["dev", "test-1", "test-2", "test-3", "test-4", "test-5"].map((n) => ({ name: n, group: "first", ...json(`../${n}/shoot.json`), ...json(`../../sample/${n === "dev" ? "" : `${n}/`}sample.json`) }));
  const again = [1, 2, 3, 4, 5].map((n) => ({ ...easy[n], name: `again-${n}`, group: "again", segments: json(`../again/test-${n}.json`).segments }));
  const hard = ["a", "b", "c", "d"].filter((n) => existsSync(at(`../second/${n}/read.json`))).map((n) => ({ name: `second-${n}`, group: "second", ...json(`../second/${n}/shoot.json`), ...json(`../second/${n}/read.json`) }));
  return [...easy, ...again, ...hard];
}

export function score(r, make = (script, clips) => createProject({ name: r.name, script, sourceId: "a", seconds: r.seconds, clips, meaning }), segments = r.segments) {
  const ups = [];
  let from = 0;
  for (const [a, b] of [...rests(r.motion), [r.seconds, r.seconds]]) {
    if (a - from >= 0.4) ups.push([from, a]);
    from = b;
  }
  if (ups.length !== r.takes.length) throw new Error(`${r.name}: ${ups.length} stretches for ${r.takes.length} takes`);
  const owner = (t) => {
    const shared = ups.map(([a, b]) => Math.min(b, t.end) - Math.max(a, t.start)), most = Math.max(...shared);
    return most > 0 ? shared.indexOf(most) : -1;
  };
  const p = make(r.script, findClips({ motion: r.motion, fps: r.fps, seconds: r.seconds, segments })), marked = new Map(problems(p).map((x) => [x.lineId, x.kind]));
  return p.lines.map((line, i) => {
    const t = p.takes.find((x) => x.id === line.takeId), want = r.takes.findLastIndex((x) => x.line === i + 1 && x.whole), got = t ? owner(t) : -1;
    return { name: r.name, group: r.group, line: i + 1, text: r.script[i], want, got, right: got === want, marked: marked.get(line.id), read: t?.read, signed: r.takes[want].signed, gotTake: r.takes[got] };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const all = recordings().flatMap((r) => score(r));
  if (process.argv.includes("--show")) for (const x of all.filter((y) => !y.right)) console.log(`${x.name} line ${x.line} "${x.text}"\n   kept take ${x.got + 1} (line ${x.gotTake?.line}${x.gotTake && !x.gotTake.whole ? ", unfinished" : ""}): "${x.read ?? "nothing"}"\n   wanted take ${x.want + 1}: "${x.signed}"  ${x.marked ?? "NOT MARKED"}`);
  for (const g of ["first", "again", "second"]) {
    const mine = all.filter((x) => x.group === g), wrong = mine.filter((x) => !x.right), right = mine.filter((x) => x.right);
    if (mine.length) console.log(`${g.padEnd(7)} right ${right.length} of ${mine.length}, wrong and marked ${wrong.filter((x) => x.marked).length} of ${wrong.length}, right but marked ${right.filter((x) => x.marked).length}`);
  }
}
