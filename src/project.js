// The document being edited: footage, the takes found in it, and the lines of the finished video in order.
// Nothing here changes a project; every action returns a new one. A line's takeId always points at a take
// whose lineId is that line.
import { arrange, guessScript } from "./takes.js";

const LEAST = 0.1; // seconds: nothing shorter can be trimmed or split off

const fail = (message) => { throw new Error(message); };
const number = (x, name) => (typeof x === "number" && Number.isFinite(x) ? x : fail(`${name} must be a number`));
const words = (x) => (typeof x === "string" ? x.trim() : fail("The text must be text"));
const find = (list, id, kind) => list.find((x) => x.id === id) ?? fail(`There is no ${kind} "${id}"`);
const place = (list, index) => Math.max(0, Math.min(list.length, Math.trunc(number(index, "The position"))));
const newId = (p, prefix) => `${prefix}${p.nextId++}`;

function change(p, edit) {
  const next = structuredClone(p);
  edit(next);
  return next;
}

// Adds the clips as takes. `lines` are the lines they may belong to, `texts` what those lines say.
function addClips(p, sourceId, clips, lines, texts, meaning) {
  const good = clips.filter((c) => c.end > c.start);
  const { takes, kept } = arrange(texts, good, { near: meaning?.near });
  const added = takes.map((t) => ({
    id: newId(p, "t"), sourceId, start: t.start, end: t.end, read: t.text, lineId: lines[t.line]?.id ?? null,
    complete: t.line < 0 || t.complete,
    sure: t.sure !== false,
    ...(t.doubt && { doubt: t.doubt }),
  }));
  p.takes.push(...added);
  return { added, takes, kept };
}

export function createProject({ name, script, sourceId, seconds, clips, meaning }) {
  const given = (script ?? []).map(words).filter(Boolean);
  const scripted = given.length > 0;
  const texts = scripted ? given : guessScript(clips, meaning?.near);
  const p = { version: 1, name: String(name ?? "Untitled"), scripted, sources: [{ id: sourceId, name: String(name ?? sourceId), seconds: number(seconds, "The length of the footage") }], takes: [], lines: [], nextId: 1 };
  p.lines = texts.map((text) => ({ id: newId(p, "l"), text, takeId: null, accepted: scripted }));
  const { added, kept } = addClips(p, sourceId, clips, p.lines, texts, meaning);
  p.lines.forEach((line, i) => (line.takeId = added[kept[i]]?.id ?? null));
  return p;
}

export const setText = (p, lineId, text) => change(p, (n) => {
  Object.assign(find(n.lines, lineId, "line"), { text: words(text), accepted: true });
});

// When a take leaves a line that was showing it, that line falls back to its best other take.
function release(p, take) {
  for (const line of p.lines) {
    if (line.takeId !== take.id) continue;
    const others = p.takes.filter((t) => t.lineId === line.id && t.id !== take.id);
    line.takeId = (others.filter((t) => t.complete).at(-1) ?? others.at(-1))?.id ?? null;
  }
}

export const chooseTake = (p, lineId, takeId) => change(p, (n) => {
  const line = find(n.lines, lineId, "line"), take = find(n.takes, takeId, "take");
  if (take.lineId !== lineId) release(n, take);
  take.lineId = lineId;
  delete take.removed;
  line.takeId = takeId;
  line.chosen = true; // by a person, so no more doubts about it
});

export const moveLine = (p, lineId, toIndex) => change(p, (n) => {
  const line = find(n.lines, lineId, "line");
  n.lines.splice(n.lines.indexOf(line), 1);
  n.lines.splice(place(n.lines, toIndex), 0, line);
});

export const removeLine = (p, lineId) => change(p, (n) => {
  n.lines.splice(n.lines.indexOf(find(n.lines, lineId, "line")), 1);
  for (const t of n.takes) if (t.lineId === lineId) Object.assign(t, { lineId: null, removed: true });
});

export const addLine = (p, toIndex, text) => change(p, (n) => {
  n.lines.splice(place(n.lines, toIndex), 0, { id: newId(n, "l"), text: words(text), takeId: null, accepted: true });
});

export const putBack = (p, takeId, toIndex) => change(p, (n) => {
  const take = find(n.takes, takeId, "take");
  if (n.lines.some((l) => l.takeId === takeId)) fail("That take is already in the video");
  const line = { id: newId(n, "l"), text: take.read, takeId, accepted: false, chosen: true };
  n.lines.splice(place(n.lines, toIndex), 0, line);
  take.lineId = line.id;
  delete take.removed;
});

export const trim = (p, takeId, start, end) => change(p, (n) => {
  const take = find(n.takes, takeId, "take");
  const { seconds } = find(n.sources, take.sourceId, "source");
  const from = Math.max(0, number(start, "The start")), to = Math.min(seconds, number(end, "The end"));
  if (to - from < LEAST - 1e-9) fail("Nothing would be left of the take");
  Object.assign(take, { start: from, end: to });
});

/** The first part stays where the take was; the second is left out until it is chosen or put back. */
export const splitTake = (p, takeId, atSeconds) => change(p, (n) => {
  const take = find(n.takes, takeId, "take"), at = number(atSeconds, "The split point");
  if (at - take.start < LEAST || take.end - at < LEAST) fail("Split inside the take, away from its ends");
  n.takes.splice(n.takes.indexOf(take) + 1, 0, { ...take, id: newId(n, "t"), start: at, complete: take.lineId === null });
  take.end = at;
});

export const addTakes = (p, lineId, sourceId, seconds, clips, meaning) => change(p, (n) => {
  const line = find(n.lines, lineId, "line");
  const known = n.sources.find((s) => s.id === sourceId);
  if (known && known.seconds !== seconds) fail(`There is already other footage called "${sourceId}"`);
  if (!known) n.sources.push({ id: sourceId, name: String(sourceId), seconds: number(seconds, "The length of the footage") });
  const { added, takes, kept } = addClips(n, sourceId, clips, [line], [line.text], meaning);
  if (!added.length) fail("No signing was found in the new footage");
  // Signed for this line on purpose: if the reading matches nothing, the longest stretch is it.
  let best = added[kept[0]];
  if (!best) {
    const long = takes.map((t) => t.end - t.start);
    best = added[long.lastIndexOf(Math.max(...long))];
    Object.assign(best, { lineId, complete: true, sure: false });
  }
  line.takeId = best.id;
});

export function leftOut(p) {
  const used = new Set(p.lines.map((l) => l.takeId)), order = p.sources.map((s) => s.id);
  return p.takes
    .filter((t) => !used.has(t.id))
    .sort((a, b) => order.indexOf(a.sourceId) - order.indexOf(b.sourceId) || a.start - b.start)
    .map((take) => ({ take, why: take.removed ? "line removed" : take.lineId === null ? "not in the script" : take.complete ? "earlier take" : "unfinished" }));
}

const chosen = (p) => p.lines.filter((l) => l.takeId).map((line) => ({ line, take: find(p.takes, line.takeId, "take") }));

export const lengths = (p) => ({
  filmed: p.sources.reduce((sum, s) => sum + s.seconds, 0),
  cut: chosen(p).reduce((sum, { take }) => sum + take.end - take.start, 0),
});

export const toClips = (p) => chosen(p).map(({ line, take }) => ({ sourceId: take.sourceId, start: take.start, end: take.end, caption: line.accepted ? line.text : "" }));

export function problems(p) {
  return p.lines.flatMap((line) => {
    const take = line.takeId && find(p.takes, line.takeId, "take");
    const kinds = take ? [!line.chosen && !take.complete && "unfinished", !take.sure && "unsure", !line.chosen && take.doubt] : ["no take"];
    if (!line.accepted) kinds.push("caption not checked");
    return kinds.filter(Boolean).map((kind) => ({ lineId: line.id, kind }));
  });
}

export function createHistory(first) {
  const past = [], future = [];
  let now = first;
  let last; // the tag of the latest action
  return {
    now: () => now,
    /** Actions in a row that share a tag (one spell of typing) are undone together. */
    do(action, tag) {
      const next = action(now);
      if (next === now) return now;
      if (!tag || tag !== last || !past.length) past.push(now);
      last = tag;
      future.length = 0;
      now = next;
      return now;
    },
    undo() {
      last = undefined;
      if (past.length) future.push(now), (now = past.pop());
      return now;
    },
    redo() {
      last = undefined;
      if (future.length) past.push(now), (now = future.pop());
      return now;
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
  };
}

export const save = (p) => JSON.stringify(p);

export function load(string) {
  const bad = (why) => fail(`This is not a Handcut project: ${why}`);
  let p;
  try { p = JSON.parse(string); } catch { bad("the file is not readable"); }
  if (p?.version !== 1) bad("unknown version");
  const is = (x, shape) => x !== null && typeof x === "object" && Object.entries(shape).every(([k, type]) => (type === "number" ? Number.isFinite(x[k]) : typeof x[k] === type));
  const list = (name, shape) => {
    if (!Array.isArray(p[name]) || !p[name].every((x) => is(x, shape))) bad(`its ${name} are damaged`);
    const ids = new Map(p[name].map((x) => [x.id, x]));
    if (ids.size !== p[name].length) bad(`two ${name} share an id`);
    return ids;
  };
  if (!is(p, { name: "string", scripted: "boolean" })) bad("it has no name");
  const sources = list("sources", { id: "string", name: "string", seconds: "number" });
  const takes = list("takes", { id: "string", sourceId: "string", start: "number", end: "number", read: "string", complete: "boolean", sure: "boolean" });
  const lines = list("lines", { id: "string", text: "string", accepted: "boolean" });
  for (const t of takes.values()) {
    if (!sources.has(t.sourceId) || !(t.start >= 0 && t.end > t.start && t.end <= sources.get(t.sourceId).seconds + 0.05)) bad(`take ${t.id} is outside its footage`);
    if (t.lineId !== null && !lines.has(t.lineId)) bad(`take ${t.id} belongs to a missing line`);
  }
  for (const l of lines.values()) if (l.takeId !== null && takes.get(l.takeId)?.lineId !== l.id) bad(`line ${l.id} shows a take that is not its own`);
  const used = [...takes.keys(), ...lines.keys()].map((id) => +id.slice(1) || 0);
  p.nextId = used.reduce((next, n) => Math.max(next, n + 1), Number.isInteger(p.nextId) ? p.nextId : 1);
  return p;
}
