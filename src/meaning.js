// Turns words into numbers, so that "lease" sits near "rent" and "frigid" near "freeze".
// The table is minishlab/potion-base-8M (MIT licence), one vector per word piece, shrunk from 30 MB to 4 MB by keeping half
// a byte per number (tools/build-words.mjs). There is nothing to run: a text's vector is the sum of its pieces' vectors.
// Works the same in a browser and in Node.

const SIZE = 256;

/** `pieces` is the text of src/words/pieces.txt, `table` the bytes of src/words/table.bin. */
export function createMeaning(pieces, table) {
  const ids = new Map(pieces.split("\n").map((piece, i) => [piece, i])), count = ids.size;
  if (table.byteLength !== count * (4 + SIZE / 2)) throw new Error("The word table is damaged.");
  const scales = new Float32Array(table, 0, count), rows = new Uint8Array(table, count * 4), known = new Map();

  // WordPiece: the longest known piece first, then the longest known ending, and so on.
  function split(text) {
    const out = [];
    for (const word of text.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
      if (word.length > 100) continue;
      const found = [];
      for (let start = 0; start < word.length;) {
        let end = word.length;
        while (end > start && !ids.has((start ? "##" : "") + word.slice(start, end))) end--;
        if (end === start) { found.length = 0; break; }
        found.push(ids.get((start ? "##" : "") + word.slice(start, end)));
        start = end;
      }
      out.push(...found);
    }
    return out;
  }

  /** Length 1, or null when nothing in the text is known. */
  function vector(text) {
    if (known.has(text)) return known.get(text);
    const sum = new Float32Array(SIZE), found = split(text);
    for (const id of found) {
      for (let j = 0; j < SIZE; j += 2) {
        const two = rows[id * (SIZE / 2) + j / 2];
        sum[j] += ((two & 15) - 8) * scales[id];
        sum[j + 1] += ((two >> 4) - 8) * scales[id];
      }
    }
    const length = Math.hypot(...sum), out = length ? sum.map((x) => x / length) : null;
    if (known.size > 20000) known.clear();
    known.set(text, out);
    return out;
  }

  /** From -1 to 1. How close two words or sentences are in meaning. */
  function near(a, b) {
    const x = vector(a), y = vector(b);
    if (!x || !y) return 0;
    let dot = 0;
    for (let i = 0; i < SIZE; i++) dot += x[i] * y[i];
    return dot;
  }

  return { vector, near };
}

let loading;
/** Loads the table once, from beside this file. */
export function loadMeaning(read = async (name, kind) => (await fetch(new URL(`./words/${name}`, import.meta.url)))[kind]()) {
  return (loading ??= Promise.all([read("pieces.txt", "text"), read("table.bin", "arrayBuffer")]).then(([pieces, table]) => createMeaning(pieces, table))
    .catch((e) => { loading = undefined; throw e; }));
}
