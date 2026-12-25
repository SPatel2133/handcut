// Where do the hands rest? Works on small grey pictures, so the browser and the tests share it.

export const SIDE = 96, FPS = 30;

/** How much changed between two grey pictures (Uint8Array, SIDE x SIDE). Tiny changes are camera noise. */
export function change(a, b) {
  let sum = 0;
  for (let i = 0; i < b.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > 6) sum += d;
  }
  return sum / b.length;
}

/** Averages over five frames, so one flicker doesn't end a rest. */
export function smooth(m) {
  return m.map((_, i) => {
    let sum = 0, n = 0;
    for (let j = Math.max(0, i - 2); j <= Math.min(m.length - 1, i + 2); j++) sum += m[j], n++;
    return sum / n;
  });
}

/** Stretches of at least `least` seconds in which almost nothing moves, as [start, end] in seconds. */
export function rests(motion, { fps = FPS, least = 0.3, share = 0.12 } = {}) {
  const m = smooth(motion), sorted = [...m].sort((x, y) => x - y);
  const limit = Math.max(0.05, sorted[Math.floor(sorted.length * 0.9)] * share), out = [];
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
