// Where do the HANDS rest? Works on hand landmarks (MediaPipe Tasks Vision hand landmarker, run locally), not on picture change,
// so head nods, blinks, sway, background and caption changes do not count. Experimental, separate from motion.js.
//
// A frame is a list of hands; a hand is { p: [[x, y] x 21] } with x, y in 0..1 of the picture (MediaPipe's order: 0 = wrist, 9 = middle knuckle).

export const FPS = 10;

// Finger tips jitter when hands overlap or clasp, so only the palm (wrist and the knuckles of index, middle and little finger) is followed.
const PALM = [0, 5, 9, 17];

const size = (h, aspect) => Math.hypot((h.p[0][0] - h.p[9][0]) * aspect, h.p[0][1] - h.p[9][1]) || 1e-3;

/** How much one hand moved between two frames, in hand-sizes: palm travel. */
function travel(a, b, aspect) {
  const s = Math.max(size(a, aspect), size(b, aspect));
  let d = 0;
  for (const i of PALM) d += Math.hypot((a.p[i][0] - b.p[i][0]) * aspect, a.p[i][1] - b.p[i][1]);
  return d / PALM.length / s;
}

/** Per frame: how much the hands move (0 when no hand is seen), judged only by the hands. */
export function activity(frames, { aspect = 16 / 9, bridge = 3 } = {}) {
  const raw = frames.map((cur, i) => {
    const prev = frames[i - 1];
    if (!cur.length) return null;                       // nothing seen: hands are down, out of view, or the detector lost them
    if (!prev || !prev.length) return 0.5;              // a hand just appeared: that is movement
    let m = 0;
    for (const h of cur) {                              // match each hand to the closest hand in the last frame
      let best = Infinity;
      for (const g of prev) best = Math.min(best, travel(h, g, aspect));
      m = Math.max(m, best);
    }
    return m;
  });
  // A short gap between two moving stretches is the detector losing a blurred hand, not a rest.
  const out = raw.map((v) => v ?? 0);
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] !== null) continue;
    let j = i; while (j < raw.length && raw[j] === null) j++;
    const left = i > 0 ? raw[i - 1] : 0, right = j < raw.length ? raw[j] : 0;
    if (j - i <= bridge && left > 0.06 && right > 0.06) for (let k = i; k < j; k++) out[k] = Math.max(left, right);
    i = j;
  }
  return out;
}

/** Averages over `radius` frames each side. */
export function smooth(m, radius = 1) {
  return m.map((_, i) => {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(m.length - 1, i + radius); j++) s += m[j], n++;
    return s / n;
  });
}

/** Stretches of at least `least` seconds in which the hands are out of sight or hardly move, as [start, end] in seconds. */
export function rests(frames, { fps = FPS, least = 0.4, limit = 0.07, aspect = 16 / 9 } = {}) {
  const m = smooth(activity(frames, { aspect }), 1), out = [];
  let start = -1;
  for (let i = 0; i <= m.length; i++) {
    const quiet = i < m.length && m[i] < limit;
    if (quiet && start < 0) start = i;
    if (!quiet && start >= 0) {
      if ((i - start) / fps >= least) out.push([start / fps, i / fps]);
      start = -1;
    }
  }
  return out;
}

/** The quietest moment within `reach` seconds of a wanted cut: a good place to cut even when no full rest is there. */
export function quietestNear(frames, cut, { fps = FPS, reach = 0.5, aspect = 16 / 9 } = {}) {
  const m = smooth(activity(frames, { aspect }), 2);
  let best = -1, low = Infinity;
  for (let i = Math.max(0, Math.round((cut - reach) * fps)); i <= Math.min(m.length - 1, Math.round((cut + reach) * fps)); i++) {
    const score = m[i] + 0.002 * Math.abs(i / fps - cut);   // ties go to the nearest moment
    if (score < low) low = score, best = i;
  }
  return { time: best / fps, motion: m[best] };
}
