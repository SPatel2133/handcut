// Runs src/export.js in headless Chrome on real files, then checks the saved MP4s with ffprobe and ffmpeg.
// Usage: node test/export.test.mjs   (needs Chrome, ffmpeg and ffprobe; uses the sample footage and makes the rest with ffmpeg)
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
const footage = process.env.FOOTAGE ?? join(project, "sample/footage.mp4");
mkdirSync(work, { recursive: true });

// ---- inputs: the footage as given, a phone-like clip (portrait, AAC audio) and a landscape clip turned by rotation metadata
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
const phone = join(work, "phone.mp4"), land = join(work, "land.mp4"), rotated = join(work, "rotated.mp4");
if (!existsSync(phone)) ff("-f", "lavfi", "-i", "testsrc2=size=1080x1920:rate=30:duration=30", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=30", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", "60", "-c:a", "aac", "-b:a", "128k", "-shortest", phone);
if (!existsSync(rotated)) {
  ff("-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=25:duration=10", "-c:v", "libx264", "-pix_fmt", "yuv420p", land);
  ff("-display_rotation", "90", "-i", land, "-c", "copy", rotated);
}
// A small mono recording at another sample rate, and one whose AC-3 sound Chrome can't decode.
const small = join(work, "small.mp4"), ac3 = join(work, "ac3.mp4");
if (!existsSync(small)) ff("-f", "lavfi", "-i", "testsrc2=size=640x480:rate=15:duration=6", "-f", "lavfi", "-i", "sine=frequency=880:sample_rate=44100:duration=6", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", small);
if (!existsSync(ac3)) ff("-f", "lavfi", "-i", "testsrc2=size=640x480:rate=30:duration=4", "-f", "lavfi", "-i", "sine=duration=4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "ac3", "-shortest", ac3);
const stereo = join(work, "stereo.mp4");
if (!existsSync(stereo)) ff("-f", "lavfi", "-i", "testsrc2=size=640x480:rate=30:duration=2", "-f", "lavfi", "-i", "sine=duration=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ac", "2", "-shortest", stereo);
// A size nothing else here encodes, because the browser remembers its answer for a size.
const unseen = join(work, "unseen.mp4");
if (!existsSync(unseen)) ff("-f", "lavfi", "-i", "testsrc2=size=400x300:rate=30:duration=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", unseen);
const inputs = { footage, phone, rotated, land, small, ac3, stereo, unseen };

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
// Chrome's updater and crash reporter outlive it for minutes holding its output, and Node would wait for them.
const stop = async () => { socket?.close(); server.close(); const gone = new Promise((r) => chrome.on("exit", r)); chrome.kill(); chrome.stdout.destroy(); chrome.stderr.destroy(); await gone; rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); };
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

  // A sample says its signer is an avatar, in every caption style. Compared with the same export without a sourceId.
  const labelled = await run(`const file = await load("land"), made = {};
    const clip = { start: 1, end: 1.5, caption: "Hello" };
    const jobs = { plain: [clip, {}], own: [{ ...clip, sourceId: "mine-1" }, {}], quiet: [{ ...clip, sourceId: "sample", label: "" }, {}],
      asked: [{ ...clip, sourceId: "mine-1" }, { label: (id) => "Signer: " + id }], perClip: [{ ...clip, label: "An avatar" }, {}] };
    for (const style of ["none", "burned", "below"]) jobs[style] = [{ ...clip, sourceId: "sample-2" }, { captions: style }];
    for (const [name, [c, options]] of Object.entries(jobs)) {
      await save(await X.exportVideo(file, [c], { captions: "none", ...options }), "label-" + name + ".mp4");
    }
    return Object.keys(jobs);`);
  const corner = (name) => execFileSync("ffmpeg", ["-v", "error", "-i", join(work, `label-${name}.mp4`), "-frames:v", "1", "-vf", "crop=420:72:0:0,format=gray", "-f", "rawvideo", "-"]);
  const changed = Object.fromEntries(labelled.map((name) => [name, diff(corner(name), corner("plain"))]));
  for (const name of ["none", "burned", "below", "asked", "perClip"]) assert.ok(changed[name] > 8, `${name} has no label: ${changed[name]}`);
  for (const name of ["own", "quiet"]) assert.ok(changed[name] < 2, `${name} should have no label: ${changed[name]}`);
  grab("label-below.mp4", 0.2, "look-label.png");

  // Before the errors: the browser remembers that a size could not be encoded.
  // Several recordings of different shapes, rates and sounds, joined into the first one's picture.
  const joined = [{ sourceId: "b", start: 2, end: 4, caption: "Tall" }, { sourceId: "a", start: 1, end: 2, caption: "Wide" }, { sourceId: "c", start: 1, end: 3, caption: "Small" }, { sourceId: "b", start: 6, end: 7, caption: "" }];
  const many = await run(`const files = new Map([["a", await load("land")], ["b", await load("phone")], ["c", await load("small")], ["unused", await load("footage")]]);
    const dropped = [];
    for (const captions of ["none", "below"]) await save(await X.exportVideo(files, ${JSON.stringify(joined)}, { captions, onSoundDropped: (m) => dropped.push(m) }), "joined-" + captions + ".mp4");
    return dropped;`);
  assert.deepEqual(many, [], "every sound could be kept");
  const j = join(work, "joined-none.mp4"), ji = info(j);
  assert.deepEqual([ji.video.width, ji.video.height, fpsOf(ji.video)], [1280, 720, 25]);
  assert.ok(info(join(work, "joined-below.mp4")).video.height > 720);
  assert.equal(probe(j, "stream=codec_type,sample_rate").streams.find((s) => s.codec_type === "audio").sample_rate, "48000");
  assert.ok(Math.abs(Number(ji.audio.duration) - ji.duration) < 0.15, `sound ${ji.audio.duration} s, picture ${ji.duration} s`);
  durationOk(j, joined, "joined");
  // Loudness of a stretch of the sound: the wide clip had none.
  const loud = (from, seconds) => {
    const raw = execFileSync("ffmpeg", ["-v", "error", "-i", j, "-af", `atrim=${from}:${from + seconds},aresample=8000`, "-ac", "1", "-f", "s16le", "-"]);
    let sum = 0;
    for (let i = 0; i + 1 < raw.length; i += 2) sum += Math.abs(raw.readInt16LE(i));
    return sum / (raw.length / 2);
  };
  const levels = [loud(0.2, 1.5), loud(2.2, 0.6), loud(3.2, 1.5), loud(5.2, 0.6)];
  assert.ok(levels[0] > 500 && levels[1] < 50 && levels[2] > 500 && levels[3] > 500, `levels ${levels}`);
  // The tall clip has black bars at the sides, the small one too (4:3 in 16:9), and its picture fills the height.
  const gray = (t, x, y) => execFileSync("ffmpeg", ["-v", "error", "-ss", String(t), "-i", j, "-frames:v", "1", "-vf", `crop=16:16:${x}:${y},scale=1:1,format=gray`, "-f", "rawvideo", "-"])[0];
  for (const [t, inside, outside] of [[1, 640, 200], [4, 200, 80]]) {
    assert.ok(gray(t, outside, 352) < 8, `bar at ${t} s is not black: ${gray(t, outside, 352)}`);
    assert.ok([0, 176, 352, 528, 704].some((y) => gray(t, inside, y) > 30), `no picture at ${t} s`);
  }
  assert.ok([100, 300, 640, 900, 1160].some((x) => gray(2.5, x, 352) > 30));
  grab("joined-below.mp4", 1, "look-joined-tall.png"); grab("joined-below.mp4", 4, "look-joined-small.png");

  // Sound that can't be kept is said, not silently lost.
  const dropped = await run(`const said = [], out = [];
    const bad = new Map([["a", await load("ac3")], ["b", await load("phone")]]);
    await save(await X.exportVideo(bad, [{ sourceId: "a", start: 0, end: 1 }, { sourceId: "b", start: 0, end: 1 }], { onSoundDropped: (m) => said.push(m) }), "part-silent.mp4");
    out.push(said.splice(0));
    await save(await X.exportVideo(await load("ac3"), [{ sourceId: "any", start: 0, end: 1 }], { onSoundDropped: (m) => said.push(m) }), "all-silent.mp4");
    out.push(said.splice(0));
    const real = AudioEncoder.isConfigSupported;
    AudioEncoder.isConfigSupported = async () => ({ supported: false });
    try { await save(await X.exportVideo(await load("stereo"), [{ start: 0, end: 1 }], { onSoundDropped: (m) => said.push(m) }), "no-encoder.mp4"); }
    finally { AudioEncoder.isConfigSupported = real; }
    out.push(said.splice(0));
    await X.exportVideo(await load("land"), [{ start: 0, end: 1 }], { onSoundDropped: (m) => said.push(m) });
    out.push(said.splice(0));
    return out;`);
  assert.equal(dropped[0].length, 1); assert.match(dropped[0][0], /that part is silent/);
  assert.equal(dropped[1].length, 1); assert.match(dropped[1][0], /video is silent/);
  assert.equal(dropped[2].length, 1); assert.match(dropped[2][0], /video is silent/);
  assert.deepEqual(dropped[3], []);
  assert.ok(info(join(work, "part-silent.mp4")).audio);
  assert.ok(!info(join(work, "all-silent.mp4")).audio && !info(join(work, "no-encoder.mp4")).audio);

  const missing = await run(`try { await X.exportVideo(new Map([["a", await load("land")]]), [{ sourceId: "gone", start: 0, end: 1 }], {}); return "no error"; } catch (e) { return e.message; }`);
  assert.match(missing, /clip 1 comes from is missing/);

  // Errors and cancelling.
  const expectError = (code) => run(`try { ${code}; return "no error"; } catch (e) { return e.name + ": " + e.message; }`);
  const errors = {
    empty: await expectError(`await X.exportVideo(await load("rotated"), [], {})`),
    pastEnd: await expectError(`await X.exportVideo(await load("rotated"), [{ start: 8, end: 12 }], {})`),
    backwards: await expectError(`await X.exportVideo(await load("rotated"), [{ start: 3, end: 2 }], {})`),
    notVideo: await expectError(`await X.exportVideo(new Blob(["hello"]), [{ start: 0, end: 1 }], {})`),
    noH264: await expectError(`const Real = window.VideoEncoder; window.VideoEncoder = class { static isConfigSupported = async () => ({ supported: false }); constructor() { throw new Error("no"); } }; try { await X.exportVideo(await load("unseen"), [{ start: 0, end: 1 }], {}); } finally { window.VideoEncoder = Real; }`),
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

  const odd = [{ start: 0, end: 1, caption: "  a < b & c --> d \r\n \n\n second line " }];
  assert.equal(await run(`return X.toSRT(${JSON.stringify(odd)})`), "1\n00:00:00,000 --> 00:00:01,000\na < b & c --> d\nsecond line\n");
  assert.equal(await run(`return X.toVTT(${JSON.stringify(odd)})`), "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\na &lt; b &amp; c --&gt; d\nsecond line\n");

  console.log(JSON.stringify({ results, errors, look: join(work, "look-*.png") }, null, 1));
  console.log("export.test: all checks passed");
} finally {
  await stop();
}
