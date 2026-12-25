// src/record.js in headless Chrome with a pretend camera that plays a file. No real camera is used.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browser } from "./chrome.mjs";

const work = mkdtempSync(join(tmpdir(), "handcut-record-"));
let page;
before(async () => {
  const camera = join(work, "camera.y4m");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30:duration=10", "-pix_fmt", "yuv420p", camera]);
  page = await browser(["--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${camera}`, "--use-fake-ui-for-media-stream"]);
  await page.run(`window.C = await import("/src/record.js");
    window.R = await import("/src/read.js");
    window.X = await import("/src/export.js");
    window.wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
    window.video = document.body.appendChild(document.createElement("video"));
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.streams = [];
    navigator.mediaDevices.getUserMedia = async (c) => { const s = await real(c); streams.push(s); return s; };
    window.live = () => streams.flatMap((s) => s.getTracks()).filter((t) => t.readyState === "live").length;`);
});
after(async () => {
  await page?.close();
  rmSync(work, { recursive: true, force: true });
});

test("records a file that has a length, can be searched, measured and cut", async (t) => {
  for (const only of [null, "video/webm;codecs=vp9", "video/webm;codecs=vp8"]) {
    const r = await page.run(`const real = MediaRecorder.isTypeSupported;
      if (${JSON.stringify(only)}) MediaRecorder.isTypeSupported = (t) => t === ${JSON.stringify(only)};
      try {
        const camera = await C.openCamera(video), counts = [], began = performance.now();
        const take = await camera.record({ seconds: 2, onCount: (n) => counts.push(n) });
        const counted = (performance.now() - began) / 1000;
        await wait(3);
        const [file, again] = await Promise.all([take.stop(), take.stop()]);
        camera.close();
        const player = document.createElement("video");
        player.src = URL.createObjectURL(file);
        await new Promise((ok, fail) => { player.onloadedmetadata = ok; player.onerror = () => fail(new Error("cannot play")); });
        const duration = player.duration;
        player.currentTime = 2;
        await new Promise((ok) => (player.onseeked = ok));
        const m = await R.measure(file);
        const cut = await X.exportVideo(file, [{ start: 1.5, end: 2.5, caption: "Two" }, { start: 0, end: 0.5, caption: "" }], { captions: "below" });
        const made = await R.measure(cut);
        return { counts, counted, same: file === again, name: file.name, type: file.type, size: file.size, duration, seconds: m.seconds,
          frames: m.motion.length, moving: m.motion.filter((v) => v > 0).length, width: m.width, height: m.height, cut: made.seconds, live: live() };
      } finally { MediaRecorder.isTypeSupported = real; }`);
    t.diagnostic(`${r.type}: ${r.name}, ${r.seconds.toFixed(2)} s, ${r.width}x${r.height}, ${r.size} bytes, cut ${r.cut.toFixed(2)} s`);
    assert.deepEqual(r.counts, [2, 1, 0]);
    assert.ok(r.counted > 1.9 && r.counted < 3, `counted ${r.counted} s`);
    assert.ok(r.same);
    assert.ok(Math.abs(r.duration - 3) < 0.4, `the player says ${r.duration} s`);
    assert.ok(Math.abs(r.duration - r.seconds) < 0.1);
    assert.ok(r.moving > r.frames * 0.7, `only ${r.moving} of ${r.frames} frames move`);
    assert.ok(Math.abs(r.cut - 1.5) < 0.1, `cut is ${r.cut} s`);
    assert.equal(r.live, 0, "the camera is still on");
  }
});

test("releases the camera when closed during the countdown or a recording", async () => {
  const r = await page.run(`const a = await C.openCamera(video);
    const counting = a.record({ seconds: 3 }).then(() => "recorded", (e) => e.message);
    await wait(0.3); a.close();
    const during = await counting, afterClose = await a.record({ seconds: 0 }).then(() => "recorded", (e) => e.message);
    const b = await C.openCamera(video);
    const take = await b.record({ seconds: 0 });
    const twice = await b.record({ seconds: 0 }).then(() => "recorded", (e) => e.message);
    await wait(1.5); b.close();
    const kept = (await take.stop()).size;
    return { during, afterClose, twice, kept, live: live(), shown: video.srcObject };`);
  assert.match(r.during, /closed/);
  assert.match(r.afterClose, /closed/);
  assert.match(r.twice, /already running/);
  assert.ok(r.kept > 1000, "what was filmed before closing is kept");
  assert.equal(r.live, 0);
  assert.equal(r.shown, null);
});

test("says why the camera can't be used", async () => {
  const fails = (name) => page.run(`const real = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("x", "${name}"); };
    try { await C.openCamera(video); return "opened"; } catch (e) { return e.message; } finally { navigator.mediaDevices.getUserMedia = real; }`);
  assert.match(await fails("NotAllowedError"), /not allowed/);
  assert.match(await fails("NotFoundError"), /No camera/);
  assert.match(await fails("NotReadableError"), /Another app/);
});
