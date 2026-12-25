// Turns the test recordings into samples the page can open. node tools/sample.mjs
// Needs the original footage in proof/, which is far too big for git (up to 501 MB each).
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { motionOf } from "../proof/motion.mjs";
import { FPS } from "../src/motion.js";

const all = [
  ["dev", "sample", "My grandmother's bread"],
  ["test-1", "sample/test-1", "Moving to Chicago"],
  ["test-2", "sample/test-2", "This week's homework"],
  ["test-3", "sample/test-3", "Family day"],
  ["test-4", "sample/test-4", "The washing machine"],
  ["test-5", "sample/test-5", "The dog and the sea"],
];
const only = process.argv.slice(2);
const list = [];
for (const [from, to, name] of all) {
  const read = (f) => new URL(`../proof/${from}/${f}`, import.meta.url), put = (f) => new URL(`../${to}/${f}`, import.meta.url);
  const { script, takes } = JSON.parse(readFileSync(read("shoot.json")));
  list.push({ name, path: to, lines: script.length, takes: takes.length });
  if (only.length && !only.includes(from)) continue;
  const { segments } = JSON.parse(readFileSync(read("read.json"))), video = read("footage.mp4").pathname;
  mkdirSync(put(""), { recursive: true });
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", video, "-an", "-vf", "scale=-2:'min(512,ih)'", "-c:v", "libx264", "-crf", "22", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", put("footage.mp4").pathname]);
  const motion = motionOf(video).map((m) => +m.toFixed(2));
  writeFileSync(put("sample.json"), JSON.stringify({
    name, script, seconds: +(motion.length / FPS).toFixed(2), fps: FPS, motion,
    segments: segments.map(({ start, end, text }) => ({ start, end, text })),
    note: "The signer is an AI avatar made with Sign-Speak, filmed with mistakes on purpose. The reading is Sign-Speak's own, unedited.",
  }) + "\n");
  console.log(`${name}: ${script.length} lines, ${takes.length} takes, ${(motion.length / FPS).toFixed(1)} seconds`);
}
writeFileSync(new URL("../sample/list.json", import.meta.url), JSON.stringify(list, null, 1) + "\n");
