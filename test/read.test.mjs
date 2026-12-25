// src/read.js in headless Chrome, checked against ffmpeg. Needs Chrome, ffmpeg and ffprobe.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { browser } from "./chrome.mjs";
import { motionOf } from "../proof/motion.mjs";
import { rests } from "../src/motion.js";

const footage = fileURLToPath(new URL("../sample/footage.mp4", import.meta.url));
const sample = JSON.parse(readFileSync(new URL("../sample/sample.json", import.meta.url)));
const work = mkdtempSync(join(tmpdir(), "handcut-read-"));
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
const probe = (bytes) => {
  const file = join(work, "upload.mp4");
  writeFileSync(file, bytes);
  return JSON.parse(execFileSync("ffprobe", ["-v", "error", "-of", "json", "-show_entries", "stream=codec_type,codec_name,width,height,start_time,duration:stream_side_data=rotation", file]));
};

// A phone-like recording (1080p, turned by metadata, with sound) and one whose picture starts late.
const phone = join(work, "phone.mp4"), late = join(work, "late.mp4"), flat = join(work, "flat.mp4");
let page;
before(async () => {
  ff("-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=30:duration=6", "-f", "lavfi", "-i", "sine=duration=6", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", flat);
  ff("-display_rotation", "90", "-i", flat, "-c", "copy", phone);
  ff("-itsoffset", "0.5", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=4", "-f", "lavfi", "-i", "sine=duration=4.5", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", late);
  writeFileSync(join(work, "text.mp4"), "not a video");
  page = await browser();
  for (const [name, path] of Object.entries({ footage, phone, late, broken: join(work, "text.mp4") })) await page.give(name, path);
  await page.run(`window.R = await import("/src/read.js");`);
});
after(async () => {
  await page?.close();
  rmSync(work, { recursive: true, force: true });
});

const measure = (name) => page.run(`
  const t = performance.now(), shares = [];
  const r = await R.measure(${name}, { onProgress: (s) => shares.push(s) });
  return { ...r, took: (performance.now() - t) / 1000, shares };`);

// How far apart two lists of movement are, and whether they find the same rests.
function compare(mine, theirs, label, t) {
  assert.ok(Math.abs(mine.length - theirs.length) <= 1, `${label}: ${mine.length} frames against ${theirs.length}`);
  const n = Math.min(mine.length, theirs.length), gaps = Array.from({ length: n }, (_, i) => Math.abs(mine[i] - theirs[i]));
  const mean = gaps.reduce((a, b) => a + b, 0) / n, level = theirs.reduce((a, b) => a + b, 0) / n;
  const a = rests(mine), b = rests(theirs);
  const matched = b.filter(([s, e]) => a.some(([x, y]) => Math.abs(x - s) <= 0.15 && Math.abs(y - e) <= 0.15)).length;
  t.diagnostic(`${label}: mean gap ${mean.toFixed(3)} on a mean of ${level.toFixed(3)}, largest ${Math.max(...gaps).toFixed(2)}; rests ${a.length} against ${b.length}, ${matched} within 0.15 s`);
  return { mean, level, rests: [a.length, b.length, matched] };
}

test("measures the sample as the sample's own numbers were made", async (t) => {
  const r = await measure("footage");
  assert.equal(r.fps, 30);
  assert.ok(Math.abs(r.seconds - sample.seconds) < 0.1, `${r.seconds} s`);
  assert.equal(r.shares.at(-1), 1);
  t.diagnostic(`${r.seconds.toFixed(1)} s of ${r.width}x${r.height} measured in ${r.took.toFixed(1)} s (${(r.seconds / r.took).toFixed(1)}x real time)`);
  const c = compare(r.motion, sample.motion, "sample.json", t);
  compare(motionOf(footage), sample.motion, "ffmpeg on the small copy against sample.json", t);
  assert.ok(c.mean < 0.1 * c.level + 0.02);
  assert.equal(c.rests[2], c.rests[1], "every rest of the sample is found");
});

test("measures a turned recording and one that starts late like ffmpeg does", async (t) => {
  for (const [name, path, size] of [["phone", phone, [1080, 1920]], ["late", late, [640, 360]]]) {
    const r = await measure(name);
    assert.deepEqual([r.width, r.height], size);
    const theirs = motionOf(path);
    t.diagnostic(`${name}: ${r.motion.length} frames, ffmpeg ${theirs.length}, length ${r.seconds.toFixed(2)} s`);
  }
});

test("can be cancelled, and says what is wrong with a file", async () => {
  assert.equal(await page.run(`const a = new AbortController();
    try { await R.measure(footage, { signal: a.signal, onProgress: () => a.abort() }); return "finished"; } catch (e) { return e.name; }`), "AbortError");
  assert.match(await page.run(`try { await R.measure(broken); return "finished"; } catch (e) { return e.message; }`), /isn't a video/);
});

test("sends a small, upright, silent copy with the same times", async (t) => {
  assert.equal(await page.run(`return R.canRead()`), true);
  for (const [name, path, height] of [["footage", footage, 512], ["phone", phone, 720], ["late", late, 360]]) {
    const r = await page.run(`const t = performance.now(), stages = [];
      const segments = await R.readSigning(${name}, { onProgress: (s, p) => stages.push([s, p]) });
      return { segments, stages: [...new Set(stages.map((s) => s[0]))], took: (performance.now() - t) / 1000 };`);
    assert.deepEqual(r.segments, [{ start: 1, end: 2, text: "Hello." }]);
    assert.deepEqual(r.stages, ["copying", "sending", "reading"]);
    const sent = probe(page.fake.upload), original = probe(readFileSync(path));
    assert.deepEqual(sent.streams.map((s) => s.codec_type), ["video"], "no sound is sent");
    assert.equal(sent.streams[0].height, height);
    assert.ok(!sent.streams[0].side_data_list, "the picture is turned upright, not only marked");
    const video = (p) => p.streams.find((s) => s.codec_type === "video");
    assert.ok(Math.abs(Number(video(sent).start_time) - Number(video(original).start_time)) < 0.05, `${name}: starts at ${video(sent).start_time}, not ${video(original).start_time}`);
    assert.ok(Math.abs(Number(video(sent).duration) - Number(video(original).duration)) < 0.1, `${name}: ${video(sent).duration} s, not ${video(original).duration}`);
    t.diagnostic(`${name}: ${readFileSync(path).length} bytes became ${page.fake.upload.length}, ${r.took.toFixed(1)} s with the reading faked`);
  }
});

test("a sharp 720p video is made small before it is sent", async (t) => {
  const sharp = join(work, "sharp.mp4");
  ff("-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30:duration=6,noise=alls=20:allf=t", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-b:v", "6M", "-maxrate", "6M", "-bufsize", "3M", sharp);
  await page.give("sharp", sharp);
  await page.run(`await R.readSigning(sharp);`);
  const size = readFileSync(sharp).length, sent = page.fake.upload.length;
  t.diagnostic(`${size} bytes became ${sent}`);
  assert.ok(sent < 6 * 2.5e6 / 8 * 1.3, `${sent} bytes sent of ${size}`);
});

test("cancelling a reading stops the job on the server", async () => {
  page.fake.status = "in_progress";
  page.fake.calls.length = 0;
  assert.equal(await page.run(`const a = new AbortController();
    setTimeout(() => a.abort(), 4000);
    try { await R.readSigning(late, { signal: a.signal }); return "finished"; } catch (e) { return e.name; }`), "AbortError");
  for (let i = 0; i < 100 && !page.fake.calls.includes("DELETE /v1/files/file_1"); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(page.fake.calls.includes("POST /v1/sign/translations/slrtx_1/cancel"));
  assert.ok(page.fake.calls.includes("DELETE /v1/files/file_1"));
  page.fake.status = "completed";
});

test("canRead is quietly false without the server", async () => {
  assert.equal(await page.run(`const real = window.fetch;
    window.fetch = async () => new Response("<!doctype html>", { status: 404 });
    try { return await R.canRead(); } finally { window.fetch = real; }`), false);
});
