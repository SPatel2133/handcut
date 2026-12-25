// Cuts and joins clips of a video in the browser and saves an H.264 MP4, with captions if wanted.
// Every output frame is decoded and re-encoded (nothing snaps to a keyframe), so a cut is exact to one frame.
import { Input, Output, BlobSource, BufferTarget, Mp4OutputFormat, CanvasSink, CanvasSource, AudioBufferSink, AudioBufferSource, ALL_FORMATS, QUALITY_HIGH, canEncodeVideo, canEncodeAudio } from "./vendor/mediabunny.mjs";

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const stamp = (s, comma) => {
  const ms = Math.round(s * 1000), p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${comma ? "," : "."}${p(ms % 1000, 3)}`;
};

// Cues timed against the new, joined video. A clip without a caption only moves the clock on.
function cues(clips) {
  let t = 0;
  return clips.flatMap((c) => { const from = t; t += c.end - c.start; return c.caption?.trim() ? [{ from, to: t, text: c.caption.trim() }] : []; });
}
export const toSRT = (clips) => cues(clips).map((c, i) => `${i + 1}\n${stamp(c.from, true)} --> ${stamp(c.to, true)}\n${c.text}\n`).join("\n");
export const toVTT = (clips) => "WEBVTT\n\n" + cues(clips).map((c) => `${stamp(c.from)} --> ${stamp(c.to)}\n${c.text}\n`).join("\n");

// Wraps text to at most two lines; shrinks the type first, then cuts with an ellipsis.
function layout(ctx, text, width, size) {
  for (let s = size; s >= size * 0.6; s -= 2) {
    ctx.font = `600 ${s}px system-ui, sans-serif`;
    const lines = wrap(ctx, text, width);
    if (lines.length <= 2 && lines.every((l) => ctx.measureText(l).width <= width)) return { lines, size: s };
  }
  // Still too long at the smallest size: cut words off the end until it fits on two lines.
  const small = Math.round(size * 0.6), words = text.split(/\s+/);
  ctx.font = `600 ${small}px system-ui, sans-serif`;
  while (words.length > 1) {
    words.pop();
    const lines = wrap(ctx, words.join(" ") + "…", width);
    if (lines.length <= 2) return { lines, size: small };
  }
  return { lines: [words[0]], size: small };
}

function wrap(ctx, text, width) {
  const lines = [""];
  for (const word of text.split(/\s+/)) {
    const joined = (lines.at(-1) + " " + word).trim();
    if (ctx.measureText(joined).width <= width || !lines.at(-1)) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  return lines;
}

// Draws the caption on a dark plate. "burned": over the lower part of the picture. "below": in the bar under it.
function drawCaption(ctx, text, w, h, barTop, mode) {
  const { lines, size } = layout(ctx, text, w * 0.86, Math.round(w * 0.05));
  const lh = size * 1.25, padX = size * 0.6, padY = size * 0.35;
  const plateH = lines.length * lh + padY * 2;
  const plateW = Math.max(...lines.map((l) => ctx.measureText(l).width)) + padX * 2;
  const top = mode === "below" ? barTop + (h - barTop - plateH) / 2 : barTop - plateH;
  if (mode !== "below") {
    ctx.fillStyle = "rgba(0,0,0,0.78)";
    ctx.beginPath(); ctx.roundRect((w - plateW) / 2, top, plateW, plateH, size * 0.3); ctx.fill();
  }
  ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  lines.forEach((l, i) => ctx.fillText(l, w / 2, top + padY + lh * (i + 0.5)));
}

// The caption bar under the picture is as tall as two lines of type, and fixed so every frame has the same size.
const barHeight = (w) => even(w * 0.05 * 1.25 * 2 + w * 0.05 * 0.7 + w * 0.02);

export async function exportVideo(file, clips, { captions = "burned", onProgress, signal } = {}) {
  if (!Array.isArray(clips) || clips.length === 0) throw new Error("There are no clips to export. Add at least one clip.");
  if (!["burned", "below", "none"].includes(captions)) throw new Error(`captions must be "burned", "below" or "none", not "${captions}".`);
  if (typeof VideoEncoder === "undefined") throw new Error("This browser can't export video: it has no WebCodecs VideoEncoder. Use a current Chrome, Edge or Safari.");
  signal?.throwIfAborted();

  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  let output;
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("This file has no video track.");
    if (!(await track.canDecode())) throw new Error("This browser can't decode this video's format, so it can't be edited here.");
    const duration = await track.computeDuration();
    const fps = (await track.computePacketStats(300)).averagePacketRate || 30;
    clips.forEach((c, i) => {
      if (!(c.start >= 0) || !(c.end > c.start)) throw new RangeError(`Clip ${i + 1} is not valid: it must start at 0 or later and end after it starts.`);
      if (c.end > duration + 0.5 / fps) throw new RangeError(`Clip ${i + 1} ends at ${c.end.toFixed(2)} s, but the video is only ${duration.toFixed(2)} s long.`);
    });

    const width = even(await track.getDisplayWidth()), picH = even(await track.getDisplayHeight());
    const withBar = captions === "below" && clips.some((c) => c.caption?.trim());
    const bar = withBar ? barHeight(width) : 0, height = picH + bar;
    if (!(await canEncodeVideo("avc", { width, height }))) {
      throw new Error(`This browser can't encode H.264 video at ${width}x${height} (the WebCodecs encoder for avc1 is missing or refuses this size), so an MP4 can't be made here. Try desktop Chrome, Edge or Safari.`);
    }

    const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext("2d");
    output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
    const video = new CanvasSource(canvas, { codec: "avc", bitrate: QUALITY_HIGH });
    output.addVideoTrack(video, { frameRate: fps });

    // Sound is kept when there is some and the browser can decode and encode it; otherwise the export is silent.
    const audioTrack = await input.getPrimaryAudioTrack();
    const keepAudio = audioTrack && (await audioTrack.canDecode()) && (await canEncodeAudio("aac"));
    const audio = keepAudio ? new AudioBufferSource({ codec: "aac", bitrate: 128000 }) : null;
    if (audio) output.addAudioTrack(audio);
    await output.start();

    const sink = new CanvasSink(track, { width, height: picH, fit: "fill", poolSize: 3 });
    const audioSink = keepAudio ? new AudioBufferSink(audioTrack) : null;
    const counts = clips.map((c) => Math.max(1, Math.round((c.end - c.start) * fps)));
    const total = counts.reduce((a, b) => a + b, 0);
    let done = 0;

    for (const [ci, clip] of clips.entries()) {
      const n = counts[ci];
      const first = done;
      // Half a frame in, so rounding in the times can't pick the frame before.
      const times = Array.from({ length: n }, (_, i) => clip.start + (i + 0.5) / fps);
      let i = 0;
      for await (const frame of sink.canvasesAtTimestamps(times)) {
        signal?.throwIfAborted();
        ctx.fillStyle = "#000"; ctx.fillRect(0, 0, width, height);
        if (frame) ctx.drawImage(frame.canvas, 0, 0);
        if (clip.caption?.trim() && captions !== "none") drawCaption(ctx, clip.caption.trim(), width, height, captions === "below" ? picH : picH * 0.92, captions);
        await video.add((first + i) / fps, 1 / fps);
        i++; done++;
        onProgress?.(done / total);
      }
      if (audio) await audio.add(await clipAudio(audioSink, audioTrack, clip.start, n / fps));
    }

    signal?.throwIfAborted();
    await output.finalize();
    return new Blob([output.target.buffer], { type: "video/mp4" });
  } catch (e) {
    if (output && output.state !== "finalized" && output.state !== "canceled") await output.cancel().catch(() => {});
    throw e;
  } finally {
    input.dispose?.();
  }
}

// One AudioBuffer of exactly `seconds`, with the source sound from `start` laid in and silence where there is none.
async function clipAudio(sink, track, start, seconds) {
  let out;
  for await (const { buffer, timestamp } of sink.buffers(start, start + seconds)) {
    out ??= new AudioBuffer({ length: Math.round(seconds * buffer.sampleRate), numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
    const at = Math.round((timestamp - start) * buffer.sampleRate);
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const from = Math.max(0, -at), data = buffer.getChannelData(ch).subarray(from, from + out.length - Math.max(at, 0));
      if (data.length > 0) out.getChannelData(ch).set(data, Math.max(at, 0));
    }
  }
  return out ?? new AudioBuffer({ length: Math.round(seconds * track.sampleRate), numberOfChannels: track.numberOfChannels, sampleRate: track.sampleRate });
}
