// Plays the finished cut straight from the footage. A second video waits at the start of the next
// clip, so the jump between clips has no blank picture.
import { h, icon, clock, announce } from "./dom.js";

export function createPlayer({ urlOf, onclip, ontime }) {
  const videos = [0, 1].map(() => {
    const v = h("video", { playsinline: true, preload: "auto", "aria-hidden": "true", tabindex: "-1" });
    v.muted = true;
    return v;
  });
  let front = 0;
  let clips = [];
  let index = 0;
  let playing = false;
  let rate = 1;
  let raw = null; // { sourceId, start, end, note } while a left-out stretch is shown
  let frame = 0;

  const badge = h("p", { class: "badge" }, "Signer is an AI avatar");
  const caption = h("p", { class: "caption" });
  const where = h("p", { class: "where" });
  const playButton = h("button", { type: "button", class: "play", onclick: () => toggle() });
  const time = h("span", { class: "time" });
  const scrub = h("input", { type: "range", class: "scrub", min: "0", step: "0.01", value: "0", "aria-label": "Position in your video", oninput: () => seek(Number(scrub.value)) });
  const speed = h("select", { "aria-label": "Speed", onchange: () => { rate = Number(speed.value); videos.forEach((v) => (v.playbackRate = rate)); } },
    ...[0.5, 0.75, 1, 1.5].map((r) => h("option", { value: r, selected: r === 1 }, `${r}×`)));
  const back = h("button", { type: "button", class: "quiet back", onclick: () => { raw = null; go(index, 0); playButton.focus(); } }, "Back to your video");
  const screen = h("div", { class: "screen", onclick: () => toggle() }, ...videos, badge);
  const el = h("section", { class: "player", "aria-label": "Player" },
    screen,
    h("div", { class: "under" }, where, caption, back),
    h("div", { class: "controls" },
      h("button", { type: "button", class: "square", "aria-label": "Previous line", onclick: () => step(-1) }, icon("prev")),
      playButton,
      h("button", { type: "button", class: "square", "aria-label": "Next line", onclick: () => step(1) }, icon("next")),
      scrub,
      time,
      speed));

  const current = () => raw ?? clips[index];
  const lengthOf = (c) => c.end - c.start;
  const before = (i) => clips.slice(0, i).reduce((sum, c) => sum + lengthOf(c), 0);
  const total = () => before(clips.length);

  function load(video, clip, at = 0) {
    const url = urlOf(clip.sourceId);
    if (video.getAttribute("src") !== url) video.src = url;
    video.playbackRate = rate;
    video.currentTime = clip.start + at;
  }

  function show(i) {
    front = i;
    videos.forEach((v, n) => v.classList.toggle("front", n === front));
  }

  function standBy() {
    const next = raw ? null : clips[index + 1];
    const spare = videos[1 - front];
    spare.pause();
    if (next) load(spare, next);
  }

  function describe() {
    const clip = current();
    el.dataset.index = raw ? "raw" : String(index);
    el.dataset.playing = String(playing);
    badge.hidden = !clip?.sourceId.startsWith("sample");
    back.hidden = !raw;
    // The line number is for screen readers; on screen the marked row says it.
    where.classList.toggle("visually-hidden", Boolean(clip) && !raw);
    if (!clip) {
      caption.textContent = "";
      where.textContent = "No lines in your video yet.";
    } else if (raw) {
      caption.textContent = "";
      where.textContent = raw.note;
    } else {
      where.textContent = `Line ${index + 1} of ${clips.length}`;
      caption.textContent = clip.caption || "No caption yet for this line.";
      caption.classList.toggle("empty", !clip.caption);
    }
    if (raw) caption.textContent = "";
    playButton.replaceChildren(icon(playing ? "pause" : "play"), h("span", {}, playing ? "Pause" : "Play"));
    onclip(raw ? null : clip?.lineId ?? null);
    moved();
  }

  function moved() {
    const clip = current();
    const at = clip ? Math.min(Math.max(videos[front].currentTime - clip.start, 0), lengthOf(clip)) : 0;
    const now = raw ? at : before(index) + at;
    const all = raw ? lengthOf(raw) : total();
    scrub.max = String(all);
    scrub.value = String(now);
    scrub.style.setProperty("--done", `${all ? (now / all) * 100 : 0}%`);
    scrub.setAttribute("aria-valuetext", `${clock(now)} of ${clock(all)}`);
    time.textContent = `${clock(now)} / ${clock(all)}`;
    ontime(clip ? { sourceId: clip.sourceId, at: clip.start + at } : null);
  }

  function tick() {
    const clip = current();
    const video = videos[front];
    if (!playing || !clip) { frame = 0; return; }
    if (!video.seeking && (video.currentTime >= clip.end - 0.025 || video.ended)) advance();
    else moved();
    frame = requestAnimationFrame(tick);
  }

  function advance() {
    if (raw || index >= clips.length - 1) return finish();
    index += 1;
    const old = videos[front];
    show(1 - front);
    videos[front].play().catch(() => {});
    old.pause();
    standBy();
    describe();
  }

  function finish() {
    videos[front].pause();
    playing = false;
    el.dataset.ended = "true";
    describe();
  }

  function go(i, at = 0) {
    delete el.dataset.ended;
    index = Math.min(Math.max(i, 0), Math.max(clips.length - 1, 0));
    const clip = current();
    if (clip) {
      load(videos[front], clip, at);
      if (playing) videos[front].play().catch(() => {});
      else videos[front].pause();
      standBy();
    }
    describe();
  }

  function play() {
    if (!current()) return;
    if (el.dataset.ended) { delete el.dataset.ended; if (raw) load(videos[front], raw); else go(0); }
    playing = true;
    videos[front].play().catch(() => {});
    frame ||= requestAnimationFrame(tick);
    describe();
  }

  function pause() {
    playing = false;
    videos.forEach((v) => v.pause());
    describe();
  }

  const toggle = () => (playing ? pause() : play());

  function step(by) {
    raw = null;
    go(index + by);
    announce(`Line ${index + 1}`);
  }

  function seek(seconds) {
    delete el.dataset.ended;
    if (raw) { videos[front].currentTime = raw.start + seconds; return moved(); }
    let i = 0;
    let left = seconds;
    while (i < clips.length - 1 && left >= lengthOf(clips[i])) left -= lengthOf(clips[i++]);
    go(i, left);
  }

  videos.forEach((v) => v.addEventListener("seeked", () => v === videos[front] && !playing && moved()));
  show(0);

  return {
    el,
    toggle,
    pause,
    /** The finished cut changed: stay on the same line if it is still there. */
    setClips(next) {
      const line = clips[index]?.lineId;
      const old = clips[index];
      clips = next;
      raw = null;
      // With nothing left to show, no picture from before may stay up.
      if (!clips.length) {
        playing = false;
        index = 0;
        videos.forEach((v) => { v.pause(); v.removeAttribute("src"); v.load(); });
        return describe();
      }
      const found = clips.findIndex((c) => c.lineId === line);
      const i = found >= 0 ? found : Math.min(index, Math.max(clips.length - 1, 0));
      const same = found >= 0 && old && clips[i].start === old.start && clips[i].end === old.end && videos[front].getAttribute("src") === urlOf(clips[i].sourceId);
      if (same) { index = i; standBy(); describe(); }
      else { playing = false; videos.forEach((v) => v.pause()); go(i); }
    },
    /** Everything that was filmed, before any cutting. */
    playRaw(sourceId, seconds) {
      raw = { sourceId, start: 0, end: seconds, note: "The raw footage, as filmed" };
      playing = true;
      delete el.dataset.ended;
      load(videos[front], raw);
      standBy();
      play();
    },
    playCut() {
      raw = null;
      playing = true;
      go(0);
      play();
    },
    playLine(lineId) {
      const i = clips.findIndex((c) => c.lineId === lineId);
      if (i < 0) return;
      raw = null;
      playing = true;
      go(i);
      play();
    },
    /** Jump to a moment of the footage, whether or not it is in the video. */
    jump(sourceId, at, stretch) {
      const i = clips.findIndex((c) => c.sourceId === sourceId && at >= c.start && at < c.end);
      if (i >= 0) { raw = null; return go(i, at - clips[i].start); }
      raw = { sourceId, start: stretch.start, end: stretch.end, note: stretch.note };
      go(index, at - stretch.start);
    },
  };
}
