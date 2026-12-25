// From "what was read, and when" to "which stretch of footage is which line of the script".
// The reader makes mistakes, so nothing here needs a sentence to be read correctly, only
// closer to its own line than to the others.

const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90, hundred: 100 };
const SAME = { hi: "hello", hey: "hello", everybody: "everyone", big: "large", mom: "mother", mum: "mother", dad: "father", need: "must", needs: "must", now: "next", then: "next" };
const LITTLE = new Set("a an the of to in on at it its is are was were be been am and or but so for with that this these those as by from do does did will would can could should have has had i you he she we they me him her us them my your his our their".split(" "));

export function words(text) {
  return (text.toLowerCase().replace(/[’']/g, "").match(/[a-z0-9]+/g) ?? []).map((w) => {
    if (w in NUMBERS) return String(NUMBERS[w]);
    if (w in SAME) return SAME[w];
    if (w.length > 4) w = w.replace(/(ing|ies|ed|es|s|ly)$/, "").replace(/(.)\1$/, "$1");
    else if (w.length > 3) w = w.replace(/s$/, "");
    return w.replace(/e$/, "");
  });
}

/** Rare words say more about which line this is than common ones. */
export function weights(lines) {
  const seen = new Map();
  for (const l of lines) for (const w of new Set(words(l))) seen.set(w, (seen.get(w) ?? 0) + 1);
  return (w) => (LITTLE.has(w) ? 0.15 : 1) * Math.log(1 + (lines.length + 1) / (seen.get(w) ?? 1));
}

// Two words are close if they share a start or most of their letters: "bake" and "baking", "flour" and "flower".
function close(a, b) {
  if (a === b) return 1;
  if (a.length < 4 || b.length < 4) return 0;
  const pairs = (w) => new Set([...w].slice(1).map((c, i) => w[i] + c)), x = pairs(a), y = pairs(b);
  let both = 0;
  for (const p of x) if (y.has(p)) both++;
  const s = (2 * both) / (x.size + y.size);
  return s >= 0.6 ? s : 0;
}

/** How much of `line` was signed (`cover`), and how much of what was signed belongs to it (`fit`). */
export function compare(line, read, weigh) {
  const a = [...new Set(words(line))], b = [...new Set(words(read))];
  const share = (from, to) => {
    let got = 0, all = 0;
    for (const w of from) {
      const k = weigh(w);
      all += k;
      got += k * Math.max(0, ...to.map((v) => close(w, v)));
    }
    return all ? got / all : 0;
  };
  const cover = share(a, b), fit = share(b, a);
  return { cover, fit, score: cover + fit ? (2 * cover * fit) / (cover + fit) : 0 };
}

/**
 * Cuts the footage into stretches of signing. A stretch ends where the hands rest. Reading that spans a rest
 * goes to the stretch it overlaps most.
 */
export function stretches(rests, seconds, segments) {
  const out = [];
  let from = 0;
  for (const [a, b] of [...rests, [seconds, seconds]]) {
    if (a - from >= 0.4) out.push({ start: from, end: a, text: "" });
    from = b;
  }
  for (const s of segments) {
    let best, most = 0;
    for (const x of out) {
      const shared = Math.min(x.end, s.end) - Math.max(x.start, s.start);
      if (shared > most) [best, most] = [x, shared];
    }
    if (best) best.text = `${best.text} ${s.text}`.trim();
  }
  return out;
}

/** Marks every stretch with its script line (or none) and picks one take per line. */
export function arrange(script, clips, { least = 0.3, whole = 0.8 } = {}) {
  const weigh = weights(script);
  let last = -1;
  const takes = clips.map((clip) => {
    const all = script.map((line, i) => ({ i, ...compare(line, clip.text, weigh) }));
    // A false start fits its line well but covers little of it, so fit counts more than cover.
    // Being near the line signed last settles close calls.
    const value = (x) => 0.65 * x.fit + 0.35 * x.cover + (x.i === last || x.i === last + 1 ? 0.08 : 0);
    all.sort((x, y) => value(y) - value(x));
    const best = all[0], line = best && value(best) >= least ? best.i : -1;
    if (line >= 0) last = line;
    return { ...clip, line, cover: line >= 0 ? best.cover : 0, fit: line >= 0 ? best.fit : 0, sure: best ? value(best) - (all[1] ? value(all[1]) : 0) : 0 };
  });
  // Of the takes that say about as much as the fullest one, the last is kept: people stop when they are happy.
  const kept = script.map((_, i) => {
    const mine = takes.filter((t) => t.line === i), fullest = Math.max(0, ...mine.map((t) => t.cover));
    return takes.indexOf(mine.filter((t) => t.cover >= fullest * whole).at(-1));
  });
  return { takes, kept };
}
