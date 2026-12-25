import test from "node:test";
import assert from "node:assert/strict";
import * as P from "../src/project.js";

const clip = (start, end, text, sure = true) => ({ start, end, text, sure });
const clips = [clip(1, 2, "You need flour"), clip(3, 6, "You need flour, water and salt."), clip(8, 9, "Sorry, wait."), clip(10, 14, "Bake the bread for forty minutes.", false)];
const script = ["You need flour, water and salt.", "Bake the bread for forty minutes."];
const make = (extra) => P.createProject({ name: "Bread", script, sourceId: "a", seconds: 20, clips, ...extra });
const deep = (x) => (Object.values(x).forEach((v) => v && typeof v === "object" && deep(v)), Object.freeze(x));

test("a new project", () => {
  const p = make();
  assert.deepEqual(P.toClips(p).map((c) => [c.start, c.caption]), [[3, script[0]], [10, script[1]]]);
  assert.deepEqual(P.leftOut(p).map((x) => x.why), ["unfinished", "not in the script"]);
  assert.deepEqual(P.lengths(p), { filmed: 20, cut: 7 });
  assert.deepEqual(P.problems(p), [{ lineId: p.lines[1].id, kind: "unsure" }]);
});

test("without a script, captions wait until the author accepts the text", () => {
  const p = make({ script: null });
  assert.equal(p.scripted, false);
  assert.ok(P.toClips(p).every((c) => c.caption === ""));
  assert.ok(P.problems(p).some((x) => x.kind === "caption not checked"));
  const first = p.lines[0];
  assert.equal(P.toClips(P.setText(p, first.id, first.text))[0].caption, first.text);
});

test("every action leaves the old project alone", () => {
  const p = deep(make()), [a, b] = p.lines, [t1, t2, t3] = p.takes;
  P.setText(p, a.id, "x"), P.chooseTake(p, a.id, t1.id), P.moveLine(p, a.id, 1), P.removeLine(p, a.id);
  P.addLine(p, 0, "x"), P.putBack(p, t3.id, 0), P.trim(p, t2.id, 3, 4), P.splitTake(p, t2.id, 4);
  P.addTakes(p, b.id, "b", 5, [clip(0, 4, "Bake the bread")]);
  assert.equal(p.lines.length, 2);
});

test("remove, put back, move, choose", () => {
  let p = make();
  const [a, b] = p.lines, [t1, t2, t3] = p.takes;
  p = P.removeLine(P.removeLine(p, a.id), b.id);
  assert.deepEqual(P.toClips(p), []);
  assert.deepEqual(P.lengths(p), { filmed: 20, cut: 0 });
  assert.deepEqual(P.leftOut(p).map((x) => x.why), ["line removed", "line removed", "not in the script", "line removed"]);
  p = P.putBack(p, t2.id, 99);
  assert.equal(p.lines[0].accepted, false);
  assert.ok(!p.lines.some((l) => [a.id, b.id].includes(l.id)));
  assert.throws(() => P.putBack(p, t2.id, 0), /already/);
  p = P.addLine(p, -5, "New");
  assert.deepEqual(P.moveLine(p, p.lines[0].id, 0), p);
  assert.equal(P.moveLine(p, p.lines[0].id, 50).lines[1].text, "New");
  p = P.chooseTake(p, p.lines[0].id, t1.id);
  assert.equal(p.takes.find((t) => t.id === t1.id).removed, undefined);
  assert.ok(t3);
});

test("taking another line's take leaves that line with its next best, or none", () => {
  const p = make(), [a, b] = p.lines;
  const q = P.chooseTake(p, a.id, b.takeId);
  assert.equal(q.lines[0].takeId, b.takeId);
  assert.equal(q.lines[1].takeId, null);
  assert.ok(P.problems(q).some((x) => x.lineId === b.id && x.kind === "no take"));
  P.load(P.save(q));
});

test("trim and split", () => {
  const p = make(), id = p.lines[0].takeId;
  assert.deepEqual(P.toClips(P.trim(p, id, -10, 999))[0], { sourceId: "a", start: 0, end: 20, caption: script[0] });
  for (const [a, b] of [[4, 4], [5, 3], [25, 30], [NaN, 4], [3, "4"]]) assert.throws(() => P.trim(p, id, a, b), Error);
  for (const at of [3, 6, 1, 7, NaN]) assert.throws(() => P.splitTake(p, id, at), Error);
  const q = P.splitTake(p, id, 4);
  assert.equal(P.lengths(q).cut, 5);
  assert.equal(new Set(q.takes.map((t) => t.id)).size, 5);
});

test("a line signed again", () => {
  const p = make(), b = p.lines[1];
  const q = P.addTakes(p, b.id, "b", 9, [clip(0, 2, "Bake the"), clip(3, 8, "Bake the bread for forty minutes.")]);
  assert.deepEqual(P.toClips(q)[1], { sourceId: "b", start: 3, end: 8, caption: script[1] });
  assert.equal(q.lines.length, 2);
  assert.equal(P.lengths(q).filmed, 29);
  const unread = P.addTakes(p, b.id, "c", 9, [clip(0, 6, ""), clip(7, 8, "")]);
  assert.equal(P.toClips(unread)[1].end, 6);
  assert.throws(() => P.addTakes(p, b.id, "d", 9, []), /No signing/);
  assert.throws(() => P.addTakes(p, b.id, "a", 9, clips), /already/);
});

test("unknown ids", () => {
  const p = make();
  for (const act of [() => P.setText(p, "zz", "x"), () => P.chooseTake(p, p.lines[0].id, "zz"), () => P.moveLine(p, "zz", 0), () => P.removeLine(p, "zz"), () => P.putBack(p, "zz", 0), () => P.trim(p, "zz", 0, 1), () => P.splitTake(p, "zz", 1), () => P.addTakes(p, "zz", "b", 1, clips)]) assert.throws(act, /There is no/);
});

test("undo and redo", () => {
  const p = make(), h = P.createHistory(p);
  h.undo(), h.redo();
  assert.equal(h.now(), p);
  h.do((x) => P.removeLine(x, x.lines[0].id));
  assert.throws(() => h.do((x) => P.removeLine(x, "zz")));
  assert.equal(h.now().lines.length, 1);
  assert.equal(h.undo(), p);
  assert.ok(h.canRedo() && !h.canUndo());
  h.redo();
  h.undo();
  h.do((x) => P.addLine(x, 0, "y"));
  assert.ok(!h.canRedo());
});

test("save and load, and ids stay new afterwards", () => {
  const p = make();
  assert.deepEqual(P.load(P.save(p)), p);
  const q = P.load(JSON.stringify({ ...p, nextId: undefined }));
  const added = P.addLine(q, 0, "z").lines[0].id;
  assert.ok(![...p.lines, ...p.takes].some((x) => x.id === added));
  const broken = [
    "nonsense", "null", "[]", "{}", JSON.stringify({ ...p, version: 2 }), JSON.stringify({ ...p, takes: [null] }),
    JSON.stringify({ ...p, lines: [p.lines[0], p.lines[0]] }), JSON.stringify({ ...p, sources: [] }),
    JSON.stringify({ ...p, lines: [{ ...p.lines[0], takeId: "t99" }] }), JSON.stringify({ ...p, takes: [{ ...p.takes[0], end: 99 }], lines: [] }),
  ];
  for (const text of broken) assert.throws(() => P.load(text), /not a Handcut project/, text.slice(0, 60));
});

test("empty footage", () => {
  const p = P.createProject({ name: "e", script: null, sourceId: "a", seconds: 0, clips: [] });
  assert.deepEqual([p.lines, P.toClips(p), P.leftOut(p), P.problems(p)], [[], [], [], []]);
});

test("one spell of typing is one step to undo", () => {
  const first = make(), id = first.lines[0].id, history = P.createHistory(first);
  const type = (text, tag) => history.do((p) => P.setText(p, id, text), tag);
  type("H", "a"), type("He", "a"), type("Hey", "a"), type("Hey there", "b");
  assert.equal(history.undo().lines[0].text, "Hey");
  assert.equal(history.undo().lines[0].text, first.lines[0].text);
  assert.equal(history.canUndo(), false);
});

test("when a person has chosen a take, there are no more doubts about it", () => {
  const texts = ["Mix it all in the big bowl with both of your hands.", "Mix it in a bowl."];
  const clips = texts.map((text, i) => ({ start: i * 6, end: i * 6 + (i ? 1.5 : 4), text, sure: true }));
  const p = P.createProject({ name: "x", script: ["Mix everything in a big bowl with your hands."], sourceId: "a", seconds: 12, clips });
  const other = p.takes.find((t) => t.id !== p.lines[0].takeId);
  assert.equal(other.complete, false);
  const q = P.chooseTake(p, p.lines[0].id, other.id);
  assert.deepEqual(P.problems(q), []);
  assert.deepEqual(P.load(P.save(q)), q);
});
