// The page: one row per line of the script, in the order of the finished video.
import { h, icon, count, announce } from "./dom.js";
import { clipView } from "./clip.js";
import { takesPanel, trimPanel } from "./panels.js";

const MARKS = {
  "no take": ["noTake", "No take yet"],
  unfinished: ["unfinished", "Maybe unfinished"],
  unsure: ["unsure", "Check this cut"],
  "later take": ["unsure", "Check this take: you signed again after it"],
  "short take": ["unfinished", "Check this take: it is short for its line"],
  "two lines": ["unsure", "Check this take: it may hold another line too"],
  "other words": ["unsure", "Check this take: its words don’t match the line"],
  "caption not checked": ["unchecked", "Caption not checked"],
};

export function createPage({ urlOf, on }) {
  const list = h("ol", { class: "rows" });
  const summary = h("p", { class: "summary" });
  const el = h("section", { class: "page", "aria-label": "Your script" },
    h("div", { class: "page-head" }, h("h1", {}, "Your script"), summary),
    list,
    h("button", { type: "button", class: "quiet add", onclick: () => on.add() }, "+ Add a line"));
  const rows = new Map();
  let project;
  let open = null; // { lineId, what: "takes" | "trim" }
  let spells = 0;

  function toggle(lineId, what) {
    open = open?.lineId === lineId && open.what === what ? null : { lineId, what };
    update(project, lastProblems);
  }

  function createRow(lineId) {
    const number = h("span", { class: "number" });
    const grip = h("button", { type: "button", class: "grip" }, icon("grip"));
    const view = clipView({ label: "", onpick: () => on.play(lineId) });
    const empty = h("button", { type: "button", class: "clip empty", onclick: () => on.signAgain(lineId) }, "Sign this line");
    const text = h("textarea", { class: "text", rows: "1", spellcheck: "true", placeholder: "Type the caption for this line" });
    // The same words behind the field give it its height, and take the marker on the line being played.
    const mirror = h("span", {});
    const say = h("div", { class: "say" }, h("p", { class: "mirror", "aria-hidden": "true" }, mirror), text);
    const note = h("p", { class: "guess" });
    const accept = h("button", { type: "button", class: "quiet accept", onclick: () => { on.text(lineId, text.value, { said: "Caption saved" }); text.focus(); } }, "Use as caption");
    const takes = h("button", { type: "button", class: "quiet", onclick: () => toggle(lineId, "takes") });
    const trim = h("button", { type: "button", class: "quiet", onclick: () => toggle(lineId, "trim") }, "Trim");
    const again = h("button", { type: "button", class: "quiet", onclick: () => on.signAgain(lineId) }, "Sign again");
    const remove = h("button", { type: "button", class: "quiet", onclick: () => on.remove(lineId) }, "Remove");
    const marks = h("ul", { class: "marks" });
    const panel = h("div", { class: "panel" });
    const el = h("li", { class: "row" },
      h("div", { class: "handle" }, number, grip),
      h("div", { class: "media" }, view.el, empty),
      h("div", { class: "body" }, say, note, accept, marks, h("div", { class: "foot-line" }, takes, h("div", { class: "actions" }, trim, again, remove))),
      panel);

    // Typing is kept after a short pause, and each spell of typing is one step to undo.
    let before = "";
    let tag = "";
    let waiting = 0;
    const commit = (said) => {
      clearTimeout(waiting);
      on.text(lineId, text.value, { tag, said });
    };
    text.addEventListener("focus", () => { before = text.value; tag = `typing ${lineId} ${++spells}`; });
    text.addEventListener("input", () => {
      mirror.textContent = text.value || "\u200b";
      clearTimeout(waiting);
      // A guess becomes a caption only when the author leaves the field with a change in it, never by a stray key.
      if (project.lines.find((l) => l.id === lineId)?.accepted) waiting = setTimeout(commit, 600);
    });
    text.addEventListener("change", () => commit("Caption saved"));
    text.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); text.blur(); }
      if (e.key === "Escape") {
        clearTimeout(waiting);
        const changed = project.lines.find((l) => l.id === lineId).text !== before.trim();
        text.value = mirror.textContent = before;
        if (changed) commit();
        text.blur();
      }
    });
    el.addEventListener("keydown", (e) => {
      const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (!by || !(e.altKey || e.target === grip)) return;
      e.preventDefault();
      const from = project.lines.findIndex((l) => l.id === lineId);
      const to = from + by;
      if (to < 0 || to >= project.lines.length) return;
      const focused = document.activeElement;
      // Moving a row takes the field with it, so what was typed is kept first.
      if (focused === text && text.value !== before) commit();
      on.move(lineId, to);
      focused.focus();
      focused.closest(".row").scrollIntoView({ block: "nearest" });
      announce(`Line moved to place ${to + 1} of ${project.lines.length}`);
    });
    drag(el, grip, lineId);
    return { el, number, grip, view, empty, say, mirror, text, note, accept, takes, trim, again, remove, marks, panel, panelKey: "" };
  }

  // Pointer events, not the drag-and-drop API, so dragging also works by touch.
  function drag(el, grip, lineId) {
    grip.addEventListener("pointerdown", (start) => {
      if (start.button !== 0) return;
      start.preventDefault();
      grip.focus();
      grip.setPointerCapture(start.pointerId);
      let to = null;
      const others = () => [...list.children].filter((r) => r !== el);
      const clear = () => [...list.children].forEach((r) => r.classList.remove("drop-before", "drop-after"));
      const move = (e) => {
        if (Math.abs(e.clientY - start.clientY) < 6 && to === null) return;
        el.classList.add("dragging");
        el.style.transform = `translateY(${e.clientY - start.clientY + (scrollY - from)}px)`;
        if (e.clientY < 90) scrollBy(0, -14);
        if (e.clientY > innerHeight - 90) scrollBy(0, 14);
        const rest = others();
        to = rest.filter((r) => e.clientY > r.getBoundingClientRect().top + r.offsetHeight / 2).length;
        clear();
        if (rest[to]) rest[to].classList.add("drop-before");
        else rest.at(-1)?.classList.add("drop-after");
      };
      const from = scrollY;
      const end = (e) => {
        grip.removeEventListener("pointermove", move);
        grip.removeEventListener("pointerup", end);
        grip.removeEventListener("pointercancel", end);
        el.classList.remove("dragging");
        el.style.transform = "";
        clear();
        if (e.type === "pointerup" && to !== null && to !== project.lines.findIndex((l) => l.id === lineId)) on.move(lineId, to);
      };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", end);
      grip.addEventListener("pointercancel", end);
    });
  }

  function fill(row, line, i, problems) {
    const take = project.takes.find((t) => t.id === line.takeId);
    const mine = project.takes.filter((t) => t.lineId === line.id).sort((a, b) => a.start - b.start);
    const n = i + 1;
    row.number.textContent = String(n);
    row.grip.setAttribute("aria-label", `Move line ${n}. Press up or down, or drag.`);
    row.view.el.hidden = !take;
    row.empty.hidden = Boolean(take);
    row.empty.setAttribute("aria-label", `Sign this line, line ${n}`);
    row.accept.setAttribute("aria-label", `Use as caption for line ${n}`);
    row.trim.setAttribute("aria-label", `Trim line ${n}`);
    if (take) {
      row.view.el.setAttribute("aria-label", `Play line ${n}`);
      row.view.show(urlOf(take.sourceId), take.start, take.end);
    }
    row.text.setAttribute("aria-label", `Caption for line ${n}`);
    if (document.activeElement !== row.text) row.text.value = line.text;
    row.mirror.textContent = row.text.value || "\u200b";
    row.say.classList.toggle("unchecked", !line.accepted);
    // For checks from outside: the script line, where its take is in the footage, and which take it is.
    const added = +line.id.slice(1) >= Math.min(...project.takes.map((t) => +t.id.slice(1)));
    row.el.dataset.line = added ? "0" : line.id.slice(1);
    const found = take ? project.takes.filter((t) => t.sourceId === take.sourceId).sort((a, b) => a.start - b.start).indexOf(take) + 1 : null;
    for (const [key, value] of [["start", take?.start.toFixed(2)], ["end", take?.end.toFixed(2)], ["take", found]]) {
      if (value == null) delete row.el.dataset[key];
      else row.el.dataset[key] = value;
    }
    row.accept.hidden = line.accepted || !line.text;
    const read = take?.read;
    row.note.hidden = !read;
    // Unchecked words are already in the field above, so they are not repeated here.
    row.note.textContent = line.accepted ? `Machine’s guess: “${read}”`
      : line.text === read ? "The words above are the machine’s guess. They are not a caption yet."
      : `Machine’s guess, not a caption yet: “${read}”`;
    row.takes.hidden = mine.length < 2;
    row.takes.textContent = count(mine.length, "take");
    row.takes.setAttribute("aria-label", `${count(mine.length, "take")} of line ${n}`);
    row.trim.hidden = !take;
    row.again.setAttribute("aria-label", `Sign line ${n} again`);
    row.remove.setAttribute("aria-label", `Remove line ${n}`);
    row.marks.replaceChildren(...problems.filter((p) => p.lineId === line.id && MARKS[p.kind]).map((p) => {
      const [shape, words] = MARKS[p.kind];
      return h("li", { class: `mark ${shape}` }, icon(shape), words);
    }));
    row.marks.hidden = !row.marks.children.length;

    const what = open?.lineId === line.id ? open.what : null;
    row.takes.setAttribute("aria-expanded", String(what === "takes"));
    row.trim.setAttribute("aria-expanded", String(what === "trim"));
    const key = !what || !take ? "" : what === "takes" ? `takes:${n}:${line.takeId}:${mine.map((t) => `${t.id},${t.start},${t.end}`)}` : `trim:${take.id}`;
    if (key !== row.panelKey) {
      const hadFocus = row.panel.contains(document.activeElement);
      row.panelKey = key;
      row.trimmer = what === "trim" && key ? trimPanel({ urlOf, take, project, on, done: () => { toggle(line.id, "trim"); row.trim.focus(); } }) : null;
      row.panel.replaceChildren(...(!key ? [] : [row.trimmer?.el ?? takesPanel({ urlOf, takes: mine, chosen: line.takeId, on, lineId: line.id, number: n })]));
      if (hadFocus) row.panel.querySelector("[aria-pressed=true]")?.focus();
    } else if (row.trimmer && take) row.trimmer.update(take);
  }

  let lastProblems = [];

  function update(next, problems) {
    project = next;
    lastProblems = problems;
    const alive = new Set(project.lines.map((l) => l.id));
    for (const [id, row] of rows) if (!alive.has(id)) { row.el.remove(); rows.delete(id); }
    project.lines.forEach((line, i) => {
      if (!rows.has(line.id)) rows.set(line.id, createRow(line.id));
      const row = rows.get(line.id);
      if (list.children[i] !== row.el) list.insertBefore(row.el, list.children[i] ?? null);
      fill(row, line, i, problems);
    });
    const flagged = new Set(problems.map((p) => p.lineId)).size;
    summary.textContent = `${count(project.lines.length, "line")}${flagged ? `, ${flagged} to check` : ""}`;
  }

  return {
    el,
    update,
    current(lineId) {
      for (const [id, row] of rows) {
        row.el.classList.toggle("current", id === lineId);
        if (id === lineId) row.el.setAttribute("aria-current", "true");
        else row.el.removeAttribute("aria-current");
      }
    },
    focusLine(lineId) { rows.get(lineId)?.grip.focus(); },
    editLine(lineId) { rows.get(lineId)?.text.focus(); },
  };
}
