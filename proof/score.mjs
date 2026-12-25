// Scores the editor against the known right answer. node proof/score.mjs FOLDER...   (--show lists every take)
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { execFileSync } from "node:child_process";
import { FPS, SIDE, change, rests } from "../src/motion.js";
import { arrange, stretches } from "../src/takes.js";

const show = process.argv.includes("--show"), noisy = process.argv.includes("--noisy");
const folders = process.argv.slice(2).filter((x) => !x.startsWith("--"));
const size = SIDE * SIDE;

// The original recordings are up to 501 MB. Without them, the small copies that the page shows are used.
function footage(folder) {
  const original = join(folder, "footage.mp4"), name = basename(folder);
  return existsSync(original) ? original : join(folder, "../../sample", name === "dev" ? "" : name, "footage.mp4");
}

function pictures(video) {
  // --noisy: a grainy, slightly swaying webcam. Only the finding of rests sees it; the reading is the same.
  const look = noisy ? `noise=alls=14:allf=t,crop=iw-24:ih-24:12+8*sin(t*1.7):12+6*cos(t*1.3),` : "";
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", video, "-vf", `${look}fps=${FPS},scale=${SIDE}:${SIDE},format=gray`, "-f", "rawvideo", "-"], { maxBuffer: 2 ** 31 });
  return Array.from({ length: Math.floor(raw.length / size) }, (_, i) => raw.subarray(i * size, (i + 1) * size));
}
const cleanPictures = (video) => {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", video, "-vf", `fps=${FPS},scale=${SIDE}:${SIDE},format=gray`, "-f", "rawvideo", "-"], { maxBuffer: 2 ** 31 });
  return Array.from({ length: Math.floor(raw.length / size) }, (_, i) => raw.subarray(i * size, (i + 1) * size));
};

const total = { lines: 0, right: 0, plain: 0, extra: 0, cuts: 0, safe: 0, rawSafe: 0, takes: 0, found: 0 };
for (const folder of folders) {
  const shoot = JSON.parse(readFileSync(join(folder, "shoot.json"))), read = JSON.parse(readFileSync(join(folder, "read.json")));
  const frames = pictures(footage(folder)), clean = noisy ? cleanPictures(footage(folder)) : frames;
  const motion = frames.map((f, i) => (i ? change(frames[i - 1], f) : 0));

  // The truth, worked out in another way than the tool does it: how far each picture is from the avatar's
  // neutral pose (hands down, as in the first picture). A sign held still is far from it, though nothing moves.
  const away = clean.map((f) => change(clean[0], f)), top = [...away].sort((a, b) => a - b)[Math.floor(away.length * 0.9)];
  const down = away.map((d) => d < top * 0.25);
  const real = [];
  let from = -1;
  for (let i = 0; i <= down.length; i++) {
    const up = i < down.length && !down[i];
    if (up && from < 0) from = i;
    if (!up && from >= 0) {
      const lastOne = real.at(-1);
      if (lastOne && (from - lastOne[1]) / FPS < 0.35) lastOne[1] = i;
      else if ((i - from) / FPS >= 0.4) real.push([from, i]);
      from = -1;
    }
  }
  const spans = real.map(([a, b]) => [a / FPS, b / FPS]);
  if (spans.length !== shoot.takes.length) console.log(`${folder}: ${shoot.takes.length} takes were asked for, but the hands went up ${spans.length} times. Takes are paired in order, check by eye.`);

  const clips = stretches(rests(motion), frames.length / FPS, read.segments), { takes, kept } = arrange(shoot.script, clips);
  // Which asked-for take does a stretch of footage show? The one it overlaps most.
  const owner = (c) => {
    let best = -1, most = 0;
    spans.forEach(([a, b], i) => { const s = Math.min(b, c.end) - Math.max(a, c.start); if (s > most) [best, most] = [i, s]; });
    return best;
  };
  const answer = shoot.script.map((_, i) => shoot.takes.findLastIndex((t) => t.line === i + 1 && t.whole));
  const mine = kept.map((k) => (k < 0 ? -1 : owner(takes[k])));
  // What an editor can do that only sees pauses: keep the longest stretches, as many as there are lines, in order.
  const longest = clips.map((c, i) => [c.end - c.start, i]).sort((a, b) => b[0] - a[0]).slice(0, shoot.script.length).map((x) => x[1]).sort((a, b) => a - b).map((i) => owner(clips[i]));

  const right = answer.filter((a, i) => a === mine[i]).length, plain = answer.filter((a, i) => a === longest[i]).length;
  const extra = new Set(mine.filter((m) => m >= 0 && !shoot.takes[m]?.whole)).size;
  // A cut is safe if the hands are down at that moment: the start and the end of every kept take.
  const inside = (t) => t > 0.2 && t < frames.length / FPS - 0.2; // the ends of the footage are not cuts
  const isDown = (t) => down[Math.min(down.length - 1, Math.max(0, Math.round(t * FPS)))];
  const edges = kept.filter((k) => k >= 0).flatMap((k) => [takes[k].start - 0.1, takes[k].end + 0.1]).filter(inside);
  const raw = kept.filter((k) => k >= 0).flatMap((k) => { const s = read.segments.filter((x) => Math.min(x.end, takes[k].end) - Math.max(x.start, takes[k].start) > 0); return s.length ? [s[0].start, s.at(-1).end] : []; }).filter(inside);
  total.lines += answer.length; total.right += right; total.plain += plain; total.extra += extra;
  total.cuts += edges.length; total.safe += edges.filter(isDown).length; total.rawCuts = (total.rawCuts ?? 0) + raw.length; total.rawSafe += raw.filter(isDown).length;
  total.takes += shoot.takes.length; total.found += new Set(takes.map(owner).filter((x) => x >= 0)).size;
  console.log(`${folder}: right take ${right} of ${answer.length} (pauses only ${plain}), unfinished takes kept ${extra}, cuts with hands down ${edges.filter(isDown).length} of ${edges.length}, stretches found ${clips.length} for ${shoot.takes.length} takes`);
  if (show) {
    takes.forEach((t, i) => console.log(`  ${t.start.toFixed(1)}-${t.end.toFixed(1)} line ${t.line + 1} (true ${shoot.takes[owner(t)]?.line}${shoot.takes[owner(t)]?.whole ? "" : " unfinished"}) cover ${t.cover.toFixed(2)} fit ${t.fit.toFixed(2)}${kept.includes(i) ? " KEPT" : ""}  ${t.text}`));
    answer.forEach((a, i) => { if (a !== mine[i]) console.log(`  WRONG line ${i + 1}: wanted take ${a + 1}, kept ${mine[i] + 1}`); });
  }
}
const pct = (a, b) => `${a} of ${b} (${Math.round((100 * a) / b)}%)`;
console.log(`ALL  right take ${pct(total.right, total.lines)}, pauses only ${pct(total.plain, total.lines)}, unfinished kept ${total.extra}`);
console.log(`     cuts with hands down ${pct(total.safe, total.cuts)}, with the reader's own times ${pct(total.rawSafe, total.rawCuts)}, takes found ${pct(total.found, total.takes)}`);
