// Runs src/export.js in headless Chrome on real files, then checks the saved MP4s with ffprobe and ffmpeg.
// Usage: node test/export.test.mjs   (needs Chrome, ffmpeg and ffprobe; makes its own inputs from footage.mp4 and ffmpeg)
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, createWriteStream } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import assert from "node:assert/strict";

const project = fileURLToPath(new URL("..", import.meta.url));
const work = process.env.EXPORT_TEST_DIR ?? join(tmpdir(), "export-test");
const CHROME = [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => p && existsSync(p));
const footage = process.env.FOOTAGE ?? join(project, "proof/dev/footage.mp4");
mkdirSync(work, { recursive: true });

// ---- inputs: the footage as given, a phone-like clip (portrait, AAC audio) and a landscape clip turned by rotation metadata
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
const phone = join(work, "phone.mp4"), land = join(work, "land.mp4"), rotated = join(work, "rotated.mp4");
if (!existsSync(phone)) ff("-f", "lavfi", "-i", "testsrc2=size=1080x1920:rate=30:duration=30", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=30", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", "60", "-c:a", "aac", "-b:a", "128k", "-shortest", phone);
if (!existsSync(rotated)) {
  ff("-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=25:duration=10", "-c:v", "libx264", "-pix_fmt", "yuv420p", land);
  ff("-display_rotation", "90", "-i", land, "-c", "copy", rotated);
}
const inputs = { footage, phone, rotated, land };

// ---- a tiny server for the page, the sources and the saved results (stopped when the test ends)
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (req.method === "PUT") { await pipeline(req, createWriteStream(join(work, url.pathname.slice(5)))); return res.end("ok"); }
  const name = url.pathname.slice(1);
  const path = url.pathname === "/" ? null : name.startsWith("in/") ? inputs[name.slice(3)] : join(project, name);
  if (!path) { res.setHeader("content-type", "text/html"); return res.end("<!doctype html><title>t</title>"); }
  if ((!path?.startsWith(project) && !Object.values(inputs).includes(path)) || !existsSync(path)) { res.statusCode = 404; return res.end(); }
  res.setHeader("content-type", path.endsWith(".js") || path.endsWith(".mjs") ? "text/javascript" : "video/mp4");
  res.end(readFileSync(path));
}).listen(0);
await new Promise((r) => server.on("listening", r));
const base = `http://localhost:${server.address().port}`;

// ---- headless Chrome over the DevTools protocol
const profile = mkdtempSync(join(tmpdir(), "export-chrome-"));
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--mute-audio", "about:blank"]);
let socket;
const stop = async () => { socket?.close(); server.close(); const gone = new Promise((r) => chrome.on("exit", r)); chrome.kill(); await gone; rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); };
try {
  let log = "";
  const debug = await new Promise((ok, fail) => { chrome.stderr.on("data", (d) => { log += d; const m = /ws:\/\/([\d.]+:\d+)\//.exec(log); if (m) ok(m[1]); }); setTimeout(() => fail(new Error("Chrome did not start")), 20000).unref(); });
  const target = (await (await fetch(`http://${debug}/json`)).json()).find((t) => t.type === "page");
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
  let id = 0; const waiting = new Map();
  socket.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.fail(new Error(m.error.message)) : w.ok(m.result); } };
  const send = (method, params = {}) => new Promise((ok, fail) => { waiting.set(++id, { ok, fail }); socket.send(JSON.stringify({ id, method, params })); });
  const run = async (code) => {
    const r = await send("Runtime.evaluate", { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  await send("Page.navigate", { url: `${base}/` });
  await new Promise((r) => setTimeout(r, 500));
  await run(`window.X = await import("${base}/src/export.js");
    window.load = async (n) => new File([await (await fetch("${base}/in/" + n)).blob()], n + ".mp4", { type: "video/mp4" });
    window.save = async (blob, name) => { await fetch("${base}/out/" + name, { method: "PUT", body: blob }); };`);

  // Exports in the page, saves the file, returns the seconds it took.
  const exportIn = (input, name, clips, captions) => run(`
    const t = performance.now(), c = ${JSON.stringify(clips)};
    const blob = await X.exportVideo(await load("${input}"), c, { captions: "${captions}" });
    await save(blob, "${name}");
    return { seconds: (performance.now() - t) / 1000, type: blob.type, size: blob.size };`);

  // ---- helpers on the saved files
  const probe = (file, entries) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-of", "json", "-show_entries", entries, file]).toString());
  const info = (file) => {
    const p = probe(file, "stream=codec_type,codec_name,width,height,duration,avg_frame_rate:format=duration");
    return { video: p.streams.find((s) => s.codec_type === "video"), audio: p.streams.find((s) => s.codec_type === "audio"), duration: Number(p.format.duration) };
  };
  // Read as BT.709 like a browser does: an untagged source is decoded that way by Chrome and tagged BT.709 on export.
  // Frames number `from` to `from + count - 1` (counted by index, not by time, so seeking can't blur it), as small RGB pictures.
  const W = 90, H = 160;
  const frames = (file, from, count) => {
    const raw = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `select=between(n\\,${from}\\,${from + count - 1}),scale=${W}:${H}:in_color_matrix=bt709,format=rgb24`, "-fps_mode", "passthrough", "-frames:v", String(count), "-f", "rawvideo", "-"], { maxBuffer: 2e9 });
    return Array.from({ length: raw.length / (W * H * 3) }, (_, i) => raw.subarray(i * W * H * 3, (i + 1) * W * H * 3));
  };
  const diff = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
  const fpsOf = (s) => { const [a, b] = s.avg_frame_rate.split("/").map(Number); return a / b; };

  // Every frame of the export must be the source frame it should be: closer to it than to the frames 1 and 2 either side.
  function checkFrames(sourceFile, outFile, clips, label) {
    const sfps = fpsOf(info(sourceFile).video);
    let cum = 0, worst = 0, checked = 0;
    for (const c of clips) {
      const n = Math.round((c.end - c.start) * sfps), k0 = Math.floor(c.start * sfps + 0.5), margin = Math.min(2, k0);
      const mine = frames(outFile, cum, n), src = frames(sourceFile, k0 - margin, n + margin + 2);
      assert.equal(mine.length, n, `${label}: expected ${n} frames for the clip at ${c.start}s`);
      // Mean picture difference over the clip against the source shifted by -2..+2 frames: only no shift may win.
      const sums = [0, 0, 0, 0, 0];
      for (let j = 2; j < n - 2; j++) {
        [-2, -1, 0, 1, 2].forEach((o, i) => { sums[i] += src[margin + j + o] ? diff(mine[j], src[margin + j + o]) : 0; });
        worst = Math.max(worst, diff(mine[j], src[margin + j])); checked++;
      }
      assert.equal(sums.indexOf(Math.min(...sums)), 2, `${label}: clip at ${c.start}s is shifted from source frame ${k0} (mean diff for shifts -2..+2: ${sums.map((v) => (v / (n - 4)).toFixed(2))})`);
      cum += n;
    }
    return { framesChecked: checked, worstDiff: worst.toFixed(2) };
  }
  const durationOk = (outFile, clips, label) => {
    const want = clips.reduce((s, c) => s + c.end - c.start, 0), got = info(outFile).duration, frame = 1 / fpsOf(info(outFile).video);
    assert.ok(Math.abs(got - want) <= clips.length * frame, `${label}: duration ${got} vs wanted ${want} (allowed ${clips.length} frames)`);
    execFileSync("ffmpeg", ["-v", "error", "-i", outFile, "-f", "null", "-"]); // decodes every frame; throws on errors
    return { got: got.toFixed(3), want: want.toFixed(3) };
  };

  // Five clips each, out of order; one overlaps another and one repeats.
  const five = {
    footage: [{ start: 40, end: 43.5, caption: "Where is the library?" }, { start: 5, end: 8, caption: "My name is Sam and I am learning to sign with the new avatar this week" }, { start: 20.3, end: 22, caption: "" }, { start: 5.5, end: 7, caption: "Overlaps the second clip" }, { start: 40, end: 41, caption: "Repeats the first clip" }],
    phone: [{ start: 20, end: 22.5, caption: "Clip one, the last part first" }, { start: 2, end: 4, caption: "Two" }, { start: 10.2, end: 12, caption: "A long caption that has to wrap onto a second line and still stay readable on a tall phone picture" }, { start: 3, end: 5, caption: "Overlaps clip two" }, { start: 27, end: 29.9, caption: "Ends near the end of the source" }],
  };
  const results = {};
  for (const [name, clips] of Object.entries(five)) {
    const plain = clips.map((c) => ({ ...c, caption: "" }));
    for (const style of ["none", "burned", "below"]) {
      const file = `${name}-${style}.mp4`, r = await exportIn(name, file, clips, style);
      assert.equal(r.type, "video/mp4");
      const i = info(join(work, file));
      assert.equal(i.video.codec_name, "h264");
      const frames = Math.round(i.duration * fpsOf(i.video));
      results[file] = { speed: `${(frames / r.seconds).toFixed(0)} frames/s, ${(i.duration / r.seconds).toFixed(1)}x real time`, seconds: r.seconds.toFixed(1), size: `${i.video.width}x${i.video.height}`, duration: durationOk(join(work, file), clips, file) };
      if (style === "none") results[file].frames = checkFrames(inputs[name], join(work, file), clips, file);
      if (style === "below") assert.ok(i.video.height > (name === "phone" ? 1920 : 512), "below should add a bar");
      if (name === "phone") { assert.ok(i.audio, "phone export should keep audio"); assert.ok(Math.abs(Number(i.audio.duration) - i.duration) < 0.15, `audio ${i.audio.duration} vs video ${i.duration}`); }
    }
  }

  // A picture with each caption style, for looking at.
  const grab = (file, t, png) => execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", String(t), "-i", join(work, file), "-frames:v", "1", join(work, png)]);
  grab("footage-burned.mp4", 1.5, "look-footage-burned.png"); grab("footage-below.mp4", 1.5, "look-footage-below.png");
  grab("phone-burned.mp4", 5.5, "look-phone-burned.png"); grab("phone-below.mp4", 5.5, "look-phone-below.png");

  // Rotation metadata: the picture is turned, so the export is 720x1280 and still matches what ffmpeg shows.
  const rc = [{ start: 6, end: 8 }, { start: 1, end: 2.4 }, { start: 3, end: 4 }];
  await exportIn("rotated", "rotated-out.mp4", rc, "none");
  const ri = info(join(work, "rotated-out.mp4")).video;
  assert.deepEqual([ri.width, ri.height], [720, 1280], "rotation applied");
  results.rotated = { size: `${ri.width}x${ri.height}`, duration: durationOk(join(work, "rotated-out.mp4"), rc, "rotated"), frames: checkFrames(rotated, join(work, "rotated-out.mp4"), rc, "rotated") };

  // Errors and cancelling.
  const expectError = (code) => run(`try { ${code}; return "no error"; } catch (e) { return e.name + ": " + e.message; }`);
  const errors = {
    empty: await expectError(`await X.exportVideo(await load("rotated"), [], {})`),
    pastEnd: await expectError(`await X.exportVideo(await load("rotated"), [{ start: 8, end: 12 }], {})`),
    backwards: await expectError(`await X.exportVideo(await load("rotated"), [{ start: 3, end: 2 }], {})`),
    notVideo: await expectError(`await X.exportVideo(new Blob(["hello"]), [{ start: 0, end: 1 }], {})`),
    noH264: await expectError(`const Real = window.VideoEncoder; window.VideoEncoder = class { static isConfigSupported = async () => ({ supported: false }); constructor() { throw new Error("no"); } }; try { await X.exportVideo(await load("land"), [{ start: 0, end: 1 }], {}); } finally { window.VideoEncoder = Real; }`),
    noWebCodecs: await expectError(`const Real = window.VideoEncoder; delete window.VideoEncoder; try { await X.exportVideo(await load("land"), [{ start: 0, end: 1 }], {}); } finally { window.VideoEncoder = Real; }`),
    cancel: await expectError(`const a = new AbortController(); await X.exportVideo(await load("footage"), [{ start: 0, end: 30 }], { signal: a.signal, onProgress: (p) => { if (p > 0.1) a.abort(); } })`),
  };
  assert.match(errors.empty, /no clips/); assert.match(errors.pastEnd, /only .* long/); assert.match(errors.backwards, /not valid/);
  assert.match(errors.noH264, /can't encode H\.264/); assert.match(errors.noWebCodecs, /no WebCodecs/); assert.match(errors.cancel, /^AbortError/); assert.doesNotMatch(errors.notVideo, /no error/);
  const lateOk = await run(`const a = new AbortController(); a.abort(); try { await X.exportVideo(await load("rotated"), [{ start: 0, end: 1 }], { signal: a.signal }); return "no error"; } catch (e) { return e.name; }`);
  assert.equal(lateOk, "AbortError");

  // Captions files.
  const srt = await run(`return X.toSRT([{start:5,end:7.5,caption:"One"},{start:1,end:2,caption:""},{start:9,end:10.25,caption:"Two"}])`);
  assert.equal(srt, "1\n00:00:00,000 --> 00:00:02,500\nOne\n\n2\n00:00:03,500 --> 00:00:04,750\nTwo\n");
  const vtt = await run(`return X.toVTT([{start:5,end:7.5,caption:"One"}])`);
  assert.equal(vtt, "WEBVTT\n\n00:00:00.000 --> 00:00:02.500\nOne\n");

  console.log(JSON.stringify({ results, errors, look: join(work, "look-*.png") }, null, 1));
  console.log("export.test: all checks passed");
} finally {
  await stop();
}
