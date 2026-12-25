// All the footage in filming order: what is in the video is solid, what is left out is faint.
import { h, clock, calm } from "./dom.js";

export const WHY = {
  unfinished: "Maybe unfinished",
  "earlier take": "Earlier take",
  "not in the script": "Not in the script",
  "line removed": "Line removed",
};

export function createStrip({ onjump, extra }) {
  const big = h("p", { class: "tally" });
  const tracks = h("div", { class: "tracks" });
  const playhead = h("span", { class: "playhead", "aria-hidden": "true" });
  const el = h("section", { class: "strip", "aria-label": "Everything you filmed" },
    big,
    tracks,
    h("div", { class: "key" },
      h("span", { class: "swatch kept" }), "In your video, numbered by line",
      h("span", { class: "swatch now" }), "Playing",
      h("span", { class: "swatch out" }), "Left out",
      extra));
  let rows = []; // one per source: { source, bar, parts }
  let cursor = { row: 0, at: 0 };

  function partsOf(source, takes, lines, why) {
    const parts = [];
    let from = 0;
    for (const take of takes.filter((t) => t.sourceId === source.id).sort((a, b) => a.start - b.start)) {
      if (take.start - from > 0.05) parts.push({ start: from, end: take.start, kind: "gap", label: "Not signing" });
      const start = Math.max(take.start, from);
      const line = lines.findIndex((l) => l.takeId === take.id);
      if (take.end > start) {
        parts.push(line >= 0
          ? { start, end: take.end, kind: "kept", number: line + 1, label: `In your video, line ${line + 1}` }
          : { start, end: take.end, kind: "out", label: `Left out: ${(WHY[why.get(take.id)] ?? "not used").toLowerCase()}` });
      }
      from = Math.max(from, take.end);
    }
    if (source.seconds - from > 0.05) parts.push({ start: from, end: source.seconds, kind: "gap", label: "Not signing" });
    return parts;
  }

  const partAt = (row, at) => row.parts.find((p) => at < p.end) ?? row.parts.at(-1);
  const describe = (row, at) => `${clock(at)}, ${partAt(row, at).label}`;

  function jump(row, at) {
    const part = partAt(row, at);
    cursor = { row: rows.indexOf(row), at };
    onjump(row.source.id, at, { start: part.start, end: part.end, note: `${part.label}. From ${clock(part.start)} of the footage.` });
  }

  function bar(row) {
    const density = row.parts.length > 150 ? " packed" : row.parts.length > 40 ? " dense" : "";
    const node = h("div", { class: `bar${density}`, role: "slider", tabindex: "0", "aria-label": `Footage: ${row.source.name}`, "aria-valuemin": "0", "aria-valuemax": String(Math.round(row.source.seconds)), "aria-valuenow": "0", "aria-valuetext": describe(row, 0) },
      row.parts.map((p) => h("span", { class: `part ${p.kind}`, style: `flex-grow:${p.end - p.start}`, title: p.label }, p.number ? h("b", {}, String(p.number)) : null)));
    node.addEventListener("click", (e) => {
      const box = node.getBoundingClientRect();
      jump(row, Math.min(Math.max((e.clientX - box.left) / box.width, 0), 0.999) * row.source.seconds);
    });
    node.addEventListener("keydown", (e) => {
      const now = cursor.row === rows.indexOf(row) ? cursor.at : 0;
      const at = { ArrowRight: now + 1, ArrowUp: now + 1, ArrowLeft: now - 1, ArrowDown: now - 1, Home: 0, End: row.source.seconds - 1, Enter: now, " ": now }[e.key];
      if (at === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      jump(row, Math.min(Math.max(at, 0), row.source.seconds - 0.05));
    });
    return node;
  }

  return {
    el,
    update(project, leftOut, { filmed, cut }) {
      const why = new Map(leftOut.map((x) => [x.take.id, x.why]));
      const focused = [...tracks.children].indexOf(document.activeElement);
      rows = project.sources.map((source) => ({ source, parts: partsOf(source, project.takes, project.lines, why) }));
      for (const row of rows) row.bar = bar(row);
      tracks.replaceChildren(...rows.map((r) => r.bar));
      tracks.children[focused]?.focus();
      big.replaceChildren(
        h("span", { class: "filmed" }, h("strong", {}, clock(filmed)), " filmed"),
        h("span", { class: "sep" }, ", "),
        h("span", { class: "kept-time" }, h("strong", {}, clock(cut)), " kept"));
    },
    /** Once: show everything that was filmed, then let the left-out parts fall away. */
    intro() {
      if (calm()) return;
      el.classList.add("raw");
      setTimeout(() => el.classList.remove("raw"), 1600);
    },
    at(where) {
      el.querySelector(".part.now")?.classList.remove("now");
      const row = where && rows.find((r) => r.source.id === where.sourceId);
      if (!row) return playhead.remove();
      if (playhead.parentNode !== row.bar) row.bar.append(playhead);
      const part = row.parts.findIndex((p) => where.at < p.end - 0.001);
      if (row.parts[part]?.kind === "kept") row.bar.children[part].classList.add("now");
      playhead.style.left = `${(where.at / row.source.seconds) * 100}%`;
      cursor = { row: rows.indexOf(row), at: where.at };
      row.bar.setAttribute("aria-valuenow", String(Math.round(where.at)));
      row.bar.setAttribute("aria-valuetext", describe(row, where.at));
    },
  };
}
