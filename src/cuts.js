// Where to cut. The reader says roughly when each thing was signed; the cut moves to the nearest rest or,
// with no clear rest (real signers clasp or half-lower their hands), to the quietest moment close by.
import { FPS, rests, smooth } from "./motion.js";

const REACH = 0.5, SHORTEST = 0.2, MOVEMENT = 0.4, TAIL = 2.5;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// Reader times in order, inside the footage, none overlapping another.
function tidy(segments, seconds) {
  const sorted = segments
    .map((s) => ({ start: clamp(+s.start, 0, seconds), end: clamp(+s.end, 0, seconds), text: String(s.text ?? "").trim() }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const out = [];
  for (const s of sorted) {
    const last = out.at(-1);
    if (last && s.start < last.end) {
      const middle = (s.start + Math.min(last.end, s.end)) / 2;
      // Too little left of either to stand alone: they become one.
      if (s.end - middle < SHORTEST || middle - last.start < SHORTEST) {
        last.end = Math.max(last.end, s.end);
        last.text = `${last.text} ${s.text}`.trim();
        continue;
      }
      last.end = s.start = middle;
    }
    out.push(s);
  }
  return out;
}

export function findClips({ motion, fps = FPS, seconds, segments = [] }) {
  if (!(fps > 0)) fps = FPS;
  if (!(seconds > 0)) seconds = motion.length / fps;
  const m = motion.map((v) => (Number.isFinite(v) ? v : 0));
  const s = smooth(m), sorted = [...s].sort((a, b) => a - b);
  const low = sorted[Math.floor(sorted.length * 0.1)] ?? 0, high = sorted[Math.floor(sorted.length * 0.9)] ?? 0;
  // The last picture can reach a little past the end of the footage. No cut may.
  const still = m.length ? rests(m, { fps }).map((r) => r.map((t) => Math.min(t, seconds))) : [];
  // A rest ends on its first moving frame, so the frame before counts too.
  const quietAt = (t) => {
    const i = Math.round(t * fps);
    return t <= 2 / fps || t >= seconds - 2 / fps || Math.min(s[i] ?? Infinity, s[i - 1] ?? Infinity) < Math.max(0.05, high * 0.15);
  };
  const distance = ([a, b], t) => Math.max(a - t, t - b, 0);
  const restNear = (lo, hi, t) => still.filter(([a, b]) => a <= hi && b >= lo).sort((x, y) => distance(x, t) - distance(y, t))[0];
  const quietest = (lo, hi, t) => {
    let best = clamp(t, lo, hi), least = Infinity;
    for (let i = Math.ceil(lo * fps); i <= Math.min(s.length - 1, Math.floor(hi * fps)); i++) {
      const v = s[i] + 1e-6 * Math.abs(i / fps - t);
      if (v < least) [best, least] = [i / fps, v];
    }
    return best;
  };

  const segs = tidy(segments, seconds);
  // One goes on from another when the reader heard them close together and the hands never clearly rested.
  const goesOn = segs.map((b, i) => i > 0 && b.start - segs[i - 1].end < 1 && !restNear(segs[i - 1].end - 0.15, b.start + 0.15, b.start));
  const clips = [];
  let shared = null;
  segs.forEach((x, i) => {
    const before = clips.at(-1)?.end ?? 0, next = segs[i + 1];
    let start = shared, end;
    if (start === null) {
      const lo = Math.max(before, x.start - REACH), hi = Math.max(lo, Math.min(x.end - SHORTEST, x.start + REACH));
      const rest = restNear(lo, hi, x.start);
      start = rest ? clamp(rest[1], before, Math.max(before, x.end - SHORTEST)) : quietest(lo, hi, x.start);
    }
    shared = null;
    if (goesOn[i + 1]) end = shared = quietest(x.end, next.start, x.end);
    else {
      const hi = Math.max(x.end, Math.min(next?.start ?? seconds, x.end + REACH)), lo = Math.min(hi, Math.max(start + SHORTEST, x.end - REACH));
      const rest = restNear(lo, hi, x.end);
      end = rest ? clamp(rest[0], Math.min(hi, start + SHORTEST), hi) : quietest(lo, hi, x.end);
    }
    if (end > start) clips.push({ start, end, text: x.text, sure: true, joins: goesOn[i] });
  });

  // Movement nobody read. With no rest between it and a clip it is that clip running on (the reader stops early),
  // unless it is long; otherwise it is a clip of its own.
  const level = Math.max(0.05, low + (high - low) * 0.15);
  const runs = [];
  let from = -1, r = 0;
  for (let i = 0; i <= s.length; i++) {
    const t = Math.min(i / fps, seconds);
    while (r < still.length && still[r][1] <= t) r++;
    const moving = i < s.length && t < seconds && s[i] > level && !(r < still.length && still[r][0] <= t);
    if (moving && from < 0) from = t;
    if (!moving && from >= 0) {
      if (runs.length && from - runs.at(-1)[1] < 0.3) runs.at(-1)[1] = t;
      else runs.push([from, t]);
      from = -1;
    }
  }
  const extra = [];
  let c = 0;
  for (const [a, b] of runs) {
    while (c < clips.length && clips[c].end <= a) c++;
    let free = a;
    for (let k = c; free < b; k++) {
      const clip = clips[k], to = Math.min(b, clip ? clip.start : b);
      if (to - free > 0.001) {
        const before = clips[k - 1];
        const touchesBefore = before && Math.abs(before.end - free) < 0.05, touchesAfter = clip && Math.abs(clip.start - to) < 0.05;
        if (touchesBefore && to - free < TAIL) before.end = to;
        else if (touchesAfter && to - free < TAIL) clip.start = free;
        else if (to - free >= MOVEMENT) extra.push({ start: free, end: to, text: "", sure: true, joins: false });
      }
      if (!clip || clip.start >= b) break;
      free = Math.max(free, clip.end);
    }
  }

  const all = [...clips, ...extra].sort((a, b) => a.start - b.start);
  // `ends` is kept for when two pieces turn out to be one take: the seam between them is then no cut.
  for (const x of all) {
    x.ends = [quietAt(x.start), quietAt(x.end)];
    x.sure = x.ends[0] && x.ends[1];
  }
  return all;
}
