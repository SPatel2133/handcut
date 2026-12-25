// The three things that need their own window: new footage, export, and going back to the sample.
import { h, clock, count, download } from "./dom.js";
import { measure, readSigning, canRead } from "../read.js";
import { openCamera } from "../record.js";
import { findClips } from "../cuts.js";
import { toClips, lengths } from "../project.js";
import { exportVideo, toSRT, toVTT } from "../export.js";

/** A dialog that is built when opened and thrown away when closed. `cleanup` runs on every way out. */
function dialog(title, build) {
  const cleanups = [];
  const body = h("div", { class: "dialog-body" });
  const el = h("dialog", { "aria-labelledby": "dialog-title" },
    h("div", { class: "dialog-head" }, h("h2", { id: "dialog-title" }, title), h("button", { type: "button", class: "quiet", onclick: () => el.close() }, "Close")),
    body);
  el.addEventListener("close", () => { cleanups.forEach((f) => f()); el.remove(); });
  document.body.append(el);
  build(body, () => el.close(), (f) => cleanups.push(f));
  el.showModal();
}

const bar = () => h("progress", { max: "1" });

const offline = () => [
  h("p", { class: "lead" }, "This page only has the sample. It can’t read your video."),
  h("p", {}, "To use your own video, run Handcut on your computer with your own Sign-Speak key:"),
  h("pre", {}, h("code", {}, "export SIGN_SPEAK_API_KEY=your-key\nnpm start")),
  h("p", { class: "soft" }, "Run both in the Handcut folder, then open the address it prints."),
];

// Footage that was filmed or added here may have no other copy.
// The list is read from storage, so it fills in after the window is already open.
function footageDownloads(listing) {
  const box = h("div", { class: "text-files", hidden: true }, h("p", {}, "Footage kept in this browser"));
  listing.then((own) => {
    box.hidden = !own.length;
    box.append(...own.map(({ file, name }) => h("button", { type: "button", class: "plain", onclick: () => download(file, name) }, own.length > 1 ? `Download ${name}` : "Download the footage")));
  });
  return box;
}

// Measure on this computer, have Sign-Speak read it, then cut.
async function process(file, stage, signal) {
  stage(0, "Looking at the pictures, on this computer", 0);
  const seen = await measure(file, { signal, onProgress: (share) => stage(0, "Looking at the pictures, on this computer", share) });
  const words = { copying: "Making a small copy, on this computer", sending: "Sending the copy to Sign-Speak", reading: "Sign-Speak is reading the signing" };
  const segments = await readSigning(file, { signal, onProgress: (name, share) => stage(name === "copying" ? 1 : name === "sending" ? 2 : 3, words[name], name === "copying" || share === 1 ? share : null) });
  stage(4, "Finding the takes", null);
  const clips = findClips({ motion: seen.motion, fps: seen.fps, seconds: seen.seconds, segments });
  if (!clips.length) throw new Error("No signing was found in this video.");
  return { seconds: seen.seconds, clips, silent: !segments.length };
}

// Choose or film a video, then wait while it is read. `done` gets the file and what was found in it.
function footageForm(body, onCleanup, { extra = [], done }) {
  const control = new AbortController();
  let camera;
  onCleanup(() => { control.abort(new DOMException("Stopped", "AbortError")); camera?.close(); });

  const error = h("p", { class: "error", role: "alert" });
  const input = h("input", { type: "file", accept: "video/*", id: "footage-file", class: "visually-hidden", onchange: () => input.files[0] && run(input.files[0]) });
  const rescue = h("div", { class: "row-of" });
  const drop = h("label", { class: "drop", for: "footage-file" }, h("strong", {}, "Drop a video here"), h("span", {}, "or choose a file"));
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("over");
    if (e.dataTransfer.files.length > 1) error.textContent = "Drop one video at a time.";
    else if (e.dataTransfer.files[0]) run(e.dataTransfer.files[0]);
  });

  const video = h("video", { class: "camera", muted: true, playsinline: true });
  const counting = h("p", { class: "counting", role: "status" });
  const shoot = h("button", { type: "button", class: "primary" }, "Start recording");
  const filming = h("div", { class: "filming", hidden: true }, video, counting, shoot);
  const useCamera = h("button", { type: "button", class: "plain", onclick: async () => {
    error.textContent = "";
    try {
      camera = await openCamera(video);
      filming.hidden = false;
      useCamera.hidden = drop.hidden = true;
      shoot.focus();
    } catch (e) { error.textContent = e.message; }
  } }, "Film with the camera");

  let recording;
  shoot.addEventListener("click", async () => {
    try {
      shoot.disabled = true;
      if (!recording) {
        recording = await camera.record({ seconds: 3, onCount: (n) => (counting.textContent = n ? `Starting in ${n}` : "Recording") });
        shoot.textContent = "Stop recording";
        shoot.disabled = false;
      } else {
        counting.textContent = "Saving the recording";
        const file = await recording.stop();
        camera.close();
        run(file, true);
      }
    } catch (e) {
      if (!control.signal.aborted) { error.textContent = e.message; shoot.disabled = false; recording = null; }
    }
  });

  const choose = h("div", { class: "choose" }, ...extra,
    h("p", { class: "consent" }, "Everybody in the video must have agreed. A copy goes to Sign-Speak to be read."),
    input, drop, useCamera, filming);
  const progress = bar();
  const label = h("p", { class: "stage", role: "status" });
  const step = h("p", { class: "soft" });
  const waiting = h("div", { class: "waiting", hidden: true }, step, label, progress, h("p", { class: "soft" }, "Close this window to stop."));
  body.replaceChildren(choose, waiting, error, rescue);

  async function run(file, filmed = false) {
    error.textContent = "";
    rescue.replaceChildren();
    // Leaving now would lose the reading, and what it cost.
    const stay = (e) => { e.preventDefault(); e.returnValue = ""; };
    addEventListener("beforeunload", stay);
    choose.hidden = true;
    waiting.hidden = false;
    try {
      const found = await process(file, (n, text, share) => {
        step.textContent = `Step ${n + 1} of 5`;
        if (label.textContent !== text) label.textContent = text;
        if (share == null) progress.removeAttribute("value");
        else progress.value = share;
      }, control.signal);
      await done(file, found);
    } catch (e) {
      if (control.signal.aborted) return;
      error.textContent = e.message;
      // A recording exists nowhere else yet.
      if (filmed) rescue.replaceChildren(h("button", { type: "button", class: "plain", onclick: () => download(file, file.name) }, "Download the recording"));
      choose.hidden = false;
      waiting.hidden = true;
      filming.hidden = true;
      useCamera.hidden = drop.hidden = false;
      input.value = "";
      recording = null;
      shoot.disabled = false;
      shoot.textContent = "Start recording";
      counting.textContent = "";
    } finally {
      removeEventListener("beforeunload", stay);
    }
  }
}

function sampleList({ samples, own, current, pick }, close) {
  const entry = (slot, name, note) => h("li", {}, h("button", { type: "button", class: "sample", "aria-current": slot === current ? "true" : null, onclick: () => { close(); pick(slot); } },
    h("strong", {}, name), h("span", { class: "soft" }, note)));
  return h("ul", { class: "samples" },
    own ? entry("mine", own, "Your video, saved in this browser") : null,
    samples.map((s) => entry(s.slot, s.name, `Sample: ${s.lines} lines, ${s.takes} takes`)));
}

export function samplesDialog(choice) {
  dialog("Open a sample", (body, close) => {
    body.replaceChildren(
      h("p", { class: "soft" }, "Each sample is one recording, signed by an AI avatar with mistakes on purpose. Sign-Speak read them beforehand."),
      sampleList(choice, close));
  });
}

export function newDialog({ start, choice, own }) {
  dialog("New video", async (body, close, onCleanup) => {
    const open = () => [h("h3", {}, "Or open a sample"), sampleList(choice, close)];
    if (!(await canRead())) return body.replaceChildren(...offline(), ...open());
    const script = h("textarea", { id: "new-script", rows: "6", placeholder: "One line of your video on each line" });
    footageForm(body, onCleanup, {
      extra: [
        h("label", { class: "field", for: "new-script" }, h("strong", {}, "Your script"), h("span", { class: "soft" }, "Optional. Without it, the reader’s guess makes the lines.")),
        script,
        h("p", { class: "soft" }, "The new video replaces your last one in this browser."),
        footageDownloads(own),
      ],
      done: async (file, found) => {
        const lines = script.value.split("\n").map((l) => l.trim()).filter(Boolean);
        await start({ file, script: lines.length ? lines : null, ...found });
        close();
      },
    });
    body.append(...open());
  });
}

export function signAgainDialog({ text, number, add }) {
  dialog(`Sign line ${number} again`, async (body, close, onCleanup) => {
    if (!(await canRead())) return body.replaceChildren(...offline());
    footageForm(body, onCleanup, {
      extra: [h("blockquote", {}, text)],
      done: async (file, found) => { await add(file, found); close(); },
    });
  });
}

export function exportDialog({ project, footage, own }) {
  dialog("Export", (body, close, onCleanup) => {
    const clips = toClips(project);
    const name = project.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "video";
    const unchecked = clips.filter((c) => !c.caption).length;
    const missing = project.lines.length - clips.length;
    const control = new AbortController();
    onCleanup(() => control.abort(new DOMException("Stopped", "AbortError")));

    const option = (value, title, note, checked) => h("label", { class: "option" },
      h("input", { type: "radio", name: "captions", value, checked }),
      h("span", {}, h("strong", {}, title), h("span", { class: "soft" }, note)));
    const progress = bar();
    progress.hidden = true;
    const status = h("p", { class: "stage", role: "status" });
    const make = h("button", { type: "button", class: "primary", disabled: !clips.length }, "Make MP4");
    const text = (kind, write, type) => h("button", { type: "button", class: "plain", disabled: !clips.length, onclick: () => download(new Blob([write(clips)], { type }), `${name}.${kind}`) }, `Download ${kind.toUpperCase()}`);
    const choices = h("fieldset", {}, h("legend", {}, "Captions in the MP4"),
      option("below", "Below the picture", "Hands stay clear.", true),
      option("burned", "Over the picture", "Can cover hands.", false),
      option("none", "No captions", "Picture only.", false));

    make.addEventListener("click", async () => {
      make.disabled = choices.disabled = true;
      progress.hidden = false;
      status.textContent = "Making the video on this computer";
      let silent = false;
      try {
        const captions = choices.querySelector("input:checked").value;
        const blob = await exportVideo(footage, clips, { captions, signal: control.signal, onProgress: (s) => (progress.value = s), onSoundDropped: () => (silent = true) });
        download(blob, `${name}.mp4`);
        status.textContent = silent ? "Done. The MP4 is in your downloads, without sound." : "Done. The MP4 is in your downloads.";
      } catch (e) {
        if (control.signal.aborted) return;
        status.textContent = e.message;
      }
      progress.hidden = true;
      make.disabled = choices.disabled = false;
    });

    body.replaceChildren(
      h("p", { class: "lead" }, `${count(clips.length, "line")}, ${clock(lengths(project).cut)}`),
      missing ? h("p", { class: "warn" }, `${count(missing, "line has", "lines have")} no take. ${missing === 1 ? "It is" : "They are"} not in the video.`) : "",
      unchecked ? h("p", { class: "warn" }, `${count(unchecked, "line has", "lines have")} no checked caption. ${unchecked === 1 ? "It" : "They"} will have none.`) : "",
      choices,
      make, progress, status,
      h("div", { class: "text-files" }, h("p", {}, "Captions as a text file"), text("srt", toSRT, "application/x-subrip"), text("vtt", toVTT, "text/vtt")),
      footageDownloads(own));
  });
}

export function resetDialog({ reset, own }) {
  dialog("Go back to the sample?", (body, close) => {
    body.replaceChildren(
      h("p", {}, "This removes everything Handcut saved in this browser: your own video, and your changes to every sample. Files you exported stay."),
      footageDownloads(own),
      h("div", { class: "row-of" },
        h("button", { type: "button", class: "primary", onclick: async () => { close(); await reset(); } }, "Reset to the sample"),
        h("button", { type: "button", class: "plain", onclick: close }, "Cancel")));
  });
}
