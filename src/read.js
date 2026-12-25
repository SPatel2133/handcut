// Measures the movement in a video on this computer, and sends a small silent copy to the server to be read.
import { Input, Output, BlobSource, BufferTarget, Mp4OutputFormat, Conversion, VideoSampleSink, ALL_FORMATS } from "./vendor/mediabunny.mjs";
import { SIDE, FPS, change } from "./motion.js";

async function open(file) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack().catch(() => { throw new Error("This file isn't a video this browser can open."); });
    if (!track) throw new Error("This file has no video track.");
    if (!(await track.canDecode())) throw new Error("This browser can't decode this video's format. Try an H.264 MP4.");
    return { input, track };
  } catch (e) {
    input.dispose();
    throw e;
  }
}

export async function measure(file, { onProgress, signal } = {}) {
  signal?.throwIfAborted();
  const { input, track } = await open(file);
  try {
    const seconds = await track.computeDuration(), first = await track.getFirstTimestamp();
    const count = Math.max(1, Math.round(seconds * FPS));
    // The picture shown at (i + 0.5) / FPS is the one ffmpeg's fps filter picks, which made the sample's numbers.
    const times = Array.from({ length: count }, (_, i) => Math.max(first, (i + 0.5) / FPS - 1e-4));
    const ctx = new OffscreenCanvas(SIDE, SIDE).getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    let before = new Uint8Array(SIDE * SIDE), now = new Uint8Array(SIDE * SIDE), shown = null;
    const motion = [];
    for await (const sample of new VideoSampleSink(track).samplesAtTimestamps(times)) {
      try {
        signal?.throwIfAborted();
        if (sample && sample.timestamp !== shown) {
          sample.draw(ctx, 0, 0, SIDE, SIDE);
          const { data } = ctx.getImageData(0, 0, SIDE, SIDE);
          for (let i = 0; i < now.length; i++) now[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114 + 500) / 1000;
          shown = sample.timestamp;
        } else now.set(before);
      } finally {
        sample?.close();
      }
      motion.push(motion.length ? change(before, now) : 0);
      [before, now] = [now, before];
      if (motion.length % FPS === 0 || motion.length === count) onProgress?.(motion.length / count);
    }
    return { motion, fps: FPS, seconds, width: await track.getDisplayWidth(), height: await track.getDisplayHeight() };
  } finally {
    input.dispose();
  }
}

const SMALL = 2.5e6, LIMIT = 500 * 1024 * 1024; // bits a second, and the most the server takes

// At most 720 high and 2.5 Mbit a second, upright, no sound. Times stay those of the original.
// A video that is already that small is copied without its sound, which takes no time and loses nothing.
async function smallCopy(file, onProgress, signal) {
  const { input, track } = await open(file);
  try {
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
    const height = await track.getDisplayHeight(), seconds = await track.computeDuration();
    // Lower for a very long video, so that the copy still fits.
    const bitrate = Math.min(SMALL, Math.floor((LIMIT * 8 * 0.9) / seconds));
    const ready = height <= 720 && (await track.getCodec()) === "avc" && (await track.getRotation()) === 0 && (file.size * 8) / seconds <= bitrate;
    const conversion = await Conversion.init({
      input, output,
      trim: { start: 0 },
      tracks: "primary",
      video: ready ? {} : { codec: "avc", bitrate, forceTranscode: true, allowRotationMetadata: false, ...(height > 720 && { height: 720 }) },
      audio: { discard: true },
      showWarnings: false,
    });
    if (!conversion.isValid) throw new Error("This browser can't make a small copy of this video to send. Try desktop Chrome.");
    conversion.onProgress = (share) => onProgress?.("copying", share);
    signal?.throwIfAborted();
    const cancel = () => conversion.cancel();
    signal?.addEventListener("abort", cancel);
    try {
      await conversion.execute();
    } catch (e) {
      signal?.throwIfAborted();
      throw e;
    } finally {
      signal?.removeEventListener("abort", cancel);
    }
    signal?.throwIfAborted();
    return new Blob([output.target.buffer], { type: "video/mp4" });
  } finally {
    input.dispose();
  }
}

async function ask(path, options) {
  let res;
  try {
    res = await fetch(path, options);
  } catch (e) {
    if (e.name === "AbortError") throw e;
    throw new Error("The Handcut server on this computer isn't answering. Start it again with: npm start");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw new Error(body?.error ?? "Reading needs the Handcut server: run npm start on your own computer.");
  return body;
}

const pause = (ms, signal) => new Promise((done, fail) => {
  signal?.throwIfAborted();
  const stop = () => { clearTimeout(timer); fail(signal.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); done(); }, ms);
  signal?.addEventListener("abort", stop);
});

/** Stages: "copying" (share 0 to 1), then "sending" and "reading", whose share is unknown and stays 0 until done (1). */
export async function readSigning(file, { onProgress, signal } = {}) {
  signal?.throwIfAborted();
  onProgress?.("copying", 0);
  const copy = await smallCopy(file, onProgress, signal);
  onProgress?.("sending", 0);
  const { id } = await ask("./api/read", { method: "POST", body: copy, signal });
  let finished = false;
  try {
    onProgress?.("reading", 0);
    for (;;) {
      await pause(1500, signal);
      const job = await ask(`./api/read/${id}`, { signal });
      if (job.status === "working") continue;
      finished = true;
      if (job.status === "failed") throw new Error(job.error);
      onProgress?.("reading", 1);
      return job.segments;
    }
  } finally {
    // Cancelled or lost: tell the server, so it stops and removes the copy at Sign-Speak.
    if (!finished) fetch(`./api/read/${id}`, { method: "DELETE", keepalive: true }).catch(() => {});
  }
}

export async function canRead() {
  try {
    const res = await fetch("./api/ready", { signal: AbortSignal.timeout(1500) });
    return res.ok && (await res.json()).reader === true;
  } catch {
    return false;
  }
}
