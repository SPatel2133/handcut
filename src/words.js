// Words and numbers, brought to one form, and how much two texts have in common.
// Nobody signs a script word for word, and the reader makes mistakes. So "eighteen thousand four hundred" has to meet
// "$18,055", and with the word table (meaning.js) "lease" has to meet "rent".

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const NTH = { first: 1, second: 2, third: 3, fifth: 5, eighth: 8, ninth: 9, twelfth: 12, twentieth: 20, thirtieth: 30, half: 50 };
const SAME = { hi: "hello", hey: "hello", everybody: "everyone", big: "large", mom: "mother", mum: "mother", dad: "father", need: "must", needs: "must", now: "next", then: "next" };
const LITTLE = new Set("a an the of to in on at it its is are was were be been am and or but so for with that this these those as by from do does did will would can could should have has had i you he she we they me him her us them my your his our their".split(" "));

function value(w) {
  if (/^\d+$/.test(w)) return Number(w);
  if (ONES.includes(w)) return ONES.indexOf(w);
  if (TENS.includes(w)) return (TENS.indexOf(w) + 2) * 10;
  if (w in NTH) return NTH[w];
  const nth = /^(\d+)(st|nd|rd|th)$/.exec(w) ?? /^(.+)th$/.exec(w);
  return nth ? value(nth[1]) : null;
}

// "eighteen thousand four hundred" is 18400, "nineteen sixty nine" 1969, "five five five zero" 5550, "two thirty" 230.
function numbers(list) {
  const out = [];
  let digits = null, open = 0; // what has been said so far, and how many places the last part leaves open
  const close = () => { if (digits !== null) out.push(String(digits)); digits = null; open = 0; };
  for (const w of list) {
    if (digits !== null && (w === "hundred" || w === "thousand" || w === "million")) {
      const by = { hundred: 100, thousand: 1000, million: 1e6 }[w];
      const tail = by === 100 && digits > 100 && digits % 1000 < 100 ? digits % 1000 : digits;
      digits = digits - tail + (tail || 1) * by;
      open = by;
      continue;
    }
    const v = value(w);
    if (v === null) { close(); out.push(w); continue; }
    if (digits === null) digits = v;
    else if (v < open) { digits += v; open = 0; if (v >= 20 && v % 10 === 0) open = 10; continue; }
    else digits = Number(`${digits}${/^\d+$/.test(w) ? w : v}`); // "555 0192" keeps its zero
    open = v >= 20 && v < 100 && v % 10 === 0 ? 10 : 0;
  }
  close();
  return out;
}

function stem(w) {
  if (/^\d/.test(w)) return w;
  if (w in SAME) return SAME[w];
  if (w.length > 4) w = w.replace(/(ing|ies|ed|es|s|ly)$/, "").replace(/(.)\1$/, "$1");
  else if (w.length > 3) w = w.replace(/s$/, "");
  return w.replace(/e$/, "");
}

const raw = (text) => numbers(text.toLowerCase().replace(/[’']/g, "").replace(/(\d)[,:](?=\d)/g, "$1").replace(/%/g, " percent ").match(/[\p{L}\p{N}]+/gu) ?? []);

export const words = (text) => raw(text).map(stem);
export const isLittle = (w) => LITTLE.has(w);

/** Rare words say more about which line this is than common ones. */
export function weights(lines) {
  const seen = new Map();
  for (const l of lines) for (const w of new Set(words(l))) seen.set(w, (seen.get(w) ?? 0) + 1);
  return (w) => (LITTLE.has(w) ? 0.15 : 1) * Math.log(1 + (lines.length + 1) / (seen.get(w) ?? 1));
}

const pairs = (w) => new Set([...w].slice(1).map((c, i) => w[i] + c));
function spelling(a, b) {
  if (a.length < 4 || b.length < 4) return 0;
  const x = pairs(a), y = pairs(b);
  let both = 0;
  for (const p of x) if (y.has(p)) both++;
  const s = (2 * both) / (x.size + y.size);
  return s >= 0.6 ? s : 0;
}

// The reader garbles digits, but a number stays a number: 18055 for 18400 is a better sign than no number at all.
function digits(a, b) {
  let same = 0;
  while (same < Math.min(a.length, b.length) && a[same] === b[same]) same++;
  return 0.3 + 0.5 * (same / Math.max(a.length, b.length));
}

/** Compares a script line with what was read. `near` (from meaning.js) is optional: without it, only spelling counts. */
export function comparer(lines, near) {
  const weigh = weights(lines), cache = new Map();
  const tokens = (text) => {
    if (!cache.has(text)) {
      const list = raw(text), all = new Map(list.map((w) => [stem(w), w]));
      cache.set(text, [...all].map(([s, w]) => ({ s, w, number: /^\d/.test(s), little: LITTLE.has(s), k: weigh(s) })));
    }
    return cache.get(text);
  };
  const alike = (a, b) => {
    if (a.s === b.s) return 1;
    if (a.number || b.number) return a.number && b.number ? digits(a.s, b.s) : 0;
    if (a.little || b.little) return 0;
    return Math.max(spelling(a.s, b.s), near ? Math.min(1, Math.max(0, (near(a.w, b.w) - 0.3) / 0.45)) : 0);
  };
  const share = (from, to) => {
    let got = 0, all = 0;
    for (const a of from) {
      all += a.k;
      got += a.k * Math.max(0, ...to.map((b) => alike(a, b)));
    }
    return all ? got / all : 0;
  };
  /** How much of `line` was signed (`cover`), how much of what was signed belongs to it (`fit`), and how close they are in meaning. */
  return function compare(line, read) {
    const a = tokens(line), b = tokens(read), cover = share(a, b), fit = share(b, a), score = cover + fit ? (2 * cover * fit) / (cover + fit) : 0;
    return { cover, fit, score, sense: near && a.length && b.length ? Math.max(0, near(line, read)) : score };
  };
}
