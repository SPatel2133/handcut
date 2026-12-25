// The word table, read from disk instead of over the network.
import { readFileSync } from "node:fs";
import { loadMeaning } from "../src/meaning.js";

export const meaning = await loadMeaning(async (name, kind) => {
  const b = readFileSync(new URL(`../src/words/${name}`, import.meta.url));
  return kind === "text" ? b.toString() : b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
});
export const near = meaning.near;
