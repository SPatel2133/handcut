// The editor itself, used in headless Chrome as a person would. Needs Chrome and ffprobe.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browser } from "./chrome.mjs";

const downloads = mkdtempSync(join(tmpdir(), "handcut-page-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page;

const run = (code) => page.run(code);
async function wait(test, limit = 30_000) {
  const end = Date.now() + limit;
  while (!(await run(`return Boolean(${test})`).catch(() => false))) {
    if (Date.now() > end) assert.fail(`Still waiting after ${limit / 1000} s for: ${test}`);
    await sleep(100);
  }
}
const click = (selector) => run(`const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error("Nothing matches " + ${JSON.stringify(selector)}); el.click();`);
const press = async (key, code, modifiers = 0) => {
  const event = { key, code: key, windowsVirtualKeyCode: code, modifiers, ...(key === "Enter" && { text: "\r" }) };
  await page.send("Input.dispatchKeyEvent", { type: "keyDown", ...event });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
};
const captions = () => run(`return [...document.querySelectorAll(".row .text")].map((t) => t.value)`);
const tally = () => run(`return document.querySelector(".tally").textContent`);
const leftOut = () => run(`return document.querySelectorAll(".left-out .take").length`);
const open = async () => {
  await page.send("Page.navigate", { url: page.url });
  await sleep(300);
  await wait(`document.documentElement.dataset.ready === "1"`);
};

// A short moving picture: enough to be read, and quick to work with.
const clipFile = join(downloads, "short.mp4");

before(async () => {
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=30:duration=3", "-pix_fmt", "yuv420p", clipFile]);
  page = await browser(["--window-size=1440,900"]);
  await page.send("Page.enable");
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.failures = []; addEventListener("error", (e) => failures.push(e.message)); addEventListener("unhandledrejection", (e) => failures.push(String(e.reason)));` });
  await page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  await open();
});
after(async () => {
  await page?.close();
  rmSync(downloads, { recursive: true, force: true });
});

test("the sample opens already cut", async () => {
  assert.equal((await captions()).length, 8);
  assert.match(await tally(), /1:08 filmed, 0:\d\d kept/);
  assert.ok((await leftOut()) > 0);
  assert.match(await run(`return document.querySelector(".badge").textContent`), /AI avatar/);
  assert.equal(await run(`return document.documentElement.scrollWidth > innerWidth`), false);
});

test("the cut plays through every line to the end", async () => {
  await run(`
    window.seen = [];
    const player = document.querySelector(".player");
    new MutationObserver(() => { if (seen.at(-1) !== player.dataset.index) seen.push(player.dataset.index); }).observe(player, { attributes: true });
    const speed = player.querySelector("select");
    speed.append(new Option("4×", "4"));
    speed.value = "4";
    speed.dispatchEvent(new Event("change"));
    player.querySelector(".play").click();`);
  await wait(`document.querySelector(".player").dataset.ended`, 60_000);
  assert.deepEqual(await run(`return seen`), ["0", "1", "2", "3", "4", "5", "6", "7"]);
});

test("another take can be picked", async () => {
  const before = await tally();
  await click(`.row:nth-child(4) [aria-label$="takes of line 4"]`);
  assert.ok((await run(`return document.querySelectorAll(".row:nth-child(4) .take").length`)) >= 2);
  await click(".row:nth-child(4) .take:nth-child(1) button.plain");
  assert.notEqual(await tally(), before);
  assert.equal(await run(`return document.querySelector(".row:nth-child(4) .take:nth-child(1) [aria-pressed]").getAttribute("aria-pressed")`), "true");
  await click("#undo");
  assert.equal(await tally(), before);
});

test("lines move by keyboard, and undo and redo follow", async () => {
  const before = await captions();
  await run(`document.querySelector(".row:nth-child(1) .grip").focus()`);
  await press("ArrowDown", 40);
  const after = await captions();
  assert.deepEqual(after.slice(0, 2), [before[1], before[0]]);
  assert.match(await run(`return document.activeElement.getAttribute("aria-label")`), /Move line 2/);
  await click("#undo");
  assert.deepEqual(await captions(), before);
  await click("#redo");
  assert.deepEqual(await captions(), after);
  await click("#undo");
});

test("a row can be dragged by its handle", async () => {
  const before = await captions();
  const [from, to] = await run(`scrollTo(0, 0); return [".row:nth-child(1) .grip", ".row:nth-child(2)"].map((q) => { const b = document.querySelector(q).getBoundingClientRect(); return { x: b.x + 18, y: b.bottom - 8 }; });`);
  const mouse = (type, point) => page.send("Input.dispatchMouseEvent", { type, ...point, button: "left", buttons: 1, clickCount: 1 });
  await mouse("mousePressed", from);
  await mouse("mouseMoved", { x: from.x, y: (from.y + to.y) / 2 });
  await mouse("mouseMoved", { x: from.x, y: to.y });
  await mouse("mouseReleased", { x: from.x, y: to.y });
  assert.deepEqual((await captions()).slice(0, 2), [before[1], before[0]]);
  await click("#undo");
});

test("a caption is edited where it stands", async () => {
  await run(`const t = document.querySelector(".row:nth-child(2) .text"); t.focus(); t.select();`);
  await page.send("Input.insertText", { text: "Flour, water, salt, yeast." });
  await press("Enter", 13);
  assert.equal((await captions())[1], "Flour, water, salt, yeast.");
});

test("a removed line is kept in Left out and can be put back", async () => {
  const before = await captions(), out = await leftOut();
  await click(`.row:nth-child(3) [aria-label="Remove line 3"]`);
  assert.equal((await captions()).length, 7);
  // The line had an earlier take that was already left out; only the one in use is new there.
  assert.equal(await leftOut(), out + 1);
  await run(`[...document.querySelectorAll(".left-out .take")].filter((c) => c.querySelector("strong").textContent === "Line removed").at(-1).querySelector("button.plain").click()`);
  const after = await captions();
  assert.equal(after.length, 8);
  // It comes back with the reader's words, marked as not yet a caption.
  assert.match(await run(`return document.querySelector(".row:nth-child(3)").textContent`), /not a caption yet/);
  await click("#undo");
  await click("#undo");
  assert.deepEqual(await captions(), before);
});

test("trimming changes the length", async () => {
  await click(`.row:nth-child(1) .actions [aria-expanded]`);
  const length = () => run(`return document.querySelector(".player .time").textContent`);
  const before = await length();
  for (let i = 0; i < 12; i++) await click(`.row:nth-child(1) [aria-label="End earlier"]`);
  assert.notEqual(await length(), before);
});

const probe = (file) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-of", "json", "-show_entries", "stream=codec_name,width,height:format=duration", file]));

test("the export is an MP4 as long as the cut, with captions below the picture", async () => {
  const total = await run(`return Number(document.querySelector(".scrub").max)`);
  await click("#export");
  await run(`[...document.querySelectorAll("dialog button")].find((b) => b.textContent === "Make MP4").click()`);
  await wait(`/Done/.test(document.querySelector("dialog .stage").textContent)`, 120_000);
  const file = join(downloads, "My grandmother's bread.mp4");
  for (let i = 0; i < 100 && !existsSync(file); i++) await sleep(100);
  const { streams: [video], format } = probe(file);
  assert.equal(video.codec_name, "h264");
  assert.equal(video.width, 720);
  assert.ok(video.height > 512, "there is a bar for captions under the picture");
  assert.ok(Math.abs(Number(format.duration) - total) < 0.3, `${format.duration} against ${total}`);
  await run(`[...document.querySelectorAll("dialog button")].find((b) => b.textContent === "Download SRT").click()`);
  for (let i = 0; i < 50 && !existsSync(join(downloads, "My grandmother's bread.srt")); i++) await sleep(100);
  assert.ok(existsSync(join(downloads, "My grandmother's bread.srt")));
  await run(`document.querySelector("dialog").close()`);
});

test("after a reload the work is still there", async () => {
  const before = await captions(), kept = await tally();
  await wait(`document.getElementById("saved").textContent === "Saved in this browser"`);
  await open();
  assert.deepEqual(await captions(), before);
  assert.equal(await tally(), kept);
});

test("without a reader, New says so and how to run it", async () => {
  await run(`window.realFetch = fetch; window.fetch = (url, o) => String(url).includes("api/ready") ? Promise.resolve(Response.json({ reader: false })) : realFetch(url, o);`);
  await click("#new");
  await wait(`document.querySelector("dialog pre")`);
  assert.match(await run(`return document.querySelector("dialog").textContent`), /only has the sample/);
  assert.equal(await run(`return Boolean(document.querySelector("dialog input[type=file]"))`), false);
  await run(`document.querySelector("dialog").close(); window.fetch = realFetch;`);
});

async function choose(selector, path) {
  await wait(`document.querySelector(${JSON.stringify(selector)})`);
  const { root } = await page.send("DOM.getDocument");
  const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  await page.send("DOM.setFileInputFiles", { nodeId, files: [path] });
}

test("a line can be signed again", async () => {
  await click(`.row:nth-child(2) [aria-label="Sign line 2 again"]`);
  await choose("#footage-file", clipFile);
  await wait(`!document.querySelector("dialog")`, 120_000);
  assert.equal(await run(`return document.querySelectorAll(".bar").length`), 2);
  await click("#undo");
});

test("a new video replaces the project, and the sample can be brought back", async () => {
  await click("#new");
  await wait(`document.querySelector("#new-script")`);
  await run(`document.querySelector("#new-script").value = "Hello.\\nGoodbye."`);
  await choose("#footage-file", clipFile);
  await wait(`!document.querySelector("dialog")`, 120_000);
  assert.deepEqual(await captions(), ["Hello.", "Goodbye."]);
  assert.equal(await run(`return document.querySelector(".badge").hidden`), true);
  await click("#reset");
  await click("dialog .primary");
  await wait(`document.querySelectorAll(".row").length === 8`);
});

test("each row says where its take is, for checks from outside", async () => {
  const rows = await run(`return [...document.querySelectorAll(".row")].map((r) => ({ ...r.dataset }))`);
  assert.deepEqual(rows.map((r) => r.line), ["1", "2", "3", "4", "5", "6", "7", "8"]);
  for (const row of rows) {
    assert.match(row.start, /^\d+\.\d\d$/);
    assert.match(row.end, /^\d+\.\d\d$/);
    assert.ok(Number(row.take) >= 1);
  }
});

test("another sample opens from the address and from the list, without writing over this one", async () => {
  await run(`const t = document.querySelector(".row .text"); t.focus(); t.select();`);
  await page.send("Input.insertText", { text: "My own words." });
  await press("Enter", 13);
  await wait(`document.getElementById("saved").textContent === "Saved in this browser"`);
  await page.send("Page.navigate", { url: `${page.url}?sample=test-1` });
  await sleep(300);
  await wait(`document.documentElement.dataset.ready === "1"`);
  assert.equal(await run(`return document.querySelectorAll(".row").length`), 10);
  await click("#samples");
  await wait(`document.querySelectorAll("dialog .sample").length === ${JSON.parse(readFileSync(new URL("../sample/list.json", import.meta.url))).length}`);
  await click("dialog .sample");
  await wait(`document.documentElement.dataset.ready === "1" && document.querySelectorAll(".row").length === 8`);
  assert.equal((await captions())[0], "My own words.");
});

test("the raw footage and the cut can each be played", async () => {
  await click(".raw-button");
  await wait(`document.querySelector(".player").dataset.index === "raw" && document.querySelector(".player").dataset.playing === "true"`);
  await click(".cut-button");
  await wait(`document.querySelector(".player").dataset.index !== "raw"`);
});

const typeInto = async (selector, text) => {
  await run(`const t = document.querySelector(${JSON.stringify(selector)}); t.focus(); t.select();`);
  await page.send("Input.insertText", { text });
  await press("Enter", 13);
};
const saved = () => wait(`document.getElementById("saved").textContent === "Saved in this browser"`);
const startAgain = async () => {
  await run(`delete document.documentElement.dataset.ready`);
  await click("#reset");
  await click("dialog .primary");
  await wait(`document.documentElement.dataset.ready === "1" && !document.querySelector("dialog") && document.querySelectorAll(".row").length === 8`);
  await saved();
};
const newVideo = async () => {
  await click("#new");
  await wait(`document.querySelector("#new-script")`);
  await run(`document.querySelector("#new-script").value = "Hello."`);
  await choose("#footage-file", clipFile);
  await wait(`!document.querySelector("dialog") && document.documentElement.dataset.ready === "1" && document.querySelectorAll(".row").length === 1`);
  await saved();
};
const openSample = async (name) => {
  await click("#samples");
  await wait(`document.querySelector("dialog .sample")`);
  await run(`[...document.querySelectorAll("dialog .sample")].find((b) => b.querySelector("strong").textContent === ${JSON.stringify(name)}).click()`);
  await wait(`!document.querySelector("dialog") && document.documentElement.dataset.ready === "1" && document.getElementById("name").value === ${JSON.stringify(name)}`);
};

test("a new video never takes away footage that a sample still needs", async () => {
  await startAgain();
  await typeInto(".row .text", "Kept through New.");
  await click(`.row:nth-child(1) [aria-label="Sign line 1 again"]`);
  await choose("#footage-file", clipFile);
  await wait(`!document.querySelector("dialog")`);
  await saved();
  await newVideo();
  // A reload, so that nothing is still held in memory.
  await open();
  await openSample("My grandmother's bread");
  assert.equal(await run(`return document.getElementById("problem").textContent`), "");
  assert.equal((await captions())[0], "Kept through New.");
  assert.equal(await run(`return document.querySelectorAll(".bar").length`), 2);
});

const inStore = (code) => run(`const store = await import("/src/ui/store.js"); ${code}`);
const problem = () => run(`return document.getElementById("problem").textContent`);

test("a save that cannot be opened is kept, not written over", async () => {
  await startAgain();
  await typeInto(".row .text", "Still mine.");
  await saved();
  await inStore(`await store.set("project:mine", "{not json"); await store.set("last", "mine");`);
  await open();
  await saved().catch(() => {});
  assert.match(await problem(), /could not be opened/);
  assert.equal((await captions())[0], "Still mine.", "the sample's own changes are still there");
  assert.equal(await inStore(`return store.get("project:mine")`), "{not json");

  await inStore(`await store.set("project:sample", "{damaged"); await store.set("last", "sample");`);
  await open();
  await sleep(500);
  assert.match(await problem(), /could not be opened/);
  assert.equal(await inStore(`return store.get("project:sample")`), "{damaged");
  await typeInto(".row .text", "Changed after all.");
  await saved();
  assert.equal(await inStore(`return store.get("broken:sample")`), "{damaged");
});

test("a second tab cannot undo the first one's work", async () => {
  await startAgain();
  // A second window on the same page, which scripts of this one may look into.
  await page.send("Runtime.evaluate", { expression: "window.other = window.open(location.href)", userGesture: true });
  await wait(`other.document.documentElement?.dataset.ready === "1"`);
  await typeInto(".row .text", "Changed in the first tab.");
  await wait(`/another tab/.test(other.document.getElementById("problem").textContent)`, 10_000);
  await run(`other.document.querySelectorAll(".row")[1].querySelector('[aria-label="Remove line 2"]').click();`);
  await sleep(500);
  await run(`other.close()`);
  await open();
  assert.equal((await captions()).length, 8);
  assert.equal((await captions())[0], "Changed in the first tab.");
});

test("words typed are kept when the row moves or the page reloads", async () => {
  await startAgain();
  await run(`const t = document.querySelectorAll(".row .text")[1]; t.focus(); t.select();`);
  await page.send("Input.insertText", { text: "Typed, then moved." });
  await press("ArrowUp", 38, 1);
  assert.equal((await captions())[0], "Typed, then moved.");
  await run(`const t = document.querySelectorAll(".row .text")[2]; t.focus(); t.select();`);
  await page.send("Input.insertText", { text: "Typed, then left." });
  await sleep(900);
  await saved();
  await open();
  assert.equal((await captions())[2], "Typed, then left.");
});

test("a stray key does not turn the machine's guess into a caption", async () => {
  await startAgain();
  await run(`document.querySelector("#left-out .put-back, #left-out button.plain").click();`);
  await sleep(300);
  assert.equal(await run(`return document.querySelectorAll(".say.unchecked").length`), 1);
  await run(`const t = document.querySelector(".say.unchecked .text"); t.focus(); t.setSelectionRange(t.value.length, t.value.length);`);
  await page.send("Input.insertText", { text: "x" });
  await sleep(900);
  await press("Backspace", 8);
  await sleep(900);
  await run(`document.activeElement.blur();`);
  await sleep(300);
  assert.equal(await run(`return document.querySelectorAll(".say.unchecked").length`), 1);
});

test("watching a take does not change the video", async () => {
  await startAgain();
  const before = await tally();
  await click(`.row:nth-child(1) [aria-label$="takes of line 1"]`);
  await click(`.row:nth-child(1) [aria-label="Watch take 1 of line 1"]`);
  assert.equal(await tally(), before);
  assert.equal(await run(`return document.getElementById("undo").disabled`), true);
});

test("on a laptop the picture, its caption and Play are on the first screen", async () => {
  for (const [width, height] of [[1440, 900], [1280, 720]]) {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await open();
    const low = await run(`return [".screen", ".caption", ".controls .play"].map((q) => document.querySelector(q).getBoundingClientRect().bottom)`);
    assert.ok(low.every((bottom) => bottom <= height), `${width}x${height}: ${low}`);
  }
});

test("it fits a phone, controls are large enough, and nothing broke", async () => {
  for (const width of [360, 320]) {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: 740, deviceScaleFactor: 1, mobile: true });
    await sleep(400);
    assert.equal(await run(`return document.documentElement.scrollWidth`), width);
  }
  const small = await run(`return [...document.querySelectorAll("button, select, a.to-left-out")].filter((e) => e.offsetParent && (e.offsetHeight < 44 || e.offsetWidth < 44)).map((e) => e.outerHTML.slice(0, 80))`);
  assert.deepEqual(small, []);
  assert.deepEqual(await run(`return failures`), []);
});
