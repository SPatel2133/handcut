// Has the five test recordings read a second time, the way the app does it: from a small copy, uploaded as a file.
// node proof/again/read.mjs   (needs a key, costs about $2.70 of credit). Then: node proof/again/score.mjs
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { call, finish, key } from "../../tools/sign-speak.mjs";

const at = (f) => new URL(f, import.meta.url);
await Promise.all([1, 2, 3, 4, 5].map(async (n) => {
  if (existsSync(at(`test-${n}.json`))) return;
  const form = new FormData();
  form.append("purpose", "input");
  form.append("file", new Blob([readFileSync(at(`../../sample/test-${n}/footage.mp4`))], { type: "video/mp4" }), "signing.mp4");
  const res = await fetch("https://api.sign-speak.com/v1/files", { method: "POST", headers: { Authorization: `Bearer ${key()}` }, body: form });
  if (!res.ok) throw new Error(`test-${n}: upload refused, ${res.status}`);
  let file = await res.json();
  while (file.status === "processing") {
    await new Promise((r) => setTimeout(r, 1500));
    file = await call("GET", `/files/${file.id}`);
  }
  const got = await finish("/sign/translations", await call("POST", "/sign/translations", { model: "iris.5.gaze", input: { file_id: file.id }, response_format: "json" }), 600_000);
  writeFileSync(at(`test-${n}.json`), JSON.stringify({ text: got.text, confidence: got.confidence, segments: got.segments.map(({ start, end, text }) => ({ start, end, text })) }, null, 1) + "\n");
  await call("DELETE", `/files/${file.id}`).catch(() => {});
  console.log(`test-${n}: read again`);
}));
