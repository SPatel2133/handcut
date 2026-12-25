// Runs server.mjs against a small stand-in for Sign-Speak on this computer. No real calls.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer, request } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER = fileURLToPath(new URL("../server.mjs", import.meta.url));
const KEY = "sk-test-SECRET-123";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A test that fails half way must still end its servers, or the run would never finish.
const started = [];
afterEach(() => { for (const end of started.splice(0)) end(); });

/** `answer(call, n)` may return { status, body, wait } to replace the usual answer. */
async function fakeSignSpeak(answer = () => null) {
  const calls = [], seen = {};
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const call = `${req.method} ${req.url.replace("/v1", "").replace(/(file|slrtx)_1/, ":id")}`;
    calls.push({ call, headers: req.headers, body: Buffer.concat(chunks).toString("latin1") });
    seen[call] = (seen[call] ?? 0) + 1;
    const usual = {
      "POST /files": { body: { id: "file_1", status: "processing" } },
      "GET /files/:id": { body: { id: "file_1", status: "ready" } },
      "DELETE /files/:id": { body: { id: "file_1", deleted: true } },
      "POST /sign/translations": { status: 202, body: { id: "slrtx_1", status: "queued" } },
      "GET /sign/translations/:id": { body: { id: "slrtx_1", status: "completed", segments: [{ id: "s", start: 0.5, end: 2, text: "Hello." }] } },
      "POST /sign/translations/:id/cancel": { body: { id: "slrtx_1", status: "canceled" } },
    };
    const { status = 200, body, wait = 0 } = answer(call, seen[call]) ?? usual[call];
    await sleep(wait);
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  }).listen(0, "127.0.0.1");
  await new Promise((r) => server.on("listening", r));
  started.push(() => { server.closeAllConnections(); server.close(); });
  return { base: `http://127.0.0.1:${server.address().port}/v1`, calls, names: () => calls.map((c) => c.call), close: () => { server.closeAllConnections(); server.close(); } };
}

async function handcut(env, home = mkdtempSync(join(tmpdir(), "handcut-test-"))) {
  const child = spawn(process.execPath, [SERVER], { env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, PORT: "0", ...env } });
  started.push(() => child.kill("SIGKILL"));
  let log = "";
  const port = await new Promise((ok, fail) => {
    const look = (d) => { log += d; const m = /127\.0\.0\.1:(\d+)/.exec(log); if (m) ok(Number(m[1])); };
    child.stdout.on("data", look);
    child.stderr.on("data", look);
    child.on("exit", () => fail(new Error(log)));
  });
  const exited = new Promise((r) => child.on("exit", r));
  const own = `http://127.0.0.1:${port}`;
  // node:http, because fetch won't let a test lie about Host.
  const ask = (path, { method = "GET", headers = {}, body, chunked } = {}) => new Promise((ok, fail) => {
    const h = { ...(method === "GET" ? {} : { origin: own }), ...headers };
    for (const k of Object.keys(h)) if (h[k] === undefined) delete h[k];
    const req = request({ host: "127.0.0.1", port, path, method, headers: h }, (res) => {
      const parts = [];
      res.on("data", (d) => parts.push(d));
      res.on("end", () => {
        const text = Buffer.concat(parts).toString();
        assert.ok(!text.includes(KEY), "the key is in a response");
        ok({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) });
      });
    });
    req.on("error", fail);
    if (chunked) { for (let i = 0; i < chunked; i++) req.write(Buffer.alloc(1000)); req.end(); }
    else req.end(body);
  });
  const read = async (body = "a video") => {
    const posted = await ask("/api/read", { method: "POST", body });
    assert.equal(posted.status, 202, posted.text);
    for (;;) {
      const job = (await ask(`/api/read/${posted.json().id}`)).json();
      if (job.status !== "working") return job;
      await sleep(20);
    }
  };
  // Videos still on disk.
  const kept = () => readdirSync(home).flatMap((d) => readdirSync(join(home, d))).filter((n) => !/^(pid|uploads\.json)$/.test(n));
  const stop = async (signal = "SIGTERM") => {
    child.kill(signal);
    await exited;
    assert.ok(!log.includes(KEY), "the key is in the log");
    const left = readdirSync(home);
    rmSync(home, { recursive: true, force: true });
    assert.deepEqual(left, [], "temporary files are left behind");
  };
  return { port, ask, read, kept, stop, child, exited, home, log: () => log };
}

async function both(answer, env = {}) {
  const fake = await fakeSignSpeak(answer);
  const app = await handcut({ SIGN_SPEAK_API_BASE: fake.base, SIGN_SPEAK_API_KEY: KEY, ...env });
  return { fake, app, done: async () => { await app.stop(); fake.close(); } };
}

const until = async (check) => { for (let i = 0; i < 200 && !check(); i++) await sleep(20); assert.ok(check(), "waited too long"); };

test("serves the page's files and nothing else", async () => {
  const { app, done } = await both();
  try {
    for (const path of ["/sample/sample.json", "/src/motion.js", "/src/vendor/mediabunny.mjs"]) assert.equal((await app.ask(path)).status, 200, path);
    const part = await app.ask("/sample/footage.mp4", { headers: { range: "bytes=10-19" } });
    assert.equal(part.status, 206);
    assert.equal(part.headers["content-length"], "10");
    assert.match(part.headers["content-range"], /^bytes 10-19\/\d+$/);
    assert.equal((await app.ask("/sample/footage.mp4", { headers: { range: "bytes=999999999-" } })).status, 416);
    for (const path of ["/server.mjs", "/package.json", "/PLAN.md", "/.gitignore", "/.git/config", "/proof/PROOF.md", "/proof/dev/footage.mp4", "/tools/sign-speak.mjs", "/test/server.test.mjs", "/data/",
      "/src/../server.mjs", "/src/%2e%2e/server.mjs", "/sample/../proof/dev/made.json", "/src/..%2fserver.mjs", "//etc/passwd", "/src//motion.js", "/src/.hidden.js", "/src", "/sample/"]) {
      assert.equal((await app.ask(path)).status, 404, path);
    }
    assert.equal((await app.ask("/src/motion.js", { method: "PUT" })).status, 404);
  } finally {
    await done();
  }
});

test("answers only its own page", async () => {
  const { fake, app, done } = await both();
  try {
    const own = `127.0.0.1:${app.port}`;
    assert.deepEqual((await app.ask("/api/ready")).json(), { reader: true });
    assert.equal((await app.ask("/api/ready", { headers: { host: `localhost:${app.port}` } })).status, 200);
    for (const headers of [{ host: "evil.example" }, { host: `evil.example:${app.port}` }, { origin: "http://evil.example" }, { origin: "null" }, { "sec-fetch-site": "cross-site" }]) {
      assert.equal((await app.ask("/api/ready", { headers })).status, 403, JSON.stringify(headers));
    }
    for (const headers of [{ origin: undefined }, { origin: "http://evil.example" }, { origin: `http://localhost:${app.port}` }, { host: "evil.example", origin: "http://evil.example" }, { origin: `https://${own}` }]) {
      assert.equal((await app.ask("/api/read", { method: "POST", body: "v", headers })).status, 403, JSON.stringify(headers));
    }
    assert.equal(fake.calls.length, 0);
  } finally {
    await done();
  }
});

test("reads a video and deletes both copies", async () => {
  const { fake, app, done } = await both();
  try {
    assert.deepEqual(await app.read("THE VIDEO BYTES"), { status: "done", segments: [{ start: 0.5, end: 2, text: "Hello." }] });
    await until(() => fake.names().includes("DELETE /files/:id"));
    assert.deepEqual(fake.names(), ["POST /files", "GET /files/:id", "POST /sign/translations", "GET /sign/translations/:id", "DELETE /files/:id"]);
    const [upload, , create] = fake.calls;
    assert.equal(upload.headers.authorization, `Bearer ${KEY}`);
    assert.ok(upload.body.indexOf('name="purpose"') < upload.body.indexOf('name="file"'), "purpose must come first");
    assert.match(upload.body, /THE VIDEO BYTES/);
    assert.deepEqual(JSON.parse(create.body), { model: "iris.5.gaze", input: { file_id: "file_1" }, response_format: "json" });
    assert.ok(create.headers["idempotency-key"]);
    assert.deepEqual(app.kept(), []);
  } finally {
    await done();
  }
});

const wrong = (status, code, extra) => ({ status, body: { error: { code, message: `about ${KEY}`, ...extra } } });
for (const [name, at, answer, words, deletes] of [
  ["a wrong key", "POST /files", wrong(401, "invalid_api_key"), /refused the API key/, false],
  ["no credits", "POST /sign/translations", wrong(402, "insufficient_credits"), /enough credits/, true],
  ["a suspended account", "POST /sign/translations", wrong(402, "account_suspended"), /suspended/, true],
  ["a used up quota", "POST /sign/translations", wrong(429, "quota_exceeded"), /quota/, true],
  ["too many requests", "POST /sign/translations", wrong(429, "rate_limited"), /too many requests/, true],
  ["Sign-Speak failing", "POST /sign/translations", wrong(503, "overloaded"), /having trouble/, true],
  ["an upload that fails", "POST /files", wrong(500, "internal_error"), /having trouble/, false],
  ["a rejected video", "GET /files/:id", { body: { id: "file_1", status: "rejected", error: { message: `not a video ${KEY}` } } }, /refused this video: not a video …/, true],
  ["a failed reading", "GET /sign/translations/:id", { body: { id: "slrtx_1", status: "failed", error: { message: "no signer found" } } }, /could not read this video: no signer/, true],
]) {
  test(`says so for ${name}`, async () => {
    const { fake, app, done } = await both((call) => (call === at ? answer : null));
    try {
      const job = await app.read();
      assert.equal(job.status, "failed");
      assert.match(job.error, words);
      assert.ok(!job.error.includes(KEY));
      if (deletes) await until(() => fake.names().includes("DELETE /files/:id"));
      await until(() => app.kept().length === 0); // the note about the upload goes right after the answer to DELETE
    } finally {
      await done();
    }
  });
}

test("tries again after a short refusal", async () => {
  const { fake, app, done } = await both((call, n) => (n === 1 && (call === "POST /sign/translations" || call === "GET /sign/translations/:id") ? wrong(429, "rate_limited") : null));
  try {
    assert.equal((await app.read()).status, "done");
    const keys = fake.calls.filter((c) => c.call === "POST /sign/translations").map((c) => c.headers["idempotency-key"]);
    assert.equal(keys.length, 2);
    assert.equal(keys[0], keys[1], "a retry must not be billed twice");
  } finally {
    await done();
  }
});

test("says so when Sign-Speak is not there", async () => {
  const app = await handcut({ SIGN_SPEAK_API_BASE: "http://127.0.0.1:1/v1", SIGN_SPEAK_API_KEY: KEY });
  try {
    assert.match((await app.read()).error, /can't be reached/);
  } finally {
    await app.stop();
  }
});

test("says so without a key", async () => {
  const app = await handcut({});
  try {
    assert.deepEqual((await app.ask("/api/ready")).json(), { reader: false });
    const res = await app.ask("/api/read", { method: "POST", body: "v" });
    assert.equal(res.status, 503);
    assert.match(res.json().error, /No Sign-Speak API key/);
    assert.match(app.log(), /No Sign-Speak key/);
  } finally {
    await app.stop();
  }
});

test("cancelling stops the job and deletes the copy", async () => {
  const { fake, app, done } = await both((call) => (call === "GET /sign/translations/:id" ? { body: { id: "slrtx_1", status: "in_progress" } } : null));
  try {
    const { id } = (await app.ask("/api/read", { method: "POST", body: "v" })).json();
    await until(() => fake.names().includes("GET /sign/translations/:id"));
    assert.equal((await app.ask(`/api/read/${id}`, { method: "DELETE" })).status, 200);
    assert.equal((await app.ask(`/api/read/${id}`)).status, 404);
    await until(() => fake.names().includes("DELETE /files/:id"));
    assert.ok(fake.names().includes("POST /sign/translations/:id/cancel"));
  } finally {
    await done();
  }
});

test("cancelling during the upload still deletes the copy, and starts nothing", async () => {
  const { fake, app, done } = await both((call) => (call === "POST /files" ? { wait: 300, body: { id: "file_1", status: "processing" } } : null));
  try {
    const { id } = (await app.ask("/api/read", { method: "POST", body: "v" })).json();
    await until(() => fake.names().includes("POST /files"));
    await app.ask(`/api/read/${id}`, { method: "DELETE" });
    await until(() => fake.names().includes("DELETE /files/:id"));
    assert.ok(!fake.names().includes("POST /sign/translations"));
  } finally {
    await done();
  }
});

test("stopping the server deletes the copy first", async () => {
  const { fake, app } = await both((call) => (call === "GET /sign/translations/:id" ? { body: { id: "slrtx_1", status: "queued" } } : null));
  await app.ask("/api/read", { method: "POST", body: "v" });
  await until(() => fake.names().includes("GET /sign/translations/:id"));
  await app.stop("SIGINT");
  assert.ok(fake.names().includes("DELETE /files/:id"));
  fake.close();
});

test("refuses a video that is too large or empty", async () => {
  const { fake, app, done } = await both(undefined, { HANDCUT_MAX_UPLOAD: "5000" });
  try {
    for (const options of [{ body: Buffer.alloc(5001) }, { chunked: 40 }]) {
      const res = await app.ask("/api/read", { method: "POST", ...options });
      assert.equal(res.status, 413, res.text);
      assert.match(res.json().error, /too large/);
    }
    assert.equal((await app.ask("/api/read", { method: "POST" })).status, 400);
    await until(() => app.kept().length === 0);
    assert.equal(fake.calls.length, 0);
    assert.equal((await app.read(Buffer.alloc(5000))).status, "done");
  } finally {
    await done();
  }
});

const reading = (call) => (call === "GET /sign/translations/:id" ? { body: { id: "slrtx_1", status: "queued" } } : null);
async function uploadAndWait(fake, app) {
  await app.ask("/api/read", { method: "POST", body: "v" });
  await until(() => fake.names().includes("GET /sign/translations/:id"));
}

test("closing the terminal deletes the copy first", async () => {
  const { fake, app } = await both(reading);
  await uploadAndWait(fake, app);
  // As when a terminal closes: nothing can be written to it any more, and the signal can come twice.
  app.child.stdout.destroy();
  app.child.stderr.destroy();
  app.child.kill("SIGHUP");
  await app.stop("SIGHUP");
  assert.ok(fake.names().includes("DELETE /files/:id"));
  fake.close();
});

test("Ctrl+C passed on twice still deletes the copy", async () => {
  const { fake, app } = await both((call) => (call === "DELETE /files/:id" ? { wait: 300, body: { deleted: true } } : reading(call)));
  await uploadAndWait(fake, app);
  app.child.kill("SIGINT");
  await sleep(50);
  await app.stop("SIGINT");
  assert.ok(fake.names().includes("DELETE /files/:id"));
  fake.close();
});

test("the next start deletes what a killed run left, and nothing else", async () => {
  const { fake, app } = await both(reading);
  await uploadAndWait(fake, app);
  app.child.kill("SIGKILL");
  await app.exited;
  const [left] = readdirSync(app.home);
  assert.deepEqual(JSON.parse(readFileSync(join(app.home, left, "uploads.json"))), ["file_1"]);
  writeFileSync(join(app.home, left, "half-a-video"), "v");
  // A folder of a server that is still running, and one that is not Handcut's to touch.
  for (const [name, pid] of [["handcut-server-busy", process.pid], ["handcut-other", 999999]]) {
    mkdirSync(join(app.home, name));
    writeFileSync(join(app.home, name, "pid"), String(pid));
    writeFileSync(join(app.home, name, "uploads.json"), '["file_of_another"]');
  }
  const next = await handcut({ SIGN_SPEAK_API_BASE: fake.base, SIGN_SPEAK_API_KEY: KEY }, app.home);
  await until(() => !existsSync(join(app.home, left)));
  assert.deepEqual(fake.calls.filter((c) => c.call.startsWith("DELETE")).map((c) => c.call), ["DELETE /files/:id"]);
  for (const name of ["handcut-server-busy", "handcut-other"]) {
    assert.ok(existsSync(join(app.home, name, "uploads.json")), name);
    rmSync(join(app.home, name), { recursive: true });
  }
  await next.stop();
  fake.close();
});

test("a copy that could not be deleted is tried again next time", async () => {
  let down = true;
  const { fake, app } = await both((call) => (down && call === "DELETE /files/:id" ? wrong(500, "internal_error") : null));
  assert.equal((await app.read()).status, "done");
  await until(() => app.log().includes("try again"));
  app.child.kill("SIGTERM");
  await app.exited;
  assert.equal(readdirSync(app.home).length, 1, "the list is kept");
  down = false;
  const next = await handcut({ SIGN_SPEAK_API_BASE: fake.base, SIGN_SPEAK_API_KEY: KEY }, app.home);
  await until(() => readdirSync(app.home).length === 1 && fake.calls.at(-1).call === "DELETE /files/:id");
  await next.stop();
  fake.close();
});

test("videos still arriving count towards the limit", async () => {
  const { fake, app, done } = await both();
  const open = Array.from({ length: 4 }, () => {
    const req = request({ host: "127.0.0.1", port: app.port, path: "/api/read", method: "POST", headers: { origin: `http://127.0.0.1:${app.port}` } });
    req.on("error", () => {});
    req.write("half");
    return req;
  });
  try {
    await until(() => app.kept().length === 4);
    const res = await app.ask("/api/read", { method: "POST", body: "v" });
    assert.equal(res.status, 429, res.text);
    for (const req of open) req.destroy();
    await until(() => app.kept().length === 0);
    assert.equal((await app.read()).status, "done");
  } finally {
    for (const req of open) req.destroy();
    await done();
  }
});
