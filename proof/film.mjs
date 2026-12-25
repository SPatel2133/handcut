// Makes a messy signed recording with a known right answer, and has it read back.
// node proof/film.mjs FOLDER LIMIT_IN_DOLLARS   (FOLDER/shoot.json says what gets signed, take by take)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RATE, call, finish } from "../tools/sign-speak.mjs";

const [folder, limit] = [process.argv[2], Number(process.argv[3])];
if (!folder || !(limit > 0)) throw new Error("Say which folder, and how many dollars this run may spend.");
const at = (f) => join(folder, f), shoot = JSON.parse(readFileSync(at("shoot.json")));
let spent = 0;

if (!existsSync(at("footage.mp4"))) {
  let t = 0.5;
  const segments = shoot.takes.map((x) => {
    const start = t, end = start + Math.max(1.5, x.signed.split(/\s+/).length * shoot.seconds_per_word);
    t = end + x.rest;
    return { start: +start.toFixed(2), end: +end.toFixed(2), text: x.signed };
  });
  if ((t / 60) * RATE["slg.3.md"] > limit) throw new Error(`This would cost more than $${limit}.`);
  const made = await finish("/sign/generations", await call("POST", "/sign/generations", { model: "slg.3.md", input: { segments }, avatar: shoot.avatar }), 600_000);
  spent += (made.output.duration_sec / 60) * RATE["slg.3.md"];
  writeFileSync(at("footage.mp4"), Buffer.from(await (await fetch(made.output.url)).arrayBuffer()));
  writeFileSync(at("made.json"), JSON.stringify({ id: made.id, asked: segments, given: made.segments, seconds: made.output.duration_sec }, null, 1));
}
if (!existsSync(at("read.json"))) {
  const made = await call("GET", `/sign/generations/${JSON.parse(readFileSync(at("made.json"))).id}`);
  const got = await finish("/sign/translations", await call("POST", "/sign/translations", { model: "iris.5.gaze", input: { url: made.output.url }, response_format: "json" }), 600_000);
  spent += ((got.usage?.input_seconds ?? 0) / 60) * RATE["iris.5.gaze"];
  writeFileSync(at("read.json"), JSON.stringify({ text: got.text, confidence: got.confidence, segments: got.segments }, null, 1));
}
console.log(`${folder}: done, about $${spent.toFixed(2)} of the free credit`);
const { asked, given, seconds } = JSON.parse(readFileSync(at("made.json"))), read = JSON.parse(readFileSync(at("read.json")));
if (process.argv.includes("--show")) {
  console.log(`${seconds} seconds`);
  asked.forEach((a, i) => console.log(`signed ${a.start}-${a.end}  given ${given?.[i]?.start}-${given?.[i]?.end}  ${a.text}`));
  for (const s of read.segments) console.log(`read   ${s.start}-${s.end}  ${s.text}`);
}
