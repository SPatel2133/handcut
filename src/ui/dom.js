export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v;
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

const svg = (d, fill = false) => `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" fill="${fill ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

const ICONS = {
  play: svg('<path d="M6 4l10 6-10 6z"/>', true),
  pause: svg('<path d="M5 4h3v12H5zM12 4h3v12h-3z"/>', true),
  prev: svg('<path d="M5 4v12M15 5l-7 5 7 5z"/>'),
  next: svg('<path d="M15 4v12M5 5l7 5-7 5z"/>'),
  undo: svg('<path d="M7 4L3 8l4 4M3 8h9a5 5 0 010 10H9"/>'),
  redo: svg('<path d="M13 4l4 4-4 4M17 8H8a5 5 0 000 10h3"/>'),
  grip: svg('<path d="M7 5h.01M13 5h.01M7 10h.01M13 10h.01M7 15h.01M13 15h.01" stroke-width="2.6"/>'),
  noTake: svg('<circle cx="10" cy="10" r="6.5"/>'),
  unfinished: svg('<path d="M10 3.5l7 12.5H3z"/>'),
  unsure: svg('<path d="M10 3l7 7-7 7-7-7z"/>'),
  unchecked: svg('<path d="M4 4h12v12H4z"/>'),
};

export function icon(name) {
  const span = h("span", { class: "icon", html: ICONS[name] });
  return span;
}

export const clock = (seconds) => {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function announce(text) {
  const live = document.getElementById("live");
  live.textContent = "";
  requestAnimationFrame(() => { live.textContent = text; });
}

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
