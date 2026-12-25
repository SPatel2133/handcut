// Shrinks minishlab/potion-base-8M (MIT) from 30 MB to 4 MB: half a byte per number, and one scale per word piece.
// Download model.safetensors and tokenizer.json from https://huggingface.co/minishlab/potion-base-8M into a folder, then
// node tools/build-words.mjs FOLDER
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const from = process.argv[2], raw = readFileSync(`${from}/model.safetensors`), head = Number(raw.readBigUInt64LE(0));
const { embeddings } = JSON.parse(raw.subarray(8, 8 + head)), [rows, size] = embeddings.shape;
if (size !== 256 || embeddings.dtype !== "F32") throw new Error("This is not potion-base-8M.");
const start = 8 + head + embeddings.data_offsets[0], numbers = new Float32Array(raw.buffer.slice(raw.byteOffset + start, raw.byteOffset + start + rows * size * 4));
const pieces = Object.entries(JSON.parse(readFileSync(`${from}/tokenizer.json`)).model.vocab).sort((a, b) => a[1] - b[1]).map(([piece]) => piece);
if (pieces.length !== rows) throw new Error("The vocabulary and the table don't match.");

const out = Buffer.alloc(rows * (4 + size / 2));
for (let r = 0; r < rows; r++) {
  const row = numbers.subarray(r * size, (r + 1) * size), scale = Math.max(...row.map(Math.abs)) / 7 || 1;
  out.writeFloatLE(scale, r * 4);
  for (let j = 0; j < size; j += 2) out[rows * 4 + r * (size / 2) + j / 2] = (Math.round(row[j] / scale) + 8) | ((Math.round(row[j + 1] / scale) + 8) << 4);
}
const to = new URL("../src/words/", import.meta.url);
mkdirSync(to, { recursive: true });
writeFileSync(new URL("pieces.txt", to), pieces.join("\n"));
writeFileSync(new URL("table.bin", to), out);
console.log(`${rows} word pieces, ${(out.length / 1e6).toFixed(1)} MB`);
