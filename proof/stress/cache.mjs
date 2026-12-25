// node proof/stress/cache.mjs   reads the six videos once, saves motion and the true take times (as score.mjs finds them).
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { FPS, SIDE, change } from "../../src/motion.js";

const here = new URL("./", import.meta.url), out = {}, size = SIDE * SIDE;
for (const name of ["dev", "test-1", "test-2", "test-3", "test-4", "test-5"]) {
  const video = new URL(`../${name}/footage.mp4`, here).pathname;
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", video, "-vf", `fps=${FPS},scale=${SIDE}:${SIDE},format=gray`, "-f", "rawvideo", "-"], { maxBuffer: 2 ** 31 });
  const frames = Array.from({ length: Math.floor(raw.length / size) }, (_, i) => raw.subarray(i * size, (i + 1) * size));
  const motion = frames.map((f, i) => (i ? +change(frames[i - 1], f).toFixed(2) : 0));
  const away = frames.map((f) => change(frames[0], f)), top = [...away].sort((a, b) => a - b)[Math.floor(away.length * 0.9)];
  const real = [];
  let from = -1;
  for (let i = 0; i <= away.length; i++) {
    const up = i < away.length && away[i] >= top * 0.25;
    if (up && from < 0) from = i;
    if (!up && from >= 0) {
      const last = real.at(-1);
      if (last && (from - last[1]) / FPS < 0.35) last[1] = i;
      else if ((i - from) / FPS >= 0.4) real.push([from, i]);
      from = -1;
    }
  }
  out[name] = { seconds: frames.length / FPS, motion, spans: real.map(([a, b]) => [a / FPS, b / FPS]) };
  const takes = JSON.parse(readFileSync(new URL(`../${name}/shoot.json`, here))).takes.length;
  console.log(`${name}: ${real.length} stretches for ${takes} takes`);
}
writeFileSync(new URL("recordings.json", here), JSON.stringify(out));
