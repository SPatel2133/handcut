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

const content = (text) => new Set(words(text).filter((w) => !LITTLE.has(w)));

// The same words twice is a retake or a false start, never the second half of a sentence.
function repeats(a, b) {
  const x = content(a), y = content(b), [few, many] = x.size <= y.size ? [x, y] : [y, x];
  return few.size > 0 && [...few].filter((w) => many.has(w)).length / few.size >= 0.5;
}

function glue(a, b) {
  const ends = [a.ends?.[0] ?? a.sure !== false, b.ends?.[1] ?? b.sure !== false];
  return { ...a, end: b.end, text: `${a.text} ${b.text}`.trim(), ends, sure: ends[0] && ends[1] };
}

// The reader sometimes splits one take in two. With no rest between them (`joins`), two pieces are one take
// when together they say clearly more of a line than either does, and neither belongs to another line.
function rejoin(script, clips, weigh, least) {
  const out = [];
  for (const clip of clips) {
    const last = out.at(-1);
    if (last && clip.joins && !repeats(last.text, clip.text)) {
      const text = `${last.text} ${clip.text}`;
      const whole = script.some((line, i) => {
        const parts = [last.text, clip.text].map((t) => compare(line, t, weigh));
        const elsewhere = [last.text, clip.text].some((t, k) => script.some((other, j) => j !== i && compare(other, t, weigh).score >= Math.max(least, parts[k].score + 0.15)));
        return !elsewhere && compare(line, text, weigh).cover >= Math.max(parts[0].cover, parts[1].cover) + 0.15;
      });
      if (whole) {
        out[out.length - 1] = glue(last, clip);
        continue;
      }
    }
    out.push(clip);
  }
  return out;
}

/** No script: one line per thing that was signed, retakes and false starts folded into the fullest reading. */
export function guessScript(clips) {
  const phrases = [];
  let open = false;
  for (const clip of clips) {
    if (!words(clip.text).length) {
      open = false;
      continue;
    }
    if (open && clip.joins && !repeats(phrases.at(-1), clip.text)) phrases[phrases.length - 1] += ` ${clip.text}`;
    else phrases.push(clip.text);
    open = true;
  }
  const weigh = weights(phrases), lines = [], size = (text) => new Set(words(text)).size;
  for (const text of phrases) {
    let best, most = 0;
    for (const line of lines) {
      for (const other of line) {
        const { cover, score } = compare(other, text, weigh);
        // A false start: the thing signed just before, shorter, and partly said again now.
        const restart = line === lines.at(-1) && other === line.at(-1) && size(other) <= size(text) * 0.8 && cover >= 0.2;
        const like = Math.max(score >= 0.4 ? score : 0, restart ? cover : 0);
        if (like > most) [best, most] = [line, like];
      }
    }
    if (best) best.push(text);
    else lines.push([text]);
  }
  const worth = (text) => [...new Set(words(text))].reduce((sum, w) => sum + weigh(w), 0);
  return lines.map((line) => line.reduce((a, b) => (worth(b) >= worth(a) ? b : a)));
}

/** Marks every stretch with its script line (or none) and picks one take per line. */
export function arrange(script, clips, { least = 0.3, whole = 0.8 } = {}) {
  const weigh = weights(script);
  let last = -1;
  const place = (clip) => {
    const all = script.map((line, i) => ({ i, ...compare(line, clip.text, weigh) }));
    // A false start fits its line well but covers little of it, so fit counts more than cover.
    // Being near the line signed last settles close calls.
    const value = (x) => 0.65 * x.fit + 0.35 * x.cover + (x.i === last || x.i === last + 1 ? 0.08 : 0);
    all.sort((x, y) => value(y) - value(x));
    const best = all[0], line = best && value(best) >= least ? best.i : -1;
    return { ...clip, line, cover: line >= 0 ? best.cover : 0, fit: line >= 0 ? best.fit : 0 };
  };
  // Side talk that ran on without a rest is one part to put back, not two.
  const takes = [];
  for (const clip of rejoin(script, clips, weigh, least)) {
    const t = place(clip), before = takes.at(-1);
    const both = before && t.joins && Math.min(t.line, before.line) < 0 && place(glue(before, t));
    if (both && both.line < 0) takes[takes.length - 1] = both;
    else takes.push(t);
    last = takes.findLast((x) => x.line >= 0)?.line ?? -1;
  }
  // Of the takes that say about as much as the fullest one, the last is kept: people stop when they are happy.
  const kept = script.map((_, i) => {
    const mine = takes.filter((t) => t.line === i), fullest = Math.max(0, ...mine.map((t) => t.cover));
    return takes.indexOf(mine.filter((t) => t.cover >= fullest * whole).at(-1));
  });
  // Side talk that only brushes a line ("Sorry, I forgot to wait") is not a try at it.
  takes.forEach((t, k) => {
    if (!kept.includes(k) && t.fit < 0.4 && t.cover < 0.3) Object.assign(t, { line: -1, cover: 0, fit: 0 });
  });
  // When to say "check this". None of it changes which take is kept.
  // Later: a long stretch after the kept take was not used. It may be a better try, read badly: either read as this
  // line, or placed nowhere before the next line begins.
  // Fuller: an earlier take is longer and says more, so the kept one may have been given up near its end.
  // Twin: another line of the script says almost the same, and one misread word is enough to swap them.
  // Two lines: a line that got no take seems to be in this one, signed without a pause between them.
  const long = (t, than) => t.end - t.start > 0.6 * (than.end - than.start);
  kept.forEach((k, i) => {
    if (k < 0) return;
    const after = takes.slice(k + 1), stop = after.findIndex((t) => t.line >= 0 && t.line !== i);
    const near = stop < 0 ? after : after.slice(0, stop);
    const later = [...near.filter((t) => t.line < 0), ...after.filter((t) => t.line === i)].some((t) => long(t, takes[k]));
    const length = (t) => t.end - t.start;
    const fuller = takes.slice(0, k).some((t) => t.line === i && t.cover > takes[k].cover + 0.16 && length(t) > length(takes[k]) * 1.05);
    const mine = new Set(words(script[i]));
    const twin = script.some((other, j) => {
      const its = new Set(words(other)), both = [...mine].filter((w) => its.has(w)).length;
      return j !== i && both < Math.max(mine.size, its.size) && (2 * both) / (mine.size + its.size) >= 0.6;
    });
    const two = script.some((other, j) => kept[j] < 0 && compare(other, takes[k].text, weigh).cover >= 0.7);
    takes[k].doubt = later ? "later take" : fuller ? "fuller take" : two ? "two lines" : twin ? "twin line" : null;
  });
  return { takes, kept };
}
