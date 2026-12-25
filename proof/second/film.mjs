// Films one recording of the second test and has it read the way the app does it. node proof/second/film.mjs a
// Needs a key, ffmpeg and curl, and costs about $1.30 of credit a recording.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { call, finish, key } from "../../tools/sign-speak.mjs";
import { FPS } from "../../src/motion.js";
import { motionOf } from "../motion.mjs";

const at = (f) => new URL(`${process.argv[2]}/${f}`, import.meta.url).pathname, save = (f, x) => writeFileSync(at(f), JSON.stringify(x, null, 1) + "\n");
const shoot = JSON.parse(readFileSync(at("shoot.json")));

if (!existsSync(at("small.mp4"))) {
  let t = 0.5;
  const segments = shoot.takes.map((x) => {
    const start = t, end = start + Math.max(1.5, x.signed.split(/\s+/).length * 0.5);
    t = end + x.rest;
    return { start: +start.toFixed(2), end: +end.toFixed(2), text: x.signed };
  });
  const made = await finish("/sign/generations", await call("POST", "/sign/generations", { model: "slg.3.md", input: { segments }, avatar: shoot.avatar }), 900_000);
  // These files can be 500 MB, so the download has to be able to go on where it stopped.
  for (let i = 0; i < 12 && !existsSync(at("footage.mp4")); i++) {
    const { output } = await call("GET", `/sign/generations/${made.id}`);
    if (spawnSync("curl", ["-sS", "-L", "-C", "-", "--speed-limit", "20000", "--speed-time", "20", "-o", at("footage.part"), output.url]).status === 0) execFileSync("mv", [at("footage.part"), at("footage.mp4")]);
  }
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", at("footage.mp4"), "-an", "-vf", "scale=-2:'min(512,ih)'", "-c:v", "libx264", "-crf", "22", "-preset", "medium", "-pix_fmt", "yuv420p", "-movflags", "+faststart", at("small.mp4")]);
}
if (!existsSync(at("read.json"))) {
  const form = new FormData();
  form.append("purpose", "input");
  form.append("file", new Blob([readFileSync(at("small.mp4"))], { type: "video/mp4" }), "signing.mp4");
  const res = await fetch("https://api.sign-speak.com/v1/files", { method: "POST", headers: { Authorization: `Bearer ${key()}` }, body: form });
  if (!res.ok) throw new Error(`upload refused, ${res.status}`);
  let file = await res.json();
  while (file.status === "processing") {
    await new Promise((r) => setTimeout(r, 1500));
    file = await call("GET", `/files/${file.id}`);
  }
  const got = await finish("/sign/translations", await call("POST", "/sign/translations", { model: "iris.5.gaze", input: { file_id: file.id }, response_format: "json" }), 900_000);
  const motion = motionOf(at("small.mp4")).map((m) => +m.toFixed(2));
  save("read.json", { seconds: +(motion.length / FPS).toFixed(2), fps: FPS, motion, segments: got.segments.map(({ start, end, text }) => ({ start, end, text })) });
  await call("DELETE", `/files/${file.id}`).catch(() => {});
}
console.log(`${process.argv[2]}: filmed and read`);
