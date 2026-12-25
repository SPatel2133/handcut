// Headless Chrome on a page served by server.mjs, driven over the DevTools protocol. Used by the browser tests.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CHROME = [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => p && existsSync(p));
const KEY = "sk-test";

/** A stand-in for Sign-Speak that keeps what was uploaded. `state.status` is what a reading answers. */
async function fakeSignSpeak() {
  const state = { status: "completed", calls: [], upload: null };
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    state.calls.push(`${req.method} ${req.url}`);
    if (req.url === "/v1/files") {
      const body = Buffer.concat(chunks), start = body.indexOf("\r\n\r\n", body.indexOf('name="file"')) + 4;
      state.upload = body.subarray(start, body.lastIndexOf("\r\n--"));
    }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(req.url.startsWith("/v1/files") ? { id: "file_1", status: "ready" }
      : { id: "slrtx_1", status: state.status, segments: [{ start: 1, end: 2, text: "Hello." }] }));
  }).listen(0, "127.0.0.1");
  await new Promise((r) => server.on("listening", r));
  return { state, base: `http://127.0.0.1:${server.address().port}/v1`, close: () => { server.closeAllConnections(); server.close(); } };
}

export async function browser(flags = []) {
  const fake = await fakeSignSpeak();
  const app = spawn(process.execPath, [fileURLToPath(new URL("../server.mjs", import.meta.url))],
    { env: { ...process.env, PORT: "0", SIGN_SPEAK_API_BASE: fake.base, SIGN_SPEAK_API_KEY: KEY } });
  const profile = mkdtempSync(join(tmpdir(), "handcut-chrome-"));
  let chrome, socket;
  const ended = (child) => new Promise((r) => (child.exitCode === null && child.signalCode === null ? child.on("exit", r) : r()));
  const close = async () => {
    socket?.close();
    chrome?.kill();
    // Chrome's updater and crash reporter outlive it for minutes holding these, and Node would wait for them.
    chrome?.stdout.destroy();
    chrome?.stderr.destroy();
    app.kill();
    await Promise.all([chrome && ended(chrome), ended(app)]);
    fake.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  try {
    const url = await new Promise((ok, fail) => {
      app.stdout.on("data", (d) => { const m = /http:\S+/.exec(d); if (m) ok(m[0]); });
      app.on("exit", () => fail(new Error("server.mjs did not start")));
    });
    chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--mute-audio", ...flags, "about:blank"]);
    let log = "";
    const debug = await new Promise((ok, fail) => {
      chrome.stderr.on("data", (d) => { log += d; const m = /ws:\/\/([\d.]+:\d+)\//.exec(log); if (m) ok(m[1]); });
      setTimeout(() => fail(new Error("Chrome did not start")), 20000).unref();
    });
    const target = (await (await fetch(`http://${debug}/json`)).json()).find((t) => t.type === "page");
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
    let id = 0;
    const waiting = new Map();
    socket.onmessage = ({ data }) => {
      const m = JSON.parse(data), w = waiting.get(m.id);
      if (!w) return;
      waiting.delete(m.id);
      m.error ? w.fail(new Error(m.error.message)) : w.ok(m.result);
    };
    const send = (method, params = {}) => new Promise((ok, fail) => { waiting.set(++id, { ok, fail }); socket.send(JSON.stringify({ id, method, params })); });
    const run = async (code) => {
      const r = await send("Runtime.evaluate", { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    // A page on the server's own address that runs no code of its own.
    await send("Page.navigate", { url: `${url}blank` });
    await new Promise((r) => setTimeout(r, 500));
    /** Gives the page a real File for a path on disk, as window[name]. */
    const give = async (name, path) => {
      await run(`const i = document.body.appendChild(document.createElement("input")); i.type = "file"; i.id = "${name}";`);
      const { root } = await send("DOM.getDocument");
      const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector: `#${name}` });
      await send("DOM.setFileInputFiles", { nodeId, files: [path] });
      await run(`window["${name}"] = document.getElementById("${name}").files[0];`);
    };
    return { url, run, give, send, fake: fake.state, close };
  } catch (e) {
    await close();
    throw e;
  }
}
