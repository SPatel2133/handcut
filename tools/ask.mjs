// Opens the real page in Chrome with one of the samples and says which take it kept for one line.
// node tools/ask.mjs "test-1 line 4" [PICTURE.png]
import { writeFileSync } from "node:fs";
import { browser } from "../test/chrome.mjs";

const [, sample, line] = /^(sample|test-\d+) line (\d+)$/.exec(process.argv[2] ?? "") ?? [];
if (!sample) {
  console.error('Ask like this: node tools/ask.mjs "test-1 line 4"');
  process.exit(2);
}
const page = await browser(["--window-size=1440,900"]);
try {
  await page.send("Page.navigate", { url: `${page.url}?sample=${sample}` });
  const row = await page.run(`
    for (let i = 0; i < 200 && document.documentElement.dataset.ready !== "1"; i++) await new Promise((r) => setTimeout(r, 100));
    const row = document.querySelector('[data-line="${line}"]');
    row?.scrollIntoView({ block: "center" });
    await new Promise((r) => setTimeout(r, 300));
    return row && { ...row.dataset };`);
  if (process.argv[3]) writeFileSync(process.argv[3], Buffer.from((await page.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  if (!row) throw new Error(`${sample} has no line ${line}`);
  console.log(row.take ? `kept take ${row.take}. From ${row.start} to ${row.end} seconds` : "no take was found for this line");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await page.close();
}
