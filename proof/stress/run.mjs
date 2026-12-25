// node proof/stress/run.mjs   prints every table in STRESS.md. No API, no video, about half a minute.
// SRC=folder node proof/stress/run.mjs   does the same with another copy of src/.
import { readFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { NAMES, recordings, spoil, poor, random, plain, wer, noisy, app, pauses, overlap, owner } from "./lib.mjs";

const SEEDS = 20, FIRST = +(process.env.FIRST ?? 1);
const KINDS = Object.keys(spoil);
// The work is shared between processes, one per part; the parent prints the parts in order.
const PARTS = ["recorded", "clear", "noisy", ...KINDS.map((_, i) => `fault${i}`), "cheat", "hard", "heldout"];
const part = process.argv[2];
if (!part) {
  const run = (name) => new Promise((done, fail) => execFile(process.execPath, [fileURLToPath(import.meta.url), name], { maxBuffer: 2 ** 26 }, (e, out) => (e ? fail(e) : done(out))));
  const out = await Promise.all(PARTS.map(run));
  const faults = out.slice(3, 3 + KINDS.length).join("");
  const RATE = ["0.1", "0.2", "0.3", "0.5", "0.7"];
  process.stdout.write(out.slice(0, 3).join("") + `\n## One fault at a time (app right; the same with no clear pause)\n\n| fault | ${RATE.map((p) => `p=${p}`).join(" | ")} |\n|---|---|---|---|---|---|\n` + faults + out.slice(3 + KINDS.length).join(""));
  process.exit(0);
}
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : "-");
const table = (title, head, rows) => console.log(`\n## ${title}\n\n| ${head.join(" | ")} |\n|${head.map(() => "---").join("|")}|\n${rows.map((r) => `| ${r.join(" | ")} |`).join("\n")}`);

const tally = () => ({ shown: 0, shownCaught: 0, checkWrong: 0, checkRight: 0, lines: 0, right: 0, clean: 0, pauses: 0, overlap: 0, wrong: 0, caught: 0, flaggedRight: 0, errors: 0, words: 0 });
function add(t, r, input) {
  const rows = app(r, input);
  for (const x of rows) {
    t.lines++, (t.right += x.right), (t.clean += x.clean);
    if (!x.right) t.wrong++, (t.caught += !!x.flag), (t.shown += !!x.take), (t.shownCaught += !!(x.take && x.flag)), (t.checkWrong += x.check);
    else (t.flaggedRight += !!x.flag), (t.checkRight += x.check);
  }
  t.pauses += pauses(r, input).filter(Boolean).length;
  t.overlap += overlap(r, input).filter(Boolean).length;
  const [e, w] = wer(input.segments ?? r.segments, r.takes);
  t.errors += e, (t.words += w);
}
// seeds 1..20 on each of the six recordings
function level(f, set = recordings) {
  const t = tally();
  for (let seed = FIRST; seed < FIRST + SEEDS; seed++) set.forEach((r) => add(t, r, f(r, random(seed * 100 + NAMES.indexOf(r.name)), seed)));
  return t;
}

// 0. As recorded
if (part === "recorded") {
const base = tally();
let single = 0, retaken = 0, retakenRight = 0;
for (const r of recordings) {
  add(base, r, {});
  app(r).forEach((x) => {
    const tries = r.takes.filter((t) => t.line === x.line).length;
    if (tries < 2) single++;
    else retaken++, (retakenRight += x.right);
  });
}
table("As recorded (6 recordings)", ["lines", "right", "right and clean", "pauses only", "plain overlap", "reader's word errors", "lines with only one take", "right among retaken lines"],
  [[base.lines, base.right, base.clean, base.pauses, base.overlap, pct(base.errors, base.words), single, `${retakenRight} of ${retaken}`]]);
}

// 1. A poor reader, everything at once
const head = ["strength", "word errors", "app", "right and clean", "plain overlap", "pauses only"];
const row = (p, t) => [p, pct(t.errors, t.words), pct(t.right, t.lines), pct(t.clean, t.lines), pct(t.overlap, t.lines), pct(t.pauses, t.lines)];
const sureHead = ["strength", "wrong lines", "left empty (seen)", "wrong clip shown", "of those, flagged", "right lines flagged", "'later take' flag alone: wrong clips / right"];
const sureRow = (p, t) => [p, t.wrong, t.wrong - t.shown, t.shown, `${t.shownCaught} (${pct(t.shownCaught, t.shown)})`, pct(t.flaggedRight, t.right), `${pct(t.checkWrong, t.shown)} / ${pct(t.checkRight, t.right)}`];
const LEVELS = [0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8];
if (part === "clear" || part === "noisy") {
  const dim = part === "noisy";
  const all = LEVELS.map((p) => level((r, next, seed) => ({ segments: poor(r.segments, p, next, r), ...(dim && { motion: noisy(r.motion, seed) }) })));
  const where = dim ? "no clear pause anywhere (motion buried in noise)" : "clear pauses";
  table(`Poor reader, ${where}`, head, all.map((t, i) => row(LEVELS[i], t)));
  table(`Does the app know? ${where}`, sureHead, all.map((t, i) => sureRow(LEVELS[i], t)));
}

// 2. One fault at a time
if (part.startsWith("fault")) {
  const kind = KINDS[+part.slice(5)];
  console.log(`| ${[kind, ...[0.1, 0.2, 0.3, 0.5, 0.7].map((p) => {
    const t = level((r, next) => ({ segments: spoil[kind](r.segments, p, next, r) }));
    return pct(t.right, t.lines);
  })].join(" | ")} |`);
}

// 3. Cheating
if (part === "cheat") {
const shuffled = (list, next) => list.map((x) => [next(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
const cheat = (name, f) => {
  const t = level(f);
  return [name, pct(t.right, t.lines), pct(t.overlap, t.lines)];
};
table("Trying to cheat", ["what the tool is given", "app right", "plain overlap right"], [
  cheat("the real reading", () => ({})),
  cheat("readings shuffled between segments", (r, next) => ({ segments: shuffled(r.segments.map((s) => s.text), next).map((text, i) => ({ ...r.segments[i], text })) })),
  cheat("every reading empty", (r) => ({ segments: r.segments.map((s) => ({ ...s, text: "" })) })),
  cheat("no reading at all (no segments)", () => ({ segments: [] })),
  cheat("another recording's script", (r) => {
    const other = recordings[(NAMES.indexOf(r.name) + 1) % NAMES.length].script;
    return { script: r.script.map((_, i) => other[i % other.length]) };
  }),
]);
// The script in another order than it was signed: does being near the last line carry the matching?
{
  let right = 0, lines = 0;
  for (let seed = 1; seed <= SEEDS; seed++) for (const r of recordings) {
    const order = shuffled(r.script.map((_, i) => i), random(seed));
    const moved = { ...r, script: order.map((i) => r.script[i]), takes: r.takes.map((t) => ({ ...t, line: t.line ? order.indexOf(t.line - 1) + 1 : 0 })) };
    for (const x of app(moved)) lines++, (right += x.right);
  }
  console.log(`\nScript lines in random order (same footage): ${pct(right, lines)} right.`);
}
// Order alone: line i of n is the clip that far through the footage.
{
  let right = 0, lines = 0;
  for (const r of recordings) r.script.forEach((_, i) => {
    const at = Math.floor(((i + 1) * r.takes.length) / r.script.length) - 1;
    lines++, (right += at === r.takes.findLastIndex((t) => t.line === i + 1 && t.whole));
  });
  console.log(`Order alone, knowing the true take boundaries: ${right} of ${lines} (${pct(right, lines)}).`);
}

}

// 4. Harder scripts
const casesIn = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url))).cases;
// 40 lines: each read once with a slip, every fifth with a false start first.
function forty(script) {
  return script.flatMap((text, i) => {
    const w = text.split(" ");
    const misread = w.filter((_, k) => k !== (i * 3) % w.length).join(" ");
    const take = [i + 1, 1, i % 3 ? misread : text];
    return i % 5 === 4 ? [[i + 1, 0, w.slice(0, 3).join(" ")], take] : [take];
  });
}
function build(c, seed) {
  const next = random(seed), takes = typeof c.takes === "string" ? forty(c.script) : c.takes;
  const spans = [], segments = [], moving = [];
  let t = 1;
  takes.forEach(([, , read, how]) => {
    if (!how) t += spans.length ? 1.2 : 0;
    const start = t, end = start + Math.max(0.9, 0.45 * plain(read).length);
    spans.push([start, end]), moving.push([start, end]);
    if (how === "same") segments.at(-1).text += ` ${read}`, (segments.at(-1).end = end);
    else segments.push({ start: start + 0.3 * (next() - 0.5), end: end + 0.3 * (next() - 0.5), text: read });
    t = end;
  });
  const seconds = t + 1;
  const motion = Array.from({ length: Math.round(seconds * 30) }, (_, i) => (moving.some(([a, b]) => i / 30 >= a && i / 30 < b) ? 1.5 + 2 * next() : 0.1 * next()));
  return { name: c.name, script: c.script, takes: takes.map(([line, whole, signed]) => ({ line, whole: !!whole, signed })), seconds, motion, spans, segments };
}
if (part === "hard") {
const cases = casesIn("cases.json");
const results = cases.map((c) => ({ c, r: build(c, 1) })).map(({ c, r }) => ({ c, r, rows: app(r) }));
table("Harder scripts", ["case", "right", "plain overlap", "wrong lines", "of those, flagged", "right but flagged"], results.map(({ r, rows }) => {
  const wrong = rows.filter((x) => !x.right);
  return [r.name, `${rows.length - wrong.length} of ${rows.length}`, `${overlap(r).filter(Boolean).length} of ${rows.length}`, wrong.map((x) => x.line).join(", ") || "none", `${wrong.filter((x) => x.flag).length} of ${wrong.length}`, rows.filter((x) => x.right && x.flag).length];
}));
console.log("\nWrong picks in the harder scripts:");
for (const { r, rows } of results) for (const x of rows) if (!x.right) console.log(`- ${r.name}, line ${x.line} "${r.script[x.line - 1]}": ${x.take ? `kept "${x.take.read}"${x.got < 0 ? "" : ` (take ${x.got + 1}, wanted ${x.answer + 1})`}` : "no take"}; ${x.flag ? `flagged ${x.flag}` : "NOT flagged"}`);

// The same cases with a reader that also makes mistakes of its own, and pooled totals.
const t = tally();
for (let seed = 1; seed <= SEEDS; seed++) for (const c of cases) {
  const r = build(c, seed);
  add(t, { ...r, name: NAMES[0] }, { segments: poor(r.segments, 0.1, random(seed), r) });
}
table("Harder scripts, plus a poor reader at strength 0.1", head, [row(0.1, t)]);
table("Does the app know? Harder scripts, plus a poor reader at strength 0.1", sureHead, [sureRow(0.1, t)]);
}

// 5. Held out: recordings and seeds the flag was not tuned on, and cases written before it was run.
if (part === "heldout") {
  const set = recordings.filter((r) => ["test-3", "test-4", "test-5"].includes(r.name));
  const rows = [0.1, 0.2, 0.3].map((p) => {
    const t = tally();
    for (let seed = 101; seed <= 120; seed++) for (const r of set) add(t, r, { segments: poor(r.segments, p, random(seed * 977 + NAMES.indexOf(r.name)), r) });
    return sureRow(p, t);
  });
  table("Held out: test-3 to test-5, seeds 101 to 120", sureHead, rows);
  const made = casesIn("cases-heldout.json").map((c) => build(c, 1));
  table("Held out: new cases", ["case", "right", "wrong lines", "of those, flagged", "right but flagged"], made.map((r) => {
    const lines = app(r), wrong = lines.filter((x) => !x.right);
    return [r.name, `${lines.length - wrong.length} of ${lines.length}`, wrong.map((x) => x.line).join(", ") || "none", `${wrong.filter((x) => x.flag).length} of ${wrong.length}`, lines.filter((x) => x.right && x.flag).length];
  }));
}
