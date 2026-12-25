// What opens under a row (its takes, or trimming) and the list of what was left out.
import { h, clock, count } from "./dom.js";
import { clipView } from "./clip.js";
import { WHY } from "./strip.js";

const seconds = (take) => `${(take.end - take.start).toFixed(1)} s`;

export function takesPanel({ urlOf, takes, chosen, on, lineId, number }) {
  return h("ul", { class: "takes" }, takes.map((take, i) => {
    const used = take.id === chosen;
    // Looking at a take must not change the video: only the button below does.
    const view = clipView({ label: `Watch take ${i + 1} of line ${number}`, auto: true, onpick: () => view.play() });
    view.show(urlOf(take.sourceId), take.start, take.end);
    return h("li", { class: used ? "take used" : "take" },
      view.el,
      h("p", { class: "take-name" }, h("strong", {}, `Take ${i + 1}`), ` ${seconds(take)}${take.complete ? "" : ", maybe unfinished"}`),
      take.read ? h("p", { class: "guess" }, h("span", {}, "Machine’s guess: "), `“${take.read}”`) : null,
      h("button", { type: "button", class: used ? "chosen" : "plain", "aria-pressed": String(used), "aria-label": `${used ? "In your video" : "Use this take"}: take ${i + 1} of line ${number}`, onclick: () => on.choose(lineId, take.id) }, used ? "In your video" : "Use this take"));
  }));
}

export function trimPanel({ urlOf, take, project, on, done }) {
  const length = project.sources.find((s) => s.id === take.sourceId).seconds;
  const low = Math.max(0, take.start - 2);
  const high = Math.min(length, take.end + 2);
  const view = clipView({ label: "Play the trimmed take", auto: true, onpick: () => view.play() });
  const values = { start: take.start, end: take.end };

  const edge = (which, name) => {
    const slider = h("input", { type: "range", min: low, max: high, step: "0.05", "aria-label": `${name} of the clip` });
    const read = h("output", {});
    const set = (value) => {
      const other = which === "start" ? values.end - 0.2 : values.start + 0.2;
      values[which] = which === "start" ? Math.min(Math.max(value, low), other) : Math.max(Math.min(value, high), other);
      show();
    };
    const commit = () => on.trim(take.id, values.start, values.end);
    const nudge = (by, label) => h("button", { type: "button", class: "square", "aria-label": `${name} ${label}`, onclick: () => { set(values[which] + by); commit(); } }, by < 0 ? "−" : "+");
    slider.addEventListener("input", () => set(Number(slider.value)));
    slider.addEventListener("change", commit);
    const show = () => {
      slider.value = values[which];
      read.textContent = `${clock(values[which])}.${Math.floor((values[which] % 1) * 10)}`;
      slider.setAttribute("aria-valuetext", `${values[which].toFixed(2)} seconds`);
      view.show(urlOf(take.sourceId), values.start, values.end);
    };
    return { el: h("div", { class: "edge" }, h("span", {}, name), read, nudge(-0.1, "earlier"), slider, nudge(0.1, "later")), show };
  };

  const start = edge("start", "Start");
  const end = edge("end", "End");
  start.show();
  end.show();
  return {
    el: h("div", { class: "trim" }, view.el, h("div", { class: "edges" }, start.el, end.el, h("button", { type: "button", class: "plain", onclick: done }, "Done trimming"))),
    update(next) {
      values.start = next.start;
      values.end = next.end;
      start.show();
      end.show();
    },
  };
}

export function createLeftOut({ urlOf, on }) {
  const list = h("ul", { class: "takes" });
  const total = h("p", { class: "summary" });
  const el = h("section", { class: "left-out", id: "left-out", "aria-label": "Left out" },
    h("div", { class: "page-head" }, h("h2", {}, "Left out"), total),
    list);
  const cards = new Map();

  return {
    el,
    update(leftOut) {
      const alive = new Set(leftOut.map((x) => x.take.id));
      for (const [id, card] of cards) if (!alive.has(id)) { card.el.remove(); cards.delete(id); }
      [...leftOut].sort((a, b) => a.take.start - b.take.start).forEach(({ take, why }, i) => {
        if (!cards.has(take.id)) {
          const view = clipView({ label: "Play this part", auto: true, onpick: () => on.show(take.sourceId, take.start) });
          const reason = h("strong", {});
          const back = h("button", { type: "button", class: "plain", onclick: () => on.putBack(take.id) }, "Put back");
          const card = h("li", { class: "take" }, view.el,
            h("p", { class: "take-name" }, reason, ` ${seconds(take)}`),
            take.read ? h("p", { class: "guess" }, h("span", {}, "Machine’s guess: "), `“${take.read}”`) : null,
            back);
          cards.set(take.id, { el: card, view, reason, back });
        }
        const card = cards.get(take.id);
        card.view.el.setAttribute("aria-label", `Play the left-out part at ${clock(take.start)}`);
        card.view.show(urlOf(take.sourceId), take.start, take.end);
        card.reason.textContent = WHY[why] ?? why;
        card.back.setAttribute("aria-label", `Put back the part at ${clock(take.start)}`);
        if (list.children[i] !== card.el) list.insertBefore(card.el, list.children[i] ?? null);
      });
      total.textContent = leftOut.length ? `${count(leftOut.length, "part")}. Nothing is deleted.` : "Nothing is left out.";
    },
  };
}
