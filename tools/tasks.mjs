// Writes tasks.csv: every script line of the five test recordings, and the take that should be kept. node tools/tasks.mjs
// The right take comes from the list of what was signed (proof/*/shoot.json), not from Handcut.
import { readFileSync, writeFileSync } from "node:fs";

const rows = ["item,input,expect"];
for (const n of [1, 2, 3, 4, 5]) {
  const { script, takes } = JSON.parse(readFileSync(new URL(`../proof/test-${n}/shoot.json`, import.meta.url)));
  script.forEach((_, i) => rows.push(`${n}-${i + 1},test-${n} line ${i + 1},kept take ${takes.findLastIndex((t) => t.line === i + 1 && t.whole) + 1}.`));
}
writeFileSync(new URL("../tasks.csv", import.meta.url), rows.join("\n") + "\n");
console.log(`${rows.length - 1} tasks`);
