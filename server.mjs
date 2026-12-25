// Serves the page to this computer only and reads signed video through Sign-Speak with your own key.
import { createServer } from "node:http";
import { createReadStream, createWriteStream, openAsBlob, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { extname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number(process.env.PORT ?? 4321);
// For tests. Only an address on this computer is accepted, so a stray setting can't send the key elsewhere.
const fake = /^http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(`${process.env.SIGN_SPEAK_API_BASE}/`) && process.env.SIGN_SPEAK_API_BASE;
const BASE = fake || "https://api.sign-speak.com/v1";
const POLL = fake ? 30 : 1500;
const LIMIT = Math.min(Number(process.env.HANDCUT_MAX_UPLOAD) || Infinity, 500 * 1024 * 1024);
const JOB_LIMIT = 30 * 60_000, AT_ONCE = 4;

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".mp4": "video/mp4", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".bin": "application/octet-stream", ".txt": "text/plain; charset=utf-8", ".ico": "image/x-icon" };
// Only these can be asked for. No part of a path may start with a dot.
const PAGE = /^\/(index\.html|style\.css|app\.js|favicon\.(svg|ico)|src(\/\w[\w.-]*)*\/\w[\w.-]*\.(js|mjs|css|svg|png|woff2|bin|txt)|sample(\/\w[\w.-]*)*\/\w[\w.-]*\.(json|mp4))$/;

class Refused extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

function key() {
  if (process.env.SIGN_SPEAK_API_KEY) return process.env.SIGN_SPEAK_API_KEY.trim();
  try {
    return readFileSync(join(homedir(), ".config/sign-speak/env"), "utf8").match(/^SIGN_SPEAK_API_KEY=["']?([^\s"']+)/m)[1];
  } catch {
    return null;
  }
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const NO_KEY = "No Sign-Speak API key on this computer. Set SIGN_SPEAK_API_KEY or put it in ~/.config/sign-speak/env, then try again.";
const DOWN = "Sign-Speak can't be reached or is having trouble. Try again in a few minutes.";

function refusal(status, { code, param, message } = {}) {
  if (status === 401 || status === 403) return new Refused("Sign-Speak refused the API key. Check the key and try again.");
  if (code === "account_suspended") return new Refused("The Sign-Speak account is suspended. See the Sign-Speak dashboard.");
  if (status === 402) return new Refused("The Sign-Speak account doesn't have enough credits for this video.");
  if (code === "quota_exceeded") return new Refused(param === "key_credits" ? "This API key has used up its credit budget." : "The Sign-Speak quota for this account is used up.");
  if (status === 429) return new Refused("Sign-Speak got too many requests. Wait a minute and try again.");
  if (status >= 500) return new Refused(DOWN);
  return new Refused(`Sign-Speak refused this video${message ? `: ${String(message).slice(0, 200)}` : "."}`);
}

/** One request to Sign-Speak. Retries what is safe to repeat, and turns every failure into words for the page. */
async function api(apiKey, method, path, { json, form, idempotency, timeout = 60_000 } = {}) {
  const headers = { Authorization: `Bearer ${apiKey}` };
  if (json) headers["Content-Type"] = "application/json";
  if (idempotency) headers["Idempotency-Key"] = idempotency;
  const repeatable = method !== "POST" || idempotency;
  for (let attempt = 1; ; attempt++) {
    let res, body;
    try {
      res = await fetch(BASE + path, { method, headers, body: json ? JSON.stringify(json) : form, signal: AbortSignal.timeout(timeout) });
      body = await res.json().catch(() => null);
    } catch {
      if (repeatable && attempt < 4) { await sleep(POLL * attempt); continue; }
      throw new Refused(DOWN);
    }
    if (res.ok && (body || method === "DELETE")) return body;
    const error = body?.error ?? {};
    const busy = (res.status === 429 && error.code !== "quota_exceeded") || res.status === 503 || (repeatable && (res.status >= 500 || res.ok));
    if (busy && attempt < 4) {
      await sleep(Math.min(Number(res.headers.get("retry-after")) * 1000 || POLL * attempt, 30_000));
      continue;
    }
    throw res.ok ? new Refused(DOWN) : Object.assign(refusal(res.status, error), { code: res.status });
  }
}

// ---- what is kept on disk
// One folder per run: the videos on their way, and a list of the copies this server has at Sign-Speak,
// so that a run that was killed can still be cleaned up by the next one.

const PREFIX = "handcut-server-", LEDGER = "uploads.json", OWNER = "pid";
const temp = await mkdtemp(join(tmpdir(), PREFIX));
writeFileSync(join(temp, OWNER), String(process.pid));
const uploaded = new Set();

function note(folder, ids) {
  writeFileSync(join(folder, `${LEDGER}.new`), JSON.stringify([...ids]), { mode: 0o600 });
  renameSync(join(folder, `${LEDGER}.new`), join(folder, LEDGER));
}

// Keeps the folder only while a copy at Sign-Speak still has to be deleted, and never keeps a video.
function tidy(folder, ids) {
  if (!ids.size) return rmSync(folder, { recursive: true, force: true });
  for (const name of readdirSync(folder)) if (name !== LEDGER && name !== OWNER) rmSync(join(folder, name), { force: true });
}

async function remove(apiKey, folder, ids, id) {
  try {
    await api(apiKey, "DELETE", `/files/${id}`);
  } catch (e) {
    if (e.code !== 404) return console.error(`Could not delete the uploaded copy ${id} at Sign-Speak. Handcut will try again when it next starts.`);
  }
  ids.delete(id);
  note(folder, ids);
}

function alive(pid) {
  try {
    return process.kill(pid, 0);
  } catch (e) {
    return e.code === "EPERM";
  }
}

async function cleanUpEarlierRuns() {
  for (const name of readdirSync(tmpdir())) {
    const folder = join(tmpdir(), name);
    if (!name.startsWith(PREFIX) || folder === temp) continue;
    try {
      if (process.getuid && statSync(folder).uid !== process.getuid()) continue;
      const pid = Number(readFileSync(join(folder, OWNER), "utf8"));
      if (pid > 0 && alive(pid)) continue;
      let ids = [];
      try { ids = JSON.parse(readFileSync(join(folder, LEDGER), "utf8")); } catch {}
      ids = new Set(ids.filter((id) => /^[\w-]+$/.test(id)));
      tidy(folder, ids);
      const apiKey = key();
      if (!ids.size || !apiKey) continue;
      console.log("Deleting copies an earlier run left at Sign-Speak.");
      for (const id of [...ids]) await remove(apiKey, folder, ids, id);
      tidy(folder, ids);
    } catch {
      // Another server is cleaning it, or it is not a folder of ours.
    }
  }
}

// ---- jobs

const jobs = new Map(), unfinished = new Set();
const running = () => [...jobs.values()].filter((j) => j.status === "working");

async function read(job, apiKey, path) {
  const end = Date.now() + JOB_LIMIT;
  const goOn = async () => {
    await sleep(POLL);
    if (Date.now() > end) throw new Refused("Sign-Speak took too long with this video. Try a shorter one.");
  };
  let fileId, translation;
  try {
    const form = new FormData();
    form.append("purpose", "input");
    form.append("file", await openAsBlob(path, { type: "video/mp4" }), "signing.mp4");
    // Never cut off half way: without the answer the copy at Sign-Speak couldn't be deleted.
    let file = await api(apiKey, "POST", "/files", { form, timeout: JOB_LIMIT });
    fileId = file.id;
    uploaded.add(fileId);
    note(temp, uploaded);
    await rm(path, { force: true });
    while (!job.cancelled && file.status === "processing") {
      await goOn();
      file = await api(apiKey, "GET", `/files/${fileId}`);
    }
    if (job.cancelled) return;
    if (file.status !== "ready") throw new Refused(`Sign-Speak refused this video${file.error?.message ? `: ${String(file.error.message).slice(0, 200)}` : "."}`);

    translation = await api(apiKey, "POST", "/sign/translations", {
      json: { model: "iris.5.gaze", input: { file_id: fileId }, response_format: "json" },
      idempotency: createHash("sha256").update(job.id + fileId).digest("hex"),
    });
    while (!job.cancelled && ["queued", "in_progress", "processing"].includes(translation.status)) {
      await goOn();
      translation = await api(apiKey, "GET", `/sign/translations/${translation.id}`);
    }
    if (job.cancelled) return;
    if (translation.status !== "completed") {
      const why = translation.error?.message;
      throw new Refused(`Sign-Speak could not read this video${why ? `: ${String(why).slice(0, 200)}` : "."}`);
    }
    job.segments = (translation.segments ?? []).map(({ start, end, text }) => ({ start, end, text }));
    job.status = "done";
  } catch (error) {
    // Before the page hears of the failure, so "failed" also means the video is gone from here.
    await rm(path, { force: true }).catch(() => {});
    job.status = "failed";
    job.error = (error instanceof Refused ? error.message : "Reading the video failed on this computer.").replaceAll(apiKey, "…");
    console.error(`Reading ${job.id} failed: ${job.error}`);
  } finally {
    await rm(path, { force: true }).catch(() => {});
    if (translation && ["queued", "in_progress", "processing"].includes(translation.status)) {
      await api(apiKey, "POST", `/sign/translations/${translation.id}/cancel`, { idempotency: randomUUID() }).catch(() => {});
    }
    if (fileId) await remove(apiKey, temp, uploaded, fileId);
  }
}

// ---- HTTP

let arriving = 0;

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function upload(req, res) {
  const apiKey = key();
  const tooBig = () => new Refused(`This video is too large to send: the limit is ${Math.round(LIMIT / 1048576)} MB.`, 413);
  const path = join(temp, randomUUID());
  let counted = false;
  try {
    if (!apiKey) throw new Refused(NO_KEY, 503);
    if (running().length + arriving >= AT_ONCE) throw new Refused("Several videos are still being read. Wait for one to finish.", 429);
    if (Number(req.headers["content-length"]) > LIMIT) throw tooBig();
    arriving++;
    counted = true;
    let size = 0;
    const count = new Transform({ transform(chunk, _, done) { done((size += chunk.length) > LIMIT ? tooBig() : null, chunk); } });
    // Not the request itself in the pipeline: that would close the connection before the reason is sent.
    req.on("error", (e) => count.destroy(e)).on("aborted", () => count.destroy(new Error("aborted"))).pipe(count);
    await pipeline(count, createWriteStream(path, { mode: 0o600 }));
    if (!size) throw new Refused("The video is empty.", 400);
  } catch (error) {
    await rm(path, { force: true });
    req.unpipe();
    req.resume();
    if (!res.destroyed) send(res, error.status ?? 500, { error: error.status ? error.message : "The video could not be received." });
    return;
  } finally {
    if (counted) arriving--;
  }
  // The page gave up while the video arrived: nothing to read.
  if (res.destroyed) return rm(path, { force: true });
  const job = { id: randomUUID(), status: "working" };
  jobs.set(job.id, job);
  const work = read(job, apiKey, path).finally(() => unfinished.delete(work));
  unfinished.add(work);
  send(res, 202, { id: job.id });
}

async function file(req, res, path) {
  const name = join(ROOT, path === "/" ? "index.html" : path);
  const info = await stat(name).catch(() => null);
  if (!info?.isFile()) return send(res, 404, { error: "Not found." });
  const headers = { "Content-Type": TYPES[extname(name)], "Accept-Ranges": "bytes", "Cache-Control": "no-cache" };
  // Chrome only lets a video be searched when the server can send parts of it.
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  let start = 0, end = info.size - 1;
  if (range && (range[1] || range[2])) {
    start = range[1] ? Number(range[1]) : Math.max(0, info.size - Number(range[2]));
    if (range[1] && range[2]) end = Math.min(end, Number(range[2]));
    if (start > end) return res.writeHead(416, { "Content-Range": `bytes */${info.size}` }).end();
    headers["Content-Range"] = `bytes ${start}-${end}/${info.size}`;
  }
  res.writeHead(headers["Content-Range"] ? 206 : 200, { ...headers, "Content-Length": end - start + 1 });
  if (req.method === "HEAD" || !info.size) return res.end();
  await pipeline(createReadStream(name, { start, end }), res).catch(() => {});
}

async function handle(req, res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  // The Host check stops another name that points here (DNS rebinding); the Origin check stops other web pages.
  const port = server.address().port, { host, origin } = req.headers;
  const changes = !["GET", "HEAD"].includes(req.method);
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(host) || (origin !== undefined && origin !== `http://${host}`) || (changes && !origin)) {
    return send(res, 403, { error: `Open Handcut at http://127.0.0.1:${port}/ on this computer.` });
  }
  const path = req.url.split("?")[0];
  if (path.startsWith("/api/") && req.headers["sec-fetch-site"] === "cross-site") return send(res, 403, { error: "Refused." });
  if (path === "/api/ready" && req.method === "GET") return send(res, 200, { reader: Boolean(key()) });
  if (path === "/api/read" && req.method === "POST") return upload(req, res);
  const id = /^\/api\/read\/([\w-]+)$/.exec(path)?.[1];
  if (id) {
    const job = jobs.get(id);
    if (!job) return send(res, 404, { error: "That reading job is gone. Start reading again." });
    if (req.method === "GET") return send(res, 200, { status: job.status, segments: job.segments, error: job.error });
    if (req.method === "DELETE") {
      job.cancelled = true;
      jobs.delete(id);
      return send(res, 200, {});
    }
  }
  if (!changes && (path === "/" || PAGE.test(path))) return file(req, res, path);
  send(res, 404, { error: "Not found." });
}

const server = createServer((req, res) => {
  handle(req, res).catch(() => {
    console.error("A request failed.");
    if (res.headersSent) res.destroy();
    else send(res, 500, { error: "Something went wrong on this computer." });
  });
});

// Stopping the server still deletes what was uploaded.
let stopping = 0;
async function stop(signal) {
  if (stopping) {
    // One Ctrl+C can arrive twice (npm passes it on too), so only a later press means "now".
    if (signal === "SIGINT" && Date.now() - stopping > 1000) process.exit(1);
    return;
  }
  stopping = Date.now();
  server.close();
  if (unfinished.size) console.log("Deleting uploaded copies at Sign-Speak. Press Ctrl+C again to quit at once.");
  for (const job of jobs.values()) job.cancelled = true;
  await Promise.all(unfinished);
  tidy(temp, uploaded);
  process.exit(0);
}
// SIGHUP is the terminal being closed. Writing to it then fails, which must not end the cleaning up.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, stop);
for (const out of [process.stdout, process.stderr]) out.on("error", () => {});
server.on("error", (e) => {
  console.error(e.code === "EADDRINUSE" ? `Port ${PORT} is in use. Set PORT to another number.` : e.message);
  rmSync(temp, { recursive: true, force: true });
  process.exit(1);
});
server.listen(PORT, "127.0.0.1", () => {
  console.log(`Handcut: http://127.0.0.1:${server.address().port}/`);
  if (!key()) console.log("No Sign-Speak key: the sample works, reading your own video doesn't.");
  cleanUpEarlierRuns().catch(() => {});
});
