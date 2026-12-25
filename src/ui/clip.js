// A short looping view of one stretch of footage. Still until asked to move.
import { h, calm } from "./dom.js";

const moving = new Set();
let frame = 0;

function tick() {
  for (const view of moving) {
    const { video, start, end } = view;
    if (!video.isConnected) { moving.delete(view); video.pause(); continue; }
    if (video.currentTime >= end - 0.03 || video.currentTime < start - 0.1 || video.ended) {
      video.currentTime = start;
      video.play().catch(() => {});
    }
  }
  frame = moving.size ? requestAnimationFrame(tick) : 0;
}

/** `auto` loops while on screen (unless motion is turned down); otherwise it loops on hover and focus. */
export function clipView({ label, onpick, auto = false }) {
  const video = h("video", { muted: true, playsinline: true, preload: "auto", tabindex: "-1", "aria-hidden": "true" });
  video.muted = true;
  const el = h("button", { type: "button", class: "clip", "aria-label": label, onclick: () => onpick?.() }, video);
  const view = { el, video, start: 0, end: 0 };
  const still = () => view.start + (view.end - view.start) * 0.5;

  const play = () => {
    if (moving.has(view)) return;
    moving.add(view);
    video.currentTime = view.start;
    video.play().catch(() => {});
    frame ||= requestAnimationFrame(tick);
  };
  const stop = () => {
    if (!moving.delete(view)) return;
    video.pause();
    video.currentTime = still();
  };

  const loops = auto && !calm();
  if (loops) new IntersectionObserver(([e]) => (e.isIntersecting ? play() : stop())).observe(el);
  else {
    el.addEventListener("pointerenter", play);
    el.addEventListener("pointerleave", stop);
    el.addEventListener("focus", play);
    el.addEventListener("blur", stop);
  }

  // A long recording has many of these, so each one loads only when it is near the screen.
  let wanted = "";
  let near = false;
  const load = () => {
    if (!near || video.getAttribute("src") === wanted) return;
    video.src = wanted;
    video.currentTime = moving.has(view) ? view.start : still();
    if (moving.has(view)) video.play().catch(() => {});
  };
  new IntersectionObserver(([e]) => { near = e.isIntersecting; load(); }, { rootMargin: "600px" }).observe(el);

  view.show = (url, start, end) => {
    const fresh = wanted !== url;
    if (!fresh && view.start === start && view.end === end) return;
    wanted = url;
    view.start = start;
    view.end = end;
    if (video.getAttribute("src") === url) video.currentTime = moving.has(view) ? start : still();
    else load();
  };
  view.play = play;
  return view;
}
