// From "what was read, and when" to "which stretch of footage is which line of the script".
// The reader makes mistakes, so nothing here needs a sentence to be read correctly, only
// closer to its own line than to the others.

import { comparer, isLittle, weights, words } from "./words.js";

export { words };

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

const content = (text) => new Set(words(text).filter((w) => !isLittle(w)));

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
function rejoin(script, clips, compare, least) {
  const out = [];
  for (const clip of clips) {
    const last = out.at(-1);
    if (last && clip.joins && !repeats(last.text, clip.text)) {
      const text = `${last.text} ${clip.text}`;
      const whole = script.some((line, i) => {
        const parts = [last.text, clip.text].map((t) => compare(line, t));
        const elsewhere = [last.text, clip.text].some((t, k) => script.some((other, j) => j !== i && compare(other, t).score >= Math.max(least, parts[k].score + 0.15)));
        return !elsewhere && compare(line, text).cover >= Math.max(parts[0].cover, parts[1].cover) + 0.15;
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
export function guessScript(clips, near) {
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
  const weigh = weights(phrases), compare = comparer(phrases, near), lines = [], size = (text) => new Set(words(text)).size;
  for (const text of phrases) {
    let best, most = 0;
    for (const line of lines) {
      for (const other of line) {
        const { cover, score } = compare(other, text);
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

// How a take is judged. Found on recordings whose answers were known (proof/lab), then frozen for the next test.
export const RULES = {
  sense: 0.44, fit: 0.28, cover: 0.28, // what counts for "this take is that line"
  least: 0.2, // below this it is side talk, unless the order of the script says otherwise
  skip: 0.17, back: 0.14, // what it costs to pass over a line, or to go back to an earlier one
  time: 0.9, whole: 0.87, // a take is complete if it is about as long as the longest try at its line, and says about as much
};

/**
 * Which line is each take? People follow their script: they repeat a line, go on to the next, and now and then go
 * back. So all takes are placed together, by the path through the script that fits best as a whole. A take read
 * badly between line 5 and line 7 is then line 6.
 */
function place(count, fits, r) {
  // paths[f]: the best way so far in which line f - 1 is the furthest line reached.
  let paths = [{ sum: 0, last: null }];
  for (const fit of fits) {
    const next = [];
    const offer = (f, sum, line, last) => { if (!next[f] || sum > next[f].sum) next[f] = { sum, line, last }; };
    paths.forEach((path, f) => {
      offer(f, path.sum, -1, path);
      if (!fit) return;
      for (let i = 0; i < count; i++) {
        const ahead = i - f; // 0: the next line. -1: the same line again. More: lines passed over. Less: going back.
        const cost = ahead > 0 ? ahead * r.skip : ahead < -1 ? r.back : 0;
        offer(Math.max(f, i + 1), path.sum + fit[i] - r.least - cost, i, path);
      }
    });
    paths = next;
  }
  let best = null;
  for (const path of paths) if (path && (!best || path.sum > best.sum)) best = path;
  const lines = [];
  for (let x = best; x?.last; x = x.last) lines.unshift(x.line);
  return lines;
}

/** Marks every stretch with its script line (or none) and picks one take per line. `near` comes from meaning.js. */
export function arrange(script, clips, { near, rules = RULES, compare = comparer(script, near) } = {}) {
  const r = rules;
  const value = (c) => r.sense * c.sense + r.fit * c.fit + r.cover * c.cover;
  const judge = (list) => {
    const all = list.map((clip) => (words(clip.text).length ? script.map((line) => compare(line, clip.text)) : null));
    return place(script.length, all.map((x) => x?.map(value)), r).map((line, k) => ({ ...list[k], line, cover: line < 0 ? 0 : all[k][line].cover, fit: line < 0 ? 0 : all[k][line].fit }));
  };
  // Side talk that ran on without a rest is one part to put back, not two.
  const takes = [];
  for (const t of judge(rejoin(script, clips, compare, r.least))) {
    const before = takes.at(-1);
    if (before && t.joins && t.line < 0 && before.line < 0) takes[takes.length - 1] = { ...before, ...glue(before, t) };
    else takes.push(t);
  }

  // The last complete take is kept: people stop when they are happy.
  const length = (t) => t.end - t.start;
  const kept = script.map((_, i) => {
    const mine = takes.filter((t) => t.line === i), longest = Math.max(...mine.map(length)), fullest = Math.max(0.01, ...mine.map((t) => t.cover));
    const complete = (t) => r.time * (length(t) / longest) + (1 - r.time) * (t.cover / fullest);
    for (const t of mine) t.complete = complete(t) >= r.whole;
    const best = mine.filter((t) => t.complete).at(-1) ?? mine.toSorted((a, b) => complete(b) - complete(a))[0];
    return best ? takes.indexOf(best) : -1;
  });

  // Side talk that only brushes a line ("Sorry, I forgot to wait") is not a try at it.
  takes.forEach((t, k) => {
    if (t.line >= 0 && !kept.includes(k) && t.fit < 0.4 && t.cover < 0.3) Object.assign(t, { line: -1, cover: 0, fit: 0 });
  });

  // When to say "check this". None of it changes which take is kept. Chosen by what catches wrong picks (proof/lab):
  // later: a long stretch after the kept take was not used. It may be a better try, whether it was read as this line, or
  //   placed nowhere before the next line begins.
  // short: much quicker than this signer usually is for so many words, so it may have been given up.
  // two lines: a line that got no take seems to be in this one, signed without a pause between them.
  // other words: what was read fits another line better, and only the order of the script put it here.
  const speeds = kept.filter((k) => k >= 0).map((k) => length(takes[k]) / words(script[takes[k].line]).length).sort((x, y) => x - y), usual = speeds.length > 2 ? speeds[speeds.length >> 1] : 0;
  kept.forEach((k, i) => {
    if (k < 0) return;
    const t = takes[k], after = takes.slice(k + 1), stop = after.findIndex((x) => x.line >= 0 && x.line !== i);
    const unused = [...(stop < 0 ? after : after.slice(0, stop)).filter((x) => x.line < 0), ...after.filter((x) => x.line === i)];
    const fits = script.map((line) => value(compare(line, t.text)));
    t.doubt = unused.some((x) => length(x) > 0.6 * length(t)) ? "later take"
      : length(t) < 0.6 * usual * words(script[i]).length ? "short take"
      : script.some((line, j) => kept[j] < 0 && compare(line, t.text).cover >= 0.7) ? "two lines"
      : fits[i] < 0.2 || fits.some((f, j) => j !== i && f > fits[i]) ? "other words" : null;
  });
  return { takes, kept };
}
