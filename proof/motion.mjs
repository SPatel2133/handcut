// node proof/motion.mjs VIDEO   prints how much moves, and where the hands rest
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { FPS, SIDE, change, rests, smooth } from "../src/motion.js";

export function motionOf(video) {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", video, "-vf", `fps=${FPS},scale=${SIDE}:${SIDE},format=gray`, "-f", "rawvideo", "-"], { maxBuffer: 2 ** 31 });
  const size = SIDE * SIDE, n = Math.floor(raw.length / size), m = [0];
  for (let i = 1; i < n; i++) m.push(change(raw.subarray((i - 1) * size, i * size), raw.subarray(i * size, (i + 1) * size)));
  return m;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const m = motionOf(process.argv[2]), s = smooth(m);
  console.log(`${(m.length / FPS).toFixed(1)} s`);
  for (let i = 0; i < s.length; i += FPS / 2) console.log(`${(i / FPS).toFixed(1).padStart(5)} ${s[i].toFixed(2).padStart(5)} ${"#".repeat(Math.min(60, Math.round(s[i] * 15)))}`);
  for (const [a, b] of rests(m)) console.log(`rest ${a.toFixed(2)}-${b.toFixed(2)}`);
}
