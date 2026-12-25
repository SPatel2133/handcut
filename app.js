// Holds the project, draws it, and keeps it in this browser.
import { findClips } from "./src/cuts.js";
import { loadMeaning } from "./src/meaning.js";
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
  const [data, video, meaning] = await Promise.all([fetched(`${path}/sample.json`), fetched(`${path}/footage.mp4`), loadMeaning()]);
  const sourceId = slot === "sample" ? "sample" : `sample-${slot}`;
  footage.set(sourceId, video);
  return createProject({ name: data.name, script: data.script, sourceId, seconds: data.seconds, clips: findClips(data), meaning });
}

async function saved(slot) {
  // Storage that is refused altogether holds nothing of ours: that is not a broken save.
  const text = await store.get(`project:${slot}`).catch(() => null);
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

// A narrow screen has no room for "Saved", but must always show that something was not.
function showSaved(text, bad = false) {
  $("saved").textContent = text;
  $("saved").classList.toggle("bad", bad);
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
  showSaved("Not saved: changed in another tab", true);
  $("problem").replaceChildren("This video was changed in another tab. Nothing you do here is saved. ",
    h("button", { type: "button", class: "plain", onclick: () => location.reload() }, "Reload to go on"));
}
tabs.onmessage = ({ data }) => { if (data === slot || data === "all") fallBehind(); };

let writing = Promise.resolve();
const stored = new Set();
function keep({ tell = true } = {}) {
  const project = now();
  const where = slot;
  showSaved("Saving");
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
    showSaved("Saved in this browser");
  }).catch(() => showSaved("Not saved: this browser refused to store it", true));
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
    h("div", { class: "claim" }, h("h1", {}, "Edit signed video by its words."), h("p", {}, "Sign-Speak read these samples beforehand.")),
    h("p", {}, "Film your script in one go, mistakes and all. Handcut looks for each line you signed, keeps the last complete take it finds and cuts the rest.")),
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
  text(lineId, text, { tag, said } = {}) {
    const line = now().lines.find((l) => l.id === lineId);
    if (!line || (line.accepted && line.text === text.trim())) return said && announce(said);
    apply((p) => setText(p, lineId, text), said, tag);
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
        const meaning = await loadMeaning();
        apply((p) => addTakes(p, lineId, id, seconds, clips, meaning), "The new take is in your video");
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
  // A button that switches off would drop the keyboard's place, so its neighbour takes it.
  const held = document.activeElement;
  $("undo").disabled = !history.canUndo();
  $("redo").disabled = !history.canRedo();
  if (held === $("undo") && held.disabled) $("redo").focus();
  if (held === $("redo") && held.disabled) $("undo").focus();
  page.update(project, problems(project));
  left.update(out);
  strip.update(project, out, lengths(project));
  player.setClips(clips.map((c, i) => ({ ...c, lineId: ids[i] })));
  toLeftOut.textContent = out.length ? `${count(out.length, "part")} left out` : "Nothing left out";
  intro.hidden = !isSample(slot);
}

function apply(action, said, tag) {
  if (behind) return fallBehind();
  $("problem").textContent = "";
  try {
    history.do(action, tag);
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
      unread = { slot: next, text: await store.get(`project:${next}`).catch(() => null) };
      // Your own video has no stand-in: the first sample opens, as it was saved.
      if (next === "mine") {
        await open(samples[0].slot);
        $("problem").textContent = `${trouble} This is a sample.`;
        return;
      }
    }
  }
  // There is no video of your own: show the first sample as it was saved, not a fresh one over it.
  if (!project && !trouble && next === "mine") return open(samples[0].slot);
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
    showSaved("Saved in this browser");
    store.set("last", slot).catch(() => {});
  }
  const address = new URL(location.href);
  if (slot === "sample" || slot === "mine") address.searchParams.delete("sample");
  else address.searchParams.set("sample", slot);
  window.history.replaceState(null, "", address);
  scrollTo(0, 0);
}

// A new video of your own takes the place of the last one, in one step: the old one is only let go
// of together with the new one being stored.
async function replaceMine(project) {
  await writing;
  const text = await store.get("project:mine").catch(() => null);
  const puts = project.sources.map((s) => [`footage:${s.id}`, footage.get(s.id)]);
  // Only the old video's own footage goes: a sample may hold a take that was signed again.
  let gone = [];
  try {
    if (text) gone = load(text).sources.map((s) => s.id).filter((id) => !id.startsWith("sample") && !project.sources.some((s) => s.id === id));
  } catch {
    puts.push(["broken:mine", text]);
  }
  puts.push(["project:mine", save(project)], ["mine-name", project.name], ["last", "mine"]);
  try {
    await store.swap(puts, gone.map((id) => `footage:${id}`));
    project.sources.forEach((s) => stored.add(s.id));
    gone.forEach((id) => stored.delete(id));
  } catch {
    if (text) throw new Error("This browser has no room to keep the new video, so your old one is still here.");
  }
  await open("mine", project);
}

// Filmed or added here, and held nowhere else that Handcut knows of.
async function ownFootage() {
  const found = new Map();
  const projects = [now()];
  for (const where of ["mine", ...samples.map((s) => s.slot)]) {
    try {
      const text = await store.get(`project:${where}`);
      if (text) projects.push(load(text));
    } catch {
      // Unreadable or refused: nothing to offer from it.
    }
  }
  for (const project of projects) {
    for (const { id } of project.sources) {
      if (id.startsWith("sample") || found.has(id)) continue;
      const file = footage.get(id) ?? (await store.get(`footage:${id}`).catch(() => null));
      if (!file) continue;
      const ending = file.type.includes("webm") ? "webm" : file.type.includes("quicktime") ? "mov" : "mp4";
      found.set(id, { file, name: file.name ?? `${project.name} ${found.size + 1}.${ending}` });
    }
  }
  return [...found.values()];
}

async function choice() {
  return { samples, current: slot, own: await store.get("mine-name").catch(() => null), pick: (next) => open(next).catch(failed) };
}

async function reset() {
  await writing;
  await store.wipe().catch(() => {});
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
      own: ownFootage(),
      start: async ({ file, script, seconds, clips, silent }) => {
        const id = `mine-${Date.now().toString(36)}`;
        const name = file.name.replace(/\.\w+$/, "");
        footage.set(id, file);
        await replaceMine(createProject({ name, script, sourceId: id, seconds, clips, meaning: await loadMeaning() }));
        if (silent) $("problem").textContent = "Sign-Speak read no words. Your footage is under Left out.";
      },
    });
  });
  $("export").addEventListener("click", () => { player.pause(); exportDialog({ project: now(), footage, own: ownFootage() }); });
  $("reset").addEventListener("click", () => resetDialog({ reset, own: ownFootage() }));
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
  // Words typed just before the page closes are not lost.
  addEventListener("pagehide", () => document.activeElement?.matches(".row .text") && document.activeElement.blur());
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
