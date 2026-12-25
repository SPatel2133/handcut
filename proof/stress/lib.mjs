// Recordings, ways of spoiling a reading, and scoring. SRC=folder scores another copy of src/.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const here = new URL("./", import.meta.url);
const src = process.env.SRC ? pathToFileURL(resolve(process.env.SRC) + "/") : new URL("../../src/", here);
export const { findClips } = await import(new URL("cuts.js", src));
export const { createProject, problems } = await import(new URL("project.js", src));
const { rests } = await import(new URL("motion.js", src));
const { meaning } = await import("../../test/table.mjs");
const { stretches } = await import(new URL("takes.js", src));

const json = (path) => JSON.parse(readFileSync(new URL(path, here)));
const cache = json("recordings.json");
export const NAMES = Object.keys(cache);
export const recordings = NAMES.map((name) => {
  const shoot = json(`../${name}/shoot.json`);
  return { name, ...cache[name], script: shoot.script, takes: shoot.takes, segments: json(`../${name}/read.json`).segments.map(({ start, end, text }) => ({ start, end, text })) };
});

export const random = (seed) => {
  let s = (seed * 2654435761) % 2147483647 || 1;
  const next = () => (s = (s * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 5; i++) next();
  return next;
};
const pick = (list, next) => list[Math.floor(next() * list.length)];
export const plain = (text) => text.toLowerCase().replace(/[’']/g, "").match(/[a-z0-9]+/g) ?? [];

const LITTLE = new Set("a an the of to in on at it is are was were be am and or but so for with that this as by do does did will can i you he she we they me him her us them my your his our".split(" "));
const OUTSIDE = "concert school doctor river yellow garden money yesterday music phone office brother winter airport kitchen football holiday library picture teacher hospital bicycle weather".split(" ");
const POOL = [...new Set([...recordings.flatMap((r) => r.script.flatMap(plain)).filter((w) => !LITTLE.has(w) && w.length > 2), ...OUTSIDE])];
const NAMEPOOL = "Kevin Sarah Boston Denver Monday Friday June Oliver Priya Toronto Marcus Elena".split(" ");
const NONSENSE = ["My brother works at the hospital.", "He was deaf before the concert.", "Yesterday the weather was very cold.", "I have a new phone for school.", "Can you help me with the garden?", "We all like to play football.", "The teacher said it is finished.", "She wants to go home now."];
const NUMBER = /^(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twentieth|twelfth|forty|fifty|eighty|hundred)$/i;

const perWord = (segments, f) => segments.map((s) => ({ ...s, text: s.text.split(/\s+/).map(f).filter(Boolean).join(" ") }));
const lastWhole = (takes, line) => takes.findLastIndex((t) => t.line === line && t.whole);

// Which asked-for take does a stretch of footage show? The one it overlaps most.
export function owner(spans, clip) {
  let best = -1, most = 0;
  spans.forEach(([a, b], i) => { const s = Math.min(b, clip.end) - Math.max(a, clip.start); if (s > most) [best, most] = [i, s]; });
  return best;
}

export const spoil = {
  "drop words": (segs, p, next) => perWord(segs, (w) => (next() < p ? "" : w)),
  "wrong words": (segs, p, next) => perWord(segs, (w) => (!LITTLE.has(plain(w)[0] ?? "a") && next() < p ? pick(POOL, next) : w)),
  "names and numbers": (segs, p, next) => segs.map((s) => ({ ...s, text: s.text.split(/\s+/).map((w, i, all) => {
    const bare = w.replace(/[^A-Za-z0-9]/g, ""), name = i > 0 && /^[A-Z][a-z]/.test(bare) && !/[.!?]$/.test(all[i - 1]);
    if (!(name || NUMBER.test(bare) || /\d/.test(bare)) || next() >= p) return w;
    return /\d/.test(bare) || NUMBER.test(bare) ? String(Math.floor(next() * 90) + 2) : pick(NAMEPOOL, next);
  }).join(" ") })),
  "half a sentence lost": (segs, p, next) => segs.map((s) => {
    if (next() >= p) return s;
    const w = s.text.split(/\s+/), half = Math.ceil(w.length / 2);
    return { ...s, text: (next() < 0.5 ? w.slice(0, half) : w.slice(-half)).join(" ") };
  }),
  "whole segment lost": (segs, p, next) => segs.filter(() => next() >= p),
  "segment read as nonsense": (segs, p, next) => segs.map((s) => (next() < p ? { ...s, text: pick(NONSENSE, next) } : s)),
  // Only a failed try and what follows it: the reader hears one long segment.
  "false start merged with retake": (segs, p, next, r) => {
    const out = [];
    for (const s of segs) {
      const last = out.at(-1), a = last ? owner(r.spans, last) : -1, b = owner(r.spans, s);
      if (last && a >= 0 && b > a && r.takes[a].line === r.takes[b].line && next() < p) last.text += ` ${s.text}`, (last.end = s.end);
      else out.push({ ...s });
    }
    return out;
  },
  "one take split in two": (segs, p, next) => segs.flatMap((s) => {
    const w = s.text.split(/\s+/);
    if (w.length < 4 || next() >= p) return [s];
    const at = 2 + Math.floor(next() * (w.length - 3)), t = s.start + ((s.end - s.start) * at) / w.length;
    return [{ start: s.start, end: t, text: w.slice(0, at).join(" ") }, { start: t, end: s.end, text: w.slice(at).join(" ") }];
  }),
  // Here p is seconds.
  "times shifted (p = seconds)": (segs, p, next) => segs.map((s) => ({ ...s, start: s.start + p * (2 * next() - 1), end: s.end + p * (2 * next() - 1) })),
};

/** Everything at once, at strength p: a poor reader. */
export function poor(segs, p, next, r) {
  const mix = [["false start merged with retake", p / 2], ["whole segment lost", p / 5], ["segment read as nonsense", p / 3], ["half a sentence lost", p / 2], ["one take split in two", p / 4], ["names and numbers", p], ["wrong words", p / 2], ["drop words", p / 2], ["times shifted (p = seconds)", p]];
  return mix.reduce((s, [kind, q]) => spoil[kind](s, q, next, r), segs);
}

/** Word error rate of a reading against what was really signed. */
export function wer(segments, takes) {
  const a = takes.flatMap((t) => plain(t.signed)), b = segments.flatMap((s) => plain(s.text));
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const nextRow = [i];
    for (let j = 1; j <= b.length; j++) nextRow[j] = Math.min(row[j] + 1, nextRow[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = nextRow;
  }
  return [row[b.length], a.length];
}

// Enough grain over everything that the rest finder finds nothing.
export function noisy(motion, seed) {
  const next = random(seed), top = [...motion].sort((a, b) => a - b)[Math.floor(motion.length * 0.9)];
  return motion.map((v) => v + top * (0.2 + 0.15 * next()));
}

// The right take, and nothing of another take longer than half a second.
const clean = (spans, clip, a) => owner(spans, clip) === a && Math.min(spans[a][1], clip.end) - Math.max(spans[a][0], clip.start) >= 0.8 * (spans[a][1] - spans[a][0])
  && spans.every(([x, y], i) => i === a || Math.min(y, clip.end) - Math.max(x, clip.start) < 0.5);

/** The app's own path. One row per script line. */
export function app(r, { segments = r.segments, motion = r.motion, script = r.script } = {}) {
  const clips = findClips({ motion, seconds: r.seconds, segments });
  const project = createProject({ name: r.name, script, sourceId: "s", seconds: r.seconds, clips, meaning });
  const flags = problems(project);
  return project.lines.map((line, i) => {
    const take = project.takes.find((t) => t.id === line.takeId), answer = lastWhole(r.takes, i + 1);
    const right = !!take && owner(r.spans, take) === answer;
    const kinds = flags.filter((f) => f.lineId === line.id && f.kind !== "caption not checked").map((f) => f.kind);
    return { line: i + 1, answer, got: take ? owner(r.spans, take) : -1, take, right, clean: right && clean(r.spans, take, answer), flag: kinds[0], check: kinds.includes("later take") };
  });
}

const rightOf = (r, chosen) => r.script.map((_, i) => !!chosen[i] && owner(r.spans, chosen[i]) === lastWhole(r.takes, i + 1));

/** Sees only the pauses: the longest stretches, as many as there are lines, in order. */
export function pauses(r, { motion = r.motion } = {}) {
  const found = stretches(rests(motion), r.seconds, []);
  const longest = [...found].sort((a, b) => b.end - b.start - (a.end - a.start)).slice(0, r.script.length).sort((a, b) => a.start - b.start);
  return rightOf(r, longest);
}

/** Plain word overlap: same cuts, no weights, no fuzzy words, no rejoining. */
export function overlap(r, { segments = r.segments, motion = r.motion, script = r.script } = {}) {
  const clips = findClips({ motion, seconds: r.seconds, segments });
  const lines = script.map((l) => new Set(plain(l)));
  const marked = clips.map((c) => {
    const said = new Set(plain(c.text));
    const scores = lines.map((l) => { const both = [...l].filter((w) => said.has(w)).length; return { dice: (2 * both) / (l.size + said.size), cover: both / l.size }; });
    const line = scores.reduce((best, s, i) => (s.dice > scores[best].dice ? i : best), 0);
    return { ...c, line: scores[line].dice >= 0.3 ? line : -1, cover: scores[line].cover };
  });
  return rightOf(r, r.script.map((_, i) => {
    const mine = marked.filter((c) => c.line === i), most = Math.max(0, ...mine.map((c) => c.cover));
    return mine.filter((c) => c.cover >= 0.8 * most).at(-1);
  }));
}
