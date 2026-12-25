// Random readings, movement and scripts through cutting and editing. `node tools/fuzz.mjs SEED [LAST]`
import { isDeepStrictEqual } from "node:util";
import { findClips } from "../src/cuts.js";
import * as P from "../src/project.js";
import { toSRT, toVTT } from "../src/export.js";

function run(seed) {
  let state = (seed * 2654435761) >>> 0 || 1;
  const rand = () => {
    state ^= state << 13; state >>>= 0; state ^= state >>> 17; state ^= state << 5; state >>>= 0;
    return state / 4294967296;
  };
  const int = (n) => Math.floor(rand() * n);
  const pick = (list) => list[int(list.length)];
  const WORDS = ["bread", "flour", "water", "the", "a", "I", "you", "bake", "oven", "Chicago", "dog", "two", "2", "😀", "שלום", "<img src=x onerror=1>", "-->", "&", "’", "constructor", "__proto__", "toString", "x".repeat(200)];
  const sentence = () => Array.from({ length: int(9) }, () => pick(WORDS)).join(" ");
  let step = "start";
  const must = (ok, why) => { if (!ok) throw new Error(`${why} (after ${step})`); };
  const bad = () => pick([NaN, -1, 1e9, Infinity, "3", null, undefined]);

  const movement = (frames) => {
    const out = [];
    const kind = int(5); // still, noise, rests and signing, spikes, broken values
    let moving = false;
    for (let i = 0; i < frames; i++) {
      if (rand() < 0.03) moving = !moving;
      out.push(kind === 0 ? 0 : kind === 1 ? rand() * 8 : kind === 3 ? (rand() < 0.02 ? 50 : 0) : kind === 4 && rand() < 0.1 ? bad() : moving ? 1 + rand() * 6 : rand() * 0.1);
    }
    return out;
  };
  const reading = (seconds, script) => Array.from({ length: pick([0, 1, int(12), int(60), rand() < 0.05 ? 500 : 3]) }, () => {
    const start = rand() < 0.1 ? bad() : rand() * seconds * 1.1 - 1;
    const end = rand() < 0.1 ? bad() : Number(start) + rand() * 6 - (rand() < 0.1 ? 3 : 0);
    return { start, end, text: rand() < 0.05 ? undefined : rand() < 0.6 && script.length ? pick(script) : sentence() };
  });

  const footage = (sourceId, script) => {
    const seconds = pick([0.04, 1 / 30, 1, 5, 20 + rand() * 40, 120]);
    const fps = pick([30, 30, 30, 29.97, 60]);
    const motion = movement(Math.max(1, Math.round(seconds * fps)));
    const segments = reading(seconds, script);
    step = `findClips(${sourceId})`;
    const clips = findClips({ motion, fps, seconds, segments });
    let last = 0;
    for (const c of clips) {
      must(Number.isFinite(c.start) && Number.isFinite(c.end), `clip time is not a number: ${c.start}-${c.end}`);
      must(c.start >= 0 && c.end <= seconds + 1e-9 && c.end > c.start, `clip ${c.start}-${c.end} is not inside 0-${seconds}`);
      must(c.start >= last - 1e-9, `clips overlap or are out of order at ${c.start} < ${last}`);
      must(typeof c.text === "string" && typeof c.sure === "boolean", "clip text or sure has the wrong type");
      last = c.end;
    }
    return { seconds, clips };
  };

  const script = rand() < 0.3 ? null : Array.from({ length: pick([1, int(10), int(30), rand() < 0.1 ? 200 : 4]) }, () => (rand() < 0.1 ? "" : rand() < 0.1 ? "bake the bread" : sentence()));
  const first = footage("a", script ?? []);
  step = "createProject";
  const history = P.createHistory(P.createProject({ name: sentence(), script, sourceId: "a", ...first }));

  const check = (p) => {
    const ids = [...p.lines, ...p.takes].map((x) => x.id);
    must(new Set(ids).size === ids.length, "two things share an id");
    const sources = new Map(p.sources.map((s) => [s.id, s]));
    for (const t of p.takes) {
      must(sources.has(t.sourceId), `take ${t.id} has no footage`);
      must(t.start >= 0 && t.end > t.start && t.end <= sources.get(t.sourceId).seconds + 0.05, `take ${t.id} ${t.start}-${t.end} is outside its footage`);
      must(t.lineId === null || p.lines.some((l) => l.id === t.lineId), `take ${t.id} belongs to a missing line`);
    }
    for (const l of p.lines) must(l.takeId === null || p.takes.find((t) => t.id === l.takeId)?.lineId === l.id, `line ${l.id} shows a take that is not its own`);
    const out = P.leftOut(p).map((x) => x.take.id), used = p.lines.map((l) => l.takeId).filter(Boolean);
    must(new Set(used).size === used.length, "a take is in two lines");
    must(isDeepStrictEqual([...out, ...used].sort(), p.takes.map((t) => t.id).sort()), "a take is not reachable from lines or leftOut, or is in both");
    const want = p.lines.filter((l) => l.takeId).map((l) => {
      const t = p.takes.find((x) => x.id === l.takeId);
      return { sourceId: t.sourceId, start: t.start, end: t.end, caption: l.accepted ? l.text : "" };
    });
    must(isDeepStrictEqual(P.toClips(p), want), "toClips does not match the lines");
    const n = P.lengths(p);
    must(Number.isFinite(n.filmed) && Number.isFinite(n.cut) && n.cut >= 0, "lengths are not numbers");
    P.problems(p); toSRT(P.toClips(p)); toVTT(P.toClips(p));
    const again = P.load(P.save(p));
    must(isDeepStrictEqual(again, p), "load(save(p)) is not p");
  };
  check(history.now());

  for (let i = 0, n = int(60); i < n; i++) {
    const p = history.now();
    const line = () => (p.lines.length && rand() < 0.95 ? pick(p.lines).id : "nope");
    const take = () => (p.takes.length && rand() < 0.95 ? pick(p.takes).id : "nope");
    const index = () => (rand() < 0.9 ? int(p.lines.length + 3) - 1 : bad());
    const near = () => {
      const t = p.takes.length ? pick(p.takes) : { start: 0, end: 1 };
      return rand() < 0.1 ? bad() : t.start + (rand() * 1.4 - 0.2) * (t.end - t.start);
    };
    const [name, action] = pick([
      ["setText", () => [line(), rand() < 0.1 ? bad() : sentence()]],
      ["chooseTake", () => [line(), take()]],
      ["moveLine", () => [line(), index()]],
      ["removeLine", () => [line()]],
      ["addLine", () => [index(), sentence()]],
      ["putBack", () => [take(), index()]],
      ["trim", () => [take(), near(), near()]],
      ["splitTake", () => [take(), near()]],
      ["addTakes", () => {
        const id = pick(["b", "c", `d${i}`]);
        const more = footage(id, p.lines.map((l) => l.text));
        return [line(), id, more.seconds, more.clips];
      }],
    ]);
    const args = action();
    step = `${name}(${JSON.stringify(args)?.slice(0, 200)})`;
    const before = P.save(p);
    try {
      history.do((now) => P[name](now, ...args));
    } catch (e) {
      must(e.constructor === Error && history.now() === p, `refused badly: ${e.stack}`);
      continue;
    }
    must(P.save(p) === before, "the old project was changed");
    const next = history.now();
    check(next);
    if (next !== p) {
      must(history.undo() === p, "undo did not return the same project");
      must(history.redo() === next, "redo did not return the same project");
    }
    if (rand() < 0.1) { history.undo(); step = "undo"; check(history.now()); }
  }
}

const from = Number(process.argv[2] ?? 1), to = Number(process.argv[3] ?? from);
let failed = 0;
for (let seed = from; seed <= to; seed++) {
  try {
    run(seed);
  } catch (e) {
    console.error(`seed ${seed}: ${e.message.slice(0, 600)}`);
    failed++;
  }
}
console.log(`${to - from + 1} seeds, ${failed} failed`);
process.exit(failed ? 1 : 0);
