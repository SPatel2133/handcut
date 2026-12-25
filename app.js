// Holds the project, draws it, and keeps it in this browser.
import { findClips } from "./src/cuts.js";
import { createProject, setText, chooseTake, moveLine, removeLine, addLine, putBack, trim, addTakes, leftOut, lengths, toClips, problems, createHistory, save, load } from "./src/project.js";
import { h, icon, announce, count } from "./src/ui/dom.js";
import * as store from "./src/ui/store.js";
import { createPlayer } from "./src/ui/player.js";
import { createStrip } from "./src/ui/strip.js";
import { createPage } from "./src/ui/page.js";
import { createLeftOut } from "./src/ui/panels.js";
import { newDialog, samplesDialog, signAgainDialog, exportDialog, resetDialog } from "./src/ui/dialogs.js";

const $ = (id) => document.getElementById(id);
const footage = new Map(); // sourceId -> File or Blob
const urls = new Map();
const urlOf = (sourceId) => {
  if (!urls.has(sourceId)) urls.set(sourceId, URL.createObjectURL(footage.get(sourceId)));
  return urls.get(sourceId);
};

// Each sample, and your own video, is saved apart, so opening one never writes over another.
let samples = [];
let slot;
let history;
const now = () => history.now();
const isSample = (id) => id !== "mine";

async function fetched(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`A sample could not be loaded (${path}).`);
  return path.endsWith("json") ? res.json() : res.blob();
}

async function sampleProject({ slot, path }) {
  const [data, video] = await Promise.all([fetched(`${path}/sample.json`), fetched(`${path}/footage.mp4`)]);
  const sourceId = slot === "sample" ? "sample" : `sample-${slot}`;
  footage.set(sourceId, video);
  return createProject({ name: data.name, script: data.script, sourceId, seconds: data.seconds, clips: findClips(data) });
}

async function saved(slot) {
  const text = await store.get(`project:${slot}`);
  if (!text) return null;
  const project = load(text);
  for (const source of project.sources) {
    if (footage.has(source.id)) continue;
    const file = await store.get(`footage:${source.id}`);
    if (!file) throw new Error("The saved footage is missing.");
    footage.set(source.id, file);
    stored.add(source.id);
  }
  return project;
}

// A save that could not be opened: { slot, text }. It is set aside before anything is written over it.
let unread = null;
async function setAside(where) {
  if (unread?.slot !== where || !unread.text) return;
  await store.set(`broken:${where}`, unread.text);
  unread = null;
}

// Two tabs on one video would undo each other's work, so the one that falls behind stops.
const tabs = new BroadcastChannel("handcut");
let behind = false;
function fallBehind() {
  behind = true;
  $("problem").replaceChildren("This video was changed in another tab. Nothing you do here is saved. ",
    h("button", { type: "button", class: "plain", onclick: () => location.reload() }, "Reload to go on"));
}
tabs.onmessage = ({ data }) => { if (data === slot || data === "all") fallBehind(); };

let writing = Promise.resolve();
const stored = new Set();
function keep({ tell = true } = {}) {
  const project = now();
  const where = slot;
  $("saved").textContent = "Saving";
  writing = writing.then(async () => {
    if (behind) return;
    await setAside(where);
    for (const source of project.sources) {
      if (stored.has(source.id)) continue;
      await store.set(`footage:${source.id}`, footage.get(source.id));
      stored.add(source.id);
    }
    await store.set(`project:${where}`, save(project));
    await store.set("last", where);
    if (where === "mine") await store.set("mine-name", project.name);
    if (tell) tabs.postMessage(where);
    $("saved").textContent = "Saved in this browser";
  }).catch(() => { $("saved").textContent = "Not saved: this browser refused to store it"; });
  return writing;
}

// Before and after, one press each.
function watch(raw) {
  const source = now().sources[0];
  if (raw) player.playRaw(source.id, source.seconds);
  else player.playCut();
  player.el.scrollIntoView({ block: "nearest" });
}
const rawButton = h("button", { type: "button", class: "plain raw-button", onclick: () => watch(true) }, "Play the raw footage");
const cutButton = h("button", { type: "button", class: "plain cut-button", onclick: () => watch(false) }, "Play the cut");
const toLeftOut = h("a", { class: "to-left-out", href: "#left-out" });
const intro = h("section", { class: "intro", "aria-label": "About Handcut" },
  h("div", {},
    h("h1", {}, "Edit signed video by its words."),
    h("p", {}, "Film your script in one go, mistakes and all. Handcut finds each line you signed, keeps the last complete take and cuts the rest.")),
  h("div", { class: "row-of" }, rawButton, cutButton));

const player = createPlayer({
  urlOf,
  onclip: (lineId) => page?.current(lineId),
  ontime: (where) => strip.at(where),
});
const strip = createStrip({ onjump: (sourceId, at, stretch) => player.jump(sourceId, at, stretch), extra: toLeftOut });

// Where a take belongs when it is put back: after the last line filmed before it.
function placeFor(project, take) {
  let index = 0;
  project.lines.forEach((line, i) => {
    const other = project.takes.find((t) => t.id === line.takeId);
    if (other && other.sourceId === take.sourceId && other.start < take.start) index = i + 1;
  });
  return index;
}

const numberOf = (lineId) => now().lines.findIndex((l) => l.id === lineId) + 1;

const on = {
  play: (lineId) => player.playLine(lineId),
  text(lineId, text) {
    const line = now().lines.find((l) => l.id === lineId);
    if (line.accepted && line.text === text.trim()) return;
    apply((p) => setText(p, lineId, text), "Caption saved");
  },
  choose(lineId, takeId) {
    if (now().lines.find((l) => l.id === lineId).takeId !== takeId) apply((p) => chooseTake(p, lineId, takeId), "Take changed");
    player.playLine(lineId);
  },
  move: (lineId, to) => apply((p) => moveLine(p, lineId, to)),
  remove(lineId) {
    const index = numberOf(lineId) - 1;
    apply((p) => removeLine(p, lineId), "Line removed. It is in Left out. Undo brings it back.");
    const next = now().lines[Math.min(index, now().lines.length - 1)];
    if (next) page.focusLine(next.id);
    else $("undo").focus();
  },
  trim: (takeId, start, end) => apply((p) => trim(p, takeId, start, end), "Trimmed"),
  add() {
    const at = now().lines.length;
    apply((p) => addLine(p, at, ""), "Line added");
    page.editLine(now().lines[at].id);
  },
  putBack(takeId) {
    const take = now().takes.find((t) => t.id === takeId);
    apply((p) => putBack(p, takeId, placeFor(p, take)), "Put back");
    page.focusLine(now().lines.find((l) => l.takeId === takeId).id);
  },
  show(sourceId, at) {
    const take = now().takes.find((t) => t.sourceId === sourceId && t.start === at);
    player.jump(sourceId, at + 0.01, { start: take.start, end: take.end, note: "Left out. Not in your video." });
    player.toggle();
    player.el.scrollIntoView({ block: "nearest" });
  },
  signAgain(lineId) {
    const line = now().lines.find((l) => l.id === lineId);
    player.pause();
    signAgainDialog({
      text: line.text, number: numberOf(lineId),
      add: async (file, { seconds, clips }) => {
        const id = `again-${Date.now().toString(36)}`;
        footage.set(id, file);
        apply((p) => addTakes(p, lineId, id, seconds, clips), "The new take is in your video");
      },
    });
  },
};

const page = createPage({ urlOf, on });
const left = createLeftOut({ urlOf, on });

function render() {
  const project = now();
  const out = leftOut(project);
  const clips = toClips(project);
  // Same order as toClips: the lines that have a take.
  const ids = project.lines.filter((l) => l.takeId).map((l) => l.id);
  if (document.activeElement !== $("name")) $("name").value = project.name;
  $("undo").disabled = !history.canUndo();
  $("redo").disabled = !history.canRedo();
  page.update(project, problems(project));
  left.update(out);
  strip.update(project, out, lengths(project));
  player.setClips(clips.map((c, i) => ({ ...c, lineId: ids[i] })));
  toLeftOut.textContent = out.length ? `${count(out.length, "part")} left out` : "Nothing left out";
  intro.hidden = !isSample(slot);
}

function apply(action, said) {
  if (behind) return fallBehind();
  $("problem").textContent = "";
  try {
    history.do(action);
  } catch (e) {
    $("problem").textContent = e.message;
    return;
  }
  render();
  keep();
  if (said) announce(said);
}

function step(way, said) {
  if (behind) return fallBehind();
  if (way === "undo" ? !history.canUndo() : !history.canRedo()) return;
  history[way]();
  render();
  keep();
  announce(said);
}

// Shows what is saved in a slot, or makes it fresh.
async function open(next, fresh) {
  delete document.documentElement.dataset.ready;
  player.pause();
  await writing;
  let project = fresh ?? null;
  let trouble = "";
  unread = null;
  behind = false;
  $("problem").textContent = "";
  if (!project) {
    try {
      project = await saved(next);
    } catch (e) {
      trouble = `Your saved video could not be opened. It is still stored in this browser. ${e.message}`;
      unread = { slot: next, text: await store.get(`project:${next}`) };
      // Your own video has no stand-in: the first sample opens, as it was saved.
      if (next === "mine") {
        await open(samples[0].slot);
        $("problem").textContent = `${trouble} This is a sample.`;
        return;
      }
    }
  }
  const sample = samples.find((s) => s.slot === next);
  const first = !project && !trouble;
  if (!project) project = await sampleProject(sample ?? samples[0]);
  // "mine" with nothing saved shows the first sample, which keeps its own place.
  slot = next === "mine" && first && !fresh ? samples[0].slot : next;
  history = createHistory(project);
  render();
  $("problem").textContent = trouble;
  document.documentElement.dataset.ready = "1";
  if (first) strip.intro();
  // Nothing is written over a save that could not be read, until something is changed. A save
  // just read is not written back either: that would count as a change in every other tab.
  if (first || fresh) keep({ tell: Boolean(fresh) });
  else if (!trouble) {
    $("saved").textContent = "Saved in this browser";
    store.set("last", slot).catch(() => {});
  }
  const address = new URL(location.href);
  if (slot === "sample" || slot === "mine") address.searchParams.delete("sample");
  else address.searchParams.set("sample", slot);
  window.history.replaceState(null, "", address);
  scrollTo(0, 0);
}

// A new video of your own takes the place of the last one.
async function replaceMine(project) {
  await writing;
  // Only the old video's own footage goes: a sample may hold a take that was signed again.
  let old = [];
  const text = await store.get("project:mine").catch(() => null);
  try {
    if (text) old = load(text).sources;
  } catch {
    // Unreadable: its footage is left alone and the text is set aside.
    await store.set("broken:mine", text);
  }
  for (const key of ["project:mine", "mine-name"]) await store.remove(key);
  for (const { id } of old) {
    if (!id.startsWith("sample") && !project.sources.some((s) => s.id === id)) {
      await store.remove(`footage:${id}`);
      stored.delete(id);
    }
  }
  await open("mine", project);
}

async function choice() {
  return { samples, current: slot, own: await store.get("mine-name").catch(() => null), pick: (next) => open(next).catch(failed) };
}

async function reset() {
  await writing;
  await store.wipe();
  tabs.postMessage("all");
  stored.clear();
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls.clear();
  footage.clear();
  await open(samples[0].slot);
  announce("The sample is back");
}

function wire() {
  $("undo").append(icon("undo"));
  $("redo").append(icon("redo"));
  $("undo").addEventListener("click", () => step("undo", "Undone"));
  $("redo").addEventListener("click", () => step("redo", "Done again"));
  $("samples").addEventListener("click", async () => { player.pause(); samplesDialog(await choice()); });
  $("new").addEventListener("click", async () => {
    player.pause();
    newDialog({
      choice: await choice(),
      start: async ({ file, script, seconds, clips }) => {
        const id = `mine-${Date.now().toString(36)}`;
        const name = file.name.replace(/\.\w+$/, "");
        footage.set(id, file);
        await replaceMine(createProject({ name, script, sourceId: id, seconds, clips }));
      },
    });
  });
  $("export").addEventListener("click", () => { player.pause(); exportDialog({ project: now(), footage }); });
  $("reset").addEventListener("click", () => resetDialog({ reset }));
  $("name").addEventListener("change", () => {
    const name = $("name").value.trim();
    if (name && name !== now().name) apply((p) => ({ ...p, name }), "Name saved");
    else $("name").value = now().name;
  });
  addEventListener("keydown", (e) => {
    if (document.querySelector("dialog[open]") || e.target.matches("input:not([type=range]), textarea, select")) return;
    const key = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && (key === "z" || key === "y")) {
      e.preventDefault();
      if (key === "y" || e.shiftKey) step("redo", "Done again");
      else step("undo", "Undone");
    } else if (key === " " && !e.target.closest("button, a, [role=slider]")) {
      e.preventDefault();
      player.toggle();
    }
  });
  // Footage dropped anywhere else must not replace the page.
  for (const type of ["dragover", "drop"]) addEventListener(type, (e) => e.preventDefault());
}

function failed(e) {
  $("loading")?.remove();
  $("problem").textContent = `Handcut could not open. ${e.message}`;
}

async function boot() {
  wire();
  const list = await fetched("sample/list.json");
  samples = list.map((s) => ({ ...s, slot: s.path.split("/").at(-1) }));
  const asked = new URLSearchParams(location.search).get("sample");
  const last = await store.get("last").catch(() => null);
  const known = (name) => (name === "mine" || samples.some((s) => s.slot === name) ? name : null);

  $("loading").remove();
  $("main").append(intro, strip.el,
    h("div", { class: "side" }, player.el),
    h("div", { class: "work", id: "page" }, page.el, left.el));
  await open(known(asked) ?? known(last) ?? samples[0].slot);
}

boot().catch(failed);
