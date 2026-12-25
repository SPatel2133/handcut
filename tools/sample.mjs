// Turns the trial recording into the sample that opens with the page. node tools/sample.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { motionOf } from "../proof/motion.mjs";
import { FPS } from "../src/motion.js";

const from = (f) => new URL(`../proof/dev/${f}`, import.meta.url), to = (f) => new URL(`../sample/${f}`, import.meta.url);
const { script } = JSON.parse(readFileSync(from("shoot.json"))), { segments } = JSON.parse(readFileSync(from("read.json")));
mkdirSync(to(""), { recursive: true });
// The original is 131 MB. This copy keeps its size in pixels and its 40 pictures a second.
execFileSync("ffmpeg", ["-v", "error", "-y", "-i", from("footage.mp4").pathname, "-an", "-c:v", "libx264", "-crf", "21", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", to("footage.mp4").pathname]);
const motion = motionOf(from("footage.mp4").pathname).map((m) => +m.toFixed(2));
writeFileSync(to("sample.json"), JSON.stringify({
  name: "My grandmother's bread", script, seconds: +(motion.length / FPS).toFixed(2), fps: FPS, motion,
  segments: segments.map(({ start, end, text }) => ({ start, end, text })),
  note: "The signer is an AI avatar made with Sign-Speak, filmed with mistakes on purpose. The reading is Sign-Speak's own, unedited.",
}) + "\n");
console.log(`${script.length} lines, ${segments.length} things read, ${(motion.length / FPS).toFixed(1)} seconds`);
